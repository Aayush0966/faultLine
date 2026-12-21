const $ = (id) => document.getElementById(id)
const report = JSON.parse($("data").textContent)
const { pages, issues, options, tests, before, baseline } = report
const byUrl = new Map(pages.map((p) => [p.url, p]))
const local = location.origin === "http://127.0.0.1:4827"
const pathOf = (url) => new URL(url).pathname
const narrow = () => matchMedia("(max-width:820px)").matches
function el(tag, text = "", cls = "") {
  const item = document.createElement(tag)
  item.textContent = text
  item.className = cls
  return item
}
function button(text, fn, cls = "") {
  const b = el("button", text, cls)
  b.onclick = fn
  return b
}
function dot(priority) {
  const icon = el("span", priority === "Low" ? "i" : priority ? "!" : "✓", "dot " + (priority || ""))
  icon.title = priority || "Complete"
  icon.setAttribute("aria-label", icon.title)
  return icon
}
function link(url) {
  const a = el("a", url + " ↗")
  if (/^https?:\/\//.test(url)) {
    a.href = url
    a.target = "_blank"
    a.rel = "noreferrer"
  }
  return a
}
function download(data, name) {
  const a = el("a")
  a.download = name
  a.href = URL.createObjectURL(data)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
async function copy(value, b) {
  const original = b.textContent
  try {
    await navigator.clipboard.writeText(value)
    b.textContent = "Copied"
  } catch {
    window.prompt("Copy this text", value)
  }
  setTimeout(() => {
    b.textContent = original
  }, 1600)
}
$("site").textContent = new URL(options.start).host
document.title = $("site").textContent + " · Faultline"
$("scope").append(
  dot(report.complete ? null : "Medium"),
  pages.length +
    (pages.length === 1 ? " page scanned" : " pages scanned") +
    (report.complete ? "" : " · Partial scan") +
    " · " +
    report.high +
    " High · " +
    options.profile,
)
$("base").textContent = baseline
  ? report.fixed.length +
    " fixed · " +
    issues.filter((i) => i.state === "New").length +
    " new · " +
    report.unverified.length +
    " unverified"
  : "First scan"
$("date").textContent =
  new Date(report.started).toLocaleString() + " · " + (report.elapsed / 1000).toFixed(1) + " s"
$("copy").hidden = location.protocol === "file:"
$("copy").onclick = () => {
  copy(location.href, $("copy"))
  $("notice").textContent = local
    ? "Local links work on this computer while the runner is running. To share elsewhere, save and share the HTML report."
    : "Anyone with access to this address can see the report."
}
$("download").onclick = async () => {
  const data = await fetch(location.href)
    .then((r) => r.blob())
    .catch(() => null)
  if (data) download(data, "faultline-report.html")
  else $("notice").textContent = "Save this page from your browser’s File menu."
}
$("download").hidden = !local
$("har").onclick = () =>
  download(
    new Blob([JSON.stringify(har(pages.flatMap((p) => p.requests)))], { type: "application/json" }),
    "faultline.har",
  )
$("state").hidden = !baseline
for (const s of report.scores) {
  const b = button(s.category, () => {
    $("category").value = s.category
    $("state").selectedIndex = 0
    $("coverage").open = false
    setPriority("All")
    show("issues")
  })
  b.append(el("b", s.score == null ? "—" : s.score + "%"))
  b.title = s.count + " current issues"
  $("scores").append(b)
  $("category").add(new Option(s.category, s.category))
}
function show(view) {
  for (const item of document.querySelectorAll(".view")) item.hidden = item.id !== view
  for (const b of document.querySelectorAll("[data-view]"))
    b.setAttribute("aria-pressed", b.dataset.view === view)
  if (view === "pages" && !$("tree").children.length) drawMap()
  if (view === "compare") compare()
}
for (const b of document.querySelectorAll("[data-view]")) b.onclick = () => show(b.dataset.view)
let priority = "All",
  limit = 80
const order = ["High", "Medium", "Low"]
const all = [...issues, ...report.fixed, ...report.unverified].sort(
  (a, b) => order.indexOf(a.priority) - order.indexOf(b.priority),
)
function setPriority(next, selected) {
  priority = next
  for (const b of $("priority").children) b.setAttribute("aria-pressed", b.textContent === next)
  limit = 80
  render(true, selected)
}
for (const b of $("priority").children) b.onclick = () => setPriority(b.textContent)
$("category").onchange = $("state").onchange = () => setPriority(priority)
$("more").onclick = () => {
  limit += 80
  render(false)
}
function itemRow(issue, choose) {
  const b = button("", () => choose(b), "row")
  const title = el("strong", issue.title)
  title.append(el("small", pathOf(issue.page) + (baseline ? " · " + issue.state : "")))
  b.append(dot(issue.priority), title)
  return b
}
function render(reset = true, selected) {
  const list = $("list")
  const matches = all.filter(
    (i) =>
      (priority === "All" || i.priority === priority) &&
      (!$("category").value || i.category === $("category").value) &&
      ($("state").selectedIndex
        ? i.state === $("state").value
        : !["Fixed", "Unverified"].includes(i.state)),
  )
  if (selected) limit = Math.max(limit, matches.indexOf(selected) + 1)
  $("count").textContent = matches.length
  $("more").hidden = matches.length <= limit
  if (reset) {
    list.replaceChildren()
    $("detail").replaceChildren()
    if (!matches.length) list.append(el("p", "No matching issues."))
  }
  for (const i of matches.slice(reset ? 0 : list.children.length, limit)) {
    const choose = (b, focus = true) => {
      list.querySelector("[aria-pressed=true]")?.setAttribute("aria-pressed", "false")
      b.setAttribute("aria-pressed", "true")
      inspect(i)
      if (focus && narrow()) $("detail").scrollIntoView({ block: "start" })
    }
    const b = itemRow(i, choose)
    b.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return
      e.preventDefault()
      const next = e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling
      if (next) {
        next.focus()
        next.click()
      }
    }
    list.append(b)
    if (selected ? i === selected : list.children.length === 1) choose(b, false)
  }
}
function preview(data, device = "desktop") {
  if (!data) return el("p", "No screenshot available for this page.")
  const wrap = el("div", "", "capture " + device),
    img = el("img")
  img.src = data
  img.alt = device + " page screenshot"
  wrap.append(img)
  return wrap
}
function inspect(i) {
  const page = byUrl.get(i.page)
  const out = $("detail"),
    title = el("div", "", "title")
  title.append(dot(i.priority), el("h2", i.title))
  const prior = ["Fixed", "Unverified"].includes(i.state)
  const r = (prior ? before[i.page] : page)?.requests?.find((r) => r.url === i.request)
  const request = el("div", "", "request")
  request.append(
    el("code", r?.status || "—"),
    " " +
      (r?.method || "") +
      " " +
      (new URL(i.request).origin === options.origin ? pathOf(i.request) : i.request),
  )
  const meta = [i.priority, i.category, i.state, r?.ms != null ? r.ms + " ms" : ""]
    .filter(Boolean)
    .join(" · ")
  out.replaceChildren(title, request, el("p", meta), link(i.page))
  if (i.detail) out.append(el("p", i.detail))
  const old = before[i.page]?.[i.device]
  if (prior) out.append(el("p", "Baseline evidence"))
  out.append(preview(prior ? old : page?.[i.device], i.device))
  const actions = el("div", "", "actions")
  const copyButton = button("Copy issue", () =>
    copy([i.title, meta, i.page, request.textContent, i.detail].join("\n"), copyButton),
  )
  actions.append(copyButton)
  if (old && page?.[i.device]) actions.append(button("Compare", () => openCompare(i.page, i.device)))
  if (page)
    actions.append(
      button("Show on map", () => {
        show("pages")
        selectRoute(page, true)
      }),
    )
  out.append(actions)
}
const nodes = new Map()
function drawMap() {
  const branches = new Map()
  for (const p of pages) {
    const b = button(pathOf(p.url), () => selectRoute(p))
    b.title = p.url
    $("jump").add(new Option(pathOf(p.url), p.url))
    const n = issues.filter((i) => i.page === p.url).length
    b.append(el("b", n || "✓"))
    nodes.set(p.url, b)
    const li = el("li")
    li.append(b)
  }
  for (const p of pages) {
    const li = nodes.get(p.url).parentElement
    const parent = nodes.has(p.from) ? p.from : options.start
    if (p.url === options.start) $("tree").append(li)
    else {
      if (!branches.has(parent)) {
        const group = el("ul")
        nodes.get(parent).parentElement.append(group)
        branches.set(parent, group)
      }
      branches.get(parent).append(li)
    }
  }
  $("jump").onchange = () => selectRoute(byUrl.get($("jump").value), true)
  selectRoute(pages[0], true)
}
function selectRoute(page, center = false) {
  $("jump").value = page.url
  for (const [url, b] of nodes) b.setAttribute("aria-pressed", url === page.url)
  if (center) {
    const node = nodes.get(page.url).getBoundingClientRect()
    const pane = $("tree").parentElement
    const frame = pane.getBoundingClientRect()
    pane.scrollBy(
      node.left - frame.left + (node.width - frame.width) / 2,
      node.top - frame.top + (node.height - frame.height) / 2,
    )
  }
  const matches = issues.filter((i) => i.page === page.url),
    out = $("route")
  out.replaceChildren(
    el("h2", pathOf(page.url)),
    el(
      "p",
      (page.status || "No response") +
        " · " +
        page.requests.length +
        " requests · " +
        matches.length +
        " issues",
    ),
    link(page.url),
    preview(page.desktop),
  )
  if (before[page.url]) out.append(button("Compare runs", () => openCompare(page.url)))
  for (const issue of matches)
    out.append(
      itemRow(issue, () => {
        $("category").value = issue.category
        $("state").selectedIndex = 0
        setPriority(issue.priority, issue)
        show("issues")
        $("list").querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" })
        $("detail").scrollIntoView({ block: "nearest" })
      }),
    )
}
let zoom = 100
function scale(next) {
  zoom = Math.max(40, Math.min(next, 180))
  $("tree").style.zoom = zoom + "%"
  $("zoom").textContent = zoom + "%"
  selectRoute(byUrl.get($("jump").value), true)
}
$("zoom").onclick = () => scale(100)
$("in").onclick = () => scale(zoom + 20)
$("out").onclick = () => scale(zoom - 20)
for (const p of pages) if (before[p.url]) $("address").add(new Option(pathOf(p.url), p.url))
function openCompare(url, device = "desktop") {
  $("address").value = url
  $("device").value = device
  $("diff").setAttribute("aria-pressed", "false")
  show("compare")
}
function compare() {
  const url = $("address").value,
    device = $("device").value,
    box = $("comparison")
  const old = before[url]?.[device],
    current = byUrl.get(url)?.[device]
  box.replaceChildren()
  $("diff").disabled = !old || !current
  if (!old || !current) {
    $("result").textContent = baseline
      ? "No matching screenshots for this viewport."
      : "Scan the same URL and network profile twice to compare screenshots."
    return
  }
  const a = el("img"),
    b = el("img", "", "before"),
    layer = el("div", "", "slider " + device),
    drag = el("input")
  a.src = current
  a.alt = "Current screenshot"
  b.src = old
  b.alt = "Baseline screenshot"
  drag.type = "range"
  drag.value = 50
  drag.setAttribute("aria-label", "Reveal baseline")
  drag.oninput = () => layer.style.setProperty("--x", drag.value + "%")
  drag.oninput()
  layer.append(a, b, el("i"), el("span", "Baseline"), el("span", "Current"), drag)
  const canvas = el("canvas", "", device)
  box.append(layer, canvas)
  const showDiff = $("diff").getAttribute("aria-pressed") === "true"
  layer.hidden = showDiff
  canvas.hidden = !showDiff
  $("result").textContent = "Comparing screenshots…"
  Promise.all([a.decode(), b.decode()])
    .then(() => {
      if (!box.contains(layer)) return
      const w = (canvas.width = a.naturalWidth),
        h = (canvas.height = a.naturalHeight),
        ctx = canvas.getContext("2d")
      ctx.drawImage(b, 0, 0, w, h)
      const prev = ctx.getImageData(0, 0, w, h).data
      ctx.drawImage(a, 0, 0, w, h)
      const image = ctx.getImageData(0, 0, w, h),
        data = image.data
      let count = 0
      for (let i = 0; i < data.length; i += 4) {
        if (
          Math.max(
            Math.abs(data[i] - prev[i]),
            Math.abs(data[i + 1] - prev[i + 1]),
            Math.abs(data[i + 2] - prev[i + 2]),
          ) > 36
        ) {
          count++
          data[i] = 0
          data[i + 1] = 110
          data[i + 2] = 66
        } else data[i + 3] = 70
      }
      ctx.putImageData(image, 0, 0)
      $("result").textContent =
        ((100 * count) / (w * h)).toFixed(2) +
        "% pixels changed · " +
        (showDiff ? "Changes are marked in green." : "Drag the divider or use the arrow keys.")
    })
    .catch(() => {
      $("result").textContent = "Could not decode screenshots."
    })
}
$("device").onchange = $("address").onchange = compare
$("diff").onclick = () => {
  $("diff").setAttribute("aria-pressed", $("diff").getAttribute("aria-pressed") !== "true")
  compare()
}
for (const t of tests) {
  const item = el("div")
  item.append(
    el("h3", t.test),
    el("p", t.target || t.url),
    el("strong", (t.review ? "Review · " : "") + t.outcome),
  )
  $("outcomes").append(item)
}
if (!tests.length)
  $("outcomes").append(
    el("p", "Enable staging tests in the extension to check API faults, forms or redirects."),
  )
$("again").hidden = !local
$("again").onclick = () => $("run").showModal()
$("cancel").onclick = () => $("run").close()
let controller
$("run").onclose = () => {
  controller?.abort()
  $("token").value = ""
  $("progress").textContent = ""
}
$("repeat").onsubmit = async (e) => {
  e.preventDefault()
  controller = new AbortController()
  $("go").disabled = true
  $("progress").textContent = "Starting scan…"
  try {
    const res = await fetch("/run", {
      method: "POST",
      headers: { Authorization: "Bearer " + $("token").value.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({ url: options.start, profile: options.profile, limit: options.limit }),
      signal: controller.signal,
    })
    if (!res.ok) throw Error(await res.text())
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending = ""
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const lines = (pending + value).split("\n")
      pending = lines.pop()
      for (const line of lines) {
        const data = JSON.parse(line)
        if (data.error) throw Error(data.error)
        if (data.summary) {
          location.assign("/reports/" + data.summary.id + ".html")
          return
        }
        $("progress").textContent = data.step + " · " + data.current + " / " + data.total
      }
    }
  } catch (err) {
    $("progress").textContent = err.message
  } finally {
    $("go").disabled = false
  }
}
render()
