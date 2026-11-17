# Listes déplaçables en lecture — vérification finale

## Résultat et périmètre

Les deux signalements sont traités : poignées dans les listes Markdown rendues
des mémos modifiables, et suppression du fond/bordure gris de la gouttière de
l’éditeur après effacement d’un marqueur. La disparition de la poignée sur une
ligne devenue paragraphe reste normale.

Le moteur structurel a été extrait sans changement de sémantique dans
`web/src/utils/list-reorder.ts`. Le remappage de sélection reste dans l’adaptateur
CodeMirror ; aucun éditeur n’est ajouté aux cartes. Les positions source, et non
les groupes DOM, identifient les frères, y compris dans les listes mixtes scindées.

Aucun commit, push, déploiement, changement d’authentification ou accès au serveur
distant. Les changements non committés du chantier précédent sont conservés.

## Vérifications exécutées

Commandes frontend exécutées depuis `web/` avec Node 24 et pnpm 11.0.1 locaux,
option `--config.verify-deps-before-run=false` pour ne pas réinstaller les dépendances :

| Vérification | Résultat final |
| --- | --- |
| `pnpm lint` | TypeScript et Biome : 718 fichiers, aucune correction nécessaire |
| `pnpm test` | 209 fichiers, **1 931 tests réussis** |
| `pnpm build` | Construction de production réussie |
| `git diff --check` depuis la racine | Aucune erreur |
| Moteur partagé + régressions éditeur | 55 tests ciblés réussis |
| Mutation conditionnelle et courses de cache | 10 tests réussis |

Les tests du nouveau comportement ont été vus échouer avant correction : absence
de poignées en lecture, fond/bordure de gouttière, précondition non transmise,
retry hérité, mutation optimiste et trois scénarios de réponses tardives.

Le test de locales `references every English key and reviews every computed key
pattern` a dépassé 5 secondes lors d’une exécution chargée simultanément par le
build et les navigateurs. La suite finale a été relancée seule : passage sans
augmenter le timeout. L’avertissement jsdom `Window's scrollTo()` existait à la
baseline ; ce n’est pas un échec de test.

### Navigateur Chromium

Runner versionné : `web/tests/browser/material-doux-audit.cjs`.

```bash
MEMOS_TEST_BASE_URL=http://127.0.0.1:3005 \
MEMOS_TEST_SCENARIO=rendered-cases \
node web/tests/browser/material-doux-audit.cjs
```

Le module Playwright est fourni par `PLAYWRIGHT_MODULE_PATH` dans cet environnement.
Les scénarios simulés interceptent les RPC ; ils ne prouvent pas la persistance SQL.

- Matrice **24/24** : `rendered-cases`, `gutter`, `empty`, chacun en souris/tactile,
  clair/sombre et LTR/RTL. Largeur 1 440 px à la souris, 390 px au tactile CDP.
- Puces, tâches, listes mixtes, numérotation, sous-arbres, item vide ; une seule
  écriture au dépôt et aucune pendant la prévisualisation.
- Case cochable après permutation : le bon item est modifié avec la nouvelle
  précondition. Le lien conserve sa cible ; zéro déplacement de carte depuis la
  poignée de liste.
- `rendered-scroll` : auto-défilement sur 150 items, puis Échap sans écriture ni
  poignée bloquée active.
- `rendered-permissions` : contenu lisible mais sans droit d’écriture, zéro poignée.
- `card` et `capture` : déplacements de cartes et capture stable à travers la
  virtualisation de l’éditeur toujours fonctionnels.
- `rendered-cases` avec thème `system` : changement sombre → clair vérifié.
- Captures clair desktop et sombre mobile RTL inspectées, sans débordement
  horizontal ni erreur JavaScript.

### Backend réel local neuf

```bash
MEMOS_TEST_BASE_URL=http://127.0.0.1:3005 \
MEMOS_TEST_SCENARIO=live-rendered MEMOS_TEST_ALLOW_SETUP=1 \
node web/tests/browser/material-doux-audit.cjs
```

Backend lié uniquement à `127.0.0.1:8085`, Vite sur `3005`. Le runner exige
`needsSetup: true` avant de créer son utilisateur ; chaque nouvelle exécution
réelle utilise une nouvelle base SQLite, sans effacer les anciennes bases.
Base finale : répertoire externe `memos-audit-tools/rendered-final-s8cypse1`.

Preuves finales : permutation d’une liste mixte enregistrée, contenu relu par RPC,
rechargement conservant l’ordre ; modification concurrente par RPC entre début du
geste et dépôt, rejet `FailedPrecondition`, message visible, contenu concurrent
préservé puis réaffiché. Exactement deux écritures UI au total (une acceptée, une
rejetée), sans rejeu automatique. La RPC concurrente est comptée séparément.

La base de reproduction utilisateur sur `8083/3003` n’a pas été utilisée. Aucun
nouveau code backend, migration ou fichier généré n’a été modifié par ce correctif ;
les preuves Go/MySQL/PostgreSQL du chantier précédent restent dans son bilan.

## Revue indépendante et corrections

