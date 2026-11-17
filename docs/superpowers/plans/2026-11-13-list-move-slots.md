# List Move Slots Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Intégrer le déplacement validé dans la maquette : premier item reconnu, bloc source visible et véritables emplacements avant/après le texte normal, en lecture et dans l’éditeur.

**Architecture:** Garder Markdown comme source canonique. Un moteur pur décrit les items et les emplacements structurels ; deux adaptateurs mesurent leur géométrie et affichent le même retour visuel. La sauvegarde reste conditionnelle et unique au dépôt ; corriger d’abord le typage des caches qui fait échouer les succès dans la vue détail.

**Tech Stack:** React 19, TypeScript, CodeMirror 6, mdast/CommonMark/GFM, React Query v5, Pointer Events, Vitest et Playwright ; aucune dépendance nouvelle.

**Spec:** `docs/superpowers/specs/2026-11-13-list-move-slots-design.md`

## Global Constraints

- Conserver tous les changements non committés existants, y compris `.pre-commit-config.yaml`.
- Aucun commit, push ou déploiement sans accord ; présenter le diff avant tout commit.
- Ne pas toucher au serveur distant ni aux bases utilisées par l’utilisateur.
- Exécuter les tests d’écriture uniquement sur une instance locale jetable neuve.
- Garder React, CodeMirror et le rendu Markdown existants, sans nouvelle dépendance.
- Exécution native dans cette session, puis une revue indépendante finale.
- Une seule écriture conditionnelle au dépôt ; aucun rejeu automatique après erreur.

## Review Focus

- Source ambiguë : distinguer continuation de liste et paragraphe indépendant, sans perte ni déplacement silencieux de texte.
- Numérotation et séparateurs : ne pas fusionner un item avec un paragraphe, même après changement du premier numéro.
- Ouverture du placeholder : aucune oscillation de cible quand la géométrie change, y compris sous auto-scroll.
- Caches hétérogènes : pages `comments`, requêtes sans pages, tombstones et valeurs plus récentes doivent résister à un succès tardif.
- DOM interactif et document long : indices des tâches, focus, sélection CodeMirror et limites compactes restent corrects pendant le geste.

## Cartographie des fichiers

- `web/src/hooks/useMemoQueries.ts` : gardes de collections exactes et parcours de cache sûrs.
- Créer `web/src/utils/list-source.ts` : parseur partagé et étendues source, y compris items isolés ; pas de dépendance CodeMirror.
- Adapter `web/src/utils/list-reorder.ts` : conserver l’API de permutation actuelle sur le parseur partagé.
- Créer `web/src/utils/list-move.ts` : emplacements intra-liste/inter-blocs, transformation sûre et remappage de positions.
- Créer `web/src/utils/list-drop-slots.ts` : choix géométrique pur d’une cible, interstices et stabilité.
- Adapter `web/src/components/MemoContent/ListReorderContext.tsx`, `useRenderedListReorder.ts`, `markdown/List.tsx`, `index.tsx` et `MemoMarkdownRenderer.tsx` : index, ancres et intégration du geste.
- Créer `web/src/components/MemoContent/ListMoveFeedback.tsx` et `list-move.css` : aperçu inerte, surlignage et espace visible ; tokens existants.
- Créer `web/src/utils/rehype-plugins/rehype-list-move-anchors.ts` : ancres de blocs validées à partir des positions source, uniquement pour les rendus réorganisables.
- Adapter `web/src/components/MemoEditor/Editor/listReorder.ts`, `listReorderExtension.ts`, `editor.css` : moteur, sélection, décorations et widgets sans modifier la source pendant la prévisualisation.
- Tests ciblés sous `web/tests/`, runner existant `web/tests/browser/material-doux-audit.cjs`, bilan sous `docs/superpowers/reviews/`.

### Task 1: Supprimer l’exception de cache en vue détail

