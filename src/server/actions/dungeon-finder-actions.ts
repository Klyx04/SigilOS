"use server";
import { logger } from "@/lib/logger";

import { db } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext, type ActionResponse } from "./user-actions";
import { deleteChannelMessage, fetchChannel, postChannelMessage, createForumThread, patchChannelMessage, updateForumThreadName } from "@/server/discord";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { redis } from "@/lib/redis";
import { getDisplayName } from "@/lib/display-name";
import { getAppBaseUrl } from "@/lib/utils";
import { resolveDjContributionPoints } from "@/lib/points-config";
import { emitGuildActivity } from "@/server/guild-activity-emit";
import { createAuditLog } from "./audit-actions";
import { sanitizeName } from "@/lib/security";
import { getDiscordApiCode, getDiscordApiStatus } from "@/lib/discord-api-errors";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import { getMultiDungeons, achievementLines, embedCoverUrl, formatDiscordDateStamp, mergeMultiDungeonTargetDates, mergeMultiDungeonRequiredClasses, getDjDungeonStats, getMultiMessageIds, withMultiMessageIds, getDjCreatorClass, withDjCreatorClass, isDjDungeonClosed, withDjDungeonsClosed, openDjDungeonIndexes, resolveDjJoinCapacity } from "@/lib/dungeon-finder-utils";
import { visibleDungeonAchievements } from "@/lib/dungeon-no-achievement";
import { findRaidObjectiveById, isSyntheticRaidDungeonId } from "@/lib/raid-achievements";
import { ensureRaidCatalogRows } from "@/server/raid-achievements";
import {
    extractDjPostAchievementTargets,
    formatOwnerLinesForEmbed,
    summarizeTargetFit,
    type DjPostAchievementTarget,
} from "@/lib/dj-post-achievement-fit";
import { getUserAllowedClasses, resolveOwnedClass } from "@/lib/user-character-classes";
import { loadClassProfileByProfileId } from "@/server/character-class-profile";
import { DatePollInputSchema } from "@/lib/polls/post-date-poll-input";
import { normalizeDatePollOptions } from "@/lib/polls/post-date-poll";
import {
    closePostDatePollsForSource,
    createPostDatePollRecord,
    publishPostDatePollsForSource,
    removePostDatePollVotesForVoter,
} from "@/server/polls/post-date-poll-service";
import { questMapIdFromImageUrl, resolveQuestMinimap, type QuestMinimap } from "@/lib/quest-minimap";
import { resolveQuestNpc } from "@/lib/npc-name";
import { getWorldmapData, getWorldsData } from "@/server/game/worldmap-data";
import { getNpcEntries } from "@/server/game/npc-data";
import { buildClassDispatchFields, buildClassSelectRow, type DispatchEntry } from "@/server/discord-class-dispatch";
import { syncDjMirror } from "@/server/agenda-mirror-sync";
import { withDjSerializableTransaction } from "@/server/dj-join-transaction";
import { planDjPresetParticipants, type DjPresetEntry } from "@/lib/dj-preset-members";
import { loadEmojiResolver } from "@/server/discord-app-emojis";
import { classEmojiName } from "@/lib/discord-emoji-catalog";
import { dungeonFicheHref } from "@/lib/dungeon-fiche";
import { getDungeonAchievementIconUrl } from "@/lib/achievement-icon";
import {
    readSuccesCharacters,
    resolveSuccesCharacterSlotOrNull,
} from "@/lib/succes-characters";
import {
    buildStandBy,
    canToggleStandBy,
    isStandByActive,
    standByAuthorName,
    standByButtonLabel,
    standByEmbedLine,
    STAND_BY_SKIP_REASON,
} from "@/lib/group-standby";

// ---------------------------------------------------------------------------
// UTILS
// ---------------------------------------------------------------------------

/**
 * Bouton d'embed Discord « Fiche SigilOS » — remplace le bouton « Dofensive »
 * (demande user du 11/10/2026).
 *
 * La destination vient de la **source unique** `dungeonFicheHref` (sentinelle
 * `"public"` ⇒ `/boss/<slug>`) et est rendue **absolue** : un bouton Discord
 * (`style: 5`) n'accepte qu'une URL complète. `null` = donjon sans `slug` ni `id`
 * ⇒ aucun bouton (jamais d'URL inventée).
 */
function dungeonFicheButton(
    appUrl: string,
    dungeon: { id?: unknown; slug?: unknown } | null | undefined,
): { type: number; style: number; label: string; emoji: { name: string }; url: string } | null {
    const href = dungeonFicheHref("public", dungeon);
    if (!href) return null;
    return { type: 2, style: 5, label: "Fiche SigilOS", emoji: { name: "🛡️" }, url: `${appUrl}${href}` };
}

async function notifyDjUpdate(guildId: string) {
    try {
        await redis.publish("dj:finder:update", JSON.stringify({ guildId }));
    } catch (err) {
        logger.error("[notifyDjUpdate] Error publishing to Redis:", err);
    }
}

async function getDiscordId(userId: string): Promise<string | null> {
    const account = await db.account.findFirst({
        where: { userId, provider: "discord" },
        select: { providerAccountId: true },
    });
    return account?.providerAccountId || null;
}

/**
 * #149 — Isolement tenant STRICT pour les ressources DJ.
 * Le `guildId` passé à une action correspond au serveur de l'appelant (context RBAC),
 * mais la ressource (`djSearchPost`) porte son propre `guildId` (clé interne GuildConfig).
 * Sans ce contrôle, un admin — voire un God — de la guilde A pouvait fermer/supprimer/
 * modifier un post de la guilde B en passant `guildId=A` + `postId` d'un post B
 * (bypass multi-tenant). Fail-closed : toute ressource hors tenant → « Post introuvable ».
 */
async function assertPostGuildTenant(
    guildId: string,
    postGuildId?: string | null
): Promise<{ ok: boolean; error?: string }> {
    if (!postGuildId) return { ok: false, error: "Post introuvable" };
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true },
    });
    if (!guildConfig) return { ok: false, error: "Guilde introuvable" };
    if (guildConfig.id !== postGuildId) {
        // Traçage du bypass tenté (#149) — jamais d'info sur la guilde cible.
        logger.warn(`[DJ #149] Accès cross-tenant bloqué (post guildId=${postGuildId})`);
        return { ok: false, error: "Post introuvable" };
    }
    return { ok: true };
}

/**
 * Titre du sujet forum d'un post DJ — SOURCE UNIQUE (création + renommage auto).
 *
 * Le titre porte le nombre de places (« [2/4] ») : il était calculé une seule
 * fois à la création, donc figé à « [1/4] » même avec 2 inscrits. Cette fonction
 * est donc appelée aux deux bouts (création dans `sendDiscordNotification`,
 * rafraîchissement dans `syncDjThreadName`).
 */
function buildDjThreadTitle(post: any, placesTag: string): string {
    const mode = post?.mode || "QUETE";
    let typeLabel = "Quête";
    let emoji = "📜";
    let contentName = post?.questName || "";

    if (mode === "TITAN") {
        typeLabel = "Titan";
        emoji = "👑";
        contentName = post?.questName || post?.titanName || post?.titan?.name || "";
    } else if (mode === "DEFI") {
        typeLabel = "Défi";
        emoji = "⚡";
        contentName = post?.questName || post?.defiName || post?.defi?.name || "";
    } else if (mode === "DONJON") {
        typeLabel = "Donjon";
        emoji = "⚔️";
        contentName = post?.questName || post?.dungeon?.name || getMultiDungeons(post?.dungeonsJson)?.[0]?.name || "";
    }

    const name = String(contentName || typeLabel).trim().substring(0, 65);
    return `${emoji} ${typeLabel} - ${name}${placesTag}`.trim().substring(0, 100);
}

/**
 * Renomme le sujet forum d'un post quand sa composition change.
 *
 * Le titre figé (« [1/4] » à vie) est le symptôme : le tag de places n'était
 * écrit qu'à la création. On ne renomme QUE si le titre calculé diffère du titre
 * réel du salon — Discord limite les renommages (2 / 10 min) et un PATCH inutile
 * consommerait le quota. Best-effort : un échec ne casse jamais la mise à jour de
 * l'embed (le renommage n'est pas une donnée métier).
 */
async function syncDjThreadName(guildId: string, post: any, placesTag: string) {
    if (!post?.discordChannelId) return;
    try {
        const guildConfig = await (db as any).guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true },
        });
        // Publié directement dans le salon de notification = pas un sujet de forum.
        if (!guildConfig?.djNotifyChannelId) return;
        if (post.discordChannelId === guildConfig.djNotifyChannelId) return;

        const channel = await fetchChannel(post.discordChannelId);
        // 11 = sujet public, 12 = sujet privé. Tout autre type : on ne touche pas.
        if (!channel || (channel.type !== 11 && channel.type !== 12)) return;

        const nextName = buildDjThreadTitle(post, placesTag);
        if (channel.name === nextName) return;

        const ok = await updateForumThreadName(post.discordChannelId, nextName);
        if (ok) logger.info(`[DJ] sujet forum renommé → « ${nextName} »`);
    } catch (err) {
        logger.warn("[DJ] renommage du sujet forum impossible", { error: String(err) });
    }
}

// ---------------------------------------------------------------------------
// TYPES
// ---------------------------------------------------------------------------

export type DjPostWithDetails = {
    id: string;
    guildId: string;
    profileId: string;
    mode: string;
    dungeonId: string | null;
    questId: number | null;
    questName: string | null;
    questUrl: string | null;
    /**
     * 🗺️ Carte de **lancement** de la quête liée (`/game-data/hd_maps/{mapId}.webp`, écrit dans
     * `GameQuest.imageUrl` par le siphon) — résolue côté serveur par `getDjPosts` à partir de
     * `questId`, sinon `null` (jamais une image inventée : DofusDB n'expose aucune image de quête).
     */
    questImageUrl?: string | null;
    /**
     * 🗺️ **Capture de zone** de la quête liée : sa map de lancement située sur la carte du monde
     * (grille de tuiles + repère + lien vers la carte interactive). Résolue côté serveur depuis
     * `worldmap.json`/`worlds.json` (déjà au dépôt) — `null` dès qu'un maillon manque, jamais un
     * visuel approximatif.
     */
    questMinimap?: QuestMinimap | null;
    /**
     * 🧑‍🌾 **PNJ donneur** de la quête liée (id + nom), lu **localement** : l'id vient du résumé
     * stocké (`contentJson`, texte d'objectif `« Aller voir {npc,813} »`) et le nom de la table
     * `prisma/seed-data/npcs/npcs-client.json` (6 494 PNJ siphonnés du client). Aucun appel
     * réseau, aucune migration. `null` quand la quête n'en porte pas (jamais un nom inventé).
     */
    questNpc?: { id: number; name: string } | null;
    /* Mode Défi */
    defiId?: string | null;
    defiName?: string | null;
    defi?: {
        id: string;
        name: string;
        imageUrl: string | null;
        zone: string | null;
    } | null;
    /* Mode Titan */
    titanId?: string | null;
    titanName?: string | null;
    titan?: {
        id: string;
        name: string;
        imageUrl: string | null;
        zone: string | null;
        level: number | null;
        maxMembers: number;
    } | null;
    wantedAchievementIds: string[];
    maxMembers: number;
    message: string | null;
    targetDate: Date | null;
    requiredClasses: string[];
    isDiscordPublished: boolean;
    discordMessageId?: string | null;
    discordChannelId?: string | null;
    status: string;
    /** « Stand-by » (30/10/2026) : `null` = actif, sinon `{ at, userId, name }` — règle `@/lib/group-standby`. */
    standBy?: unknown;
    lastReminderAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
    /** Mode multi-donjons (#26) : UN SEUL post portant N donjons (2-5). */
    dungeonsJson?: {
        dungeonId: string;
        name: string;
        bossName: string;
        level: number;
        imageUrl: string | null;
        wantedAchievementIds: string[];
        achievements: { id: string; name: string; iconUrl: string | null; slug?: string | null }[];
        message: string | null;
        targetDate: Date | null;
        /** #203 — taille du groupe propre à ce donjon (multi). */
        maxMembers: number;
    }[] | null;
    dungeon: {
        id: string;
        name: string;
        bossName: string;
        level: number;
        imageUrl: string | null;
        isExpedition: boolean;
        isOcreQuest?: boolean;
        dofuspourlesnoobsUrl?: string | null;
        dofensiveUrl?: string | null;
        achievements: {
            id: string;
            points: number;
            challenge: { id: string; name: string; iconUrl: string | null; slug?: string | null };
        }[];
    } | null;
    profile: {
        id: string;
        discordNickname: string | null;
        pseudoDofus: string | null;
        dofusPseudo: string | null;
        /** Classe Dofus du profil : affichée à côté des pseudos (roster, cartes). */
        classe?: string | null;
        user: { image: string | null };
    };
    participants: {
        id: string;
        status: string;
        createdAt: Date;
        classe?: string | null;
        message?: string | null;
        /** #26 multi : index du donjon rejoint (0-based dans post.dungeonsJson). */
        dungeonIndex?: number | null;
        profile: {
            id: string;
            discordNickname: string | null;
            pseudoDofus: string | null;
            dofusPseudo: string | null;
            user: { image: string | null };
        };
    }[];
};

export type DjSettings = {
    djNotifyChannelId: string | null;
    djPingRoleIds: string[];
};

export async function getDungeonFinderConfig(guildId: string): Promise<ActionResponse<DjSettings>> {
    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error || "Accès refusé" };

    try {
        const config = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true, djPingRoleIds: true },
        });
        return { success: true, data: { djNotifyChannelId: config?.djNotifyChannelId || null, djPingRoleIds: config?.djPingRoleIds || [] } };
    } catch (error) {
        logger.error("[getDungeonFinderConfig]", error);
        return { success: false, error: "Erreur lors de la récupération de la config" };
    }
}

// ---------------------------------------------------------------------------
// SCHEMAS
// ---------------------------------------------------------------------------

/** Classes choisies par membre (profileId → classe) à l'inscription d'office. */
const memberClassMapSchema = z
    .record(z.string().max(64), z.string().trim().max(30))
    .refine((map) => Object.keys(map).length <= 20, { message: "Trop de classes de membres" });

const createPostSchema = z.object({
    mode: z.enum(["DONJON", "QUETE", "DEFI", "TITAN"]),
    dungeonId: z.string().nullable(),
    questId: z.number().nullable(),
    questName: z.string().nullable(),
    questUrl: z.string().nullable(),
    // Mode Défi : défi ciblé (if défini, stocké pour l'embed / la liste).
    defiId: z.string().nullable().optional(),
    defiName: z.string().nullable().optional(),
    // Mode Titan : titan ciblé (Événement Krosmique).
    titanId: z.string().nullable().optional(),
    titanName: z.string().nullable().optional(),
    wantedAchievementIds: z.array(z.string()).default([]),
    maxMembers: z.number().min(2).max(8).default(4),
    message: z.string().max(500).nullable(),
    targetDate: z.date().nullable(),
    requiredClasses: z.array(z.string()).default([]),
    isDiscordPublished: z.boolean().default(true),
    mentionRoleIds: z.array(z.string()).default([]),
    /**
     * Classe avec laquelle le **créateur** participe (main ou mule de son profil).
     * `null` = aucune préférence → repli sur `UserProfile.classe` à l'affichage.
     * Validée côté serveur contre le roster : une classe non possédée est refusée.
     */
    creatorClass: z.string().max(30).nullable().optional(),
    /** Membres à inscrire d'office dès la création (profils actifs de la guilde). */
    memberProfileIds: z.array(z.string().min(1).max(64)).max(20).default([]),
    /** Classe choisie pour chaque membre pré-inscrit (optionnel, validée contre son roster). */
    memberClasses: memberClassMapSchema.optional(),
    /** Sondage de dates optionnel du post simple. */
    datePoll: DatePollInputSchema.optional().nullable(),
});

/**
 * Mode multi-donjons (chantier #26) : jusqu'à 5 donjons dans UNE publication.
 * Chaque donjon a ses propres succès / message / date. UN seul embed Discord
 * (multi-embeds) avec UN seul ping.
 */
const createMultiPostSchema = z.object({
    posts: z.array(z.object({
        dungeonId: z.string().min(1),
        wantedAchievementIds: z.array(z.string()).default([]),
        message: z.string().max(500).nullable(),
        targetDate: z.date().nullable(),
        // #203 — taille du groupe PAR donjon (2-8), optionnelle (fallback global).
        maxMembers: z.number().min(2).max(8).optional(),
        /** #26 — classes recherchées **de ce donjon** (jamais la liste globale pour tous). */
        requiredClasses: z.array(z.string().max(30)).max(DOFUS_CLASSES.length).default([]),
        /** Membres à inscrire d'office sur CE donjon dès la création. */
        memberProfileIds: z.array(z.string().min(1).max(64)).max(20).default([]),
        /** Classe choisie pour chaque membre pré-inscrit sur ce donjon. */
        memberClasses: memberClassMapSchema.optional(),
        /** Sondage de dates optionnel de CE donjon (un sondage par donjon). */
        datePoll: DatePollInputSchema.optional().nullable(),
    })).min(2).max(5),
    maxMembers: z.number().min(2).max(8).default(4),
    requiredClasses: z.array(z.string()).default([]),
    isDiscordPublished: z.boolean().default(true),
    mentionRoleIds: z.array(z.string()).default([]),
    /** Classe du créateur (main ou mule) — une seule pour les N donjons du post. */
    creatorClass: z.string().max(30).nullable().optional(),
});

/** Anti-spam : nombre max de posts DJ/quêtes actifs par membre (simple ET multi). */
const MAX_ACTIVE_DJ_POSTS = 5;

/**
 * Édition d'un post par son créateur (date/heure, taille du groupe, succès…).
 * Les champs « libres » du client sont bornés ici ; `.catch()` ramène à `null`
 * une valeur inexploitable (ex. `Invalid Date`) au lieu de refuser toute
 * l'édition — la date est optionnelle.
 */
const updatePostSchema = z.object({
    maxMembers: z.number().min(2).max(8),
    message: z.string().max(500).nullable().catch(null),
    targetDate: z.date().nullable().catch(null),
    wantedAchievementIds: z.array(z.string().max(40)).max(50).default([]),
    requiredClasses: z.array(z.string().max(30)).max(DOFUS_CLASSES.length).default([]),
    /** Classe du créateur — `undefined` = ne pas toucher, `null` = effacer (repli profil). */
    creatorClass: z.string().max(30).nullable().optional(),
    questName: z.string().max(100).nullable().catch(null).optional(),
    questUrl: z.string().max(500).nullable().catch(null).optional(),
    /** #26 — dates prévues PAR donjon d'un post multi (max 5 donjons). */
    multiDungeonDates: z.array(z.object({
        targetDate: z.date().nullable().catch(null),
    })).max(5).nullable().optional(),
    /** #26 -- classes recherchées PAR donjon d'un post multi (max 5 donjons, une par classe). */
    multiDungeonClasses: z.array(
        z.array(z.string().max(30)).max(DOFUS_CLASSES.length)
    ).max(5).nullable().optional(),
});

// ---------------------------------------------------------------------------
// HELPERS
// ---------------------------------------------------------------------------

async function expireOldPosts(guildId: string) {
    // Les posts ne s'expirent plus automatiquement. Ils restent actifs jusqu'à fermeture manuelle.
}

type DjPresetProfile = {
    id: string;
    userId: string;
    discordNickname: string | null;
    pseudoDofus: string | null;
    dofusPseudo: string | null;
    classe: string | null;
    altPseudos?: unknown;
    notificationPrefs: unknown;
};

/**
 * Valide les classes demandées pour les membres pré-inscrits contre leur roster
 * (`UserProfile.classe` + mules `altPseudos`) : fail-closed, jamais une classe inventée.
 */
function resolvePresetMemberClasses(
    profiles: readonly DjPresetProfile[],
    requested: Record<string, string> | undefined
): { ok: true; classes: Record<string, string> } | { ok: false; error: string } {
    const classes: Record<string, string> = {};
    for (const profile of profiles) {
        const owned = resolveOwnedClass(requested?.[profile.id] ?? null, profile);
        if (!owned.success) return { ok: false, error: owned.error };
        if (owned.classe) classes[profile.id] = owned.classe;
    }
    return { ok: true, classes };
}

/**
 * Résout les profils **actifs de la guilde du post** sélectionnés à la création.
 * Fail-closed : un id inconnu, archivé ou d'une autre guilde refuse la création entière.
 * Le créateur est ignoré (il occupe déjà sa place implicitement).
 */
async function loadDjPresetProfiles(
    guildIdInternal: string,
    profileIds: readonly string[],
    creatorProfileId: string
): Promise<{ ok: true; profiles: DjPresetProfile[] } | { ok: false; error: string }> {
    const unique = [...new Set(profileIds)].filter((id) => id !== creatorProfileId);
    if (unique.length === 0) return { ok: true, profiles: [] };
    const rows = await (db as any).userProfile.findMany({
        where: { id: { in: unique }, guildId: guildIdInternal, status: "ACTIVE" },
        select: {
            id: true,
            userId: true,
            discordNickname: true,
            pseudoDofus: true,
            dofusPseudo: true,
            classe: true,
            altPseudos: true,
            notificationPrefs: true,
        },
    });
    if (rows.length !== unique.length) {
        return { ok: false, error: "Un membre sélectionné est introuvable dans cette guilde." };
    }
    const byId = new Map((rows as DjPresetProfile[]).map((row) => [row.id, row]));
    return {
        ok: true,
        profiles: unique.map((id) => byId.get(id)).filter((p): p is DjPresetProfile => Boolean(p)),
    };
}

/** Notifie les membres pré-inscrits (après le commit, jamais bloquant). */
async function notifyDjPresetTargets(input: {
    guildId: string;
    entries: readonly DjPresetEntry[];
    profiles: readonly DjPresetProfile[];
    title: string;
    namesByProfile?: Map<string, string[]>;
    imageUrl?: string | null;
}) {
    if (input.entries.length === 0) return;
    const byProfile = new Map<string, DjPresetEntry[]>();
    for (const entry of input.entries) {
        const list = byProfile.get(entry.profileId) ?? [];
        list.push(entry);
        byProfile.set(entry.profileId, list);
    }
    const profileById = new Map(input.profiles.map((profile) => [profile.id, profile]));
    try {
        const { createNotification } = await import("@/server/notifications/create");
        for (const [profileId, entries] of byProfile) {
            const profile = profileById.get(profileId);
            if (!profile?.userId) continue;
            const prefs = (profile.notificationPrefs as Record<string, unknown> | null) ?? {};
            if (prefs.donjons === false) continue;
            const waitlisted = entries.every((entry) => entry.status === "PENDING");
            const names = input.namesByProfile?.get(profileId) ?? [];
            const suffix = names.length > 0 ? ` — ${names.join(", ")}` : "";
            await createNotification(
                profile.userId,
                "SYSTEM_INFO",
                "Inscription à un groupe DJ",
                `Tu as été inscrit${waitlisted ? " en file d'attente" : ""} au groupe « ${input.title} »${suffix} par l'organisateur.`,
                `/dashboard/${input.guildId}/donjons-et-quetes`,
                input.guildId,
                "DONJONS",
                input.imageUrl ?? null,
                "DUNGEON"
            );
        }
    } catch (notifyError) {
        logger.warn("[DJ create] notification des membres pré-inscrits échouée (non bloquant)", {
            error: String(notifyError),
        });
    }
}

