const test = require("node:test")
const assert = require("node:assert/strict")
const vm = require("node:vm")
const fs = require("node:fs")
const Faultline = require("../extension/core")
const origin = "http://localhost:4100"
const site = "http://localhost/*"

function setup(allowed = true) {
  const handlers = {}
  const hook = (key) => ({
    addListener(fn) {
      handlers[key] = fn
    },
    removeListener() {
      delete handlers[key]
    },
  })
  const reports = []
  const browser = {
    runtime: { id: "test", getURL: (path) => "moz-extension://app" + path, onMessage: hook("message") },
    browserAction: { setBadgeText: async () => {} },
    tabs: {
      get: async (id) => ({ id, active: true, url: origin }),
      onRemoved: hook("closed"),
      onUpdated: hook("updated"),
    },
    permissions: {
      contains: async ({ origins }) => allowed && origins[0] === site,
      onRemoved: hook("revoked"),
    },
    webRequest: {
      onBeforeRequest: hook("before"),
      onCompleted: hook("finish"),
      onBeforeRedirect: hook("redirect"),
      onErrorOccurred: hook("error"),
    },
    storage: { session: { set: async (data) => reports.push(structuredClone(data.report)) } },
  }
  vm.runInNewContext(fs.readFileSync("source/firefox/background.js", "utf8"), {
    browser,
    Faultline,
    Date,
    setTimeout,
    clearTimeout,
  })
  const send = (action, mode = "offline") =>
    handlers.message(
      { action, origin, tabId: 1, options: { mode, seconds: 30, path: "/api/", delay: 1000, status: 500 } },
      { id: "test", url: "moz-extension://app/popup.html" },
    )
  return { handlers, send, reports }
}
const event = {
  tabId: 1,
  method: "GET",
  type: "xmlhttprequest",
  requestId: "request",
  url: origin + "/api/items?secret",
  timeStamp: 1000,
}

test("Firefox requires permission for the selected host", async () => {
  const { send, handlers } = setup(false)
  assert.match((await send("start")).error, /permission/)
  assert.ok(!handlers.before)
})
test("Firefox limits faults to the selected origin, tab, method and path", async () => {
  const { send, handlers, reports } = setup()
  assert.ok((await send("start")).ok)
  for (const partial of [
    { tabId: 2 },
    { method: "POST" },
    { url: "http://localhost:4200/api/items" },
    { url: origin + "/other" },
    { type: "image" },
  ])
    assert.equal(handlers.before({ ...event, ...partial }), undefined)
  assert.equal(handlers.before(event).cancel, true)
  handlers.error({ ...event, timeStamp: 1010, error: "failure" })
  await send("stop")
  assert.ok(!handlers.before)
  assert.equal(reports.at(-1).rows[0].test, "Offline")
  assert.ok(!JSON.stringify(reports).includes("secret"))
})
test("Firefox releases waiting calls on permission revocation", async () => {
  const { send, handlers, reports } = setup()
  await send("start", "timeout")
  const paused = handlers.before(event)
  handlers.revoked({ origins: [site] })
  assert.equal((await paused).cancel, false)
  assert.equal(reports.at(-1).active, null)
})
