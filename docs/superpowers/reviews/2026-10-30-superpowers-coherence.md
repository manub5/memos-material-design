# Cohérence de docs/superpowers — 2026-10-30

Ce constat précède les modifications produit effectuées ensuite le même jour.
État actuel : [vérification des correctifs](2026-10-30-material-doux-audit-fixes-verification.md).

## Périmètre et méthode

Branche `material-doux`, HEAD `13953a191`, arbre initial propre. Lecture de
`AGENTS.md`, de la conception du 9 octobre et des deux historiques demandés.
`main..HEAD` contient seulement `4226c282e`, `c69bf0592`, `f9050c6a2` et
`13953a191` : les fonctionnalités sont déjà dans l’ascendance de `main`.

- [x] Inventorier les quatre documents de plans et leurs cases ouvertes.
- [x] Comparer chaque étape ouverte aux sources, tests et commits présents.
- [x] Cocher les implémentations établies et expliciter les étapes douteuses.
- [x] Qualifier les cinq actions de reprise de l’audit avec leurs preuves.

Revue statique et documentaire, sans exécution de tests applicatifs ni nouveau
scénario navigateur. Les résultats du 12 octobre restent des résultats
historiques, pas une validation actuelle. Les étapes demandant un échec initial
ne sont pas déduites de la simple présence d’un test. Les étapes composites
partiellement couvertes restent ouvertes. Onze cases sont nouvellement cochées
(dix étapes établies dans les sources et une validation frontend historique).

## 1. Fondations visuelles — plan du 9 octobre

| Case initialement ouverte | Décision et preuve |
| --- | --- |
| T1 / étape 1 | **Ouverte, couverture absente** : `web/tests/theme.test.ts` teste les balises meta, pas l’exhaustivité des tokens ni un changement de `matchMedia` avec popover ouvert. |
| T1 / étape 2 | **Ouverte, échec initial non attesté** ; aucune preuve du rouge prévu. |
| T1 / étape 3 | **Cochée** : les trois `web/src/themes/{default,default-dark,paper}.css`, rayon `0.875rem` et ombres ; commit `f34d621ee`. Lisibilité visuelle non remesurée ici. |
| T1 / étape 4 | **Ouverte, validation exacte non attestée** : les assertions de l’étape 1 manquent ; une suite verte ne les remplacerait pas. |
| T2 / étape 1 | **Ouverte, partielle** : `web/tests/sidebar-row-state.test.tsx:27–32` couvre current/hover ; `f34d621ee` y ajoute une assertion. Pas de preuve de l’ensemble des nouvelles assertions focus/RTL demandées dans les trois fichiers. |
| T2 / étape 2 | **Ouverte, échec initial non attesté**. |
| T2 / étape 3 | **Cochée** : primitives `web/src/components/ui/{button,input,dialog,sheet,popover}.tsx`, `AppSidebar/{SidebarRow.tsx,sidebar-layout.ts}` et `web/src/layouts/RootLayout.tsx` ; `f34d621ee` conserve les API et ajuste les surfaces. |
| T2 / étape 4 | **Ouverte, validation exacte non attestée**, notamment faute de couverture complète de l’étape 1. |
| T3 / étape 1 | **Ouverte, partielle** : `web/tests/column-grid-untrapped.test.tsx` protège le focus, mais `memo-view-icons.test.tsx` concerne les icônes des vues sauvegardées, pas les surfaces des cartes. Pas de preuve du nouveau test demandé à 320 px avec titre long. |
| T3 / étape 2 | **Ouverte, échec initial non attesté**. |
| T3 / étape 3 | **Cochée** : `web/src/components/MemoView/constants.ts` et `MemoEditor/index.tsx` partagent `bg-card`, `rounded-xl`, `border-border/60`, `shadow-sm`, `px-4 py-3`. Le commit `919b0e567` complète l’éditeur ; la tâche n’est donc pas limitée à `f34d621ee`. |
| T3 / étape 4 | **Ouverte, validation exacte non attestée**, couverture de l’étape 1 incomplète. |
| T4 / étape 1 | **Ouverte, partielle** : `web/tests/auth-page-layout.test.tsx:41–48` vérifie la surface arrondie. `space-settings-shell.test.ts` teste l’enregistrement des réglages Spaces, pas les thèmes des surfaces ; assertions dark/paper/panel et inspection complète calendrier/carte/pièces jointes non attestées. |
| T4 / étape 2 | **Ouverte, échec initial non attesté**. |
| T4 / étape 3 | **Cochée** : `web/src/components/Settings/Setting{Section,Group,List}.tsx`, `AuthPageLayout.tsx` et `MemoPanel/MemoPanel.tsx` dans `f34d621ee` ; aucune refonte des layouts spécifiques dans ce commit. |
| T4 / étape 4 | **Ouverte, vérification composite** : lint/tests/build/diff historiquement consignés dans le bilan du 12 octobre ; pas de preuve de l’inspection complète layout/RTL propre à cette étape. Les essais navigateur consignés sont à 1440/390 px, pas à 320 px. |

