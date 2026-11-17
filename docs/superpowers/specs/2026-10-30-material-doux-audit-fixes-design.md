# Correctifs de l’audit Material doux

## Intention et périmètre

Corriger les cinq actions de reprise de l’audit du 14 octobre : régressions
navigateur, poignées et listes, brouillons/pagination, conflits d’édition et
stockage, puis validation UI et sauvegarde. Les autres cases historiques des
plans ne font pas partie de cette reprise. L’utilisateur autorise les changements
de code, tests, proto et migrations ; diff présenté avant tout commit, sans push
ni livraison Docker. Les modifications documentaires déjà présentes sont conservées.

Cette reprise touche le frontend, le contrat API et les trois pilotes SQL :
c’est un chantier transversal, exécuté par correctifs indépendamment vérifiables.

## Approches considérées

1. **Précondition sur le contenu d’origine, retenue par l’utilisateur.** Ajouter
   un champ optionnel à la requête de mise à jour et réutiliser le contrôle
   transactionnel `MemoMutation.ExpectedMemoContent`. Pas de colonne ni de
   migration pour cette protection. Les anciens clients restent compatibles.
2. **Révision persistante du mémo, non retenue.** Couvre plus largement les
   mutations, mais impose des migrations sur trois bases et davantage de
   chemins d’écriture.

Les décisions techniques ci-dessous ont été proposées par l’agent, puis le
document de conception a été approuvé par l’utilisateur dans cette session.

## 1. Régressions et corrections des gestes

- Ajouter des régressions navigateur à capture native pour l’arrivée sur la
  poignée depuis l’extérieur de la carte et pour le défilement d’une longue
  liste CodeMirror. Réutiliser les composants réels ; ne pas stabiliser
  artificiellement le DOM pour faire passer le test.
- Donner à la rangée d’en-tête contenant la poignée une largeur stable, sans
  modifier les interactions réaction/menu ni les autres layouts.
- Capturer le pointeur sur le DOM stable de l’éditeur plutôt que sur le bouton
  de gouttière virtualisé. Le bouton reste la seule origine autorisée du geste.
  Préserver seuil, Escape, pointercancel, perte réelle de capture, destruction,
  nettoyage des écouteurs et mutation unique au dépôt.
- Accepter les items Markdown structurellement vides valides, y compris en fin
  de saisie ; conserver la comparaison des AST, les déplacements entre frères,
  les sous-arbres et les protections code/citations/listes ambiguës. Ajouter
  les cas espaces, cases à cocher, CRLF, saut final et annulation.

## 2. Pagination et conservation du brouillon

- Remplacer la récupération `Aborted` qui vide le cache par une récupération
  depuis la première page qui conserve les données rendues pendant la requête.
  Ne pas rejouer indéfiniment un jeton périmé ; préserver erreur et relance manuelle.
- Protéger aussi un brouillon dont la carte sort des pages chargées après une
  récupération réussie : cache d’édition distinct, indexé par utilisateur et nom
  de mémo, sans collision avec la création. Restaurer le brouillon et son contenu
  d’origine à la réouverture, sans les remplacer par la nouvelle réponse serveur.
- Enregistrer le texte vide intentionnel et le contenu d’origine vide. Conserver
  les métadonnées nécessaires à l’édition et les pièces jointes déjà téléversées.
  Les fichiers locaux non téléversés ne sont pas sérialisés : éviter leur perte
  lors d’une récupération normale ; documenter la limite si la carte doit sortir
  de la collection. Une navigation forcée ne garantit pas leur persistance.
- Vider ce cache après sauvegarde réussie ou abandon explicite, jamais après
  conflit ou erreur réseau. Ne pas modifier les brouillons de création existants.

## 3. Conflits de contenu : contrat compatible et contrôle atomique

- Ajouter `optional string expected_content` à `UpdateMemoRequest` avec un numéro
  de champ libre. L’absence conserve le comportement des anciens clients ; la
  chaîne vide est une précondition réelle et non une absence.
