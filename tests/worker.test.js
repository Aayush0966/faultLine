const test = require("node:test")
const assert = require("node:assert/strict")
const vm = require("node:vm")
const fs = require("node:fs")
const Faultline = require("../extension/core")
const origin = "http://localhost:4100",
  tabId = 12
function harness() {
  const commands = [],
    handlers = {}
  const hook = (key) => ({ addListener: (fn) => (handlers[key] = fn) })
  let report
  const chrome = {
    runtime: { id: "test", onMessage: hook("message") },
    storage: {
      session: {
        get: async () => ({}),
        set: async (data) => {
          report = structuredClone(data.report)
        },
      },
    },
    tabs: { get: async () => ({ id: tabId, active: true, url: origin }) },
    action: { setBadgeText: async () => {} },
    debugger: {
      onEvent: hook("event"),
      onDetach: hook("detach"),
      attach: async () => {},
      detach: async () => commands.push("detach"),
      sendCommand: async (_, method, params) => {
        commands.push({ method, params })
        if (method === "Page.getFrameTree") return { frameTree: { frame: { url: origin } } }
      },
    },
  }
  vm.runInNewContext(fs.readFileSync("extension/worker.js", "utf8"), {
    Faultline,
    chrome,
    importScripts() {},
    setTimeout,
    clearTimeout,
    URL,
    btoa,
  })
  async function send(action, mode) {
    const result = await new Promise((resolve) =>
      handlers.message(
        { action, origin, tabId, options: { mode, seconds: 30, delay: 500, status: 503, path: "/api" } },
        { id: "test" },
        resolve,
      ),
    )
    await Promise.resolve()
    assert.ok(result.ok, result.error)
  }
  const event = (name, data, id = tabId) => handlers.event({ tabId: id }, name, { requestId: "a", ...data })
  return { send, event, commands, report: () => report }
}
const request = { url: origin + "/api?token=secret", method: "GET" }
test("monitor records finished requests, excludes other tabs, never enables interception", async () => {
  const { send, event, commands, report } = harness()
  await send("start", "watch")
  assert.equal(
    commands.some((c) => c.method === "Fetch.enable"),
    false,
  )
  event("Network.requestWillBeSent", { request, type: "Fetch", timestamp: 2, wallTime: 3 })
  event("Network.loadingFailed", { timestamp: 2.1, errorText: "net::ERR_FAILED" }, 44)
  event("Network.responseReceived", { response: { status: 200 } })
  event("Network.loadingFinished", { timestamp: 3, encodedDataLength: 4096 })
  await send("stop")
  assert.equal(report().rows[0].ms, 1000)
  assert.equal(report().rows[0].status, 200)
  assert.ok(!JSON.stringify(report()).includes("secret"))
  await send("clear")
  assert.equal(report().rows.length, 0)
})
test("HTTP test fulfills before the server and marks intentional failures", async () => {
  const { send, event, commands, report } = harness()
  await send("start", "http")
  event("Network.requestWillBeSent", { request, type: "Fetch", timestamp: 2, wallTime: 3 })
  await event("Fetch.requestPaused", { networkId: "a", resourceType: "Fetch", request })
  assert.equal(commands.at(-1).method, "Fetch.fulfillRequest")
  assert.equal(commands.at(-1).params.responseCode, 503)
  event("Network.loadingFinished", { timestamp: 2.02 })
  await send("stop")
  assert.equal(report().rows[0].test, "HTTP 503")
})
test("stop cancels pending timers and a different origin detaches", async () => {
  const { send, event, commands, report } = harness()
  await send("start", "timeout")
  const pending = event("Fetch.requestPaused", { resourceType: "XHR", request })
  event("Page.frameNavigated", { frame: { url: "https://other.test/" } })
  await pending
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(commands.at(-1), "detach")
  assert.equal(report().active, null)
  assert.ok(!commands.some((c) => c.method === "Fetch.failRequest"))
})
test("an interception that arrives before the Network event is still identified", async () => {
  const { send, event, report } = harness()
  await send("start", "offline")
  await event("Fetch.requestPaused", { networkId: "a", resourceType: "Fetch", request })
  event("Network.requestWillBeSent", { request, type: "Fetch", timestamp: 2, wallTime: 3 })
  event("Network.loadingFailed", { timestamp: 2.1, errorText: "net::ERR_INTERNET_DISCONNECTED" })
  await send("stop")
  assert.equal(report().rows[0].test, "Offline")
})
