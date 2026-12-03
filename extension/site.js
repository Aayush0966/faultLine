const runner = "http://127.0.0.1:4827"
let historyItems = JSON.parse(localStorage.getItem("scans") || "[]")
function historyList() {
  $("#history").replaceChildren()
  for (const item of historyItems) {
    const a = document.createElement("a")
    a.href = runner + "/reports/" + item.id + ".html"
    a.target = "_blank"
    a.rel = "noreferrer"
    a.textContent = item.host + " · " + item.count + " pages · " + item.high + " High ↗"
    $("#history").append(a)
  }
  $("#forget").hidden = !historyItems.length
  localStorage.setItem("scans", JSON.stringify(historyItems))
}
historyList()
$("#forget").onclick = () => {
  historyItems = []
  historyList()
}
$("#url").value = new URLSearchParams(location.hash.slice(1)).get("url") || ""
$("#run").onsubmit = async (e) => {
  e.preventDefault()
  const controller = new AbortController()
  $("#cancel").onclick = () => controller.abort()
  $("#start").hidden = true
  $("#cancel").hidden = false
  $("#error").textContent = ""
  $("#progress").textContent = "Connecting to the local runner…"
  try {
    const url = new URL($("#url").value)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search)
      throw Error("Choose a website without credentials or query parameters.")
    const origins = ["http://127.0.0.1/*"]
    if (!(await api.permissions.request({ origins })))
      throw Error("Allow loopback access to connect to the local runner.")
    const response = await fetch(runner + "/run", {
      method: "POST",
      signal: controller.signal,
      redirect: "error",
      headers: { Authorization: "Bearer " + $("#token").value.trim(), "Content-Type": "application/json" },
      body: JSON.stringify({
        url: url.href,
        limit: $("#limit").value,
        profile: $("#profile").value,
        forms: $("#forms").checked,
        faults: $("#faults").checked,
        auth: $("#auth").value.trim(),
      }),
    })
    if (!response.ok) throw Error((await response.text()).slice(0, 140))
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    let pending = "",
      done = false
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      pending += chunk.value
      const lines = pending.split("\n")
      pending = lines.pop()
      for (const line of lines) {
        const data = JSON.parse(line)
        if (data.error) throw Error(data.error)
        if (data.summary) {
          const { id, count, high, fixed, complete } = data.summary
          if (!/^[a-f0-9]{48}$/.test(id)) throw Error("Unexpected runner response.")
          historyItems = [{ id, count, high, host: url.host }, ...historyItems].slice(0, 12)
          historyList()
          $("#progress").textContent =
            (complete ? "Finished" : "Partial scan") + " · " + high + " High · " + fixed + " fixed. "
          const link = $("#history a").cloneNode()
          link.textContent = "Open report ↗"
          $("#progress").append(link)
          done = true
        } else
          $("#progress").textContent =
            data.step + " " + data.current + (data.total ? " / " + data.total : "") + " · " + data.url
      }
    }
    if (!done) throw Error("Runner stopped before completing the scan.")
  } catch (error) {
    $("#progress").textContent = ""
    $("#error").textContent = controller.signal.aborted
      ? "Scan stopped."
      : error instanceof TypeError
        ? "Start the local runner and check your pairing code."
        : error.message
  } finally {
    $("#start").hidden = false
    $("#cancel").hidden = true
  }
}
