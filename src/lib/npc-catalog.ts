/**
 * Annuaire PNJ — règles **PURES** (aucun IO, aucun réseau), partagées par le serveur
 * et les futurs écrans (carte du monde, Dofusdex, Rush, Ressources).
 *
 * Croise les datasets du client Dofus :
 *   · `npcs` : identité (id, nom, look, genre) ;
 *   · `quests`, `quest_steps`, `quest_objectives` : quêtes liées (donneur + objectifs PNJ) ;
 *   · `maps`, `subareas` : carte → sous-zone → zone (jamais de position de case inventée) ;
 *   · `npc_shops` : marchands et coordonnées de carte (déjà normalisés par le module Encyclopédie).
 *
 * Un PNJ absent du référentiel (`npcs`) mais cité par une quête (ex. événement Osatopia) est
 * conservé côté quête avec `known: false`, `name: null` — jamais inventé, jamais masqué.
 */

import {
    parseNpcShopRows,
    type NpcShopSummary,
} from "@/lib/encyclopedia-npc-shops";

export type { NpcShopSummary } from "@/lib/encyclopedia-npc-shops";

export interface NpcCatalogEntry {
    id: number;
    name: string;
    look: string;
    gender: number | null;
}

export type NpcQuestRole = "giver" | "goto" | "show" | "bring" | "return" | "soul";

export const NPC_QUEST_ROLE_ORDER: readonly NpcQuestRole[] = [
    "giver",
    "goto",
    "show",
    "bring",
    "return",
    "soul",
];

export const NPC_QUEST_ROLE_LABEL: Record<NpcQuestRole, string> = {
    giver: "Donneur",
    goto: "À voir",
    show: "À montrer",
    bring: "À ramener",
    return: "Retour",
    soul: "Âme à rapporter",
};

export interface NpcQuestLink {
    questId: number;
    name: string;
    levelMin: number | null;
    levelMax: number | null;
    type: number | null;
    roles: NpcQuestRole[];
    mapIds: number[];
}

export interface QuestNpcRef {
    npcId: number;
    name: string | null;
    roles: NpcQuestRole[];
    known: boolean;
}

export interface NpcZoneRef {
    mapId: number;
    subareaId: number | null;
    subareaName: string | null;
    areaId: number | null;
    areaName: string | null;
}

export interface NpcCatalogStats {
    npcs: number;
    withLook: number;
    withoutLook: number;
    questLinks: number;
    zones: number;
    shops: number;
    unknownRefs: number;
}

export interface NpcCatalogIndex {
    byId: Map<number, NpcCatalogEntry>;
    questsByNpc: Map<number, NpcQuestLink[]>;
    npcsByQuest: Map<number, QuestNpcRef[]>;
    zonesByNpc: Map<number, NpcZoneRef[]>;
    npcsBySubarea: Map<number, number[]>;
    shopsByNpc: Map<number, NpcShopSummary[]>;
    unknownNpcIds: number[];
    stats: NpcCatalogStats;
}

export interface NpcCatalogDatasets {
    npcs?: readonly unknown[];
    quests?: readonly unknown[];
    quest_steps?: readonly unknown[];
    quest_objectives?: readonly unknown[];
    maps?: readonly unknown[];
    subareas?: readonly unknown[];
    npc_shops?: readonly unknown[];
}

/** Objectif dont `parameter0` est l'identifiant du PNJ (jamais les types monstre/objet). */
const OBJECTIVE_NPC_ROLES: ReadonlyMap<number, NpcQuestRole> = new Map([
    [1, "goto"], // « Aller voir #1 »
    [2, "show"], // « Montrer à #1 : #3 #2 »
    [3, "bring"], // « Ramener à #1 : x#3 #2 »
    [9, "return"], // « Retourner voir #1 »
    [12, "soul"], // « Rapporter #3 âme de #2 à #1 »
]);

function toRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function toPositiveInt(value: unknown): number | null {
    if (typeof value === "number") {
        return Number.isInteger(value) && value > 0 ? value : null;
    }
    if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value);
        return Number.isInteger(number) && number > 0 ? number : null;
    }
    return null;
}

function toText(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function sortRoles(roles: Set<NpcQuestRole>): NpcQuestRole[] {
    return NPC_QUEST_ROLE_ORDER.filter((role) => roles.has(role));
}

function sortUniqueNumbers(values: Iterable<number>): number[] {
    return Array.from(new Set(values)).sort((a, b) => a - b);
}

/** Normalisation insensible accents/casse pour la recherche (« meriana » → Mériana). */
export function normalizeNpcSearch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

interface RawNpcLink {
    npcId: number;
    questId: number;
    role: NpcQuestRole;
    mapId: number | null;
}

/**
 * Construit l'annuaire complet. Les lignes malformées sont ignorées silencieusement ;
 * aucune donnée n'est inventée (carte inconnue = pas de zone, PNJ inconnu = `known: false`).
 */
export function buildNpcCatalog(datasets: NpcCatalogDatasets): NpcCatalogIndex {
    const byId = new Map<number, NpcCatalogEntry>();
    const explicitName = new Map<number, string>();

    for (const raw of datasets.npcs ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const id = toPositiveInt(row.id);
        const name = toText(row.name);
        if (!id || !name || byId.has(id)) continue;
        const gender = typeof row.gender === "number" && Number.isInteger(row.gender) ? row.gender : null;
        byId.set(id, {
            id,
            name: name.slice(0, 120),
            look: typeof row.look === "string" ? row.look : "",
            gender,
        });
    }

    // Quêtes : métadonnées + donneurs (`start_position[]`).
    const questMeta = new Map<number, { name: string; levelMin: number | null; levelMax: number | null; type: number | null }>();
    const rawLinks: RawNpcLink[] = [];
    for (const raw of datasets.quests ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const questId = toPositiveInt(row.id);
        if (!questId) continue;
        const name = toText(row.name);
        if (!name) continue;
        questMeta.set(questId, {
            name: name.slice(0, 200),
            levelMin: typeof row.level_min === "number" && Number.isFinite(row.level_min) ? Math.trunc(row.level_min) : null,
            levelMax: typeof row.level_max === "number" && Number.isFinite(row.level_max) ? Math.trunc(row.level_max) : null,
            type: typeof row.type === "number" && Number.isInteger(row.type) ? row.type : null,
        });
        const rawStart = row.start_position;
        const starts = Array.isArray(rawStart) ? rawStart : rawStart && typeof rawStart === "object" ? [rawStart] : [];
        for (const startRaw of starts) {
            const start = toRecord(startRaw);
            if (!start) continue;
            const npcId = toPositiveInt(start.npc_id ?? start.npcId);
            if (!npcId) continue;
            rawLinks.push({
                npcId,
                questId,
                role: "giver",
                mapId: toPositiveInt(start.map_id ?? start.mapId),
            });
        }
    }

    // Étapes : step_id → quest_id (seule la relation de la quête est utile ici).
    const questByStep = new Map<number, number>();
    for (const raw of datasets.quest_steps ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const stepId = toPositiveInt(row.id);
        const questId = toPositiveInt(row.quest_id ?? row.questId);
        if (stepId && questId) questByStep.set(stepId, questId);
    }

    // Objectifs PNJ : type + parameter0 = npc_id, map_id = carte de l'objectif.
    for (const raw of datasets.quest_objectives ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const typeId = typeof row.type_id === "number" ? row.type_id : Number(row.type_id);
        const role = OBJECTIVE_NPC_ROLES.get(typeId);
        if (!role) continue;
        const stepId = toPositiveInt(row.step_id ?? row.stepId);
        const questId = stepId ? questByStep.get(stepId) : null;
        if (!questId) continue;
        const params = toRecord(row.parameters);
        const npcId = toPositiveInt(params?.parameter0);
        if (!npcId) continue;
        rawLinks.push({
            npcId,
            questId,
            role,
            mapId: toPositiveInt(row.map_id ?? row.mapId),
        });
    }

    // Index géographique : map_id → sous-zone → zone.
    const mapSubarea = new Map<number, number>();
    for (const raw of datasets.maps ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const mapId = toPositiveInt(row.id);
        const subareaId = toPositiveInt(row.sub_area_id ?? row.subAreaId);
        if (mapId && subareaId) mapSubarea.set(mapId, subareaId);
    }
    const subareaInfo = new Map<number, { name: string | null; areaId: number | null; areaName: string | null }>();
    for (const raw of datasets.subareas ?? []) {
        const row = toRecord(raw);
        if (!row) continue;
        const id = toPositiveInt(row.id);
        if (!id) continue;
        subareaInfo.set(id, {
            name: toText(row.name),
            areaId: toPositiveInt(row.area_id ?? row.areaId),
            areaName: toText(row.area_name ?? row.areaName),
        });
    }

    // Marchands : réutilise le parseur unique de l'Encyclopédie.
    const shopsByNpc = new Map<number, NpcShopSummary[]>();
    for (const summary of parseNpcShopRows(datasets.npc_shops ?? [])) {
        const list = shopsByNpc.get(summary.npcId) ?? [];
        list.push(summary);
        shopsByNpc.set(summary.npcId, list);
    }

    // Agrégation quête ↔ PNJ (rôles + cartes uniques).
    interface AggLink {
        roles: Set<NpcQuestRole>;
        mapIds: Set<number>;
    }
    const linksByQuest = new Map<number, Map<number, AggLink>>();
    const mapIdsByNpc = new Map<number, Set<number>>();
    const unknownIds = new Set<number>();
    const addMapId = (npcId: number, mapId: number | null) => {
        if (!mapId) return;
        const set = mapIdsByNpc.get(npcId) ?? new Set<number>();
        set.add(mapId);
        mapIdsByNpc.set(npcId, set);
    };

    for (const link of rawLinks) {
        const byNpc = linksByQuest.get(link.questId) ?? new Map<number, AggLink>();
        const agg = byNpc.get(link.npcId) ?? { roles: new Set<NpcQuestRole>(), mapIds: new Set<number>() };
        agg.roles.add(link.role);
        if (link.mapId) agg.mapIds.add(link.mapId);
        byNpc.set(link.npcId, agg);
        linksByQuest.set(link.questId, byNpc);
        addMapId(link.npcId, link.mapId);
        if (!byId.has(link.npcId)) unknownIds.add(link.npcId);
    }
    for (const npcId of shopsByNpc.keys()) {
        for (const shop of shopsByNpc.get(npcId) ?? []) addMapId(npcId, shop.mapId);
        if (!byId.has(npcId)) unknownIds.add(npcId);
    }

    const questsByNpc = new Map<number, NpcQuestLink[]>();
    const npcsByQuest = new Map<number, QuestNpcRef[]>();
    let questLinksCount = 0;
    for (const [questId, byNpc] of linksByQuest) {
        const meta = questMeta.get(questId);
        if (!meta) continue;
        const npcRefs: QuestNpcRef[] = [];
        for (const [npcId, agg] of byNpc) {
            const entry = byId.get(npcId);
            const roles = sortRoles(agg.roles);
            const questLink: NpcQuestLink = {
                questId,
                name: meta.name,
                levelMin: meta.levelMin,
                levelMax: meta.levelMax,
                type: meta.type,
                roles,
                mapIds: sortUniqueNumbers(agg.mapIds),
            };
            const list = questsByNpc.get(npcId) ?? [];
            list.push(questLink);
            questsByNpc.set(npcId, list);
            npcRefs.push({
                npcId,
                name: entry?.name ?? null,
                roles,
                known: Boolean(entry),
            });
            questLinksCount += 1;
        }
        npcRefs.sort((a, b) => a.npcId - b.npcId);
        npcsByQuest.set(questId, npcRefs);
    }
    for (const list of questsByNpc.values()) {
        list.sort((a, b) => a.questId - b.questId);
    }

    // Zones par PNJ + index inverse sous-zone → PNJ.
    const zonesByNpc = new Map<number, NpcZoneRef[]>();
    const npcsBySubarea = new Map<number, Set<number>>();
    let zonesCount = 0;
    for (const [npcId, mapIds] of mapIdsByNpc) {
        const zones: NpcZoneRef[] = [];
        for (const mapId of sortUniqueNumbers(mapIds)) {
            const subareaId = mapSubarea.get(mapId);
            if (!subareaId) continue; // carte absente du référentiel : jamais de zone inventée
            const subarea = subareaInfo.get(subareaId);
            zones.push({
                mapId,
                subareaId,
                subareaName: subarea?.name ?? null,
                areaId: subarea?.areaId ?? null,
                areaName: subarea?.areaName ?? null,
            });
            const set = npcsBySubarea.get(subareaId) ?? new Set<number>();
            set.add(npcId);
            npcsBySubarea.set(subareaId, set);
        }
        if (zones.length > 0) {
            zonesByNpc.set(npcId, zones);
            zonesCount += zones.length;
        }
    }
    const npcsBySubareaSorted = new Map<number, number[]>();
    for (const [subareaId, ids] of npcsBySubarea) {
        npcsBySubareaSorted.set(subareaId, sortUniqueNumbers(ids));
    }

    // Libellé d'un PNJ inconnu : le nom de repli vient éventuellement de `npc_shops.npc_name`
    // seulement s'il porte un vrai nom (jamais « PNJ #id »).
    for (const shops of shopsByNpc.values()) {
        for (const shop of shops) {
            const fallbackName = shop.npcName && !/^PNJ #\d+$/.test(shop.npcName) ? shop.npcName : null;
            if (fallbackName && !byId.has(shop.npcId)) explicitName.set(shop.npcId, fallbackName);
        }
    }
    if (explicitName.size > 0) {
        for (const npcRefs of npcsByQuest.values()) {
            for (const ref of npcRefs) {
                if (!ref.name && explicitName.has(ref.npcId)) ref.name = explicitName.get(ref.npcId) ?? null;
            }
        }
    }

    let withLook = 0;
    for (const entry of byId.values()) if (entry.look.trim() !== "") withLook += 1;
    const shopsCount = Array.from(shopsByNpc.values()).reduce((sum, list) => sum + list.length, 0);

    return {
        byId,
        questsByNpc,
        npcsByQuest,
        zonesByNpc,
        npcsBySubarea: npcsBySubareaSorted,
        shopsByNpc,
        unknownNpcIds: sortUniqueNumbers(unknownIds),
        stats: {
            npcs: byId.size,
            withLook,
            withoutLook: byId.size - withLook,
            questLinks: questLinksCount,
            zones: zonesCount,
            shops: shopsCount,
            unknownRefs: unknownIds.size,
        },
    };
}

export function getNpcCatalogEntry(
    index: NpcCatalogIndex,
    id: number | string | null | undefined,
): NpcCatalogEntry | null {
    const parsed = toPositiveInt(id);
    return parsed ? (index.byId.get(parsed) ?? null) : null;
}

export function searchNpcCatalog(
    index: NpcCatalogIndex,
    query: string,
    limit = 15,
): NpcCatalogEntry[] {
    const needle = normalizeNpcSearch(query);
    if (!needle) return [];
    const max = Math.max(1, Math.min(50, Math.trunc(Number(limit) || 15)));
    const matches: { entry: NpcCatalogEntry; rank: number }[] = [];
    for (const entry of index.byId.values()) {
        const normalized = normalizeNpcSearch(entry.name);
        const position = normalized.indexOf(needle);
        if (position === -1) continue;
        matches.push({ entry, rank: position === 0 ? 0 : 1 });
    }
    matches.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.entry.name.localeCompare(b.entry.name, "fr") || a.entry.id - b.entry.id;
    });
    return matches.slice(0, max).map((match) => match.entry);
}

