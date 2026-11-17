# Déplacement des listes par emplacements d’insertion

## Accord utilisateur et portée

L’utilisateur a validé la maquette interactive `list-drag-preview.html` et confirmé
qu’un élément de liste doit pouvoir passer avant ou après du texte normal dans le
même mémo. Il veut conserver la création/édition des listes et les cases cochables.
Le rendu validé comporte un bloc saisi entièrement démarqué, un aperçu flottant et
un espace d’insertion clairement ouvert, pas un trait collé au texte.

La maquette est une référence visuelle, pas un moteur Markdown à copier dans
l’application. Son contenu est conservé dans les sessions locales ignorées
`.superpowers/brainstorm/1404126-1794534457/` et `1464308-1794569308/`.

## Contraintes

- Conserver tous les changements non committés existants, y compris `.pre-commit-config.yaml`.
- Aucun commit, push ou déploiement sans accord ; présenter le diff avant tout commit.
- Ne pas toucher au serveur distant ni aux bases utilisées par l’utilisateur.
- Exécuter les tests d’écriture uniquement sur une instance locale jetable neuve.
- Garder React, CodeMirror et le rendu Markdown existants, sans nouvelle dépendance.
- Exécution native dans cette session, puis une revue indépendante finale.
- Une seule écriture conditionnelle au dépôt ; aucun rejeu automatique après erreur.

## Approches

1. **Étendre le moteur source partagé et ses deux adaptateurs (retenu pour le plan).**
   Conserver Markdown comme donnée canonique, mais remplacer les cibles limitées
   aux frères par des emplacements explicites. Réutiliser capture, annulation,
   sauvegarde conditionnelle et conventions Material doux. C’est le choix technique
   proposé pour intégrer la maquette sans changer d’éditeur.
2. **Basculer vers un éditeur de blocs/WYSIWYG.** Davantage de possibilités, mais
   migration du modèle d’édition, de la sélection, des listes et dépendances ;
   disproportionné pour ce correctif et contraire au maintien des interactions.
3. **Ne changer que les couleurs du geste actuel.** Écarté : ne résout ni le premier
   élément sans poignée ni les destinations trop étroites ou inter-blocs.

## Comportement attendu

### Reconnaissance et contenu déplacé

- Un item Markdown valide, même seul, reçoit une poignée lorsqu’il est modifiable.
  Le seuil actuel de deux items ne détermine plus sa reconnaissance.
- Déplacer l’item avec son contenu attaché et ses sous-listes. Le surlignage montre
  toute l’étendue réellement déplacée ; les paragraphes indépendants restent en place.
- Respecter la syntaxe Markdown : dans `- A\ntexte sans ligne vide`, le texte peut
  être une continuation de l’item, pas un paragraphe indépendant. Ne pas le détacher
  silencieusement ; documenter et tester cette différence. Un paragraphe indépendant
  est séparé dans la source, comme dans la maquette.
- La saisie et les commandes de création de listes ne sont pas remplacées. La
  présence du marqueur brut dans CodeMirror reste distincte du rendu de lecture.

### Destinations

- Réordonner entre frères, y compris dans les sous-listes.
- Pour les items du niveau principal, proposer aussi les limites des blocs du mémo :
  avant/après les paragraphes, avant le premier bloc et après le dernier, et à côté
  d’une autre liste. Un item isolé peut ainsi se déplacer autour du texte normal.
- Pas de création d’imbrication par glissement horizontal dans cette livraison.
  Les items imbriqués gardent leur niveau ; Tab/Shift-Tab restent les commandes
  existantes pour modifier l’imbrication. C’est une limite explicite, pas une cible
  affichée qui échouerait sans explication.
- Les zones de visée couvrent la largeur du contenu, les interstices et les bords
  de la liste : il n’est plus nécessaire de toucher exactement un rectangle de texte.
