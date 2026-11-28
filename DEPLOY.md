# Mise en ligne

## En bref (script)

Depuis le poste de dev, copier le projet sur le VPS (sans `data/`), puis lancer le script :

```bash
scp -r blindtest_du_goud USER@VPS:/tmp/
ssh USER@VPS 'sudo bash /tmp/blindtest_du_goud/deploy/setup.sh'
```

Le script fait les étapes 2 à 4 ci-dessous, affiche l'adresse du site, et peut être relancé pour mettre à jour (`PORT=` et `DOMAIN=` en variables si besoin). Il refuse de continuer si le port est pris et restaure le Caddyfile si la configuration devient invalide. Il reste à faire le DNS (étape 1) et la carte d'accueil (étape 6).

## Détail des étapes

Adresse prévue : `https://blindtest.potodugoud.fr` (sous-domaine, comme les autres outils). Aucune dépendance npm : Node 18+ suffit.

## 1. DNS

Créer l'enregistrement `A` (ou `AAAA`) `blindtest` vers le VPS. Caddy obtient le certificat tout seul.

## 2. Copier l'application

```bash
sudo useradd --system --home /opt/blindtest blindtest   # une seule fois
sudo mkdir -p /opt/blindtest
# depuis le poste de dev : copier package.json, server/ et public/ vers /opt/blindtest
sudo chown -R root:root /opt/blindtest
```

## 3. Service systemd

```bash
sudo cp deploy/blindtest.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now blindtest
```

Les soirées et leurs scores sont conservés dans `/var/lib/blindtest/state.json`, donc un redémarrage du serveur ne perd rien. (Les anciennes versions y laissaient aussi un `token.txt`, devenu inutile : il peut être supprimé.)

## 4. Caddy

Si le port 3100 est déjà pris sur le VPS, le changer dans `blindtest.service` **et** dans le Caddyfile.

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%Y%m%d-%H%M%S)
# ajouter le bloc de deploy/Caddyfile.blindtest à /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

## 5. Accès

Il n'y a ni jeton ni mot de passe : on ouvre `https://blindtest.potodugoud.fr`, on saisit un **nom de soirée** et on choisit « Télécommande » (qui crée la soirée) ou « Écran ». Voir le README.

## 6. Carte sur la page d'accueil

Ajouter la carte « Blindtest » à `/var/www/accueil/index.html` (déjà présente dans `accueil/index.html` du dépôt).

## À vérifier après la mise en ligne

1. `https://blindtest.potodugoud.fr` propose le choix de la soirée ; `/?s=NOM` affiche le classement, pastille « en direct » verte.
2. La télécommande (`/controle?s=NOM`) ajoute des points et l'écran se met à jour sans recharger.
3. Un nom invalide (`/api/do?s=a&action=open`) renvoie 400, une soirée inconnue 404.
4. Redémarrer le service (`systemctl restart blindtest`) : les scores sont conservés.
