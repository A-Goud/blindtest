// Scores de blindtest : pages statiques + soirées (une table de scores par nom) + flux temps réel (SSE).
// Comme les Jeux du Goud : pas de compte. Le nom de la soirée suffit pour regarder l'écran ;
// pour modifier les scores, il faut le code à 4 chiffres choisi par celui qui a créé la soirée.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(HERE, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const PORT = Number(process.env.PORT) || 3100;
const HOST = process.env.HOST || '127.0.0.1';

const MAX_TEAMS = 12;
const MAX_HISTORY = 50;
const MAX_POINTS = 1000;
const MAX_SOIREES = 100;
const SOIREE_TTL = 30 * 24 * 3600_000; // une soirée sans activité depuis 30 jours est supprimée
const LEGACY_NAME = 'blindtest'; // nom donné à la table de scores de l'ancienne version (sans soirées)
const PALETTE = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#84cc16', '#f97316', '#06b6d4', '#6366f1', '#e11d48'];

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Noms de soirée ----------
// « Vendredi Blindtest ! » -> « vendredi-blindtest ». Même règle côté navigateur (public/soiree.js).
const normName = (v) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 24).replace(/-+$/, '');
const validName = (n) => /^[a-z0-9-]{2,24}$/.test(n);

// ---------- Soirées ----------
const defaultTeams = () =>
  ['Équipe 1', 'Équipe 2', 'Équipe 3', 'Équipe 4'].map((name, i) => ({ id: i + 1, name, color: PALETTE[i], score: 0 }));

function makeSoiree(saved, touched = Date.now()) {
  const state = saved && Array.isArray(saved.teams) && saved.teams.length
    ? { teams: saved.teams, hidden: !!saved.hidden, nextId: saved.nextId || 100, rev: saved.rev || 0 }
    : { teams: defaultTeams(), hidden: false, nextId: 5, rev: 0 };
  return {
    state,
    history: [], // instantanés pour « annuler »
    lastEvent: null, // dernier changement de points, pour animer l'affichage
    clients: new Set(), // flux SSE ouverts
    touched,
    pin: saved?.pin?.salt && saved?.pin?.hash ? saved.pin : null, // { salt, hash } : jamais le code en clair
    failN: 0, failSince: 0, pinLockUntil: 0, // essais ratés sur cette soirée
  };
}

// ---------- Code PIN ----------
const PIN_RE = /^\d{4}$/;
const IP_MAX_FAILS = 5; // essais ratés par adresse et par soirée avant blocage
const IP_LOCK = 15 * 60_000;
const SOIREE_MAX_FAILS = 50; // essais ratés (toutes adresses) par heure avant blocage de la soirée
const SOIREE_LOCK = 3600_000;

const hashPin = (pin) => {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(pin, salt, 32).toString('hex') };
};
const pinMatches = (rec, pin) =>
  crypto.timingSafeEqual(crypto.scryptSync(pin, rec.salt, 32), Buffer.from(rec.hash, 'hex'));

const ipFails = new Map(); // "soirée|adresse" -> { n, until, at }
setInterval(() => {
  const now = Date.now();
  for (const [k, f] of ipFails) if (now - f.at > IP_LOCK) ipFails.delete(k);
}, 3600_000).unref();

// 4 chiffres = 10 000 combinaisons : sans limite d'essais, ce serait trouvé en quelques minutes.
function requirePin(name, s, pin, ip) {
  const now = Date.now();
  const key = `${name}|${ip}`;
  const f = ipFails.get(key) || { n: 0, until: 0, at: now };
  if (f.until > now || s.pinLockUntil > now) throw new ActionError('Trop d’essais, réessaie dans quelques minutes', 429);
  if (PIN_RE.test(pin) && pinMatches(s.pin, pin)) { ipFails.delete(key); return; }
  f.at = now;
  if (++f.n >= IP_MAX_FAILS) { f.until = now + IP_LOCK; f.n = 0; }
  ipFails.set(key, f);
  if (now - s.failSince > SOIREE_LOCK) { s.failSince = now; s.failN = 0; }
  if (++s.failN >= SOIREE_MAX_FAILS) s.pinLockUntil = now + SOIREE_LOCK;
  throw new ActionError('Code incorrect', 403);
}

const soirees = new Map(); // nom -> soirée

try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (saved.soirees && typeof saved.soirees === 'object') {
    for (const [name, s] of Object.entries(saved.soirees)) {
      if (validName(name)) soirees.set(name, makeSoiree(s, Number(s.touched) || Date.now()));
    }
  } else if (Array.isArray(saved.teams)) {
    soirees.set(LEGACY_NAME, makeSoiree(saved)); // ancien format : une seule table de scores
  }
} catch {}

