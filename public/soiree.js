// Nom de soirée et code (partagés par l'affichage et la télécommande). Même règle de nettoyage que le serveur.
const normName = (v) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 24).replace(/-+$/, '');
const validName = (n) => /^[a-z0-9-]{2,24}$/.test(n);
const validPin = (p) => /^\d{4}$/.test(p);

function currentSoiree() {
  const n = normName(new URLSearchParams(location.search).get('s'));
  return validName(n) ? n : null;
}

function rememberSoiree(name) { try { localStorage.setItem('blindtest-soiree', name); } catch {} }
function lastSoiree() { try { return localStorage.getItem('blindtest-soiree') || ''; } catch { return ''; } }

// Le code d'une soirée est mémorisé dans ce navigateur seulement (la télécommande n'a pas à le retaper).
function getPin(name) { try { return localStorage.getItem(`blindtest-pin-${name}`) || ''; } catch { return ''; } }
function setPin(name, pin) { try { localStorage.setItem(`blindtest-pin-${name}`, pin); } catch {} }
function clearPin(name) { try { localStorage.removeItem(`blindtest-pin-${name}`); } catch {} }

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

function pinInput() {
  return el('input', {
    type: 'password', inputMode: 'numeric', pattern: '[0-9]*', maxLength: 4, autocomplete: 'off',
    placeholder: 'Code à 4 chiffres', title: 'Code à 4 chiffres',
  });
}

// Écran « Nom de la soirée » : mène à l'affichage (sans code) ou à la télécommande (avec code).
function showChooser(root) {
  const input = el('input', { type: 'text', placeholder: 'Nom de la soirée (ex. vendredi)', maxLength: 40, autocomplete: 'off', value: lastSoiree() });
  const pin = pinInput();
  const err = el('div', { className: 'err' });

  const checkName = () => {
    const name = normName(input.value);
    if (validName(name)) return name;
    err.textContent = 'Le nom doit faire 2 à 24 lettres ou chiffres.';
  };
  const remote = el('button', { className: 'btn', textContent: '🎛 Télécommande' });
  const screen = el('button', { className: 'btn', textContent: '📺 Écran' });
  remote.onclick = () => {
    const name = checkName();
    if (!name) return;
    if (!validPin(pin.value)) { err.textContent = 'Le code doit faire 4 chiffres.'; return; }
    rememberSoiree(name);
    setPin(name, pin.value);
    location.href = `controle?s=${encodeURIComponent(name)}`;
  };
  screen.onclick = () => {
    const name = checkName();
    if (!name) return;
    rememberSoiree(name);
    location.href = `./?s=${encodeURIComponent(name)}`;
  };
  for (const f of [input, pin]) f.addEventListener('keydown', (e) => e.key === 'Enter' && remote.click());

  root.replaceChildren(el('div', { className: 'login' },
    el('h1', {}, 'Blindtest'),
    input, pin, err,
    el('div', { className: 'bar' }, remote, screen),
    el('p', { className: 'hint' },
      'Nouvelle soirée : choisis un nom et un code, la télécommande la crée. ' +
      'Soirée existante : le même code est demandé pour la piloter. L’écran n’a pas besoin de code.')));
  input.focus();
}

// Demande le code d'une soirée (télécommande sans code mémorisé, ou code refusé).
function askPin(root, soiree, error, onSubmit) {
  const pin = pinInput();
  const err = el('div', { className: 'err' }, error || '');
  const go = () => {
    if (!validPin(pin.value)) { err.textContent = 'Le code doit faire 4 chiffres.'; return; }
    setPin(soiree, pin.value);
    onSubmit(pin.value);
  };
  pin.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  root.replaceChildren(el('div', { className: 'login' },
    el('h1', {}, `Soirée « ${soiree} »`),
    pin, err,
    el('div', { className: 'bar' },
      el('button', { className: 'btn', textContent: 'Entrer', onclick: go }),
      el('a', { className: 'btn', href: './', textContent: 'Changer de soirée' })),
    el('p', { className: 'hint' }, 'Soirée existante : entre son code. Nouvelle soirée : ce code deviendra le sien.')));
  pin.focus();
}
