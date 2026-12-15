#!/usr/bin/env python3
"""Siphon du **Mapmonde** (carte du monde) depuis le client Dofus 3 (Unity).

Lit en lecture seule les bundles de donnees du client installe et ajoute a
`public/game-data/worldmap.json` / `worlds.json` ce qui manque pour la mise a
jour **3.8** (La Source et ses sous-zones, Profondeurs Turquoise, les nouvelles
sous-zones et les donjons associes) sans jamais supprimer ni ecraser une entree
existante.

Pourquoi le client et pas DofusDB : le monde 42 « La Source » expose par
DofusDB est une carte maison (plan dessine a la main) alors que le client
rattache les cartes de surface au **Monde des Douze** (monde 1, nouvelles
coordonnees jusqu'a [37,71]) et les Profondeurs Turquoise au monde **43**.
Les sous-zones ne sont pas toujours exposees par l'API au rythme du client.

Usage :
    python scripts/siphon-mapmonde-client.py
    python scripts/siphon-mapmonde-client.py --apply
    python scripts/siphon-mapmonde-client.py --dofus-dir "C:\\...\\Dofus-dofus3"

Sortie par defaut : dry-run (aucune ecriture). `--apply` ecrit les deux JSON.
Aucune ecriture dans le jeu, aucun appel reseau.
"""

import argparse
import json
import re
import struct
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

try:
    import UnityPy
    import UnityPy.config as cfg
except ImportError:
    print("ERREUR : UnityPy est requis. Lance : pip install UnityPy", file=sys.stderr)
    sys.exit(1)

if sys.stdout.encoding != "utf-8":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

ROOT = Path(__file__).resolve().parent.parent
WORLDMAP_PATH = ROOT / "public" / "game-data" / "worldmap.json"
WORLDS_PATH = ROOT / "public" / "game-data" / "worlds.json"

DEFAULT_SEARCH_PATHS = [
    Path(r"C:\Users\user\AppData\Local\Ankama\Dofus-dofus3"),
    Path(r"A:\Dofus\Dofus Unity\Dofus-dofus3"),
    Path(r"C:\Program Files\Ankama\Dofus"),
]

BUNDLES = {
    "worlds": "data_assets_worldmapsdataroot.asset.bundle",
    "areas": "data_assets_areasdataroot.asset.bundle",
    "subareas": "data_assets_subareasdataroot.asset.bundle",
    "maps": "data_assets_mapsinformationdataroot.asset.bundle",
    "dungeons": "data_assets_dungeonsdataroot.asset.bundle",
}

# Mondes retires definitivement de SigilOS (Mappemondes / Ecaflip City) :
# leurs cartes ne doivent jamais revenir dans worldmap.json.
EXCLUDED_WORLD_IDS = {19, 29}

# Le monde 42 « La Source » est le plan maison DofusDB (aucune carte positionnee) :
# les cartes de surface vivent dans le monde 1, les profondeurs dans le monde 43.
CUSTOM_MAP_WORLD_IDS = {42}

# Bit mesure sur 14 672 cartes (client 3.8.4.9) : `outdoor` (DofusDB) == bit 21 de m_flags.
OUTDOOR_FLAG_BIT = 21

# Champs geometriques d'un monde (comparaison worlds.json <-> client).
WORLD_GEOMETRY_FIELDS = (
    "origineX", "origineY", "mapWidth", "mapHeight",
    "totalWidth", "totalHeight", "minScale", "maxScale", "startScale", "zoom",
)


def find_dofus_dir(custom_path: str | None = None) -> Path:
    if custom_path:
        path = Path(custom_path)
        if path.exists() and (path / "Dofus_Data").exists():
            return path
        print(f"ATTENTION : dossier invalide : {custom_path}", file=sys.stderr)

    for candidate in DEFAULT_SEARCH_PATHS:
        if candidate.exists() and (candidate / "Dofus_Data").exists():
            return candidate

    print("ERREUR : impossible de localiser Dofus Unity. Utilise --dofus-dir.", file=sys.stderr)
    sys.exit(1)


