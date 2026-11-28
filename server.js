// Djatigui — serveur de réservation pour le Mali
// Zéro dépendance : Node.js 22.13+ (node:http, node:sqlite, fetch, crypto).
// Paiement : CinetPay (Orange Money Mali, Moov Money Mali, carte bancaire).
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

// ---------- Configuration ----------
loadEnv(path.join(__dirname, ".env"));
const CFG = {
  port: +(process.env.PORT || 3000),
  baseUrl: (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, ""),
  dbPath: process.env.DB_PATH || path.join(__dirname, "data", "djatigui.db"),
  adminToken: process.env.ADMIN_TOKEN || "",
  mode: (process.env.CINETPAY_MODE || "mock").toLowerCase(), // mock | live
  cpApiKey: process.env.CINETPAY_API_KEY || "",
  cpSiteId: process.env.CINETPAY_SITE_ID || "",
  cpSecret: process.env.CINETPAY_SECRET_KEY || (process.env.CINETPAY_MODE === "live" ? "" : "mock-secret"),
  holdMin: +(process.env.HOLD_MINUTES || 20),
  feeRate: 0.03,
};
if (!CFG.adminToken || CFG.adminToken.length < 12) {
  console.error("ADMIN_TOKEN manquant ou trop court (12 caractères minimum). Voir .env.example.");
  process.exit(1);
}
if (CFG.mode === "live" && (!CFG.cpApiKey || !CFG.cpSiteId || !CFG.cpSecret)) {
  console.error("Mode live : CINETPAY_API_KEY, CINETPAY_SITE_ID et CINETPAY_SECRET_KEY sont obligatoires.");
  process.exit(1);
}
const CP = "https://api-checkout.cinetpay.com/v2";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// ---------- Base de données ----------
fs.mkdirSync(path.dirname(CFG.dbPath), { recursive: true });
const db = new DatabaseSync(CFG.dbPath);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS hosts (
  key_hash TEXT PRIMARY KEY, name TEXT, phone TEXT, type TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, area TEXT, type TEXT, price INTEGER NOT NULL,
  amenities TEXT DEFAULT '[]', descr TEXT, hue INTEGER DEFAULT 0, cover TEXT DEFAULT '',
  host_key TEXT, status TEXT NOT NULL DEFAULT 'attente', note TEXT DEFAULT '',
  created_at TEXT, published_at TEXT);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, listing_id TEXT NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL, src TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bookings (
  code TEXT PRIMARY KEY, listing_id TEXT NOT NULL REFERENCES listings(id), guest_key TEXT,
  guest_name TEXT, guest_phone TEXT, guest_email TEXT, d_in TEXT NOT NULL, d_out TEXT NOT NULL,
  nights INTEGER NOT NULL, subtotal INTEGER NOT NULL, fee INTEGER NOT NULL, total INTEGER NOT NULL,
  pay TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT, pay_ref TEXT,
  pay_method TEXT, refund TEXT DEFAULT '');
