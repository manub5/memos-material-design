# Régressions navigateur Material doux

Le runner `material-doux-audit.cjs` utilise les vrais composants de l’application
et les événements natifs de Chromium. Il attend un serveur Vite local démarré
avec `pnpm dev`. Playwright/Chromium doivent être fournis par l’environnement de
test ; aucune dépendance lourde n’est ajoutée au projet.

Depuis `web/`, avec Node 24 ou plus :

```bash
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=card node tests/browser/material-doux-audit.cjs
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=capture node tests/browser/material-doux-audit.cjs
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=empty node tests/browser/material-doux-audit.cjs
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=slots node tests/browser/material-doux-audit.cjs
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=editor-slots node tests/browser/material-doux-audit.cjs
```

Si Playwright est installé hors du projet, définir `PLAYWRIGHT_MODULE_PATH` avec
le chemin du module fourni par cet environnement. Le navigateur est visible
lorsque `DISPLAY` est disponible, sinon il tourne sans affichage.

- `card` : arrivée depuis l’extérieur sur la poignée, stabilité au survol,
  déplacement natif et vérification de l’unique RPC et de ses ancres.
- `capture` : 200 items, auto-défilement dépassant 2 000 px et virtualisation,
  texte complet attendu, zéro modification au preview, une au dépôt, undo exact.
- `empty` : trois items dont une puce vide, déplacement valide et mutation unique.
- `gutter` : poignées présentes seulement pour les items reconnus, y compris un item isolé.
- `rendered` et `rendered-cases` : déplacement en lecture, tâches, numérotation et sous-listes.
- `rendered-scroll` : auto-défilement puis annulation sans écriture.
- `rendered-permissions` : aucune poignée sur un mémo non modifiable.
- `slots` : item isolé avant/après paragraphe, interstice, numérotation, jonction compatible, sous-arbre et marqueurs incompatibles ; item mobile stable, hauteur documentaire inchangée et une seule écriture conditionnelle.
- `editor-slots` : parité CodeMirror avant/après paragraphe, document inchangé pendant l’aperçu, une transaction et undo exact.
- `moving-item` : le véritable item suit la poignée en lecture, sans réordonner le DOM des tâches ; aperçu CodeMirror unique, source masquée, voisins déplacés sans modifier le document. Texte long, enfants attachés, dimensions naturelles, état coché et focus restitué par Échap sont vérifiés.
- `drag-boundaries` : clipping de carte repliée, stabilité du `scrollHeight` en fin de document et voisins CodeMirror réellement virtualisés après déplacement d’un sous-arbre de plus de 1 200 px. `MEMOS_BOUNDARY_CASE=clip|scroll|virtual` permet de cibler une régression ; sans filtre, les trois sont exécutées.

Ces modes interceptent les RPC. Le format JSON du transport est imposé
uniquement dans la réponse du module Vite interceptée, sans modification des
sources. Ils ne prouvent pas la persistance serveur.

Variables complémentaires : `MEMOS_TEST_WIDTH` (1440 par défaut),
`MEMOS_TEST_DIRECTION` (`ltr` ou `rtl`), `MEMOS_TEST_THEME` (`default`,
`default-dark`, `paper`, `system`), `MEMOS_TEST_POINTER=touch` pour les scénarios
`empty`, `rendered`, `rendered-cases`, `slots`, `editor-slots`, `moving-item` et `drag-boundaries`. Le tactile utilise CDP, pas un téléphone physique. `system` vérifie le
passage sombre → clair avec l’éditeur ouvert ; le RTL est appliqué au DOM, pas
une validation des traductions arabes. Chaque scénario vérifie aussi l’absence
d’erreur JavaScript et de débordement horizontal.
`PW_ARTIFACT_DIR`, s’il est défini et existe, reçoit les captures d’aperçu des modes `slots`, `editor-slots` et `moving-item`.

## Sauvegarde réelle et conflit entre deux copies

Le mode `live` ne simule aucune RPC. Il exige un backend **local jetable neuf**,
avec une base dédiée, accessible depuis le proxy Vite. Il refuse une instance
ayant déjà des utilisateurs et exige une autorisation explicite de setup :

```bash
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=live MEMOS_TEST_ALLOW_SETUP=1 node tests/browser/material-doux-audit.cjs
MEMOS_TEST_BASE_URL=http://127.0.0.1:3001 MEMOS_TEST_SCENARIO=live-rendered MEMOS_TEST_ALLOW_SETUP=1 node tests/browser/material-doux-audit.cjs
```

Le compte et le mot de passe de test sont générés à l’exécution, jamais écrits
dans les sources ni affichés. Le test sauvegarde depuis le vrai éditeur, relit
par API, simule une seconde copie via une vraie mise à jour API, puis vérifie le
refus de l’ancienne copie dans l’UI sans perdre le brouillon ni la tâche distante.
Il faut une nouvelle base jetable pour chaque exécution. Arrêter l’instance de
test et retirer ses données selon les règles locales après validation.

`live-rendered` ajoute le déplacement sauvegardé depuis la timeline et le détail
avec commentaires chargés, le cochage après déplacement, la création d’une liste
par l’éditeur, le rechargement et la relecture RPC. Il provoque ensuite un conflit
et une panne réseau, sans écrasement ni rejeu automatique. Le format binaire des
réponses UI n’est pas remplacé ; les lectures de contrôle passent par de vraies RPC JSON.

Ce test n’est pas une validation de l’exemple exact utilisateur, ni une session
sur deux appareils physiques. Ne jamais viser le serveur distant ou sa base.
