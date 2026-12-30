/**
 * Fiche Dofus (L5) — préparation de la trame officielle DofusDex.
 *
 * Les chaînes `DOFUSDEX_PREREQUISITE` / `DOFUSDEX_MAIN` importées en L4 portent la
 * trame du client. On ne garde que celles-là (repli sur les chaînes historiques
 * uniquement si aucune n'existe), et on résout pour chaque quête :
 *   · le lien DofusDB (dofusdbId → URL officielle) ;
 *   · le lien DofusPourLesNoobs (champ stocké, ancienne chaîne au même dofusdbId/nom,
 *     sinon table locale issue du sitemap — aucun appel réseau à l'exécution).
 */
import NOOBS_LINKS from "@/data/dofus-noobs-links.json";
import ACHIEVEMENTS_JSON from "../../public/game-data/achievements.json";
import { QUEST_TYPE_KEYS, questTypeIconPath, type QuestTypeKey } from "@/lib/quest-type-icon";
import { DOFUS_KIND } from "@/lib/dofus-quest-tree";
import { canonicalDofusKey } from "@/lib/dofusdex";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import type { DofusPrereqRef, DofusPrereqRule } from "@/lib/dofus-prereq";

export type DofusFicheStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";

export type DofusFicheObjective = {
    key: string;
    order: number;
    type: string;
    id: number | null;
    name: string;
    level: number | null;
    isDungeonQuest: boolean;
    isPartyQuest: boolean;
};

export type DofusFicheDungeon = {
    key: string;
    id: number | null;
    name: string;
    bossName: string;
    imageUrl: string | null;
    level: number | null;
    slug: string | null;
    pageId: string | null;
};

export type DofusFicheEntry = {
    id: string;
    /** Identifiant client de la quête (`dofusdbId`), pour croiser les copies d'un même Dofus. */
    questDbId: number | null;
    name: string;
    level: number | null;
    minLevel: number | null;
    maxLevel: number | null;
    entryKind: string;
    parentEntryId: string | null;
    stepOrder: number;
    isOptional: boolean;
    isDungeon: boolean;
    isNpc: boolean;
    /** Identifiant client du PNJ (étapes `npc` du DofusDex), `null` hors PNJ. */
    npcId: number | null;
    /** Prérequis « autre Dofus » (type 4 du DofusDex client). */
    isDofusLink: boolean;
    dofusTargetId: number | null;
    dofusTargetSlug: string | null;
    isDungeonQuest: boolean;
    isPartyQuest: boolean;
    hideObjectives: boolean;
    objectives: DofusFicheObjective[];
    /** Donjons associés à la quête (référence client + résolution locale éventuelle). */
    dungeons: DofusFicheDungeon[];
    /** Prérequis entre quêtes (`startCriterion` client), résolus vers les entrées locales. */
    questPrereqs: DofusPrereqRule;
    /** Dofus d'origine quand l'entrée est un prérequis externe (autre trame). */
    originDofusSlug: string | null;
    originDofusName: string | null;
    status: DofusFicheStatus;
    iconUrl: string | null;
    dofusdbUrl: string | null;
    noobsUrl: string | null;
    /** Lien DPLN toujours exploitable (fiche directe ou recherche du site). */
    dplnUrl: string | null;
};

export type DofusFicheChain = {
    id: string;
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
    entries: DofusFicheEntry[];
};

type RawEntry = {
    id: string;
    name?: string | null;
    level?: number | null;
    entryKind?: string | null;
    parentEntryId?: string | null;
    stepOrder?: number | null;
    isOptional?: boolean | null;
    isDungeon?: boolean | null;
    status?: string | null;
    questType?: string | null;
    localImageUrl?: string | null;
    dofusdbId?: number | null;
    dofusdbUrl?: string | null;
    dofuspourlesnoobsUrl?: string | null;
    externalRef?: string | null;
    requirements?: unknown;
    objectives?: unknown;
    dungeonsRequired?: unknown;
    dofusSlug?: string | null;
    dofusName?: string | null;
};

