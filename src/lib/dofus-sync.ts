/**
 * Synchronisation NON DESTRUCTIVE des données Dofus (L3).
 *
 * Règles pures, sans accès base ni disque :
 * - `DofusItem` : upsert par `slug` (les slugs absents ne sont jamais supprimés) ;
 * - chaînes : match par `(dofusId, sectionType, sectionName)`, création si absente ;
 * - entrées : match par id stable, puis par `dofusdbId + entryKind` (renommage sans doublon),
 *   puis par `(dofusdbId, entryKind, nom)` ; mise à jour sur place (le `chainId` peut changer) ;
 * - aucune suppression : les entrées absentes du JSON restent en base et sont listées ;
 * - la progression (`PlayerDofusQuestProgress`) n'est jamais touchée.
 *
 * Le plan est ensuite exécuté en transaction par `src/server/dofus-sync-service.ts`.
 */
import { ACHIEVEMENT_KIND, QUEST_KIND } from "@/lib/dofus-quest-tree";

export const DOFUS_QUEST_DATA_DIR = "prisma/seed-data/dofus-quests";
export const DOFUS_ITEMS_FILE = "dofus-items.json";
export const DOFUS_COMPILED_SUFFIX = "-compiled.json";
export const DOFUS_SYNC_MAX_OPERATIONS = 5_000;

export class DofusSyncValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "DofusSyncValidationError";
    }
}

export interface RawCompiledFile {
    fileName: string;
    raw: unknown;
    parseError?: string;
}

export interface CompiledEntry {
    raw: Record<string, unknown>;
    name: string;
    dofusdbId: number | null;
    entryKind: string;
    index: number;
}

export interface CompiledChain {
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
    entries: CompiledEntry[];
}

export interface CompiledDofus {
    slug: string;
    fileName: string;
    chains: CompiledChain[];
}

export interface CompiledDiscovery {
    compiled: CompiledDofus[];
    invalidFiles: { fileName: string; reason: string }[];
    duplicateSlugs: string[];
}

export interface DofusItemManagedData {
    name: string;
    nameShort: string;
    element: string | null;
    rarity: string;
    isPrimordial: boolean;
    isSylvestreReq: boolean;
    isMeta: boolean;
    bonusSummary: string | null;
    levelRecommended: number;
    imageUrl: string | null;
    color: string | null;
    displayOrder: number;
    description: string | null;
    successName: string | null;
    filterCategory: string;
}

export interface NormalizedDofusItem {
    slug: string;
    data: DofusItemManagedData;
}

export interface DofusEntryManagedData {
    name: string;
    zone: string | null;
    questType: string;
    stepOrder: number;
    isOptional: boolean;
    isLast: boolean;
    isDungeon: boolean;
    dofusdbId: number | null;
    notes: string | null;
    npcName: string | null;
    npcSubArea: string | null;
    requirements: unknown;
    itemsRequired: unknown;
    dungeonsRequired: unknown;
    objectives: unknown;
    coords: unknown;
    level: number | null;
    isSynergyCandidate: boolean;
    entryKind: string;
    weight: number;
    externalRef: string | null;
    parentEntryId: string | null;
}

export interface SyncExistingItem {
    id: string;
    slug: string;
    [key: string]: unknown;
}

export interface SyncExistingChain {
    id: string;
    dofusId: string;
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
    [key: string]: unknown;
}

export interface SyncExistingEntry {
    id: string;
    chainId: string;
    name: string;
    dofusdbId: number | null;
    entryKind?: string | null;
    parentEntryId?: string | null;
    stepOrder?: number | null;
    weight?: number | null;
    [key: string]: unknown;
}

export interface DofusSyncSnapshot {
    items: SyncExistingItem[];
    chains: SyncExistingChain[];
    entries: SyncExistingEntry[];
    progressByEntryId?: Record<string, number>;
}

export interface DofusItemOperation {
    action: "create" | "update" | "unchanged";
    slug: string;
    existingId?: string;
    data: DofusItemManagedData;
}

