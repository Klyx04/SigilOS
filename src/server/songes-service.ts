import { db } from "@/lib/prisma";
import { sendChannelMessage, updateChannelMessage, validateChannelBelongsToGuild, fetchChannel, createForumPost } from "@/server/discord";
import { getAppBaseUrl } from "@/lib/utils";
import { createNotification } from "@/server/actions/notification-actions";
import { buildClassDispatchFields, buildClassSelectRow, type DispatchEntry } from "@/server/discord-class-dispatch";
import { loadEmojiResolver } from "@/server/discord-app-emojis";
import { getEpreuve, OBJECTIVES, type ObjectiveKey } from "@/lib/songes/types";
import { resolveSongesForumTag, songesLevelTagName } from "@/lib/songes/forum-tags";
import { logger } from "@/lib/logger";
import { resolveOwnedClass } from "@/lib/user-character-classes";
import { loadClassProfileByUserId } from "@/server/character-class-profile";
import { isStandByActive, standByButtonLabel, standByEmbedLine } from "@/lib/group-standby";
import { isRunOpen, runInteractionRefusal, runJoinRefusal } from "@/lib/songes/run-status";

// ============================================
// CONSTANTS
// ============================================

const MAX_MEMBERS = 4;

const DIFFICULTY_CONFIG: Record<string, { emoji: string; color: number; label: string }> = {
    REVE_I: { emoji: "🟢", color: 0x22c55e, label: "Rêve I" },
    REVE_II: { emoji: "🟢", color: 0x22c55e, label: "Rêve II" },
    REVE_III: { emoji: "🟢", color: 0x22c55e, label: "Rêve III" },
    PARADOXE_I: { emoji: "🟡", color: 0xf59e0b, label: "Paradoxe I" },
    PARADOXE_II: { emoji: "🟡", color: 0xf59e0b, label: "Paradoxe II" },
    PARADOXE_III: { emoji: "🟡", color: 0xf59e0b, label: "Paradoxe III" },
    PARADOXE_IV: { emoji: "🟡", color: 0xf59e0b, label: "Paradoxe IV" },
    CAUCHEMAR_I: { emoji: "🔴", color: 0xdc2626, label: "Cauchemar I" },
    CAUCHEMAR_II: { emoji: "🔴", color: 0xdc2626, label: "Cauchemar II" },
    CAUCHEMAR_III: { emoji: "🔴", color: 0xdc2626, label: "Cauchemar III" },
};

// ============================================
// HELPERS
// ============================================

async function getGuildConfig(guildId: string) {
    return db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true, songesNotifyChannelId: true },
    });
}

async function getUserProfileData(userId: string, internalGuildId: string) {
    const profile = await db.userProfile.findFirst({
        where: { userId, guildId: internalGuildId },
        select: {
            discordNickname: true,
            pseudoDofus: true,
            classe: true,
            user: { select: { name: true, image: true } }
        },
    });

    return {
        name: profile?.discordNickname || profile?.pseudoDofus || profile?.user?.name || "Joueur",
        avatar: profile?.user?.image || null,
        classe: profile?.classe || null
    };
}

async function getDiscordId(userId: string): Promise<string | null> {
    const account = await db.account.findFirst({
        where: { userId, provider: "discord" },
        select: { providerAccountId: true },
    });
    return account?.providerAccountId || null;
}

// ============================================
// BUILD EMBED DATA
// ============================================

