/**
 * Couverture **quête → Dofus** du Rush Sylvestre — règle pure, partagée par le bandeau
 * interne, le bandeau public et les fiches.
 *
 * Le bandeau ne doit plus compter les quêtes d'un bloc (`GuideMilestone.dofusId`) : un Dofus
 * peut être réparti sur plusieurs blocs, et un bloc peut servir plusieurs Dofus. Ici on
 * croise les `questDbIds` des séquences avec l'index DofusDex (`dofusdex-index.ts`).
 *
 * Trois anneaux, jamais additionnés dans le même pourcentage :
 *  · **cœur** : quêtes des succès du Dofus → barre principale ;
 *  · **étape liée** : étapes directes hors succès (Tacheté 2158) → badge `+1` ;
 *  · **prérequis** : quêtes à faire avant → badge séparé.
 *
 * « Obtenu » exige le cœur complet, les étapes liées complètes et les prérequis **suivis**
 * complets. Les succès prérequis sans quête mesurable restent informatifs : on ne bloque
 * jamais sur une donnée qu'on ne sait pas lire (fail-closed sur le mesurable seulement).
 */

import {
    dofusQuestRefsForMilestone,
    type DofusQuestRef,
} from "@/lib/rush-dofus-progress";
import type {
    DofusCoverageIndex,
    DofusCoverageIndexEntry,
    DofusCoverageRole,
} from "@/lib/dofusdex-index";
import { RUSH_DOFUS_META, type RushDofusMeta } from "@/lib/rush-dofus-meta";
import { isInfoSequence } from "@/lib/rush-guide-utils";

export type DofusCoverageSequence = {
    id: string;
    subGuideRef?: string;
    subGuideName?: string | null;
    stepFrom?: number | null;
    stepTo?: number | null;
    questDbIds?: readonly number[] | null;
    isSuccess?: boolean;
    activityTags?: unknown;
};

export type DofusCoverageMilestone = {
    id: string;
    title: string;
    order: number;
    chapterLabel?: string | null;
    sequences: ReadonlyArray<DofusCoverageSequence>;
};

export type DofusCoverageRing = {
    /** Quêtes du rôle terminées. */
    done: number;
    /** Quêtes du rôle présentes dans le guide. */
    present: number;
    /** Quêtes du rôle dans la trame officielle. */
    total: number;
};

export type DofusCoveragePrereqRing = DofusCoverageRing & {
    /** Succès prérequis officiels (containers), affichés en badge. */
    achievementCount: number;
    /** Succès prérequis sans quête mesurable (donjons, niveaux…). */
    untrackedAchievementCount: number;
};

export type DofusCoverageCard = {
    /** Identifiant SigilOS (`dorigami`, `tachete`…). */
    id: string;
    dexId: number;
    label: string;
    color: string;
    imageUrl: string;
    core: DofusCoverageRing;
    linked: DofusCoverageRing;
    prereq: DofusCoveragePrereqRing;
    /** Cœur entièrement présent dans le guide → carte principale. */
    fullCore: boolean;
    /** Cœur + étapes liées + prérequis suivis terminés. */
    obtained: boolean;
    /** Ordre du bloc **principal** (celui qui porte le plus de quêtes de cœur) — tri du bandeau. */
    firstBlockOrder: number;
    blocks: Array<{ id: string; title: string; order: number }>;
    missingCoreQuestIds: number[];
    missingLinkedQuestIds: number[];
    missingPrereqQuestIds: number[];
};

export type DofusCoverageResult = {
    /** Cartes principales : cœur entièrement présent + Dofus connu du référentiel. */
    cards: DofusCoverageCard[];
    /** Dofus traversés : une partie du cœur est présente, mais pas tout. */
    partial: DofusCoverageCard[];
    /** Cœur complet mais Dofus hors module (Dofawa, Réunification…) : jamais rendu. */
    unknown: DofusCoverageCard[];
};

export type DofusCoverageQuestRef = DofusQuestRef & {
    role: DofusCoverageRole;
    /** Ids DofusDB qui ont fait entrer cette séquence dans le Dofus. */
    questDbIds: number[];
};