export interface DofusChainOperation {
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

export interface DofusEntryOperation {
    action: "create" | "update" | "unchanged";
    id: string;
    dofusSlug: string;
    chainKey: string;
    existingId?: string;
    moved: boolean;
    data: DofusEntryManagedData;
}

export interface DofusSyncReport {
    dryRun: boolean;
    scope: {
        dofusSlugs: string[];
        compiledFiles: number;
    };
    items: { total: number; created: number; updated: number; unchanged: number };
    chains: { created: number; updated: number; unchanged: number };
    entries: { created: number; updated: number; unchanged: number; moved: number; absent: number };
    absentEntries: { dofusSlug: string; entryId: string; name: string; chainId: string }[];
    progressRowsAffected: number;
    operations: number;
    maxOperations: number;
    unmatchedCompiledSlugs: string[];
    ghostItemsPreserved: string[];
    invalidFiles: { fileName: string; reason: string }[];
    duplicateCompiledSlugs: string[];
    perDofus: {
        slug: string;
        chains: number;
        entries: number;
        created: number;
        updated: number;
        reused: number;
        moved: number;
        absent: number;
    }[];
}

export interface DofusSyncPlan {
    report: DofusSyncReport;
    itemOps: DofusItemOperation[];
    chainOps: DofusChainOperation[];
    entryOps: DofusEntryOperation[];
}

const ITEM_MANAGED_KEYS: readonly (keyof DofusItemManagedData)[] = [
    "name",
    "nameShort",
    "element",
    "rarity",
    "isPrimordial",
    "isSylvestreReq",
    "isMeta",
    "bonusSummary",
    "levelRecommended",
    "imageUrl",
    "color",
    "displayOrder",
    "description",
    "successName",
    "filterCategory",
];

export const DOFUS_ENTRY_MANAGED_KEYS: readonly (keyof DofusEntryManagedData)[] = [
    "name",
    "zone",
    "questType",
    "stepOrder",
    "isOptional",
    "isLast",
    "isDungeon",
    "dofusdbId",
    "notes",
    "npcName",
    "npcSubArea",
    "requirements",
    "itemsRequired",
    "dungeonsRequired",
    "objectives",
    "coords",
    "level",
    "isSynergyCandidate",
    "entryKind",
    "weight",
    "externalRef",
    "parentEntryId",
];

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

function asBoolean(value: unknown, fallback = false): boolean {
    return typeof value === "boolean" ? value : fallback;
}

function normalizeEntryName(value: unknown): string | null {
    if (typeof value === "string") return value.trim() ? value : null;
    const record = asRecord(value);
    const name = record ? asString(record.name) : null;
    return name;
}

function normalizeKind(kind: unknown): string {
    return kind === ACHIEVEMENT_KIND ? ACHIEVEMENT_KIND : QUEST_KIND;
}

function slugifySegment(value: string): string {
    return (
        value
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "") || "x"
    );
}

function canonical(value: unknown): unknown {
    if (value === undefined || value === null) return null;
    if (Array.isArray(value)) return value.map(canonical);
    if (typeof value === "object") {
        const record = value as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(record).sort()) out[key] = canonical(record[key]);
        return out;
    }
    return value;
}