-- Une nuit d'un logement ne peut être prise qu'une fois : la clé primaire empêche toute double réservation.
CREATE TABLE IF NOT EXISTS nights (
  listing_id TEXT NOT NULL, night TEXT NOT NULL, kind TEXT NOT NULL, booking_code TEXT,
  PRIMARY KEY (listing_id, night));
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status, created_at);
CREATE INDEX IF NOT EXISTS idx_bookings_guest ON bookings(guest_key);
CREATE INDEX IF NOT EXISTS idx_listings_host ON listings(host_key);
CREATE TABLE IF NOT EXISTS mock_payments (code TEXT PRIMARY KEY, status TEXT);
`);
seedIfEmpty();

function seedIfEmpty() {
  if (db.prepare("SELECT COUNT(*) n FROM listings").get().n) return;
  const f = path.join(__dirname, "seed.json");
  if (!fs.existsSync(f)) return;
  const ins = db.prepare(`INSERT INTO listings (id,name,city,area,type,price,amenities,descr,hue,status,created_at,published_at)
    VALUES (?,?,?,?,?,?,?,?,?,'en ligne',?,?)`);
  const now = new Date().toISOString();
  for (const x of JSON.parse(fs.readFileSync(f, "utf8")))
    ins.run("ex" + String(x.id).padStart(2, "0"), x.n, x.c, x.q, x.t, x.p, JSON.stringify(x.a), x.d, x.h, now, now);
  console.log("Annonces d'exemple chargées.");
}

const tx = (fn) => {
  db.exec("BEGIN IMMEDIATE");
  try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
};

// ---------- Outils ----------
const CITIES = ["Bamako", "Ségou", "Mopti", "Sikasso", "Kayes", "Tombouctou", "Djenné", "Koutiala", "Kita"];
const TYPES = ["Hôtel", "Auberge", "Maison d'hôtes", "Appartement", "Campement"];
const AMEN = ["clim", "ge", "solaire", "wifi", "park", "pisc", "dej"];
const HOST_TYPES = ["Particulier", "Hôtel / auberge", "Agence immobilière"];
const PAYS = ["om", "moov", "carte", "place"];
const DAY = 864e5;
const isoDay = (d) => d.toISOString().slice(0, 10);
const today = () => isoDay(new Date()); // le Mali est à UTC+0
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && isoDay(new Date(s + "T00:00:00Z")) === s;
const nightsList = (a, b) => { const o = []; for (let t = Date.parse(a + "T00:00:00Z"); t < Date.parse(b + "T00:00:00Z"); t += DAY) o.push(isoDay(new Date(t))); return o; };
const addDays = (s, n) => isoDay(new Date(Date.parse(s + "T00:00:00Z") + n * DAY));
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
const str = (v, max) => String(v ?? "").trim().slice(0, max);
const digits = (s) => String(s || "").replace(/\D/g, "");
const malianPhone = (s) => { let d = digits(s); if (d.startsWith("00223")) d = d.slice(5); else if (d.startsWith("223") && d.length === 11) d = d.slice(3); return d.length === 8 ? d : null; };
const newCode = () => { const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let c = ""; for (const b of crypto.randomBytes(6)) c += A[b % A.length]; return "DJ-" + c; };
const newId = () => "l" + crypto.randomBytes(8).toString("hex");
const okJpeg = (v, max) => typeof v === "string" && v.length < max && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v);
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const price = (p, n) => { const subtotal = p * n; const fee = Math.round((subtotal * CFG.feeRate) / 50) * 50; return { subtotal, fee, total: subtotal + fee }; };

class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const fail = (status, msg, extra) => { throw new HttpError(status, msg, extra); };

function guestKey(req, required = true) {
  const k = req.headers["x-djatigui-key"];
  if (typeof k === "string" && /^[A-Za-z0-9-]{20,80}$/.test(k)) return sha(k);
  if (required) fail(401, "Clé d'appareil manquante.");
  return null;
}
function requireAdmin(req) {
  const h = String(req.headers.authorization || "");
  if (!h.startsWith("Bearer ") || !safeEq(sha(h.slice(7)), sha(CFG.adminToken))) fail(401, "Accès administrateur refusé.");
}

// Limite simple : 120 écritures par minute et par adresse IP.
const hits = new Map();
function rateLimit(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
  const now = Date.now(), w = hits.get(ip) || { t: now, n: 0 };
  if (now - w.t > 60000) { w.t = now; w.n = 0; }
  if (++w.n > 120) fail(429, "Trop de requêtes, réessaie dans une minute.");
  hits.set(ip, w);
}
setInterval(() => { const now = Date.now(); for (const [k, w] of hits) if (now - w.t > 120000) hits.delete(k); }, 60000).unref();

// ---------- Représentations ----------
const listingOut = (r) => ({
  id: r.id, n: r.name, c: r.city, q: r.area, t: r.type, p: r.price, a: JSON.parse(r.amenities || "[]"),
  d: r.descr, h: r.hue, cover: r.cover || "", host: r.host_key ? 1 : 0,
});
const bookingOut = (b, name) => ({
  code: b.code, id: b.listing_id, listing: name, in: b.d_in, out: b.d_out, nights: b.nights,
  subtotal: b.subtotal, fee: b.fee, tot: b.total, pay: b.pay, status: b.status, at: b.created_at, paid_at: b.paid_at, refund: b.refund,
});

function releaseNights(code) { db.prepare("DELETE FROM nights WHERE booking_code = ? AND kind = 'booking'").run(code); }

// ---------- CinetPay ----------
async function cpInit(b, l) {
  const notify_url = CFG.baseUrl + "/api/payments/notify";
  const return_url = CFG.baseUrl + "/api/payments/return?code=" + encodeURIComponent(b.code);
  if (CFG.mode === "mock") return CFG.baseUrl + "/mock-pay?code=" + encodeURIComponent(b.code);
  const [first, ...rest] = (b.guest_name || "Client").split(/\s+/);
  const body = {
    apikey: CFG.cpApiKey, site_id: CFG.cpSiteId, transaction_id: b.code, amount: b.total, currency: "XOF",
    description: "Reservation " + b.code + " " + l.name.replace(/[#/$_&]/g, " ").slice(0, 60),
    notify_url, return_url, channels: b.pay === "carte" ? "CREDIT_CARD" : "MOBILE_MONEY", lang: "fr", metadata: b.code,
    customer_id: b.code, customer_name: first, customer_surname: rest.join(" ") || first,
    customer_phone_number: "+223" + b.guest_phone, customer_email: b.guest_email || "",
    customer_address: l.city, customer_city: l.city, customer_country: "ML", customer_state: "ML", customer_zip_code: "00000",
  };
  if (b.pay !== "carte") body.lock_phone_number = false;
  const r = await fetch(CP + "/payment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const j = await r.json().catch(() => ({}));
  if (String(j.code) !== "201" || !j.data || !/^https:\/\//.test(j.data.payment_url || "")) {
    console.error("CinetPay init refusé", b.code, j.code, j.message, j.description);
    throw new Error("cinetpay_init");
  }
  return j.data.payment_url;
}

// Renvoie { status: 'ACCEPTED' | 'REFUSED' | 'PENDING', amount, currency, method, ref }
async function cpCheck(code) {
  if (CFG.mode === "mock") {
    const m = db.prepare("SELECT status FROM mock_payments WHERE code = ?").get(code);
    const b = db.prepare("SELECT total, pay FROM bookings WHERE code = ?").get(code);
    return { status: m ? m.status : "PENDING", amount: b ? b.total : 0, currency: "XOF", method: b ? (b.pay === "om" ? "OMML" : b.pay === "moov" ? "MOOVML" : "CARD") : "", ref: "MOCK-" + code };
  }
  const r = await fetch(CP + "/payment/check", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apikey: CFG.cpApiKey, site_id: CFG.cpSiteId, transaction_id: code }), signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  const d = j.data || {};
  const s = String(d.status || "").toUpperCase();
  const status = s === "ACCEPTED" ? "ACCEPTED" : ["REFUSED", "CANCELED", "CANCELLED", "FAILED"].includes(s) ? "REFUSED" : "PENDING";
  return { status, amount: Number(d.amount), currency: String(d.currency || ""), method: String(d.payment_method || ""), ref: String(d.operator_id || "") };
}

// Vérifie le jeton HMAC (en-tête x-token) envoyé par CinetPay avec la notification.
const HMAC_FIELDS = ["cpm_site_id", "cpm_trans_id", "cpm_trans_date", "cpm_amount", "cpm_currency", "signature", "payment_method", "cel_phone_num", "cpm_phone_prefixe", "cpm_language", "cpm_version", "cpm_payment_config", "cpm_page_action", "cpm_custom", "cpm_designation", "cpm_error_message"];
const hmacFor = (body) => crypto.createHmac("sha256", CFG.cpSecret).update(HMAC_FIELDS.map((k) => body[k] ?? "").join("")).digest("hex");
const validToken = (body, token) => !!token && safeEq(hmacFor(body), String(token));

// Seule source de vérité : le statut renvoyé par CinetPay côté serveur.
const settling = new Set();
async function settle(code) {
  if (settling.has(code)) return;
  settling.add(code);
  try {
    const b = db.prepare("SELECT * FROM bookings WHERE code = ?").get(code);
    if (!b || b.status !== "attente_paiement") return;
    const st = await cpCheck(code);
    if (st.status === "ACCEPTED") {
      if (st.amount !== b.total || (st.currency && st.currency !== "XOF")) {
        console.error("Montant incohérent pour", code, st.amount, st.currency, "attendu", b.total);
        db.prepare("UPDATE bookings SET status='litige', pay_ref=? WHERE code=?").run(st.ref, code);
        return;
      }
      db.prepare("UPDATE bookings SET status='confirmée', paid_at=?, pay_ref=?, pay_method=? WHERE code=? AND status='attente_paiement'")
        .run(new Date().toISOString(), st.ref, st.method, code);
      console.log("Paiement accepté", code, b.total, "FCFA");
    } else if (st.status === "REFUSED") {
      tx(() => { db.prepare("UPDATE bookings SET status='échec' WHERE code=? AND status='attente_paiement'").run(code); releaseNights(code); });
      console.log("Paiement refusé", code);
    }
  } finally { settling.delete(code); }
}

// Les réservations non payées libèrent leurs nuits après HOLD_MINUTES.
async function expireHolds() {
  const limit = new Date(Date.now() - CFG.holdMin * 60000).toISOString();
  for (const b of db.prepare("SELECT code FROM bookings WHERE status='attente_paiement' AND created_at < ?").all(limit)) {
    try { await settle(b.code); } catch (e) { console.error("Vérification impossible", b.code, e.message); continue; }
    const still = db.prepare("SELECT status FROM bookings WHERE code=?").get(b.code);
    if (still && still.status === "attente_paiement")
      tx(() => { db.prepare("UPDATE bookings SET status='expirée' WHERE code=? AND status='attente_paiement'").run(b.code); releaseNights(b.code); });
  }
}
setInterval(() => expireHolds().catch((e) => console.error(e)), 60000).unref();

// ---------- Routes ----------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "$"), fn });

// Public
route("GET", "/api/config", () => ({ mode: CFG.mode, holdMinutes: CFG.holdMin, feeRate: CFG.feeRate, pays: PAYS }));

route("GET", "/api/listings", () =>
  db.prepare("SELECT * FROM listings WHERE status='en ligne' ORDER BY published_at DESC").all().map(listingOut));

route("GET", "/api/listings/:id", (req, p) => {
  const l = db.prepare("SELECT * FROM listings WHERE id=? AND status='en ligne'").get(p.id) || fail(404, "Logement introuvable.");
  const photos = db.prepare("SELECT src FROM photos WHERE listing_id=? ORDER BY idx").all(l.id).map((x) => x.src);
  const busy = db.prepare("SELECT night FROM nights WHERE listing_id=? AND night>=? ORDER BY night").all(l.id, today()).map((x) => x.night);
  return { ...listingOut(l), photos, busy };
});

route("POST", "/api/bookings", async (req, p, body) => {
  rateLimit(req);
  const key = guestKey(req);
  const l = db.prepare("SELECT * FROM listings WHERE id=? AND status='en ligne'").get(str(body.listingId, 40)) || fail(404, "Logement indisponible.");
  const d_in = body.in, d_out = body.out;
  if (!isDate(d_in) || !isDate(d_out) || d_out <= d_in) fail(400, "Dates invalides.");
  if (d_in < today()) fail(400, "La date d'arrivée est passée.");
  const list = nightsList(d_in, d_out);
  if (list.length > 60) fail(400, "60 nuits maximum par réservation.");
  const name = str(body.name, 80); if (name.length < 2) fail(400, "Nom obligatoire.");
  const phone = malianPhone(body.phone) || fail(400, "Numéro malien invalide (8 chiffres).");
  const pay = PAYS.includes(body.pay) ? body.pay : fail(400, "Moyen de paiement inconnu.");
  const email = str(body.email, 120);
  if (pay === "carte" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "E-mail obligatoire pour le paiement par carte.");
  const amt = price(l.price, list.length);
  if (pay !== "place" && (amt.total < 100 || amt.total > 1500000)) fail(400, "Montant hors des limites mobile money (100 à 1 500 000 FCFA). Choisis le paiement sur place.");

  const code = newCode(), now = new Date().toISOString();
  const status = pay === "place" ? "confirmée" : "attente_paiement";
  try {
    tx(() => {
      const ins = db.prepare("INSERT INTO nights (listing_id, night, kind, booking_code) VALUES (?,?, 'booking', ?)");
      for (const n of list) ins.run(l.id, n, code);
      db.prepare(`INSERT INTO bookings (code,listing_id,guest_key,guest_name,guest_phone,guest_email,d_in,d_out,nights,subtotal,fee,total,pay,status,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(code, l.id, key, name, phone, email, d_in, d_out, list.length, amt.subtotal, amt.fee, amt.total, pay, status, now);
    });
  } catch (e) {
    if (!/UNIQUE|PRIMARY/i.test(e.message)) throw e;
    const taken = db.prepare(`SELECT night FROM nights WHERE listing_id=? AND night IN (${list.map(() => "?").join(",")}) ORDER BY night`).all(l.id, ...list).map((x) => x.night);
    fail(409, "Ces dates ne sont plus disponibles.", { taken });
  }
  if (pay === "place") return { code, status, total: amt.total };
  try {
    const payment_url = await cpInit({ code, total: amt.total, pay, guest_name: name, guest_phone: phone, guest_email: email }, l);
    return { code, status, total: amt.total, payment_url, holdMinutes: CFG.holdMin };
  } catch (e) {
    tx(() => { db.prepare("UPDATE bookings SET status='échec' WHERE code=?").run(code); releaseNights(code); });
    fail(502, "Le service de paiement ne répond pas. Réessaie ou choisis le paiement sur place.");
  }
});