let saveTimer = null;
const snapshotAll = () => ({
  soirees: Object.fromEntries([...soirees].map(([n, s]) => [n, { ...s.state, touched: s.touched, pin: s.pin }])),
});
function writeNow() {
  const tmp = STATE_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify(snapshotAll()));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) {
    console.error('Sauvegarde impossible :', e.message);
  }
}
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 150);
}

const publicState = (name, s) => ({ name, ...s.state, event: s.lastEvent, canUndo: s.history.length > 0 });

function pruneSoirees() {
  const limit = Date.now() - SOIREE_TTL;
  let n = 0;
  for (const [name, s] of soirees) {
    if (!s.clients.size && s.touched < limit) { soirees.delete(name); n++; }
  }
  if (n) persist();
}
pruneSoirees();
setInterval(pruneSoirees, 3600_000).unref();

// ---------- Flux temps réel ----------
function broadcast(name, s) {
  s.state.rev++;
  s.touched = Date.now();
  persist();
  const data = `data: ${JSON.stringify(publicState(name, s))}\n\n`;
  for (const res of s.clients) res.write(data);
}
setInterval(() => {
  for (const s of soirees.values()) for (const res of s.clients) res.write(': ping\n\n');
}, 25_000).unref();

// ---------- Actions (partagées par l'API JSON et les URL Stream Deck) ----------
class ActionError extends Error {
  constructor(message, code = 400) { super(message); this.code = code; }
}

function snapshot(s, label) {
  s.history.push({ label, teams: JSON.parse(JSON.stringify(s.state.teams)), hidden: s.state.hidden });
  if (s.history.length > MAX_HISTORY) s.history.shift();
}

// Une équipe se désigne par son numéro d'affichage (1 = première de la liste) : plus pratique
// pour une touche Stream Deck que l'identifiant interne, qui change si on supprime des équipes.
function findTeam(s, p) {
  if (p.id !== undefined) {
    const t = s.state.teams.find((x) => x.id === Number(p.id));
    if (t) return t;
  }
  const n = Number(p.team);
  if (Number.isInteger(n) && n >= 1 && n <= s.state.teams.length) return s.state.teams[n - 1];
  throw new ActionError('Équipe introuvable');
}

const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
const cleanColor = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);

const actions = {
  add(s, p) {
    const t = findTeam(s, p);
    const pts = Number(p.points ?? 1);
    if (!Number.isInteger(pts) || pts === 0 || Math.abs(pts) > MAX_POINTS) throw new ActionError('Points invalides');
    snapshot(s, `${pts > 0 ? '+' : ''}${pts} ${t.name}`);
    t.score += pts;
    s.lastEvent = { team: t.id, points: pts, at: Date.now() };
  },
  set(s, p) {
    const t = findTeam(s, p);
    const v = Number(p.score);
    if (!Number.isInteger(v) || Math.abs(v) > 100000) throw new ActionError('Score invalide');
    snapshot(s, `${t.name} = ${v}`);
    t.score = v;
    s.lastEvent = { team: t.id, points: 0, at: Date.now() };
  },
  undo(s) {
    const h = s.history.pop();
    if (!h) throw new ActionError('Rien à annuler');
    s.state.teams = h.teams;
    s.state.hidden = h.hidden;
    s.lastEvent = null;
  },
  reset(s) {
    snapshot(s, 'Remise à zéro');
    for (const t of s.state.teams) t.score = 0;
    s.lastEvent = null;
  },
  hide(s) { s.state.hidden = true; },
  show(s) { s.state.hidden = false; },
  toggle(s) { s.state.hidden = !s.state.hidden; },
  addTeam(s, p) {
    if (s.state.teams.length >= MAX_TEAMS) throw new ActionError(`${MAX_TEAMS} équipes maximum`);
    snapshot(s, 'Nouvelle équipe');
    const id = s.state.nextId++;
    s.state.teams.push({
      id,
      name: cleanName(p.name) || `Équipe ${s.state.teams.length + 1}`,
      color: cleanColor(p.color) || PALETTE[(id - 1) % PALETTE.length],
      score: 0,
    });
  },
  editTeam(s, p) {
    const t = findTeam(s, p);
    snapshot(s, `Modification ${t.name}`);
    if (p.name !== undefined) t.name = cleanName(p.name) || t.name;
    if (p.color !== undefined) t.color = cleanColor(p.color) || t.color;
  },
  removeTeam(s, p) {
    const t = findTeam(s, p);
    if (s.state.teams.length <= 1) throw new ActionError('Il faut au moins une équipe');
    snapshot(s, `Suppression ${t.name}`);
    s.state.teams = s.state.teams.filter((x) => x !== t);
  },
};

