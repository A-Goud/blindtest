# Mise en ligne

## En bref (script)

Depuis le poste de dev, copier le projet sur le VPS (sans `data/`), puis lancer le script :

```bash
scp -r blindtest_du_goud USER@VPS:/tmp/
ssh USER@VPS 'sudo bash /tmp/blindtest_du_goud/deploy/setup.sh'
```

Le script fait les étapes 2 à 4 ci-dessous, affiche le lien de la télécommande avec le jeton, et peut être relancé pour mettre à jour (`PORT=` et `DOMAIN=` en variables si besoin). Il refuse de continuer si le port est pris et restaure le Caddyfile si la configuration devient invalide. Il reste à faire le DNS (étape 1) et la carte d'accueil (étape 6).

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

Les scores et le jeton sont conservés dans `/var/lib/blindtest` (`state.json`, `token.txt`), donc un redémarrage du serveur ne perd rien.

## 4. Caddy

Si le port 3100 est déjà pris sur le VPS, le changer dans `blindtest.service` **et** dans le Caddyfile.

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%Y%m%d-%H%M%S)
# ajouter le bloc de deploy/Caddyfile.blindtest à /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

## 5. Jeton de contrôle

Récupérer le jeton généré au premier démarrage :

```bash
sudo cat /var/lib/blindtest/token.txt
```

Ouvrir une fois `https://blindtest.potodugoud.fr/controle#token=LE_JETON` sur le téléphone : le jeton est mémorisé dans le navigateur et retiré de l'URL. Pour en imposer un, définir `Environment=CONTROL_TOKEN=...` dans le service. Pour le changer, supprimer `token.txt` et redémarrer.

## 6. Carte sur la page d'accueil

Ajouter la carte « Blindtest » à `/var/www/accueil/index.html` (déjà présente dans `accueil/index.html` du dépôt).

## À vérifier après la mise en ligne

1. `https://blindtest.potodugoud.fr` affiche le classement, pastille « en direct » verte.
2. La télécommande ajoute des points et l'écran se met à jour sans recharger.
3. Un appel sans jeton à `/api/do` renvoie 401.
4. Redémarrer le service (`systemctl restart blindtest`) : les scores sont conservés.
