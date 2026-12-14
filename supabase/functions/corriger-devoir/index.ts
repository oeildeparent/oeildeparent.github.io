// =====================================================================
// Œil de Parent by ProCampus : correction d'un devoir photographié
// Fonction Supabase (Edge Function) nommée « corriger-devoir ».
//
// - garde la clé OpenRouter cachée (secret OPENROUTER_API_KEY) ;
// - n'accepte que les téléphones qui ont un code d'activation valide pour la classe ;
// - refuse les téléphones suspendus (table revoked) ;
// - limite le nombre de corrections par téléphone et par jour (table ai_usage) ;
// - ne garde AUCUNE photo : elles sont analysées puis oubliées.
//
// Secrets à créer dans Supabase (Edge Functions > Secrets) :
//   OPENROUTER_API_KEY    (obligatoire) votre clé OpenRouter
//   OPENROUTER_MODEL      (facultatif)  modèle de vision, par défaut google/gemini-2.5-flash
//   CORRECTIONS_PAR_JOUR  (facultatif)  par défaut 5
// À déployer avec « Verify JWT » désactivé (l'application envoie la clé publique).
// =====================================================================

const PUBKEY = { kty: "EC", crv: "P-256", x: "PLNHh4MCkHg-kagvLRSNt6T0hXioBn3ez4Y9-FAiqV8", y: "rkeMEUPICiNfRxKS6MoxdjU5M8RxQx3S46BsqRRmrmc" };
const LEVEL_OF = { PCPS: "ps", PCMS: "ms", PCGS: "gs", PCCP1: "cp1", PCCP2: "cp2", PCCE1: "ce1", PCCE2: "ce2", PCCM1: "cm1" };
const LEVEL_NAME = { ps: "petite section", ms: "moyenne section", gs: "grande section", cp1: "CP1", cp2: "CP2", ce1: "CE1", ce2: "CE2", cm1: "CM1", cm2: "CM2" };
const levelOfProduct = (p) => LEVEL_OF[p] || "cm2";

const env = (k) => (Deno.env.get(k) || "").trim();
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });

function b64uDecode(s) {
  s = String(s).trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
async function verifyLicence(device, code, product) {
  try {
    const key = await crypto.subtle.importKey("jwk", PUBKEY, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const sig = b64uDecode(code);
    if (sig.length !== 64) return false;
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, sig, new TextEncoder().encode(product + "|" + device));
  } catch (_) { return false; }
}

/* ---------- Base de données (clé secrète du projet, fournie automatiquement par Supabase) ---------- */
function dbKey() {
  const k = env("SUPABASE_SERVICE_ROLE_KEY");
  if (k) return k;
  try { const o = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}"); return o.default || Object.values(o)[0] || ""; } catch (_) { return ""; }
}
function db(path, opts = {}) {
  const key = dbKey(), url = env("SUPABASE_URL");
  if (!key || !url) return Promise.resolve(null);
  const h = { apikey: key, "Content-Type": "application/json", ...(opts.headers || {}) };
  if (key.startsWith("eyJ")) h.Authorization = "Bearer " + key;
  return fetch(url + "/rest/v1/" + path, { ...opts, headers: h }).then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null);
}

