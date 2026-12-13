// Run after building the site and installing Playwright and its Chromium browser.
const { chromium } = require("playwright")
const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")
const os = require("node:os")
const assert = require("node:assert/strict")

// Browser helpers often keep idle controls hidden with a stylesheet inside a shadow root.
async function overlayVisible(page) {
  return page.evaluate(() => {
    const host = document.body.appendChild(document.createElement("div"))
    const shadow = host.attachShadow({ mode: "open" })
    const style = document.createElement("style")
    style.textContent = ".idle { display: none }"
    const control = document.createElement("button")
    control.className = "idle"
    control.textContent = "Microphone"
    shadow.append(style, control)
    const visible = control.getClientRects().length > 0
    host.remove()
    return visible
  })
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "faultline-"))
  const ext = path.join(tmp, "extension")
  require("node:child_process").execFileSync("python3", [
    "-m",
    "zipfile",
    "-e",
    "public/faultline.zip",
    ext,
  ])
  // Headless tabs cannot click Chrome's toolbar to grant activeTab. Grant the local fixture host only.
  const manifest = JSON.parse(fs.readFileSync(ext + "/manifest.json"))
  assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "debugger", "storage", "webRequest"])
  assert.equal(manifest.host_permissions, undefined)
  manifest.host_permissions = ["http://127.0.0.1/*"]
  fs.writeFileSync(ext + "/manifest.json", JSON.stringify(manifest))
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost")
    if (url.pathname === "/slow") return setTimeout(() => res.end("ok"), 1100)
    if (url.pathname === "/api/ok" || url.pathname === "/outside") return res.end("ok")
    const file = path.join("public", url.pathname === "/" ? "/index.html" : url.pathname)
    if (!fs.existsSync(file)) {
      res.writeHead(404)
      return res.end()
    }
    const type = {
      ".html": "text/html",
      ".css": "text/css",
      ".js": "text/javascript",
      ".svg": "image/svg+xml",
      ".webp": "image/webp",
    }[path.extname(file)]
    if (type) res.setHeader("Content-Type", type)
    fs.createReadStream(file).pipe(res)
  })
  let context
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    const origin = "http://127.0.0.1:" + server.address().port
    context = await chromium.launchPersistentContext(path.join(tmp, "profile"), {
      channel: "chromium",
      headless: true,
      args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
    })
    context.setDefaultTimeout(10000)
    const errors = []
    context.on("weberror", (e) => errors.push(e.error().message))
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"))
    const base = new URL(worker.url()).href.replace(/worker.js$/, "")
    const page = context.pages()[0]
    fs.mkdirSync("artifacts", { recursive: true })
    const capture = async (p, name) => {
      await p.evaluate(() => document.fonts.ready)
      if (["scan-report", "scan-compare", "scan-mobile"].includes(name)) {
        const shot = await p.screenshot({
          type: "jpeg",
          quality: 86,
          animations: "disabled",
          fullPage: name === "scan-mobile",
        })
        for (const part of shot.toString("base64").match(/.{1,6000}/g))
          console.log("SHOT-" + name + " " + part)
      }
      const docs = { home: "home", recording: "dashboard", popup: "popup", check: "check", site: "scan" }
      if (process.env.UPDATE_SCREENSHOTS === "1" && docs[name])
        await p.screenshot({ path: "docs/" + docs[name] + ".jpg", quality: 79, animations: "disabled" })
      await p.screenshot({ path: "artifacts/" + name + ".png", animations: "disabled", fullPage: true })
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + " overflow",
      )
    }
    // Apply deployed headers to the website only. The tab under test must still be able to fetch.
    const headers = Object.fromEntries(
      require("../vercel.json").headers[0].headers.map(({ key, value }) => [key, value]),
    )
    await page.route("**/*", async (route) => {
      if (!route.request().isNavigationRequest()) return route.continue()
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), ...headers } })
    })
    await page.goto(origin)
    assert.equal(await overlayVisible(page), false, "Idle browser controls leaked onto the landing page")
    for (const name of [
      "dashboard.html",
      "check.html",
      "dashboard.js",
      "check.js",
      "site.html",
      "site.js",
    ]) {
      assert.equal(fs.existsSync(path.join("public", "extension", name)), false)
    }
    assert.equal(await page.locator('a[href*="dashboard"], a[href*="check.html"]').count(), 0)
    await page.waitForFunction(() => document.querySelector("#load").textContent.includes(" s"))
    await capture(page, "home")
    await page.click('.selector [data-index="1"]')
    assert.equal(await page.getAttribute(".glass", "data-active"), "1")
    await page.keyboard.press("ArrowRight")
    await page.waitForSelector("#load", { state: "visible" })
    await page.click("#theme")
    await page.setViewportSize({ width: 390, height: 844 })
    await capture(page, "mobile")
    for (const browser of ["firefox", "chrome"]) {
      await page.click('[data-browser="' + browser + '"]')
      await page.waitForSelector("#" + browser + "-install[open] a[download]")
    }
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 320, height: 680 })
    await capture(page, "compact")
    await page.unroute("**/*")
    await page.goto(base + "dashboard.html")
    await page.waitForSelector("#empty")
    assert.equal(await overlayVisible(page), false, "Idle browser controls leaked onto the dashboard")
    await capture(page, "dashboard")
    const popup = await context.newPage()
    await page.close()
    const target = await context.newPage()
    await target.goto(origin)
    await target.bringToFront()
    await popup.goto(base + "popup.html")
    await popup.setViewportSize({ width: 368, height: 600 })
    await popup.waitForSelector("#setup")
    await capture(popup, "popup")
    await target.evaluate(async () => {
      const box = document.createElement("div")
      box.style.width = "200vw"
      box.textContent = "private content"
      document.body.append(box)
      const img = new Image(64, 64)
      img.src = "/broken?private=one"
      document.body.append(img)
      const response = await fetch("/slow?private=two")
      await response.text()
    })
    // Resource timing is published after the response body finishes.
    await target.waitForFunction(
      () => performance.getEntriesByName(location.origin + "/slow?private=two", "resource").length > 0,
    )
    const openCheck = context.waitForEvent("page")
    await popup.click("#scan")
    const check = await openCheck
    await check.waitForSelector("#findings .finding")
    await capture(check, "check")
    const result = await check.evaluate(async () => (await chrome.storage.session.get("check")).check)
    assert.ok(result.timing.load > 0 && result.timing.ttfb >= 0)
    assert.ok(result.findings.some((f) => f.key === "overflow"))
    assert.ok(result.findings.some((f) => f.key === "broken"))
    const slow = result.resources.find((r) => r.address === "/slow")
    assert.ok(result.slow >= 1 && slow?.wait >= 1000, JSON.stringify(result.resources))
    assert.ok(!JSON.stringify(result).includes("private"))
    await check
      .locator(".finding")
      .filter({ hasText: "Horizontal overflow" })
      .first()
      .locator("button")
      .click()
    await target.waitForFunction(
      () => document.querySelector("body > div:last-of-type").getAnimations().length > 0,
    )
    const exported = check.waitForEvent("download")
    await check.click("#save")
    assert.match(fs.readFileSync(await (await exported).path(), "utf8"), /Horizontal overflow/)
    await target.reload()
    await check.locator(".finding button").first().click()
    await check.waitForSelector("#error:not(:empty)")
    await check.click("#again")
    await check.waitForFunction(
      () => !document.querySelector("#again").disabled && !document.querySelector("#error").textContent,
    )
    assert.equal(await check.getByText("Horizontal overflow", { exact: false }).count(), 0)
    await check.click("#remove")
    await check.waitForSelector("#noCheck")
    await check.close()
    await target.bringToFront()
    await popup.click('[data-mode="http"]')
    await capture(popup, "http-test")
    const get = (url, method = "GET") =>
      target.evaluate(
        async ([url, method]) => {
          try {
            const response = await fetch(url, { method })
            await response.text()
            return response.status
          } catch {
            return 0
          }
        },
        [url, method],
      )
    async function start(mode) {
      await target.bringToFront()
      await popup.click('[data-mode="' + mode + '"]')
      if (mode !== "watch") await popup.fill("#path", "/api/")
      await popup.click("#start")
      await popup.waitForSelector("#running, #error:not(:empty)")
      assert.equal(await popup.textContent("#error"), "")
    }
    async function stop() {
      await popup.click("#stop")
      await popup.waitForSelector("#setup")
      assert.equal(await get("/api/ok"), 200)
    }
    await start("watch")
    await target.reload()
    await get("/missing?private=secret")
    await popup.waitForFunction(() => parseInt(document.querySelector("#summary").textContent) > 1)
    const board = await context.newPage()
    await board.goto(base + "dashboard.html")
    await board.waitForSelector(".Failed")
    await capture(board, "recording")
    await board.locator("#list button").filter({ hasText: "missing" }).click()
    assert.ok(!(await board.innerText("#detail")).includes("secret"))
    await board.keyboard.press("Escape")
    const downloaded = board.waitForEvent("download")
    await board.click("#export")
    const report = await (await downloaded).path()
    await stop()
    await board.waitForSelector("#import")
    await board.setInputFiles("#file", report)
    await board.waitForSelector("#back")
    await board.setViewportSize({ width: 390, height: 844 })
    await capture(board, "report")
    assert.match(await board.innerText("#latency"), /P95/)
    await board.click("#theme")
    await capture(board, "report-light")
    await board.click('[data-filter="Failed"]')
    await board.fill("#query", "missing")
    assert.equal(await board.locator("#list button").count(), 1)
    await board.click("#back")
    await board.waitForSelector("#back", { state: "hidden" })
    assert.equal(await board.inputValue("#query"), "")
    assert.ok((await board.locator("#list button").count()) > 1)
    await board.setInputFiles("#file", {
      name: "capture.har",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          log: {
            entries: [
              {
                request: { method: "GET", url: origin + "/archive?private=test" },
                response: { status: 200, bodySize: 410 },
                time: 2000,
              },
            ],
          },
        }),
      ),
    })
    await board.waitForSelector("#back")
    assert.equal(await board.textContent("#total"), "1")
    assert.ok(!(await board.innerText("#list")).includes("private"))
    await board.click("#clear")
    await board.click('#confirm button[value="yes"]')
    await board.waitForSelector(".Failed")
    await board.click("#clear")
    await board.click('#confirm button[value="yes"]')
    await board.waitForSelector("#empty")
    await start("http")
    assert.equal(await get("/api/ok"), 500)
    assert.equal(await get("/api/ok", "POST"), 200)
    assert.equal(await get("/outside"), 200)
    await board.waitForSelector(".Test")
    await stop()
    await start("offline")
    assert.equal(await get("/api/ok"), 0)
    await stop()
    await start("delay")
    const before = Date.now()
    assert.equal(await get("/api/ok"), 200)
    assert.ok(Date.now() - before >= 950)
    await stop()
    await start("timeout")
    assert.equal(await get("/api/ok"), 0)
    await stop()
    await start("watch")
    await target.goto("about:blank")
    await board.waitForSelector("#stop", { state: "hidden" })
    await popup.waitForSelector("#running", { state: "hidden" })
    await require("./site.cjs")(context, base, capture)
    assert.deepEqual(errors, [])
    console.log("Landing, popup, all five modes, recording, export, import and recovery passed.")
  } finally {
    await context?.close()
    server.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
