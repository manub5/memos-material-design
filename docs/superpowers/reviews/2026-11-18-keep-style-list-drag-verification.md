# Déplacement d’item façon Keep — vérification

Plan : `docs/superpowers/plans/2026-11-18-compact-list-move-preview.md`.
Référence visuelle : maquette interactive validée par l’utilisateur, et non la
première proposition de barre fixe 24 px explicitement abandonnée.

## Changements ciblés

- Lecture : le véritable `li` suit la poignée avec son contenu complet et ses
  enfants. Fixé au viewport pendant le geste, il échappe au clipping et ne crée
  pas de débordement défilable. Le parent garde son encombrement ; les voisins
  se décalent par translation, sans permutation du DOM.
- Éditeur : remplacement temporaire de la source par un widget de hauteur zéro
  et réservation de sa hauteur à destination avec un widget invisible. La
  virtualisation suit ce layout projeté ; sans cible, source simplement masquée.
  Unique aperçu textuel inerte à dimensions naturelles suivant la poignée.
  L’aperçu survit à la virtualisation ; il reprend la police de l’éditeur, mais
  pas les couleurs individuelles de ses jetons de syntaxe.
- Plus de rectangle peint « Drop here », de petite bulle secondaire, de hauteur
  imposée ou de troncature de l’item.
- Hauteur du document inchangée pendant l’aperçu. Styles, widgets et inertie sont
  restaurés à la fin du geste ; focus restitué sur la poignée remontée si nécessaire.
- Moteur Markdown, règles de déplacement, mutations de sauvegarde et backend
  inchangés. Aucun paquet supplémentaire, aucun commit/push automatique.

## Preuves intermédiaires

- Baseline avant modifications : 213 fichiers / 1 981 tests réussis.
- Neuf échecs observés sur les nouveaux contrats de géométrie et de mouvement,
  puis passage des 56 tests ciblés lecture/éditeur/feedback/géométrie.
- Smoke Chromium natif tactile : `slots`, `editor-slots` et `moving-item` passent
  en clair/LTR, sur instance locale jetable séparée de celle de l’utilisateur.
- Régression de taille du rendu CodeMirror : 74 px pour un item de 72 px,
  reproduite dans le navigateur puis corrigée par un contour sans encombrement.
- Perte de focus après Échap reproduite dans les deux adaptateurs, puis corrigée
  et vérifiée dans le navigateur sans détourner un focus déplacé ailleurs.
- Lint, build, Gitleaks sur le diff complet et Semgrep `p/default` sur les fichiers
  source/tests modifiés passent à ce stade.

La première suite complète passe : **213 fichiers / 1 985 tests**, avec une
matrice **33/33**. Ces résultats précèdent les corrections de revue ci-dessous.
Après correction, la suite complète repasse : **213 fichiers / 1 985 tests** en
201,54 s. Les **56 tests ciblés** repassent également. TypeScript/Biome (727
fichiers), build, hooks explicites, Semgrep et Gitleaks sur le diff complet
passent. La première matrice étendue termine à **40/41** : le scénario
`moving-item` souris/sombre/LTR ne trouve pas la source glissée. Ce même parcours
repasse quatre fois consécutives, sans changement de production. La cause de
l’intermittence n’est pas établie ; le runner journalise désormais les événements
de pointeur/focus si cela se reproduit. La relance complète sans fenêtre visible
passe **41/41**, y compris les huit configurations de `drag-boundaries` et la
sauvegarde réelle `live-rendered` sur base jetable. Elle écarte les interactions
de focus du bureau pendant cette relance, sans les établir comme cause de l’échec
initial. Cette intermittence reste une limite connue du premier essai.
Les avertissements jsdom `scrollTo`, taille des chunks et temps de plugin Babel
du build restent non bloquants.

Captures finales : dossier `keep-browser-2fxhzprq` de l’environnement local de
test ; exemples inspectés : lecture tactile clair/RTL et éditeur souris
sombre/LTR. Les deux serveurs jetables sont arrêtés ; l’instance manuelle et ses
données sont préservées. Aucun risque de sécurité évident identifié dans le diff
par l’analyse statique ; cela ne constitue pas un audit de l’ensemble du dépôt.

