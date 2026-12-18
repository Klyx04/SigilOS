/**
 * DofusDex ISO (L4) — règles PURES (aucun accès base/disque/réseau).
 *
 * Source unique : `public/game-data/dofusdex.json` (client Dofus 3.8, siphonné).
 * L'import réutilise `DofusQuestChain` / `DofusQuestEntry` :
 *   - chaînes officielles `DOFUSDEX_PREREQUISITE` et `DOFUSDEX_MAIN` ;
 *   - les anciennes chaînes restent en place (compléments, aucune suppression) ;
 *   - un succès conteneur (`ACHIEVEMENT`) pèse 0 ; ses objectifs quêtes deviennent
 *     des enfants `QUEST` (poids 1) s'ils n'appartiennent qu'à ce succès ;
 *   - une quête partagée par plusieurs succès n'existe qu'une fois et est référencée
 *     dans le JSON `objectives` de chaque succès ;
 *   - les donjons sont résolus vers `Dungeon.id` local (id DofusDB puis nom/boss) ;
 *   - la progression (`PlayerDofusQuestProgress`) n'est jamais touchée.
 */
import { ACHIEVEMENT_KIND, DOFUS_KIND, QUEST_KIND } from "@/lib/dofus-quest-tree";
import { sameManagedValue } from "@/lib/dofus-sync";

export const DOFUSDEX_DATA_PATH = "public/game-data/dofusdex.json";
export const DOFUSDEX_CHAIN_PREREQUISITE = "DOFUSDEX_PREREQUISITE";
export const DOFUSDEX_CHAIN_MAIN = "DOFUSDEX_MAIN";
export const DOFUSDEX_CHAIN_LABELS: Record<string, string> = {
    [DOFUSDEX_CHAIN_PREREQUISITE]: "Prérequis officiels (DofusDex)",
    [DOFUSDEX_CHAIN_MAIN]: "Trame officielle (DofusDex)",
};
export const DOFUSDEX_CHAIN_ORDER: Record<string, number> = {
    [DOFUSDEX_CHAIN_PREREQUISITE]: 0,
    [DOFUSDEX_CHAIN_MAIN]: 1,
};
export const DOFUSDEX_SYNC_MAX_OPERATIONS = 10_000;

export class DofusDexValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DofusDexValidationError";
    }
}

export interface DofusDexDungeonRef {
    id: number;
    name: string;
}

export interface DofusDexQuestPrereqRef {
    id: number;
    name: string;
}

export interface DofusDexQuestPrereqs {
    and: DofusDexQuestPrereqRef[];
    or: DofusDexQuestPrereqRef[][];
}

export interface DofusDexObjective {
    order: number;
    objectiveId: number | null;
    type: string;
    id: number | null;
    name: string;
    level: number | null;
    isAchievement: boolean;
    minLevel?: number | null;
    maxLevel?: number | null;
    isDungeonQuest?: boolean;
    isPartyQuest?: boolean;
    questTypeKey?: string | null;
    dungeons?: DofusDexDungeonRef[];
    questPrereqs?: DofusDexQuestPrereqs;
}

export interface DofusDexStep {
    order: number;
    type: "quest" | "achievement" | "npc" | "dungeon" | "dofus";
    id: number;
    name: string;
    level: number | null;
    hideObjectives: boolean;
    objectives: DofusDexObjective[];
    minLevel?: number | null;
    maxLevel?: number | null;
    isDungeonQuest?: boolean;
    isPartyQuest?: boolean;
    questTypeKey?: string | null;
    dungeons?: DofusDexDungeonRef[];
    questPrereqs?: DofusDexQuestPrereqs;
    iconId?: number | null;
}

export interface DofusDexProgression {
    id: number;
    name: string;
    gfxId: string | null;
    color: string | null;
    minLevel: number | null;
    maxLevel: number | null;
    order: number;
    prerequisites: DofusDexStep[];
    steps: DofusDexStep[];
}

