function node(tag, text = "", cls = "") {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = cls
  return el
}
function downloadFile(data, name) {
  const a = node("a")
  a.download = "faultline-" + name
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
function showReport(report) {
  const { pages, scores, issues, baseline, start } = report
  const path = (value) => new URL(value).pathname
  const active = SiteScan.filter(issues, {})
  const count = (state) => issues.filter((i) => i.state === state).length
  const byUrl = new Map(pages.map((p) => [p.url, p]))
  let priority = "",
    visible = 80
  const category = $("#category"),
    state = $("#state"),
    page = $("#page")
  $("#title").textContent = new URL(start).host
  $("#stage").textContent = "Site report · " + new Date(report.finished).toLocaleString()
  $("#summary").textContent =
    pages.length +
    " pages · " +
    active.length +
    " issues · " +
    active.filter((i) => i.priority === "High").length +
    " high priority" +
    (baseline
      ? " · " +
        count("New") +
        " new · " +
        count("Fixed") +
        " fixed · " +
        count("Still broken") +
        " still broken"
      : " · First scan")
  $("#tools").hidden = $("#report").hidden = false
  $("#setup").hidden = $("#busy").hidden = true
  $("#json").onclick = () => downloadFile(report, "site.json")
  $("#har").onclick = () => downloadFile(har(pages.flatMap((p) => p.requests)), "site.har")
  const partial = pages.filter((p) => p.partial || p.inaccessible || p.error).length
  $("#coverage").textContent = [
    report.cut ? "Page limit reached" : "Scan coverage",
    partial + " incomplete",
    pages.filter((p) => p.console).length + " with console access",
    pages.filter((p) => p.headers).length + " with response headers",
  ].join(" · ")
  $("#notes").textContent = [
    ...report.notes,
    "Scores show the percentage of checked pages without findings in each category. A dash means no coverage. Browser restrictions can hide requests and errors. Layout uses the current window and checks mobile viewport settings. Reports include paths, so review before sharing.",
    baseline
      ? "Compared with " +
        new Date(baseline).toLocaleString() +
        ". Unverified means the previous finding could not be checked again."
      : "",
  ].join(" ")
  state.hidden = !baseline
  state.replaceChildren(new Option("All current", ""))
  for (const name of ["New", "Fixed", "Still broken", "Unverified"])
    state.add(new Option(name + " (" + count(name) + ")", name))
  category.replaceChildren(new Option("All categories", ""))
  page.replaceChildren(new Option("All pages", ""))
  $("#scores").replaceChildren()
  for (const { category: name, score, checked } of scores) {
    category.add(new Option(name, name))
    const b = node("button", name)
    b.value = name
    b.title = checked + " pages checked"
    b.append(node("b", score == null ? "—" : score + "%"))
    const track = node("span", "", "track"),
      bar = node("i", "", score < 70 ? "warn" : "")
    bar.style.width = (score || 0) + "%"
    track.append(bar)
    b.append(track)
    b.onclick = () => {
      category.value = category.value === name ? "" : name
      state.value = page.value = priority = ""
      render()
    }
    $("#scores").append(b)
  }
  $("#routes").replaceChildren()
  for (const p of pages) {
    page.add(new Option(path(p.url), p.url))
    const b = node("button", path(p.url))
    const source = p.source.startsWith("http") ? "Linked from " + path(p.source) : p.source
    b.append(
      node(
        "small",
        source +
          " · " +
          (p.status || "No status") +
          " · " +
          p.requests.length +
          " requests" +
          (p.inaccessible ? " · " + p.inaccessible : p.partial ? " · Partial" : ""),
      ),
    )
    b.onclick = () => {
      reset()
      page.value = p.url
      render()
      $("#split").scrollIntoView()
    }
    $("#routes").append(b)
  }
  function inspect(i) {
    const out = $("#detail")
    const meta = node("div", "", "eyebrow")
    meta.append(
      node("span", i.priority, "severity " + i.priority),
      i.category + (baseline ? " · " + i.state : ""),
    )
    out.replaceChildren(meta, node("h2", i.title))
    const fields = node("dl")
    for (const [key, value] of [
      ["Page", i.page],
      ["Request", i.request],
      ["Fixed", "Unverified"].includes(i.state) ? ["Previous evidence", i.detail] : ["Evidence", i.detail],
    ]) {
      const dd = node("dd")
      if (key === "Page") {
        const a = node("a", value + " ↗")
        a.href = value
        a.target = "_blank"
        a.rel = "noreferrer"
        dd.append(a)
      } else dd.textContent = value
      fields.append(node("dt", key), dd)
    }
    out.append(fields, node("h3", "How to fix"), node("p", i.hint))
    const actions = node("div", "", "actions"),
      copy = node("button", "Copy issue")
    copy.prepend(icon("copy"))
    copy.onclick = async () => {
      const text = [
        i.title,
        i.priority + " · " + i.category + " · " + i.state,
        i.page,
        i.request,
        i.detail,
        i.hint,
      ].join("\n")
      try {
        await navigator.clipboard.writeText(text)
        copy.textContent = "Copied"
      } catch {
        prompt("Copy issue", text)
      }
    }
    actions.append(copy)
    if (byUrl.has(i.page)) {
      const focus = node("button", "All issues on this page")
      focus.onclick = () => {
        reset()
        page.value = i.page
        render()
      }
      actions.append(focus)
    }
    out.append(actions)
  }
  function reset() {
    category.value = page.value = state.value = priority = ""
  }
  $("#reset").onclick = () => {
    reset()
    render()
  }
  category.onchange = page.onchange = state.onchange = () => render()
  for (const b of $("#priorities").children)
    b.onclick = () => {
      priority = b.value
      render()
    }
  $("#more").onclick = () => {
    visible += 80
    render(true)
  }
  function render(append = false) {
    const list = $("#list")
    const matches = SiteScan.filter(issues, {
      priority,
      category: category.value,
      state: state.value,
      page: page.value,
    })
    for (const b of $("#priorities").children) b.setAttribute("aria-pressed", b.value === priority)
    for (const b of $("#scores").children) b.setAttribute("aria-pressed", b.value === category.value)
    if (!append) {
      visible = 80
      list.replaceChildren()
      list.scrollTop = 0
      $("#detail").replaceChildren()
    }
    $("#total").textContent = matches.length
    $("#more").hidden = matches.length <= visible
    if (!matches.length) list.append(node("p", "No findings match these filters."))
    for (const i of matches.slice(append ? list.children.length : 0, visible)) {
      const b = node("button", "", "issue"),
        title = node("strong", i.title)
      title.append(node("small", i.category + " · " + path(i.page) + (baseline ? " · " + i.state : "")))
      b.append(node("span", i.priority, "severity " + i.priority), title)
      function select(scroll) {
        list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false")
        b.setAttribute("aria-pressed", "true")
        inspect(i)
        if (scroll && matchMedia("(max-width:790px)").matches) $("#detail").scrollIntoView()
      }
      b.onclick = () => select(true)
      b.onkeydown = (e) => {
        if (!["ArrowDown", "ArrowUp"].includes(e.key)) return
        e.preventDefault()
        const next = e.key === "ArrowUp" ? b.previousElementSibling : b.nextElementSibling
        next?.focus()
        next?.click()
      }
      list.append(b)
      if (list.children.length === 1) select(false)
    }
  }
  render()
  scrollTo(0, 0)
}
