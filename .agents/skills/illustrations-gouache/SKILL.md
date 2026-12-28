---
name: illustrations-gouache
description: Créer, décliner et intégrer des illustrations originales dans la DA Gouache Wakfu de SigilOS (scènes peintes, formats et tailles variés selon le support, WebP sans métadonnées) pour la landing, les pages publiques et les modules internes — sans aucun artwork Ankama. S'utilise à la demande du user ou à la marge, à l'initiative de l'agent, pendant un lot d'amélioration d'un module (jamais systématiquement). Ne couvre ni les tokens CSS ni la logique métier.
---
# SigilOS — Illustrations Gouache Wakfu

## Mission
Donner une âme peinte au produit sans jamais copier Ankama : chaque illustration est
**originale**, **lisible**, **légère** et **adaptée à son emplacement**. Un seul format ne
convient pas partout : le ratio, la taille et la densité changent selon le support.

## Quand l'utiliser (à la marge, jamais systématique)
- **À la demande du user** (une page, un module, une ambiance précise).
- **À l'initiative de l'agent, à la marge**, pendant un lot d'amélioration d'un module : si une
  illustration ciblée apporte de la clarté ou de la chaleur sans alourdir l'écran, sans dériver du
  brief et sans retarder le lot.
- **Jamais une obligation** : on n'illustre pas chaque écran ni chaque section. Si le lot est
  serré, si l'écran est dense (tableau, formulaire) ou si l'image n'apporte rien, on note l'idée
  en « reste » (ROADMAP/plan) au lieu de la forcer.
- L'illustration reste **habillage** : aucun bouton déplacé, aucun libellé changé, aucune logique
  métier touchée.

## Règles absolues (droits & DA)
- **Jamais une icône ni un visuel généré par IA** : les illustrations sont des scènes originales
  peintes (SVG/Gouache) ; aucune icône IA, aucun emoji-icône, aucun raster « rendu IA lisse » — voir
  `docs/RULES.md` § UI « Icônes et visuels ».
- **Aucun artwork Ankama** : pas de personnage, costume, logo, décor ou capture reconnaissable.
  Les pages légales ne donnent aucun droit. On s'inspire de l'ambiance (orage, port, forêt, feu de
  camp, sanctuaire) sans recopier.
- Les **assets Dofus déjà versionnés** dans le dépôt (œufs, portraits de boss, icônes UI) restent
  utilisables tels quels.
- **DA Gouache** (`src/app/da-wakfu.css`, skill `sigilos-da-wakfu`) : gouache mate, grain, bords
  irréguliers, lumière chaude/froide, un bloc = une teinte (Émeraude / Cauchemar / Ocre).
  Interdits : glassmorphism, halos néon, ombres molles, violet, rendu « IA lisse ».
- **Aucun texte dans l'image** : les libellés viennent de l'i18n FR/EN ; les fenêtres et mockups
  produit restent en HTML/CSS au-dessus.
- **Voile de lisibilité** aux jetons du thème dès que du texte pose sur une illustration
  (jamais de texte nu sur une scène).

## Choisir le format et la taille (pas de format unique)
| Usage | Ratios | Dimensions typiques | Poids WebP indicatif | Cadrage |
|---|---|---|---|---|
| Hero / grande bannière | 16:9, 21:9 | 1600×900, 1920×820 | 60–120 Ko | Sujet côté opposé au texte, priorité `priority` |
| Showcase de section | 3:2, 16:10, 4:3 | 1200×800, 1280×800 | 30–90 Ko | Zone calme (35–45 %) pour voile + fenêtre HTML |
| Visuel latéral / carte | 4:5, 1:1, 3:4 | 800×1000, 900×900 | 20–60 Ko | Focal au centre, bords peu chargés |
| Bandeau / séparateur | 3:1, 2:1 | 1600×500 | 15–40 Ko | Peu de détail, lecture immédiate |
| En-tête de module / carte interne | 2:1, 16:9 | 800×400 | 10–40 Ko | Sobre, contraste faible derrière les données |
| État vide / onboarding / modale | 1:1, 4:3 | 480×480, 640×480 | 10–35 Ko | Alpha accepté (WebP/PNG) si l'écran l'exige |
| Icône illustrée | 1:1 | 256×256, 512×512 | < 15 Ko | Silhouette lisible à 32–64 px |

