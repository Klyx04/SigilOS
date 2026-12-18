/**
 * Index **DofusDex → rôles de quêtes** pour les cartes « Ma progression par Dofus ».
 *
 * Pourquoi ce module : le bandeau comptait les quêtes d'un bloc (`GuideMilestone.dofusId`).
 * Or un Dofus peut être réparti sur plusieurs blocs, et un bloc peut servir plusieurs Dofus.
 * La seule source qui dit « quelles quêtes composent le Dofus » est le client
 * (`public/game-data/dofusdex.json`).
 *
 * Trois rôles, jamais additionnés dans le même pourcentage :
 *  · `core`         : quêtes des succès du Dofus (Dorigami 3, Tacheté 3, Domakuro 8) ;
 *  · `linked`       : étapes directes hors succès (Tacheté 2158) ;
 *  · `prerequisite` : quêtes à faire avant (Dorigami 8).
 *
 * ⚠️ Ce module lit le JSON du client : il est destiné au **serveur** et aux tests.
 * Le client reçoit l'index compact (ids uniquement), jamais le JSON complet.
 */

import DofusDexJson from "../../public/game-data/dofusdex.json";
import { RUSH_DOFUS_META, type RushDofusMeta } from "@/lib/rush-dofus-meta";

export type DofusCoverageRole = "core" | "linked" | "prerequisite";

export type DofusCoverageIndexEntry = {
    /** Identifiant client du Dofus (`dofusdex.json`). */
    dexId: number;
    /** Nom officiel du client (« Dofus Ébène », « Domakuro »…). */
    name: string;
    /** Identifiant du référentiel SigilOS (`ebene`, `domakuro`…), `null` hors module. */
    metaId: string | null;
    minLevel: number | null;
    maxLevel: number | null;
    order: number;
    /** Quêtes des succès du Dofus, dans l'ordre du client. */
    coreQuestIds: number[];
    /** Étapes directes hors succès (ex. Tacheté 2158). */
    linkedQuestIds: number[];
    /** Quêtes des prérequis officiels. */
    prereqQuestIds: number[];
    coreAchievementIds: number[];
    prereqAchievementIds: number[];
    /** Succès prérequis sans quête mesurable (donjons, niveaux…). */
    untrackedPrereqAchievementIds: number[];
};

export type DofusCoverageIndex = {
    /** Version du DofusDex utilisée (`generatedAt`), pour tracer un écart de trame. */
    version: string;
    entries: DofusCoverageIndexEntry[];
};

type DexObjective = {
    type?: string | null;
    id?: number | null;
    name?: string | null;
    level?: number | null;
};

type DexStep = {
    type?: string | null;
    id?: number | null;
    name?: string | null;
    level?: number | null;
    objectives?: DexObjective[] | null;
};

type DexEntry = {
    id?: number | null;
    name?: string | null;
    minLevel?: number | null;
    maxLevel?: number | null;
    order?: number | null;
    prerequisites?: DexStep[] | null;
    steps?: DexStep[] | null;
};

type DexFile = {
    generatedAt?: string;
    dofus?: DexEntry[] | null;
};

const DEX = DofusDexJson as DexFile;

const DOFUS_STOP_WORDS = new Set([
    "dofus",
    "du",
    "de",
    "des",
    "la",
    "le",
    "les",
    "l",
    "d",
]);

