'use strict';
/* =====================================================================
   CHERRY TRADES — servidor
   Zero dependências: só precisa do Node 22.5+ (usa node:sqlite embutido).
   ===================================================================== */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

/* ------------------------- .env ------------------------- */
(function loadEnv() {
  const f = path.join(__dirname, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();
const E = process.env;
const CFG = {
  port: +E.PORT || 3000,
  baseUrl: (E.BASE_URL || `http://localhost:${E.PORT || 3000}`).replace(/\/+$/, ''),
  adminEmail: (E.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: E.ADMIN_PASSWORD || '',
  googleId: E.GOOGLE_CLIENT_ID || '',
  googleSecret: E.GOOGLE_CLIENT_SECRET || '',
  googleAuthUrl: E.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
  googleTokenUrl: E.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  mpToken: E.MP_ACCESS_TOKEN || '',
  mpSecret: E.MP_WEBHOOK_SECRET || '',
  mpApi: (E.MP_API_BASE || 'https://api.mercadopago.com').replace(/\/+$/, ''),
  requireVerified: E.REQUIRE_VERIFIED_TO_WITHDRAW !== '0',
  turboFee: Math.round(parseFloat(E.WITHDRAW_TURBO_FEE || '3') * 100),
  releaseHours: +E.RELEASE_HOURS || 72,
  supportEmail: E.SUPPORT_EMAIL || '',
  supportWhats: (E.SUPPORT_WHATSAPP || '').replace(/\D/g, ''),
  trustProxy: E.TRUST_PROXY === '1',
  dbFile: E.DB_FILE || path.join(__dirname, 'data', 'cherry.db'),
};
const IS_HTTPS = CFG.baseUrl.startsWith('https://');
const PLAN_BPS = { prata: 999, ouro: 1199, diamante: 1299 };
const CATS = ['Contas de jogos', 'Skins e itens', 'Gold e moedas', 'Gift cards', 'Bots e serviços', 'Boosting', 'Keys e games', 'Contas de streaming'];
const CAT_EMOJI = { 'Contas de jogos': '🎭', 'Skins e itens': '⚔️', 'Gold e moedas': '🪙', 'Gift cards': '🎁', 'Bots e serviços': '🤖', 'Boosting': '🚀', 'Keys e games': '🔑', 'Contas de streaming': '💬' };
const CONDS = ['Imediata', 'Rápida', 'Combinada'];

/* ------------------------- banco ------------------------- */
fs.mkdirSync(path.dirname(CFG.dbFile), { recursive: true });
const UPLOAD_DIR = path.join(path.dirname(CFG.dbFile), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(CFG.dbFile);
db.exec(`
PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT, google_id TEXT UNIQUE, email_verified INTEGER NOT NULL DEFAULT 0,
  phone TEXT DEFAULT '', cpf TEXT DEFAULT '', bio TEXT DEFAULT '', plan TEXT NOT NULL DEFAULT 'prata',
  is_admin INTEGER NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, seller_id INTEGER NOT NULL REFERENCES users(id), cat TEXT NOT NULL, game TEXT NOT NULL,
  emoji TEXT NOT NULL, title TEXT NOT NULL, descr TEXT NOT NULL, price INTEGER NOT NULL, cond TEXT NOT NULL, garantia TEXT NOT NULL DEFAULT '',
  image TEXT DEFAULT '', stock INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'active', featured INTEGER NOT NULL DEFAULT 0,
  views INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_items_status ON items(status, cat);
CREATE TABLE IF NOT EXISTS favorites(user_id INTEGER NOT NULL, item_id INTEGER NOT NULL, PRIMARY KEY(user_id,item_id));
CREATE TABLE IF NOT EXISTS checkouts(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, buyer_id INTEGER NOT NULL, total INTEGER NOT NULL, method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', mp_payment_id TEXT, mp_init_point TEXT DEFAULT '', pix_qr TEXT DEFAULT '', pix_qr_b64 TEXT DEFAULT '',
  ticket_url TEXT DEFAULT '', buyer_name TEXT, buyer_email TEXT, buyer_phone TEXT, buyer_cpf TEXT, contact_pref TEXT DEFAULT '',
  mp_fee INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, paid_at INTEGER);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE, checkout_id INTEGER NOT NULL REFERENCES checkouts(id),
  buyer_id INTEGER NOT NULL, seller_id INTEGER NOT NULL, item_id INTEGER NOT NULL, title TEXT NOT NULL,
  price INTEGER NOT NULL, fee INTEGER NOT NULL, mp_fee INTEGER NOT NULL DEFAULT 0, net INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'awaiting_payment', delivery_proof TEXT DEFAULT '', delivered_at INTEGER, release_at INTEGER,
  created_at INTEGER NOT NULL, paid_at INTEGER, completed_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id); CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id);
CREATE TABLE IF NOT EXISTS disputes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE, opened_by INTEGER NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', note TEXT DEFAULT '', created_at INTEGER NOT NULL, decided_at INTEGER);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, buyer_id INTEGER NOT NULL, sender_id INTEGER NOT NULL,
  body TEXT NOT NULL, created_at INTEGER NOT NULL, read_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_msg_thread ON messages(item_id, buyer_id);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL UNIQUE, seller_id INTEGER NOT NULL, buyer_id INTEGER NOT NULL,
  stars INTEGER NOT NULL, text TEXT DEFAULT '', created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, order_id INTEGER, amount INTEGER NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS withdrawals(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, amount INTEGER NOT NULL, fee INTEGER NOT NULL DEFAULT 0,
  pix_key TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, decided_at INTEGER);
CREATE TABLE IF NOT EXISTS webhook_log(id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, kind TEXT, info TEXT);
`);
const q = (sql, ...p) => db.prepare(sql).all(...p);
const q1 = (sql, ...p) => db.prepare(sql).get(...p);
const run = (sql, ...p) => db.prepare(sql).run(...p);
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
}
const now = () => Date.now();
const log = (kind, info) => { try { run('INSERT INTO webhook_log(at,kind,info) VALUES(?,?,?)', now(), kind, String(info).slice(0, 2000)); } catch {} };

/* ------------------------- utilidades ------------------------- */
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m);
const rid = (n = 16) => crypto.randomBytes(n).toString('hex');
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = (prefix, n = 7) => prefix + Array.from(crypto.randomBytes(n), (b) => ALPH[b % ALPH.length]).join('');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const cents = (n) => Math.round(n);
const reais = (c) => Math.round(c) / 100;
const clean = (v, max = 200) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max) : '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validCpf(raw) {
  const c = String(raw || '').replace(/\D/g, '');
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let s = 0;
    for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== +c[t]) return false;
  }
  return true;
}
async function hashPw(pw) {
  const salt = crypto.randomBytes(16);
  const h = await new Promise((res, rej) => crypto.scrypt(pw, salt, 64, (e, k) => (e ? rej(e) : res(k))));
  return `s1$${salt.toString('hex')}$${h.toString('hex')}`;
}
async function checkPw(pw, stored) {
  if (!stored) return false;
  const [v, s, h] = stored.split('$');
  if (v !== 's1') return false;
  const k = await new Promise((res, rej) => crypto.scrypt(pw, Buffer.from(s, 'hex'), 64, (e, d) => (e ? rej(e) : res(d))));
  const a = Buffer.from(h, 'hex');
  return a.length === k.length && crypto.timingSafeEqual(a, k);
}
const hits = new Map();
function limit(key, max, windowMs) {
  const t = now(); const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
  arr.push(t); hits.set(key, arr);
}
setInterval(() => { const t = now(); for (const [k, v] of hits) if (!v.some((x) => t - x < 3600e3)) hits.delete(k); }, 600e3).unref();

