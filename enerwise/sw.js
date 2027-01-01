/* ENERWISE — offline app shell cache (never caches API or auth responses) */
const CACHE = "enerwise-shell-v2";
const SHELL = [
  "/", "/index.html", "/login.html", "/manifest.webmanifest",
  "/css/style.css", "/css/login.css",
  "/js/pwa.js", "/js/script.js", "/js/switchoff.js", "/js/api.js", "/js/login.js", "/js/chart.umd.min.js",
  "/images/campus-grid.svg", "/images/electric-gate.svg", "/images/icon.svg",
  "/images/icon-192.png", "/images/icon-512.png"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.url.includes("/api/")) return; // live auth and database data
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then(res => {
      const copy = res.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req).then(r => r || caches.match("/login.html"))));
    return;
  }
  e.respondWith(caches.match(req).then(cached => {
    const update = fetch(req).then(res => {
      if (res.ok) caches.open(CACHE).then(c => c.put(req, res.clone()));
      return res;
    }).catch(() => cached);
    return cached || update;
  }));
});
