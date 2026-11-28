# Blindtest du Goud

Affichage des scores d'un blindtest, avec une télécommande pour ajouter les points. Pas de dépendance.

```bash
npm start   # http://localhost:3100
```

## Les soirées (comme dans les Jeux du Goud)

Pas de compte : une table de scores s'ouvre par un **nom de soirée**, par exemple `quiz-du-vendredi` (« Quiz du Vendredi ! » est transformé automatiquement), et se pilote avec un **code à 4 chiffres** choisi à la création. Sur la page d'accueil du site, on saisit le nom puis :

- **🎛 Télécommande** (nom + code) : **crée** la soirée avec ce code si elle n'existe pas ; sinon, il faut son code. Le navigateur s'en souvient, pas besoin de le retaper ;
- **📺 Écran** (nom seul) : affiche la soirée, sans code (il attend tout seul que la télécommande l'ait créée).

Chaque soirée a ses équipes et ses scores. Elle est supprimée après **1 jour sans activité** (nom, scores et code ; 100 soirées maximum). Un écran resté ouvert la garde en vie, et le décompte ne démarre qu'à sa fermeture. Les liens directs sont `/?s=NOM` (écran) et `/controle?s=NOM` (télécommande) ; le volet « Liens » de la télécommande les affiche.

**Sécurité du code** : tout ce qui modifie les scores (télécommande, Stream Deck) exige le code ; regarder l'écran n'en exige pas. Le code est stocké haché (jamais en clair). Comme 4 chiffres ne font que 10 000 combinaisons, les essais ratés sont limités : 5 erreurs depuis une même adresse bloquent cette adresse 15 minutes, et 50 erreurs en une heure bloquent la soirée une heure. Une ancienne soirée sans code reçoit celui de la première télécommande qui l'ouvre.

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
https://blindtest.potodugoud.fr/api/do?s=NOM&pin=1234&action=add&team=1&points=1
```

| Paramètre `action` | Effet | Autres paramètres |
|---|---|---|
| `open` | crée la soirée avec ce code si besoin, sinon vérifie le code (la télécommande le fait déjà) | `s`, `pin` |
| `add` | ajoute (ou retire, si négatif) des points | `team` (numéro dans la liste, 1 = première), `points` (entier, défaut 1) |
| `set` | fixe un score | `team`, `score` |
| `undo` | annule la dernière action | |
| `reset` | remet tous les scores à zéro | |
| `hide` / `show` / `toggle` | masque / révèle / bascule l'affichage des scores | |
| `addTeam` | ajoute une équipe | `name`, `color` (`%23rrggbb`) |
| `editTeam` | renomme ou recolore | `team`, `name`, `color` |
| `removeTeam` | supprime une équipe | `team` |

Disposition type pour 4 équipes : une rangée +1 (une touche par équipe), une rangée +2, une touche −1 par équipe, plus « Annuler » et « Masquer/révéler ». Le même point d'entrée accepte du JSON en POST (`{"s":"NOM","pin":"1234","action":"add","team":1,"points":1}`). La soirée doit déjà exister : ouvre d'abord la télécommande une fois.

Attention : l'URL d'une touche contient le code de la soirée (`pin=`). Ne pas la partager.

## Structure

- `server/server.js` : pages statiques, état des équipes (persisté dans `data/state.json`), flux temps réel SSE, actions.
- `public/soiree.js` : nom de soirée et écran de choix, partagés par les deux pages.
- `public/index.html` + `display.js` : l'affichage.
- `public/controle.html` + `controle.js` : la télécommande.
- `deploy/` et `DEPLOY.md` : service systemd, bloc Caddy, procédure de mise en ligne.

## Limites connues

- Les noms de soirée sont globaux au site : deux bars qui choisiraient le même nom partageraient les mêmes scores.
- Le code n'a que 4 chiffres : suffisant pour un bar grâce à la limite d'essais, pas pour des données sensibles. Il n'y a pas de « code oublié » : le code d'une soirée ne se change pas, il faut attendre qu'elle expire (1 jour sans activité) ou la supprimer côté serveur.
- L'historique d'annulation est perdu au redémarrage du serveur (les scores, eux, sont conservés).