async function sendDiscordNotification(
    guildId: string,
    post: any,
    embed: any,
    mentionRoleId?: string | null,
    creatorDiscordId?: string | null
) {
    try {
        const guildConfig = await (db as any).guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true },
        });
        if (!guildConfig?.djNotifyChannelId) return;
        const token = process.env.DISCORD_BOT_TOKEN;
        if (!token) return;

        const channelId = guildConfig.djNotifyChannelId;
        let channelData: { type: number; available_tags?: { id: string; name: string; moderated?: boolean }[] } | null = null;
        try {
            channelData = await fetchChannel(channelId);
        } catch (fetchErr) {
            logger.error(`[DJ Embed] Cannot fetch channel: ${(fetchErr as Error).message}`);
            return;
        }
        if (!channelData) { logger.error("[DJ Embed] Cannot fetch channel: 404"); return; }
        const isForumChannel = channelData.type === 15;
        const appUrl = getAppBaseUrl();

        const buttonComponents: any[] = [
            // #169 — le bouton « S'inscrire » ouvre une modal Discord (choix de classe) : dj:apply:{postId}
            { type: 2, style: 1, label: "S'inscrire", emoji: { name: "⚔️" }, custom_id: `dj:apply:${post.id}` },
            { type: 2, style: 4, label: "Se désinscrire", emoji: { name: "🚪" }, custom_id: `dj:leave:${post.id}` },
            { type: 2, style: 5, label: "Voir sur le site", emoji: { name: "🔗" }, url: embed.url || `${appUrl}/dashboard/${guildId}/donjons-et-quetes` },
        ];

        if (post.dungeon?.dofuspourlesnoobsUrl || (post.questUrl && post.questUrl.includes("dofuspourlesnoobs"))) {
            buttonComponents.push({ type: 2, style: 5, label: "DofusPourLesNoobs", emoji: { name: "📙" }, url: post.dungeon?.dofuspourlesnoobsUrl || post.questUrl });
        }
        const ficheButton = dungeonFicheButton(appUrl, post.dungeon);
        if (ficheButton) buttonComponents.push(ficheButton);
        if (post.questId && post.questId !== -1) {
            buttonComponents.push({ type: 2, style: 5, label: "DofusDB", emoji: { name: "🗺️" }, url: `https://dofusdb.fr/fr/database/quest/${post.questId}` });
        }

        // Menu classe en PLUS des boutons : choisir une classe = s'inscrire avec
        // cette classe (ou mettre à jour la sienne si déjà inscrit).
        const components = [
            { type: 1, components: buttonComponents },
            buildClassSelectRow(`dj:class:${post.id}`, "Choisir ma classe pour ce groupe…"),
            ...buildDjStandByRow(post),
        ];

        let discordMessageId: string | null = null;
        let discordChannelId: string | null = null;

        if (isForumChannel) {
            // #167 + #Titan — nom du thread Forum depuis les DONNÉES RÉELLES du post
            const postMode = post?.mode || (embed.title?.includes("⚔️") ? "DONJON" : embed.title?.includes("👑") ? "TITAN" : embed.title?.includes("⚡") ? "DEFI" : "QUETE");
            // Nom de repli, réutilisé par les fallbacks ci-dessous si les données du post sont vides.
            let contentName = "";
            if (postMode === "TITAN") {
                contentName = post?.questName || post?.titanName || post?.titan?.name || "";
            } else if (postMode === "DEFI") {
                contentName = post?.questName || post?.defiName || post?.defi?.name || "";
            } else if (postMode === "DONJON") {
                contentName = post?.questName || post?.dungeon?.name || getMultiDungeons(post?.dungeonsJson)?.[0]?.name || "";
            } else {
                contentName = post?.questName || "";
            }

            // Fallback 1 : extraire le nom depuis la description "**Titan :** Nom", "**Défi :** Nom", etc.
            if (!contentName && embed.description) {
                const nameMatch = embed.description.match(/[*][*](?:Donjon|Qu.te|D.fi|Titan)\s*:[*][*]\s*(.+?)(?:\n|$)/i);
                if (nameMatch) contentName = nameMatch[1];
            }

            // Fallback 2 : chercher dans les fields de l'embed (ex: field "👑 Titan" avec valeur "**Gargandyas**")
            if (!contentName && embed.fields && Array.isArray(embed.fields)) {
                const relevantField = embed.fields.find((f: { name?: string; value?: string }) => 
                    f.name && (
                        f.name.includes("Titan") || f.name.includes("Défi") || 
                        f.name.includes("Donjon") || f.name.includes("Quête") ||
                        f.name.includes("👑") || f.name.includes("⚡") || f.name.includes("⚔️") || f.name.includes("📜")
                    )
                );
                if (relevantField?.value) {
                    contentName = relevantField.value.replace(/[*_`[\]()]/g, "").split("\n")[0].trim();
                }
            }

            // Dernier repli : le libellé du mode (ex. « Donjon ») — même règle que
            // `buildDjThreadTitle`, qui applique ce repli lui-même.
            if (!contentName) {
                contentName = postMode === "TITAN" ? "Titan" : postMode === "DEFI" ? "Défi" : postMode === "DONJON" ? "Donjon" : "Quête";
            }

            contentName = String(contentName).trim().substring(0, 65);
            const placesField = embed.fields && embed.fields.find((f: { name: string; value: string }) => f.name.includes("Places") || f.name.includes("Membres"));
            // Ex: "👥 Places (1/4)" -> match (1/4), ou fallback sur placesField.value
            const membersCountMatch = placesField?.name?.match(/\(([^)]+)\)/);
            const placesValue = membersCountMatch ? membersCountMatch[1] : placesField?.value;
            const placesTag = placesValue ? ` [${placesValue}]` : "";
            // Titre partagé avec le renommage auto (`syncDjThreadName`) : une seule source
            // pour l'emoji, le libellé de mode et le tag de places.
            const threadTitle = buildDjThreadTitle({
                mode: postMode,
                questName: contentName,
                titanName: contentName,
                defiName: contentName,
                dungeon: post?.dungeon,
                dungeonsJson: post?.dungeonsJson,
            }, placesTag);

            // Extraire les tags disponibles depuis channelData (déjà fetchée)
            const availableTags: { id: string; name: string; moderated?: boolean }[] = channelData.available_tags || [];
            const firstUsableTag = availableTags.find((t: { moderated?: boolean }) => !t.moderated);

            const roleMentions = mentionRoleId ? mentionRoleId.split(",").map(id => `<@&${id.trim()}>`).join(" ") : "";
            const creatorMention = creatorDiscordId ? `<@${creatorDiscordId}>` : "";
            const mentions = [creatorMention, roleMentions].filter(Boolean).join(" ");

            const forumBody: Record<string, unknown> = {
                name: threadTitle,
                message: { 
                    content: mentions || undefined,
                    embeds: [embed], 
                    components 
                },
                auto_archive_duration: 1440,
            };
            if (firstUsableTag) {
                forumBody.applied_tags = [firstUsableTag.id];
            }

            const thread = await createForumThread(channelId, forumBody);
            if (thread) { discordChannelId = thread.id; discordMessageId = thread.message?.id ?? null; }
            else { logger.error("[DJ Embed] Forum thread error"); }
        } else {
            const roleMentions = mentionRoleId ? mentionRoleId.split(",").map(id => `<@&${id.trim()}>`).join(" ") : "";
            const creatorMention = creatorDiscordId ? `<@${creatorDiscordId}>` : "";
            const mentions = [creatorMention, roleMentions].filter(Boolean).join(" ");
            
            try {
                const messageId = await postChannelMessage(channelId, {
                    content: mentions || undefined,
                    embeds: [embed],
                    components,
                });
                if (messageId) { discordChannelId = channelId; discordMessageId = messageId; }
                else { logger.error("[DJ Embed] Text channel error"); }
            } catch (postErr) {
                logger.error("[DJ Embed] Text channel error:", postErr);
            }
        }

        if (discordChannelId && discordMessageId) {
            await (db as any).djSearchPost.update({
                where: { id: post.id },
                data: { discordMessageId, discordChannelId },
            });
        }
    } catch (error) {
        logger.error("[sendDiscordNotification]", error);
    }
}

/**
 * Mode multi-donjons (chantier #26) : **un post, un message par donjon**.
 *
 * Le fil s'ouvre sur un **chapeau** (ping + résumé des places), puis chaque donjon reçoit
 * sa propre carte, **ses** boutons et son menu de classe. En salon textuel (pas de fil),
 * on garde un message unique portant les N embeds + les N rangées.
 */

/**
 * Motif **assaini** d'un refus Discord (statut + code) — jamais le corps brut (F-15).
 * Utilisé pour dire **pourquoi** un message a été refusé au lieu d'un « échec » muet.
 */
function discordErrorDetail(error: unknown): string {
    const status = getDiscordApiStatus(error);
    const code = getDiscordApiCode(error);
    return [status ? `HTTP ${status}` : "", code ? `code ${code}` : ""].filter(Boolean).join(" · ");
}

/** Rangée de boutons PAR donjon (max 5 rangées, ≤5 donjons) — bouton « S'inscrire »
 *  libellé avec le nom du donjon + index (dj:join:{postId}:{idx}). */
function buildMultiButtonRows(post: any, guildId: string) {
    const appUrl = getAppBaseUrl();
    const entries: any[] = getMultiDungeons(post.dungeonsJson);
    return entries.map((entry: any, idx: number) => ({
        type: 1,
        components: [
            // #169 — la modal de classe est ouverte via dj:apply:{postId}:{idx} ; le submit revient en dj:join
            { type: 2, style: 1, label: `S'inscrire — ${(entry.name || "Donjon").substring(0, 40)}`, emoji: { name: "⚔️" }, custom_id: `dj:apply:${post.id}:${idx}` },
            { type: 2, style: 4, label: "Se désinscrire", emoji: { name: "🚪" }, custom_id: `dj:leave:${post.id}:${idx}` },
            { type: 2, style: 5, label: "Voir le site", emoji: { name: "🔗" }, url: `${appUrl}/dashboard/${guildId}/donjons-et-quetes` },
        ],
    }));
}

/**
 * Rangées de boutons d'**un** donjon d'un post multi (#26) : ses 3 actions + le menu
 * « Choisir ma classe… » **du donjon** (`dj:class:{postId}:{idx}`).
 *
 * Le menu de classe était impossible tant que les 5 donjons tenaient dans un seul
 * message (5 rangées = plafond Discord). Avec un message par donjon, il revient.
 */
function buildMultiDungeonRows(post: any, guildId: string, idx: number) {
    const rows = buildMultiButtonRows(post, guildId);
    const row = rows[idx];
    if (!row) return rows;
    return [row, buildClassSelectRow(`dj:class:${post.id}:${idx}`, "Choisir ma classe pour ce groupe…")];
}

/**
 * Rangée « stand-by » (30/10/2026) — **un** bouton dont l'état est calculé au rendu
 * (« Stand-by » / « Reprendre »).
 *
 * Discord ne sait **pas** désactiver un bouton pour une seule personne : le contrôle du
 * créateur est fait dans le handler (`/api/discord/interactions`), qui répond en éphémère
 * à quiconque n'est ni le créateur ni un administrateur.
 *
 * Rangée **séparée** : celle des actions (inscription / désinscription / liens) est déjà
 * proche du plafond Discord de 5 composants par rangée.
 */
function buildDjStandByRow(post: any) {
    const paused = isStandByActive(post.standBy);
    return [{
        type: 1,
        components: [{
            type: 2,
            style: paused ? 3 : 2, // 3 = succès (Reprendre) · 2 = neutre (Stand-by)
            label: standByButtonLabel(post.standBy),
            emoji: { name: paused ? "▶️" : "⏸️" },
            custom_id: `dj:standby:${post.id}`,
        }],
    }];
}

/** Rangée du message d'ouverture (chapeau du lot) : un seul lien, pas cinq. */
function buildMultiChapeauRow(guildId: string, post: any) {
    const appUrl = getAppBaseUrl();
    const paused = isStandByActive(post.standBy);
    const isOpen = post.status === "OPEN" || post.status === "FULL";
    return [{
        type: 1,
        components: [
            { type: 2, style: 5, label: "Voir la sortie sur le site", emoji: { name: "🔗" }, url: `${appUrl}/dashboard/${guildId}/donjons-et-quetes` },
            // Un post fermé n'a plus rien à suspendre : pas de bouton mort.
            ...(isOpen ? [{
                type: 2,
                style: paused ? 3 : 2,
                label: standByButtonLabel(post.standBy),
                emoji: { name: paused ? "▶️" : "⏸️" },
                custom_id: `dj:standby:${post.id}`,
            }] : []),
        ],
    }];
}

/**
 * **Chapeau** du post multi : le message d'ouverture du fil (ping + résumé des donjons
 * avec leurs places). Chaque donjon a ensuite **son** message — le lien vers le site
 * n'est plus répété cinq fois.
 */
async function buildMultiChapeauEmbed(post: any, authorName: string): Promise<any> {
    const entries: any[] = getMultiDungeons(post.dungeonsJson);
    const stats = getDjDungeonStats(post);
    const emo = await loadEmojiResolver();
    const standByLine = standByEmbedLine(post.standBy);
    const lines = entries.map((entry: any, i: number) => {
        const s = stats[i];
        const places = s
            ? s.isFull
                ? `**complet**${s.pending.length > 0 ? ` · ${s.pending.length} en attente` : ""}`
                : `${s.acceptedCount}/${s.maxMembers} · ${s.spotsLeft} place${s.spotsLeft > 1 ? "s" : ""}`
            : "";
        return `**#${i + 1}** ${entry.name} — ${places}`;
    });
    return {
        title: `${emo("dofus_dungeon")} SORTIE MULTI-DONJON — ${entries.length} donjons`,
        description: [
            ...(post.questName ? [`**${post.questName}**`, ""] : []),
            ...(standByLine ? [standByLine, ""] : []),
            `Organisée par **${authorName}**`,
            "",
            ...lines,
        ].join("\n"),
        color: 0x818cf8,
        footer: { text: `SigilOS — sortie multi-donjon (${entries.length} donjons)` },
        timestamp: new Date().toISOString(),
    };
}

async function sendMultiDiscordNotification(
    guildId: string,
    post: any,
    embeds: any[],
    mentionRoleId?: string | null,
    creatorDiscordId?: string | null,
    authorName: string = "Membre"
) {
    try {
        const guildConfig = await (db as any).guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true },
        });
        if (!guildConfig?.djNotifyChannelId) return;
        const token = process.env.DISCORD_BOT_TOKEN;
        if (!token) return;

        const channelId = guildConfig.djNotifyChannelId;
        let channelData: { type: number; available_tags?: { id: string; name: string; moderated?: boolean }[] } | null = null;
        try {
            channelData = await fetchChannel(channelId);
        } catch (fetchErr) {
            logger.error(`[DJ Multi Embed] Cannot fetch channel: ${(fetchErr as Error).message}`);
            return;
        }
        if (!channelData) { logger.error("[DJ Multi Embed] Cannot fetch channel: 404"); return; }
        const isForumChannel = channelData.type === 15;
        const appUrl = getAppBaseUrl();

        const rows = buildMultiButtonRows(post, guildId);

        const mentions = [
            creatorDiscordId ? `<@${creatorDiscordId}>` : "",
            ...(mentionRoleId ? mentionRoleId.split(",").map(id => `<@&${id.trim()}>`) : []),
        ].filter(Boolean).join(" ");

        let discordChannelId: string | null = null;
        let discordMessageId: string | null = null;

        const entries = getMultiDungeons(post.dungeonsJson);
        const entryCount = entries.length;

        if (isForumChannel) {
            // #167 — nom du thread multi-donjon avec le nom réel du 1er donjon
            // (fini le libellé générique « Multi-donjon - N donjons »).
            const firstName = entries?.[0]?.name || "Multi-donjon";
            const extra = entryCount > 1 ? ` +${entryCount - 1}` : "";
            const threadTitle = `⚔️ ${firstName}${extra}`.substring(0, 100);
            const availableTags: { id: string; name: string; moderated?: boolean }[] = channelData.available_tags || [];
            const firstUsableTag = availableTags.find((t: { moderated?: boolean }) => !t.moderated);
            // 🧺 **Un message PAR donjon** (constat user du 16/10/2026) : le fil s'ouvre sur un
            // **chapeau** (ping + résumé des places), puis chaque donjon reçoit son message
            // (sa carte + **ses** boutons + son menu de classe) — fini les 5 rangées collées
            // en bas d'un seul message.
            const forumBody: Record<string, unknown> = {
                name: threadTitle,
                message: {
                    content: mentions || undefined,
                    embeds: [await buildMultiChapeauEmbed(post, authorName)],
                    components: buildMultiChapeauRow(guildId, post),
                },
                auto_archive_duration: 1440,
            };
            if (firstUsableTag) forumBody.applied_tags = [firstUsableTag.id];
            const thread = await createForumThread(channelId, forumBody);
            if (thread) {
                discordChannelId = thread.id;
                discordMessageId = thread.message?.id ?? null;
                // Les messages par donjon suivent l'ouverture du fil ; leurs ids sont
                // mémorisés dans l'enveloppe `dungeonsJson` (aucune migration).
                const messageIds: string[] = [];
                for (let i = 0; i < embeds.length; i++) {
                    const components = buildMultiDungeonRows(post, guildId, i);
                    let detail = "";
                    let postedId = await postChannelMessage(thread.id, { embeds: [embeds[i]], components })
                        .catch((err) => {
                            detail = discordErrorDetail(err);
                            return null;
                        });
                    if (!postedId) {
                        // Même repli qu'à la republication : cartes sobres plutôt que cartes absentes.
                        const plain = await buildMultiPostEmbeds(post, authorName, { plainEmoji: true });
                        postedId = await postChannelMessage(thread.id, { embeds: [plain[i]], components }).catch(() => null);
                    }
                    if (!postedId) {
                        logger.error(`[DJ Multi Embed] message du donjon ${i + 1} refusé`, { detail });
                    }
                    if (postedId) messageIds.push(postedId);
                }
                if (messageIds.length === embeds.length) {
                    await (db as any).djSearchPost.update({
                        where: { id: post.id },
                        data: { dungeonsJson: withMultiMessageIds(post.dungeonsJson, messageIds) as any },
                    });
                } else {
                    // Refus partiel : le fil reste lisible (chapeau + messages obtenus) et
                    // l'écart est **dit** dans les logs — jamais un échec silencieux (§4).
                    logger.error(`[DJ Multi Embed] ${embeds.length - messageIds.length} message(s) de donjon non publié(s)`);
                }
            }
            else { logger.error("[DJ Multi Embed] Forum thread error"); }
        } else {
            try {
                const messageId = await postChannelMessage(channelId, {
                    content: mentions || undefined,
                    embeds,
                    components: rows,
                });
                if (messageId) { discordChannelId = channelId; discordMessageId = messageId; }
                else { logger.error("[DJ Multi Embed] Text channel error"); }
            } catch (postErr) {
                logger.error("[DJ Multi Embed] Text channel error:", postErr);
            }
        }

        // Attacher le message Discord au post unique
        if (discordChannelId && discordMessageId) {
            await (db as any).djSearchPost.update({
                where: { id: post.id },
                data: { discordMessageId, discordChannelId },
            });
        }
    } catch (error) {
        logger.error("[sendMultiDiscordNotification]", error);
    }
}

/**
 * Champ Discord « Déjà validés » : qui, parmi le créateur et les inscrits acceptés,
 * a déjà coché les succès visés de ce donjon (lecture batch `UserDungeonProgress`).
 */
async function buildAchievementOwnersField(
    target: DjPostAchievementTarget | undefined,
    people: Array<{ profileId?: string | null; pseudo: string }>,
    emo: (name: string) => string
): Promise<{ name: string; value: string; inline: boolean } | null> {
    if (!target || target.achievementIds.length === 0) return null;
    const cleaned = people
        .filter((person): person is { profileId: string; pseudo: string } => Boolean(person.profileId))
        .slice(0, 40);
    const profileIds = [...new Set(cleaned.map((person) => person.profileId))];
    if (profileIds.length === 0) return null;

    const rows = await db.userDungeonProgress
        .findMany({
            where: {
                profileId: { in: profileIds },
                achievementId: { in: target.achievementIds },
            },
            select: { profileId: true, achievementId: true },
            take: 5000,
        })
        .catch(() => [] as Array<{ profileId: string; achievementId: string }>);

    const completedByProfile = new Map<string, Set<string>>();
    for (const row of rows) {
        const set = completedByProfile.get(row.profileId) ?? new Set<string>();
        set.add(row.achievementId);
        completedByProfile.set(row.profileId, set);
    }

    const lines = cleaned.map((person) => ({
        pseudo: person.pseudo,
        achievementNames: summarizeTargetFit(
            target,
            completedByProfile.get(person.profileId) ?? new Set<string>()
        ).completedNames,
    }));
    const value = formatOwnerLinesForEmbed(lines);
    if (!value) return null;
    return {
        name: `${emo("dofus_success")} Déjà validés`,
        value,
        inline: false,
    };
}

/**
 * Construit UN embed PAR donjon du mode multi (#26) : nom, image, succès visés,
 * date prévue, note, classes recherchées + membres (partagés sur la session).
 */
async function buildMultiPostEmbeds(post: any, authorName: string, opts?: { plainEmoji?: boolean }): Promise<any[]> {
    const entries: any[] = getMultiDungeons(post.dungeonsJson);
    const acceptedParts = (post.participants ?? []).filter((p: any) => p.status === "ACCEPTED");
    const isMulti = entries.length > 0;
    const targetsByKey = new Map(
        extractDjPostAchievementTargets(post).map((target) => [target.key, target])
    );
    // Origine publique du site (helper partagé `getAppBaseUrl`, déjà utilisé pour le SEO) :
    // une illustration d'embed doit être une URL **https absolue**, Discord ne sait pas
    // charger un chemin relatif — ni localhost.
    const appUrl = getAppBaseUrl();
    // `plainEmoji` (repli de republication) : **aucune** référence `<:nom:id>`. Une référence
    // d'emoji que l'application ne porte plus fait rejeter le message ENTIER (400) — mieux vaut
    // des cartes sobres que des cartes absentes.
    const emo = opts?.plainEmoji ? (() => "") : await loadEmojiResolver();

    let creatorClasse: string | null = getDjCreatorClass(post.dungeonsJson) ?? post.profile?.classe ?? null;
    if (!creatorClasse && post.profileId) {
        try {
            const creatorProfile = await (db as any).userProfile.findUnique({
                where: { id: post.profileId },
                select: { classe: true },
            });
            creatorClasse = creatorProfile?.classe ?? null;
        } catch { /* repli : créateur en « Sans classe » */ }
    }

    return Promise.all(entries.map(async (entry: any, idx: number) => {
        // #203 — comptage PAR donjon (participants ayant rejoint ce donjon ; ceux sans
        // index = legacy/global, comptés dans chaque donjon pour préserver l'existant).
        const partsForDungeon = isMulti
            ? acceptedParts.filter((p: any) => p.dungeonIndex === idx || p.dungeonIndex == null)
            : acceptedParts;
        const countForDungeon = partsForDungeon.length + 1; // +1 créateur
        const maxForDungeon = entry.maxMembers ?? post.maxMembers;
        const memberLabel = `👥 Membres (${countForDungeon}/${maxForDungeon})`;
        const dispatchEntries: DispatchEntry[] = [
            { line: `**${authorName}**`, classe: creatorClasse },
            ...partsForDungeon.map((p: any) => {
                const n = p.profile?.discordNickname || p.profile?.pseudoDofus || p.profile?.dofusPseudo || "Membre";
                const djName = entries[p.dungeonIndex]?.name;
                return { line: `• ${n}${djName ? ` — ${djName}` : ""}`, classe: p.classe ?? null } as DispatchEntry;
            }),
        ];

        const fields: any[] = [];
        fields.push({
            name: `${emo("dofus_dungeon")} Donjon`,
            value: `**${entry.name}**\n*Niveau ${entry.level} — ${entry.bossName}*`,
            inline: true,
        });
        // Capacité PAR donjon, toujours visible (le dispatch par classe remplace le
        // field « Membres » — le nombre max disparaissait de l'embed).
        const spotsLeftForDungeon = Math.max(0, maxForDungeon - countForDungeon);
        fields.push({
            name: countForDungeon >= maxForDungeon
                ? `${emo("dofus_players")} Places (${countForDungeon}/${maxForDungeon}) — COMPLET`
                : `${emo("dofus_players")} Places (${countForDungeon}/${maxForDungeon})`,
            value: spotsLeftForDungeon > 0
                ? `${spotsLeftForDungeon} dispo${spotsLeftForDungeon > 1 ? "s" : ""}`
                : "Complet",
            inline: true,
        });
        // Date du donjon — TOUJOURS affichée : `<t:D>` (date seule) si aucune heure n'a
        // été fixée, et « Sans date pour l'instant » s'il n'y a pas de date du tout.
        // Jamais un champ absent : le lecteur ne peut pas distinguer « pas de date »
        // d'un oubli de l'embed.
        const dungeonDateStamp = formatDiscordDateStamp(entry.targetDate);
        fields.push({
            name: `${emo("dofus_date")} Date prévue`,
            value: dungeonDateStamp
                ? `${dungeonDateStamp}\n(${dungeonDateStamp.replace(/:([A-Z])>/, ":R>")})`
                : "*Sans date pour l'instant*",
            inline: true,
        });
        if ((entry.wantedAchievementIds ?? []).length > 0) {
            const achNames = achievementLines(
                (entry.achievements ?? []).filter((a: any) => entry.wantedAchievementIds.includes(a.id)),
                emo
            );
            if (achNames) fields.push({ name: `${emo("dofus_success")} Succès visés`, value: achNames, inline: true });
            const ownersField = await buildAchievementOwnersField(
                targetsByKey.get(`dungeon:${idx}`),
                [
                    { profileId: post.profileId, pseudo: authorName },
                    ...partsForDungeon.map((p: any) => ({
                        profileId: p.profileId ?? p.profile?.id ?? null,
                        pseudo: p.profile?.discordNickname || p.profile?.pseudoDofus || p.profile?.dofusPseudo || "Membre",
                    })),
                ],
                emo
            );
            if (ownersField) fields.push(ownersField);
        }
        if (entry.message) fields.push({ name: `${emo("dofus_note")} Note`, value: entry.message, inline: false });
        // Classes recherchées : **celles du donjon** (#26). Un post créé avant la fonctionnalité
        // garde la liste globale du post — jamais un champ vide, jamais la liste d'un autre donjon.
        const classesForDungeon: string[] = Array.isArray(entry.requiredClasses) && entry.requiredClasses.length > 0
            ? entry.requiredClasses
            : (post.requiredClasses ?? []);
        if (classesForDungeon.length) {
            fields.push({
                name: `🎭 Classes recherchées`,
                value: classesForDungeon
                    .map((c: string) => {
                        const ref = classEmojiName(c) ? emo(classEmojiName(c)!) : "";
                        return ref ? `${ref} ${c}` : `\`${c}\``;
                    })
                    .join(" "),
                inline: true,
            });
        }
        // Composition par classe : le créateur y figure toujours (il porte sa classe).
        fields.push(...buildClassDispatchFields(dispatchEntries, {
            emptyField: { name: memberLabel, value: "*En attente de joueurs...*" },
            maxGroups: 18,
            emoji: emo,
        }));

        const standByLine = standByEmbedLine(post.standBy);
        return {
            title: `${emo("dofus_dungeon")} MULTI-DONJON — ${entry.name}`,
            description: [
                ...(standByLine ? [standByLine] : []),
                `${idx + 1}/${entries.length} · rejoins la session !`,
            ].join("\n"),
            color: 0x818cf8,
            fields,
            thumbnail: (() => {
                const url = embedCoverUrl(entry.imageUrl, appUrl);
                return url ? { url } : undefined;
            })(),
            footer: { text: `SigilOS — Donjon ${idx + 1}/${entries.length}` },
            timestamp: new Date().toISOString(),
        };
    }));
}

