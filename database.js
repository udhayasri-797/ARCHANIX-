const Database = require("better-sqlite3");
const path = require("path"), fs = require("fs");
const dir = path.join(__dirname, "database");
fs.mkdirSync(dir, { recursive: true });
const db = new Database(process.env.DB_FILE || path.join(dir, "enerwise.db"));
db.exec(`
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS buildings (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, info TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS electricity_readings (id TEXT PRIMARY KEY, building_id INTEGER NOT NULL REFERENCES buildings ON DELETE CASCADE,
  date TEXT NOT NULL, prev REAL NOT NULL CHECK(prev >= 0), curr REAL NOT NULL CHECK(curr >= prev),
  units REAL GENERATED ALWAYS AS (ROUND(curr - prev, 2)) STORED, created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(building_id, date));
CREATE TABLE IF NOT EXISTS room_checks (id TEXT PRIMARY KEY, building_id INTEGER NOT NULL REFERENCES buildings ON DELETE CASCADE,
  room TEXT NOT NULL, date TEXT NOT NULL, lights INTEGER NOT NULL CHECK(lights >= 0), fans INTEGER NOT NULL CHECK(fans >= 0),
  hours REAL NOT NULL CHECK(hours > 0 AND hours <= 24), person TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('Pending','Fixed')), created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS energy_settings (id INTEGER PRIMARY KEY CHECK(id = 1), light REAL NOT NULL DEFAULT 20 CHECK(light > 0),
  fan REAL NOT NULL DEFAULT 75 CHECK(fan > 0), tariff REAL NOT NULL DEFAULT 8 CHECK(tariff > 0), updated_at TEXT);
INSERT OR IGNORE INTO energy_settings (id) VALUES (1);
`);
// Add CO2 emission factor to existing databases without touching saved settings.
if (!db.prepare("PRAGMA table_info(energy_settings)").all().some(c => c.name === "co2"))
  db.exec("ALTER TABLE energy_settings ADD COLUMN co2 REAL NOT NULL DEFAULT 0.71 CHECK(co2 >= 0);");
module.exports = db;
