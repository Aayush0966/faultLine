const categories = [
  "Network",
  "Console errors",
  "Performance",
  "Accessibility",
  "SEO",
  "Security headers",
  "Broken links/assets",
  "Layout shift",
  "Mobile",
]

function clean(value) {
  const url = new URL(value)
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
    throw Error("Enter an HTTP or HTTPS URL without credentials.")
  return url.origin + url.pathname
}

function route(value, base) {
  try {
    const url = new URL(value, base)
    if (url.origin !== new URL(base).origin || url.search || !/^https?:$/.test(url.protocol)) return
    if (
      /\.(pdf|zip|jpe?g|png|webp|svg|avif|ico|gif|mp[34]|mov|ogg|woff2?|csv|docx?|xlsx?|xml|json|css|js)$/i.test(
        url.pathname,
      )
    )
      return
    if (
      /(?:^|\/)(?:log-?out|sign-?out|delete|remove|unsubscribe|destroy|revoke|checkout|reset-password|verify)(?:[/.]|$)/i.test(
        decodeURIComponent(url.pathname),
      )
    )
      return
    return clean(url)
  } catch {}
}

// Prefer the shortest path from the start page, even when a sitemap listed the route first.
// Unlinked sitemap entries remain separate branches under the starting URL.
function mapRoutes(pages, edges) {
  const indexed = new Map(pages.map((page) => [page.url, page]))
  const seen = new Set()
  for (const root of pages) {
    if (seen.has(root.url)) continue
    seen.add(root.url)
    root.from = ""
    const queue = [root.url]
    for (const parent of queue) {
      for (const child of edges.get(parent) || []) {
        if (seen.has(child) || !indexed.has(child)) continue
        indexed.get(child).from = parent
        seen.add(child)
        queue.push(child)
      }
    }
  }
}

function analyze(page) {
  const result = new Map()
  function add(n, priority, code, title, request = page.url, detail = "", device = "desktop") {
    const id = JSON.stringify([page.url, code, request, device])
    if (!result.has(id))
      result.set(id, {
        id,
        page: page.url,
        category: categories[n],
        priority,
        code,
        title,
        request,
        detail,
        device,
      })
  }
  if (page.error || page.status >= 400 || !page.status)
    add(6, "High", "page", "Page failed to load", page.url, page.error || "HTTP " + page.status)
  if (page.from && page.status >= 400)
    add(6, "High", "link", "Broken link from " + page.from, page.url, "HTTP " + page.status)
  if (page.crash) add(1, "High", "crash", "Uncaught JavaScript exception", page.crash)
  for (const item of page.console)
    add(
      1,
      item.level === "error" ? "Medium" : "Low",
      "console-" + item.level,
      "Console " + item.level,
      item.source,
      item.line ? "Line " + item.line : "",
    )
  for (const r of page.requests) {
    const api = ["fetch", "xhr"].includes(r.type)
    if (r.type !== "document" && (!r.status || r.status >= 400)) {
      add(
        api ? 0 : 6,
        r.status >= 500 && api ? "High" : "Medium",
        "broken-" + r.type,
        api ? "API request failed" : "Asset failed to load",
        r.url,
        r.status ? "HTTP " + r.status : "No response",
      )
    }
    if (r.ms > 1000) add(2, "Medium", "slow", "Slow " + r.type, r.url, r.ms + " ms")
    if (r.bytes >= 1048576)
      add(2, "Medium", "large", "Large transfer", r.url, (r.bytes / 1048576).toFixed(2) + " MiB")
  }
  if (page.dom) {
    const dom = page.dom
    for (const name of dom.missing) add(4, "Low", name, "Missing " + name)
    for (const name of dom.headers) add(5, "Low", name, "Missing " + name)
    if (dom.labels)
      add(
        3,
        "Medium",
        "labels",
        "Unlabelled controls",
        page.url,
        dom.labels === 1 ? "1 control needs review" : dom.labels + " controls need review",
      )
    if (!dom.lang) add(3, "Medium", "lang", "Missing document language")
    if (!dom.viewport) add(8, "Medium", "viewport", "Missing viewport settings")
    if (dom.cls > 0.1) add(7, "Medium", "shift", "Layout moved while loading", page.url, "CLS " + dom.cls)
    if (dom.lcp > 2500) add(2, "Medium", "paint", "Late largest paint", page.url, dom.lcp + " ms")
    if (dom.overflow > 1)
      add(7, "Medium", "overflow", "Content exceeds desktop width", page.url, dom.overflow + " px")
    if (dom.mobileOverflow > 1)
      add(
        8,
        "Medium",
        "overflow",
        "Content exceeds mobile width",
        page.url,
        dom.mobileOverflow + " px",
        "mobile",
      )
    for (const f of dom.findings) {
      const [n, label] =
        {
          alt: [3, "Missing image alt"],
          broken: [6, "Broken image"],
          target: [3, "Small control"],
          pixels: [2, "Oversized image"],
          clip: [7, "Clipped content"],
        }[f.key] || []
      if (label) add(n, "Medium", f.key + f.selector, label, page.url, f.detail + " " + f.selector)
    }
  }
  return [...result.values()]
}

function summarize(pages, baseline, complete) {
  const issues = pages.flatMap(analyze)
  const previous = new Map((baseline?.issues || []).map((i) => [i.id, i]))
  for (const i of issues) {
    i.state = baseline ? (previous.delete(i.id) ? "Still broken" : "New") : "Current"
  }
  const scores = categories.map((category) => {
    const relevant = issues.filter((i) => i.category === category)
    const tested = pages.filter(
      (p) => p.dom || [categories[0], categories[1], categories[2], categories[6]].includes(category),
    )
    const affected = new Set(relevant.map((i) => i.page))
    return {
      category,
      count: relevant.length,
      score: tested.length ? Math.round(100 * (1 - affected.size / tested.length)) : null,
    }
  })
  const fixed = [],
    unverified = []
  for (const i of previous.values()) {
    const page = pages.find((p) => p.url === i.page)
    const verified = page?.dom && page.status < 400 && !page.error && !page.crash && !page.truncated
    ;(verified ? fixed : unverified).push({ ...i, state: verified ? "Fixed" : "Unverified" })
  }
  return {
    scores,
    issues,
    fixed,
    unverified,
    complete,
    high: issues.filter((i) => i.priority === "High").length,
  }
}
module.exports = { clean, route, analyze, summarize, categories, mapRoutes }
