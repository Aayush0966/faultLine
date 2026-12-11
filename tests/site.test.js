const test = require("node:test"),
  assert = require("node:assert/strict")
const { route, clean, summarize, mapRoutes } = require("../runner/rules.cjs")
const har = require("../extension/har.js")
const { parseReport } = require("../extension/core.js")
const url = "https://example.test/"
const sample = {
  url,
  status: 200,
  console: [],
  requests: [],
  dom: { missing: [], headers: [], lang: true, viewport: true, findings: [] },
}
test("discovery stays on one origin and skips action and parameter links", () => {
  for (const candidate of [
    "//other.test/",
    "?key=private",
    "/sign-out",
    "/%64elete/1",
    "javascript:void(0)",
    "/img.png",
  ])
    assert.equal(route(candidate, url), undefined)
  assert.equal(route("/about#team", url), url + "about")
  assert.equal(clean(url + "api?token=t"), url + "api")
})
test("scores, boundaries, priority and unresolved coverage", () => {
  const bad = {
    ...sample,
    crash: url,
    requests: [
      { type: "fetch", url: url + "api", ms: 1000, status: 500 },
      { type: "image", url: url + "a.png", ms: 1001, status: 200 },
    ],
  }
  const first = summarize([bad])
  assert.equal(first.high, 2)
  assert.equal(first.issues.length, 3)
  assert.equal(first.scores.length, 9)
  assert.equal(first.scores[0].score, 0)
  assert.equal(summarize([bad], first).issues[0].state, "Still broken")
  assert.equal(summarize([], first).unverified.length, 3)
  assert.equal(summarize([sample], first).fixed.length, 3)
})
test("HAR round trip excludes non-diagnostic keys", () => {
  const data = har([
    {
      origin: "https://example.test",
      path: "/index",
      status: 200,
      method: "GET",
      type: "document",
      bytes: 250,
      ms: 200,
      time: 100,
      token: "private",
    },
  ])
  assert.equal(JSON.stringify(data).includes("private"), false)
  assert.equal(parseReport(data)[0].ms, 200)
})

test("the site map follows links even for sitemap entries, without cycles", () => {
  const pages = ["root", "child", "parent", "other"].map((url) => ({ url }))
  mapRoutes(
    pages,
    new Map([
      ["root", ["parent"]],
      ["parent", ["child", "root"]],
      ["child", ["parent"]],
    ]),
  )
  assert.deepEqual(
    pages.map((p) => p.from),
    ["", "parent", "root", ""],
  )
})
