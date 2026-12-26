/**
 * Catalogue **bestiaire client** côté serveur — lit les `MonsterStat` synchronisés depuis le
 * snapshot client (Passe E) et expose une vue légère (ère identité/niveau/famille/sous-zones)
 * pour les listes, filtres de familles et le sitemap.
 *
 * Pourquoi : les listes publiques `/bestiaire`, `/boss` (filtre Monstres), le module Succès et
 * les recherches d'overlay lisaient `public/game-data/unity-bestiary.json` et
 * `monster-races.json`, fichiers statiques non mis à jour par la synchro des snapshots. Ici,
 * tout le bestiaire (5 205 fiches) suit le client à chaque passe E.
 *
 * Repli fail-soft : si la base est illisible (ou sous Vitest sans mock), on retombe sur les
 * fichiers statiques historiques — jamais d'écran vide. Les lignes en repli sont `documented:
 * false` (pas d'indexation automatique) et seront remplacées dès que la base répond.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { DB_READABLE } from "@/lib/dofensive-sync";
import { listUnityMonsters } from "@/lib/unity-bestiary";
import { monsterRaces, monsterSuperRaces } from "@/lib/monster-races";
import { slugifyBossName } from "@/lib/boss-slug";

export interface ClientMonsterCatalogRow {
    monsterId: number;
    name: string;
    raceId: number;
    raceName: string | null;
    superRaceId: number | null;
    superRaceName: string | null;
    level: number;
    /** Fiche documentée/indexable (sitemap) — les fiches catalogue restent en `noindex`. */
    documented: boolean;
    subareaIds: number[];
    lastSyncedAt: Date | null;
    slug: string;
}

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
let catalogCache: { rows: ClientMonsterCatalogRow[]; expiresAt: number } | null = null;

/** Vide le cache mémoire (tests / invalidation explicite). */
export function resetClientMonsterCatalogCache(): void {
    catalogCache = null;
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
        return Math.trunc(Number(value));
    }
    return null;
}

function toText(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

function toRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function buildStaticFallbackRows(): ClientMonsterCatalogRow[] {
    const races = monsterRaces();
    const superRaces = monsterSuperRaces();
    const rows: ClientMonsterCatalogRow[] = [];
    for (const monster of listUnityMonsters()) {
        if (!monster || !(monster.id > 0) || !monster.name) continue;
        const raceId = Math.max(0, Math.floor(Number(monster.raceId) || 0));
        const race = races.get(raceId);
        const superRaceId = race?.superRaceId ?? null;
        rows.push({
            monsterId: monster.id,
            name: monster.name,
            raceId,
            raceName: race?.name ?? null,
            superRaceId,
            superRaceName: superRaceId ? (superRaces.get(superRaceId) ?? null) : null,
            level: Math.max(0, Math.floor(Number(monster.grades?.[0]?.level) || 0)),
            documented: false,
            subareaIds: [],
            lastSyncedAt: null,
            slug: slugifyBossName(monster.name),
        });
    }
    return rows;
}

function mapStoredMonsterStat(row: {
    monsterId: number;
    monsterName: string;
    stats: unknown;
    lastSyncedAt: Date | null;
}): ClientMonsterCatalogRow | null {
    const stats = toRecord(row.stats);
    const id = toInt(stats.id) ?? row.monsterId;
    const name = toText(stats.name) ?? toText(row.monsterName);
    if (id === null || id <= 0 || !name) return null;
    const encyclo = toRecord(stats.encyclo);
    const names = toRecord(encyclo.names);
    const raceId = Math.max(0, toInt(stats.familyId ?? encyclo.raceId) ?? 0);
    const race = raceId > 0 ? monsterRaces().get(raceId) : undefined;
    const superRaceId = toInt(encyclo.superRaceId) ?? race?.superRaceId ?? null;
    const superRaceName =
        toText(names.superRaceName) ??
        (superRaceId !== null ? (monsterSuperRaces().get(superRaceId) ?? null) : null);
    const grades = Array.isArray(stats.grades) ? stats.grades : [];
    const levels = grades
        .map((grade) => toInt(toRecord(grade).level))
        .filter((level): level is number => level !== null && level > 0);
    const subareaIds = Array.isArray(encyclo.subareaIds)
        ? [
              ...new Set(
                  encyclo.subareaIds
                      .map((value) => toInt(value))
                      .filter((value): value is number => value !== null && value > 0),
              ),
          ].slice(0, 20)
        : [];
    return {
        monsterId: id,
        name,
        raceId,
        raceName: toText(names.raceName) ?? race?.name ?? null,
        superRaceId,
        superRaceName,
        level: levels.length > 0 ? Math.min(...levels) : 0,
        documented: stats.documented !== false,
        subareaIds,
        lastSyncedAt: row.lastSyncedAt,
        slug: slugifyBossName(name),
    };
}

/**
 * Charge le catalogue bestiaire (cache mémoire 5 min en runtime, jamais en test pour que les
 * mocks Prisma restent isolés). Repli statique si la base ne répond pas.
 */
export async function loadClientMonsterCatalog(): Promise<ClientMonsterCatalogRow[]> {
    const useCache = process.env.VITEST !== "true";
    if (useCache && catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.rows;

    let rows: ClientMonsterCatalogRow[] | null = null;
    if (DB_READABLE) {
        try {
            const stored = await db.monsterStat.findMany({
                select: { monsterId: true, monsterName: true, stats: true, lastSyncedAt: true },
                orderBy: { monsterId: "asc" },
            });
            const mapped = stored
                .map((row) => mapStoredMonsterStat(row))
                .filter((row): row is ClientMonsterCatalogRow => row !== null);
            if (mapped.length > 0) rows = mapped;
        } catch (error) {
            logger.warn("[monster-catalog] Lecture MonsterStat échouée — repli statique", {
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
    if (!rows) rows = buildStaticFallbackRows();
    if (useCache) catalogCache = { rows, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
    return rows;
}

/** Recherche par slug d'URL (`slugifyBossName`) dans le catalogue synchronisé. */
export async function findClientMonsterCatalogBySlug(slug: string): Promise<ClientMonsterCatalogRow | null> {
    const key = String(slug ?? "").trim().toLowerCase();
    if (!key) return null;
    const rows = await loadClientMonsterCatalog();
    return rows.find((row) => row.slug === key) ?? null;
}

/** Monstres d'une sous-zone (pour les écrans de zone) — même source que le reste du bestiaire. */
export async function listClientMonstersBySubarea(subAreaId: number): Promise<ClientMonsterCatalogRow[]> {
    const id = Math.floor(Number(subAreaId) || 0);
    if (id <= 0) return [];
    const rows = await loadClientMonsterCatalog();
    return rows.filter((row) => row.subareaIds.includes(id));
}