async function buildRunEmbedData(guildId: string, runId: string) {
    const guildConfig = await getGuildConfig(guildId);
    if (!guildConfig) return null;

    const run = await db.dreamRun.findFirst({
        where: { id: runId, guildId },
        include: {
            members: { orderBy: { slot: "asc" } },
            waitlist: { orderBy: { position: "asc" } },
            joinRequests: { orderBy: { createdAt: "desc" } },
        },
    });
    if (!run) return null;

    const diffConfig = DIFFICULTY_CONFIG[run.difficulty] || { emoji: "🌙", color: 0x9333ea, label: run.difficulty };
    // Pictos Dofus (emojis d'application si la synchro a été jouée, sinon replis unicode).
    const emo = await loadEmojiResolver();

    // Robust URL detection: prioritize app URL but fallback to NextAuth URL
    // If the context suggests we are in a beta environment, force beta link
    const publicUrl = getAppBaseUrl();
    const dashboardUrl = `${publicUrl}/dashboard/${guildId}/songes`;

    // Get leader more info
    const leaderProfile = await getUserProfileData(run.leaderId, guildConfig.id);

    // Get member details for list — dispatch par classe (UN field inline PAR classe).
    const teamEntries: DispatchEntry[] = [];
    for (const m of run.members) {
        const p = await getUserProfileData(m.userId, guildConfig.id);
        const reqClass = run.joinRequests.find(r => r.userId === m.userId)?.classe;
        const displayClass = reqClass || p.classe;

        // Add stuff info if available
        let stuffInfo = "";
        const memberStuff = m as any;
        if (memberStuff.linkedStuffId && memberStuff.linkedStuffUrl) {
            stuffInfo = ` 🛡️ [${memberStuff.linkedStuffName || "Stuff"}](${memberStuff.linkedStuffUrl})`;
        }

        teamEntries.push({ line: `• **${p.name}**${stuffInfo}`, classe: displayClass });
    }
    const teamFields = buildClassDispatchFields(teamEntries, {
        emptyField: { name: `✅ Équipe (${run.members.length})`, value: "*Aucun membre*" },
        maxGroups: 15,
        emoji: emo,
    });

    // Get waitlist details
    const waitlistLines: string[] = [];
    for (const w of run.waitlist) {
        const p = await getUserProfileData(w.userId, guildConfig.id);
        const reqClass = run.joinRequests.find(r => r.userId === w.userId)?.classe;
        const displayClass = reqClass || p.classe;
        const classTag = displayClass ? `[${displayClass}] ` : "";
        waitlistLines.push(`• ${classTag}${p.name}`);
    }
    const waitlistList = waitlistLines.length > 0 ? waitlistLines.join("\n") : "*Personne en file d'attente*";

    // Format objectives
    const objectivesStr = run.objectives.length > 0
        ? run.objectives.map((o) => OBJECTIVES[o as ObjectiveKey]?.label ?? o).join(", ")
        : "*Aucun objectif*";

    // Épreuve de Songe (if applicable)
    const epreuveMeta = getEpreuve(run.epreuveCode);
    const embedTitle = epreuveMeta
        ? `${epreuveMeta.label} — ${diffConfig.label}`
        : `🌙 Run Songes — ${diffConfig.label}`;

    const standByLine = standByEmbedLine(run.standBy);
    const fields = [
        // Stand-by (30/10/2026) : visible sur l'embed ET sur le message — le champ est
        // re-rendu à chaque PATCH (`updateDiscordRunEmbed`). Absent quand la run est active.
        ...(standByLine
            ? [{ name: "⏸️ Stand-by", value: standByLine.replace(/^⏸️\s*/, ""), inline: false }]
            : []),
        { name: "💀 Difficulté", value: `${diffConfig.emoji} **${diffConfig.label}**`, inline: true },
        { name: `${emo("dofus_leader")} Leader`, value: `**${leaderProfile.name}**`, inline: true },
        { name: `${emo("dofus_players")} Places`, value: `**${run.members.length}/${MAX_MEMBERS}**`, inline: true },
        // Date de la session — TOUJOURS affichée : « Sans date pour l'instant » quand le
        // leader n'en a pas fixé (la date est optionnelle à la création).
        {
            name: `${emo("dofus_date")} Date & Heure`,
            value: run.scheduledAt
                ? `<t:${Math.floor(run.scheduledAt.getTime() / 1000)}:F> (<t:${Math.floor(run.scheduledAt.getTime() / 1000)}:R>)`
                : "*Sans date pour l'instant*",
            inline: false,
        },
        ...(epreuveMeta ? [{ name: `${emo("dofus_success")} Épreuve de Songe`, value: `**${epreuveMeta.label}**\n*Pas de butin ni d'expérience*`, inline: false }] : []),
        { name: `${emo("dofus_trophy")} Objectifs`, value: objectivesStr, inline: false },
        ...teamFields,
        { name: `${emo("dofus_waitlist")} File d'attente (${run.waitlist.length})`, value: waitlistList, inline: true },
        { name: "🔗 Dashboard", value: `[📋 Voir la Run](${dashboardUrl})`, inline: false },
    ];

    // Tier Image mapping for Discord (absolute URL required)
    const tierImageKey = run.difficulty?.toLowerCase()
        .replace('_iv', '4')
        .replace('_iii', '3')
        .replace('_ii', '2')
        .replace('_i', '1') || 'reve1';
    const thumbnailUrl = `${publicUrl}/assets/missions/${tierImageKey}.png`;

    const isOpen = run.status === "RECRUITING" || run.status === "IN_PROGRESS";
    const statusText = run.status === "RECRUITING" ? "🟢 Recrutement"
        : run.status === "IN_PROGRESS" ? "🟡 En cours"
            : run.status === "COMPLETED" ? "✅ Terminée"
                : run.status === "FAILED" ? "💀 Échouée"
                    : "🔴 Abandonnée";

    const components = isOpen ? [
        {
            type: 1, // Action Row
            components: [
                {
                    type: 2, // Button
                    style: 1, // Primary (Blurple)
                    label: "Postuler",
                    emoji: { name: "📩" },
                    custom_id: `songes:join:${run.id}`,
                },
                {
                    type: 2, // Button
                    style: 4, // Danger (Red)
                    label: "Quitter",
                    emoji: { name: "🚪" },
                    custom_id: `songes:leave:${run.id}`,
                },
                {
                    // Stand-by (30/10/2026) — contrôle du leader dans le handler Discord
                    // (Discord ne sait pas griser un bouton pour une seule personne).
                    type: 2,
                    style: isStandByActive(run.standBy) ? 3 : 2,
                    label: standByButtonLabel(run.standBy),
                    emoji: { name: isStandByActive(run.standBy) ? "▶️" : "⏸️" },
                    custom_id: `songes:standby:${run.id}`,
                },
            ],
        },
        // Menu classe en PLUS des boutons : postuler avec cette classe (ou changer
        // la sienne si déjà candidat / membre).
        buildClassSelectRow(`songes:class:${run.id}`, "Choisir ma classe pour cette run…"),
    ] : [];

    return {
        run,
        guildConfig,
        diffConfig,
        fields,
        components,
        statusText,
        dashboardUrl,
        leaderProfile,
        embedTitle,
        thumbnailUrl,
    };
}

