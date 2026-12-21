// The extension workspace owns its inactive tabs. No polling or remote service.
const SiteBrowser = (() => {
  const tabs = new Set()
  const script = "faultline-scan-console"
  async function prepare(origin) {
    await api.scripting.unregisterContentScripts({ ids: [script] }).catch(() => {})
    try {
      await api.scripting.registerContentScripts([
        {
          id: script,
          js: ["console.js"],
          matches: [Faultline.hostPattern(origin)],
          runAt: "document_start",
          world: "MAIN",
          persistAcrossSessions: false,
        },
      ])
      return true
    } catch {
      return false
    }
  }
  function release() {
    for (const id of tabs) close(id)
    return api.scripting.unregisterContentScripts({ ids: [script] }).catch(() => {})
  }
  function close(id) {
    if (tabs.delete(id)) return api.tabs.remove(id).catch(() => {})
  }
  async function sitemap(state, signal) {
    const origin = new URL(state.start).origin
    const maps = new Set([origin + "/sitemap.xml"])
    let n = 0
    for (const url of maps) {
      if (++n > 8) {
        state.notes.push("Sitemap index limit reached.")
        break
      }
      if (state.queue.length >= state.limit) {
        state.cut = true
        break
      }
      try {
        const r = await fetch(url, { credentials: "include", redirect: "error", signal })
        if (!r.ok) {
          if (r.status !== 404) state.notes.push("Sitemap returned HTTP " + r.status + ".")
          continue
        }
        if (Number(r.headers.get("content-length")) > 2000000) throw Error("Large index")
        const reader = r.body.getReader(),
          decode = new TextDecoder()
        let xml = ""
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          xml += decode.decode(value, { stream: true })
          if (xml.length > 2000000) {
            await reader.cancel()
            throw Error("Large index")
          }
        }
        const doc = new DOMParser().parseFromString(xml + decode.decode(), "application/xml")
        const root = doc.documentElement.localName
        if (!["sitemapindex", "urlset"].includes(root)) continue
        const urls = []
        for (const node of doc.getElementsByTagNameNS("*", "loc")) {
          if (!["sitemap", "url"].includes(node.parentElement.localName)) continue
          try {
            const u = new URL(node.textContent.trim(), url)
            if (u.origin !== origin || u.username || u.password || u.search) continue
            if (root === "sitemapindex" && /\.xml$/i.test(u.pathname)) maps.add(u.origin + u.pathname)
            else if (root === "urlset") urls.push(u.href)
          } catch {}
        }
        SiteScan.enqueue(state, urls, "Sitemap")
      } catch {
        signal.throwIfAborted()
        state.notes.push("A sitemap was unreadable. Using page links.")
      }
    }
  }
  function watch(id, origin, page) {
    const clean = (value) => {
      try {
        const u = new URL(value)
        if (u.origin === origin) return u.origin + u.pathname.slice(0, 1200)
      } catch {}
    }
    const pending = new Map(),
      off = []
    const filter = { urls: [Faultline.hostPattern(origin)], tabId: id }
    function on(event, fn, extras) {
      const listener = (e) => {
        if (e.tabId === id && e.frameId === 0 && clean(e.url)) fn(e)
      }
      if (extras) event.addListener(listener, filter, extras)
      else event.addListener(listener, filter)
      off.push(() => event.removeListener(listener))
    }
    const net = api.webRequest
    function finish(e) {
      const r = pending.get(e.requestId)
      if (!r) return
      pending.delete(e.requestId)
      r.status = e.statusCode || r.status || 0
      r.failed = !!e.error
      r.ms = Math.max(0, Math.round(e.timeStamp - r.time))
      if (r.type === "main_frame") {
        if (r.status) page.status = r.status
        if (r.failed) page.error = "Navigation failed"
      }
    }
    try {
      on(net.onBeforeRequest, (e) => {
        if (page.requests.length >= 400) {
          page.partial = true
          return
        }
        const r = {
          url: clean(e.url),
          method: e.method,
          type: e.type,
          status: null,
          time: Math.round(e.timeStamp),
          ms: null,
          bytes: null,
        }
        page.requests.push(r)
        pending.set(e.requestId, r)
      })
      on(
        net.onHeadersReceived,
        (e) => {
          const r = pending.get(e.requestId)
          if (!r) return
          r.status = e.statusCode
          const headers = new Map((e.responseHeaders || []).map((h) => [h.name.toLowerCase(), h.value]))
          const length = headers.get("content-length")
          if (/^\d+$/.test(length)) r.bytes = Number(length)
          if (r.type === "main_frame") {
            page.status = r.status
            const expected = ["content-security-policy", "x-content-type-options", "referrer-policy"]
            if (origin.startsWith("https:")) expected.push("strict-transport-security")
            if (headers.size) page.headers = expected.filter((k) => !headers.get(k))
          }
        },
        ["responseHeaders"],
      )
      on(net.onBeforeRedirect, (e) => {
        finish(e)
        if (e.type === "main_frame" && !clean(e.redirectUrl)) {
          page.error = "Redirect left the selected origin"
          close(id)
        }
      })
      on(net.onCompleted, finish)
      on(net.onErrorOccurred, finish)
    } catch (e) {
      for (const stop of off) stop()
      throw e
    }
    return () => {
      for (const stop of off) stop()
      if (pending.size) page.partial = true
    }
  }
  // Self-contained functions injected into the top-level document.
  function readDocument(origin) {
    if (location.origin !== origin) return null
    const missing = []
    if (!document.title.trim()) missing.push("title")
    if (!document.querySelector('meta[name="description"]')?.content?.trim())
      missing.push("meta description")
    if (!document.querySelector("h1")) missing.push("H1")
    if (!document.querySelector('link[rel~="canonical"]')?.href) missing.push("canonical link")
    const labels = Array.from(document.querySelectorAll("input,select,textarea")).filter(
      (e) =>
        e.getClientRects().length &&
        !e.labels?.length &&
        !e.getAttribute("aria-label") &&
        !e.getAttribute("aria-labelledby") &&
        !["button", "submit", "reset", "image"].includes(e.type),
    ).length
    const links = Array.from(document.querySelectorAll("a[href]:not([download])"))
      .slice(0, 3000)
      .map((a) => a.href)
      .filter((v) => typeof v === "string" && v.startsWith(origin + "/") && !v.includes("?"))
      .map((v) => v.split("#")[0])
    const nav = performance.getEntriesByType("navigation")[0]
    const resources = performance
      .getEntriesByType("resource")
      .filter((r) => r.name.startsWith(origin + "/"))
      .slice(0, 400)
      .map((r) => ({
        url: origin + new URL(r.name).pathname,
        ms: Math.round(r.duration),
        bytes: r.transferSize || r.encodedBodySize || null,
      }))
    return {
      links,
      resources,
      missing,
      labels,
      lang: !!document.documentElement.lang,
      zoomBlocked: /user-scalable\s*=\s*(no|0)\b|maximum-scale\s*=\s*1(?:\.0*)?(?:\s*[,;]|\s*$)/i.test(
        document.querySelector('meta[name="viewport"]')?.content || "",
      ),
      viewport: /width\s*=\s*device-width/i.test(
        document.querySelector('meta[name="viewport"]')?.content || "",
      ),
      status: nav?.responseStatus || null,
    }
  }
  function readConsole(origin, key) {
    if (location.origin !== origin || !window[key]) return null
    const result = {}
    for (const k of ["crashes", "errors", "warnings", "line"]) {
      const value = window[key][k]
      if (!Number.isSafeInteger(value) || value < 0) return null
      result[k] = value
    }
    return result
  }
  async function visit(job, signal) {
    const origin = new URL(job.url).origin
    const page = { requests: [], status: null }
    const key = "faultline-" + crypto.randomUUID().replaceAll("-", "")
    const { id } = await api.tabs.create({ url: "about:blank", active: false })
    tabs.add(id)
    let unwatch,
      cleanup,
      stage = "Request monitoring unavailable"
    const abort = () => close(id)
    signal.addEventListener("abort", abort, { once: true })
    try {
      signal.throwIfAborted()
      unwatch = watch(id, origin, page)
      stage = "Tab navigation interrupted"
      const loaded = new Promise((resolve, reject) => {
        let started = false
        function changed(tabId, change) {
          if (tabId !== id) return
          if (change.status === "loading") started = true
          if (started && change.status === "complete") resolve()
        }
        function removed(tabId) {
          if (tabId === id) reject(Error("Tab closed"))
        }
        api.tabs.onUpdated.addListener(changed)
        api.tabs.onRemoved.addListener(removed)
        cleanup = () => {
          api.tabs.onUpdated.removeListener(changed)
          api.tabs.onRemoved.removeListener(removed)
        }
      })
      await Promise.all([loaded, api.tabs.update(id, { url: job.url + "#" + key })])
      await new Promise((done) => setTimeout(done, 450))
      signal.throwIfAborted()
      stage = "Document access unavailable"
      const run = async (func, args = [origin], world = "ISOLATED") =>
        (await api.scripting.executeScript({ target: { tabId: id }, world, func, args }))[0]?.result
      const [d, layout, logs] = await Promise.all([
        run(readDocument),
        run(scanPage),
        run(readConsole, [origin, key], "MAIN").catch(() => null),
      ])
      if (!d || !layout) throw Error("Could not read document")
      const { links, resources, status, ...meta } = d
      page.status ||= status
      page.console = logs
      page.dom = {
        ...meta,
        width: layout.width,
        overflow: layout.overflow,
        timing: layout.timing,
        findings: layout.findings,
      }
      if (layout.limited || layout.total > layout.findings.length || !page.status) page.partial = true
      const targets = [...new Set(links.map((v) => SiteScan.route(v, job.url)).filter(Boolean))]
      if (targets.length > 500 || links.length >= 3000) page.partial = true
      page.targets = page.links = targets.slice(0, 500)
      for (const resource of resources) {
        const r = page.requests.find((row) => row.url === resource.url && !row.bytes)
        if (r) r.bytes = resource.bytes
      }
    } catch {
      signal.throwIfAborted()
      page.partial = true
      if (!page.error && !(page.status >= 400)) page.inaccessible = stage
    } finally {
      cleanup?.()
      unwatch?.()
      signal.removeEventListener("abort", abort)
      await close(id)
    }
    return page
  }
  return { prepare, release, visit, sitemap }
})()
