/**
 * Règles pures de la carte du monde pour les donjons :
 *  - reconnaissance du **mode Aventure** (`(Aventure)` / `(Adventure)`) sans liste en dur,
 *    pour que les prochains boss/titans « Aventure » d'Ankama suivent le même chemin ;
 *  - regroupement des variantes d'un même donjon (Normal + Aventure) et des copies
 *    client identiques (ex. les 5 entrées « Pinacle du Temple (Aventure) » 221–225) ;
 *  - regroupement des marqueurs par **coordonnées** (et non par mapId) pour éviter les
 *    marqueurs empilés quand plusieurs cartes d'entrée partagent la même position.
 *
 * Module pur (aucune I/O, aucun import serveur) : partagé par la carte, la modale et les tests.
 */

export type DungeonMode = "normal" | "adventure";

export interface WorldmapDungeonEntry {
    id: number;
    name: string | { fr?: string } | null;
    optimalPlayerLevel?: number | null;
    entranceMapId?: number | null;
    mapId?: number | null;
}

export interface ParsedDungeonName {
    fullName: string;
    baseName: string;
    isAdventure: boolean;
}

const ADVENTURE_SUFFIX = /\s*\(\s*(?:aventure|adventure)\s*\)\s*$/i;

function rawName(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (value && typeof value === "object") {
        const fr = (value as { fr?: unknown }).fr;
        if (typeof fr === "string") return fr.trim();
    }
    return "";
}

/** Sépare « Pinacle du Temple (Aventure) » en base « Pinacle du Temple » + indicateur Aventure. */
export function parseDungeonName(value: unknown): ParsedDungeonName {
    const fullName = rawName(value);
    const isAdventure = ADVENTURE_SUFFIX.test(fullName);
    const baseName = isAdventure ? fullName.replace(ADVENTURE_SUFFIX, "").trim() : fullName;
    return { fullName, baseName: baseName || fullName, isAdventure };
}

