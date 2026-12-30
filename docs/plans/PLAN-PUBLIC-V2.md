---
description: Refonte publique V2 — landing (hiérarchie visuelle, overlays, Discord communautaire), /boss, /bestiaire, annuaire des guildes visible par défaut — diagnostic mesuré et lots
---

# 🛠️ Refonte publique V2 — landing, `/boss`, `/bestiaire`, annuaire & Discord

> **Statut : Lots A, B et C livrés** — Lot A `/boss` V2 (+ correctif cartes lisibles) et Lot B `/bestiaire` V2 le 30/12/2026, Lot C (landing V2, 7 visuels originaux, overlays, Communauté) le 20/12/2026 ; overlay Encyclopédie habillé en Gouache compacte (30/12) — lots D/E à venir.
> **Hors périmètre (plans dédiés, 21/12/2026)** : guides autonomes / DofusPlanet → `PLAN-GUIDES-AUTONOMES.md` ; stats membre / vocal / entraide / essai → `PLAN-STATS-MEMBRE.md` ; dashboard Gouache → `docs/plans/PERF-WEB.md` + rang 66.
> Mesures prises sur la bêta `00c0ca0`, Chrome 1440×900, 20/12/2026.
> Décisions user : `/boss` et `/bestiaire` trop lourds et mal câblés (Duffus plus propre) ; pas de mise en
> avant des overlays sur la landing ; landing actuelle « effet IA » à revoir ; popover Discord mal compris
> (Discord communautaire/support SigilOS) ; annuaire `/guilds` doit montrer **toutes** les guildes par
> défaut sans donner une image amateur pour les guildes sans présentation.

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
- **✅ Livré (Lot A, 30/12/2026)** : `src/lib/boss-catalog.ts` (périmètre boss-only : 255 fiches réelles — 149 donjons, 91 avis, 2 titans, 11 anomalies, 2 raids ; filtres/tri/recherche normalisée/pagination 48/URL, fail-open si type absent) ; `/boss` SSR filtré/paginé (`?type=&niveau=&q=&tri=&page=`, `noindex, follow` si filtrée, canonical `/boss`, JSON-LD `BreadcrumbList` + `ItemList`, lien `/bestiaire` SSR) ; client mémoire (`history.replaceState`, 0 requête serveur par frappe) ; chips Gouache (`#da-brush`), grille 2/3/4–6 colonnes, images lazy 72/96 px ; i18n `bossPage.catalog` FR/EN. **Mesures locales Chrome** : 211 Ko HTML, 904–907 nœuds, 64 images, 2 837 px à 1440 (5 765 px à 390), 0 débordement à 390/768/1024/1440 (avant : 1,34 Mo / 8 067 nœuds / 569 images / 24 346 px). Verrou `tests/unit/boss-catalog-v2.test.ts` + tests adaptés `monster-fiche-locale`, `succes-lot-d-public`, `retours-27-12-final`.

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

## 4. Landing V2 — sortir de l'« effet IA »

**Diagnostic honnête** : oui, la landing actuelle a des marqueurs de gabarit IA, et Duffus paraît plus propre pour des raisons précises, pas magiques.

