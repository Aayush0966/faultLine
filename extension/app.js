const $ = (q) => document.querySelector(q),
  all = (q) => [...document.querySelectorAll(q)];
const listen = (sel, event, fn) =>
  all(sel).forEach((b) => b.addEventListener(event, fn));
const setText = (sel, t) => all(sel).forEach((b) => (b.textContent = t));
const icon = (el, name) =>
  el.querySelector("use").setAttribute("href", "#i-" + name);
const full = !!$("#dashboard");
let theme = "light",
  mode = 0,
  added = 1000,
  duration = 15,
  host = 0,
  active = null,
  clock = null,
  historyList = [],
  saved = [],
  total = 1284,
  paused = false,
  hover = -1;
const labels = ["Latency", "HTTP error", "Timeout", "Offline"];
const optionSets = [
  [],
  [
    "400 Bad Request",
    "401 Unauthorized",
    "403 Forbidden",
    "429 Too Many Requests",
    "500 Server Error",
    "503 Unavailable",
  ],
  ["1 second", "3 seconds", "5 seconds", "10 seconds"],
  ["Connection lost", "DNS failure"],
];
const values = [0, 4, 2, 0];
const sets = [
  [
    ["GET", "/api/products"],
    ["POST", "/api/checkout"],
    ["GET", "/api/cart"],
    ["GET", "/api/user"],
    ["GET", "/api/orders"],
    ["POST", "/api/cart"],
    ["GET", "/api/products/8"],
  ],
  [
    ["GET", "/api/catalog"],
    ["POST", "/api/payment"],
    ["GET", "/api/prices"],
    ["POST", "/api/shipping"],
  ],
  [
    ["GET", "/v1/projects"],
    ["POST", "/v1/assets"],
    ["GET", "/v1/account"],
    ["GET", "/v1/team"],
  ],
];
const fmt = (n) => n.toLocaleString("en-US");
const stamp = (t) => new Date(t).toTimeString().slice(0, 8);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function setTheme(t) {
  theme = t;
  document.documentElement.dataset.theme = t;
  all(".theme").forEach((b) => {
    icon(b, t === "light" ? "moon" : "sun");
    b.title = t === "light" ? "Dark mode" : "Light mode";
    b.setAttribute("aria-label", b.title);
  });
  try {
    localStorage.setItem("faultline_alpine_mode", theme);
  } catch {}
  if (full) draw();
}
listen(".theme", "click", () => setTheme(theme === "light" ? "dark" : "light"));
listen(".help", "click", () => $("#guide").showModal());
listen(".dismiss", "click", (e) => e.currentTarget.closest("dialog").close());
listen("dialog", "click", (e) => {
  const d = e.currentTarget,
    r = d.getBoundingClientRect();
  if (
    e.target === d &&
    (e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom)
  )
    d.close();
});
const sessionKey = "faultline_demo_v3";
function persist() {
  historyList = historyList.slice(0, 50);
  try {
    localStorage.setItem(
      sessionKey,
      JSON.stringify({
        active,
        host,
        mode,
        duration,
        added,
        values,
        historyList,
      }),
    );
  } catch {}
}
function restore() {
  let state;
  try {
    state = JSON.parse(localStorage.getItem(sessionKey));
  } catch {}
  if (!state) return;
  const old = host;
  clearInterval(clock);
  ({ active, host, mode, duration, added, historyList } = state);
  values.splice(0, 4, ...state.values);
  if (active && active.end <= Date.now()) {
    historyList.unshift({
      ...active,
      reason: "Completed",
      elapsed: active.duration,
    });
    active = null;
    persist();
  }
  if (active) clock = setInterval(tick, 100);
  sync();
  if (full) {
    if (old !== host) seed();
    else addRow();
    if (!$("#history").hidden) renderHistory();
  }
}
window.addEventListener("storage", (e) => {
  if (e.key === sessionKey) restore();
  if (e.key === "faultline_alpine_mode" && e.newValue) setTheme(e.newValue);
});
function updateRanges() {
  all(".setting input").forEach((el) => {
    const latency = el.closest(".delay");
    const v = latency ? added : duration;
    el.value = v;
    el.style.setProperty(
      "--filled",
      (100 * (v - Number(el.min))) / (el.max - el.min) + "%",
    );
    const text = fmt(v) + (latency ? " ms" : " s");
    el.closest(".setting").querySelector("output").textContent = text;
    el.setAttribute("aria-valuetext", text);
  });
}
function sync() {
  document.body.classList.toggle("running", !!active);
  all(".endpoint").forEach((b) => {
    b.selectedIndex = host;
    b.disabled = !!active;
  });
  setText(".site", $(".endpoint").options[host].textContent);
  all(".fault").forEach((b) => {
    b.setAttribute("aria-pressed", Number(b.dataset.mode) === mode);
    b.disabled = !!active;
  });
  all(".setting input,.setting select").forEach(
    (el) => (el.disabled = !!active),
  );
  all(".delay").forEach((b) => (b.hidden = mode !== 0));
  all(".custom").forEach((b) => {
    b.hidden = mode === 0;
    if (!mode) return;
    b.querySelector("label").textContent = [
      "",
      "Status code",
      "Timeout after",
      "Network condition",
    ][mode];
    const sel = b.querySelector("select");
    sel.replaceChildren(...optionSets[mode].map((v) => new Option(v)));
    sel.selectedIndex = values[mode];
    b.querySelector(".select span").textContent = sel.value;
  });
  updateRanges();
  all(".go").forEach((b) => icon(b, active ? "stop" : "go"));
  setText(".phase", active ? labels[mode] + " active" : "Ready to simulate");
  persist();
  tick();
}
listen(".fault", "click", (e) => {
  mode = Number(e.currentTarget.dataset.mode);
  sync();
});
listen(".setting input", "input", (e) => {
  if (e.target.closest(".delay")) added = +e.target.value;
  else duration = +e.target.value;
  updateRanges();
  persist();
});
listen(".custom select", "change", (e) => {
  values[mode] = e.target.selectedIndex;
  sync();
});
listen(".endpoint", "change", (e) => {
  host = e.target.selectedIndex;
  sync();
  seed();
});
listen(".reset", "click", () => {
  if (active) stop("Stopped");
  mode = host = 0;
  added = 1000;
  duration = 15;
  values.splice(0, 4, 0, 4, 2, 0);
  sync();
  if (full) {
    freeze(false);
    seed();
  }
});
function tick() {
  if (!active) {
    setText(".go span", "Start simulation");
    return;
  }
  const left = active.end - Date.now();
  if (left <= 0) {
    stop("Completed");
    return;
  }
  document.body.style.setProperty(
    "--remain",
    (100 * left) / (duration * 1000) + "%",
  );
  setText(".go span", "Stop simulation · " + Math.ceil(left / 1000) + "s");
}
function start() {
  const now = Date.now();
  active = {
    mode,
    host,
    added,
    duration,
    setting: values[mode],
    site: $(".endpoint").value,
    start: now,
    end: now + duration * 1000,
  };
  if (full) freeze(false);
  sync();
  if (full) addRow();
  clock = setInterval(tick, 100);
}
function stop(reason) {
  clearInterval(clock);
  historyList.unshift({
    ...active,
    reason,
    elapsed:
      reason === "Completed"
        ? duration
        : Math.min(duration, (Date.now() - active.start) / 1000),
  });
  active = null;
  sync();
  if (full) {
    addRow();
    if (!$("#history").hidden) renderHistory();
  }
}
listen(".go", "click", () => (active ? stop("Stopped") : start()));
listen(".launch", "click", () => {
  if (full) {
    $("#extension").close();
    showHistory(false);
  } else if (window.chrome?.runtime?.getURL)
    chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
  else window.open("dashboard.html", "_blank", "noopener");
});
function makeRow(n, when) {
  const [method, path] = sets[host][n % sets[host].length];
  let ms = Math.max(
    30,
    Math.round(
      116 +
        Math.sin(n * 0.44) * 26 +
        Math.sin(n * 0.73) * 15 +
        Math.cos(n * 1.6) * 20 +
        Math.cos(n * 0.13) * 12 +
        (Math.random() - 0.5) * 48 +
        (n % 15 === 0 ? 68 : 0),
    ),
  );
  let status = "200 OK",
    kind = "";
  if (active) {
    if (mode === 0) {
      ms += added;
      kind = added ? "warn" : "";
    }
    if (mode === 1) {
      status = optionSets[1][values[1]].split(" ")[0] + " Error";
      kind = "bad";
    }
    if (mode === 2) {
      status = "Timeout";
      kind = "bad";
      ms = parseInt(optionSets[2][values[2]]) * 1000;
    }
    if (mode === 3) {
      status = values[3] ? "DNS error" : "Offline";
      kind = "bad";
      ms = 0;
    }
  }
  return { when, method, path, ms, status, kind };
}
function seed() {
  if (!full) return;
  total = 1284;
  const now = Date.now();
  saved = Array.from({ length: 61 }, (_, i) =>
    makeRow(total - 60 + i, now - (60 - i) * 1000),
  );
  update();
}
function tr(r) {
  return (
    "<tr><td>" +
    stamp(r.when) +
    '</td><td><span class="method ' +
    (r.method === "POST" ? "post" : "") +
    '">' +
    r.method +
    '</span></td><td class="tpath">' +
    r.path +
    '</td><td><span class="result ' +
    r.kind +
    '">' +
    r.status +
    "</span></td><td>" +
    fmt(r.ms) +
    " ms</td></tr>"
  );
}
function addRow() {
  const now = Date.now();
  if (saved.length && now - saved.at(-1).when < 550) saved.pop();
  saved.push(makeRow(++total, now));
  if (saved.length > 120) saved.shift();
  update();
}
function update() {
  if (!full) return;
  setText("#latency", fmt(saved.at(-1).ms));
  setText("#count", fmt(total));
  const rate =
    (100 * saved.slice(-60).filter((x) => x.kind !== "bad").length) / 60;
  setText("#success", Number(rate.toFixed(1)) + "%");
  $("#latest").innerHTML = saved.slice(-4).reverse().map(tr).join("");
  if (!paused) {
    series = saved.slice(-61);
    draw();
  }
}
function freeze(flag) {
  paused = flag;
  const b = $(".freeze");
  icon(b, paused ? "go" : "pause");
  b.title = paused ? "Resume chart" : "Pause chart";
  b.setAttribute("aria-label", b.title);
  setText(".legend", paused ? "Chart paused" : "Response time");
  if (!paused) {
    series = saved.slice(-61);
    draw();
  }
}
let series = [];
function draw() {
  if (!full || !series.length || $("#dashboard").hidden) return;
  const canvas = $("canvas"),
    ctx = canvas.getContext("2d");
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    d = Math.min(devicePixelRatio, 2);
  if (!w || !h) return;
  canvas.width = w * d;
  canvas.height = h * d;
  ctx.scale(d, d);
  const css = getComputedStyle(document.documentElement),
    v = (key) => css.getPropertyValue("--" + key).trim();
  const max = Math.max(...series.map((item) => item.ms));
  const hi =
    [300, 450, 600, 900, 1200, 1500, 2100, 3000, 3600, 6000, 12000].find(
      (n) => n >= max * 1.02,
    ) || 15000;
  const l = w < 420 ? 53 : 57,
    r = w - 9,
    t = 14,
    b = h - 28;
  const x = (i) => l + ((r - l) * i) / 60,
    y = (ms) => b - ((b - t) * ms) / hi;
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  ctx.font = "11px Field, sans-serif";
  for (let i = 0; i <= 3; i++) {
    const num = (hi * i) / 3,
      Y = y(num);
    ctx.beginPath();
    ctx.setLineDash(i ? [3, 4] : []);
    ctx.strokeStyle = v("grid");
    ctx.moveTo(l, Y);
    ctx.lineTo(r, Y);
    ctx.stroke();
    ctx.fillStyle = v("faint");
    ctx.textAlign = "right";
    ctx.fillText(
      num === 0 ? "0" : num >= 1000 ? num / 1000 + " s" : num + " ms",
      l - 9,
      Y,
    );
  }
  ctx.setLineDash([]);
  for (let n = 0; n <= 60; n += w < 340 ? 20 : w < 440 ? 15 : 10) {
    ctx.textAlign = n === 0 ? "left" : n === 60 ? "right" : "center";
    const point = series[n];
    ctx.fillText(
      n === 60 ? (paused ? "Hold" : "Now") : stamp(point.when).slice(3),
      x(n),
      h - 9,
    );
  }
  const area = new Path2D();
  area.moveTo(x(0), y(series[0].ms));
  for (let i = 1; i < series.length; i++) {
    const mid = (x(i) + x(i - 1)) / 2;
    area.bezierCurveTo(
      mid,
      y(series[i - 1].ms),
      mid,
      y(series[i].ms),
      x(i),
      y(series[i].ms),
    );
  }
  const fill = new Path2D(area);
  fill.lineTo(r, b);
  fill.lineTo(l, b);
  fill.closePath();
  const grad = ctx.createLinearGradient(0, t, 0, b);
  grad.addColorStop(0, v("pulse") + "4a");
  grad.addColorStop(1, v("pulse") + "05");
  ctx.fillStyle = grad;
  ctx.fill(fill);
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.strokeStyle = v("pulse");
  ctx.stroke(area);
  series.forEach((item, i) => {
    if (item.kind === "bad" || item.kind === "warn") {
      ctx.fillStyle = v(item.kind === "bad" ? "red" : "hot");
      ctx.beginPath();
      ctx.arc(x(i), y(item.ms), 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const i =
    hover < 0 ? 60 : clamp(Math.round(((hover - l) / (r - l)) * 60), 0, 60);
  const cur = series[i],
    color = v(cur.kind ? "sun" : "pulse");
  if (hover >= 0) {
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = v("low");
    ctx.moveTo(x(i), t);
    ctx.lineTo(x(i), b);
    ctx.stroke();
    ctx.setLineDash([]);
    const tip = $(".tip");
    tip.hidden = false;
    tip.textContent = stamp(cur.when) + " · " + fmt(cur.ms) + " ms";
    tip.style.left =
      clamp(x(i) - tip.offsetWidth / 2, l - 5, w - tip.offsetWidth) + "px";
  }
  for (const rad of [8, 4]) {
    ctx.fillStyle = color + (rad === 8 ? "27" : "");
    ctx.beginPath();
    ctx.arc(x(i), y(cur.ms), rad, 0, Math.PI * 2);
    ctx.fill();
    if (rad === 4) {
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = v("paper");
      ctx.stroke();
    }
  }
}
function renderHistory() {
  const div = $("#entries");
  $("#clear").hidden = !historyList.length;
  if (!historyList.length) {
    div.innerHTML =
      '<div class="empty"><svg><use href="#i-history"/></svg><h2>No runs yet</h2><p>Completed and stopped simulations appear here.</p><button class="action">Open simulator</button></div>';
    div.querySelector("button").onclick = () => showHistory(false);
    return;
  }
  div.innerHTML =
    "<table><thead><tr><th>Time</th><th>Site</th><th>Fault</th><th>Setting</th><th>Duration</th><th>Run status</th><th></th></tr></thead><tbody>" +
    historyList
      .map(
        (h, i) =>
          "<tr><td>" +
          stamp(h.start) +
          "</td><td>" +
          $(".endpoint").options[h.host].value +
          "</td><td>" +
          labels[h.mode] +
          "</td><td>" +
          (h.mode ? optionSets[h.mode][h.setting] : fmt(h.added) + " ms") +
          "</td><td>" +
          Number(h.elapsed.toFixed(1)) +
          " s</td><td>" +
          (h.reason === "Stopped" ? "Stopped" : "Completed") +
          '</td><td><button class="textbtn" data-index="' +
          i +
          '">Load settings</button></td></tr>',
      )
      .join("") +
    "</tbody></table>";
  all("[data-index]").forEach(
    (el) =>
      (el.onclick = () => {
        const h = historyList[el.dataset.index];
        if (active) stop("Stopped");
        host = h.host;
        mode = h.mode;
        duration = h.duration;
        added = h.added;
        values[mode] = h.setting;
        sync();
        showHistory(false);
        freeze(false);
        seed();
      }),
  );
}
function showHistory(on) {
  $("#history").hidden = !on;
  $("#dashboard").hidden = on;
  $("#sim").setAttribute("aria-pressed", !on);
  $("#runs").setAttribute("aria-pressed", on);
  if (on) renderHistory();
  else draw();
}
if (full) {
  $("#sim").onclick = () => showHistory(false);
  $("#runs").onclick = () => showHistory(true);
  $("#clear").onclick = () => {
    historyList = [];
    persist();
    renderHistory();
  };
  $("#showExt").onclick = () => $("#extension").showModal();
  $(".freeze").onclick = () => freeze(!paused);
  $("#view").onclick = () => {
    $("#full").innerHTML = saved.slice().reverse().map(tr).join("");
    $("#requests").showModal();
    $("#requests").scrollTop = 0;
  };
  $("canvas").onpointermove = (e) => {
    hover = e.offsetX;
    draw();
  };
  $("canvas").onpointerleave = () => {
    hover = -1;
    $(".tip").hidden = true;
    draw();
  };
  new ResizeObserver(draw).observe($(".chart"));
  document.fonts.ready.then(draw);
  seed();
  setInterval(addRow, 1000);
}
try {
  theme = localStorage.getItem("faultline_alpine_mode") || "light";
} catch {}
setTheme(theme);
restore();
sync();
