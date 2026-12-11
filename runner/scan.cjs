const { chromium } = require("playwright")
const { scanPage } = require("../extension/scan.js")
const { clean, route, summarize, mapRoutes } = require("./rules.cjs")

const profiles = ["normal", "slow3g", "offline", "flaky"]
function options(input) {
  const start = clean(input.url)
  if (!route(input.url, start)) throw Error("Use a page without query parameters or an action link.")
  const limit = Number(input.limit || 100)
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw Error("Choose 1–500 pages.")
  const profile = input.profile || "normal"
  if (!profiles.includes(profile)) throw Error("Unknown network profile.")
  const auth = input.auth || ""
  if (auth && (!auth.startsWith("/") || !route(auth, start)))
    throw Error("Enter the expected login path, e.g. /login.")
  return {
    start,
    origin: new URL(start).origin,
    limit,
    profile,
    auth,
    forms: !!input.forms,
    faults: !!input.faults,
  }
}
async function sitemap(context, origin, enqueue) {
  const pending = new Set([origin + "/sitemap.xml"])
  let maps = 0,
    incomplete = false
  for (const url of pending) {
    if (++maps > 15) {
      incomplete = true
      break
    }
    try {
      const r = await context.request.get(url, { timeout: 6000, maxRedirects: 0 })
      if (!r.ok()) continue
      const body = await r.text()
      if (body.length > 5000000) {
        incomplete = true
        continue
      }
      const index = /<sitemapindex[\s>]/i.test(body)
      for (const m of body.matchAll(/<loc\b[^>]*>\s*(?:<!\[CDATA\[)?([^<]*?)(?:\]\]>)?\s*<\/loc>/gi)) {
        try {
          const next = new URL(m[1].trim().replaceAll("&amp;", "&"), url)
          if (next.origin !== origin || next.search || next.username || next.password) continue
          if (index) pending.add(next.href)
          else enqueue(next.href)
        } catch {}
      }
    } catch {
      incomplete = true
    }
  }
  return incomplete
}
function domInfo() {
  const missing = []
  if (!document.title.trim()) missing.push("title")
  if (!document.querySelector('meta[name="description"]')?.content?.trim()) missing.push("meta description")
  if (!document.querySelector("h1")) missing.push("H1")
  if (!document.querySelector('link[rel~="canonical"]')?.href) missing.push("canonical link")
  const labels = [...document.querySelectorAll("input:not([type=hidden]),select,textarea")].filter(
    (e) =>
      e.getClientRects().length &&
      !e.labels?.length &&
      !e.getAttribute("aria-label") &&
      !e.getAttribute("aria-labelledby") &&
      !["submit", "reset", "button"].includes(e.type),
  ).length
  const links = [...document.querySelectorAll("a[href]:not([download])")].map((e) => e.href)
  return {
    missing,
    labels,
    links,
    lang: !!document.documentElement.lang,
    viewport: !!document.querySelector('meta[name="viewport"]'),
    forms: document.forms.length,
  }
}
async function shot(page) {
  try {
    const image = await page.screenshot({
      type: "jpeg",
      quality: 65,
      timeout: 4500,
      animations: "disabled",
      maskColor: "#394640",
      mask: [page.locator("input, textarea, [contenteditable]")],
    })
    return "data:image/jpeg;base64," + image.toString("base64")
  } catch {
    return null
  }
}
async function contextFor(browser, opts, trial) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
    acceptDownloads: false,
    reducedMotion: "reduce",
  })
  await context.routeWebSocket("**/*", (socket) => socket.close())
  let count = 0
  await context.route("**/*", async (r) => {
    const q = r.request(),
      u = new URL(q.url())
    if (trial?.locked) {
      if (["fetch", "xhr", "document"].includes(q.resourceType())) trial.calls++
      return r.abort()
    }
    if (!["GET", "HEAD"].includes(q.method())) return r.abort()
    if (
      q.isNavigationRequest() &&
      (u.origin !== opts.origin || (!route(u.href, opts.start) && !q.redirectedFrom()))
    )
      return r.abort()
    if (
      trial?.endpoint &&
      u.origin === opts.origin &&
      ["fetch", "xhr"].includes(q.resourceType()) &&
      (trial.endpoint === "*" || clean(q.url()) === trial.endpoint)
    ) {
      trial.calls++
      return r.fulfill({ status: trial.status, json: { error: "Faultline test" } })
    }
    if (!trial && !q.isNavigationRequest()) {
      if (opts.profile === "offline" || (opts.profile === "flaky" && ++count % 3 === 0))
        return r.abort("internetdisconnected")
    }
    return r.continue()
  })
  return context
}
async function inspect(browser, opts, url, from, enqueue) {
  const result = { url, from, status: 0, console: [], requests: [], error: "", crash: "" }
  const context = await contextFor(browser, opts)
  try {
    const page = await context.newPage()
    const safe = (value) => {
      try {
        return clean(value)
      } catch {
        return url
      }
    }
    if (opts.profile === "slow3g") {
      const cdp = await context.newCDPSession(page)
      await cdp.send("Network.enable")
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 400,
        downloadThroughput: 500000 / 8,
        uploadThroughput: 400000 / 8,
        connectionType: "cellular3g",
      })
    }
    const seen = new Map()
    page.on("request", (request) => {
      if (!/^https?:/i.test(request.url()) || !["GET", "HEAD"].includes(request.method())) return
      if (result.requests.length >= 1500) {
        result.truncated = true
        return
      }
      const r = {
        url: safe(request.url()),
        type: request.resourceType(),
        method: request.method(),
        time: Date.now(),
        ms: null,
        status: 0,
        bytes: null,
      }
      seen.set(request, r)
      result.requests.push(r)
    })
    page.on("response", (resp) => {
      const r = seen.get(resp.request())
      if (r) r.status = resp.status()
    })
    page.on("requestfinished", async (request) => {
      const r = seen.get(request)
      if (r) {
        r.ms = Math.max(0, Math.round(request.timing().responseEnd))
        const sizes = await request.sizes().catch(() => null)
        if (sizes) r.bytes = sizes.responseBodySize
      }
    })
    page.on("pageerror", (err) => {
      result.crash = safe(err.stack?.match(/https?:\/\/[^\s)]+/)?.[0])
    })
    page.on("crash", () => {
      result.crash = url
    })
    page.on("console", (msg) => {
      if (["error", "warning"].includes(msg.type()) && result.console.length < 100) {
        const loc = msg.location()
        result.console.push({ level: msg.type(), source: safe(loc.url), line: loc.lineNumber + 1 })
      }
    })
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: opts.profile === "slow3g" ? 60000 : 18000,
    })
    result.status = response?.status() || 0
    if (new URL(page.url()).origin !== opts.origin) throw Error("Left site")
    result.final = clean(page.url())
    await page.waitForLoadState("load", { timeout: 6000 }).catch(() => {
      result.truncated = true
    })
    await page.waitForTimeout(480)
    const scan = await page.evaluate(scanPage, opts.origin)
    const { links, ...dom } = await page.evaluate(domInfo)
    if (!scan || !response) throw Error("No document")
    if (response.ok()) for (const link of links) enqueue(link, url)
    const headers = response.headers()
    const expected = ["content-security-policy", "x-content-type-options", "referrer-policy"]
    if (opts.origin.startsWith("https:")) expected.push("strict-transport-security")
    result.dom = {
      ...dom,
      headers: expected.filter((k) => !headers[k]),
      ...scan.timing,
      overflow: scan.overflow,
      findings: scan.findings,
    }
    result.desktop = await shot(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(260)
    result.dom.mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    )
    result.mobile = await shot(page)
  } catch {
    result.error = "Navigation or inspection failed"
  } finally {
    await context.close()
  }
  return result
}