export interface DofusDexFile {
    generatedAt: string | null;
    counts: {
        dofus: number;
        steps: number;
        prerequisites: number;
        objectives: number;
        unresolved: number;
    };
    dofus: DofusDexProgression[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asInteger(value: unknown): number | null {
    return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
    return typeof value === "boolean" ? value : fallback;
}

const STEP_TYPES = new Set(["quest", "achievement", "npc", "dungeon", "dofus"]);

function parseDungeonRefs(raw: unknown): DofusDexDungeonRef[] | undefined {
    if (!Array.isArray(raw)) return undefined;
    const refs: DofusDexDungeonRef[] = [];
    for (const item of raw) {
        const record = asRecord(item);
        if (!record) continue;
        const id = asInteger(record.id);
        const name = asString(record.name);
        if (id !== null && id > 0 && name) refs.push({ id, name });
    }
    return refs.length > 0 ? refs : undefined;
}

const MAX_QUEST_PREREQ_GROUPS = 50;
const MAX_QUEST_PREREQ_REFS = 100;

function parseQuestPrereqs(raw: unknown, selfId: number | null): DofusDexQuestPrereqs | undefined {
    const record = asRecord(raw);
    if (!record) return undefined;
    const seenAnd = new Set<number>();
    const seenOr = new Set<number>();
    let total = 0;
    const parseRefs = (input: unknown, seen: Set<number>): DofusDexQuestPrereqRef[] => {
        if (!Array.isArray(input)) return [];
        const refs: DofusDexQuestPrereqRef[] = [];
        for (const candidate of input) {
            if (refs.length >= MAX_QUEST_PREREQ_REFS || total >= MAX_QUEST_PREREQ_REFS) break;
            const item = asRecord(candidate);
            if (!item) continue;
            const id = asInteger(item.id);
            const name = asString(item.name);
            if (id === null || id <= 0 || !name) continue;
            if (selfId !== null && id === selfId) continue;
            if (seen.has(id)) continue;
            seen.add(id);
            refs.push({ id, name });
            total++;
        }
        return refs;
    };
    const and = parseRefs(record.and, seenAnd);
    const or: DofusDexQuestPrereqRef[][] = [];
    if (Array.isArray(record.or)) {
        for (const group of record.or) {
            if (or.length >= MAX_QUEST_PREREQ_GROUPS || total >= MAX_QUEST_PREREQ_REFS) break;
            const refs = parseRefs(group, seenOr);
            if (refs.length > 0) or.push(refs);
        }
    }
    if (and.length === 0 && or.length === 0) return undefined;
    return { and, or };
}

function parseObjective(raw: unknown, index: number, context: string): DofusDexObjective {
    const record = asRecord(raw);
    if (!record) throw new DofusDexValidationError(`${context} : objectif ${index} invalide`);
    const name = asString(record.name);
    const type = asString(record.type);
    if (!name || !type) {
        throw new DofusDexValidationError(`${context} : objectif ${index} sans nom ou type`);
    }
    const objectiveId = asInteger(record.id);
    const dungeons = parseDungeonRefs(record.dungeons);
    const questPrereqs = parseQuestPrereqs(record.questPrereqs, objectiveId);
    return {
        order: asNumber(record.order) ?? index,
        objectiveId: asInteger(record.objectiveId),
        type,
        id: objectiveId,
        name,
        level: asNumber(record.level),
        isAchievement: asBoolean(record.isAchievement),
        minLevel: asNumber(record.minLevel),
        maxLevel: asNumber(record.maxLevel),
        ...(record.isDungeonQuest !== undefined ? { isDungeonQuest: asBoolean(record.isDungeonQuest) } : {}),
        ...(record.isPartyQuest !== undefined ? { isPartyQuest: asBoolean(record.isPartyQuest) } : {}),
        questTypeKey: asString(record.questTypeKey),
        ...(dungeons ? { dungeons } : {}),
        ...(questPrereqs ? { questPrereqs } : {}),
    };
}

function parseStep(raw: unknown, index: number, context: string): DofusDexStep {
    const record = asRecord(raw);
    if (!record) throw new DofusDexValidationError(`${context} : étape ${index} invalide`);
    const type = asString(record.type);
    if (!type || !STEP_TYPES.has(type)) {
        throw new DofusDexValidationError(`${context} : type d'étape inconnu « ${type ?? "?"} »`);
    }
    const id = asInteger(record.id);
    const name = asString(record.name);
    if (id === null || id <= 0 || !name) {
        throw new DofusDexValidationError(`${context} : étape ${index} sans id/nom valide`);
    }
    const rawObjectives = record.objectives;
    if (rawObjectives !== undefined && !Array.isArray(rawObjectives)) {
        throw new DofusDexValidationError(`${context} : objectives doit être un tableau`);
    }
    const dungeons = parseDungeonRefs(record.dungeons);
    const questPrereqs = parseQuestPrereqs(record.questPrereqs, id);
    return {
        order: asNumber(record.order) ?? index,
        type: type as DofusDexStep["type"],
        id,
        name,
        level: asNumber(record.level),
        hideObjectives: asBoolean(record.hideObjectives),
        objectives: (rawObjectives ?? []).map((objective, objectiveIndex) =>
            parseObjective(objective, objectiveIndex, `${context} › ${name}`),
        ),
        minLevel: asNumber(record.minLevel),
        maxLevel: asNumber(record.maxLevel),
        ...(record.isDungeonQuest !== undefined ? { isDungeonQuest: asBoolean(record.isDungeonQuest) } : {}),
        ...(record.isPartyQuest !== undefined ? { isPartyQuest: asBoolean(record.isPartyQuest) } : {}),
        questTypeKey: asString(record.questTypeKey),
        ...(dungeons ? { dungeons } : {}),
        ...(questPrereqs ? { questPrereqs } : {}),
        iconId: asInteger(record.iconId),
    };
}

/** Valide le fichier client et vérifie que ses `counts` déclarés correspondent au contenu. */
export function parseDofusDexFile(raw: unknown): DofusDexFile {
    const root = asRecord(raw);
    if (!root || !Array.isArray(root.dofus)) {
        throw new DofusDexValidationError("Fichier DofusDex invalide : `dofus` doit être un tableau");
    }
    const seenIds = new Set<number>();
    const dofus: DofusDexProgression[] = [];

    for (const [index, rawDofus] of root.dofus.entries()) {
        const record = asRecord(rawDofus);
        if (!record) throw new DofusDexValidationError(`DofusDex : progression ${index} invalide`);
        const id = asInteger(record.id);
        const name = asString(record.name);
        if (id === null || id <= 0 || !name) {
            throw new DofusDexValidationError(`DofusDex : progression ${index} sans id/nom valide`);
        }
        if (seenIds.has(id)) {
            throw new DofusDexValidationError(`DofusDex : progression en double (id ${id})`);
        }
        seenIds.add(id);
        const rawSteps = record.steps;
        const rawPrerequisites = record.prerequisites;
        if (rawSteps !== undefined && !Array.isArray(rawSteps)) {
            throw new DofusDexValidationError(`DofusDex › ${name} : steps doit être un tableau`);
        }
        if (rawPrerequisites !== undefined && !Array.isArray(rawPrerequisites)) {
            throw new DofusDexValidationError(`DofusDex › ${name} : prerequisites doit être un tableau`);
        }
        dofus.push({
            id,
            name,
            gfxId: asString(record.gfxId),
            color: asString(record.color),
            minLevel: asNumber(record.minLevel),
            maxLevel: asNumber(record.maxLevel),
            order: asNumber(record.order) ?? index,
            prerequisites: (rawPrerequisites ?? []).map((step, stepIndex) =>
                parseStep(step, stepIndex, `DofusDex › ${name} › prérequis`),
            ),
            steps: (rawSteps ?? []).map((step, stepIndex) =>
                parseStep(step, stepIndex, `DofusDex › ${name}`),
            ),
        });
    }

    const computedCounts = {
        dofus: dofus.length,
        steps: dofus.reduce((total, entry) => total + entry.steps.length, 0),
        prerequisites: dofus.reduce((total, entry) => total + entry.prerequisites.length, 0),
        objectives: dofus.reduce(
            (total, entry) =>
                total +
                [...entry.prerequisites, ...entry.steps].reduce(
                    (sum, step) => sum + step.objectives.length,
                    0,
                ),
            0,
        ),
        unresolved: Array.isArray(root.unresolved) ? root.unresolved.length : 0,
    };

    if (computedCounts.unresolved > 0) {
        throw new DofusDexValidationError(
            `DofusDex incomplet : ${computedCounts.unresolved} élément(s) non résolu(s)`,
        );
    }

    const declared = asRecord(root.counts);
    if (declared) {
        for (const key of ["dofus", "steps", "prerequisites", "objectives", "unresolved"] as const) {
            const value = asInteger(declared[key]);
            if (value !== null && value !== computedCounts[key]) {
                throw new DofusDexValidationError(
                    `DofusDex : counts.${key}=${value} mais le contenu en compte ${computedCounts[key]}`,
                );
            }
        }
    }

    return {
        generatedAt: asString(root.generatedAt),
        counts: computedCounts,
        dofus,
    };
}

function normalizeKeyText(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

const CANONICAL_ALIASES: Record<string, string> = {
    "des-veilleurs": "veilleur",
    veilleurs: "veilleur",
    "de-la-source": "source",
    cauchemar: "du-cauchemar",
    argent: "argente",
    "argent-scint": "argente-scintillant",
};

/**
 * Clé canonique Dofus : `DofusItem.slug` (tirets) ←→ noms/ids du Rush/DofusDex.
 * Ex. `des_veilleurs` → `veilleur`, `dom_de_pin` → `dom-de-pin`,
 * `argente_scintillant` → `argente-scintillant`, `du_cauchemar` → `du-cauchemar`.
 */
export function canonicalDofusKey(value: string): string {
    const normalized = normalizeKeyText(value).replace(/^dofus-/, "");
    return CANONICAL_ALIASES[normalized] ?? normalized;
}

export interface DofusDexDungeonRow {
    id: string;
    slug: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl: string | null;
    dofusdbId: number | null;
}

/** Forme stockée dans `DofusQuestEntry.dungeonsRequired[]` (id local, jamais id DofusDB seul). */
export interface DofusDexResolvedDungeon {
    dungeonId: string;
    slug: string | null;
    dofusdbId: number | null;
    name: string;
    level: number;
    bossName: string;
    imageUrl: string | null;
}

/**
 * Résout un donjon vers l'entrée LOCALE `Dungeon` :
 * 1) par `dofusdbId` quand la référence en porte un ;
 * 2) par nom/boss normalisé (exact, puis inclusion unique).
 */
export function resolveDungeonReference(
    reference: { dofusdbId?: number | null; name: string },
    dungeons: DofusDexDungeonRow[],
): DofusDexResolvedDungeon | null {
    if (reference.dofusdbId !== null && reference.dofusdbId !== undefined) {
        const byId = dungeons.find((dungeon) => dungeon.dofusdbId === reference.dofusdbId);
        if (byId) return toResolvedDungeon(byId);
    }
    const query = normalizeKeyText(reference.name);
    if (!query) return null;

    const exact = dungeons.find(
        (dungeon) => normalizeKeyText(dungeon.name) === query || normalizeKeyText(dungeon.bossName) === query,
    );
    if (exact) return toResolvedDungeon(exact);

    const partial = dungeons.filter((dungeon) => {
        const name = normalizeKeyText(dungeon.name);
        const boss = normalizeKeyText(dungeon.bossName);
        return name.includes(query) || boss.includes(query) || query.includes(boss);
    });
    if (partial.length === 1) return toResolvedDungeon(partial[0]);
    return null;
}

function toResolvedDungeon(dungeon: DofusDexDungeonRow): DofusDexResolvedDungeon {
    return {
        dungeonId: dungeon.id,
        slug: dungeon.slug,
        dofusdbId: dungeon.dofusdbId,
        name: dungeon.name,
        level: dungeon.level,
        bossName: dungeon.bossName,
        imageUrl: dungeon.imageUrl,
    };
}

export interface DofusDexExistingItem {
    id: string;
    slug: string;
    name: string;
}

export interface DofusDexExistingChain {
    id: string;
    dofusId: string;
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
}

export interface DofusDexExistingEntry {
    id: string;
    chainId: string;
    name: string;
    dofusdbId: number | null;
    entryKind?: string | null;
    parentEntryId?: string | null;
    [key: string]: unknown;
}

export interface DofusDexSnapshot {
    items: DofusDexExistingItem[];
    chains: DofusDexExistingChain[];
    entries: DofusDexExistingEntry[];
    dungeons: DofusDexDungeonRow[];
    progressByEntryId?: Record<string, number>;
}

export interface DofusDexEntryData {
    name: string;
    questType: string;
    stepOrder: number;
    isOptional: boolean;
    isLast: boolean;
    isDungeon: boolean;
    dofusdbId: number;
    level: number | null;
    entryKind: string;
    weight: number;
    parentEntryId: string | null;
    requirements?: Record<string, unknown> | null;
    objectives?: unknown[] | null;
    dungeonsRequired?: unknown[] | null;
}

export interface DofusDexChainOperation {
    action: "create" | "update" | "unchanged";
    key: string;
    dofusSlug: string;
    existingId?: string;
    data: {
        sectionType: string;
        sectionName: string;
        description: string | null;
        chainOrder: number;
    };
}

export interface DofusDexEntryOperation {
    action: "create" | "update" | "unchanged";
    id: string;
    dofusSlug: string;
    chainKey: string;
    existingId?: string;
    moved: boolean;
    dexType: "quest" | "achievement" | "npc" | "dungeon" | "dofus";
    data: DofusDexEntryData;
}

export interface DofusDexPreviewObjective {
    order: number;
    objectiveId: number | null;
    type: string;
    id: number | null;
    name: string;
    level: number | null;
    entryId: string | null;
    dungeon: DofusDexResolvedDungeon | null;
}

export interface DofusDexPreviewEntry {
    id: string;
    name: string;
    dexType: "quest" | "achievement" | "npc" | "dungeon" | "dofus";
    dofusdbId: number;
    level: number | null;
    weight: number;
    entryKind: string;
    parentEntryId: string | null;
    action: "create" | "update" | "unchanged";
    moved: boolean;
    objectives?: DofusDexPreviewObjective[] | null;
    dungeonsRequired?: DofusDexResolvedDungeon[] | null;
}

export interface DofusDexPreviewChain {
    sectionType: string;
    sectionName: string;
    entries: DofusDexPreviewEntry[];
}

export interface DofusDexPreviewDofus {
    slug: string;
    dexId: number;
    name: string;
    minLevel: number | null;
    maxLevel: number | null;
    order: number;
    chains: DofusDexPreviewChain[];
    unresolvedDungeons: number;
}

export interface DofusDexSyncReport {
    dryRun: boolean;
    source: {
        generatedAt: string | null;
        counts: DofusDexFile["counts"];
    };
    matchedDofus: number;
    unmatchedProgressions: { dexId: number; name: string; order: number }[];
    chains: { created: number; updated: number; unchanged: number };
    entries: {
        created: number;
        updated: number;
        unchanged: number;
        moved: number;
        byType: { quest: number; achievement: number; npc: number; dungeon: number; dofus: number };
    };
    objectives: { quests: number; achievements: number; other: number; sharedQuests: number };
    dungeons: { resolved: number; unresolved: number };
    unresolvedDungeons: {
        dofusSlug: string;
        dofusName: string;
        stepType: "dungeon" | "objective";
        id: number | null;
        name: string;
    }[];
    progressRowsAffected: number;
    operations: number;
    maxOperations: number;
    perDofus: {
        slug: string;
        dexId: number;
        dexName: string;
        minLevel: number | null;
        maxLevel: number | null;
        chains: number;
        entries: number;
        created: number;
        updated: number;
        reused: number;
        moved: number;
        unresolvedDungeons: number;
    }[];
}

export interface DofusDexPlan {
    report: DofusDexSyncReport;
    chainOps: DofusDexChainOperation[];
    entryOps: DofusDexEntryOperation[];
    preview: DofusDexPreviewDofus[];
}

interface DesiredEntry {
    description?: string;
    dexType: "quest" | "achievement" | "npc" | "dungeon" | "dofus";
    chainType: typeof DOFUSDEX_CHAIN_PREREQUISITE | typeof DOFUSDEX_CHAIN_MAIN;
    chainKey: string;
    chainExistingId: string | null;
    dofusdbId: number;
    finalId: string;
    match: DofusDexExistingEntry | null;
    baseData: Omit<DofusDexEntryData, "requirements" | "objectives" | "dungeonsRequired">;
    requirements?: Record<string, unknown> | null;
    objectives?: DofusDexPreviewObjective[] | null;
    dungeonsRequired?: DofusDexResolvedDungeon[] | null;
    action?: "create" | "update" | "unchanged";
    moved?: boolean;
    opData?: DofusDexEntryData;
}

interface ObjectiveRecord {
    raw: DofusDexObjective;
    entryId: string | null;
    dungeon: DofusDexResolvedDungeon | null;
}

function isSelfAchievementObjective(step: DofusDexStep, objective: DofusDexObjective): boolean {
    if (objective.type !== "achievement") return false;
    if (objective.isAchievement) return true;
    return objective.id === step.id && (objective.objectiveId === null || objective.objectiveId === undefined);
}

export function planDofusDexImport(input: {
    dexRaw: unknown;
    snapshot: DofusDexSnapshot;
    dryRun?: boolean;
}): DofusDexPlan {
    const dex = parseDofusDexFile(input.dexRaw);
    const dryRun = input.dryRun !== false;
    const snapshot = input.snapshot;
    const dungeons = snapshot.dungeons;

    const report: DofusDexSyncReport = {
        dryRun,
        source: { generatedAt: dex.generatedAt, counts: dex.counts },
        matchedDofus: 0,
        unmatchedProgressions: [],
        chains: { created: 0, updated: 0, unchanged: 0 },
        entries: {
            created: 0,
            updated: 0,
            unchanged: 0,
            moved: 0,
            byType: { quest: 0, achievement: 0, npc: 0, dungeon: 0, dofus: 0 },
        },
        objectives: { quests: 0, achievements: 0, other: 0, sharedQuests: 0 },
        dungeons: { resolved: 0, unresolved: 0 },
        unresolvedDungeons: [],
        progressRowsAffected: 0,
        operations: 0,
        maxOperations: DOFUSDEX_SYNC_MAX_OPERATIONS,
        perDofus: [],
    };

    // Statistiques officielles (tous les objectifs du fichier, racines de succès incluses).
    for (const progression of dex.dofus) {
        for (const step of [...progression.prerequisites, ...progression.steps]) {
            for (const objective of step.objectives) {
                if (objective.type === "quest") report.objectives.quests++;
                else if (objective.type === "achievement") report.objectives.achievements++;
                else report.objectives.other++;
            }
        }
    }

    const itemByCanonical = new Map<string, DofusDexExistingItem>();
    for (const item of snapshot.items) {
        for (const raw of [item.slug, item.name]) {
            const key = canonicalDofusKey(raw);
            if (key && !itemByCanonical.has(key)) itemByCanonical.set(key, item);
        }
    }

    const chainOps: DofusDexChainOperation[] = [];
    const entryOps: DofusDexEntryOperation[] = [];
    const preview: DofusDexPreviewDofus[] = [];
    const progressions = [...dex.dofus].sort((a, b) => a.order - b.order || a.id - b.id);

    for (const progression of progressions) {
        const item = itemByCanonical.get(canonicalDofusKey(progression.name));
        if (!item) {
            report.unmatchedProgressions.push({
                dexId: progression.id,
                name: progression.name,
                order: progression.order,
            });
            continue;
        }
        report.matchedDofus++;
        const slug = item.slug;
        const existingChainsForDofus = snapshot.chains
            .filter((chain) => chain.dofusId === item.id)
            .sort((a, b) => a.chainOrder - b.chainOrder || a.id.localeCompare(b.id));
        const existingEntriesChainIds = new Set(existingChainsForDofus.map((chain) => chain.id));
        const existingEntries = snapshot.entries.filter((entry) => existingEntriesChainIds.has(entry.chainId));
        const entriesById = new Map(existingEntries.map((entry) => [entry.id, entry] as const));
        const byKindAndDofusDbId = new Map<string, DofusDexExistingEntry[]>();
        const officialChainIds = new Set(
            existingChainsForDofus
                .filter((chain) => chain.sectionType.startsWith("DOFUSDEX_"))
                .map((chain) => chain.id),
        );
        for (const entry of existingEntries) {
            const kind = entry.entryKind === ACHIEVEMENT_KIND
                ? ACHIEVEMENT_KIND
                : entry.entryKind === DOFUS_KIND
                    ? DOFUS_KIND
                    : QUEST_KIND;
            if (entry.dofusdbId === null || entry.dofusdbId === undefined) continue;
            const key = `${kind}|${entry.dofusdbId}`;
            byKindAndDofusDbId.set(key, [...(byKindAndDofusDbId.get(key) ?? []), entry]);
        }
        for (const candidates of byKindAndDofusDbId.values()) {
            candidates.sort((a, b) => {
                const officialA = officialChainIds.has(a.chainId) ? 0 : 1;
                const officialB = officialChainIds.has(b.chainId) ? 0 : 1;
                return officialA - officialB || a.id.localeCompare(b.id);
            });
        }

        const usedExistingIds = new Set<string>();
        const reservedIds = new Set(existingEntries.map((entry) => entry.id));
        const allocateId = (base: string): string => {
            let candidate = base;
            let suffix = 2;
            while (reservedIds.has(candidate)) candidate = `${base}-${suffix++}`;
            reservedIds.add(candidate);
            return candidate;
        };
        const findMatch = (
            stableBase: string,
            entryKind: string,
            dofusdbId: number,
        ): DofusDexExistingEntry | null => {
            const byStable = entriesById.get(stableBase);
            if (byStable && !usedExistingIds.has(byStable.id)) return byStable;
            const candidates = (byKindAndDofusDbId.get(`${entryKind}|${dofusdbId}`) ?? []).filter(
                (candidate) => !usedExistingIds.has(candidate.id),
            );
            return candidates[0] ?? null;
        };

        const chainsByType = new Map<
            string,
            { key: string; existingId: string | null }
        >();
        for (const chainType of [DOFUSDEX_CHAIN_PREREQUISITE, DOFUSDEX_CHAIN_MAIN] as const) {
            const sectionName = DOFUSDEX_CHAIN_LABELS[chainType];
            const existingChain = existingChainsForDofus.find(
                (chain) => chain.sectionType === chainType && chain.sectionName === sectionName,
            );
            const data = {
                sectionType: chainType,
                sectionName,
                description: chainType === DOFUSDEX_CHAIN_PREREQUISITE
                    ? "Prérequis officiels du DofusDex (client du jeu)"
                    : "Étapes officielles du DofusDex (client du jeu)",
                chainOrder: DOFUSDEX_CHAIN_ORDER[chainType],
            };
            let action: DofusDexChainOperation["action"];
            if (!existingChain) {
                action = "create";
                report.chains.created++;
            } else if (
                !sameManagedValue(data.description, existingChain.description) ||
                !sameManagedValue(data.chainOrder, existingChain.chainOrder)
            ) {
                action = "update";
                report.chains.updated++;
            } else {
                action = "unchanged";
                report.chains.unchanged++;
            }
            const key = `${slug}::${chainType}`;
            chainOps.push({
                action,
                key,
                dofusSlug: slug,
                existingId: existingChain?.id,
                data,
            });
            chainsByType.set(chainType, { key, existingId: existingChain?.id ?? null });
        }

        const desiredEntries: DesiredEntry[] = [];
        const desiredKeys = new Set<string>();
        const addDesired = (params: {
            dexType: DesiredEntry["dexType"];
            chainType: typeof DOFUSDEX_CHAIN_PREREQUISITE | typeof DOFUSDEX_CHAIN_MAIN;
            dofusdbId: number;
            name: string;
            level: number | null;
            questType: string;
            entryKind: string;
            weight: number;
            isOptional: boolean;
            isDungeon: boolean;
            stepOrder: number;
            parentEntryId: string | null;
            requirements?: Record<string, unknown> | null;
        }): DesiredEntry => {
            const chain = chainsByType.get(params.chainType)!;
            const stableBase = `${slug}-dex-${params.dexType}-${params.dofusdbId}`;
            // Migration douce : les étapes « autre Dofus » (type 4) étaient auparavant
            // importées par erreur comme succès/donjon ; on réutilise leur entrée existante
            // pour la corriger en place (aucune suppression, pas de doublon visible).
            const legacyDofusMatch = params.dexType === "dofus"
                ? [
                    entriesById.get(`${slug}-dex-achievement-${params.dofusdbId}`),
                    entriesById.get(`${slug}-dex-dungeon-${params.dofusdbId}`),
                ].find((candidate): candidate is DofusDexExistingEntry =>
                    !!candidate && !usedExistingIds.has(candidate.id),
                )
                : undefined;
            const match = legacyDofusMatch ?? findMatch(stableBase, params.entryKind, params.dofusdbId);
            const finalId = match ? match.id : allocateId(stableBase);
            if (match) usedExistingIds.add(match.id);
            const baseData = {
                name: params.name,
                questType: params.questType,
                stepOrder: params.stepOrder,
                isOptional: params.isOptional,
                isLast: false,
                isDungeon: params.isDungeon,
                dofusdbId: params.dofusdbId,
                level: params.level,
                entryKind: params.entryKind,
                weight: params.weight,
                parentEntryId: params.parentEntryId,
            };
            const desired: DesiredEntry = {
                dexType: params.dexType,
                chainType: params.chainType,
                chainKey: chain.key,
                chainExistingId: chain.existingId,
                dofusdbId: params.dofusdbId,
                finalId,
                match,
                baseData,
                ...(params.requirements !== undefined ? { requirements: params.requirements } : {}),
            };
            desiredEntries.push(desired);
            return desired;
        };

        const questRequirements = (
            source: Pick<
                DofusDexStep | DofusDexObjective,
                "isDungeonQuest" | "isPartyQuest" | "minLevel" | "maxLevel" | "dungeons" | "questPrereqs"
            >,
        ) => ({
            isDungeonQuest: source.isDungeonQuest === true,
            isPartyQuest: source.isPartyQuest === true,
            ...(source.minLevel !== null && source.minLevel !== undefined ? { minLevel: source.minLevel } : {}),
            ...(source.maxLevel !== null && source.maxLevel !== undefined ? { maxLevel: source.maxLevel } : {}),
            ...(source.dungeons?.length ? { dungeons: source.dungeons } : {}),
            ...(source.questPrereqs ? { questPrereqs: source.questPrereqs } : {}),
        });
        const resolveQuestDungeons = (refs: DofusDexDungeonRef[] | undefined): DofusDexResolvedDungeon[] | null => {
            if (!refs?.length) return null;
            const resolvedByLocalId = new Map<string, DofusDexResolvedDungeon>();
            for (const ref of refs) {
                const resolved = resolveDungeonReference({ dofusdbId: ref.id, name: ref.name }, dungeons);
                if (resolved) resolvedByLocalId.set(resolved.dungeonId, resolved);
            }
            return resolvedByLocalId.size > 0 ? [...resolvedByLocalId.values()] : null;
        };

        const questTopByDexId = new Map<number, DesiredEntry>();
        const questFinalIdByDexId = new Map<number, string>();
        const achievements: {
            desired: DesiredEntry;
            step: DofusDexStep;
            records: ObjectiveRecord[];
        }[] = [];
        const questRefs = new Map<
            number,
            { chainType: typeof DOFUSDEX_CHAIN_PREREQUISITE | typeof DOFUSDEX_CHAIN_MAIN; achievementId: string; record: ObjectiveRecord }[]
        >();
        let unresolvedForDofus = 0;

        const processChain = (
            chainType: typeof DOFUSDEX_CHAIN_PREREQUISITE | typeof DOFUSDEX_CHAIN_MAIN,
            steps: DofusDexStep[],
        ) => {
            let topIndex = 0;
            for (const step of steps) {
                const stepOrder = topIndex * 1000;
                topIndex++;
                if (step.type === "quest") {
                    const desired = addDesired({
                        dexType: "quest",
                        chainType,
                        dofusdbId: step.id,
                        name: step.name,
                        level: step.level,
                        questType: step.questTypeKey || "QUEST",
                        entryKind: QUEST_KIND,
                        weight: 1,
                        isOptional: false,
                        isDungeon: false,
                        stepOrder,
                        parentEntryId: null,
                        requirements: questRequirements(step),
                    });
                    const key = `${QUEST_KIND}|${step.id}`;
                    if (desiredKeys.has(key)) {
                        throw new DofusDexValidationError(
                            `DofusDex › ${progression.name} : doublon (quête ${step.id})`,
                        );
                    }
                    desiredKeys.add(key);
                    const resolvedDungeons = resolveQuestDungeons(step.dungeons);
                    if (resolvedDungeons) desired.dungeonsRequired = resolvedDungeons;
                    questTopByDexId.set(step.id, desired);
                    questFinalIdByDexId.set(step.id, desired.finalId);
                } else if (step.type === "achievement") {
                    const desired = addDesired({
                        dexType: "achievement",
                        chainType,
                        dofusdbId: step.id,
                        name: step.name,
                        level: step.level,
                        questType: "ACHIEVEMENT",
                        entryKind: ACHIEVEMENT_KIND,
                        weight: 0,
                        isOptional: false,
                        isDungeon: false,
                        stepOrder,
                        parentEntryId: null,
                        requirements: { hideObjectives: step.hideObjectives === true },
                    });
                    const key = `${ACHIEVEMENT_KIND}|${step.id}`;
                    if (desiredKeys.has(key)) {
                        throw new DofusDexValidationError(
                            `DofusDex › ${progression.name} : doublon (succès ${step.id})`,
                        );
                    }
                    desiredKeys.add(key);
                    achievements.push({ desired, step, records: [] });
                } else if (step.type === "npc") {
                    const desired = addDesired({
                        dexType: "npc",
                        chainType,
                        dofusdbId: step.id,
                        name: step.name,
                        level: step.level,
                        questType: "NPC",
                        entryKind: QUEST_KIND,
                        weight: 0,
                        isOptional: true,
                        isDungeon: false,
                        stepOrder,
                        parentEntryId: null,
                    });
                    const key = `${QUEST_KIND}|npc|${step.id}`;
                    if (desiredKeys.has(key)) {
                        throw new DofusDexValidationError(
                            `DofusDex › ${progression.name} : doublon (PNJ ${step.id})`,
                        );
                    }
                    desiredKeys.add(key);
                } else if (step.type === "dofus") {
                    const desired = addDesired({
                        dexType: "dofus",
                        chainType,
                        dofusdbId: step.id,
                        name: step.name,
                        level: step.level,
                        questType: "DOFUS",
                        entryKind: DOFUS_KIND,
                        weight: 0,
                        isOptional: true,
                        isDungeon: false,
                        stepOrder,
                        parentEntryId: null,
                        requirements: {
                            minLevel: step.minLevel ?? null,
                            maxLevel: step.maxLevel ?? null,
                        },
                    });
                    const key = `${DOFUS_KIND}|${step.id}`;
                    if (desiredKeys.has(key)) {
                        throw new DofusDexValidationError(
                            `DofusDex › ${progression.name} : doublon (Dofus ${step.id})`,
                        );
                    }
                    desiredKeys.add(key);
                    // Un ancien succès/donjon homonyme réutilisé ne doit garder aucun objectif.
                    desired.objectives = null;
                    desired.dungeonsRequired = null;
                } else if (step.type === "dungeon") {
                    const resolved = resolveDungeonReference(
                        { dofusdbId: step.id, name: step.name },
                        dungeons,
                    );
                    if (resolved) report.dungeons.resolved++;
                    else {
                        report.dungeons.unresolved++;
                        unresolvedForDofus++;
                        report.unresolvedDungeons.push({
                            dofusSlug: slug,
                            dofusName: progression.name,
                            stepType: "dungeon",
                            id: step.id,
                            name: step.name,
                        });
                    }
                    const desired = addDesired({
                        dexType: "dungeon",
                        chainType,
                        dofusdbId: step.id,
                        name: step.name,
                        level: step.level,
                        questType: "DUNGEON",
                        entryKind: QUEST_KIND,
                        weight: resolved ? 1 : 0,
                        isOptional: false,
                        isDungeon: true,
                        stepOrder,
                        parentEntryId: null,
                    });
                    desired.dungeonsRequired = resolved ? [resolved] : null;
                    const key = `${QUEST_KIND}|dungeon|${step.id}`;
                    if (desiredKeys.has(key)) {
                        throw new DofusDexValidationError(
                            `DofusDex › ${progression.name} : doublon (donjon ${step.id})`,
                        );
                    }
                    desiredKeys.add(key);
                }
            }
        };

        processChain(DOFUSDEX_CHAIN_PREREQUISITE, progression.prerequisites);
        processChain(DOFUSDEX_CHAIN_MAIN, progression.steps);

        // Objectifs des succès : quêtes (enfants ou partagées) + objectifs libres/donjons.
        for (const achievement of achievements) {
            const sortedObjectives = achievement.step.objectives
                .filter((objective) => !isSelfAchievementObjective(achievement.step, objective))
                .sort(
                    (a, b) =>
                        a.order - b.order ||
                        (a.objectiveId ?? 0) - (b.objectiveId ?? 0) ||
                        (a.id ?? 0) - (b.id ?? 0),
                );
            for (const objective of sortedObjectives) {
                const record: ObjectiveRecord = { raw: objective, entryId: null, dungeon: null };
                if (objective.type === "quest" && objective.id !== null) {
                    const refs = questRefs.get(objective.id) ?? [];
                    refs.push({
                        chainType: achievement.desired.chainType,
                        achievementId: achievement.desired.finalId,
                        record,
                    });
                    questRefs.set(objective.id, refs);
                } else if (objective.type === "objective") {
                    const resolved = resolveDungeonReference({ name: objective.name }, dungeons);
                    if (resolved) {
                        record.dungeon = resolved;
                        report.dungeons.resolved++;
                    } else {
                        report.dungeons.unresolved++;
                        unresolvedForDofus++;
                        report.unresolvedDungeons.push({
                            dofusSlug: slug,
                            dofusName: progression.name,
                            stepType: "objective",
                            id: objective.id,
                            name: objective.name,
                        });
                    }
                }
                achievement.records.push(record);
            }
            achievement.desired.objectives = achievement.step.objectives
                .filter((objective) => !isSelfAchievementObjective(achievement.step, objective))
                .length
                ? []
                : undefined;
        }

        let sharedIndex = 0;
        for (const [questId, refs] of [...questRefs.entries()].sort((a, b) => a[0] - b[0])) {
            const distinctAchievements = new Set(refs.map((ref) => ref.achievementId));
            if (distinctAchievements.size > 1) report.objectives.sharedQuests++;
            const existingTop = questTopByDexId.get(questId);
            let finalId: string;
            if (existingTop) {
                finalId = existingTop.finalId;
            } else {
                const shared = distinctAchievements.size > 1;
                const chainType = shared && refs.some((ref) => ref.chainType === DOFUSDEX_CHAIN_MAIN)
                    ? DOFUSDEX_CHAIN_MAIN
                    : refs[0].chainType;
                const name = refs[0].record.raw.name;
                const level = refs[0].record.raw.level;
                const stepOrder = shared
                    ? sharedIndex * 1000 + 500
                    : (refs[0].record.raw.order ?? 0);
                if (shared) sharedIndex++;
                const desired = addDesired({
                    dexType: "quest",
                    chainType,
                    dofusdbId: questId,
                    name,
                    level,
                    questType: refs[0].record.raw.questTypeKey || "QUEST",
                    entryKind: QUEST_KIND,
                    weight: 1,
                    isOptional: false,
                    isDungeon: false,
                    stepOrder,
                    parentEntryId: shared ? null : refs[0].achievementId,
                    requirements: questRequirements(refs[0].record.raw),
                });
                const key = `${QUEST_KIND}|${questId}`;
                if (desiredKeys.has(key)) {
                    throw new DofusDexValidationError(
                        `DofusDex › ${progression.name} : doublon (quête objectif ${questId})`,
                    );
                }
                desiredKeys.add(key);
                const resolvedDungeons = resolveQuestDungeons(refs[0].record.raw.dungeons);
                if (resolvedDungeons) desired.dungeonsRequired = resolvedDungeons;
                finalId = desired.finalId;
            }
            questFinalIdByDexId.set(questId, finalId);
            for (const ref of refs) ref.record.entryId = finalId;
        }

        // Finalise les objectifs JSON et les donjons des succès.
        for (const achievement of achievements) {
            const objectivesJson: DofusDexPreviewObjective[] = achievement.records.map((record) => ({
                order: record.raw.order,
                objectiveId: record.raw.objectiveId,
                type: record.raw.type,
                id: record.raw.id,
                name: record.raw.name,
                level: record.raw.level,
                entryId: record.entryId,
                dungeon: record.dungeon,
            }));
            achievement.desired.objectives = objectivesJson;
            const dungeonMap = new Map<string, DofusDexResolvedDungeon>();
            for (const record of achievement.records) {
                if (record.dungeon) {
                    dungeonMap.set(record.dungeon.dungeonId, record.dungeon);
                }
            }
            achievement.desired.dungeonsRequired = dungeonMap.size > 0 ? [...dungeonMap.values()] : null;
        }

        // Ops d'entrées + compteurs.
        let dofusCreated = 0;
        let dofusUpdated = 0;
        let dofusMoved = 0;
        let dofusReused = 0;
        for (const desired of desiredEntries) {
            const chainChanged = desired.match ? desired.match.chainId !== desired.chainExistingId : false;
            const data: DofusDexEntryData = { ...desired.baseData };
            if (desired.requirements !== undefined) data.requirements = desired.requirements;
            if (desired.objectives !== undefined) data.objectives = desired.objectives;
            if (desired.dungeonsRequired !== undefined) data.dungeonsRequired = desired.dungeonsRequired;

            let action: DofusDexEntryOperation["action"];
            if (!desired.match) {
                action = "create";
                report.entries.created++;
                dofusCreated++;
            } else {
                const fieldChanged = Object.keys(data).some(
                    (key) =>
                        !sameManagedValue(
                            (data as unknown as Record<string, unknown>)[key],
                            desired.match?.[key],
                        ),
                );
                const changed = chainChanged || fieldChanged;
                action = changed ? "update" : "unchanged";
                dofusReused++;
                if (changed) {
                    report.entries.updated++;
                    dofusUpdated++;
                    if (chainChanged) {
                        report.entries.moved++;
                        dofusMoved++;
                    }
                } else {
                    report.entries.unchanged++;
                }
            }
            report.entries.byType[desired.dexType]++;
            desired.action = action;
            desired.moved = chainChanged;
            desired.opData = data;
            entryOps.push({
                action,
                id: desired.finalId,
                dofusSlug: slug,
                chainKey: desired.chainKey,
                existingId: desired.match?.id,
                moved: chainChanged,
                dexType: desired.dexType,
                data,
            });
        }

        // Progression conservée : toutes les entrées existantes du Dofus restent en base.
        report.progressRowsAffected += existingEntries.reduce(
            (total, entry) => total + (snapshot.progressByEntryId?.[entry.id] ?? 0),
            0,
        );

        report.perDofus.push({
            slug,
            dexId: progression.id,
            dexName: progression.name,
            minLevel: progression.minLevel,
            maxLevel: progression.maxLevel,
            chains: 2,
            entries: desiredEntries.length,
            created: dofusCreated,
            updated: dofusUpdated,
            reused: dofusReused,
            moved: dofusMoved,
            unresolvedDungeons: unresolvedForDofus,
        });

        preview.push({
            slug,
            dexId: progression.id,
            name: progression.name,
            minLevel: progression.minLevel,
            maxLevel: progression.maxLevel,
            order: progression.order,
            unresolvedDungeons: unresolvedForDofus,
            chains: [DOFUSDEX_CHAIN_PREREQUISITE, DOFUSDEX_CHAIN_MAIN].map((chainType) => ({
                sectionType: chainType,
                sectionName: DOFUSDEX_CHAIN_LABELS[chainType],
                entries: desiredEntries
                    .filter((desired) => desired.chainType === chainType)
                    .sort(
                        (a, b) =>
                            a.baseData.stepOrder - b.baseData.stepOrder ||
                            a.finalId.localeCompare(b.finalId),
                    )
                    .map((desired) => ({
                        id: desired.finalId,
                        name: desired.baseData.name,
                        dexType: desired.dexType,
                        dofusdbId: desired.dofusdbId,
                        level: desired.baseData.level,
                        weight: desired.baseData.weight,
                        entryKind: desired.baseData.entryKind,
                        parentEntryId: desired.baseData.parentEntryId,
                        action: desired.action ?? "unchanged",
                        moved: desired.moved ?? false,
                        objectives: desired.objectives ?? null,
                        dungeonsRequired: desired.dungeonsRequired ?? null,
                    })),
            })),
        });
    }

    report.operations =
        chainOps.filter((op) => op.action !== "unchanged").length +
        entryOps.filter((op) => op.action !== "unchanged").length;

    return { report, chainOps, entryOps, preview };
}

export function formatDofusDexSyncReport(report: DofusDexSyncReport): string {
    const lines = [
        `Mode : ${report.dryRun ? "dry-run (aucune écriture)" : "apply (transaction appliquée)"}`,
        `Source : DofusDex client${report.source.generatedAt ? ` (${report.source.generatedAt})` : ""}`,
        `Progressions : ${report.matchedDofus} suivies · ${report.unmatchedProgressions.length} hors module`,
        `Chaînes : ${report.chains.created} créée(s) · ${report.chains.updated} mise(s) à jour · ${report.chains.unchanged} inchangée(s)`,
        `Entrées : ${report.entries.created} créée(s) · ${report.entries.updated} mise(s) à jour (dont ${report.entries.moved} déplacée(s)) · ${report.entries.unchanged} inchangée(s)`,
        `Objectifs : ${report.objectives.quests} quêtes · ${report.objectives.achievements} succès · ${report.objectives.other} autres (${report.objectives.sharedQuests} quête(s) partagée(s))`,
        `Donjons : ${report.dungeons.resolved} résolu(s) · ${report.dungeons.unresolved} non résolu(s)`,
        `Progressions conservées : ${report.progressRowsAffected} ligne(s) (aucune suppression)`,
        `Opérations : ${report.operations} / plafond ${report.maxOperations}`,
    ];
    if (report.unmatchedProgressions.length > 0) {
        lines.push(
            `Hors module (sans DofusItem) : ${report.unmatchedProgressions
                .map((entry) => `${entry.name} (#${entry.dexId})`)
                .join(", ")}`,
        );
    }
    if (report.unresolvedDungeons.length > 0) {
        lines.push(
            `Donjons non résolus : ${report.unresolvedDungeons
                .slice(0, 20)
                .map((entry) => `${entry.dofusSlug} › ${entry.name}${entry.id ? ` (#${entry.id})` : ""}`)
                .join(", ")}${report.unresolvedDungeons.length > 20 ? ` … +${report.unresolvedDungeons.length - 20}` : ""}`,
        );
    }
    return lines.join("\n");
}