def read_client_version(dofus_dir: Path) -> str:
    version_file = dofus_dir / "Dofus_Data" / "StreamingAssets" / "version"
    try:
        match = re.search(r"Version=([^\s]+)", version_file.read_text(encoding="utf-8", errors="ignore"))
        if match:
            return match.group(1)
    except OSError:
        pass
    return "inconnue"


def load_i18n(fr_bin_path: Path):
    """Charge `Content/I18n/fr.bin` (meme format que `siphon-dofusdex.py`)."""
    raw = fr_bin_path.read_bytes()
    count = struct.unpack_from("<I", raw, 3)[0]
    index = {}
    base = 7
    for i in range(count):
        pos = base + i * 8
        if pos + 8 > len(raw):
            break
        string_id = struct.unpack_from("<I", raw, pos)[0]
        offset = struct.unpack_from("<I", raw, pos + 4)[0]
        index[string_id] = offset

    def get_str(string_id: int) -> str:
        if not string_id or string_id not in index:
            return ""
        offset = index[string_id]
        length = 0
        shift = 0
        while offset < len(raw):
            byte = raw[offset]
            offset += 1
            length |= (byte & 0x7F) << shift
            if not (byte & 0x80):
                break
            shift += 7
        if length == 0:
            return ""
        end = min(offset + length, len(raw))
        try:
            return raw[offset:end].decode("utf-8").strip()
        except UnicodeDecodeError:
            return raw[offset:end].decode("latin-1", errors="replace").strip()

    return get_str


def load_refs(data_dir: Path, bundle_name: str) -> list[dict]:
    path = data_dir / bundle_name
    if not path.exists():
        raise FileNotFoundError(f"bundle absent : {path}")
    env = UnityPy.load(str(path))
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        tree = obj.read_typetree()
        return list(tree.get("references", {}).get("RefIds", []))
    raise ValueError(f"aucun data root lisible dans {bundle_name}")


def world_geometry(world: dict) -> dict:
    return {
        "origineX": world.get("origineX"),
        "origineY": world.get("origineY"),
        "mapWidth": world.get("mapWidth"),
        "mapHeight": world.get("mapHeight"),
        "totalWidth": world.get("totalWidth"),
        "totalHeight": world.get("totalHeight"),
        "minScale": world.get("minScale"),
        "maxScale": world.get("maxScale"),
        "startScale": world.get("startScale"),
        "zoom": world.get("zoom"),
        "visibleOnMap": bool(world.get("visibleOnMap", False)),
    }


def to_world_record(world: dict, fr_name: str) -> dict:
    record = {
        "id": world["id"],
        "origineX": world.get("origineX"),
        "origineY": world.get("origineY"),
        "mapWidth": world.get("mapWidth"),
        "mapHeight": world.get("mapHeight"),
        "minScale": world.get("minScale"),
        "maxScale": world.get("maxScale"),
        "startScale": world.get("startScale"),
        "totalWidth": world.get("totalWidth"),
        "totalHeight": world.get("totalHeight"),
        "zoom": world.get("zoom"),
        "visibleOnMap": bool(world.get("visibleOnMap", False)),
        "name": {"fr": fr_name},
        "className": "WorldMapData",
        "m_id": world["id"],
    }
    return record


