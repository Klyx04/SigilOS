# Palette & lumière — Gouache Wakfu

> Source de vérité des **tokens UI** : `src/app/da-wakfu.css` (`--da-*`) et le skill
> `sigilos-da-wakfu`. Ce fichier ne décrit que la **matière peinte** des illustrations.

## Trois ambiances, une grammaire
| Bloc | Teinte dominante | Où l'utiliser | Signatures |
|---|---|---|---|
| **Émeraude** | verts profonds, cyans froids, accents ambre/ocre | landing hero, Modules, Rush, Communauté, guides | pluie, forêt, lanterne chaude, ciel d'orage, feu de camp |
| **Cauchemar** | bleus nuit, cyan glacé, noirs bleutés | Overlays, donjons, boss | arche de pierre, torches bleues, brume basse, reflets sur dalles |
| **Ocre** | bruns chauds, ambre, or, touches turquoise | Dofusdex, guides/carte, trésorerie | sanctuaire, bougie, parchemin, poussière dorée, laiton |

## Contrastes qui marchent
- **Chaud / froid** : une source chaude (lanterne, feu, orbe, bougie) contre une lumière froide
  (éclair, lune, fenêtre, torche bleue). Pas d'éclairage uniforme.
- **Valeurs** : garder des noirs profonds (vignette 0.7–0.8) et des accents clairs rares ;
  la gouache est mate, sans reflet métallique ni bloom.
- **Rim lights** : liseré fin sur le côté éclairé des personnages (2–4 px), jamais un contour
  épais façon cartoon.
- **Personnages** : vus de dos ou en silhouette, génériques (capuche, bâton, bonnet rond,
  cape), aucun signe distinctif Ankama.

## Matière & textures
- Grain fin (opacité 0.35–0.45) + papier (0.3) en overlay ; bords irréguliers par déplacement
  (`feTurbulence` + `feDisplacementMap`).
- Touches de pinceau : traînées courbes semi-transparentes dans les ciels, l'eau et les halos.
- Brume : ellipses floues basses (0.15–0.3), jamais un voile gris uniforme.
- Pluie : deux réseaux de lignes diagonales (fin + large), quelques gouttes proches floues.

## Interdits
- Violet, rose fluo, dégradés arc-en-ciel, néons.
- Glassmorphism, halos mous, ombres portées molles sur les cartes UI.
- Personnages, costumes, logos ou décors reconnaissables Ankama.
- Texte incrusté dans l'image (même « décoratif ») : tout passe par l'i18n.