// « open » (avec un code) crée la soirée si elle n'existe pas ; c'est le seul moyen d'en créer une
// (la télécommande l'appelle à son ouverture), pour qu'une faute de frappe dans une URL ne crée pas
// de soirée fantôme.
function openSoiree(name) {
  let s = soirees.get(name);
  if (!s) {
    if (soirees.size >= MAX_SOIREES) pruneSoirees();
    if (soirees.size >= MAX_SOIREES) throw new ActionError('Trop de soirées en cours', 429);
    s = makeSoiree();
    soirees.set(name, s);
    persist();
  }
  s.touched = Date.now();
  return s;
}

function run(name, action, params, ip) {
  const pin = String(params.pin ?? '');
  if (action === 'open') {
    let s = soirees.get(name);
    if (s?.pin) {
      requirePin(name, s, pin, ip); // la soirée existe : il faut son code
    } else {
      // Nouvelle soirée (ou ancienne soirée sans code) : celui qui l'ouvre choisit le code.
      if (!PIN_RE.test(pin)) throw new ActionError('Choisis un code à 4 chiffres');
      s = openSoiree(name);
      s.pin = hashPin(pin);
      persist();
    }
    s.touched = Date.now();
    return publicState(name, s);
  }
  const s = soirees.get(name);
  if (!s) throw new ActionError('Soirée introuvable', 404);
  if (!s.pin) throw new ActionError('Soirée sans code : ouvre la télécommande pour en choisir un', 403);
  requirePin(name, s, pin, ip);
  const fn = Object.hasOwn(actions, action) ? actions[action] : null;
  if (!fn) throw new ActionError('Action inconnue');
  fn(s, params);
  broadcast(name, s);
  return publicState(name, s);
}

// ---------- HTTP ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function send(res, code, obj) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...SECURITY });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 10_000) { reject(new ActionError('Requête trop grosse', 413)); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  const route = { '/': '/index.html', '/controle': '/controle.html' }[pathname] || pathname;
  const file = path.normalize(path.join(ROOT, route));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, { error: 'Interdit' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'Introuvable' });
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache',
      ...SECURITY,
    });
    res.end(req.method === 'HEAD' ? undefined : buf);
  });
}

// Derrière Caddy, la connexion vient de 127.0.0.1 : l'adresse du visiteur est dans X-Forwarded-For.
function clientIp(req) {
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return (local && xff) || req.socket.remoteAddress || '?';
}

function soireeFrom(raw) {
  const name = normName(raw);
  if (!validName(name)) throw new ActionError('Nom de soirée invalide (2 à 24 lettres ou chiffres)');
  return name;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const { pathname } = url;

  try {
    if (pathname === '/api/state' && req.method === 'GET') {
      const name = soireeFrom(url.searchParams.get('s'));
      const s = soirees.get(name);
      if (!s) throw new ActionError('Soirée introuvable', 404);
      return send(res, 200, publicState(name, s));
    }

    if (pathname === '/api/events' && req.method === 'GET') {
      const name = soireeFrom(url.searchParams.get('s'));
      const s = soirees.get(name);
      if (!s) throw new ActionError('Soirée introuvable', 404);
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
        ...SECURITY,
      });
      res.write(`retry: 2000\ndata: ${JSON.stringify(publicState(name, s))}\n\n`);
      s.clients.add(res);
      s.touched = Date.now();
      req.on('close', () => { s.clients.delete(res); s.touched = Date.now(); });
      return;
    }

    // Contrôle : GET (touches Stream Deck « ouvrir une URL ») ou POST JSON.
    //   /api/do?s=vendredi&action=add&team=2&points=3
    if (pathname === '/api/do' && (req.method === 'GET' || req.method === 'POST')) {
      let params = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') {
        const raw = await readBody(req);
        if (raw) {
          try { params = { ...params, ...JSON.parse(raw) }; } catch { throw new ActionError('JSON invalide'); }
        }
      }
      const name = soireeFrom(params.s);
      return send(res, 200, { ok: true, state: run(name, String(params.action), params, clientIp(req)) });
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    send(res, 405, { error: 'Méthode non autorisée' });
  } catch (e) {
    if (e instanceof ActionError) return send(res, e.code, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Erreur serveur' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Blindtest : http://${HOST}:${PORT}  (${soirees.size} soirée(s) en mémoire)`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    writeNow();
    process.exit(0);
  });
}