**Files:** `web/src/hooks/useMemoQueries.ts`, `web/tests/rendered-list-save.test.tsx` ; compléter les tests de cache existants qui appellent ces fonctions.

**Interfaces:** Garder les signatures publiques de `useUpdateMemo(options?: { retry: false })`, `findMemoInCollectionQueries` et `memoDetailQueryOptions`. Les gardes `isMemoListResponse` et `isInfiniteMemoListData` ne reconnaissent que des collections de mémos valides, pas toute query infinie.

- [ ] Écrire le test `updates a memo with infinite comments cached without throwing` : QueryClient réel, détail `A`, query commentaires `{ pages: [{ comments: [] }], pageParams: [""] }`, sauvegarde conditionnelle vers `B` ; attendre résolution, détail `B` et commentaires inchangés. Écrire les variantes avec pages vides, page inconnue et collections de mémos simples/infinies. Exécuter `cd web && pnpm test -- tests/rendered-list-save.test.tsx` : échec actuel `.memos.some` attendu pour les commentaires.
- [ ] Rendre les gardes discriminantes ; auditer tous leurs consommateurs, dont `discardUnavailableMemo`, patch et recherche. Ignorer les données sans structure `memos` plutôt que les convertir implicitement ; ne pas retirer les invalidations des commentaires.
- [ ] Exécuter le même fichier : passage des nouveaux tests et des protections existantes tombstone/succès tardifs/retry. Vérifier aussi que `findMemoInCollectionQueries` ne lève pas avec une query de commentaires placée avant la timeline dans le cache.

### Task 2: Modèle source avec items isolés et destinations inter-blocs

**Files:** nouveaux `web/src/utils/list-source.ts`, `list-move.ts`, adapter `list-reorder.ts` ; `web/tests/list-move.test.ts`, `shared-list-reorder.test.ts`, `editor-list-reorder.test.ts`.

**Interfaces:**
- `parseListSource(source: string): Root` dans `list-source.ts` partage la grammaire de lecture (GFM, setext désactivé comme `remarkDisableSetext`) sans splitter les listes mixtes ni dépendre des composants React. Les deux moteurs dérivent leurs métadonnées du même AST source.
- `createListMoveIndex(source: string): ListMoveIndex` produit `{ source, items, slots, move }`.
- `ListMoveItem` contient `{ from: number; to: number; listFrom: number; depth: number }` et les métadonnées nécessaires au contrôle de structure.
- `ListMoveSlot` contient `{ id: string; from: number; to: number; side: "before" | "after"; kind: "item" | "block"; listFrom?: number }`. Identité dérivée uniquement des offsets et du contexte source, jamais d’un index DOM.
- `ListMoveIndex.move(from: number, slotId: string): ListMoveChange | null` ; `ListMoveChange` contient `{ from: number; to: number; insert: string; mapPosition: (position: number) => number }`.
- `moveListItem(source: string, from: number, slotId: string, index?: ListMoveIndex): ListMoveChange | null` revalide la source au dépôt.
- L’API historique de `list-reorder.ts` reste disponible pour ses appelants/tests ; les nouveaux contrôleurs utilisent `list-move.ts`.

