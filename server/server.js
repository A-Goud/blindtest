// Scores de blindtest : pages statiques + état des équipes + flux temps réel (SSE).
// Lecture publique (écran du bar) ; toute modification exige le jeton de contrôle.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(HERE, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const TOKEN_FILE = path.join(DATA_DIR, 'token.txt');
const PORT = Number(process.env.PORT) || 3100;
const HOST = process.env.HOST || '127.0.0.1';

const MAX_TEAMS = 12;
const MAX_HISTORY = 50;
const MAX_POINTS = 1000;
const PALETTE = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#a855f7', '#14b8a6', '#ec4899', '#84cc16', '#f97316', '#06b6d4', '#6366f1', '#e11d48'];

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- Jeton de contrôle ----------
function loadToken() {
  if (process.env.CONTROL_TOKEN) return process.env.CONTROL_TOKEN;
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (t) return t;
  } catch {}
  const t = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(TOKEN_FILE, t + '\n', { mode: 0o600 });
  return t;
}
const TOKEN = loadToken();

function tokenOk(given) {
  if (typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

// ---------- État ----------
const defaultTeams = () =>
  ['Équipe 1', 'Équipe 2', 'Équipe 3', 'Équipe 4'].map((name, i) => ({ id: i + 1, name, color: PALETTE[i], score: 0 }));

let state = { teams: defaultTeams(), hidden: false, nextId: 5, rev: 0 };
let history = []; // instantanés {teams, hidden, label} pour « annuler »
let lastEvent = null; // dernier changement de points, pour animer l'affichage

try {
  const saved = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  if (Array.isArray(saved.teams) && saved.teams.length) {
    state = { teams: saved.teams, hidden: !!saved.hidden, nextId: saved.nextId || 100, rev: saved.rev || 0 };
  }
} catch {}

let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = STATE_FILE + '.tmp';
    try {
      fs.writeFileSync(tmp, JSON.stringify(state));
      fs.renameSync(tmp, STATE_FILE);
    } catch (e) {
      console.error('Sauvegarde impossible :', e.message);
    }
  }, 150);
}

const publicState = () => ({ ...state, event: lastEvent, canUndo: history.length > 0 });

// ---------- Flux temps réel ----------
const clients = new Set();
function broadcast() {
  state.rev++;
  persist();
  const data = `data: ${JSON.stringify(publicState())}\n\n`;
  for (const res of clients) res.write(data);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 25_000).unref();

// ---------- Actions (partagées par l'API JSON et les URL Stream Deck) ----------
class ActionError extends Error {}

function snapshot(label) {
  history.push({ label, teams: JSON.parse(JSON.stringify(state.teams)), hidden: state.hidden });
  if (history.length > MAX_HISTORY) history.shift();
}

// Une équipe se désigne par son numéro d'affichage (1 = première de la liste) : plus pratique
// pour une touche Stream Deck que l'identifiant interne, qui change si on supprime des équipes.
function findTeam(p) {
  if (p.id !== undefined) {
    const t = state.teams.find((x) => x.id === Number(p.id));
    if (t) return t;
  }
  const n = Number(p.team);
  if (Number.isInteger(n) && n >= 1 && n <= state.teams.length) return state.teams[n - 1];
  throw new ActionError('Équipe introuvable');
}

const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
const cleanColor = (s) => (/^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null);

const actions = {
  add(p) {
    const t = findTeam(p);
    const pts = Number(p.points ?? 1);
    if (!Number.isInteger(pts) || pts === 0 || Math.abs(pts) > MAX_POINTS) throw new ActionError('Points invalides');
    snapshot(`${pts > 0 ? '+' : ''}${pts} ${t.name}`);
    t.score += pts;
    lastEvent = { team: t.id, points: pts, at: Date.now() };
  },
  set(p) {
    const t = findTeam(p);
    const v = Number(p.score);
    if (!Number.isInteger(v) || Math.abs(v) > 100000) throw new ActionError('Score invalide');
    snapshot(`${t.name} = ${v}`);
    t.score = v;
    lastEvent = { team: t.id, points: 0, at: Date.now() };
  },
  undo() {
    const h = history.pop();
    if (!h) throw new ActionError('Rien à annuler');
    state.teams = h.teams;
    state.hidden = h.hidden;
    lastEvent = null;
  },
  reset() {
    snapshot('Remise à zéro');
    for (const t of state.teams) t.score = 0;
    lastEvent = null;
  },
  hide() { state.hidden = true; },
  show() { state.hidden = false; },
  toggle() { state.hidden = !state.hidden; },
  addTeam(p) {
    if (state.teams.length >= MAX_TEAMS) throw new ActionError(`${MAX_TEAMS} équipes maximum`);
    snapshot('Nouvelle équipe');
    const id = state.nextId++;
    state.teams.push({
      id,
      name: cleanName(p.name) || `Équipe ${state.teams.length + 1}`,
      color: cleanColor(p.color) || PALETTE[(id - 1) % PALETTE.length],
      score: 0,
    });
  },
  editTeam(p) {
    const t = findTeam(p);
    snapshot(`Modification ${t.name}`);
    if (p.name !== undefined) t.name = cleanName(p.name) || t.name;
    if (p.color !== undefined) t.color = cleanColor(p.color) || t.color;
  },
  removeTeam(p) {
    const t = findTeam(p);
    if (state.teams.length <= 1) throw new ActionError('Il faut au moins une équipe');
    snapshot(`Suppression ${t.name}`);
    state.teams = state.teams.filter((x) => x !== t);
  },
};

function run(action, params) {
  const fn = Object.hasOwn(actions, action) ? actions[action] : null;
  if (!fn) throw new ActionError('Action inconnue');
  fn(params);
  broadcast();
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
      if (size > 10_000) { reject(new ActionError('Requête trop grosse')); req.destroy(); return; }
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

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const { pathname } = url;

  try {
    if (pathname === '/api/state' && req.method === 'GET') return send(res, 200, publicState());

    if (pathname === '/api/events' && req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
        ...SECURITY,
      });
      res.write(`retry: 2000\ndata: ${JSON.stringify(publicState())}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }

    // Contrôle : GET (touches Stream Deck « ouvrir une URL ») ou POST JSON.
    //   /api/do?token=…&action=add&team=2&points=3
    if (pathname === '/api/do' && (req.method === 'GET' || req.method === 'POST')) {
      let params = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') {
        const raw = await readBody(req);
        if (raw) {
          try { params = { ...params, ...JSON.parse(raw) }; } catch { throw new ActionError('JSON invalide'); }
        }
      }
      const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (!tokenOk(bearer || params.token)) return send(res, 401, { error: 'Jeton invalide' });
      run(String(params.action), params);
      return send(res, 200, { ok: true, state: publicState() });
    }

    if (pathname === '/api/auth' && req.method === 'POST') {
      const raw = await readBody(req);
      let given = '';
      try { given = JSON.parse(raw).token; } catch {}
      return tokenOk(given) ? send(res, 200, { ok: true }) : send(res, 401, { error: 'Jeton invalide' });
    }

    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    send(res, 405, { error: 'Méthode non autorisée' });
  } catch (e) {
    if (e instanceof ActionError) return send(res, 400, { error: e.message });
    console.error(e);
    send(res, 500, { error: 'Erreur serveur' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Blindtest : http://${HOST}:${PORT}`);
  console.log(`Télécommande : http://${HOST}:${PORT}/controle#token=${TOKEN}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try { fs.writeFileSync(STATE_FILE, JSON.stringify(state)); } catch {}
    process.exit(0);
  });
}
