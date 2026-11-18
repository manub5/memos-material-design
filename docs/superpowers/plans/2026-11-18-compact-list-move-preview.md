# Keep-Style List Item Drag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Déplacer visuellement l’item violet lui-même avec le pointeur, comme demandé avec Google Keep pour référence, sans second indicateur visible.

**Architecture:** Conserver le moteur et les slots existants. Les deux adaptateurs affichent un seul item mobile à dimensions naturelles et réservent une place non peinte ; les voisins se déplacent visuellement. Les mesures compensent cette présentation sans changer le document ou l’ordre canonique des tâches avant le dépôt.

**Tech Stack:** React, CodeMirror, Pointer Events, CSS existante, Vitest et Playwright ; aucune nouvelle dépendance.

**Spec:** `docs/superpowers/specs/2026-11-18-compact-list-move-preview-design.md`.

## Global Constraints

- Conserver le moteur Markdown et toutes les règles de déplacement/sauvegarde.
- Un seul item violet mobile, aucun doublon ou petite bulle secondaire et aucun « Drop here » visible.
- Dimensions naturelles, texte complet, retours à la ligne et enfants conservés ; pas de hauteur 24 px ni de troncature.
- Ne pas réordonner le DOM des tâches pendant l’aperçu, ni cloner des contrôles actifs.
- Pas de commit/push automatique pour ce nouveau chantier ; ne pas toucher aux données utilisées par l’utilisateur.

## Review Focus

- Petits mouvements sur la source : l’item suit déjà le pointeur, sans seconde bande fixe ni déplacement abrupt.
- Sortie d’un espace ouvert et auto-scroll : aucune oscillation de cible avec la nouvelle hauteur.
- Texte long, sous-liste et item vide : dimensions naturelles et déplacement intégral sans perte dans le Markdown sauvegardé.
- Clair/sombre et LTR/RTL : apparence identique au surlignage source existant, sans débordement.
- Annulation, changement de source/readOnly, tâches et undo : aucun changement de contrat.

## Task 1: Adapter les deux présentations et prouver leur parité

**Files:** `web/src/components/MemoContent/{index.tsx,list-move.css,useRenderedListReorder.ts}`, suppression du composant de feedback portail `ListMoveFeedback.tsx` devenu inutile en lecture ; `web/src/components/MemoEditor/Editor/{listReorderExtension.ts,editor.css}`, `web/src/utils/list-drop-slots.ts`, tests correspondants sous `web/tests/`, runner `web/tests/browser/material-doux-audit.cjs` et son README.

**Interfaces:** Conserver les identifiants de slots et contrats de dépôt. Ajouter `listDragSlotY(at, source)` et `listDragOffset(bounds, source, targetAt?)` au module géométrique : coordonnées de slots dans la liste privée visuellement de la source et translations des voisins traversés. Mesurer avant toute projection ; conserver dimensions et décalage de poignée. Après revue : en lecture, fixer temporairement le vrai `li` au viewport, préserver l’encombrement du parent et translater les voisins sans permutation DOM. Dans CodeMirror, StateField direct : remplacement source hauteur zéro et widget invisible de hauteur source à destination, pour une virtualisation selon le layout projeté ; sans cible, source masquée par décorations de ligne. Retirer/réappliquer la projection synchroniquement pour les mesures neutres en conservant le scroll. Aperçu textuel inerte unique, largeur de gouttière mémorisée au départ et focus restitué sur la poignée remontée au nettoyage. Aucun widget peint, ni changement de hauteur documentaire.

- [x] Valider visuellement la maquette et finaliser les mécanismes des deux adaptateurs ; la précédente proposition de barre fixe 24 px est abandonnée.
- [x] Écrire puis exécuter les tests rouges de feedback/lecture/éditeur : item suivant le pointeur sans doublon, dimensions naturelles et place non peinte ; cas long/multiligne/vide, nettoyage et DOM inerte.
- [x] Adapter la présentation et les mesures des deux adaptateurs, sans modifier `list-move.ts`, les mutations ni le backend. Relancer les tests ciblés jusqu’au vert, y compris franchissement d’un espace, annulation, tâche et undo.
- [x] Adapter les attentes du runner au mouvement de l’item et à la place non peinte ; rejouer la matrice lecture/éditeur × souris/tactile × clair/sombre × LTR/RTL sur instance jetable, stabilité et auto-scroll, et inspecter les captures. Les zones de ciblage ne sont pas réduites à un trait.
- [x] Exécuter `cd web && pnpm lint`, `pnpm test --maxWorkers=2`, `pnpm build`, puis `git diff --check`. Attendu : succès ; documenter tout contrôle impossible.
- [x] Effectuer une revue indépendante finale en lecture seule de ce diff ciblé ; traiter les défauts importants avec régressions rouge→vert, puis fournir bilan et diff sans commit automatique.
