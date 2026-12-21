#!/usr/bin/env node
const fs = require("node:fs")
const path = require("node:path")
const http = require("node:http")
const { randomBytes, createHash } = require("node:crypto")
const { parseArgs } = require("node:util")
const { scan, options } = require("./scan.cjs")
const har = require("../extension/har.js")
const home = path.resolve(process.env.FAULTLINE_DIR || ".faultline")
const port = 4827
const base = "http://127.0.0.1:" + port
const random = () => randomBytes(24).toString("hex")
function html(data) {
  return fs
    .readFileSync(path.join(__dirname, "report.html"), "utf8")
    .replace("CSS_SLOT", () =>
      fs
        .readFileSync(path.join(__dirname, "report.css"), "utf8")
        .replace("FONT_SLOT", () =>
          fs.readFileSync(path.join(__dirname, "../extension/inter.woff")).toString("base64"),
        ),
    )
    .replace("LOGO_SLOT", () => fs.readFileSync(path.join(__dirname, "../extension/mark.svg"), "utf8"))
    .replace("JS_SLOT", () => fs.readFileSync(path.join(__dirname, "report.js"), "utf8"))
    .replace("HAR_SLOT", () => har.toString())
    .replace("DATA_SLOT", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
}
function fileFor(id) {
  if (!/^[a-f0-9]{48}$/.test(id)) throw Error("Unknown report")
  return path.join(home, id + ".html")
}
async function run(input, progress, signal) {
  const o = options(input)
  fs.mkdirSync(home, { recursive: true, mode: 0o700 })
  const key = createHash("sha256")
    .update(JSON.stringify([o.start, o.profile]))
    .digest("hex")
  const file = path.join(home, key + ".json")
  const baseline = input.baseline || file
  const prior = fs.existsSync(baseline) ? JSON.parse(fs.readFileSync(baseline, "utf8")) : null
  if (input.baseline && (!prior || prior.options?.start !== o.start || prior.options.profile !== o.profile))
    throw Error("Baseline URL or network profile does not match.")
  const data = await scan(input, prior, progress, signal)
  const id = random()
  fs.writeFileSync(fileFor(id), html(data), { mode: 0o600 })
  const { before, ...snapshot } = data
  fs.writeFileSync(file + ".tmp", JSON.stringify(snapshot), { mode: 0o600 })
  fs.renameSync(file + ".tmp", file)
  fs.writeFileSync(
    path.join(home, "latest.har"),
    JSON.stringify(har(data.pages.flatMap((p) => p.requests))),
    { mode: 0o600 },
  )
  return {
    id,
    count: data.pages.length,
    high: data.high,
    issues: data.issues.length,
    fixed: data.fixed.length,
    complete: data.complete,
    baseline: path.basename(file),
  }
}
async function notify(result) {
  const { FAULTLINE_HEARTBEAT, FAULTLINE_ALERT } = process.env
  const ok = result?.complete && result.high === 0
  const target = ok ? FAULTLINE_HEARTBEAT : FAULTLINE_ALERT
  if (!target) return
  if (new URL(target).protocol !== "https:") throw Error("Use HTTPS for notifications.")
  const r = await fetch(target, {
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    ...(ok
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "faultline",
            project: process.env.FAULTLINE_PROJECT || "Site",
            high: result?.high,
            complete: !!result?.complete,
          }),
        }),
  })
  if (!r.ok) throw Error("Monitor rejected notification.")
}
function serve(onReady) {
  const token = random()
  let running = false
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; img-src data:; font-src data:; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    const fail = (code, message) => {
      res.writeHead(code)
      res.end(message)
    }
    if (req.headers.host !== "127.0.0.1:" + port) return fail(400, "Unexpected host")
    const match = req.url.match(/^\/reports\/([a-f0-9]{48})\.html$/)
    if (req.method === "GET" && match && fs.existsSync(fileFor(match[1]))) {
      res.setHeader("Content-Type", "text/html; charset=UTF-8")
      fs.createReadStream(fileFor(match[1])).pipe(res)
      return
    }
    if (req.url !== "/run") return fail(404, "Unknown path")
    const origin = req.headers.origin
    if (origin && origin !== base && !/^(chrome|moz)-extension:\/\/[a-z0-9-]+$/.test(origin))
      return fail(403, "Unexpected origin")
    if (origin) res.setHeader("Access-Control-Allow-Origin", origin)
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type")
      res.setHeader("Access-Control-Allow-Methods", "POST")
      res.end()
      return
    }
    if (req.method !== "POST" || req.headers.authorization !== "Bearer " + token)
      return fail(403, "Copy the current pairing code from your terminal.")
    let raw = ""
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 4096) return fail(413, "Invalid settings")
    }
    if (running) return fail(409, "A scan is already running.")
    running = true
    const controller = new AbortController()
    res.on("close", () => controller.abort())
    res.setHeader("Content-Type", "application/x-ndjson")
    const send = (data) => res.write(JSON.stringify(data) + "\n")
    try {
      const { url, profile, auth, forms, faults, limit } = JSON.parse(raw)
      const summary = await run({ url, profile, auth, forms, faults, limit }, send, controller.signal)
      send({ summary })
    } catch (error) {
      send({ error: error.message.split("\n")[0] })
    } finally {
      running = false
      res.end()
    }
  })
  server.listen(port, "127.0.0.1", () =>
    onReady
      ? onReady(token)
      : console.log("Faultline on " + base + "\nPairing code  " + token + "\nKeep this terminal open."),
  )
  return server
}
async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      serve: { type: "boolean" },
      ci: { type: "boolean" },
      limit: { type: "string" },
      baseline: { type: "string" },
      profile: { type: "string" },
      auth: { type: "string" },
      forms: { type: "boolean" },
      faults: { type: "boolean" },
    },
  })
  if (values.serve) return serve()
  if (positionals.length !== 1) throw Error("Pass one site URL or --serve.")
  let result
  try {
    result = await run({ ...values, url: positionals[0] }, (e) => console.log(e.step, e.url))
    console.log(
      result.count +
        " pages, " +
        result.issues +
        " issues, " +
        result.high +
        " High, " +
        result.fixed +
        " fixed.",
    )
    console.log("Report", fileFor(result.id), "\nBaseline", path.join(home, result.baseline))
    if (values.ci) process.exitCode = result.high ? 1 : result.complete ? 0 : 2
  } finally {
    await notify(result)
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message)
    process.exitCode = 2
  })
module.exports = { run, html, serve }
