const glass = $(".glass")
const features = document.querySelectorAll("#checks details")
const controls = document.querySelectorAll("[data-index]")
function activate(index) {
  glass.dataset.active = String(index)
  for (const control of controls)
    control.setAttribute("aria-pressed", control.dataset.index === String(index))
  features[index].open = true
}
for (const control of controls) {
  control.onclick = () => activate(Number(control.dataset.index))
  control.onkeydown = (e) => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return
    e.preventDefault()
    const i = (Number(control.dataset.index) + (e.key === "ArrowRight" ? 1 : 2)) % 3
    control.parentElement.querySelector('[data-index="' + i + '"]').focus()
    activate(i)
  }
}
document.querySelectorAll(".sheet").forEach((sheet, i) => {
  sheet.onclick = () => activate(i)
})
activate(0)
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
glass.onpointermove = (e) => {
  if (reduced.matches || e.pointerType === "touch") return
  const rect = glass.getBoundingClientRect()
  glass.style.setProperty("--move", ((e.clientX - rect.left) / rect.width - 0.5) * 22 + "px")
  glass.style.setProperty("--lifted", ((e.clientY - rect.top) / rect.height - 0.5) * 16 + "px")
}
glass.onpointerleave = () => {
  glass.style.removeProperty("--move")
  glass.style.removeProperty("--lifted")
}
function separate() {
  const progress = Math.min(1, scrollY / Math.max(1, glass.clientHeight))
  glass.style.setProperty(
    "--scroll",
    reduced.matches ? "0px" : -progress * glass.clientHeight * 0.07 + "px",
  )
}
addEventListener("scroll", separate, { passive: true })
reduced.onchange = () => {
  glass.onpointerleave()
  separate()
}
$("#showRunner").onclick = () => {
  $("#runner-install").open = true
}
for (const link of document.querySelectorAll("[data-browser]"))
  link.onclick = () => {
    $("#" + link.dataset.browser + "-install").open = true
  }
addEventListener("pageshow", () =>
  setTimeout(() => {
    const nav = performance.getEntriesByType("navigation")[0]
    const paint = performance.getEntriesByName("first-contentful-paint", "paint")[0]
    const seconds = (ms) => (ms ? (ms / 1000).toFixed(2) + " s" : "—")
    $("#paint").textContent = seconds(paint?.startTime)
    $("#load").textContent = seconds(nav?.loadEventEnd)
    $("#resources").textContent = performance.getEntriesByType("resource").length
  }, 200),
)
