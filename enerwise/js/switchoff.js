"use strict";
// Room Switch-Off Check, campus status, energy settings and demo data.
const OFF = "enerwise.switchoff.v1", ENERGY = "enerwise.energy.v1", ROOMKEY = "enerwise.rooms.v1", DEMOKEY = "enerwise.demo.v1";
const ROOMS = { "Main Block": ["Office", "Staff Room", "Seminar Hall"], "CSE Laboratory": ["Lab 1", "Lab 2", "Server Room"], "Library": ["Reading Hall", "Digital Library"], "Classroom Block": ["Room 101", "Room 102", "Room 201"] };
function readSafe(key, fallback, ok) {
  const raw = localStorage.getItem(key);
  try { const v = JSON.parse(raw); if (ok(v)) return v; } catch (e) { /* handled below */ }
  if (raw !== null) localStorage.setItem(key + ".bak", raw); // keep damaged data
  return fallback;
}
const isObj = v => v && typeof v === "object" && !Array.isArray(v);
let issues = readSafe(OFF, [], Array.isArray).filter(isObj);
let energy = { fan: 75, light: 20, tariff: 8, co2: 0.71, ...readSafe(ENERGY, {}, isObj) };
let extraRooms = readSafe(ROOMKEY, {}, isObj);
let editId = null;
let store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { toast("Could not save in this browser."); return false; } };

const kwh = i => (i.lights * energy.light + i.fans * energy.fan) * i.hours / 1000;
const rupees = i => kwh(i) * energy.tariff;
const demoTag = i => i.isDemo ? ' <span class="tag">DEMO DATA</span>' : "";
const roomsOf = b => [...(ROOMS[b] || ["Room 1"]), ...(extraRooms[b] || [])];
const options = (list, first) => `<option value="">${first}</option>` + list.map(x => `<option>${esc(x)}</option>`).join("");

function statusOf(building) {
  const today = daysAgo(0);
  const reading = of(building).find(r => r.date === today);
  const mine = issues.filter(i => i.building === building && i.date === today);
  const pending = mine.filter(i => i.status === "Pending");
  const high = unusual().find(u => u[0] === building && u[1] === today);
  if (high) return { cls: "red", label: "Unusual reading", why: `Today's reading is ${high[3]}.`, reading, pending };
  if (pending.length) return { cls: "amber", label: "Switch-off issue", why: `${pending.length} pending switch-off issue(s) today.`, reading, pending };
  if (reading || mine.length) return { cls: "green", label: "Normal", why: "No unusual reading and no pending issue today.", reading, pending };
  return { cls: "grey", label: "No data", why: "Nothing recorded today.", reading, pending };
}

function issueTable() {
  const f = $("oFilter").value;
  const rows = issues.filter(i => !f || i.status === f).sort((a, b) => b.date.localeCompare(a.date));
  if (!rows.length) return '<p class="empty">No switch-off entries here. Add one with the form.</p>';
  const head = ["Building", "Room", "Date", "Lights left ON", "Fans left ON", "Hours", "Estimated Wasted Energy (kWh)", "Estimated Wasted Cost (₹)", "Assigned person", "Status", "Actions"];
  return `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(i => `<tr><td>${esc(i.building)}${demoTag(i)}</td><td>${esc(i.room)}</td><td>${esc(i.date)}</td><td>${+i.lights}</td><td>${+i.fans}</td><td>${+i.hours}</td><td>${kwh(i).toFixed(2)}</td><td>₹${rupees(i).toFixed(2)}</td><td>${esc(i.person)}</td><td>${esc(i.status)}</td><td>${["edit", i.status === "Pending" ? "fix" : "", "delete"].filter(Boolean).map(a => `<button class="btn ${a === "delete" ? "danger" : "alt"}" data-so="${a}" data-id="${esc(i.id)}">${a === "fix" ? "Mark as Fixed" : a[0].toUpperCase() + a.slice(1)}</button>`).join(" ")}</td></tr>`).join("")}</tbody></table>`;
}
function fillRooms() {
  const b = $("oB").value;
  $("oR").innerHTML = options(b ? roomsOf(b) : [], "Select room");
}
function extras(view) {
  if (view === "dashboard") $("campus").innerHTML = names().map(n => { const s = statusOf(n); return `<button class="card st ${s.cls}" data-tile="${esc(n)}"><small>${esc(n)}</small><b>${s.label}</b></button>`; }).join("");
  if (view === "switchoff") {
    const b = $("oB").value, r = $("oR").value;
    $("oB").innerHTML = options(names(), "Select building");
    $("oB").value = b; fillRooms(); $("oR").value = r;
    $("oTable").innerHTML = issueTable();
  }
  if (view === "settings") ["fan", "light", "tariff", "co2"].forEach(k => $(k).value = energy[k] ?? (k === "co2" ? 0.71 : ""));
}
function renamed(from, to) {
  if (!from || from === to) return;
  issues.forEach(i => { if (i.building === from) i.building = to; });
  const rooms = roomsOf(from);
  extraRooms[to] = [...new Set([...(extraRooms[to] || []), ...rooms])];
  delete extraRooms[from];
  store(OFF, issues); store(ROOMKEY, extraRooms);
}
function removed(name) {
  issues = issues.filter(i => i.building !== name);
  delete extraRooms[name];
  store(OFF, issues); store(ROOMKEY, extraRooms);
}

