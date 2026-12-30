"use server";

import { db } from "@/lib/prisma";
import { getUserContext } from "@/server/actions/user-actions";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import { auth } from "@/auth";
import { createGodAuditLog } from "@/server/actions/audit-actions";
import { z } from "zod";
import { formatDofusSyncReport, DofusSyncValidationError, type DofusSyncReport } from "@/lib/dofus-sync";
import { runDofusSync } from "@/server/dofus-sync-service";
import { DofusQuestStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { publishDofusEvent } from "@/lib/dofus-realtime";
import { rateLimit } from "@/lib/ratelimit";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import { ACHIEVEMENT_KIND, DOFUS_KIND, QUEST_KIND } from "@/lib/dofus-quest-tree";
import {
    cascadeBlockedDependents,
    evaluateQuestPrereqs,
    readStoredQuestPrereqs,
    resolveStoredPrereqs,
    type DofusPrereqRule,
} from "@/lib/dofus-prereq";
import { emitGuildActivity } from "@/server/guild-activity-emit";
import { ALL_KROKILLE_MONSTERS } from "@/components/dofus-quests/DofusDokilleTracker";
import { parseDokilleProgress, parseDolmanaxProgress, parseOcreProgress } from "@/lib/dofus-special-progress";
import { dofusdexLevelRange, dofusdexOrder } from "@/lib/dofusdex-index";

export type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

// ─── TYPES ───────────────────────────────────────────────────────────────────

export type DofusItemWithProgress = {
    id: string;
    slug: string;
    name: string;
    nameShort: string;
    element: string | null;
    rarity: string;
    isPrimordial: boolean;
    isSylvestreReq: boolean; // V3
    isMeta: boolean; // V3
    bonusSummary: string | null; // V3
    filterCategory: string;
    filterSubCategory: string | null;
    levelRecommended: number;
    /** Bornes de niveau officielles du DofusDex client (ex. 15–40). */
    levelMin: number | null;
    levelMax: number | null;
    imageUrl: string | null;
    color: string | null;
    displayOrder: number;
    description: string | null;
    successName: string | null;
    // Computed progress for current user
    isObtained: boolean;
    obtainedAt: Date | null;
    completedQuests: number;
    totalQuests: number;
    progressPercent: number;  // V3: weighted
    totalWeight: number;      // V3
    doneWeight: number;       // V3
    notes: string | null;
};

export type QuestPrereqLite = {
    fromQuestId: string;
    name: string;
};

export type DofusPrereqExternalEntry = DofusEntryWithProgress & {
    dofusSlug: string | null;
    dofusName: string | null;
};

function toDofusEntryWithProgress(entry: any, prog?: { status?: string; completedAt?: Date | null }): DofusEntryWithProgress {
    return {
        id: entry.id,
        name: entry.name,
        zone: entry.zone,
        npcName: entry.npcName,
        npcSubArea: entry.npcSubArea,
        questType: entry.questType,
        stepOrder: entry.stepOrder,
        isOptional: entry.isOptional,
        isLast: entry.isLast,
        entryKind: entry.entryKind ?? QUEST_KIND,
        parentEntryId: entry.parentEntryId ?? null,
        notes: entry.notes,
        requirements: entry.requirements,
        coords: entry.coords,
        itemsRequired: entry.itemsRequired,
        dungeonsRequired: entry.dungeonsRequired, // V3
        objectives: entry.objectives,
        isDungeon: entry.isDungeon,
        bossName: entry.bossName,
        bossImg: entry.bossImg,
        posX: entry.posX,
        posY: entry.posY,
        dofusdbId: entry.dofusdbId,
        level: entry.level, // V3
        isSynergyCandidate: entry.isSynergyCandidate,
        weight: entry.weight ?? 1, // V3
        externalRef: entry.externalRef ?? null, // V3
        positions: entry.positions ?? [],
        dofusdbUrl: entry.dofusdbUrl ?? null,
        dofuspourlesnoobsUrl: entry.dofuspourlesnoobsUrl ?? null,
        localImageUrl: entry.localImageUrl ?? null,
        status: (prog?.status as DofusQuestStatus) ?? "NOT_STARTED",
        completedAt: prog?.completedAt ?? null,
    } as DofusEntryWithProgress;
}

export type DofusChainWithProgress = {
    id: string;
    sectionType: string;
    sectionName: string;
    description: string | null;
    chainOrder: number;
    sectionIcon?: string;
    entries: DofusEntryWithProgress[];
};

export type DofusEntryWithProgress = {
    id: string;
    name: string;
    zone: string | null;
    npcName: string | null;
    npcSubArea: string | null;
    questType: string;
    stepOrder: number;
    isOptional: boolean;
    isLast: boolean;
    /** QUEST (quête jouable) | ACHIEVEMENT (succès conteneur d'objectifs). */
    entryKind: string;
    /** Id du succès parent (succès imbriqué) — null si l'entrée est à la racine. */
    parentEntryId: string | null;
    notes: string | null;
    requirements: any;
    coords: any;
    itemsRequired: any;
    objectives: any;
    isDungeon: boolean;
    bossName: string | null;
    bossImg: string | null;
    posX: number;
    posY: number;
    dofusdbId: number | null;
    isSynergyCandidate: boolean;
    weight: number; // V3: poids pondéré
    externalRef: string | null; // V3: lien guide externe
    positions: { x: number; y: number; label?: string }[];
    dofusdbUrl: string | null;
    dofuspourlesnoobsUrl: string | null;
    // Computed
    status: DofusQuestStatus;
    completedAt: Date | null;
};

export type MemberProgressDetail = {
    profileId: string;
    pseudo: string;
    image: string | null;
    percent: number;
    currentQuestNames?: string[];
    isObtained: boolean;
    /** Personnage concerné (`PRINCIPAL` ou pseudo de mule). */
    characterName?: string;
    ownerPseudo?: string;
    /** Libellé spécial (Dolmanax/Dokille/Ocre) quand la progression n'est pas un % classique. */
    progressLabel?: string | null;
};

export type MemberCharacterSummary = {
    name: string;
    label: string;
    isMule: boolean;
};

export type GuildDofusStats = {
    dofusId: string;
    slug: string;
    name: string;
    nameShort: string;
    color: string | null;
    imageUrl: string | null;
    filterCategory: string;
    totalMembers: number;
    obtainedCount: number;
    obtainedPercent: number;
    avgPercent: number;
    membersProgress: MemberProgressDetail[];
};

export type MemberDofusSummary = {
    profileId: string;
    pseudo: string;
    image: string | null;
    dofusObtained: number;
    dofusTotal: number;
    dofusList: { slug: string; name: string; color: string | null; isObtained: boolean }[];
    characters?: MemberCharacterSummary[];
};

export type GuildMemberSummary = {
    profileId: string;
    pseudo: string;
    image: string | null;
    dofusObtained: number;
    dofusTotal: number;
    characters?: MemberCharacterSummary[];
};

export type MemberOnQuest = {
    profileId: string;
    pseudo: string;
    image: string | null;
    status: DofusQuestStatus;
};

export type WarRoomData = {
    hotZones: { zone: string; count: number; members: { pseudo: string; image: string | null }[] } [];
    questSynergies: { questName: string; questId: string; players: { pseudo: string; image: string | null; status: string }[] } [];
    dungeonSynergies: { dungeonName: string; count: number; players: { pseudo: string; image: string | null }[] } [];
};

// ─── LECTURE ─────────────────────────────────────────────────────────────────

/**
 * Récupère la liste de tous les Dofus avec la progression du joueur courant
 */
export async function getDofusListWithProgress(guildId: string, characterName: string = "PRINCIPAL"): Promise<{
    success: boolean;
    error?: string;
    data?: DofusItemWithProgress[];
}> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        // Trois lectures indépendantes : une seule attente.
        const [items, questProgress, profile] = await Promise.all([
            // Fetch all Dofus items ordered by display order
            db.dofusItem.findMany({
                orderBy: { displayOrder: "asc" },
                select: {
                    id: true,
                    slug: true,
                    name: true,
                    nameShort: true,
                    element: true,
                    rarity: true,
                    isPrimordial: true,
                    isSylvestreReq: true,
                    isMeta: true,
                    bonusSummary: true,
                    filterCategory: true,
                    filterSubCategory: true,
                    levelRecommended: true,
                    imageUrl: true,
                    color: true,
                    displayOrder: true,
                    description: true,
                    successName: true,
                    questChains: {
                        include: {
                            entries: {
                                // Succès imbriqués : seules les quêtes jouables comptent
                                // dans la progression (un succès conteneur n'est pas une étape).
                                where: { isOptional: false, entryKind: QUEST_KIND },
                                select: { id: true, weight: true },
                            },
                        },
                    },
                    playerProgress: ctx.profileId
                        ? {
                              where: { profileId: ctx.profileId, characterName },
                              select: { isObtained: true, obtainedAt: true, completionPercent: true, notes: true },
                              take: 1,
                          }
                        : false,
                },
            }),
            // Fetch quest progress for current user
            ctx.profileId
                ? db.playerDofusQuestProgress.findMany({
                      where: {
                          profileId: ctx.profileId,
                          guildId,
                          characterName,
                      },
                      select: { questId: true, status: true },
                  })
                : Promise.resolve([]),
            // Fetch user profile for special progress (Ocre/Metamob)
            ctx.profileId
                ? db.userProfile.findUnique({
                      where: { id: ctx.profileId },
                      select: { ocreProgressSnapshot: true }
                  })
                : Promise.resolve(null),
        ]);

        const questProgressMap: Map<string, DofusQuestStatus> = new Map();
        questProgress.forEach((qp: any) => {
            questProgressMap.set(qp.questId, qp.status);
        });

        const result: DofusItemWithProgress[] = items.map((item: any) => {
            const progress = item.playerProgress?.[0];
            const levelRange = dofusdexLevelRange(item.name);
            const allEntries: { id: string; weight: number }[] = item.questChains.flatMap((c: any) =>
                c.entries.map((e: any) => ({ id: e.id, weight: e.weight ?? 1 }))
            );
            // V3: weighted progress calculation
            const totalWeight = allEntries.reduce((sum, e) => sum + e.weight, 0);
            const doneWeight = allEntries
                .filter(e => questProgressMap.get(e.id) === "COMPLETED")
                .reduce((sum, e) => sum + e.weight, 0);
            const completedQuests = allEntries.filter(e => questProgressMap.get(e.id) === "COMPLETED").length;
            const totalQuests = allEntries.length;

            let progressPercent = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;

            if (progress?.isObtained) {
                progressPercent = 100;
            } else if (item.slug === "ocre" && profile?.ocreProgressSnapshot) {
                // INTELLIGENT PROGRESS SPECIAL CASES
                try {
                    const snap = profile.ocreProgressSnapshot as any;
                    if (snap?.stats?.progressPercent !== undefined) {
                        progressPercent = snap.stats.progressPercent;
                    }
                } catch (e) {}
            } else if (item.slug === "dolmanax" && progress?.completionPercent !== undefined) {
                // For Dolmanax, we store the actual page percentage in completionPercent
                progressPercent = progress.completionPercent;
            } else if (item.isMeta) {
                // SYLVESTRE SPECIAL CASE (V3)
                // 50% Required Dofus, 50% Own Quests
                const sylvestreReqDofus = items.filter(d => d.isSylvestreReq && !d.isMeta);
                const dofusReqTotal = sylvestreReqDofus.length;
                const dofusReqDoneCount = sylvestreReqDofus.filter(d => {
                    const dp = d.playerProgress?.[0];
                    return dp?.isObtained;
                }).length;
                const dofusReqPercent = dofusReqTotal > 0 ? (dofusReqDoneCount / dofusReqTotal) * 100 : 0;
                
                // Own quests percentage (already calculated in progressPercent from entries)
                const questPercent = progressPercent;
                progressPercent = Math.round((dofusReqPercent * 0.5) + (questPercent * 0.5));
            }

            return {
                id: item.id,
                slug: item.slug,
                name: item.name,
                nameShort: item.nameShort,
                element: item.element,
                rarity: item.rarity,
                isPrimordial: item.isPrimordial,
                isSylvestreReq: item.isSylvestreReq ?? false,
                isMeta: item.isMeta ?? false,
                bonusSummary: item.bonusSummary ?? null,
                filterCategory: item.filterCategory,
                filterSubCategory: item.filterSubCategory,
                levelRecommended: item.levelRecommended,
                levelMin: levelRange?.minLevel ?? null,
                levelMax: levelRange?.maxLevel ?? null,
                imageUrl: resolveDofusImageUrl(item.slug, item.imageUrl, item.nameShort),
                color: item.color,
                displayOrder: item.displayOrder,
                description: item.description,
                successName: item.successName,
                isObtained: progress?.isObtained ?? false,
                obtainedAt: progress?.obtainedAt ?? null,
                completedQuests,
                totalQuests,
                totalWeight,
                doneWeight,
                progressPercent,
                notes: progress?.notes ?? null,
            };
        });

        result.sort((a, b) => {
            const orderA = dofusdexOrder(a.name) ?? Number.POSITIVE_INFINITY;
            const orderB = dofusdexOrder(b.name) ?? Number.POSITIVE_INFINITY;
            if (orderA !== orderB) return orderA - orderB;
            return a.displayOrder - b.displayOrder || a.name.localeCompare(b.name);
        });

        return { success: true, data: result };
    } catch (error) {
        logger.error("[dofus-quest-actions] getDofusListWithProgress error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Récupère un Dofus avec toutes ses chaînes de quêtes + progression du joueur
 */
export async function getDofusDetailWithChains(
    guildId: string,
    dofusSlug: string,
    characterName: string = "PRINCIPAL"
): Promise<{
    success: boolean;
    error?: string;
    data?: {
        dofus: DofusItemWithProgress;
        chains: DofusChainWithProgress[];
        prereqsByQuestId?: Record<string, QuestPrereqLite[]>;
        /** Quêtes d'autres Dofus (ou hors trame) référencées comme prérequis entre quêtes. */
        externalPrereqEntries?: DofusPrereqExternalEntry[];
        obtainedDofusSlugs?: Record<string, boolean>;
    };
}> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const item = await (db as any).dofusItem.findUnique({
            where: { slug: dofusSlug },
            include: {
                questChains: {
                    // #148 — tie-break id asc : ordre exactement identique au reorder admin.
                    orderBy: [{ chainOrder: "asc" }, { id: "asc" }],
                    include: {
                        entries: {
                            orderBy: [{ stepOrder: "asc" }, { id: "asc" }],
                        },
                    },
                },
                playerProgress: ctx.profileId
                    ? {
                          where: { profileId: ctx.profileId, characterName },
                          select: { isObtained: true, obtainedAt: true, notes: true, completionPercent: true },
                          take: 1,
                      }
                    : false,
            },
        });

        if (!item) return { success: false, error: "Dofus introuvable" };

        // Fetch quest progress for this user
        const questProgressMap: Map<string, { status: DofusQuestStatus; completedAt: Date | null }> = new Map();
        if (ctx.profileId) {
            const allEntryIds = item.questChains.flatMap((c: any) =>
                c.entries.map((e: any) => e.id)
            );
            if (allEntryIds.length > 0) {
                const questProgress = await (db as any).playerDofusQuestProgress.findMany({
                    where: {
                        profileId: ctx.profileId,
                        questId: { in: allEntryIds },
                        characterName,
                    },
                    select: { questId: true, status: true, completedAt: true },
                });
                questProgress.forEach((qp: any) => {
                    questProgressMap.set(qp.questId, { status: qp.status, completedAt: qp.completedAt });
                });
            }
        }

        // Build chains with progress
        const chains: DofusChainWithProgress[] = item.questChains.map((chain: any) => ({
            id: chain.id,
            sectionType: chain.sectionType,
            sectionName: chain.sectionName,
            description: chain.description,
            chainOrder: chain.chainOrder,
            sectionIcon: chain.sectionIcon ?? "serie-de-quete",
            entries: chain.entries.map((entry: any) =>
                toDofusEntryWithProgress(entry, questProgressMap.get(entry.id)),
            ),
        }));

        // Prérequis — qui doit être terminé AVANT telle quête (rendu côté user)
        let prereqsByQuestId: Record<string, QuestPrereqLite[]> = {};
        const allEntryIds = chains.flatMap((c: any) => c.entries.map((e: any) => e.id));
        if (allEntryIds.length > 0) {
            const prereqs = await (db as any).dofusQuestPrerequisite.findMany({
                where: { toQuestId: { in: allEntryIds } },
                select: {
                    toQuestId: true,
                    fromQuestId: true,
                    fromQuest: { select: { name: true } },
                },
            });
            for (const p of prereqs) {
                const list = prereqsByQuestId[p.toQuestId] ?? [];
                list.push({ fromQuestId: p.fromQuestId, name: p.fromQuest?.name ?? "Quête prérequis" });
                prereqsByQuestId[p.toQuestId] = list;
            }
        }

        // Prérequis entre quêtes du DofusDex : résout aussi les quêtes d'autres Dofus
        // (entrées locales existantes) pour pouvoir les afficher et les valider ici.
        const prereqQuestIds = new Set<number>();
        for (const chain of chains) {
            for (const entry of chain.entries) {
                const stored = readStoredQuestPrereqs(entry.requirements);
                if (!stored) continue;
                for (const ref of stored.and) prereqQuestIds.add(ref.id);
                for (const group of stored.or) for (const ref of group) prereqQuestIds.add(ref.id);
            }
        }
        let externalPrereqEntries: DofusPrereqExternalEntry[] = [];
        if (prereqQuestIds.size > 0) {
            const currentIds = new Set(allEntryIds);
            const currentQuestDbIds = new Set<number>();
            for (const chain of chains) {
                for (const entry of chain.entries) {
                    if (
                        entry.entryKind === ACHIEVEMENT_KIND ||
                        entry.entryKind === DOFUS_KIND ||
                        entry.questType === "NPC"
                    ) {
                        continue;
                    }
                    if (typeof entry.dofusdbId === "number") currentQuestDbIds.add(entry.dofusdbId);
                }
            }
            // Fermeture transitive : un prérequis externe (« Balade en forêt ») peut
            // lui-même dépendre d'une autre quête (« Ça sent le gaz »). On charge
            // tout le graphe amont connu pour que l'UI verrouille exactement comme
            // le serveur (aucune quête cliquable qui échoue ensuite sur un prérequis).
            const MAX_EXTERNAL_ENTRIES = 400;
            const pendingIds = new Set<number>(
                [...prereqQuestIds].filter(
                    (id) => Number.isInteger(id) && id > 0 && !currentQuestDbIds.has(id),
                ),
            );
            const queriedIds = new Set<number>();
            const chosen = new Map<number, any>();
            let depth = 0;
            while (pendingIds.size > 0 && chosen.size < MAX_EXTERNAL_ENTRIES && depth < 20) {
                depth++;
                const batch = [...pendingIds].slice(0, 400);
                for (const id of batch) {
                    pendingIds.delete(id);
                    queriedIds.add(id);
                }
                const candidates = await (db as any).dofusQuestEntry.findMany({
                    where: {
                        dofusdbId: { in: batch },
                        entryKind: QUEST_KIND,
                        questType: { not: "NPC" },
                        chain: { sectionType: { startsWith: "DOFUSDEX_" } },
                    },
                    include: {
                        chain: {
                            select: {
                                sectionType: true,
                                dofus: { select: { slug: true, name: true } },
                            },
                        },
                    },
                });
                const ranked = [...candidates].sort((a: any, b: any) => {
                    const offA = String(a.chain?.sectionType ?? "").startsWith("DOFUSDEX_") ? 0 : 1;
                    const offB = String(b.chain?.sectionType ?? "").startsWith("DOFUSDEX_") ? 0 : 1;
                    return offA - offB || String(a.id).localeCompare(String(b.id));
                });
                const batchChosen = new Map<number, any>();
                for (const candidate of ranked) {
                    if (typeof candidate.dofusdbId !== "number") continue;
                    if (currentIds.has(candidate.id) || currentQuestDbIds.has(candidate.dofusdbId)) continue;
                    if (chosen.has(candidate.dofusdbId) || batchChosen.has(candidate.dofusdbId)) continue;
                    batchChosen.set(candidate.dofusdbId, candidate);
                }
                for (const candidate of batchChosen.values()) {
                    if (chosen.size >= MAX_EXTERNAL_ENTRIES) break;
                    chosen.set(candidate.dofusdbId, candidate);
                    const stored = readStoredQuestPrereqs(candidate.requirements);
                    if (!stored) continue;
                    const nestedRefs = [
                        ...stored.and,
                        ...stored.or.flat(),
                    ];
                    for (const ref of nestedRefs) {
                        if (!Number.isInteger(ref.id) || ref.id <= 0) continue;
                        if (currentQuestDbIds.has(ref.id) || chosen.has(ref.id) || queriedIds.has(ref.id)) continue;
                        if (pendingIds.size < 2000) pendingIds.add(ref.id);
                    }
                }
            }
            const externalRows = [...chosen.values()];
            if (externalRows.length > 0) {
                const externalIds = externalRows.map((row: any) => row.id);
                const externalProgress = ctx.profileId
                    ? await (db as any).playerDofusQuestProgress.findMany({
                          where: { profileId: ctx.profileId, questId: { in: externalIds }, characterName },
                          select: { questId: true, status: true, completedAt: true },
                      })
                    : [];
                const externalProgressMap = new Map<string, { status: string; completedAt: Date | null }>();
                for (const row of externalProgress) {
                    externalProgressMap.set(row.questId, { status: row.status, completedAt: row.completedAt });
                }
                externalPrereqEntries = externalRows.map((row: any) => ({
                    ...toDofusEntryWithProgress(row, externalProgressMap.get(row.id)),
                    dofusSlug: row.chain?.dofus?.slug ?? null,
                    dofusName: row.chain?.dofus?.name ?? null,
                }));
            }
        }

        const progress = item.playerProgress?.[0];
        
        // Fetch user profile for special progress (Ocre/Metamob)
        let profile = null;
        if (ctx.profileId) {
            profile = await db.userProfile.findUnique({
                where: { id: ctx.profileId },
                select: { ocreProgressSnapshot: true }
            });
        }

        // État « obtenu » des autres Dofus du joueur (liens de prérequis type 4 du DofusDex).
        const obtainedDofusSlugs: Record<string, boolean> = {};
        if (ctx.profileId) {
            const otherDofus = await db.dofusItem.findMany({
                select: {
                    slug: true,
                    playerProgress: {
                        where: { profileId: ctx.profileId, characterName },
                        select: { isObtained: true },
                        take: 1,
                    },
                },
            });
            for (const other of otherDofus) {
                obtainedDofusSlugs[other.slug] = other.playerProgress?.[0]?.isObtained === true;
            }
        }

        // Succès imbriqués : les compteurs ne portent que sur les quêtes jouables.
        const playableEntries = chains.flatMap((c) => c.entries).filter((e) => e.entryKind !== ACHIEVEMENT_KIND);
        const totalQuests = playableEntries.filter((e) => !e.isOptional).length;
        const completedQuests = playableEntries.filter((e) => !e.isOptional && e.status === "COMPLETED").length;

        let progressPercent = totalQuests > 0 ? Math.round((completedQuests / totalQuests) * 100) : 0;

        if (progress?.isObtained) {
            progressPercent = 100;
        } else if (item.slug === "ocre" && profile?.ocreProgressSnapshot) {
            try {
                const snap = profile.ocreProgressSnapshot as any;
                if (snap?.stats?.progressPercent !== undefined) {
                    progressPercent = snap.stats.progressPercent;
                }
            } catch (e) {}
        } else if (item.slug === "dolmanax" && progress?.completionPercent !== undefined) {
            progressPercent = progress.completionPercent;
        } else if (item.isMeta) {
            // Fetch all items to calculate Sylvestre requirements
            const allItems = await db.dofusItem.findMany({
                include: {
                    playerProgress: ctx.profileId ? {
                        where: { profileId: ctx.profileId, characterName },
                        select: { isObtained: true }
                    } : false
                }
            });
            const sylvestreReqDofus = allItems.filter(d => d.isSylvestreReq && !d.isMeta);
            const dofusReqTotal = sylvestreReqDofus.length;
            const dofusReqDoneCount = sylvestreReqDofus.filter(d => (d as any).playerProgress?.[0]?.isObtained).length;
            const dofusReqPercent = dofusReqTotal > 0 ? (dofusReqDoneCount / dofusReqTotal) * 100 : 0;
            
            const questPercent = progressPercent;
            progressPercent = Math.round((dofusReqPercent * 0.5) + (questPercent * 0.5));
        }

        const dofusLevelRange = dofusdexLevelRange(item.name);
        const dofusData: DofusItemWithProgress = {
            id: item.id,
            slug: item.slug,
            name: item.name,
            nameShort: item.nameShort,
            element: item.element,
            rarity: item.rarity,
            isPrimordial: item.isPrimordial,
            isSylvestreReq: item.isSylvestreReq ?? false,
            isMeta: item.isMeta ?? false,
            bonusSummary: item.bonusSummary ?? null,
            filterCategory: item.filterCategory,
            filterSubCategory: item.filterSubCategory,
            levelRecommended: item.levelRecommended,
            levelMin: dofusLevelRange?.minLevel ?? null,
            levelMax: dofusLevelRange?.maxLevel ?? null,
            imageUrl: resolveDofusImageUrl(item.slug, item.imageUrl, item.nameShort),
            color: item.color,
            displayOrder: item.displayOrder,
            description: item.description,
            successName: item.successName,
            isObtained: progress?.isObtained ?? false,
            obtainedAt: progress?.obtainedAt ?? null,
            completedQuests,
            totalQuests,
            totalWeight: playableEntries.filter(e => !e.isOptional).reduce((s, e) => s + (e.weight ?? 1), 0),
            doneWeight: playableEntries.filter(e => !e.isOptional && e.status === "COMPLETED").reduce((s, e) => s + (e.weight ?? 1), 0),
            progressPercent,
            notes: progress?.notes ?? null,
        };

        return {
            success: true,
            data: { dofus: dofusData, chains, prereqsByQuestId, externalPrereqEntries, obtainedDofusSlugs },
        };
    } catch (error) {
        logger.error("[dofus-quest-actions] getDofusDetailWithChains error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Statistiques de progression de la guilde sur les Dofus
 */
export async function getGuildDofusStats(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: {
        stats: GuildDofusStats[];
        topMembers: MemberDofusSummary[];
        members: GuildMemberSummary[];
        totalMembers: number;
    };
}> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findFirst({
            where: {
                OR: [{ id: guildId }, { discordGuildId: guildId }],
            },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;

        // Quatre lectures indépendantes (une fois l'id interne résolu) : une seule attente.
        const [memberProfiles, dofusItems, allProgress, activeQuests] = await Promise.all([
            db.userProfile.findMany({
                where: { guildId: internalGuildId, status: "ACTIVE" },
                select: {
                    id: true,
                    discordNickname: true,
                    pseudoDofus: true,
                    altPseudos: true,
                    metamobPseudo: true,
                    ocreProgressSnapshot: true,
                    user: { select: { image: true } },
                },
                orderBy: { discordNickname: "asc" },
            }),
            (db as any).dofusItem.findMany({
                orderBy: { displayOrder: "asc" },
                select: {
                    id: true,
                    slug: true,
                    name: true,
                    nameShort: true,
                    color: true,
                    imageUrl: true,
                    filterCategory: true,
                },
            }),
            // Tous les personnages (PRINCIPAL + mules), pas seulement le principal.
            (db as any).playerDofusProgress.findMany({
                where: { guildId: internalGuildId },
                include: {
                    profile: {
                        select: {
                            id: true,
                            discordNickname: true,
                            pseudoDofus: true,
                            metamobPseudo: true,
                            ocreProgressSnapshot: true,
                            user: { select: { image: true } },
                        },
                    },
                },
            }),
            (db as any).playerDofusQuestProgress.findMany({
                where: { guildId: internalGuildId, status: "IN_PROGRESS" },
                include: {
                    quest: { select: { id: true, name: true, chain: { select: { dofusId: true } } } },
                },
            }),
        ]);
        const totalMembers = memberProfiles.length;
        const profileById = new Map<string, any>(memberProfiles.map((p: any) => [p.id, p]));

        const characterListFor = (p: any): MemberCharacterSummary[] => {
            const main = p.discordNickname || p.pseudoDofus || "Inconnu";
            const list: MemberCharacterSummary[] = [{ name: "PRINCIPAL", label: main, isMule: false }];
            const seen = new Set<string>();
            for (const raw of Array.isArray(p.altPseudos) ? p.altPseudos : []) {
                const pseudo = typeof raw === "string" ? raw : raw?.pseudo;
                if (typeof pseudo !== "string" || !pseudo.trim() || seen.has(pseudo)) continue;
                seen.add(pseudo);
                list.push({ name: pseudo, label: pseudo, isMule: true });
            }
            return list;
        };
        const charactersByProfile = new Map<string, MemberCharacterSummary[]>();
        for (const p of memberProfiles as any[]) charactersByProfile.set(p.id, characterListFor(p));

        const dofusById = new Map<string, any>(dofusItems.map((d: any) => [d.id, d]));

        const questsByDofusCharacter = new Map<string, string[]>();
        for (const aq of activeQuests as any[]) {
            const char = aq.characterName || "PRINCIPAL";
            const key = `${aq.quest.chain.dofusId}_${aq.profileId}_${char}`;
            const list = questsByDofusCharacter.get(key);
            if (list) list.push(aq.quest.name);
            else questsByDofusCharacter.set(key, [aq.quest.name]);
        }

        const progressMap = new Map<string, MemberProgressDetail[]>();
        const seenRows = new Set<string>();
        for (const p of allProgress as any[]) {
            const dofus = dofusById.get(p.dofusId);
            if (!dofus) continue;
            const char = p.characterName || "PRINCIPAL";
            const profile = profileById.get(p.profile.id) ?? p.profile;
            const ownerPseudo = profile.discordNickname || profile.pseudoDofus || "Inconnu";
            const base: MemberProgressDetail = {
                profileId: p.profile.id,
                pseudo: ownerPseudo,
                image: p.profile.user?.image || null,
                percent: p.completionPercent,
                isObtained: p.isObtained,
                currentQuestNames: questsByDofusCharacter.get(`${p.dofusId}_${p.profileId}_${char}`) || [],
                characterName: char,
                ownerPseudo,
                progressLabel: null,
            };

            if (dofus.slug === "dolmanax") {
                const special = parseDolmanaxProgress({ notes: p.notes, completionPercent: p.completionPercent, isObtained: p.isObtained });
                base.percent = special.percent;
                base.progressLabel = special.label;
                base.currentQuestNames = special.active ? [special.label] : [];
            } else if (dofus.slug === "dokille") {
                const special = parseDokilleProgress({ notes: p.notes, completionPercent: p.completionPercent, isObtained: p.isObtained });
                base.percent = special.percent;
                base.progressLabel = special.label;
                base.currentQuestNames = special.active ? [special.label] : [];
            } else if (dofus.slug === "ocre") {
                const special = parseOcreProgress({
                    snapshot: profile.ocreProgressSnapshot,
                    metamobPseudo: profile.metamobPseudo,
                    isObtained: p.isObtained,
                });
                base.percent = special.percent;
                base.progressLabel = special.label;
                base.currentQuestNames = special.active ? [special.label] : [];
            }

            if (!progressMap.has(p.dofusId)) progressMap.set(p.dofusId, []);
            progressMap.get(p.dofusId)!.push(base);
            seenRows.add(`${p.dofusId}_${p.profileId}_${char}`);
        }

        // Ocre : la progression vit dans le snapshot Metamob du profil, pas toujours dans
        // PlayerDofusProgress. On ajoute une ligne PRINCIPAL si un % réel existe (lié + lancé).
        const ocreItem = (dofusItems as any[]).find((d) => d.slug === "ocre");
        if (ocreItem) {
            for (const profile of memberProfiles as any[]) {
                const key = `${ocreItem.id}_${profile.id}_PRINCIPAL`;
                if (seenRows.has(key)) continue;
                const special = parseOcreProgress({
                    snapshot: profile.ocreProgressSnapshot,
                    metamobPseudo: profile.metamobPseudo,
                    isObtained: false,
                });
                if (!special.active) continue;
                const ownerPseudo = profile.discordNickname || profile.pseudoDofus || "Inconnu";
                if (!progressMap.has(ocreItem.id)) progressMap.set(ocreItem.id, []);
                progressMap.get(ocreItem.id)!.push({
                    profileId: profile.id,
                    pseudo: ownerPseudo,
                    image: profile.user?.image || null,
                    percent: special.percent,
                    isObtained: false,
                    currentQuestNames: [special.label],
                    characterName: "PRINCIPAL",
                    ownerPseudo,
                    progressLabel: special.label,
                });
            }
        }

        const stats: GuildDofusStats[] = dofusItems.map((d: any) => {
            const members = progressMap.get(d.id) ?? [];
            const obtainedCount = new Set(members.filter((m) => m.isObtained).map((m) => m.profileId)).size;
            const avgPercent = members.length > 0
                ? Math.round(members.reduce((sum, m) => sum + m.percent, 0) / members.length)
                : 0;

            return {
                dofusId: d.id,
                slug: d.slug,
                name: d.name,
                nameShort: d.nameShort,
                color: d.color,
                imageUrl: resolveDofusImageUrl(d.slug, d.imageUrl, d.nameShort),
                filterCategory: d.filterCategory,
                totalMembers,
                obtainedCount,
                obtainedPercent: totalMembers > 0 ? Math.round((obtainedCount / totalMembers) * 100) : 0,
                avgPercent,
                membersProgress: [...members].sort((a, b) => b.percent - a.percent || (a.characterName || "").localeCompare(b.characterName || "")),
            };
        });

        // Top members by obtained Dofus count (unique profile)
        const progressByMember = new Map<string, Set<string>>();
        for (const p of allProgress as any[]) {
            if (!p.isObtained) continue;
            if (!progressByMember.has(p.profileId)) progressByMember.set(p.profileId, new Set());
            progressByMember.get(p.profileId)!.add(p.dofusId);
        }
        for (const d of stats) {
            for (const m of d.membersProgress) {
                if (!m.isObtained) continue;
                if (!progressByMember.has(m.profileId)) progressByMember.set(m.profileId, new Set());
                progressByMember.get(m.profileId)!.add(d.dofusId);
            }
        }

        const topProfileIds = [...progressByMember.entries()]
            .sort((a, b) => b[1].size - a[1].size)
            .slice(0, 10)
            .map(([id]) => id);

        const topProfiles = (memberProfiles as any[])
            .filter((p) => topProfileIds.includes(p.id))
            .sort((a, b) => (progressByMember.get(b.id)?.size ?? 0) - (progressByMember.get(a.id)?.size ?? 0));

        const topMembers: MemberDofusSummary[] = topProfiles.map((p: any) => {
            const obtained = progressByMember.get(p.id) ?? new Set();
            return {
                profileId: p.id,
                pseudo: p.discordNickname || p.pseudoDofus || "Inconnu",
                image: p.user?.image || null,
                dofusObtained: obtained.size,
                dofusTotal: dofusItems.length,
                characters: charactersByProfile.get(p.id) ?? characterListFor(p),
                dofusList: dofusItems.map((d: any) => ({
                    slug: d.slug,
                    name: d.nameShort,
                    color: d.color,
                    isObtained: obtained.has(d.id),
                })),
            };
        });

        const members: GuildMemberSummary[] = (memberProfiles as any[]).map((p: any) => {
            const obtained = progressByMember.get(p.id) ?? new Set<string>();
            return {
                profileId: p.id,
                pseudo: p.discordNickname || p.pseudoDofus || "Inconnu",
                image: p.user?.image || null,
                dofusObtained: obtained.size,
                dofusTotal: dofusItems.length,
                characters: charactersByProfile.get(p.id) ?? characterListFor(p),
            };
        });

        return { success: true, data: { stats, topMembers, totalMembers, members } };
    } catch (error) {
        logger.error("[dofus-quest-actions] getGuildDofusStats error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Récupère les données de la War Room de guilde (Heatmap, Synergies, Donjons)
 */
export async function getDofusWarRoomData(guildId: string): Promise<ActionResponse<WarRoomData>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findFirst({
            where: {
                OR: [{ id: guildId }, { discordGuildId: guildId }],
            },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;

        // 1. Fetch all active progress for this guild (IN_PROGRESS or COMPLETED recently)
        const activeProgress = await (db as any).playerDofusQuestProgress.findMany({
            where: {
                guildId: internalGuildId,
                status: { in: ["IN_PROGRESS", "COMPLETED"] },
                // Only look at progress from the last 30 days to avoid stale data
                updatedAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) }
            },
            include: {
                profile: { 
                    select: { 
                        discordNickname: true, 
                        pseudoDofus: true, 
                        user: { select: { image: true } } 
                    } 
                },
                quest: { select: { id: true, name: true, zone: true, npcSubArea: true, isDungeon: true } }
            }
        });

        // 2. Aggregate Hot Zones
        const zoneMap = new Map<string, { count: number; members: Set<string>; memberDetails: any[] }>();
        activeProgress.forEach((p: any) => {
            const z = p.quest.zone || p.quest.npcSubArea || "Inconnue";
            if (!zoneMap.has(z)) zoneMap.set(z, { count: 0, members: new Set(), memberDetails: [] });
            const data = zoneMap.get(z)!;
            const pseudo = p.profile.discordNickname || p.profile.pseudoDofus || "Inconnu";
            if (!data.members.has(p.profileId)) {
                data.members.add(p.profileId);
                data.memberDetails.push({ pseudo, image: p.profile.user?.image });
            }
        });

        const hotZones = Array.from(zoneMap.entries())
            .map(([zone, data]) => ({ zone, count: data.members.size, members: data.memberDetails }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        // 3. Aggregate Quest Synergies
        const questMap = new Map<string, { name: string; players: any[] }>();
        activeProgress.filter((p: any) => p.status === "IN_PROGRESS").forEach((p: any) => {
            if (!questMap.has(p.quest.id)) questMap.set(p.quest.id, { name: p.quest.name, players: [] });
            const pseudo = p.profile.discordNickname || p.profile.pseudoDofus || "Inconnu";
            questMap.get(p.quest.id)!.players.push({ pseudo, image: p.profile.user?.image, status: p.status });
        });

        const questSynergies = Array.from(questMap.entries())
            .map(([questId, data]) => ({ questId, questName: data.name, players: data.players }))
            .filter(q => q.players.length >= 2)
            .sort((a, b) => b.players.length - a.players.length)
            .slice(0, 10);

        // 4. Aggregate Dungeon Synergies
        const dungeonMap = new Map<string, { count: number; players: Set<string>; playerDetails: any[] }>();
        activeProgress.filter((p: any) => p.quest.isDungeon && p.status === "IN_PROGRESS").forEach((p: any) => {
            const d = p.quest.name;
            if (!dungeonMap.has(d)) dungeonMap.set(d, { count: 0, players: new Set(), playerDetails: [] });
            const data = dungeonMap.get(d)!;
            if (!data.players.has(p.profileId)) {
                data.players.add(p.profileId);
                const pseudo = p.profile.discordNickname || p.profile.pseudoDofus || "Inconnu";
                data.playerDetails.push({ pseudo, image: p.profile.user?.image });
            }
        });

        const dungeonSynergies = Array.from(dungeonMap.entries())
            .map(([dungeonName, data]) => ({ dungeonName, count: data.players.size, players: data.playerDetails }))
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);

        return {
            success: true,
            data: { hotZones, questSynergies, dungeonSynergies }
        };
    } catch (error) {
        logger.error("[getDofusWarRoomData] error:", { error });
        return { success: false, error: "Erreur lors de la calcul de la War Room" };
    }
}

/**
 * Récupère les autres membres de la guilde qui sont sur la même quête
 */
export async function getOtherMembersOnQuest(
    guildId: string,
    questId: string
): Promise<ActionResponse<MemberOnQuest[]>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findFirst({
            where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;

        const otherProgress = await (db as any).playerDofusQuestProgress.findMany({
            where: {
                guildId: internalGuildId,
                questId,
                profileId: { not: ctx.profileId },
                status: { in: ["IN_PROGRESS", "COMPLETED"] } // On veut voir ceux qui y sont ou l'ont fini (pour aide)
            },
            include: {
                profile: {
                    select: {
                        id: true,
                        discordNickname: true,
                        pseudoDofus: true,
                        user: { select: { image: true } }
                    }
                }
            },
            orderBy: { status: 'desc' }
        });

        const members: MemberOnQuest[] = otherProgress.map((p: any) => ({
            profileId: p.profile.id,
            pseudo: p.profile.discordNickname || p.profile.pseudoDofus || "Inconnu",
            image: p.profile.user?.image || null,
            status: p.status,
        }));

        return { success: true, data: members };
    } catch (error) {
        logger.error("[getOtherMembersOnQuest] Error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Récupère toute la synergie de guilde pour un Dofus (qui est où)
 */
export async function getGuildSynergyForDofus(
    guildId: string,
    dofusId: string
): Promise<ActionResponse<Record<string, MemberOnQuest[]>>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findFirst({
            where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const internalGuildId = guildConfig.id;

        // Fetch all progress for all quests of this Dofus for all guild members
        const allProgress = await (db as any).playerDofusQuestProgress.findMany({
            where: {
                guildId: internalGuildId,
                quest: { chain: { dofusId } },
                profileId: { not: ctx.profileId }, // Don't include current user
                status: { in: ["IN_PROGRESS", "COMPLETED"] }
            },
            include: {
                profile: {
                    select: {
                        id: true,
                        discordNickname: true,
                        pseudoDofus: true,
                        user: { select: { image: true } }
                    }
                }
            }
        });

        const synergyMap: Record<string, MemberOnQuest[]> = {};
        allProgress.forEach((p: any) => {
            if (!synergyMap[p.questId]) synergyMap[p.questId] = [];
            synergyMap[p.questId].push({
                profileId: p.profile.id,
                pseudo: p.profile.discordNickname || p.profile.pseudoDofus || "Inconnu",
                image: p.profile.user?.image || null,
                status: p.status,
            });
        });

        return { success: true, data: synergyMap };
    } catch (error) {
        logger.error("[getGuildSynergyForDofus] Error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * #148 — Récupère récursivement tous les IDs des quêtes qui dépendent de `questId`
 * (prérequis en aval : toQuest où fromQuestId = questId). Protégé contre les cycles
 * avec un Set visité et une profondeur max. Utilisé pour la cascade de dévalidation :
 * si une quête prérequis passe à NOT_STARTED, toutes ses descendantes se dévalident.
 */
async function getAllDownstreamQuests(questId: string): Promise<string[]> {
    const downstreamIds = new Set<string>();
    let currentLevel = [questId];
    let depth = 0;

    while (currentLevel.length > 0 && depth < 20) {
        depth++;
        const dependants = await (db as any).dofusQuestPrerequisite.findMany({
            where: { fromQuestId: { in: currentLevel } },
            select: { toQuestId: true },
        });

        const nextLevel: string[] = [];
        for (const p of dependants) {
            if (p.toQuestId && !downstreamIds.has(p.toQuestId)) {
                downstreamIds.add(p.toQuestId);
                nextLevel.push(p.toQuestId);
            }
        }
        currentLevel = nextLevel;
    }

    return Array.from(downstreamIds);
}

/**
 * #112 — Recalcule et persiste le pourcentage d'avancement pour un Dofus donné.
 */
async function refreshDofusCompletionPercent(
    profileId: string,
    guildConfigId: string,
    dofusId: string,
    characterName: string
) {
    const allEntries = await (db as any).dofusQuestEntry.findMany({
        where: { chain: { dofusId }, isOptional: false, entryKind: QUEST_KIND },
        select: { id: true, weight: true },
    });
    const entryIds = allEntries.map((e: any) => e.id);
    if (entryIds.length === 0) return;

    const doneEntries = await (db as any).playerDofusQuestProgress.findMany({
        where: { profileId, questId: { in: entryIds }, status: "COMPLETED", characterName },
        select: { questId: true },
    });
    const doneIds = new Set(doneEntries.map((e: any) => e.questId));
    const totalWeight = allEntries.reduce((s: number, e: any) => s + (e.weight ?? 1), 0);
    const doneWeight = allEntries
        .filter((e: any) => doneIds.has(e.id))
        .reduce((s: number, e: any) => s + (e.weight ?? 1), 0);
    const completionPercent = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;
    // Chantier N (lot N-2a) : un Dofus **complété** s'annonce **une seule fois** — on mesure la
    // transition (avant : < 100 %, après : 100 %) en lisant l'ancien pourcentage avant l'écriture.
    // L'`entityId` porte le triptyque complet : un même Dofus peut être validé sur 2 personnages.
    const previous = await (db as any).playerDofusProgress.findUnique({
        where: { profileId_dofusId_characterName: { profileId, dofusId, characterName } },
        select: { completionPercent: true },
    });
    await (db as any).playerDofusProgress.upsert({
        where: { profileId_dofusId_characterName: { profileId, dofusId, characterName } },
        update: { completionPercent },
        create: { profileId, guildId: guildConfigId, dofusId, completionPercent, characterName },
    });

    if (completionPercent === 100 && (previous?.completionPercent ?? 0) < 100) {
        const dofus = await (db as any).dofusItem.findUnique({
            where: { id: dofusId },
            select: { name: true, localImageUrl: true, imageUrl: true },
        });
        await emitGuildActivity({
            guildId: guildConfigId,
            profileId,
            kind: "dofus",
            entityId: `${dofusId}:${profileId}:${characterName}`,
            detail: dofus?.name ?? null,
            // Asset de l'objet annoncé : l'icône locale du Dofus (repli sur la distante siphonnée
            // par le proxy) — la bulle montre **quel** Dofus vient d'être validé.
            imageUrl: dofus?.localImageUrl ?? dofus?.imageUrl ?? null,
            imageKind: "DOFUS",
        });
    }
}

// ─── MUTATIONS ───────────────────────────────────────────────────────────────

type DofusDexPrereqGraph = {
    rules: Array<{ entryId: string; prereqs: DofusPrereqRule | null; dofusId: string | null }>;
    ruleByEntryId: Map<string, DofusPrereqRule>;
    questIdByEntryId: Map<string, number>;
};

/**
 * Graphe des prérequis entre quêtes des chaînes DofusDex officielles.
 * Les cibles sont résolues par `dofusdbId` (ids client `Qf`) ; l'ordre est
 * déterministe et la complétion est aussi vérifiée par id client (toutes copies
 * d'une même quête dans les différentes trames Dofus comptent).
 */
async function loadDofusDexPrereqGraph(): Promise<DofusDexPrereqGraph> {
    const rows: any[] = await (db as any).dofusQuestEntry.findMany({
        where: { chain: { sectionType: { startsWith: "DOFUSDEX_" } } },
        select: {
            id: true,
            dofusdbId: true,
            entryKind: true,
            questType: true,
            requirements: true,
            chain: { select: { dofusId: true } },
        },
    });
    rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const entryIdByQuestId = new Map<number, string>();
    const questIdByEntryId = new Map<string, number>();
    for (const row of rows) {
        if (row.entryKind !== QUEST_KIND || row.questType === "NPC") continue;
        if (typeof row.dofusdbId !== "number") continue;
        questIdByEntryId.set(row.id, row.dofusdbId);
        if (!entryIdByQuestId.has(row.dofusdbId)) {
            entryIdByQuestId.set(row.dofusdbId, row.id);
        }
    }
    const ruleByEntryId = new Map<string, DofusPrereqRule>();
    const rules = rows.map((row) => {
        const stored = readStoredQuestPrereqs(row.requirements);
        const prereqs = stored
            ? resolveStoredPrereqs(stored, (questId) => entryIdByQuestId.get(questId) ?? null)
            : null;
        if (prereqs) ruleByEntryId.set(row.id, prereqs);
        return { entryId: row.id, prereqs, dofusId: row.chain?.dofusId ?? null };
    });
    return { rules, ruleByEntryId, questIdByEntryId };
}

/**
 * Bascule l'état d'une quête (NOT_STARTED → COMPLETED, etc.)
 */
export async function toggleQuestStatus(
    guildId: string,
    questEntryId: string,
    newStatus: DofusQuestStatus,
    characterName: string = "PRINCIPAL"
): Promise<{ success: boolean; error?: string }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };
    if (!ctx.profileId) return { success: false, error: "Profil introuvable" };

    // #55 — rate-limit bascule quêtes (60/min — aligné sur les mutations guide).
    // L'id utilisateur vient du contexte (ctx.id = session.user.id).
    const rateLimitResult = await rateLimit(`quest:toggle:${ctx.id}:${guildId}`, 60, 60_000);
    if (!rateLimitResult.success) {
        return { success: false, error: "Trop de changements, réessaie dans une minute." };
    }

    // Resolve internal guild ID
    const guildConfig = await (db as any).guildConfig.findFirst({
        where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
        select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    try {
        const prereqGraph = await loadDofusDexPrereqGraph();
        const progressRows: any[] = await (db as any).playerDofusQuestProgress.findMany({
            where: { profileId: ctx.profileId, characterName },
            select: { questId: true, status: true },
        });
        const completedIds = new Set<string>(
            progressRows.filter((row) => row.status === "COMPLETED").map((row) => row.questId),
        );
        const inProgressIds = new Set<string>(
            progressRows.filter((row) => row.status === "IN_PROGRESS").map((row) => row.questId),
        );
        const completedQuestIds = new Set<number>();
        for (const id of completedIds) {
            const questId = prereqGraph.questIdByEntryId.get(id);
            if (typeof questId === "number") completedQuestIds.add(questId);
        }

        // Verrou de prérequis : une quête bloquée ne peut être ni validée ni marquée « ici ».
        // (Remplace l'ancienne complétion automatique en amont, qui contournait le verrou.)
        const prereqRule = prereqGraph.ruleByEntryId.get(questEntryId);
        if (prereqRule && (newStatus === "COMPLETED" || newStatus === "IN_PROGRESS")) {
            const evaluation = evaluateQuestPrereqs(
                prereqRule,
                completedIds,
                questEntryId,
                completedQuestIds,
            );
            if (evaluation.blocked) {
                const labels = [
                    ...evaluation.missingAnd.map((ref) => ref.name),
                    ...evaluation.missingOr.map((group) => group.map((ref) => ref.name).join(" ou ")),
                ];
                const detail = labels.slice(0, 6).join(", ");
                const suffix = labels.length > 6 ? ` (+${labels.length - 6})` : "";
                return {
                    success: false,
                    error:
                        newStatus === "IN_PROGRESS"
                            ? `Prérequis non terminés — impossible de poser un repère. À terminer avant : ${detail}${suffix}`
                            : `Prérequis non validés : ${detail}${suffix}`,
                };
            }
        }

        await (db as any).playerDofusQuestProgress.upsert({
            where: {
                profileId_questId_characterName: {
                    profileId: ctx.profileId,
                    questId: questEntryId,
                    characterName,
                },
            },
            update: {
                status: newStatus,
                completedAt: newStatus === "COMPLETED" ? new Date() : null,
            },
            create: {
                profileId: ctx.profileId,
                guildId: guildConfig.id,
                questId: questEntryId,
                characterName,
                status: newStatus,
                completedAt: newStatus === "COMPLETED" ? new Date() : null,
            },
        });

        // Dofus impactés à rafraîchir (upstream / downstream / bloc)
        const affectedDofusIds = new Set<string>();

        // #148 — « JE SUIS ICI » : un SEUL repère IN_PROGRESS par bloc (section).
        // Poser un repère sur une quête retire automatiquement le repère posé sur les
        // autres quêtes du même bloc, pour ce personnage.
        if (newStatus === "IN_PROGRESS" && ctx.profileId) {
            try {
                const questEntry = await (db as any).dofusQuestEntry.findUnique({
                    where: { id: questEntryId },
                    select: { chainId: true },
                });
                if (questEntry?.chainId) {
                    const sameBlockInProgress = await (db as any).playerDofusQuestProgress.findMany({
                        where: {
                            profileId: ctx.profileId,
                            characterName,
                            status: "IN_PROGRESS",
                            quest: { chainId: questEntry.chainId },
                        },
                        select: { questId: true },
                    });
                    const others = sameBlockInProgress
                        .map((p: any) => p.questId)
                        .filter((id: string) => id !== questEntryId);
                    if (others.length > 0) {
                        await (db as any).playerDofusQuestProgress.updateMany({
                            where: {
                                profileId: ctx.profileId,
                                characterName,
                                questId: { in: others },
                            },
                            data: { status: "NOT_STARTED", completedAt: null },
                        });
                    }
                }
            } catch (err) {
                logger.error("[toggleQuestStatus] single IN_PROGRESS per block failed:", { error: err });
            }
        }

        // #148 — Cascade de DÉVALIDATION : retirer la coche d'une quête prérequis
        // dévalide toutes les quêtes complétées qui deviennent bloquées.
        if (newStatus === "NOT_STARTED" && ctx.profileId) {
            try {
                const legacyDownstreamIds = await getAllDownstreamQuests(questEntryId);
                const metadataDownstreamIds = cascadeBlockedDependents(
                    prereqGraph.rules,
                    completedIds,
                    questEntryId,
                    inProgressIds,
                    prereqGraph.questIdByEntryId,
                );
                const downstreamIds = [
                    ...new Set([...legacyDownstreamIds, ...metadataDownstreamIds]),
                ].filter((id) => id !== questEntryId);
                if (downstreamIds.length > 0) {
                    await (db as any).playerDofusQuestProgress.updateMany({
                        where: {
                            profileId: ctx.profileId,
                            characterName,
                            questId: { in: downstreamIds },
                        },
                        data: { status: "NOT_STARTED", completedAt: null },
                    });
                    const depQuests = await (db as any).dofusQuestEntry.findMany({
                        where: { id: { in: downstreamIds } },
                        select: { chain: { select: { dofusId: true } } },
                    });
                    for (const dq of depQuests) {
                        if (dq?.chain?.dofusId) affectedDofusIds.add(dq.chain.dofusId);
                    }
                }
            } catch (err) {
                logger.error("[toggleQuestStatus] downstream cascade failed:", { error: err });
            }
        }

        // V3: Refresh completionPercent cache on PlayerDofusProgress
        // Find which Dofus this quest belongs to and recompute
        try {
            const questEntry = await (db as any).dofusQuestEntry.findUnique({
                where: { id: questEntryId },
                select: { chain: { select: { dofusId: true, dofus: { select: { slug: true } } } } },
            });
            const dofusId = questEntry?.chain?.dofusId;
            if (dofusId) {
                affectedDofusIds.add(dofusId);
            }

            if (ctx.profileId) {
                for (const dId of affectedDofusIds) {
                    await refreshDofusCompletionPercent(ctx.profileId, guildConfig.id, dId, characterName);
                }
            }
        } catch (e) {
            // Non-blocking: cache refresh failure should not break the toggle
            logger.error("[toggleQuestStatus] completionPercent refresh failed:", { error: e });
        }

        // Temps réel (#37 suite) : broadcast « quête basculée » (best-effort, fail-closed).
        // Les autres membres de la page par-Dofus rafraîchissent leur synergie en live.
        try {
            const slugEntry = await (db as any).dofusQuestEntry.findUnique({
                where: { id: questEntryId },
                select: { chain: { select: { dofus: { select: { slug: true } } } } },
            });
            const dofusSlug = slugEntry?.chain?.dofus?.slug;
            if (dofusSlug) {
                await publishDofusEvent(guildId, dofusSlug, {
                    type: "quest:status",
                    profileId: ctx.profileId,
                    userName: ctx.pseudoDofus || ctx.name || "Membre",
                    userAvatar: ctx.image || undefined,
                    questId: questEntryId,
                    status: newStatus,
                });
            }
        } catch (err) {
            logger.warn("[toggleQuestStatus] publish temps réel échoué (non bloquant)", { error: err });
        }

        revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
        return { success: true };
    } catch (error) {
        logger.error("[dofus-quest-actions] toggleQuestStatus error:", { error });
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Marque un Dofus comme obtenu (ou non)
 */
export async function toggleDofusObtained(
    guildId: string,
    dofusId: string,
    obtained: boolean,
    characterName: string = "PRINCIPAL",
    syncAllMules: boolean = false
): Promise<{ success: boolean; error?: string }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };
    if (!ctx.profileId) return { success: false, error: "Profil introuvable" };

    const guildConfig = await (db as any).guildConfig.findFirst({
        where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
        select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    try {
        const dofusItem = await (db as any).dofusItem.findUnique({
            where: { id: dofusId },
            select: { slug: true },
        });

        let charactersToUpdate = [characterName];
        if (syncAllMules) {
            const profile = await db.userProfile.findUnique({
                where: { id: ctx.profileId },
                select: { altPseudos: true }
            });
            const altPseudosList = Array.isArray(profile?.altPseudos) ? (profile.altPseudos as any[]) : [];
            const muleNames = altPseudosList.map(m => typeof m === 'string' ? m : m.pseudo).filter(Boolean);
            charactersToUpdate = Array.from(new Set(["PRINCIPAL", ...muleNames]));
        }

        for (const charName of charactersToUpdate) {
            let notesUpdate: string | null | undefined = undefined;
            if (obtained) {
                if (dofusItem?.slug === "dokille") {
                    notesUpdate = `KROKILLES:${JSON.stringify(ALL_KROKILLE_MONSTERS)}`;
                } else if (dofusItem?.slug === "dolmanax") {
                    notesUpdate = "PAGES:365";
                }
            } else {
                if (dofusItem?.slug === "dokille" || dofusItem?.slug === "dolmanax") {
                    notesUpdate = null;
                }
            }

            await (db as any).playerDofusProgress.upsert({
                where: {
                    profileId_dofusId_characterName: {
                        profileId: ctx.profileId,
                        dofusId,
                        characterName: charName,
                    },
                },
                update: {
                    isObtained: obtained,
                    obtainedAt: obtained ? new Date() : null,
                    completionPercent: obtained ? 100 : 0,
                    ...(notesUpdate !== undefined ? { notes: notesUpdate } : {}),
                },
                create: {
                    profileId: ctx.profileId,
                    guildId: guildConfig.id,
                    dofusId,
                    characterName: charName,
                    isObtained: obtained,
                    obtainedAt: obtained ? new Date() : null,
                    completionPercent: obtained ? 100 : 0,
                    notes: notesUpdate ?? null,
                },
            });

            // Mettre à jour toutes les quêtes de la chaîne
            const chains = await (db as any).dofusQuestChain.findMany({
                where: { dofusId },
                include: { entries: { select: { id: true } } },
            });
            const allEntryIds = chains.flatMap((c: any) => c.entries.map((e: any) => e.id));

            if (allEntryIds.length > 0) {
                const targetStatus = obtained ? "COMPLETED" : "NOT_STARTED";
                const targetCompletedAt = obtained ? new Date() : null;

                await db.$transaction(
                    allEntryIds.map((questId: string) =>
                        (db as any).playerDofusQuestProgress.upsert({
                            where: {
                                profileId_questId_characterName: { 
                                    profileId: ctx.profileId!, 
                                    questId,
                                    characterName: charName 
                                },
                            },
                            update: { status: targetStatus, completedAt: targetCompletedAt },
                            create: {
                                profileId: ctx.profileId!,
                                guildId: guildConfig.id,
                                questId,
                                characterName: charName,
                                status: targetStatus,
                                completedAt: targetCompletedAt,
                            },
                        })
                    )
                );
            }
        }

        revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
        return { success: true };
    } catch (error) {
        logger.error("[dofus-quest-actions] toggleDofusObtained error:", { error });
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Met à jour le nombre de pages récoltées pour le Dolmanax (0-365)
 */
export async function updateDolmanaxProgress(
    guildId: string,
    dofusId: string,
    pages: number,
    characterName: string = "PRINCIPAL"
): Promise<ActionResponse> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.profileId) return { success: false, error: "Profil introuvable" };

    const guildConfig = await (db as any).guildConfig.findFirst({
        where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
        select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    try {
        const isDone = pages >= 365;
        const percent = Math.min(100, Math.round((pages / 365) * 100));
        const notes = `PAGES:${pages}`;
        
        await (db as any).playerDofusProgress.upsert({
            where: {
                profileId_dofusId_characterName: {
                    profileId: ctx.profileId,
                    dofusId,
                    characterName,
                },
            },
            update: { completionPercent: percent, isObtained: isDone, notes },
            create: {
                profileId: ctx.profileId,
                guildId: guildConfig.id,
                dofusId,
                characterName,
                completionPercent: percent,
                isObtained: isDone,
                notes
            },
        });

        if (isDone) {
            const chains = await (db as any).dofusQuestChain.findMany({
                where: { dofusId },
                include: { entries: { select: { id: true } } },
            });
            const allEntryIds = chains.flatMap((c: any) => c.entries.map((e: any) => e.id));

            if (allEntryIds.length > 0) {
                await db.$transaction(
                    allEntryIds.map((questId: string) =>
                        (db as any).playerDofusQuestProgress.upsert({
                            where: {
                                profileId_questId_characterName: { 
                                    profileId: ctx.profileId!, 
                                    questId,
                                    characterName 
                                },
                            },
                            update: { status: "COMPLETED", completedAt: new Date() },
                            create: {
                                profileId: ctx.profileId!,
                                guildId: guildConfig.id,
                                questId,
                                characterName,
                                status: "COMPLETED",
                                completedAt: new Date(),
                            },
                        })
                    )
                );
            }
        }

        revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
        return { success: true };
    } catch (error) {
        logger.error("[updateDolmanaxProgress] error:", { error });
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Met à jour les captures d'archimonstres Krokilles pour le Dokille (0-20)
 */
export async function updateDokilleProgress(
    guildId: string,
    dofusId: string,
    capturedMonsters: string[],
    characterName: string = "PRINCIPAL"
): Promise<ActionResponse> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.profileId) return { success: false, error: "Profil introuvable" };

    const guildConfig = await (db as any).guildConfig.findFirst({
        where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
        select: { id: true },
    });
    if (!guildConfig) return { success: false, error: "Guilde introuvable" };

    try {
        const TOTAL_KROKILLES = 20;
        const uniqueMonsters = [...new Set(capturedMonsters)];
        const count = uniqueMonsters.length;
        const isDone = count >= TOTAL_KROKILLES;
        const percent = Math.min(100, Math.round((count / TOTAL_KROKILLES) * 100));
        const notes = `KROKILLES:${JSON.stringify(uniqueMonsters)}`;
        
        await (db as any).playerDofusProgress.upsert({
            where: {
                profileId_dofusId_characterName: {
                    profileId: ctx.profileId,
                    dofusId,
                    characterName,
                },
            },
            update: { completionPercent: percent, isObtained: isDone, notes },
            create: {
                profileId: ctx.profileId,
                guildId: guildConfig.id,
                dofusId,
                characterName,
                completionPercent: percent,
                isObtained: isDone,
                notes
            },
        });

        // Si 20/20 monstres sont complétés, marquer aussi toutes les quêtes de la chaîne en COMPLETED
        if (isDone) {
            const chains = await (db as any).dofusQuestChain.findMany({
                where: { dofusId },
                include: { entries: { select: { id: true } } },
            });
            const allEntryIds = chains.flatMap((c: any) => c.entries.map((e: any) => e.id));

            if (allEntryIds.length > 0) {
                await db.$transaction(
                    allEntryIds.map((questId: string) =>
                        (db as any).playerDofusQuestProgress.upsert({
                            where: {
                                profileId_questId_characterName: { 
                                    profileId: ctx.profileId!, 
                                    questId,
                                    characterName 
                                },
                            },
                            update: { status: "COMPLETED", completedAt: new Date() },
                            create: {
                                profileId: ctx.profileId!,
                                guildId: guildConfig.id,
                                questId,
                                characterName,
                                status: "COMPLETED",
                                completedAt: new Date(),
                            },
                        })
                    )
                );
            }
        }

        revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
        return { success: true };
    } catch (error) {
        logger.error("[updateDokilleProgress] error:", { error });
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Synchronisation NON DESTRUCTIVE des données Dofus depuis les JSON compilés (L3).
 * Dry-run par défaut, `apply: true` explicite : transaction, plafond, audit.
 * Aucune suppression ; ne touche jamais PlayerDofusQuestProgress.
 * RBAC : super-admin OU brique `game-data-quetes`.
 */
const SyncDofusSchema = z.object({
    apply: z.boolean().optional(),
    dofusSlug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).nullable().optional(),
}).strict();

export async function syncDofusFromCompiled(
    input: z.input<typeof SyncDofusSchema> = {},
): Promise<ActionResponse<DofusSyncReport>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const allowed = (await isSuperAdmin()) || (await canAccessBrick("game-data-quetes"));
    if (!allowed) return { success: false, error: "Accès refusé" };

    const parsed = SyncDofusSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Paramètres invalides" };

    const limited = await rateLimit(`dofus:sync:${session.user.id}`, 5, 60_000);
    if (!limited.success) return { success: false, error: "Trop de synchronisations. Réessayez dans une minute." };

    const apply = parsed.data.apply === true;
    try {
        const report = await runDofusSync({ apply, dofusSlug: parsed.data.dofusSlug ?? null });
        if (apply) {
            await createGodAuditLog({
                action: "GOD_DOFUSDEX_SYNC",
                targetType: "DATA_SYNC",
                metadata: {
                    op: "dofus-sync-compiled",
                    dofusSlug: parsed.data.dofusSlug ?? null,
                    itemsCreated: report.items.created,
                    itemsUpdated: report.items.updated,
                    chainsCreated: report.chains.created,
                    chainsUpdated: report.chains.updated,
                    entriesCreated: report.entries.created,
                    entriesUpdated: report.entries.updated,
                    entriesMoved: report.entries.moved,
                    entriesAbsent: report.entries.absent,
                    operations: report.operations,
                },
            });
            revalidatePath("/god/quetes-dofus");
            revalidatePath("/dashboard", "layout");
        }
        return { success: true, data: report };
    } catch (error) {
        const message = error instanceof DofusSyncValidationError
            ? error.message
            : "Erreur lors de la synchronisation Dofus";
        logger.error("[syncDofusFromCompiled] error:", { error });
        return { success: false, error: message };
    }
}

/**
 * Compatibilité God / seed-v3 : ancien nom, désormais NON destructif (apply explicite).
 */
export async function seedDofusData(guildId: string): Promise<{
    success: boolean;
    error?: string;
    message?: string;
}> {
    const res = await syncDofusFromCompiled({ apply: true });
    if (!res.success || !res.data) {
        return { success: false, error: res.error ?? "Synchronisation impossible" };
    }
    revalidatePath(`/dashboard/${guildId}/quetes-dofus`, "layout");
    return {
        success: true,
        message: `✅ ${formatDofusSyncReport(res.data)}`,
    };
}

/**
 * V3: Récupère les dépendances entre Dofus (graphe de prérequis)
 * Ex: Sylvestre → [Dom de Pin, Ocre, Ivoire, ...]
 */
export async function getDofusRequirements(
    guildId: string,
    dofusSlug?: string
): Promise<ActionResponse<{ fromSlug: string; toSlug: string; toName: string; toColor: string | null; notes: string | null }[]>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const where = dofusSlug
            ? { fromDofus: { slug: dofusSlug } }
            : {};

        const requirements = await (db as any).dofusRequirement.findMany({
            where,
            include: {
                fromDofus: { select: { slug: true } },
                toDofus: { select: { slug: true, name: true, color: true } },
            },
        });

        return {
            success: true,
            data: requirements.map((r: any) => ({
                fromSlug: r.fromDofus.slug,
                toSlug: r.toDofus.slug,
                toName: r.toDofus.name,
                toColor: r.toDofus.color,
                notes: r.notes,
            })),
        };
    } catch (error) {
        logger.error("[getDofusRequirements] error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * V3: Seed des dépendances entre Dofus (admin uniquement)
 * À appeler après seedDofusData si tu veux injecter les RequirementEdges
 */
export async function seedDofusRequirements(guildId: string): Promise<ActionResponse<{ count: number }>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isSuperAdmin && !ctx.isAdmin) return { success: false, error: "Admin uniquement" };

    // Relations connues : qui requiert qui
    const requirements: { from: string; to: string; notes?: string }[] = [
        // Sylvestre requiert
        { from: "sylvestre", to: "dom-de-pin", notes: "Prérequis direct Sylvestre" },
        { from: "sylvestre", to: "ocre", notes: "Prérequis Sylvestre via primordiaux" },
        { from: "sylvestre", to: "ivoire", notes: "Prérequis Sylvestre via primordiaux" },
        { from: "sylvestre", to: "ebene", notes: "Prérequis Sylvestre via primordiaux" },
        { from: "sylvestre", to: "turquoise", notes: "Prérequis Sylvestre" },
        { from: "sylvestre", to: "emeraude", notes: "Prérequis Sylvestre" },
        { from: "sylvestre", to: "pourpre", notes: "Prérequis Sylvestre" },
        // Ocre requiert (les 3 autres séries de quêtes)
        { from: "ocre", to: "turquoise", notes: "Arc quête Ocre : Bleu Turquoise" },
        { from: "ocre", to: "emeraude", notes: "Arc quête Ocre : Vert Émeraude" },
        { from: "ocre", to: "pourpre", notes: "Arc quête Ocre : Pourpre Profond" },
    ];

    try {
        let count = 0;
        for (const req of requirements) {
            const fromDofus = await (db as any).dofusItem.findUnique({ where: { slug: req.from }, select: { id: true } });
            const toDofus = await (db as any).dofusItem.findUnique({ where: { slug: req.to }, select: { id: true } });
            if (!fromDofus || !toDofus) continue;

            await (db as any).dofusRequirement.upsert({
                where: { fromDofusId_toDofusId: { fromDofusId: fromDofus.id, toDofusId: toDofus.id } },
                update: { notes: req.notes ?? null },
                create: { fromDofusId: fromDofus.id, toDofusId: toDofus.id, notes: req.notes ?? null },
            });
            count++;
        }
        return { success: true, data: { count } };
    } catch (error) {
        logger.error("[seedDofusRequirements] error:", { error });
        return { success: false, error: `Erreur: ${(error as Error).message}` };
    }
}

// ── Heatmap types ─────────────────────────────────────────────────────────────

export type HeatmapMember = {
    profileId: string;
    pseudo: string;
    image: string | null;
    completedCount: number;
    totalCount: number;
    completionPercent: number;
    statusMap: Record<string, string>;
};

export type HeatmapEntry = {
    id: string;
    name: string;
    questType: string;
    isDungeon: boolean;
    isOptional: boolean;
    stepOrder: number;
    weight: number;
    sectionType: string;
    sectionName: string;
};

export type GuildHeatmapData = {
    entries: HeatmapEntry[];
    members: HeatmapMember[];
};

/**
 * V3 — Heatmap membres × étapes pour un Dofus spécifique
 */
export async function getGuildHeatmapForDofus(
    guildId: string,
    dofusSlug: string
): Promise<ActionResponse<GuildHeatmapData>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };
    if (!ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findFirst({
            where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const internalGuildId: string = guildConfig.id;

        // 1. Dofus + ses chaînes + entrées non-optionnelles
        const dofusItem = await (db as any).dofusItem.findUnique({
            where: { slug: dofusSlug },
            include: {
                questChains: {
                    orderBy: { chainOrder: "asc" },
                    include: {
                        entries: {
                            where: { isOptional: false },
                            orderBy: { stepOrder: "asc" },
                            select: {
                                id: true,
                                name: true,
                                questType: true,
                                isDungeon: true,
                                isOptional: true,
                                stepOrder: true,
                                weight: true,
                            },
                        },
                    },
                },
            },
        });
        if (!dofusItem) return { success: false, error: "Dofus introuvable" };

        const entries: HeatmapEntry[] = (dofusItem.questChains as any[]).flatMap(
            (chain: { sectionType: string; sectionName: string; entries: any[] }) =>
                chain.entries.map((e: any) => ({
                    id: e.id as string,
                    name: e.name as string,
                    questType: e.questType as string,
                    isDungeon: Boolean(e.isDungeon),
                    isOptional: Boolean(e.isOptional),
                    stepOrder: Number(e.stepOrder),
                    weight: Number(e.weight ?? 1),
                    sectionType: chain.sectionType,
                    sectionName: chain.sectionName,
                }))
        );

        if (entries.length === 0) return { success: true, data: { entries: [], members: [] } };

        const entryIds = entries.map((e) => e.id);

        // 2. Membres actifs de la guilde
        const profiles = await db.userProfile.findMany({
            where: { guildId: internalGuildId, status: "ACTIVE" },
            select: {
                id: true,
                discordNickname: true,
                pseudoDofus: true,
                user: { select: { image: true } },
            },
            orderBy: { discordNickname: "asc" },
            take: 40,
        });

        // 3. Progression de tous ces membres sur ces entrées
        const allProgress = await (db as any).playerDofusQuestProgress.findMany({
            where: {
                questId: { in: entryIds },
                profileId: { in: profiles.map((p: any) => p.id) },
            },
            select: { profileId: true, questId: true, status: true },
        });

        // 4. Map profileId → { questId → status }
        const progressByMember = new Map<string, Record<string, string>>();
        for (const p of allProgress as { profileId: string; questId: string; status: string }[]) {
            if (!progressByMember.has(p.profileId)) progressByMember.set(p.profileId, {});
            progressByMember.get(p.profileId)![p.questId] = p.status;
        }

        const totalWeight = entries.reduce((s, e) => s + e.weight, 0);

        const members: HeatmapMember[] = (profiles as any[])
            .map((p: any) => {
                const statusMap = progressByMember.get(p.id as string) ?? {};
                const completedCount = entryIds.filter((id) => statusMap[id] === "COMPLETED").length;
                const doneWeight = entries
                    .filter((e) => statusMap[e.id] === "COMPLETED")
                    .reduce((s, e) => s + e.weight, 0);
                return {
                    profileId: p.id as string,
                    pseudo: (p.discordNickname || p.pseudoDofus || "Inconnu") as string,
                    image: (p.user?.image ?? null) as string | null,
                    completedCount,
                    totalCount: entryIds.length,
                    completionPercent: totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0,
                    statusMap,
                };
            })
            .sort((a, b) => b.completionPercent - a.completionPercent);

        return { success: true, data: { entries, members } };
    } catch (error) {
        logger.error("[getGuildHeatmapForDofus] error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Récupère TOUS les IDs de quêtes terminées par l'utilisateur (ID internes + DofusDB IDs)
 */
export async function getUserCompletedQuestIds(
    guildId: string,
    characterName: string = "PRINCIPAL"
): Promise<ActionResponse<string[]>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated) return { success: false, error: "Non authentifié" };

    try {
        const progress = await (db as any).playerDofusQuestProgress.findMany({
            where: {
                profileId: ctx.profileId,
                status: "COMPLETED",
                characterName
            },
            include: {
                quest: { select: { dofusdbId: true } }
            }
        });

        const ids = new Set<string>();
        progress.forEach((p: any) => {
            ids.add(p.questId);
            if (p.quest.dofusdbId) ids.add(String(p.quest.dofusdbId));
        });

        return { success: true, data: Array.from(ids) };
    } catch (error) {
        logger.error("[getUserCompletedQuestIds] error:", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Chantier #68 — Icône du bloc d'en-tête des pages quêtes par Dofus (choix God).
 * Retourne toujours une valeur sûre (fail-closed : "serie-de-quete").
 */
export async function getDofusQuestHeaderIcon(): Promise<"serie-de-quete" | "icone-succes"> {
    try {
        const platform = await db.platformConfig.findUnique({
            where: { id: "singleton" },
            select: { dofusQuestHeaderIcon: true },
        });
        return platform?.dofusQuestHeaderIcon === "icone-succes" ? "icone-succes" : "serie-de-quete";
    } catch (error) {
        logger.error("[getDofusQuestHeaderIcon] error:", { error });
        return "serie-de-quete";
    }
}

/**
 * getLinkedQuests — Quêtes liées à un donjon (module Dofus + Rush Sylvestre) + statut par membre de la guilde.
 * Scopé par guilde (multi-tenant, `guildId` interne) — compatible inter-guilde (#46bis).
 */
export async function getLinkedQuests(
    guildId: string,
    dungeonName: string,
    bossName: string,
    dungeonDofusdbId?: number | null
): Promise<ActionResponse<{
    quests: {
        id: string;
        name: string;
        isDungeon: boolean;
        stepOrder: number;
        zone: string | null;
        chainName: string | null;
        dofusName: string | null;
        dofusSlug: string | null;
        dofusImageUrl: string | null;
        dofusSuccessName: string | null;
        /** Id client de la quête : sert au lien profond `?entry=&qid=` vers la trame Dofus. */
        dofusdbId: number | null;
        level: number | null;
        npcName: string | null;
        coords: unknown;
        objectives: unknown[];
        isRush: boolean;
        myStatus: string;
        guildCompleted: number;
        guildInProgress: number;
        memberCount: number;
        members: {
            profileId: string;
            pseudo: string;
            avatarUrl: string | null;
            dofusClass: string | null;
            status: "COMPLETED" | "IN_PROGRESS";
        }[];
    }[];
    rushActive: { pseudoDofus: string; dofusClass: string | null; milestoneId: string | null }[];
}>> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await db.guildConfig.findFirst({
            where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
            select: { id: true },
        });
        const internalGuildId = guildConfig?.id;
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

        const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
        const dn = norm(dungeonName || "");
        const bn = norm(bossName || "");

        const all = await db.dofusQuestEntry.findMany({
            include: {
                chain: {
                    select: {
                        sectionName: true,
                        sectionType: true,
                        dofus: { select: { name: true, nameShort: true, imageUrl: true, successName: true, slug: true } },
                    },
                },
            },
        });

        const linked = all.filter((e: any) => {
            if (dungeonDofusdbId && e.dofusdbId && e.dofusdbId === dungeonDofusdbId) return true;
            if (e.isDungeon) {
                const en = norm(e.name || "");
                if (en && dn && (en === dn || en.includes(dn) || dn.includes(en))) return true;
                if (en && bn && (en === bn || en.includes(bn) || bn.includes(en))) return true;
            }
            if (Array.isArray(e.dungeonsRequired) && e.dungeonsRequired.length > 0) {
                return e.dungeonsRequired.some((dr: any) =>
                    (dungeonDofusdbId && dr.id === dungeonDofusdbId) ||
                    (dn && norm(dr.name || "") === dn)
                );
            }
            return false;
        });

        if (linked.length === 0) {
            return { success: true, data: { quests: [], rushActive: [] } };
        }

        const questIds = linked.map((q) => q.id);

        const progress = await db.playerDofusQuestProgress.findMany({
            where: { guildId: internalGuildId, questId: { in: questIds } },
            select: {
                questId: true,
                status: true,
                profileId: true,
                profile: {
                    select: {
                        pseudoDofus: true,
                        classe: true,
                        user: { select: { name: true, image: true } },
                    },
                },
            },
        });

        const memberCount = await db.userProfile.count({
            where: { guildId: internalGuildId, status: "ACTIVE" },
        });

        const quests = linked.map((q: any) => {
            const mine = progress.find((p: any) => p.profileId === ctx.profileId && p.questId === q.id);
            const questProgress = progress.filter((p: any) => p.questId === q.id);

            // Déduplication stricte par profil unique (COMPLETED prioritaire sur IN_PROGRESS)
            const uniqueProfileMap = new Map<string, {
                profileId: string;
                pseudo: string;
                avatarUrl: string | null;
                dofusClass: string | null;
                status: "COMPLETED" | "IN_PROGRESS";
            }>();

            for (const p of questProgress) {
                if (!p.profileId || (p.status !== "COMPLETED" && p.status !== "IN_PROGRESS")) continue;
                const existing = uniqueProfileMap.get(p.profileId);
                if (!existing || (existing.status !== "COMPLETED" && p.status === "COMPLETED")) {
                    uniqueProfileMap.set(p.profileId, {
                        profileId: p.profileId,
                        pseudo: p.profile?.pseudoDofus || p.profile?.user?.name || "Membre",
                        avatarUrl: p.profile?.user?.image || null,
                        dofusClass: p.profile?.classe || null,
                        status: p.status as "COMPLETED" | "IN_PROGRESS",
                    });
                }
            }

            const members = Array.from(uniqueProfileMap.values());
            const guildCompleted = members.filter((m) => m.status === "COMPLETED").length;
            const guildInProgress = members.filter((m) => m.status === "IN_PROGRESS").length;

            return {
                id: q.id,
                name: q.name,
                isDungeon: !!q.isDungeon,
                stepOrder: q.stepOrder,
                zone: q.zone ?? null,
                chainName: q.chain?.sectionName ?? null,
                dofusName: q.chain?.dofus?.name || null,
                dofusSlug: q.chain?.dofus?.slug || null,
                dofusImageUrl: q.chain?.dofus?.imageUrl || null,
                dofusSuccessName: q.chain?.dofus?.successName || null,
                level: q.level ?? null,
                npcName: q.npcName ?? null,
                coords: q.coords ?? null,
                dofusdbId: q.dofusdbId ?? null,
                objectives: Array.isArray(q.objectives) ? q.objectives : [],
                isRush: !!q.isSynergyCandidate || ((q.chain?.sectionType || "").toLowerCase().includes("rush")),
                myStatus: mine?.status ?? "NOT_STARTED",
                guildCompleted,
                guildInProgress,
                memberCount,
                members,
            };
        });

        const rushActive = await db.rushPresence.findMany({
            where: { guildId: internalGuildId, status: { in: ["ACTIVE", "AFK"] } },
            select: { pseudoDofus: true, dofusClass: true, milestoneId: true },
            orderBy: { lastActivity: "desc" },
        });

        return {
            success: true,
            data: { quests, rushActive: rushActive.map((r) => ({ pseudoDofus: r.pseudoDofus, dofusClass: r.dofusClass, milestoneId: r.milestoneId })) },
        };
    } catch (error) {
        logger.error("[getLinkedQuests] Error:", error);
        return { success: false, error: "Erreur lors du chargement des quêtes liées" };
    }
}
