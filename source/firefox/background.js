// Firefox keeps this background page alive for the duration of a timed test.
let active = null
let rows = []
let flushTimer
let busy = false
const pending = new Map()
const waiting = new Map()
const network = browser.webRequest
let timer

function save(reason = "") {
  clearTimeout(flushTimer)
  flushTimer = null
  return browser.storage.session.set({ report: { active, rows, reason } })
}
function append(row) {
  rows.push(row)
  if (rows.length > 1000) rows.shift()
  if (!flushTimer) flushTimer = setTimeout(() => save(), 150)
}
function before(event) {
  const session = active
  if (!session || event.tabId !== session.tabId || !event.url.startsWith(session.origin + "/")) return
  const id = event.requestId
  const row = {
    ...Faultline.target(event.url),
    method: event.method,
    type: event.type,
    time: Math.round(event.timeStamp),
    bytes: null,
    status: 0,
    error: "",
    test: "",
  }
  pending.set(id, row)
  if (
    session.mode === "http" ||
    event.type !== "xmlhttprequest" ||
    !Faultline.matches(session, { request: event, resourceType: "XHR" })
  )
    return

  row.test = Faultline.describe(session)
  if (session.mode === "offline") return { cancel: true }
  return new Promise((resolve) => {
    const handle = setTimeout(
      () => {
        waiting.delete(id)
        resolve({ cancel: active === session && session.mode === "timeout" })
      },
      session.mode === "delay" ? session.delay : 3000,
    )
    waiting.set(id, () => {
      clearTimeout(handle)
      resolve({ cancel: false })
    })
  })
}
function finish(event) {
  const row = pending.get(event.requestId)
  if (!row || event.tabId !== active?.tabId) return
  pending.delete(event.requestId)
  waiting.get(event.requestId)?.()
  waiting.delete(event.requestId)
  row.ms = Math.max(0, Math.round(event.timeStamp - row.time))
  row.status = event.statusCode || 0
  row.error = event.error ? "Network error" : ""
  const length = event.responseHeaders?.find((h) => h.name.toLowerCase() === "content-length")?.value
  if (/^\d+$/.test(length) && Number.isSafeInteger(Number(length))) row.bytes = Number(length)
  append(row)
}

function stop(reason) {
  if (!active) return
  const session = active
  active = null
  clearTimeout(timer)
  network.onBeforeRequest.removeListener(before)
  network.onCompleted.removeListener(finish)
  network.onBeforeRedirect.removeListener(finish)
  network.onErrorOccurred.removeListener(finish)
  for (const release of waiting.values()) release()
  waiting.clear()
  pending.clear()
  const cleanup =
    session.mode === "http"
      ? browser.tabs.sendMessage(session.tabId, { action: "restore", end: session.end }).catch(() => {})
      : null
  return Promise.all([cleanup, browser.browserAction.setBadgeText({ text: "" }), save(reason)])
}
async function start(message) {
  if (active) throw Error("Stop the current session first.")
  const options = Faultline.config(message.options)
  const tab = await browser.tabs.get(message.tabId)
  if (!tab.active || !tab.url || Faultline.target(tab.url).origin !== message.origin)
    throw Error("The selected tab changed. Reopen Faultline.")
  const origin = message.origin
  const urls = [Faultline.hostPattern(origin)]
  if (!(await browser.permissions.contains({ origins: urls }))) throw Error("Site permission required.")
  const session = { tabId: tab.id, origin, ...options, end: Date.now() + options.seconds * 1000 }
  active = session
  try {
    const filter = { urls, tabId: tab.id }
    const blocking = ["delay", "timeout", "offline"].includes(options.mode)
    network.onBeforeRequest.addListener(before, filter, blocking ? ["blocking"] : [])
    network.onCompleted.addListener(finish, filter, ["responseHeaders"])
    network.onBeforeRedirect.addListener(finish, filter, ["responseHeaders"])
    network.onErrorOccurred.addListener(finish, filter)
    if (options.mode === "http") {
      await browser.tabs.executeScript(tab.id, { file: "http.js", runAt: "document_start" })
      const ok = await browser.tabs.sendMessage(tab.id, { action: "configure", session }, { frameId: 0 })
      if (!ok) throw Error("Could not activate HTTP testing on this page.")
    }
    if (session !== active) throw Error("The page changed. Reopen Faultline.")
    timer = setTimeout(() => stop("Time limit reached"), session.end - Date.now())
    rows = []
    await browser.browserAction.setBadgeText({ text: "ON" })
    await save()
  } catch (error) {
    if (active === session) await stop("Could not start")
    throw error
  }
}

browser.tabs.onRemoved.addListener((id) => {
  if (id === active?.tabId) stop("Tab closed")
})
browser.tabs.onUpdated.addListener((id, change, tab) => {
  if (id !== active?.tabId) return
  if (change.status === "loading" && active.mode === "http") return stop("HTTP test ended on navigation")
  if ((change.url || change.status === "complete") && !tab.url?.startsWith(active.origin + "/"))
    stop("Left the selected site")
})
browser.permissions.onRemoved.addListener(({ origins }) => {
  if (active && origins?.includes(Faultline.hostPattern(active.origin))) stop("Site permission removed")
})
browser.runtime.onMessage.addListener(async (message, sender) => {
  if (sender.id !== browser.runtime.id) return
  if (message.action === "httpResult") {
    if (
      active?.mode !== "http" ||
      sender.tab?.id !== active.tabId ||
      sender.frameId !== 0 ||
      message.end !== active.end ||
      typeof message.path !== "string" ||
      !message.path.startsWith(active.path)
    )
      return
    append({
      ...Faultline.target(active.origin + message.path),
      method: "GET",
      type: "Fetch",
      time: Date.now(),
      ms: 0,
      bytes: null,
      status: active.status,
      test: Faultline.describe(active),
      error: "",
    })
    return
  }
  if (!sender.url?.startsWith(browser.runtime.getURL("/")) || busy) return { error: "Please try again." }
  busy = true
  try {
    if (message.action === "start") await start(message)
    else if (message.action === "stop") await stop("Stopped")
    else if (message.action === "clear" && !active) {
      rows = []
      await save()
    } else throw Error("Stop recording before clearing.")
    return { ok: true }
  } catch (error) {
    return { error: error.message }
  } finally {
    busy = false
  }
})
