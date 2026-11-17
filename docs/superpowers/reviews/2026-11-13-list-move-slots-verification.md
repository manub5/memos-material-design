# Déplacement des listes — vérification finale

Plan : `docs/superpowers/plans/2026-11-13-list-move-slots.md`.
Conception : `docs/superpowers/specs/2026-11-13-list-move-slots-design.md`.
Reprise des vérifications le 17 novembre 2026. Aucun commit, push ou déploiement.

## Périmètre

- Poignée dès le premier item, en lecture et dans CodeMirror.
- Source complète démarquée, aperçu textuel inerte, espace d’insertion de 40 à 120 px.
- Déplacement des items principaux avant/après des blocs ordinaires ; sous-listes et continuations attachées.
- Sous-items limités à leurs frères ; aucune conversion automatique du type de marqueur.
- Jonction des listes compatibles ; extraction numérotée à partir de 1, début existant conservé.
- Une seule écriture conditionnelle au dépôt ; aucune modification du document ni de l’ordre DOM des tâches pendant l’aperçu.
- Garde des caches distinguant pages de mémos et pages de commentaires.

## Preuves automatisées

Commandes depuis `web/`, Node 24.22.3 et pnpm 11.0.1 :

| Vérification | Résultat du 17 novembre |
| --- | --- |
| `pnpm lint` | Passe après traitement de l’alerte HTML : TypeScript et Biome, 728 fichiers |
| `pnpm test --maxWorkers=2` | Passe après traitement de l’alerte HTML : 213 fichiers, 1 981 tests |
| `pnpm build` | Passe |
| `git diff --check` (racine) | Passe |

Les commandes pnpm utilisent `pnpm_config_verify_deps_before_run=false` pour ne pas déclencher d’installation implicite ; les dépendances et le lockfile restent inchangés.
L’avertissement jsdom `scrollTo` est préexistant. Le build signale des chunks volumineux et le temps passé dans les plugins, sans échec.

Régressions couvertes : annulation et absence d’écriture pendant l’aperçu, sélection/undo CodeMirror, cache avec commentaires et succès tardifs, brouillons et uploads, cases cochables et DOM des tâches.
Cas limites couverts : item unique/vide, sous-liste attachée, continuation Markdown, paragraphes, CRLF, Unicode, numérotation et changement de largeur 9→10, cibles invalides, pages de cache nulles/inconnues et tombstones.

## Navigateur et backend

Dernière exécution après les corrections de revue : **25/25 scénarios réussis**, sans erreur JavaScript ni débordement horizontal :

- Matrice lecture/éditeur × souris/tactile × clair/sombre × LTR/RTL : **16/16**.
- Régressions `card`, `capture`, `empty`, `gutter`, `rendered`, `rendered-cases`, `rendered-scroll`, `rendered-permissions` : **8/8**.
- `live-rendered` sur backend recompilé depuis les sources actuelles et nouvelle base SQLite jetable : timeline, création par l’éditeur, cochage après déplacement, détail avec commentaires chargés, relecture RPC/rechargement, conflit `failed_precondition` et panne réseau sans rejeu : **passe**.

Les 24 captures d’aperçu de la matrice ont été inspectées en planche-contact, avec vues détaillées représentatives : source distincte, espace ouvert et aperçu flottant, en clair/sombre et LTR/RTL. Cela ne constitue pas une mesure exhaustive de contraste.
Captures et base jetable : `/tmp/user/1000/opencode/memos-final-tools/browser-final-iot6nhy_/` ; journaux : `.superpowers/sdd/2026-11-13-list-move-slots/final-browser-*.log`.
Les deux processus de test ont été arrêtés par l’orchestrateur ; aucun écouteur sur 3006/8086 au contrôle final. Aucun accès à l’ancienne instance utilisateur ni à ses données. L’instance utilisateur 3005/8085, annulée par le redémarrage de l’environnement, n’a pas été relancée ni modifiée par cette vérification.

Le build Go passe. La suite `DRIVER=sqlite go test -race ./server/... ./core/... ./store/...` passe intégralement. Les régressions d’ordre, de migrations, de précondition et de concurrence passent aussi avec `-race` sur MySQL et PostgreSQL, dans des conteneurs jetables.
La commande sans `DRIVER` a été interrompue après dix minutes dans son lanceur multi-pilotes : elle n’est pas présentée comme réussie. Les commandes explicites évitent en outre que ce lanceur perde le drapeau `-race` de son parent.

