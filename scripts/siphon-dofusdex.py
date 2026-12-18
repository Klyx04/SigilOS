#!/usr/bin/env python3
"""Siphon du **DofusDex officiel** depuis le client Dofus 3 (Unity).

Le DofusDex du jeu (Aventure / Guide) est le `DofusProgressionsDataRoot` du client :
30 progressions, avec leurs prérequis et leurs étapes **typées** (quête, monstre,
succès, donjon), leurs niveaux et leur ordre. Ce script le lit en **lecture seule**
via UnityPy et écrit un JSON de référence pour le seed God.

Usage :
    python scripts/siphon-dofusdex.py
    python scripts/siphon-dofusdex.py --dofus-dir "C:\\Users\\user\\AppData\\Local\\Ankama\\Dofus-dofus3"
    python scripts/siphon-dofusdex.py --out src/temp/dofusdex/dofusdex.json
    python scripts/siphon-dofusdex.py --with-descriptions   # ⚠️ ne pas committer

Sortie par défaut : `public/game-data/dofusdex.json` (même dossier que
`unity-bestiary.json`). Aucune écriture dans le jeu, aucun appel réseau.
"""

import argparse
import json
import re
import struct
import sys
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

DEFAULT_SEARCH_PATHS = [
    Path(r"A:\Dofus\Dofus Unity\Dofus-Beta"),
    Path(r"A:\Dofus\Dofus Unity\Dofus-dofus3"),
    Path(r"C:\Users\user\AppData\Local\Ankama\Dofus-dofus3"),
    Path(r"C:\Program Files\Ankama\Dofus"),
]

DATA_FILES = {
    "progression": "data_assets_dofusprogressionsdataroot.asset.bundle",
    "quests": "data_assets_questsdataroot.asset.bundle",
    "quest_steps": "data_assets_queststepsdataroot.asset.bundle",
    "quest_objectives": "data_assets_questobjectivesdataroot.asset.bundle",
    "monsters": "data_assets_monstersdataroot.asset.bundle",
    "achievements": "data_assets_achievementsdataroot.asset.bundle",
    "achievement_objectives": "data_assets_achievementobjectivesdataroot.asset.bundle",
    "dungeons": "data_assets_dungeonsdataroot.asset.bundle",
    "npcs": "data_assets_npcsdataroot.asset.bundle",
}

# `DofusProgressionStepType` **mesuré sur le client 3.8** (31 progressions, 226 entrées) :
# type 1 → succès (108/108), type 2 → PNJ (10/10), type 3 → quête (80/80),
# type 4 → **autre Dofus** (27/27, ex. Réunification → Dofus Argenté/Émeraude/…).
# ⚠️ Le type 4 n'est PAS un succès : les ids 7..13 collisionnent avec des succès
# homonymes (« Benjamin », « Minime »…) et doivent se résoudre dans les progressions.
STEP_TYPES = {1: "achievement", 2: "npc", 3: "quest", 4: "dofus"}


def client_version_key(dofus_dir: Path):
    """Clé de tri sur `StreamingAssets/version` quand live et bêta sont installés."""
    version_file = dofus_dir / "Dofus_Data" / "StreamingAssets" / "version"
    try:
        text = version_file.read_text(encoding="utf-8")
    except Exception:
        return ()
    match = re.search(r"Version=([0-9]+(?:\.[0-9]+)*)", text)
    if not match:
        return ()
    return tuple(int(part) for part in match.group(1).split("."))


def find_dofus_dir(custom_path: str | None = None) -> Path:
    """Détecte le dossier d'installation le plus récent (bêta 3.8 prioritaire)."""
    if custom_path:
        path = Path(custom_path)
        if path.exists() and (path / "Dofus_Data").exists():
            return path
        print(f"ATTENTION : dossier invalide : {custom_path}", file=sys.stderr)

    candidates = [
        candidate
        for candidate in DEFAULT_SEARCH_PATHS
        if candidate.exists() and (candidate / "Dofus_Data").exists()
    ]
    if candidates:
        return max(candidates, key=client_version_key)

    print("ERREUR : impossible de localiser Dofus Unity. Utilise --dofus-dir.", file=sys.stderr)
    sys.exit(1)


def detect_unity_version(dofus_dir: Path) -> str:
    """Lit la version Unity dans `globalgamemanagers` (repli explicite sinon)."""
    managers = dofus_dir / "Dofus_Data" / "globalgamemanagers"
    if managers.exists():
        head = managers.read_bytes()[:256]
        match = re.search(rb"(\d{4}\.\d+\.\d+[abfp]\d+)", head)
        if match:
            return match.group(1).decode("ascii")
    return "6000.3.16f1"


