"use server";

/**
 * Résolution **exacte** d'un donjon cliqué sur la carte du monde (interne ou publique).
 *
 * Pourquoi une action dédiée : l'ancienne modale cherchait le donjon par `name contains`
 * dans la table `Dungeon` (`searchDungeons`), ce qui ratait les donjons 3.8 absents de la
 * base, mélangeait les homonymes et affichait « Boss Inconnu ». Ici la clé est l'**id
 * worldmap** (= id DofusDB/client) : on lit le catalogue local (`dungeon-monsters.json`)
 * et le bestiaire local (`getLocalMonsterFiche`) sans aucun appel réseau, puis on résout
 * la cible DB exacte (dofusdbId, nom, nom de base ou boss) pour fabriquer les liens.
 *
 * Les variantes `Normal` / `Aventure` sont déduites des données (`parseDungeonName`) :
 * aucun id de boss ou de titan n'est codé en dur, donc les futurs boss/titans « Aventure »
 * suivent le même chemin.
 */
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getLocalMonsterFiche } from "@/lib/monster-stats-core";
import { readLocalDungeonMonstersDataset } from "@/lib/dungeon-monsters-siphon";
import { monsterRaces, monsterSuperRaces } from "@/lib/monster-races";
import {
    groupDungeonVariants,
    parseDungeonName,
    dungeonVariantKey,
    pickDungeonVariant,
    type DungeonMode,
    type WorldmapDungeonEntry,
} from "@/lib/worldmap-dungeons";
import { getWorldmapData, getWorldsData } from "@/server/game/worldmap-data";
import { assertGuildMemberAccess } from "@/server/guild-access";

const inputSchema = z.object({
    dungeonId: z.coerce.number().int().positive().max(1_000_000_000),
    guildId: z.string().trim().min(1).max(80).optional(),
    isPublic: z.boolean().optional(),
});

export interface WorldmapDungeonModeOption {
    mode: DungeonMode;
    label: string;
    level: number;
    primaryId: number;
    dungeonIds: number[];
    selected: boolean;
}

export interface WorldmapDungeonRoomMonster {
    id: number;
    name: string;
    imageUrl: string | null;
    isBoss: boolean;
    level: number | null;
    raceId: number | null;
    raceName: string | null;
    isTitan: boolean;
}

export interface WorldmapDungeonFichePayload {
    dungeonId: number;
    canonicalDungeonId: number;
    name: string;
    baseName: string;
    isAdventure: boolean;
    level: number;
    modes: WorldmapDungeonModeOption[];
    boss: {
        id: number;
        name: string;
        displayName: string;
        imageUrl: string | null;
        raceId: number | null;
        raceName: string | null;
        superRaceName: string | null;
        isBoss: boolean;
        isTitan: boolean;
        level: number | null;
    } | null;
    kind: "titan" | "dungeon";
    titan: {
        id: string;
        slug: string;
        name: string;
        zone: string | null;
        mapName: string | null;
        level: number;
        dofusdbId: number | null;
    } | null;
    dbDungeon: {
        id: string;
        slug: string;
        name: string;
        bossName: string;
        level: number;
        dofusdbId: number | null;
        isAnomalyBoss: boolean;
        isRaidBoss: boolean;
        isExpedition: boolean;
    } | null;
    location: {
        mapId: number | null;
        x: number | null;
        y: number | null;
        worldId: number;
        worldName: string | null;
        subAreaId: number | null;
        subAreaName: string | null;
        zoneLabel: string | null;
    };
    stats: any | null;
    statsSource: "siphon" | "unity" | null;
    roomMonsters: WorldmapDungeonRoomMonster[];
    internalHref: string | null;
    publicHref: string | null;
    createGroupHref: string | null;
}

type ActionResponse<T> = { success: boolean; error?: string; data?: T };

const TITAN_RACE_ID = 324;

