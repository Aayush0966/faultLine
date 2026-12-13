const site = location.hash.slice(1)
function finish(result) {
  location.replace(site + "checks?" + encodeURIComponent(result))
}
async function run() {
  const target = await browser.tabs.create({ url: site })
  const wait = async (fn, label) => {
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      if (await fn()) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const info = await browser.storage.session.get("report")
    throw Error("Timeout: " + label + " " + JSON.stringify(info))
  }
  await wait(async () => (await browser.tabs.get(target.id)).status === "complete", "target")
  const frame = document.createElement("iframe")
  frame.src = "popup.html"
  document.body.append(frame)
  const el = (sel) => frame.contentDocument?.querySelector(sel)
  await wait(() => el("#setup") && !el("#setup").hidden, "popup")
  const report = async () => (await browser.storage.session.get("report")).report
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  async function start(mode) {
    el('[data-mode="' + mode + '"]').click()
    el("#path").value = "/api/"
    el("#start").click()
    await wait(() => !el("#running").hidden || el("#error").textContent, "start " + mode)
    check(!el("#error").textContent, el("#error").textContent)
  }
  async function stop() {
    el("#stop").click()
    await wait(() => !el("#setup").hidden, "stop")
    await request("/api/result", "GET", 200)
  }
  async function request(path, method, expected) {
    const [value] = await Promise.race([
      browser.tabs.executeScript(target.id, {
        code: `(async()=>{
        const button = document.getElementById('go')
        button.dataset.path = ${JSON.stringify(path)}
        button.dataset.method = ${JSON.stringify(method)}
        delete button.dataset.result
        button.click()
        while (!button.dataset.result) await new Promise(done=>setTimeout(done,30))
        return button.dataset.result
      })()`,
      }),
      new Promise((_, reject) => setTimeout(() => reject(Error("No result for " + path)), 7000)),
    ])
    const result = Number(value) || value
    check(
      expected === 0 ? String(result).includes("NetworkError") : result === expected,
      path + " expected " + expected + ", got " + result,
    )
  }
  await start("watch")
  await browser.tabs.reload(target.id)
  // tabs.reload may return while the previous document still reports "complete".
  await wait(async () => (await report()).rows.some((r) => r.type === "main_frame"), "reload")
  await request("/missing?private=secret", "GET", 404)
  await wait(async () => (await report()).rows.some((r) => r.status === 404), "monitoring")
  check(!JSON.stringify(await report()).includes("secret"), "query in report")
  const board = document.createElement("iframe")
  board.src = "dashboard.html"
  document.body.append(board)
  await wait(() => board.contentDocument?.querySelector(".Failed"), "dashboard")
  await stop()
  for (const mode of ["delay", "timeout", "offline", "http"]) {
    await start(mode)
    const then = Date.now()
    await request("/api/result", "GET", mode === "delay" ? 200 : mode === "http" ? 500 : 0)
    const elapsed = Date.now() - then
    if (mode === "delay") check(elapsed >= 950, "missing latency")
    if (mode === "timeout") check(elapsed >= 2950, "missing timeout")
    await request("/api/result", "POST", 200)
    await request("/outside", "GET", 200)
    await wait(async () => (await report()).rows.some((r) => r.test), mode + " reporting")
    await stop()
  }
  el("#scan").click()
  await wait(
    async () => (await browser.storage.session.get("check")).check || el("#error").textContent,
    "page scan",
  )
  const { check: scan } = await browser.storage.session.get("check")
  check(scan, el("#error").textContent)
  check(
    scan.findings.some((f) => f.key === "overflow"),
    "Firefox overflow finding",
  )
  check(
    scan.findings.some((f) => f.key === "clip"),
    "Firefox clipping finding",
  )
  check(!JSON.stringify(scan).includes("private"), "raw text in check")
  const results = document.createElement("iframe")
  results.src = "check.html"
  document.body.append(results)
  await wait(() => results.contentDocument?.querySelector(".finding button"), "Firefox check view")
  results.contentDocument.querySelector(".finding button").click()
  await wait(async () => (await browser.tabs.get(target.id)).active, "Firefox highlight")
  await start("watch")
  await browser.tabs.remove(target.id)
  await wait(async () => !(await report()).active, "tab close")
  const scanner = document.createElement("iframe")
  scanner.src = "site.html#url=" + encodeURIComponent(site)
  document.body.append(scanner)
  const get = (selector) => scanner.contentDocument?.querySelector(selector)
  await wait(() => get("#start") && !get("#start").disabled, "site scan settings")
  get("#limit").value = "1"
  get("#timeout").value = "4"
  await wait(() => get("#history").textContent, "history")
  get("#start").click()
  await wait(() => !get("#report").hidden || get("#error").textContent, "scan")
  check(!get("#error").textContent, get("#error").textContent)
  check(get("#routes").textContent.includes("200"), "No page status " + get("#routes").textContent)
  check(
    get("#coverage").textContent.includes("1 with console access"),
    "No console access " + get("#notes").textContent,
  )
  check(get("#list").textContent.includes("Horizontal overflow"), "No overflow finding")
}
run().then(
  () => finish("Passed"),
  (e) => finish("Failed: " + e.message + " " + e.stack),
)
