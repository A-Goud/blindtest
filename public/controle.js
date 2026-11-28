// Télécommande : gros boutons pour ajouter des points, utilisable au téléphone.
const app = document.getElementById('app');
const DEFAULT_STEPS = [-1, 1, 2, 5];
const soiree = currentSoiree();

// Montants des 4 boutons : réglage propre à ce téléphone (navigateur), pas à la soirée.
const validStep = (n) => Number.isInteger(n) && n !== 0 && Math.abs(n) <= 1000;
function loadSteps() {
  try {
    const s = JSON.parse(localStorage.getItem('blindtest-steps'));
    if (Array.isArray(s) && s.length === 4 && s.every(validStep)) return s;
  } catch {}
  return [...DEFAULT_STEPS];
}
function saveSteps() { try { localStorage.setItem('blindtest-steps', JSON.stringify(steps)); } catch {} }
let steps = loadSteps();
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

const stepButtons = (t) => steps.map((n) =>
  h('button', { class: n > 0 ? 'plus' : 'minus', onclick: () => act('add', { id: t.id, points: n }) }, n > 0 ? `+${n}` : `−${-n}`));

// Toucher le score le remplace par un champ : Entrée ou un tap ailleurs valide, Échap annule.
function editScore(btn, t) {
  const input = h('input', { type: 'number', class: 'tscore-input', value: t.score, step: 1, inputMode: 'numeric', title: `Score de ${t.name}` });
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const v = Number(input.value);
    if (input.value.trim() === '' || !Number.isInteger(v) || Math.abs(v) > 100000) { toast('Score invalide (entier, 100 000 au maximum)'); return draw(); }
    if (v === t.score) return draw();
    act('set', { id: t.id, score: v });
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { done = true; draw(); }
  });
  input.addEventListener('blur', commit);
  btn.replaceWith(input);
  input.focus();
  input.select();
}

function draw() {
  if (!state) return;
  const open = [...document.querySelectorAll('details')].map((d) => d.open);

  const teams = state.teams.map((t, i) =>
    h('section', { class: 'team', style: `--c:${t.color}` },
      h('div', { class: 'head' },
        h('span', { class: 'tname' }, `${i + 1}. ${t.name}`),
        h('button', { class: 'tscore', title: 'Toucher pour fixer le score', onclick: (e) => editScore(e.currentTarget, t) }, t.score)),
      h('div', { class: 'pts' }, stepButtons(t))));

  const stepsBox = h('details', { open: !!open[1] },
    h('summary', {}, 'Montants des boutons'),
    h('p', { class: 'hint' }, 'Points ajoutés par chacun des 4 boutons (négatif pour en retirer). Réglage propre à ce téléphone.'),
    h('div', { class: 'edit' }, steps.map((n, i) => {
      const input = h('input', { type: 'number', value: n, step: 1, inputMode: 'numeric', title: `Bouton ${i + 1}` });
      input.addEventListener('change', () => {
        const v = Number(input.value);
        if (input.value.trim() === '' || !validStep(v)) { toast('Entier non nul, 1000 au maximum'); input.value = steps[i]; return; }
        steps[i] = v;
        saveSteps();
        // Mise à jour des boutons sans reconstruire la page, pour ne pas perdre le champ suivant.
        document.querySelectorAll('.pts').forEach((c, k) => state.teams[k] && c.replaceChildren(...stepButtons(state.teams[k])));
      });
      return input;
    })),
    h('div', { class: 'bar' }, h('button', { class: 'btn', onclick: () => { steps = [...DEFAULT_STEPS]; saveSteps(); draw(); } }, 'Valeurs par défaut')));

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
  const links = h('details', { open: !!open[2] },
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
    teams, manage, stepsBox, links));
}

function start() {
  es?.close();
  es = new EventSource(`api/events?s=${encodeURIComponent(soiree)}`);
  es.onmessage = (m) => {
    state = JSON.parse(m.data);
    // Ne pas reconstruire l'écran pendant la saisie d'un nom, d'un score ou d'un montant.
    if (!(document.activeElement && document.activeElement.matches('input[type=text], input[type=number]'))) draw();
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