// Each test has a fresh empty browser profile. Never forward a form submission.
async function exercise(browser, opts, url, trial) {
  const context = await contextFor(browser, opts, trial)
  const row = { url, test: trial.name, target: trial.endpoint || "", outcome: "Not reached" }
  try {
    const page = await context.newPage()
    let crash = false
    page.on("pageerror", () => {
      crash = true
    })
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 })
    await page.waitForTimeout(500)
    if (trial.form !== undefined) {
      trial.locked = true
      const form = page.locator("form").nth(trial.form)
      if (!(await form.isVisible())) return row
      await form.evaluate((el, mode) => {
        window.__faultlineSubmitCount = 0
        el.addEventListener(
          "submit",
          (e) => {
            e.preventDefault()
            window.__faultlineSubmitCount++
          },
          true,
        )
        for (const control of el.elements) {
          if (
            !control.matches("input,textarea") ||
            ["hidden", "submit", "file", "button", "reset"].includes(control.type)
          )
            continue
          if (["checkbox", "radio"].includes(control.type)) control.checked = mode === "double"
          else {
            const example = {
              email: "qa@example.invalid",
              number: "1",
              url: "https://example.invalid",
              tel: "0123456789",
              date: "2025-01-01",
            }
            const value =
              mode === "empty" ? "" : mode === "invalid" ? "!" : example[control.type] || "Faultline QA"
            const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value").set
            setter.call(control, value)
          }
          control.dispatchEvent(new Event("input", { bubbles: true }))
          control.dispatchEvent(new Event("change", { bubbles: true }))
        }
      }, trial.mode)
      trial.calls = 0
      const button = form.locator("button:not([type]),button[type=submit],input[type=submit]").first()
      if (!(await button.isVisible())) return row
      if (trial.mode === "double") await button.dblclick({ timeout: 2000 })
      else await button.click({ timeout: 2000 })
      await page.waitForTimeout(300)
      const submitted = await page.evaluate(() => window.__faultlineSubmitCount)
      row.outcome = submitted + " submit events · " + trial.calls + " blocked requests"
      row.review =
        trial.mode === "double" ? submitted > 1 || trial.calls > 1 : submitted > 0 || trial.calls > 0
    } else if (trial.login) {
      const match = new URL(page.url()).pathname === trial.login
      row.outcome =
        trial.endpoint && !trial.calls
          ? "No session request observed"
          : match
            ? "Expected redirect"
            : "Check redirect"
      row.review = !match || (!!trial.endpoint && !trial.calls)
    } else row.outcome = trial.calls ? "HTTP 503 injected" : "Endpoint did not repeat"
    if (crash) {
      row.outcome += " · JS exception"
      row.review = true
    }
  } catch {
    row.outcome = "Could not complete"
    row.review = true
  } finally {
    await context.close()
  }
  return row
}
async function scan(input, baseline, progress = () => {}, signal) {
  const opts = options(input),
    started = Date.now()
  const queue = new Map([[opts.start, ""]])
  const edges = new Map()
  let cut = false
  function enqueue(value, from = "") {
    const url = route(value, opts.start)
    if (!url) return
    if (from && (queue.has(url) || queue.size < opts.limit)) {
      if (!edges.has(from)) edges.set(from, new Set())
      edges.get(from).add(url)
    }
    if (queue.has(url)) return
    if (queue.size >= opts.limit) {
      cut = true
      return
    }
    queue.set(url, from)
  }
  const pages = [],
    tests = [],
    endpoints = new Map()
  const browser = await chromium.launch()
  const abort = () => browser.close().catch(() => {})
  signal?.addEventListener("abort", abort)
  try {
    const sitemapContext = await browser.newContext()
    cut = (await sitemap(sitemapContext, opts.origin, enqueue)) || cut
    await sitemapContext.close()
    for (const [url, from] of queue) {
      signal?.throwIfAborted()
      progress({ step: "Scanning", url, current: pages.length + 1, total: queue.size })
      const p = await inspect(browser, opts, url, from, enqueue)
      pages.push(p)
      for (const r of p.requests)
        if (
          ["xhr", "fetch"].includes(r.type) &&
          r.method === "GET" &&
          new URL(r.url).origin === opts.origin &&
          !endpoints.has(r.url)
        )
          endpoints.set(r.url, url)
    }
    const run = async (url, config) => {
      signal?.throwIfAborted()
      progress({ step: config.name, url, current: tests.length + 1 })
      tests.push(await exercise(browser, opts, url, { ...config, calls: 0 }))
    }
    if (opts.faults)
      for (const [endpoint, url] of endpoints) await run(url, { name: "API fault", endpoint, status: 503 })
    if (opts.forms)
      for (const page of pages)
        for (let i = 0; i < (page.dom?.forms || 0); i++)
          for (const mode of ["empty", "invalid", "double"])
            await run(page.url, { name: "Form " + (i + 1) + " · " + mode, form: i, mode })
    if (opts.auth) {
      const login = new URL(opts.auth, opts.start).pathname
      await run(opts.start, { name: "Signed out", login })
      await run(opts.start, { name: "Session expired", endpoint: "*", status: 401, login })
    }
    signal?.throwIfAborted()
  } finally {
    signal?.removeEventListener("abort", abort)
    await browser.close()
  }
  const same =
    baseline?.options?.start === opts.start && baseline.options.profile === opts.profile ? baseline : null
  mapRoutes(pages, edges)
  const summary = summarize(pages, same, !cut && !pages.some((p) => p.truncated))
  const before = {}
  if (same)
    for (const p of same.pages)
      before[p.url] = { desktop: p.desktop, mobile: p.mobile, requests: p.requests }
  return {
    started,
    options: opts,
    elapsed: Date.now() - started,
    pages,
    tests,
    endpoints: [...endpoints.keys()],
    ...summary,
    baseline: same?.started,
    before,
  }
}
module.exports = { scan, options }
