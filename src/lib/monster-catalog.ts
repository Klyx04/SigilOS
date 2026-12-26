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
 * Fusion sûre : le référentiel statique versionné sert de **socle** (tous les ids connus) et
 * seules les lignes `MonsterStat` réellement issues du snapshot client (`stats.source ===
 * "client"`, nom/slug valides) le surchargent ou l'étendent (nouveau monstre du snapshot).
 * Une ligne legacy DofusDB ou un nom parasite (`[object Object]`) n'entre jamais dans le
 * catalogue. Ainsi une base partielle avant `--apply e` ne tronque jamais les listes.
 *
 * Repli fail-soft : si la base est illisible (ou sous Vitest sans mock), on retombe sur les
 * fichiers statiques historiques — jamais d'écran vide. Les lignes en repli sont `documented:
 * false` (pas d'indexation automatique) et ne sont jamais mises en cache mémoire : dès que la
 * base répond, le catalogue réel est relu.
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { DB_READABLE } from "@/lib/dofensive-sync";
import { listUnityMonsters } from "@/lib/unity-bestiary";
import { monsterRaces, monsterSuperRaces } from "@/lib/monster-races";
import { slugifyBossName } from "@/lib/boss-slug";
import { isMonsterStatDocumented, monsterStatScore } from "@/lib/monster-stat-choice";
import { subareaMonsterIds } from "@/lib/subarea-monsters";

/**
 * Préfixe de la clé Redis du sommaire `/bestiaire` ; le suffixe porte le nombre de fiches et
 * `max(lastSyncedAt)` pour qu'un apply Passe E invalide le cache sans purge manuelle.
 */
export const BESTIARY_HUB_CACHE_KEY = "bestiary:hub:v4";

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
    /** Origine de la ligne : base client synchronisée ou socle statique de repli. */
    origin: "database" | "static";
}

interface InternalCatalogRow extends ClientMonsterCatalogRow {
    /** Score de complétude (butins > source non-Unity), pour départager les homonymes. */
    completeness: number;
    syncedAtMs: number;
}

interface ClientMonsterCatalogState {
    rows: InternalCatalogRow[];
    bySlug: Map<string, InternalCatalogRow>;
    degraded: boolean;
}

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;
let catalogCache: { state: ClientMonsterCatalogState; expiresAt: number } | null = null;
let catalogInFlight: Promise<ClientMonsterCatalogState> | null = null;

/** Vide le cache mémoire (tests / invalidation explicite après apply Passe E). */
export function resetClientMonsterCatalogCache(): void {
    catalogCache = null;
    catalogInFlight = null;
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

/** Nom réellement publiable : jamais le `[object Object]` historique du siphon. */
function isValidMonsterName(name: string): boolean {
    return name.trim() !== "" && !/\[object\b/i.test(name);
}

function toSyncMs(value: Date | string | null | undefined): number {
    if (!value) return 0;
    const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
    return Number.isFinite(ms) ? ms : 0;
}

function buildStaticFallbackRows(): InternalCatalogRow[] {
    const races = monsterRaces();
    const superRaces = monsterSuperRaces();
    const rows: InternalCatalogRow[] = [];
    for (const monster of listUnityMonsters()) {
        if (!monster || !(monster.id > 0) || !monster.name) continue;
        if (!isValidMonsterName(monster.name)) continue;
        const slug = slugifyBossName(monster.name);
        if (!slug) continue;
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
            slug,
            origin: "static",
            completeness: 0,
            syncedAtMs: 0,
        });
    }
    return rows;
}

function mapStoredMonsterStat(row: {
    monsterId: number;
    monsterName: string;
    stats: unknown;
    lastSyncedAt: Date | null;
}): InternalCatalogRow | null {
    const stats = toRecord(row.stats);
    // Seules les fiches écrites par la Passe E client sont souveraines dans le catalogue.
    // Les lignes legacy (DofusDB/Dofensive, sans source ou `unity`) restent hors catalogue.
    if (stats.source !== "client") return null;
    const statsId = toInt(stats.id);
    if (statsId !== null && statsId !== row.monsterId) return null;
    const id = toInt(row.monsterId);
    const name = toText(stats.name) ?? toText(row.monsterName);
    if (id === null || id <= 0 || !name || !isValidMonsterName(name)) return null;
    const slug = slugifyBossName(name);
    if (!slug) return null;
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
        documented: isMonsterStatDocumented(stats),
        subareaIds,
        lastSyncedAt: row.lastSyncedAt,
        slug,
        origin: "database",
        completeness: monsterStatScore({ stats: stats as never }),
        syncedAtMs: toSyncMs(row.lastSyncedAt),
    };
}

/** Préfère la fiche documentée, puis la plus complète, la plus fraîche, le plus petit id. */
function compareCatalogRows(a: InternalCatalogRow, b: InternalCatalogRow): number {
    if (a.documented !== b.documented) return a.documented ? -1 : 1;
    if (a.completeness !== b.completeness) return b.completeness - a.completeness;
    if (a.syncedAtMs !== b.syncedAtMs) return b.syncedAtMs - a.syncedAtMs;
    return a.monsterId - b.monsterId;
}

async function loadCatalogInternal(): Promise<ClientMonsterCatalogState> {
    const useCache = process.env.VITEST !== "true";
    if (useCache && catalogCache && catalogCache.expiresAt > Date.now()) return catalogCache.state;
    // Single-flight : `/bestiaire` charge le périmètre sitemap et les lignes en parallèle ;
    // une seule lecture `MonsterStat` doit partir (idem requêtes concurrentes à froid).
    if (catalogInFlight) return catalogInFlight;

    const task = (async (): Promise<ClientMonsterCatalogState> => {
        const byId = new Map<number, InternalCatalogRow>();
        for (const row of buildStaticFallbackRows()) byId.set(row.monsterId, row);
        let degraded = !DB_READABLE;
        if (DB_READABLE) {
            try {
                const stored = await db.monsterStat.findMany({
                    select: { monsterId: true, monsterName: true, stats: true, lastSyncedAt: true },
                    orderBy: { monsterId: "asc" },
                });
                for (const row of stored) {
                    const mapped = mapStoredMonsterStat(row);
                    if (mapped) byId.set(mapped.monsterId, mapped);
                }
            } catch (error) {
                degraded = true;
                logger.warn("[monster-catalog] Lecture MonsterStat échouée — repli statique", {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        const rows = [...byId.values()].sort((a, b) => a.monsterId - b.monsterId);
        const bySlug = new Map<string, InternalCatalogRow>();
        for (const row of rows) {
            const current = bySlug.get(row.slug);
            if (!current || compareCatalogRows(row, current) < 0) bySlug.set(row.slug, row);
        }
        return { rows, bySlug, degraded };
    })();

    catalogInFlight = task;
    try {
        const state = await task;
        // Un repli statique (base illisible) n'est jamais conservé 5 min : dès que la base
        // revient, la requête suivante sert les vraies lignes (et le vrai drapeau `documented`).
        if (useCache && !state.degraded) {
            catalogCache = { state, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS };
        }
        return state;
    } finally {
        if (catalogInFlight === task) catalogInFlight = null;
    }
}

/**
 * Charge le catalogue bestiaire complet. `degraded: true` signale un repli statique (base
 * illisible ou coupée en test) : les appelants qui mettent en cache long (sommaire `/bestiaire`)
 * ne doivent pas persister ce résultat dégradé.
 */
export async function loadClientMonsterCatalogState(): Promise<{
    rows: ClientMonsterCatalogRow[];
    degraded: boolean;
}> {
    const state = await loadCatalogInternal();
    return { rows: state.rows, degraded: state.degraded };
}

/**
 * Charge le catalogue bestiaire (cache mémoire 5 min en runtime, jamais en test pour que les
 * mocks Prisma restent isolés). Repli statique si la base ne répond pas.
 */
export async function loadClientMonsterCatalog(): Promise<ClientMonsterCatalogRow[]> {
    const state = await loadCatalogInternal();
    return state.rows;
}

/** Recherche par slug d'URL (`slugifyBossName`) dans le catalogue synchronisé. */
export async function findClientMonsterCatalogBySlug(slug: string): Promise<ClientMonsterCatalogRow | null> {
    const key = String(slug ?? "").trim().toLowerCase();
    if (!key) return null;
    const state = await loadCatalogInternal();
    return state.bySlug.get(key) ?? null;
}

/**
 * Monstres d'une sous-zone (pour les écrans de zone) — même source que le reste du bestiaire.
 * Les fiches `MonsterStat` issues du snapshot client font foi pour leur appartenance ; les
 * fiches encore servies par le socle statique (base partielle avant `--apply e`) utilisent le
 * dataset `subarea-monsters.json`, sans doublon. Après apply, tout vient de la base.
 */
export async function listClientMonstersBySubarea(subAreaId: number): Promise<ClientMonsterCatalogRow[]> {
    const id = Math.floor(Number(subAreaId) || 0);
    if (id <= 0) return [];
    const state = await loadCatalogInternal();
    const byId = new Map(state.rows.map((row) => [row.monsterId, row]));
    const selected = new Map<number, ClientMonsterCatalogRow>();
    for (const row of state.rows) {
        if (row.origin === "database" && row.subareaIds.includes(id)) {
            selected.set(row.monsterId, row);
        }
    }
    for (const monsterId of subareaMonsterIds(id)) {
        if (selected.has(monsterId)) continue;
        const row = byId.get(monsterId);
        if (!row || row.origin !== "static") continue;
        selected.set(row.monsterId, row);
    }
    return [...selected.values()].sort((a, b) => a.monsterId - b.monsterId);
}