/**
 * Publie (ou répare) le format **« un message par donjon »** d'un post multi déjà en ligne.
 *
 * Les posts créés avant le 16/10/2026 vivent dans **un seul message** (N embeds + N rangées
 * collées en bas) : rien n'est cassé, mais c'est exactement ce que l'utilisateur ne veut
 * plus. L'action (créateur ou admin) publie les messages de chaque donjon dans le fil
 * existant et mémorise leurs ids dans l'enveloppe `dungeonsJson` — le message d'ouverture
 * devient le **chapeau** (ping + résumé des places).
 */
export async function republishDjMultiLayout(guildId: string, postId: string): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, djNotifyChannelId: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: {
                profile: { select: { discordNickname: true, pseudoDofus: true, dofusPseudo: true, user: { select: { name: true } } } },
                participants: {
                    where: { status: { in: ["ACCEPTED", "PENDING"] } },
                    include: { profile: { select: { discordNickname: true, pseudoDofus: true, dofusPseudo: true, user: { select: { name: true } } } } },
                },
            },
        });
        if (!post) return { success: false, error: "Post introuvable" };
        // #149 — Isolement tenant strict.
        if (post.guildId !== guildConfig.id) return { success: false, error: "Accès refusé" };
        if (post.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Seul le créateur peut republier ce post" };
        }

        const entries = getMultiDungeons(post.dungeonsJson);
        if (entries.length === 0) return { success: false, error: "Ce post n'est pas un multi-donjon" };
        if (!post.discordChannelId || post.discordChannelId === guildConfig.djNotifyChannelId) {
            return { success: false, error: "Publication impossible : ce post doit vivre dans un fil de forum" };
        }

        const authorName = post.profile?.discordNickname || post.profile?.pseudoDofus || post.profile?.dofusPseudo || post.profile?.user?.name || "Membre";
        const embeds = await buildMultiPostEmbeds(post, authorName);

        // **Idempotent** : si le post porte déjà des messages par donjon, on les retire
        // d'abord (best-effort — un `404` = message déjà supprimé à la main, c'est aussi le
        // cas de réparation). Sans ça, un second clic **empilait** un 2ᵉ jeu de cartes.
        for (const previousId of getMultiMessageIds(post.dungeonsJson)) {
            await deleteChannelMessage(post.discordChannelId, previousId).catch(() => false);
        }

        const messageIds: string[] = [];
        for (let i = 0; i < embeds.length; i++) {
            const components = buildMultiDungeonRows(post, guildId, i);
            let detail = "";
            let postedId = await postChannelMessage(post.discordChannelId, {
                embeds: [embeds[i]],
                components,
            }).catch((err) => {
                detail = discordErrorDetail(err);
                return null;
            });

            if (!postedId) {
                // 🛟 Repli : le MÊME message **sans emoji d'application** — une référence
                // `<:nom:id>` que Discord ne connaît plus fait rejeter tout le message (400).
                const plainEmbeds = await buildMultiPostEmbeds(post, authorName, { plainEmoji: true });
                postedId = await postChannelMessage(post.discordChannelId, {
                    embeds: [plainEmbeds[i]],
                    components,
                }).catch(() => null);
                if (postedId) {
                    logger.warn(`[republishDjMultiLayout] donjon ${i + 1} publié SANS emoji d'application`, { postId, detail });
                }
            }

            if (!postedId) {
                logger.error(`[republishDjMultiLayout] message du donjon ${i + 1} refusé`, { postId, detail });
                return { success: false, error: `Discord a refusé le message du donjon ${i + 1}${detail ? ` (${detail})` : ""}` };
            }
            messageIds.push(postedId);
        }

        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: { dungeonsJson: withMultiMessageIds(post.dungeonsJson, messageIds) as any },
        });

        // Le message d'ouverture **devient** le chapeau : l'ancien contenu (N embeds +
        // N rangées dans un seul message) disparaît au profit des messages par donjon.
        if (post.discordMessageId) {
            await patchChannelMessage(post.discordChannelId, post.discordMessageId, {
                embeds: [await buildMultiChapeauEmbed(post, authorName)],
                components: buildMultiChapeauRow(guildId, post),
            }).catch(() => false);
        }

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        return { success: true, data: { messages: messageIds.length } as any };
    } catch (error) {
        logger.error("[republishDjMultiLayout]", error);
        return { success: false, error: "Erreur lors de la republication" };
    }
}

/**
 * Met à jour l'embed Discord existant (PATCH) quand les participants changent.
 */
export async function updateDjDiscordEmbed(guildId: string, postId: string) {
    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: {
                dungeon: { include: { achievements: { include: { challenge: { select: { id: true, name: true, iconUrl: true, slug: true } } } } } },
                defi: { select: { id: true, name: true, imageUrl: true, zone: true } },
                titan: { select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true } },
                profile: { select: { discordNickname: true, pseudoDofus: true, dofusPseudo: true, user: { select: { name: true } } } },
                participants: {
                    where: { status: { in: ["ACCEPTED", "PENDING"] } },
                    include: { profile: { select: { discordNickname: true, pseudoDofus: true, dofusPseudo: true, user: { select: { name: true } } } } },
                    orderBy: { createdAt: "asc" },
                },
            },
        });
        if (!post?.discordMessageId || !post?.discordChannelId) return;
        const authorName = post.profile?.discordNickname || post.profile?.pseudoDofus || post.profile?.dofusPseudo || post.profile?.user?.name || "Membre";
        const appUrl = getAppBaseUrl();
        const isMulti = getMultiDungeons(post.dungeonsJson).length > 0;
        const isOpen = post.status === "OPEN" || post.status === "FULL";

        let patchBody: Record<string, unknown>;
        if (isMulti) {
            const embeds = await buildMultiPostEmbeds(post, authorName);
            const messageIds = getMultiMessageIds(post.dungeonsJson);
            if (messageIds.length === embeds.length && post.discordChannelId) {
                // 🧺 Format « un message par donjon » : patchs **ciblés** (le mouvement d'un
                // joueur n'écrase plus les autres donjons) + le chapeau qui suit les places.
                // ⚠️ Un donjon **clôturé seul** a vu son message supprimé : le patcher
                // échouerait (404) et le recréer ferait réapparaître un groupe fermé.
                const entries = getMultiDungeons(post.dungeonsJson);
                for (let i = 0; i < embeds.length; i++) {
                    if (isDjDungeonClosed(entries[i])) continue;
                    await patchChannelMessage(post.discordChannelId, messageIds[i], {
                        embeds: [embeds[i]],
                        components: buildMultiDungeonRows(post, guildId, i),
                    }).catch(() => false);
                }
                if (post.discordMessageId) {
                    await patchChannelMessage(post.discordChannelId, post.discordMessageId, {
                        embeds: [await buildMultiChapeauEmbed(post, authorName)],
                        components: buildMultiChapeauRow(guildId, post),
                    }).catch(() => false);
                }
                return;
            }
            // Format historique (un seul message, N embeds + N rangées) : PATCH global.
            // `republishDjMultiLayout` fait passer le post au format par donjon.
            const components = buildMultiButtonRows(post, guildId);
            patchBody = { embeds, components };
        } else {
            const embed = await buildPostEmbed(post, authorName, guildId, post.participants);
            const isFull = post.status === "FULL";
            const inscribeLabel = isFull ? "⏳ File d'attente" : "S'inscrire";
            const buttonComponents: any[] = isOpen ? [
                // #169 — passe par dj:apply (modal classe) même pour les posts simples
                { type: 2, style: isFull ? 3 : 1, label: inscribeLabel, emoji: { name: "⚔️" }, custom_id: `dj:apply:${postId}` },
                { type: 2, style: 4, label: "Se désinscrire", emoji: { name: "🚪" }, custom_id: `dj:leave:${postId}` },
                { type: 2, style: 5, label: "Voir sur le site", emoji: { name: "🔗" }, url: `${appUrl}/dashboard/${guildId}/donjons-et-quetes` },
            ] : [
                { type: 2, style: 5, label: "Voir sur le site", emoji: { name: "🔗" }, url: `${appUrl}/dashboard/${guildId}/donjons-et-quetes` },
            ];

            if (post.dungeon?.dofuspourlesnoobsUrl || (post.questUrl && post.questUrl.includes("dofuspourlesnoobs"))) {
                buttonComponents.push({ type: 2, style: 5, label: "DofusPourLesNoobs", emoji: { name: "📙" }, url: post.dungeon?.dofuspourlesnoobsUrl || post.questUrl });
            }
            const ficheButton = dungeonFicheButton(appUrl, post.dungeon);
            if (ficheButton) buttonComponents.push(ficheButton);
            if (post.questId && post.questId !== -1) {
                buttonComponents.push({ type: 2, style: 5, label: "DofusDB", emoji: { name: "🗺️" }, url: `https://dofusdb.fr/fr/database/quest/${post.questId}` });
            }

            const components = [
                { type: 1, components: buttonComponents },
                buildClassSelectRow(`dj:class:${postId}`, "Choisir ma classe pour ce groupe…"),
                // Un post fermé n'a plus rien à suspendre : pas de bouton (le handler le
                // refuserait de toute façon, mais un bouton mort est un mensonge).
                ...(isOpen ? buildDjStandByRow(post) : []),
            ];
            patchBody = { embeds: [embed], components };
        }

        const ok = await patchChannelMessage(post.discordChannelId, post.discordMessageId, patchBody);
        if (!ok) logger.error("[updateDjDiscordEmbed] PATCH failed");

        // Sujet forum : le titre portait le tag de places calculé à la CRÉATION
        // (« [1/4] » à vie, même avec 2 inscrits) — on le resynchronise ici, à
        // chaque changement de composition. `syncDjThreadName` ne PATCH que si le
        // titre calculé diffère vraiment (quota Discord : 2 renommages / 10 min).
        if (isMulti) {
            // Titre multi = « +N » (la capacité est PAR donjon, pas de tag global).
            const entries = getMultiDungeons(post.dungeonsJson);
            await syncDjThreadName(guildId, post, entries.length > 1 ? ` +${entries.length - 1}` : "");
        } else {
            const accepted = (post.participants ?? []).filter((p: any) => p.status === "ACCEPTED").length + 1; // +1 créateur
            const bounded = Math.min(accepted, post.maxMembers);
            await syncDjThreadName(guildId, post, ` [${bounded}/${post.maxMembers}]`);
        }
    } catch (err) { logger.error("[updateDjDiscordEmbed]", err); }
}

/**
 * Supprime l'embed Discord (post fermé) : message ou thread forum supprimé.
 */
async function disableDjDiscordEmbed(guildId: string, discordChannelId: string | null, discordMessageId: string | null) {
    if (!discordChannelId || !discordMessageId) return;
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true }
        });
        
        const { deleteChannel, deleteChannelMessage } = await import("@/server/discord");
        
        // Si le discordChannelId de ce post n'est pas le salon général de notification des donjons,
        // c'est que c'est un thread/salon créé spécifiquement pour ce post (ex: forum). On supprime donc le salon entier.
        if (guildConfig?.djNotifyChannelId && discordChannelId !== guildConfig.djNotifyChannelId) {
            await deleteChannel(discordChannelId);
        } else {
            // Sinon, c'est un message classique dans le salon principal, on supprime juste le message.
            await deleteChannelMessage(discordChannelId, discordMessageId);
        }
    } catch (error) { 
        logger.error("[disableDjDiscordEmbed] Failed to clean up Discord message/channel:", error); 
    }
}

/**
 * Envoie un rappel (ping) aux participants acceptés sur Discord.
 */
export async function sendDjReminder(guildId: string, postId: string) {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true },
        });

        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: {
                dungeon: {
                    include: {
                        achievements: {
                            include: {
                                challenge: { select: { id: true, name: true, iconUrl: true, slug: true } },
                            },
                        },
                    },
                },
                defi: { select: { id: true, name: true, imageUrl: true, zone: true } },
                titan: { select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true } },
                profile: {
                    select: {
                        discordNickname: true,
                        pseudoDofus: true,
                        dofusPseudo: true,
                        userId: true,
                        user: { select: { name: true } }
                    }
                },
                // Include ALL participants (PENDING + ACCEPTED) to notify everyone who signed up
                participants: {
                    where: { status: { in: ["PENDING", "ACCEPTED"] } },
                    include: {
                        profile: {
                            select: {
                                userId: true,
                                discordNickname: true,
                                pseudoDofus: true,
                                dofusPseudo: true
                            }
                        }
                    }
                }
            }
        });

        if (!post) return { success: false, error: "Post introuvable" };
        if (post.profileId !== user.profileId) return { success: false, error: "Seul le leader peut envoyer un rappel" };
        // Stand-by : un rappel manuel contournerait la pause — on refuse explicitement.
        if (isStandByActive(post.standBy)) {
            return { success: false, error: "Ce groupe est en stand-by : reprends-le avant d'envoyer un rappel." };
        }

        // Spam Protection: 5 minutes cooldown
        const COOLDOWN_MS = 5 * 60 * 1000;
        if (post.lastReminderAt && (Date.now() - post.lastReminderAt.getTime() < COOLDOWN_MS)) {
            const remainingMinutes = Math.ceil((COOLDOWN_MS - (Date.now() - post.lastReminderAt.getTime())) / 60000);
            return { success: false, error: `Anti-spam : Veuillez attendre ${remainingMinutes} minute(s) avant le prochain rappel.` };
        }

        // Resolve Discord channel: post-specific channel first, then guild's default DJ channel
        const targetChannelId: string | null = post.discordChannelId || guildConfig?.djNotifyChannelId || null;

        const mentions: string[] = [];
        for (const p of post.participants) {
            const discordId = await getDiscordId(p.profile.userId);
            if (discordId) mentions.push(`<@${discordId}>`);
        }

        if (mentions.length === 0) return { success: false, error: "Aucun inscrit à notifier" };

        // Update cooldown timestamp regardless of Discord availability
        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: { lastReminderAt: new Date() }
        });

        // Send Discord ping if a channel is available
        if (targetChannelId) {
            const { sendDiscordRawEmbed } = await import("@/server/discord");
            const authorName = post.profile?.discordNickname || post.profile?.user?.name || "Leader";
            const embed = await buildPostEmbed(post, authorName, guildId);
            const modeLabel = post.mode === "TITAN" ? "TITAN" : post.mode === "DEFI" ? "DÉFI" : post.mode === "DONJON" ? "DONJON" : "QUÊTE";
            embed.title = `🔔 RAPPEL : ${modeLabel}`;
            embed.description = `⚠️ **Le leader demande votre attention pour le départ !**\n\n${embed.description}`;
            embed.color = 0x9333ea; // Purple for reminders
            await sendDiscordRawEmbed(guildId, targetChannelId, mentions.join(" "), embed);
        }

        return { success: true };
    } catch (error) {
        logger.error("[sendDjReminder]", error);
        return { success: false, error: "Erreur lors de l'envoi du rappel" };
    }
}

/**
 * Envoie une relance personnalisée (message libre) aux participants acceptés.
 * Réservé au leader du post. Rate limit : 24h.
 */
export async function sendDjCustomReminder(guildId: string, postId: string, customMessage: string) {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    if (!customMessage || customMessage.trim().length === 0) {
        return { success: false, error: "Le message ne peut pas être vide" };
    }
    if (customMessage.trim().length > 500) {
        return { success: false, error: "Le message est trop long (max 500 caractères)" };
    }

    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: {
                dungeon: {
                    include: {
                        achievements: {
                            include: {
                                challenge: { select: { id: true, name: true, iconUrl: true, slug: true } },
                            },
                        },
                    },
                },
                defi: { select: { id: true, name: true, imageUrl: true, zone: true } },
                titan: { select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true } },
                profile: {
                    select: {
                        discordNickname: true,
                        pseudoDofus: true,
                        dofusPseudo: true,
                        userId: true,
                        user: { select: { name: true } }
                    }
                },
                participants: {
                    where: { status: "ACCEPTED" },
                    include: {
                        profile: {
                            select: {
                                userId: true,
                                discordNickname: true,
                                pseudoDofus: true,
                                dofusPseudo: true
                            }
                        }
                    }
                }
            }
        });

        if (!post) return { success: false, error: "Post introuvable" };
        if (post.profileId !== user.profileId) return { success: false, error: "Seul le leader peut envoyer une relance" };
        // Stand-by : même refus que le rappel standard (la pause doit être un vrai silence).
        if (isStandByActive(post.standBy)) {
            return { success: false, error: "Ce groupe est en stand-by : reprends-le avant d'envoyer une relance." };
        }
        if (!post.discordChannelId) return { success: false, error: "Post non publié sur Discord" };

        // Rate limit : 24h
        const COOLDOWN_MS = 24 * 60 * 60 * 1000;
        if (post.lastReminderAt && (Date.now() - post.lastReminderAt.getTime() < COOLDOWN_MS)) {
            const remainingHours = Math.ceil((COOLDOWN_MS - (Date.now() - post.lastReminderAt.getTime())) / 3600000);
            return { success: false, error: `Anti-spam : Veuillez attendre encore ${remainingHours}h avant la prochaine relance.` };
        }

        const discordIds: string[] = [];
        const targetUserIds = Array.from(new Set([
            ...post.participants.map((p: any) => p.profile.userId),
            post.profile.userId,
        ].filter(Boolean)));
        for (const uid of targetUserIds) {
            const discordId = await getDiscordId(uid);
            if (discordId) discordIds.push(discordId);
        }

        if (discordIds.length === 0) return { success: false, error: "Aucun participant accepté à pinger" };

        // Filtre vocal « suivre le leader » (fail-open : sans état vocal, on pinge tout le monde).
        const leaderDiscordId = await getDiscordId(post.profile.userId);
        const { splitByVoice } = await import("@/server/voice-reminder-service");
        const { buildRaidReminderMentions } = await import("@/lib/raid-reminder");
        const split = await splitByVoice(guildId, discordIds, leaderDiscordId);
        const mentionsStr = buildRaidReminderMentions(split.absentDiscordIds);
        if (!mentionsStr) {
            // Tous déjà en vocal avec le leader : on enregistre quand même la relance (anti-spam).
            await (db as any).djSearchPost.update({
                where: { id: postId },
                data: { lastReminderAt: new Date() }
            });
            return { success: true, pinged: 0, skipped: split.presentCount };
        }

        const { sendDiscordRawEmbed } = await import("@/server/discord");

        const authorName = post.profile?.discordNickname || post.profile?.user?.name || "Leader";
        const postTitle = post.mode === "TITAN" 
            ? (post.titanName || post.titan?.name || "Titan")
            : post.mode === "DEFI"
            ? (post.defiName || post.defi?.name || "Défi")
            : post.mode === "DONJON"
            ? (post.dungeon?.name || "Donjon")
            : (post.questName || "Quête");

        const modeLabel = post.mode === "TITAN" ? "TITAN" : post.mode === "DEFI" ? "DÉFI" : post.mode === "DONJON" ? "DONJON" : "QUÊTE";

        const embed = {
            title: `📣 RELANCE DU LEADER — ${modeLabel}`,
            description: `**${postTitle}**\n\n💬 **Message du leader (${authorName}) :**\n> ${customMessage.trim()}${split.presentCount > 0 ? `\n\n🔊 ${split.presentCount} déjà en vocal non pingé(s).` : ""}`,
            color: 0xf59e0b, // Amber for custom reminders
            footer: { text: "SigilOS • Donjon-Finder — Relance personnalisée (absents du vocal uniquement)" },
            timestamp: new Date().toISOString(),
        };

        await sendDiscordRawEmbed(guildId, post.discordChannelId, mentionsStr, embed);

        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: { lastReminderAt: new Date() }
        });

        return { success: true, pinged: split.absentCount, skipped: split.presentCount };
    } catch (error) {
        logger.error("[sendDjCustomReminder]", error);
        return { success: false, error: "Erreur lors de l'envoi de la relance" };
    }
}





/**
 * 🧑‍🌾 PNJ donneur d'un post (id + nom) — résolu **localement** : l'id est lu dans le résumé de
 * quête déjà stocké (`contentJson`, texte d'objectif « Aller voir {npc,813} ») et le nom dans la
 * table PNJ du dépôt (`prisma/seed-data/npcs/npcs-client.json`, **6 494** entrées siphonnées du
 * client Dofus). Aucun appel réseau, aucune migration ; `null` (donc rien affiché) quand la quête
 * ne nomme personne — jamais un nom inventé, et le portrait n'existe nulle part (mesuré).
 */
async function resolvePostQuestNpc(questId: number | null | undefined): Promise<{ id: number; name: string } | null> {
    const id = Number(questId);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    const quest = await db.gameQuest.findFirst({ where: { dofusDbId: id }, select: { contentJson: true } });
    return resolveQuestNpc(quest?.contentJson, getNpcEntries());
}

