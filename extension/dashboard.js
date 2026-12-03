const { issue, advice, slow, large } = Faultline
const pageSize = 50
let session = {},
  imported = false
let rows = [],
  active,
  reason = "",
  filter = "All",
  page = 0
const text = (selector, value) => ($(selector).textContent = value)
const number = (n) => n.toLocaleString()
const duration = (n) => (n == null ? "—" : number(n) + " ms")
const size = (n) =>
  n == null
    ? "—"
    : n < 1024
      ? n + " B"
      : n < large
        ? (n / 1024).toFixed(1) + " KiB"
        : (n / large).toFixed(2) + " MiB"
const timestamp = (r) => (r.time == null ? "Unknown" : new Date(r.time).toISOString())
const address = (r) => r.origin + r.path
const status = (r) => r.status || "Failed"
function element(tag, value, cls) {
  const el = document.createElement(tag)
  el.textContent = value
  if (cls) el.className = cls
  return el
}
function accepts(r, key) {
  if (key === "Slow") return !r.test && r.ms >= slow
  if (key === "Large") return !r.test && r.bytes >= large
  return key === "All" || issue(r) === key
}
function showRows() {
  const q = $("#query").value.trim().toLowerCase(),
    order = $("#order").value
  const visible = rows.filter(
    (r) =>
      accepts(r, filter) &&
      [address(r), r.method, r.type, r.status, r.error, r.test].join(" ").toLowerCase().includes(q),
  )
  const stats = Faultline.latency(visible)
  $("#latency").hidden = !stats
  if (stats)
    text(
      "#latency",
      "Median " +
        duration(stats.median) +
        "   ·   P95 " +
        duration(stats.p95) +
        "   ·   Slowest " +
        duration(stats.worst) +
        "   ·   " +
        number(stats.count) +
        " timed, excluding tests",
    )
  visible
    .reverse()
    .sort((a, b) =>
      order === "latest" ? (b.time || 0) - (a.time || 0) : (b[order] ?? -1) - (a[order] ?? -1),
    )
  page = Math.max(0, Math.min(page, Math.ceil(visible.length / pageSize) - 1))
  const from = page * pageSize,
    to = Math.min(visible.length, from + pageSize)
  $("#prev").disabled = page === 0
  $("#next").disabled = to >= visible.length
  text(
    "#range",
    visible.length ? from + 1 + "–" + to + " of " + number(visible.length) : "No matching requests",
  )
  const max = Math.max(1, ...visible.map((r) => r.ms))
  const fragment = document.createDocumentFragment()
  for (const r of visible.slice(from, to)) {
    const btn = element("button", "", "entry")
    const path = element("span", r.origin.slice(r.origin.indexOf("//") + 2) + r.path, "route")
    path.title = address(r)
    const ms = element("span", duration(r.ms), "ms")
    ms.style.setProperty("--pct", (r.ms / max) * 100 + "%")
    const flag = issue(r)
    btn.append(
      element("span", r.method),
      path,
      element("span", status(r)),
      ms,
      element("span", size(r.bytes)),
      element("span", flag, "flag " + flag),
    )
    btn.onclick = () => details(r)
    fragment.append(btn)
  }
  $("#list").replaceChildren(fragment)
}
function details(r) {
  const title = r.method + " " + address(r)
  text("#category", issue(r) + " · " + r.type)
  text("#endpoint", title)
  const fields = {
    Status: status(r),
    Started: timestamp(r),
    Duration: duration(r.ms),
    Size: size(r.bytes),
    Error: r.error,
    Test: r.test,
  }
  const info = Object.entries(fields).filter(([, v]) => v)
  $("#info").replaceChildren(...info.flatMap(([k, v]) => [element("dt", k), element("dd", v)]))
  text("#advice", advice(r))
  text("#copied", "")
  $("#copy").onclick = async () => {
    const summary = [title, ...info.map(([k, v]) => k + ": " + v), "", advice(r)].join("\n")
    try {
      await navigator.clipboard.writeText(summary)
      text("#copied", "Copied to clipboard.")
    } catch {
      text("#copied", "Clipboard unavailable. Select the details above to copy.")
    }
  }
  $("#detail").showModal()
}
function clock() {
  if (active) text("#source", "Recording · " + Faultline.describe(active) + " · " + countdown(active))
}
function render() {
  const any = !!rows.length
  const hosts = new Set(rows.map((r) => r.origin))
  $("#results").hidden = !any
  $("#empty").hidden = any
  $("#har").hidden = $("#export").hidden = !any
  $("#clear").hidden = !any || !!active

  $("#back").hidden = !imported
  $("#browse").hidden = !!active
  $("#import").hidden = !any || !!active
  $("#stop").hidden = $("#dot").hidden = !active
  text("#source", imported ? "Imported report" : reason || "Network")
  clock()
  text(
    "#title",
    active?.origin ||
      (hosts.size === 1 ? rows[0].origin : any ? hosts.size + " origins" : "Network dashboard"),
  )
  text(
    "#subtitle",
    active
      ? active.mode === "watch"
        ? "Monitoring same-origin traffic"
        : "Testing GET requests starting with " + active.path
      : imported
        ? "Local file · only in this tab"
        : any
          ? "Last recording · up to 1,000 requests"
          : "Inspect requests and pinpoint failures in your browser.",
  )
  if (!any) {
    text("#emptyTitle", active ? "Listening for requests…" : "Ready to record")
    text(
      "#tip",
      active
        ? "Return to the selected tab and reload or repeat a user action."
        : "Open your site, click Faultline and start monitoring. Or drop a HAR or Faultline JSON file here to review a previous session.",
    )
  }
  if (!any) return
  text("#total", number(rows.length))
  for (const [selector, key] of [
    ["#failures", "Failed"],
    ["#slow", "Slow"],
    ["#large", "Large"],
    ["#tested", "Test"],
  ])
    text(selector, number(rows.filter((r) => accepts(r, key)).length))
  showRows()
}
function select(key) {
  filter = key
  for (const button of $("#metrics").children)
    button.setAttribute("aria-pressed", key === button.dataset.filter)
  page = 0
  showRows()
}
function reset() {
  $("#query").value = ""
  $("#order").value = "latest"
  select("All")
  $("#detail").close()
  $("#copy").onclick = null
  $("#info").replaceChildren()
  text("#endpoint", "")
  text("#error", "")
}
for (const button of $("#metrics").children) button.onclick = () => select(button.dataset.filter)
$("#query").oninput = $("#order").onchange = () => select(filter)
$("#prev").onclick = () => {
  page--
  showRows()
}
$("#next").onclick = () => {
  page++
  showRows()
}
$("#help").onclick = () => $("#guide").showModal()
$("#har").onclick = () => download(true)
$("#export").onclick = () => download(false)
function download(asHar) {
  const blob = new Blob([JSON.stringify(asHar ? har(rows) : { faultline: 1, rows })], {
    type: "application/json",
  })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = "faultline-" + Date.now() + (asHar ? ".har" : ".json")
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
const fail = (e) => text("#error", e.message)
$("#clear").onclick = () => $("#confirm").showModal()
$("#confirm").onclose = () => {
  if ($("#confirm").returnValue !== "yes") return
  $("#confirm").returnValue = ""
  if (imported) backToSession()
  else request("clear").catch(fail)
}
function backToSession() {
  imported = false
  update(session, true)
}
function update(report = {}, force = false) {
  session = report
  // A recording started from the popup takes priority over an imported file.
  if (imported && !report.active) return
  const fresh =
    force || imported || !report.rows?.length || (active?.end !== report.active?.end && report.active)
  imported = false
  ;({ rows = [], active, reason } = report)
  if (fresh) reset()
  render()
}
async function read(file) {
  if (!file) return
  if (active) return fail(Error("Stop recording before importing a file."))
  try {
    if (file.size > 25 * 1024 * 1024) throw Error("Report exceeds 25 MiB.")
    const parsed = Faultline.parseReport(JSON.parse(await file.text()))
    if (active) throw Error("Stop recording before importing a file.")
    imported = true
    rows = parsed
    reset()
    render()
  } catch (e) {
    fail(e instanceof SyntaxError ? Error("Invalid JSON. Choose a HAR or Faultline export.") : e)
  }
}
$("#stop").onclick = () => request("stop").catch(fail)
$("#back").onclick = backToSession
api.storage.session.onChanged.addListener(({ report }) => {
  if (report) update(report.newValue)
})
api.storage.session
  .get("report")
  .then((data) => update(data.report))
  .catch(fail)
setInterval(clock, 500)
$("#browse").onclick = $("#import").onclick = () => $("#file").click()
$("#file").onchange = (e) => {
  read(e.target.files[0])
  e.target.value = ""
}
document.ondragover = (e) => {
  e.preventDefault()
  document.body.classList.add("hovering")
}
document.ondragleave = () => document.body.classList.remove("hovering")
document.ondrop = (e) => {
  e.preventDefault()
  document.body.classList.remove("hovering")
  read(e.dataTransfer.files[0])
}
