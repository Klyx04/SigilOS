# Formats, tailles et cadrages — illustrations Gouache

> Règle : **le support choisit le format**, pas l'inverse. On peut réutiliser une scène en la
> recadrant (`object-position`) ou en produisant une variante, jamais en étirant.

## Table de décision

| Support | Ratio | Taille de rendu | Exemple de slot | Voile / texte |
|---|---|---|---|---|
| Hero de landing | 16:9 | 1600×900 | `.da-landing-hero-img` (pleine largeur de carte) | Voile gauche 0–48 % + encart HTML à droite |
| Très large bannière | 21:9 | 1920×820 | En-tête de page publique (`/boss`, `/guides`) | Voile bas ou gauche ; sujet au centre-droit |
| Showcase de section | 3:2 / 16:10 | 1200×800 | `.da-landing-showcase-bg` (Modules, Rush, Overlays, Dofusdex, Outils, Compte) | Voile gauche ; fenêtre HTML à droite (ou l'inverse) |
| Visuel latéral de page | 4:5 / 1:1 | 800×1000, 900×900 | Fiche, annuaire, encart latéral | Panneau opaque ou voile 60–80 % |
| Bandeau / séparateur | 3:1 / 2:1 | 1600×500 | Transition entre deux pages, en-tête de guide | Peu de texte, sinon voile complet |
| En-tête de module interne | 2:1 / 16:9 | 800×400 | Dashboard, Rush, Dofusdex, Songes, calendrier | Opacité réduite (0.5–0.7) derrière les données ou bandeau séparé |
| État vide / onboarding | 1:1 / 4:3 | 480×480, 640×480 | Liste vide, première visite, modale | Fond transparent accepté ; illustration centrée, texte HTML dessous |
| Icône illustrée | 1:1 | 256×256, 512×512 | En-tête de carte, badge de module | Aucun texte, lisible à 32 px |

## Safe zones
- **Landing hero / showcase** : garder le sujet principal (personnages, objet focal) dans la moitié
  opposée au voile ; la zone de copie (35–46 % de la largeur) doit rester calme et sombre.
- **Mobile (≤ 640 px)** : le ratio peut passer en `4:3` ou `3:2` via `aspect-ratio` + `object-fit:
  cover` + `object-position` (le sujet reste dans le tiers central). Éviter de rogner une tête ou
  une tour au bord.
- **Interne** : jamais de détail à fort contraste derrière un tableau ; préférer un bandeau en haut
  de module ou un état vide dédié.

## Densité
- Landing : 5–8 plans de profondeur (ciel, lointains, plan moyen, premier plan, FX).
- Interne : 2–3 plans, moins de contraste, moins de saturation ; l'illustration ne doit pas
  concurrencer les chiffres ou les lignes de tableau.

## Poids cibles
- Hero 60–120 Ko · showcase 30–90 Ko · latéral/carte 20–60 Ko · bandeau 15–40 Ko · interne 10–40 Ko
  · état vide 10–35 Ko. En WebP, viser `quality: 78–82`.
