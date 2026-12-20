---
description: Refonte publique /boss et /bestiaire — diagnostic mesuré (perf, UX, SEO), cible catalogue en Gouache Wakfu (pagination, filtres), section Overlays de la landing
---

# 🐉 Refonte publique — `/boss`, `/bestiaire` et mise en avant des Overlays

> **Statut : proposition pour la prochaine itération (20/12/2026)** — aucun code modifié.
> Mesures prises sur la bêta `00c0ca0`, Chrome 1440×900, 20/12/2026.
> Décision user : « visuel et perf, le scroll est gigantesque, filtres dégueu, Duffus est mieux câblé ;
> aucune mise en avant des overlays dans la landing ; à ajouter au reste pour une prochaine itération ».

## 1. Mesures du 20/12/2026

| Page | HTML | Nœuds DOM | Cartes / liens | Images | Hauteur page | Ressources / transfert | Load |
|---|---:|---:|---:|---:|---:|---:|---:|
| `/boss` | ~1,34 Mo | 8 067 | 557 | 569 | 24 346 px | 122 / 1,37 Mo | 1,7 s |
| `/bestiaire` | ~4,07 Mo | 27 984 | 7 538 | 7 550 | 37 925 px | 207 / 1,70 Mo | 2,6 s |

Conditions réseau locales rapides : sur mobile, ces volumes se paient directement en hydratation, mémoire et scroll.

## 2. Diagnostic `/boss`

- **Catalogues mélangés** : « Tous » = boss de donjon + avis + titans + anomalies + raids **+ 300 premiers monstres normaux** chargés en différé (`searchNormalMonsters`, limite 300) ⇒ 557 cartes sans hiérarchie ; les autres monstres n'apparaissent que par recherche.
- **Aucune pagination** : 557 cartes rendues d'un coup (24 346 px, 8 067 nœuds, 569 images).
- **Recherche = aller-retour serveur à chaque frappe** (debounce 250 ms) pour recharger jusqu'à 300 monstres ; filtres Type/Niveau en menus sans compteurs, sans état d'URL partageable, sans reset visible ; « Monstres » déclenche un 2ᵉ filtre famille.
- **Visuel** : encore en `.registre` (pas Gouache), hero haut, grille 3 colonnes à 1440 avec vignettes 44 px, noms tronqués, `img` non optimisées, `alt` redondant avec le titre.
- **SEO** : JSON-LD limité au breadcrumb, pas d'`ItemList`.

### Cible `/boss` (inspirée Duffus, sans copier)

- **Périmètre clair** : `/boss` = **Boss & Donjons** (boss de donjon, avis de recherche, titans, anomalies, raids). Les monstres normaux vivent sur `/bestiaire` (lien croisé visible, plus de mélange « Tous »).
- **Onglets de type avec compteurs** : Donjons · Avis · Titans · Anomalies · Raids, + recherche, niveau, tri, bouton Réinitialiser (chips texte Gouache, actif = trait de pinceau).
- **Grille type Duffus** : 4–6 colonnes desktop / 3 tablette / 2 mobile ; cartes compactes, artwork 72–96 px, nom du boss, donjon/famille, badge niveau, type ; focus visible ; pas de pill/backdrop-blur.
- **Pagination réelle** (ex. 48/page, `?page=&type=&niveau=&q=`) : URL partageable, numéros de page, filtres synchronisés dans l'URL sans rechargement.
- **Perf cible** : HTML < 300 Ko, DOM < 1 500 nœuds, hauteur < ~8 000 px, images lazy avec dimensions, zéro appel serveur par frappe.
- **Gouache + i18n** : portée `da-public`, `DaWakfuFilters`, header `surface="wakfu"`, libellés FR/EN.
- **SEO** : `ItemList` JSON-LD, canonique `/boss`, pages filtrées en `noindex, follow` ou canonical vers `/boss`.

## 3. Diagnostic `/bestiaire`

- **Explosion DOM/HTML** : le hub envoie 4 430 espèces / 250 familles au client, rend les **16 premières familles en entier** — dont « Monstres de quête » avec **2 091 espèces** — et ajoute un bloc **`sr-only` de 4 430 liens cachés** pour les robots ⇒ **7 538 cartes, 27 984 nœuds, 4,07 Mo de HTML, 37 925 px**.
- **Architecture** : familles triées par taille (la plus grosse en premier = mur de 2 091 lignes), aucune pagination par famille, « Afficher plus de familles » ne règle rien, pas de vue plate paginée.
- **Filtres** : chips super-races sur une seule ligne `overflow-x-auto` sans scrollbar ni indicateur (coupées à droite) ; compteur « 250 familles » statique ; pas de filtre niveau / « documentées seulement » / tri ; recherche client sans normalisation d'accents ; libellés en dur FR (`Toutes`, `Afficher plus`, `monstres trouvés`).
- **Visuel** : `.registre` (pas Gouache), hero haut, sprites 30 px, noms tronqués ; 4 430 liens cachés = risque SEO et poids inutile.
- **Bon point à garder** : `getBestiaryHub` est déjà caché 1 h côté serveur, mais le payload complet repart dans le RSC/JS à chaque visite.