/** Clé de regroupement des variantes (casse, accents et ponctuation ignorés). */
export function dungeonVariantKey(value: unknown): string {
    return parseDungeonName(value)
        .baseName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

export function isAdventureDungeonName(value: unknown): boolean {
    return parseDungeonName(value).isAdventure;
}

export function stripAdventureSuffix(value: unknown): string {
    return parseDungeonName(value).baseName;
}

/**
 * Une « Expédition - … » n'est pas un donjon de la carte : les 60 partagent un même
 * hall intérieur (`entranceMapId` 239611914, sous-zone « Village d'Amakna » dans
 * `worldmap.json`), donc elles ne doivent jamais apparaître comme donjons d'une zone.
 */
export function isExpeditionDungeonName(value: unknown): boolean {
    const normalized = rawName(value)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    return normalized.includes("expedition");
}

export interface DungeonLocationEntry {
    id: number;
    name: string;
    level: number;
}

/**
 * Index `sous-zone → donjons` depuis `worldmap.json` : la carte d'entrée d'un donjon
 * porte sa sous-zone réelle (aucune recherche par nom), expéditions exclues.
 */
export function indexDungeonsBySubArea(
    maps: readonly { id?: number | null; subAreaId?: number | null }[],
    dungeons: readonly WorldmapDungeonEntry[],
): Map<number, DungeonLocationEntry[]> {
    const bySubAreaId = new Map<number, DungeonLocationEntry[]>();
    const subAreaByMapId = new Map<number, number>();
    for (const m of maps ?? []) {
        const mapId = Math.floor(Number(m?.id) || 0);
        const subAreaId = Math.floor(Number(m?.subAreaId) || 0);
        if (mapId > 0 && subAreaId > 0) subAreaByMapId.set(mapId, subAreaId);
    }
    for (const dungeon of dungeons ?? []) {
        const name = rawName(dungeon?.name);
        if (!name || isExpeditionDungeonName(name)) continue;
        const id = Math.floor(Number(dungeon?.id) || 0);
        if (id <= 0) continue;
        const entrance = Math.floor(Number(dungeon?.entranceMapId ?? dungeon?.mapId) || 0);
        const subAreaId = subAreaByMapId.get(entrance);
        if (!subAreaId) continue;
        const list = bySubAreaId.get(subAreaId) ?? [];
        list.push({
            id,
            name,
            level: Math.floor(Number(dungeon?.optimalPlayerLevel) || 0),
        });
        bySubAreaId.set(subAreaId, list);
    }
    return bySubAreaId;
}

export interface DungeonVariant {
    mode: DungeonMode;
    /** Toutes les entrées worldmap fusionnées pour cette variante (ids triés). */
    dungeons: WorldmapDungeonEntry[];
    /** Entrée canonique retenue pour ouvrir la fiche (plus petit id stable). */
    primaryId: number;
    level: number;
    name: string;
}

export interface DungeonVariantGroup {
    key: string;
    baseName: string;
    variants: DungeonVariant[];
}

/**
 * Regroupe les entrées worldmap par donjon de base puis par mode.
 * Les copies strictement identiques du client (même base + même mode, ex. 221–225)
 * sont fusionnées en une seule variante : une seule fiche, un seul onglet.
 */
export function groupDungeonVariants(entries: readonly WorldmapDungeonEntry[]): DungeonVariantGroup[] {
    const groups = new Map<string, {
        baseName: string;
        normal: WorldmapDungeonEntry[];
        adventure: WorldmapDungeonEntry[];
    }>();

    for (const entry of entries ?? []) {
        const id = Math.floor(Number(entry?.id) || 0);
        if (id <= 0) continue;
        const parsed = parseDungeonName(entry.name);
        if (!parsed.fullName) continue;
        const key = dungeonVariantKey(entry.name);
        if (!key) continue;
        let bucket = groups.get(key);
        if (!bucket) {
            bucket = { baseName: parsed.baseName, normal: [], adventure: [] };
            groups.set(key, bucket);
        }
        if (parsed.isAdventure) {
            if (!bucket.adventure.some((d) => Math.floor(Number(d.id)) === id)) {
                bucket.adventure.push(entry);
            }
        } else if (!bucket.normal.some((d) => Math.floor(Number(d.id)) === id)) {
            bucket.normal.push(entry);
        }
    }

    const out: DungeonVariantGroup[] = [];
    for (const [key, bucket] of groups) {
        const variants: DungeonVariant[] = [];
        const pushVariant = (mode: DungeonMode, list: WorldmapDungeonEntry[], fallbackName: string) => {
            if (list.length === 0) return;
            const sorted = [...list].sort((a, b) => Number(a.id) - Number(b.id));
            const first = sorted[0];
            const level = Math.max(
                0,
                ...sorted.map((d) => Math.floor(Number(d.optimalPlayerLevel) || 0)),
            );
            variants.push({
                mode,
                dungeons: sorted,
                primaryId: Math.floor(Number(first.id)),
                level,
                name: rawName(first.name) || fallbackName,
            });
        };
        pushVariant("normal", bucket.normal, bucket.baseName);
        pushVariant("adventure", bucket.adventure, `${bucket.baseName} (Aventure)`);
        if (variants.length > 0) out.push({ key, baseName: bucket.baseName, variants });
    }

    return out;
}

export function variantPrimaryId(variant: Pick<DungeonVariant, "dungeons">): number {
    const ids = variant.dungeons
        .map((d) => Math.floor(Number(d.id) || 0))
        .filter((id) => id > 0)
        .sort((a, b) => a - b);
    return ids[0] ?? 0;
}

/**
 * Construit les marqueurs de donjons pour un monde :
 *  - un seul marqueur par coordonnée `[x, y]` (plus de marqueurs empilés) ;
 *  - chaque marqueur porte ses groupes de variantes (Normal / Aventure fusionnés) ;
 *  - filtrage des expéditions conservé (elles ne sont pas des donjons de la carte).
 */
export interface DungeonMarker {
    /** Clé stable du marqueur (coordonnées). */
    key: string;
    /** Map représentative (pour la clé React / l'icône). */
    mapId: number;
    mapNode: any;
    groups: DungeonVariantGroup[];
    dungeons: WorldmapDungeonEntry[];
    isOcreQuest: boolean;
}

export function buildDungeonMarkers(
    dungeons: readonly WorldmapDungeonEntry[] | null | undefined,
    mapsById: Map<number, any>,
    selectedWorldId: number,
    ocreMapIds: ReadonlySet<number> = new Set(),
): DungeonMarker[] {
    const byCoord = new Map<string, {
        mapNode: any;
        entries: WorldmapDungeonEntry[];
        isOcreQuest: boolean;
    }>();

    for (const dungeon of dungeons ?? []) {
        const id = Math.floor(Number(dungeon?.id) || 0);
        if (id <= 0) continue;
        const name = rawName(dungeon.name);
        if (isExpeditionDungeonName(name)) continue;

        const entrance = Math.floor(Number(dungeon.mapId || dungeon.entranceMapId) || 0);
        if (!entrance) continue;
        const mapNode = mapsById.get(entrance);
        if (!mapNode) continue;
        const worldId = Number(mapNode.worldMap);
        const isTarget = worldId === selectedWorldId
            || (selectedWorldId === 1 && worldId === -1 && mapNode.outdoor !== true);
        if (!isTarget) continue;

        const key = `${mapNode.x},${mapNode.y}`;
        const bucket = byCoord.get(key);
        const isOcre = ocreMapIds.has(entrance);
        if (bucket) {
            bucket.entries.push(dungeon);
            bucket.isOcreQuest ||= isOcre;
            // Préfère une carte extérieure du monde ciblé comme représentante.
            const current = bucket.mapNode;
            const currentScore = (Number(current?.worldMap) === selectedWorldId ? 2 : 0) + (current?.outdoor ? 1 : 0);
            const nextScore = (worldId === selectedWorldId ? 2 : 0) + (mapNode.outdoor ? 1 : 0);
            if (nextScore > currentScore) bucket.mapNode = mapNode;
        } else {
            byCoord.set(key, { mapNode, entries: [dungeon], isOcreQuest: isOcre });
        }
    }

    const markers: DungeonMarker[] = [];
    for (const [key, bucket] of byCoord) {
        const groups = groupDungeonVariants(bucket.entries);
        if (groups.length === 0) continue;
        markers.push({
            key,
            mapId: Math.floor(Number(bucket.mapNode.id) || 0),
            mapNode: bucket.mapNode,
            groups,
            dungeons: bucket.entries,
            isOcreQuest: bucket.isOcreQuest,
        });
    }
    return markers;
}

export function findDungeonMarkerAtCoords(
    markers: readonly DungeonMarker[],
    x: number,
    y: number,
): DungeonMarker | undefined {
    const key = `${x},${y}`;
    return markers.find((m) => m.key === key);
}

/** Retrouve la variante d'un groupe qui contient l'id worldmap cliqué (ou le mode demandé). */
export function pickDungeonVariant(
    group: DungeonVariantGroup,
    options: { dungeonId?: number | null; mode?: DungeonMode | null } = {},
): { variant: DungeonVariant; entry?: WorldmapDungeonEntry } | null {
    const wantedId = Math.floor(Number(options.dungeonId) || 0);
    if (wantedId > 0) {
        for (const variant of group.variants) {
            const entry = variant.dungeons.find((d) => Math.floor(Number(d.id)) === wantedId);
            if (entry) return { variant, entry };
        }
    }
    if (options.mode) {
        const match = group.variants.find((v) => v.mode === options.mode);
        if (match) return { variant: match, entry: match.dungeons[0] };
    }
    const normal = group.variants.find((v) => v.mode === "normal");
    const fallback = normal ?? group.variants[0];
    return fallback ? { variant: fallback, entry: fallback.dungeons[0] } : null;
}
