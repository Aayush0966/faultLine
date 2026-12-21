// Project a mesh of ridges, back to front. Render once per theme, then let CSS move the whole layer.
function drawRange(canvas, dark) {
  const ctx = canvas.getContext("2d")
  const paper = dark ? "#101923" : "#f8fafc"
  const ink = dark ? "121,177,255" : "10,63,159"
  const density = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = 1100 * density
  canvas.height = 650 * density
  ctx.scale(density, density)
  const hill = (x, z, cx, cz, w, d, h) =>
    h * Math.exp(-Math.pow(Math.hypot((x - cx) / w, (z - cz) / d), 1.38))
  const { sin, cos } = Math
  function elevation(x, z) {
    const u = x + 17 * sin(z * 0.033 + x * 0.011) + 8 * cos(z * 0.078 - x * 0.018)
    const v = z + 14 * cos(x * 0.028) + 6 * sin(x * 0.074 + z * 0.06)
    const height =
      hill(u, v, 742, 125, 152, 100, 355) +
      hill(u, v, 972, 226, 135, 95, 265) +
      hill(u, v, 483, 182, 122, 110, 196) +
      hill(u, v, 690, 338, 177, 92, 174) +
      hill(u, v, 358, 372, 160, 110, 104)
    return (
      height * (1 + 0.032 * cos(u * 0.046 + v * 0.013) + 0.017 * sin(u * 0.082 - v * 0.051)) +
      9 * sin(x * 0.024 + z * 0.036) +
      11 * cos(x * 0.012 - z * 0.022)
    )
  }
  let prev
  for (let z = 0; z <= 570; z += 4) {
    const row = []
    for (let i = -65; i <= 190; i++) {
      const x = i * 7 + 0.65 * z
      row.push([x, 367 + z * 0.8 - elevation(x, z)])
    }
    ctx.beginPath()
    for (const [x, y] of row) ctx.lineTo(x, y)
    ctx.lineTo(1250, 950)
    ctx.lineTo(-100, 950)
    ctx.fillStyle = paper
    ctx.fill()
    ctx.globalAlpha = 0.18 * (1 + Math.sin(z * 0.041)) * Math.min(1, z / 130)
    ctx.fillStyle = dark ? "#3e71af" : "#93baff"
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = "rgba(" + ink + "," + Math.min(0.96, 0.14 + z / 189) + ")"
    ctx.lineWidth = 0.95
    ctx.stroke()
    if (prev) {
      ctx.beginPath()
      for (let j = 0; j < row.length; j++) {
        ctx.moveTo(...row[j])
        ctx.lineTo(...prev[j])
      }
      ctx.strokeStyle = "rgba(" + ink + "," + Math.min(0.48, 0.06 + z / 360) + ")"
      ctx.lineWidth = 0.7
      ctx.stroke()
    }
    prev = row
  }
}

// Mount the survey markers with actual timings from this navigation.
const canvas = $(".map canvas")
function paintMap() {
  drawRange(canvas, document.documentElement.dataset.theme === "dark")
}
paintMap()
new MutationObserver(paintMap).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme"],
})
function readings() {
  const nav = performance.getEntriesByType("navigation")[0]
  const paint = performance.getEntriesByName("first-contentful-paint", "paint")[0]
  const seconds = (ms) => (ms ? (ms / 1000).toFixed(2) + " s" : "—")
  $("#paint").textContent = seconds(paint?.startTime)
  $("#load").textContent = seconds(nav?.loadEventEnd)
  $("#resources").textContent = performance.getEntriesByType("resource").length
}
window.addEventListener("pageshow", () => setTimeout(readings, 200))
for (const link of document.querySelectorAll("[data-browser]")) {
  link.onclick = () => {
    $("#" + link.dataset.browser + "-install").open = true
  }
}