- L’éditeur capture le contenu d’origine à son initialisation et le conserve
  séparément du texte courant. Un refetch/SSE ne change pas cette référence.
  Lorsqu’il modifie le contenu, il envoie cette référence avec le nouveau texte.
  Un contenu local inchangé n’est pas renvoyé pour écraser une modification distante.
- Vérifier la précondition après authentification/autorisation et avant les
  écritures ; une requête conditionnelle doit inclure `content` dans son masque.
  Le contrôle transactionnel existant doit encore empêcher une écriture concurrente
  entre la lecture de validation et le commit, sur chacun des trois pilotes.
- Renvoyer un conflit explicite (`FailedPrecondition`) et conserver l’éditeur et
  son brouillon. Ne pas rebaser automatiquement la référence ni réessayer avec
  le contenu distant comme nouvelle référence. Pas de fusion ni d’écrasement forcé.
- La précondition protège le contenu, pas les éditions concurrentes de toutes les
  métadonnées. Un retour du serveur au même contenu d’origine est accepté ; il ne
  s’agit pas d’une révision monotone. Une répétition devenue périmée peut être
  rejetée sans effet, plutôt que de garantir une réponse de succès identique.
- Ne pas journaliser le contenu de la précondition. Régénérer les sorties proto
  avec `buf generate`, sans édition manuelle des fichiers générés.

## 4. Ordre visible et nettoyage des rangs

- Les ancres de déplacement doivent être validées dans la collection active
  réellement lisible du propriétaire, avec les mêmes règles d’audience/Space
  que sa timeline. Une carte devenue illisible ne doit plus invalider la paire
  d’ancres visible. Elle conserve son rang ; ne jamais autoriser une ancre ou un
  mémo cible illisible. Ne pas changer les règles générales d’accès.
- Préserver la collection complète pour les rééquilibrages, y compris archives
  et mémos invisibles ; conserver un ordre déterministe et l’idempotence des
  déplacements sans réécrire les dates.
- Nettoyer explicitement les rangs dans les transactions de suppression SQLite,
  en couvrant suppression directe, suppression autorisée, Space et utilisateur.
  Ne pas activer globalement les clés étrangères, ce qui changerait d’autres
  comportements. Supprimer aussi la révision d’un utilisateur supprimé.
- Nettoyer les rangs déjà orphelins par migration dédiée sur les trois pilotes,
  avec équivalence des `LATEST.sql`. Pas de suppression de mémo ni de modification
  arbitraire des rangs encore valides.

## 5. Validation et limites de clôture

- Établir une régression en échec avant chaque correctif, puis vérifier le vert.
- Frontend : tests unitaires/intégration avec vrai QueryClient et vrai éditeur,
  puis lint, suite et build. Navigateur : survol, capture native, auto-scroll,
  souris/tactile, thèmes et sauvegarde ; préciser les scénarios à RPC simulées.
- Backend : droits, précondition absente/vide/valide/périmée, concurrence entre
  validation et commit, absence de changement après rejet ; ordre avec ancres
  invisibles, rééquilibrage, répétition et nettoyage/migration sur trois bases.
  Vérifier explicitement la propagation de `-run`/`-race` au lieu de reprendre
  la conclusion historique sans preuve.
- Confirmer une sauvegarde par lecture API sur une instance locale jetable,
  jamais sur le serveur distant ; aucun changement de compte réel.
- L’exemple exact de liste de l’utilisateur est encore absent. Le demander pour
  la validation finale ; sans lui, qualifier l’action 5 de partiellement validée,
  jamais de terminée. Aucune image ne sera livrée dans cette tâche.
- Mettre à jour l’audit avec preuves et limites actuelles, sans transformer des
  succès unitaires ou simulés en garanties navigateur, multi-appareils ou multi-BDD.

## Hors périmètre et décisions laissées à l’implémentation

Pas de nouvelle dépendance lourde, refonte visuelle, déplacement clavier complet,
fusion collaborative, changement d’authentification, workflow Docker/release ou
correction des autres cases des anciens plans. L’implémenteur choisit les noms des
tests et les petits découpages locaux selon les conventions existantes ; toute
extension substantielle de périmètre doit être signalée.