// ============================================
// PUBLISH DISCORD RUN
// ============================================

export async function publishDiscordRun(guildId: string, runId: string) {
    try {
        const data = await buildRunEmbedData(guildId, runId);
        if (!data) return { success: false, error: "Données introuvables" };

        const { run, guildConfig, diffConfig, fields, components, statusText } = data;

        if (!guildConfig.songesNotifyChannelId) {
            return { success: false, error: "Canal Discord Songes non configuré" };
        }

        // Validate channel belongs to this guild
        const isValid = await validateChannelBelongsToGuild(guildConfig.songesNotifyChannelId, guildId);
        if (!isValid) {
            return { success: false, error: "Canal Discord invalide" };
        }

        const roleMentions = run.mentionRoleId ? run.mentionRoleId.split(",").map(id => `<@&${id.trim()}>`).join(" ") : "";
        const creatorDiscordId = await getDiscordId(run.leaderId);
        const creatorMention = creatorDiscordId ? `<@${creatorDiscordId}>` : "";
        const mentions = [creatorMention, roleMentions].filter(Boolean).join(" ");
        
        const channel = await fetchChannel(guildConfig.songesNotifyChannelId);
        
        let messageId: string | null = null;
        let finalChannelId = guildConfig.songesNotifyChannelId;

        const messageOptions = {
            embedTitle: data.embedTitle,
            embedColor: diffConfig.color,
            embedThumbnail: data.thumbnailUrl,
            embedAuthor: {
                name: `Proposée par ${data.leaderProfile.name}`,
                iconUrl: data.leaderProfile.avatar || undefined
            },
            fields,
            embedFooter: `Statut: ${statusText}`,
            components,
        };

        if (channel && channel.type === 15) {
            // Salon forum : le sujet porte le TAG DU PALIER (un seul) — retrouvé par son nom
            // dans les tags EXISTANTS du salon. SigilOS ne crée jamais de tag (design A) et
            // l'absence de tag ne bloque rien : la publication reste normale.
            const levelTagId = resolveSongesForumTag(channel.available_tags, run.difficulty);
            if (!levelTagId && channel.available_tags?.length) {
                logger.info("[Songes] aucun tag de forum ne correspond à ce palier", {
                    difficulty: run.difficulty,
                    attendu: songesLevelTagName(run.difficulty),
                    tagsDisponibles: channel.available_tags.length,
                });
            }
            const res = await createForumPost(
                guildConfig.songesNotifyChannelId,
                data.embedTitle,
                mentions,
                { ...messageOptions, appliedTags: levelTagId ? [levelTagId] : undefined }
            );
            if (res) {
                messageId = res.messageId;
                finalChannelId = res.id; // The thread ID
            }
        } else {
            // Salon textuel classique
            messageId = await sendChannelMessage(
                guildConfig.songesNotifyChannelId,
                mentions,
                messageOptions
            );
        }

        if (messageId) {
            await db.dreamRun.update({
                where: { id: runId },
                data: {
                    discordMessageId: messageId,
                    discordChannelId: finalChannelId,
                },
            });
            try {
                const { publishPostDatePollsForSource } = await import("@/server/polls/post-date-poll-service");
                await publishPostDatePollsForSource("DREAM_RUN", runId);
            } catch (pollError) {
                logger.warn("[Songes] publication du sondage de dates en échec (non bloquant)", {
                    runId,
                    error: String(pollError),
                });
            }
            return { success: true };
        }

        return { success: false, error: "Erreur lors de l'envoi Discord" };
    } catch (error) {
        console.error("[Songes Service] publishDiscordRun Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================
// UPDATE DISCORD RUN EMBED
// ============================================

export async function updateDiscordRunEmbed(guildId: string, runId: string) {
    try {
        const data = await buildRunEmbedData(guildId, runId);
        if (!data) return;

        const { run, diffConfig, fields, components, statusText } = data;

        if (!run.discordMessageId || !run.discordChannelId) return;

        await updateChannelMessage(
            run.discordChannelId,
            run.discordMessageId,
            "",
            {
                embedTitle: data.embedTitle,
                embedColor: diffConfig.color,
                embedThumbnail: data.thumbnailUrl,
                embedAuthor: {
                    name: `Proposée par ${data.leaderProfile.name}`,
                    iconUrl: data.leaderProfile.avatar || undefined
                },
                fields,
                embedFooter: `Statut: ${statusText}`,
                components,
            }
        );
    } catch (error) {
        console.error("[Songes Service] updateDiscordRunEmbed Error:", error);
    }
}

// ============================================
// DELETE DISCORD RUN EMBED
// ============================================

/**
 * Résout les **deux formes** de `DreamRun.guildId` vers la portée de requête à utiliser.
 *
 * Mesure du 30/10/2026 (déjà appliquée par le handler stand-by) : selon le chemin
 * d'écriture, `guildId` porte l'**id interne** (`GuildConfig.id`, à la création) ou le
 * **snowflake Discord** (sur certains chemins de fermeture). Une requête qui ne vise
 * qu'une forme rate silencieusement la run — donc ne purge rien.
 *
 * Lecture seule, jamais d'écriture ici.
 */
async function resolveDreamRunGuildScope(guildIdOrSnowflake: string): Promise<string[]> {
    const guildConfig = await db.guildConfig.findUnique({
        where: { discordGuildId: guildIdOrSnowflake },
        select: { id: true },
    });
    return guildConfig ? [guildConfig.id, guildIdOrSnowflake] : [guildIdOrSnowflake];
}

export async function deleteDiscordRunEmbed(guildId: string, runId: string): Promise<boolean> {
    let ok = true;
    try {
        const scope = await resolveDreamRunGuildScope(guildId);
        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId: { in: scope } },
            select: { discordChannelId: true, discordMessageId: true }
        });

        if (run?.discordChannelId && run?.discordMessageId) {
            const { deleteChannelMessage } = await import("@/server/discord");
            // `deleteChannelMessage` supprime le message PUIS le fil (types 10/11/12) :
            // un post de forum ne survit donc pas à un appel réussi (cf. discord.ts).
            const deleted = await deleteChannelMessage(run.discordChannelId, run.discordMessageId);

            // On ne perd les références que si la suppression a RÉELLEMENT réussi. Sinon
            // (403 permission, réseau, fil déjà archivé…) le post resterait orphelin sans
            // aucun moyen de le retenter : la passe de rattrapage du cron reprend le reliquat.
            if (deleted) {
                await db.dreamRun.update({
                    where: { id: runId },
                    data: { discordMessageId: null, discordChannelId: null }
                });
            } else {
                ok = false;
                logger.warn("[Songes Service] embed non supprimé — références conservées pour reprise", {
                    guildId,
                    runId,
                });
            }
        }

        // Clean up join requests messages as well
        await deleteRunJoinRequestsDiscordMessages(guildId, runId);

        // Clean up reminders as well
        await deleteRunRemindersDiscordMessages(guildId, runId);
    } catch (error) {
        logger.error("[Songes Service] deleteDiscordRunEmbed Error:", error);
        ok = false;
    }
    return ok;
}