- [ ] Écrire les fixtures littérales : `Avant\n\n- A\n\nAprès` devient `- A\n\nAvant\n\nAprès` en première position et `Avant\n\nAprès\n\n- A` en dernière ; un seul item doit être dans `items`. Vérifier les destinations avant/entre/après, et zéro résultat pour la position courante ou un slot inexistant. Exécuter `cd web && pnpm test -- tests/list-move.test.ts` : échec attendu, moteur absent.
- [ ] Écrire les tests de conservation : texte attaché et sous-listes voyagent ensemble ; `- A\ntexte` ne devient pas silencieusement deux blocs ; paragraphes séparés inchangés ; tâches cochées/décochées ; item vide ; CRLF ; absence de newline finale ; français/emoji et marqueurs numérotés de largeurs différentes.
- [ ] Extraire le parseur source partagé, exposer les items isolés et les limites de blocs sans changer le rendu Markdown. Garder opaques code/HTML ; les sous-listes proposent leurs emplacements entre frères, pas une modification implicite du niveau.
- [ ] Implémenter `moveListItem` par extraction/insertion minimale et ajout des séparateurs nécessaires. Reparser et comparer les contenus/relations structurelles attendus, en n’autorisant que le changement de placement et les marqueurs numérotés nécessaires ; ne pas simplement enlever la validation AST.
- [ ] Ajouter la régression `paragraphe\n1. A\n2. B\n3. C` : déplacer `A` après `C` doit conserver le paragraphe séparé et l’ordre rendu de la liste commençant à 1. Tester aussi déplacement à côté d’une autre liste et retrait du dernier item d’un groupe ; aucun marqueur orphelin ni fusion involontaire.
- [ ] Tester les règles proposées au plan : insertion dans une autre liste principale de même famille/marqueur rejoint celle-ci ; types incompatibles non convertis, limites extérieures seulement ; mélange puces/tâches conservant chaque checkbox. Un item numéroté extrait et isolé repart à 1, un groupe existant garde son départ ; vérifier aussi un groupe commençant à 7.
- [ ] Tester `mapPosition` à l’intérieur de l’item, dans une sous-liste, dans le texte normal traversé et après le remplacement ; vérifier l’ajout de séparateurs et la variation de largeur des numéros.
- [ ] Exécuter `cd web && pnpm test -- tests/list-move.test.ts tests/shared-list-reorder.test.ts tests/editor-list-reorder.test.ts` : passage, ou documenter toute assertion historique devenue intentionnellement différente pour les singletons.

### Task 3: Zones de visée continues et ancres fiables en lecture

**Files:** `web/src/utils/list-drop-slots.ts`, `rehype-list-move-anchors.ts`, `MemoMarkdownRenderer.tsx`, `ListReorderContext.tsx`, `useRenderedListReorder.ts`, `web/tests/list-drop-slots.test.ts`, `rendered-list-reorder.test.tsx`.

**Interfaces:** `pickListDropSlot(bands: readonly ListDropSlotBand[], x: number, y: number, activeSlotId?: string): string | null` ; une bande contient `{ id, left, right, top, bottom }` et ne fait aucune lecture DOM. Le hook conserve la capacité optionnelle `listReorder` de `MemoContentProps`, mais son contexte transporte désormais `ListMoveIndex` et un `slotId`.

- [ ] Écrire les tests géométriques : le milieu d’un interstice est une cible ; première/dernière bande accessibles ; déplacement horizontal dans la largeur du contenu ne perd pas la cible ; sortie du mémo annule la cible ; rester dans l’espace ouvert conserve le même slot. Exécuter `cd web && pnpm test -- tests/list-drop-slots.test.ts` : échec attendu, fonction absente.
- [ ] Implémenter les bandes continues à partir des milieux entre frontières des blocs visibles ; utiliser des coordonnées avant ouverture du placeholder ou retirer son décalage des mesures. L’espace ouvert lui-même garde sa cible. Exclure les régions clippées/masquées et les descendants de la source.
- [ ] Ajouter les tests du vrai pipeline de rendu : paragraphe/listes mixtes scindées/items isolés correspondent à leurs offsets ; aucun attribut source arbitraire provenant du HTML utilisateur ne crée une cible. Ajouter les ancres après sanitation, uniquement sur des positions reconnues par l’index ; préserver les ancres de titres et les footnotes.
- [ ] Étendre la mémorisation de `MemoMarkdownRenderer` si une nouvelle prop d’ancres est ajoutée : un changement de capacité d’écriture doit ajouter/retirer les ancres et contrôles, sans attendre un changement de contenu.
- [ ] Adapter la capture sur conteneur stable au nouveau moteur, avec annulation sur Échap/cancel/perte de capture/blur/source/droits/démontage, sans écriture pendant les mesures. Ne pas modifier l’ordre DOM ni les indices de tâches avant la sauvegarde.
- [ ] Exécuter `cd web && pnpm test -- tests/list-drop-slots.test.ts tests/rendered-list-reorder.test.tsx` : toutes les cibles mesurées et les annulations passent ; aucun `MoveMemo` déclenché par la poignée de liste.

