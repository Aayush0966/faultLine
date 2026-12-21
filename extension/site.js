// Commit a completed report and clear its checkpoint atomically.
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open("faultline-sites", 1)
  request.onupgradeneeded = () => request.result.createObjectStore("sites")
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
async function storage(fn) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction("sites", "readwrite")
    const request = fn(tx.objectStore("sites"))
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error)
  })
}
const start = new URLSearchParams(location.hash.slice(1)).get("url")
let controller, grantedHost
function error(e) {
  $("#error").textContent = e.message || "Could not read browser storage."
}
function settings(url) {
  $("#title").textContent = "Scan a site"
  $("#stage").textContent = "Whole-site scan"
  $("#tools").hidden = $("#report").hidden = $("#busy").hidden = true
  $("#setup").hidden = false
  $("#url").value = url || ""
  $("#start").disabled = !url
  if (url) {
    const host = Faultline.hostPattern(new URL(url).origin)
    api.permissions.contains({ origins: [host] }).then((yes) => {
      grantedHost = yes ? host : null
    })
  }
  $("#summary").textContent = url
    ? "Discover routes and compare them with your previous scan."
    : "Open Faultline on a website and choose Whole-site scan."
}
async function historyList() {
  const keys = await storage((store) => store.getAllKeys())
  $("#history").replaceChildren()
  $("#forget").hidden = !keys.length
  $("#resume").hidden = true
  for (const key of keys) {
    const item = await storage((store) => store.get(key))
    if (!item) continue
    if (key === "paused") {
      $("#resume").textContent =
        "Resume " + new URL(item.start).host + " · " + item.pages.length + " checked"
      $("#resume").hidden = false
      $("#resume").onclick = () => launch(item)
      continue
    }
    const b = node("button", item.start)
    b.append(node("small", item.pages.length + " pages · " + new Date(item.finished).toLocaleDateString()))
    b.onclick = () => display(item)
    $("#history").append(b)
  }
  if (!$("#history").children.length)
    $("#history").textContent = "Your latest report for each start page will appear here."
}
function display(report) {
  showReport(report)
  $("#again").onclick = () => {
    settings(report.start)
    historyList().catch(error)
  }
}
$("#forget").onclick = async () => {
  if (!confirm("Delete saved site scans and paused progress from this browser?")) return
  await storage((store) => store.clear())
  await historyList()
}
async function launch(state) {
  $("#error").textContent = ""
  try {
    const origin = new URL(state.start).origin
    const origins = [Faultline.hostPattern(origin)]
    // Request only the selected host, synchronously from the button's user gesture.
    if (grantedHost !== origins[0] && !(await api.permissions.request({ origins })))
      throw Error("Allow access to this site to inspect linked pages.")
    await navigator.locks.request("faultline-site", { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error("A scan is already running in another tab.")
      const prior = await storage((store) => store.get(state.start))
      const paused = await storage((store) => store.get("paused"))
      if (paused && paused.started !== state.started && !confirm("Replace the paused scan with a new one?"))
        return
      controller = new AbortController()
      const signal = controller.signal
      const save = (s) => storage((store) => store.put(s, "paused"))
      $("#setup").hidden = true
      $("#busy").hidden = false
      $("#summary").textContent = state.start
      $("#count").textContent = "Discovering pages…"
      $("#meter").removeAttribute("value")
      $("#progress").textContent = "Checking sitemap.xml"
      $("#cancel").disabled = false
      try {
        await save(state)
        if (!(await SiteBrowser.prepare(origin))) state.notes.push("Console monitoring unavailable.")
        if (!state.discovered) {
          try {
            await SiteScan.bounded(
              (s) => SiteBrowser.sitemap(state, s),
              Math.min(10000, state.timeout * 1000),
              signal,
            )
          } catch {
            signal.throwIfAborted()
            state.notes.push("Sitemap timed out. Following links.")
          }
          state.discovered = true
          await save(state)
        }
        await SiteScan.crawl(state, SiteBrowser.visit, save, signal, (batch) => {
          $("#meter").max = state.queue.length
          $("#meter").value = state.pages.length
          $("#count").textContent =
            state.pages.length + " of " + state.queue.length + " checked · " + state.limit + " max"
          $("#progress").textContent = batch.map((job) => new URL(job.url).pathname).join(" · ")
        })
        signal.throwIfAborted()
        const report = SiteScan.summarize(state, prior)
        await storage((store) => {
          store.put(report, state.start)
          store.delete("paused")
        })
        display(report)
      } catch (e) {
        if (signal.aborted) {
          await storage((store) => store.delete("paused"))
          $("#error").textContent = "Scan cancelled. Previous reports are unchanged."
        } else error(e)
        settings(state.start)
        await historyList()
      } finally {
        controller = null
        await SiteBrowser.release()
      }
    })
  } catch (e) {
    error(e)
  }
}
$("#cancel").onclick = () => {
  $("#cancel").disabled = true
  controller?.abort()
}
addEventListener("pagehide", () => {
  if (controller) SiteBrowser.release()
})
$("#run").onsubmit = (e) => {
  e.preventDefault()
  try {
    launch(
      SiteScan.setup(
        $("#url").value,
        $("#limit").valueAsNumber,
        $("#parallel").valueAsNumber,
        $("#timeout").valueAsNumber,
      ),
    )
  } catch (e) {
    error(e)
  }
}
settings(start && SiteScan.route(start, start))
historyList().catch(error)