/**
 * Abandonne une run **et** nettoie son post Discord — **la seule façon de clore**.
 *
 * Pourquoi une fonction unique (itération debug du 05/11/2026) : plusieurs chemins
 * passaient le statut à `ABANDONED` à la main ; deux laissaient le sujet de forum vivant
 * avec ses boutons (`leaveDreamRun` quand le meneur quittait, et le job `daily-cleanup`
 * du worker qui abandonnait à J+3). Le site masquait la run, Discord continuait
 * d'accepter les clics, et le refus parlait de « candidatures ».
 *
 * - **Garde d'état dans le `WHERE`** : une run déjà close n'est jamais réécrite (idempotent) ;
 * - `guildId` accepté sous ses **deux** formes (id interne ou snowflake) ;
 * - purge de l'embed **avant** de rendre la main.
 *
 * @returns `true` si la run a effectivement été close par cet appel.
 */
export async function abandonDreamRun(
    guildId: string,
    runId: string,
    opts: { syncMirror?: boolean } = {}
): Promise<boolean> {
    try {
        const scope = await resolveDreamRunGuildScope(guildId);
        const closed = await db.dreamRun.updateMany({
            where: {
                id: runId,
                guildId: { in: scope },
                status: { in: ["RECRUITING", "IN_PROGRESS"] },
            },
            data: { status: "ABANDONED", completedAt: new Date() },
        });
        if (closed.count === 0) return false;

        const { closePostDatePollsForSource } = await import("@/server/polls/post-date-poll-service");
        await closePostDatePollsForSource("DREAM_RUN", runId, { removeMessages: true }).catch(() => null);
        await deleteDiscordRunEmbed(guildId, runId);

        if (opts.syncMirror !== false) {
            const { syncSongesMirror } = await import("@/server/agenda-mirror-sync");
            await syncSongesMirror(guildId, runId).catch(() => null);
        }
        return true;
    } catch (error) {
        logger.error("[Songes Service] abandonDreamRun Error:", error);
        return false;
    }
}

