# Blindtest du Goud

Affichage des scores d'un blindtest, avec une télécommande pour ajouter les points. Pas de dépendance.

```bash
npm start   # http://localhost:3100
```

Au premier lancement, un jeton de contrôle est généré dans `data/token.txt` et affiché dans la console avec le lien de la télécommande.

## Les trois pages

| Page | Pour qui | Rôle |
|---|---|---|
| `/` | l'écran du bar | classement trié et animé, plein écran, public |
| `/controle` | l'animateur (téléphone) | boutons −1 / +1 / +2 / +5 par équipe, annuler, masquer les scores, gérer les équipes. Demande le jeton |
| `/api/do` | le Stream Deck | actions par simple URL (voir ci-dessous) |

**Masquer les scores** remplace les points par « ? » sur l'écran : pratique pour le suspense avant le podium final. **Annuler** remonte jusqu'à 50 actions en arrière.

## Stream Deck

Chaque touche appelle une URL. Avec le plugin gratuit « API Ninja » (ou « Web Requests »), choisir une requête GET :

```
https://blindtest.potodugoud.fr/api/do?token=LE_JETON&action=add&team=1&points=1
```

| Paramètre `action` | Effet | Autres paramètres |
|---|---|---|
| `add` | ajoute (ou retire, si négatif) des points | `team` (numéro dans la liste, 1 = première), `points` (entier, défaut 1) |
| `set` | fixe un score | `team`, `score` |
| `undo` | annule la dernière action | |
| `reset` | remet tous les scores à zéro | |
| `hide` / `show` / `toggle` | masque / révèle / bascule l'affichage des scores | |
| `addTeam` | ajoute une équipe | `name`, `color` (`%23rrggbb`) |
| `editTeam` | renomme ou recolore | `team`, `name`, `color` |
| `removeTeam` | supprime une équipe | `team` |

Disposition type pour 4 équipes : une rangée +1 (une touche par équipe), une rangée +2, une touche −1 par équipe, plus « Annuler » et « Masquer/révéler ». Le jeton peut aussi être envoyé en `Authorization: Bearer …` plutôt que dans l'URL. Le même point d'entrée accepte du JSON en POST.

Attention : l'URL d'une touche contient le jeton. Ne pas la partager (captures d'écran, profils exportés).

## Structure

- `server/server.js` : pages statiques, état des équipes (persisté dans `data/state.json`), flux temps réel SSE, actions.
- `public/index.html` + `display.js` : l'affichage.
- `public/controle.html` + `controle.js` : la télécommande.
- `deploy/` et `DEPLOY.md` : service systemd, bloc Caddy, procédure de mise en ligne.

## Limites connues

- Un seul blindtest à la fois : il n'y a qu'une table de scores partagée.
- Pas de compte par animateur : quiconque a le jeton peut modifier les scores.
- L'historique d'annulation est perdu au redémarrage du serveur (les scores, eux, sont conservés).
