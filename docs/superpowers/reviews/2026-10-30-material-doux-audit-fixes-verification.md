# Vérification des correctifs Material doux — 2026-10-30

## Périmètre

Exécution native du [plan approuvé](../plans/2026-10-30-material-doux-audit-fixes.md),
sur `material-doux`, depuis `13953a191`. Changements non committés ; aucun push,
aucune image livrée et aucune modification du serveur distant. Le point de
cohérence documentaire précédent reste un constat antérieur aux correctifs.

## Corrections et régressions observées

| Sujet | Avant correction (rouge) | Après correction et preuve |
| --- | --- | --- |
| Poignée au survol | Chromium mesure un décalage de 28 px | Même scénario natif réussi, un seul MoveMemo et ancres exactes ; `MemoView.tsx` donne une largeur pleine à l’en-tête. |
| Item Markdown vide | Sept nouvelles assertions échouent : aucun item identifié | Analyse structurelle et extension : 50 tests réussis, couvrant vide, CRLF, séparateurs, sous-arbres, contenu interdit, undo et annulation. |
| Capture virtualisée | Auto-scroll arrêté à 512 px, `lostpointercapture` sur le bouton | Capture sur `view.dom` ; Chromium dépasse 2 000 px, vérifie le texte complet, une transaction au dépôt et undo exact. |
| Contenu concurrent | Les requêtes périmées et la condition sans masque content sont acceptées | Précondition optionnelle `expected_content=3`, comparée dans la transaction après la politique d’écriture ; tests API avec `-race`, origine vide/absente/valide/périmée, auteur retiré d’un Space et absence d’écriture après rejet. Référence originale maintenue côté éditeur. |
| Brouillons et pagination | Perte des cartes sur récupération `Aborted` échouée ; origine/texte vide non restaurés | Refetch séquentiel sans vidage du cache ; tests QueryClient et vrais hooks d’édition : texte/focus, remount, origine, isolation utilisateur/mémo et abandon explicite. |
| Ancre invisible | `A, X, B, C` refuse C entre A/B quand X devient illisible | Prédicat canonique de chaque pilote évalué dans la transaction ; ordre visible A/C/B, refus de X comme source/ancre, rang caché conservé et répétition sans nouvelle révision. |
| Rangs orphelins | Suppressions SQLite directe/autorisée/Space/utilisateur laissent un rang ; migration ne nettoie pas | Nettoyage transactionnel des suppressions ; migration `26.10.3` sur trois pilotes, rattrapage des orphelins sans renumérotation et réexécution sans effet. |

## Vérifications automatisées

Outils : Node 24.21.0 et Go 1.27 issus des images déjà présentes, pnpm 11.0.1,
buf et Chromium. Aucun changement de dépendance projet.

- `pnpm lint` : TypeScript et Biome réussis, 712 fichiers après la passe de revue.
- Suite finale `pnpm test --maxWorkers=2` après les deux corrections de revue :
  **206 fichiers, 1 901 tests réussis** (première suite : 205 fichiers/1 899 tests).
  Avertissement jsdom existant : `Window.scrollTo()` non implémenté.
- `pnpm build` : réussi ; avertissements connus `::highlight` et chunks >500 kB.
- `go test -count=1 -race -p 2 ./server/... ./core/...` : réussi.
  Suite complète relancée avec succès après les deux corrections de revue.
- `DRIVER=sqlite go test -count=1 -race -p 2 ./store/...` : réussi.
- Mêmes suites store avec `DRIVER=mysql` et `DRIVER=postgres` : réussies.
  Fixer `DRIVER` explicitement évite le sous-lancement qui perdait `-run`/`-race`.
  Compléments de tests source illisible/acteur inactif/archives, commentaires et
  rang d’un autre utilisateur revérifiés ensuite avec `-race` sur les trois pilotes.
- `buf generate` et `buf lint` : réussis. Les sorties Go/OpenAPI/TypeScript du
  nouveau champ sont incluses. Les variations équivalentes non déterministes des
  tables générées de gateway, sans rapport avec ce champ, ont été retirées du diff.
- `git diff --check` : réussi ; diff complet préparé séparément pour validation
  avant tout commit, y compris les nouveaux fichiers.
- Gitleaks sur le diff complet, nouveaux fichiers inclus : aucun secret détecté.
  Semgrep sur les fichiers source/tests/SQL modifiés avec `p/default`, métriques
  désactivées : aucun résultat bloquant. Le mode `auto` refuse de fonctionner sans
  métriques ; ce scan explicite ne prétend pas être l’exécution du hook `auto`.
  Aucun hook existant n’est modifié ni retiré.

Les commandes pnpm utilisent `--config.verify-deps-before-run=false` uniquement
pour éviter une réinstallation automatique du cache de dépendances préexistant.
Les scripts lint/test/build eux-mêmes sont inchangés.

## Navigateur et persistance

Runner versionné : `web/tests/browser/material-doux-audit.cjs`, usage et garde-fous
dans `web/tests/browser/README.md`.