function removeDemo() {
  issues = issues.filter(i => !i.isDemo);
  // Spiked sample rows get their old value back; added demo rows are removed.
  data.forEach(r => { if (r.orig) { Object.assign(r, r.orig); delete r.orig; delete r.isDemo; } });
  data = data.filter(r => !r.isDemo);
}
function addDemo() {
  removeDemo();
  const today = daysAgo(0);
  ["CSE Laboratory", "Library"].forEach(building => {
    const prior = newest(of(building)).filter(r => r.date < today).slice(0, 7);
    const row = of(building).find(r => r.date === today);
    if (prior.length < 3 || (row && !row.demo)) return; // never touch your own readings
    const units = Math.round(sum(prior) / prior.length * 1.8);
    if (row) Object.assign(row, { orig: { units: row.units, curr: row.curr }, units, curr: row.prev + units, isDemo: true });
    else data.push({ id: "demo-" + building, building, date: today, prev: prior[0].curr, curr: prior[0].curr + units, units, demo: true, isDemo: true });
  });
  [["CSE Laboratory", "Lab 1", 12, 8, 3, "Sample: Lab assistant", "Pending"], ["Main Block", "Seminar Hall", 10, 6, 2, "Sample: Office staff", "Pending"], ["Classroom Block", "Room 101", 6, 4, 1.5, "Sample: Class rep", "Fixed"]]
    .filter(d => names().includes(d[0]))
    .forEach(([building, room, lights, fans, hours, person, status], n) => issues.push({ id: "demo" + n, building, room, date: today, lights, fans, hours, person, status, isDemo: true }));
  store(OFF, issues); save(); store(DEMOKEY, true);
}