/**
 * Deletes all Discord embed messages sent for join requests of a specific run.
 */
export async function deleteRunJoinRequestsDiscordMessages(guildId: string, runId: string) {
    try {
        const requests = await db.dreamJoinRequest.findMany({
            where: { runId },
            select: { id: true, discordChannelId: true, discordMessageId: true }
        });

        const { deleteChannelMessage } = await import("@/server/discord");

        for (const req of requests) {
            if (req.discordChannelId && req.discordMessageId) {
                await deleteChannelMessage(req.discordChannelId, req.discordMessageId);
            }
        }
    } catch (error) {
        logger.error("[Songes Service] deleteRunJoinRequestsDiscordMessages Error:", error);
    }
}

/**
 * Deletes all Discord leader reminder messages sent for a specific run.
 * Best-effort + awaited (allSettled) : un ID `outbox:<jobId>` non encore résolu
 * est ignoré par `deleteChannelMessage` (le message n'existe pas encore côté Discord).
 */
export async function deleteRunRemindersDiscordMessages(guildId: string, runId: string) {
    try {
        const reminders = await db.dreamRunReminder.findMany({
            where: { runId },
            select: { id: true, discordChannelId: true, discordMessageId: true }
        });

        const { deleteChannelMessage } = await import("@/server/discord");

        const tasks: Promise<unknown>[] = [];
        for (const rem of reminders) {
            if (rem.discordChannelId && rem.discordMessageId) {
                tasks.push(deleteChannelMessage(rem.discordChannelId, rem.discordMessageId).catch(() => false));
            }
        }
        if (tasks.length > 0) await Promise.allSettled(tasks);
    } catch (error) {
        logger.error("[Songes Service] deleteRunRemindersDiscordMessages Error:", error);
    }
}

// ============================================
// NOTIFY ALL MEMBERS (Ping)
// ============================================

