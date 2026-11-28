#!/usr/bin/env bash
# Installe ou met à jour le blindtest sur le VPS (Debian/Ubuntu, Node 18+ et Caddy déjà installés).
# À lancer en root depuis le dossier du projet copié sur le VPS. Peut être relancé sans danger :
# les scores et le jeton (/var/lib/blindtest) ne sont jamais touchés.
#
# Usage : sudo PORT=3200 bash deploy/setup.sh
#   variables facultatives : DOMAIN=blindtest.potodugoud.fr  PORT=3100 (à changer s'il est pris)
set -euo pipefail

DOMAIN="${DOMAIN:-blindtest.potodugoud.fr}"
PORT="${PORT:-3100}"
APP=/opt/blindtest
DATA=/var/lib/blindtest
CADDYFILE=/etc/caddy/Caddyfile
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "À lancer en root (sudo)." >&2; exit 1; }
[ -f "$SRC/server/server.js" ] || { echo "server/server.js introuvable dans $SRC" >&2; exit 1; }
command -v node >/dev/null || { echo "Node.js n'est pas installé." >&2; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || { echo "Node 18 ou plus requis." >&2; exit 1; }
command -v caddy >/dev/null || { echo "Caddy n'est pas installé." >&2; exit 1; }
NODE_BIN="$(command -v node)"

# Le port ne doit pas être occupé par autre chose que notre propre service.
if ! systemctl is-active --quiet blindtest && ss -ltn "sport = :$PORT" | grep -q LISTEN; then
  echo "Le port $PORT est déjà utilisé. Relancer avec PORT=<autre port>." >&2
  exit 1
fi

# Utilisateur dédié et fichiers de l'application
id blindtest &>/dev/null || useradd --system --home "$APP" --shell /usr/sbin/nologin blindtest
install -d "$APP"
rm -rf "$APP/server" "$APP/public"
cp -r "$SRC/server" "$SRC/public" "$SRC/package.json" "$APP/"
chown -R root:root "$APP"
chmod -R u=rwX,go=rX "$APP" # le service tourne sous un autre utilisateur : il doit pouvoir lire

# Service systemd (port et chemin de node adaptés)
sed "s|^Environment=PORT=.*|Environment=PORT=$PORT|; s|^ExecStart=/usr/bin/node|ExecStart=$NODE_BIN|" \
  "$SRC/deploy/blindtest.service" > /etc/systemd/system/blindtest.service
systemctl daemon-reload
systemctl enable blindtest >/dev/null
systemctl restart blindtest

# Caddy : on ajoute le bloc une seule fois, avec sauvegarde, et on annule si la config est invalide.
if grep -qE "^${DOMAIN//./\\.}[[:space:],{]" "$CADDYFILE"; then
  echo "Caddy : $DOMAIN est déjà configuré, rien à changer."
else
  BACKUP="$CADDYFILE.bak-$(date +%Y%m%d-%H%M%S)"
  cp "$CADDYFILE" "$BACKUP"
  { echo; sed "s/blindtest\.potodugoud\.fr/$DOMAIN/; s/127\.0\.0\.1:3100/127.0.0.1:$PORT/" "$SRC/deploy/Caddyfile.blindtest" | grep -v '^#'; } >> "$CADDYFILE"
  if caddy validate --config "$CADDYFILE" >/dev/null 2>&1; then
    systemctl reload caddy
    echo "Caddy : bloc ajouté (sauvegarde : $BACKUP)."
  else
    cp "$BACKUP" "$CADDYFILE"
    echo "Caddy : configuration invalide, Caddyfile restauré. Ajoute le bloc à la main (deploy/Caddyfile.blindtest)." >&2
    exit 1
  fi
fi

# Attendre que le serveur réponde, puis afficher le jeton
for _ in $(seq 1 20); do
  curl -fsS "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1 && break
  sleep 0.5
done
curl -fsS "http://127.0.0.1:$PORT/api/state" >/dev/null || { echo "Le service ne répond pas : journalctl -u blindtest -n 30" >&2; exit 1; }

echo
echo "OK : https://$DOMAIN"
echo "Télécommande (à ouvrir une fois sur le téléphone) :"
echo "  https://$DOMAIN/controle#token=$(cat "$DATA/token.txt")"
echo "Rappel : le DNS « $DOMAIN » doit pointer vers ce serveur pour que HTTPS se mette en place."