/* ------------------------- usuários / sessões ------------------------- */
function initials(name) { return (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?'; }
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email, phone: u.phone, bio: u.bio, plan: u.plan, verified: !!u.verified, isAdmin: !!u.is_admin,
    emailVerified: !!u.email_verified, hasCpf: !!u.cpf, avatar: initials(u.name), since: new Date(u.created_at).getFullYear() };
}
function newSession(userId) {
  const token = rid(32);
  run('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)', sha(token), userId, now() + 30 * 86400e3);
  return token;
}
function cookieStr(name, val, maxAgeSec) {
  return `${name}=${val}; Path=/; HttpOnly; SameSite=Lax${IS_HTTPS ? '; Secure' : ''}; Max-Age=${maxAgeSec}`;
}
function parseCookies(req) {
  const o = {};
  for (const p of (req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }
  return o;
}
function userFromReq(req) {
  const t = parseCookies(req).ct_sid; if (!t) return null;
  const s = q1('SELECT * FROM sessions WHERE token_hash=?', sha(t));
  if (!s || s.expires_at < now()) return null;
  const u = q1('SELECT * FROM users WHERE id=?', s.user_id);
  return u && !u.banned ? u : null;
}
const needUser = (c) => { if (!c.user) throw new HttpError(401, 'Entre na sua conta para continuar.'); return c.user; };
const needAdmin = (c) => { const u = needUser(c); if (!u.is_admin) throw new HttpError(403, 'Acesso restrito.'); return u; };

/* conta de administrador a partir do .env */
(async function ensureAdmin() {
  if (!CFG.adminEmail || !CFG.adminPassword) return;
  if (CFG.adminPassword.length < 10) { console.warn('⚠️  ADMIN_PASSWORD precisa ter 10+ caracteres. Admin NÃO criado.'); return; }
  const h = await hashPw(CFG.adminPassword);
  const u = q1('SELECT id FROM users WHERE email=?', CFG.adminEmail);
  if (u) run('UPDATE users SET pass_hash=?, is_admin=1, verified=1, email_verified=1 WHERE id=?', h, u.id);
  else run('INSERT INTO users(name,email,pass_hash,email_verified,is_admin,verified,created_at) VALUES(?,?,?,?,?,?,?)', 'Admin Cherry', CFG.adminEmail, h, 1, 1, 1, now());
  console.log(`🔐 Admin pronto: ${CFG.adminEmail}`);
})();

/* ------------------------- itens / vendedores ------------------------- */
function sellerStats(id) {
  const r = q1('SELECT COUNT(*) n, AVG(stars) a FROM reviews WHERE seller_id=?', id);
  const v = q1("SELECT COUNT(*) n FROM orders WHERE seller_id=? AND status='completed'", id).n;
  return { nota: r.n ? Math.round(r.a * 10) / 10 : null, avaliacoes: r.n, vendas: v };
}
function itemOut(r, withSeller = true) {
  const o = { id: r.id, cat: r.cat, game: r.game, emoji: r.emoji, title: r.title, desc: r.descr, price: reais(r.price), cond: r.cond,
    garantia: r.garantia || '—', image: r.image || '', stock: r.stock, status: r.status, seller_id: r.seller_id, created_at: r.created_at };
  const sold = q1("SELECT COUNT(*) n FROM orders WHERE item_id=? AND status IN ('completed','delivered','paid')", r.id).n;
  o.badge = r.featured ? 'destaque' : sold >= 3 ? 'hot' : (now() - r.created_at < 7 * 86400e3 ? 'novo' : '');
  if (withSeller) {
    const s = q1('SELECT id,name,verified,plan FROM users WHERE id=?', r.seller_id);
    const st = sellerStats(r.seller_id);
    o.vendedor = s.name; o.seller = { id: s.id, name: s.name, avatar: initials(s.name), verified: !!s.verified, ...st };
  }
  return o;
}
function saveImage(dataUrl) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) throw bad('Imagem inválida. Use JPG, PNG ou WEBP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2.5 * 1024 * 1024) throw bad('Imagem muito grande (máx. 2,5 MB).');
  const ok = (m[1] === 'png' && buf.slice(0, 4).toString('hex') === '89504e47') || (m[1] === 'jpeg' && buf.slice(0, 2).toString('hex') === 'ffd8') ||
    (m[1] === 'webp' && buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP');
  if (!ok) throw bad('O arquivo não é uma imagem válida.');
  const name = rid(12) + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return '/uploads/' + name;
}

/* ------------------------- Mercado Pago ------------------------- */
const mpOn = () => !!CFG.mpToken;
async function mp(method, p, body, idem) {
  if (!mpOn()) throw new HttpError(503, 'Pagamentos ainda não foram ativados pelo administrador do site.');
  const r = await fetch(CFG.mpApi + p, { method, headers: { Authorization: 'Bearer ' + CFG.mpToken, 'Content-Type': 'application/json', ...(idem ? { 'X-Idempotency-Key': idem } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text(); let j; try { j = JSON.parse(txt); } catch { j = { raw: txt }; }
  if (!r.ok) { log('mp_error', `${method} ${p} ${r.status} ${txt.slice(0, 500)}`); throw new HttpError(502, 'O Mercado Pago recusou a operação: ' + (j.message || j.error || r.status)); }
  return j;
}
function brtIso(ms) { const d = new Date(ms - 3 * 3600e3); return d.toISOString().replace('Z', '').replace(/\.\d+$/, '.000') + '-03:00'; }

/* confirma pagamento de um checkout (chamado pelo webhook, depois de consultar a API do MP) */
async function applyPayment(pay) {
  const ck = q1('SELECT * FROM checkouts WHERE code=?', String(pay.external_reference || ''));
  if (!ck) { log('webhook', 'checkout desconhecido ' + pay.external_reference); return; }
  if (pay.status === 'approved') {
    if (ck.status === 'paid') return;
    if (ck.status === 'cancelled') { // pagou depois de expirar: devolve automaticamente
      try { await mp('POST', `/v1/payments/${pay.id}/refunds`, {}, 'late-' + pay.id); } catch (e) { log('late_refund_fail', e.message); }
      run("UPDATE checkouts SET status='refunded', mp_payment_id=? WHERE id=?", String(pay.id), ck.id);
      return;
    }
    if (Math.round(Number(pay.transaction_amount) * 100) !== ck.total || (pay.currency_id && pay.currency_id !== 'BRL')) { log('amount_mismatch', `${ck.code} ${pay.transaction_amount} != ${ck.total}`); return; }
    const gwFee = Math.round((pay.fee_details || []).filter((f) => f.fee_payer === 'collector').reduce((s, f) => s + Number(f.amount || 0), 0) * 100);
    tx(() => {
      const ords = q('SELECT * FROM orders WHERE checkout_id=? ORDER BY id', ck.id);
      let left = gwFee;
      ords.forEach((o, i) => {
        const share = i === ords.length - 1 ? left : Math.floor((gwFee * o.price) / ck.total); left -= share;
        const net = Math.max(0, o.price - o.fee - share);
        run("UPDATE orders SET status='paid', paid_at=?, mp_fee=?, net=? WHERE id=? AND status='awaiting_payment'", now(), share, net, o.id);
      });
      run("UPDATE checkouts SET status='paid', paid_at=?, mp_payment_id=?, mp_fee=? WHERE id=?", now(), String(pay.id), gwFee, ck.id);
    });
  } else if (['rejected', 'cancelled'].includes(pay.status) && ck.status === 'pending' && ck.method === 'pix') {
    cancelCheckout(ck.id);
  }
}
function cancelCheckout(id) {
  tx(() => {
    const ords = q("SELECT * FROM orders WHERE checkout_id=? AND status='awaiting_payment'", id);
    for (const o of ords) { run("UPDATE orders SET status='cancelled' WHERE id=?", o.id); run("UPDATE items SET stock=stock+1, status=CASE WHEN status='sold' THEN 'active' ELSE status END WHERE id=?", o.item_id); }
    run("UPDATE checkouts SET status='cancelled' WHERE id=? AND status='pending'", id);
  });
}
function releaseOrder(o) {
  tx(() => {
    const fresh = q1('SELECT * FROM orders WHERE id=?', o.id);
    if (!['delivered', 'paid', 'disputed'].includes(fresh.status)) return;
    run("UPDATE orders SET status='completed', completed_at=? WHERE id=?", now(), o.id);
    run("INSERT INTO ledger(user_id,order_id,amount,kind,created_at) VALUES(?,?,?,?,?)", fresh.seller_id, o.id, fresh.net, 'sale', now());
  });
}
function balanceOf(uid) {
  const avail = q1('SELECT COALESCE(SUM(amount),0) s FROM ledger WHERE user_id=?', uid).s;
  const held = q1("SELECT COALESCE(SUM(net),0) s FROM orders WHERE seller_id=? AND status IN ('paid','delivered','disputed')", uid).s;
  return { available: avail, held };
}
function runJobs() {
  try {
    for (const ck of q("SELECT id FROM checkouts WHERE status='pending' AND expires_at<?", now())) cancelCheckout(ck.id);
    for (const o of q("SELECT * FROM orders WHERE status='delivered' AND release_at<=?", now())) releaseOrder(o);
  } catch (e) { console.error('job:', e.message); }
}
setInterval(runJobs, 60e3).unref();

/* ------------------------- rotas ------------------------- */
const routes = [];
const R = (method, re, fn) => routes.push([method, new RegExp('^' + re + '$'), fn]);
const needBody = (c, ...keys) => { for (const k of keys) if (c.body[k] === undefined) throw bad('Dados incompletos.'); };

/* --- público --- */
R('GET', '/api/config', async () => ({ google: !!(CFG.googleId && CFG.googleSecret), payments: mpOn(), supportEmail: CFG.supportEmail, supportWhatsapp: CFG.supportWhats,
  turboFee: reais(CFG.turboFee), releaseHours: CFG.releaseHours, cats: CATS.map((c) => [CAT_EMOJI[c], c]), plans: PLAN_BPS }));
R('GET', '/api/stats', async () => {
  const a = q1("SELECT COUNT(*) n FROM items WHERE status='active'").n;
  const s = q1("SELECT COUNT(DISTINCT seller_id) n FROM items WHERE status='active'").n;
  const r = q1('SELECT COUNT(*) n, AVG(stars) a FROM reviews');
  return { anuncios: a, vendedores: s, nota: r.n ? Math.round(r.a * 10) / 10 : null, vendas: q1("SELECT COUNT(*) n FROM orders WHERE status='completed'").n };
});
R('GET', '/api/me', async (c) => ({ user: publicUser(c.user) }));

R('GET', '/api/items', async (c) => {
  const p = c.url.searchParams; const w = ["i.status='active'", 'i.stock>0', 'u.banned=0']; const a = [];
  if (p.get('cat')) { w.push('i.cat=?'); a.push(p.get('cat')); }
  if (p.get('game')) { w.push('i.game=?'); a.push(p.get('game')); }
  if (p.get('seller')) { w.push('i.seller_id=?'); a.push(+p.get('seller')); }
  if (p.get('min')) { w.push('i.price>=?'); a.push(Math.round(+p.get('min') * 100)); }
  if (p.get('max')) { w.push('i.price<=?'); a.push(Math.round(+p.get('max') * 100)); }
  if (p.get('conds')) { const cs = p.get('conds').split(',').filter((x) => CONDS.includes(x)); if (cs.length) { w.push(`i.cond IN (${cs.map(() => '?').join(',')})`); a.push(...cs); } }
  if (p.get('q')) { const t = '%' + p.get('q').replace(/[%_]/g, '').slice(0, 60) + '%'; w.push('(i.title LIKE ? OR i.game LIKE ? OR i.descr LIKE ?)'); a.push(t, t, t); }
  let rows = q(`SELECT i.* FROM items i JOIN users u ON u.id=i.seller_id WHERE ${w.join(' AND ')} ORDER BY i.featured DESC, i.created_at DESC LIMIT 200`, ...a).map((r) => itemOut(r));
  const s = p.get('sort');
  if (s === 'menor') rows.sort((x, y) => x.price - y.price); else if (s === 'maior') rows.sort((x, y) => y.price - x.price);
  else if (s === 'aval') rows.sort((x, y) => (y.seller.nota || 0) - (x.seller.nota || 0));
  return { items: rows, games: q("SELECT DISTINCT game FROM items WHERE status='active' ORDER BY game").map((r) => r.game) };
});
R('GET', '/api/items/(\\d+)', async (c, id) => {
  const r = q1('SELECT * FROM items WHERE id=?', +id);
  if (!r || (r.status === 'removed') || (!['active', 'sold'].includes(r.status) && !(c.user && (c.user.id === r.seller_id || c.user.is_admin)))) throw new HttpError(404, 'Anúncio não encontrado.');
  if (!c.user || c.user.id !== r.seller_id) run('UPDATE items SET views=views+1 WHERE id=?', r.id);
  return { item: itemOut(r), reviews: q('SELECT rv.stars, rv.text, rv.created_at, u.name user FROM reviews rv JOIN users u ON u.id=rv.buyer_id WHERE rv.seller_id=? ORDER BY rv.id DESC LIMIT 20', r.seller_id) };
});
R('GET', '/api/sellers/(\\d+)', async (c, id) => {
  const u = q1('SELECT * FROM users WHERE id=? AND banned=0', +id);
  if (!u) throw new HttpError(404, 'Vendedor não encontrado.');
  const items = q("SELECT * FROM items WHERE seller_id=? AND status='active' AND stock>0 ORDER BY id DESC", u.id).map((r) => itemOut(r));
  return { seller: { id: u.id, name: u.name, avatar: initials(u.name), bio: u.bio || '', plan: u.plan, verified: !!u.verified, since: new Date(u.created_at).getFullYear(), anuncios: items.length, ...sellerStats(u.id) }, items,
    reviews: q('SELECT rv.stars, rv.text, rv.created_at, u.name user FROM reviews rv JOIN users u ON u.id=rv.buyer_id WHERE rv.seller_id=? ORDER BY rv.id DESC LIMIT 30', u.id) };
});

/* --- autenticação --- */
function startSession(c, userId) { c.setCookie = cookieStr('ct_sid', newSession(userId), 30 * 86400); }
R('POST', '/api/auth/register', async (c) => {
  limit('reg:' + c.ip, 10, 3600e3);
  const name = clean(c.body.name, 80), email = clean(c.body.email, 120).toLowerCase(), pw = String(c.body.password || '');
  if (name.length < 2) throw bad('Digite seu nome.'); if (!EMAIL_RE.test(email)) throw bad('E-mail inválido.');
  if (pw.length < 8 || pw.length > 100) throw bad('A senha precisa ter de 8 a 100 caracteres.');
  if (email === CFG.adminEmail) throw bad('Esse e-mail é reservado. Use outro.');
  if (q1('SELECT id FROM users WHERE email=?', email)) throw bad('Já existe uma conta com esse e-mail. Entre ou use o Google.');
  const plan = PLAN_BPS[c.body.plan] ? c.body.plan : 'prata';
  const r = run('INSERT INTO users(name,email,pass_hash,plan,created_at) VALUES(?,?,?,?,?)', name, email, await hashPw(pw), plan, now());
  startSession(c, Number(r.lastInsertRowid));
  return { user: publicUser(q1('SELECT * FROM users WHERE id=?', Number(r.lastInsertRowid))) };
});
R('POST', '/api/auth/login', async (c) => {
  const email = clean(c.body.email, 120).toLowerCase();
  limit('login:' + c.ip + email, 8, 15 * 60e3);
  const u = q1('SELECT * FROM users WHERE email=?', email);
  if (!u || !(await checkPw(String(c.body.password || ''), u.pass_hash))) throw new HttpError(401, u && !u.pass_hash ? 'Essa conta usa o Google. Clique em "Continuar com Google".' : 'E-mail ou senha incorretos.');
  if (u.banned) throw new HttpError(403, 'Conta suspensa. Fale com o suporte.');
  startSession(c, u.id);
  return { user: publicUser(u) };
});
R('POST', '/api/auth/logout', async (c) => {
  const t = parseCookies(c.req).ct_sid; if (t) run('DELETE FROM sessions WHERE token_hash=?', sha(t));
  c.setCookie = cookieStr('ct_sid', '', 0); return { ok: true };
});

/* --- Google (fluxo "authorization code") --- */
R('GET', '/auth/google', async (c) => {
  if (!(CFG.googleId && CFG.googleSecret)) { c.redirect = '/?erro=google#/home'; return; }
  const state = rid(16); const next = ['comprador', 'painelv', 'vendedor', 'home'].includes(c.url.searchParams.get('next')) ? c.url.searchParams.get('next') : 'comprador';
  c.setCookie = cookieStr('ct_oauth', state + '.' + next + '.' + (PLAN_BPS[c.url.searchParams.get('plan')] ? c.url.searchParams.get('plan') : ''), 600);
  const u = new URL(CFG.googleAuthUrl);
  u.search = new URLSearchParams({ client_id: CFG.googleId, redirect_uri: CFG.baseUrl + '/auth/google/callback', response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' }).toString();
  c.redirect = u.toString();
});
R('GET', '/auth/google/callback', async (c) => {
  const [st, next, plan] = (parseCookies(c.req).ct_oauth || '..').split('.');
  c.setCookie2 = cookieStr('ct_oauth', '', 0);
  const fail = () => { c.redirect = '/?erro=google#/home'; };
  const p = c.url.searchParams;
  if (!st || p.get('state') !== st || !p.get('code')) return fail();
  const r = await fetch(CFG.googleTokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: p.get('code'), client_id: CFG.googleId, client_secret: CFG.googleSecret, redirect_uri: CFG.baseUrl + '/auth/google/callback', grant_type: 'authorization_code' }) });
  if (!r.ok) { log('google_error', await r.text()); return fail(); }
  const tok = await r.json();
  let claims; try { claims = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString()); } catch { return fail(); }
  // token recebido direto do Google via HTTPS: basta validar emissor, público e validade
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== CFG.googleId || claims.exp * 1000 < now() || !claims.email || claims.email_verified === false) return fail();
  const email = String(claims.email).toLowerCase();
  let u = q1('SELECT * FROM users WHERE google_id=?', claims.sub) || q1('SELECT * FROM users WHERE email=?', email);
  if (u && u.banned) return fail();
  if (!u) {
    const res = run('INSERT INTO users(name,email,google_id,email_verified,plan,created_at) VALUES(?,?,?,?,?,?)', clean(claims.name || email.split('@')[0], 80), email, claims.sub, 1, PLAN_BPS[plan] ? plan : 'prata', now());
    u = q1('SELECT * FROM users WHERE id=?', Number(res.lastInsertRowid));
  } else {
    // se a conta existia só com senha (e-mail nunca confirmado), a senha antiga é invalidada: quem prova o e-mail é o Google
    if (!u.google_id) run('UPDATE users SET google_id=?, email_verified=1, pass_hash=CASE WHEN email_verified=1 THEN pass_hash ELSE NULL END WHERE id=?', claims.sub, u.id);
  }
  if (u.email === CFG.adminEmail && !u.is_admin) run('UPDATE users SET is_admin=1, verified=1 WHERE id=?', u.id);
  startSession(c, u.id);
  c.redirect = '/#/' + (next || 'comprador');
});

/* --- perfil --- */
R('POST', '/api/me', async (c) => {
  const u = needUser(c);
  const name = clean(c.body.name, 80) || u.name, phone = clean(c.body.phone, 20), bio = clean(c.body.bio, 300);
  let cpf = u.cpf; if (c.body.cpf) { if (!validCpf(c.body.cpf)) throw bad('CPF inválido.'); cpf = String(c.body.cpf).replace(/\D/g, ''); }
  run('UPDATE users SET name=?, phone=?, bio=?, cpf=? WHERE id=?', name, phone, bio, cpf, u.id);
  return { user: publicUser(q1('SELECT * FROM users WHERE id=?', u.id)) };
});
R('POST', '/api/me/plan', async (c) => { const u = needUser(c); if (!PLAN_BPS[c.body.plan]) throw bad('Plano inválido.'); run('UPDATE users SET plan=? WHERE id=?', c.body.plan, u.id); return { ok: true }; });
R('POST', '/api/me/password', async (c) => {
  const u = needUser(c); const np = String(c.body.newPassword || '');
  if (np.length < 8) throw bad('A nova senha precisa ter 8+ caracteres.');
  if (u.pass_hash && !(await checkPw(String(c.body.oldPassword || ''), u.pass_hash))) throw bad('Senha atual incorreta.');
  run('UPDATE users SET pass_hash=? WHERE id=?', await hashPw(np), u.id); return { ok: true };
});

/* --- favoritos --- */
R('GET', '/api/favorites', async (c) => { const u = needUser(c); return { ids: q('SELECT item_id FROM favorites WHERE user_id=?', u.id).map((r) => r.item_id), items: q("SELECT i.* FROM items i JOIN favorites f ON f.item_id=i.id WHERE f.user_id=? AND i.status='active'", u.id).map((r) => itemOut(r)) }; });
R('POST', '/api/favorites/(\\d+)', async (c, id) => {
  const u = needUser(c); const f = q1('SELECT 1 x FROM favorites WHERE user_id=? AND item_id=?', u.id, +id);
  if (f) { run('DELETE FROM favorites WHERE user_id=? AND item_id=?', u.id, +id); return { on: false }; }
  if (!q1('SELECT id FROM items WHERE id=?', +id)) throw new HttpError(404, 'Anúncio não encontrado.');
  run('INSERT INTO favorites VALUES(?,?)', u.id, +id); return { on: true };
});

/* --- anúncios do vendedor --- */
R('GET', '/api/my/items', async (c) => { const u = needUser(c); return { items: q("SELECT * FROM items WHERE seller_id=? AND status!='removed' ORDER BY id DESC", u.id).map((r) => ({ ...itemOut(r, false), views: r.views })) }; });
R('POST', '/api/items', async (c) => {
  const u = needUser(c); limit('newitem:' + u.id, 30, 3600e3);
  const title = clean(c.body.title, 90), descr = clean(c.body.desc, 2000), cat = c.body.cat, game = clean(c.body.game, 40);
  const price = Math.round(Number(c.body.price) * 100), stock = Math.floor(Number(c.body.stock) || 1);
  if (title.length < 5) throw bad('O título precisa ter pelo menos 5 letras.'); if (descr.length < 10) throw bad('Descreva melhor o item (mín. 10 letras).');
  if (!CATS.includes(cat)) throw bad('Escolha uma categoria.'); if (game.length < 2) throw bad('Informe o jogo/plataforma.');
  if (!(price >= 100 && price <= 50000000)) throw bad('Preço inválido (mín. R$ 1,00).'); if (stock < 1 || stock > 999) throw bad('Estoque deve ser de 1 a 999.');
  if (!CONDS.includes(c.body.cond)) throw bad('Escolha o prazo de entrega.');
  const image = c.body.image ? saveImage(c.body.image) : '';
  const r = run('INSERT INTO items(seller_id,cat,game,emoji,title,descr,price,cond,garantia,image,stock,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    u.id, cat, game, CAT_EMOJI[cat], title, descr, price, c.body.cond, clean(c.body.garantia, 60), image, stock, now());
  return { id: Number(r.lastInsertRowid) };
});
R('POST', '/api/items/(\\d+)/status', async (c, id) => {
  const u = needUser(c); const it = q1('SELECT * FROM items WHERE id=?', +id);
  if (!it || (it.seller_id !== u.id && !u.is_admin)) throw new HttpError(404, 'Anúncio não encontrado.');
  const s = c.body.status; if (!['active', 'paused', 'removed'].includes(s)) throw bad('Status inválido.');
  if (s === 'active' && it.stock < 1) throw bad('Sem estoque. Atualize o estoque antes de ativar.');
  run('UPDATE items SET status=? WHERE id=?', s, it.id); return { ok: true };
});
R('POST', '/api/items/(\\d+)/stock', async (c, id) => {
  const u = needUser(c); const it = q1('SELECT * FROM items WHERE id=? AND seller_id=?', +id, u.id); if (!it) throw new HttpError(404, 'Anúncio não encontrado.');
  const n = Math.floor(Number(c.body.stock)); if (!(n >= 0 && n <= 999)) throw bad('Estoque inválido.');
  run("UPDATE items SET stock=?, status=CASE WHEN ?=0 AND status='active' THEN 'sold' WHEN ?>0 AND status='sold' THEN 'active' ELSE status END WHERE id=?", n, n, n, it.id); return { ok: true };
});

/* --- checkout --- */
R('POST', '/api/checkout', async (c) => {
  const u = needUser(c); limit('chk:' + u.id, 15, 3600e3);
  if (!mpOn()) throw new HttpError(503, 'Os pagamentos ainda não foram ativados neste site. Volte em breve!');
  const ids = [...new Set((Array.isArray(c.body.items) ? c.body.items : []).map(Number).filter(Boolean))].slice(0, 10);
  if (!ids.length) throw bad('Carrinho vazio.');
  const method = ['pix', 'card', 'boleto'].includes(c.body.method) ? c.body.method : null; if (!method) throw bad('Escolha a forma de pagamento.');
  const b = c.body.buyer || {}; const name = clean(b.name, 100), email = clean(b.email, 120).toLowerCase(), phone = clean(b.phone, 20), cpf = String(b.cpf || '').replace(/\D/g, '');
  if (name.split(/\s+/).length < 2) throw bad('Informe nome e sobrenome.'); if (!EMAIL_RE.test(email)) throw bad('E-mail inválido.');
  if (phone.replace(/\D/g, '').length < 10) throw bad('Telefone inválido.'); if (!validCpf(cpf)) throw bad('CPF inválido.');
  const ttl = method === 'pix' ? 30 * 60e3 : method === 'card' ? 60 * 60e3 : 3 * 86400e3 + 3600e3;
  const ckCode = code('CK', 10);
  const made = tx(() => {
    const lines = [];
    for (const id of ids) {
      const it = q1("SELECT * FROM items WHERE id=? AND status='active'", id);
      if (!it || it.stock < 1) throw bad('Um dos itens acabou de ficar indisponível. Atualize o carrinho.');
      if (it.seller_id === u.id) throw bad('Você não pode comprar o seu próprio anúncio.');
      const sl = q1('SELECT * FROM users WHERE id=? AND banned=0', it.seller_id); if (!sl) throw bad('Vendedor indisponível.');
      lines.push({ it, sl });
    }
    const total = lines.reduce((s, l) => s + l.it.price, 0);
    const ck = run('INSERT INTO checkouts(code,buyer_id,total,method,buyer_name,buyer_email,buyer_phone,buyer_cpf,contact_pref,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      ckCode, u.id, total, method, name, email, phone, cpf, clean(b.contact, 40), now() + ttl, now());
    const ckId = Number(ck.lastInsertRowid);
    for (const { it, sl } of lines) {
      run('INSERT INTO orders(code,checkout_id,buyer_id,seller_id,item_id,title,price,fee,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
        code('', 7), ckId, u.id, it.seller_id, it.id, it.title, it.price, Math.round((it.price * PLAN_BPS[sl.plan]) / 10000), now());
      run("UPDATE items SET stock=stock-1, status=CASE WHEN stock-1<=0 THEN 'sold' ELSE status END WHERE id=?", it.id);
    }
    return { ckId, total, lines };
  });
  try {
    const notif = IS_HTTPS ? CFG.baseUrl + '/api/webhook/mercadopago' : undefined;
    const [first, ...rest] = name.split(/\s+/);
    if (method === 'pix') {
      const pay = await mp('POST', '/v1/payments', { transaction_amount: reais(made.total), description: `Cherry Trades ${ckCode}`, payment_method_id: 'pix', external_reference: ckCode,
        date_of_expiration: brtIso(now() + ttl), notification_url: notif, payer: { email, first_name: first, last_name: rest.join(' '), identification: { type: 'CPF', number: cpf } } }, 'pay-' + ckCode);
      const td = (pay.point_of_interaction || {}).transaction_data || {};
      if (!td.qr_code) throw new HttpError(502, 'Não foi possível gerar o Pix agora.');
      run('UPDATE checkouts SET mp_payment_id=?, pix_qr=?, pix_qr_b64=?, ticket_url=? WHERE id=?', String(pay.id), td.qr_code, td.qr_code_base64 || '', td.ticket_url || '', made.ckId);
    } else {
      const excluded = method === 'card' ? [{ id: 'ticket' }, { id: 'bank_transfer' }, { id: 'atm' }] : [{ id: 'credit_card' }, { id: 'debit_card' }, { id: 'prepaid_card' }, { id: 'bank_transfer' }, { id: 'atm' }];
      const pref = await mp('POST', '/checkout/preferences', {
        items: made.lines.map(({ it }) => ({ id: String(it.id), title: it.title.slice(0, 120), quantity: 1, unit_price: reais(it.price), currency_id: 'BRL' })),
        payer: { name: first, surname: rest.join(' '), email, identification: { type: 'CPF', number: cpf } }, external_reference: ckCode, notification_url: notif,
        ...(IS_HTTPS ? { back_urls: { success: `${CFG.baseUrl}/retorno?ok=${ckCode}`, pending: `${CFG.baseUrl}/retorno?ok=${ckCode}`, failure: `${CFG.baseUrl}/retorno?falha=${ckCode}` }, auto_return: 'approved' } : {}),
        payment_methods: { excluded_payment_types: excluded, installments: method === 'card' ? 3 : 1 }, expires: true, expiration_date_to: brtIso(now() + ttl), statement_descriptor: 'CHERRYTRADES' }, 'pref-' + ckCode);
      run('UPDATE checkouts SET mp_init_point=? WHERE id=?', pref.init_point, made.ckId);
    }
  } catch (e) { cancelCheckout(made.ckId); throw e; }
  return checkoutOut(q1('SELECT * FROM checkouts WHERE id=?', made.ckId));
});
function checkoutOut(ck) {
  return { code: ck.code, status: ck.status, method: ck.method, total: reais(ck.total), expires_at: ck.expires_at, redirect: ck.method !== 'pix' ? ck.mp_init_point : '',
    pix: ck.method === 'pix' ? { qr: ck.pix_qr, qr_b64: ck.pix_qr_b64, link: ck.ticket_url } : null,
    orders: q('SELECT code, title, price FROM orders WHERE checkout_id=?', ck.id).map((o) => ({ code: o.code, title: o.title, price: reais(o.price) })) };
}
R('GET', '/api/checkout/([A-Z0-9]+)', async (c, cd) => {
  const u = needUser(c); const ck = q1('SELECT * FROM checkouts WHERE code=? AND buyer_id=?', cd, u.id); if (!ck) throw new HttpError(404, 'Pedido não encontrado.');
  if (ck.status === 'pending' && ck.mp_payment_id && mpOn()) { // confere direto no MP (garante a confirmação mesmo sem webhook, ex.: rodando local)
    try { const pay = await mp('GET', `/v1/payments/${ck.mp_payment_id}`); await applyPayment(pay); } catch {}
  }
  return checkoutOut(q1('SELECT * FROM checkouts WHERE id=?', ck.id));
});

/* --- webhook do Mercado Pago --- */
R('POST', '/api/webhook/mercadopago', async (c) => {
  if (CFG.mpSecret) {
    const sig = String(c.req.headers['x-signature'] || ''); const ts = (/ts=([^,]+)/.exec(sig) || [])[1]; const v1 = (/v1=([^,]+)/.exec(sig) || [])[1];
    const dataId = String(c.url.searchParams.get('data.id') || (c.body.data || {}).id || '').toLowerCase();
    const manifest = `id:${dataId};request-id:${c.req.headers['x-request-id'] || ''};ts:${ts};`;
    const mine = crypto.createHmac('sha256', CFG.mpSecret).update(manifest).digest('hex');
    if (!v1 || v1.length !== mine.length || !crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(mine))) throw new HttpError(401, 'assinatura inválida');
  }
  const type = c.url.searchParams.get('type') || c.body.type || c.url.searchParams.get('topic');
  const id = c.url.searchParams.get('data.id') || (c.body.data || {}).id || c.url.searchParams.get('id');
  if (String(type).includes('payment') && id) {
    const pay = await mp('GET', `/v1/payments/${encodeURIComponent(id)}`); // a verdade vem da API, nunca do corpo do webhook
    await applyPayment(pay);
  }
  return { ok: true };
});

/* --- pedidos --- */
function orderOut(o, me) {
  const ck = q1('SELECT code,method,status,mp_init_point,ticket_url,pix_qr,expires_at FROM checkouts WHERE id=?', o.checkout_id);
  const buyer = q1('SELECT id,name FROM users WHERE id=?', o.buyer_id), seller = q1('SELECT id,name FROM users WHERE id=?', o.seller_id);
  const d = q1('SELECT * FROM disputes WHERE order_id=?', o.id), rv = q1('SELECT stars FROM reviews WHERE order_id=?', o.id);
  const isSeller = me === o.seller_id;
  return { id: o.id, code: o.code, title: o.title, item_id: o.item_id, price: reais(o.price), fee: reais(o.fee), mp_fee: reais(o.mp_fee), net: reais(o.net), status: o.status,
    method: ck.method, checkout_code: ck.code, created_at: o.created_at, paid_at: o.paid_at, delivered_at: o.delivered_at, release_at: o.release_at, completed_at: o.completed_at,
    proof: o.delivery_proof, buyer: { id: buyer.id, name: buyer.name }, seller: { id: seller.id, name: seller.name },
    pay_link: o.status === 'awaiting_payment' ? (ck.method === 'pix' ? '' : ck.mp_init_point) : '', checkout_expires: ck.expires_at,
    dispute: d ? { status: d.status, reason: d.reason, note: d.note, by: d.opened_by === o.buyer_id ? 'comprador' : 'vendedor' } : null, reviewed: rv ? rv.stars : 0, is_seller: isSeller };
}
R('GET', '/api/my/orders', async (c) => { const u = needUser(c); return { orders: q("SELECT * FROM orders WHERE buyer_id=? AND status!='cancelled' ORDER BY id DESC LIMIT 100", u.id).map((o) => orderOut(o, u.id)) }; });
R('GET', '/api/my/sales', async (c) => {
  const u = needUser(c);
  return { orders: q("SELECT * FROM orders WHERE seller_id=? AND status NOT IN ('cancelled','awaiting_payment') ORDER BY id DESC LIMIT 100", u.id).map((o) => orderOut(o, u.id)), balance: Object.fromEntries(Object.entries(balanceOf(u.id)).map(([k, v]) => [k, reais(v)])),
    month: q1("SELECT COUNT(*) n FROM orders WHERE seller_id=? AND status IN ('paid','delivered','completed','disputed') AND paid_at>=?", u.id, now() - 30 * 86400e3).n,
    active: q1("SELECT COUNT(*) n FROM items WHERE seller_id=? AND status='active'", u.id).n, plan: u.plan, fee_pct: PLAN_BPS[u.plan] / 100, verified: !!u.verified, ...sellerStats(u.id) };
});
function myOrder(c, id, role) {
  const u = needUser(c); const o = q1('SELECT * FROM orders WHERE id=?', +id);
  if (!o || (role === 'seller' && o.seller_id !== u.id) || (role === 'buyer' && o.buyer_id !== u.id)) throw new HttpError(404, 'Pedido não encontrado.');
  return { u, o };
}
R('POST', '/api/orders/(\\d+)/deliver', async (c, id) => {
  const { o } = myOrder(c, id, 'seller'); if (o.status !== 'paid') throw bad('Este pedido não está aguardando entrega.');
  const proof = clean(c.body.proof, 1500); if (proof.length < 5) throw bad('Descreva a entrega (como e quando foi feita) para o comprador conferir.');
  run("UPDATE orders SET status='delivered', delivery_proof=?, delivered_at=?, release_at=? WHERE id=?", proof, now(), now() + CFG.releaseHours * 3600e3, o.id);
  return { ok: true };
});
R('POST', '/api/orders/(\\d+)/confirm', async (c, id) => {
  const { o } = myOrder(c, id, 'buyer'); if (o.status !== 'delivered') throw bad('O vendedor ainda não marcou como entregue.');
  releaseOrder(o); return { ok: true };
});
R('POST', '/api/orders/(\\d+)/dispute', async (c, id) => {
  const { u, o } = myOrder(c, id, 'buyer'); if (!['paid', 'delivered'].includes(o.status)) throw bad('Não dá para abrir disputa neste momento.');
  const reason = clean(c.body.reason, 800); if (reason.length < 10) throw bad('Explique o problema (mín. 10 letras).');
  tx(() => { run('INSERT INTO disputes(order_id,opened_by,reason,created_at) VALUES(?,?,?,?)', o.id, u.id, reason, now()); run("UPDATE orders SET status='disputed' WHERE id=?", o.id); });
  return { ok: true };
});
R('POST', '/api/orders/(\\d+)/review', async (c, id) => {
  const { u, o } = myOrder(c, id, 'buyer'); if (o.status !== 'completed') throw bad('Só dá para avaliar depois de confirmar a entrega.');
  const stars = Math.floor(Number(c.body.stars)); if (!(stars >= 1 && stars <= 5)) throw bad('Escolha de 1 a 5 estrelas.');
  if (q1('SELECT 1 x FROM reviews WHERE order_id=?', o.id)) throw bad('Você já avaliou este pedido.');
  run('INSERT INTO reviews(order_id,seller_id,buyer_id,stars,text,created_at) VALUES(?,?,?,?,?,?)', o.id, o.seller_id, u.id, stars, clean(c.body.text, 400), now()); return { ok: true };
});

/* --- chat --- */
R('GET', '/api/threads', async (c) => {
  const u = needUser(c);
  const rows = q(`SELECT m.item_id, m.buyer_id, MAX(m.id) last_id, i.title, i.seller_id FROM messages m JOIN items i ON i.id=m.item_id
    WHERE m.buyer_id=? OR i.seller_id=? GROUP BY m.item_id, m.buyer_id ORDER BY last_id DESC LIMIT 50`, u.id, u.id);
  return { threads: rows.map((r) => {
    const last = q1('SELECT * FROM messages WHERE id=?', r.last_id); const otherId = r.buyer_id === u.id ? r.seller_id : r.buyer_id;
    return { item_id: r.item_id, buyer_id: r.buyer_id, title: r.title, other: q1('SELECT name FROM users WHERE id=?', otherId).name, last: last.body.slice(0, 90), at: last.created_at,
      unread: q1('SELECT COUNT(*) n FROM messages WHERE item_id=? AND buyer_id=? AND sender_id!=? AND read_at IS NULL', r.item_id, r.buyer_id, u.id).n };
  }) };
});
function threadAccess(u, itemId, buyerId) {
  const it = q1('SELECT * FROM items WHERE id=?', +itemId); if (!it) throw new HttpError(404, 'Anúncio não encontrado.');
  if (u.id !== +buyerId && u.id !== it.seller_id) throw new HttpError(403, 'Sem acesso.');
  return it;
}
R('GET', '/api/threads/(\\d+)/(\\d+)', async (c, itemId, buyerId) => {
  const u = needUser(c); const it = threadAccess(u, itemId, buyerId);
  run('UPDATE messages SET read_at=? WHERE item_id=? AND buyer_id=? AND sender_id!=? AND read_at IS NULL', now(), +itemId, +buyerId, u.id);
  const other = q1('SELECT name FROM users WHERE id=?', u.id === it.seller_id ? +buyerId : it.seller_id);
  return { title: it.title, other: other ? other.name : '?', me: u.id, messages: q('SELECT id, sender_id, body, created_at FROM messages WHERE item_id=? AND buyer_id=? ORDER BY id LIMIT 300', +itemId, +buyerId) };
});
R('POST', '/api/threads/(\\d+)/(\\d+)', async (c, itemId, buyerId) => {
  const u = needUser(c); limit('msg:' + u.id, 60, 600e3); const it = threadAccess(u, itemId, buyerId);
  if (u.id === +buyerId && u.id === it.seller_id) throw bad('Você não pode conversar consigo mesmo.');
  const body = clean(c.body.body, 1000); if (!body) throw bad('Escreva uma mensagem.');
  run('INSERT INTO messages(item_id,buyer_id,sender_id,body,created_at) VALUES(?,?,?,?,?)', +itemId, +buyerId, u.id, body, now()); return { ok: true };
});

/* --- saldo e saques --- */
R('GET', '/api/withdrawals', async (c) => { const u = needUser(c); return { list: q('SELECT * FROM withdrawals WHERE user_id=? ORDER BY id DESC LIMIT 50', u.id).map((w) => ({ ...w, amount: reais(w.amount), fee: reais(w.fee) })) }; });
R('POST', '/api/withdrawals', async (c) => {
  const u = needUser(c); limit('wd:' + u.id, 10, 3600e3);
  if (CFG.requireVerified && !u.verified) throw new HttpError(403, 'Seu perfil de vendedor ainda não foi verificado. Fale com o suporte para validar sua identidade e liberar saques.');
  const type = c.body.type === 'turbo' ? 'turbo' : 'normal'; const amount = Math.round(Number(c.body.amount) * 100); const pix = clean(c.body.pix_key, 120);
  if (pix.length < 5) throw bad('Informe a chave Pix.'); if (!(amount >= 1000)) throw bad('Saque mínimo: R$ 10,00.');
  const fee = type === 'turbo' ? CFG.turboFee : 0;
  tx(() => {
    if (balanceOf(u.id).available < amount) throw bad('Saldo disponível insuficiente.');
    if (amount <= fee) throw bad('O valor precisa ser maior que a taxa do Pix Turbo.');
    const w = run('INSERT INTO withdrawals(user_id,amount,fee,pix_key,type,created_at) VALUES(?,?,?,?,?,?)', u.id, amount, fee, pix, type, now());
    run("INSERT INTO ledger(user_id,order_id,amount,kind,created_at) VALUES(?,?,?,?,?)", u.id, null, -amount, 'withdrawal:' + Number(w.lastInsertRowid), now());
  });
  return { ok: true };
});

/* --- ADMIN --- */
R('GET', '/api/admin/overview', async (c) => {
  needAdmin(c);
  const one = (s, ...p) => q1(s, ...p).n;
  return { users: one('SELECT COUNT(*) n FROM users'), items: one("SELECT COUNT(*) n FROM items WHERE status='active'"),
    orders_open: one("SELECT COUNT(*) n FROM orders WHERE status IN ('paid','delivered')"), disputes: one("SELECT COUNT(*) n FROM disputes WHERE status='open'"),
    withdrawals: one("SELECT COUNT(*) n FROM withdrawals WHERE status='pending'"), gmv: reais(q1("SELECT COALESCE(SUM(price),0) n FROM orders WHERE status='completed'").n),
    fees: reais(q1("SELECT COALESCE(SUM(fee),0) n FROM orders WHERE status='completed'").n), held: reais(q1("SELECT COALESCE(SUM(price),0) n FROM orders WHERE status IN ('paid','delivered','disputed')").n),
    owed: reais(q1('SELECT COALESCE(SUM(amount),0) n FROM ledger').n), mp: mpOn(), google: !!(CFG.googleId && CFG.googleSecret) };
});
R('GET', '/api/admin/orders', async (c) => { needAdmin(c); return { orders: q("SELECT * FROM orders WHERE status!='cancelled' ORDER BY id DESC LIMIT 200").map((o) => orderOut(o, 0)) }; });
R('GET', '/api/admin/users', async (c) => { needAdmin(c); return { users: q('SELECT * FROM users ORDER BY id DESC LIMIT 300').map((u) => ({ ...publicUser(u), banned: !!u.banned, created_at: u.created_at, sales: sellerStats(u.id).vendas, google: !!u.google_id })) }; });
R('GET', '/api/admin/items', async (c) => { needAdmin(c); return { items: q("SELECT i.*, u.name sname FROM items i JOIN users u ON u.id=i.seller_id WHERE i.status!='removed' ORDER BY i.id DESC LIMIT 300").map((r) => ({ ...itemOut(r, false), seller_name: r.sname, featured: !!r.featured })) }; });
R('GET', '/api/admin/disputes', async (c) => {
  needAdmin(c);
  return { disputes: q('SELECT d.*, o.code, o.title, o.price, o.id oid FROM disputes d JOIN orders o ON o.id=d.order_id ORDER BY (d.status=\'open\') DESC, d.id DESC LIMIT 100').map((d) => ({ id: d.id, order_id: d.oid, code: d.code, title: d.title, price: reais(d.price), reason: d.reason, status: d.status, note: d.note, created_at: d.created_at,
    proof: q1('SELECT delivery_proof p FROM orders WHERE id=?', d.oid).p, thread: (() => { const o = q1('SELECT item_id,buyer_id FROM orders WHERE id=?', d.oid); return q('SELECT sender_id, body, created_at FROM messages WHERE item_id=? AND buyer_id=? ORDER BY id LIMIT 60', o.item_id, o.buyer_id); })() })) };
});
R('POST', '/api/admin/disputes/(\\d+)/decide', async (c, id) => {
  needAdmin(c); const d = q1('SELECT * FROM disputes WHERE id=?', +id); if (!d || d.status !== 'open') throw bad('Disputa não está aberta.');
  const o = q1('SELECT * FROM orders WHERE id=?', d.order_id); const ck = q1('SELECT * FROM checkouts WHERE id=?', o.checkout_id); const note = clean(c.body.note, 400);
  if (c.body.decision === 'refund') {
    if (ck.mp_payment_id) await mp('POST', `/v1/payments/${ck.mp_payment_id}/refunds`, { amount: reais(o.price) }, 'refund-' + o.id);
    tx(() => { run("UPDATE orders SET status='refunded' WHERE id=?", o.id); run("UPDATE disputes SET status='refunded', note=?, decided_at=? WHERE id=?", note, now(), d.id); });
  } else if (c.body.decision === 'release') {
    releaseOrder(o); run("UPDATE disputes SET status='released', note=?, decided_at=? WHERE id=?", note, now(), d.id);
  } else throw bad('Decisão inválida.');
  return { ok: true };
});
R('GET', '/api/admin/withdrawals', async (c) => { needAdmin(c); return { list: q('SELECT w.*, u.name, u.email, u.verified FROM withdrawals w JOIN users u ON u.id=w.user_id ORDER BY (w.status=\'pending\') DESC, w.id DESC LIMIT 200').map((w) => ({ ...w, amount: reais(w.amount), fee: reais(w.fee), pay: reais(w.amount - w.fee) })) }; });
R('POST', '/api/admin/withdrawals/(\\d+)/decide', async (c, id) => {
  needAdmin(c); const w = q1('SELECT * FROM withdrawals WHERE id=?', +id); if (!w || w.status !== 'pending') throw bad('Saque já decidido.');
  if (c.body.decision === 'paid') run("UPDATE withdrawals SET status='paid', decided_at=? WHERE id=?", now(), w.id);
  else if (c.body.decision === 'reject') tx(() => { run("UPDATE withdrawals SET status='rejected', decided_at=? WHERE id=?", now(), w.id); run('INSERT INTO ledger(user_id,order_id,amount,kind,created_at) VALUES(?,?,?,?,?)', w.user_id, null, w.amount, 'withdrawal_refund:' + w.id, now()); });
  else throw bad('Decisão inválida.');
  return { ok: true };
});
R('POST', '/api/admin/users/(\\d+)/flag', async (c, id) => {
  const me = needAdmin(c); const u = q1('SELECT * FROM users WHERE id=?', +id); if (!u) throw new HttpError(404, 'Usuário não encontrado.');
  const f = c.body.flag, v = c.body.value ? 1 : 0;
  if (!['verified', 'banned'].includes(f)) throw bad('Ação inválida.'); if (f === 'banned' && u.id === me.id) throw bad('Você não pode banir a si mesmo.');
  run(`UPDATE users SET ${f}=? WHERE id=?`, v, u.id); if (f === 'banned' && v) run('DELETE FROM sessions WHERE user_id=?', u.id); return { ok: true };
});
R('POST', '/api/admin/items/(\\d+)/flag', async (c, id) => {
  needAdmin(c); const it = q1('SELECT * FROM items WHERE id=?', +id); if (!it) throw new HttpError(404, 'Anúncio não encontrado.');
  if (c.body.flag === 'featured') run('UPDATE items SET featured=? WHERE id=?', c.body.value ? 1 : 0, it.id);
  else if (c.body.flag === 'status' && ['active', 'paused', 'removed'].includes(c.body.value)) run('UPDATE items SET status=? WHERE id=?', c.body.value, it.id);
  else throw bad('Ação inválida.'); return { ok: true };
});
R('GET', '/api/admin/log', async (c) => { needAdmin(c); return { log: q('SELECT * FROM webhook_log ORDER BY id DESC LIMIT 60') }; });

/* retorno do Mercado Pago (cartão/boleto) */
R('GET', '/retorno', async (c) => { const ok = (c.url.searchParams.get('ok') || '').replace(/[^A-Z0-9]/g, ''); c.redirect = ok ? `/?pago=${ok}#/comprador` : '/?falha=1#/comprador'; });

/* ------------------------- HTTP ------------------------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'" };

function readBody(req, max = 4 * 1024 * 1024) {
  return new Promise((res, rej) => {
    let n = 0; const ch = [];
    req.on('data', (d) => { n += d.length; if (n > max) { rej(new HttpError(413, 'Arquivo muito grande.')); req.destroy(); } else ch.push(d); });
    req.on('end', () => { const t = Buffer.concat(ch).toString(); if (!t) return res({}); try { res(JSON.parse(t)); } catch { rej(bad('JSON inválido.')); } });
    req.on('error', rej);
  });
}
function serveFile(res, file, extra = {}) {
  fs.readFile(file, (e, buf) => {
    if (e) { res.writeHead(404, SEC_HEADERS); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', ...SEC_HEADERS, ...extra }); res.end(buf);
  });
}
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, CFG.baseUrl);
  const ip = (CFG.trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '?';
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (url.pathname.startsWith('/uploads/')) {
        const f = path.join(UPLOAD_DIR, path.basename(url.pathname)); if (!/\.(png|jpg|webp)$/.test(f)) { res.writeHead(404); return res.end(); }
        return serveFile(res, f, { 'Cache-Control': 'public, max-age=31536000, immutable' });
      }
      const route0 = routes.find(([m, re]) => m === 'GET' && re.test(url.pathname));
      if (!route0) {
        const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        const f = path.normalize(path.join(__dirname, 'public', rel));
        if (!f.startsWith(path.join(__dirname, 'public') + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404, SEC_HEADERS); return res.end('Não encontrado'); }
        return serveFile(res, f, { 'Cache-Control': 'no-cache' });
      }
    }
    const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
    if (!route) throw new HttpError(404, 'Rota não encontrada.');
    const isWebhook = url.pathname === '/api/webhook/mercadopago';
    if (req.method === 'POST' && !isWebhook && req.headers['x-requested-with'] !== 'cherry') throw new HttpError(403, 'Requisição bloqueada.');
    const c = { req, res, url, ip, body: req.method === 'POST' ? await readBody(req) : {}, user: userFromReq(req), setCookie: null, setCookie2: null, redirect: null };
    const out = await route[2](c, ...route[1].exec(url.pathname).slice(1));
    const headers = { ...SEC_HEADERS, 'Cache-Control': 'no-store' };
    const cookies = [c.setCookie, c.setCookie2].filter(Boolean); if (cookies.length) headers['Set-Cookie'] = cookies;
    if (c.redirect) { res.writeHead(302, { ...headers, Location: c.redirect }); return res.end(); }
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(out === undefined ? { ok: true } : out));
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    res.writeHead(status, { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: status === 500 ? 'Erro interno. Tente novamente.' : e.message }));
  }
});
server.listen(CFG.port, () => {
  console.log(`\n🍒 Cherry Trades rodando em ${CFG.baseUrl}  (porta ${CFG.port})`);
  console.log(`   Google: ${CFG.googleId ? 'ligado' : 'DESLIGADO (falta GOOGLE_CLIENT_ID/SECRET)'}  ·  Mercado Pago: ${mpOn() ? 'ligado' : 'DESLIGADO (falta MP_ACCESS_TOKEN)'}  ·  Admin: ${CFG.adminEmail || 'NÃO configurado'}\n`);
});
module.exports = { server, db, runJobs };
