"use server";

/**
 * Actions du parcours DofusDex : fiche boss en modale, membres d'un jalon/ quête,
 * progression communautaire de la guilde et payload de l'overlay DofusDex.
 *
 * Toutes les actions sont en lecture seule, authentifiées et cloisonnées par guilde.
 */
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getUserContext } from "@/server/actions/user-actions";
import { readLocalDungeonMonstersDataset } from "@/lib/dungeon-monsters-siphon";
import { isPlayableQuest } from "@/lib/dofus-quest-tree";
import { buildDofusFichePayload } from "@/lib/dofus-fiche";
import { getDofusDetailWithChains } from "@/server/actions/dofus-quest-actions";

const bossFicheSchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        dungeonId: z.string().trim().min(1).max(80).nullable().optional(),
        slug: z.string().trim().min(1).max(140).nullable().optional(),
        fallbackName: z.string().trim().min(1).max(200).nullable().optional(),
    })
    .strict();

const entryMembersSchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        entryId: z.string().trim().min(1).max(80),
    })
    .strict();

const communitySchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        dofusSlug: z.string().trim().min(1).max(100),
    })
    .strict();

const overlayPayloadSchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        dofusSlug: z.string().trim().min(1).max(100),
        character: z.string().trim().min(1).max(80).optional(),
    })
    .strict();

function normalizeName(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

async function resolveGuildConfigId(guildId: string): Promise<string | null> {
    const guildConfig = await (db as any).guildConfig.findFirst({
        where: { OR: [{ id: guildId }, { discordGuildId: guildId }] },
        select: { id: true },
    });
    return guildConfig?.id ?? null;
}

async function requireQuestViewer(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewQuests) return null;
    return ctx;
}

/** Fiche d'un donjon/boss pour la modale in-page (données locales, aucun réseau). */
export async function getDofusBossFiche(input: {
    guildId: string;
    dungeonId?: string | null;
    slug?: string | null;
    fallbackName?: string | null;
}) {
    const parsed = bossFicheSchema.safeParse(input);
    if (!parsed.success) return { success: false as const, error: "Requête invalide" };
    // La fiche boss est une donnée de jeu publique : le guide public / l'overlay public
    // (guildId "public") l'ouvre dans la même modale que le guide interne, sans compte.
    if (parsed.data.guildId !== "public") {
        const ctx = await requireQuestViewer(parsed.data.guildId);
        if (!ctx) return { success: false as const, error: "Accès refusé" };
    }

    try {
        const or: Array<Record<string, unknown>> = [];
        if (parsed.data.dungeonId) or.push({ id: parsed.data.dungeonId });
        if (parsed.data.slug) or.push({ slug: parsed.data.slug });
        if (parsed.data.fallbackName) or.push({ name: parsed.data.fallbackName });
        if (or.length === 0) return { success: false as const, error: "Donjon introuvable" };

        const dungeon = await (db as any).dungeon.findFirst({
            where: { OR: or },
            select: {
                id: true,
                slug: true,
                name: true,
                bossName: true,
                level: true,
                imageUrl: true,
                dofusdbId: true,
            },
        });
        if (!dungeon) return { success: false as const, error: "Donjon introuvable" };

        const dataset = readLocalDungeonMonstersDataset();
        const dungeonNorm = normalizeName(dungeon.name);
        const catalogDungeon = dataset?.dungeons.find((candidate) => {
            if (dungeon.dofusdbId && candidate.id === dungeon.dofusdbId) return true;
            return normalizeName(candidate.name) === dungeonNorm || normalizeName(candidate.cleanName) === dungeonNorm;
        });

        const bosses: Array<{
            id: number | null;
            name: string;
            imageUrl: string | null;
            level: number | null;
        }> = (catalogDungeon?.bosses ?? []).map((boss) => ({
            id: boss.id,
            name: boss.name,
            imageUrl: boss.imageUrl ?? null,
            level: boss.level ?? null,
        }));
        if (bosses.length === 0 && dungeon.bossName) {
            bosses.push({
                id: null,
                name: dungeon.bossName,
                imageUrl: dungeon.imageUrl ?? null,
                level: dungeon.level ?? null,
            });
        }
        const monsters = (catalogDungeon?.monsters ?? []).slice(0, 24).map((monster) => ({
            id: monster.id,
            name: monster.name,
            imageUrl: monster.imageUrl ?? null,
            level: monster.level ?? null,
            isBoss: monster.isBoss === true,
        }));

        return {
            success: true as const,
            data: {
                dungeon: {
                    id: dungeon.id as string,
                    slug: dungeon.slug as string,
                    name: dungeon.name as string,
                    bossName: (dungeon.bossName as string | null) ?? "",
                    level: (dungeon.level as number | null) ?? null,
                    imageUrl: (dungeon.imageUrl as string | null) ?? null,
                },
                bosses,
                monsters,
            },
        };
    } catch (error) {
        logger.error("[dofus-quest-extras] getDofusBossFiche failed", { error });
        return { success: false as const, error: "Erreur serveur" };
    }
}