/** Comparaison canonique (ordre des clés ignoré, `undefined` ≡ `null`). */
export function sameManagedValue(a: unknown, b: unknown): boolean {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/** Découverte pure des fichiers `*-compiled.json` (le champ `dofus` donne le slug). */
export function discoverCompiledDofus(files: RawCompiledFile[]): CompiledDiscovery {
    const compiled: CompiledDofus[] = [];
    const invalidFiles: { fileName: string; reason: string }[] = [];
    const duplicateSlugs: string[] = [];
    const seenSlugs = new Map<string, string>();

    for (const file of [...files].sort((a, b) => a.fileName.localeCompare(b.fileName))) {
        if (!file.fileName.endsWith(DOFUS_COMPILED_SUFFIX)) continue;
        if (file.parseError) {
            invalidFiles.push({ fileName: file.fileName, reason: `JSON invalide : ${file.parseError}` });
            continue;
        }
        const root = asRecord(file.raw);
        if (!root) {
            invalidFiles.push({ fileName: file.fileName, reason: "objet JSON attendu" });
            continue;
        }
        const fallbackSlug = file.fileName.slice(0, -DOFUS_COMPILED_SUFFIX.length);
        const slug = asString(root.dofus) ?? fallbackSlug;
        if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
            invalidFiles.push({ fileName: file.fileName, reason: `slug invalide : ${slug}` });
            continue;
        }
        const previous = seenSlugs.get(slug);
        if (previous) {
            duplicateSlugs.push(slug);
            invalidFiles.push({
                fileName: file.fileName,
                reason: `slug déjà fourni par ${previous} (${slug})`,
            });
            continue;
        }
        if (!Array.isArray(root.chains)) {
            invalidFiles.push({ fileName: file.fileName, reason: "`chains` doit être un tableau" });
            continue;
        }

        const chains: CompiledChain[] = [];
        let reason: string | null = null;
        for (const [chainIndex, rawChain] of root.chains.entries()) {
            const chainRecord = asRecord(rawChain);
            if (!chainRecord) {
                reason = `chaîne ${chainIndex} invalide`;
                break;
            }
            const sectionName = asString(chainRecord.sectionName);
            if (!sectionName) {
                reason = `chaîne ${chainIndex} sans sectionName`;
                break;
            }
            const rawEntries = chainRecord.entries;
            if (rawEntries !== undefined && !Array.isArray(rawEntries)) {
                reason = `chaîne ${sectionName} : entries doit être un tableau`;
                break;
            }
            const entries: CompiledEntry[] = [];
            for (const [entryIndex, rawEntry] of (rawEntries ?? []).entries()) {
                const entryRecord = asRecord(rawEntry);
                if (!entryRecord) {
                    reason = `chaîne ${sectionName} : entrée ${entryIndex} invalide`;
                    break;
                }
                const name = normalizeEntryName(entryRecord.name);
                if (!name) {
                    reason = `chaîne ${sectionName} : entrée ${entryIndex} sans nom`;
                    break;
                }
                entries.push({
                    raw: entryRecord,
                    name,
                    dofusdbId: asNumber(entryRecord.dofusdbId),
                    entryKind: normalizeKind(entryRecord.entryKind),
                    index: entryIndex,
                });
            }
            if (reason) break;
            chains.push({
                sectionType: asString(chainRecord.sectionType) ?? "MAIN_CHAIN",
                sectionName,
                description: asString(chainRecord.description),
                chainOrder: asNumber(chainRecord.chainOrder) ?? chainIndex,
                entries,
            });
        }
        if (reason) {
            invalidFiles.push({ fileName: file.fileName, reason });
            continue;
        }
        seenSlugs.set(slug, file.fileName);
        compiled.push({ slug, fileName: file.fileName, chains });
    }

    return {
        compiled: compiled.sort((a, b) => a.slug.localeCompare(b.slug)),
        invalidFiles,
        duplicateSlugs: [...new Set(duplicateSlugs)].sort(),
    };
}

/** Normalise `dofus-items.json` (métadonnées des Dofus suivis). */
export function normalizeDofusItems(itemsJson: unknown): NormalizedDofusItem[] {
    if (!Array.isArray(itemsJson)) {
        throw new DofusSyncValidationError(`${DOFUS_ITEMS_FILE} doit contenir un tableau`);
    }
    const items: NormalizedDofusItem[] = [];
    const seen = new Set<string>();
    for (const [index, raw] of itemsJson.entries()) {
        const record = asRecord(raw);
        const slug = record ? asString(record.slug) : null;
        if (!record || !slug) {
            throw new DofusSyncValidationError(`${DOFUS_ITEMS_FILE} : entrée ${index} sans slug`);
        }
        if (seen.has(slug)) {
            throw new DofusSyncValidationError(`${DOFUS_ITEMS_FILE} : slug en double « ${slug} »`);
        }
        seen.add(slug);
        const name = asString(record.name) ?? slug;
        items.push({
            slug,
            data: {
                name,
                nameShort: asString(record.nameShort) ?? name,
                element: asString(record.element),
                rarity: asString(record.rarity) ?? "MAJEUR",
                isPrimordial: asBoolean(record.isPrimordial),
                isSylvestreReq: asBoolean(record.isSylvestreReq),
                isMeta: asBoolean(record.isMeta),
                bonusSummary: asString(record.bonusSummary),
                levelRecommended: asNumber(record.levelRecommended) ?? 1,
                imageUrl: asString(record.imageUrl),
                color: asString(record.color),
                displayOrder: asNumber(record.displayOrder) ?? 0,
                description: asString(record.description),
                successName: asString(record.successName),
                filterCategory: asString(record.filterCategory) ?? "AUTRES",
            },
        });
    }
    return items;
}