function norm(s: unknown): string {
    return String(s ?? "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function normCompact(s: unknown): string {
    return norm(s).replace(/\s+/g, "");
}

function baseKeyOf(name: unknown): string {
    return norm(parseDungeonName(name).baseName);
}

function isExpeditionName(name: unknown): boolean {
    const n = norm(name);
    return n.includes("expedition");
}

function rawName(value: unknown): string {
    if (typeof value === "string") return value.trim();
    if (value && typeof value === "object" && typeof (value as { fr?: unknown }).fr === "string") {
        return String((value as { fr: string }).fr).trim();
    }
    return "";
}

function raceLabels(raceId: number | null | undefined): { raceName: string | null; superRaceName: string | null } {
    const id = Math.floor(Number(raceId) || 0);
    if (id <= 0) return { raceName: null, superRaceName: null };
    const race = monsterRaces().get(id);
    if (!race) return { raceName: null, superRaceName: null };
    const superRaceId = Number(race.superRaceId) || 0;
    const superRaceName = superRaceId > 0 ? (monsterSuperRaces().get(superRaceId) ?? null) : null;
    return { raceName: race.name ?? null, superRaceName };
}

export async function getWorldmapDungeonFiche(input: {
    dungeonId: number;
    guildId?: string;
    isPublic?: boolean;
}): Promise<ActionResponse<WorldmapDungeonFichePayload>> {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Donjon invalide" };
    const { dungeonId, guildId, isPublic = false } = parsed.data;

    // Les données de jeu sont publiques, mais les liens internes ne sont fabriqués que
    // pour un membre authentifié de la guilde ciblée (fail-closed). `authorizedGuildId`
    // est la seule source des liens internes : l'entrée brute ne suffit jamais.
    const requestedGuildId = guildId && guildId !== "public" && !isPublic ? guildId : null;
    let authorizedGuildId: string | null = null;
    if (requestedGuildId) {
        try {
            const access = await assertGuildMemberAccess(requestedGuildId);
            if (!access.ok) return { success: false, error: access.error };
            authorizedGuildId = requestedGuildId;
        } catch {
            return { success: false, error: "Accès refusé." };
        }
    }

    try {
        const worldmap = getWorldmapData() as any;
        const worlds = getWorldsData() as any[];
        if (!worldmap || !Array.isArray(worldmap.dungeons)) {
            return { success: false, error: "Carte du monde indisponible" };
        }

        const worldmapDungeons = worldmap.dungeons as WorldmapDungeonEntry[];
        const clicked = worldmapDungeons.find((d) => Math.floor(Number(d.id)) === dungeonId);
        if (!clicked) return { success: false, error: "Donjon introuvable sur la carte" };

        const clickedParsed = parseDungeonName(clicked.name);
        const baseKey = dungeonVariantKey(clicked.name);

        // Variantes du même donjon de base (Normal + Aventure, copies fusionnées).
        const allGroups = groupDungeonVariants(worldmapDungeons.filter((d) => {
            const key = dungeonVariantKey(d.name);
            return key === baseKey;
        }));
        const group = allGroups[0] ?? null;
        const pickedVariant = group ? pickDungeonVariant(group, { dungeonId }) : null;
        const selectedVariant = pickedVariant?.variant ?? null;
        const canonicalDungeonId = selectedVariant?.primaryId ?? clicked.id;

        const modes: WorldmapDungeonModeOption[] = group
            ? group.variants.map((variant) => ({
                mode: variant.mode,
                label: variant.mode === "adventure" ? "Aventure" : "Normal",
                level: variant.level,
                primaryId: variant.primaryId,
                dungeonIds: variant.dungeons.map((d) => Math.floor(Number(d.id))),
                selected: variant.dungeons.some((d) => Math.floor(Number(d.id)) === dungeonId),
            }))
            : [];

        // Catalogue local : entrée exacte par id (id worldmap = id DofusDB/client).
        const dataset = readLocalDungeonMonstersDataset();
        let localEntry = dataset?.dungeons.find((d) => Math.floor(Number(d.id)) === canonicalDungeonId)
            ?? dataset?.dungeons.find((d) => Math.floor(Number(d.id)) === dungeonId)
            ?? null;
        if (!localEntry) {
            const wantedName = normCompact(dungeonId === canonicalDungeonId ? clickedParsed.fullName : (selectedVariant?.name ?? clickedParsed.fullName));
            const wantedBase = baseKeyOf(clicked.name);
            localEntry = dataset?.dungeons.find((d) => normCompact(d.name) === wantedName)
                ?? dataset?.dungeons.find((d) => baseKeyOf(d.name) === wantedBase)
                ?? null;
        }

        const displayName = selectedVariant?.name || rawName(clicked.name) || localEntry?.name || "Donjon";
        const displayParsed = parseDungeonName(displayName);
        const level = selectedVariant?.level
            || Math.floor(Number(clicked.optimalPlayerLevel) || 0);

        const bossLocal = localEntry?.bosses?.[0]
            ?? (localEntry?.monsters || []).find((m) => m.isBoss)
            ?? null;
        const bossId = Math.floor(Number(bossLocal?.id) || 0);
        const bossName = String(bossLocal?.name ?? "").trim();
        const raceId = Number(bossLocal?.raceId ?? localEntry?.raceId ?? 0) || null;
        const raceName = bossLocal?.raceName || localEntry?.raceName || raceLabels(raceId).raceName;
        const labels = raceLabels(raceId);
        const superRaceName = labels.superRaceName;

        // Titan reconnu par son id monstre (dofusdbId) ou son nom — jamais par slug deviné.
        const titans = await db.titan.findMany({
            select: { id: true, slug: true, name: true, zone: true, mapName: true, level: true, dofusdbId: true },
        });
        const titanRow = titans.find((t) =>
            (bossId > 0 && Number(t.dofusdbId) === bossId)
            || (bossName !== "" && norm(t.name) === norm(bossName))
        ) ?? null;
        const isTitan = !!titanRow || raceId === TITAN_RACE_ID || norm(raceName) === "titans";

        // Résolution DB du donjon : dofusdbId exact, puis nom exact, puis même base + mode,
        // puis boss (les vieilles lignes n'ont pas toutes dofusdbId).
        const candidateDofusIds = new Set<number>();
        candidateDofusIds.add(dungeonId);
        candidateDofusIds.add(canonicalDungeonId);
        for (const variant of selectedVariant?.dungeons ?? []) {
            candidateDofusIds.add(Math.floor(Number(variant.id)));
        }
        const dbRows = await db.dungeon.findMany({
            select: {
                id: true,
                slug: true,
                name: true,
                bossName: true,
                level: true,
                dofusdbId: true,
                isAnomalyBoss: true,
                isRaidBoss: true,
                isExpedition: true,
            },
        });
        const pickNonExpedition = (rows: typeof dbRows) =>
            rows.find((d) => !d.isExpedition) ?? rows[0] ?? null;

        let dbDungeon = dbRows.find((d) => d.dofusdbId != null && candidateDofusIds.has(Number(d.dofusdbId))) ?? null;
        if (!dbDungeon) {
            const wantedBase = baseKeyOf(displayName);
            const wantedCompact = normCompact(displayName);
            dbDungeon = pickNonExpedition(dbRows.filter((d) => normCompact(d.name) === wantedCompact));
            if (!dbDungeon) {
                const baseMatches = dbRows.filter((d) => baseKeyOf(d.name) === wantedBase && !d.isExpedition);
                const sameMode = baseMatches.filter((d) => parseDungeonName(d.name).isAdventure === displayParsed.isAdventure);
                dbDungeon = pickNonExpedition(sameMode) ?? pickNonExpedition(baseMatches);
            }
            if (!dbDungeon && bossName !== "") {
                const bossMatches = dbRows.filter((d) => norm(d.bossName) === norm(bossName) && !d.isExpedition);
                const sameMode = bossMatches.filter((d) => parseDungeonName(d.name).isAdventure === displayParsed.isAdventure);
                dbDungeon = pickNonExpedition(sameMode) ?? pickNonExpedition(bossMatches);
            }
        }

        // Localisation : carte d'entrée du donjon cliqué (ou de la variante).
        // Pour les copies 221–225 d'une même variante, chaque entrée a sa propre map :
        // on privilégie la map du donjon réellement cliqué.
        const entranceCandidates: WorldmapDungeonEntry[] = [
            ...(pickedVariant?.entry ? [pickedVariant.entry] : []),
            clicked,
            ...(selectedVariant?.dungeons ?? []),
        ];
        let mapNode: any = null;
        for (const entry of entranceCandidates) {
            const entranceMapId = Math.floor(Number(entry?.mapId || entry?.entranceMapId) || 0);
            if (!entranceMapId) continue;
            const found = (worldmap.maps || []).find((m: any) => Math.floor(Number(m?.id)) === entranceMapId);
            if (found) {
                mapNode = found;
                break;
            }
        }
        const rawWorldId = mapNode ? Number(mapNode.worldMap) : 1;
        const worldId = rawWorldId === -1 || !Number.isFinite(rawWorldId) ? 1 : rawWorldId;
        const subAreaId = mapNode && Number.isFinite(Number(mapNode.subAreaId)) ? Number(mapNode.subAreaId) : null;
        const subArea = subAreaId != null
            ? (worldmap.subareas || []).find((s: any) => Math.floor(Number(s?.id)) === subAreaId)
            : null;
        const subAreaName = subArea ? rawName(subArea.name) || String(subArea.name ?? "") : null;
        const worldRow = worlds.find((w: any) => Math.floor(Number(w?.id)) === worldId);
        const worldName = rawName(worldRow?.name) || (worldId === 1 ? "Monde des Douze" : null);
        const titanZone = titanRow?.zone ? String(titanRow.zone) : null;
        const zoneLabel = titanZone || subAreaName || worldName || null;

        // Statistiques : 100 % local (MonsterStat siphonné sinon bestiaire Unity du client).
        let stats: any = null;
        let statsSource: "siphon" | "unity" | null = null;
        if (bossId > 0 || bossName) {
            const fiche = await getLocalMonsterFiche(bossId > 0 ? bossId : bossName).catch(() => null);
            if (fiche?.data) {
                stats = { ...fiche.data };
                statsSource = fiche.source;
                const baseEncyclo = stats.encyclo && typeof stats.encyclo === "object" ? stats.encyclo : {};
                const baseNames = baseEncyclo.names && typeof baseEncyclo.names === "object" ? baseEncyclo.names : {};
                stats.encyclo = {
                    ...baseEncyclo,
                    raceId: baseEncyclo.raceId ?? raceId,
                    names: {
                        ...baseNames,
                        raceName: baseNames.raceName ?? raceName ?? null,
                        superRaceName: baseNames.superRaceName ?? superRaceName ?? null,
                        zoneName: baseNames.zoneName ?? titanZone ?? subAreaName ?? null,
                    },
                };
                if (typeof stats.name !== "string" || !stats.name.trim()) stats.name = bossName;
                if (!stats.imageUrl && bossLocal?.imageUrl) stats.imageUrl = bossLocal.imageUrl;
                if (!stats.id && bossId > 0) stats.id = bossId;
            }
        }

        const bossImageUrl = String(bossLocal?.imageUrl ?? "").trim() || null;
        const bossDisplayName = String(titanRow?.name ?? bossName).trim();

        // Monstres de la salle : boss + monstres du donjon + famille (sans les doublons).
        const roomMap = new Map<number, WorldmapDungeonRoomMonster>();
        const addRoomMonster = (m: { id: number; name: string; imageUrl?: string | null; isBoss?: boolean; raceId?: number | null; raceName?: string | null; level?: number | null }, forceBoss = false) => {
            const id = Math.floor(Number(m?.id) || 0);
            if (id <= 0 || !m?.name) return;
            const existing = roomMap.get(id);
            if (existing) {
                if (forceBoss) existing.isBoss = true;
                return;
            }
            const rLabels = raceLabels(m.raceId);
            const rId = Number(m.raceId) || null;
            const rName = m.raceName || rLabels.raceName || null;
            roomMap.set(id, {
                id,
                name: String(m.name),
                imageUrl: m.imageUrl ?? null,
                isBoss: forceBoss || !!m.isBoss,
                level: m.level ?? null,
                raceId: rId,
                raceName: rName,
                isTitan: rId === TITAN_RACE_ID || norm(rName) === "titans",
            });
        };
        for (const boss of localEntry?.bosses ?? []) addRoomMonster(boss, true);
        if (bossLocal) addRoomMonster(bossLocal, true);
        for (const monster of localEntry?.monsters ?? []) addRoomMonster(monster);
        for (const monster of localEntry?.familyMonsters ?? []) {
            // Ne pas ramener un autre Titan dans la salle d'un Titan (race 324 = famille
            // partagée par plusieurs Titans, ce n'est pas une composition de salle).
            if (isTitan && (Number(monster.raceId) === TITAN_RACE_ID || norm(monster.raceName) === "titans")) {
                if (Math.floor(Number(monster.id)) !== bossId) continue;
            }
            addRoomMonster(monster);
        }
        const roomMonsters = [...roomMap.values()].sort((a, b) => Number(b.isBoss) - Number(a.isBoss) || a.name.localeCompare(b.name, "fr"));

        const safeGuildId = authorizedGuildId;
        const titanLinks = titanRow
            ? {
                publicHref: `/boss/${encodeURIComponent(titanRow.slug || titanRow.id)}`,
                internalHref: safeGuildId && !isPublic
                    ? `/dashboard/${encodeURIComponent(safeGuildId)}/encyclopedie?onglet=titans&titan=${encodeURIComponent(titanRow.slug || titanRow.id)}`
                    : null,
            }
            : { publicHref: null as string | null, internalHref: null as string | null };

        const dungeonSegment = dbDungeon ? (dbDungeon.slug || dbDungeon.id) : null;
        const dungeonLinks = dbDungeon && dungeonSegment
            ? {
                publicHref: `/boss/${encodeURIComponent(dungeonSegment)}`,
                internalHref: safeGuildId && !isPublic
                    ? `/dashboard/${encodeURIComponent(safeGuildId)}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(dungeonSegment)}`
                    : null,
            }
            : { publicHref: null as string | null, internalHref: null as string | null };
        const internalHref = isTitan ? (titanLinks.internalHref ?? dungeonLinks.internalHref) : dungeonLinks.internalHref;
        const publicHref = isTitan ? (titanLinks.publicHref ?? dungeonLinks.publicHref) : dungeonLinks.publicHref;
        const createGroupHref = safeGuildId && !isPublic && dbDungeon
            ? `/dashboard/${encodeURIComponent(safeGuildId)}/donjons-et-quetes?dungeonId=${encodeURIComponent(dbDungeon.id)}`
            : null;

        const payload: WorldmapDungeonFichePayload = {
            dungeonId,
            canonicalDungeonId,
            name: displayName,
            baseName: displayParsed.baseName,
            isAdventure: displayParsed.isAdventure,
            level: level || Math.floor(Number(dbDungeon?.level) || 0),
            modes,
            boss: bossLocal || bossName
                ? {
                    id: bossId,
                    name: bossName || String(titanRow?.name ?? ""),
                    displayName: bossDisplayName || bossName,
                    imageUrl: bossImageUrl,
                    raceId,
                    raceName: raceName ?? null,
                    superRaceName: superRaceName ?? null,
                    isBoss: true,
                    isTitan,
                    level: Number(bossLocal?.level) || null,
                }
                : null,
            kind: isTitan ? "titan" : "dungeon",
            titan: titanRow
                ? {
                    id: titanRow.id,
                    slug: titanRow.slug,
                    name: titanRow.name,
                    zone: titanRow.zone ?? null,
                    mapName: titanRow.mapName ?? null,
                    level: titanRow.level,
                    dofusdbId: titanRow.dofusdbId ?? null,
                }
                : null,
            dbDungeon: dbDungeon
                ? {
                    id: dbDungeon.id,
                    slug: dbDungeon.slug,
                    name: dbDungeon.name,
                    bossName: dbDungeon.bossName,
                    level: dbDungeon.level,
                    dofusdbId: dbDungeon.dofusdbId ?? null,
                    isAnomalyBoss: !!dbDungeon.isAnomalyBoss,
                    isRaidBoss: !!dbDungeon.isRaidBoss,
                    isExpedition: !!dbDungeon.isExpedition,
                }
                : null,
            location: {
                mapId: mapNode ? Math.floor(Number(mapNode.id)) : null,
                x: mapNode && Number.isFinite(Number(mapNode.x)) ? Number(mapNode.x) : null,
                y: mapNode && Number.isFinite(Number(mapNode.y)) ? Number(mapNode.y) : null,
                worldId,
                worldName,
                subAreaId,
                subAreaName,
                zoneLabel,
            },
            stats,
            statsSource,
            roomMonsters,
            internalHref,
            publicHref,
            createGroupHref,
        };

        return { success: true, data: payload };
    } catch (error) {
        logger.error("[getWorldmapDungeonFiche] Error:", { error: String(error) });
        return { success: false, error: "Erreur lors du chargement de la fiche" };
    }
}