export function getNpcQuests(index: NpcCatalogIndex, npcId: number): NpcQuestLink[] {
    return index.questsByNpc.get(npcId) ?? [];
}

export function getQuestNpcs(index: NpcCatalogIndex, questId: number): QuestNpcRef[] {
    return index.npcsByQuest.get(questId) ?? [];
}

export function getNpcZones(index: NpcCatalogIndex, npcId: number): NpcZoneRef[] {
    return index.zonesByNpc.get(npcId) ?? [];
}

export function getNpcShops(index: NpcCatalogIndex, npcId: number): NpcShopSummary[] {
    return index.shopsByNpc.get(npcId) ?? [];
}

export function getNpcsBySubarea(index: NpcCatalogIndex, subareaId: number): number[] {
    return index.npcsBySubarea.get(subareaId) ?? [];
}

/** PNJ dont le nom est unique dans l'annuaire — `null` si absent ou homonyme (jamais deviné). */
export function findUniqueNpcByName(
    index: NpcCatalogIndex,
    name: string | null | undefined,
): NpcCatalogEntry | null {
    const target = typeof name === "string" ? name.trim() : "";
    if (!target) return null;
    let match: NpcCatalogEntry | null = null;
    for (const entry of index.byId.values()) {
        if (entry.name !== target) continue;
        if (match) return null;
        match = entry;
    }
    return match;
}

