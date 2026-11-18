# Déplacement visuel de l’item façon Google Keep

## Accord et intention

L’utilisateur a demandé de remplacer le grand rectangle « Drop here » par la
fine barre violette contenant le texte de l’item, sans cumuler les deux.
La première interprétation (barre fixe à la destination et hauteur 24 px) a été
explicitement rejetée. L’utilisateur a précisé : l’élément lui-même doit être
déplaçable, en prenant Google Keep pour référence. Il a confirmé que l’élément
violet doit suivre le pointeur et que les voisins doivent s’écarter, sans
rectangle « Drop here », sans doublon, sans hauteur imposée ni troncature.

Maquette interactive, non implémentation de production :
`.superpowers/brainstorm/1511974-1794963251/content/keep-style-item-drag.html`.
Maquette validée par l’utilisateur : « c’est parfait comme ça ! », puis accord
pour l’intégration. Cette maquette remplace la première interprétation rejetée.

## Comportement

- Dès l’activation du glissement, l’item entier suit le pointeur depuis sa
  poignée, avec son rendu violet fin, sa largeur et sa hauteur naturelles.
- Le rendu mobile remplace visuellement la source : pas de copie visible
  restée sur place, de petite bulle secondaire ou de barre violette à destination.
- Les voisins s’écartent et se replacent pour laisser une place non peinte
  correspondant à l’encombrement naturel de l’élément.
- Réutiliser les couleurs, le contour fin et l’arrondi actuels du surlignage
  source. Pas de bordure pointillée, pas de libellé visible « Drop here ».
- Conserver le texte complet, les retours à la ligne et les enfants attachés ;
  aucune hauteur forcée de 24 px et aucune troncature nouvelle.
- Pas de rectangle « Drop here » visible ; l’espace réservé ne devient pas
  une seconde décoration ou une grande zone colorée.
- Conserver les bandes de ciblage tolérantes, la compensation géométrique,
  l’auto-défilement et les annulations. Aucun contrôle interactif cloné.

## Approche et contraintes

Réutiliser les adaptateurs existants pour peindre un item mobile unique et
réserver son espace sans décoration, avec des mesures indépendantes du retour
visuel. Simplement réduire le rectangle ou le laisser fixé à une destination
ne correspond pas à la demande. Le DOM canonique des tâches ne doit pas être
réordonné pendant l’aperçu, contrairement à la liberté d’une maquette autonome.

Implémentation retenue après revue : en lecture, fixer temporairement le véritable
`li` au viewport et le déplacer par translation. Son parent conserve son
encombrement, marges comprises ; les voisins sont translatés sans changer leur
ordre DOM. Cela évite le découpage des cartes repliées et l’extension artificielle
de la zone défilable. Les styles sont retirés avant les mesures neutres puis
intégralement restaurés à l’annulation.

Dans CodeMirror, garder le document inchangé : à destination valide, remplacer
temporairement la source par un widget de hauteur zéro et réserver sa hauteur
naturelle à destination avec un widget invisible. Ce StateField fourni directement
aux décorations permet au height map et à la virtualisation de rendre les voisins
à leur véritable position projetée. Sans destination, masquer les lignes source
sans changer la mise en page. Un unique rendu textuel inerte suit la poignée,
à largeur/hauteur naturelles, même si la source est virtualisée hors écran ; il
reprend la police, mais pas les couleurs individuelles des jetons de syntaxe.
Aucun widget peint ni second aperçu. La projection est retirée et réappliquée
synchroniquement pour les mesures neutres, en conservant le défilement.

Ne pas modifier le parseur, les règles de jonction/numérotation, l’imbrication,
les indices DOM des tâches, la transaction de dépôt, `expectedContent`, le
comportement sans retry, ni undo. Aucune dépendance supplémentaire.
Ce chantier ne vaut pas autorisation d’un nouveau commit/push automatique.