async function buildPostEmbed(post: any, authorName: string, guildId: string, acceptedParticipants: any[] = []) {
    const appUrl = getAppBaseUrl();
    const isDungeon = post.mode === "DONJON";
    
    // Fetch creator's Discord ID for pinging
    let creatorDiscordId: string | null = null;
    if (post.profile?.userId) {
        const acc = await db.account.findFirst({
            where: { userId: post.profile.userId, provider: "discord" },
            select: { providerAccountId: true }
        });
        creatorDiscordId = acc?.providerAccountId || null;
    }

    // Pictos Dofus : emojis d'application si la synchro a été jouée, sinon les replis
    // unicode du catalogue (rendu identique à aujourd'hui). UN seul await par embed.
    const emo = await loadEmojiResolver();
    const title = post.mode === "DONJON"
        ? `${emo("dofus_dungeon")} RECHERCHE DONJON`
        : post.mode === "DEFI"
        ? `${emo("dofus_challenge")} RECHERCHE DÉFI`
        : post.mode === "TITAN"
        ? `${emo("dofus_titan")} RECHERCHE TITAN`
        : `${emo("dofus_quest")} RECHERCHE QUÊTE`;

    const fields: any[] = [];

    // Main Content Info
    if (isDungeon && post.dungeon) {
        fields.push({ 
            name: `${emo("dofus_dungeon")} Donjon`, 
            value: post.questName
                ? `**${post.questName}**\n*${post.dungeon.name} · Niveau ${post.dungeon.level}*`
                : `**${post.dungeon.name}**\n*Niveau ${post.dungeon.level}*`,
            inline: true 
        });
    } else if (post.mode === "DEFI") {
        const defiLabel = post.defiName || post.defi?.name || "Inconnu";
        fields.push({ 
            name: `${emo("dofus_challenge")} Défi`, 
            value: post.questName ? `**${post.questName}**\n*${defiLabel}*` : `**${defiLabel}**`,
            inline: true 
        });
    } else if (post.mode === "TITAN") {
        const titanLabel = post.titanName || post.titan?.name || "Inconnu";
        fields.push({ 
            name: `${emo("dofus_titan")} Titan`, 
            value: post.questName ? `**${post.questName}**\n*${titanLabel}*` : `**${titanLabel}**`,
            inline: true 
        });
    } else if (!isDungeon) {
        fields.push({ 
            name: `${emo("dofus_quest")} Quête`, 
            value: post.questUrl 
                ? `**[${post.questName || "Inconnue"}](${post.questUrl})**`
                : `**${post.questName || "Inconnue"}**`,
            inline: true 
        });
    }

    // Date prévue — TOUJOURS affichée : quand le créateur n'en a pas fixé (elle est
    // optionnelle), l'embed doit le DIRE plutôt que laisser un trou (un lecteur ne
    // peut pas distinguer « pas de date » de « date oubliée dans l'embed »).
    const dateStamp = formatDiscordDateStamp(post.targetDate);
    fields.push({
        name: `${emo("dofus_date")} Date prévue`,
        value: dateStamp
            ? `${dateStamp}\n(${dateStamp.replace(/:([A-Z])>/, ":R>")})`
            : "*Sans date pour l'instant*",
        inline: true,
    });

    // 🧑‍🌾 PNJ donneur (mode Quête) : même source que le dashboard (résumé stocké + table PNJ du
    // dépôt), donc l'embed et le site disent la même chose. Absent si la quête ne nomme personne.
    if (post.mode === "QUETE") {
        const npc = await resolvePostQuestNpc(post.questId);
        if (npc) fields.push({ name: "🧑‍🌾 Aller voir", value: npc.name, inline: true });
    }

    // New line for following fields
    fields.push({ name: "\u200b", value: "\u200b", inline: false });

    if (isDungeon && post.wantedAchievementIds.length > 0 && post.dungeon?.achievements) {
        const achNames = achievementLines(
            post.dungeon.achievements
                .filter((a: any) => post.wantedAchievementIds.includes(a.id))
                .map((a: any) => ({ name: a.challenge.name, iconUrl: a.challenge.iconUrl, slug: a.challenge.slug ?? null })),
            emo
        );
        if (achNames) {
            fields.push({ name: `${emo("dofus_success")} Succès visés`, value: achNames, inline: true });
            const ownersField = await buildAchievementOwnersField(
                extractDjPostAchievementTargets(post).find((target) => target.key === "single"),
                [
                    { profileId: post.profileId, pseudo: authorName },
                    ...(post.participants ?? [])
                        .filter((p: any) => p.status === "ACCEPTED")
                        .map((p: any) => ({
                            profileId: p.profileId ?? p.profile?.id ?? null,
                            pseudo: p.profile?.discordNickname || p.profile?.pseudoDofus || p.profile?.dofusPseudo || "Membre",
                        })),
                ],
                emo
            );
            if (ownersField) fields.push(ownersField);
        }
    }

    if (post.requiredClasses && post.requiredClasses.length > 0) {
        fields.push({ 
            name: `🎭 Classes recherchées`, 
            // Le picto de la classe précède son nom (comme sur le site) ; sans synchro
            // des emojis, on retombe sur le rendu historique `` `Cra` ``.
            value: post.requiredClasses
                .map((c: string) => {
                    const ref = classEmojiName(c) ? emo(classEmojiName(c)!) : "";
                    return ref ? `${ref} ${c}` : `\`${c}\``;
                })
                .join(" "),
            inline: true
        });
    }

    // Live participants list — ACCEPTED uniquement dans le compteur, PENDING en file d'attente.
    // Dispatch par classe : UN field inline PAR classe représentée (grille 3 colonnes).
    const acceptedParts = (post.participants ?? []).filter((p: any) => p.status === "ACCEPTED");
    const pendingParts = (post.participants ?? []).filter((p: any) => p.status === "PENDING");
    const totalCount = acceptedParts.length + 1; // +1 for creator

    const leadName = authorName;
    // Classe du créateur : son CHOIX explicite (stocké dans l'enveloppe `dungeonsJson`)
    // d'abord, sinon la classe principale du profil (comportement historique).
    let creatorClasse: string | null = getDjCreatorClass(post.dungeonsJson) ?? post.profile?.classe ?? null;
    if (!creatorClasse && post.profileId) {
        try {
            const creatorProfile = await (db as any).userProfile.findUnique({
                where: { id: post.profileId },
                select: { classe: true },
            });
            creatorClasse = creatorProfile?.classe ?? null;
        } catch { /* repli : créateur en « Sans classe » */ }
    }
    const memberFieldLabel = totalCount >= post.maxMembers
        ? `👥 Membres (${totalCount}/${post.maxMembers}) — COMPLET`
        : `👥 Membres (${totalCount}/${post.maxMembers})`;

    // Capacité TOUJOURS visible : le dispatch par classe remplaçait le field
    // « Membres » et le nombre max disparaissait de l'embed (les cartes du
    // dashboard l'affichaient toujours → retour utilisateur).
    const spotsLeft = Math.max(0, post.maxMembers - totalCount);
    const waitlistSuffix = pendingParts.length > 0 ? ` · ${pendingParts.length} en file` : "";
    fields.push({
        name: totalCount >= post.maxMembers
            ? `${emo("dofus_players")} Places (${totalCount}/${post.maxMembers}) — COMPLET`
            : `${emo("dofus_players")} Places (${totalCount}/${post.maxMembers})`,
        value: spotsLeft > 0
            ? `${spotsLeft} dispo${spotsLeft > 1 ? "s" : ""}${waitlistSuffix}`
            : `Complet${waitlistSuffix}`,
        inline: true,
    });

    // Composition par classe : le créateur y figure (il porte sa propre classe),
    // donc plus besoin d'un rendu spécial « personne n'a rejoint ».
    const dispatchEntries: DispatchEntry[] = [
        { line: `**${leadName}**`, classe: creatorClasse },
        ...acceptedParts.map((p: any) => {
            const n = p.profile?.discordNickname || p.profile?.pseudoDofus || p.profile?.dofusPseudo || "Membre";
            return { line: `• ${n}`, classe: p.classe ?? null } as DispatchEntry;
        }),
    ];
    // maxGroups 18 : les fields déjà posés (donjon, date, succès, classes
    // recherchées, places, file d'attente) + les groupes doivent tenir sous la
    // limite Discord de 25 fields par embed.
    fields.push(...buildClassDispatchFields(dispatchEntries, {
        emptyField: { name: memberFieldLabel, value: "*En attente de joueurs...*" },
        maxGroups: 18,
        emoji: emo,
    }));

    // File d'attente — affichée uniquement si des joueurs attendent
    if (pendingParts.length > 0) {
        const waitlistLines = pendingParts.map((p: any) => {
            const n = p.profile?.discordNickname || p.profile?.pseudoDofus || p.profile?.dofusPseudo || "Membre";
            return `• ${n}${p.classe ? ` *(${p.classe})*` : ""}`;
        });
        fields.push({
            name: `${emo("dofus_waitlist")} File d'attente (${pendingParts.length})`,
            value: waitlistLines.join("\n"),
            inline: false,
        });
    }

    const standByLine = standByEmbedLine(post.standBy);
    return {
        title,
        description: [
            ...(standByLine ? [standByLine, ""] : []),
            `👤 **${creatorDiscordId ? `<@${creatorDiscordId}>` : authorName}** cherche des compagnons !`,
            post.message ? `\n> ${post.message}` : "",
        ].filter(Boolean).join("\n"),
        color: post.mode === "DONJON" ? 0x818cf8 : post.mode === "DEFI" ? 0xf59e0b : post.mode === "TITAN" ? 0xf59e0b : 0x34d399,
        fields,
        // Illustration de l'embed : le « picto du boss » du site (asset partagé), pour le
        // donjon, le défi comme le titan. Le chemin relatif est résolu contre l'origine
        // publique — Discord ne charge que du https absolu.
        thumbnail: (() => {
            const source = post.mode === "TITAN"
                ? post.titan?.imageUrl
                : post.mode === "DEFI"
                ? post.defi?.imageUrl
                : post.mode === "DONJON"
                ? post.dungeon?.imageUrl
                : null;
            const url = embedCoverUrl(source, appUrl);
            return url ? { url } : undefined;
        })(),
        // 🗺️ Capture de zone d'une **quête** : la carte du monde autour de sa map de lancement,
        // avec le repère. Produite par NOTRE route (`/api/dj/minimap`, PNG) parce que Discord ne
        // lit pas de HTML et que DofusDB n'expose aucune image de quête (mesuré : 404 partout).
        // `questId = -1` = quête saisie à la main : pas de zone à situer.
        image: post.mode === "QUETE" && post.questId && post.questId > 0
            ? { url: `${appUrl}/api/dj/minimap?quest=${post.questId}` }
            : undefined,
        footer: {
            text: "SigilOS — Donjons & Quêtes",
        },
        url: `${appUrl}/dashboard/${guildId}/donjons-et-quetes`,
        timestamp: new Date().toISOString(),
    };
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

/**
 * Create a new DJ search post.
 */
export async function createDjPost(
    guildId: string,
    input: z.infer<typeof createPostSchema>
): Promise<ActionResponse<{ id: string }>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };
    const creatorProfileId = user.profileId;

    const parsed = createPostSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const { mentionRoleIds, creatorClass, memberProfileIds, memberClasses, datePoll, ...rest } = parsed.data;
    const mentionRoleId = mentionRoleIds.length > 0 ? mentionRoleIds.join(",") : null;
    if (datePoll) {
        const check = normalizeDatePollOptions(datePoll.options, new Date());
        if (!check.ok) return { success: false, error: check.error };
    }

    try {
        // Classe du créateur : validée contre SON roster (main + mules), fail-closed — une
        // classe qu'il ne possède pas n'est jamais écrite en silence. Dans le `try` : une
        // lecture de profil en échec doit produire un message, pas faire tomber l'action.
        const ownedCreatorClass = resolveOwnedClass(
            creatorClass,
            await loadClassProfileByProfileId(creatorProfileId)
        );
        if (!ownedCreatorClass.success) return { success: false, error: ownedCreatorClass.error };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, djPingRoleIds: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const preset = await loadDjPresetProfiles(guildConfig.id, memberProfileIds, creatorProfileId);
        if (!preset.ok) return { success: false, error: preset.error };
        const presetClasses = resolvePresetMemberClasses(preset.profiles, memberClasses);
        if (!presetClasses.ok) return { success: false, error: presetClasses.error };

        // SECURITY: Validate every mentionRoleId against the admin-configured whitelist
        if (mentionRoleIds.length > 0) {
            const allowedRoleIds: string[] = guildConfig.djPingRoleIds ?? [];
            const invalidRoles = mentionRoleIds.filter((id) => !allowedRoleIds.includes(id));
            if (invalidRoles.length > 0) {
                return { success: false, error: "Un ou plusieurs rôles mentionnés ne sont pas autorisés" };
            }
        }

        // Anti-spam: max 3 active posts per user
        const activeCount = await (db as any).djSearchPost.count({
            where: {
                profileId: user.profileId,
                guildId: guildConfig.id,
                status: "OPEN",
            },
        });
        if (activeCount >= MAX_ACTIVE_DJ_POSTS) {
            return { success: false, error: `Tu as déjà ${MAX_ACTIVE_DJ_POSTS} posts actifs. Ferme-en un pour en créer un nouveau.` };
        }

        let finalQuestUrl = rest.questUrl;
        if (rest.mode === "QUETE" && !finalQuestUrl && rest.questName) {
            const { getVerifiedDPLNUrl } = await import("@/lib/dofus-noobs-helper");
            finalQuestUrl = await getVerifiedDPLNUrl(rest.questName);
        }

        // Mode Défi : fail-closed sur l'existence du défi DANS la guilde + snapshot du nom.
        // (isolation tenant : un defiId d'une autre guilde ou un ancien défi global God est refusé)
        if (rest.mode === "DEFI") {
            if (!rest.defiId) return { success: false, error: "Défi requis" };
            const defi = await db.defi.findFirst({
                where: { id: rest.defiId, guildId: guildConfig.id },
                select: { id: true, name: true },
            });
            if (!defi) return { success: false, error: "Défi introuvable" };
            rest.defiName = defi.name;
        } else {
            rest.defiId = null;
            rest.defiName = null;
        }

        // Mode Titan : fail-closed sur l'existence du titan + snapshot canonique du nom.
        if (rest.mode === "TITAN") {
            if (!rest.titanId) return { success: false, error: "Titan requis" };
            const titan = await (db as any).titan.findUnique({
                where: { id: rest.titanId },
                select: { id: true, name: true, maxMembers: true },
            });
            if (!titan) return { success: false, error: "Titan introuvable" };
            rest.titanName = titan.name;
            // #Titan — la taille du groupe est FIXE = maxMembers du titan (pas plus, pas moins).
            rest.maxMembers = titan.maxMembers ?? rest.maxMembers;
        }

        const created = await withDjSerializableTransaction(async (tx) => {
            const createdPost = await (tx as any).djSearchPost.create({
                data: {
                    ...rest,
                    questUrl: finalQuestUrl,
                    guildId: guildConfig.id,
                    profileId: creatorProfileId,
                    mentionRoleId,
                    // Classe du créateur : dans l'enveloppe `dungeonsJson` (pas de colonne dédiée,
                    // le créateur n'est pas un participant). Absente ⇒ repli `profile.classe`.
                    ...(ownedCreatorClass.classe
                        ? { dungeonsJson: withDjCreatorClass(null, ownedCreatorClass.classe) }
                        : {}),
                    expiresAt: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
                    // Note: creator is NOT added as a participant — they occupy 1 slot implicitly
                },
                include: {
                    dungeon: {
                        include: {
                            achievements: {
                                include: {
                                    challenge: { select: { id: true, name: true, iconUrl: true, slug: true } },
                                },
                            },
                        },
                    },
                    defi: { select: { id: true, name: true, imageUrl: true, zone: true } },
                    titan: { select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true } },
                },
            });

            const plan = planDjPresetParticipants({
                post: { dungeonsJson: createdPost.dungeonsJson, maxMembers: createdPost.maxMembers },
                existingParticipants: [],
                targets: preset.profiles.map((profile) => ({ profileId: profile.id, userId: profile.userId })),
                dungeonIndex: null,
            });
            for (const entry of plan.entries) {
                await (tx as any).djSearchParticipant.create({
                    data: {
                        postId: createdPost.id,
                        profileId: entry.profileId,
                        userId: entry.userId,
                        classe: presetClasses.classes[entry.profileId] ?? null,
                        message: null,
                        status: entry.status,
                        dungeonIndex: entry.dungeonIndex,
                    },
                });
            }
            if (plan.fullSimplePost) {
                await (tx as any).djSearchPost.update({
                    where: { id: createdPost.id },
                    data: { status: "FULL" },
                });
            }
            return { post: createdPost, plan };
        });
        const { post, plan } = created;

        if (datePoll) {
            const createdPoll = await createPostDatePollRecord({
                guildId: guildConfig.id,
                creatorProfileId,
                sourceType: "DJ_POST",
                sourceId: post.id,
                dungeonIndex: null,
                options: datePoll.options,
                allowMultipleVotes: datePoll.allowMultipleVotes,
                mentionParticipants: datePoll.mentionParticipants,
                durationHours: datePoll.durationHours,
            });
            if (!createdPoll.ok) {
                await (db as any).djSearchPost.delete({ where: { id: post.id } }).catch(() => null);
                return { success: false, error: createdPoll.error };
            }
            const { createAuditLog } = await import("@/server/actions/audit-actions");
            await createAuditLog({
                guildId,
                actorUserId: user.id || "",
                actorName: user.name || "Membre",
                action: "POST_DATE_POLL_CREATED",
                targetType: "POLL",
                targetId: createdPoll.pollId,
                metadata: { sourceType: "DJ_POST", djPostId: post.id, optionsCount: datePoll.options.length },
            }).catch(() => null);
        }

        // Discord notification
        if (rest.isDiscordPublished) {
            const authorName = user.name || "Membre";
            const profileById = new Map(preset.profiles.map((profile) => [profile.id, profile]));
            const postForEmbed = {
                ...post,
                status: plan.fullSimplePost ? "FULL" : post.status,
                participants: plan.entries.map((entry) => ({
                    status: entry.status,
                    dungeonIndex: entry.dungeonIndex,
                    classe: presetClasses.classes[entry.profileId] ?? null,
                    profile: profileById.get(entry.profileId),
                })),
            };
            const embed = await buildPostEmbed(postForEmbed, authorName, guildId);
            const creatorDiscordId = await getDiscordId(user.id || "");
            await sendDiscordNotification(guildId, postForEmbed, embed, mentionRoleId, creatorDiscordId);
            await publishPostDatePollsForSource("DJ_POST", post.id).catch(() => null);
        }
        await notifyDjPresetTargets({
            guildId,
            entries: plan.entries,
            profiles: preset.profiles,
            title: post.questName || (post as any).dungeon?.name || "Groupe",
            imageUrl: (post as any).dungeon?.imageUrl ?? null,
        });


        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : best-effort, n'interrompt jamais la création.
        await syncDjMirror(guildId, post.id);
        return { success: true, data: { id: post.id } };
    } catch (error) {
        logger.error("[createDjPost]", error);
        return { success: false, error: "Erreur lors de la création du post" };
    }
}

/**
 * Mode multi-donjons (chantier #26) : UN SEUL post portant N donjons (2-5),
 * puis UN SEUL message Discord avec UN embed PAR donjon + UN seul ping.
 */
export async function createDjPosts(
    guildId: string,
    input: z.infer<typeof createMultiPostSchema>
): Promise<ActionResponse<{ id: string }>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };
    const creatorProfileId = user.profileId;

    const parsed = createMultiPostSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const { mentionRoleIds, posts, creatorClass, ...rest } = parsed.data;
    const mentionRoleId = mentionRoleIds.length > 0 ? mentionRoleIds.join(",") : null;
    for (const postInput of posts) {
        if (!postInput.datePoll) continue;
        const check = normalizeDatePollOptions(postInput.datePoll.options, new Date());
        if (!check.ok) return { success: false, error: check.error };
    }

    try {
        // Classe du créateur : même règle que les posts simples (roster, fail-closed), dans le
        // `try` pour qu'un échec de lecture du profil reste un message d'erreur.
        const ownedCreatorClass = resolveOwnedClass(
            creatorClass,
            await loadClassProfileByProfileId(creatorProfileId)
        );
        if (!ownedCreatorClass.success) return { success: false, error: ownedCreatorClass.error };

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, djPingRoleIds: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const preset = await loadDjPresetProfiles(
            guildConfig.id,
            posts.flatMap((p) => p.memberProfileIds ?? []),
            creatorProfileId
        );
        if (!preset.ok) return { success: false, error: preset.error };
        const presetById = new Map(preset.profiles.map((profile) => [profile.id, profile]));

        // Classes choisies par membre, donjon par donjon : validées contre le roster.
        const classesByPost = new Map<number, Record<string, string>>();
        for (let index = 0; index < posts.length; index += 1) {
            const postInput = posts[index];
            const profilesForPost = (postInput.memberProfileIds ?? [])
                .map((id) => presetById.get(id))
                .filter((profile): profile is DjPresetProfile => Boolean(profile));
            const resolved = resolvePresetMemberClasses(profilesForPost, postInput.memberClasses);
            if (!resolved.ok) return { success: false, error: resolved.error };
            classesByPost.set(index, resolved.classes);
        }

        // SECURITY: Validate every mentionRoleId against the admin-configured whitelist
        if (mentionRoleIds.length > 0) {
            const allowedRoleIds: string[] = guildConfig.djPingRoleIds ?? [];
            const invalidRoles = mentionRoleIds.filter((id) => !allowedRoleIds.includes(id));
            if (invalidRoles.length > 0) {
                return { success: false, error: "Un ou plusieurs rôles mentionnés ne sont pas autorisés" };
            }
        }

        // Anti-spam : UN post multi = UN post actif (même limite que les posts simples)
        const activeCount = await (db as any).djSearchPost.count({
            where: {
                profileId: user.profileId,
                guildId: guildConfig.id,
                status: "OPEN",
            },
        });
        if (activeCount >= MAX_ACTIVE_DJ_POSTS) {
            return { success: false, error: `Tu as déjà ${MAX_ACTIVE_DJ_POSTS} posts actifs. Ferme-en un pour en créer un nouveau.` };
        }

        // Charger les donjons avec leurs succès (snapshot pour l'embed + la carte)
        const dungeonIds = [...new Set(posts.map((p) => p.dungeonId))];
        const dungeons = await (db as any).dungeon.findMany({
            where: { id: { in: dungeonIds } },
            include: {
                achievements: { include: { challenge: { select: { id: true, name: true, iconUrl: true, slug: true } } } },
            },
        });
        const byId = new Map<string, any>(dungeons.map((d: any) => [d.id, d] as [string, any]));
        for (const p of posts) {
            if (!byId.has(p.dungeonId)) return { success: false, error: "Un ou plusieurs donjons sont invalides" };
        }

        // Snapshot JSON des N donjons (mode multi = UN SEUL post bien foutu)
        const multiItems = posts.map((p) => {
            const d = byId.get(p.dungeonId);
            return {
                dungeonId: p.dungeonId,
                name: d.name,
                bossName: d.bossName,
                level: d.level,
                imageUrl: d.imageUrl ?? null,
                wantedAchievementIds: p.wantedAchievementIds,
                achievements: (d.achievements ?? []).map((a: any) => ({
                    id: a.id,
                    name: a.challenge?.name ?? "Succès",
                    iconUrl: a.challenge?.iconUrl ?? null,
                    // Repli d'icône : le slug permet de retenter l'asset local si l'URL stockée
                    // ne charge pas (voir `achievementIconCandidates`).
                    slug: a.challenge?.slug ?? null,
                })),
                message: p.message,
                targetDate: p.targetDate,
                // #203 — taille du groupe par donjon (fallback : la valeur globale du post).
                maxMembers: p.maxMembers ?? rest.maxMembers,
                // #26 — classes recherchées **par donjon** (l'UI de création les demande donjon
                // par donjon ; la valeur globale du post reste pour les posts simples).
                requiredClasses: p.requiredClasses ?? [],
            };
        });
        // Enveloppe uniquement si le créateur a choisi sa classe (sinon : tableau, forme
        // historique) — `getMultiDungeons` lit les deux, les merges préservent `_creatorClass`.
        const dungeonsJson = ownedCreatorClass.classe
            ? withDjCreatorClass({ _items: multiItems }, ownedCreatorClass.classe)
            : multiItems;

        const created = await withDjSerializableTransaction(async (tx) => {
            const createdPost = await (tx as any).djSearchPost.create({
                data: {
                    mode: "DONJON",
                    dungeonId: null,
                    dungeonsJson,
                    questId: null,
                    questName: null,
                    questUrl: null,
                    wantedAchievementIds: [],
                    maxMembers: rest.maxMembers,
                    message: null,
                    targetDate: null,
                    requiredClasses: rest.requiredClasses,
                    isDiscordPublished: rest.isDiscordPublished,
                    mentionRoleId,
                    guildId: guildConfig.id,
                    profileId: creatorProfileId,
                    expiresAt: new Date(Date.now() + 100 * 365 * 24 * 60 * 60 * 1000),
                },
            });

            const existing: Array<{ profileId: string; status: string; dungeonIndex: number | null }> = [];
            const entries: Array<DjPresetEntry & { classe: string | null }> = [];
            const namesByProfile = new Map<string, string[]>();
            for (let index = 0; index < posts.length; index++) {
                const postInput = posts[index];
                const postClasses = classesByPost.get(index) ?? {};
                const targets = (postInput.memberProfileIds ?? [])
                    .map((id) => presetById.get(id))
                    .filter((profile): profile is DjPresetProfile => Boolean(profile))
                    .map((profile) => ({ profileId: profile.id, userId: profile.userId }));
                const plan = planDjPresetParticipants({
                    post: { dungeonsJson: createdPost.dungeonsJson, maxMembers: rest.maxMembers },
                    existingParticipants: existing,
                    targets,
                    dungeonIndex: index,
                });
                for (const entry of plan.entries) {
                    await (tx as any).djSearchParticipant.create({
                        data: {
                            postId: createdPost.id,
                            profileId: entry.profileId,
                            userId: entry.userId,
                            classe: postClasses[entry.profileId] ?? null,
                            message: null,
                            status: entry.status,
                            dungeonIndex: entry.dungeonIndex,
                        },
                    });
                    entries.push({ ...entry, classe: postClasses[entry.profileId] ?? null });
                    existing.push({
                        profileId: entry.profileId,
                        status: entry.status,
                        dungeonIndex: entry.dungeonIndex,
                    });
                    const dungeonName = byId.get(postInput.dungeonId)?.name;
                    if (dungeonName) {
                        const list = namesByProfile.get(entry.profileId) ?? [];
                        list.push(dungeonName);
                        namesByProfile.set(entry.profileId, list);
                    }
                }
            }
            return { post: createdPost, entries, namesByProfile };
        });
        const { post, entries, namesByProfile } = created;

        // Un sondage de dates par donjon (index = donjon, libellé = nom du donjon).
        for (let index = 0; index < posts.length; index += 1) {
            const datePoll = posts[index].datePoll;
            if (!datePoll) continue;
            const createdPoll = await createPostDatePollRecord({
                guildId: guildConfig.id,
                creatorProfileId,
                sourceType: "DJ_POST",
                sourceId: post.id,
                dungeonIndex: index,
                label: byId.get(posts[index].dungeonId)?.name ?? null,
                options: datePoll.options,
                allowMultipleVotes: datePoll.allowMultipleVotes,
                mentionParticipants: datePoll.mentionParticipants,
                durationHours: datePoll.durationHours,
            });
            if (!createdPoll.ok) {
                await (db as any).djSearchPost.delete({ where: { id: post.id } }).catch(() => null);
                return { success: false, error: createdPoll.error };
            }
            const { createAuditLog } = await import("@/server/actions/audit-actions");
            await createAuditLog({
                guildId,
                actorUserId: user.id || "",
                actorName: user.name || "Membre",
                action: "POST_DATE_POLL_CREATED",
                targetType: "POLL",
                targetId: createdPoll.pollId,
                metadata: { sourceType: "DJ_POST", djPostId: post.id, dungeonIndex: index, optionsCount: datePoll.options.length },
            }).catch(() => null);
        }

        // Discord : UN seul message, UN embed PAR donjon, UN seul ping
        if (rest.isDiscordPublished) {
            const authorName = user.name || "Membre";
            const profileById = new Map(preset.profiles.map((profile) => [profile.id, profile]));
            const postForEmbed = {
                ...post,
                participants: entries.map((entry) => ({
                    status: entry.status,
                    dungeonIndex: entry.dungeonIndex,
                    classe: entry.classe,
                    profile: profileById.get(entry.profileId),
                })),
            };
            const embeds = await buildMultiPostEmbeds(postForEmbed, authorName);
            logger.debug(`[createDjPosts] ${embeds.length} embed(s) Discord multi-donjons`);
            const creatorDiscordId = await getDiscordId(user.id || "");
            await sendMultiDiscordNotification(guildId, postForEmbed, embeds, mentionRoleId, creatorDiscordId, authorName);
            await publishPostDatePollsForSource("DJ_POST", post.id).catch(() => null);
        }
        await notifyDjPresetTargets({
            guildId,
            entries,
            profiles: preset.profiles,
            title: "Session multi-donjons",
            namesByProfile,
        });

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : best-effort.
        await syncDjMirror(guildId, post.id);
        return { success: true, data: { id: post.id } };
    } catch (error) {
        logger.error("[createDjPosts]", error);
        return { success: false, error: "Erreur lors de la création du post" };
    }
}

/**
 * Update a DJ post (creator only).
 * Cannot change dungeon/quest — only metadata fields.
 */
