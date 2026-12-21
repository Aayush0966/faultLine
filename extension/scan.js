// This function runs in the selected document's isolated extension world, without external dependencies.
function scanPage(expectedOrigin) {
  if (location.origin !== expectedOrigin || !/^https?:$/.test(location.protocol)) return null

  function buffered(type) {
    if (!globalThis.PerformanceObserver?.supportedEntryTypes?.includes(type)) return null
    const observer = new PerformanceObserver(() => {})
    try {
      observer.observe({ type, buffered: true })
      return observer.takeRecords()
    } catch {
      return null
    } finally {
      observer.disconnect()
    }
  }
  function shiftScore(entries) {
    if (!entries) return null
    let peak = 0,
      total = 0,
      start = 0,
      last = 0
    for (const entry of entries) {
      if (entry.hadRecentInput) continue
      const t = entry.startTime
      if (!total || t - last >= 1000 || t - start >= 5000) {
        start = t
        total = 0
      }
      last = t
      total += entry.value
      peak = Math.max(peak, total)
    }
    return Math.round(peak * 1000) / 1000
  }
  const ms = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : null)
  const nav = performance.getEntriesByType("navigation")[0]
  const lcp = buffered("largest-contentful-paint")?.at(-1)
  const timing = {
    ttfb: ms(nav?.responseStart || null),
    fcp: ms(performance.getEntriesByName("first-contentful-paint", "paint")[0]?.startTime),
    lcp: ms(lcp?.startTime),
    cls: shiftScore(buffered("layout-shift")),
    load: ms(nav?.loadEventEnd || null),
  }
  const resources = []
  for (const r of performance.getEntriesByType("resource")) {
    if (!/^https?:\/\//i.test(r.name) || !(r.duration >= 0)) continue
    const url = new URL(r.name)
    const detail = r.responseStart > 0 && r.responseStart >= r.startTime && r.responseEnd >= r.responseStart
    resources.push({
      address: (url.origin === location.origin ? "" : url.origin) + url.pathname.slice(0, 300),
      kind: r.initiatorType,
      duration: ms(r.duration),
      wait: detail ? ms(r.responseStart - r.startTime) : null,
      download: detail ? ms(r.responseEnd - r.responseStart) : null,
      bytes: r.transferSize > 0 ? r.transferSize : null,
    })
  }
  resources.sort((a, b) => b.duration - a.duration)

  const root = document.documentElement
  const width = root.clientWidth
  const overflow = Math.max(0, root.scrollWidth - width)
  const findings = []
  let total = 0
  function add(node, key, detail) {
    total++
    if (findings.length >= 40) return
    // Use structure only. IDs, class names and visible text can contain personal data.
    let selector = ""
    for (let el = node; el && el !== root; el = el.parentElement) {
      let n = 1
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) n++
      selector = " > " + CSS.escape(el.localName) + ":nth-child(" + n + ")" + selector
    }
    findings.push({ key, detail, selector: "html" + selector, tag: node.localName })
  }
  function outsideContainer(el, rect) {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const style = getComputedStyle(p)
      if (style.overflowX !== "visible" || style.contain.includes("paint")) return false
      const box = p.getBoundingClientRect()
      if (box.right + scrollX > width + 1 && box.right >= rect.right - 1) return false
    }
    return true
  }
  const nodes = document.body.getElementsByTagName("*")
  const checked = Math.min(nodes.length, 3000)
  for (let i = 0; i < checked; i++) {
    const el = nodes[i]
    if (!(el instanceof HTMLElement) || el.hidden) continue
    const rect = el.getBoundingClientRect()
    if (
      el instanceof HTMLImageElement &&
      el.complete &&
      el.currentSrc &&
      !el.naturalWidth &&
      el.getClientRects().length
    ) {
      add(el, "broken", "The requested image did not decode.")
      continue
    }
    if (rect.width < 1 || rect.height < 1) continue
    const style = getComputedStyle(el)
    if (style.visibility !== "visible" || style.opacity === "0") continue
    if (
      overflow > 1 &&
      rect.right + scrollX > width + 1 &&
      style.position !== "fixed" &&
      outsideContainer(el, rect)
    ) {
      add(el, "overflow", Math.ceil(rect.right + scrollX - width) + " px past the right edge.")
    }
    if (
      el.childElementCount === 0 &&
      el.clientWidth &&
      el.scrollWidth > el.clientWidth + 2 &&
      ["hidden", "clip"].includes(style.overflowX) &&
      style.textOverflow !== "ellipsis" &&
      el.textContent.trim()
    ) {
      add(el, "clip", Math.round(el.scrollWidth - el.clientWidth) + " px of content hidden horizontally.")
    }
    if (el instanceof HTMLImageElement) {
      if (
        !el.hasAttribute("alt") &&
        el.getAttribute("aria-hidden") !== "true" &&
        !["presentation", "none"].includes(el.getAttribute("role"))
      )
        add(el, "alt", "No alt attribute.")
      if (
        el.naturalWidth > 2 * rect.width * devicePixelRatio &&
        el.naturalWidth >= 800 &&
        style.objectFit !== "cover"
      )
        add(
          el,
          "pixels",
          el.naturalWidth + " px source displayed at " + Math.round(rect.width) + " CSS px.",
        )
    }
    if (
      el.matches("button, [role=button], input[type=submit]") &&
      !el.disabled &&
      rect.width < 24 &&
      rect.height < 24
    )
      add(el, "target", Math.round(rect.width) + " × " + Math.round(rect.height) + " CSS px.")
  }
  return {
    origin: location.origin,
    path: location.pathname.slice(0, 512),
    time: Date.now(),
    documentTime: performance.timeOrigin,
    width,
    height: root.clientHeight,
    timing,
    overflow,
    findings,
    total,
    checked,
    limited: nodes.length > checked,
    resources: resources.slice(0, 10),
    resourceCount: resources.length,
    slow: resources.filter((r) => r.duration >= 1000).length,
    large: resources.filter((r) => r.bytes >= 1048576).length,
  }
}

// Only outline an element in the document and viewport that produced the finding.
function locateElement({ origin, path, documentTime, width }, selector) {
  if (
    location.origin !== origin ||
    location.pathname.slice(0, 512) !== path ||
    performance.timeOrigin !== documentTime ||
    document.documentElement.clientWidth !== width
  )
    return false
  const el = document.querySelector(selector)
  if (!el || !el.getClientRects().length) return false
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  el.animate(
    [
      { outline: "3px solid #ff6539", outlineOffset: "3px" },
      { outline: "3px solid #ff6539", outlineOffset: "3px", offset: 0.85 },
      { outline: "3px solid transparent", outlineOffset: "3px" },
    ],
    3200,
  )
  return true
}

async function checkTab(tabId, origin) {
  const [frame] = await api.scripting.executeScript({ target: { tabId }, func: scanPage, args: [origin] })
  if (!frame?.result) throw Error("Page unavailable. Open Faultline on an HTTP or HTTPS website.")
  const check = { ...frame.result, tabId }
  await api.storage.session.set({ check })
  return check
}
if (typeof module !== "undefined") module.exports = { scanPage, locateElement }