type EntryState = {
    present: Record<DofusCoverageRole, Set<number>>;
    done: Record<DofusCoverageRole, Set<number>>;
    blocks: Map<string, { id: string; title: string; order: number }>;
    /** Quêtes de cœur distinctes par bloc : le bloc principal est celui qui en porte le plus. */
    coreQuestsByMilestone: Map<string, Set<number>>;
    firstOrder: number;
    firstCoreOrder: number;
    firstLinkedOrder: number;
};

const MAX_ORDER = Number.MAX_SAFE_INTEGER;

function emptyEntryState(): EntryState {
    return {
        present: {
            core: new Set<number>(),
            linked: new Set<number>(),
            prerequisite: new Set<number>(),
        },
        done: {
            core: new Set<number>(),
            linked: new Set<number>(),
            prerequisite: new Set<number>(),
        },
        blocks: new Map(),
        coreQuestsByMilestone: new Map(),
        firstOrder: MAX_ORDER,
        firstCoreOrder: MAX_ORDER,
        firstLinkedOrder: MAX_ORDER,
    };
}

function countIn(ids: readonly number[], set: ReadonlySet<number>): number {
    let count = 0;
    for (const id of ids) if (set.has(id)) count += 1;
    return count;
}

function findByMetaId(
    index: DofusCoverageIndex,
    metaId: string
): DofusCoverageIndexEntry | null {
    return index.entries.find((entry) => entry.metaId === metaId) ?? null;
}

function rolesOf(
    entry: DofusCoverageIndexEntry,
    questId: number
): DofusCoverageRole[] {
    const roles: DofusCoverageRole[] = [];
    if (entry.coreQuestIds.includes(questId)) roles.push("core");
    if (entry.linkedQuestIds.includes(questId)) roles.push("linked");
    if (entry.prereqQuestIds.includes(questId)) roles.push("prerequisite");
    return roles;
}

const ROLE_RANK: Record<DofusCoverageRole, number> = {
    core: 3,
    linked: 2,
    prerequisite: 1,
};

function bestRoleOf(
    entry: DofusCoverageIndexEntry,
    questId: number
): DofusCoverageRole {
    const roles = rolesOf(entry, questId);
    return roles.sort((a, b) => ROLE_RANK[b] - ROLE_RANK[a])[0] ?? "prerequisite";
}

