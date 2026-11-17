const test = require("node:test")
const assert = require("node:assert/strict")
const vm = require("node:vm")
const { scanPage } = require("../extension/scan")
function scan(entries) {
  const location = { origin: "https://app.test", pathname: "/home", protocol: "https:" }
  const document = {
    documentElement: { clientWidth: 390, clientHeight: 844, scrollWidth: 390 },
    body: {
      getElementsByTagName() {
        return []
      },
    },
  }
  class Observer {
    static supportedEntryTypes = Object.keys(entries)
    observe({ type }) {
      this.type = type
    }
    takeRecords() {
      return entries[this.type]
    }
    disconnect() {}
  }
  const performance = {
    getEntriesByType: (type) => entries[type] || [],
    getEntriesByName: (name) => entries[name] || [],
  }
  return vm.runInNewContext("(" + scanPage.toString() + ")(location.origin)", {
    location,
    document,
    performance,
    PerformanceObserver: Observer,
    URL,
  })
}
test("page timing reports missing values without treating them as zero", () => {
  const { timing } = scan({ navigation: [{ responseStart: 150.5, loadEventEnd: 0 }] })
  assert.equal(timing.ttfb, 151)
  assert.equal(timing.load, null)
  assert.equal(timing.lcp, null)
  assert.equal(timing.cls, null)
})
test("layout shift uses the largest burst and excludes recent input", () => {
  const shifts = [0, 900, 1800, 2700, 3600, 4500, 5100, 6800, 6900].map((startTime) => ({
    startTime,
    value: 0.03,
  }))
  shifts.push({ startTime: 7000, value: 1, hadRecentInput: true })
  assert.equal(scan({ "layout-shift": shifts }).timing.cls, 0.18)
  assert.equal(scan({ "layout-shift": [] }).timing.cls, 0)
})
test("resource timing strips secrets and does not guess cross-origin phases", () => {
  const c = scan({
    resource: [
      {
        name: "https://user:secret@cdn.test/image?secret#secret",
        duration: 2500,
        responseStart: 0,
        startTime: 1,
        responseEnd: 2501,
      },
      {
        name: "https://app.test/items?secret",
        duration: 1200,
        startTime: 50,
        responseStart: 1150,
        responseEnd: 1250,
        transferSize: 2000000,
      },
      { name: "data:text/plain,secret", duration: 3456 },
    ],
  })
  assert.ok(!JSON.stringify(c).includes("secret"))
  assert.equal(c.slow, 2)
  assert.equal(c.large, 1)
  assert.equal(c.resources[0].wait, null)
  assert.equal(c.resources[1].wait, 1100)
  assert.equal(c.resources[1].download, 100)
})