- **Varier les cadrages** entre sections voisines (pas deux 16:9 identiques à la suite).
- Une scène **riche** pour la landing, une ambiance **discrète** pour l'intérieur d'un module.

## Cadrage & responsive
- Penser mobile d'abord : zone focale dans le tiers central, aucun détail critique aux bords ;
  `object-position` ajusté par breakpoint si besoin.
- Safe zone pour la copie / la fenêtre HTML : ne jamais poser le sujet sous un voile opaque.
- Toujours déclarer `width`/`height` ou `aspect-ratio` (zéro CLS), `sizes` correct, `loading="lazy"`
  hors hero, `priority` uniquement sur le hero.
- `alt=""` si purement décoratif ; description courte i18n si l'image porte du sens.
- Pas de `filter` coûteux ni de parallaxe lourde ; mouvement coupé par `prefers-reduced-motion`.

## Pipeline de production (SVG peint → WebP)
1. Scène en SVG peint (filtres `feTurbulence`/`feDisplacementMap` avec parcimonie, grain + papier en
   overlay, aucune police) ou illustration générée/commandée si l'outil est disponible.
2. Rendu Playwright Chrome au format exact (viewport = dimensions cibles, `deviceScaleFactor: 1`).
3. Conversion `sharp(png).webp({ quality: 82, effort: 5 })` — **ne pas appeler
   `.withMetadata(false)`** : mesuré le 20/12/2026, cet appel ajoute un chunk EXIF au WebP et fait
   échouer `scripts/check-media-metadata.mjs` ; l'appel par défaut (sans option de métadonnées)
   produit un WebP propre.
4. `node scripts/check-media-metadata.mjs` doit afficher **0 métadonnée** (fichier suivi par git :
   `git add` d'abord).
5. Ranger dans `public/assets/landing/` (landing) ou `public/assets/illustrations/<module>/`
   (interne), nom kebab-case descriptif (`hero-orage.webp`, `guide-forgemagie.webp`).
6. Si le poids dépasse la cible : réduire le grain/les détails fins ou `quality` 78–80, pas les
   dimensions utiles.

## Intégration & vérification
- Veils et fonds en **tokens only** (`var(--da-field)`, `color-mix`, aucun hex dans le TSX) ;
  rayons ≤ 12 px (verrou `da-wakfu`).
- `next/image` : `fill` + `sizes` ou dimensions explicites ; hero seul en `priority`.
- i18n FR/EN pour tout texte/alt ; la section porte son illustration via un test de présence
  (fichier RIFF/WEBP, taille > seuil) — pas de snapshot pixel.
- Playwright : **320 / 390 / 768 / 1024 / 1440** en clair et sombre, `scrollWidth <= clientWidth`,
  0 erreur console ; vérifier visuellement le contraste du texte sur le voile.
- Noter l'illustration et son usage dans le plan ou le ROADMAP.

## Où l'utiliser
- **Landing** : hero et showcases (faits au Lot C, voir `PLAN-PUBLIC-V2.md` §11).
- **Pages publiques** : `/boss`, `/bestiaire`, `/guides`, `/guilds`, `/legal/*`, `auth/error`, 404 —
  bandeaux et en-têtes en formats variés.
- **Interne** : en-têtes de modules, états vides, onboarding, Rush, Dofusdex, Songes, calendrier —
  formats discrets, la donnée reste prioritaire.

## Ne pas faire
- Pas d'art Ankama ni de fan-art déguisé ; pas de style hors DA.
- Pas d'illustration derrière un tableau dense sans voile ni panneau opaque.
- Pas de nouvelle image sans dimensions/`aspect-ratio` ; pas de déplacement de bouton ni de
  changement de libellé ou de logique métier pour caser une illustration.

Références : `references/formats.md` (ratios, safe zones, mobile) · `references/palette.md`
(teintes par bloc, lumière) · `references/pipeline.md` (commandes, pièges, checklist).
