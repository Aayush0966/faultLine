const test = require("node:test")
const assert = require("node:assert/strict")
const F = require("../extension/core")
const session = {
  origin: "https://app.test",
  mode: "http",
  status: 503,
  seconds: 60,
  delay: 500,
  path: "/api/",
  end: Date.now() + 60000,
}
const check = (url, method = "GET", resourceType = "Fetch", overrides = {}) =>
  F.matches({ ...session, ...overrides }, { request: { url, method }, resourceType })
test("only live same-origin GET calls to the chosen prefix qualify", () => {
  const url = "https://app.test/api/items"
  assert.ok(check(url))
  assert.ok(check(url, "GET", "XHR"))
  for (const other of [
    "https://app.test:9000/api/items",
    "https://other.test/api/items",
    "http://app.test/api/items",
    "https://app.test/apix",
    "https://app.test/api/../public",
  ])
    assert.ok(!check(other))
  assert.ok(!check(url, "POST"))
  assert.ok(!check(url, "GET", "Document"))
  for (const overrides of [{ mode: "watch" }, { end: 0 }]) assert.ok(!check(url, "GET", "Fetch", overrides))
})
test("unsupported pages and invalid settings fail closed", () => {
  for (const url of ["chrome://settings", "file:///tmp/a", "about:blank"])
    assert.throws(() => F.target(url))
  assert.equal(F.config(session).status, 503)
  for (const change of [
    { seconds: 0 },
    { delay: 30000 },
    { status: 200 },
    { path: "api" },
    { path: "/?token" },
    { mode: "constructor" },
  ])
    assert.throws(() => F.config({ ...session, ...change }))
})
const entry = {
  request: { url: "https://user:secret@app.test/icon?secret#secret", headers: ["secret"], method: "GET" },
  response: { status: 404, bodySize: 42, content: { text: "secret" } },
  time: 12.3,
  startedDateTime: "2026-01-01T00:00:00Z",
}
test("HAR import and round trip retain only diagnostic fields", () => {
  const rows = F.parseReport({ log: { entries: [entry] } })
  assert.equal(rows[0].path, "/icon")
  assert.equal(rows[0].ms, 12)
  assert.equal(rows[0].bytes, 42)
  assert.ok(!JSON.stringify(rows).includes("secret"))
  assert.deepEqual(F.parseReport({ faultline: 1, rows }), rows)
})
test("invalid, empty, unsupported and oversized input is rejected", () => {
  for (const value of [
    null,
    {},
    { log: { entries: [{}] } },
    { faultline: 1, rows: [] },
    { log: { entries: Array(10001).fill(entry) } },
  ])
    assert.throws(() => F.parseReport(value))
})
test("failures, threshold boundaries and deliberate tests are distinct", () => {
  for (const [row, expected] of [
    [{ status: 0 }, "Failed"],
    [{ status: 429 }, "Failed"],
    [{ status: 200, error: "aborted" }, "Failed"],
    [{ status: 200, ms: 1000 }, "Slow"],
    [{ status: 200, bytes: 1048576 }, "Large"],
    [{ status: 200, ms: 999 }, "OK"],
    [{ status: 503, test: "HTTP 503" }, "Test"],
  ]) {
    assert.equal(F.issue(row), expected)
    assert.ok(F.advice(row))
  }
})
test("network percentiles use timed requests and skip intentional faults", () => {
  assert.equal(F.latency([{ ms: null }, { ms: 3000, test: "Timeout" }]), null)
  const rows = Array.from({ length: 20 }, (_, i) => ({ ms: 20 - i }))
  assert.deepEqual(F.latency([...rows, { ms: 500, test: "Latency" }]), {
    count: 20,
    median: 11,
    p95: 19,
    worst: 20,
  })
  assert.equal(F.latency([{ ms: 0 }, { ms: null }]).median, 0)
})
