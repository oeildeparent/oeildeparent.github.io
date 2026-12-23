// Service hors connexion d'Œil de Parent by ProCampus
const CACHE = "oeil-parent-202612231353";
const SHELL = ["./", "./index.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png", "./apple-touch-icon.png", "./favicon-48.png", "./en-ligne.js", "./matieres/catalogue.js", "./matieres/sciences.js", "./matieres/histoire.js", "./matieres/geographie.js", "./matieres/ecm.js", "./matieres/tic.js", "./matieres/grammaire.js", "./matieres/conjugaison.js", "./matieres/orthographe.js", "./matieres/vocabulaire.js", "./matieres/expression.js", "./matieres/arithmetique.js", "./matieres/geometrie.js", "./matieres/metrique.js"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  // Page : réseau d'abord (pour recevoir les mises à jour), sinon la copie gardée
  if (e.request.mode === "navigate") {
    const isApp = !/\/admin\.html$/.test(url.pathname);
    e.respondWith(fetch(e.request).then((r) => { if (isApp && r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put("./index.html", c)); } return r; }).catch(() => isApp ? caches.match("./index.html") : caches.match(e.request)));
    return;
  }
  // Fichiers de l'application : réseau d'abord (toujours la dernière version), sinon la copie gardée (hors connexion)
  if (url.origin === location.origin) {
    e.respondWith(fetch(e.request, { cache: "no-cache" }).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: url.pathname.includes("/matieres/") })));
    return;
  }
  // Polices : copie gardée d'abord
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok && url.hostname.includes("fonts.g")) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  })));
});
