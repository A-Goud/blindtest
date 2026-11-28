// Télécommande : gros boutons pour ajouter des points, utilisable au téléphone.
const app = document.getElementById('app');
const STEPS = [-1, 1, 2, 5];
let token = '';
let state = null;
let toastTimer;

try {
  const m = location.hash.match(/token=([^&]+)/);
  if (m) {
    token = decodeURIComponent(m[1]);
    localStorage.setItem('blindtest-token', token);
    history.replaceState(null, '', location.pathname); // le jeton ne reste pas dans l'URL
  } else {
    token = localStorage.getItem('blindtest-token') || '';
  }
} catch {}

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else el[k] = v;
  }
  el.append(...kids.flat().filter((x) => x != null));
  return el;
};

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), 2500);
}

async function act(action, params = {}) {
  try {
    const r = await fetch('api/do', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, ...params }),
    });
    const j = await r.json();
    if (r.status === 401) { token = ''; try { localStorage.removeItem('blindtest-token'); } catch {} return login('Jeton refusé.'); }
    if (!r.ok) return toast(j.error || 'Erreur');
    state = j.state;
    draw();
  } catch {
    toast('Serveur injoignable');
  }
}

function login(error = '') {
  const input = h('input', { type: 'password', placeholder: 'Jeton de contrôle', autocomplete: 'current-password' });
  const err = h('div', { class: 'err' }, error);
  const go = async () => {
    token = input.value.trim();
    const r = await fetch('api/auth', { method: 'POST', body: JSON.stringify({ token }) }).catch(() => null);
    if (r && r.ok) { try { localStorage.setItem('blindtest-token', token); } catch {} start(); }
    else err.textContent = r ? 'Jeton refusé.' : 'Serveur injoignable.';
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  app.replaceChildren(h('div', { class: 'login' }, h('h1', {}, 'Télécommande'), input, err, h('button', { class: 'btn', onclick: go }, 'Entrer')));
  input.focus();
}

function draw() {
  if (!state) return;
  const open = document.querySelector('details')?.open;

  const teams = state.teams.map((t, i) =>
    h('section', { class: 'team', style: `--c:${t.color}` },
      h('div', { class: 'head' }, h('span', { class: 'tname' }, `${i + 1}. ${t.name}`), h('span', { class: 'tscore' }, t.score)),
      h('div', { class: 'pts' }, STEPS.map((n) =>
        h('button', { class: n > 0 ? 'plus' : 'minus', onclick: () => act('add', { id: t.id, points: n }) }, n > 0 ? `+${n}` : `−${-n}`)))));

  const manage = h('details', { open: !!open },
    h('summary', {}, 'Gérer les équipes'),
    state.teams.map((t) => {
      const name = h('input', { type: 'text', value: t.name, maxLength: 24, 'aria-label': 'Nom' });
      const color = h('input', { type: 'color', value: t.color, 'aria-label': 'Couleur' });
      const save = () => act('editTeam', { id: t.id, name: name.value, color: color.value });
      name.addEventListener('change', save);
      color.addEventListener('change', save);
      return h('div', { class: 'edit' }, color, name,
        h('button', { class: 'btn danger', onclick: () => confirm(`Supprimer « ${t.name} » ?`) && act('removeTeam', { id: t.id }) }, '✕'));
    }),
    h('div', { class: 'bar' },
      h('button', { class: 'btn', onclick: () => act('addTeam') }, '+ Ajouter une équipe'),
      h('button', { class: 'btn danger', onclick: () => confirm('Remettre tous les scores à zéro ?') && act('reset') }, 'Scores à zéro')));

  app.replaceChildren(h('div', { class: 'remote' },
    h('h1', {}, 'Télécommande', h('a', { href: './', target: '_blank', rel: 'noopener' }, 'Ouvrir l’affichage ↗')),
    h('div', { class: 'bar' },
      h('button', { class: 'btn', disabled: !state.canUndo, onclick: () => act('undo') }, '↶ Annuler'),
      h('button', { class: 'btn', onclick: () => act('toggle') }, state.hidden ? '👁 Révéler les scores' : '🙈 Masquer les scores')),
    teams, manage));
}

let es;
function start() {
  es?.close();
  es = new EventSource('api/events');
  es.onmessage = (m) => {
    state = JSON.parse(m.data);
    // Ne pas reconstruire l'écran pendant la saisie d'un nom.
    if (!(document.activeElement && document.activeElement.matches('input[type=text]'))) draw();
  };
}

if (token) start(); else login();
