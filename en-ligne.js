/* =====================================================================
   Œil de Parent : liaison avec l'espace d'administration (Supabase)
   - signale chaque activation (code du téléphone + produit, rien sur l'enfant)
   - applique les suspensions décidées par Pro Campus
   - affiche les annonces de Pro Campus aux parents
   Tout est facultatif : sans internet, l'application fonctionne comme avant.
   Ne pas retirer la ligne <script src="en-ligne.js"> de index.html.
   ===================================================================== */
(function () {
  "use strict";
  var SB = { url: "https://nrssemwtkaaxpuwsdqyd.supabase.co", key: "sb_publishable_7AqCdCnV4kGkvgthkD0__Q_KSTgklE9" };
  var APP = "primaire";
  var H = { apikey: SB.key, "Content-Type": "application/json" };
  var busy = false;
  function st() { try { return S; } catch (e) { return null; } }
  function ls(k, d) { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } }
  function timeout(ms) { var c = window.AbortController ? new AbortController() : null; if (c) setTimeout(function () { c.abort(); }, ms); return c ? c.signal : undefined; }
  function get(path) { return fetch(SB.url + "/rest/v1/" + path, { headers: H, signal: timeout(12000) }).then(function (r) { return r.ok ? r.json() : []; }); }
  function lvOf(p) { try { return levelOfProduct(p); } catch (e) { return p; } }

  /* 1) Activations : envoyées une seule fois par produit */
  function report() {
    var s = st(); if (!s || !s.device || !s.licences) return Promise.resolve();
    var done = ls("odp_reported", {}); var todo = Object.keys(s.licences).filter(function (p) { return !done[p]; });
    return todo.reduce(function (pr, p) {
      return pr.then(function () {
        return fetch(SB.url + "/rest/v1/activations", { method: "POST", signal: timeout(12000), headers: Object.assign({ Prefer: "return=minimal" }, H),
          body: JSON.stringify({ device: s.device, product: p, app: APP, version: String(window.APP_VERSION || "").slice(0, 32) }) })
          .then(function (r) { if (r.ok) { done[p] = Date.now(); localStorage.setItem("odp_reported", JSON.stringify(done)); } });
      });
    }, Promise.resolve());
  }

  /* 2) Suspensions : un code suspendu par Pro Campus est retiré de ce téléphone */
  function revoked() {
    var s = st(); if (!s || !s.device || !s.licences || !Object.keys(s.licences).length) return Promise.resolve();
    return get("revoked?select=product&device=eq." + encodeURIComponent(s.device)).then(function (rows) {
      if (!rows || !rows.length) return;
      var all = rows.some(function (r) { return r.product === "*"; }), lv = {};
      rows.forEach(function (r) { lv[lvOf(r.product)] = 1; });
      var removed = 0;
      Object.keys(s.licences).forEach(function (p) {
        if (all || lv[lvOf(p)]) { delete s.licences[p]; try { delete LIC[p]; } catch (e) {} removed++; }
      });
      if (!removed) return;
      try { save(); } catch (e) {}
      banner("Votre accès a été suspendu par Pro Campus. Pour le rétablir, contactez Pro Campus sur WhatsApp : 57 81 43 53 ou 70 81 50 30.", "warn", function () { location.hash = "#/"; location.reload(); });
    });
  }

  /* 3) Annonces : la plus récente non encore lue */
  function announce() {
    var s = st(); var seen = ls("odp_seen_ann", []);
    var levels = {}; try { (s && s.kids || []).forEach(function (k) { if (k && k.level) levels[k.level] = 1; }); } catch (e) {}
    return get("announcements?select=id,message,app,level,created_at&order=created_at.desc&limit=10").then(function (rows) {
      var a = (rows || []).filter(function (r) {
        return seen.indexOf(r.id) < 0 && (!r.app || r.app === APP) && (!r.level || levels[r.level]);
      })[0];
      if (!a) return;
      banner(a.message, "info", function () { seen.push(a.id); localStorage.setItem("odp_seen_ann", JSON.stringify(seen.slice(-200))); });
    });
  }

  function banner(text, kind, onOk) {
    if (document.getElementById("odp-banner")) return;
    var css = document.getElementById("odp-banner-css");
    if (!css) {
      css = document.createElement("style"); css.id = "odp-banner-css";
      css.textContent = "#odp-banner{position:fixed;left:12px;right:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:9999;max-width:520px;margin:0 auto;background:#fff;border-radius:20px;padding:16px 16px 14px;box-shadow:0 20px 44px -16px rgba(20,24,70,.55);border:1.5px solid #E3E6F3;font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#1B1E3C;animation:odpIn .45s cubic-bezier(.34,1.56,.64,1) both}" +
        "#odp-banner.warn{border-color:#F3C9C1;background:#FFF6F4}#odp-banner .h{display:flex;align-items:center;gap:10px;font-weight:800;margin-bottom:6px}#odp-banner .h i{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;background:linear-gradient(135deg,#4656E0,#1E2A8A);color:#fff;font-style:normal}" +
        "#odp-banner.warn .h i{background:linear-gradient(180deg,#E85A45,#C9402E)}#odp-banner p{margin:0;white-space:pre-line}#odp-banner button{margin-top:12px;width:100%;min-height:44px;border:0;border-radius:14px;font-weight:700;font-size:15px;color:#fff;background:linear-gradient(135deg,#4656E0,#1E2A8A);cursor:pointer}" +
        "@keyframes odpIn{from{opacity:0;transform:translateY(30px)}to{opacity:1;transform:none}}";
      document.head.appendChild(css);
    }
    var b = document.createElement("div"); b.id = "odp-banner"; b.className = kind || "info"; b.setAttribute("role", "alertdialog");
    b.innerHTML = '<div class="h"><i>' + (kind === "warn" ? "!" : "i") + "</i>" + (kind === "warn" ? "Accès suspendu" : "Message de Pro Campus") + '</div><p></p><button type="button">J\'ai compris</button>';
    b.querySelector("p").textContent = text;
    b.querySelector("button").onclick = function () { b.remove(); if (onOk) onOk(); };
    document.body.appendChild(b);
  }

  function run() {
    if (busy || navigator.onLine === false) return; busy = true;
    report().catch(function () {}).then(function () { return revoked().catch(function () {}); }).then(function () { return announce().catch(function () {}); })
      .then(function () { busy = false; });
  }
  window.addEventListener("load", function () { setTimeout(run, 2500); });
  window.addEventListener("online", run);
  setInterval(run, 15 * 60 * 1000);
  /* une activation vient d'avoir lieu ? on la signale rapidement */
  setInterval(function () { if (navigator.onLine !== false) report().catch(function () {}); }, 20000);
})();
