// Run after building the site and installing Playwright and its Chromium browser.
const { chromium } = require("playwright")
const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")
const os = require("node:os")
const assert = require("node:assert/strict")

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "faultline-"))
  const ext = path.join(tmp, "extension")
  fs.cpSync("extension", ext, { recursive: true })
  // Headless tabs cannot click Chrome's toolbar to grant activeTab. Grant the local fixture host only.
  const manifest = JSON.parse(fs.readFileSync(ext + "/manifest.json"))
  manifest.host_permissions = ["http://127.0.0.1/*"]
  fs.writeFileSync(ext + "/manifest.json", JSON.stringify(manifest))
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost")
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
    await worker.evaluate(() => chrome.debugger.onEvent.addListener((tab,method,e)=>{
      if (["Fetch.requestPaused","Network.requestWillBeSent","Network.loadingFinished","Network.loadingFailed","Network.responseReceived"].includes(method))
        console.log("CDP",method,e.requestId,e.networkId,e.response?.status)
    }))
    context.on("console",msg=>{if(msg.text().startsWith("CDP")) console.log(msg.text())})
    const base = new URL(worker.url()).href.replace(/worker.js$/, "")
    const page = context.pages()[0]
    fs.mkdirSync("artifacts", { recursive: true })
    const capture = async (p, name) => {
      await p.evaluate(() => document.fonts.ready)
      await p.screenshot({ path: "artifacts/" + name + ".png", animations: "disabled", fullPage: true })
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + " overflow",
      )
    }
    await page.goto(origin)
    await capture(page, "home")
    await page.click("#theme")
    await page.setViewportSize({ width: 390, height: 844 })
    await capture(page, "mobile")
    await page.click("nav .btn")
    await page.waitForSelector("#empty")
    await capture(page, "dashboard")
    const popup = await context.newPage()
    const target = await context.newPage()
    await target.goto(origin)
    await target.bringToFront()
    await popup.goto(base + "popup.html")
    await popup.setViewportSize({ width: 368, height: 600 })
    await popup.waitForSelector("#setup")
    await capture(popup, "popup")
    for(const [name, file] of [["home",origin],["dashboard",origin+"/extension/dashboard.html"],["popup",base+"popup.html"]]){
      const preview=await context.newPage()
      await preview.setViewportSize({width:name==="popup"?368:1280,height:name==="popup"?600:850})
      await preview.goto(file)
      await preview.evaluate(()=>document.fonts.ready)
      const data=await preview.screenshot({animations:"disabled",type:"jpeg",quality:42})
      for (const chunk of data.toString("base64").match(/.{1,6000}/g)) console.log("layout-"+name+" "+chunk)
      await preview.close()
    }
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
    await get("/missing?private=secret")
    await popup.waitForFunction(() => document.querySelector("#summary").textContent.startsWith("1 "))
    const board = await context.newPage()
    await board.goto(base + "dashboard.html")
    await board.waitForSelector(".Failed")
    await capture(board, "recording")
    await board.click("#list button")
    assert.ok(!(await board.innerText("#detail")).includes("secret"))
    await board.keyboard.press("Escape")
    const downloaded = board.waitForEvent("download")
    await board.click("#export")
    const report = await (await downloaded).path()
    await page.setInputFiles("#file", report)
    await page.waitForSelector(".Failed")
    await capture(page, "report")
    await stop()
    await start("http")
    assert.equal(await get("/api/ok"), 500)
    assert.equal(await get("/api/ok", "POST"), 200)
    assert.equal(await get("/outside"), 200)
    await board.waitForSelector(".Test").catch(async error=>{
      console.log("Report",await board.innerText("main"))
      console.log("Worker",await worker.evaluate(()=>chrome.storage.session.get("report")))
      throw error
    })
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