Filtre ciblé exécuté séparément avec `DRIVER=mysql` et `DRIVER=postgres` :

```bash
go test -v -race -count=1 -timeout=180s -run 'Test(MemoOrder|MoveMemo|MemoMutationRevalidatesPreparedState|MemoMutationConcurrentWritersCommitOnlyOneCompleteChange)' ./store/test/...
```

Ces résultats ne sont pas présentés comme une nouvelle exécution de toute la suite store sous MySQL/PostgreSQL.

Gitleaks sur le diff complet, nouveaux fichiers compris : aucun secret détecté.
Le scan Semgrep initial `p/default`, métriques désactivées, remontait un signal bloquant préexistant sur `CodeBlock.tsx` et son `dangerouslySetInnerHTML`. La première tentative de commit avec hooks activés a confirmé ce blocage. Son traitement ultérieur est décrit ci-dessous ; aucune règle ni aucun hook n’a été désactivé.

## Revue indépendante

La première tentative a été interrompue par une limite d’usage, sans verdict. La revue indépendante suivante (`ses_e16dd25a7ffeSOiOGQ27xJ59TG`) a examiné tout le chantier non committé, backend/SQL compris : aucun Critical, deux Important et un Minor. Une seule passe de corrections suit cette revue ; pas de seconde revue prétendue.

| Constat | Reproduction avant correction | Correction et preuve ciblée |
| --- | --- | --- |
| Item numéroté vide sans espace bloquant les déplacements | Trois tests échouent : `1.`, `1)` et liste étrangère contenant `1.` | Préfixe vide reconnu jusqu’à la fin d’item ; tests du moteur et des adaptateurs passent |
| Succès tardif remplaçant une valeur récente | Six tests échouent : détail/liste/infinie × retour A→B→A ou métadonnées récentes à contenu identique | Compteurs d’écriture du cache capturés avant la mutation ; cache évolué invalidé sans publication de l’ancienne réponse ; tests passent |
| Renumérotation d’un groupe non concerné | Régressions rouges sur une liste extérieure et un parent ; sous-liste transportée également couverte | Renumérotation limitée aux groupes effectivement modifiés ; tests passent |

Le dernier constat a été reclassé Important par l’exécutant : modifier silencieusement une autre liste est une réécriture non autorisée de la source canonique, même si son rendu reste équivalent.
Le contrôle de cache est volontairement conservateur : une écriture ailleurs dans les queries de mémos pendant la mutation peut provoquer un rafraîchissement supplémentaire plutôt que la publication de la réponse.

Une suite complète après corrections a rencontré le timeout existant de 5 s dans `locale-resources > references every English key and reviews every computed key pattern` sous charge concurrente (1 974 autres tests passaient). La relance complète avec deux workers passe en 160,40 s, sans changer ce timeout. Les erreurs intermédiaires de vérification et leurs journaux ne sont pas masquées.

## Effets de bord et limites

- Séparateurs Markdown et numéros peuvent changer pour préserver la structure ; pas de réécriture opportuniste du texte ou des états cochés.
- Les listes compatibles devenues contiguës forment une liste Markdown unique.
- `- A\ntexte` peut désigner une continuation du même item : le bloc entier se déplace.
- Un dépôt sans changement ou invalide n’écrit rien ; un conflit ou une erreur réseau ne rejoue pas automatiquement la mutation.
- Aucun changement d’imbrication par glissement. Les contenus opaques ne deviennent pas des cibles internes.
- Les anciennes bases et captures temporaires ont disparu au redémarrage ; les journaux du chantier sous `.superpowers/sdd/2026-11-13-list-move-slots/` sont conservés, sans être des fichiers versionnés.

### Points délibérément non attestés par la revue

- Clavier intégral et changement horizontal d’imbrication : exclus du périmètre validé ; ces gestes ne sont pas livrés.
- Blocs opaques : frontières seulement, pour préserver la structure ; pas de réorganisation interne.
- Précondition serveur : contenu seulement, sans verrou monotone global des métadonnées/ABA ; l’ABA de cache identifié est corrigé.
- Fichiers locaux non téléversés : non persistés après fermeture/démontage ; resélection nécessaire. Les fichiers déjà téléversés et le brouillon sont conservés.
- Révocation immédiate de toutes les copies déjà affichées : pas de garantie globale ; certaines copies peuvent attendre leur rafraîchissement, sans nouveau droit d’écriture.
- Géométrie, auto-scroll, clipping compact, focus : preuves navigateur de l’auteur, pas d’attestation visuelle indépendante ; limite d’indépendance de ces preuves.
- Téléphones physiques, Firefox/Safari, contraste exhaustif, performances à grande échelle : non vérifiés ; compatibilité résiduelle non démontrée.
- Exemple original utilisateur absent, autres cases historiques, release/déploiement : non jugés ; validation locale seulement, pas de garantie distante.

