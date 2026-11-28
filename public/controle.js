// Télécommande : gros boutons pour ajouter des points, utilisable au téléphone.
const app = document.getElementById('app');
const STEPS = [-1, 1, 2, 5];
const soiree = currentSoiree();
let state = null;
let pin = soiree ? getPin(soiree) : '';
let toastTimer;
let es;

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
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, s: soiree, pin, ...params }),
    });
    const j = await r.json();
    if (r.status === 403) { // code absent ou refusé : on le redemande
      es?.close();
      state = null;
      clearPin(soiree);
      pin = '';
      askPin(app, soiree, j.error, enter);
      return;
    }
    if (!r.ok) return toast(j.error || 'Erreur');
    state = j.state;
    draw();
    return j;
  } catch {
    toast('Serveur injoignable');
  }
}

const readonlyInput = (value) =>
  h('div', { class: 'edit' }, h('input', { type: 'text', value, readOnly: true, onclick: (e) => e.target.select(), 'aria-label': value }));

function draw() {
  if (!state) return;
  const open = [...document.querySelectorAll('details')].map((d) => d.open);

  const teams = state.teams.map((t, i) =>
    h('section', { class: 'team', style: `--c:${t.color}` },
      h('div', { class: 'head' }, h('span', { class: 'tname' }, `${i + 1}. ${t.name}`), h('span', { class: 'tscore' }, t.score)),
      h('div', { class: 'pts' }, STEPS.map((n) =>
        h('button', { class: n > 0 ? 'plus' : 'minus', onclick: () => act('add', { id: t.id, points: n }) }, n > 0 ? `+${n}` : `−${-n}`)))));

  const manage = h('details', { open: !!open[0] },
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

  const q = encodeURIComponent(soiree);
  const links = h('details', { open: !!open[1] },
    h('summary', {}, 'Liens (écran, Stream Deck)'),
    h('p', { class: 'hint' }, 'Adresse de l’écran du bar :'),
    readonlyInput(`${location.origin}/?s=${q}`),
    h('p', { class: 'hint' }, 'Touche Stream Deck « ouvrir une URL » (exemple : +1 à l’équipe 1). Elle contient le code : ne la partage pas.'),
    readonlyInput(`${location.origin}/api/do?s=${q}&pin=${pin}&action=add&team=1&points=1`),
    h('div', { class: 'bar' }, h('a', { class: 'btn', href: './' }, 'Changer de soirée')));

  app.replaceChildren(h('div', { class: 'remote' },
    h('h1', {}, `Télécommande · ${soiree}`, h('a', { href: `./?s=${q}`, target: '_blank', rel: 'noopener' }, 'Ouvrir l’affichage ↗')),
    h('div', { class: 'bar' },
      h('button', { class: 'btn', disabled: !state.canUndo, onclick: () => act('undo') }, '↶ Annuler'),
      h('button', { class: 'btn', onclick: () => act('toggle') }, state.hidden ? '👁 Révéler les scores' : '🙈 Masquer les scores')),
    teams, manage, links));
}

function start() {
  es?.close();
  es = new EventSource(`api/events?s=${encodeURIComponent(soiree)}`);
  es.onmessage = (m) => {
    state = JSON.parse(m.data);
    // Ne pas reconstruire l'écran pendant la saisie d'un nom.
    if (!(document.activeElement && document.activeElement.matches('input[type=text]'))) draw();
  };
}

// « open » crée la soirée si elle n'existe pas encore (avec ce code), ou vérifie le code d'une soirée
// existante ; ensuite on suit le flux en direct.
function enter(newPin) {
  if (newPin !== undefined) pin = newPin;
  if (!pin) return askPin(app, soiree, '', enter);
  act('open').then((j) => j && start());
}

if (!soiree) {
  showChooser(app);
} else {
  rememberSoiree(soiree);
  enter();
}
