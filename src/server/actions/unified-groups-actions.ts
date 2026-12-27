"use server";
import { logger } from "@/lib/logger";
import { z } from "zod";
import { revalidatePath } from "next/cache";

import { db } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { rateLimit } from "@/lib/ratelimit";
import { canRenameDjGroup, resolveGroupTitle } from "@/lib/dashboard-groups";
import { getUserContext } from "./user-actions";

export type UnifiedGroup = {
    id: string;
    type: "DUNGEON" | "QUEST" | "DREAM";
    title: string;
    level: string | number;
    authorName: string;
    authorImage: string | null;
    participantsCount: number;
    maxMembers: number;
    createdAt: Date;
    imageUrl: string | null;
    status: string;
    /** Le créateur du post (ou le staff) peut renommer un groupe Donjon/Quête. */
    canRename?: boolean;
};

function extractDungeonNames(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const names: string[] = [];
    for (const entry of raw) {
        if (typeof entry === "string") {
            if (entry.trim()) names.push(entry.trim());
            continue;
        }
        if (entry && typeof entry === "object") {
            const record = entry as Record<string, unknown>;
            const candidate = record.name ?? record.dungeonName ?? record.title;
            if (typeof candidate === "string" && candidate.trim()) names.push(candidate.trim());
        }
    }
    return names;
}