## Décisions d’exécution

- Conserver le checkout `material-doux` et les prérequis non committés plutôt que créer une isolation Git supplémentaire ; risque : absence d’isolation additionnelle, compensée par le snapshot initial.
- Ne pas committer ni supprimer les preuves locales, conformément à l’accord utilisateur ; conséquence : les preuves reposent sur les fichiers locaux plutôt que sur des commits.
- Adapter les anciennes assertions interdisant les destinations inter-listes/paragraphes au périmètre approuvé ; ces destinations sont désormais volontairement utilisables.
- Fusionner les groupes compatibles devenus adjacents conformément à Markdown, sans séparateur HTML invisible ; conséquence : ils ne restent pas deux listes artificiellement séparées.
- Désactiver l’installation automatique de pnpm pour les vérifications ; limite : dépendances existantes vérifiées, pas une installation propre.
- Reclasser la renumérotation étrangère comme importante ; coût : une correction supplémentaire limitée au respect du contrat source, sans élargissement fonctionnel.

## Livraison locale

Les trois constats de revue ont leurs régressions rouge→vert et la suite complète est verte après correction. Aucun constat mineur restant différé après requalification.
À la clôture des vérifications initiales : branche `material-doux`, HEAD inchangé `13953a191cc0c39430316603da6821405678c3c9`, aucun commit, merge, push ou déploiement. Tous les changements antérieurs sont conservés, y compris `.pre-commit-config.yaml`. L’autorisation ultérieure de commit et push est consignée ci-dessous.
Diff complet incluant les fichiers non suivis : `.superpowers/sdd/2026-11-13-list-move-slots/final-complete.diff`.

## Contrôles avant commit et push autorisés ensuite

L’utilisateur a ensuite autorisé le commit et le push vers `fork/material-doux`, après contrôle des secrets, puis le traitement de l’alerte Semgrep bloquante.

- Scan du diff exact préparé : aucun secret détecté ; pas de `.env`, clé, certificat, base de données, log ou donnée runtime dans l’index.
- Scan de tout l’arbre candidat : sept signaux dans des fichiers strictement identiques à ceux déjà présents sur `fork/material-doux` : six exemples/fixtures de tests et un `tokenHash` de seed statique, sans jeton d’accès en clair. Aucun autre commit local n’était en attente avant cette livraison.
- Le hook de fin de fichier a retiré une ligne vide terminale du proto TypeScript généré ; aucune édition manuelle de son contenu généré.

### Traitement de l’alerte HTML

Choix d’exécution : supprimer réellement `dangerouslySetInnerHTML`, plutôt que supprimer la règle ou contourner les hooks. La sortie de highlight.js est parsée en AST avec `unified`/`rehype-raw`, déjà dépendances du projet, sans DOM de navigateur ni chargement de ressource. Seuls texte et spans de coloration deviennent des nœuds React ; seuls les noms de classes de coloration autorisés sont conservés. Toute autre balise déclenche le repli vers la source littérale. Le texte brut est échappé par React.

Les régressions ont montré avant correction l’insertion de balises `img`/SVG/lien et la conservation d’attributs dangereux si la sortie du highlighter était compromise. Après correction, les six tests de sécurité passent, ainsi que les tests de coloration réelle et de déplacement aux frontières des blocs de code. Entités, espaces, portées imbriquées et contenu copié sont couverts. Aucun nouveau paquet ; pas de suppression Semgrep ni de modification des hooks.

Effet de bord volontaire : une sortie de coloration contenant autre chose que des spans/texte s’affiche sans coloration plutôt que comme HTML arbitraire ; le contenu source reste affichable et copiable.

Contrôles après ce traitement : `pnpm lint` passe (728 fichiers), `pnpm test --maxWorkers=2` passe (213 fichiers / 1 981 tests), `pnpm build` passe. Tous les hooks pre-commit passent : espaces/fin de fichier, YAML, Semgrep, Gitleaks et absence de chemins personnels. Le scan du diff exact et celui de l’arbre candidat ont été relancés : aucun nouveau signal de secret ; seuls les sept exemples/fixtures publics déjà revus restent dans le scan complet.
