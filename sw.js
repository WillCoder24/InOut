// Menyimpan berkas aplikasi supaya InOut bisa dibuka tanpa internet.
// Data keuangan disimpan terpisah oleh Firestore di penyimpanan HP.
const V = "inout-v1";
const SHELL = ["./", "index.html", "style.css", "app.js", "extras.js", "settings.js", "firebase-config.js", "manifest.webmanifest", "icon.svg", "icon-192.png", "icon-512.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(V).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  const mine = url.origin === location.origin, lib = url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/");
  if (!mine && !lib) return; // API Firestore/Auth dan font tidak disentuh
  e.respondWith(caches.open(V).then(async (c) => {
    const hit = await c.match(req, { ignoreSearch: true });
    const net = fetch(req).then((r) => { if (r && (r.ok || r.type === "opaque")) c.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || (req.mode === "navigate" ? c.match("index.html") : Response.error());
  }));
});