route("GET", "/api/bookings/mine", (req) => {
  const key = guestKey(req);
  return db.prepare("SELECT b.*, l.name lname FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE guest_key=? AND b.status NOT IN ('échec') ORDER BY created_at DESC").all(key).map((b) => bookingOut(b, b.lname));
});

route("GET", "/api/bookings/:code", async (req, p) => {
  const key = guestKey(req);
  let b = db.prepare("SELECT * FROM bookings WHERE code=? AND guest_key=?").get(p.code, key) || fail(404, "Réservation introuvable.");
  if (b.status === "attente_paiement") { try { await settle(b.code); } catch (e) {} b = db.prepare("SELECT * FROM bookings WHERE code=?").get(b.code); }
  return bookingOut(b);
});

// Retrouver une réservation sur un autre téléphone : code + numéro.
route("POST", "/api/bookings/find", (req, p, body) => {
  rateLimit(req);
  const key = guestKey(req);
  const phone = malianPhone(body.phone);
  const b = phone && db.prepare("SELECT * FROM bookings WHERE code=? AND guest_phone=?").get(str(body.code, 12).toUpperCase(), phone);
  if (!b) fail(404, "Aucune réservation avec ce code et ce numéro.");
  db.prepare("UPDATE bookings SET guest_key=? WHERE code=?").run(key, b.code);
  return bookingOut(b);
});

