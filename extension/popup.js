let tab,
  origin,
  active,
  mode = "watch",
  count = 0
for (const [key, label] of Object.entries(Faultline.modes)) {
  const button = document.createElement("button")
  button.type = "button"
  button.dataset.mode = key
  button.append(icon(key), label)
  button.onclick = () => choose(key)
  $("#modes").append(button)
}
for (const code of Faultline.codes) $("#status").add(new Option("HTTP " + code, code))
$("#status").value = "500"
function choose(key) {
  mode = key
  for (const btn of $("#modes").children) btn.setAttribute("aria-pressed", btn.dataset.mode === key)
  $("#codes").hidden = key !== "http"
  $("#delays").hidden = key !== "delay"
  $("#scope").hidden = key === "watch"
  $("#path").disabled = key === "watch"
  const note =
    key === "watch"
      ? "Record this origin without changing traffic. Reload after starting to capture page load."
      : "Only matching same-origin GET calls via fetch or XHR. " +
        (key === "timeout" ? "Fails after 3 seconds. " : "") +
        "Use a test site you control."
  $("#hint").textContent = note + (count ? " Starting replaces the last report." : "")
  $("#start").replaceChildren(icon("play"), key === "watch" ? "Start monitoring" : "Start test")
}
function tick() {
  if (!active) return
  $("#left").textContent = countdown(active)
  $("#timer").value = Math.max(0, (active.end - Date.now()) / (active.seconds * 1000))
}
function render(report = {}) {
  active = report.active
  count = report.rows?.length || 0
  $("#state").textContent = active ? "Recording" : report.reason || "Selected tab"
  $("#host").textContent = active?.origin || origin || "No website selected"
  $("#setup").hidden = !!active || !origin
  $("#running").hidden = !active
  if (active) {
    $("#rule").textContent = Faultline.describe(active)
    $("#summary").textContent =
      count + " requests recorded" + (active.mode === "watch" ? "" : " · Path starts with " + active.path)
    tick()
  } else {
    choose(mode)
    if (!origin) $("#error").textContent = "Open an HTTP or HTTPS website and click Faultline again."
  }
}
async function send(action, extra) {
  $("#error").textContent = ""
  $("#start").disabled = $("#stop").disabled = true
  try {
    await request(action, extra)
  } catch (e) {
    $("#error").textContent = e.message
  } finally {
    $("#start").disabled = $("#stop").disabled = false
  }
}
$("#setup").onsubmit = (e) => {
  e.preventDefault()
  send("start", {
    tabId: tab.id,
    origin,
    options: {
      mode,
      path: mode === "watch" ? "/" : $("#path").value,
      seconds: +$("#duration").value,
      status: +$("#status").value,
      delay: +$("#delay").value,
    },
  })
}
$("#stop").onclick = () => send("stop")
$("#open").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") })
async function init() {
  ;[tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  try {
    origin = Faultline.target(tab.url).origin
  } catch {}
  chrome.storage.session.onChanged.addListener(({ report }) => {
    if (report) render(report.newValue)
  })
  render((await chrome.storage.session.get("report")).report)
  setInterval(tick, 500)
}
init().catch((e) => ($("#error").textContent = e.message))