function resetForm() { editId = null; $("oform").reset(); $("oD").value = daysAgo(0); fillRooms(); $("oSave").textContent = "Add entry"; $("oError").textContent = ""; }
$("oB").onchange = fillRooms;
$("oFilter").onchange = () => $("oTable").innerHTML = issueTable();
$("oCancel").onclick = resetForm;
$("addRoom").onclick = () => {
  const b = $("oB").value, room = $("newRoom").value.trim();
  if (!b || !room || roomsOf(b).includes(room)) return toast("Select a building and type a new room name.");
  (extraRooms[b] ||= []).push(room);
  store(ROOMKEY, extraRooms);
  $("newRoom").value = "";
  fillRooms(); $("oR").value = room;
};
$("oform").onsubmit = e => {
  e.preventDefault();
  const v = id => $(id).value.trim();
  const i = { building: v("oB"), room: v("oR"), date: v("oD"), lights: v("oL"), fans: v("oF"), hours: v("oH"), person: v("oP"), status: v("oS") };
  let error = "";
  if (Object.values(i).some(x => x === "")) error = "Fill in every field.";
  else if (i.date > daysAgo(0)) error = "Date cannot be in the future.";
  else if (![i.lights, i.fans].every(x => Number.isInteger(+x) && +x >= 0) || +i.lights + +i.fans === 0) error = "Lights and fans must be whole numbers, with at least one left on.";
  else if (!(+i.hours > 0 && +i.hours <= 24)) error = "Hours must be above 0 and at most 24.";
  else if (issues.some(x => x.id !== editId && x.status === "Pending" && i.status === "Pending" && x.building === i.building && x.room === i.room && x.date === i.date)) error = "A pending entry for this room and date already exists.";
  $("oError").textContent = error;
  if (error) return;
  Object.assign(i, { lights: +i.lights, fans: +i.fans, hours: +i.hours });
  const old = issues.find(x => x.id === editId);
  if (old) Object.assign(old, i);
  else issues.push({ id: "o" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), ...i, isDemo: false });
  if (store(OFF, issues)) toast("Entry saved.");
  resetForm(); render();
};
$("eform").onsubmit = e => {
  e.preventDefault();
  const next = { fan: +$("fan").value, light: +$("light").value, tariff: +$("tariff").value, co2: +$("co2").value };
  if (![next.fan, next.light, next.tariff].every(x => x > 0 && Number.isFinite(x)) || !(next.co2 >= 0 && Number.isFinite(next.co2)))
    return toast("Wattages and tariff must be positive; CO₂ factor cannot be negative.");
  energy = next;
  if (store(ENERGY, energy)) toast("Energy settings saved.");
};
$("demoAdd").onclick = () => { addDemo(); render(); toast("Demo data set for today."); };
$("demoRemove").onclick = () => {
  if (!confirm("Remove the demo spikes and demo switch-off entries? Your own records stay.")) return;
  removeDemo(); store(OFF, issues); save(); render(); toast("Demo records removed.");
};
document.addEventListener("click", e => {
  const b = e.target.closest("[data-so]"), tile = e.target.closest("[data-tile]");
  if (b) {
    const i = issues.find(x => x.id === b.dataset.id);
    if (!i) return;
    if (b.dataset.so === "edit") {
      editId = i.id;
      $("oB").value = i.building; fillRooms();
      Object.entries({ oR: i.room, oD: i.date, oL: i.lights, oF: i.fans, oH: i.hours, oP: i.person, oS: i.status }).forEach(([id, v]) => $(id).value = v);
      $("oSave").textContent = "Save changes";
      $("oform").scrollIntoView();
      return;
    }
    if (b.dataset.so === "fix") i.status = "Fixed";
    else if (b.dataset.so === "delete" && confirm(`Delete the ${i.room} switch-off entry for ${i.date}? This cannot be undone.`)) issues = issues.filter(x => x !== i);
    else return;
    if (editId === i.id) resetForm();
    store(OFF, issues); render();
  }
  if (tile) {
    const n = tile.dataset.tile, s = statusOf(n), r = s.reading;
    const total = f => s.pending.reduce((t, i) => t + f(i), 0).toFixed(2);
    $("dbody").innerHTML = `<h2>${esc(n)}: ${s.label}</h2><p>${esc(s.why)}</p><p>Today's reading: ${r ? fmt(r.units) + demoTag(r) : "none"}</p>
      <ul>${s.pending.map(i => `<li>${esc(i.room)}: ${+i.lights} lights, ${+i.fans} fans, ${+i.hours} h. Assigned to ${esc(i.person)}${demoTag(i)}</li>`).join("") || "<li>No pending switch-off issues today.</li>"}</ul>
      <p>Estimated Wasted Energy: ${total(kwh)} kWh<br>Estimated Wasted Cost: ₹${total(rupees)}</p>`;
    $("detailBox").showModal();
  }
});
$("detailClose").onclick = () => $("detailBox").close();
$("oD").value = daysAgo(0);
$("oD").max = daysAgo(0);
if (!localStorage.getItem(DEMOKEY)) addDemo();
render();