export async function updateDjPost(
    guildId: string,
    postId: string,
    payload: {
        maxMembers: number;
        message: string | null;
        targetDate: Date | null;
        wantedAchievementIds: string[];
        requiredClasses: string[];
        questName?: string | null;
        questUrl?: string | null;
        /** #26 — dates prévues par donjon (posts multi uniquement). */
        multiDungeonDates?: { targetDate: Date | null }[] | null;
        /** #26 — classes recherchées par donjon (posts multi uniquement, index = donjon). */
        multiDungeonClasses?: string[][] | null;
        /** Classe du créateur — `undefined` = ne pas toucher, `null` = effacer (repli profil). */
        creatorClass?: string | null;
    }
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    const parsed = updatePostSchema.safeParse(payload);
    if (!parsed.success) {
        logger.warn("[updateDjPost] payload invalide", { error: parsed.error.issues[0]?.message });
        return { success: false, error: "Données invalides" };
    }
    const data = parsed.data;

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const postBefore = await (db as any).djSearchPost.findFirst({
            where: { id: postId, guildId: guildConfig.id },
            select: { profileId: true, status: true, maxMembers: true, dungeonsJson: true, targetDate: true },
        });

        if (!postBefore) return { success: false, error: "Post introuvable" };
        if (postBefore.profileId !== user.profileId) return { success: false, error: "Seul le créateur peut modifier ce post" };
        if (postBefore.status === "CLOSED" || postBefore.status === "EXPIRED") return { success: false, error: "Impossible de modifier un post fermé" };

        const prevMax = postBefore.maxMembers ?? 1;

        // #26 — dates ET classes par donjon : on ne remplace QUE ce qui est fourni et on préserve
        // l'enveloppe `{ _items, _autoReminderCount, _messageIds }` écrite par les rappels / la
        // republication (la perdre rejouerait les rappels et détacherait les messages Discord).
        const mergedDates = Array.isArray(data.multiDungeonDates) && data.multiDungeonDates.length > 0
            ? mergeMultiDungeonTargetDates(postBefore.dungeonsJson, data.multiDungeonDates)
            : undefined;
        const mergedClasses = Array.isArray(data.multiDungeonClasses) && data.multiDungeonClasses.length > 0
            ? mergeMultiDungeonRequiredClasses(mergedDates ?? postBefore.dungeonsJson, data.multiDungeonClasses)
            : undefined;
        const multi = mergedClasses ?? mergedDates ?? null;

        // Replanification H-1 : si `targetDate` change (nouvelle heure ou passage
        // en indéfini), le marqueur `_h1ReminderSentAt` doit repartir à zéro pour
        // la nouvelle échéance — sinon le rappel du nouvel horaire ne partirait jamais.
        // Sans date (indéfini) : le cron H-1 ignore le post (`no-date`).
        const prevTargetMs = postBefore.targetDate ? new Date(postBefore.targetDate).getTime() : null;
        const nextTargetMs = data.targetDate ? new Date(data.targetDate).getTime() : null;
        let h1ResetJson: Record<string, unknown> | null = null;
        if (prevTargetMs !== nextTargetMs) {
            const baseJson =
                (multi && typeof multi === "object" && !Array.isArray(multi)
                    ? (multi as Record<string, unknown>)
                    : postBefore.dungeonsJson && typeof postBefore.dungeonsJson === "object" && !Array.isArray(postBefore.dungeonsJson)
                      ? (postBefore.dungeonsJson as Record<string, unknown>)
                      : {});
            const { _h1ReminderSentAt: _dropSent, _h1ReminderFor: _dropFor, ...rest } = baseJson as Record<string, unknown>;
            h1ResetJson = rest;
        }

        // Classe du créateur : `undefined` = champ non touché (édition d'autre chose),
        // `null`/vide = effacer le choix (repli sur `UserProfile.classe` à l'affichage).
        let creatorClassValue: string | null | undefined;
        if (data.creatorClass !== undefined) {
            const owned = resolveOwnedClass(
                data.creatorClass,
                await loadClassProfileByProfileId(postBefore.profileId)
            );
            if (!owned.success) return { success: false, error: owned.error };
            creatorClassValue = owned.classe;
        }

        // Enveloppe finale : merges par donjon (multi), remise à zéro H-1 si la date a
        // changé, puis `_creatorClass`. Écrite seulement si l'un des trois a bougé.
        const envelopeFromMerges = h1ResetJson ?? multi ?? null;
        const envelopeChanged = !!multi || !!h1ResetJson || creatorClassValue !== undefined;
        const nextEnvelope = creatorClassValue !== undefined
            ? withDjCreatorClass(envelopeFromMerges ?? postBefore.dungeonsJson, creatorClassValue)
            : envelopeFromMerges;

        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: {
                maxMembers: data.maxMembers,
                message: data.message,
                targetDate: data.targetDate,
                wantedAchievementIds: data.wantedAchievementIds,
                requiredClasses: data.requiredClasses,
                ...(envelopeChanged ? { dungeonsJson: nextEnvelope } : {}),
                // Modifiable uniquement pour les quêtes manuelles (pas de questId valide)
                ...(data.questName !== undefined && { questName: data.questName }),
                ...(data.questUrl !== undefined && { questUrl: data.questUrl }),
            },
        });

        // #169 — basculement AUTO file → inscrits : si le créateur AUGMENTE le nombre
        // de places, les membres en file d'attente (PENDING) sont promus dans l'ordre
        // d'arrivée jusqu'à la nouvelle capacité. Le statut du post reste aligné.
        if (data.maxMembers > prevMax) {
            const acceptedCount = await (db as any).djSearchParticipant.count({
                where: { postId, status: "ACCEPTED" },
            });
            // Le créateur occupe une place : la capacité restante se compte partout de la
            // même façon (`ACCEPTED + 1 créateur` vs `maxMembers`). L'oublier ici promouvait
            // un joueur de trop depuis la file — un groupe passé de 3/4 à 5/4 (mesure du
            // 30/10/2026, même symptôme que l'inscription Discord).
            const freeSlots = Math.max(0, data.maxMembers - (acceptedCount + 1));

            if (freeSlots > 0) {
                const waiting = await (db as any).djSearchParticipant.findMany({
                    where: { postId, status: "PENDING" },
                    orderBy: { createdAt: "asc" },
                    take: freeSlots,
                    select: { id: true, profile: { select: { userId: true } } },
                });

                if (waiting.length > 0) {
                    await (db as any).djSearchParticipant.updateMany({
                        where: { id: { in: waiting.map((w: any) => w.id) } },
                        data: { status: "ACCEPTED" },
                    });
                    logger.info(`[DJ #169] ${waiting.length} membre(s) promu(s) de la file vers inscrits (post ${postId})`);
                }
            }

            const refreshedCount = await (db as any).djSearchParticipant.count({
                where: { postId, status: "ACCEPTED" },
            });
            // Le créateur compte dans le groupe (même règle que joinDjPost et
            // buildPostEmbed : ACCEPTED + 1 créateur vs maxMembers). Un post MULTI ne
            // passe jamais FULL globalement : chaque donjon a sa propre capacité (#203).
            const newStatus = refreshedCount + 1 >= data.maxMembers ? "FULL" : "OPEN";
            if (
                getMultiDungeons(postBefore.dungeonsJson).length === 0
                && (postBefore.status === "OPEN" || postBefore.status === "FULL")
                && postBefore.status !== newStatus
            ) {
                await (db as any).djSearchPost.update({
                    where: { id: postId },
                    data: { status: newStatus },
                });
            }
        }

        // Rafraîchir systématiquement l'embed Discord (date, heure, message, succès, composition)
        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        await notifyDjUpdate(guildId);

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        // Miroir agenda (R1) : la date a peut-être changé → patch ou sortie.
        await syncDjMirror(guildId, postId);
        return { success: true };
    } catch (error) {
        logger.error("[updateDjPost]", error);
        return { success: false, error: "Erreur lors de la modification" };
    }
}

/**
 * Points de contribution DJ / quêtes — calcul délégué à la config admin
 * `GuildConfig.pointsConfig` (voir points-config-actions.ts, défauts alignés :
 * quête = 1, lvl 1-99 = 1, 100-149 = 2, 150-199 = 3, 200+ = 4).
 */

/**
 * #138 — Valide les succès d'un groupe à la clôture d'un post DJ/Quête.
 * Écrit UNE SEULE fois par (profil, succès) : un succès déjà validé n'est pas ré-écrit
 * (contrainte unique `profileId_achievementId` + `skipDuplicates`).
 * Tenant : on ne retient que les succès rattachés à un donjon PORTÉ PAR CE POST (simple
 * ou multi) — tout succès forgé hors du post est ignoré (fail-closed).
 */
async function applySuccessValidations(opts: {
    guildId: string; // discordGuildId
    post: { dungeonId: string | null; dungeonsJson?: unknown; profileId: string };
    successValidations: { dungeonId: string; achievementId: string }[];
    profileIds: string[];
}): Promise<{ created: number }> {
    const { successValidations, profileIds, post } = opts;
    if (!successValidations.length || profileIds.length === 0) return { created: 0 };

    // 1. Donjons autorisés = ceux portés par CE post.
    const allowedDungeonIds = new Set<string>();
    if (post.dungeonId) allowedDungeonIds.add(post.dungeonId);
    const multiList = getMultiDungeons(post.dungeonsJson);
    if (multiList.length > 0) {
        multiList.forEach((d) => {
            if (d?.dungeonId) allowedDungeonIds.add(String(d.dungeonId));
        });
    }

    const candidates = successValidations.filter(
        (s) => s?.achievementId && s?.dungeonId && allowedDungeonIds.has(s.dungeonId)
    );
    if (candidates.length === 0) return { created: 0 };

    // 2. Vérifier que chaque (succès, donjon) existe réellement dans le catalogue.
    const achievementIds = Array.from(new Set(candidates.map((s) => s.achievementId)));
    const realRows = await (db as any).dungeonAchievement.findMany({
        where: { id: { in: achievementIds } },
        select: { id: true, dungeonId: true },
    });
    const valid = new Map<string, string>(); // achievementId -> dungeonId
    realRows.forEach((r: any) => {
        if (allowedDungeonIds.has(r.dungeonId)) valid.set(r.id, r.dungeonId);
    });

    const uniqueProfiles = Array.from(new Set(profileIds));
    const data: any[] = [];
    for (const pid of uniqueProfiles) {
        for (const s of candidates) {
            const realDungeonId = valid.get(s.achievementId);
            if (realDungeonId) {
                data.push({ profileId: pid, dungeonId: realDungeonId, achievementId: s.achievementId, source: "GROUP" });
            }
        }
    }
    if (data.length === 0) return { created: 0 };

    try {
        const res = await (db as any).userDungeonProgress.createMany({ data, skipDuplicates: true });
        return { created: res.count ?? data.length };
    } catch (error) {
        logger.error("[applySuccessValidations]", error);
        return { created: 0 };
    }
}

/**
 * Mode Défi — clôture : valide le défi « je l'ai fait » pour les profils présents.
 * Idempotent (skipDuplicates) et fail-closed : ne crée rien si le défi n'existe pas.
 */
async function applyDefiValidation(
    profileIds: string[],
    defiId: string,
    guildId: string,
): Promise<{ created: number }> {
    const uniqueProfiles = Array.from(new Set(profileIds));
    if (uniqueProfiles.length === 0) return { created: 0 };
    try {
        // Le défi doit appartenir à la guilde du post (jamais un défi d'une autre guilde / global).
        const defi = await (db as any).defi.findFirst({
            where: { id: defiId, guildId },
            select: { id: true },
        });
        if (!defi) return { created: 0 };
        const data = uniqueProfiles.map((profileId) => ({ profileId, defiId, source: "GROUP" }));
        const res = await (db as any).userDefiProgress.createMany({ data, skipDuplicates: true });
        return { created: res.count ?? data.length };
    } catch (error) {
        logger.error("[applyDefiValidation]", error);
        return { created: 0 };
    }
}

/**
 * Mode Titan — clôture : valide le titan « je l'ai vaincu » pour les profils présents.
 * Idempotent (skipDuplicates) et fail-closed : ne crée rien si le titan n'existe pas.
 */
async function applyTitanValidation(profileIds: string[], titanId: string): Promise<{ created: number }> {
    const uniqueProfiles = Array.from(new Set(profileIds));
    if (uniqueProfiles.length === 0) return { created: 0 };
    try {
        const titan = await (db as any).titan.findUnique({ where: { id: titanId }, select: { id: true } });
        if (!titan) return { created: 0 };
        const data = uniqueProfiles.map((profileId) => ({ profileId, titanId, source: "GROUP" }));
        const res = await (db as any).userTitanProgress.createMany({ data, skipDuplicates: true });
        return { created: res.count ?? data.length };
    } catch (error) {
        logger.error("[applyTitanValidation]", error);
        return { created: 0 };
    }
}

/**
 * **Reprise de lead** d'un post DJ / quête (lot B, 30/10/2026) — le créateur ou un
 * administrateur désigne un **inscrit accepté** à sa place.
 *
 * Pourquoi : le post n'était modifiable et clôturable que par son `profileId`. Un créateur
 * parti / banni / archivé laissait donc un groupe **ingérable** — un admin pouvait le fermer,
 * mais personne ne pouvait reprendre l'organisation (même patron que `transferRaidLead`
 * pour les raids).
 *
 * Règles :
 *  - la cible doit être **inscrite et acceptée** sur ce post (jamais un tiers) ;
 *  - ses lignes de participation sont **supprimées** : le créateur compte déjà `+1` dans
 *    chaque donjon (`getDjDungeonStats`), les garder compterait la même personne deux fois ;
 *  - sa classe d'inscription est reprise comme classe du créateur (repli : son profil) ;
 *  - le statut ne bouge pas : le nombre de personnes du groupe est identique.
 */
export async function transferDjLead(
    guildId: string,
    postId: string,
    targetProfileId: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    const limit = await rateLimit(`dj-transfer:${guildId}:${user.id ?? "anon"}`, 5, 60_000);
    if (!limit.success) {
        return {
            success: false,
            error: limit.error
                ? "Sécurité momentanément indisponible, réessayez."
                : "Trop de transferts en peu de temps, réessayez plus tard.",
        };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const post = await (db as any).djSearchPost.findFirst({
            where: { id: postId, guildId: guildConfig.id },
            select: {
                id: true,
                guildId: true,
                profileId: true,
                status: true,
                dungeonsJson: true,
                questName: true,
                dungeon: { select: { name: true } },
            },
        });
        if (!post) return { success: false, error: "Post introuvable" };

        const djTenant = await assertPostGuildTenant(guildId, post.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };

        if (!canToggleStandBy({ isCreator: post.profileId === user.profileId, isAdmin: Boolean(user.isAdmin) })) {
            return { success: false, error: "Seul le créateur du post ou un administrateur peut transférer le lead." };
        }
        if (post.status === "CLOSED" || post.status === "EXPIRED") {
            return { success: false, error: "Un post fermé n'a plus de lead à transférer." };
        }
        if (targetProfileId === post.profileId) {
            return { success: false, error: "Cette personne est déjà le lead du groupe." };
        }

        // Isolation de guilde : la cible doit être un profil de CETTE guilde.
        const target = await (db as any).userProfile.findFirst({
            where: { id: targetProfileId, guildId: guildConfig.id },
            select: { id: true, userId: true, user: { select: { name: true } } },
        });
        if (!target) return { success: false, error: "Ce membre n'appartient pas à la guilde." };

        // Elle doit être **inscrite et acceptée** : on ne confie pas un groupe à un tiers.
        const targetSeats = await (db as any).djSearchParticipant.findMany({
            where: { postId, profileId: targetProfileId, status: "ACCEPTED" },
            select: { id: true, classe: true },
        });
        if (targetSeats.length === 0) {
            return { success: false, error: "La cible doit être inscrite et acceptée sur ce post." };
        }

        const nextCreatorClass = targetSeats.find((seat: any) => seat.classe)?.classe ?? null;

        // Le transfert libère une place (le créateur compte `+1`) : même invariant de
        // capacité que l'inscription → **même** transaction sérialisable, rejouée sur
        // conflit (un `$transaction` nu contournerait le helper et rouvrirait le 5/4).
        await withDjSerializableTransaction(async (tx: any) => {
            await tx.djSearchParticipant.deleteMany({ where: { postId, profileId: targetProfileId } });
            await tx.djSearchPost.update({
                where: { id: postId, guildId: guildConfig.id },
                data: {
                    profileId: targetProfileId,
                    dungeonsJson: withDjCreatorClass(post.dungeonsJson, nextCreatorClass),
                },
            });
        });

        await createAuditLog({
            guildId,
            actorUserId: user.id ?? "",
            actorName: user.name || "Membre",
            action: "FINDER_LEAD_TRANSFERRED" as any,
            targetType: "DJ_SEARCH_POST" as any,
            targetId: postId,
            metadata: {
                fromProfileId: post.profileId,
                toProfileId: targetProfileId,
                byAdmin: Boolean(user.isAdmin),
                releasedSeats: targetSeats.length,
            },
        });

        const postLabel = post.questName || post.dungeon?.name || "Groupe Donjon/Quête";
        const { createNotification } = await import("@/server/notifications/create");
        await createNotification(
            target.userId,
            "SYSTEM_INFO",
            "Tu es désormais lead d'un groupe",
            `${user.name || "Le créateur"} t'a transféré le lead du groupe **${postLabel}**.`,
            `/dashboard/${guildId}/donjons-et-quetes`,
            guildId,
            "DONJONS"
        ).catch(() => { });

        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        await syncDjMirror(guildId, postId).catch(() => null);
        notifyDjUpdate(guildId).catch(() => { });
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);

        return { success: true };
    } catch (error) {
        logger.error("[transferDjLead]", error);
        return { success: false, error: "Erreur lors du transfert de lead" };
    }
}

/**
 * **Stand-by** d'un post DJ / quête (30/10/2026) — pause posée par le **créateur** ou un
 * **administrateur**.
 *
 * Contrat (tranché le 30/10/2026, `@/lib/group-standby`) :
 *  - la pause suspend le **rappel H-1** (`dj-reminder-service`), les **relances
 *    d'inactivité** et la **clôture J+21** (`inactive-posts-actions`) ;
 *  - le post **reste ouvert** : les inscriptions ne changent pas, le statut non plus ;
 *  - la levée efface la pause ; un rappel déjà parti pour la même échéance n'est **pas**
 *    rejoué (les marqueurs H-1 ne sont pas touchés — seule une replanification les efface,
 *    cf. `updateDjPost`).
 *
 * `paused` est **idempotent** : poser une pause déjà posée ne réécrit rien et ne renvoie
 * pas d'erreur (un double clic Discord ne doit pas produire un refus).
 */
export async function setDjPostStandBy(
    guildId: string,
    postId: string,
    paused: boolean,
    reason?: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };

    const limit = await rateLimit(`dj-standby:${guildId}:${user.id ?? "anon"}`, 10, 60_000);
    if (!limit.success) {
        return {
            success: false,
            error: limit.error
                ? "Sécurité momentanément indisponible, réessayez."
                : "Trop de changements en peu de temps, réessayez plus tard.",
        };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const post = await (db as any).djSearchPost.findFirst({
            where: { id: postId, guildId: guildConfig.id },
            select: {
                id: true,
                guildId: true,
                profileId: true,
                status: true,
                standBy: true,
                profile: { select: { pseudoDofus: true, discordNickname: true, user: { select: { name: true } } } },
            },
        });
        if (!post) return { success: false, error: "Post introuvable" };

        const djTenant = await assertPostGuildTenant(guildId, post.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };

        // Créateur ou admin — même règle que la fermeture (`closeDjPost`).
        if (!canToggleStandBy({ isCreator: post.profileId === user.profileId, isAdmin: Boolean(user.isAdmin) })) {
            return { success: false, error: "Seul le créateur du post ou un administrateur peut le mettre en stand-by." };
        }
        if (post.status === "CLOSED" || post.status === "EXPIRED") {
            return { success: false, error: "Un post fermé ne peut pas être mis en stand-by." };
        }

        if (isStandByActive(post.standBy) === paused) {
            return { success: true, data: { standBy: paused } as any };
        }

        if (paused) {
            const state = buildStandBy({
                at: new Date(),
                userId: user.id ?? "",
                name:
                    post.profile?.pseudoDofus ||
                    post.profile?.discordNickname ||
                    post.profile?.user?.name ||
                    user.name ||
                    "un membre",
            });
            if (!state) return { success: false, error: "Impossible d'identifier l'auteur de la pause." };
            await (db as any).djSearchPost.update({
                where: { id: postId, guildId: guildConfig.id },
                data: { standBy: state as any },
            });
        } else {
            await (db as any).djSearchPost.update({
                where: { id: postId, guildId: guildConfig.id },
                data: { standBy: Prisma.DbNull },
            });
        }

        // Traçabilité : qui a suspendu / repris, et pourquoi (admin).
        await createAuditLog({
            guildId,
            actorUserId: user.id ?? "",
            actorName: user.name || "Membre",
            action: "FINDER_POST_STANDBY" as any,
            targetType: "DJ_SEARCH_POST" as any,
            targetId: postId,
            metadata: {
                paused,
                byAdmin: Boolean(user.isAdmin),
                reason: sanitizeName(reason ?? "", 300) || (paused ? "Mise en stand-by" : "Reprise"),
            },
        });

        // Le miroir agenda suit sa source (il n'a ni inscrits ni salon : il ne pinge pas,
        // mais il doit afficher le même état).
        await syncDjMirror(guildId, postId).catch(() => null);
        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        notifyDjUpdate(guildId).catch(() => { });
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);

        return { success: true, data: { standBy: paused } as any };
    } catch (error) {
        logger.error("[setDjPostStandBy]", error);
        return { success: false, error: "Erreur lors du changement de stand-by" };
    }
}

/**
 * Close a DJ search post (creator only) and award contribution points to validated participants.
 * The creator themselves gets 0 points.
 * @param validatedProfileIds - profileIds of participants who participated and should get points
 */
export async function closeDjPostWithContributions(
    guildId: string,
    postId: string,
    validatedProfileIds: string[],
    successValidations?: { dungeonId: string; achievementId: string }[]
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder || !user.profileId) return { success: false, error: "Accès refusé" };

    try {
        // Close the post — first fetch the dungeon level for point calculation
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            select: {
                profileId: true,
                guildId: true,
                discordChannelId: true,
                discordMessageId: true,
                dungeonId: true,
                dungeonsJson: true,
                mode: true,
                titanId: true,
                titan: { select: { level: true } },
                dungeon: { select: { level: true } },
            },
        });

        if (!post) return { success: false, error: "Post introuvable" };
        // #149 — Isolement tenant strict : le post doit appartenir à la guilde de l'appelant.
        const djTenant = await assertPostGuildTenant(guildId, post.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };
        // Only creator can close with contributions (admins use closeDjPost)
        if (post.profileId !== user.profileId) {
            return { success: false, error: "Seul le créateur peut valider la clôture" };
        }

        // Points de contribution personnalisables (config admin GuildConfig.pointsConfig)
        const guildCfg = await (db as any).guildConfig.findUnique({
            where: { id: post.guildId },
            select: { pointsConfig: true },
        });
        const pts = resolveDjContributionPoints(
            post.dungeon?.level ?? (post.mode === "TITAN" ? post.titan?.level : null),
            guildCfg?.pointsConfig
        );

        // Close the post
        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: { status: "CLOSED" },
        });
        await closePostDatePollsForSource("DJ_POST", postId, { removeMessages: true }).catch(() => null);

        // Distribution des points de contribution
        // #149 — les profils récompensés doivent appartenir à la guilde du post
        // (sinon un client malveillant peut injecter des points sur des profils d'autres guildes).
        const toReward = validatedProfileIds.filter((pid) => pid !== post.profileId);
        if (toReward.length > 0) {
            const rewardGuildId = post.guildId;
            const { count } = await db.userProfile.updateMany({
                where: { id: { in: toReward }, guildId: rewardGuildId },
                data: { contributionPoints: { increment: pts } },
            });
            if (count < toReward.length) {
                logger.warn(`[DJ #149] ${toReward.length - count} profil(s) récompensé(s) hors tenant ignoré(s)`);
            }
        }

        // #138 — Validation des succès pour TOUS les présents (participants validés + créateur).
        // Idempotent : les succès déjà validés ne sont pas ré-écrits (skipDuplicates).
        const successProfiles = Array.from(new Set([...validatedProfileIds, post.profileId]));
        if (successValidations && successValidations.length > 0 && successProfiles.length > 0) {
            await applySuccessValidations({ guildId, post, successValidations, profileIds: successProfiles });
        }

        // Mode Titan : valide le titan « je l'ai vaincu » pour tous les présents.
        if (post.mode === "TITAN" && post.titanId) {
            await applyTitanValidation(successProfiles, post.titanId);
        }

        // Désactiver l'embed Discord (fire-and-forget)
        disableDjDiscordEmbed(guildId, (post as any).discordChannelId ?? null, (post as any).discordMessageId ?? null).catch(() => { });

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        // Miroir agenda (R1) : post clôturé → COMPLETED (filigrane « Terminé »).
        await syncDjMirror(guildId, postId);
        return { success: true, data: { pointsAwarded: pts } };
    } catch (error) {
        logger.error("[closeDjPostWithContributions]", error);
        return { success: false, error: "Erreur lors de la fermeture" };
    }
}

/**
 * Ferme **UN** donjon d'un post multi-donjons (demande user du 23/10/2026).
 *
 * Différences assumées avec `closeDjPostWithContributions` :
 *  - seul le donjon visé est clôturé (`_items[i].closedAt`), les autres restent ouverts ;
 *  - points et succès ne concernent que **ce** donjon (les validations d'un autre donjon
 *    sont ignorées, jamais créditées) ;
 *  - l'embed Discord de ce donjon est supprimé, les autres messages restent en place ;
 *  - le post ne passe `CLOSED` que lorsque **tous** les donjons le sont.
 *
 * Garde d'état dans le `WHERE` (`status in OPEN/FULL`) : deux clics simultanés ne peuvent
 * pas clôturer deux fois le même donjon.
 */