export function stableDofusEntryId(
    dofusSlug: string,
    chain: { sectionType: string; sectionName: string },
    entry: { entryKind: string; dofusdbId: number | null; name: string },
): string {
    const sectionSlug = slugifySegment(chain.sectionName);
    const suffix = entry.dofusdbId !== null ? String(entry.dofusdbId) : slugifySegment(entry.name);
    const base = `${dofusSlug}-${sectionSlug}-${suffix}`;
    return entry.entryKind === ACHIEVEMENT_KIND ? `${base}-ach` : base;
}

function buildEntryData(entry: CompiledEntry): Omit<DofusEntryManagedData, "parentEntryId"> {
    const r = entry.raw;
    const weight = asNumber(r.weight) ?? 1;
    return {
        name: entry.name,
        zone: asString(r.zone),
        questType: asString(r.questType) ?? "QUEST",
        stepOrder: asNumber(r.stepOrder) ?? entry.index,
        isOptional: asBoolean(r.isOptional),
        isLast: asBoolean(r.isLast),
        isDungeon: asBoolean(r.isDungeon),
        dofusdbId: entry.dofusdbId,
        notes: asString(r.notes),
        npcName: asString(r.npcName),
        npcSubArea: asString(r.npcSubArea),
        requirements: r.requirements ?? null,
        itemsRequired: r.itemsRequired ?? null,
        dungeonsRequired: r.dungeonsRequired ?? null,
        objectives: r.objectives ?? null,
        coords: r.coords ?? null,
        level: asNumber(r.level),
        isSynergyCandidate: asBoolean(r.isSynergyCandidate),
        entryKind: entry.entryKind,
        weight: entry.entryKind === ACHIEVEMENT_KIND ? 0 : weight,
        externalRef: asString(r.externalRef),
    };
}

interface PlannedEntry {
    chainKey: string;
    chainExistingId: string | null;
    sectionType: string;
    sectionName: string;
    entry: CompiledEntry;
    baseData: Omit<DofusEntryManagedData, "parentEntryId">;
    match: SyncExistingEntry | null;
    finalId: string;
    parentName: string | null;
}

