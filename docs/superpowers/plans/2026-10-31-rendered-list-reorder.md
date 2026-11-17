# Rendered List Reorder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Déplacer les items Markdown depuis les cartes et supprimer la gouttière grise résiduelle de l’éditeur.

**Architecture:** Extraire le moteur structurel pur existant dans un module partagé, en laissant le remappage CodeMirror dans son adaptateur. Relier les items rendus aux offsets source via leur nœud AST et ajouter un contrôleur Pointer Events limité aux listes sœurs. Enregistrer uniquement au dépôt, avec précondition de contenu et retour à la vérité serveur sur erreur.

**Tech Stack:** React 19, TypeScript, react-markdown, Pointer Events, React Query, CodeMirror 6, Vitest, Playwright ; aucune nouvelle dépendance.

**Spec:** `docs/superpowers/specs/2026-10-31-rendered-list-reorder-design.md`

**État final :** cinq tâches exécutées, sans commit. Les cases ci-dessous conservent
le plan initial ; le suivi d’exécution et les preuves finales sont dans
`docs/superpowers/reviews/2026-10-31-rendered-list-reorder-verification.md` et le
journal local `.superpowers/sdd/2026-10-31-rendered-list-reorder/progress.md`.

## Global Constraints

- Instance locale jetable avec base neuve uniquement ; ne pas toucher au serveur distant.
- Conserver tous les changements non committés existants.
- Aucun commit, push ou déploiement sans accord ; présenter le diff avant tout commit.
- Exécution native dans cette session, puis revue indépendante finale.
- Aucune nouvelle dépendance, migration ou modification de protocole nécessaire.

## Review Focus

- Listes mixtes scindées et sous-listes : identifier les frères source, jamais les seuls voisins DOM.
- Contenu modifié ou composant démonté pendant le geste : annuler sans écriture ni capture résiduelle.
- HTML brut et positions source absentes : ne jamais déplacer une portion de Markdown déduite approximativement.
- Case cochable pendant une sauvegarde : ne pas réécrire silencieusement un contenu périmé.
- Mémo compact, RTL et tactile : cible accessible, aucun déplacement involontaire de carte ni activation de lien.

## Cartographie des fichiers

- Créer `web/src/utils/list-reorder.ts` : index et transformations purs, sans CodeMirror.
- Modifier `web/src/components/MemoEditor/Editor/listReorder.ts` : adaptateur de sélection et réexports compatibles.
- Modifier `web/src/components/MemoEditor/Editor/editor.css` : neutraliser le parent de gouttière.
- Créer `web/src/components/MemoContent/ListReorderContext.tsx` : contrat optionnel entre contrôleur et items.
- Créer `web/src/components/MemoContent/useRenderedListReorder.ts` : capture, destination, scroll, annulation et dépôt.
- Modifier `web/src/components/MemoContent/index.tsx`, `types.ts` et `markdown/List.tsx` : connexion et poignées.
- Modifier `web/src/components/MemoView/components/MemoBody.tsx` : permissions et sauvegarde.
- Modifier `web/src/hooks/useMemoQueries.ts` : précondition optionnelle, sans casser les appelants existants.
- Étendre `web/tests/browser/material-doux-audit.cjs` ; nouveaux tests ciblés sous `web/tests/`.

### Task 1: Régressions des parcours signalés et gouttière

**Files:** `web/tests/browser/material-doux-audit.cjs`, `web/src/components/MemoEditor/Editor/editor.css`.

**Interfaces:** Conserver les modes simulé et `live` du runner ; le mode réel exige une instance dont `needsSetup` vaut `true`.