Revue en lecture seule de tout le diff non committé, fichiers nouveaux compris,
session `ses_e70a0cd65ffeXSvkJxtxLhtH6K` : zéro anomalie critique, deux importantes,
zéro mineure. Les deux anomalies importantes ont été reproduites puis corrigées :

1. Une réponse tardive pouvait remplacer le `null` explicite d’un mémo devenu
   inaccessible. Test avec vrai `memoDetailQueryOptions`, RPC PermissionDenied,
   purge des copies puis arrivée de la réponse : le refus reste conservé.
2. Un détail inactif resté au contenu source pouvait masquer une collection plus
   récente. La garde examine maintenant les copies des collections simples et
   infinies, sans privilégier arbitrairement le détail. Les nouvelles données ne
   sont pas remplacées ; une invalidation recharge la vérité serveur.

Une seule passe de correction, sans seconde revue indépendante. Tests ciblés
RED→GREEN, suite complète, lint, build et scénario backend neuf relancés après les
corrections. Aucun point mineur différé.

## Décisions et effets de bord

- Travail dans `material-doux` existant pour préserver le chantier non committé,
  sans nouvelle worktree ; diff initial sauvegardé hors dépôt. Coût : pas d’isolation
  Git additionnelle. Workspace de preuves conservé, puisqu’aucun commit n’est autorisé.
- Les groupes d’un seul item restent sans poignée. Effacer un marqueur dans une
  liste de deux items peut donc retirer toutes ses poignées ; ce n’est pas un bug.
- Les marqueurs numérotés bruts ne sont pas renumérotés, comme dans l’éditeur.
- Les mises à jour avec précondition ne sont pas optimistes : l’ordre visible ne
  change qu’après réponse ; cela évite de modifier provisoirement les indices de
  tâches et de restaurer un instantané périmé lors d’un conflit.
- Option locale `retry:false` pour listes et cases cochables : le QueryClient
  réel réessayait aussi les conflits. Après erreur, recharger puis agir à nouveau ;
  les autres appelants gardent leur politique de retry existante.
- L’opération n’est pas un déplacement périodique ni une écriture au survol :
  aucun appel pour clic, annulation, destination invalide ou déplacement nul.
  Une précondition consommée ne permet pas de rejouer silencieusement le même
  instantané ; aucune relance automatique avec contenu renouvelé.
- Une divergence entre caches entraîne une relecture plutôt qu’un choix optimiste
  du cache gagnant. Coût : un rafraîchissement supplémentaire possible.

## Cas écartés par la revue, décision maintenue

| Cas examiné | Décision et couverture | Risque résiduel si cette décision était erronée |
| --- | --- | --- |
| Listes mixtes et sous-listes | Frères source, validation AST ; moteur/rendu/navigateur | Mauvaise permutation |
| HTML brut, positions absentes | Exclusion sans approximation ; test de rendu | Mauvais remplacement source |
| Source/droits/pending/démontage | Annulation et nettoyage ; tests de gestes | Écriture tardive |
| Checkbox pendant sauvegarde | Désactivation et précondition ; tests mutation/navigateur | Écrasement concurrent |
| Conflit et retry | Retry désactivé localement ; test avec retry global et backend réel | Double écriture |
| Précondition backend | Autorisations avant comparaison, transaction, vide distinct de l’omission ; prérequis inchangé | Oracle ou écrasement |
| Brouillons/uploads | Origine et références réussies préservées ; suite complète existante | Brouillon ou référence perdue |
| Nettoyage des rangs | Orphelins seuls ; migrations antérieures inchangées | Ordre manuel perdu |
| Numérotation | Conserver les marqueurs bruts est intentionnel | Ordre brut non renuméroté |
| Compact/RTL/tactile/liens/focus | Aucun défaut supplémentaire démontré ; Chromium et captures | Différences sur moteurs non testés |
| Clavier complet | Hors périmètre initial ; nom, état et focus présents | Déplacement réservé souris/tactile |

## Limites et sécurité

- Tactile émulé dans Chromium ; pas de téléphone physique, Firefox ou Safari attesté.
- La précondition porte sur le contenu, pas sur toutes les métadonnées du mémo.
- Autorisations serveur existantes conservées ; aucun secret ajouté ni nouvelle
  dépendance. Les scénarios de refus et tombstone évitent de réintroduire un contenu
  explicitement devenu indisponible dans le cache.
- Les contrôles désactivés durant sauvegarde changent volontairement le timing
  des interactions, pas le format Markdown ni le schéma de stockage.

## Artefacts locaux

- Journaux : `.superpowers/sdd/2026-10-31-rendered-list-reorder/` (ignoré par Git),
  notamment `full-tests-final.log`, `lint-final.log`, `build-final.log`,
  `live-final.log`, `matrix.txt`, `progress.md`.
- Captures et diff complet avant commit : répertoire externe
  `/tmp/user/1000/opencode/memos-audit-tools/`, fichiers `rendered-list-light.png`,
  `rendered-list-dark-mobile-rtl.png`, `material-doux-audit-fixes.diff`.
