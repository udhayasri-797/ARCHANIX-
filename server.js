const express = require("express"), cors = require("cors"), crypto = require("crypto"), path = require("path"), os = require("os");
const db = require("./database");
const app = express(), sessions = new Map();
// Allow the bundled UI, VS Code Live Server (5500) and other local/LAN dev origins.
const localOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;
app.use(cors({ origin: (origin, cb) => {
  if (!origin || origin === "null" || localOrigin.test(origin)) return cb(null, true);
  return cb(new Error("Origin not allowed by CORS"));
} }));
app.use(express.json({ limit: "100kb" }));
app.get("/manifest.webmanifest", (req, res) => res.type("application/manifest+json").sendFile(path.join(__dirname, "enerwise/manifest.webmanifest")));
app.get("/sw.js", (req, res) => res.set("Cache-Control", "no-cache").sendFile(path.join(__dirname, "enerwise/sw.js")));
app.use(express.static(path.join(__dirname, "enerwise")));
app.get("/api/health", (req, res) => res.json({ ok: true }));
app.get("/login", (req, res) => res.sendFile(path.join(__dirname, "enerwise/login.html")));

class Bad extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const route = fn => (req, res, next) => { try { res.json(fn(req) ?? { ok: true }); } catch (e) { next(e); } };
const text = (v, name, max = 60) => { if (typeof v !== "string" || !v.trim() || v.length > max) throw new Bad(name + " is required."); return v.trim(); };
const num = (v, name, min = 0, max = 1e12) => { if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Bad(name + " is invalid."); return v; };
const date = v => { if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new Bad("Date is invalid."); return v; };
const found = r => { if (!r.changes) throw new Bad("Record not found.", 404); };
const buildingId = name => { const b = db.prepare("SELECT id FROM buildings WHERE name = ?").get(text(name, "Building")); if (!b) throw new Bad("Unknown building."); return b.id; };

// Authentication
const hash = (password, salt) => crypto.scryptSync(password, salt, 64);
app.get("/api/auth/setup", route(() => ({ needsSetup: !db.prepare("SELECT 1 FROM users").get() })));
app.post("/api/auth/login", route(req => {
  const email = text(req.body.email, "Email", 100).toLowerCase(), password = text(req.body.password, "Password", 200);
  if (!db.prepare("SELECT 1 FROM users").get()) { // the first sign-in creates the administrator
    if (password.length < 8) throw new Bad("Use at least 8 characters.");
    const salt = crypto.randomBytes(16).toString("hex");
    db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run(email, salt + ":" + hash(password, salt).toString("hex"));
  }
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
  const [salt, key] = user ? user.password_hash.split(":") : [];
  const expected = user && key && /^[0-9a-f]{128}$/i.test(key) ? Buffer.from(key, "hex") : null;
  if (!expected || !crypto.timingSafeEqual(expected, hash(password, salt))) throw new Bad("Wrong email or password.", 401);
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + 8 * 3600e3);
  return { token };
}));
app.use("/api", (req, res, next) => {
  if (sessions.size > 100) for (const [k, v] of sessions) if (v <= Date.now()) sessions.delete(k);
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (sessions.get(token) > Date.now()) return next();
  res.status(401).json({ error: "Please sign in." });
});
app.post("/api/auth/logout", route(req => {
  sessions.delete((req.headers.authorization || "").replace("Bearer ", ""));
  return { ok: true };
}));

// Buildings
app.get("/api/buildings", route(() => db.prepare("SELECT id, name, info FROM buildings ORDER BY id").all()));
app.post("/api/buildings", route(req => {
  const name = text(req.body.name, "Name", 40), info = String(req.body.info || "").slice(0, 200);
  db.prepare("INSERT OR IGNORE INTO buildings (name, info) VALUES (?, ?)").run(name, info);
  return db.prepare("SELECT id, name, info FROM buildings WHERE name = ?").get(name);
}));
app.put("/api/buildings/:id", route(req => found(db.prepare("UPDATE buildings SET name = ?, info = ? WHERE id = ?")
  .run(text(req.body.name, "Name", 40), String(req.body.info || "").slice(0, 200), req.params.id))));