export async function closeDjDungeon(
    guildId: string,
    postId: string,
    dungeonIndex: number,
    validatedProfileIds: string[],
    successValidations?: { dungeonId: string; achievementId: string }[]
): Promise<ActionResponse<{ closed: number; remaining: number }>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder || !user.profileId) return { success: false, error: "Accès refusé" };

    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            select: {
                profileId: true,
                guildId: true,
                status: true,
                discordChannelId: true,
                discordMessageId: true,
                dungeonsJson: true,
                mode: true,
                dungeon: { select: { level: true } },
            },
        });
        if (!post) return { success: false, error: "Post introuvable" };
        // #149 — Isolement tenant strict (le post doit appartenir à la guilde de l'appelant).
        const djTenant = await assertPostGuildTenant(guildId, post.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };
        if (post.profileId !== user.profileId) return { success: false, error: "Seul le créateur peut clôturer un donjon" };
        if (post.status === "CLOSED" || post.status === "EXPIRED") return { success: false, error: "Ce post est déjà fermé" };

        const entries = getMultiDungeons(post.dungeonsJson);
        if (entries.length === 0) {
            return { success: false, error: "Ce post ne contient qu'un donjon : utilise la clôture du groupe." };
        }
        if (!Number.isInteger(dungeonIndex) || dungeonIndex < 0 || dungeonIndex >= entries.length) {
            return { success: false, error: "Donjon introuvable" };
        }
        const entry = entries[dungeonIndex];
        if (isDjDungeonClosed(entry)) return { success: false, error: "Ce donjon est déjà clôturé" };

        // Points : seulement les inscrits **de ce donjon** (une ligne `dungeonIndex = null`
        // compte pour tous les donjons — posts créés avant le multi).
        const guildCfg = await (db as any).guildConfig.findUnique({
            where: { id: post.guildId },
            select: { pointsConfig: true },
        });
        const pts = resolveDjContributionPoints(entry.level ?? post.dungeon?.level, guildCfg?.pointsConfig);
        const participants = await (db as any).djSearchParticipant.findMany({
            where: { postId, status: "ACCEPTED", OR: [{ dungeonIndex }, { dungeonIndex: null }] },
            select: { profileId: true },
        });
        const allowedProfileIds = new Set<string>(
            participants.map((p: any) => p.profileId).filter(Boolean)
        );
        const toReward = Array.from(new Set(validatedProfileIds)).filter(
            (pid) => pid !== post.profileId && allowedProfileIds.has(pid)
        );
        if (toReward.length > 0) {
            await db.userProfile.updateMany({
                where: { id: { in: toReward }, guildId: post.guildId },
                data: { contributionPoints: { increment: pts } },
            });
        }
        // Succès : uniquement ceux **demandés sur ce donjon** (un client ne peut pas créditer
        // les succès d'un autre donjon du même post).
        const requestedAchievements = new Set(entry.wantedAchievementIds ?? []);
        const scopedValidations = (successValidations ?? []).filter(
            (v) => v.dungeonId === entry.dungeonId && requestedAchievements.has(v.achievementId)
        );
        const successProfiles = Array.from(new Set([...toReward, post.profileId]));
        if (scopedValidations.length > 0 && successProfiles.length > 0) {
            await applySuccessValidations({
                guildId,
                post: { ...post, dungeonId: entry.dungeonId },
                successValidations: scopedValidations,
                profileIds: successProfiles,
            });
        }

        const nextJson = withDjDungeonsClosed(post.dungeonsJson, [dungeonIndex]);
        if (!nextJson) return { success: false, error: "Donjon introuvable" };
        const remaining = openDjDungeonIndexes(nextJson).length;
        const allClosed = remaining === 0;

        const updated = await (db as any).djSearchPost.updateMany({
            where: { id: postId, status: { in: ["OPEN", "FULL"] } },
            data: { dungeonsJson: nextJson, ...(allClosed ? { status: "CLOSED" } : {}) },
        });
        if (updated.count === 0) return { success: false, error: "Ce post n'est plus ouvert" };
        await closePostDatePollsForSource("DJ_POST", postId, { removeMessages: true, dungeonIndex }).catch(() => null);

        // Discord — format « un message par donjon » : on supprime CELUI du donjon clôturé.
        // Les autres messages ne sont ni republiés ni re-pingés.
        const messageIds = getMultiMessageIds(post.dungeonsJson);
        const targetMessageId = messageIds[dungeonIndex];
        if (post.discordChannelId && targetMessageId) {
            await deleteChannelMessage(post.discordChannelId, targetMessageId).catch(() => false);
        }
        if (allClosed) {
            await disableDjDiscordEmbed(guildId, post.discordChannelId ?? null, post.discordMessageId ?? null).catch(() => { });
        } else {
            // Chapeau + donjons restants : places à jour (les messages supprimés sont sautés).
            updateDjDiscordEmbed(guildId, postId).catch(() => { });
        }

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : la clôture d'un donjon peut vider la session.
        await syncDjMirror(guildId, postId);
        return { success: true, data: { closed: dungeonIndex, remaining } };
    } catch (error) {
        logger.error("[closeDjDungeon]", error);
        return { success: false, error: "Erreur lors de la clôture du donjon" };
    }
}

/**
 * Lightweight guild member list for the close modal — no Discord API calls.
 * Returns only id, pseudo, and avatar of active guild members.
 */
export async function getDjGuildMembersForClose(
    guildId: string
): Promise<ActionResponse<{ id: string; name: string; image: string | null; classes: string[] }[]>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder || !user.profileId) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, status: "ACTIVE" },
            select: {
                id: true,
                discordNickname: true,
                pseudoDofus: true,
                classe: true,
                altPseudos: true,
                user: { select: { name: true, image: true } },
            },
            orderBy: { pseudoDofus: "asc" },
        });

        return {
            success: true,
            data: profiles.map((p) => ({
                id: p.id,
                name: getDisplayName(p),
                image: p.user.image,
                // Seules les classes (icônes + choix) — jamais les pseudos des mules.
                classes: getUserAllowedClasses(p),
            })),
        };
    } catch (error) {
        logger.error("[getDjGuildMembersForClose]", error);
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Close a DJ search post — admin/quick version, no contribution awards.
 */
export async function closeDjPost(
    guildId: string,
    postId: string,
    successValidations?: { dungeonId: string; achievementId: string }[],
    validatedProfileIds?: string[],
    reason?: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };

    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            select: { profileId: true, guildId: true, discordMessageId: true, discordChannelId: true, dungeonId: true, dungeonsJson: true, defiId: true, dungeon: { select: { name: true } } },
        });

        if (!post) return { success: false, error: "Post introuvable" };
        // #149 — Isolement tenant strict : un admin de la guilde A ne peut PAS fermer un post de la guilde B.
        const djTenant = await assertPostGuildTenant(guildId, post.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };
        const staffClosure = post.profileId !== user.profileId;
        if (staffClosure && !user.isAdmin && !user.canManageFinder) {
            return { success: false, error: "Tu ne peux fermer que tes propres posts" };
        }

        // #option-b — Fermeture par un staff/admin avec motif obligatoire (traçabilité).
        if (staffClosure) {
            const trimmedReason = (reason ?? "").trim();
            const safeReason = sanitizeName(trimmedReason, 500)?.trim() ?? "";
            if (!safeReason) {
                return { success: false, error: "Un motif est requis pour fermer le post d'un autre membre" };
            }
            await createAuditLog({
                guildId,
                actorUserId: user.id ?? "",
                actorName: user.name || (user.isAdmin ? "Admin" : "Staff"),
                action: "FINDER_POST_CLOSED" as any,
                targetType: "DJ_SEARCH_POST" as any,
                targetId: postId,
                metadata: {
                    reason: safeReason,
                    byAdmin: Boolean(user.isAdmin),
                    byStaff: !user.isAdmin,
                },
            });
            logger.info(`[closeDjPost] Fermeture staff du post ${postId} — motif: ${safeReason}`);
        }

        await (db as any).djSearchPost.update({
            where: { id: postId },
            data: { status: "CLOSED" },
        });
        await closePostDatePollsForSource("DJ_POST", postId, { removeMessages: true }).catch(() => null);

        // Chantier N (lot N-2a) : la sortie nourrit le flux de vie de la guilde — **une** ligne par
        // post (jamais une par participant), avec le nom du donjon quand il est connu.
        await emitGuildActivity({
            guildId: post.guildId,
            profileId: post.profileId,
            kind: "donjons",
            entityId: postId,
            detail: post.dungeon?.name ?? null,
            // Asset de l'objet annoncé : l'illustration du donjon bouclé (la bulle montre **où**).
            imageUrl: post.dungeon?.imageUrl ?? null,
            imageKind: "DUNGEON",
        });

        // #138 — Validation des succès (chemin admin : pas de points, mais succès possibles).
        const successProfiles = Array.from(new Set([...(validatedProfileIds ?? []), post.profileId]));
        if (successValidations && successValidations.length > 0 && successProfiles.length > 0) {
            await applySuccessValidations({ guildId, post, successValidations, profileIds: successProfiles });
        }

        // Mode Défi — clôture : tout le groupe présent valide le défi (« je l'ai fait »).
        if (post.defiId && successProfiles.length > 0) {
            await applyDefiValidation(successProfiles, post.defiId, post.guildId);
        }

        disableDjDiscordEmbed(guildId, post.discordChannelId, post.discordMessageId).catch(() => { });

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : post fermé → COMPLETED (filigrane « Terminé »).
        await syncDjMirror(guildId, postId);
        return { success: true };
    } catch (error) {
        logger.error("[closeDjPost]", error);
        return { success: false, error: "Erreur lors de la fermeture" };
    }
}

/**
 * Rejoindre un post DJ — **par donjon** pour un post multi (#26).
 *
 * `dungeonIndexes` : les donjons visés (0-based, bornés à `dungeonsJson`). Un post multi
 * **sans donjon choisi** est refusé : l'ancien comportement inscrivait une ligne
 * `dungeonIndex = null`, comptée dans **tous** les donjons (constat user du 16/10/2026 —
 * « une candidature unique c'est mal foutu »).
 *
 * Capacité **par donjon** (#203) : groupe plein ⇒ file d'attente (`PENDING`), jamais un
 * refus. Un post multi ne passe jamais `FULL` globalement.
 */
export async function joinDjPost(
    guildId: string,
    postId: string,
    options?: { classe?: string | null; message?: string | null; dungeonIndexes?: number[] | null }
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    try {
        // 🔒 Décision **et** écritures dans la même transaction sérialisable : deux clics
        // simultanés sur la dernière place ne peuvent pas passer tous les deux (l'un est
        // annulé en 40001, rejoué, puis relit la composition et part en file d'attente).
        const outcome = await withDjSerializableTransaction(async (tx) => {
            const post = await (tx as any).djSearchPost.findUnique({
                where: { id: postId },
                include: {
                    participants: {
                        where: { status: { in: ["ACCEPTED", "PENDING"] } },
                        select: { id: true, profileId: true, status: true, dungeonIndex: true },
                    },
                    profile: { select: { userId: true } },
                },
            });

            if (!post) return { ok: false as const, error: "Post introuvable" };
            // #149 — Isolement tenant strict : on ne peut rejoindre un post que sur SA guilde.
            const djTenant = await assertPostGuildTenant(guildId, post.guildId);
            if (!djTenant.ok) return { ok: false as const, error: djTenant.error || "Accès refusé" };
            if (post.status !== "OPEN" && post.status !== "FULL") return { ok: false as const, error: "Ce post n'est plus ouvert" };

            // Creator can't join their own post
            if (post.profileId === user.profileId) return { ok: false as const, error: "Tu es le créateur de ce post" };

            const entries = getMultiDungeons(post.dungeonsJson);
            const isMulti = entries.length > 0;
            const cleanClasse = options?.classe ? options.classe.trim().slice(0, 30) : null;
            const cleanMessage = options?.message ? options.message.trim().slice(0, 200) : null;

            // Donjons visés : bornés, dédoublonnés, triés (jamais un index hors session).
            const requested = isMulti
                ? [...new Set((options?.dungeonIndexes ?? [])
                    .map((n) => Math.floor(Number(n)))
                    .filter((n) => Number.isFinite(n) && n >= 0 && n < entries.length))]
                    .sort((a, b) => a - b)
                : [];
            if (isMulti && requested.length === 0) {
                return { ok: false as const, error: "Choisis au moins un donjon à rejoindre." };
            }

            const mine = post.participants.filter((p: any) => p.profileId === user.profileId);
            const targets: (number | null)[] = isMulti ? requested : [null];

            const joined: number[] = [];
            const waitlisted: number[] = [];
            let skipped = 0;

            for (const index of targets) {
                // « Déjà inscrit » : par donjon en multi, globalement sur un post simple.
                if (mine.some((p: any) => (isMulti ? p.dungeonIndex === index : true))) {
                    skipped += 1;
                    continue;
                }

                // Capacité **par donjon** (#203) — le créateur compte dans chaque groupe.
                // 🐛 Constat du 30/10/2026 : le comptage était réécrit ici avec
                // `p.status === "ACCEPTED"` sur une relation projetée sans `status` ⇒
                // toujours 0 inscrit ⇒ groupe jamais complet (5/4, 6/4). La décision passe
                // désormais par la règle partagée avec l'affichage.
                const capacity = resolveDjJoinCapacity(post, isMulti ? index : null);
                const newStatus = capacity.full ? "PENDING" : "ACCEPTED";

                await (tx as any).djSearchParticipant.create({
                    data: {
                        postId,
                        profileId: user.profileId,
                        userId: user.id!,
                        classe: cleanClasse,
                        message: cleanMessage,
                        status: newStatus,
                        dungeonIndex: isMulti ? index : null,
                    },
                });
                if (newStatus === "PENDING") waitlisted.push(index as number); else joined.push(index as number);
            }

            if (joined.length === 0 && waitlisted.length === 0) {
                return {
                    ok: false as const,
                    error: isMulti
                        ? "Tu es déjà inscrit à ce donjon (ou tu y es déjà en file d'attente)."
                        : "Tu as déjà rejoint ce groupe ou es en file d'attente",
                };
            }

            // Post simple : marquer FULL dès que le groupe est complet.
            // Un post multi ne passe jamais FULL globalement (#203).
            if (!isMulti && joined.length > 0) {
                // Même règle que la décision (ACCEPTED + créateur) + les inscriptions créées ici.
                const acceptedNow = resolveDjJoinCapacity(post, null).acceptedCount + joined.length;
                if (acceptedNow >= post.maxMembers) {
                    await (tx as any).djSearchPost.update({
                        where: { id: postId },
                        data: { status: "FULL" },
                    });
                }
            }

            return { ok: true as const, post, joined, waitlisted, skipped };
        });

        if (!outcome.ok) return { success: false, error: outcome.error };
        const { post, joined, waitlisted, skipped } = outcome;
        const entries = getMultiDungeons(post.dungeonsJson);

        // Notify post creator — UNE seule notification, quel que soit le nombre de donjons.
        if (post.profile?.userId && post.profile.userId !== user.id) {
            const creatorProfile = await (db as any).userProfile.findFirst({
                where: { userId: post.profile.userId },
                select: { notificationPrefs: true },
            });
            const notifPrefs = (creatorProfile?.notificationPrefs as any) || {};
            const wantsNotif = notifPrefs.donjons !== false;

            if (wantsNotif) {
                const { createNotification } = await import("@/server/notifications/create");
                const joinerName = user.name || "Un joueur";
                const postTitle = post.questName || post.dungeon?.name || "Groupe";
                // Les donjons visés **nomment** la candidature (« a rejoint X, Y »).
                const dungeonNames = [...joined, ...waitlisted]
                    .map((i) => entries[i]?.name)
                    .filter((n: string | undefined): n is string => !!n);
                const suffix = dungeonNames.length > 0 ? ` — ${dungeonNames.join(", ")}` : "";
                const onWaitlist = joined.length === 0;
                const msg = onWaitlist
                    ? `**${joinerName}** a rejoint la file d'attente de ton groupe « ${postTitle} »${suffix}`
                    : `**${joinerName}** a rejoint ton groupe « ${postTitle} »${suffix}`;
                await createNotification(
                    post.profile.userId,
                    "SYSTEM_INFO",
                    onWaitlist ? "Nouvelle demande en file d'attente" : "Nouvelle candidature DJ",
                    msg,
                    `/dashboard/${guildId}/donjons-et-quetes`,
                    guildId,
                    "DONJONS",
                    post.dungeon?.imageUrl ?? null,
                    "DUNGEON"
                );
            }
        }

        updateDjDiscordEmbed(guildId, postId).catch(() => { });

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : la composition affichée suit les inscrits.
        await syncDjMirror(guildId, postId);
        return {
            success: true,
            data: {
                waitlisted: waitlisted.length > 0 && joined.length === 0,
                joined: joined.length,
                waitlistedCount: waitlisted.length,
                skipped,
            } as any,
        };
    } catch (error) {
        logger.error("[joinDjPost]", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

const addDjParticipantByCreatorSchema = z.object({
    targetProfileId: z.string().min(1).max(64),
    dungeonIndexes: z.array(z.number().int().min(0).max(9)).max(10).nullable().optional(),
    /** Classe du membre inscrit (une de ses classes possédées) — validée côté serveur. */
    classe: z.string().trim().max(30).nullable().optional(),
});

/**
 * Inscrire **un autre membre** à un post DJ — réservé au créateur du post ou à un admin.
 *
 * Mêmes règles que `joinDjPost` : isolement tenant, post ouvert, cible active de la
 * guilde du post, capacité par donjon (`resolveDjJoinCapacity`), groupe plein ⇒ file
 * d'attente (`PENDING`), post simple ⇒ `FULL` quand le groupe est complet, jamais de
 * doublon, notification de la cible et miroirs Discord/agenda après le commit.
 * Auth + RBAC fail-closed, Zod borné, rate limit Redis (20/min par organisateur).
 */
export async function addDjParticipantByCreator(
    guildId: string,
    postId: string,
    targetProfileId: string,
    options?: { dungeonIndexes?: number[] | null; classe?: string | null }
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const parsed = addDjParticipantByCreatorSchema.safeParse({
        targetProfileId,
        dungeonIndexes: options?.dungeonIndexes ?? null,
        classe: options?.classe ?? undefined,
    });
    if (!parsed.success) return { success: false, error: "Données invalides" };

    const limiter = await rateLimit(`dj-creator-add:${guildId}:${user.profileId}`, 20, 60_000);
    if (!limiter.success) {
        return { success: false, code: "RATE_LIMITED", error: "Trop de requêtes, réessaie dans un instant." } as ActionResponse;
    }

    try {
        const outcome = await withDjSerializableTransaction(async (tx) => {
            const post = await (tx as any).djSearchPost.findUnique({
                where: { id: postId },
                include: {
                    participants: {
                        select: { id: true, profileId: true, status: true, dungeonIndex: true },
                    },
                    profile: { select: { userId: true } },
                },
            });

            if (!post) return { ok: false as const, error: "Post introuvable" };
            const djTenant = await assertPostGuildTenant(guildId, post.guildId);
            if (!djTenant.ok) return { ok: false as const, error: djTenant.error || "Accès refusé" };

            // RBAC : créateur du post ou administrateur de la guilde uniquement.
            if (post.profileId !== user.profileId && !user.isAdmin) {
                return { ok: false as const, error: "Seul le créateur du post ou un administrateur peut inscrire un membre." };
            }
            if (post.status !== "OPEN" && post.status !== "FULL") {
                return { ok: false as const, error: "Ce post n'est plus ouvert" };
            }
            if (parsed.data.targetProfileId === post.profileId) {
                return { ok: false as const, error: "Le créateur occupe déjà sa place." };
            }

            // Isolation de guilde : la cible doit être un profil actif de la guilde du post.
            const target = await (tx as any).userProfile.findFirst({
                where: {
                    id: parsed.data.targetProfileId,
                    guildId: post.guildId,
                    status: "ACTIVE",
                },
                select: {
                    id: true,
                    userId: true,
                    discordNickname: true,
                    pseudoDofus: true,
                    classe: true,
                    altPseudos: true,
                    notificationPrefs: true,
                },
            });
            if (!target?.userId) return { ok: false as const, error: "Membre introuvable dans cette guilde" };

            // Classe choisie : validée contre le roster de la cible (fail-closed).
            const ownedClass = resolveOwnedClass(parsed.data.classe ?? null, target);
            if (!ownedClass.success) return { ok: false as const, error: ownedClass.error };

            const entries = getMultiDungeons(post.dungeonsJson);
            const isMulti = entries.length > 0;
            const requested = isMulti
                ? [...new Set((parsed.data.dungeonIndexes ?? [])
                    .map((n) => Math.floor(Number(n)))
                    .filter((n) => Number.isFinite(n) && n >= 0 && n < entries.length))]
                    .sort((a, b) => a - b)
                : [];
            if (isMulti && requested.length === 0) {
                return { ok: false as const, error: "Choisis au moins un donjon à attribuer." };
            }

            const targets: (number | null)[] = isMulti ? requested : [null];
            const existing = post.participants.filter((p: any) => p.profileId === target.id);
            const joined: number[] = [];
            const waitlisted: number[] = [];
            let skipped = 0;

            for (const index of targets) {
                if (existing.some((p: any) => (isMulti ? p.dungeonIndex === index : true))) {
                    skipped += 1;
                    continue;
                }
                const capacity = resolveDjJoinCapacity(post, isMulti ? index : null);
                const newStatus: "ACCEPTED" | "PENDING" = capacity.full ? "PENDING" : "ACCEPTED";
                await (tx as any).djSearchParticipant.create({
                    data: {
                        postId,
                        profileId: target.id,
                        userId: target.userId,
                        classe: ownedClass.classe,
                        message: null,
                        status: newStatus,
                        dungeonIndex: isMulti ? index : null,
                    },
                });
                if (newStatus === "PENDING") waitlisted.push(index as number);
                else joined.push(index as number);
            }

            if (joined.length === 0 && waitlisted.length === 0) {
                return {
                    ok: false as const,
                    error: isMulti
                        ? "Ce membre est déjà inscrit à ce donjon (ou en file d'attente)."
                        : "Ce membre est déjà inscrit ou en file d'attente.",
                };
            }

            if (!isMulti && joined.length > 0) {
                const acceptedNow = resolveDjJoinCapacity(post, null).acceptedCount + joined.length;
                if (acceptedNow >= post.maxMembers) {
                    await (tx as any).djSearchPost.update({
                        where: { id: postId },
                        data: { status: "FULL" },
                    });
                }
            }

            return { ok: true as const, post, target, joined, waitlisted, skipped, entries };
        });

        if (!outcome.ok) return { success: false, error: outcome.error };
        const { post, target, joined, waitlisted, skipped, entries } = outcome;

        // Notifier la cible (après le commit, jamais dans la transaction rejouable).
        if (target.notificationPrefs?.donjons !== false) {
            try {
                const { createNotification } = await import("@/server/notifications/create");
                const postTitle = post.questName || post.dungeon?.name || "Groupe";
                const names = [...joined, ...waitlisted]
                    .map((i) => entries[i]?.name)
                    .filter((n: string | undefined): n is string => !!n);
                const suffix = names.length > 0 ? ` — ${names.join(", ")}` : "";
                const onWaitlist = joined.length === 0;
                await createNotification(
                    target.userId,
                    "SYSTEM_INFO",
                    "Inscription à un groupe DJ",
                    `Tu as été inscrit${onWaitlist ? " en file d'attente" : ""} au groupe « ${postTitle} »${suffix} par l'organisateur.`,
                    `/dashboard/${guildId}/donjons-et-quetes`,
                    guildId,
                    "DONJONS",
                    post.dungeon?.imageUrl ?? null,
                    "DUNGEON"
                );
            } catch (notifyError) {
                logger.warn("[addDjParticipantByCreator] notification de la cible échouée (non bloquant)", {
                    error: String(notifyError),
                });
            }
        }

        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        await syncDjMirror(guildId, postId);
        return {
            success: true,
            data: {
                waitlisted: waitlisted.length > 0 && joined.length === 0,
                joined: joined.length,
                waitlistedCount: waitlisted.length,
                skipped,
            } as any,
        };
    } catch (error) {
        logger.error("[addDjParticipantByCreator]", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

/**
 * Quitter un post DJ — **par donjon** (#26).
 *
 * `dungeonIndex` : le donjon visé. Sans index, on ne devine que s'il n'existe qu'**une**
 * seule participation : un bouton « Se désinscrire » ne doit jamais retirer la place d'un
 * autre donjon (constat Discord du 16/10/2026 — `dj:leave:{postId}:{idx}` était ignoré).
 */
export async function leaveDjPost(
    guildId: string,
    postId: string,
    dungeonIndex?: number | null
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    try {
        // 🔒 Départ **et** promotion depuis la file dans la même transaction sérialisable :
        // une inscription concurrente sur la place libérée ne peut pas la prendre en même
        // temps que le premier de la file (sinon 5/4). La notification part après le commit.
        const outcome = await withDjSerializableTransaction(async (tx) => {
            const post = await (tx as any).djSearchPost.findUnique({
                where: { id: postId },
                select: { profileId: true, status: true, maxMembers: true, guildId: true, dungeonsJson: true },
            });
            if (!post) return { ok: false as const, error: "Post introuvable" };
            // #149 — Isolement tenant strict.
            const djTenant = await assertPostGuildTenant(guildId, post.guildId);
            if (!djTenant.ok) return { ok: false as const, error: djTenant.error || "Accès refusé" };

            // Can't leave own post (must close instead)
            if (post.profileId === user.profileId) {
                return { ok: false as const, error: "Utilise 'Fermer' pour quitter ton propre post" };
            }

            const entries = getMultiDungeons(post.dungeonsJson);
            const mine = await (tx as any).djSearchParticipant.findMany({
                where: { postId, profileId: user.profileId },
                select: { id: true, status: true, dungeonIndex: true },
            });
            if (mine.length === 0) return { ok: false as const, error: "Tu n'es pas dans ce groupe" };

            // Cible : le donjon demandé, la ligne « sans donjon » demandée explicitement
            // (`null`), ou l'unique participation du joueur. Jamais « la première trouvée ».
            const target = dungeonIndex === null
                ? mine.find((p: any) => p.dungeonIndex == null)
                : dungeonIndex !== undefined
                    ? mine.find((p: any) => p.dungeonIndex === dungeonIndex)
                    : mine.length === 1 ? mine[0] : null;
            if (!target) {
                return {
                    ok: false as const,
                    error: dungeonIndex !== undefined
                        ? "Tu n'es pas inscrit à ce donjon"
                        : "Précise le donjon à quitter (tu es inscrit à plusieurs donjons de cette session).",
                };
            }

            const wasAccepted = target.status === "ACCEPTED";
            const leftIndex: number | null = target.dungeonIndex ?? null;

            await (tx as any).djSearchParticipant.delete({
                where: { id: target.id },
            });

            let promoted: { userId: string; dungeonName: string | null } | null = null;

            if (wasAccepted) {
                const isMulti = entries.length > 0 && leftIndex != null;
                const maxMembers = isMulti ? (entries[leftIndex as number]?.maxMembers ?? post.maxMembers) : post.maxMembers;
                // Places restantes **de ce groupe** : la même règle que le join (#203) — un
                // inscrit sans donjon reste compté partout (legacy), jamais promu en douce.
                const remainingAccepted = await (tx as any).djSearchParticipant.count({
                    where: {
                        postId,
                        status: "ACCEPTED",
                        ...(isMulti ? { OR: [{ dungeonIndex: leftIndex }, { dungeonIndex: null }] } : {}),
                    },
                });
                const newAcceptedTotal = remainingAccepted + 1; // +1 creator

                if (newAcceptedTotal < maxMembers) {
                    // Place libérée — on promeut le premier PENDING **de ce même donjon**
                    // (les files d'attente sont distinctes : promouvoir celui d'un autre donjon
                    // ferait grossir un groupe qui n'a rien libéré).
                    const firstWaiting = await (tx as any).djSearchParticipant.findFirst({
                        where: {
                            postId,
                            status: "PENDING",
                            ...(isMulti ? { OR: [{ dungeonIndex: leftIndex }, { dungeonIndex: null }] } : {}),
                        },
                        orderBy: { createdAt: "asc" },
                        include: { profile: { select: { userId: true } } },
                    });

                    if (firstWaiting) {
                        await (tx as any).djSearchParticipant.update({
                            where: { id: firstWaiting.id },
                            data: { status: "ACCEPTED" },
                        });
                        const promotedUserId = firstWaiting.profile?.userId;
                        if (promotedUserId) {
                            promoted = {
                                userId: promotedUserId,
                                dungeonName: isMulti ? (entries[leftIndex as number]?.name ?? null) : null,
                            };
                        }
                    }

                    // Réouvrir : un post multi ne passe jamais FULL globalement (#203).
                    if (!isMulti && post.status === "FULL") {
                        await (tx as any).djSearchPost.update({
                            where: { id: postId },
                            data: { status: "OPEN" },
                        });
                    }
                }
            }

            return { ok: true as const, leftIndex, promoted };
        });

        if (!outcome.ok) return { success: false, error: outcome.error };
        const { leftIndex, promoted } = outcome;
        await removePostDatePollVotesForVoter("DJ_POST", postId, user.profileId, {
            dungeonIndex: leftIndex ?? null,
        }).catch(() => null);

        // Notification **après le commit** : une transaction rejouée ne notifie jamais deux fois.
        if (promoted) {
            const { createNotification } = await import("@/server/notifications/create");
            await createNotification(
                promoted.userId,
                "SYSTEM_INFO",
                "Place disponible dans un groupe DJ",
                `Une place s'est libérée${promoted.dungeonName ? ` sur **${promoted.dungeonName}**` : ""} dans ton groupe en attente — tu es maintenant **inscrit** !`,
                `/dashboard/${guildId}/donjons-et-quetes`,
                guildId,
                "DONJONS"
            );
        }

        updateDjDiscordEmbed(guildId, postId).catch(() => { });

        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        await notifyDjUpdate(guildId);
        // Miroir agenda (R1) : la composition affichée suit les inscrits.
        await syncDjMirror(guildId, postId);
        return { success: true, data: { dungeonIndex: leftIndex } as any };
    } catch (error) {
        logger.error("[leaveDjPost]", error);
        return { success: false, error: "Erreur lors du départ" };
    }
}

// ---------------------------------------------------------------------------
// INTERNAL VARIANTS (for Discord interactions — no session required)
// ---------------------------------------------------------------------------

/**
 * Join a DJ post directly by profileId (used by Discord interactions endpoint).
 */
export async function internalJoinDjPost(
    postId: string,
    profileId: string,
    userId: string,
    dungeonIndex?: number,
    classe?: string | null,
    message?: string | null
): Promise<ActionResponse> {
    try {
        // #169 — classe/message transmis par la modal Discord (bornés, jamais de null → "")
        const cleanClasse = classe ? classe.trim().slice(0, 30) : "";
        const cleanMessage = message ? message.trim().slice(0, 200) : "";

        // 🔒 Décision **et** écriture dans la même transaction sérialisable : deux clics
        // simultanés sur la dernière place ne peuvent pas passer tous les deux. PostgreSQL
        // annule l'un des deux (40001), le rejeu relit la composition et l'envoie en file.
        const outcome = await withDjSerializableTransaction(async (tx) => {
            const post = await (tx as any).djSearchPost.findUnique({
                where: { id: postId },
                include: {
                    // 🐛 Constat du 30/10/2026 (groupe de 4 affiché **5/4**, jamais mis en
                    // file d'attente) : la projection ne portait pas `status`, alors que la
                    // règle de capacité teste `p.status === "ACCEPTED"` ⇒ `undefined ===
                    // "ACCEPTED"` toujours faux ⇒ compteur figé à 1 (créateur seul) ⇒ toute
                    // inscription Discord acceptée, et post jamais passé `FULL`.
                    // `status` est donc projeté **et** la relation n'est plus pré-filtrée :
                    // la règle partagée (`resolveDjJoinCapacity`) voit la vérité complète.
                    participants: { select: { id: true, status: true, dungeonIndex: true } },
                },
            });

            if (!post) return { ok: false as const, error: "Post introuvable" };
            if (post.status !== "OPEN" && post.status !== "FULL") return { ok: false as const, error: "Ce post n'est plus ouvert" };
            if (post.profileId === profileId) return { ok: false as const, error: "Tu es le créateur de ce post" };

            // #26 multi-donjons : borne l'index du donjon rejoint (0-based, < nb de donjons)
            const multiEntries: any[] = getMultiDungeons(post.dungeonsJson);
            const joinedDungeonIndex =
                multiEntries.length > 0
                    ? (Number.isFinite(dungeonIndex) ? Math.max(0, Math.min(dungeonIndex as number, multiEntries.length - 1)) : undefined)
                    : undefined;

            // #26 multi-donjons : pour un post multi, on n'autorise pas de rejoindre le MÊME
            // donjon deux fois (même dungeonIndex), mais on autorise de rejoindre des donjons différents.
            // Pour un post simple (monodonjons), on bloque toute double inscription au post.
            const existingWhere = multiEntries.length > 0 && joinedDungeonIndex != null
                ? { postId, profileId, dungeonIndex: joinedDungeonIndex }
                : { postId, profileId };
            const existing = await (tx as any).djSearchParticipant.findFirst({ where: existingWhere });
            if (existing) return {
                ok: false as const,
                error: multiEntries.length > 0
                    ? "Tu es déjà inscrit à ce donjon dans ce groupe"
                    : "Tu as déjà rejoint ce groupe",
            };

            // #203 — la décision de capacité vient de la règle partagée avec l'affichage
            // (créateur inclus, PENDING exclu, capacité par donjon en multi). Sans index sur
            // un post multi, l'inscrit compte dans **tous** les groupes : il n'entre que si
            // chacun a une place (fail-closed).
            const capacity = resolveDjJoinCapacity(post, joinedDungeonIndex ?? null);

            // Si complet → file d'attente PENDING (ne jamais bloquer, file d'attente au lieu de refus)
            const newStatus: "ACCEPTED" | "PENDING" = capacity.full ? "PENDING" : "ACCEPTED";

            await (tx as any).djSearchParticipant.create({
                data: {
                    postId,
                    profileId,
                    userId,
                    status: newStatus,
                    dungeonIndex: joinedDungeonIndex,
                    ...(cleanClasse ? { classe: cleanClasse } : {}),
                    ...(cleanMessage ? { message: cleanMessage } : {}),
                },
            });

            // Un post multi ne passe PAS FULL globalement : chaque donjon a sa propre capacité (#203).
            // Pour les posts simples : marquer FULL quand le groupe atteint maxMembers.
            if (multiEntries.length === 0 && newStatus === "ACCEPTED") {
                const newAcceptedCount = capacity.acceptedCount + 1; // + le nouvel inscrit (créateur déjà compté)
                if (newAcceptedCount >= post.maxMembers) {
                    await (tx as any).djSearchPost.update({
                        where: { id: postId },
                        data: { status: "FULL" },
                    });
                }
            }

            return { ok: true as const, newStatus };
        });

        if (!outcome.ok) return { success: false, error: outcome.error };
        const newStatus = outcome.newStatus;

        // Notifier le créateur du post de la nouvelle inscription ou de la demande en file
        const joinPostForEmbed = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: {
                guild: { select: { discordGuildId: true } },
                profile: { select: { userId: true } },
                // 🐛 Mesure du 15/10/2026 : le `dungeon` n'était **pas** inclus ici alors que le
                // titre du message le lisait (`(joinPostForEmbed as any).dungeon?.name`) ⇒ la
                // notification affichait toujours « Groupe ». On l'inclut pour le nom **et** pour
                // l'illustration du donjon.
                dungeon: { select: { name: true, imageUrl: true } },
            },
        });
        const joinGuildId = joinPostForEmbed?.guild?.discordGuildId;

        // Notification in-app au créateur
        if (joinPostForEmbed?.profile?.userId && joinPostForEmbed.profile.userId !== userId) {
            const { createNotification } = await import("@/server/notifications/create");
            const postTitle = (joinPostForEmbed as any).questName || (joinPostForEmbed as any).dungeon?.name || "Groupe";
            const notifMsg = newStatus === "PENDING"
                ? `Un joueur a rejoint la file d'attente de ton groupe « ${postTitle} »`
                : `Un joueur a rejoint ton groupe « ${postTitle} »`;
            await createNotification(
                joinPostForEmbed.profile.userId,
                "SYSTEM_INFO",
                newStatus === "PENDING" ? "Nouvelle demande en file d'attente" : "Nouvelle inscription DJ",
                notifMsg,
                `/dashboard/${joinGuildId}/donjons-et-quetes`,
                // 🛡️ `undefined` (et non `""`) quand la guilde est introuvable : `createNotification`
                // est fail-closed, une chaîne vide serait résolue en « pas de guilde » par accident.
                joinGuildId,
                "DONJONS",
                (joinPostForEmbed as any).dungeon?.imageUrl ?? null,
                "DUNGEON"
            );
        }

        if (joinGuildId) {
            updateDjDiscordEmbed(joinGuildId, postId).catch(() => { });
            await notifyDjUpdate(joinGuildId);
            revalidatePath(`/dashboard/${joinGuildId}/donjons-et-quetes`);
            // Miroir agenda (R1) : best-effort.
            await syncDjMirror(joinGuildId, postId);
        }

        return { success: true, data: { waitlisted: newStatus === "PENDING" } as any };
    } catch (error) {
        logger.error("[internalJoinDjPost]", error);
        return { success: false, error: "Erreur lors de l'inscription" };
    }
}

/**
 * Leave a DJ post directly by profileId (used by Discord interactions endpoint).
 *
 * `dungeonIndex` : le donjon visé par le bouton (`dj:leave:{postId}:{idx}`). Il est
 * **obligatoire en pratique** sur un post multi — sans lui, l'ancien code supprimait la
 * **première** participation trouvée, donc la place d'un autre donjon (constat du
 * 16/10/2026). Sans index, on n'accepte que s'il n'existe qu'une seule participation.
 */
export async function internalLeaveDjPost(
    postId: string,
    profileId: string,
    dungeonIndex?: number | null
): Promise<ActionResponse> {
    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            select: { profileId: true, status: true, dungeonsJson: true },
        });
        if (!post) return { success: false, error: "Post introuvable" };

        if (post.profileId === profileId) {
            return { success: false, error: "Ferme ton propre post depuis le site" };
        }

        const entries = getMultiDungeons(post.dungeonsJson);
        const mine = await (db as any).djSearchParticipant.findMany({
            where: { postId, profileId },
            select: { id: true, status: true, dungeonIndex: true },
        });
        if (mine.length === 0) return { success: false, error: "Tu n'es pas dans ce groupe" };

        const target = dungeonIndex != null
            ? mine.find((p: any) => p.dungeonIndex === dungeonIndex)
            : mine.length === 1 ? mine[0] : null;
        if (!target) {
            return {
                success: false,
                error: dungeonIndex != null
                    ? "Tu n'es pas inscrit à ce donjon"
                    : "Précise le donjon à quitter (tu es inscrit à plusieurs donjons de cette session).",
            };
        }

        await (db as any).djSearchParticipant.delete({
            where: { id: target.id },
        });
        await removePostDatePollVotesForVoter("DJ_POST", postId, profileId, {
            dungeonIndex: target.dungeonIndex ?? null,
        }).catch(() => null);

        // Un post multi ne passe jamais FULL globalement (#203).
        if (post.status === "FULL" && entries.length === 0) {
            await (db as any).djSearchPost.update({
                where: { id: postId },
                data: { status: "OPEN" },
            });
        }

        // Fire-and-forget: update Discord embed with new participant list
        const postForEmbed = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            include: { guild: { select: { discordGuildId: true } } },
        });
        const embedGuildId = postForEmbed?.guild?.discordGuildId;
        if (embedGuildId) {
            updateDjDiscordEmbed(embedGuildId, postId).catch(() => { });
            await notifyDjUpdate(embedGuildId);
            revalidatePath(`/dashboard/${embedGuildId}/donjons-et-quetes`);
            // Miroir agenda (R1) : best-effort.
            await syncDjMirror(embedGuildId, postId);
        }


        return { success: true };
    } catch (error) {
        logger.error("[internalLeaveDjPost]", error);
        return { success: false, error: "Erreur lors du départ" };
    }
}