export async function notifyRunMembers(guildId: string, runId: string, message: string = "Le leader demande votre attention !") {
    try {
        const embedData = await buildRunEmbedData(guildId, runId);
        if (!embedData) return { success: false, error: "Données de la run introuvables" };

        const { run, diffConfig, dashboardUrl, fields } = embedData;

        // Stand-by (30/10/2026) : la pause suspend AUSSI les rappels **manuels**.
        // Sans cette garde, le bouton « Stand-by » serait un faux silence : les crons
        // se taisent, mais le leader peut pinger son groupe à la main. Même règle que
        // les deux relances DJ (`dungeon-finder-actions.ts`).
        if (isStandByActive(run.standBy)) {
            return { success: false, error: "Cette run est en stand-by : reprends-la avant d'envoyer un rappel." };
        }

        if (!run.discordChannelId) return { success: false, error: "Run ou canal introuvable" };

        const discordIds: string[] = [];
        const targetUserIds = Array.from(new Set([
            ...run.members.map((m: any) => m.userId),
            run.leaderId,
        ].filter(Boolean)));
        for (const uid of targetUserIds) {
            const discordId = await getDiscordId(uid);
            if (discordId) discordIds.push(discordId);
        }

        if (discordIds.length === 0) return { success: false, error: "Aucun ID Discord trouvé" };

        // Filtre vocal « suivre le leader » (fail-open : sans état, on pinge tout le monde).
        const leaderDiscordId = await getDiscordId(run.leaderId);
        const { splitByVoice } = await import("@/server/voice-reminder-service");
        const { buildRaidReminderMentions } = await import("@/lib/raid-reminder");
        const split = await splitByVoice(guildId, discordIds, leaderDiscordId);
        const mentionsStr = buildRaidReminderMentions(split.absentDiscordIds);
        if (!mentionsStr) {
            return { success: true, messageId: null, pinged: 0, skipped: split.presentCount };
        }

        const { sendChannelMessage } = await import("@/server/discord");

        // Build a nice reminder embed
        const manualSongesKey = `manual-songes:msg:${runId}:${Date.now()}`;
        const messageId = await sendChannelMessage(
            run.discordChannelId,
            message, // Becomes embed.description
            {
                mentionContent: mentionsStr, // Triggers the ping (absents du vocal uniquement)
                embedTitle: `🔔 Rappel Songes : ${diffConfig.emoji} ${diffConfig.label}${embedData.run.epreuveCode ? ` — ${getEpreuve(embedData.run.epreuveCode)?.label ?? ""}` : ""}`,
                embedUrl: dashboardUrl,
                embedColor: diffConfig.color,
                fields: [
                    { name: "🛡️ Étage", value: `**${run.currentFloor || 0}**`, inline: true },
                    ...fields.filter(f =>
                        f.name.includes("Équipe") ||
                        f.name.includes("Places")
                    ),
                    ...(() => {
                        const epreuve = getEpreuve(embedData.run.epreuveCode);
                        return epreuve ? [{ name: "🏆 Épreuve", value: `**${epreuve.label}**`, inline: true }] : [];
                    })(),
                ],
                embedFooter: `SigilOS • Songes Infinis${split.presentCount > 0 ? ` • ${split.presentCount} déjà en vocal` : ""}`,
                embedThumbnail: embedData.thumbnailUrl,
                storeMessageIdKey: manualSongesKey,
                storeMessageIdTTL: 30 * 24 * 3600,
            }
        );

        return { success: true, messageId, pinged: split.absentCount, skipped: split.presentCount, messageKey: manualSongesKey };
    } catch (error) {
        console.error("[Songes Service] notifyRunMembers Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================
// INACTIVITÉ — plus aucune clôture ici
// ============================================
//
// `cleanupInactiveRuns()` (abandon à J+3, sans rappel) a été **supprimée** le 05/11/2026 :
// elle était du code mort, et surtout elle portait un second calendrier de clôture.
// Le seul calendrier est celui du cron `cleanup-inactive-posts`
// (`processInactivePostsRemindersAndAutoClose`), qui applique J+7 / J+15 / J+20 / J+21
// via la règle pure `src/lib/songes/run-status.ts` et clôture par `abandonDreamRun`.

// ============================================
// PROCESS RUN JOIN (from Discord button)
// Creates a DreamJoinRequest (candidature), NOT a direct member add.
// The leader must accept/reject from the dashboard.
// ============================================

export async function processRunJoin(guildId: string, runId: string, userId: string, classe: string, message: string) {
    try {
        const guildConfig = await getGuildConfig(guildId);
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId },
            include: {
                members: { orderBy: { slot: "asc" } },
            },
        });

        if (!run) return { success: false, error: "Run non trouvée" };

        // Leader cannot apply to their own run
        if (run.leaderId === userId) {
            return { success: false, error: "Tu es le leader de cette run !" };
        }

        if (!isRunOpen(run.status)) {
            // Refus **par cause** (archivée / terminée / échouée) : une seule formulation,
            // partagée avec le dashboard et le bouton Discord (`src/lib/songes/run-status.ts`).
            return { success: false, error: runJoinRefusal(run.status) };
        }

        // Already a member?
        if (run.members.some(m => m.userId === userId)) {
            return { success: false, error: "Tu es déjà dans cette run" };
        }

        // Already has a pending request?
        const existingPending = await db.dreamJoinRequest.findFirst({
            where: { runId: run.id, userId, status: "PENDING" },
        });
        if (existingPending) {
            return { success: false, error: "Tu as déjà une candidature en cours pour cette run" };
        }

        // Anti-spam: check if a notification was sent to the leader about this user in the last 5 min
        const requesterProfile = await getUserProfileData(userId, guildConfig.id);
        const candidateName = requesterProfile.name;
        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
        const recentSpam = await db.notification.findFirst({
            where: {
                userId: run.leaderId,
                title: "Nouvelle candidature Songes",
                message: { contains: candidateName },
                createdAt: { gt: fiveMinutesAgo },
            },
        });

        if (recentSpam) {
            const remainingMs = 5 * 60 * 1000 - (Date.now() - recentSpam.createdAt.getTime());
            if (remainingMs > 0) {
                const minutes = Math.floor(remainingMs / 60000);
                const seconds = Math.floor((remainingMs % 60000) / 1000);
                return { success: false, error: `Patiente encore ${minutes}m ${seconds}s avant de postuler.` };
            }
        }

        // Delete old ACCEPTED/REJECTED requests to allow re-application
        await db.dreamJoinRequest.deleteMany({
            where: {
                runId: run.id,
                userId,
                status: { in: ["ACCEPTED", "REJECTED"] },
            },
        });

        // Create the candidature
        await db.dreamJoinRequest.create({
            data: {
                runId: run.id,
                userId,
                classe: classe,
                message: message || "Candidature via Discord",
            },
        });

        // Notify leader in-app
        const publicUrl = getAppBaseUrl();
        const dashboardUrl = `${publicUrl}/dashboard/${guildId}/songes`;

        // Notify leader in-app
        await createNotification(
            run.leaderId,
            "SONGES_JOIN_REQUEST",
            "Candidature Songes",
            `**${candidateName}** (${classe}) • Run ${run.difficulty}`,
            `/dashboard/${guildId}/songes`,
            guildId
        );

        // Ping leader in Discord channel
        if (run.discordChannelId) {
            const leaderDiscordId = await getDiscordId(run.leaderId);
            const leaderMention = leaderDiscordId ? `<@${leaderDiscordId}>` : "Leader";

            await sendChannelMessage(
                run.discordChannelId,
                `📩 ${leaderMention} — **${candidateName}** (${classe}) a postulé ! [Dashboard](${dashboardUrl})`,
                { suppressEmbeds: true },
            );
        }

        return { success: true };
    } catch (error) {
        console.error("[Songes Service] processRunJoin Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Met à jour la classe d'un candidat/membre EXISTANT (menu select Discord).
 * - Candidature PENDING → classe de la demande mise à jour.
 * - Membre → classe de sa demande (ACCEPTED…) mise à jour si elle existe,
 *   sinon classe du profil (repli d'affichage de l'embed).
 * Retourne `{ updated: false }` si ni membre ni candidat : l'appelant bascule
 * alors sur `processRunJoin` (nouvelle candidature avec cette classe).
 */
export async function updateRunCandidateClass(
    guildId: string,
    runId: string,
    userId: string,
    classe: string
): Promise<{ success: boolean; error?: string; updated?: boolean }> {
    try {
        const guildConfig = await getGuildConfig(guildId);
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId },
            include: { members: { select: { userId: true } } },
        });
        if (!run) return { success: false, error: "Run non trouvée" };
        if (!isRunOpen(run.status)) {
            return { success: false, error: runJoinRefusal(run.status) };
        }
        // Classe choisie : validée contre le roster du clic (main + mules) — vaut pour le
        // meneur comme pour un candidat. Fail-closed : jamais une classe non possédée.
        const ownedClass = resolveOwnedClass(
            classe,
            await loadClassProfileByUserId(userId, guildId)
        );
        if (!ownedClass.success) return { success: false, error: ownedClass.error };
        if (!ownedClass.classe) return { success: false, error: "Classe inconnue" };

        const cleanClasse = ownedClass.classe;
        const isMember = run.members.some((m) => m.userId === userId);

        // ── Le MENEUR change SA classe : elle vit dans SA demande ACCEPTED (la source que
        //    lit l'embed). Avant, le menu lui répondait « Tu es le leader de cette run ! »
        //    alors qu'il lui était proposé dans l'embed.
        if (run.leaderId === userId) {
            const leaderRequest = await db.dreamJoinRequest.findFirst({
                where: { runId: run.id, userId, status: "ACCEPTED" },
                orderBy: { createdAt: "desc" },
                select: { id: true },
            });
            if (leaderRequest) {
                await db.dreamJoinRequest.update({
                    where: { id: leaderRequest.id },
                    data: { classe: cleanClasse },
                });
            } else {
                await db.dreamJoinRequest.create({
                    data: {
                        runId: run.id,
                        userId,
                        classe: cleanClasse,
                        status: "ACCEPTED",
                        message: "Meneur de la run",
                    },
                });
            }
            await updateDiscordRunEmbed(guildId, runId).catch(() => { });
            return { success: true, updated: true };
        }

        const latestRequest = await db.dreamJoinRequest.findFirst({
            where: { runId: run.id, userId },
            orderBy: { createdAt: "desc" },
        });

        if (latestRequest) {
            if (latestRequest.status !== "PENDING" && !isMember) {
                // Demande traitée (refusée…) et pas membre → nouvelle candidature.
                return { success: true, updated: false };
            }
            await db.dreamJoinRequest.update({
                where: { id: latestRequest.id },
                data: { classe: cleanClasse },
            });
        } else if (isMember) {
            // Membre sans demande (ajouté à la main) → repli profil (affiché par l'embed).
            await db.userProfile.updateMany({
                where: { userId, guildId: guildConfig.id },
                data: { classe: cleanClasse },
            });
        } else {
            return { success: true, updated: false };
        }

        await updateDiscordRunEmbed(guildId, runId).catch(() => { });
        return { success: true, updated: true };
    } catch (error) {
        console.error("[Songes Service] updateRunCandidateClass Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

// ============================================
// PROCESS RUN LEAVE (from Discord button)
// Handles: member leave, waitlist leave, and candidature cancel
// ============================================

export async function processRunLeave(guildId: string, runId: string, userId: string) {
    try {
        const guildConfig = await getGuildConfig(guildId);
        if (!guildConfig) return { success: false, error: "Guilde non trouvée" };

        const run = await db.dreamRun.findFirst({
            where: { id: runId, guildId },
            include: {
                members: { orderBy: { slot: "asc" } },
                waitlist: { orderBy: { position: "asc" } },
            },
        });

        if (!run) return { success: false, error: "Run non trouvée" };

        // Une run close (archive automatique, clôture, meneur parti) n'accepte plus
        // d'interaction : on refuse AVANT de retirer un membre ou d'écrire quoi que ce soit.
        if (!isRunOpen(run.status)) {
            return {
                success: false,
                error: runInteractionRefusal(run.status) ?? "Cette run n'accepte plus d'interactions.",
            };
        }

        // Cannot leave if you're the leader
        if (run.leaderId === userId) {
            return { success: false, error: "Le leader ne peut pas quitter depuis Discord. Utilise le dashboard." };
        }

        // 1. Check if member → leave + promote waitlist
        const member = run.members.find(m => m.userId === userId);
        if (member) {
            await db.dreamRunMember.delete({ where: { id: member.id } });

            // Promote first from waitlist
            const firstWaitlisted = run.waitlist[0];
            if (firstWaitlisted) {
                await db.$transaction([
                    db.dreamRunMember.create({
                        data: {
                            runId,
                            userId: firstWaitlisted.userId,
                            slot: member.slot,
                        },
                    }),
                    db.dreamWaitlist.delete({ where: { id: firstWaitlisted.id } }),
                    db.dreamWaitlist.updateMany({
                        where: { runId, position: { gt: firstWaitlisted.position } },
                        data: { position: { decrement: 1 } },
                    }),
                ]);

                // Notify promoted user in channel
                if (run.discordChannelId) {
                    const promotedDiscordId = await getDiscordId(firstWaitlisted.userId);
                    const promotedProfile = await getUserProfileData(firstWaitlisted.userId, guildConfig.id);
                    const promotedName = promotedProfile.name;
                    const mention = promotedDiscordId ? `<@${promotedDiscordId}>` : promotedName;
                    await sendChannelMessage(
                        run.discordChannelId,
                        `🎉 ${mention} — Une place s'est libérée ! Tu as été promu dans la run Songes.`,
                    );
                }
            }

            await updateDiscordRunEmbed(guildId, runId);
            return { success: true };
        }

        // 2. Check if on waitlist → remove
        const waitlisted = run.waitlist.find(w => w.userId === userId);
        if (waitlisted) {
            await db.$transaction([
                db.dreamWaitlist.delete({ where: { id: waitlisted.id } }),
                db.dreamWaitlist.updateMany({
                    where: { runId, position: { gt: waitlisted.position } },
                    data: { position: { decrement: 1 } },
                }),
            ]);

            await updateDiscordRunEmbed(guildId, runId);
            return { success: true };
        }

        // 3. Check if has pending candidature → cancel it
        const pendingRequest = await db.dreamJoinRequest.findFirst({
            where: { runId: run.id, userId, status: "PENDING" },
        });
        if (pendingRequest) {
            await db.dreamJoinRequest.delete({ where: { id: pendingRequest.id } });
            return { success: true };
        }

        return { success: false, error: "Tu n'es ni dans cette run, ni en file d'attente, ni candidat" };
    } catch (error) {
        console.error("[Songes Service] processRunLeave Error:", error);
        return { success: false, error: "Erreur serveur" };
    }
}

