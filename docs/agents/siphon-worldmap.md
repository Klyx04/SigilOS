---
description: Intégrer un monde / sous-monde DofusDB ou une zone du client (La Source 3.8) dans la worldmap SigilOS — process ciblé (données, images, zones, positions, VPS)
---

# 🗺️ Intégrer un monde / sous-monde dans la worldmap

Guide pas à pas pour intégrer un nouveau monde, un sous-monde ou une zone cliente (ex. La Source 3.8)
dans la carte du monde interactive de SigilOS.

---

## 0. Mesurer le sous-monde (DofusDB)

1. **Sous-zone → monde** : `GET https://api.dofusdb.fr/subareas?name.fr=NOM` → `id` et `customWorldMapId` (c'est le `worldMap`).
2. **Monde** : `GET https://api.dofusdb.fr/worlds/{worldId}` → nom, dimensions, `visibleOnMap`.
3. **Cartes** : `GET https://api.dofusdb.fr/map-positions?worldMap={worldId}&$limit=100` → `id`, `posX`, `posY`, `subAreaId`.

Exemple mesuré le 22/11/2026 — **Temple Céleste** : sous-zone **446**, monde **41**, cartes **241443329** (1,1), **241444353** (2,2), **241445377** (3,3).

---

## 1. Données — ajout ciblé (voie normale)

```bash
npx -y tsx scripts/sync-subworld.ts 41           # dry-run : montre ce qui serait ajouté
npx -y tsx scripts/sync-subworld.ts 41 --apply   # écrit worlds.json + worldmap.json
```

Le script :

- ajoute le monde, ses cartes et ses sous-zones **manquantes** ;
- **ne supprime rien** et **n'écrase jamais** une entrée existante (un conflit est signalé) ;
- **refuse** les mondes exclus **19** (« Mappemondes ») et **29** (« Ecaflip City ») ;
- affiche la ligne `DOFUS_WORLDS` à ajouter.

Ajouter ensuite, dans `src/lib/dofus-assets.ts` :

```ts
{ id: 41, name: "Temple Céleste" },
```

> `DOFUS_WORLDS` est la liste statique utilisée par l'éditeur God (choix du monde d'une position). Le test `tests/unit/worldmap-worlds.test.ts` vérifie désormais qu'elle est **exactement** alignée sur `worlds.json` : un oubli casse la CI.

### Cas client — La Source 3.8 (ne pas importer le monde 42 DofusDB)

DofusDB expose un monde **42 « La Source »** avec un plan maison (écriteaux dessinés à la main) : ce
n'est **pas** le rendu du client. Dans le client 3.8, les cartes de surface de La Source sont
rattachées au **Monde des Douze** (monde 1, coordonnées jusqu'à `[37,71]`, qui étend `totalHeight` de
**8 000 → 9 664**) et les Profondeurs Turquoise sont le monde **43** (41 cartes). Le monde 42 n'a
aucune carte positionnée : il est **ignoré**.

```bash
python scripts/siphon-mapmonde-client.py            # dry-run (lecture seule du client)
python scripts/siphon-mapmonde-client.py --apply    # écrit worldmap.json + worlds.json
```

Le script (UnityPy, 100 % local) :

- ajoute les **29 sous-zones manquantes** (La Source + Beta/Expéditions/Kantil/Vulkania 3.8) et leurs
  cartes (monde 1, 43, -1) + les **20 donjons** manquants ;
- met à jour la géométrie des mondes existants (monde 1 `totalHeight: 9664`) et déclare **43
  Profondeurs Turquoise** dans `worlds.json` (+ `DOFUS_WORLDS` dans `src/lib/dofus-assets.ts`) ;
- ne supprime rien, n'écrase aucune entrée existante, refuse les mondes exclus 19/29 et reste
  idempotent (un 2ᵉ passage affiche 0 ajout) ;
- `outdoor` est dérivé du bit 21 de `m_flags` (mesuré sur 14 672 cartes, 100 % concordant DofusDB).