route("POST", "/api/bookings/:code/cancel", (req, p) => {
  rateLimit(req);
  const key = guestKey(req);
  const b = db.prepare("SELECT * FROM bookings WHERE code=? AND guest_key=?").get(p.code, key) || fail(404, "Réservation introuvable.");
  if (!["confirmée", "attente_paiement"].includes(b.status)) fail(400, "Cette réservation ne peut plus être annulée.");
  if (b.d_in <= today()) fail(400, "Annulation impossible le jour de l'arrivée ou après.");
  const refund = b.paid_at ? "à rembourser" : "";
  tx(() => { db.prepare("UPDATE bookings SET status='annulée', refund=? WHERE code=?").run(refund, b.code); releaseNights(b.code); });
  return { ok: true, refund };
});

// Paiement : notification serveur à serveur (source de vérité) et retour du client.
route("POST", "/api/payments/notify", async (req, p, body) => {
  const code = str(body.cpm_trans_id, 20);
  if (!code) return { ok: true };
  if (!validToken(body, req.headers["x-token"])) { console.warn("Notification avec x-token invalide", code); fail(401, "Jeton invalide."); }
  if (body.cpm_site_id && CFG.mode === "live" && String(body.cpm_site_id) !== String(CFG.cpSiteId)) fail(400, "Site inconnu.");
  await settle(code);
  return { ok: true };
});
route("GET", "/api/payments/notify", () => ({ ok: true })); // CinetPay teste l'URL en GET