function toCard(
    entry: DofusCoverageIndexEntry,
    state: EntryState,
    meta: RushDofusMeta | null
): DofusCoverageCard {
    const coreDone = countIn(entry.coreQuestIds, state.done.core);
    const corePresent = countIn(entry.coreQuestIds, state.present.core);
    const linkedDone = countIn(entry.linkedQuestIds, state.done.linked);
    const linkedPresent = countIn(entry.linkedQuestIds, state.present.linked);
    const prereqDone = countIn(entry.prereqQuestIds, state.done.prerequisite);
    const prereqPresent = countIn(entry.prereqQuestIds, state.present.prerequisite);

    // Le bloc principal est celui qui porte le **plus** de quêtes de cœur : une quête
    // isolée dans un bloc de prérequis ne doit pas faire remonter le Dofus en tête.
    let primaryOrder = state.firstCoreOrder;
    let primaryCount = -1;
    for (const [milestoneId, quests] of state.coreQuestsByMilestone) {
        const order = state.blocks.get(milestoneId)?.order ?? MAX_ORDER;
        if (quests.size > primaryCount || (quests.size === primaryCount && order < primaryOrder)) {
            primaryCount = quests.size;
            primaryOrder = order;
        }
    }

    const fullCore = entry.coreQuestIds.length > 0 && corePresent === entry.coreQuestIds.length;
    const coreComplete = entry.coreQuestIds.length > 0 && coreDone === entry.coreQuestIds.length;
    // Une étape liée absente du guide n'est pas mesurable : on ne bloque que sur celles
    // qui sont réellement présentes (même règle que les prérequis).
    const linkedComplete = linkedDone === linkedPresent;
    // Les prérequis absents du guide ne sont pas mesurables : on ne bloque que sur ceux
    // qui sont réellement présents. Un prérequis présent et non coché bloque (fail-closed).
    const prereqComplete = prereqDone === prereqPresent;

    return {
        id: meta?.id ?? `dex-${entry.dexId}`,
        dexId: entry.dexId,
        label: meta?.label ?? entry.name,
        color: meta?.color ?? "#71717a",
        imageUrl: meta?.imageUrl ?? "",
        core: {
            done: coreDone,
            present: corePresent,
            total: entry.coreQuestIds.length,
        },
        linked: {
            done: linkedDone,
            present: linkedPresent,
            total: entry.linkedQuestIds.length,
        },
        prereq: {
            done: prereqDone,
            present: prereqPresent,
            total: entry.prereqQuestIds.length,
            achievementCount: entry.prereqAchievementIds.length,
            untrackedAchievementCount: entry.untrackedPrereqAchievementIds.length,
        },
        fullCore,
        obtained: fullCore && coreComplete && linkedComplete && prereqComplete,
        // L'ordre du bandeau suit le bloc **principal** du Dofus (cœur, puis étape liée),
        // jamais un bloc qui ne porte qu'un prérequis : Sinon Dom de Pin remonterait en
        // tête parce que ses quêtes sont aussi des prérequis d'autres Dofus.
        firstBlockOrder:
            primaryCount >= 0
                ? primaryOrder
                : state.firstLinkedOrder !== MAX_ORDER
                  ? state.firstLinkedOrder
                  : state.firstOrder,
        blocks: [...state.blocks.values()].sort((a, b) => a.order - b.order),
        missingCoreQuestIds: entry.coreQuestIds.filter((id) => !state.present.core.has(id)),
        missingLinkedQuestIds: entry.linkedQuestIds.filter((id) => !state.present.linked.has(id)),
        missingPrereqQuestIds: entry.prereqQuestIds.filter(
            (id) => !state.present.prerequisite.has(id)
        ),
    };
}

/**
 * Calcule les cartes Dofus à partir des blocs du guide et des séquences terminées.
 *
 * `completedSeqIds` est l'ensemble des **ids de séquence** cochés (même unité que le
 * `completedSteps` du Rush). Une séquence terminée valide toutes les quêtes DofusDB qu'elle
 * porte ; une quête présente dans plusieurs séquences est terminée dès qu'une l'est.
 */