/* ---------- Nettoyage de la réponse de l'IA ---------- */
const str = (v, max = 600) => (v === null || v === undefined ? "" : String(v)).replace(/\s+/g, " ").trim().slice(0, max);
const arr = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
function parseJSON(t) {
  t = String(t || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(t); } catch (_) {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (_) {} }
  return null;
}
function clean(o, allowed) {
  const lessons = (v) => arr(v, 4).map((x) => str(x, 120)).filter((x) => allowed.has(x));
  const ex = arr(o.exercices, 30).map((e) => ({
    enonce: str(e.enonce, 400), reponse_eleve: str(e.reponse_eleve, 300), correct: e.correct === true || e.correct === "true",
    correction: str(e.correction, 300), explication: str(e.explication, 500),
  })).filter((e) => e.enonce || e.reponse_eleve);
  const lac = arr(o.lacunes, 8).map((l) => ({
    notion: str(l.notion, 120), explication: str(l.explication, 500), gravite: l.gravite === "forte" ? "forte" : "moyenne", lecons: lessons(l.lecons),
  })).filter((l) => l.notion);
  const ent = arr(o.entrainement, 10).map((q) => {
    if (q.type === "qcm") {
      const choix = arr(q.choix, 5).map((c) => str(c, 160)).filter(Boolean);
      const bonne = Number.isInteger(q.bonne) ? q.bonne : parseInt(q.bonne, 10);
      if (choix.length < 2 || !(bonne >= 0 && bonne < choix.length)) return null;
      return { type: "qcm", question: str(q.question, 400), choix, bonne, explication: str(q.explication, 400) };
    }
    const rep = str(q.reponse, 160);
    if (!rep) return null;
    return { type: "court", question: str(q.question, 400), reponse: rep, acceptees: arr(q.acceptees, 6).map((x) => str(x, 160)).filter(Boolean), explication: str(q.explication, 400) };
  }).filter((q) => q && q.question);
  const bonnes = ex.filter((e) => e.correct).length;
  return {
    lisible: o.lisible !== false, message: str(o.message, 300), matiere: str(o.matiere, 60), resume: str(o.resume, 600),
    bonnes, total: ex.length, exercices: ex, lacunes: lac, entrainement: ent,
    conseils: arr(o.conseils, 5).map((c) => str(c, 300)).filter(Boolean),
  };
}

function prompt(level, matiere, lessonLines) {
  const niv = LEVEL_NAME[level] || level;
  return `Tu es un maître d'école primaire expérimenté au Burkina Faso (programme officiel, classe de ${niv}). Un parent a photographié un devoir que son enfant a fait sur son cahier${matiere ? ` (matière indiquée par le parent : ${matiere})` : ""}.

Ta mission :
1. Lire attentivement chaque exercice et la réponse écrite par l'enfant (écriture d'enfant, parfois difficile).
2. Corriger chaque réponse avec bienveillance : dire si elle est juste, donner la bonne réponse et une explication courte et simple, que le parent peut répéter à l'enfant.
3. Repérer les lacunes : les notions précises que l'enfant ne maîtrise pas (par exemple « retenue dans la soustraction », « accord du verbe avec le sujet »), pas seulement « il s'est trompé ».
4. Pour chaque lacune, choisir dans la LISTE DES LEÇONS ci-dessous 1 à 3 leçons à relire. Tu dois recopier exactement le code (avant le premier « | »). N'invente jamais de code. Si aucune leçon ne convient, laisse la liste vide.
5. Proposer 6 exercices d'entraînement NOUVEAUX sur ces lacunes, du niveau ${niv}, faisables sur un téléphone : des QCM (3 ou 4 choix, une seule bonne réponse) ou des réponses courtes (un nombre, un mot ou quelques mots, avec les variantes acceptées).
6. Donner 2 ou 3 conseils concrets au parent.

Règles :
- Écris en français simple, adapté au Burkina Faso (francs CFA, prénoms et lieux du pays si besoin).
- Si un mot est illisible, dis-le dans la correction au lieu de deviner.
- Si la photo ne montre pas un devoir ou est trop floue pour être lue, mets "lisible": false et explique dans "message" comment reprendre la photo.
- Ne parle jamais de l'apparence de l'enfant et ne demande aucune information personnelle.
- Réponds UNIQUEMENT avec un objet JSON, sans texte autour, de cette forme :
{"lisible":true,"message":"","matiere":"...","resume":"2 phrases pour le parent","exercices":[{"enonce":"...","reponse_eleve":"...","correct":true,"correction":"...","explication":"..."}],"lacunes":[{"notion":"...","explication":"...","gravite":"forte ou moyenne","lecons":["code"]}],"entrainement":[{"type":"qcm","question":"...","choix":["...","...","..."],"bonne":0,"explication":"..."},{"type":"court","question":"...","reponse":"...","acceptees":["..."],"explication":"..."}],"conseils":["..."]}

LISTE DES LEÇONS (code | matière | titre) :
${lessonLines || "(aucune)"}`;
}