type ProgressRowWithProfile = {
    questId: string;
    status: string;
    profileId: string;
    profile?: {
        id?: string;
        pseudoDofus?: string | null;
        discordNickname?: string | null;
        classe?: string | null;
        user?: { image?: string | null; name?: string | null } | null;
    } | null;
};

function groupMembersForEntries(
    rows: ProgressRowWithProfile[],
    nameByEntryId: Map<string, string>,
    totalByEntryId: Map<string, number>,
    entryIds: string[],
) {
    const byEntry = new Map<
        string,
        Map<
            string,
            {
                profileId: string;
                pseudo: string;
                classe: string | null;
                avatarUrl: string | null;
                completed: Set<string>;
                inProgress: Set<string>;
                currentQuestName: string | null;
            }
        >
    >();
    for (const row of rows) {
        if (!row.profileId) continue;
        if (row.status !== "COMPLETED" && row.status !== "IN_PROGRESS") continue;
        const entryMap = byEntry.get(row.questId) ?? new Map();
        const profile = row.profile ?? {};
        const existing = entryMap.get(row.profileId) ?? {
            profileId: row.profileId,
            pseudo: profile.pseudoDofus || profile.discordNickname || profile.user?.name || "Membre",
            classe: profile.classe ?? null,
            avatarUrl: profile.user?.image ?? null,
            completed: new Set<string>(),
            inProgress: new Set<string>(),
            currentQuestName: null as string | null,
        };
        if (row.status === "COMPLETED") existing.completed.add(row.questId);
        else {
            existing.inProgress.add(row.questId);
            if (!existing.currentQuestName) {
                existing.currentQuestName = nameByEntryId.get(row.questId) ?? null;
            }
        }
        entryMap.set(row.profileId, existing);
        byEntry.set(row.questId, entryMap);
    }

    return entryIds.map((entryId) => ({
        entryId,
        name: nameByEntryId.get(entryId) ?? "Quête",
        total: totalByEntryId.get(entryId) ?? 1,
        members: Array.from(byEntry.get(entryId)?.values() ?? []).map((member) => {
            const completedCount = Math.min(member.completed.size, totalByEntryId.get(entryId) ?? 1);
            const total = totalByEntryId.get(entryId) ?? 1;
            return {
                profileId: member.profileId,
                pseudo: member.pseudo,
                classe: member.classe,
                avatarUrl: member.avatarUrl,
                completed: completedCount,
                inProgress: member.inProgress.size,
                total,
                percent: total > 0 ? Math.round((completedCount / total) * 100) : 0,
                currentQuestName: member.currentQuestName,
            };
        }),
    }));
}