/**
 * Enrichit les tags d'activité d'une séquence Rush avec le PNJ local :
 *  - tag `npc` existant sans `npcId` → id résolu par nom unique, sinon par le donneur des
 *    `questDbIds` de la séquence (désambiguïsation contextuelle, jamais devinée) ;
 *  - aucun tag `npc` → ajouté depuis le donneur (`start_position`) de la première quête liée.
 * Les tags existants sont préservés ; aucune quête sans donneur n'ajoute de faux PNJ.
 */
export function enrichRushActivityTags(
    index: NpcCatalogIndex,
    rawTags: unknown,
    questDbIds: unknown,
): unknown[] {
    const tags: Record<string, unknown>[] = [];
    if (Array.isArray(rawTags)) {
        for (const raw of rawTags) {
            const tag = toRecord(raw);
            if (tag) tags.push({ ...tag });
        }
    }
    const questIds: number[] = [];
    if (Array.isArray(questDbIds)) {
        for (const raw of questDbIds) {
            const id = toPositiveInt(raw);
            if (id) questIds.push(id);
        }
    }
    const givers: QuestNpcRef[] = [];
    for (const questId of questIds) {
        for (const ref of index.npcsByQuest.get(questId) ?? []) {
            if (ref.known && ref.name && ref.roles.includes("giver")) givers.push(ref);
        }
    }

    const npcIndex = tags.findIndex((tag) => tag.type === "npc");
    if (npcIndex >= 0) {
        const tag = tags[npcIndex];
        const existingId = toPositiveInt(tag.npcId);
        if (existingId) {
            tag.npcId = existingId;
        } else {
            const name = toText(tag.name);
            const unique = findUniqueNpcByName(index, name);
            if (unique) {
                tag.npcId = unique.id;
            } else if (name) {
                const contextual = givers.find((ref) => ref.name === name);
                if (contextual) tag.npcId = contextual.npcId;
            }
        }
        return tags;
    }

    const giver = givers[0];
    if (giver) tags.push({ type: "npc", name: giver.name, npcId: giver.npcId });
    return tags;
}