def main() -> int:
    parser = argparse.ArgumentParser(description="Siphon du Mapmonde depuis le client Dofus 3 (Unity).")
    parser.add_argument("--dofus-dir", help="Dossier Dofus Unity (Dofus-dofus3)")
    parser.add_argument("--apply", action="store_true", help="Ecrire worldmap.json + worlds.json")
    args = parser.parse_args()

    dofus_dir = find_dofus_dir(args.dofus_dir)
    version = read_client_version(dofus_dir)
    streaming = dofus_dir / "Dofus_Data" / "StreamingAssets"
    data_dir = streaming / "Content" / "Data"
    fr_bin = streaming / "Content" / "I18n" / "fr.bin"
    print(f"Client Dofus {version} : {dofus_dir}")

    cfg.FALLBACK_UNITY_VERSION = "6000.3.16f1"
    tr = load_i18n(fr_bin)

    worlds_client = {r["data"]["id"]: r["data"] for r in load_refs(data_dir, BUNDLES["worlds"])}
    subareas_client = {r["data"]["id"]: r["data"] for r in load_refs(data_dir, BUNDLES["subareas"])}
    maps_client = [r["data"] for r in load_refs(data_dir, BUNDLES["maps"])]
    dungeons_client = [r["data"] for r in load_refs(data_dir, BUNDLES["dungeons"])]
    print(f"Client : {len(worlds_client)} mondes, {len(subareas_client)} sous-zones, "
          f"{len(maps_client)} cartes, {len(dungeons_client)} donjons")

    worldmap = json.loads(WORLDMAP_PATH.read_text(encoding="utf-8"))
    worlds = json.loads(WORLDS_PATH.read_text(encoding="utf-8"))
    if not isinstance(worldmap.get("maps"), list) or not isinstance(worldmap.get("subareas"), list):
        print("ERREUR : worldmap.json a une forme inattendue.", file=sys.stderr)
        return 1
    if not isinstance(worlds, list):
        print("ERREUR : worlds.json a une forme inattendue.", file=sys.stderr)
        return 1

    existing_map_ids = {int(m["id"]) for m in worldmap["maps"]}
    existing_subarea_ids = {int(s["id"]) for s in worldmap["subareas"]}
    existing_dungeon_ids = {int(d["id"]) for d in worldmap.get("dungeons", [])}
    existing_world_by_id = {int(w["id"]): w for w in worlds}

    # 1. Sous-zones manquantes (toutes les nouvelles, pas seulement La Source).
    new_subareas = []
    for sid in sorted(set(subareas_client) - existing_subarea_ids):
        subarea = subareas_client[sid]
        name = tr(subarea.get("nameId", 0)) or f"Zone {sid}"
        record = {
            "id": sid,
            "name": name,
            "areaId": subarea.get("areaId"),
            "level": subarea.get("level"),
            "shape": subarea.get("shape", []),
        }
        new_subareas.append(record)

    new_subarea_ids = {s["id"] for s in new_subareas}

    # 2. Cartes manquantes rattachees aux nouvelles sous-zones uniquement
    #    (les vieux trous hors 3.8 restent inchanges : pas de melange de lots).
    new_maps = []
    conflicts = []
    skipped_excluded = 0
    for map_data in maps_client:
        map_id = int(map_data["id"])
        if map_id in existing_map_ids:
            continue
        if map_data.get("subAreaId") not in new_subarea_ids:
            continue
        world_id = int(map_data.get("worldMap", -1))
        if world_id in EXCLUDED_WORLD_IDS:
            skipped_excluded += 1
            continue
        flags = int(map_data.get("m_flags", 0) or 0)
        new_maps.append({
            "id": map_id,
            "x": map_data.get("posX"),
            "y": map_data.get("posY"),
            "subAreaId": map_data.get("subAreaId"),
            "worldMap": world_id,
            "outdoor": bool(flags & (1 << OUTDOOR_FLAG_BIT)),
        })

    # 3. Donjons manquants (3.8 compris). Le nom FR vient de fr.bin.
    new_dungeons = []
    for dungeon in dungeons_client:
        did = int(dungeon["id"])
        if did in existing_dungeon_ids:
            continue
        name = tr(dungeon.get("nameId", 0)) or f"Donjon {did}"
        new_dungeons.append({
            "id": did,
            "name": name,
            "optimalPlayerLevel": dungeon.get("optimalPlayerLevel"),
            "entranceMapId": dungeon.get("entranceMapId"),
        })

    # 4. Mondes : mise a jour geometrique de l'existant (hauteur du monde 1 passee
    #    de 8000 a 9664 avec La Source), ajout des mondes reellement portes par des
    #    cartes (43 Profondeurs Turquoise), jamais le plan maison 42.
    worlds_added = []
    worlds_updated = []
    world_diffs = []
    next_worlds = [dict(w) for w in worlds]

    for world_id in sorted(worlds_client):
        if world_id in EXCLUDED_WORLD_IDS or world_id in CUSTOM_MAP_WORLD_IDS:
            continue
        world = worlds_client[world_id]
        target = existing_world_by_id.get(world_id)
        if target is not None:
            # Seuls les champs geometriques sont synchronises ; on conserve l'objet
            # existant (nom localise, _id, customScales, ajustements editoriaux).
            next_target = next((w for w in next_worlds if int(w["id"]) == world_id), target)
            changed = False
            geometry = world_geometry(world)
            for field in WORLD_GEOMETRY_FIELDS:
                value = geometry[field]
                if next_target.get(field) != value:
                    world_diffs.append((world_id, field, next_target.get(field), value))
                    next_target[field] = value
                    changed = True
            if bool(next_target.get("visibleOnMap", False)) != bool(world.get("visibleOnMap", False)):
                world_diffs.append((world_id, "visibleOnMap", next_target.get("visibleOnMap"), bool(world.get("visibleOnMap", False))))
                next_target["visibleOnMap"] = bool(world.get("visibleOnMap", False))
                changed = True
            if changed:
                worlds_updated.append(world_id)
        else:
            # On n'ajoute que les mondes qui portent au moins une carte (finale ou deja
            # presente dans le monde) : le monde 42 sans carte positionnee est ecarte.
            has_maps = any(int(m.get("worldMap", -1)) == world_id for m in new_maps) or \
                any(int(m.get("worldMap", -1)) == world_id for m in worldmap["maps"])
            if not has_maps:
                continue
            name = tr(world.get("nameId", 0)) or f"Monde {world_id}"
            record = to_world_record(world, name)
            next_worlds.append(record)
            worlds_added.append((world_id, name))

    next_worlds.sort(key=lambda w: int(w["id"]))

    # 5. Rapport avant ecriture.
    print("\n--- Rapport ---")
    print(f"Sous-zones a ajouter : {len(new_subareas)}")
    for sub in new_subareas[:6]:
        print(f"  + {sub['id']} {sub['name']} (area {sub['areaId']}, niveau {sub['level']})")
    if len(new_subareas) > 6:
        print(f"  ... et {len(new_subareas) - 6} autres")
    print(f"Cartes a ajouter : {len(new_maps)}")
    print(f"  par monde : {dict(Counter(m['worldMap'] for m in new_maps))}")
    print(f"  outdoor : {sum(1 for m in new_maps if m['outdoor'])} | interieur : {sum(1 for m in new_maps if not m['outdoor'])}")
    print(f"  cartes de mondes exclus ignorees (19/29) : {skipped_excluded}")
    print(f"Donjons a ajouter : {len(new_dungeons)}")
    for dungeon in new_dungeons[:6]:
        print(f"  + {dungeon['id']} {dungeon['name']} (entree {dungeon['entranceMapId']})")
    if len(new_dungeons) > 6:
        print(f"  ... et {len(new_dungeons) - 6} autres")
    print(f"Mondes ajoutes : {[f'{wid} {name}' for wid, name in worlds_added] or 'aucun'}")
    print(f"Mondes modifies (geometrie) : {sorted(set(worlds_updated)) or 'aucun'}")
    for world_id, field, before, after in world_diffs:
        print(f"  ~ monde {world_id} {field} : {before} -> {after}")
    print(f"Mondes exclus ignores : {sorted(EXCLUDED_WORLD_IDS)} ; plan maison ignore : {sorted(CUSTOM_MAP_WORLD_IDS)}")
    if conflicts:
        print(f"Conflits : {len(conflicts)}")
        for conflict in conflicts[:10]:
            print(f"  ! {conflict}")

    if not (new_subareas or new_maps or new_dungeons or worlds_added or worlds_updated):
        print("\nOK : deja a jour, rien a ecrire.")
        return 0

    if not args.apply:
        print("\nDry-run : relancer avec --apply pour ecrire worldmap.json + worlds.json.")
        return 0

    updated_at = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    worldmap["subareas"].extend(new_subareas)
    worldmap["maps"].extend(new_maps)
    worldmap.setdefault("dungeons", []).extend(new_dungeons)
    worldmap["updatedAt"] = updated_at

    WORLDMAP_PATH.write_text(json.dumps(worldmap, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    WORLDS_PATH.write_text(json.dumps(next_worlds, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\nEcrit : worldmap.json ({len(worldmap['maps'])} cartes, {len(worldmap['subareas'])} sous-zones, "
          f"{len(worldmap['dungeons'])} donjons) + worlds.json ({len(next_worlds)} mondes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
