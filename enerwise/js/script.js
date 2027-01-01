"use strict";
const KEY = "enerwise.readings.v1";
// Demonstration buildings and typical daily units. Edit to extend.
const SAMPLE = { "Main Block": 120, "CSE Laboratory": 165, "Library": 70, "Classroom Block": 95 };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const iso = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const sum = a => +a.reduce((t, r) => t + r.units, 0).toFixed(2);
const NONE = "No reading yet";
const fmt = n => n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " kWh";
// A missing day/month is null (chart gap); a real reading of 0 is still 0.
const sumOrNull = rows => rows.length ? sum(rows) : null;
const fmtRows = (rows, n) => rows.length ? fmt(n) : NONE;

function seed() {
  const out = [];
  Object.entries(SAMPLE).forEach(([building, base], b) => {
    let meter = 1000 * (b + 1);
    for (let n = 89; n >= 0; n--) {
      const units = base + ((n * 7 + b * 13) % 29) - 14;
      out.push({ id: `s${b}-${n}`, building, date: daysAgo(n), prev: meter, curr: meter + units, units, demo: true });
      meter += units;
    }
  });
  return out;
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(d)) return d;
  } catch (e) { /* damaged or blocked storage: use sample data */ }
  return seed();
}
let data = load(), selected = null, editing = null;
const BKEY = "enerwise.buildings.v1", SKEY = "enerwise.settings.v1";
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (e) { return fallback; } }
let buildings = read(BKEY, [...new Set(data.some(r => r.demo) ? [...Object.keys(SAMPLE), ...data.map(r => r.building)] : data.map(r => r.building))].map(name => ({ name, info: "" })));
let cfg = { high: 15, spike: 40, limit: 0, motion: true, collapsed: false, ...read(SKEY, {}) };
function save() {
  try { [[KEY, data], [BKEY, buildings], [SKEY, cfg]].forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); return true; }
  catch (e) { toast("Browser storage is unavailable. Changes will be lost on reload."); return false; }
}

const names = () => [...new Set([...buildings.map(b => b.name), ...data.map(r => r.building)])];
const of = name => data.filter(r => r.building === name);
const since = (rows, n) => rows.filter(r => r.date >= daysAgo(n - 1) && r.date <= daysAgo(0));
const newest = rows => [...rows].sort((a, b) => b.date.localeCompare(a.date));

let timer;
function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => $("toast").classList.remove("show"), 3000);
}

