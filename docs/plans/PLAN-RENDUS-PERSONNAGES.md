# 🎨 Rendus de personnages — classes, attitudes & skinator

> **Statut** : idée cadrée, **non prioritaire** (parking derrière le tooling `PLAN-DONNEES-JEU-CLIENT.md`).
> **Dernière mesure** : 24/12/2026, client stable local `3.8.4.9`.
> **Périmètre** : rendu des personnages du client Dofus (classes, postures, couleurs, familiers/montiliers, habillage) pour produire des visuels et icônes réutilisables sur SigilOS. **Aucun artwork externe** : tout est rendu depuis les assets du client, **hors dépôt public** (assets Ankama). Les **tuiles de cartes et illustrations** explorées le même jour sont **abandonnées** (décision user : seul le rendu des classes compte).

---

## 1. Ce qui est prouvé (POC du 24/12/2026, hors dépôt)

- **Personnages = sprites 2D à squelette**, pas de 3D lourde : `Skins` (maillages + atlas) + `Bones` (squelettes + animations `.dat`) + `heads` (têtes, skin séparé) + `bodies` + `breeds` (palettes).
- Rendu **local en Python** (UnityPy + numpy + PIL), sans Unity ni Blender :
  - 3 classes statiques en couleur : Féca, Iop, Cra ;
  - Féca **idle** (respiration) : 49 images, WebP animé ~137 Ko ;
  - scène **Féca en marche** (16 images) + **Wabbit** (familier, look `{315}`) + **Kramkram** (montilier, look `{1030}`) : WebP animé ~92 Ko.
- Pipeline maîtrisé : extraction des bundles → `bone.json` / `skin.json` / `.dat` / atlas → rastérisation des triangles texturés avec matrice de nœud → teinte par index de couleur (`z` des sommets) et palette de race → planche de frames à bbox fixe → WebP animé.
- Les visuels de preuve restent **temporaires, hors dépôt** (aucun fichier du dépôt n'a été touché).

## 2. Données client disponibles (mesurées)

- `breeds` : **20 classes**, palettes `maleColors` / `femaleColors` (6 couleurs par défaut ; le look accepte jusqu'à 16 index de couleur).
- `bodies` : **116** variantes de corps (base, rétro, new age, avant-gardiste…).
- `heads` : **658** visages (par classe / sexe / variante).
- `Skins` : **5 704** bundles (corps, coiffures, chapeaux, capes, boucliers, armes, tenues, familiers…) ; `skinslotsrules` : règles de masquage entre slots (un chapeau cache les cheveux, etc.).
- `Bones` : squelette humain partagé `1-static` / `1-movement` / `1-combat` / `1-metier`, plus par classe `1-<classe>-static` (24 animations) et `1-<classe>-combat` (attaques).
- **Attitudes** : `AnimStatiqueExploRetro<classe>_<dir>` et `AnimStatiqueExploNewAge<classe>_<dir>` (directions 0, 1, 2, 5, 6) + `AnimStatiqueCombat1a_1/5` + transitions ; `AnimMarche_<dir>`, `AnimCourse_<dir>`, `AnimNage*` (5 directions) ; attaques de classe.
- `appearances` : 194 entrées ; **1 081 objets** seulement portent un `appearance_id` (surtout familiers, montiliers, montures, quelques apparats) sur **2 420 cosmétiques** (types 199, 246–252, 299, 300, 324, 113).
- **Limite mesurée** : le client **ne fournit pas la table complète « objet → skin »** (c'est le serveur qui envoie le look en jeu). Un skinator « par skins » est faisable tout de suite ; un skinator « par objets » exige de reconstruire cette table (comme les sites du type Barbofus / DofusFashionista).

## 3. Cible (référence : skinator Barbofus, montré par l'utilisateur)

- Sélection **classe / sexe / visage / variante de corps**, **onglets d'objets** (chapeau, cape, bouclier, familier, ailes, épaulières, costume, arme), **couleurs nommées** (Peau, Cheveux, Vêtements 1–4, Guilde 1–2…), **attitudes** (idle, marche, course, combat, attaques), **export** PNG/WebP (transparent ou scène avec décor), favoris / partage.

## 4. Étapes proposées

1. **Socle** : moteur multi-skins (superposition corps + tête + tenue + cape + chapeau + bouclier + familier), **règles de slots**, teinte par index, attitudes, planche de frames sans tremblement, export WebP transparent + icône carrée ; pack **20 classes H/F** (statique + idle) comme cas particulier.
2. **Catalogue objet → skin** : partir des 1 081 objets à `appearance_id` (familiers / montiliers / montures / apparats), puis reconstruire les familles coiffures / capes / chapeaux / armes.
3. **UI** type Barbofus (sélecteur, onglets, couleurs, attitudes, favoris, partage, export, décor/piédestal), rendu navigateur (WebGL) ou pré-rendu.

## 5. Contraintes

- Assets Ankama : **jamais dans le dépôt public** ; stockage hors dépôt / volume persistant, service en WebP.
- **Pas les ~6 Go du client sur le VPS** : convertir seulement les atlas utiles en WebP et les charger à la demande (quelques centaines de Mo au maximum), ou pré-rendre les vignettes du catalogue.
- Le rendu complet peut rester **local** (outil privé) tant que l'UI en ligne n'est pas priorisée.

## 6. Références

- `docs/plans/PLAN-DONNEES-JEU-CLIENT.md` (couverture client, passes de réconciliation, nettoyage module God).
- `docs/plans/PLAN-SOUVERAINETE-IMAGES.md` (chaîne d'assets locale existante).
