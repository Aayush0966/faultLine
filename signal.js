// A decorative line study. The separate strip underneath reads actual navigation timings.
const signal = $(".scope canvas"),
  ctx = signal.getContext("2d"),
  motion = $("#motion")
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
let paused = reduced.matches,
  visible = true,
  frame,
  t = 0,
  last = 0
function draw() {
  const ink = getComputedStyle(signal).color
  ctx.clearRect(0, 0, 1440, 260)
  ctx.strokeStyle = ink
  for (let n = 0; n < 46; n++) {
    const z = n / 45
    ctx.beginPath()
    for (let x = 0; x <= 1440; x += 3) {
      const u = x / 1440,
        offset = u + 0.045 * z
      const amplitude = 24 + 75 * Math.pow(Math.sin(3 * Math.PI * offset + t * 0.35), 4)
      const y =
        140 + 52 * (z - 0.5) + amplitude * Math.sin(offset * 12 + t + z * 2.3) * Math.cos(u * 4 - t * 0.23)
      ctx.lineTo(x, y)
    }
    ctx.globalAlpha = 0.15 + 0.62 * z
    ctx.lineWidth = 0.9
    ctx.stroke()
  }
}
function loop(now) {
  if (now - last > 40) {
    t += Math.min(now - last, 60) * 0.00042
    last = now
    draw()
  }
  frame = requestAnimationFrame(loop)
}
function update() {
  cancelAnimationFrame(frame)
  motion.textContent = paused ? "Play motion" : "Pause motion"
  draw()
  if (!paused && visible && !document.hidden) frame = requestAnimationFrame(loop)
}
signal.width = 2880
signal.height = 520
ctx.scale(2, 2)
motion.onclick = () => {
  paused = !paused
  update()
}
reduced.onchange = () => {
  paused = reduced.matches
  update()
}
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting
  update()
}).observe(signal)
new MutationObserver(update).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme"],
})
document.addEventListener("visibilitychange", update)
update()
function readings() {
  const nav = performance.getEntriesByType("navigation")[0]
  const paint = performance.getEntriesByName("first-contentful-paint", "paint")[0]
  const seconds = (ms) => (ms ? (ms / 1000).toFixed(2) + " s" : "—")
  $("#paint").textContent = seconds(paint?.startTime)
  $("#load").textContent = seconds(nav?.loadEventEnd)
  $("#resources").textContent = performance.getEntriesByType("resource").length
}
window.addEventListener("pageshow", () => setTimeout(readings, 200))
for (const link of document.querySelectorAll("[data-browser]"))
  link.onclick = () => {
    $("#" + link.dataset.browser + "-install").open = true
  }
