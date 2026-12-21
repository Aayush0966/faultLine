const http = require("node:http")
const assert = require("node:assert/strict")
module.exports = async function testSite(context, base, capture) {
  let fixed = false
  const paths = []
  const server = http.createServer((req, res) => {
    const origin = "http://" + req.headers.host
    const path = req.url.split("?")[0]
    paths.push(path)
    if (path === "/sitemap.xml") {
      res.setHeader("Content-Type", "application/xml")
      return res.end("<urlset><url><loc>" + origin + "/catalog</loc></url></urlset>")
    }
    if (path === "/api/inventory") {
      res.statusCode = fixed ? 200 : 503
      return res.end("{}")
    }
    if (path === "/shipping" && !fixed) res.statusCode = 404
    res.setHeader("Content-Type", "text/html")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.end(
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Inventory</title></head><body><h1>Inventory</h1>' +
        (path === "/store"
          ? '<a href="/shipping">Shipping</a><a href="/logout">Sign out</a><a href="?key=private">Private</a><div style="width:150vw">Wide</div><script>fetch("/api/inventory?secret=private");console.error("do not record");</script>'
          : "") +
        (path === "/catalog" ? '<input><a href="/store">Store</a>' : "") +
        "</body></html>",
    )
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  const origin = "http://127.0.0.1:" + server.address().port
  const viewer = await context.newPage()
  viewer.on("pageerror", (err) => console.log("Report error", err.message))
  try {
    await viewer.goto(base + "site.html#url=" + encodeURIComponent(origin + "/store"))
    await viewer.evaluate(() => {
      localStorage.theme = "light"
      if (document.documentElement.dataset.theme === "dark") document.getElementById("theme").click()
    })
    await viewer.fill("#limit", "3")
    await viewer.fill("#timeout", "6")
    await capture(viewer, "site")
    async function scan() {
      await viewer.click("#start")
      await viewer.waitForSelector("#report:not([hidden]),#error:not(:empty)", { timeout: 24000 })
      assert.equal(await viewer.textContent("#error"), "")
      console.log(
        "Scan summary",
        await viewer.textContent("#summary"),
        await viewer.textContent("#coverage"),
        await viewer.textContent("#notes"),
        await viewer.textContent("#routes"),
      )
    }
    await scan()
    await viewer.setViewportSize({ width: 1440, height: 940 })
    await capture(viewer, "scan-report")
    assert.equal(await viewer.locator("#scores button").count(), 8)
    assert(paths.includes("/catalog") && paths.includes("/shipping") && !paths.includes("/logout"))
    assert.match(await viewer.textContent("#coverage"), /3 with console access/)
    assert.match(await viewer.textContent("#coverage"), /3 with response headers/)
    await viewer.click('#priorities [value="High"]')
    assert.match(await viewer.textContent("#detail"), /503/)
    await viewer.selectOption("#page", origin + "/shipping")
    assert.match(await viewer.textContent("#detail"), /404/)
    await viewer.click("#reset")
    await viewer.click('#scores [value="Console"]')
    assert.match(await viewer.textContent("#detail"), /console.error/)
    assert(!(await viewer.textContent("#report")).includes("do not record"))
    await viewer.click("#reset")
    for (const id of ["json", "har"]) {
      const pending = viewer.waitForEvent("download")
      await viewer.click("#" + id)
      const text = require("node:fs").readFileSync(await (await pending).path(), "utf8")
      assert.ok(!text.includes("private") && !text.includes("do not record"))
      assert.ok(id === "json" ? JSON.parse(text).issues.length : JSON.parse(text).log.entries.length)
    }
    fixed = true
    await viewer.click("#again")
    await scan()
    await viewer.selectOption("#state", "Fixed")
    assert.match(await viewer.textContent("#list"), /API request failed/)
    await capture(viewer, "scan-compare")
    await viewer.setViewportSize({ width: 390, height: 844 })
    await capture(viewer, "scan-mobile")
    await viewer.click("#again")
    await viewer.click("#start")
    await viewer.click("#cancel")
    await viewer.waitForSelector("#setup:not([hidden])")
    assert.match(await viewer.textContent("#error"), /cancelled/)
    // Reload after the first batch to exercise the same persisted checkpoint used on restart.
    await viewer.setViewportSize({ width: 1280, height: 800 })
    await viewer.fill("#parallel", "1")
    await viewer.click("#start")
    await viewer.waitForFunction(() => document.querySelector("#count").textContent.startsWith("1 of "))
    const before = paths.filter((p) => p === "/store").length
    await viewer.reload()
    await viewer.click("#resume")
    await viewer.waitForSelector("#report:not([hidden])", { timeout: 24000 })
    assert.equal(paths.filter((p) => p === "/store").length, before)
    assert.equal(await viewer.locator("#routes button").count(), 3)
    console.log(
      "Whole-site discovery, evidence, filters, downloads, comparison, cancellation and resume passed.",
    )
  } finally {
    await viewer.close()
    server.close()
  }
}