type RawChain = {
    id: string;
    sectionType?: string | null;
    sectionName?: string | null;
    description?: string | null;
    chainOrder?: number | null;
    entries?: RawEntry[] | null;
};

const OFFICIAL_SECTION_TYPES = new Set(["DOFUSDEX_PREREQUISITE", "DOFUSDEX_MAIN"]);

/** Clé insensible aux accents/casse/ponctuation/ligatures (même règle que le générateur de liens). */
export function dofusNoobsKey(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\u0153/g, "oe")
        .replace(/\u00e6/g, "ae")
        .replace(/[^a-z0-9]/g, "");
}

const ACHIEVEMENT_ICON_BY_ID = new Map<number, number>();
for (const achievement of (ACHIEVEMENTS_JSON as { achievements?: Array<{ id?: number; iconId?: number }> }).achievements ?? []) {
    if (typeof achievement.id === "number" && typeof achievement.iconId === "number") {
        ACHIEVEMENT_ICON_BY_ID.set(achievement.id, achievement.iconId);
    }
}

const NOOBS_BY_KEY = new Map<string, string>();
for (const [name, url] of Object.entries(NOOBS_LINKS as Record<string, string>)) {
    const key = dofusNoobsKey(name);
    if (key && !NOOBS_BY_KEY.has(key)) NOOBS_BY_KEY.set(key, url);
}
const NOOBS_BY_NAME = new Map(Object.entries(NOOBS_LINKS as Record<string, string>));

function safeHttpsUrl(raw: unknown, hostSuffix: string): string | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    try {
        const url = new URL(raw.trim());
        if (url.protocol !== "https:") return null;
        const host = url.hostname.toLowerCase();
        if (host !== hostSuffix && !host.endsWith(`.${hostSuffix}`)) return null;
        return url.toString();
    } catch {
        return null;
    }
}

function toStatus(value: unknown): DofusFicheStatus {
    return value === "COMPLETED" || value === "IN_PROGRESS" ? value : "NOT_STARTED";
}

export function resolveNoobsDirectUrl(name: string | null | undefined, explicit?: unknown): string | null {
    const direct = safeHttpsUrl(explicit, "dofuspourlesnoobs.com");
    if (direct) return direct;
    const rawName = String(name ?? "").trim();
    if (!rawName) return null;
    const byName = NOOBS_BY_NAME.get(rawName);
    if (byName) return byName;
    return NOOBS_BY_KEY.get(dofusNoobsKey(rawName)) ?? null;
}