/** Membres de guilde ayant validé / commencé un jalon (succès) ou une quête. */
export async function getDofusEntryMembers(input: { guildId: string; entryId: string }) {
    const parsed = entryMembersSchema.safeParse(input);
    if (!parsed.success) return { success: false as const, error: "Requête invalide" };
    const ctx = await requireQuestViewer(parsed.data.guildId);
    if (!ctx) return { success: false as const, error: "Accès refusé" };

    try {
        const internalGuildId = await resolveGuildConfigId(parsed.data.guildId);
        if (!internalGuildId) return { success: false as const, error: "Guilde introuvable" };

        const entry: any = await (db as any).dofusQuestEntry.findUnique({
            where: { id: parsed.data.entryId },
            select: {
                id: true,
                name: true,
                entryKind: true,
                questType: true,
                chainId: true,
                chain: { select: { sectionType: true } },
            },
        });
        if (!entry || !String(entry.chain?.sectionType ?? "").startsWith("DOFUSDEX_")) {
            return { success: false as const, error: "Jalon introuvable" };
        }

        let isJalon = false;
        let playable: Array<{ id: string; name: string }> = [];
        if (entry.entryKind === "ACHIEVEMENT") {
            isJalon = true;
            const chainEntries: any[] = await (db as any).dofusQuestEntry.findMany({
                where: { chainId: entry.chainId },
                select: { id: true, name: true, parentEntryId: true, entryKind: true, questType: true },
            });
            const childrenByParent = new Map<string, any[]>();
            for (const candidate of chainEntries) {
                if (!candidate.parentEntryId) continue;
                const list = childrenByParent.get(candidate.parentEntryId) ?? [];
                list.push(candidate);
                childrenByParent.set(candidate.parentEntryId, list);
            }
            const subtree: any[] = [];
            const queue = [entry.id as string];
            const seen = new Set<string>();
            while (queue.length > 0) {
                const current = queue.shift()!;
                if (seen.has(current)) continue;
                seen.add(current);
                for (const child of childrenByParent.get(current) ?? []) {
                    subtree.push(child);
                    queue.push(child.id);
                }
            }
            playable = subtree
                .filter((candidate) => isPlayableQuest(candidate))
                .map((candidate) => ({ id: candidate.id, name: candidate.name }));
        } else if (isPlayableQuest(entry)) {
            playable = [{ id: entry.id, name: entry.name }];
        }

        const playableIds = playable.map((item) => item.id);
        const nameByEntryId = new Map(playable.map((item) => [item.id, item.name]));
        const totalByEntryId = new Map(playableIds.map((id) => [id, playableIds.length]));

        const rows: ProgressRowWithProfile[] = playableIds.length
            ? await (db as any).playerDofusQuestProgress.findMany({
                  where: {
                      guildId: internalGuildId,
                      questId: { in: playableIds },
                      status: { in: ["COMPLETED", "IN_PROGRESS"] },
                  },
                  select: {
                      questId: true,
                      status: true,
                      profileId: true,
                      profile: {
                          select: {
                              id: true,
                              pseudoDofus: true,
                              discordNickname: true,
                              classe: true,
                              user: { select: { image: true, name: true } },
                          },
                      },
                  },
              })
            : [];

        // Un jalon agrège ses quêtes ; une quête simple n'a qu'une entrée.
        const membersMap = new Map<
            string,
            {
                profileId: string;
                pseudo: string;
                classe: string | null;
                avatarUrl: string | null;
                completedSet: Set<string>;
                inProgressSet: Set<string>;
                currentQuestName: string | null;
            }
        >();
        for (const row of rows) {
            if (!row.profileId) continue;
            const profile = row.profile ?? {};
            const existing = membersMap.get(row.profileId) ?? {
                profileId: row.profileId,
                pseudo: profile.pseudoDofus || profile.discordNickname || profile.user?.name || "Membre",
                classe: profile.classe ?? null,
                avatarUrl: profile.user?.image ?? null,
                completedSet: new Set<string>(),
                inProgressSet: new Set<string>(),
                currentQuestName: null as string | null,
            };
            if (row.status === "COMPLETED") existing.completedSet.add(row.questId);
            else {
                existing.inProgressSet.add(row.questId);
                if (!existing.currentQuestName) {
                    existing.currentQuestName = nameByEntryId.get(row.questId) ?? null;
                }
            }
            membersMap.set(row.profileId, existing);
        }

        const total = playableIds.length;
        const members = Array.from(membersMap.values())
            .map((member) => {
                const completed = member.completedSet.size;
                return {
                    profileId: member.profileId,
                    pseudo: member.pseudo,
                    classe: member.classe,
                    avatarUrl: member.avatarUrl,
                    completed,
                    inProgress: member.inProgressSet.size,
                    total,
                    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
                    currentQuestName: member.currentQuestName,
                };
            })
            .sort((a, b) => b.completed - a.completed || a.pseudo.localeCompare(b.pseudo));

        return {
            success: true as const,
            data: {
                entryId: entry.id as string,
                name: entry.name as string,
                isJalon,
                totalQuests: total,
                members,
            },
        };
    } catch (error) {
        logger.error("[dofus-quest-extras] getDofusEntryMembers failed", { error });
        return { success: false as const, error: "Erreur serveur" };
    }
}