- [ ] Ajouter un parcours lecture avec `- rouge\n- bleu\n- vert` : poignée présente, dépôt du premier après le troisième, ordre final bleu/vert/rouge, une seule écriture ; exécuter et constater l’échec actuel sur l’absence de poignée.
- [ ] Ajouter le parcours éditeur : supprimer le `-` initial et médian de puces et tâches ; vérifier le texte exact, la perte de la seule poignée concernée, zéro nouvelle checkbox, fond parent transparent et bordures nulles ; exécuter et constater l’échec visuel actuel.
- [ ] Neutraliser `.memo-editor-content .cm-gutters` dans `editor.css`, sans modifier l’éligibilité des lignes ; vérifier aussi une liste ne contenant plus aucune poignée.
- [ ] Exécuter la régression gouttière en clair/sombre et vérifier qu’undo restaure texte et poignées. Le test de lecture reste rouge jusqu’à la tâche 4.

### Task 2: Moteur partagé sans changement de sémantique

**Files:** `web/src/utils/list-reorder.ts`, `web/src/components/MemoEditor/Editor/listReorder.ts`, `web/tests/editor-list-reorder.test.ts`, `web/tests/editor-list-reorder-extension.test.ts`.

**Interfaces:** Exporter depuis le module pur `ListReorderItem`, `ListReorderChange`, `ListReorderIndex`, `identifyListItems(source: string)`, `createListReorderIndex(source: string)` et `reorderListItem(source, from, target, side, index?)` avec leurs signatures actuelles. L’adaptateur conserve `remapListReorderSelection(selection: EditorSelection, change: ListReorderChange): EditorSelection` et réexporte les symboles publics existants.

- [ ] Ajouter un test important le module pur, comparant déplacements de puces, tâches mixtes, numérotation et sous-arbres aux résultats existants ; rejeter les destinations inter-listes et les déplacements nuls. Exécuter : échec attendu, module absent.
- [ ] Extraire le parseur et la validation, remplacer `satisfies ChangeSpec` par le type structurel local ; conserver le remappage de sélection dans l’adaptateur.
- [ ] Exécuter `cd web && pnpm test -- tests/editor-list-reorder.test.ts tests/editor-list-reorder-extension.test.ts` : toutes les assertions existantes et nouvelles passent, y compris items vides et sélections.

### Task 3: Mutation conditionnelle et sauvegarde sûre

**Files:** `web/src/hooks/useMemoQueries.ts`, `web/tests/rendered-list-save.test.tsx`.

**Interfaces:** Étendre les variables de `useUpdateMemo` avec `expectedContent?: string`, transmis tel quel à `memoServiceClient.updateMemo`, sans confondre `undefined` et `""`. Préserver rollback et invalidations existants.

- [ ] Écrire les tests : précondition transmise, chaîne vide préservée, ancien appel sans précondition inchangé, rollback sur échec et invalidation après conflit. Exécuter : échec attendu sur le champ manquant.
- [ ] Ajouter uniquement ce champ au contrat et à la requête ; ne pas modifier la politique globale de retry des mutations sans nécessité démontrée.
- [ ] Exécuter `cd web && pnpm test -- tests/rendered-list-save.test.tsx` : passage ; vérifier que le conflit ne déclenche pas de nouvelle écriture avec un contenu actualisé.

### Task 4: Poignées rendues et contrôleur de déplacement

**Files:** nouveaux contexte/hook, `MemoContent/index.tsx`, `MemoContent/types.ts`, `MemoContent/markdown/List.tsx`, `MemoView/components/MemoBody.tsx`, `web/tests/rendered-list-reorder.test.tsx`.

**Interfaces:** Ajouter à `MemoContentProps` une option `listReorder?: { pending: boolean; onCommit: (content: string, expectedContent: string) => void }`. Le hook `useRenderedListReorder(content: string, options?: MemoContentProps["listReorder"])` fournit le contexte des items et les propriétés du conteneur. Le contexte associe `node.position` à un `ListReorderItem` validé ; aucune dépendance obligatoire à MemoView dans le renderer réutilisable.

