# Material doux Audit Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. No commit without showing the diff and obtaining user authorization.

**Goal:** Corriger les cinq actions de reprise de l’audit du 14 octobre sans écrasement silencieux de contenu ni validation présentée comme plus complète qu’elle ne l’est.

**Architecture:** Correctifs ciblés et cycles rouge/vert distincts pour les gestes, le contenu concurrent, les brouillons et l’ordre SQL. Le contenu d’origine devient une précondition API optionnelle, vérifiée avant écriture et protégée jusqu’au commit par la mutation transactionnelle existante. Les tests navigateur natifs et une instance locale jetable complètent les tests unitaires.

**Tech Stack:** React 19, TypeScript 7, CodeMirror 6, React Query 5, Vitest, Playwright/Chromium, Go 1.27, Protocol Buffers, SQLite/MySQL/PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-10-30-material-doux-audit-fixes-design.md` (approuvée).

## Global Constraints

- Périmètre : les cinq actions de l’audit, pas toutes les cases des anciens plans.
- Diff présenté avant tout commit, sans push ni livraison Docker ; conserver les modifications documentaires précédentes.
- Pas de nouvelle dépendance lourde, refonte visuelle, fusion collaborative ni changement d’authentification.
- Ne pas activer globalement les FK SQLite ; pas de colonne de révision persistante.
- Générer les sorties proto avec `buf generate`, jamais les modifier manuellement.
- Commentaires et identifiants de code en anglais ; compte rendu en français.
- L’exemple exact utilisateur manque encore : l’action 5 ne sera pas déclarée terminée sans sa validation.
- Lire les instructions et README locaux avant ajout de fichiers ; utiliser une instance locale jetable, jamais le serveur distant.

## Review Focus

- Contenu d’origine vide : distinguer `expected_content=""` du champ absent et rejeter une copie périmée (tâche 4).
- Contenu local inchangé mais serveur modifié : une modification de métadonnées ne doit pas réécrire le contenu distant (tâche 4).
- Brouillon sur la dernière carte chargée : il reste récupérable même si cette carte sort des pages après récupération réussie (tâche 5).
- Ancres `A, B` visibles autour d’un mémo SPACE illisible : permettre le déplacement sans révéler ni effacer ce mémo (tâche 6).
- Suppression d’utilisateur : le trigger de révision des suppressions ne doit pas recréer une révision orpheline après le nettoyage (tâche 7).

## Fichiers et responsabilités

| Zone | Fichiers principaux | Responsabilité |
| --- | --- | --- |
| Géométrie carte | `web/src/components/MemoView/MemoView.tsx` | En-tête stable au survol |
| Listes | `web/src/components/MemoEditor/Editor/{listReorder,listReorderExtension}.ts` | Analyse des items vides et capture stable |
| Concurrence | `proto/api/memo_service.proto`, `server/api/memo_service.go`, `web/src/components/MemoEditor/state/{types,reducer,actions}.ts`, `services/memoService.ts` | Précondition et référence d’origine |
| Brouillons | `web/src/components/MemoEditor/{index.tsx,hooks/useMemoInit.ts,hooks/useAutoSave.ts,hooks/useMemoSave.ts,services/cacheService.ts}`, `web/src/hooks/useMemoQueries.ts` | Conservation, restauration, récupération de pagination |
| Ordre | `store/memo_order.go`, `store/db/{sqlite,mysql,postgres}/memo.go` et leurs `memo_access.go` | Validation dans le même périmètre lisible que la timeline |
| Suppression/migration | `store/db/sqlite/{memo,user_delete,memo_delete_policy,space_delete}.go`, migrations et `LATEST.sql` des trois pilotes | Nettoyage transactionnel et rattrapage des orphelins |
| Navigateur | `web/tests/browser/material-doux-audit.cjs` (nouveau) | Scénarios natifs réutilisables ; dépendance Playwright fournie par l’environnement de test |

Chaque tâche ci-dessous est un livrable testable séparément. Les tâches 1–3 et 6–7 peuvent être revues indépendamment ; exécuter 4 avant 5, puis intégrer en 8. Aucun nettoyage transversal.

### Task 1: Stabiliser la poignée des cartes

**Files:** modifier `web/src/components/MemoView/MemoView.tsx` ; étendre `web/tests/memo-card-reorder-handle.test.tsx` ; créer la partie carte de `web/tests/browser/material-doux-audit.cjs`.

**Interfaces:** conserver `MemoViewProps.dragHandle?: ReactNode` et les événements existants. Le script navigateur prend `MEMOS_TEST_BASE_URL`, utilise les composants réels et échoue par assertion ; aucun identifiant réel ni secret versionné.

- [x] **1. Écrire la régression native** : scénario navigateur `card`, arrivée depuis l’extérieur, centre avant/après survol et dépôt sur une autre carte ; un seul `MoveMemo` et ancres exactes. Décision d’exécution : pas de test tautologique de classe CSS.
- [x] **2. Observer le rouge** : le navigateur mesure 28 px de décalage. Les tests Vitest existants servent de contrôle positif des restrictions, pas de preuve de ce rouge géométrique.
- [x] **3. Corriger la largeur** de la rangée contenant `MemoHeader` et `props.dragHandle`, sans changer l’ordre des actions ni les permissions.
- [x] **4. Vérifier le vert** : même scénario navigateur et tests Vitest de poignée ; sauvegarde/menu/édition exercés aussi dans le scénario `live`. Aucun commit automatique.

### Task 2: Accepter les items Markdown vides valides

**Files:** modifier `web/src/components/MemoEditor/Editor/listReorder.ts`, `web/tests/editor-list-reorder.test.ts`, `web/tests/editor-list-reorder-extension.test.ts`.

**Interfaces:** conserver `identifyListItems(source: string): ListReorderItem[]` et `reorderListItem(source, from, target, side, index?): ListReorderChange | null`.

- [x] **1. Écrire `keeps valid empty siblings reorderable`** : trois items conservés, permutation attendue et octets inchangés ; variantes vide seul/milieu/fin, espaces, tâche vide, CRLF, saut terminal. Attente obsolète d’exclusion remplacée.
- [x] **2. Observer le rouge** : `cd web && pnpm exec vitest run tests/editor-list-reorder.test.ts tests/editor-list-reorder-extension.test.ts` ; l’échec doit porter sur les items identifiés ou le déplacement.
- [x] **3. Distinguer vide valide et structure ambiguë** dans `groups(source)` ; conserver validation de la permutation AST, séparateurs, parent/enfants et exclusions code/citation/HTML.
- [x] **4. Vérifier le vert** avec la même commande ; exiger undo exact, absence d’édition pendant preview, refus descendant/cross-list, et maintien des tests de fences mal formées. Examiner le diff, sans commit automatique.

### Task 3: Préserver la capture pendant la virtualisation

**Files:** modifier `web/src/components/MemoEditor/Editor/listReorderExtension.ts` ; étendre `web/tests/editor-list-reorder-extension.test.ts` et `web/tests/browser/material-doux-audit.cjs`.

**Interfaces:** conserver `listReorderExtension(labels: ListReorderLabels): Extension`. Propriétaire de capture : `view.dom`, origine de geste : uniquement `.cm-list-reorder-handle` ; aucun changement de l’API Editor.

- [x] **1. Écrire les régressions de capture** : scénario `capture` avec 200 items, vrai scroll >2 000 px, texte complet attendu, zéro mutation au preview, une au dépôt et undo exact ; test de bouton recyclé et tests Escape/pointercancel/destroy/perte de capture.
- [x] **2. Observer le rouge** du scénario navigateur avant modification ; utiliser `cd web && pnpm exec vitest run tests/editor-list-reorder-extension.test.ts` pour la partie contrôlée. Ne pas traiter les spies de capture comme une reproduction native.
- [x] **3. Déplacer capture et listener `lostpointercapture`** sur le DOM stable ; conserver le bouton comme origine exclusive et indication d’état, sans dépendre de sa présence pendant tout le geste.
- [x] **4. Vérifier le vert** des scénarios natifs et unitaires, y compris pointeur tactile CDP à 390 px ; pas de téléphone physique testé. Examiner le diff, sans commit automatique.

### Task 4: Précondition de contenu de bout en bout

**Files:** modifier `proto/api/memo_service.proto`, générer `proto/gen/` et `web/src/types/proto/` ; modifier `server/api/memo_service.go`, `web/src/components/MemoEditor/state/{types,reducer,actions}.ts`, `services/memoService.ts`, `hooks/useMemoSave.ts` et les fichiers de messages d’erreur/locales seulement si nécessaires. Tests : nouveau `server/api/test/memo_content_conflict_test.go`, nouveau `web/tests/memo-content-conflict.test.ts`, existants `web/tests/{use-memo-save,memo-editor-timestamps,memo-editor-space-move}.test.*` et `store/test/memo_mutation_test.go`.

**Interfaces:** `UpdateMemoRequest.expected_content` = `optional string`, numéro 3 ; `EditorState.originalContent?: string`, initialisé depuis le mémo, inchangé par `UPDATE_CONTENT`. Étendre le payload `INIT_MEMO`, `actions.initMemo` et `memoService.fromMemo` avec cette référence. Création : référence absente. `memoService.save` conserve sa signature ; inclut `expectedContent` si et seulement si l’éditeur modifie le contenu d’un mémo existant. Ne pas substituer un GET récent à cette référence.

- [x] **1. Écrire les tests frontend** : origine ancienne ou vide transmise, absence de réécriture du contenu local inchangé ; référence immuable ; conflit sans reset/discard/onConfirm. Les quatre nouvelles assertions de baseline ont été vues en échec, la rétention existante est un contrôle positif.
- [x] **2. Exécuter** les deux fichiers Vitest avant correction : quatre échecs de comportement observés.
- [x] **3. Ajouter le champ proto et régénérer** avec buf ; tests Go de compatibilité/présence/vide/péremption/masque/droits. Rejets périmés et masque manquant vus en échec avant correction, puis absence d’écriture vérifiée.
- [x] **4. Contrôler le contenu après autorisation effective dans la transaction** et exiger `content` dans le masque conditionnel. Réutiliser `ExpectedMemoContent` jusqu’au commit ; garder la référence originale côté éditeur et renvoyer `FailedPrecondition` sans contenu sensible. Régression supplémentaire pour l’auteur retiré d’un Space. Pas de retry automatique de conflit.
- [x] **5. Vérifier le vert** : API avec `-race`, frontend et tests timestamps/Spaces ; concurrence transactionnelle avec le même snapshot préparé avant les deux writers, sur les trois pilotes explicites. Suites complètes ensuite relancées.

### Task 5: Récupération de pagination et brouillons d’édition

**Files:** modifier `web/src/hooks/useMemoQueries.ts`, `web/src/components/MemoEditor/{index.tsx,hooks/useMemoInit.ts,hooks/useAutoSave.ts,hooks/useMemoSave.ts,services/cacheService.ts}` ; tests `web/tests/{memo-reorder-refetch,use-memo-init,use-auto-save,use-memo-save}.test.tsx`, `web/tests/memo-editor-cache.test.ts`.

**Interfaces:** étendre `EditorDraft` avec `originalContent?: string`, métadonnées d’édition nécessaires (relations/timestamps sérialisées explicitement) et clé d’édition distincte via `cacheService.editKey(username: string, memoName: string): string`. Ne pas réutiliser la clé du compositeur. Charger un brouillon d’édition seulement pour le même propriétaire de session et le même nom de mémo, puis restaurer aussi sa référence originale. Conserver le format des drafts de création et les lecteurs historiques. Les chaînes vides doivent être persistées si elles portent une référence d’édition.

- [x] **1. Écrire les régressions** : QueryClient/PagedMemoList vérifient Aborted et récupération réussie/échouée sans perte DOM/texte/focus ; vrais hooks vérifient séparément démontage, réouverture, baseline ancienne, texte vide, isolation utilisateur/mémo, création, abandon et formats de cache. Il ne s’agit pas d’un essai navigateur sur deux appareils.
- [x] **2. Observer le rouge** : trois régressions échouent avant correction (vidage après Aborted, cache du texte vide, origine restaurée).
- [x] **3. Remplacer `resetQueries` par une récupération non destructive** depuis la première page, en gardant les pages en cache pendant l’attente. Annuler les gestes et suspendre les nouvelles mutations/paginations pendant la récupération ; échec visible et relance manuelle, sans boucle automatique sur le même jeton. Documentation React Query vérifiée pour le refetch séquentiel.
- [x] **4. Activer la conservation d’édition séparée**, restaurer avant toute autosauvegarde et ne plus vider ce cache à l’ouverture. Effacer après sauvegarde réussie ou abandon explicite, pas après démontage imposé. Les téléversements réussis rejoignent désormais immédiatement les métadonnées persistées. Les blobs non téléversés restent une limite si la carte sort de la collection.
- [x] **5. Vérifier le vert** : tests ciblés, origine non rebasée et blocage sans référence sûre ; régression supplémentaire téléversement → conflit → démontage/restauration, sans duplication au retry. Suite frontend complète réussie.

### Task 6: Ordre limité aux ancres lisibles

**Files:** modifier `store/memo_order.go`, `store/db/{sqlite,mysql,postgres}/memo.go` ; réutiliser les prédicats de leurs `memo_access.go`. Tests : `store/test/memo_order_test.go`, `server/api/test/memo_content_conflict_test.go` seulement pour concurrence de contenu, et nouveau `server/api/test/memo_order_visibility_test.go` pour l’ordre.

**Interfaces:** conserver l’API publique `Store.MoveMemo(ctx, *MoveMemo) error`. Étendre le helper interne `MoveMemoInTransaction(ctx, tx, dialect, move, readPredicate string, readArgs []any) error` : prédicat SQL fourni uniquement par le pilote avec son constructeur canonique, jamais issu d’une requête client. Calculer lisibilité dans la transaction ; garder tous les rangs pour le rééquilibrage, mais seulement les mémos actifs lisibles pour source/ancres/adjacence. Respecter l’ordre des paramètres SQL, particulièrement PostgreSQL.

- [x] **1. Écrire les tests d’ordre lisible** : X invisible entre A/B, rang conservé, source/ancre X refusée, répétition sans révision ; audiences PUBLIC/PROTECTED/PRIVATE affectées à un Space restent lisibles. Cas Space manquant, mémo archivé, acteur inactif, propriétaire admin et rééquilibrage vérifiés également.
- [x] **2. Observer le rouge store** : cas SPACE invisible refuse le déplacement. Le test API a été ajouté ensuite comme contrôle d’intégration, pas présenté comme un second cycle rouge indépendant.
- [x] **3. Passer le prédicat canonique du pilote** au helper, évaluer la lisibilité et valider les voisins dans la sous-collection visible sans supprimer les rangs invisibles. Conserver verrouillage transactionnel de la révision et signal SSE après commit ; aucune modification globale des autorisations.
- [x] **4. Vérifier les trois pilotes** : commandes ciblées et suites store avec `DRIVER` explicite, `-race` appliqué directement ; API d’ordre visible réussie. Aucun commit automatique.

### Task 7: Nettoyer les rangs orphelins

**Files:** modifier `store/db/sqlite/{memo,user_delete,memo_delete_policy,space_delete}.go` seulement aux points nécessaires ; vérifier les chemins équivalents MySQL/PostgreSQL. Créer `store/migration/{sqlite,mysql,postgres}/26.10/02__memo_order_cleanup.sql`, mettre à jour les `LATEST.sql` selon la politique de migration ; tests `store/test/memo_order_test.go`, `store/test/{migrator,migrator_guardrail}.test.go` et leurs fixtures/attentes de version.

**Interfaces:** conserver les signatures des suppressions. Nettoyer `memo_order` pour les IDs supprimés dans la même transaction et `memo_order_revision` pour les utilisateurs supprimés après les suppressions de mémos. Nouveau niveau de schéma attendu : `26.10.3` ; ne pas modifier la baseline `0.31.8`.

- [x] **1. Écrire les tests de nettoyage** : suppressions directe/autorisée/Space/utilisateur, commentaires associés, révision utilisateur supprimée, rang d’un autre utilisateur conservé. Migration depuis `26.10.2`, données valides, réexécution et installation fraîche vérifiées.
- [x] **2. Observer le rouge** : rangs orphelins sur les quatre suppressions et après migration, avant correction.
- [x] **3. Ajouter le nettoyage transactionnel** aux chemins SQLite sans activer les FK ; utiliser les points partagés pour éviter les omissions. La migration supprime seulement les positions sans mémo et les révisions sans utilisateur ; ne pas renuméroter les rangs valides. Ajouter les équivalents SQL trois pilotes, synchroniser les versions attendues et la représentation fraîche.
- [x] **4. Vérifier** les tests ciblés, installation fraîche, migrations et gardes avec chaque pilote explicite ; suites store complètes réussies. Derniers compléments commentaires/autres utilisateurs revérifiés avec `-race` sur les trois pilotes.

### Task 8: Validation intégrée, audit et présentation du diff

**Files:** compléter `web/tests/browser/material-doux-audit.cjs` et sa notice `web/tests/browser/README.md` ; mettre à jour `docs/superpowers/reviews/2026-10-14-material-doux-audit.md` et créer `docs/superpowers/reviews/2026-10-30-material-doux-audit-fixes-verification.md` avec les preuves réellement obtenues.

**Interfaces:** le runner navigateur reçoit une URL locale de test et charge Playwright déjà fourni par l’environnement (chemin externe configurable si nécessaire), sans ajout de dépendance lourde ni secrets versionnés. Distinguer mode RPC simulées du scénario bout en bout réel. Un scénario manquant ou bloqué n’est pas compté PASS.

- [x] **1. Vérifier les prérequis** : Node 24.21.0, pnpm 11.0.1, Go 1.27, buf, Docker/TestContainers et Chromium. Outils déjà fournis ou extraits des images présentes ; aucune dépendance projet ajoutée. Compétences et documentation courante utilisées.
- [x] **2. Exécuter les suites frontend** : lint, tests et build réussis ; résultats et avertissements consignés dans le bilan. Option pnpm pré-script adaptée sans changement des scripts ni réinstallation.
- [x] **3. Exécuter les suites backend** : `-race -p 2` sur server/core, puis store pour les trois `DRIVER` explicites ; aucun sous-lancement perdant les options. `buf generate` et `buf lint` réussis. Variations gateway sans changement sémantique retirées du diff.
- [x] **4. Exécuter le navigateur** : trois scénarios natifs, matrice 16/16, sauvegarde et conflit sur backend local réel. La seconde copie est une vraie requête API concurrente, pas un deuxième appareil physique. Aucune modification du serveur distant.
- [ ] **5. Demander l’exemple exact utilisateur** et rejouer son parcours s’il est fourni ; sinon laisser l’action 5 partiellement validée avec blocage précis, sans prétendre livrer les cinq actions intégralement.
- [x] **6. Effectuer une revue finale indépendante** : deux constats Important reproduits puis corrigés en une passe rouge → vert, suites complètes relancées. Gitleaks et scan Semgrep explicite sans résultat ; distinction entre revue statique et exécution conservée.
- [x] **7. Consigner les résultats** : bilan versionné et audit actualisé ; diff complet préparé avec nouveaux fichiers et sorties générées, présentation avant tout commit. Aucun push ni image livrée.

**État de clôture :** seule l’étape 8.5 reste ouverte faute d’exemple exact fourni par l’utilisateur. Les quatre premières actions sont implémentées et vérifiées ; la cinquième est partiellement validée par les scénarios locaux. Voir le [bilan final](../reviews/2026-10-30-material-doux-audit-fixes-verification.md) pour les résultats, écarts et limites.

## Auto-revue du plan

- Les cinq actions ont une tâche : régressions navigateur 1/3/8 ; gestes et vide 1–3 ; brouillons 5 ; contenu et stockage 4/6/7 ; validation finale 8.
- Référence de contenu introduite en 4, persistée en 5 ; API existante sans précondition conservée.
- Les cinq cas de Review Focus sont affectés aux tâches 4/5/6/7.
- Les tests store utilisent `DRIVER` explicite pour ne pas reproduire la surestimation historique de la couverture race/filtre.
- Seule dépendance externe non résolue pour la clôture fonctionnelle : exemple exact utilisateur. Les outils absents seront signalés, pas remplacés par des preuves supposées.
