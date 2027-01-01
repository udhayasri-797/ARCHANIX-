# ENERWISE – Smart Campus Electricity Consumption Monitoring System

## Run
```bash
npm install
npm start
```
Open **http://127.0.0.1:3000** — the Express server serves both the dashboard and the SQLite API.

You can also open `enerwise/index.html` with a static server (e.g. VS Code Live Server on port 5500) while `npm start` runs; CORS is configured for local development ports.

Opening **http://127.0.0.1:3000** shows the administrator login page first; after signing in (or if a valid session is already active), it opens the dashboard. The first sign-in on a new database is a setup screen that creates the administrator account (any email, password of at least 8 characters). Signing in copies browser data into SQLite and keeps changes synced across sessions; signing out invalidates the session and returns to the login page. An expired session also returns to the login page.

## Theme & navigation
- Indian college campus electricity-grid console: warm rising-sun emblem, dusk campus skyline with academic blocks, domes, a university clock tower, library, hostel water tank and entrance arch, lotus-inspired wave bands, transmission pylons and animated energy pulses (`images/campus-grid.svg`), plus a `Campus Grid · India` badge.
- Electrifying admin gate (`login.html`, `images/electric-gate.svg`): high-voltage arcs, plasma core, live-grid beacon, a password-responsive charge gauge and a breaker-engage Login button.
- Watt-hour meter cards: segmented scale and load bar/glow whose fill and color (emerald → amber → vermilion) respond to actual consumption and relative building usage; campus status tiles show red/amber/green load beacons.
- Substation busbar panel accents and rising-sun chart gradients in the warm saffron/amber palette.
- Hidden side navigation bar (opens with the outline toggle button, closes on link/outside click) with electricity-themed outline line icons instead of emoji; the sticky header keeps the toggle, ENERWISE name, sync status and admin controls visible on every view.
- Chart.js is bundled locally (`js/chart.umd.min.js`) so the dashboard never stalls waiting on a CDN.

## Mobile app (PWA)
- Installable home-screen app with `manifest.webmanifest`, rising-sun icons (`images/icon-192.png`, `images/icon-512.png`, `images/icon.svg`), standalone full-screen display, theme color, and safe-area/touch-friendly mobile layout.
- `sw.js` caches the app shell for offline use and never caches `/api/` or authentication responses.
- On a phone on the same Wi-Fi, run `npm start` and open the printed LAN URL (e.g. `http://192.168.x.x:3000`; `HOST` overrides the bind address). Use your browser's **Install app** / **Add to Home Screen**.
- Chrome/Android requires HTTPS or `localhost` for service-worker installation; on a plain-HTTP LAN address the app still runs as a mobile web app, and HTTPS (e.g. a local TLS proxy/tunnel) enables full PWA install/offline caching.

## Features
- Dashboard: total / today / month consumption, 14-day trend, campus status tiles, 30-day building statistics, recent readings.
- Add reading (consumption = current − previous), buildings management, daily/weekly/monthly/building charts, searchable history with delete, wastage insights and unusual-reading alerts.
- Room switch-off check: log lights/fans left on, hours, assigned person, status (Pending/Fixed), with wasted kWh and cost estimates.
- Reports: building-wise and monthly summaries with CSV export.
- Settings: alert thresholds, light/fan wattage, tariff, animations, demonstration data controls.

## Notes
- Sample readings and switch-off entries are **demonstration data** (marked "Demo" / "DEMO DATA"). No physical meters are connected.
- Browser LocalStorage is the screen cache; after sign-in, records are stored in `database/enerwise.db` (SQLite) and synced via `enerwise/js/api.js`.
- "Relatively high" means over the threshold set in Settings (default 15%) above the building average for the last 30 days.
- Rules: one reading per building per date; no future dates.
- To extend: edit `SAMPLE` in `js/script.js` for buildings; add a section in HTML, a nav link, and a branch in `render()`.
- `images/` is reserved for logos or screenshots.