| Marqueur actuel | Pourquoi ça fait « IA » | Ce que fait Duffus (captures 4–6) |
|---|---|---|
| Hero split 5/7 : gros titre capitales sur 4 lignes + paragraphe + 2 CTA + bloc « Mise en route » / petite fenêtre produit à droite | Schéma SaaS standard ; le titre est une phrase SEO empilée (« L'outil complet pour gérer ta guilde Dofus Unity ») ; le visuel produit est minuscule et illisible | **Une seule carte hero** : marque + une phrase courte + 2 CTA + visuel central dominant, beaucoup d'air |
| Chaque section = surtitre mono + grand titre capitales + paragraphe + grille de cartes bordées | Rythme identique 7 fois, surcharge de texte et de cadres, aucun point focal visuel | Label de section minuscule centré (« LES OUTILS »), grille d'icônes sobre sans cartes lourdes ; sections produit = grande capture dans une carte + 2–4 lignes + CTA |
| Beaucoup de texte explicatif, peu de visuels produit | Le texte porte la page au lieu du produit | Le produit (captures/mockups) porte la page ; le texte accompagne |
| Traits de séparation et cadres partout | Donne un aspect « dashboard de composants » | Respiration, peu de bordures, hiérarchie par la taille et l'espace |

**✅ Livré (Lot C, 20/12/2026)** : hero en une carte illustrée (`hero-orage.webp` original, copie sur voile à gauche, 2 CTA + raccourcis ouverts, encart Rush + pinceau « 2/12 » à droite, empilé sur mobile) ; 7 illustrations originales WebP sans métadonnées dans `public/assets/landing/` (28–99 Ko) ; fenêtre produit dense déplacée dans la section Modules (scène salle de guerre + grille modules compacte) ; sections `LandingOverlays` (donjon Cauchemar + PiP Gouache + 3 cartes), `LandingDofusdex` (sanctuaire Ocre + 5 œufs réels), Rush / Outils / Compte en showcases peints ; popover « Communauté ». Aucun art Ankama.

**Cible Landing V2 (en gardant la DA Gouache)** :
1. **Hero = une carte forte** (façon Duffus) : titre court (6–8 mots max, ex. « Le QG de ta guilde Dofus Unity »), une phrase de 12–15 mots, 2 CTA ; **grande fenêtre produit** dominante (dashboard à onglets) ; retirer « Bêta ouverte » en surtitre massif (badge discret) et sortir le bloc « Mise en route » du hero (direction la section compte/FAQ).
2. **Moins de sections, plus de grands visuels** : Modules en grille compacte façon Duffus (icône + titre + 1 ligne, sans cartes bordées épaisses) ; Workflow, Rush et **Overlays** en 3 grandes cartes « showcase » alternées (visuel large + 2–4 puces courtes + CTA) ; Preuve en bande compacte ; Compte/FAQ raccourcis.
3. **Rythme & typo** : alterner un label centré discret et un titre aligné à gauche ; supprimer les filets systématiques entre sections ; capitales Barlow réservées aux titres de section (titres de cartes en casse mixte) ; ~40–50 % de texte en moins ; phrases concrètes (pas de « L'outil complet » ni « sans multiplier les outils »).
4. **Visuels & réalisme des mockups** (demande user 20/12 : « ça manque de visuel, de réalisme dans les mockups ») :
   - **Hero** : la fenêtre produit actuelle est petite (~420 px) et pauvre (4 lignes, données minimales) — le hero paraît vide autour. Cible : fenêtre **dominante** (≈ 60–70 % de la largeur, mockup dense et réaliste : sidebar complète des modules, top bar, événements, sorties, Dofusdex, avatars/classes, vrais assets Dofus du dépôt) + éventuellement un 2ᵉ plan flottant (PiP overlay) pour la profondeur ; fond ou illustration originale peint Gouache.
   - **Chaque section clé porte un grand visuel** : dashboard, Rush PiP sur scène peinte, fiche/overlay Boss, carte du monde, workflow Discord ↔ site ; plus de section « texte + cartes » sans image.
   - **Mockups** : mockups HTML/CSS riches stylés Gouache ou **captures réelles** de l'app sur données de test (aucune donnée personnelle), WebP sans métadonnées, clair + sombre ; éviter les fenêtres « vides ».
   - **Illustration originale** : générer/commander une illustration gouache originale (ambiance pluvieuse/mélancolique, **sans personnage, costume ou décor reconnaissable Ankama**) pour le hero / la scène d'overlay ; stockée dans `public/assets/landing/` en WebP sans métadonnées.
5. **Droits images — non, les pages légales ne suffisent pas** : CGU/mentions/confidentialité n'accordent aucun droit sur les illustrations Ankama. L'image embarquée dans `sigilos-landing-v5.html` (illustration Ankama) ne peut pas être mise en prod/dépôt public sans autorisation (risque de contrefaçon même si le site est gratuit et mentionne Ankama). Marche à suivre : ① vérifier si cette image exacte appartient au **kit média / fan kit Ankama** et respecter ses conditions écrites (non commercial, attribution, pas de confusion, pas de modification) en conservant la preuve ; ② sinon créer notre propre illustration originale dans l'ambiance ou utiliser des captures réelles de SigilOS ; ③ en attendant, elle reste une référence privée hors dépôt/prod. Les petits assets Dofus déjà présents dans le dépôt (œufs, icônes, portraits de boss) restent utilisés comme aujourd'hui.
6. **Verrous à adapter** : `tests/unit/landing-wakfu.test.ts`, `typo-publique-source-sans.test.ts`, `landing-discord-encart.test.ts` + captures 320/390/768/1024/1440 clair/sombre.

## 5. Landing — section « Overlays en jeu » manquante

- **Constat** : la landing mentionne les overlays dans une carte module mais n'a **aucune section, aucun visuel, aucun CTA direct** ; `/boss`, `/guides/rush-sylvestre` et `/overlay/worldmap` ont déjà les portes d'entrée.
- **Ce que contient `sigilos-landing-v5.html`** : une seule image embarquée en base64 (illustration Ankama pluie/personnages, reprise dans l'iframe de démo) — **pas une capture d'overlay** et **non réutilisable en production/dépôt public** (droits Ankama ; skill `sigilos-da-wakfu` : images d'ambiance Ankama = maquettes privées, aucun nouvel asset propriétaire). L'idée à garder = la **fenêtre PiP posée au-dessus du jeu**, pas l'image.
- **Proposition** (section entre Rush et Outils) : titre « Tes outils flottent au-dessus de Dofus » + 3 onglets/cartes — **Rush Sylvestre** (sans compte), **Boss & Monstres**, **Carte du monde** ; `da-window[data-host="pip"]` en Gouache sur fond peint abstrait ; micro-interaction légère (onglet, coche, copie `/travel`), pas de fausse app ; CTA vers `/guides/rush-sylvestre`, `/boss`, `/overlay/worldmap`.
- **Visuels — 3 options** : **A (recommandée)** captures réelles de nos overlays sur données de test, sans donnée personnelle, WebP sans métadonnées (`check-media-metadata`), fond neutre/Gouache ; **B** mockups vectoriels Gouache ; **C** illustration originale. Jamais l'art Ankama du fichier v5.
- **✅ Livré** : section `LandingOverlays` — scène peinte du donjon Cauchemar + PiP Gouache (`data-host="pip"`, portrait Vortex réel, `/travel`) + 3 cartes (Rush, Boss, Carte) vers `/guides/rush-sylvestre`, `/boss`, `/overlay/worldmap` ; FR/EN.

## 6. Header — popover Discord mal compris

- **Constat** (capture 1) : le déclencheur s'appelle juste « Discord », le popover dit « LE SERVEUR DISCORD » / « Les mises à jour du site y sont annoncées » / « Toutes les demandes passent par là : question, bug, accès, idée » / « Rejoindre le serveur » ; à côté, le bouton « Connexion Discord » connecte au site. Rien ne dit qu'il s'agit du **Discord communautaire & support de SigilOS** — on croit au Discord de la guilde ou à la connexion.
- **Test à réécrire** : `landing-discord-encart.test.ts` verrouille 2 bénéfices et les phrases FR exactes.
- **Proposition** : déclencheur **« Communauté »** (icône Discord, `aria-label` « Communauté — rejoindre le Discord SigilOS », libellé visible inclus pour WCAG 2.5.3) ; popover : surtitre « COMMUNAUTÉ & SUPPORT SIGILOS », titre « Le Discord de SigilOS », 2 lignes « Annonces des mises à jour et nouveautés » et « Entraide & support : questions, bugs, idées, accès », CTA **« Rejoindre le Discord SigilOS »** (lien externe), mention discrète « Ce n'est pas le Discord de ta guilde — la connexion en haut à droite sert à ça. » ; FR/EN.
- **✅ Livré** : déclencheur bureau + lien mobile « Communauté », popover complet (surtitre, titre, 2 bénéfices, note de distinction, CTA) ; `landing-discord-encart.test.ts` réécrit sur la nouvelle copie sans affaiblir les gardes (icônes, 2 bénéfices, CTA invitation).

## 7. Annuaire `/guilds` — toutes les guildes par défaut, sans amateurisme

- **Constat** (capture 2) : `GuildConfig.presentationEnabled` est `false` par défaut et `getPublicGuilds()` filtre `isActive + presentationEnabled` ⇒ **1 seule guilde publique** (Stellium). La page est une table minimaliste 4 colonnes (Guilde/Serveur/Recrutement/Profil), mobile masque 2 colonnes. Une guilde non activée tombe sur `PrivateGuildView` (« Contenu privé »). Le sitemap n'inclut que les guildes `presentationEnabled`.
- **Décision** : toutes les guildes actives visibles **par défaut**, avec deux niveaux de fiche pour ne pas exposer des profils vides.
### Deux niveaux
1. **Fiche enrichie** (guilde ayant publié sa présentation) : mise en avant dans l'annuaire (haut de liste / filtre « Recrutent »), fiche complète existante (bannière, histoire, activités, équipe, recrutement, stats réelles).
2. **Fiche minimale** (guilde active sans présentation) : uniquement des données sobres et maîtrisées — **nom**, **emblème** (repli initiales), **serveur** (`presentationServer || dofusServerName`, sinon masqué), **nombre de membres actifs réel** (optionnel), badge neutre « Guilde SigilOS » ; **ne pas afficher** « Recrutement fermé » si non renseigné, ni stats à zéro, ni équipe vide, ni bannière cassée. Page dédiée minimale (pas `PrivateGuildView`) : en-tête nom/emblème/serveur + « Cette guilde n'a pas encore publié sa présentation » + retour annuaire, sans sections vides ; `noindex, follow` pour ces fiches, annuaire indexable.
### Opt-out & vie privée
- Ajouter un réglage admin **« Visible dans l'annuaire public » par défaut ON** (champ additif `GuildConfig.directoryHidden` ou `directoryListed` — migration additive à valider) pour qu'une guilde puisse sortir de l'annuaire ; `presentationEnabled` garde le sens « profil enrichi publié ».
- Répercuter la règle sur le tag `Guilde` de l'annuaire visiteur (D-V4 : aujourd'hui le nom n'apparaît que si `presentationEnabled`) — décider : nom visible si guilde listée sauf masquée, ou garder l'opt-in pour le tag visiteur.
- Ne jamais exposer d'ID Discord/snowflake ni de données de membres ; documenter la publication par défaut dans `docs/SECURITY.md` / politique de confidentialité.
### Annuaire V2
- Barre de recherche + filtres (serveur, recrutement ouvert) + compteur « X guildes », tri (enrichies d'abord puis alphabétique), lignes/cartes compactes Gouache, responsive (pas de colonnes simplement cachées sur mobile), badge « Votre guilde » conservé, lien fiche.

## 8. Lots proposés (itération suivante)

1. **Lot A — `/boss` V2** : ✅ **livré 30/12/2026** — périmètre boss/donjons seul, filtres URL, pagination 48, cartes Gouache, i18n, `ItemList`/noindex ; verrou `boss-catalog-v2` + `seo-horizon-indexation`, `sitemap-runtime-db`, `boss-fiche-tabs-parite` préservés.
2. **Lot B — `/bestiaire` V2** : ✅ **livré 30/12/2026** — `src/lib/bestiary-catalog.ts` pur (familles → créatures, filtres recherche normalisée/niveau/famille/documentées, tri, pagination 60, URL) ; page serveur (`?vue=creatures|familles`, pagination 60, vue Familles clic = Créatures filtrées, `noindex, follow` filtré, canonical, JSON-LD conservé) ; barre `bestiary-filters.tsx` sans données monstres (MonsterFamilyFilter + FilterDropdown niveau/tri + onglets) ; cartes `bestiary-monster-card.tsx` (Link indexable / bouton JS noindex, sprite lazy 64 px) ; `bestiary-hub-client.tsx` supprimé ; index documenté compact souligné (tous les liens SSR conservés) ; CSS `.da-bestiaire-*` ; i18n FR/EN ; verrou `bestiaire-catalog-v2` + gardes `bestiaire-index-documente`, `bestiary-hub-cache`, `seo-assainissement-2027`, `monster-fiche-locale` conservées.
3. **Lot C — Landing V2 + Discord + Overlays** : ✅ **livré 20/12/2026** — hero carte illustrée + 7 visuels WebP originaux + section Overlays + popover « Communauté » ; verrous `landing-wakfu` et `landing-discord-encart` adaptés.
4. **Lot D — Annuaire `/guilds`** : visibilité par défaut, fiches minimales propres, opt-out admin, filtres/recherche, sitemap/noindex, tag visiteur ; migration additive à valider.
5. **Lot E — finitions** : guides/légal/auth/404 en Gouache + EN, `/modules` alignée, audit Core Web Vitals.

## 9. Questions à trancher avant de coder

- Overlays : **tranché (Lot C)** — scène peinte originale + PiP Gouache.
- Landing V2 : **tranché (Lot C)** — hero carte unique illustrée, titre court « Le QG de ta guilde Dofus Unity. », 7 illustrations originales WebP, aucun art Ankama.
- Image Ankama de `sigilos-landing-v5.html` : reste une référence privée hors dépôt/prod (pas de licence trouvée) ; aucune utilisation.
- Discord : **tranché (Lot C)** — « Communauté » + copie « Le Discord de SigilOS » livrés.
- Annuaire : montre-t-on le **nombre de membres actifs** sur la fiche minimale ? Le tag `Guilde` visiteur suit-il la visibilité par défaut ? Opt-out admin (migration additive) validé ?

## 10. Extension illustrations Gouache — pages publiques & modules internes (vague suivante)

- **Skill dédié** : `.agents/skills/illustrations-gouache/` (formats et tailles variés selon le support : hero 16:9/21:9, showcase 3:2/16:10, visuel latéral 4:5/1:1, bandeau 3:1, en-tête de module 2:1, état vide 1:1, icône 1:1 ; jamais deux cadrages identiques côte à côte ; WebP sans métadonnées ; voile de lisibilité aux jetons).
- **Principe d'usage** : **à la marge** — à la demande du user ou à l'initiative de l'agent pendant un lot d'amélioration d'un module, quand une illustration apporte réellement quelque chose ; jamais systématique, jamais forcée (idée notée en « reste » sinon), toujours « habillage seul ».
- **Pages publiques à habiller** (priorité 1) : `/boss` (bandeau 21:9 + cartes 2:1), `/bestiaire` (bandeau + famille 1:1), `/guides` et `/guides/[slug]` (en-têtes 3:1 / 16:9), `/guilds` (bandeau 21:9 + fiche 4:5), `/legal/*`, `auth/error`, 404 (formats discrets 2:1 / 1:1).
- **Modules internes** (priorité 2, ambiance discrète derrière la donnée ou bandeau dédié) : tableau de bord (en-tête 2:1), Rush (overlay/guide), Dofusdex, Songes, calendrier/raids, onboarding et états vides (1:1 avec alpha autorisé).
- **Contraintes** : aucun artwork Ankama ; tokens `--da-*` pour les voiles ; dimensions/`aspect-ratio` déclarés ; poids cibles hero 60–120 Ko, showcase 30–90 Ko, interne 10–40 Ko ; Playwright 320/390/768/1024/1440 clair + sombre.
- **Ordre conseillé** : Lot E (finitions publiques + guides/légal/auth/404) d'abord, puis pages listing (`/boss`, `/bestiaire`, `/guilds`), puis les modules internes module par module.

## 11. Garde-fous

- Ne pas copier Duffus (structure/ton seulement, DA Gouache SigilOS).
- Pas de régression SEO : sitemap, canonicals, fiches `noindex`, pas de liens cachés ; fiches minimales d'annuaire en `noindex, follow`.
- Mesurer avant/après avec les mêmes métriques (1440 + 390 mobile) et verrouiller les budgets par test.
- Aucun artwork Ankama extrait de `sigilos-landing-v5.html` dans le dépôt ou en production.