def load_i18n(fr_bin_path: Path):
    """Charge `Content/I18n/fr.bin` — **même format** que `siphon-unity-bestiary.py`."""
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


def load_refs(bundle_path: Path) -> dict:
    """Lit un data root Unity (`references.RefIds[].data`) — indexé par `id`."""
    if not bundle_path.exists():
        print(f"  ⚠️ bundle absent : {bundle_path.name}", file=sys.stderr)
        return {}
    refs = {}
    env = UnityPy.load(str(bundle_path))
    for obj in env.objects:
        if obj.type.name != "MonoBehaviour":
            continue
        try:
            tree = obj.read_typetree()
        except Exception:
            continue
        for ref in tree.get("references", {}).get("RefIds", []):
            data = ref.get("data", {})
            if isinstance(data, dict) and "id" in data:
                refs[data["id"]] = data
    return refs


def localized_name(value) -> str | None:
    if isinstance(value, dict):
        return value.get("fr") or value.get("en")
    return None


def resolve_quest_type_key(quest: dict) -> str | None:
    """Même règle que `src/lib/quest-type-icon.ts` (icône du type de quête)."""
    if not isinstance(quest, dict):
        return None
    qtype = quest.get("type")
    repeat_type = quest.get("repeatType")
    is_event = bool(quest.get("isEvent"))
    is_repeatable = repeat_type == 1 or (repeat_type == 3 and is_event)
    if is_repeatable:
        return "repetable-event" if is_event else "repetable"
    if qtype == 3:
        return "primordiale"
    if qtype == 2:
        return "principale-event" if is_event else "principale"
    if qtype == 1:
        return "decouverte"
    if qtype == 0:
        return "secondaire-event" if is_event else "secondaire"
    return None


def build_dungeon_indexes(dungeons_db: dict):
    """Index donjon : boss/monstre → donjons, carte → donjons (client 3.8)."""
    boss_map = {}
    map_map = {}
    for dungeon_id, dungeon in dungeons_db.items():
        if not isinstance(dungeon, dict):
            continue
        for boss_id in dungeon.get("bosses") or []:
            boss_map.setdefault(boss_id, []).append(dungeon_id)
        for map_id in dungeon.get("mapIds") or []:
            map_map.setdefault(map_id, []).append(dungeon_id)
        entrance = dungeon.get("entranceMapId")
        if isinstance(entrance, int) and entrance > 0:
            map_map.setdefault(entrance, []).append(dungeon_id)
    return boss_map, map_map


def resolve_quest_dungeons(quest_id, sources: dict, get_str) -> list[dict]:
    """Donjons associés à une quête (objectif `dungeonOnly` prioritaire, sinon carte)."""
    quest = sources.get("quest", {}).get(quest_id)
    if not isinstance(quest, dict):
        return []
    boss_ids = set()
    map_ids = set()
    for start in quest.get("startPosition") or []:
        if isinstance(start, dict) and isinstance(start.get("mapId"), int) and start["mapId"] > 0:
            map_ids.add(start["mapId"])
    for step_id in quest.get("stepIds") or []:
        step = sources.get("quest_step", {}).get(step_id, {})
        if not isinstance(step, dict):
            continue
        for objective_id in step.get("objectiveIds") or []:
            objective = sources.get("quest_objective", {}).get(objective_id, {})
            if not isinstance(objective, dict):
                continue
            params = objective.get("parameters") or {}
            if params.get("dungeonOnly") == 1 and isinstance(params.get("parameter0"), int) and params["parameter0"] > 0:
                boss_ids.add(params["parameter0"])
            map_id = objective.get("mapId")
            if isinstance(map_id, int) and map_id > 0:
                map_ids.add(map_id)

    boss_map, map_map = sources.get("_dungeon_indexes") or ({}, {})
    dungeon_ids = set()
    for boss_id in boss_ids:
        dungeon_ids.update(boss_map.get(boss_id, []))
    if not dungeon_ids:
        for map_id in map_ids:
            dungeon_ids.update(map_map.get(map_id, []))

    result = []
    for dungeon_id in sorted(dungeon_ids):
        dungeon = sources.get("dungeon", {}).get(dungeon_id)
        if not isinstance(dungeon, dict):
            continue
        name_id = dungeon.get("nameId")
        name = get_str(name_id) if isinstance(name_id, int) else None
        if name:
            result.append({"id": dungeon_id, "name": name})
    return result


CRITERION_QF = re.compile(r"Qf=(\d+)")


