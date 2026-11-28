// Nom de soirée (partagé par l'affichage et la télécommande). Même règle de nettoyage que le serveur.
const normName = (v) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 24).replace(/-+$/, '');
const validName = (n) => /^[a-z0-9-]{2,24}$/.test(n);

function currentSoiree() {
  const n = normName(new URLSearchParams(location.search).get('s'));
  return validName(n) ? n : null;
}

function rememberSoiree(name) { try { localStorage.setItem('blindtest-soiree', name); } catch {} }
function lastSoiree() { try { return localStorage.getItem('blindtest-soiree') || ''; } catch { return ''; } }

// Écran « Nom de la soirée » : mène à l'affichage ou à la télécommande.
function showChooser(root) {
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'Nom de la soirée (ex. vendredi)';
  input.maxLength = 40;
  input.autocomplete = 'off';
  input.value = lastSoiree();
  const err = document.createElement('div');
  err.className = 'err';

  const go = (page) => () => {
    const name = normName(input.value);
    if (!validName(name)) { err.textContent = 'Entre 2 et 24 lettres ou chiffres.'; return; }
    rememberSoiree(name);
    location.href = `${page}?s=${encodeURIComponent(name)}`;
  };
  const screenBtn = Object.assign(document.createElement('button'), { className: 'btn', textContent: '📺 Écran' });
  const remoteBtn = Object.assign(document.createElement('button'), { className: 'btn', textContent: '🎛 Télécommande' });
  screenBtn.onclick = go('./');
  remoteBtn.onclick = go('controle');
  input.addEventListener('keydown', (e) => e.key === 'Enter' && remoteBtn.click());

  const hint = document.createElement('p');
  hint.className = 'err';
  hint.style.color = 'var(--muted)';
  hint.textContent = 'Un même nom ouvre la même table de scores : la télécommande la crée, l’écran l’affiche.';
  const title = document.createElement('h1');
  title.textContent = 'Blindtest du Goud';
  const buttons = document.createElement('div');
  buttons.className = 'bar';
  buttons.append(remoteBtn, screenBtn);

  const box = document.createElement('div');
  box.className = 'login';
  box.append(title, input, err, buttons, hint);
  root.replaceChildren(box);
  input.focus();
}