export function computeDofusCoverage(
    milestones: ReadonlyArray<DofusCoverageMilestone>,
    completedSeqIds: Iterable<string>,
    index: DofusCoverageIndex
): DofusCoverageResult {
    const completed = new Set(completedSeqIds);
    const states = index.entries.map(() => emptyEntryState());
    const byQuest = new Map<
        number,
        Array<{ entryIndex: number; role: DofusCoverageRole }>
    >();

    index.entries.forEach((entry, entryIndex) => {
        for (const questId of entry.coreQuestIds) {
            const list = byQuest.get(questId) ?? [];
            list.push({ entryIndex, role: "core" });
            byQuest.set(questId, list);
        }
        for (const questId of entry.linkedQuestIds) {
            const list = byQuest.get(questId) ?? [];
            list.push({ entryIndex, role: "linked" });
            byQuest.set(questId, list);
        }
        for (const questId of entry.prereqQuestIds) {
            const list = byQuest.get(questId) ?? [];
            list.push({ entryIndex, role: "prerequisite" });
            byQuest.set(questId, list);
        }
    });

    for (const milestone of milestones) {
        for (const sequence of milestone.sequences) {
            // Un succès ou un bandeau de séquence n'est pas une quête : même s'il porte des
            // ids, il ne remplit pas le cœur d'un Dofus. Un encart sans `questDbIds` ne
            // compte pas non plus.
            if (
                sequence.isSuccess ||
                isInfoSequence({
                    activityTags: sequence.activityTags as
                        | Array<{ type?: string | null; kind?: string | null }>
                        | null
                        | undefined,
                })
            ) {
                continue;
            }
            const questIds = sequence.questDbIds ?? [];
            if (questIds.length === 0) continue;
            const sequenceDone = completed.has(sequence.id);

            for (const rawQuestId of questIds) {
                if (typeof rawQuestId !== "number") continue;
                const mappings = byQuest.get(rawQuestId);
                if (!mappings) continue;
                for (const { entryIndex, role } of mappings) {
                    const state = states[entryIndex];
                    state.present[role].add(rawQuestId);
                    if (sequenceDone) state.done[role].add(rawQuestId);
                    if (role === "core") {
                        let coreQuests = state.coreQuestsByMilestone.get(milestone.id);
                        if (!coreQuests) {
                            coreQuests = new Set<number>();
                            state.coreQuestsByMilestone.set(milestone.id, coreQuests);
                        }
                        coreQuests.add(rawQuestId);
                    }
                    if (!state.blocks.has(milestone.id)) {
                        state.blocks.set(milestone.id, {
                            id: milestone.id,
                            title: milestone.title,
                            order: milestone.order,
                        });
                    }
                    if (milestone.order < state.firstOrder) {
                        state.firstOrder = milestone.order;
                    }
                    if (role === "core" && milestone.order < state.firstCoreOrder) {
                        state.firstCoreOrder = milestone.order;
                    }
                    if (role === "linked" && milestone.order < state.firstLinkedOrder) {
                        state.firstLinkedOrder = milestone.order;
                    }
                }
            }
        }
    }

    const cards: DofusCoverageCard[] = [];
    const partial: DofusCoverageCard[] = [];
    const unknown: DofusCoverageCard[] = [];

    index.entries.forEach((entry, entryIndex) => {
        const meta = entry.metaId
            ? RUSH_DOFUS_META.find((item) => item.id === entry.metaId) ?? null
            : null;
        const card = toCard(entry, states[entryIndex], meta);
        if (card.core.total === 0) return;

        if (card.fullCore) {
            if (meta) cards.push(card);
            else unknown.push(card);
            return;
        }

        if (card.core.present > 0 && meta) {
            partial.push(card);
        }
    });

    const byRoute = (a: DofusCoverageCard, b: DofusCoverageCard) =>
        a.firstBlockOrder - b.firstBlockOrder || a.label.localeCompare(b.label, "fr");

    cards.sort(byRoute);
    partial.sort(byRoute);
    unknown.sort(byRoute);

    return { cards, partial, unknown };
}

/**
 * Quêtes d'un Dofus dans le guide, **toutes surfaces** (cœur, étape liée, prérequis),
 * avec le rôle de chaque ligne. Réutilise le repli des variantes exclusives de
 * `dofusQuestRefsForMilestone` : une étape à choix reste une seule ligne.
 */
