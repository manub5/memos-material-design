# Déplacement des listes en lecture et gouttière neutre

## Besoin et accord

Le 31 octobre, l’utilisateur a validé le plan présenté après reproduction locale :
ajouter les régressions navigateur, neutraliser la gouttière grise, ajouter les
poignées en lecture, sauvegarder au dépôt avec précondition, puis vérifier les
régressions, thèmes, mobile et RTL.

## Comportement retenu

- Conserver le rendu Markdown existant, sans introduire CodeMirror dans les cartes.
- Afficher des poignées sur les items des mémos modifiables, hors contenu flouté
  et hors rendu de prévisualisation sans contexte de mémo modifiable.
- Déplacer entre frères d’une même liste source, avec les sous-listes et le texte
  associés. Ne pas changer le moteur de validation structurelle existant.
- Utiliser les positions du Markdown brut pour identifier les items : les listes
  mixtes sont scindées par le pipeline de rendu et ne correspondent pas toujours
  à un seul élément DOM. Un élément HTML sans position source validée ne reçoit
  pas de poignée.
- Souris et tactile : poignée dédiée, cible visible, auto-défilement, annulation
  sur Échap, pointercancel, démontage ou changement du contenu source.
- Prévisualisation de la destination sans réordonner le DOM des tâches avant le
  dépôt, pour préserver les indices des cases cochables. Liens, sélection de texte,
  ouverture de l’éditeur et déplacement des cartes gardent leurs interactions.
- Un dépôt valide produit une seule mise à jour de contenu, avec `expectedContent`
  égal au contenu source. Aucun appel pour un déplacement nul ou annulé. Bloquer
  un second déplacement pendant l’écriture. Ne jamais réessayer automatiquement
  avec une précondition renouvelée après conflit ; recharger la vérité serveur.
- Une ligne dont le marqueur de liste a été supprimé perd normalement sa poignée.
  Le parent `.cm-gutters` devient transparent et sans bordure résiduelle ; un
  paragraphe ne devient pas déplaçable.

## Contraintes

- Instance locale jetable avec base neuve uniquement ; ne pas toucher au serveur distant.
- Conserver tous les changements non committés existants.
- Aucun commit, push ou déploiement sans accord ; présenter le diff avant tout commit.
- Exécution native dans cette session, puis revue indépendante finale.
- Aucune nouvelle dépendance, migration ou modification de protocole nécessaire.

## Preuves attendues

Tests unitaires du moteur et de la mutation ; tests de rendu et d’interaction ;
parcours navigateur sur backend neuf avec lecture du contenu enregistré et conflit
concurrent. Couvrir puces, tâches, listes mixtes, numérotation, imbrication, items
vides, annulation, permissions, thèmes clair/sombre, tactile et RTL. Le diagnostic
initial est conservé hors dépôt dans `reported-gestures-miqnd186`.
