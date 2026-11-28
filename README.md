# Blindtest du Goud

Affichage des scores d'un blindtest, avec une télécommande pour ajouter les points. Pas de dépendance.

```bash
npm start   # http://localhost:3100
```

## Les soirées (comme dans les Jeux du Goud)

Pas de compte ni de mot de passe : une table de scores s'ouvre par un **nom de soirée**, par exemple `quiz-du-vendredi` (« Quiz du Vendredi ! » est transformé automatiquement). Sur la page d'accueil du site, on saisit le nom puis on choisit :

- **🎛 Télécommande** : ouvre la soirée, et la **crée** si elle n'existe pas encore ;
- **📺 Écran** : affiche la soirée (il attend tout seul que la télécommande l'ait créée).

Chaque soirée a ses équipes et ses scores. Elle est supprimée après 30 jours sans activité (100 soirées maximum). Les liens directs sont `/?s=NOM` (écran) et `/controle?s=NOM` (télécommande) ; le volet « Liens » de la télécommande les affiche.

**Qui a le nom a la main** : n'importe qui connaissant le nom d'une soirée peut modifier ses scores. Choisis un nom pas trop évident et ne l'affiche pas sur l'écran du bar.

## Les trois pages

| Page | Pour qui | Rôle |
|---|---|---|
| `/` | l'écran du bar | sans nom : choix de la soirée ; avec `?s=NOM` : classement trié et animé, plein écran. Un engrenage discret mène à la télécommande |
| `/controle?s=NOM` | l'animateur (téléphone) | boutons −1 / +1 / +2 / +5 par équipe, annuler, masquer les scores, gérer les équipes, liens |
| `/api/do` | le Stream Deck | actions par simple URL (voir ci-dessous) |

**Masquer les scores** remplace les points par « ? » sur l'écran : pratique pour le suspense avant le podium final. **Annuler** remonte jusqu'à 50 actions en arrière.

## Stream Deck

Chaque touche appelle une URL. Avec le plugin gratuit « API Ninja » (ou « Web Requests »), choisir une requête GET :

```
https://blindtest.potodugoud.fr/api/do?s=NOM&action=add&team=1&points=1
```

| Paramètre `action` | Effet | Autres paramètres |
|---|---|---|
| `open` | crée la soirée si besoin (la télécommande le fait déjà) | |
| `add` | ajoute (ou retire, si négatif) des points | `team` (numéro dans la liste, 1 = première), `points` (entier, défaut 1) |
| `set` | fixe un score | `team`, `score` |
| `undo` | annule la dernière action | |
| `reset` | remet tous les scores à zéro | |
| `hide` / `show` / `toggle` | masque / révèle / bascule l'affichage des scores | |
| `addTeam` | ajoute une équipe | `name`, `color` (`%23rrggbb`) |
| `editTeam` | renomme ou recolore | `team`, `name`, `color` |
| `removeTeam` | supprime une équipe | `team` |

Disposition type pour 4 équipes : une rangée +1 (une touche par équipe), une rangée +2, une touche −1 par équipe, plus « Annuler » et « Masquer/révéler ». Le même point d'entrée accepte du JSON en POST (`{"s":"NOM","action":"add","team":1,"points":1}`). La soirée doit déjà exister : ouvre d'abord la télécommande une fois.

Attention : l'URL d'une touche contient le nom de la soirée, donc la possibilité de modifier ses scores. Ne pas la partager.

## Structure

- `server/server.js` : pages statiques, état des équipes (persisté dans `data/state.json`), flux temps réel SSE, actions.
- `public/soiree.js` : nom de soirée et écran de choix, partagés par les deux pages.
- `public/index.html` + `display.js` : l'affichage.
- `public/controle.html` + `controle.js` : la télécommande.
- `deploy/` et `DEPLOY.md` : service systemd, bloc Caddy, procédure de mise en ligne.

## Limites connues

- Les noms de soirée sont globaux au site : deux bars qui choisiraient le même nom partageraient les mêmes scores.
- Pas de mot de passe : quiconque connaît le nom d'une soirée peut modifier ses scores (même choix que les Jeux du Goud).
- L'historique d'annulation est perdu au redémarrage du serveur (les scores, eux, sont conservés).