export async function getUnifiedActiveGroups(guildId: string): Promise<{ success: boolean; groups: UnifiedGroup[] }> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, groups: [] };

    const cacheKey = `guild:groups:${guildId}`;

    try {
        // 1. Try Redis Cache (30s)
        const cached = await redis.get(cacheKey).catch(() => null);
        if (cached) return { success: true, groups: JSON.parse(cached) as UnifiedGroup[] };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, groups: [] };

        // 2. Fetch DJ Posts
        const djPosts = await (db as any).djSearchPost.findMany({
            where: {
                guildId: guildConfig.id,
                status: { in: ["OPEN", "FULL"] },
            },
            include: {
                dungeon: { select: { name: true, level: true, imageUrl: true } },
                titan: { select: { name: true, level: true, imageUrl: true } },
                profile: { select: { discordNickname: true, pseudoDofus: true, user: { select: { image: true } } } },
                participants: { where: { status: "ACCEPTED" }, select: { id: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 10,
        });

        // 3. Fetch Active Dream Runs
        const dreamRuns = await db.dreamRun.findMany({
            where: {
                guildId: guildId, // DreamRun uses discordGuildId as guildId in the model (check schema)
                status: { in: ["RECRUITING", "IN_PROGRESS"] },
            },
            include: {
                leader: { select: { name: true, image: true, profiles: { where: { guildId: guildConfig.id }, select: { discordNickname: true, pseudoDofus: true } } } },
                members: { select: { id: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 10,
        });

        const isStaff = !!(user.isAdmin || user.canManageCalendar);

        // 4. Map to unified format
        const unifiedDjGroups: UnifiedGroup[] = djPosts.map((p: any) => {
            const isDungeon = p.mode === "DONJON";
            const dungeonNames = extractDungeonNames(p.dungeonsJson);
            // `questName` porte le titre du groupe en mode QUETE ; sur un post DONJON
            // il sert de titre personnalisé quand le créateur a renommé le groupe.
            const title = resolveGroupTitle({
                type: isDungeon ? "DUNGEON" : "QUEST",
                questName: p.questName,
                dungeonName: p.dungeon?.name,
                dungeonNames,
                defiName: p.defiName,
                titanName: p.titanName,
                customTitle: isDungeon ? p.questName : null,
            });
            const author = p.profile?.pseudoDofus || p.profile?.discordNickname || "Membre";

            return {
                id: p.id,
                type: isDungeon ? "DUNGEON" : "QUEST",
                title,
                level: p.dungeon?.level ?? p.titan?.level ?? "?",
                authorName: author,
                authorImage: p.profile?.user?.image || null,
                participantsCount: (p.participants?.length || 0) + 1,
                maxMembers: p.maxMembers,
                createdAt: p.createdAt,
                imageUrl: p.dungeon?.imageUrl || p.titan?.imageUrl || null,
                status: p.status,
                canRename: canRenameDjGroup({
                    actorProfileId: user.profileId ?? null,
                    authorProfileId: p.profileId ?? null,
                    isStaff,
                }),
            };
        });

        const unifiedDreamGroups: UnifiedGroup[] = dreamRuns.map((r) => {
            const profile = r.leader.profiles[0];
            const author = profile?.pseudoDofus || profile?.discordNickname || r.leader.name || "Membre";

            return {
                id: r.id,
                type: "DREAM",
                title: `Songes: ${r.difficulty.replace(/_/g, " ")}`,
                level: r.currentFloor > 0 ? `Étage ${r.currentFloor}` : "Recrutement",
                authorName: author,
                authorImage: r.leader.image,
                participantsCount: r.members.length,
                maxMembers: 4,
                createdAt: r.createdAt,
                imageUrl: "/module-songes/dream-icon.png", // Or a generic icon
                status: r.status,
                canRename: false,
            };
        });

        const allGroups = [...unifiedDjGroups, ...unifiedDreamGroups].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

        // 5. Store in Redis (30s)
        await redis.set(cacheKey, JSON.stringify(allGroups), "EX", 30).catch(() => {});

        return { success: true, groups: allGroups };
    } catch (error) {
        logger.error("[getUnifiedActiveGroups]", error);
        return { success: false, groups: [] };
    }
}

const renameGroupSchema = z.object({
    groupId: z.string().trim().min(1).max(64),
    title: z.string().trim().min(2).max(100),
});

/**
 * Renomme un groupe Donjon/Quête (titre personnalisé stocké dans `questName`,
 * déjà lu en priorité par le dashboard et les embeds). Créateur ou staff
 * uniquement, isolation de guilde dans le WHERE, rate limit Redis.
 */
export async function renameDjGroup(
    guildId: string,
    groupId: string,
    title: string,
): Promise<{ success: boolean; title?: string; error?: string }> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember) return { success: false, error: "Non authentifié" };

    const parsed = renameGroupSchema.safeParse({ groupId, title });
    if (!parsed.success) return { success: false, error: "Titre invalide (2 à 100 caractères)" };

    const limit = await rateLimit(`dj-rename:${guildId}:${user.id ?? "anon"}`, 10, 60_000);
    if (!limit.success) return { success: false, error: "Trop de renommages — réessaie dans une minute." };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const post = await (db as any).djSearchPost.findFirst({
            where: { id: parsed.data.groupId, guildId: guildConfig.id },
            select: { id: true, profileId: true },
        });
        if (!post) return { success: false, error: "Groupe introuvable" };

        const allowed = canRenameDjGroup({
            actorProfileId: user.profileId ?? null,
            authorProfileId: post.profileId ?? null,
            isStaff: !!(user.isAdmin || user.canManageCalendar),
        });
        if (!allowed) return { success: false, error: "Seul le créateur ou le staff peut renommer ce groupe" };

        const updated = await (db as any).djSearchPost.updateMany({
            where: { id: post.id, guildId: guildConfig.id },
            data: { questName: parsed.data.title },
        });
        if (updated.count === 0) return { success: false, error: "Groupe introuvable" };

        await redis.del(`guild:groups:${guildId}`).catch(() => {});
        revalidatePath(`/dashboard/${guildId}`);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);

        // Le nouveau nom doit aussi suivre sur Discord : embed (titre du donjon / chapeau)
        // et nom du sujet forum. Best-effort : un échec Discord ne défait pas le renommage.
        try {
            const { updateDjDiscordEmbed } = await import("@/server/actions/dungeon-finder-actions");
            await updateDjDiscordEmbed(guildId, post.id);
        } catch (discordError) {
            logger.warn("[renameDjGroup] synchronisation Discord impossible (non bloquant)", {
                error: String(discordError),
            });
        }

        return { success: true, title: parsed.data.title };
    } catch (error) {
        logger.error("[renameDjGroup]", error);
        return { success: false, error: "Renommage impossible" };
    }
}