/**
 * Met à jour la classe d'un participant EXISTANT (menu select Discord).
 * Retourne `{ updated: false }` si le profil n'est pas inscrit : l'appelant
 * bascule alors sur `internalJoinDjPost` (même capacité, file d'attente, notifs).
 */
export async function updateDjParticipantClass(
    guildId: string,
    postId: string,
    profileId: string,
    dungeonIndex: number | undefined,
    classe: string
): Promise<ActionResponse<{ updated: boolean }>> {
    try {
        const post = await (db as any).djSearchPost.findUnique({
            where: { id: postId },
            select: { id: true, profileId: true, status: true, dungeonsJson: true },
        });
        if (!post) return { success: false, error: "Post introuvable" };
        if (post.status !== "OPEN" && post.status !== "FULL") return { success: false, error: "Ce groupe est fermé." };

        // Classe choisie : validée contre le roster du clic (main + mules) — vaut pour le
        // créateur comme pour un inscrit. Fail-closed : jamais une classe non possédée.
        const ownedClass = resolveOwnedClass(
            classe,
            await loadClassProfileByProfileId(profileId)
        );
        if (!ownedClass.success) return { success: false, error: ownedClass.error };
        if (!ownedClass.classe) return { success: false, error: "Classe inconnue" };

        // ── Le CRÉATEUR change SA classe : elle vit dans l'enveloppe `dungeonsJson`
        //    (il n'est pas participant). Avant, on lui répondait « Tu es l'organisateur
        //    de ce groupe » alors que le menu lui était proposé dans l'embed.
        if (post.profileId === profileId) {
            await (db as any).djSearchPost.update({
                where: { id: postId },
                data: { dungeonsJson: withDjCreatorClass(post.dungeonsJson, ownedClass.classe) },
            });
            updateDjDiscordEmbed(guildId, postId).catch(() => { });
            await notifyDjUpdate(guildId);
            revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
            await syncDjMirror(guildId, postId);
            return { success: true, data: { updated: true } };
        }

        // Même règle que l'inscription : unicité PAR donjon en multi, PAR post sinon.
        const multiEntries: any[] = getMultiDungeons(post.dungeonsJson);
        const joinedDungeonIndex =
            multiEntries.length > 0 && Number.isFinite(dungeonIndex)
                ? Math.max(0, Math.min(dungeonIndex as number, multiEntries.length - 1))
                : undefined;
        const existingWhere = multiEntries.length > 0 && joinedDungeonIndex != null
            ? { postId, profileId, dungeonIndex: joinedDungeonIndex }
            : { postId, profileId };
        const existing = await (db as any).djSearchParticipant.findFirst({ where: existingWhere });
        if (!existing) return { success: true, data: { updated: false } };

        const cleanClasse = classe.trim().slice(0, 30);
        await (db as any).djSearchParticipant.update({
            where: { id: existing.id },
            data: { classe: cleanClasse },
        });

        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        await notifyDjUpdate(guildId);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        // Miroir agenda (R1) : l'icône de classe affichée suit ce changement.
        await syncDjMirror(guildId, postId);

        return { success: true, data: { updated: true } };
    } catch (error) {
        logger.error("[updateDjParticipantClass]", error);
        return { success: false, error: "Erreur lors du changement de classe" };
    }
}

/**
 * Ferme ou supprime un post si son message Discord associé est supprimé.
 */
export async function handleDiscordDjPostDelete(discordGuildId: string, messageId: string) {
    try {
        const post = await (db as any).djSearchPost.findFirst({
            where: { discordMessageId: messageId },
            include: { guild: { select: { discordGuildId: true } } }
        });

        if (!post) return;

        // On ferme le post en DB (on le marque CLOSED) car son message a été supprimé sur Discord
        await (db as any).djSearchPost.update({
            where: { id: post.id },
            data: { status: "CLOSED" }
        });

        revalidatePath(`/dashboard/${discordGuildId}/donjons-et-quetes`);
        await notifyDjUpdate(discordGuildId);
        // Miroir agenda (R1) : post fermé → COMPLETED (filigrane « Terminé »).
        await syncDjMirror(discordGuildId, post.id);
    } catch (err) {
        logger.error("[handleDiscordDjPostDelete] Error:", err);
    }
}

/**
 * Ferme ou supprime un post si son salon/thread Discord associé est supprimé.
 */
export async function handleDiscordDjChannelDelete(discordGuildId: string, channelId: string) {
    try {
        const post = await (db as any).djSearchPost.findFirst({
            where: { discordChannelId: channelId },
            include: { guild: { select: { discordGuildId: true } } }
        });

        if (!post) return;

        // On ferme le post en DB
        await (db as any).djSearchPost.update({
            where: { id: post.id },
            data: { status: "CLOSED" }
        });

        revalidatePath(`/dashboard/${discordGuildId}/donjons-et-quetes`);
        await notifyDjUpdate(discordGuildId);
        // Miroir agenda (R1) : post fermé → COMPLETED (filigrane « Terminé »).
        await syncDjMirror(discordGuildId, post.id);
    } catch (err) {
        logger.error("[handleDiscordDjChannelDelete] Error:", err);
    }
}

// ---------------------------------------------------------------------------
// QUERIES
// ---------------------------------------------------------------------------

/**
 * Get all DJ posts for a guild (with filters).
 */
export async function getDjPosts(
    guildId: string,
    filters: {
        status?: string[];
        dungeonId?: string;
        mode?: string;
    } = {}
): Promise<ActionResponse<DjPostWithDetails[]>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };

    try {
        await expireOldPosts(guildId);

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const where: any = {
            guildId: guildConfig.id,
            profile: { status: "ACTIVE" }
        };

        if (filters.status && filters.status.length > 0) {
            where.status = { in: filters.status };
        } else {
            where.status = { in: ["OPEN", "FULL"] };
        }
        if (filters.dungeonId) where.dungeonId = filters.dungeonId;
        if (filters.mode) where.mode = filters.mode;

        const posts = await (db as any).djSearchPost.findMany({
            where,
            orderBy: { createdAt: "desc" },
            take: 50,
            include: {
                dungeon: {
                    select: {
                        id: true,
                        name: true,
                        bossName: true,
                        level: true,
                        imageUrl: true,
                        isExpedition: true,
                        isOcreQuest: true,
                        dofuspourlesnoobsUrl: true,
                        dofensiveUrl: true,
                        achievements: {
                            include: {
                                challenge: {
                                    // `slug` : candidat de repli d'icône (voir `achievementIconCandidates`).
                                    select: { id: true, name: true, iconUrl: true, slug: true },
                                },
                            },
                        },
                    },
                },
                defi: {
                    select: { id: true, name: true, imageUrl: true, zone: true },
                },
                titan: {
                    select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true },
                },
                profile: {
                    select: {
                        id: true,
                        discordNickname: true,
                        pseudoDofus: true,
                        dofusPseudo: true,
                        classe: true,
                        user: { select: { image: true } },
                    },
                },
                participants: {
                    include: {
                        profile: {
                            select: {
                                id: true,
                                discordNickname: true,
                                pseudoDofus: true,
                                dofusPseudo: true,
                                user: { select: { image: true } },
                            },
                        },
                    },
                    orderBy: { createdAt: "asc" },
                },
            },
        });

        /* 🗺️ Carte de LANCEMENT des quêtes liées : DofusDB n'expose **aucune** image de quête,
           mais notre table `GameQuest` porte la carte du jeu (`imageUrl` = `/game-data/hd_maps/
           {mapId}.webp`, dérivée de `startPosition` par le siphon). Un SEUL lot pour tous les
           posts (jamais une requête par post), et rien n'est inventé : une quête sans carte
           n'en reçoit pas. */
        const questDbIds: number[] = [...new Set<number>(
            posts.map((p: any) => Number(p.questId)).filter((id: number) => Number.isInteger(id) && id > 0)
        )];
        const questRows = questDbIds.length > 0
            ? await db.gameQuest.findMany({
                where: { dofusDbId: { in: questDbIds } },
                select: { dofusDbId: true, imageUrl: true, contentJson: true },
            })
            : [];
        const questMapById = new Map<number, string | null>(questRows.map((q) => [Number(q.dofusDbId), q.imageUrl]));
        const questContentById = new Map<number, unknown>(questRows.map((q) => [Number(q.dofusDbId), q.contentJson]));

        /* 🗺️ Capture de zone des quêtes liées : `worldmap.json` (14 703 maps → tuile + monde) et
           `worlds.json` sont lus **une fois** (cache process) puis résolus avec la MÊME règle que
           l'encart de la fiche donjon (`resolveMinimapLandscape`). La donnée est déjà au dépôt :
           aucun siphon, aucune migration — et l'image de l'embed Discord lit la même source. */
        const worldmapData = getWorldmapData();
        const worldsData = getWorldsData();
        /* 🧑‍🌾 PNJ donneur : la table locale est lue **une fois** (cache process) — le nom vient du
           client Dofus siphonné, pas d'un appel réseau à l'affichage. */
        const npcEntries = getNpcEntries();

        const data = await Promise.all(posts.map(async (p: any) => {
            let questUrl = p.questUrl;
            if (p.mode === "QUETE" && !questUrl && p.questName) {
                const { getVerifiedDPLNUrl } = await import("@/lib/dofus-noobs-helper");
                questUrl = await getVerifiedDPLNUrl(p.questName);
            }
            const dungeonsJson = getMultiDungeons(p.dungeonsJson);
            return {
                ...p,
                dungeonsJson: dungeonsJson.length > 0 ? dungeonsJson : p.dungeonsJson,
                questUrl,
                questImageUrl: questMapById.get(Number(p.questId)) ?? null,
                questMinimap: resolveQuestMinimap(
                    worldmapData,
                    worldsData,
                    questMapIdFromImageUrl(questMapById.get(Number(p.questId)) ?? null)
                ),
                questNpc: resolveQuestNpc(questContentById.get(Number(p.questId)), npcEntries),
            };
        }));

        return { success: true, data: data as any };
    } catch (error) {
        logger.error("[getDjPosts]", error);
        return { success: false, error: "Erreur lors du chargement des posts" };
    }
}

// ---------------------------------------------------------------------------
// PARTICIPANTS MANAGEMENT
// ---------------------------------------------------------------------------

/**
 * Accept a participant request (author only).
 */
/**
 * Charge un post DJ unique par son ID avec toutes ses relations (détail / miroir calendrier).
 */