def split_criterion_top_level(criterion: str, separator: str) -> list[str]:
    """Découpe `startCriterion` hors parenthèses (même règle que rush/trame)."""
    parts: list[str] = []
    depth = 0
    current: list[str] = []
    for char in criterion:
        if char == "(":
            depth += 1
        elif char == ")":
            depth = max(0, depth - 1)
        if char == separator and depth == 0:
            parts.append("".join(current))
            current = []
        else:
            current.append(char)
    parts.append("".join(current))
    return [part.strip() for part in parts if part.strip()]


def resolve_quest_prerequisites(quest_id: int, quest: dict, sources: dict, get_str) -> dict | None:
    """Prérequis entre quêtes depuis `startCriterion` (`Qf=<id>` = quête terminée).

    `&` = ET, `|` = choix (une seule alternative suffit). `Qf!` (exclusion) est ignoré.
    Seules les cibles connues du bundle de quêtes sont retenues (avec leur nom).
    """
    criterion = quest.get("startCriterion")
    if not isinstance(criterion, str) or not criterion:
        return None
    quests_db = sources.get("quest", {})

    def ref_for(target_id: int) -> dict | None:
        if target_id == quest_id:
            return None
        target = quests_db.get(target_id)
        if not isinstance(target, dict):
            return None
        name_id = target.get("nameId")
        name = get_str(name_id) if isinstance(name_id, int) else None
        if not name:
            return None
        return {"id": target_id, "name": name}

    and_refs: list[dict] = []
    or_groups: list[list[dict]] = []
    seen_and: set[int] = set()
    seen_or: set[tuple[int, ...]] = set()
    for term in split_criterion_top_level(criterion, "&"):
        ids = sorted({int(value) for value in CRITERION_QF.findall(term)})
        if not ids:
            continue
        if "|" in term and len(ids) > 1:
            refs = [ref for ref in (ref_for(target_id) for target_id in ids) if ref]
            # Une alternative inconnue (hors bundle) rend le choix non vérifiable :
            # on n'en garde pas un sous-ensemble qui bloquerait à tort.
            if len(refs) == len(ids) and len(refs) >= 2:
                key = tuple(ref["id"] for ref in refs)
                if key not in seen_or:
                    seen_or.add(key)
                    or_groups.append(refs)
        else:
            for target_id in ids:
                ref = ref_for(target_id)
                if ref and target_id not in seen_and:
                    seen_and.add(target_id)
                    and_refs.append(ref)
    result: dict = {}
    if and_refs:
        result["and"] = and_refs
    if or_groups:
        result["or"] = or_groups
    return result or None


def quest_metadata(quest_id, sources: dict, get_str) -> dict:
    """Métadonnées client d'une quête (donjon, groupe, type d'icône, bornes, prérequis)."""
    if not isinstance(quest_id, int):
        return {}
    quest = sources.get("quest", {}).get(quest_id)
    if not isinstance(quest, dict):
        return {}
    meta = {}
    if isinstance(quest.get("isDungeonQuest"), int):
        meta["isDungeonQuest"] = bool(quest["isDungeonQuest"])
    if isinstance(quest.get("isPartyQuest"), int):
        meta["isPartyQuest"] = bool(quest["isPartyQuest"])
    if isinstance(quest.get("levelMin"), int):
        meta["minLevel"] = quest["levelMin"]
    if isinstance(quest.get("levelMax"), int):
        meta["maxLevel"] = quest["levelMax"]
    quest_type_key = resolve_quest_type_key(quest)
    if quest_type_key:
        meta["questTypeKey"] = quest_type_key
    dungeons = resolve_quest_dungeons(quest_id, sources, get_str)
    if dungeons:
        meta["dungeons"] = dungeons
    prerequisites = resolve_quest_prerequisites(quest_id, quest, sources, get_str)
    if prerequisites:
        meta["questPrereqs"] = prerequisites
    return meta


def resolve_objective_target(objective: dict, sources: dict, get_str) -> dict:
    """Cible d'un objectif de succès (`Qf=2149` → quête 2149)."""
    criterion = objective.get("criterion") or ""
    match = re.search(r"Q([fqa])=(\d+)", criterion)
    if match:
        kind = {"f": "quest", "q": "quest", "a": "achievement"}[match.group(1)]
        value = int(match.group(2))
        resolved = resolve_entry(kind, value, sources, get_str)
        result = {"type": kind, "id": value, "name": resolved["name"], "level": resolved["level"]}
        if kind == "quest":
            result.update(quest_metadata(value, sources, get_str))
        return result

    name_id = objective.get("nameId")
    name = get_str(name_id) if isinstance(name_id, int) else None
    return {"type": "objective", "id": objective.get("id"), "name": name, "level": None}


