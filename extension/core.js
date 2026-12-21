const Faultline = (() => {
  const modes = {
    watch: "Monitor only",
    delay: "Latency",
    http: "HTTP error",
    timeout: "Timeout",
    offline: "Offline",
  }
  const codes = [400, 401, 403, 404, 408, 409, 422, 429, 500, 502, 503, 504]
  const slow = 1000
  const large = 1024 * 1024

  function target(value) {
    const url = new URL(value)
    if (!["http:", "https:"].includes(url.protocol)) throw Error("Choose an HTTP or HTTPS tab.")
    return { origin: url.origin, path: url.pathname.slice(0, 512) }
  }
  // Firefox match patterns grant a host. Each event still has to match the exact port.
  function hostPattern(origin) {
    const url = new URL(origin)
    return url.protocol + "//" + url.hostname + "/*"
  }
  function config(input) {
    const { mode, path, seconds, status, delay } = input
    if (
      !Object.hasOwn(modes, mode) ||
      ![30, 60, 120, 300].includes(seconds) ||
      !codes.includes(status) ||
      ![500, 1000, 2000, 5000].includes(delay)
    )
      throw Error("Choose a supported test setting.")
    if (typeof path !== "string" || !/^\/[^?#\s\\]{0,199}$/.test(path))
      throw Error("Use a path starting with / and leave out queries and fragments.")
    return { mode, path, seconds, status, delay }
  }
  function matches(session, event) {
    const { request, resourceType } = event
    if (
      !session ||
      session.mode === "watch" ||
      Date.now() >= session.end ||
      !["XHR", "Fetch"].includes(resourceType) ||
      request.method !== "GET"
    )
      return false
    const url = new URL(request.url)
    return url.origin === session.origin && url.pathname.startsWith(session.path)
  }
  function describe(s) {
    if (s.mode === "delay") return "+" + s.delay + " ms"
    if (s.mode === "http") return "HTTP " + s.status
    if (s.mode === "timeout") return "3 s timeout"
    return modes[s.mode]
  }
  function issue(row) {
    if (row.test) return "Test"
    if (row.error || !row.status || row.status >= 400) return "Failed"
    if (row.ms >= slow) return "Slow"
    if (row.bytes >= large) return "Large"
    return "OK"
  }
  function advice(row) {
    if (row.test)
      return "This request matched your test. Check the loading state, error message and retry action. Stop the test and confirm recovery."
    if (row.error || !row.status)
      return "Check connectivity, cancellation and the browser console for policy errors. Retry on a stable connection."
    if (row.status === 401 || row.status === 403)
      return "Check the signed-in user's session and permissions. Verify that the page offers a way to sign in again."
    if (row.status === 404) return "Check the route, filename case and deployment base path."
    if (row.status === 429) return "Check for repeated calls and respect the server’s Retry-After header."
    if (row.status >= 500)
      return "Match the request time to server logs. Check upstream dependencies and the fallback shown to users."
    if (row.status >= 400) return "Check the method and request parameters against the API contract."
    if (row.ms >= slow)
      return "Compare server wait time with download time in DevTools. Check caching and repeated calls."
    if (row.bytes >= large)
      return "Check compression and caching. Defer nonessential assets or split the response."
    return "No error or budget overrun detected. Verify the response content and rendered state in your app."
  }

  function latency(rows) {
    const times = rows
      .filter((r) => !r.test && Number.isFinite(r.ms) && r.ms >= 0)
      .map((r) => r.ms)
      .sort((a, b) => a - b)
    if (!times.length) return null
    const mid = Math.floor(times.length / 2)
    return {
      count: times.length,
      median: times.length % 2 ? times[mid] : Math.round((times[mid - 1] + times[mid]) / 2),
      p95: times[Math.ceil(times.length * 0.95) - 1],
      worst: times.at(-1),
    }
  }
  // Rebuild records from an allowlist. Never keep HAR headers, bodies or raw URLs.
  function parseReport(data) {
    const har = Array.isArray(data?.log?.entries)
    const entries = har ? data.log.entries : data?.faultline === 1 ? data.rows : null
    if (!Array.isArray(entries) || !entries.length || entries.length > 10000)
      throw Error("Choose a HAR or Faultline report with 1–10,000 requests.")
    const rows = []
    for (const entry of entries) {
      const req = har ? entry?.request : entry
      const res = har ? entry?.response : entry
      if (
        !req ||
        !res ||
        typeof req.method !== "string" ||
        !Number.isInteger(res.status) ||
        res.status < 0 ||
        res.status > 599
      )
        throw Error("Invalid request in this report.")
      if (har && typeof req.url !== "string") throw Error("Missing request URL.")
      if (har && !/^https?:\/\//i.test(req.url)) continue
      const url = target(har ? req.url : req.origin + req.path)
      const ms = har ? entry.time : entry.ms
      const bytes = har ? (res._transferSize >= 0 ? res._transferSize : res.bodySize) : entry.bytes
      const time = har ? Date.parse(entry.startedDateTime) : entry.time
      rows.push({
        ...url,
        method: req.method.slice(0, 16),
        status: res.status,
        time: Number.isFinite(time) && Math.abs(time) < 8.64e15 ? time : null,
        ms: Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : null,
        bytes: Number.isFinite(bytes) && bytes >= 0 ? Math.round(bytes) : null,
        type: String((har ? entry._resourceType : entry.type) || "Other").slice(0, 24),
        error: har
          ? res._error || !res.status
            ? "Network error"
            : ""
          : String(entry.error || "").slice(0, 64),
        test: har ? "" : String(entry.test || "").slice(0, 32),
      })
    }
    if (!rows.length) throw Error("No HTTP or HTTPS requests found.")
    return rows
  }
  return {
    modes,
    codes,
    slow,
    large,
    target,
    hostPattern,
    config,
    matches,
    describe,
    issue,
    advice,
    latency,
    parseReport,
  }
})()
if (typeof module !== "undefined") module.exports = Faultline