function normalize(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

/** Mots significatifs d'un nom : « Dofus du Cauchemar » → `["cauchemar"]`. */
function significantTokens(value: string): string[] {
    return normalize(value)
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter((token) => token.length > 0 && !DOFUS_STOP_WORDS.has(token));
}

/** Clé de rapprochement indépendante de l'ordre des mots et des accents. */
function tokenKey(value: string): string {
    return [...new Set(significantTokens(value))].sort().join("|");
}

const LEVEL_RANGES_BY_KEY = new Map<string, { minLevel: number | null; maxLevel: number | null; order: number | null }>();
for (const entry of DEX.dofus ?? []) {
    if (!entry?.name) continue;
    const key = tokenKey(entry.name);
    if (!key || LEVEL_RANGES_BY_KEY.has(key)) continue;
    LEVEL_RANGES_BY_KEY.set(key, {
        minLevel: typeof entry.minLevel === "number" ? entry.minLevel : null,
        maxLevel: typeof entry.maxLevel === "number" ? entry.maxLevel : null,
        order: typeof entry.order === "number" ? entry.order : null,
    });
}

/** Bornes de niveau du DofusDex client pour un nom de Dofus (null si hors DofusDex). */
export function dofusdexLevelRange(
    name: string | null | undefined,
): { minLevel: number | null; maxLevel: number | null } | null {
    if (!name) return null;
    const range = LEVEL_RANGES_BY_KEY.get(tokenKey(name));
    return range ? { minLevel: range.minLevel, maxLevel: range.maxLevel } : null;
}

/** Ordre d'affichage officiel du DofusDex client (null si hors DofusDex). */
export function dofusdexOrder(name: string | null | undefined): number | null {
    if (!name) return null;
    return LEVEL_RANGES_BY_KEY.get(tokenKey(name))?.order ?? null;
}

/**
 * Table `nom DofusDex → RUSH_DOFUS_META`.
 *
 * On indexe l'**identifiant** (`du_cauchemar` → `cauchemar`), pas le libellé : les libellés
 * du référentiel sont parfois abrégés (« Arg. Scintillant »). Le doublon d'alias
 * `cauchemar` est écarté en gardant le premier libellé identique.
 */
function buildMetaIndex(): Map<string, RushDofusMeta> {
    const byKey = new Map<string, RushDofusMeta>();
    const seenLabels = new Set<string>();
    for (const meta of RUSH_DOFUS_META) {
        if (seenLabels.has(meta.label)) continue;
        seenLabels.add(meta.label);
        const key = tokenKey(meta.id.replace(/_/g, " "));
        if (key && !byKey.has(key)) byKey.set(key, meta);
    }
    return byKey;
}

const META_BY_KEY = buildMetaIndex();

function uniqueNumbers(values: Iterable<number | null | undefined>): number[] {
    const seen = new Set<number>();
    const out: number[] = [];
    for (const value of values) {
        if (typeof value !== "number" || !Number.isFinite(value) || seen.has(value)) continue;
        seen.add(value);
        out.push(value);
    }
    return out;
}

/** Quêtes portées par une étape : l'étape elle-même, puis ses objectifs de type quête. */
function questIdsOfStep(step: DexStep): number[] {
    const ids: Array<number | null | undefined> = [];
    if (step.type === "quest") ids.push(step.id);
    for (const objective of step.objectives ?? []) {
        if (objective.type === "quest") ids.push(objective.id);
    }
    return uniqueNumbers(ids);
}

/**
 * Construit l'index compact. Les tableaux suivent l'ordre officiel du client ; un même
 * identifiant n'est jamais dupliqué dans un rôle.
 */
export function buildDofusCoverageIndex(dex: DexFile = DEX): DofusCoverageIndex {
    const entries: DofusCoverageIndexEntry[] = [];
    for (const entry of dex.dofus ?? []) {
        const dexId = typeof entry.id === "number" ? entry.id : 0;
        const name = (entry.name ?? "").trim();
        if (!dexId || !name) continue;

        const core: number[] = [];
        const linked: number[] = [];
        const prereq: number[] = [];
        const coreAchievements: number[] = [];
        const prereqAchievements: number[] = [];
        const untrackedPrereqAchievements: number[] = [];

        for (const step of entry.steps ?? []) {
            if (step.type === "achievement") {
                if (typeof step.id === "number") coreAchievements.push(step.id);
                core.push(...questIdsOfStep(step));
            } else if (step.type === "quest") {
                linked.push(...questIdsOfStep(step));
            }
        }

        for (const prerequisite of entry.prerequisites ?? []) {
            if (prerequisite.type === "achievement") {
                if (typeof prerequisite.id === "number") prereqAchievements.push(prerequisite.id);
                const quests = questIdsOfStep(prerequisite);
                if (quests.length === 0 && typeof prerequisite.id === "number") {
                    untrackedPrereqAchievements.push(prerequisite.id);
                }
                prereq.push(...quests);
            } else if (prerequisite.type === "quest") {
                prereq.push(...questIdsOfStep(prerequisite));
            }
        }

        const meta = META_BY_KEY.get(tokenKey(name)) ?? null;

        entries.push({
            dexId,
            name,
            metaId: meta?.id ?? null,
            minLevel: typeof entry.minLevel === "number" ? entry.minLevel : null,
            maxLevel: typeof entry.maxLevel === "number" ? entry.maxLevel : null,
            order: typeof entry.order === "number" ? entry.order : 0,
            coreQuestIds: uniqueNumbers(core),
            linkedQuestIds: uniqueNumbers(linked),
            prereqQuestIds: uniqueNumbers(prereq),
            coreAchievementIds: uniqueNumbers(coreAchievements),
            prereqAchievementIds: uniqueNumbers(prereqAchievements),
            untrackedPrereqAchievementIds: uniqueNumbers(untrackedPrereqAchievements),
        });
    }

    return {
        version: dex.generatedAt ?? "unknown",
        entries,
    };
}

/** Index prêt à l'emploi côté serveur (construit une seule fois par process). */
export const DOFUSDEX_COVERAGE_INDEX: DofusCoverageIndex = buildDofusCoverageIndex();