### Cible `/bestiaire` (façon Duffus)

- **Deux vues (onglets)** :
  1. **Créatures** (défaut) : grille plate paginée 60/page, 6–7 colonnes desktop / 4 tablette / 2 mobile ; sprite 64–96 px, nom, famille, niveau ; compteur `X / Y` ; pagination numérotée ; filtres super-race/famille (qui **wrap** ou menu), niveau, « documentées uniquement », tri, recherche.
  2. **Familles** : grille de 250 cartes familles (nom, super-race, nombre d'espèces, sprite) → clic = filtre Créatures sur cette famille (ou sous-page `/bestiaire/famille/[slug]` si SEO validé).
- **Server-first** : pagination + recherche + filtres en paramètres d'URL traités côté serveur (données cache 1 h), **sans envoyer 4 430 entrées au client** ; **supprimer le bloc `sr-only`**.
- **SEO** : `/bestiaire` + fiches documentées au sitemap (déjà), `noindex, follow` pour les non documentées (déjà) ; maillage par pages famille réelles si retenues ; `CollectionPage`/`ItemList` JSON-LD ; canonical.
- **Gouache + i18n** : même socle `.da-public` + header Wakfu ; libellés FR/EN via i18n.
- **Perf cible** : HTML < 300 Ko, DOM < 1 500 nœuds, hauteur < ~8 000 px, LCP < 2,5 s mobile.

## 4. Landing — section « Overlays en jeu » manquante

- **Constat** : la landing refondue mentionne les overlays dans une carte module mais n'a **aucune section, aucun visuel, aucun CTA direct** ; `/boss`, `/guides/rush-sylvestre` et `/overlay/worldmap` ont déjà les portes d'entrée.
- **Ce que contient `sigilos-landing-v5.html`** : une seule image embarquée en base64 (illustration Ankama pluie/personnages, reprise dans l'iframe de démo) — **pas une capture d'overlay** et **non réutilisable en production/dépôt public** (droits Ankama ; skill `sigilos-da-wakfu` : images d'ambiance Ankama = maquettes privées, aucun nouvel asset propriétaire). L'idée à garder = la **fenêtre PiP posée au-dessus du jeu**, pas l'image.
- **Proposition** (section entre Rush et Outils) :
  - Titre « Tes outils flottent au-dessus de Dofus » + 3 onglets/cartes : **Rush Sylvestre** (sans compte), **Boss & Monstres** (fiche tactique en combat), **Carte du monde** (zaaps/donjons/récoltes).
  - Visuel : `da-window[data-host="pip"]` en Gouache sur fond peint abstrait (pas d'art Ankama) ; micro-interaction légère (changement d'onglet, coche, copie `/travel`), pas de fausse app.
  - CTA : « Ouvrir le Rush sans compte » (`/guides/rush-sylvestre`), « Overlay Boss » (depuis `/boss`), « Carte du monde » (`/overlay/worldmap`).
  - **Visuels — 3 options** : **A (recommandée)** captures réelles de nos overlays (Rush PiP, Boss, Worldmap) sur environnement de test, sans donnée personnelle, WebP, métadonnées supprimées (`check-media-metadata`), fond neutre/Gouache ; **B** mockups vectoriels Gouache (comme la fenêtre produit du hero), zéro asset externe ; **C** illustration originale, jamais d'art Ankama.
- **À trancher** : option image A/B/C ; onglets vs trio de cartes ; placement exact.

## 5. Lots proposés (itération suivante)

1. **Lot A — `/boss` V2** : périmètre boss/donjons seul, onglets + filtres URL, pagination, cartes Gouache, i18n ; adapter/écrire les tests (`seo-horizon-indexation`, `sitemap-runtime-db`, `boss-fiche-tabs-parite`, nouveau verrou catalogue).
2. **Lot B — `/bestiaire` V2** : vues Créatures/Familles, pagination serveur, filtres Gouache, suppression `sr-only`, i18n ; adapter `bestiary-hub-cache`, `seo-horizon-indexation`, `sitemap-runtime-db`.
3. **Lot C — Landing Overlays** : section + visuels retenus + verrou `landing-wakfu` + captures 390/768/1024/1440 clair/sombre.
4. **Lot D — finitions** : guides/légal/auth/404 en Gouache + EN, `/modules` alignée, audit Core Web Vitals.

## 6. Garde-fous

- Ne pas copier Duffus (structure/ton seulement, DA Gouache SigilOS).
- Pas de régression SEO : sitemap, canonicals, fiches `noindex`, pas de liens cachés.
- Mesurer avant/après avec les mêmes métriques (1440 + 390 mobile) et verrouiller les budgets par test.
- Aucun artwork Ankama extrait de `sigilos-landing-v5.html` dans le dépôt ou en production.
