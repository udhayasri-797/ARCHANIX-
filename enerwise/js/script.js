"use strict";
const KEY = "enerwise.readings.v1";
// Demonstration buildings and typical daily units. Edit to extend.
const SAMPLE = { "Main Block": 120, "CSE Laboratory": 165, "Library": 70, "Classroom Block": 95 };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const iso = d => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return iso(d); };
const sum = a => +a.reduce((t, r) => t + r.units, 0).toFixed(2);
const fmt = n => n.toLocaleString("en-IN", { maximumFractionDigits: 2 }) + " kWh";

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

const charts = {};
function chart(id, type, labels, values) {
  if (typeof Chart === "undefined") {
    $(id).parentNode.innerHTML = `<p class="empty">Charts need an internet connection to load Chart.js.</p><canvas id="${id}" hidden></canvas>`;
    return;
  }
  if (charts[id]) charts[id].destroy();
  const round = type === "doughnut";
  charts[id] = new Chart($(id), {
    type,
    data: { labels, datasets: [{ label: "kWh", data: values, borderColor: "#059669", tension: .3,
      backgroundColor: round ? ["#059669", "#0b1f3a", "#34d399", "#3b82f6", "#d97706", "#8b5cf6"] : type === "line" ? "#05966922" : "#059669", fill: type === "line" }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: round } }, scales: round ? {} : { y: { beginAtZero: true } } }
  });
}
// Groups readings between two dates by day, week or month.
function series(period, rows, from, to) {
  const keyOf = date => {
    if (period === "month") return date.slice(0, 7);
    if (period === "day") return date;
    const d = new Date(date + "T00:00");
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return iso(d);
  };
  const totals = {};
  for (const d = new Date(from + "T00:00"); iso(d) <= to; d.setDate(d.getDate() + 1)) totals[keyOf(iso(d))] = 0;
  rows.forEach(r => { const k = keyOf(r.date); if (r.date >= from && r.date <= to) totals[k] += r.units; });
  return [Object.keys(totals), Object.values(totals).map(v => +v.toFixed(2))];
}
const within = (from, to) => data.filter(r => r.date >= from && r.date <= to);
const grid = (head, rows) => rows.length ? `<table><thead><tr>${head.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : '<p class="empty">No data for this selection.</p>';
const stats = (rows, list) => list.map(n => { const own = rows.filter(r => r.building === n); return [n, own.length, sum(own), own.length ? +(sum(own) / own.length).toFixed(2) : 0]; });
const HEAD = ["Building", "Readings", "Total kWh", "Average per reading"];

function table(rows, canDelete) {
  if (!rows.length) return '<p class="empty">No readings found. Add a reading or change the filters.</p>';
  return `<table><thead><tr><th>Building</th><th>Date</th><th>Previous</th><th>Current</th><th>Units (kWh)</th>${canDelete ? "<th></th>" : ""}</tr></thead><tbody>${rows.map(r =>
    `<tr><td>${esc(r.building)}${r.demo ? ' <span class="tag">Demo</span>' : ""}</td><td>${esc(r.date)}</td><td>${+r.prev}</td><td>${+r.curr}</td><td>${+r.units}</td>${canDelete ? `<td><button class="btn danger" data-del="${esc(r.id)}">Delete</button></td>` : ""}</tr>`).join("")}</tbody></table>`;
}
const card = (label, value) => `<div class="card"><small>${label}</small><b>${value}</b></div>`;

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
  const view = $(location.hash.slice(1)) ? location.hash.slice(1) : "dashboard";
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === view));
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.hash === "#" + view));
  $("title").textContent = document.querySelector(`nav a[href="#${view}"]`).textContent.replace(/^\S+\s/, "");
  $("demo").hidden = !data.some(r => r.demo);
  const picked = $("fB").value;
  $("fB").innerHTML = '<option value="">Select building</option>' + names().map(n => `<option>${esc(n)}</option>`).join("");
  $("fB").value = names().includes(picked) ? picked : "";

  if (view === "dashboard") {
    const month = daysAgo(0).slice(0, 7);
    $("stats").innerHTML = card("Total consumption", fmt(sum(data))) +
      card("Today", fmt(sum(since(data, 1)))) +
      card("This month", fmt(sum(data.filter(r => r.date.startsWith(month))))) +
      card("Monitored buildings", names().length);
    const found = unusual().length;
    $("dtips").innerHTML = `<div class="panel tip ${found ? "high" : ""}">${found} unusual readings in the last 30 days. <a href="#insights">See wastage alerts</a></div>`;
    $("dstats").innerHTML = grid(HEAD, stats(since(data, 30), names()));
    $("recent").innerHTML = table(newest(data).slice(0, 6));
    chart("cDash", "line", ...series("day", data, daysAgo(13), daysAgo(0)));
  }
  if (view === "buildings") {
    const list = names();
    if (!list.includes(selected)) selected = list[0] || "";
    $("blist").innerHTML = list.map(n => `<button class="card ${n === selected ? "sel" : ""}" data-b="${esc(n)}"><small>${esc(n)}</small><b>${fmt(sum(of(n)))}</b><small>View details</small></button>`).join("");
    const rows = newest(of(selected));
    $("detail").innerHTML = !selected ? '<p class="empty">Add a building to begin.</p>' : `<h2>${esc(selected)}</h2><p>${esc(buildings.find(b => b.name === selected)?.info || "No details added.")}</p><p><button class="btn alt" data-edit>Edit</button> <button class="btn danger" data-remove>Delete building</button></p><p>${rows.length} readings. Last 7 days: ${fmt(sum(since(rows, 7)))}. Average per reading: ${fmt(rows.length ? sum(rows) / rows.length : 0)}.</p><div class="scroll">${table(rows.slice(0, 7))}</div>`;
    chart("cComp", "bar", list, list.map(n => sum(since(of(n), 30))));
  }
  if (view === "analytics") {
    const from = $("aFrom").value, to = $("aTo").value;
    if (!from || !to || from > to) return toast("Choose a From date on or before the To date.");
    [["cDay", "line", "day"], ["cWeek", "bar", "week"], ["cMonth", "bar", "month"]].forEach(([id, type, p]) => chart(id, type, ...series(p, data, from, to)));
    const rows = within(from, to);
    chart("cShare", "bar", names(), names().map(n => sum(rows.filter(r => r.building === n))));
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
    const months = [...new Set(rows.map(r => r.date.slice(0, 7)))].sort().reverse();
    $("rM").innerHTML = grid(["Month", "Readings", "Total kWh"], months.map(m => { const own = rows.filter(r => r.date.startsWith(m)); return [m, own.length, sum(own)]; }));
  }
  if (view === "settings") { ["high", "spike", "limit"].forEach(k => $(k).value = cfg[k]); $("motion").checked = cfg.motion; }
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
  data.push({ id: "u" + Date.now(), building, date, prev: +prev, curr: +curr, units: +(curr - prev).toFixed(2) });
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
document.addEventListener("click", e => {
  const del = e.target.closest("[data-del]"), b = e.target.closest("[data-b]");
  if (del && confirm("Delete this reading? This cannot be undone.")) {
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
  if (e.target.closest("[data-remove]") && confirm(`Delete ${selected} and its ${of(selected).length} readings? This cannot be undone.`)) {
    buildings = buildings.filter(x => x.name !== selected);
    data = data.filter(r => r.building !== selected);
    resetBuilding();
    if (save()) toast("Building deleted.");
    render();
  }
  if (e.target.closest("nav a, main")) if (!e.target.closest("#menu")) $("side").classList.remove("open");
});
$("menu").onclick = () => {
  if (window.innerWidth <= 800) return $("side").classList.toggle("open");
  cfg.collapsed = !cfg.collapsed; applyPrefs(); save(); render();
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
  if (editing) data.forEach(r => { if (r.building === editing) r.building = name; });
  selected = name;
  e.target.reset();
  resetBuilding();
  if (save()) toast("Building saved.");
  render();
};
function applyPrefs() {
  document.body.classList.toggle("collapsed", cfg.collapsed);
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
