const http = require("node:http")
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const assert = require("node:assert/strict")
module.exports = async function testSite(context, base, capture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "faultline-scan-"))
  process.env.FAULTLINE_DIR = dir
  // Load the shipped runner with project-local Playwright so absent archive files fail CI.
  const bundle = fs.mkdtempSync(path.resolve("artifacts", "runner-"))
  require("node:child_process").execFileSync("python3", [
    "-m",
    "zipfile",
    "-e",
    "public/faultline-runner.zip",
    bundle,
  ])
  const { run, serve } = require(path.join(bundle, "runner/index.cjs"))
  let fixed = false,
    posts = 0
  const fixture = http.createServer((req, res) => {
    const origin = "http://" + req.headers.host
    const path = req.url.split("?")[0]
    if (req.method !== "GET") posts++
    if (path === "/sitemap.xml")
      return res.end("<urlset><url><loc>" + origin + "/about</loc></url></urlset>")
    if (path === "/api") {
      res.statusCode = fixed ? 200 : 503
      return res.end("{}")
    }
    if (path === "/missing" && !fixed) {
      res.statusCode = 404
      return res.end("missing")
    }
    res.setHeader("Content-Type", "text/html")
    res.end(
      '<html lang="en"><head><title>Test</title></head><body><h1>Fixture</h1>' +
        (path === "/"
          ? '<a href="/missing">Link</a><form method="post"><input type="email" required><button type="submit">Submit</button></form><script>fetch("/api?key=private");' +
            (fixed ? "" : 'throw Error("private")') +
            "</script>"
          : "") +
        "</body></html>",
    )
  })
  await new Promise((resolve) => fixture.listen(0, "127.0.0.1", resolve))
  const url = "http://127.0.0.1:" + fixture.address().port + "/"
  let code
  const server = serve((value) => (code = value))
  try {
    const first = await run({ url, forms: true, faults: true })
    assert.equal(first.count, 3)
    assert.ok(first.high >= 3)
    assert.equal(posts, 0)
    const snapshot = JSON.parse(fs.readFileSync(path.join(dir, first.baseline)))
    assert.ok(snapshot.pages[0].desktop?.startsWith("data:image/jpeg"))
    assert.equal(snapshot.tests.length, 4)
    assert.equal(snapshot.tests[0].outcome, "HTTP 503 injected · JS exception")
    assert.ok(snapshot.tests[3].outcome.includes("2 submit"))
    assert.equal(JSON.stringify(snapshot).includes("key=private"), false)
    fixed = true
    const second = await run({ url })
    assert.equal(second.high, 0)
    assert.ok(second.fixed >= 3)
    const viewer = await context.newPage()
    await viewer.goto("http://127.0.0.1:4827/reports/" + second.id + ".html")
    await viewer.waitForSelector(".row")
    await capture(viewer, "scan-report")
    await viewer.selectOption("#state", { label: "Fixed" })
    await viewer.locator("#list .row").first().click()
    await viewer.waitForSelector("#detail img")
    await viewer.keyboard.press("ArrowDown")
    assert.equal(await viewer.locator("#list .row").nth(1).getAttribute("aria-pressed"), "true")
    await viewer.click('[data-view="pages"]')
    assert.equal(await viewer.locator("#tree button").count(), 3)
    await viewer.selectOption("#jump", { label: "/about" })
    assert.equal(await viewer.textContent("#route h2"), "/about")
    await viewer.click("#in")
    assert.equal(await viewer.textContent("#zoom"), "120%")
    await viewer.locator("#tree button").last().click()
    await viewer.waitForSelector("#route img")
    await capture(viewer, "page-map")
    await viewer.click('[data-view="compare"]')
    await viewer.waitForSelector(".slider input", { state: "attached" })
    await viewer.locator(".slider input").press("ArrowRight")
    assert.equal(await viewer.inputValue(".slider input"), "51")
    await viewer.click("#diff")
    await viewer.waitForSelector("#comparison canvas")
    await viewer.waitForFunction(() =>
      document.querySelector("#result").textContent.includes("pixels changed"),
    )
    await viewer.click("#again")
    await viewer.click("#cancel")
    await viewer.click('[data-view="issues"]')
    await viewer.setViewportSize({ width: 390, height: 844 })
    await capture(viewer, "report-mobile")
    await viewer.setViewportSize({ width: 1280, height: 720 })
    await viewer.goto(base + "site.html#url=" + encodeURIComponent(url))
    assert.equal(await viewer.inputValue("#url"), url)
    await capture(viewer, "site")
    await viewer.setViewportSize({ width: 390, height: 844 })
    await capture(viewer, "scan-mobile")
    await viewer.fill("#token", code)
    await viewer.fill("#limit", "1")
    await viewer.click("#start")
    await viewer.waitForSelector("#progress a, #error:not(:empty)", { timeout: 25000 })
    assert.equal(await viewer.textContent("#error"), "")
    await viewer.close()
    console.log("Site crawl, form guards, screenshots, API faults, comparison and report passed.")
  } finally {
    server.close()
    fixture.close()
    fs.rmSync(bundle, { recursive: true, force: true })
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
