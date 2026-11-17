const $ = (selector) => document.querySelector(selector)
const firefox = location.protocol === "moz-extension:"
const ext = firefox || location.protocol === "chrome-extension:"
const api = firefox ? globalThis.browser : globalThis.chrome
const paths = {
  scan: "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m0-3h18",
  moon: "M21 13A9 9 0 1 1 11 3a8 8 0 0 0 10 10Z",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0",
  next: "M4 12h16m-6-6 6 6-6 6",
  arrow: "M5 19 19 5M6 5h13v13",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  upload: "M12 15V3m-5 5 5-5 5 5M4 15v5h16v-5",
  watch: "M2 12h5l3-9 4 18 3-9h5",
  delay: "M3 18a10 10 0 1 1 18 0H3ZM12 14l5-6M7 10l1 1",
  http: "M10 4q2-3 4 0l8 14q1 3-2 3H4q-3 0-2-3zM12 9v5m0 3v.1",
  timeout: "M5 3h14M5 21h14M7 3v4q0 2 5 5 5 3 5 5v4M17 3v4q0 2-5 5-5 3-5 5v4",
  offline: "M3 3l18 18M2 8l3-2m5-1Q17 4 22 8M5 12q1-2 4-2m6 0 4 2M9 16q3-2 6 0M12 20h.1",
  close: "M6 6l12 12M6 18 18 6",
  search: "M17 17l5 5M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  trash: "M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 4v7m4-7v7",
  copy: "M9 9h12v12H9ZM5 15H3V3h12v2",
  grid: "M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z",
  file: "M6 3h8l5 5v13H6zM14 3v6h5m-9 4h5m-5 4h3",
  play: "M6 4l13 8-13 8Z",
  stop: "M5 5h14v14H5Z",
  lock: "M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
}
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  const path = document.createElementNS(svg.namespaceURI, "path")
  svg.setAttribute("viewBox", "0 0 24 24")
  svg.setAttribute("aria-hidden", "true")
  path.setAttribute("d", paths[name])
  svg.append(path)
  return svg
}
function theme(value) {
  document.documentElement.dataset.theme = value
  const toggle = $("#theme")
  const dark = value === "dark"
  toggle.replaceChildren(icon(dark ? "sun" : "moon"))
  toggle.title = dark ? "Use light theme" : "Use dark theme"
  toggle.setAttribute("aria-label", toggle.title)
}
document.querySelectorAll("[data-icon]").forEach((el) => el.prepend(icon(el.dataset.icon)))
let initial = "dark"
try {
  initial = localStorage.theme || initial
} catch {}
theme(initial)
$("#theme").onclick = () => {
  theme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")
  try {
    localStorage.theme = document.documentElement.dataset.theme
  } catch {}
}
addEventListener("storage", (e) => {
  if (e.key === "theme") theme(e.newValue)
})
function countdown(session) {
  const s = Math.max(0, Math.ceil((session.end - Date.now()) / 1000))
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0")
}
async function request(action, extra = {}) {
  const result = await api.runtime.sendMessage({ action, ...extra })
  if (result?.error) throw Error(result.error)
}

const firefoxInstall = $("#firefox-install")
if (firefoxInstall && navigator.userAgent.includes("Firefox/")) firefoxInstall.open = true

if ($("#selfCheck"))
  $("#selfCheck").onclick = () => {
    try {
      sessionStorage.setItem("pageCheck", JSON.stringify(scanPage(location.origin)))
      location.assign("extension/check.html")
    } catch {
      $("#checkError").hidden = false
      $("#checkError").textContent = "Allow session storage to check this page."
    }
  }