Compléments du même lot : `scripts/siphon-subarea-monsters.mjs`, `scripts/siphon-dungeon-monsters.mjs`,
`scripts/siphon-monster-races.mjs` et `scripts/siphon-unity-bestiary.py --dofus-dir <client>` (5 205
monstres 3.8) ; le **zaap du Lac originel `[20,67]`** est ajouté à `public/game-data/zaaps.json` +
`scripts/compile-harvest-and-zaaps.ts` ; `SigilGuesser` lit `worlds.json` (et non l'ancien
`worldmap.json.worlds`) pour accepter les cartes Dofus 3 (`id >= 200 000 000`). La synchro God
**Données de jeu ▸ Zones** complète enfin les sous-zones depuis `worldmap.json`
(`src/lib/worldmap-local-zones.ts`) même si DofusDB ne les expose pas.

---

## 2. Images (non versionnées)

```bash
node scripts/sync-world-hd-maps.js 41   # cartes HD : 241443329 / 241444353 / 241445377
node scripts/sync-world-tiles.js 41     # tuiles : banques 1 / 0.75 / 0.5 / 0.25
```

- Les cartes HD arrivent **propres** (`stripWatermarkBuffer` au vol) : aucune passe de nettoyage supplémentaire.
- Les deux scripts sont **résumables** (les fichiers déjà présents sont sautés).
- `sync-world-tiles.js` lit désormais les banques dans `worlds.json` (`zoom` + `customScales`), donc le
  monde 1 (1 / 0.8 / 0.6 / 0.4 / 0.2) et le monde 43 (1 / 0.75 / 0.5 / 0.25) sont couverts sans liste
  en dur. Mesure 3.8 : monde 1 = **1 560 / 992 / 576 / 256 / 64** tuiles ; monde 43 = **143 / 80 / 42
  / 12** tuiles ; **226** cartes HD ajoutées. ⚠️ DofusDB **réécrit aussi des tuiles existantes** quand
  le canevas d'un monde grandit (La Source remplace le bord bas du monde 1 sur les rangées déjà
  servies) : relancer avec `--force` pour les écraser (`node scripts/sync-world-tiles.js --force 1`).
- Résultat mesuré pour le monde 41 : **3** cartes HD et **160 / 84 / 40 / 12** tuiles.

---

## 3. Positions du guide (le piège du `worldId`)

Un `pos_tags` peut porter un `worldId` faux (souvent **1** par défaut) alors que la quête démarre dans le sous-monde. L'audit compare chaque tag à la carte réelle de la quête (`GameQuest.imageUrl`, déjà résolue par le siphon) :

```bash
npx -y tsx scripts/audit-rush-pos-worlds.ts --world 41
```

Exemple mesuré :

```text
- Réponses à tout (quête 1631) : pos_tags worldId=1 → attendu 41 (Temple Céleste), carte 241443329
```

Correction par lot (recommandée) :

```bash
npx -y tsx scripts/fix-rush-pos-worlds.ts --world 24           # dry-run
npx -y tsx scripts/fix-rush-pos-worlds.ts --world 24 --apply   # écrit
```

Le script corrige `worldId` **et** `mapId` quand la carte est dans `worldmap.json` et son monde déclaré ; il pose seulement `mapId` quand la carte n'y est pas mais que son image HD existe (carte imposée). Il ne touche pas aux autres champs (`name`, `allowZaap`, `zaapX/Y`).

Sur le VPS, `npx` n'est pas installé sur l'hôte : exécuter dans le conteneur app :

```bash
docker exec -it sigilos-beta npx -y tsx scripts/fix-rush-pos-worlds.ts --world 24 --apply
```

Correction manuelle possible dans **God ▸ Guide Rush ▸ quête ▸ Destination** (monde + carte). Relancer l'audit jusqu'à `✅ Aucun écart`.

> `(0,0)` : un sous-monde peut avoir une vraie carte à `(0,0)` (Blessures de Guerre, monde 24). La route `map-at` l'autorise quand le monde est explicite (`world > 1`) ; la **worldmap** (index de clic + overlay HD) utilise la même règle `hasKnownGameCoords` ; une carte imposée en God reste prioritaire ; le monde principal garde le 404.
> La **tuile de fond `0`** n'existe pas chez DofusDB (`/img/worlds/24/1/0.jpg` → 404) : le sync qui commence à 1 est correct. C'est la **carte** à `(0,0)` qui était exclue, pas la tuile.
> Mesure du 22/11 : **514 corrections** proposées (149 monde+carte, 365 carte seule — Mappemondes/donjons).