export function resolveNoobsUrl(name: string | null | undefined, explicit?: unknown): string | null {
    const direct = resolveNoobsDirectUrl(name, explicit);
    if (direct) return direct;
    const rawName = String(name ?? "").trim();
    if (!rawName) return null;
    // Repli : recherche sur le site (jamais de page inventée) — le joueur garde un lien Noobs exploitable.
    return `https://www.dofuspourlesnoobs.com/apps/search?q=${encodeURIComponent(rawName)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value !== null && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function asNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export type DofusFichePrereqTarget = {
    entryId: string;
    dofusSlug: string | null;
    dofusName: string | null;
};

export type DofusFicheBuildOptions = {
    /** Index `dofusdbId` → entrée locale (trame courante + prérequis d'autres Dofus). */
    prereqTargets?:
        | ReadonlyMap<number, DofusFichePrereqTarget>
        | Record<string, DofusFichePrereqTarget>
        | null;
};

function lookupPrereqTarget(
    targets: DofusFicheBuildOptions["prereqTargets"],
    questId: number,
): DofusFichePrereqTarget | null {
    if (!targets) return null;
    if (targets instanceof Map) return targets.get(questId) ?? null;
    return (targets as Record<string, DofusFichePrereqTarget>)[String(questId)] ?? null;
}

function parsePrereqRefsWithResolution(
    raw: unknown,
    targets: DofusFicheBuildOptions["prereqTargets"],
): DofusPrereqRef[] {
    if (!Array.isArray(raw)) return [];
    const refs: DofusPrereqRef[] = [];
    const seen = new Set<number>();
    for (const candidate of raw) {
        const record = asRecord(candidate);
        if (!record) continue;
        const questId = asNumberOrNull(record.id);
        const name = typeof record.name === "string" ? record.name.trim() : "";
        if (questId === null || questId <= 0 || !name || seen.has(questId)) continue;
        seen.add(questId);
        const target = lookupPrereqTarget(targets, questId);
        refs.push({
            questId,
            name,
            entryId: target?.entryId ?? null,
            noobsUrl: resolveNoobsUrl(name),
            dofusSlug: target?.dofusSlug ?? null,
            dofusName: target?.dofusName ?? null,
        });
    }
    return refs;
}

function parseQuestPrereqs(
    requirements: Record<string, unknown> | null,
    targets: DofusFicheBuildOptions["prereqTargets"],
): DofusPrereqRule {
    const raw = asRecord(requirements?.questPrereqs);
    if (!raw) return { and: [], or: [] };
    const and = parsePrereqRefsWithResolution(raw.and, targets);
    const or: DofusPrereqRef[][] = [];
    if (Array.isArray(raw.or)) {
        for (const group of raw.or) {
            const refs = parsePrereqRefsWithResolution(group, targets);
            if (refs.length > 0) or.push(refs);
        }
    }
    return { and, or };
}

function parseObjectives(raw: unknown, entry: RawEntry, entryKind: string): DofusFicheObjective[] {
    if (!Array.isArray(raw)) return [];
    const objectives: DofusFicheObjective[] = [];
    raw.forEach((candidate, index) => {
        const record = asRecord(candidate);
        if (!record) return;
        const type = typeof record.type === "string" ? record.type : "";
        const name = typeof record.name === "string" ? record.name.trim() : "";
        if (!type || !name || type === "quest") return;
        const id = asNumberOrNull(record.id);
        // L'objectif « soi-même » du succès ne doit pas être répété sous le bloc.
        if (record.isAchievement === true && type === "achievement") return;
        if (type === "achievement" && entryKind === "ACHIEVEMENT" && id !== null && id === entry.dofusdbId) return;
        objectives.push({
            key: `${typeof record.objectiveId === "number" ? record.objectiveId : index}-${type}-${id ?? name}`,
            order: asNumberOrNull(record.order) ?? index,
            type,
            id,
            name,
            level: asNumberOrNull(record.level),
            isDungeonQuest: record.isDungeonQuest === true,
            isPartyQuest: record.isPartyQuest === true,
        });
    });
    return objectives.sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));
}

function normalizeDungeonName(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function parseDungeons(
    requirements: Record<string, unknown> | null,
    rawDungeonsRequired: unknown,
): DofusFicheDungeon[] {
    type Resolved = {
        dungeonId: string;
        slug: string | null;
        dofusdbId: number | null;
        name: string;
        bossName: string;
        imageUrl: string | null;
        level: number | null;
    };
    const resolved: Resolved[] = Array.isArray(rawDungeonsRequired)
        ? rawDungeonsRequired.flatMap((candidate) => {
            const record = asRecord(candidate);
            if (!record) return [];
            const dungeonId = typeof record.dungeonId === "string" ? record.dungeonId : null;
            const name = typeof record.name === "string" ? record.name.trim() : "";
            if (!dungeonId || !name) return [];
            return [{
                dungeonId,
                slug: typeof record.slug === "string" ? record.slug : null,
                dofusdbId: asNumberOrNull(record.dofusdbId),
                name,
                bossName: typeof record.bossName === "string" ? record.bossName : "",
                imageUrl: typeof record.imageUrl === "string" && record.imageUrl.trim() ? record.imageUrl : null,
                level: asNumberOrNull(record.level),
            }];
        })
        : [];
    const clientRefs = Array.isArray(requirements?.dungeons) ? requirements.dungeons : [];
    const out: DofusFicheDungeon[] = [];
    const usedResolved = new Set<number>();
    clientRefs.forEach((candidate, index) => {
        const record = asRecord(candidate);
        if (!record) return;
        const id = asNumberOrNull(record.id);
        const name = typeof record.name === "string" ? record.name.trim() : "";
        if (!name) return;
        const keyName = normalizeDungeonName(name);
        const matchIndex = resolved.findIndex((row, rowIndex) =>
            !usedResolved.has(rowIndex) &&
            (normalizeDungeonName(row.name) === keyName ||
                normalizeDungeonName(row.bossName) === keyName ||
                (id !== null && row.dofusdbId === id)),
        );
        const match = matchIndex >= 0 ? resolved[matchIndex] : null;
        if (matchIndex >= 0) usedResolved.add(matchIndex);
        out.push({
            key: `${id ?? index}-${name}`,
            id,
            name,
            bossName: match?.bossName ?? "",
            imageUrl: match?.imageUrl ?? null,
            level: match?.level ?? null,
            slug: match?.slug ?? null,
            pageId: match?.dungeonId ?? null,
        });
    });
    resolved.forEach((row, index) => {
        if (usedResolved.has(index)) return;
        out.push({
            key: `resolved-${row.dungeonId}`,
            id: row.dofusdbId,
            name: row.name,
            bossName: row.bossName,
            imageUrl: row.imageUrl,
            level: row.level,
            slug: row.slug,
            pageId: row.dungeonId,
        });
    });
    return out;
}

function questIconUrl(
    entry: RawEntry & {
        entryKind: string;
        dofusdbId?: number | null;
        isDofusLink: boolean;
        isNpc: boolean;
        dofusTargetSlug: string | null;
    },
): string | null {
    const local = typeof entry.localImageUrl === "string" && entry.localImageUrl.startsWith("/") ? entry.localImageUrl : null;
    if (entry.isDofusLink) {
        return resolveDofusImageUrl(entry.dofusTargetSlug, null, entry.name)
            ?? "/assets/dofus/icons/guild.png";
    }
    if (entry.isNpc) {
        return local ?? "/assets/dofus-ui/pictos/plusieurs-personnes.png";
    }
    if (entry.entryKind === "ACHIEVEMENT") {
        const iconId = entry.dofusdbId ? ACHIEVEMENT_ICON_BY_ID.get(entry.dofusdbId) : null;
        if (iconId) return `/api/assets-dofus/achievements/${iconId}`;
        return local ?? "/assets/dofus/icons/trophy.png";
    }
    const questType = typeof entry.questType === "string" ? entry.questType : "";
    if ((QUEST_TYPE_KEYS as readonly string[]).includes(questType)) {
        return questTypeIconPath(questType as QuestTypeKey);
    }
    return local ?? "/assets/dofus/quests/type-secondaire.webp";
}

export type DofusFicheRawDetail = {
    dofus: { slug: string; name: string };
    chains: ReadonlyArray<RawChain>;
    externalPrereqEntries?: ReadonlyArray<
        RawEntry & { dofusSlug?: string | null; dofusName?: string | null }
    >;
};

/**
 * Prépare la fiche complète (trame officielle + prérequis d'autres Dofus) à partir
 * du détail brut renvoyé par `getDofusDetailWithChains`. Source unique partagée
 * entre la page fiche et l'overlay DofusDex.
 */
export function buildDofusFichePayload(detail: DofusFicheRawDetail): {
    chains: DofusFicheChain[];
    externalEntries: DofusFicheEntry[];
} {
    const rawChains = detail.chains;
    const externalRaw = detail.externalPrereqEntries ?? [];
    const prereqTargets = new Map<number, DofusFichePrereqTarget>();

    const officialChains = rawChains.filter((chain) => String(chain.sectionType ?? "").startsWith("DOFUSDEX_"));
    const otherChains = rawChains.filter((chain) => !String(chain.sectionType ?? "").startsWith("DOFUSDEX_"));
    for (const chain of [...officialChains, ...otherChains]) {
        for (const entry of chain.entries ?? []) {
            // Un identifiant d'étape n'est une quête que si entryKind/questType le disent :
            // les succès et PNJ ont leurs propres ids, qui peuvent numériquement coïncider.
            if (entry.entryKind === "ACHIEVEMENT" || entry.entryKind === DOFUS_KIND || entry.questType === "NPC") {
                continue;
            }
            if (typeof entry.dofusdbId === "number" && !prereqTargets.has(entry.dofusdbId)) {
                prereqTargets.set(entry.dofusdbId, {
                    entryId: entry.id,
                    dofusSlug: detail.dofus.slug,
                    dofusName: detail.dofus.name,
                });
            }
        }
    }
    for (const entry of externalRaw) {
        if (typeof entry.dofusdbId === "number" && !prereqTargets.has(entry.dofusdbId)) {
            prereqTargets.set(entry.dofusdbId, {
                entryId: entry.id,
                dofusSlug: entry.dofusSlug ?? null,
                dofusName: entry.dofusName ?? null,
            });
        }
    }

    const chains = buildDofusFicheChains(rawChains, { prereqTargets });
    const externalEntries =
        externalRaw.length > 0
            ? buildDofusFicheChains(
                  [
                      {
                          id: "external-prereqs",
                          sectionType: "DOFUSDEX_MAIN",
                          sectionName: "Prérequis hors trame",
                          chainOrder: 2,
                          entries: [...externalRaw],
                      },
                  ],
                  { prereqTargets },
              ).flatMap((chain) => chain.entries)
            : [];
    return { chains, externalEntries };
}

export function buildDofusFicheChains(
    chains: ReadonlyArray<RawChain>,
    options: DofusFicheBuildOptions = {},
): DofusFicheChain[] {
    const allEntries = chains.flatMap((chain) => chain.entries ?? []);

    // Liens portés par les anciennes chaînes / entrées réutilisées (même dofusdbId ou même nom).
    const legacyNoobsByDbId = new Map<number, string>();
    const legacyNoobsByName = new Map<string, string>();
    const legacyDbUrlByDbId = new Map<number, string>();
    const legacyDbUrlByName = new Map<string, string>();
    for (const entry of allEntries) {
        const noobs = safeHttpsUrl(entry.dofuspourlesnoobsUrl, "dofuspourlesnoobs.com")
            ?? safeHttpsUrl(entry.externalRef, "dofuspourlesnoobs.com");
        const dbUrl = safeHttpsUrl(entry.dofusdbUrl, "dofusdb.fr");
        if (entry.dofusdbId) {
            if (noobs) legacyNoobsByDbId.set(entry.dofusdbId, noobs);
            if (dbUrl) legacyDbUrlByDbId.set(entry.dofusdbId, dbUrl);
        }
        const key = dofusNoobsKey(entry.name);
        if (key) {
            if (noobs && !legacyNoobsByName.has(key)) legacyNoobsByName.set(key, noobs);
            if (dbUrl && !legacyDbUrlByName.has(key)) legacyDbUrlByName.set(key, dbUrl);
        }
    }

    const official = chains.filter((chain) => OFFICIAL_SECTION_TYPES.has(String(chain.sectionType ?? "")));
    const source = official.length > 0 ? official : chains;

    return source
        .map((chain) => ({
            id: chain.id,
            sectionType: String(chain.sectionType ?? "MAIN_CHAIN"),
            sectionName: (chain.sectionName ?? "").trim() || "Trame Dofus",
            description: chain.description ?? null,
            chainOrder: chain.chainOrder ?? 0,
            entries: [...(chain.entries ?? [])]
                .sort((a, b) => (a.stepOrder ?? 0) - (b.stepOrder ?? 0) || String(a.id).localeCompare(String(b.id)))
                .map((entry): DofusFicheEntry => {
                    const rawKind = entry.entryKind === "ACHIEVEMENT" ? "ACHIEVEMENT" : entry.entryKind === DOFUS_KIND ? DOFUS_KIND : "QUEST";
                    const entryKind = rawKind;
                    const isDofusLink = rawKind === DOFUS_KIND;
                    const questType = typeof entry.questType === "string" ? entry.questType : null;
                    const isNpc = questType === "NPC";
                    const dofusTargetSlug = isDofusLink ? canonicalDofusKey(entry.name ?? "") : null;
                    const requirements = asRecord(entry.requirements);
                    const hideObjectives = requirements?.hideObjectives === true;
                    const isDungeonQuest = requirements?.isDungeonQuest === true || entry.isDungeon === true;
                    const isPartyQuest = requirements?.isPartyQuest === true;
                    const minLevel = asNumberOrNull(requirements?.minLevel);
                    const maxLevel = asNumberOrNull(requirements?.maxLevel);
                    const key = dofusNoobsKey(entry.name);
                    const dbFromLegacy =
                        !isDofusLink && !isNpc
                            ? (entry.dofusdbId ? legacyDbUrlByDbId.get(entry.dofusdbId) : undefined) ??
                              (key ? legacyDbUrlByName.get(key) : undefined)
                            : undefined;
                    const generatedDb =
                        !isDofusLink && !isNpc && entry.dofusdbId
                            ? `https://dofusdb.fr/fr/database/${entryKind === "ACHIEVEMENT" ? "achievement" : "quest"}/${entry.dofusdbId}`
                            : null;
                    const dofusdbUrl =
                        !isDofusLink && !isNpc
                            ? safeHttpsUrl(entry.dofusdbUrl, "dofusdb.fr") ?? dbFromLegacy ?? generatedDb ?? null
                            : null;
                    const noobsUrl =
                        entryKind === "ACHIEVEMENT" || isDofusLink || isNpc
                            ? null
                            : resolveNoobsDirectUrl(entry.name, entry.dofuspourlesnoobsUrl)
                                ?? safeHttpsUrl(entry.externalRef, "dofuspourlesnoobs.com")
                                ?? (entry.dofusdbId ? legacyNoobsByDbId.get(entry.dofusdbId) : undefined)
                                ?? (key ? legacyNoobsByName.get(key) : undefined)
                                ?? null;
                    // Le nom de chaque quête ouvre DPLN : fiche directe si connue, sinon recherche.
                    const dplnUrl =
                        entryKind === "ACHIEVEMENT" || isDofusLink || isNpc
                            ? null
                            : noobsUrl ?? resolveNoobsUrl(entry.name);
                    return {
                        id: entry.id,
                        questDbId:
                            entryKind === "QUEST" && !isDofusLink && !isNpc && typeof entry.dofusdbId === "number"
                                ? entry.dofusdbId
                                : null,
                        name: entry.name ?? "Quête",
                        level: typeof entry.level === "number" ? entry.level : null,
                        minLevel: minLevel ?? (typeof entry.level === "number" ? entry.level : null),
                        maxLevel: maxLevel ?? (typeof entry.level === "number" ? entry.level : null),
                        entryKind,
                        parentEntryId: entry.parentEntryId ?? null,
                        stepOrder: entry.stepOrder ?? 0,
                        isOptional: !!entry.isOptional,
                        isDungeon: !!entry.isDungeon,
                        isNpc,
                        npcId: isNpc && typeof entry.dofusdbId === "number" ? entry.dofusdbId : null,
                        isDofusLink,
                        dofusTargetId: isDofusLink && typeof entry.dofusdbId === "number" ? entry.dofusdbId : null,
                        dofusTargetSlug,
                        isDungeonQuest,
                        isPartyQuest,
                        hideObjectives,
                        objectives: parseObjectives(entry.objectives, entry, entryKind),
                        dungeons: parseDungeons(requirements, entry.dungeonsRequired),
                        questPrereqs: parseQuestPrereqs(requirements, options.prereqTargets),
                        originDofusSlug: entry.dofusSlug ?? null,
                        originDofusName: entry.dofusName ?? null,
                        status: toStatus(entry.status),
                        iconUrl: questIconUrl({ ...entry, entryKind, isDofusLink, isNpc, dofusTargetSlug }),
                        dofusdbUrl,
                        noobsUrl,
                        dplnUrl,
                    };
                }),
        }))
        .sort((a, b) => {
            const rank = (type: string) => (type === "DOFUSDEX_PREREQUISITE" ? 0 : 1);
            return rank(a.sectionType) - rank(b.sectionType) || a.chainOrder - b.chainOrder || a.id.localeCompare(b.id);
        });
}