export function planDofusSync(input: {
    compiledFiles: RawCompiledFile[];
    itemsJson: unknown;
    snapshot: DofusSyncSnapshot;
    onlyDofusSlug?: string | null;
    dryRun?: boolean;
}): DofusSyncPlan {
    const dryRun = input.dryRun !== false;
    const only = input.onlyDofusSlug?.trim() || null;
    const items = normalizeDofusItems(input.itemsJson);
    const discovery = discoverCompiledDofus(input.compiledFiles);
    const allDeclaredSlugs = new Set(items.map((item) => item.slug));
    const targetItems = only ? items.filter((item) => item.slug === only) : items;

    const report: DofusSyncReport = {
        dryRun,
        scope: { dofusSlugs: [], compiledFiles: discovery.compiled.length },
        items: { total: targetItems.length, created: 0, updated: 0, unchanged: 0 },
        chains: { created: 0, updated: 0, unchanged: 0 },
        entries: { created: 0, updated: 0, unchanged: 0, moved: 0, absent: 0 },
        absentEntries: [],
        progressRowsAffected: 0,
        operations: 0,
        maxOperations: DOFUS_SYNC_MAX_OPERATIONS,
        unmatchedCompiledSlugs: discovery.compiled
            .filter((file) => !allDeclaredSlugs.has(file.slug))
            .map((file) => file.slug)
            .sort(),
        ghostItemsPreserved: input.snapshot.items
            .filter((item) => !allDeclaredSlugs.has(item.slug))
            .map((item) => item.slug)
            .sort(),
        invalidFiles: discovery.invalidFiles,
        duplicateCompiledSlugs: discovery.duplicateSlugs,
        perDofus: [],
    };

    const itemOps: DofusItemOperation[] = [];
    const chainOps: DofusChainOperation[] = [];
    const entryOps: DofusEntryOperation[] = [];

    const existingItemBySlug = new Map(input.snapshot.items.map((item) => [item.slug, item] as const));
    for (const item of targetItems) {
        const existing = existingItemBySlug.get(item.slug);
        if (!existing) {
            itemOps.push({ action: "create", slug: item.slug, data: item.data });
            report.items.created++;
            continue;
        }
        const changed = ITEM_MANAGED_KEYS.some((key) => !sameManagedValue(item.data[key], existing[key]));
        if (changed) {
            itemOps.push({ action: "update", slug: item.slug, existingId: existing.id, data: item.data });
            report.items.updated++;
        } else {
            itemOps.push({ action: "unchanged", slug: item.slug, existingId: existing.id, data: item.data });
            report.items.unchanged++;
        }
    }

    const targetCompiled = discovery.compiled.filter(
        (file) => allDeclaredSlugs.has(file.slug) && (!only || file.slug === only),
    );

    for (const file of targetCompiled) {
        report.scope.dofusSlugs.push(file.slug);
        const existingItem = existingItemBySlug.get(file.slug) ?? null;
        const existingChainsForDofus = existingItem
            ? input.snapshot.chains
                  .filter((chain) => chain.dofusId === existingItem.id)
                  .sort((a, b) => a.chainOrder - b.chainOrder || a.id.localeCompare(b.id))
            : [];
        const existingChainByTuple = new Map<string, SyncExistingChain>();
        for (const chain of existingChainsForDofus) {
            const tuple = `${chain.sectionType}::${chain.sectionName}`;
            if (!existingChainByTuple.has(tuple)) existingChainByTuple.set(tuple, chain);
        }

        let dofusCreated = 0;
        let dofusUpdated = 0;
        let dofusMoved = 0;
        let dofusReused = 0;
        const chainKeys: { key: string; existingId: string | null; sectionType: string; sectionName: string }[] = [];
        const usedChainTuples = new Set<string>();
        const usedChainKeys = new Set<string>();

        for (const [chainIndex, chain] of file.chains.entries()) {
            const tuple = `${chain.sectionType}::${chain.sectionName}`;
            let key = `${file.slug}::${tuple}`;
            if (usedChainKeys.has(key)) key = `${key}#${chainIndex}`;
            usedChainKeys.add(key);

            const existingChain = !usedChainTuples.has(tuple) ? existingChainByTuple.get(tuple) ?? null : null;
            if (existingChain) usedChainTuples.add(tuple);

            const data = {
                sectionType: chain.sectionType,
                sectionName: chain.sectionName,
                description: chain.description,
                chainOrder: chain.chainOrder,
            };
            let action: DofusChainOperation["action"];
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
            chainOps.push({
                action,
                key,
                dofusSlug: file.slug,
                existingId: existingChain?.id,
                data,
            });
            chainKeys.push({
                key,
                existingId: existingChain?.id ?? null,
                sectionType: chain.sectionType,
                sectionName: chain.sectionName,
            });
        }

        const existingChainIds = new Set(existingChainsForDofus.map((chain) => chain.id));
        const existingEntries = input.snapshot.entries.filter((entry) => existingChainIds.has(entry.chainId));
        const entriesById = new Map(existingEntries.map((entry) => [entry.id, entry] as const));
        const byDofusDbKind = new Map<string, SyncExistingEntry[]>();
        const byNameExact = new Map<string, SyncExistingEntry[]>();
        for (const entry of existingEntries) {
            const kind = normalizeKind(entry.entryKind);
            if (entry.dofusdbId !== null && entry.dofusdbId !== undefined) {
                const key = `${entry.dofusdbId}|${kind}`;
                byDofusDbKind.set(key, [...(byDofusDbKind.get(key) ?? []), entry]);
            }
            const nameKey = `${entry.name}|${kind}|${entry.dofusdbId ?? "null"}`;
            byNameExact.set(nameKey, [...(byNameExact.get(nameKey) ?? []), entry]);
        }

        const reservedIds = new Set(existingEntries.map((entry) => entry.id));
        const usedExistingIds = new Set<string>();
        const allocateId = (base: string): string => {
            let candidate = base;
            let suffix = 2;
            while (reservedIds.has(candidate)) {
                candidate = `${base}-${suffix++}`;
            }
            reservedIds.add(candidate);
            return candidate;
        };

        const findMatch = (
            entry: CompiledEntry,
            stableBase: string,
            baseData: Omit<DofusEntryManagedData, "parentEntryId">,
            chainExistingId: string | null,
        ): SyncExistingEntry | null => {
            const explicitId = asString(entry.raw.id);
            if (explicitId) {
                const byExplicit = entriesById.get(explicitId);
                if (byExplicit && !usedExistingIds.has(byExplicit.id)) return byExplicit;
            }
            const byStable = entriesById.get(stableBase);
            if (byStable && !usedExistingIds.has(byStable.id)) return byStable;

            if (entry.dofusdbId !== null) {
                const candidates = (byDofusDbKind.get(`${entry.dofusdbId}|${entry.entryKind}`) ?? []).filter(
                    (candidate) => !usedExistingIds.has(candidate.id),
                );
                if (candidates.length > 0) {
                    const sameName = candidates.find((candidate) => candidate.name === entry.name);
                    if (sameName) return sameName;
                    if (candidates.length === 1) return candidates[0];
                    const sameChain = chainExistingId
                        ? candidates.find((candidate) => candidate.chainId === chainExistingId)
                        : undefined;
                    return sameChain ?? candidates[0];
                }
            }

            const exact = (
                byNameExact.get(`${entry.name}|${entry.entryKind}|${entry.dofusdbId ?? "null"}`) ?? []
            ).filter((candidate) => !usedExistingIds.has(candidate.id));
            if (exact.length > 0) return exact[0];

            // Entrées sans id DofusDB : renommage détecté si position + chaîne uniques.
            if (entry.dofusdbId === null && chainExistingId) {
                const samePosition = existingEntries.filter(
                    (candidate) =>
                        !usedExistingIds.has(candidate.id) &&
                        candidate.chainId === chainExistingId &&
                        normalizeKind(candidate.entryKind) === entry.entryKind &&
                        (candidate.dofusdbId ?? null) === null &&
                        (asNumber(candidate.stepOrder) ?? 0) === baseData.stepOrder,
                );
                if (samePosition.length === 1) return samePosition[0];
            }
            return null;
        };

        const planned: PlannedEntry[] = [];
        for (const [chainIndex, chain] of file.chains.entries()) {
            const chainInfo = chainKeys[chainIndex];
            for (const entry of chain.entries) {
                const baseData = buildEntryData(entry);
                const stableBase = stableDofusEntryId(file.slug, chain, entry);
                const match = findMatch(entry, stableBase, baseData, chainInfo.existingId);
                let finalId: string;
                if (match) {
                    usedExistingIds.add(match.id);
                    finalId = match.id;
                } else {
                    finalId = allocateId(stableBase);
                }
                planned.push({
                    chainKey: chainInfo.key,
                    chainExistingId: chainInfo.existingId,
                    sectionType: chainInfo.sectionType,
                    sectionName: chainInfo.sectionName,
                    entry,
                    baseData,
                    match,
                    finalId,
                    parentName: asString(entry.raw.parentName),
                });
            }
        }

        const nameToIds = new Map<string, string[]>();
        for (const item of planned) {
            const ids = nameToIds.get(item.entry.name) ?? [];
            ids.push(item.finalId);
            nameToIds.set(item.entry.name, ids);
        }

        for (const item of planned) {
            const requestedParent = item.parentName;
            const parentEntryId =
                requestedParent !== null
                    ? (nameToIds.get(requestedParent) ?? []).find((id) => id !== item.finalId) ?? null
                    : null;
            const desired: DofusEntryManagedData = { ...item.baseData, parentEntryId };

            if (!item.match) {
                entryOps.push({
                    action: "create",
                    id: item.finalId,
                    dofusSlug: file.slug,
                    chainKey: item.chainKey,
                    moved: false,
                    data: desired,
                });
                report.entries.created++;
                dofusCreated++;
                continue;
            }

            const chainChanged = item.match.chainId !== item.chainExistingId;
            const fieldChanged = DOFUS_ENTRY_MANAGED_KEYS.some(
                (key) => !sameManagedValue(desired[key], item.match?.[key]),
            );
            const changed = chainChanged || fieldChanged;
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
            dofusReused++;
            entryOps.push({
                action: changed ? "update" : "unchanged",
                id: item.finalId,
                dofusSlug: file.slug,
                chainKey: item.chainKey,
                existingId: item.finalId,
                moved: chainChanged,
                data: desired,
            });
        }

        const matchedExistingIds = new Set(
            planned.filter((item) => item.match).map((item) => item.match!.id),
        );
        let dofusAbsent = 0;
        for (const existing of existingEntries) {
            if (matchedExistingIds.has(existing.id)) continue;
            report.absentEntries.push({
                dofusSlug: file.slug,
                entryId: existing.id,
                name: existing.name,
                chainId: existing.chainId,
            });
            report.entries.absent++;
            dofusAbsent++;
        }

        report.progressRowsAffected += existingEntries.reduce(
            (total, entry) => total + (input.snapshot.progressByEntryId?.[entry.id] ?? 0),
            0,
        );
        report.perDofus.push({
            slug: file.slug,
            chains: file.chains.length,
            entries: planned.length,
            created: dofusCreated,
            updated: dofusUpdated,
            reused: dofusReused,
            moved: dofusMoved,
            absent: dofusAbsent,
        });
    }

    report.operations =
        itemOps.filter((op) => op.action !== "unchanged").length +
        chainOps.filter((op) => op.action !== "unchanged").length +
        entryOps.filter((op) => op.action !== "unchanged").length;

    return { report, itemOps, chainOps, entryOps };
}

