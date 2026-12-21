const test = require("node:test"),
  assert = require("node:assert/strict")
const {
  route,
  setup,
  crawl,
  enqueue,
  bounded,
  analyze,
  summarize,
  filter,
} = require("../extension/crawl.js")
const url = "https://example.test/"
const visit = {
  url,
  status: 200,
  headers: [],
  console: {},
  requests: [],
  dom: { lang: true, labels: 0, viewport: true, missing: [], findings: [], timing: {} },
}
const signal = new AbortController().signal
test("stay within one origin and avoid query strings, action links and files", () => {
  for (const path of [
    "//other.test/",
    "https://example.test:84/",
    "?key=private",
    "/sign-out",
    "/%64elete/1",
    "javascript:void(0)",
    "/img.png",
    "/api/order",
    "/logout",
    "https://foo@example.test/",
  ])
    assert.equal(route(path, url), undefined)
  assert.equal(route("/about#people", url), url + "about")
})
test("absolute bounds, parallelism, cycles and page cap", async () => {
  for (const args of [
    [201, 1, 3],
    [1, 0, 3],
    [5, 5, 10],
    [0, 1, 3],
    [1, 1, 61],
    [1.5, 2, 3],
  ])
    assert.throws(() => setup(url, ...args))
  const s = setup(url, 5, 2, 4)
  let max = 0,
    busy = 0
  await crawl(
    s,
    async (job) => {
      max = Math.max(max, ++busy)
      await new Promise((r) => setTimeout(r, 4))
      busy--
      return { status: 200, links: [url, "/a", "/b", "/c", "/a#x", "/d", "/e"] }
    },
    () => {},
    signal,
  )
  assert.equal(s.pages.length, 5)
  assert.equal(new Set(s.pages.map((p) => p.url)).size, 5)
  assert.equal(max, 2)
  assert(s.cut)
})
test("common paths come last and absent guesses aren't broken links", async () => {
  const s = setup(url, 4, 1, 3)
  enqueue(s, ["/map"], "Sitemap")
  await crawl(
    s,
    async (q) => ({ status: q.source === "Common path" ? 404 : 200, requests: [], links: ["/link"] }),
    () => {},
    signal,
  )
  assert.deepEqual(
    s.pages.map((p) => p.url),
    [url, url + "map", url + "link", url + "about"],
  )
  assert.equal(summarize(s).issues.length, 0)
})
test("timeout aborts work, cancellation keeps saved batches and resume skips completed pages", async () => {
  let child
  await assert.rejects(
    bounded(
      (s) => {
        child = s
        return new Promise(() => {})
      },
      10,
      signal,
    ),
    /timed out/,
  )
  assert(child.aborted)
  const s = setup(url, 3, 1, 5),
    ctrl = new AbortController()
  await assert.rejects(
    crawl(
      s,
      async () => ({ ...visit, links: ["/a", "/b"] }),
      () => ctrl.abort(),
      ctrl.signal,
    ),
  )
  assert.equal(s.pages.length, 1)
  await crawl(
    s,
    async (job) => {
      assert.notEqual(job.url, url)
      return visit
    },
    () => {},
    signal,
  )
  assert.equal(s.pages.length, 3)
})
test("classify crashes, failures, thresholds and DOM evidence", () => {
  const r = analyze({
    ...visit,
    headers: ["referrer-policy"],
    console: { crashes: 1, warnings: 1 },
    requests: [
      { url: url + "api", type: "xmlhttprequest", status: 503, ms: 1000 },
      { url: url + "photo", type: "image", status: 404, ms: 1001, bytes: 1048576 },
      { url: url + "js", type: "script", failed: true },
    ],
    dom: {
      ...visit.dom,
      findings: [{ key: "alt", selector: "img", detail: "No alt" }],
      missing: ["title"],
      viewport: false,
    },
  })
  assert.deepEqual(
    r.filter((i) => i.priority === "High").map((i) => i.category),
    ["Console", "Network", "Links/Assets"],
  )
  assert.equal(r.filter((i) => i.category === "Performance").length, 2)
  assert.equal(r.filter((i) => i.priority === "Low").length, 3)
  assert.equal(r.filter((i) => i.priority === "Medium").length, 5)
  assert(r.every((i) => i.hint && i.detail))
})
test("filter categories, pages and changes without reporting missing coverage as a fix", () => {
  const missing = { ...visit, url: url + "gone", status: 404 }
  const first = summarize({ pages: [{ ...visit, targets: [missing.url] }, missing] })
  assert.equal(first.scores.length, 8)
  assert.equal(filter(first.issues, { category: "Links/Assets", page: url, priority: "Medium" }).length, 1)
  const next = summarize({ pages: [{ ...visit, targets: [missing.url], console: { errors: 1 } }] }, first)
  assert.equal(filter(next.issues, { state: "Unverified" }).length, 2)
  assert.equal(filter(next.issues, { state: "New" }).length, 1)
  assert.equal(filter(next.issues, {}).length, 1)
  const after = summarize({ pages: [visit, { ...missing, status: 200 }] }, first)
  assert.equal(filter(after.issues, { state: "Fixed" }).length, 2)
  assert.equal(
    filter(summarize({ pages: [missing] }, first).issues, { state: "Still broken", priority: "High" })
      .length,
    1,
  )
})
test("HAR round trip preserves timings without diagnostic secrets", () => {
  const har = require("../extension/har.js"),
    { parseReport } = require("../extension/core.js")
  const data = har([
    { url, method: "GET", status: 200, type: "document", bytes: 250, ms: 200, time: 100, token: "private" },
  ])
  assert(!JSON.stringify(data).includes("private"))
  assert.equal(parseReport(data)[0].ms, 200)
})