## 2. Couleurs et ordre manuel — plan du 9 octobre

| Case initialement ouverte | Décision et preuve |
| --- | --- |
| T1 / étape 1 | **Cochée** : `server/api/test/memo_service_test.go:21–45,77–79` contient exactement le cycle SAGE → ROSE → lecture et l’usage de `MoveMemoRequest`. |
| T1 / étape 2 | **Ouverte, échec initial non attesté**. |
| T1 / étape 3 | **Cochée pour le contrat livré** : `proto/api/{memo_service,common}.proto`, sorties dans `proto/gen/` et `web/src/types/proto/api/`, masque couleur dans `server/api/memo_service.go`, ACL dans `server/api/acl_config_test.go`. Commits `dc5b6accd` et `919b0e567`. L’état transitoire de tests encore rouges et la commande de génération ne sont pas prouvés par les seuls fichiers générés. |
| T1 / étape 4 | **Ouverte** : pas de preuve du lint proto et de l’état d’échec intermédiaire attendus. |
| T2 / étape 1 | **Ouverte, partielle** : tests API de couleur/reset/rejet présents (`memo_service_test.go:21–74`), mais pas de matrice explicite couleur create/update/clear/legacy dans `store/test/memo_mutation_test.go`. La valeur neutre SQL par défaut ne remplace pas ce test. |
| T2 / étape 2 | **Ouverte, échec initial non attesté**. |
| T2 / étape 3 | **Cochée** : `store/migration/{sqlite,mysql,postgres}/26.10/00__memo_colors_and_order.sql` et leurs `LATEST.sql`, SQL couleur/rangs dans `store/db/{sqlite,mysql,postgres}/memo.go`, validation `server/api/memo_service_color.go`, création `memo_create_helpers.go` et conversion `memo_service_converter.go` ; `dc5b6accd`. Réserve : la cascade SQLite ne garantit pas le nettoyage effectif, voir audit P2. |
| T2 / étape 4 | **Ouverte, validation exacte non attestée** : bilan backend historique disponible, mais couverture couleur multi-pilotes de l’étape 1 non établie. |
| T3 / étape 1 | **Ouverte, partielle** : `store/test/memo_order_test.go` couvre concurrence, rééquilibrage, bornes entières et archives ; `server/api/test/memo_service_test.go:81–110` couvre droits, voisin tiers et répétition. La matrice complète début/milieu/fin et refus actif/commentaire n’est pas établie par ces tests ; le cas des cartes devenues illisibles reste ouvert dans l’audit. |
| T3 / étape 2 | **Ouverte, échec initial non attesté**. |
| T3 / étape 3 | **Cochée** : transactions des trois pilotes délégant à `store/memo_order.go`, service `server/api/memo_service_order.go`, invalidation dans `web/src/hooks/useMemoQueries.ts` (`useMoveMemo`) et événement SSE après mutation. `dc5b6accd` puis `09629fd62`. L’implémentation existe malgré le défaut de voisin invisible identifié ensuite. |
| T3 / étape 4 | **Ouverte, preuve d’exécution limitée** : tests historiquement consignés le 12 octobre, mais `store/test/main_test.go` ne retransmet pas `-run`/`-race` aux sous-processus des pilotes (réserve de l’audit). |
| T4 / étape 1 | **Ouverte, partielle** : tests `TestListMemosManualPageTokenInvalidatedByMove` et `...ByMembershipChange` présents ; pas de preuve de toute la matrice chronologie initiale, pagination, filtres creator/space et archives demandée. |
| T4 / étape 2 | **Ouverte, commande douteuse** : le motif `TestListMemos(Manual\|Time)` n’établit pas une couverture `Time` ; l’échec initial n’est pas attesté. |
| T4 / étape 3 | **Cochée** : `server/api/memo_service.go` vérifie la révision, les trois `store/db/*/memo.go` trient par rang, `store/memo_order.go:185–203` rejette une lecture ayant changé de révision. `dc5b6accd` et `09629fd62`. Le reset client existe, mais ne protège pas les brouillons. |
| T4 / étape 4 | **Ouverte** : résultats backend historiques, pas de nouvelle exécution ; réserve sur la transmission des options aux tests des pilotes. |
| T5 / étape 1 | **Ouverte, partielle** : `web/tests/{memo-palette,memo-action-menu,memo-sorting-manual,move-memo,memo-reorder-refetch}.test.*` couvrent palette/masque/tri/reprise. La palette autorise aussi les administrateurs et la protection des brouillons sur `Aborted` manque : le contrat « owner-only » et la récupération sûre ne sont pas entièrement couverts. |
| T5 / étape 2 | **Ouverte, échec initial non attesté**. |
| T5 / étape 3 | **Cochée** : `web/src/components/MemoView/memoPalette.ts`, trois thèmes, menu, éditeur, `MemoDisplaySettingMenu.tsx`, `web/src/hooks/{useMemoQueries,useMemoSorting}.ts` et `web/src/pages/Home.tsx`. `919b0e567` et `d20184fdc`. Le périmètre administrateur reste l’écart décrit dans l’audit, pas une preuve d’owner-only strict. |
| T5 / étape 4 | **Ouverte, composite** : lint/tests/build et essais thèmes/petits écrans consignés historiquement le 12 octobre, mais pas de mesure explicite du contraste. |
| Final / proto | **Ouverte** : sorties présentes ; pas de preuve suffisante du couple `buf generate && buf lint` exécuté et vérifié. |
| Final / backend | **Ouverte, douteuse** : bilan du 12 octobre positif, mais l’audit nuance la portée de `-race`/`-run` pour les trois pilotes ; ne pas transformer ce bilan en validation actuelle. |
| Final / frontend | **Cochée, historique seulement** : lint, tests (avec `--maxWorkers=2`), build et `git diff --check` explicitement consignés dans `2026-10-12-memo-reorder-verification.md:21–24`. Aucun nouveau résultat applicatif affirmé ici. |
| Final / inspection | **Ouverte, partielle** : tests d’export couleur et contrôles invités/tiers présents ; pas de preuve complète de l’inspection combinant partage, anciens tris, préférences de thème et secrets. |