- [ ] Écrire des tests de rendu : poignées pour puces/tâches mixtes et items imbriqués, aucune pour HTML brut ou contexte absent ; liste scindée toujours associée au même groupe source. Exécuter : échec attendu.
- [ ] Implémenter contexte et poignées avec nom accessible traduit, `type="button"`, styles logiques RTL et `touch-action` limité à la poignée. Réutiliser les libellés existants de réorganisation.
- [ ] Écrire des tests du geste : dépôt valide appelle une fois `onCommit(result, original)` ; zéro appel pour clic, cible invalide, déplacement nul, Échap, pointercancel, changement source et démontage. Vérifier absence d’activation de lien, checkbox ou drag de carte depuis la poignée. Exécuter : échec attendu.
- [ ] Implémenter le contrôleur : seuil de mouvement, capture sur conteneur stable, recherche de cible par offsets et validation du moteur, indicateur de destination, auto-scroll, nettoyage complet. Garder le DOM Markdown dans l’ordre source jusqu’au dépôt.
- [ ] Connecter `MemoBody` seulement pour les mémos modifiables non floutés ; au dépôt appeler `useUpdateMemo` avec `updateMask: ["content"]` et la précondition. Afficher l’erreur selon les conventions existantes, invalider/recharger sur conflit, interdire un second geste pendant l’écriture et annuler si le mémo source change.
- [ ] Tester succès, réseau en échec, conflit, changement de droits, concurrence avec une checkbox et contenu compact ; ne pas laisser une ancienne réponse remplacer silencieusement une donnée plus récente.
- [ ] Exécuter `cd web && pnpm test -- tests/rendered-list-reorder.test.tsx tests/rendered-list-save.test.tsx`, puis la régression navigateur lecture de la tâche 1 : passage.

### Task 5: Validation réelle et revue du diff

**Files:** `web/tests/browser/material-doux-audit.cjs`, `docs/superpowers/reviews/2026-10-31-rendered-list-reorder-verification.md`.

**Interfaces:** Réutiliser le mode `live`, variables d’environnement et garde d’instance neuve du runner existant ; créer une nouvelle base hors dépôt, jamais réutiliser la base de l’utilisateur sur 8083/3003.

- [ ] Étendre les parcours navigateur : puces, tâches, listes mixtes, numérotation, sous-listes, item vide, annulation, scroll, carte compacte, tactile et RTL ; vérifier les liens et cases cochables après déplacement.
- [ ] Démarrer backend local et Vite sur ports disponibles, base neuve ; contrôler `needsSetup` avant création des données. Déplacer en lecture puis relire par RPC et recharger la page : Markdown attendu conservé et une seule mise à jour au dépôt.
- [ ] Simuler une modification concurrente réelle entre début du geste et dépôt : refus sans écrasement, message visible et contenu serveur récupéré. Vérifier qu’aucune requête automatique supplémentaire ne réapplique le déplacement.
- [ ] Exécuter `cd web && pnpm lint`, `cd web && pnpm test`, `cd web && pnpm build`, puis la matrice navigateur clair/sombre, desktop/tactile et LTR/RTL ; consigner commandes, résultats et limites. Employer les runtimes locaux déjà identifiés si le PATH système ne convient pas.
- [ ] Exécuter `git diff --check` ; demander une revue indépendante finale incluant les changements antérieurs non committés et ce correctif, sans autoriser de modifications par le reviewer ; traiter les anomalies démontrées et relancer les vérifications concernées.
- [ ] Présenter le diff complet actualisé et le bilan : régressions, cas limites, sécurité, effets de bord et absence de retry après conflit. Arrêter uniquement les serveurs créés pour ces tests. Aucun commit automatique.

## Auto-revue du plan

- Les cinq étapes approuvées sont couvertes par les tâches 1 à 5.
- Les cinq risques de Review Focus ont chacun un test prévu aux tâches 3 à 5.
- Les contrats partagés conservent les noms du moteur existant ; la précondition est optionnelle pour les appelants existants.
- L’extraction ne change pas la structure Markdown ; seules les actions explicitement déposées écrivent le contenu.
- Les preuves du chantier précédent ne remplacent pas les vérifications de ce nouveau correctif.