- **Règle proposée pour validation du plan :** déposer au bord ou à l’intérieur
  d’une autre liste principale de même famille et même marqueur rejoint cette
  liste. Les tâches restent cochées/décochées et peuvent côtoyer les puces ordinaires.
  Si les marqueurs/types diffèrent, conserver des listes distinctes et ne pas
  convertir automatiquement une puce en numéro ou en tâche. Les slots internes
  incompatibles ne sont pas présentés comme des destinations acceptées.
- Ne jamais cibler l’intérieur d’un code, tableau, HTML brut ou d’un sous-arbre
  déplacé, ni un bloc masqué par une carte compacte. Leurs limites extérieures
  peuvent être des destinations si elles correspondent à des frontières source sûres.
- Ajouter les séparateurs nécessaires pour empêcher la fusion avec un paragraphe
  ou le changement de type de bloc. Pour une liste numérotée, conserver son numéro
  de départ et son ordre rendu ; adapter les marqueurs des items du groupe concerné
  si nécessaire, sans réécrire le contenu de tout le document.
- **Règle proposée pour validation du plan :** un item numéroté extrait qui devient
  une nouvelle liste isolée commence à 1 ; une liste existante conserve son numéro
  de départ. Si l’item rejoint une liste numérotée compatible, il prend sa place
  dans la numérotation de celle-ci.
- Une destination affichée comme valide doit être réalisable au dépôt. Si la source
  change entre-temps, annuler le geste, pas déplacer vers un autre emplacement.

### Rendu et gestes

- Reprendre le style violet doux et les tokens de thème existants. Pas de nouvelle
  préférence persistante pour les deux variantes de contraste de la maquette.
- Surligner le bloc source complet ; aperçu flottant non interactif et inaccessible
  au focus ; emplacement ouvert à la destination avec libellé traduit.
- Un espace minimal visible de 40 px, ou la hauteur du bloc si elle est inférieure
  à 120 px ; plafond de 120 px pour ne pas rendre un long bloc difficile à déposer.
- Garder la destination stable quand son ouverture déplace les autres blocs : pas
  de clignotement ni d’oscillation à la frontière. Calculer sur une géométrie neutre
  ou conserver la cible tant que le pointeur est dans son espace ouvert.
- Souris/tactile, défilement automatique, RTL, thèmes clair/sombre. Déclencher le
  geste après un seuil de mouvement ; un clic seul ne sauvegarde rien.
- Annuler avec Échap, pointercancel, perte de capture, perte de focus de la fenêtre,
  démontage, changement du contenu ou retrait des droits. Restaurer les styles,
  supprimer aperçu/espace et libérer tous les écouteurs.
- En lecture, garder l’ordre DOM des tâches jusqu’à confirmation serveur ; les
  effets visuels ne changent pas les indices des cases cochables.
- Dans CodeMirror : une transaction de déplacement, un undo pour tout restaurer,
  y compris les séparateurs ajoutés ; sélection et curseur remappés même si la
  longueur de la source change.

### Sauvegarde et caches

- Précondition `expectedContent` et désactivation pendant l’écriture conservées.
  Une erreur réseau/conflit recharge la vérité serveur, sans réessai automatique.
- Corriger l’exception de la vue détail : les pages de commentaires contiennent
  `comments`, pas `memos`. Ne pas traiter toutes les données `{ pages: [...] }`
  comme des listes de mémos, dans aucune des fonctions de cache concernées.
- Préserver les protections contre les succès tardifs et les tombstones de refus
  d’accès. Une réponse ne réintroduit pas un contenu explicitement indisponible.
- Cocher/décocher une tâche après déplacement doit modifier la bonne tâche ; créer
  une nouvelle liste dans l’éditeur et enregistrer doit rester fonctionnel.

## Critères de livraison

Tests RED→GREEN sur les signalements, puis suites frontend, lint et build. Matrice
navigateur en lecture/éditeur, souris/tactile, clair/sombre et LTR/RTL ; contrôle de
la sauvegarde et des conflits sur backend neuf. Vérifier les destinations entre
blocs et pas seulement le glissement d’un texte sur un autre texte. Présenter les
limites et le diff avant tout commit ; ne pas assimiler les tests de la maquette
aux tests de l’application réelle.