async function onReturn(req, p, body, url) {
  const code = str(url.searchParams.get("code") || body.transaction_id || body.cpm_trans_id, 20);
  if (code) { try { await settle(code); } catch (e) {} }
  return { redirect: "/?paiement=" + encodeURIComponent(code) };
}
route("GET", "/api/payments/return", onReturn);
route("POST", "/api/payments/return", onReturn);

// Annonceurs (identifiés par la clé de leur appareil)
function hostListing(req, id) {
  const key = guestKey(req);
  return db.prepare("SELECT * FROM listings WHERE id=? AND host_key=?").get(id, key) || fail(404, "Annonce introuvable.");
}
function readPhotos(arr, room) {
  if (!Array.isArray(arr)) return [];
  if (arr.length > room) fail(400, `${room} photo(s) maximum.`);
  for (const s of arr) if (!okJpeg(s, 400000)) fail(400, "Photo invalide ou trop lourde.");
  return arr;
}

route("GET", "/api/host/me", (req) => {
  const key = guestKey(req);
  const prof = db.prepare("SELECT name, phone, type FROM hosts WHERE key_hash=?").get(key) || null;
  const ls = db.prepare("SELECT * FROM listings WHERE host_key=? ORDER BY created_at DESC").all(key);
  const T = today();
  return {
    profile: prof,
    listings: ls.map((l) => ({
      ...listingOut(l), status: l.status, note: l.note,
      photos: db.prepare("SELECT COUNT(*) n FROM photos WHERE listing_id=?").get(l.id).n,
      bookings: l.status !== "en ligne" ? [] : db.prepare("SELECT * FROM bookings WHERE listing_id=? AND d_out>=? AND status IN ('confirmée','attente_paiement','annulée') ORDER BY d_in").all(l.id, T)
        .map((b) => ({ ...bookingOut(b), guest: b.status === "confirmée" ? { name: b.guest_name, phone: b.guest_phone } : null })),
      blocked: db.prepare("SELECT night FROM nights WHERE listing_id=? AND kind='blocked' AND night>=? ORDER BY night").all(l.id, T).map((x) => x.night),
    })),
  };
});