- Régressions natives `card`, `capture` et `empty` : réussies avec RPC simulées.
- Mode `live`, sans interception : réussi sur le backend compilé depuis ce
  checkout, avec SQLite et données de test dédiées. Sauvegarde UI relue par API ;
  mise à jour concurrente acceptée, ancienne sauvegarde UI refusée avec
  `FailedPrecondition`/HTTP 400, contenu distant et brouillon ouvert conservés.
- La matrice clair/sombre/papier/système × 1440/390 px × LTR/RTL : **16/16 réussis**,
  à la souris sur desktop et par événements tactiles CDP à 390 px. Le mode système
  passe sombre → clair avec l’éditeur ouvert ; aucune erreur JavaScript ni
  débordement horizontal détecté. Ce RTL DOM ne valide pas les traductions arabes.
- Revue indépendante terminée : deux constats **Important**, aucun **Critical**
  ni **Minor**. Les deux ont été reproduits puis corrigés dans une seule passe :
  - auteur retiré d’un Space : une hypothèse correcte ou incorrecte de contenu
    reçoit maintenant le même refus de permission. Comparaison déplacée dans la
    transaction après la politique d’écriture ; test API rouge → vert avec `-race` ;
  - téléversement réussi suivi d’un conflit : les références rejoignent désormais
    le store et le draft avant la mise à jour du mémo. La relance et la restauration
    ne téléversent plus ces fichiers ; test avec vrais hooks rouge → vert. Les
    workers déjà engagés finissent avant de signaler une erreur partielle, autre
    régression rouge → vert. Groupe de tests ciblés : 15/15 réussis.
  Il n’y a pas de deuxième revue : les corrections sont vérifiées par leurs tests
  et les nouvelles suites complètes réussies, pas par un nouveau verdict indépendant.

## Limites, effets de bord et idempotence

- L’exemple exact de liste utilisateur n’a pas été fourni : **action 5 partielle**,
  même si les scénarios locaux réussissent. Pas de validation sur téléphone
  physique, Firefox ou Safari ; le tactile CDP ne les remplace pas.
- Les brouillons d’édition conservent texte, origine, métadonnées et pièces jointes
  déjà téléversées. Les fichiers locaux non téléversés ne sont pas sérialisés si
  une carte quitte la collection ou si la page est fermée.
- La précondition protège le contenu, pas une révision monotone de toutes les
  métadonnées. Les anciens clients qui omettent la précondition gardent leur
  comportement. Pas de fusion ni d’écrasement forcé automatique.
- Les répétitions de déplacement sans changement ne modifient pas la révision ;
  une sauvegarde conditionnelle devenue périmée peut être rejetée sans écriture.
- La migration supprime uniquement des métadonnées d’ordre orphelines ; elle ne
  supprime pas les mémos valides, ne change pas leurs dates et ne les renumérote pas.
- Régression vérifiée : suites complètes frontend et couches Go concernées, plus
  vrais événements navigateur. Cas limites : vide, CRLF, capture native,
  concurrence, ancres illisibles, restauration et orphelins trois pilotes.
- Analyse sécurité : pas de secret détecté, précondition vérifiée après la politique
  transactionnelle, SQL paramétré avec prédicats internes. Le constat de confidentialité
  de la revue a sa régression dédiée ; aucune garantie d’absence totale de défaut.

## Décisions d’exécution et coûts des écarts

- Travail maintenu dans le checkout `material-doux` accepté pour l’exécution native,
  sans déplacer les documents en attente : pas d’isolation par worktree supplémentaire.
- Titres de tâches normalisés en `Task N` pour l’extracteur de briefs : présentation
  seulement, aucun changement fonctionnel.
- Régression géométrique native préférée à un test tautologique de classe CSS :
  preuve du déplacement réel, au prix d’une dépendance de test à Chromium.
- Nettoyage des révisions utilisateur aussi sur MySQL/PostgreSQL, qui n’ont pas de
  FK pour cette table : deux instructions transactionnelles supplémentaires.
- Vérification pré-script pnpm désactivée pour éviter une réinstallation automatique :
  dépendances exercées par lint/tests/build, mais pas de garantie de fraîcheur pnpm.
- Variations de tables gateway générées sans changement sémantique retirées du diff :
  génération toujours non déterministe au niveau des octets, sans modification manuelle.
- Matrice visuelle séparée de la revue statique : résultats Chromium effectivement
  exécutés, pas de garantie supplémentaire sur appareils physiques/autres navigateurs.
- Exemple utilisateur non remplacé par un cas inventé : le problème initial exact
  ne peut pas être définitivement clôturé sans cet exemple.
- Le relecteur n’a pas relancé les suites lourdes : les résultats sont ceux de
  l’implémenteur, pas deux exécutions indépendantes.
- Le scan Semgrep utilise `p/default` explicite au lieu de `auto` pour conserver
  les métriques désactivées : 293 règles exécutées, zéro résultat sur 47 fichiers ;
  ce n’est pas une attestation d’exécution du hook pre-commit configuré.