> Sans `--world`, l'audit est **global** et plus bruyant : `GameQuest.imageUrl` peut pointer sur une étape ou un donjon (`worldMap = -1`), ce n'est pas toujours le donneur de quête.

---

## 4. Publication VPS

```bash
./scripts/deploy-cd.sh beta      # pousse worlds.json + worldmap.json et redémarre l'app
./scripts/sync-assets.sh beta    # pousse les cartes HD + les tuiles (non versionnées)
```

> ⚠️ Le déploiement ne pousse **que** `worlds.json` / `worldmap.json` (versionnés). Les **cartes HD** et les **tuiles** ne sont **pas versionnées** : `sync-assets` est obligatoire. Le ménage des tuiles `w19` / `w29` est normal (mondes retirés du sélecteur) ; les `hd_maps` des Mappemondes sont un **autre dossier**, à conserver pour les quêtes. Le raccourci `sync-assets.ps1 beta w41` ne vise **que** `tiles/w41` : pour les 3 cartes HD, lancer la synchro **complète** (sans sous-dossier).

- `worlds.json` / `worldmap.json` sont **versionnés** : `deploy-cd.sh` les propage et redémarre l'app. Le cache serveur de `getWorldmapData` est en plus invalidé par le **mtime** : un `sync-assets` est pris en compte au premier appel, même sans redémarrage (mesure 22/11/2026 : `map-at` répondait 404 alors que le monde 41 était déjà sur disque).
- `tiles/` et `hd_maps/` sont **git-ignorés** : seul `sync-assets` les publie.
- Aucun rebuild n'est nécessaire pour les assets (Caddy sert le volume).

---

## 5. Vérifier

```bash
# Données + accès public (le déploiement + redémarrage suffisent)
curl -s https://beta.sigilos.fr/game-data/worlds.json | grep -o '"id":41'          # → "id":41
curl -s https://beta.sigilos.fr/game-data/worldmap.json | grep -o '"worldMap":41'  # → 3 occurrences
curl -s -o /dev/null -w "%{http_code}\n" "https://beta.sigilos.fr/api/rush/map-at?x=1&y=1&world=41"  # → 200

# Images (sync-assets obligatoire)
curl -s -o /dev/null -w "%{http_code}\n" "https://beta.sigilos.fr/game-data/hd_maps/241443329.webp"  # → 200
curl -s -o /dev/null -w "%{http_code}\n" "https://beta.sigilos.fr/game-data/tiles/w41/1/1.webp"       # → 200

# Mappemondes : cartes HD utilisées par ~20 quêtes (hors sélecteur)
curl -s -o /dev/null -w "%{http_code}\n" "https://beta.sigilos.fr/game-data/hd_maps/200802304.webp"   # → 200 ; 404 ⇒ sync-assets
curl -s -o /dev/null -w "%{http_code}\n" "https://beta.sigilos.fr/game-data/tiles/w19/1/1.webp"       # → 404 attendu (monde retiré)
```

Puis ouvrir la worldmap et **faire défiler le sélecteur jusqu'en bas** : « Profondeurs Turquoise » doit être le **dernier** monde (id 43, après « Temple Céleste » 41). Pour La Source, contrôler
`[31,65]` « Nécropole Ébène » (monde 1), le zaap `[20,67]`, les marqueurs de donjons (Pinacle du
Temple / Zuhul `[21,64]`) et l'onglet God **Données de jeu ▸ Zones** (sous-zones La Source présentes
après synchronisation des zones). Contrôler enfin la première quête du Rush et une partie SigilGuesser
(les cartes de La Source doivent être tirables en mode Normal).

> Avec la clé agent **lecture seule**, on ne peut pas lister les fichiers du VPS (`ls`) : ces vérifications HTTP sont la voie normale. Un `ssh` humain reste possible pour un `ls` ciblé.

---

## Repli (ne pas utiliser par défaut)

`sync-worldmap.ts` / `sync-worldmap-deep.ts` réécrivent **tout** le fichier et **ressuscitent** les mondes 19/29. Si on doit les utiliser (rafraîchissement complet), rejouer ensuite la suppression de `docs/MAINTENANCE.md` §3 (données + `tiles/w19` / `tiles/w29` des deux côtés), puis relancer le test `worldmap-worlds`.

