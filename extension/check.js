const metrics = [
  [
    "ttfb",
    "First byte",
    800,
    "The first byte arrived late. Compare redirects, connection setup and server response time.",
  ],
  [
    "fcp",
    "First content",
    1800,
    "Content appeared late. Check for blocking stylesheets, fonts and scripts.",
  ],
  [
    "lcp",
    "Largest paint",
    2500,
    "The largest content appeared late. Check the main image size, priority and rendering delays.",
  ],
  [
    "cls",
    "Layout shift",
    0.1,
    "Content moved during loading. Reserve space for images, embeds and late content.",
  ],
  ["load", "Window load", null, ""],
]
const checks = {
  overflow: [
    "Horizontal overflow",
    "Check fixed widths and flex children. Try max-width: 100% or min-width: 0.",
  ],
  clip: ["Clipped content", "Check the container width, text wrapping and overflow rules."],
  broken: ["Broken image", "Check the image URL, server response and file format."],
  alt: ["Missing alternative text", 'Describe the image, or set alt="" for a decorative image.'],
  pixels: ["Oversized image", "Use srcset and sizes to serve a smaller version for this viewport."],
  target: ["Small control", "Check the spacing and enlarge the clickable area where possible."],
}
let current
function node(tag, label, cls) {
  const item = document.createElement(tag)
  if (cls) item.className = cls
  item.textContent = label
  return item
}
const time = (value) =>
  value == null ? "—" : value >= 1000 ? (value / 1000).toFixed(2) + " s" : value + " ms"
const format = (key, n) => (key === "cls" ? (n == null ? "—" : n.toFixed(3)) : time(n))
function bottleneck(r) {
  if (r.wait == null) return "The browser only exposed total time."
  if (r.duration < 1000) return ""
  if (r.download > r.wait) return "Most time went to downloading. Check compression, file size and caching."
  return "Most time passed before the first byte. Check queueing, connection setup and server time."
}
function warn(message) {
  $("#error").textContent = message
  $("#error").scrollIntoView({ block: "center" })
}
async function reveal(item) {
  try {
    const { tabId, origin, path, documentTime, width } = current
    const [frame] = await api.scripting.executeScript({
      target: { tabId },
      func: locateElement,
      args: [{ origin, path, documentTime, width }, item.selector],
    })
    if (!frame?.result) throw Error()
    const tab = await api.tabs.update(tabId, { active: true })
    await api.windows.update(tab.windowId, { focused: true })
  } catch {
    warn("The page changed or is unavailable. Run Check page again from the original tab.")
  }
}
function render(check) {
  current = check
  $("#noCheck").hidden = !!check
  $("#inspection").hidden = !check
  $("#error").textContent = ""
  if (!check) {
    if (!ext) {
      $("#instructions").textContent = "Run a page check from the Faultline homepage."
      $("#home").hidden = false
    }
    return
  }
  const { timing, resources, findings } = check
  $("#domain").textContent = new URL(check.origin).host
  $("#route").textContent = check.path
  $("#checkedAt").textContent = "Page check · " + new Date(check.time).toLocaleString()
  $("#viewport").textContent = check.width + " × " + check.height + " px"
  let priority = ""
  $("#timings").replaceChildren(
    ...metrics.map(([key, label, limit, tip]) => {
      const n = timing[key],
        exceeded = limit && n > limit
      if (exceeded && !priority) priority = tip
      const card = node("div", "", exceeded ? "over" : "")
      card.append(
        node("span", label),
        node("strong", format(key, n)),
        node("small", n == null ? "Unavailable" : limit ? "Target ≤ " + format(key, limit) : "Load event"),
      )
      return card
    }),
  )
  $("#priority").textContent =
    priority || "These values describe this visit. A dash means the browser has no measurement yet."
  $("#findingCount").textContent = check.total + " to review"
  const scope = [check.checked + " elements checked" + (check.limited ? " (scan limit)" : "")]
  if (check.overflow > 1) scope.push(check.overflow + " px of horizontal overflow")
  if (check.total > findings.length) scope.push("Showing the first " + findings.length + " findings")
  $("#scope").textContent = scope.join(" · ")
  $("#findings").replaceChildren(
    ...findings.map((item) => {
      const [name, tip] = checks[item.key]
      const row = node("article", "", "finding")
      const content = node("div", "")
      const selector = node("code", item.selector)
      selector.title = item.selector
      content.append(node("h3", name + " · " + item.tag), node("p", item.detail + " " + tip), selector)
      row.append(content)
      if (ext) {
        const button = node("button", "Show on page")
        button.onclick = () => reveal(item)
        row.append(button)
      }
      return row
    }),
  )
  $("#count").textContent = check.resourceCount + " recorded"
  $("#summary").textContent =
    check.slow + " took at least a second · " + check.large + " transferred 1 MiB or more"
  $(".key").hidden = !resources.length
  const max = Math.max(1, ...resources.map((r) => r.duration))
  $("#waterfall").replaceChildren(
    ...resources.map((r) => {
      const row = node("details", "")
      const header = node("summary", "")
      const path = node("span", r.address)
      path.title = r.address
      const bar = node("div", "", "bar")
      for (const [key, cls] of r.wait == null
        ? [["duration", "unknown"]]
        : [
            ["wait", "wait"],
            ["download", "transfer"],
          ]) {
        const part = node("span", "", cls)
        part.style.width = (100 * r[key]) / max + "%"
        bar.append(part)
      }
      header.append(path, bar, node("strong", time(r.duration), r.duration >= 1000 ? "over" : ""))
      const phases = [r.kind, "Before first byte " + time(r.wait), "Download " + time(r.download)]
      if (r.bytes != null) phases.push((r.bytes / 1024).toFixed(1) + " KiB transferred")
      row.append(header, node("p", phases.join(" · ")), node("p", bottleneck(r)))
      return row
    }),
  )
}
$("#again").hidden = !ext
$("#again").onclick = async () => {
  $("#again").disabled = true
  try {
    render(await checkTab(current.tabId, current.origin))
  } catch {
    warn("Reopen Faultline on the original site to grant access and scan again.")
  } finally {
    $("#again").disabled = false
  }
}
$("#remove").onclick = async () => {
  if (ext) await api.storage.session.remove("check")
  else sessionStorage.removeItem("pageCheck")
  render(null)
}
$("#save").onclick = () => {
  const c = current
  const lines = [
    c.origin + c.path,
    new Date(c.time).toISOString(),
    $("#viewport").textContent,
    "",
    "Page speed",
    ...metrics.map(([key, label]) => label + "  " + format(key, c.timing[key])),
    $("#priority").textContent,
    "",
    "Layout and images",
    $("#scope").textContent,
    ...c.findings.map(
      (f) => checks[f.key][0] + "  " + f.selector + "\n" + f.detail + " " + checks[f.key][1],
    ),
    "",
    "Slowest resources",
    $("#summary").textContent,
    ...c.resources.map(
      (r) =>
        r.address +
        "  " +
        time(r.duration) +
        "  Before first byte " +
        time(r.wait) +
        "  Download " +
        time(r.download) +
        "\n" +
        bottleneck(r),
    ),
  ]
  const a = node("a", "")
  a.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain" }))
  a.download = "faultline-check-" + c.time + ".txt"
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
if (ext) {
  api.storage.session.onChanged.addListener(({ check }) => {
    if (check) render(check.newValue)
  })
  api.storage.session
    .get("check")
    .then((data) => render(data.check))
    .catch((e) => warn(e.message))
} else {
  try {
    render(JSON.parse(sessionStorage.getItem("pageCheck")))
  } catch {
    render(null)
  }
}