export async function getDjPostById(
    guildId: string,
    postId: string
): Promise<ActionResponse<DjPostWithDetails>> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder && !user.canViewCalendar) return { success: false, error: "Accès refusé" };

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const post = await (db as any).djSearchPost.findFirst({
            where: {
                id: postId,
                guildId: guildConfig.id,
            },
            include: {
                dungeon: {
                    select: {
                        id: true,
                        name: true,
                        bossName: true,
                        level: true,
                        imageUrl: true,
                        isExpedition: true,
                        isOcreQuest: true,
                        dofuspourlesnoobsUrl: true,
                        dofensiveUrl: true,
                        achievements: {
                            include: {
                                challenge: {
                                    select: { id: true, name: true, iconUrl: true, slug: true },
                                },
                            },
                        },
                    },
                },
                defi: {
                    select: { id: true, name: true, imageUrl: true, zone: true },
                },
                titan: {
                    select: { id: true, name: true, imageUrl: true, zone: true, level: true, maxMembers: true },
                },
                profile: {
                    select: {
                        id: true,
                        discordNickname: true,
                        pseudoDofus: true,
                        dofusPseudo: true,
                        classe: true,
                        user: { select: { image: true } },
                    },
                },
                participants: {
                    include: {
                        profile: {
                            select: {
                                id: true,
                                discordNickname: true,
                                pseudoDofus: true,
                                dofusPseudo: true,
                                user: { select: { image: true } },
                            },
                        },
                    },
                    orderBy: { createdAt: "asc" },
                },
            },
        });

        if (!post) return { success: false, error: "Post introuvable" };

        let questUrl = post.questUrl;
        if (post.mode === "QUETE" && !questUrl && post.questName) {
            const { getVerifiedDPLNUrl } = await import("@/lib/dofus-noobs-helper");
            questUrl = await getVerifiedDPLNUrl(post.questName);
        }

        let questImageUrl: string | null = null;
        let questMinimap: QuestMinimap | null = null;
        let questNpc: { id: number; name: string } | null = null;

        if (post.questId && Number.isInteger(Number(post.questId)) && Number(post.questId) > 0) {
            const questRow = await db.gameQuest.findFirst({
                where: { dofusDbId: Number(post.questId) },
                select: { imageUrl: true, contentJson: true },
            });
            if (questRow) {
                questImageUrl = questRow.imageUrl;
                const worldmapData = getWorldmapData();
                const worldsData = getWorldsData();
                const npcEntries = getNpcEntries();
                questMinimap = resolveQuestMinimap(
                    worldmapData,
                    worldsData,
                    questMapIdFromImageUrl(questImageUrl)
                );
                questNpc = resolveQuestNpc(questRow.contentJson, npcEntries);
            }
        }

        const dungeonsJson = getMultiDungeons(post.dungeonsJson);

        return {
            success: true,
            data: {
                ...post,
                dungeonsJson: dungeonsJson.length > 0 ? dungeonsJson : post.dungeonsJson,
                questUrl,
                questImageUrl,
                questMinimap,
                questNpc,
            } as DjPostWithDetails,
        };
    } catch (error) {
        logger.error("[getDjPostById]", error);
        return { success: false, error: "Erreur lors du chargement du post" };
    }
}

export async function acceptDjParticipant(
    guildId: string,
    postId: string,
    participantId: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };

    try {
        // 🔒 Contrôle de capacité **et** passage en ACCEPTED dans la même transaction
        // sérialisable : deux acceptations simultanées ne peuvent pas dépasser la taille.
        const outcome = await withDjSerializableTransaction(async (tx) => {
            const participant = await (tx as any).djSearchParticipant.findUnique({
                where: { id: participantId },
                include: {
                    post: {
                        select: {
                            profileId: true,
                            guildId: true,
                            status: true,
                            maxMembers: true,
                            dungeonsJson: true,
                            participants: {
                                select: { id: true, status: true, dungeonIndex: true },
                            },
                        },
                    },
                },
            });

            if (!participant) return { ok: false as const, error: "Participant introuvable" };
            // #149 — Isolement tenant strict (accepter un participant d'un post d'une autre guilde → bloqué).
            const djTenant = await assertPostGuildTenant(guildId, participant.post?.guildId);
            if (!djTenant.ok) return { ok: false as const, error: djTenant.error || "Accès refusé" };
            if (participant.post.profileId !== user.profileId && !user.isAdmin) {
                return { ok: false as const, error: "Seul l'auteur peut accepter" };
            }
            if (participant.status === "ACCEPTED") {
                return { ok: false as const, error: "Ce joueur est déjà inscrit" };
            }

            // Capacité (FAIL-CLOSED) : accepter depuis la file sans place disponible
            // faisait grossir le groupe au-delà de sa taille annoncée. En multi, chaque
            // donjon a sa propre capacité (#203) — même règle que l'inscription.
            const multiEntries = getMultiDungeons(participant.post.dungeonsJson);
            const dungeonIndex = participant.dungeonIndex ?? null;
            const capacity = resolveDjJoinCapacity(participant.post, dungeonIndex);
            const acceptedCount = capacity.acceptedCount;
            const maxMembers = capacity.maxMembers;

            if (capacity.full) {
                return {
                    ok: false as const,
                    error: `Groupe complet (${acceptedCount}/${maxMembers}) — augmente la taille du groupe avant d'accepter.`,
                };
            }

            await (tx as any).djSearchParticipant.update({
                where: { id: participantId },
                data: { status: "ACCEPTED" },
            });

            // Statut cohérent : le bouton Discord parle de « File d'attente » tant que le
            // groupe est complet. Un post MULTI ne passe jamais FULL globalement (#203).
            if (multiEntries.length === 0) {
                const newTotal = acceptedCount + 1;
                const newStatus = newTotal >= maxMembers ? "FULL" : "OPEN";
                // Un post fermé/expiré n'est jamais rouvert par une acceptation.
                if ((participant.post.status === "OPEN" || participant.post.status === "FULL") && participant.post.status !== newStatus) {
                    await (tx as any).djSearchPost.update({
                        where: { id: postId },
                        data: { status: newStatus },
                    });
                }
            }

            return { ok: true as const };
        });

        if (!outcome.ok) return { success: false, error: outcome.error };

        // L'embed DOIT suivre : c'est là que la file d'attente est visible.
        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        await notifyDjUpdate(guildId);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        // Miroir agenda (R1) : best-effort.
        await syncDjMirror(guildId, postId);
        return { success: true };
    } catch (error) {
        logger.error("[acceptParticipant]", error);
        return { success: false, error: "Erreur" };
    }
}

/**
 * Reject a participant (author only).
 */
export async function rejectDjParticipant(
    guildId: string,
    postId: string,
    participantId: string
): Promise<ActionResponse> {
    const user = await getUserContext(guildId);
    if (!user.canViewFinder) return { success: false, error: "Accès refusé" };

    try {
        const participant = await (db as any).djSearchParticipant.findUnique({
            where: { id: participantId },
            include: { post: { select: { profileId: true, guildId: true } } },
        });

        if (!participant) return { success: false, error: "Participant introuvable" };
        // #149 — Isolement tenant strict.
        const djTenant = await assertPostGuildTenant(guildId, participant.post?.guildId);
        if (!djTenant.ok) return { success: false, error: djTenant.error || "Accès refusé" };
        if (participant.post.profileId !== user.profileId && !user.isAdmin) {
            return { success: false, error: "Seul l'auteur peut refuser" };
        }

        await (db as any).djSearchParticipant.delete({
            where: { id: participantId },
        });
        await removePostDatePollVotesForVoter("DJ_POST", postId, participant.profileId, {
            dungeonIndex: participant.dungeonIndex ?? null,
        }).catch(() => null);

        // La file d'attente affichée dans l'embed doit rétrécir tout de suite.
        updateDjDiscordEmbed(guildId, postId).catch(() => { });
        await notifyDjUpdate(guildId);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        // Miroir agenda (R1) : best-effort.
        await syncDjMirror(guildId, postId);
        return { success: true };
    } catch (error) {
        logger.error("[rejectParticipant]", error);
        return { success: false, error: "Erreur" };
    }
}

// ---------------------------------------------------------------------------
// ACHIEVEMENT TRACKER
// ---------------------------------------------------------------------------

/**
 * Get user dungeon progress for the tracker.
 */
export async function getUserDungeonProgress(
    guildId: string,
    characterSlot?: string
): Promise<ActionResponse<{ achievementId: string; dungeonId: string; source: string; characterSlot: string; completedAt: string | null }[]>> {
    const user = await getUserContext(guildId);
    // #138 — le progrès succès appartient au module Succès (plus au finder DJ).
    if (!user.canViewSucces) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const slot = await resolveTrackerCharacterSlot(user.profileId, characterSlot);
    if (!slot) return { success: false, error: "Personnage inconnu." };

    try {
        const progress = await (db as any).userDungeonProgress.findMany({
            where: { profileId: user.profileId, characterSlot: slot },
            select: {
                achievementId: true,
                dungeonId: true,
                source: true,
                characterSlot: true,
                completedAt: true,
            },
        });

        return {
            success: true,
            data: progress.map((p: any) => ({
                achievementId: p.achievementId,
                dungeonId: p.dungeonId,
                source: p.source ?? "MANUAL",
                characterSlot: p.characterSlot ?? "PRINCIPAL",
                completedAt: p.completedAt?.toISOString?.() ?? null,
            })),
        };
    } catch (error) {
        logger.error("[getUserDungeonProgress]", error);
        return { success: false, error: "Erreur" };
    }
}

/** Personnages du profil interne (principal + mules) et slot demandé, fail-closed. */
async function resolveTrackerCharacterSlot(
    profileId: string,
    raw?: string
): Promise<string | null> {
    const profile = await db.userProfile.findUnique({
        where: { id: profileId },
        select: { pseudoDofus: true, classe: true, altPseudos: true },
    });
    return resolveSuccesCharacterSlotOrNull(raw, readSuccesCharacters(profile ?? {}));
}

/**
 * Toggle an achievement as completed/uncompleted.
 */
export async function toggleAchievementCompleted(
    guildId: string,
    dungeonId: string,
    achievementId: string,
    characterSlot?: string
): Promise<ActionResponse<{ completed: boolean }>> {
    const user = await getUserContext(guildId);
    // #138 — cocher son progrès = module Succès (canEditOwnSucces), plus le finder DJ.
    if (!user.canEditOwnSucces) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const slot = await resolveTrackerCharacterSlot(user.profileId, characterSlot);
    if (!slot) return { success: false, error: "Personnage inconnu." };

    if (isSyntheticRaidDungeonId(dungeonId)) {
        const raidObjective = findRaidObjectiveById(achievementId);
        if (!raidObjective || raidObjective.raid.dungeonId !== dungeonId) {
            return { success: false, error: "Succès de raid inconnu." };
        }
        // Les lignes de jeu Raids sont matérialisées à la demande (aucune migration).
        await ensureRaidCatalogRows();
    }

    try {
        const existing = await (db as any).userDungeonProgress.findUnique({
            where: {
                profileId_achievementId_characterSlot: {
                    profileId: user.profileId,
                    achievementId,
                    characterSlot: slot,
                },
            },
        });

        if (existing) {
            await (db as any).userDungeonProgress.delete({
                where: { id: existing.id },
            });
            return { success: true, data: { completed: false } };
        } else {
            await (db as any).userDungeonProgress.create({
                data: {
                    profileId: user.profileId,
                    dungeonId,
                    achievementId,
                    characterSlot: slot,
                    source: "MANUAL",
                },
            });
            return { success: true, data: { completed: true } };
        }
    } catch (error) {
        logger.error("[toggleAchievementCompleted]", error);
        return { success: false, error: "Erreur" };
    }
}

/**
 * #138 — Batch toggle des succès d'un donjon (remplace le `for await toggle` séquentiel).
 * Mode "all" : coche tout. "none" : décoche tout. "ids" : ne coche QUE les succès listés
 * (strictement rattachés à ce donjon — validation côté serveur). 1 round-trip max.
 */
export async function toggleDungeonAchievements(
    guildId: string,
    dungeonId: string,
    payload: { mode: "all" } | { mode: "none" } | { mode: "ids"; ids: string[] },
    characterSlot?: string
): Promise<ActionResponse<{ toggled: number }>> {
    const user = await getUserContext(guildId);
    if (!user.canEditOwnSucces) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const slot = await resolveTrackerCharacterSlot(user.profileId, characterSlot);
    if (!slot) return { success: false, error: "Personnage inconnu." };

    try {
        if (isSyntheticRaidDungeonId(dungeonId)) {
            await ensureRaidCatalogRows();
        }
        // 1. Autorité = catalogue game-data : les succès du donjon.
        const achievements = await (db as any).dungeonAchievement.findMany({
            where: { dungeonId },
            select: { id: true },
        });
        if (achievements.length === 0) return { success: false, error: "Donjon sans succès" };

        let targetIds: string[];
        if (payload.mode === "all") targetIds = achievements.map((a: any) => a.id);
        else if (payload.mode === "none") targetIds = [];
        else {
            const validSet = new Set(achievements.map((a: any) => a.id));
            targetIds = (payload.ids ?? []).filter((id) => validSet.has(id));
        }

        // 2. État actuel du membre sur ce donjon.
        const existing = await (db as any).userDungeonProgress.findMany({
            where: { profileId: user.profileId, dungeonId, characterSlot: slot },
            select: { achievementId: true },
        });
        const existingSet = new Set<string>(existing.map((p: any) => String(p.achievementId)));

        const toCreate = targetIds.filter((id) => !existingSet.has(id));
        const toDelete = [...existingSet].filter((id) => !targetIds.includes(id));

        if (toDelete.length > 0) {
            await (db as any).userDungeonProgress.deleteMany({
                where: { profileId: user.profileId, achievementId: { in: toDelete }, characterSlot: slot },
            });
        }
        let created = 0;
        if (toCreate.length > 0) {
            const res = await (db as any).userDungeonProgress.createMany({
                data: toCreate.map((achievementId) => ({
                    profileId: user.profileId,
                    dungeonId,
                    achievementId,
                    characterSlot: slot,
                    source: "MANUAL",
                })),
                skipDuplicates: true,
            });
            created = res.count ?? toCreate.length;
        }

        return { success: true, data: { toggled: created + toDelete.length } };
    } catch (error) {
        logger.error("[toggleDungeonAchievements]", error);
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Validation ou dévalidation groupée de tous les succès de donjons d'une tranche de niveau.
 */
export async function toggleLevelBracketAchievements(
    guildId: string,
    minLevel: number,
    maxLevel: number,
    action: "validate" | "unvalidate",
    characterSlot?: string
): Promise<ActionResponse<{ count: number; achievementIds: string[] }>> {
    const user = await getUserContext(guildId);
    if (!user.canEditOwnSucces) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const slot = await resolveTrackerCharacterSlot(user.profileId, characterSlot);
    if (!slot) return { success: false, error: "Personnage inconnu." };

    try {
        const dungeons = await (db as any).dungeon.findMany({
            where: {
                level: {
                    gte: minLevel,
                    lte: maxLevel,
                },
            },
            select: {
                id: true,
                achievements: {
                    select: { id: true },
                },
            },
        });

        const allPairs: { dungeonId: string; achievementId: string }[] = [];
        for (const d of dungeons) {
            for (const a of d.achievements || []) {
                allPairs.push({ dungeonId: d.id, achievementId: a.id });
            }
        }

        const allAchievementIds = allPairs.map((p) => p.achievementId);
        if (allAchievementIds.length === 0) {
            return { success: true, data: { count: 0, achievementIds: [] } };
        }

        if (action === "unvalidate") {
            await (db as any).userDungeonProgress.deleteMany({
                where: {
                    profileId: user.profileId,
                    achievementId: { in: allAchievementIds },
                    characterSlot: slot,
                },
            });
            return { success: true, data: { count: allAchievementIds.length, achievementIds: allAchievementIds } };
        }

        await (db as any).userDungeonProgress.createMany({
            data: allPairs.map((p) => ({
                profileId: user.profileId,
                dungeonId: p.dungeonId,
                achievementId: p.achievementId,
                characterSlot: slot,
                source: "MANUAL",
            })),
            skipDuplicates: true,
        });

        return { success: true, data: { count: allAchievementIds.length, achievementIds: allAchievementIds } };
    } catch (error) {
        logger.error("[toggleLevelBracketAchievements]", error);
        return { success: false, error: "Erreur lors de la validation de la tranche" };
    }
}

// ---------------------------------------------------------------------------
// SETTINGS (ADMIN)
// ---------------------------------------------------------------------------

/**
 * Get the current DJ settings for the guild.
 * RBAC: admin only.
 */
export async function getDjSettings(guildId: string): Promise<ActionResponse<DjSettings>> {
    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error || "Accès refusé" };

    try {
        const guildConfig = await (db as any).guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true, djPingRoleIds: true },
        });

        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        return {
            success: true,
            data: {
                djNotifyChannelId: guildConfig.djNotifyChannelId || null,
                djPingRoleIds: guildConfig.djPingRoleIds || [],
            },
        };
    } catch (error) {
        logger.error("[getDjSettings]", error);
        return { success: false, error: "Erreur lors du chargement des paramètres" };
    }
}

/**
 * Public check: returns true if the DJ notify channel is configured for this guild.
 * Accessible to all authenticated guild members (not admin-only).
 */
export async function getDjChannelConfigured(guildId: string): Promise<boolean> {
    try {
        const user = await getUserContext(guildId);
        if (!user.isMember) return false;

        const guildConfig = await (db as any).guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { djNotifyChannelId: true },
        });

        return !!guildConfig?.djNotifyChannelId;
    } catch {
        return false;
    }
}


/**
 * Update the DJ settings for the guild.
 * RBAC: admin only.
 */
export async function updateDjSettings(
    guildId: string,
    data: { djNotifyChannelId: string | null }
): Promise<ActionResponse> {
    const { requireGuildConfigAccess } = await import("@/server/guards");
    const guard = await requireGuildConfigAccess(guildId);
    if (!guard.isAuthorized) return { success: false, error: guard.error || "Accès refusé" };

    try {
        if (data.djNotifyChannelId) {
            const { validateChannelBelongsToGuild } = await import("@/server/discord");
            const isValid = await validateChannelBelongsToGuild(data.djNotifyChannelId, guildId);
            if (!isValid) return { success: false, error: "Ce salon n'appartient pas à votre serveur Discord" };
        }

        await (db as any).guildConfig.update({
            where: { discordGuildId: guildId },
            data: { djNotifyChannelId: data.djNotifyChannelId },
        });

        revalidatePath(`/dashboard/${guildId}/admin/settings`);
        return { success: true };
    } catch (error) {
        logger.error("[updateDjSettings]", error);
        return { success: false, error: "Erreur lors de la mise à jour des paramètres" };
    }
}

// ---------------------------------------------------------------------------
// DUNGEON DIRECTORY (ANNUAIRE)
// ---------------------------------------------------------------------------

/**
 * Get the dungeon directory for a specific dungeon.
 * Returns two lists of members per achievement: those who have it, and those who don't.
 */
export async function getDungeonDirectory(
    guildId: string,
    dungeonId: string,
    dungeonName?: string
): Promise<ActionResponse<{
    achievementId: string;
    achievementName: string;
    /** 🐛 Mécanique réelle du succès (DofusDB) — la même que sur la fiche publique. */
    description: string | null;
    iconUrl: string | null;
    points: number;
    hasCompleted: { id: string; name: string; imageUrl: string | null; classe: string | null }[];
    missing: { id: string; name: string; imageUrl: string | null; classe: string | null }[];
}[]>> {
    const parsed = z
        .object({
            guildId: z.string().min(1).max(32),
            dungeonId: z.string().min(1).max(64),
            dungeonName: z.string().max(150).optional(),
        })
        .safeParse({ guildId, dungeonId, dungeonName });
    if (!parsed.success) return { success: false, error: "Données invalides" };
    const user = await getUserContext(guildId);
    // #138 - l'annuaire de guilde = vue Succès Commun (canViewGuildSucces).
    if (!user.canViewGuildSucces) return { success: false, error: "Accès refusé" };
    const limited = await rateLimit(
        `dungeon-directory:${user.profileId ?? user.id ?? "anon"}`,
        60,
        60_000
    );
    if (!limited.success) {
        return { success: false, error: "Trop de requêtes — réessaie dans une minute." };
    }

    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        // 1. Get all achievements for this dungeon
        let targetDjId = dungeonId;

        // If dungeonId looks like a Dofus numeric ID or if no achievements found, try name lookup
        if (dungeonName || !dungeonId.startsWith('c')) {
            const resolvedDungeon = await db.dungeon.findFirst({
                where: {
                    OR: [
                        { name: { contains: dungeonName || dungeonId, mode: 'insensitive' } },
                        { bossName: { contains: dungeonName || dungeonId, mode: 'insensitive' } }
                    ]
                },
                select: { id: true }
            });
            if (resolvedDungeon) {
                targetDjId = resolvedDungeon.id;
            }
        }

        const dungeonAchievements = visibleDungeonAchievements(
            await (db as any).dungeonAchievement.findMany({
                where: { dungeonId: targetDjId },
                include: { challenge: { select: { name: true, iconUrl: true, slug: true, description: true } } },
            })
        );

        if (dungeonAchievements.length === 0) {
            return { success: true, data: [] };
        }

        // 2. Get all ACTIVE members of the guild
        const activeMembers = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, status: "ACTIVE" },
            select: {
                id: true,
                discordNickname: true,
                pseudoDofus: true,
                classe: true,
                user: { select: { image: true } },
            },
        });

        // 3. Get all progress for these achievements within the guild
        const achievementIds = dungeonAchievements.map((a: any) => a.id);
        const allProgress = await (db as any).userDungeonProgress.findMany({
            where: {
                achievementId: { in: achievementIds },
                profile: { guildId: guildConfig.id, status: "ACTIVE" },
            },
            select: { profileId: true, achievementId: true },
        });

        // 4. Map them out
        const result = dungeonAchievements.map((a: any) => {
            const completedProfileIds = new Set(
                allProgress.filter((p: any) => p.achievementId === a.id).map((p: any) => p.profileId)
            );

            const hasCompleted: any[] = [];
            const missing: any[] = [];

            activeMembers.forEach((member) => {
                const memberData = {
                    id: member.id,
                    name: member.pseudoDofus || member.discordNickname || "Inconnu",
                    imageUrl: member.user.image,
                    classe: member.classe,
                };

                if (completedProfileIds.has(member.id)) {
                    hasCompleted.push(memberData);
                } else {
                    missing.push(memberData);
                }
            });

            // Sort alphabetically
            hasCompleted.sort((a: any, b: any) => a.name.localeCompare(b.name));
            missing.sort((a: any, b: any) => a.name.localeCompare(b.name));

            return {
                achievementId: a.id,
                achievementName: findRaidObjectiveById(a.id)?.objective.name ?? a.challenge.name,
                // 🐛 Demande user du 12/10/2026 : « je veux le vrai dialogue de la mécanique
                // pour chaque succès […] interne/public » — l'interne n'affichait que le nom.
                // 10/12/2026 : la mécanique du succès « Spécial » vit **sur la ligne du succès**
                // (`DungeonAchievement.description`) ; son challenge est la ligne partagée « Spécial ».
                description: a.description ?? a.challenge?.description ?? null,
                // Icône résolue par la **source unique** (`@/lib/achievement-icon`) : proxy
                // interne d'abord, asset local en repli — sinon la modale de la carte du monde
                // affichait un chemin brut (case noire), là où la fiche publique affichait l'icône.
                iconUrl: getDungeonAchievementIconUrl({ imageUrl: a.imageUrl, challenge: a.challenge }) ?? a.challenge.iconUrl ?? null,
                points: a.points,
                hasCompleted,
                missing,
            };
        });

        return { success: true, data: result };
    } catch (error) {
        logger.error("[getDungeonDirectory]", error);
        return { success: false, error: "Erreur lors du chargement de l'annuaire" };
    }
}

// ---------------------------------------------------------------------------
// STATUT VOCAL AVANT RELANCE DJ — lecture seule pour la modale (aucun ping).
// Visible par : seul le créateur du post (même règle que sendDjCustomReminder).
// ---------------------------------------------------------------------------

/**
 * Qui est déjà en vocal avec le leader (règle « suivre le capitaine »).
 */
export async function getDjVoiceStatus(
    guildId: string,
    postId: string
): Promise<{ success: boolean; error?: string; total?: number; present?: number; absent?: number; captainInVoice?: boolean }> {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) return { success: false, error: "Non authentifié" };
    try {
        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };
        const post = await (db as any).djSearchPost.findFirst({
            where: { id: postId, guildId: guildConfig.id },
            select: {
                profileId: true,
                profile: { select: { userId: true } },
                participants: {
                    where: { status: "ACCEPTED" },
                    select: { profile: { select: { userId: true } } },
                },
            },
        });
        if (!post) return { success: false, error: "Post introuvable" };
        if (post.profileId !== user.profileId) return { success: false, error: "Seul le leader peut voir ce statut" };

        const acceptedUserIds = post.participants.map((p: any) => p.profile.userId);
        const accounts = await db.account.findMany({
            where: { userId: { in: acceptedUserIds }, provider: "discord" },
            select: { providerAccountId: true },
        });
        const leaderAccount = await db.account.findFirst({
            where: { userId: post.profile.userId, provider: "discord" },
            select: { providerAccountId: true },
        });
        const { splitByVoice } = await import("@/server/voice-reminder-service");
        const split = await splitByVoice(
            guildId,
            accounts.map((a) => a.providerAccountId),
            leaderAccount?.providerAccountId ?? null
        );
        return {
            success: true,
            total: accounts.length,
            present: split.presentCount,
            absent: split.absentCount,
            captainInVoice: !!split.captainChannelId,
        };
    } catch (error) {
        logger.error("[getDjVoiceStatus]", error);
        return { success: false, error: "Erreur lors de la lecture du vocal" };
    }
}