const charts = {}, chartKeys = {};
const PALETTE = ["#fb7185", "#f59e0b", "#34d399", "#38bdf8", "#fbbf24", "#f472b6"];
function chart(id, type, labels, values) {
  const el = $(id);
  if (!el) return;
  if (typeof Chart === "undefined") {
    if (!el.parentNode.querySelector(".empty")) el.parentNode.innerHTML = `<p class="empty">Chart library could not be loaded.</p><canvas id="${id}" hidden></canvas>`;
    return;
  }
  const key = JSON.stringify([type, labels, values]);
  if (charts[id] && chartKeys[id] === key) return; // avoid rebuilding unchanged charts
  if (charts[id]) charts[id].destroy();
  const round = type === "doughnut";
  // Rising-sun gradient: warm amber at peak, emerald/vermilion toward the base.
  const fill = el.getContext ? (() => {
    const g = el.getContext("2d").createLinearGradient(0, 0, 0, 275);
    if (type === "line") { g.addColorStop(0, "#fbbf2455"); g.addColorStop(1, "#34d39905"); }
    else { g.addColorStop(0, "#fbbf24"); g.addColorStop(1, "#fb7185"); }
    return g;
  })() : "#34d399";
  charts[id] = new Chart(el, {
    type,
    data: { labels, datasets: [{ label: "kWh", data: values, borderColor: type === "line" ? "#fbbf24" : "#34d399", tension: .3,
      backgroundColor: round ? PALETTE : fill, fill: type === "line", spanGaps: false,
      borderWidth: 2, pointRadius: type === "line" ? 2 : 0, pointHoverRadius: 4 }] },
    options: { maintainAspectRatio: false, animation: false, responsive: true,
      plugins: { legend: { display: round, labels: { color: "#dbe8f8" } },
        tooltip: round ? {} : { callbacks: { label: ctx => ctx.parsed.y === null || ctx.parsed.y === undefined ? NONE : " " + fmt(ctx.parsed.y) } } },
      scales: round ? {} : {
        x: { ticks: { color: "#a9bdd6", maxTicksLimit: 8, maxRotation: 0, autoSkip: true,
          callback: val => /^\d{4}-\d{2}-\d{2}$/.test(val)
            ? new Date(val + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })
            : /^\d{4}-\d{2}$/.test(val)
              ? new Date(val + "-01T00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" })
              : val }, grid: { color: "#2a4063" } },
        y: { beginAtZero: true, ticks: { color: "#a9bdd6" }, grid: { color: "#2a4063" } }
      } }
  });
  chartKeys[id] = key;
}
// Groups readings between two dates by day, week or month. Caps the calendar loop
// so extremely wide date ranges cannot freeze the UI.
function series(period, rows, from, to) {
  const start = new Date(from + "T00:00"), end = new Date(to + "T00:00");
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || from > to) return [[], []];
  const keyOf = date => {
    if (period === "month") return date.slice(0, 7);
    if (period === "day") return date;
    const d = new Date(date + "T00:00");
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return iso(d);
  };
  const totals = {};
  if (Math.round((end - start) / 86400000) <= 2000) {
    for (const d = start; iso(d) <= to; d.setDate(d.getDate() + 1)) totals[keyOf(iso(d))] = null;
  }
  rows.forEach(r => { const k = keyOf(r.date); if (r.date >= from && r.date <= to) totals[k] = (totals[k] ?? 0) + r.units; });
  return [Object.keys(totals).sort(), Object.values(totals).map(v => v === null ? null : +v.toFixed(2))];
}
const within = (from, to) => data.filter(r => r.date >= from && r.date <= to);
const grid = (head, rows) => rows.length ? `<table><thead><tr>${head.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : '<p class="empty">No data for this selection.</p>';
const stats = (rows, list) => list.map(n => { const own = rows.filter(r => r.building === n); return [n, own.length, own.length ? sum(own) : NONE, own.length ? +(sum(own) / own.length).toFixed(2) : NONE]; });
// Next-month forecast per building: 7-day moving average of recorded daily consumption.
const daysInNextMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 2, 0).getDate(); };
function forecast() {
  const from = daysAgo(29), days = daysInNextMonth(), [dates] = series("day", data, from, daysAgo(0));
  return names().map(n => {
    const totals = {};
    of(n).filter(r => r.date >= from && r.date <= daysAgo(0)).forEach(r => totals[r.date] = (totals[r.date] || 0) + r.units);
    const recent = dates.map(d => totals[d] ?? null).filter(v => v !== null).slice(-7);
    if (!recent.length) return [n, NONE, days, NONE];
    const avg = recent.reduce((t, v) => t + v, 0) / recent.length;
    return [n, +avg.toFixed(2), days, +(avg * days).toFixed(2) + " (estimate)"];
  });
}
const HEAD = ["Building", "Readings", "Total kWh", "Average per reading"];
// Leaderboard: % reduction in the last 30 days vs the preceding 30 days.
// Buildings without enough data in both periods are skipped.
function reductionBoard() {
  const lastFrom = daysAgo(29), prevFrom = daysAgo(59), prevTo = daysAgo(30);
  const rows = names().map(n => {
    const own = of(n);
    const last = own.filter(r => r.date >= lastFrom && r.date <= daysAgo(0));
    const prev = own.filter(r => r.date >= prevFrom && r.date <= prevTo);
    const a = sum(last), b = sum(prev);
    if (last.length < 2 || prev.length < 2 || b <= 0) return null;
    const pct = +((b - a) / b * 100).toFixed(1);
    return { n, a, b, pct };
  }).filter(Boolean).sort((x, y) => y.pct - x.pct);
  return grid(["Rank", "Building", "Last 30 days (kWh)", "Previous 30 days (kWh)", "Reduction"],
    rows.map((r, i) => [i + 1, r.n, r.a, r.b, r.pct >= 0 ? r.pct.toFixed(1) + "% reduction" : Math.abs(r.pct).toFixed(1) + "% increase"]));
}

function table(rows, canDelete) {
  if (!rows.length) return '<p class="empty">No readings found. Add a reading or change the filters.</p>';
  return `<table><thead><tr><th>Building</th><th>Date</th><th>Previous</th><th>Current</th><th>Units (kWh)</th>${canDelete ? "<th></th>" : ""}</tr></thead><tbody>${rows.map(r =>
    `<tr><td>${esc(r.building)}${r.demo ? ' <span class="tag">Demo</span>' : ""}</td><td>${esc(r.date)}</td><td>${+r.prev}</td><td>${+r.curr}</td><td>${+r.units}</td>${canDelete ? `<td><button class="btn danger" data-del="${esc(r.id)}">Delete</button></td>` : ""}</tr>`).join("")}</tbody></table>`;
}
// Watt-hour meter card: the load bar and glow reflect consumption intensity.
const card = (label, value, ratio = 0) => {
  const load = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  const level = load >= 75 ? "peak" : load >= 40 ? "mid" : "low";
  return `<div class="card meter ${level}" style="--load:${load}%"><small>${label}</small><b>${value}</b></div>`;
};

function filtered() {
  const q = $("q").value.trim().toLowerCase(), b = $("sB").value, from = $("from").value, to = $("to").value;
  const order = { new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => a.date.localeCompare(b.date), high: (a, b) => b.units - a.units, low: (a, b) => a.units - b.units, name: (a, b) => a.building.localeCompare(b.building) };
  return data.filter(r => (!q || r.building.toLowerCase().includes(q)) &&
    (!b || r.building === b) && (!from || r.date >= from) && (!to || r.date <= to)).sort(order[$("sort").value] || order.new);
}

// Readings from the last 30 days that break a threshold.
function unusual() {
  return names().flatMap(n => {
    const rows = newest(of(n));
    return since(rows, 30).flatMap(r => {
      const prior = rows.filter(x => x.date < r.date).slice(0, 7);
      const usual = prior.length >= 3 ? sum(prior) / prior.length : 0;
      const why = [];
      if (usual && r.units > usual * (1 + cfg.spike / 100)) why.push(`${Math.round((r.units / usual - 1) * 100)}% above recent average`);
      if (cfg.limit > 0 && r.units > cfg.limit) why.push("over the reading limit");
      return why.length ? [[n, r.date, r.units, why.join(", ") + (r.demo ? " (DEMO)" : "")]] : [];
    });
  });
}

function insights() {
  const totals = names().map(n => ({ n, t: sum(since(of(n), 30)) })).filter(x => x.t > 0).sort((a, b) => b.t - a.t);
  if (!totals.length) return '<div class="panel empty">Add readings from the last 30 days to see insights.</div>';
  const avg = totals.reduce((s, x) => s + x.t, 0) / totals.length;
  return `<div class="panel">Highest in the last 30 days: <b>${esc(totals[0].n)}</b> (${fmt(totals[0].t)}). Average per building: ${fmt(avg)}.</div>` +
    totals.map(x => {
      const high = x.t > avg * (1 + cfg.high / 100);
      return `<div class="panel tip ${high ? "high" : ""}"><h2>${esc(x.n)}: ${high ? "relatively high" : "within the usual range"}</h2><p>${fmt(x.t)}. ${high
        ? "Check for lights, fans and computers left on after hours, and assign someone to switch off at closing time."
        : "Keep switching off lights and fans in empty rooms, and use daylight where possible."}</p></div>`;
    }).join("");
}

function render() {
  const wanted = location.hash.slice(1);
  const links = [...document.querySelectorAll("nav a")];
  const view = links.some(a => a.hash === "#" + wanted) ? wanted : "dashboard";
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === view));
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.hash === "#" + view));
  $("title").textContent = links.find(a => a.hash === "#" + view).textContent;
  $("demo").hidden = !data.some(r => r.demo);
  const picked = $("fB").value;
  $("fB").innerHTML = '<option value="">Select building</option>' + names().map(n => `<option>${esc(n)}</option>`).join("");
  $("fB").value = names().includes(picked) ? picked : "";

  if (view === "dashboard") {
    const month = daysAgo(0).slice(0, 7);
    const daily = series("day", data, daysAgo(13), daysAgo(0))[1];
    const known = daily.filter(v => v !== null);
    const avgDay = known.reduce((t, v) => t + v, 0) / Math.max(1, known.length);
    const peakDay = Math.max(1, ...known);
    const todayRows = since(data, 1), monthRows = data.filter(r => r.date.startsWith(month));
    const today = sum(todayRows), monthTotal = sum(monthRows);
    const monthDays = Math.max(1, Number(daysAgo(0).slice(8)));
    $("stats").innerHTML = card("Total consumption", fmtRows(data, sum(data)), sum(data) / Math.max(1, avgDay * 90)) +
      card("Today", fmtRows(todayRows, today), today / peakDay) +
      card("This month", fmtRows(monthRows, monthTotal), monthTotal / Math.max(1, avgDay * monthDays * 1.4)) +
      card("Monitored buildings", names().length, names().length / 8);
    const found = unusual().length;
    $("dtips").innerHTML = `<div class="panel tip ${found ? "high" : ""}">${found} unusual readings in the last 30 days. <a href="#insights">See wastage alerts</a></div>`;
    $("dstats").innerHTML = grid(HEAD, stats(since(data, 30), names()));
    $("forecast").innerHTML = grid(["Building", "7-day moving average (kWh/day)", "Days next month", "Estimated next month (kWh)"], forecast());
    $("leaderboard").innerHTML = reductionBoard();
    $("recent").innerHTML = table(newest(data).slice(0, 6));
    chart("cDash", "line", ...series("day", data, daysAgo(13), daysAgo(0)));
  }
  if (view === "buildings") {
    const list = names();
    if (!list.includes(selected)) selected = list[0] || "";
    const maxRecent = Math.max(1, ...list.map(n => sum(since(of(n), 30))));
    $("blist").innerHTML = list.map(n => `<button class="card ${n === selected ? "sel" : ""}" style="--load:${Math.round(sum(since(of(n), 30)) / maxRecent * 100)}%" data-b="${esc(n)}"><small>${esc(n)}</small><b>${fmtRows(of(n), sum(of(n)))}</b><small>View details</small></button>`).join("");
    const rows = newest(of(selected));
    const last7 = since(rows, 7);
    $("detail").innerHTML = !selected ? '<p class="empty">Add a building to begin.</p>' : `<h2>${esc(selected)}</h2><p>${esc(buildings.find(b => b.name === selected)?.info || "No details added.")}</p><p><button class="btn alt" data-edit>Edit</button> <button class="btn danger" data-remove>Delete building</button></p><p>${rows.length} readings. Last 7 days: ${fmtRows(last7, sum(last7))}. Average per reading: ${fmtRows(rows, sum(rows) / Math.max(1, rows.length))}.</p><div class="scroll">${table(rows.slice(0, 7))}</div>`;
    chart("cComp", "bar", list, list.map(n => sumOrNull(since(of(n), 30))));
  }
  if (view === "analytics") {
    markRange();
    const from = $("aFrom").value, to = $("aTo").value;
    if (!from || !to || from > to) return toast("Choose a From date on or before the To date.");
    [["cDay", "line", "day"], ["cWeek", "bar", "week"], ["cMonth", "bar", "month"]].forEach(([id, type, p]) => chart(id, type, ...series(p, data, from, to)));
    const rows = within(from, to);
    chart("cShare", "bar", names(), names().map(n => sumOrNull(rows.filter(r => r.building === n))));
  }
  if (view === "history") {
    const keep = $("sB").value;
    $("sB").innerHTML = '<option value="">All buildings</option>' + names().map(n => `<option>${esc(n)}</option>`).join("");
    $("sB").value = names().includes(keep) ? keep : "";
    $("table").innerHTML = table(filtered(), true);
  }
  if (view === "insights") $("tips").innerHTML = insights() + `<div class="panel"><h2>Unusual readings, last 30 days</h2><div class="scroll">${grid(["Building", "Date", "kWh", "Alert"], unusual())}</div></div>`;
  if (view === "reports") {
    const rows = report();
    $("rB").innerHTML = grid(HEAD, stats(rows, names()));
    // List every month in the selected range so empty months show "No reading yet", not 0.
    const months = [];
    const startM = $("rFrom").value || rows.map(r => r.date.slice(0, 7)).sort()[0];
    const endM = $("rTo").value || rows.map(r => r.date.slice(0, 7)).sort().reverse()[0];
    if (startM && endM && startM <= endM) {
      const [y, m] = startM.split("-").map(Number), [ey, em] = endM.split("-").map(Number);
      for (let i = (y * 12 + m - 1), end = (ey * 12 + em - 1); i <= end && months.length < 240; i++)
        months.push(`${String(Math.floor(i / 12)).padStart(4, "0")}-${String(i % 12 + 1).padStart(2, "0")}`);
    } else {
      months.push(...[...new Set(rows.map(r => r.date.slice(0, 7)))].sort());
    }
    $("rM").innerHTML = grid(["Month", "Readings", "Total kWh"], months.reverse().map(m => {
      const own = rows.filter(r => r.date.startsWith(m));
      return [m, own.length ? own.length : NONE, own.length ? sum(own) : NONE];
    }));
  }
  if (view === "settings") { ["high", "spike", "limit"].forEach(k => $(k).value = cfg[k]); $("motion").checked = cfg.motion; }
  if (typeof extras === "function") extras(view);
}

// Returns an error message, or "" when the entry is valid.
function validate(building, date, prev, curr) {
  if (!building || !date || prev === "" || curr === "") return "Fill in all four fields.";
  if (date > daysAgo(0)) return "Reading date cannot be in the future.";
  if (!(+prev >= 0) || !(+curr >= 0)) return "Meter readings must be zero or more.";
  if (+curr < +prev) return "Current reading cannot be less than previous reading.";
  if (data.some(r => r.building.toLowerCase() === building.toLowerCase() && r.date === date))
    return "This building already has a reading for that date. Delete it in History first.";
  return "";
}
function preview() {
  const p = $("fP").value, c = $("fC").value, ok = p !== "" && c !== "" && +c >= +p;
  $("calc").textContent = "Consumption: " + (ok ? fmt(+c - +p) : "–");
  $("fC").classList.toggle("bad", p !== "" && c !== "" && !ok);
}
// Fill the previous reading from the building's last entry before the chosen date (editable).
function autofill() {
  const last = newest(of($("fB").value)).find(r => r.date < $("fD").value);
  $("fP").value = last ? last.curr : "";
  preview();
}

$("form").onsubmit = e => {
  e.preventDefault();
  let building = $("fB").value.trim();
  const date = $("fD").value, prev = $("fP").value, curr = $("fC").value;
  const error = validate(building, date, prev, curr);
  $("error").textContent = error;
  if (error) return toast("Reading not saved.");
  data.push({ id: "u" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), building, date, prev: +prev, curr: +curr, units: +(curr - prev).toFixed(2) });
  const stored = save();
  e.target.reset();
  $("fD").value = daysAgo(0);
  preview();
  render();
  if (stored) toast("Reading saved.");
};
$("fP").oninput = $("fC").oninput = preview;
$("fB").onchange = $("fD").onchange = autofill;
["q", "sB", "from", "to", "sort"].forEach(id => $(id).oninput = () => $("table").innerHTML = table(filtered(), true));
$("clear").onclick = () => { ["q", "sB", "from", "to"].forEach(id => $(id).value = ""); render(); };
function markRange() {
  const from = $("aFrom").value, to = $("aTo").value;
  document.querySelectorAll("[data-range]").forEach(btn => {
    const n = +btn.dataset.range;
    btn.classList.toggle("on", from === daysAgo(n - 1) && to === daysAgo(0));
  });
}
document.addEventListener("click", e => {
  const del = e.target.closest("[data-del]"), b = e.target.closest("[data-b]"), range = e.target.closest("[data-range]");
  if (range) {
    const n = +range.dataset.range;
    $("aFrom").value = daysAgo(n - 1);
    $("aTo").value = daysAgo(0);
    render();
    return;
  }
  const row = del && data.find(r => r.id === del.dataset.del);
  if (del && row && confirm(`Delete the ${row.building} reading for ${row.date} (${row.units} kWh)? This cannot be undone.`)) {
    data = data.filter(r => r.id !== del.dataset.del);
    if (save()) toast("Reading deleted.");
    render();
  }
  if (b) { selected = b.dataset.b; render(); }
  if (e.target.closest("[data-edit]")) {
    editing = selected;
    $("bName").value = selected;
    $("bInfo").value = buildings.find(x => x.name === selected)?.info || "";
    $("bSave").textContent = "Save changes";
    $("bName").focus();
  }
  if (e.target.closest("[data-remove]") && confirm(`Delete ${selected} and its ${of(selected).length} readings and room checks? This cannot be undone.`)) {
    const gone = selected;
    buildings = buildings.filter(x => x.name !== gone);
    data = data.filter(r => r.building !== gone);
    if (typeof removed === "function") removed(gone);
    resetBuilding();
    if (save()) toast("Building deleted.");
    render();
  }
  if (e.target.closest("nav a, main")) if (!e.target.closest("#menu")) {
    $("side").classList.remove("open");
    $("menu").setAttribute("aria-expanded", "false");
  }
});
$("menu").onclick = () => {
  const open = $("side").classList.toggle("open");
  $("menu").setAttribute("aria-expanded", String(open));
};
$("sample").onclick = () => {
  if (!confirm("Replace ALL readings, including yours, with sample data?")) return;
  data = seed(); Object.keys(SAMPLE).forEach(name => names().includes(name) || buildings.push({ name, info: "" })); if (save()) toast("Sample data restored."); render();
};
$("wipe").onclick = () => {
  if (!confirm("Delete ALL readings? This cannot be undone.")) return;
  data = []; if (save()) toast("All readings deleted."); render();
};
const report = () => within($("rFrom").value || "0000", $("rTo").value || "9999");
function resetBuilding() { editing = null; $("bSave").textContent = "Add building"; }
$("bCancel").onclick = resetBuilding;
$("bform").onsubmit = e => {
  e.preventDefault();
  const name = $("bName").value.trim(), info = $("bInfo").value.trim();
  if (!name) return toast("Enter a building name.");
  if (names().some(n => n !== editing && n.toLowerCase() === name.toLowerCase())) return toast("That building already exists.");
  const old = buildings.find(x => x.name === editing);
  if (old) Object.assign(old, { name, info });
  else buildings.push({ name, info });
  if (editing) {
    data.forEach(r => { if (r.building === editing) r.building = name; });
    if (typeof renamed === "function") renamed(editing, name);
  }
  selected = name;
  e.target.reset();
  resetBuilding();
  if (save()) toast("Building saved.");
  render();
};
function applyPrefs() {
  document.body.classList.toggle("still", !cfg.motion);
}
$("sform").onsubmit = e => {
  e.preventDefault();
  const high = +$("high").value, spike = +$("spike").value, limit = +$("limit").value;
  if (!(high >= 1 && spike >= 1 && limit >= 0)) return toast("Percentages must be at least 1 and the limit 0 or more.");
  Object.assign(cfg, { high, spike, limit, motion: $("motion").checked });
  applyPrefs();
  if (save()) toast("Settings saved.");
};
$("csv").onclick = () => {
  const rows = report();
  if (!rows.length) return toast("No readings to export.");
  // Quote every cell and neutralise spreadsheet formulas.
  const cell = v => `"${String(v).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const csv = [["Building", "Date", "Previous", "Current", "Units kWh", "Data"], ...rows.map(r => [r.building, r.date, r.prev, r.curr, r.units, r.demo ? "DEMO" : "User"])].map(r => r.map(cell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  a.download = "enerwise-report.csv";
  a.click();
  URL.revokeObjectURL(a.href);
};
["aFrom", "aTo", "rFrom", "rTo"].forEach(id => $(id).onchange = render);
$("aFrom").value = daysAgo(55);
$("aTo").value = daysAgo(0);
applyPrefs();
window.onhashchange = render;
$("fD").value = daysAgo(0);
$("fD").max = daysAgo(0);
save();
render();