async function loadDofusCommunityProgress(guildId: string, dofusSlug: string) {
    const internalGuildId = await resolveGuildConfigId(guildId);
    if (!internalGuildId) return {};
    const item: any = await (db as any).dofusItem.findUnique({
        where: { slug: dofusSlug },
        include: {
            questChains: {
                where: { sectionType: { startsWith: "DOFUSDEX_" } },
                include: {
                    entries: {
                        select: { id: true, name: true, entryKind: true, questType: true },
                    },
                },
            },
        },
    });
    if (!item) return {};
    const entries: Array<{
        id: string;
        name: string;
        entryKind: string | null;
        questType: string | null;
    }> = item.questChains.flatMap((chain: any) => (chain.entries ?? []) as any[]);
    const playable = entries.filter((entry) => isPlayableQuest(entry));
    if (playable.length === 0) return {};
    const ids: string[] = playable.map((entry) => entry.id);
    const rows: ProgressRowWithProfile[] = await (db as any).playerDofusQuestProgress.findMany({
        where: {
            guildId: internalGuildId,
            questId: { in: ids },
            status: { in: ["COMPLETED", "IN_PROGRESS"] },
        },
        select: {
            questId: true,
            status: true,
            profileId: true,
            profile: {
                select: {
                    id: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    classe: true,
                    user: { select: { image: true, name: true } },
                },
            },
        },
    });
    const nameByEntryId = new Map<string, string>(playable.map((entry) => [entry.id, entry.name]));
    const totalByEntryId = new Map<string, number>(ids.map((id) => [id, 1]));
    const grouped = groupMembersForEntries(rows, nameByEntryId, totalByEntryId, ids);

    const byEntryId: Record<
        string,
        Array<{
            profileId: string;
            pseudo: string;
            classe: string | null;
            avatarUrl: string | null;
            status: "COMPLETED" | "IN_PROGRESS";
        }>
    > = {};
    for (const row of grouped) {
        byEntryId[row.entryId] = row.members.map((member) => ({
            profileId: member.profileId,
            pseudo: member.pseudo,
            classe: member.classe,
            avatarUrl: member.avatarUrl,
            status: member.completed > 0 ? ("COMPLETED" as const) : ("IN_PROGRESS" as const),
        }));
    }
    return byEntryId;
}

/** Progression communautaire par quête d'un Dofus (overlay DofusDex). */
export async function getDofusCommunityProgress(input: { guildId: string; dofusSlug: string }) {
    const parsed = communitySchema.safeParse(input);
    if (!parsed.success) return { success: false as const, error: "Requête invalide" };
    const ctx = await requireQuestViewer(parsed.data.guildId);
    if (!ctx) return { success: false as const, error: "Accès refusé" };
    try {
        const byEntryId = await loadDofusCommunityProgress(parsed.data.guildId, parsed.data.dofusSlug);
        return { success: true as const, data: { byEntryId } };
    } catch (error) {
        logger.error("[dofus-quest-extras] getDofusCommunityProgress failed", { error });
        return { success: false as const, error: "Erreur serveur" };
    }
}

/** Payload figé pour l'overlay DofusDex (Document PiP ou popup de secours). */
export async function buildDofusdexOverlayPayload(input: {
    guildId: string;
    dofusSlug: string;
    character?: string;
}) {
    const parsed = overlayPayloadSchema.safeParse(input);
    if (!parsed.success) return { success: false as const, error: "Requête invalide" };
    const ctx = await requireQuestViewer(parsed.data.guildId);
    if (!ctx) return { success: false as const, error: "Accès refusé" };

    try {
        const character = parsed.data.character && parsed.data.character !== "PRINCIPAL"
            ? parsed.data.character
            : "PRINCIPAL";
        const detail = await getDofusDetailWithChains(parsed.data.guildId, parsed.data.dofusSlug, character);
        if (!detail.success || !detail.data) {
            return { success: false as const, error: detail.error || "Dofus introuvable" };
        }
        const { chains, externalEntries } = buildDofusFichePayload({
            dofus: { slug: detail.data.dofus.slug, name: detail.data.dofus.name },
            chains: detail.data.chains as any,
            externalPrereqEntries: (detail.data.externalPrereqEntries ?? []) as any,
        });
        const community = await loadDofusCommunityProgress(parsed.data.guildId, parsed.data.dofusSlug);
        return {
            success: true as const,
            data: {
                guildId: parsed.data.guildId,
                character,
                dofus: {
                    slug: detail.data.dofus.slug,
                    name: detail.data.dofus.name,
                    imageUrl: detail.data.dofus.imageUrl,
                    successName: detail.data.dofus.successName,
                    color: detail.data.dofus.color,
                    levelMin: detail.data.dofus.levelMin,
                    levelMax: detail.data.dofus.levelMax,
                    progressPercent: detail.data.dofus.progressPercent,
                },
                chains,
                externalEntries,
                obtainedDofusSlugs: detail.data.obtainedDofusSlugs ?? {},
                community,
            },
        };
    } catch (error) {
        logger.error("[dofus-quest-extras] buildDofusdexOverlayPayload failed", { error });
        return { success: false as const, error: "Erreur serveur" };
    }
}