La case « Final / frontend » est cochée sur la foi du compte rendu versionné,
avec la réserve explicite de l’option de limitation de concurrence
`pnpm test --maxWorkers=2`, plutôt que de la commande littérale sans option.

## 3. Interactions — plan du 12 octobre

Aucune case ouverte à rapprocher ; les 16 cases déjà cochées sont conservées
comme trace historique, sans revalidation des cycles rouge/vert ni des revues.
Présence confirmée de `useMemoReorder.tsx`, `memoReorderGeometry.ts`, des poignées
dans `MemoView.tsx`, de `listReorder.ts`, `listReorderExtension.ts` et de leurs tests
dans `web/tests/` (`d20184fdc`).

Ces coches ne signifient pas que l’audit postérieur est résolu : capture de
pointeur instable, puce vide exclue, poignée décalée au survol et récupération
de pagination destructrice restent décrites avec preuves dans l’audit.
Le texte « owner-only » de T3 reste aussi à nuancer pour les administrateurs.

## 4. Vérification — bilan du 12 octobre

Aucune case de suivi dans ce document. Aucun résultat historique réécrit.
Deux limites à lire avec l’audit du 14 octobre : la rétention des brouillons
sur échec `Unavailable` ne couvre pas le reset sur `Aborted` ; les tests de
virtualisation à géométrie simulée ne prouvent pas la capture native pendant
le défilement. La portée des options Go multi-pilotes est également nuancée
par l’audit. Les 48 scénarios Chromium historiques n’excluent pas ces défauts.

## 5. Audit : cinq actions de reprise

Voir le tableau ajouté à [l’audit du 14 octobre](2026-10-14-material-doux-audit.md#suivi-de-cohérence--2026-10-30).
Les cinq actions sont **à faire** ; aucun travail en cours n’est démontré par
l’arbre propre ou les commits. Les protections partielles citées sont antérieures
à l’audit et ne constituent pas des correctifs de celui-ci.

Preuve transversale : `git diff --name-only c69bf0592 HEAD -- web store server proto core`
ne retourne aucun fichier. Les sept anomalies de l’audit restent donc sans
correctif produit depuis sa révision de référence.

## Limites, régressions et effets de bord

- Régression vérifiée ici : rapprochement statique des sources et tests cités ;
  aucune suite applicative rejouée, aucune nouvelle garantie visuelle ou multi-BDD.
- Cas limites examinés : puces vides, virtualisation/capture, conflit `Aborted`,
  éditions concurrentes, ancres illisibles, rangs SQLite orphelins et palette admin.
- Risques persistants : perte de brouillon/écrasement de contenu et rangs orphelins ;
  aucun nouveau risque de sécurité introduit par ces modifications documentaires.
- Effets de bord produit : aucun changement de code, d’API, de schéma ou de données.
  L’idempotence des moves est implémentée et testée dans les sources, non réexécutée
  ici ; ne pas la confondre avec une protection des éditions concurrentes.