async function handler(req) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return reply(405, { ok: false, erreur: "Méthode non permise." });
  const orKey = env("OPENROUTER_API_KEY");
  if (!orKey) return reply(503, { ok: false, erreur: "La correction par photo n'est pas encore configurée par Pro Campus." });

  let body;
  try { body = await req.json(); } catch (_) { return reply(400, { ok: false, erreur: "Demande illisible." }); }
  const device = str(body.device, 40), level = str(body.level, 6), matiere = str(body.matiere, 60);
  const lic = body.lic && typeof body.lic === "object" ? body.lic : {};
  const images = arr(body.images, 4).filter((x) => typeof x === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(x) && x.length < 3_000_000);
  if (!/^PC-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(device) || !LEVEL_NAME[level]) return reply(400, { ok: false, erreur: "Demande incomplète." });
  if (!images.length) return reply(400, { ok: false, erreur: "Aucune photo reçue." });

  // 1) Licence valide pour la classe de l'enfant
  let okLic = false;
  for (const [p, code] of Object.entries(lic).slice(0, 12)) {
    if (levelOfProduct(p) === level && await verifyLicence(device, code, p)) { okLic = true; break; }
  }
  if (!okLic) return reply(401, { ok: false, erreur: "Ce téléphone n'a pas de code d'activation valide pour cette classe." });

  // 2) Téléphone suspendu ?
  const rev = await db("revoked?select=product&device=eq." + encodeURIComponent(device));
  if (Array.isArray(rev) && rev.length) return reply(403, { ok: false, erreur: "L'accès de ce téléphone est suspendu. Contactez Pro Campus sur WhatsApp : 57 81 43 53 ou 70 81 50 30." });

  // 3) Limite du jour
  const max = Math.max(1, parseInt(env("CORRECTIONS_PAR_JOUR") || "5", 10) || 5);
  const used = await db("ai_usage?select=n&device=eq." + encodeURIComponent(device) + "&day=eq." + new Date().toISOString().slice(0, 10));
  const n = Array.isArray(used) && used[0] ? used[0].n : 0;
  if (n >= max) return reply(429, { ok: false, erreur: `Vous avez déjà fait ${max} corrections aujourd'hui. Revenez demain.`, restant: 0 });

  // 4) Liste des leçons de la classe
  const allowed = new Set();
  const lines = arr(body.lessons, 700).map((l) => {
    const code = str(l && l.s, 40) + ":" + str(l && l.id, 70);
    if (!/^[a-z0-9-]+:[A-Za-z0-9_-]+$/.test(code)) return "";
    allowed.add(code);
    return code + " | " + str(l.m, 40) + " | " + str(l.t, 120);
  }).filter(Boolean).join("\n");

  // 5) Appel au modèle de vision
  const model = env("OPENROUTER_MODEL") || "google/gemini-2.5-flash";
  const models = [...new Set([model, "google/gemini-2.5-flash", "openai/gpt-4o-mini"])];
  let out = null, lastErr = "";
  for (let tour = 0; tour < 2 && !out; tour++) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + orKey, "Content-Type": "application/json", "HTTP-Referer": "https://igbcenter-boop.github.io/oeil-de-parent/", "X-Title": "Oeil de Parent by ProCampus" },
        body: JSON.stringify({
          models, temperature: 0.2, max_tokens: 6000, response_format: { type: "json_object" },
          messages: [{ role: "user", content: [{ type: "text", text: prompt(level, matiere, lines) }, ...images.map((u) => ({ type: "image_url", image_url: { url: u } }))] }],
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) { lastErr = (j && j.error && j.error.message) || ("HTTP " + r.status); continue; }
      const o = parseJSON(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content);
      if (o) out = clean(o, allowed); else lastErr = "réponse non lisible";
    } catch (e) { lastErr = String(e && e.message || e); }
  }
  if (!out) { console.log("corriger-devoir: échec IA", lastErr); return reply(502, { ok: false, erreur: "La correction n'a pas pu être faite pour le moment. Réessayez dans quelques minutes." }); }

  // 6) Compte la correction (seulement si elle a réussi et que la photo était lisible)
  let restant = max - n;
  if (out.lisible) {
    const t = await db("rpc/ai_take", { method: "POST", body: JSON.stringify({ p_device: device }) });
    restant = typeof t === "number" ? Math.max(0, max - t) : max - n - 1;
  }
  return reply(200, { ok: true, restant, resultat: out });
}

Deno.serve(handler);