## Revue indépendante et corrections

Une revue finale en lecture seule a identifié **aucun Critical, trois Important,
aucun Minor**. Les trois Important ont été reproduits dans Chromium natif avant
correction, sans instance ni données de l’utilisateur :

1. **Clipping dans les cartes repliées** : intersection de l’item à 0,6667 ; le
   vrai `li` fixé au viewport la ramène à 1, sans aperçu supplémentaire.
2. **Débordement défilable** : `scrollHeight` de 1156 à 1400 ; le retrait de la
   source du flux et le maintien de l’encombrement du parent conservent 1156,
   pendant le geste et après annulation. Le smoke existant a également détecté
   une marge effondrée de 2 px ; elle est compensée sans assouplir les assertions.
3. **Voisins CodeMirror virtualisés** : voisin attendu absent avec les simples
   translations de lignes ; les widgets de layout le rendent à top52 dans le
   viewport. La projection est retirée/réappliquée pour les mesures neutres,
   `scrollTop` est conservé. Les 56 tests ciblés repassent avec cette approche.

Pas de seconde revue indépendante : les régressions rouge→vert et la suite
finale constituent la vérification de cette passe unique de corrections.

### Points non jugés par la revue

Historique committé hors périmètre ; règles Markdown et numérotation préexistantes ;
persistance, conflits et permissions backend inchangés ; compromis de coloration
syntaxique de l’aperçu ; validation visuelle exhaustive et matériel tactile
physique. La revue était statique, sans confirmer elle-même les tests navigateur.

## Régression, cas limites et effets de bord

Les tests existants de contenu sauvegardé, sélection/undo, capture stable,
annulation, readOnly, source concurrente et absence de mutation pendant l’aperçu
sont conservés. Les nouvelles assertions couvrent le véritable déplacement des
coordonnées, la taille naturelle, le texte long, les enfants attachés, l’état
coché, l’ordre DOM et le focus.

Les styles de positionnement, taille, `translate`/visibilité et l’inertie sont
restaurés, sans écriture au dépôt invalide ou annulé. Une destination valide
conserve l’unique transaction ou sauvegarde conditionnelle existante.
Les widgets temporaires n’altèrent ni document, ni historique. Leur retrait et
réapplication synchrones entraînent davantage de mises à jour de vue pendant le
geste ; ce coût est préféré à des voisins manquants dans le viewport virtualisé.

## Décisions d’exécution

- Checkout `material-doux` conservé pour poursuivre le mode natif et les essais
  locaux ; coût : pas d’isolation Git supplémentaire.
- L’autorisation de commit/push de la livraison précédente n’est pas extrapolée
  à ce chantier. L’utilisateur a ensuite confirmé la validation visuelle, puis
  explicitement autorisé commit et push avec pre-commit et vérification des secrets.
- L’éditeur utilise un rendu textuel inerte plutôt que de déplacer ses nœuds
  virtuels ; coût : couleurs de syntaxe non reproduites pendant le geste, sans
  perte du texte ni modification du document.
- Historique committé non réaudité, règles Markdown et backend inchangés ; les
  régressions et le parcours serveur réel existants sont conservés, pas un audit
  intégral de ces couches.
- Tactile testé par CDP et captures Chromium : aucune garantie de validation sur
  téléphone physique ni de comparaison visuelle exhaustive.
- Corrections vérifiées par leurs régressions et la suite verte, sans deuxième
  lecteur indépendant. Les preuves locales ignorées sont conservées tant que ce
  diff reste non committé.

## État livré

Livraison sur `material-doux`, base `85cc14ca5`, visuellement validée par
l’utilisateur. Commit et push explicitement autorisés après contrôles pre-commit
et secrets. Plan terminé, trois
Important corrigés et vérifiés rouge→vert ; aucun Minor différé. Régression :
1 985 tests et 41 parcours passent. Cas limites : texte long, sous-arbres,
virtualisation, cartes repliées, fin de défilement et annulations couverts. Aucun
changement de contrat de sauvegarde, d’undo ou de backend. Aucun fichier de
données utilisateur ni artefact local de test n’entre dans le périmètre du commit.
