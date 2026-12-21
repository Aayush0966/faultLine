const SiteScan = (() => {
  const categories = [
    "Network",
    "Console",
    "Performance",
    "Accessibility",
    "SEO",
    "Security",
    "Links/Assets",
    "Layout",
  ]
  const common = ["/", "/about", "/contact", "/pricing", "/help", "/docs", "/blog", "/privacy", "/terms"]
  function route(value, base) {
    try {
      const u = new URL(value, base)
      if (
        !/^https?:$/.test(u.protocol) ||
        u.origin !== new URL(base).origin ||
        u.username ||
        u.password ||
        u.search ||
        u.pathname.length > 1200
      )
        return
      const path = decodeURIComponent(u.pathname)
      if (
        /\.(pdf|zip|jpe?g|png|webp|gif|ico|svg|mp[34]|mov|avif|woff2?|csv|docx?|xlsx?|xml|json|css|js|exe|dmg|tar|gz)$/i.test(
          path,
        )
      )
        return
      if (
        /(?:^|\/)(?:api|log-?out|sign-?out|delete|remove|unsubscribe|destroy|revoke|checkout|reset-password|verify|signout|deactivate|download|purchase)(?:[/.;_-]|$)/i.test(
          path,
        )
      )
        return
      return u.origin + u.pathname
    } catch {}
  }
  function setup(start, limit, parallel, timeout) {
    if (!route(start, start)) throw Error("Open Faultline on a regular HTTP or HTTPS page.")
    if (
      ![limit, parallel, timeout].every(Number.isInteger) ||
      limit < 1 ||
      limit > 200 ||
      parallel < 1 ||
      parallel > 4 ||
      timeout < 3 ||
      timeout > 60
    )
      throw Error("Choose 1–200 pages, 1–4 tabs and 3–60 seconds.")
    return {
      start: route(start, start),
      limit,
      parallel,
      timeout,
      started: Date.now(),
      queue: [{ url: route(start, start), source: "Current tab" }],
      pages: [],
      notes: [],
      cut: false,
    }
  }
  function enqueue(state, values, source) {
    const known = new Set(state.queue.map((q) => q.url))
    for (const raw of values) {
      const url = route(raw, state.start)
      if (!url || known.has(url)) continue
      if (known.size >= state.limit) {
        if (source !== "Common path") state.cut = true
        break
      }
      state.queue.push({ url, source })
      known.add(url)
    }
  }
  // Stop a hung browser operation even if the underlying API doesn't accept a signal.
  async function bounded(work, ms, signal) {
    signal.throwIfAborted()
    const child = new AbortController()
    const cancel = () => child.abort(signal.reason)
    signal.addEventListener("abort", cancel, { once: true })
    const timer = setTimeout(() => child.abort(new Error("Page timed out")), ms)
    try {
      return await Promise.race([
        new Promise((_, reject) =>
          child.signal.addEventListener("abort", () => reject(child.signal.reason), { once: true }),
        ),
        work(child.signal),
      ])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener("abort", cancel)
    }
  }
  async function crawl(state, visit, save, signal, progress = () => {}) {
    while (true) {
      signal.throwIfAborted()
      const next = state.pages.length
      // Reserve space for rendered links before trying conventional paths.
      if (next === state.queue.length && !state.guessed) {
        state.guessed = true
        enqueue(state, common, "Common path")
      }
      const batch = state.queue.slice(next, next + state.parallel)
      if (!batch.length) return state
      progress(batch)
      const results = await Promise.all(
        batch.map(async (job) => {
          try {
            return await bounded((s) => visit(job, s), state.timeout * 1000, signal)
          } catch (e) {
            signal.throwIfAborted()
            return {
              error: e.message === "Page timed out" ? "Page timed out" : "Page unavailable in this browser",
              requests: [],
            }
          }
        }),
      )
      signal.throwIfAborted()
      for (const [i, result] of results.entries()) {
        const job = batch[i]
        const { links = [], ...page } = result
        if (page.status >= 200 && page.status < 400) enqueue(state, links, job.url)
        if (job.source === "Common path" && [404, 410].includes(page.status)) page.skipped = true
        state.pages.push({ ...job, ...page })
      }
      await save(state)
    }
  }
  function covered(p, category) {
    if (p.skipped) return false
    if (category === "Security") return !!p.headers
    if (category === "Console") return !!p.console
    if (category === "Network" || category === "Links/Assets")
      return !!(p.status || p.error || p.requests.length)
    if (category === "Performance") return !!(p.dom || p.requests.some((r) => r.ms != null))
    return !!p.dom
  }
  function analyze(p) {
    const issues = new Map()
    function add(category, priority, key, title, detail, hint, request = p.url) {
      const id = JSON.stringify([p.url, key, request])
      if (!issues.has(id))
        issues.set(id, { id, page: p.url, category, priority, title, detail, hint, request })
    }
    if (p.skipped) return []
    const fail = p.error || p.status >= 400
    if (fail)
      add(
        "Network",
        "High",
        "page",
        "Page failed to load",
        p.error || "HTTP " + p.status,
        "Check routing, deployment and server logs. Retry the page directly.",
      )
    if (p.console?.crashes)
      add(
        "Console",
        "High",
        "crash",
        "Uncaught JavaScript error",
        p.console.crashes +
          " uncaught errors or rejected promises" +
          (p.console.line ? " · line " + p.console.line : ""),
        "Reload with DevTools open. Inspect the first exception and its stack.",
      )
    if (p.console?.errors)
      add(
        "Console",
        "Medium",
        "console",
        "Console errors",
        p.console.errors + " console.error calls during load",
        "Check the first error in DevTools and trace its caller.",
      )
    if (p.console?.warnings)
      add(
        "Console",
        "Low",
        "warnings",
        "Console warnings",
        p.console.warnings + " warnings during load",
        "Review the messages in DevTools for deprecated APIs or incorrect configuration.",
      )
    for (const r of p.requests) {
      const type = r.type
      const api = type === "xmlhttprequest"
      const critical = api || ["script", "stylesheet", "font"].includes(type)
      if (type !== "main_frame" && (r.failed || r.status >= 400)) {
        add(
          api ? "Network" : "Links/Assets",
          r.status >= 500 || critical ? "High" : "Medium",
          "failed-" + type,
          api ? "API request failed" : "Failed " + type,
          (r.status ? "HTTP " + r.status : "Network error") + " · " + r.method,
          "Inspect the request in Network. Verify the path, response status and server logs.",
          r.url,
        )
      }
      if (r.ms > 1000)
        add(
          "Performance",
          "Medium",
          "slow",
          "Slow request",
          r.ms + " ms · over 1 second",
          "Check server timing, cache headers and payload size.",
          r.url,
        )
      if (r.bytes >= 1048576)
        add(
          "Performance",
          "Medium",
          "large",
          "Large resource",
          (r.bytes / 1048576).toFixed(2) + " MiB · " + r.type,
          "Compress the resource or load it only when needed.",
          r.url,
        )
    }
    for (const h of p.headers || [])
      add(
        "Security",
        "Low",
        "header-" + h,
        "Missing " + h,
        "Header absent from the observed response.",
        "Check the response at your server or CDN. Review the policy before enabling it.",
      )
    const d = p.dom
    if (d) {
      for (const name of d.missing)
        add(
          "SEO",
          "Low",
          "meta-" + name,
          "Missing " + name,
          "No " + name + " found in the rendered document.",
          "Add a descriptive " + name + " that is specific to this page.",
        )
      if (!d.lang)
        add(
          "Accessibility",
          "Medium",
          "lang",
          "Missing document language",
          "The html element has no lang value.",
          "Set lang to the primary language of the page.",
        )
      if (d.labels)
        add(
          "Accessibility",
          "Medium",
          "labels",
          "Unlabelled form controls",
          d.labels + " controls without a label",
          "Associate visible labels with inputs using for and id.",
        )
      if (d.zoomBlocked)
        add(
          "Accessibility",
          "Medium",
          "zoom",
          "Mobile zoom restricted",
          "Viewport settings limit pinch zoom.",
          "Remove user-scalable=no and restrictive maximum-scale values.",
        )
      if (!d.viewport)
        add(
          "Layout",
          "Medium",
          "viewport",
          "Missing mobile viewport",
          "No device-width viewport declaration.",
          "Set the viewport to width=device-width, initial-scale=1.",
        )
      if (d.overflow > 1)
        add(
          "Layout",
          "Medium",
          "overflow",
          "Horizontal overflow",
          d.overflow + " px beyond the " + d.width + " px viewport",
          "Inspect fixed widths, unwrapped text and grid minimums.",
        )
      if (d.timing.cls > 0.1)
        add(
          "Layout",
          "Medium",
          "cls",
          "Layout shifted",
          "CLS " + d.timing.cls,
          "Reserve dimensions for images and asynchronous content.",
        )
      if (d.timing.lcp > 2500)
        add(
          "Performance",
          "Medium",
          "lcp",
          "Late largest paint",
          d.timing.lcp + " ms",
          "Check blocking assets and the priority of the largest visible element.",
        )
      const rules = {
        alt: [
          "Accessibility",
          "Missing image alt",
          "Add descriptive alt text or an empty alt attribute for decorative images.",
        ],
        target: [
          "Accessibility",
          "Small touch target",
          "Increase the target size or add space around the control.",
        ],
        clip: ["Layout", "Clipped content", "Check overflow rules at narrow widths."],
        pixels: ["Performance", "Oversized image", "Use srcset and sizes for the displayed width."],
        broken: ["Links/Assets", "Broken image", "Verify the image URL, format and response."],
      }
      for (const f of d.findings) {
        if (!Object.hasOwn(rules, f.key)) continue
        const [category, title, hint] = rules[f.key]
        add(category, "Medium", f.key + f.selector, title, f.detail + " · " + f.selector, hint)
      }
    }
    return [...issues.values()]
  }
  function summarize(state, previous) {
    const linked = new Set(state.pages.flatMap((p) => p.targets || []))
    const pages = state.pages
      .filter((p) => !p.skipped || linked.has(p.url))
      .map((p) => (p.skipped ? { ...p, skipped: false } : p))
    const known = new Map(pages.map((p) => [p.url, p]))
    const current = pages.flatMap(analyze)
    for (const p of pages) {
      for (const target of p.targets || []) {
        const to = known.get(target)
        if (to?.status >= 400)
          current.push({
            id: JSON.stringify([p.url, "link", target]),
            category: "Links/Assets",
            priority: "Medium",
            page: p.url,
            request: target,
            title: "Broken link",
            detail: "Linked page returned HTTP " + to.status,
            hint: "Correct the href or redirect the old route to a valid page.",
          })
      }
    }
    const old = new Map(
      (previous?.issues || [])
        .filter((i) => !["Fixed", "Unverified"].includes(i.state))
        .map((i) => [i.id, i]),
    )
    for (const i of current) i.state = previous ? (old.delete(i.id) ? "Still broken" : "New") : "Current"
    const scores = categories.map((category) => {
      const inspected = pages.filter((p) => covered(p, category))
      const affected = new Set(current.filter((i) => i.category === category).map((i) => i.page))
      return {
        category,
        checked: inspected.length,
        score: inspected.length
          ? Math.round((100 * inspected.filter((p) => !affected.has(p.url)).length) / inspected.length)
          : null,
      }
    })
    for (const i of old.values()) {
      const p = known.get(i.page)
      const target = i.title === "Broken link" && p?.targets?.includes(i.request) ? known.get(i.request) : p
      const verified =
        p?.dom &&
        p.status >= 200 &&
        p.status < 400 &&
        !p.partial &&
        !p.error &&
        !p.console?.crashes &&
        covered(p, i.category) &&
        target?.status > 0
      current.push({ ...i, state: verified ? "Fixed" : "Unverified" })
    }
    const priorities = ["High", "Medium", "Low"]
    current.sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority))
    return {
      start: state.start,
      started: state.started,
      finished: Date.now(),
      pages,
      cut: state.cut,
      notes: state.notes,
      baseline: previous?.started,
      scores,
      issues: current,
    }
  }
  function filter(issues, { priority, category, page, state }) {
    return issues.filter(
      (i) =>
        (!priority || priority === i.priority) &&
        (!category || category === i.category) &&
        (!page || page === i.page) &&
        (state ? i.state === state : !["Fixed", "Unverified"].includes(i.state)),
    )
  }
  return { route, setup, enqueue, bounded, crawl, analyze, summarize, filter, categories }
})()
if (typeof module !== "undefined") module.exports = SiteScan