export function dofusCoverageQuestRefs(
    milestones: ReadonlyArray<DofusCoverageMilestone>,
    entry: DofusCoverageIndexEntry
): DofusCoverageQuestRef[] {
    const all = new Set<number>([
        ...entry.coreQuestIds,
        ...entry.linkedQuestIds,
        ...entry.prereqQuestIds,
    ]);
    if (all.size === 0) return [];

    // Les blocs qui portent le **cœur** sont les blocs « primaires » du Dofus. Un prérequis
    // qui apparaît aussi ailleurs (parce qu'il sert à un autre Dofus) doit rester rattaché
    // au bloc où le joueur joue CE Dofus, pas au premier bloc qui le mentionne.
    const coreQuestIds = new Set(entry.coreQuestIds);
    const primaryMilestoneIds = new Set<string>();
    for (const milestone of milestones) {
        if (
            milestone.sequences.some(
                (sequence) =>
                    !sequence.isSuccess &&
                    (sequence.questDbIds ?? []).some((questId) => coreQuestIds.has(questId))
            )
        ) {
            primaryMilestoneIds.add(milestone.id);
        }
    }

    type BestMatch = {
        ref: DofusQuestRef;
        role: DofusCoverageRole;
        questId: number;
        milestoneId: string;
        milestoneOrder: number;
    };

    // Une quête officielle n'apparaît qu'une fois dans la fiche : on garde la « meilleure »
    // occurrence (cœur > étape liée > prérequis), puis le bloc primaire, puis le plus tôt.
    const bestByQuest = new Map<number, BestMatch>();
    for (const milestone of milestones) {
        const sequenceById = new Map(
            milestone.sequences.map((sequence) => [sequence.id, sequence])
        );
        const refSequences = milestone.sequences.map((sequence) => ({
            id: sequence.id,
            subGuideRef: sequence.subGuideRef ?? sequence.id,
            subGuideName: sequence.subGuideName ?? null,
            stepFrom: sequence.stepFrom ?? null,
            stepTo: sequence.stepTo ?? null,
            isSuccess: sequence.isSuccess ?? false,
            activityTags: sequence.activityTags,
        }));
        const refs = dofusQuestRefsForMilestone(
            {
                id: milestone.id,
                title: milestone.title,
                chapterLabel: milestone.chapterLabel ?? null,
                sequences: refSequences,
            },
            { excludeSuccesses: true }
        );

        for (const ref of refs) {
            const sequenceIds =
                ref.variantSequenceIds && ref.variantSequenceIds.length > 0
                    ? ref.variantSequenceIds
                    : ref.sequenceId
                      ? [ref.sequenceId]
                      : [];
            const matching: number[] = [];
            for (const sequenceId of sequenceIds) {
                for (const questId of sequenceById.get(sequenceId)?.questDbIds ?? []) {
                    if (all.has(questId)) matching.push(questId);
                }
            }

            for (const questId of new Set(matching)) {
                const role = bestRoleOf(entry, questId);
                const candidate: BestMatch = {
                    ref,
                    role,
                    questId,
                    milestoneId: milestone.id,
                    milestoneOrder: milestone.order,
                };
                const current = bestByQuest.get(questId);
                const candidatePrimary = primaryMilestoneIds.has(milestone.id);
                const currentPrimary = current
                    ? primaryMilestoneIds.has(current.milestoneId)
                    : false;
                const better =
                    !current ||
                    ROLE_RANK[role] > ROLE_RANK[current.role] ||
                    (ROLE_RANK[role] === ROLE_RANK[current.role] &&
                        candidatePrimary &&
                        !currentPrimary) ||
                    (ROLE_RANK[role] === ROLE_RANK[current.role] &&
                        candidatePrimary === currentPrimary &&
                        milestone.order < current.milestoneOrder);
                if (better) bestByQuest.set(questId, candidate);
            }
        }
    }

    type Grouped = { ref: DofusCoverageQuestRef; milestoneOrder: number };
    const grouped = new Map<string, Grouped>();
    for (const match of bestByQuest.values()) {
        const key = `${match.ref.milestoneId}::${match.ref.sequenceId ?? match.ref.step}`;
        const existing = grouped.get(key);
        if (!existing) {
            grouped.set(key, {
                ref: {
                    ...match.ref,
                    role: match.role,
                    questDbIds: [match.questId],
                },
                milestoneOrder: match.milestoneOrder,
            });
            continue;
        }
        if (ROLE_RANK[match.role] > ROLE_RANK[existing.ref.role]) {
            existing.ref.role = match.role;
        }
        if (!existing.ref.questDbIds.includes(match.questId)) {
            existing.ref.questDbIds.push(match.questId);
        }
    }

    return [...grouped.values()]
        .sort(
            (a, b) =>
                ROLE_RANK[b.ref.role] - ROLE_RANK[a.ref.role] ||
                a.milestoneOrder - b.milestoneOrder ||
                a.ref.label.localeCompare(b.ref.label, "fr")
        )
        .map((item) => item.ref);
}

/** Quêtes de toutes les cartes (principales + traversées), indexées par `metaId`. */
export function dofusCoverageQuestRefsByDofus(
    milestones: ReadonlyArray<DofusCoverageMilestone>,
    index: DofusCoverageIndex,
    cards: ReadonlyArray<DofusCoverageCard>
): Record<string, DofusCoverageQuestRef[]> {
    const out: Record<string, DofusCoverageQuestRef[]> = {};
    for (const card of cards) {
        const entry = findByMetaId(index, card.id);
        if (!entry) continue;
        out[card.id] = dofusCoverageQuestRefs(milestones, entry);
    }
    return out;
}


