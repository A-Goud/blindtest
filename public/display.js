// Affichage plein écran : classement trié, animé quand les points changent.
const rowsEl = document.getElementById('rows');
const statusEl = document.getElementById('status');
const nodes = new Map(); // id d'équipe -> élément
let lastEventAt = 0;

function render(state) {
  const sorted = [...state.teams].sort((a, b) => b.score - a.score);
  const top = sorted[0]?.score;

  // FLIP : mémoriser les positions, réordonner, puis animer le déplacement.
  const before = new Map();
  for (const [id, el] of nodes) before.set(id, el.getBoundingClientRect().top);

  const seen = new Set();
  sorted.forEach((t, i) => {
    seen.add(t.id);
    let el = nodes.get(t.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'row';
      el.innerHTML = '<div class="rank"></div><div class="name"></div><div class="score"></div>';
      nodes.set(t.id, el);
    }
    el.style.setProperty('--c', t.color);
    el.children[0].textContent = i + 1;
    el.children[1].textContent = t.name;
    const score = el.children[2];
    score.textContent = state.hidden ? '?' : t.score;
    score.classList.toggle('mystery', state.hidden);
    el.classList.toggle('first', !state.hidden && t.score === top && top > 0);
    rowsEl.appendChild(el); // appendChild déplace l'élément : l'ordre du DOM suit le classement
  });
  for (const [id, el] of nodes) if (!seen.has(id)) { el.remove(); nodes.delete(id); }

  for (const [id, el] of nodes) {
    const was = before.get(id);
    if (was === undefined) continue;
    const delta = was - el.getBoundingClientRect().top;
    if (delta) el.animate([{ transform: `translateY(${delta}px)` }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  const ev = state.event;
  if (ev && ev.at !== lastEventAt) {
    lastEventAt = ev.at;
    const el = nodes.get(ev.team);
    if (el && Date.now() - ev.at < 3000) {
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      if (ev.points && !state.hidden) {
        const g = document.createElement('div');
        g.className = 'gain' + (ev.points < 0 ? ' neg' : '');
        g.textContent = (ev.points > 0 ? '+' : '') + ev.points;
        el.appendChild(g);
        setTimeout(() => g.remove(), 1700);
      }
    }
  }
}

const soiree = currentSoiree();

function connect() {
  const es = new EventSource(`api/events?s=${encodeURIComponent(soiree)}`);
  es.onmessage = (m) => {
    statusEl.className = 'status';
    statusEl.lastChild.textContent = 'en direct';
    render(JSON.parse(m.data));
  };
  es.onerror = () => {
    statusEl.className = 'status off';
    statusEl.lastChild.textContent = 'reconnexion…';
  };
}

// La soirée est créée par la télécommande : tant qu'elle n'existe pas, on attend.
async function waitThenConnect() {
  for (;;) {
    try {
      const r = await fetch(`api/state?s=${encodeURIComponent(soiree)}`);
      if (r.ok) { rowsEl.replaceChildren(); return connect(); }
      if (r.status !== 404) break;
    } catch {}
    if (!rowsEl.firstChild) {
      const p = document.createElement('p');
      p.className = 'wait';
      p.textContent = `En attente de la télécommande pour « ${soiree} »…`;
      rowsEl.append(p);
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
  statusEl.className = 'status off';
  statusEl.lastChild.textContent = 'erreur';
}

if (!soiree) {
  document.querySelector('.board').remove();
  statusEl.remove();
  document.getElementById('gear').remove();
  showChooser(document.body);
} else {
  rememberSoiree(soiree);
  document.getElementById('gear').href = `controle?s=${encodeURIComponent(soiree)}`;
  waitThenConnect();
}

// Fait apparaître l'engrenage (lien vers la télécommande) 3 s après le dernier mouvement.
let idle;
for (const type of ['mousemove', 'touchstart', 'keydown']) {
  addEventListener(type, () => {
    document.body.classList.add('active');
    clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.remove('active'), 3000);
  }, { passive: true });
}