### Task 4: Retour visuel validé et interactions réelles

**Files:** nouveaux `MemoContent/ListMoveFeedback.tsx`, `list-move.css` ; adapter `markdown/List.tsx`, `index.tsx`, `TaskListItem.tsx` seulement si nécessaire ; `web/tests/list-move-feedback.test.tsx`, `task-list-item-check-all.test.tsx`, `rendered-list-save.test.tsx`.

**Interfaces:** `ListMoveFeedback` consomme l’état du hook (source identifiée, limites mesurées, slot et position du pointeur), pas les clients RPC. L’aperçu est inerte/aria-hidden et hors du conteneur utilisé pour compter les tâches ; l’espace est purement visuel.

- [ ] Écrire les tests : tout le bloc source reçoit l’état actif ; un espace de 40 à 120 px s’ouvre réellement ; le ghost n’ajoute aucun contrôle actif/tabbable ni doublon d’id ; nettoyer tous les styles et éléments à l’annulation. Exécuter `cd web && pnpm test -- tests/list-move-feedback.test.tsx` : échec attendu.
- [ ] Implémenter le fond violet/contour avec les tokens existants, l’aperçu flottant et le libellé traduit du slot. Pour ouvrir l’espace en lecture, utiliser les ancres et un espacement visuel réversible sans insérer de faux `li.task-list-item` ni réordonner les tâches ; ne pas casser la structure valide des `ul/ol`.
- [ ] Vérifier le contraste en clair/sombre, les propriétés logiques RTL, le focus visible et la limitation `touch-action` à la poignée. Réutiliser les libellés traduits existants ; ajouter uniquement les nouveaux libellés indispensables selon les règles locales.
- [ ] Étendre les régressions d’interaction : case cochable après dépôt, lien toujours ouvrable, double-clic d’édition non déclenché par la poignée, nouvel item et nouvelle liste sauvegardables. Pendant l’écriture, garder la désactivation et `expectedContent`/`retry:false`.
- [ ] Exécuter `cd web && pnpm test -- tests/list-move-feedback.test.tsx tests/rendered-list-reorder.test.tsx tests/rendered-list-save.test.tsx tests/task-list-item-check-all.test.tsx` : passage, sans dépendance à une maquette ou à des composants d’édition factices.

### Task 5: Parité CodeMirror, sélection et undo

**Files:** `MemoEditor/Editor/listReorder.ts`, `listReorderExtension.ts`, `editor.css`, `web/tests/editor-list-reorder-extension.test.ts`, `editor-list-reorder.test.ts`.

**Interfaces:** Ajouter `remapListMoveSelection(selection: EditorSelection, change: ListMoveChange): EditorSelection` en conservant la fonction historique. L’extension consomme les items/slots du moteur et utilise les bandes de la tâche 3 ; la présentation suit la tâche 4 avec les décorations/widgets CodeMirror.

- [ ] Écrire les tests : poignée sur `- A` seul ; déplacement avant/après un paragraphe ; une seule mutation au dépôt ; undo restitue chaque caractère, y compris les séparateurs ; plusieurs sélections et positions après l’item correctement remappées. Exécuter les deux fichiers éditeur : échecs actuels attendus sur singletons et destinations inter-blocs.
- [ ] Afficher l’état source par décorations de toute l’étendue, pas seulement `aria-pressed` sur la poignée. Ouvrir le slot via un widget de bloc sans modifier le document ; mesurer hors de la phase d’update interdite par CodeMirror.
- [ ] Adapter les mesures aux blocs estimés/virtualisés ; conserver la capture sur `view.dom`, pas sur un marqueur démontable. Ne pas relancer une validation AST coûteuse à chaque frame si source et slot n’ont pas changé.
- [ ] Au dépôt revalider, appliquer une transaction isolée et le remappage complet. Tester cancel, changement de source/readOnly, focus, longs blocs, CRLF normalisé de l’éditeur et retour au placement initial.
- [ ] Exécuter `cd web && pnpm test -- tests/editor-list-reorder-extension.test.ts tests/editor-list-reorder.test.ts tests/list-move.test.ts` : passage des anciens parcours et des nouveaux ; zéro mutation lors de preview/annulation.