def expand_achievement(achievement_id: int, sources: dict, get_str) -> list[dict]:
    """Les lignes du DofusDex : le succès lui-même, puis ses objectifs (9 pour Domakuro)."""
    achievement = sources.get("achievement", {}).get(achievement_id)
    if not isinstance(achievement, dict):
        return []

    name = get_str(achievement.get("nameId")) if isinstance(achievement.get("nameId"), int) else None
    rows = [
        {
            "order": -1,
            "objectiveId": None,
            "type": "achievement",
            "id": achievement_id,
            "name": name or None,
            "level": achievement.get("level") if isinstance(achievement.get("level"), int) else None,
            "isAchievement": True,
        }
    ]
    for objective_id in achievement.get("objectiveIds") or []:
        objective = sources.get("achievement_objective", {}).get(objective_id)
        if not isinstance(objective, dict):
            continue
        target = resolve_objective_target(objective, sources, get_str)
        rows.append(
            {
                "order": objective.get("order"),
                "objectiveId": objective_id,
                **target,
            }
        )
    return rows


def resolve_entry(kind: str, value: int, sources: dict, get_str) -> dict:
    """Nom + niveau d'une étape typée (quête, monstre, succès, donjon)."""
    data = sources.get(kind, {}).get(value)
    if not isinstance(data, dict):
        return {"name": None, "level": None}

    name = None
    name_id = data.get("nameId")
    if isinstance(name_id, int):
        name = get_str(name_id) or None
    elif isinstance(name_id, str) and name_id.isdigit():
        name = get_str(int(name_id)) or None
    if not name:
        name = localized_name(data.get("name"))

    level = data.get("levelMin")
    if level is None:
        level = data.get("level")
    if level is None:
        level = data.get("optimalLevel")
    if level is None and isinstance(data.get("grades"), list) and data["grades"]:
        level = data["grades"][0].get("level")

    result = {"name": name, "level": level if isinstance(level, int) else None}
    if kind == "quest":
        result.update(quest_metadata(value, sources, get_str))
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="Siphon du DofusDex officiel (client Dofus 3).")
    parser.add_argument("--dofus-dir", help="Dossier Dofus Unity (Dofus-dofus3)")
    parser.add_argument("--out", default="public/game-data/dofusdex.json", help="Fichier JSON de sortie")
    parser.add_argument(
        "--with-descriptions",
        action="store_true",
        help="Inclut les descriptions officielles (⚠️ ne pas committer : texte Ankama)",
    )
    args = parser.parse_args()

    dofus_dir = find_dofus_dir(args.dofus_dir)
    version = detect_unity_version(dofus_dir)
    cfg.FALLBACK_UNITY_VERSION = version
    print(f"Client détecté : {dofus_dir} (Unity {version})")

    streaming = dofus_dir / "Dofus_Data" / "StreamingAssets"
    data_dir = streaming / "Content" / "Data"
    i18n_path = streaming / "Content" / "I18n" / "fr.bin"
    if not i18n_path.exists():
        print(f"ERREUR : {i18n_path} introuvable.", file=sys.stderr)
        sys.exit(1)

    get_str = load_i18n(i18n_path)
    print("Chargement des data roots…")
    sources = {
        "quest": load_refs(data_dir / DATA_FILES["quests"]),
        "quest_step": load_refs(data_dir / DATA_FILES["quest_steps"]),
        "quest_objective": load_refs(data_dir / DATA_FILES["quest_objectives"]),
        "monster": load_refs(data_dir / DATA_FILES["monsters"]),
        "achievement": load_refs(data_dir / DATA_FILES["achievements"]),
        "achievement_objective": load_refs(data_dir / DATA_FILES["achievement_objectives"]),
        "dungeon": load_refs(data_dir / DATA_FILES["dungeons"]),
        "npc": load_refs(data_dir / DATA_FILES["npcs"]),
    }
    sources["_dungeon_indexes"] = build_dungeon_indexes(sources.get("dungeon", {}))
    for kind, entries in sources.items():
        print(f"  {kind:12s} : {len(entries)} entrées")

    progressions = load_refs(data_dir / DATA_FILES["progression"])
    if not progressions:
        print("ERREUR : aucune progression Dofus lue.", file=sys.stderr)
        sys.exit(1)
    sources["dofus"] = progressions

    unresolved = []
    total_steps = 0
    total_prereqs = 0
    total_objectives = 0
    dofus = []

    def resolve_step(entry: dict, dofus_id: int, dofus_name: str | None) -> dict:
        nonlocal total_objectives
        raw_type = entry.get("type")
        step_type = STEP_TYPES.get(raw_type, "unknown")
        if step_type == "dofus":
            progression = progressions.get(entry.get("value"))
            if isinstance(progression, dict):
                name_id = progression.get("nameId")
                min_level = progression.get("minLevel")
                max_level = progression.get("maxLevel")
                resolved = {
                    "name": get_str(name_id) if isinstance(name_id, int) else None,
                    "level": max_level if isinstance(max_level, int) else (
                        min_level if isinstance(min_level, int) else None
                    ),
                    "minLevel": min_level if isinstance(min_level, int) else None,
                    "maxLevel": max_level if isinstance(max_level, int) else None,
                }
            else:
                resolved = {"name": None, "level": None}
        else:
            resolved = resolve_entry(step_type, entry.get("value"), sources, get_str)
        if resolved["name"] is None:
            unresolved.append(
                {
                    "dofusId": dofus_id,
                    "dofusName": dofus_name,
                    "type": step_type,
                    "id": entry.get("value"),
                }
            )
        result = {
            "order": entry.get("order"),
            "type": step_type,
            "id": entry.get("value"),
            "name": resolved["name"],
            "level": resolved["level"],
            "hideObjectives": bool(entry.get("hideObjectives")),
        }
        for extra_key in ("minLevel", "maxLevel", "isDungeonQuest", "isPartyQuest", "questTypeKey", "dungeons", "questPrereqs"):
            if extra_key in resolved and resolved[extra_key]:
                result[extra_key] = resolved[extra_key]
        if step_type == "achievement":
            achievement = sources.get("achievement", {}).get(entry.get("value"))
            if isinstance(achievement, dict) and isinstance(achievement.get("iconId"), int):
                result["iconId"] = achievement["iconId"]
            objectives = expand_achievement(entry.get("value"), sources, get_str)
            if objectives:
                result["objectives"] = objectives
                total_objectives += len(objectives)
        return result

    for data in progressions.values():
        if not isinstance(data, dict):
            continue
        dofus_id = data.get("id")
        name = get_str(data.get("nameId")) if isinstance(data.get("nameId"), int) else None
        steps = [resolve_step(entry, dofus_id, name) for entry in (data.get("steps") or [])]
        prerequisites = [
            resolve_step(entry, dofus_id, name) for entry in (data.get("prerequisites") or [])
        ]
        total_steps += len(steps)
        total_prereqs += len(prerequisites)
        entry = {
            "id": dofus_id,
            "name": name or None,
            "gfxId": data.get("gfxId"),
            "color": data.get("backgroundColor"),
            "minLevel": data.get("minLevel"),
            "maxLevel": data.get("maxLevel"),
            "order": data.get("order"),
            "isPrimordial": bool(data.get("isPrimordial")),
            "isEvent": bool(data.get("isEvent")),
            "prerequisites": sorted(prerequisites, key=lambda item: item.get("order") or 0),
            "steps": sorted(steps, key=lambda item: item.get("order") or 0),
        }
        if args.with_descriptions:
            entry["description"] = get_str(data.get("descriptionId")) or None
        dofus.append(entry)

    dofus.sort(key=lambda item: (item.get("order") if isinstance(item.get("order"), int) else 9999, item.get("id") or 0))

    payload = {
        "source": {
            "client": "Dofus 3 (Unity)",
            "bundle": DATA_FILES["progression"],
            "unityVersion": version,
            "readWith": "UnityPy read_typetree()",
        },
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "stepTypes": {str(key): value for key, value in STEP_TYPES.items()},
        "counts": {
            "dofus": len(dofus),
            "steps": total_steps,
            "prerequisites": total_prereqs,
            "objectives": total_objectives,
            "unresolved": len(unresolved),
        },
        "unresolved": unresolved[:50],
        "dofus": dofus,
    }

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(
        f"\nDofusDex : {len(dofus)} progressions · {total_steps} étapes · "
        f"{total_prereqs} prérequis · {len(unresolved)} non résolus"
    )
    for item in dofus[:10]:
        print(f"  {str(item['order']).rjust(2)} · {item['name'] or '(sans nom)'} ({item['minLevel']}–{item['maxLevel']})")
    print(f"→ {out_path}")
    if args.with_descriptions:
        print("⚠️ descriptions incluses : ne pas committer ce fichier (texte Ankama).")


if __name__ == "__main__":
    main()