route("POST", "/api/host/listings", (req, p, body) => {
  rateLimit(req);
  const key = guestKey(req);
  const pr = body.profile || {}, x = body.listing || {};
  const prof = {
    name: str(pr.name, 80), phone: malianPhone(pr.phone), type: HOST_TYPES.includes(pr.type) ? pr.type : "Particulier",
  };
  if (prof.name.length < 2 || !prof.phone) fail(400, "Nom et numéro malien (8 chiffres) obligatoires.");
  const l = {
    name: str(x.n, 60), city: CITIES.includes(x.c) ? x.c : fail(400, "Ville inconnue."), area: str(x.q, 40),
    type: TYPES.includes(x.t) ? x.t : fail(400, "Type inconnu."), price: Math.round(Number(x.p)),
    amenities: JSON.stringify((Array.isArray(x.a) ? x.a : []).filter((k) => AMEN.includes(k))), descr: str(x.d, 240) || "Nouveau logement sur Djatigui.",
  };
  if (l.name.length < 3 || !l.area) fail(400, "Nom et quartier obligatoires.");
  if (!(l.price >= 2000 && l.price <= 2000000)) fail(400, "Prix par nuit invalide.");
  const photos = readPhotos(body.photos, 6);
  const cover = okJpeg(body.cover, 90000) ? body.cover : "";
  const pending = db.prepare("SELECT COUNT(*) n FROM listings WHERE host_key=? AND status='attente'").get(key).n;
  if (pending >= 10) fail(429, "Tu as déjà 10 annonces en attente de validation.");
  const id = newId(), now = new Date().toISOString();
  tx(() => {
    db.prepare(`INSERT INTO hosts (key_hash,name,phone,type,created_at) VALUES (?,?,?,?,?)
      ON CONFLICT(key_hash) DO UPDATE SET name=excluded.name, phone=excluded.phone, type=excluded.type`).run(key, prof.name, prof.phone, prof.type, now);
    db.prepare(`INSERT INTO listings (id,name,city,area,type,price,amenities,descr,hue,cover,host_key,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'attente',?)`).run(id, l.name, l.city, l.area, l.type, l.price, l.amenities, l.descr, crypto.randomInt(5), cover, key, now);
    const ins = db.prepare("INSERT INTO photos (listing_id, idx, src) VALUES (?,?,?)");
    photos.forEach((s, i) => ins.run(id, i, s));
  });
  return { id, status: "attente" };
});

route("POST", "/api/host/listings/:id/photos", (req, p, body) => {
  rateLimit(req);
  const l = hostListing(req, p.id);
  const n = db.prepare("SELECT COUNT(*) n FROM photos WHERE listing_id=?").get(l.id).n;
  const photos = readPhotos(body.photos, Math.max(0, 6 - n));
  if (!photos.length) fail(400, "Aucune photo.");
  tx(() => {
    const ins = db.prepare("INSERT INTO photos (listing_id, idx, src) VALUES (?,?,?)");
    photos.forEach((s, i) => ins.run(l.id, n + i, s));
    if (!l.cover && okJpeg(body.cover, 90000)) db.prepare("UPDATE listings SET cover=? WHERE id=?").run(body.cover, l.id);
  });
  return { ok: true, photos: n + photos.length };
});