app.delete("/api/buildings/:id", route(req => found(db.prepare("DELETE FROM buildings WHERE id = ?").run(req.params.id))));

// Readings and room checks share the same CRUD routes
const reading = b => {
  const prev = num(b.prev, "Previous reading");
  return { building_id: buildingId(b.building), date: date(b.date), prev, curr: num(b.curr, "Current reading (not below previous)", prev) };
};
const roomCheck = b => {
  const whole = (v, n) => { if (!Number.isInteger(num(v, n, 0, 10000))) throw new Bad(n + " must be a whole number."); return v; };
  if (!["Pending", "Fixed"].includes(b.status)) throw new Bad("Status is invalid.");
  return { building_id: buildingId(b.building), room: text(b.room, "Room"), date: date(b.date), lights: whole(b.lights, "Lights"), fans: whole(b.fans, "Fans"), hours: num(b.hours, "Hours", 0.01, 24), person: text(b.person, "Person"), status: b.status };
};
function crud(url, table, clean) {
  const select = `SELECT t.*, b.name AS building FROM ${table} t JOIN buildings b ON b.id = t.building_id`;
  const shape = row => {
    if (table !== "room_checks") return row;
    const s = db.prepare("SELECT * FROM energy_settings").get();
    const wasted_kwh = (row.lights * s.light + row.fans * s.fan) * row.hours / 1000;
    return { ...row, wasted_kwh, estimated_cost: wasted_kwh * s.tariff };
  };
  const one = id => { const r = db.prepare(select + " WHERE t.id = ?").get(id); if (!r) throw new Bad("Record not found.", 404); return shape(r); };
  app.get(url, route(() => db.prepare(select + " ORDER BY t.date DESC").all().map(shape)));
  app.get(url + "/:id", route(req => one(req.params.id)));
  app.post(url, route(req => {
    const id = req.body.id ? text(req.body.id, "Id", 80) : crypto.randomUUID();
    if (db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id)) return one(id); // no duplicates
    const v = { id, ...clean(req.body) }, keys = Object.keys(v); // keys come from our code, values are bound
    db.prepare(`INSERT INTO ${table} (${keys}) VALUES (${keys.map(k => "@" + k)})`).run(v);
    return one(id);
  }));
  app.put(url + "/:id", route(req => {
    const v = clean(req.body);
    found(db.prepare(`UPDATE ${table} SET ${Object.keys(v).map(k => `${k} = @${k}`)} WHERE id = @id`).run({ ...v, id: req.params.id }));
    return one(req.params.id);
  }));
  app.delete(url + "/:id", route(req => found(db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(req.params.id))));
}
crud("/api/readings", "electricity_readings", reading);
crud("/api/room-checks", "room_checks", roomCheck);

// Energy settings
app.get("/api/settings", route(() => db.prepare("SELECT light, fan, tariff, co2, updated_at FROM energy_settings").get()));
app.put("/api/settings", route(req => {
  const { light, fan, tariff, co2 = 0.71 } = req.body;
  db.prepare("UPDATE energy_settings SET light = ?, fan = ?, tariff = ?, co2 = ?, updated_at = CURRENT_TIMESTAMP")
    .run(num(light, "Light wattage", 0.01), num(fan, "Fan wattage", 0.01), num(tariff, "Tariff", 0.01), num(co2, "CO2 factor", 0));
}));

app.use((err, req, res, next) => {
  const code = err.code >= 400 ? err.code : String(err.code).startsWith("SQLITE_CONSTRAINT") ? 409 : err.status || 500;
  if (code === 500) console.error(err);
  res.status(code).json({ error: err instanceof Bad ? err.message : code === 409 ? "That record already exists." : "Request failed." });
});
app.listen(3000, process.env.HOST || "0.0.0.0", () => {
  console.log("ENERWISE API on http://127.0.0.1:3000");
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || [])
    if (n.family === "IPv4" && !n.internal) console.log("LAN / mobile: http://" + n.address + ":3000");
});