### Task 6: Application réelle, revue et diff

**Files:** `web/tests/browser/material-doux-audit.cjs`, nouveau `docs/superpowers/reviews/2026-11-13-list-move-slots-verification.md`.

**Interfaces:** Garder la garde `needsSetup: true` des modes réels et les paramètres du runner. Ajouter des scénarios distincts pour slots, création, tâches, vue détail avec commentaires et conflits.

- [ ] Ajouter aux parcours navigateur : `- A` isolé, saisie d’un second item, suppression du marqueur, dépôt dans les interstices, avant/après texte normal, aux deux extrémités, numérotation après paragraphe, item vide et sous-liste attachée. Vérifier le Markdown attendu, pas seulement un changement DOM.
- [ ] Tester auto-scroll et stabilité du slot pendant plusieurs frames à pointeur immobile ; sortie du mémo et Échap sans écriture ; cartes compactes, liens et cases cochables avant/après déplacement.
- [ ] Exécuter la matrice lecture/éditeur × souris/tactile × clair/sombre × LTR/RTL. Capturer les états source/placeholder/ghost et inspecter les captures, avec la maquette comme référence visuelle, pas comme oracle fonctionnel.
- [ ] Démarrer une instance locale neuve indépendante de celle de l’utilisateur ; sauvegarder depuis timeline et détail avec pages de commentaires réellement chargées, recharger et relire par RPC. Créer une liste, cocher une tâche après déplacement, puis provoquer un conflit et une erreur réseau : aucun écrasement ni retry automatique.
- [ ] Exécuter `cd web && pnpm lint`, `cd web && pnpm test`, `cd web && pnpm build`, puis `git diff --check`. Consigner les erreurs réelles et limites ; ne pas augmenter un timeout pour masquer un défaut sans diagnostic.
- [ ] Demander une revue indépendante finale en lecture seule de tout le chantier non committé, avec attention aux cinq risques Review Focus ; reproduire les anomalies importantes/critique par un test rouge avant correction, puis relancer la suite.
- [ ] Documenter la matrice et les limites d’imbrication/Markdown, mettre à jour le journal, présenter le diff complet sans commit automatique. Arrêter uniquement les serveurs créés pour les tests, pas l’instance de l’utilisateur.

## Auto-revue

- Premier item, source visuelle et destinations : tâches 2 à 5 ; interactions réelles et caches : tâches 1, 4 et 6.
- Les cinq classes de Review Focus sont testées explicitement, pas déléguées au seul retour de la maquette.
- Le rendu reste Markdown ; la maquette ne devient pas un second éditeur.
- Les trois types publics `ListMoveItem`, `ListMoveSlot`, `ListMoveChange` sont communs aux deux adaptateurs ; le moteur ne dépend pas de CodeMirror ni du DOM.
- Les effets de bord autorisés sont des séparateurs et marqueurs numérotés nécessaires ; ni le texte ni les états des tâches ne doivent être réécrits par opportunisme.
- Relecture de conception indépendante `ses_e2b4ac80affeaZ2VuvrrIRkLOh` : deux décisions produit relevées (jonction d’une autre liste et numérotation d’un item extrait). Les règles proposées ci-dessus sont soumises avec le plan, pas présentées comme un accord utilisateur déjà acquis.