function blockRange(body) {
  if (!isDate(body.from) || !isDate(body.to) || body.to < body.from) fail(400, "Dates invalides.");
  const list = nightsList(body.from, addDays(body.to, 1)).filter((d) => d >= today());
  if (list.length > 366) fail(400, "Un an maximum.");
  return list;
}
route("POST", "/api/host/listings/:id/block", (req, p, body) => {
  rateLimit(req);
  const l = hostListing(req, p.id), list = blockRange(body);
  let done = 0;
  tx(() => { const ins = db.prepare("INSERT OR IGNORE INTO nights (listing_id, night, kind) VALUES (?,?,'blocked')"); for (const n of list) done += Number(ins.run(l.id, n).changes); });
  return { ok: true, blocked: done, skipped: list.length - done };
});
route("POST", "/api/host/listings/:id/unblock", (req, p, body) => {
  rateLimit(req);
  const l = hostListing(req, p.id), list = blockRange(body);
  tx(() => { const del = db.prepare("DELETE FROM nights WHERE listing_id=? AND night=? AND kind='blocked'"); for (const n of list) del.run(l.id, n); });
  return { ok: true };
});

// Administration (jeton ADMIN_TOKEN)
route("GET", "/api/admin/overview", (req) => {
  requireAdmin(req);
  const host = (k) => (k && db.prepare("SELECT name, phone, type FROM hosts WHERE key_hash=?").get(k)) || null;
  const pending = db.prepare("SELECT * FROM listings WHERE status='attente' ORDER BY created_at").all().map((l) => ({
    ...listingOut(l), host: host(l.host_key),
    photos: db.prepare("SELECT src FROM photos WHERE listing_id=? ORDER BY idx").all(l.id).map((x) => x.src),
  }));
  const online = db.prepare("SELECT * FROM listings WHERE status='en ligne' ORDER BY published_at DESC").all().map((l) => ({ id: l.id, n: l.name, c: l.city, p: l.price, host: host(l.host_key) }));
  const bookings = db.prepare("SELECT b.*, l.name lname, l.host_key FROM bookings b JOIN listings l ON l.id=b.listing_id ORDER BY b.created_at DESC LIMIT 300").all()
    .map((b) => ({ ...bookingOut(b, b.lname), guest: { name: b.guest_name, phone: b.guest_phone, email: b.guest_email }, host: host(b.host_key), pay_ref: b.pay_ref, pay_method: b.pay_method }));
  const s = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(total),0) t, COALESCE(SUM(fee),0) f FROM bookings WHERE status='confirmée' AND paid_at IS NOT NULL").get();
  return { mode: CFG.mode, pending, online, bookings, stats: { paid: s.n, volume: s.t, fees: s.f } };
});
route("POST", "/api/admin/listings/:id/:action", (req, p, body) => {
  requireAdmin(req);
  const l = db.prepare("SELECT * FROM listings WHERE id=?").get(p.id) || fail(404, "Annonce introuvable.");
  const note = str(body.note, 140), now = new Date().toISOString();
  if (p.action === "publish") {
    let cover = l.cover;
    if (!cover) { const ph = db.prepare("SELECT src FROM photos WHERE listing_id=? ORDER BY idx LIMIT 1").get(l.id); if (ph && ph.src.length < 90000) cover = ph.src; }
    db.prepare("UPDATE listings SET status='en ligne', note='', published_at=?, cover=? WHERE id=?").run(now, cover || "", l.id);
  } else if (p.action === "refuse") db.prepare("UPDATE listings SET status='refusée', note=? WHERE id=?").run(note, l.id);
  else if (p.action === "remove") db.prepare("UPDATE listings SET status='retirée', note=? WHERE id=?").run(note, l.id);
  else fail(404, "Action inconnue.");
  return { ok: true };
});
route("POST", "/api/admin/bookings/:code/refunded", (req, p) => {
  requireAdmin(req);
  const r = db.prepare("UPDATE bookings SET refund='remboursée' WHERE code=? AND refund='à rembourser'").run(p.code);
  if (!r.changes) fail(404, "Rien à rembourser.");
  return { ok: true };
});

