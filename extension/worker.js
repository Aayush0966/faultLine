importScripts("core.js")

// An attached debugger keeps the worker alive on Chrome 118 and later.
let active = null
let busy = false
let rows = []
let flushTimer
const ready = chrome.storage.session.get("report").then(({ report }) => {
  if (!report) return
  rows = report.rows
  if (report.active) return save("Session interrupted")
})
function save(reason = "") {
  clearTimeout(flushTimer)
  flushTimer = null
  return chrome.storage.session.set({ report: { active, rows, reason } })
}

const command = (tabId, method, params = {}) => chrome.debugger.sendCommand({ tabId }, method, params)
async function stop(reason, detached = false) {
  if (!active) return
  const { tabId, timer, waiting } = active
  active = null
  clearTimeout(timer)
  for (const release of waiting.values()) release()
  await chrome.action.setBadgeText({ text: "" })
  if (!detached) await chrome.debugger.detach({ tabId }).catch(() => {})
  await save(reason)
}
async function start(message) {
  if (active) throw Error("Stop the current session first.")
  const options = Faultline.config(message.options)
  const tab = await chrome.tabs.get(message.tabId)
  const { origin } = Faultline.target(tab.url)
  if (!tab.active || origin !== message.origin) throw Error("The selected tab changed. Reopen Faultline.")
  const tabId = tab.id
  await chrome.debugger.attach({ tabId }, "1.3")
  const session = { tabId, origin, ...options, end: Date.now() + options.seconds * 1000 }
  const pending = new Map(),
    waiting = new Map()
  // Only publish display fields to the dashboard.
  Object.defineProperties(session, {
    pending: { value: pending },
    earlyTests: { value: new Map() },
    waiting: { value: waiting },
    timer: { value: setTimeout(() => stop("Time limit reached"), options.seconds * 1000) },
  })
  active = session
  try {
    const { frameTree } = await command(tabId, "Page.getFrameTree")
    if (Faultline.target(frameTree.frame.url).origin !== origin)
      throw Error("Page changed. Reopen Faultline.")
    await command(tabId, "Page.enable")
    await command(tabId, "Network.enable")
    if (options.mode !== "watch") {
      const patterns = ["XHR", "Fetch"].map((resourceType) => ({
        resourceType,
        urlPattern: origin + "/*",
        requestStage: "Request",
      }))
      await command(tabId, "Fetch.enable", { patterns })
    }
    if (active !== session) throw Error("Tab disconnected.")
    rows = []
    await chrome.action.setBadgeText({ text: "ON" })
    await save()
  } catch (error) {
    if (active === session) await stop("Could not start")
    throw error
  }
}

async function intercept(session, event) {
  const { tabId, mode, delay, status, pending, waiting } = session
  const { requestId, networkId } = event
  const send = (method, params) => command(tabId, "Fetch." + method, { requestId, ...params })
  try {
    if (!Faultline.matches(session, event)) return await send("continueRequest")
    const row = pending.get(networkId)
    // Chrome may pause a request before reporting its Network event.
    if (row) row.test = Faultline.describe(session)
    else if (networkId) session.earlyTests.set(networkId, Faultline.describe(session))
    if (mode === "delay" || mode === "timeout") {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, mode === "delay" ? delay : 3000)
        waiting.set(requestId, () => {
          clearTimeout(timer)
          resolve()
        })
      })
      waiting.delete(requestId)
      if (active !== session) return
    }
    if (mode === "delay") await send("continueRequest")
    else if (mode === "http")
      await send("fulfillRequest", {
        responseCode: status,
        responseHeaders: [
          { name: "Content-Type", value: "application/json" },
          { name: "Cache-Control", value: "no-store" },
        ],
        body: btoa(JSON.stringify({ error: "Faultline test", status })),
      })
    else
      await send("failRequest", { errorReason: mode === "timeout" ? "TimedOut" : "InternetDisconnected" })
  } catch {
    // A cancelled fetch can disappear before its delay expires.
    await send("continueRequest").catch(() => {})
  }
}

function finish(session, event, response) {
  const row = session.pending.get(event.requestId)
  if (!row) return
  session.pending.delete(event.requestId)
  row.ms = Math.max(0, Math.round((event.timestamp - row.start) * 1000))
  delete row.start
  row.bytes = event.encodedDataLength ?? response?.encodedDataLength ?? null
  row.status = response?.status ?? row.status
  row.error = event.errorText?.match(/^net::ERR_[A-Z_]+$/)?.[0] || (event.errorText ? "Network error" : "")
  rows.push(row)
  if (rows.length > 1000) rows.shift()
  if (!flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = null
      save()
    }, 150)
}

chrome.debugger.onEvent.addListener(({ tabId }, method, event) => {
  const session = active
  if (!session || session.tabId !== tabId) return
  if (method === "Page.frameNavigated" && !event.frame.parentId) {
    if (new URL(event.frame.url).origin !== session.origin) stop("Left the selected site")
    return
  }
  if (method === "Fetch.requestPaused") return intercept(session, event)
  const { pending, origin } = session
  const id = event.requestId
  if (method === "Network.requestWillBeSent") {
    if (event.redirectResponse) finish(session, event, event.redirectResponse)
    const { url, method: verb } = event.request
    if (!url.startsWith(origin + "/")) return
    pending.set(id, {
      ...Faultline.target(url),
      method: verb,
      type: event.type || "Other",
      time: Math.round(event.wallTime * 1000),
      start: event.timestamp,
      status: 0,
      test: session.earlyTests.get(id) || "",
    })
    session.earlyTests.delete(id)
  } else if (method === "Network.responseReceived") {
    const row = pending.get(id)
    if (row) row.status = event.response.status
  } else if (method === "Network.loadingFinished" || method === "Network.loadingFailed") {
    finish(session, event)
  }
})
chrome.debugger.onDetach.addListener(({ tabId }) => {
  if (active?.tabId === tabId) stop("Debugger disconnected", true)
})
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || busy) {
    reply({ error: "Please try again." })
    return
  }
  busy = true
  ready
    .then(async () => {
      if (message.action === "start") await start(message)
      else if (message.action === "stop") await stop("Stopped")
      else if (message.action === "clear" && !active) {
        rows = []
        await save()
      } else throw Error("Stop recording before clearing.")
    })
    .then(
      () => reply({ ok: true }),
      (e) => reply({ error: e.message }),
    )
    .finally(() => {
      busy = false
    })
  return true
})
