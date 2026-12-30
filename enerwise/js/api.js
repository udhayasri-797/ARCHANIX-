"use strict";
// Sends changes to the Express API. LocalStorage stays as the screen cache.
const API = "http://127.0.0.1:3000/api";
const ON = "enerwise.api", DIRTY = "enerwise.api.dirty", KNOWN = "enerwise.api.known", BACKUP = "enerwise.api.backup";
const localSave = save, localStore = store, baseExtras = extras;
const online = () => localStorage.getItem(ON) === "1";
const status = t => $("cloudStatus").textContent = t;
let token = sessionStorage.getItem("enerwise.token"), queue = Promise.resolve(), timer;

async function call(path, method = "GET", body) {
  const res = await fetch(API + path, { method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + token }, body: body && JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw Object.assign(new Error(out.error), { code: res.status });
  return out;
}
const R = x => ({ id: x.id, building: x.building, date: x.date, prev: +x.prev, curr: +x.curr });
const C = x => ({ id: x.id, building: x.building, room: x.room, date: x.date, lights: +x.lights, fans: +x.fans, hours: +x.hours, person: x.person, status: x.status });
const byId = (list, shape) => Object.fromEntries(list.map(x => [x.id, JSON.stringify(shape(x))]));
const mine = () => ({ r: data.filter(x => !x.demo && !x.isDemo), c: issues.filter(x => !x.isDemo) });

async function push() {
  const known = read(KNOWN, { r: {}, c: {}, b: {} }), { r, c } = mine();
  const sets = [["/readings", byId(r, R), known.r], ["/room-checks", byId(c, C), known.c]];
  const skip404 = e => { if (e.code !== 404) throw e; };
  for (const [url, now, old] of sets) for (const id in old) if (!now[id]) await call(`${url}/${id}`, "DELETE").catch(skip404);
  const server = await call("/buildings");
  for (const name of names()) {
    const info = buildings.find(b => b.name === name)?.info || "", have = server.find(b => b.name === name);
    if (!have) await call("/buildings", "POST", { name, info });
    else if (known.b[name] !== undefined && known.b[name] !== info) await call("/buildings/" + have.id, "PUT", { name, info });
  }
  for (const [url, now, old] of sets) for (const id in now) {
    if (!old[id]) await call(url, "POST", JSON.parse(now[id]));
    else if (old[id] !== now[id]) await call(`${url}/${id}`, "PUT", JSON.parse(now[id]));
  }
  for (const b of server) if (known.b[b.name] !== undefined && !names().includes(b.name)) await call("/buildings/" + b.id, "DELETE").catch(skip404);
}
async function pull() {
  const [b, r, c, s] = await Promise.all(["/buildings", "/readings", "/room-checks", "/settings"].map(p => call(p)));
  if (localStorage.getItem(DIRTY)) return; // keep unsent changes
  buildings = b.map(x => ({ name: x.name, info: x.info }));
  data = r.map(x => ({ ...R(x), units: x.units }));
  issues = c.map(x => ({ ...C(x), isDemo: false }));
  energy = { light: s.light, fan: s.fan, tariff: s.tariff };
  localStorage.setItem(KNOWN, JSON.stringify({ r: byId(data, R), c: byId(issues, C), b: Object.fromEntries(b.map(x => [x.name, x.info])) }));
  localSave(); localStore(OFF, issues); localStore(ENERGY, energy);
  render();
}
function sync() {
  if (!token || !online()) return queue;
  return queue = queue.then(async () => {
    status("Loading…");
    const stamp = localStorage.getItem(DIRTY);
    if (stamp) {
      try {
        await push();
        if (localStorage.getItem("enerwise.api.settings")) { await call("/settings", "PUT", energy); localStorage.removeItem("enerwise.api.settings"); }
      } catch (e) {
        if (!(e.code >= 400 && e.code < 500 && e.code !== 401)) throw e;
        toast("Server rejected a change: " + e.message);
      }
      if (localStorage.getItem(DIRTY) === stamp) localStorage.removeItem(DIRTY);
    }
    await pull();
    status("Connected. Data is saved in SQLite.");
  }).catch(e => { status("Not synced: " + e.message); toast("Backend not reached. Changes are kept in this browser."); });
}
const changed = () => {
  if (!online()) return;
  localStorage.setItem(DIRTY, Date.now() + "-" + Math.random());
  clearTimeout(timer); timer = setTimeout(sync, 300);
};
save = () => { const ok = localSave(); changed(); return ok; };
store = (key, value) => { const ok = localStore(key, value); if (key === ENERGY && online()) localStorage.setItem("enerwise.api.settings", "1"); if (key === OFF || key === ENERGY) changed(); return ok; };

async function connect() {
  if (!online()) {
    const { r, c } = mine();
    if (!confirm(`Move to the database? ${r.length} readings and ${c.length} room checks will be copied. Demo records are not copied.`)) return;
    status("Migrating…");
    const backup = [KEY, BKEY, OFF, ENERGY].map(k => [k, localStorage.getItem(k)]);
    localStorage.removeItem(KNOWN);
    await push();
    if (!(await call("/settings")).updated_at) await call("/settings", "PUT", energy);
    const has = async (url, list) => { const ids = new Set((await call(url)).map(x => x.id)); return list.every(x => ids.has(x.id)); };
    if (!(await has("/readings", r) && await has("/room-checks", c))) throw new Error("Migration could not be verified.");
    localStorage.setItem(BACKUP, JSON.stringify(backup));
    localStorage.setItem(ON, "1");
    toast("Records copied and verified.");
  }
  ["sample", "wipe", "demoAdd", "demoRemove"].forEach(id => $(id).hidden = true);
  await sync();
}
$("login").onsubmit = async e => {
  e.preventDefault();
  status("Signing in…");
  try {
    ({ token } = await call("/auth/login", "POST", { email: $("email").value, password: $("password").value }));
    sessionStorage.setItem("enerwise.token", token);
    $("password").value = "";
    await connect();
  } catch (err) { status("Could not connect: " + err.message); }
};
$("logout").onclick = async () => {
  await sync();
  if (localStorage.getItem(DIRTY)) return toast("Unsent changes. Sign in and sync before signing out.");
  if (online()) read(BACKUP, []).forEach(([k, v]) => v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v));
  [ON, KNOWN].forEach(k => localStorage.removeItem(k));
  sessionStorage.removeItem("enerwise.token");
  location.reload();
};
extras = view => {
  baseExtras(view);
  if (view === "dashboard") {
    const real = issues.filter(i => !online() || !i.isDemo), total = f => real.reduce((t, i) => t + f(i), 0).toFixed(2);
    $("stats").innerHTML += card("Pending room checks", real.filter(i => i.status === "Pending").length) + card("Estimated Wasted Energy", total(kwh) + " kWh") + card("Estimated Wasted Cost", "₹" + total(rupees));
  }
  if (view === "analytics") chart("cDist", "doughnut", names(), names().map(n => sum(within($("aFrom").value, $("aTo").value).filter(r => r.building === n))));
};
window.addEventListener("online", sync);
status(online() ? "Sign in to sync." : "Not connected. Using this browser's data.");
if (token) connect().catch(e => status("Could not connect: " + e.message));
render();