// ---------- Page de paiement simulée (mode mock uniquement) ----------
function mockPage(code) {
  const b = db.prepare("SELECT b.*, l.name lname FROM bookings b JOIN listings l ON l.id=b.listing_id WHERE code=?").get(code);
  const e = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  if (!b) return "<p>Réservation inconnue.</p>";
  const op = { om: "Orange Money", moov: "Moov Money", carte: "Carte bancaire" }[b.pay] || b.pay;
  return `<!DOCTYPE html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Paiement simulé</title>
<body style="font:16px system-ui;max-width:420px;margin:40px auto;padding:0 16px"><p style="background:#fff3cd;padding:10px;border-radius:8px">Mode test : aucun argent n'est débité.</p>
<h1 style="font-size:24px">${e(op)}</h1><p>${e(b.lname)}<br>Réservation <b>${e(b.code)}</b><br>Montant : <b>${b.total.toLocaleString("fr-FR")} FCFA</b><br>Numéro : +223 ${e(b.guest_phone)}</p>
<form method="post" action="/mock-pay"><input type="hidden" name="code" value="${e(b.code)}">
<button name="decision" value="ACCEPTED" style="width:100%;padding:14px;font-size:17px;background:#ff7900;color:#fff;border:0;border-radius:10px">Valider le paiement</button>
<button name="decision" value="REFUSED" style="width:100%;padding:14px;margin-top:10px;font-size:17px;border-radius:10px">Refuser</button></form></body></html>`;
}

// ---------- Serveur HTTP ----------
const PUBLIC = path.join(__dirname, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

function readBody(req, limit = 4.5e6) {
  return new Promise((ok, ko) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { ko(new HttpError(413, "Envoi trop volumineux.")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "");
      try {
        if (!raw) return ok({});
        if (ct.includes("application/json")) return ok(JSON.parse(raw));
        return ok(Object.fromEntries(new URLSearchParams(raw)));
      } catch { ko(new HttpError(400, "Corps de requête invalide.")); }
    });
    req.on("error", ko);
  });
}

function send(res, status, data, headers = {}) {
  const body = typeof data === "string" ? data : JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": typeof data === "string" ? "text/html; charset=utf-8" : "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "Cache-Control": "no-store", ...headers,
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, CFG.baseUrl);
  try {
    if (url.pathname.startsWith("/api/")) {
      const r = routes.find((x) => x.method === req.method && x.re.test(url.pathname));
      if (!r) fail(404, "Route inconnue.");
      const params = Object.fromEntries(Object.entries(url.pathname.match(r.re).groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]));
      const body = req.method === "POST" ? await readBody(req) : {};
      const out = await r.fn(req, params, body, url);
      if (out && out.redirect) { res.writeHead(303, { Location: out.redirect }); return res.end(); }
      return send(res, 200, out ?? { ok: true });
    }
    if (url.pathname === "/mock-pay" && CFG.mode === "mock") {
      if (req.method === "GET") return send(res, 200, mockPage(url.searchParams.get("code") || ""));
      const body = await readBody(req);
      const code = str(body.code, 20), decision = body.decision === "ACCEPTED" ? "ACCEPTED" : "REFUSED";
      db.prepare("INSERT INTO mock_payments (code,status) VALUES (?,?) ON CONFLICT(code) DO UPDATE SET status=excluded.status").run(code, decision);
      // Simule la notification CinetPay signée, puis le retour du client.
      const b = db.prepare("SELECT total FROM bookings WHERE code=?").get(code) || { total: 0 };
      const note = { cpm_site_id: "mock", cpm_trans_id: code, cpm_trans_date: new Date().toISOString(), cpm_amount: String(b.total), cpm_currency: "XOF", payment_method: "MOCK" };
      await fetch(CFG.baseUrl.replace(/^https?:\/\/[^/]+/, "http://127.0.0.1:" + CFG.port) + "/api/payments/notify", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "x-token": hmacFor(note) }, body: new URLSearchParams(note).toString(),
      }).catch(() => {});
      res.writeHead(303, { Location: "/api/payments/return?code=" + encodeURIComponent(code) }); return res.end();
    }
    if (req.method !== "GET") fail(405, "Méthode non autorisée.");
    let file = path.normalize(path.join(PUBLIC, url.pathname === "/" ? "index.html" : url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, "index.html");
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "Cache-Control": file.endsWith("index.html") ? "no-cache" : "public, max-age=3600" });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message, ...(e.extra || {}) });
    console.error(e);
    send(res, 500, { error: "Erreur interne du serveur." });
  }
});

if (require.main === module) {
  server.listen(CFG.port, () => console.log(`Djatigui en ligne sur ${CFG.baseUrl} (port ${CFG.port}, paiement : ${CFG.mode})`));
}
module.exports = { server, db, hmacFor, CFG };