export function formatDofusSyncReport(report: DofusSyncReport): string {
    const lines = [
        `Mode : ${report.dryRun ? "dry-run (aucune écriture)" : "apply (transaction appliquée)"}`,
        `Dofus suivis : ${report.scope.dofusSlugs.length} (${report.scope.compiledFiles} fichier(s) compilé(s))`,
        `DofusItem : ${report.items.created} créé(s) · ${report.items.updated} mis à jour · ${report.items.unchanged} inchangé(s)`,
        `Chaînes : ${report.chains.created} créée(s) · ${report.chains.updated} mise(s) à jour · ${report.chains.unchanged} inchangée(s)`,
        `Entrées : ${report.entries.created} créée(s) · ${report.entries.updated} mise(s) à jour (dont ${report.entries.moved} déplacée(s)) · ${report.entries.unchanged} inchangée(s)`,
        `Entrées absentes conservées : ${report.entries.absent}`,
        `Progressions conservées : ${report.progressRowsAffected} ligne(s) (aucune suppression)`,
        `Opérations : ${report.operations} / plafond ${report.maxOperations}`,
    ];
    if (report.unmatchedCompiledSlugs.length > 0) {
        lines.push(`Fichiers sans DofusItem (ignorés) : ${report.unmatchedCompiledSlugs.join(", ")}`);
    }
    if (report.ghostItemsPreserved.length > 0) {
        lines.push(`Dofus inconnus conservés : ${report.ghostItemsPreserved.join(", ")}`);
    }
    if (report.invalidFiles.length > 0) {
        lines.push(
            `Fichiers invalides : ${report.invalidFiles.map((file) => `${file.fileName} (${file.reason})`).join(", ")}`,
        );
    }
    if (report.duplicateCompiledSlugs.length > 0) {
        lines.push(`Slugs compilés en double : ${report.duplicateCompiledSlugs.join(", ")}`);
    }
    return lines.join("\n");
}
