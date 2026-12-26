import { NextRequest, NextResponse } from "next/server";
import { syncAllGuilds } from "@/server/actions/sync-actions";
import { notifyEndedTrialsForGuild, notifyUpcomingTrialEndsForGuild } from "@/server/actions/trial-end-actions";
import { syncTicketChannelNamesForGuild } from "@/server/ticket-channel-names";
import { syncTicketChannelOrderForGuild } from "@/server/tickets/channel-order";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";

/**
 * CRON — Member Departure Sync (Safety Net)
 *
 * Fallback automatique pour rattraper les départs Discord
 * manqués par le bot Gateway (crash, redémarrage, réseau).
 *
 * Cross-référence les membres Discord actuels avec les profils
 * SigilOS actifs et archive ceux qui ne sont plus dans le serveur.
 *
 * Fréquence recommandée : toutes les 30 minutes (ou au pire 1h).
 * À configurer dans docker-compose (maintenance.sh) ou cron-job.org.
 *
 * Protection : x-cron-secret requis (fail-closed).
 */
export async function GET(req: NextRequest) {
    if (!verifyCronSecret(req)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const startedAt = Date.now();

    try {
        logger.info("[SyncMembersCron] Starting scheduled member departure sync...");

        const { results } = await syncAllGuilds();
        const guildIds = Object.keys(results);

        // Préchargement UNIQUE des GuildConfig pour tout le cron : les helpers ci-dessous
        // les consomment au lieu de refaire un findUnique par guilde (N+1 Sentry).
        const guildConfigs = guildIds.length > 0
            ? await db.guildConfig.findMany({
                  where: { discordGuildId: { in: guildIds } },
                  select: {
                      id: true,
                      discordGuildId: true,
                      name: true,
                      trialEndNotifyChannelId: true,
                      rolesMapping: true,
                  },
              })
            : [];
        const guildByDiscordId = new Map(guildConfigs.map((guild) => [guild.discordGuildId, guild]));

        // 🎓 Fin d'essai : un embed par membre dont l'échéance est passée (jamais de
        // validation automatique), idempotent via Redis (une clé par membre + échéance).
        // ⏰ Puis l'alerte J-3 : échéance dans les 3 jours, même idempotence.
        let trialsNotified = 0;
        let trialsSoonNotified = 0;
        for (const guildId of guildIds) {
            const guild = guildByDiscordId.get(guildId) ?? null;
            try {
                const trialSync = await notifyEndedTrialsForGuild(guildId, guild);
                trialsNotified += trialSync.notified;
            } catch (error) {
                logger.warn(`[SyncMembersCron] fin d'essai: ${guildId} — ${(error as Error).message || "?"}`);
            }
            try {
                const soonSync = await notifyUpcomingTrialEndsForGuild(guildId, guild);
                trialsSoonNotified += soonSync.notified;
            } catch (error) {
                logger.warn(`[SyncMembersCron] alerte J-3: ${guildId} — ${(error as Error).message || "?"}`);
            }
        }
        if (trialsNotified > 0) {
            logger.info(`[SyncMembersCron] Fins d'essai notifiées : ${trialsNotified}`);
        }
        if (trialsSoonNotified > 0) {
            logger.info(`[SyncMembersCron] Alertes J-3 envoyées : ${trialsSoonNotified}`);
        }

        // 🏷️ Rattrapage des noms de salons de tickets : si le demandeur a changé de pseudo
        // Discord et que le motif du salon contient `{user}`, le salon suit (règle partagée
        // `@/lib/tickets/channel-name-format`). Le bot gateway ne peut pas le faire (image
        // sans `src/`), ce cron est donc le seul écrivain.
        let ticketsRenamed = 0;
        let ticketsReordered = 0;
        const ticketErrors: string[] = [];
        for (const guildId of guildIds) {
            const guild = guildByDiscordId.get(guildId) ?? null;
            try {
                const ticketSync = await syncTicketChannelNamesForGuild(guildId, guild);
                ticketsRenamed += ticketSync.renamed;
            } catch (error) {
                ticketErrors.push(`${guildId}: ${(error as Error).message || "?"}`);
            }
            try {
                const orderSync = await syncTicketChannelOrderForGuild(guildId, guild);
                ticketsReordered += orderSync.moved;
            } catch (error) {
                ticketErrors.push(`${guildId}: ${(error as Error).message || "?"}`);
            }
        }

        const summary = Object.entries(results).reduce(
            (acc, [guildId, result]) => {
                acc.totalArchived += result.archived;
                acc.totalReactivated += result.reactivated;
                acc.totalErrors += result.errors.length;
                if (!result.success) acc.failedGuilds.push(guildId);
                return acc;
            },
            { totalArchived: 0, totalReactivated: 0, totalErrors: 0, failedGuilds: [] as string[] }
        );

        const durationMs = Date.now() - startedAt;

        if (summary.totalArchived > 0 || summary.totalErrors > 0) {
            logger.info(
                `[SyncMembersCron] Done in ${durationMs}ms — archived: ${summary.totalArchived}, reactivated: ${summary.totalReactivated}, errors: ${summary.totalErrors}`
            );
        }

        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        const failedGuilds = Object.entries(results).filter(([, r]) => !r.success);
        const failDetail = failedGuilds
            .map(([gid, r]) => `${gid}: ${r.errors[0] || "?"}`)
            .join(" | ");
        if (failDetail) logger.error(`[SyncMembersCron] Échecs par guilde: ${failDetail}`);
        // Guildes ignorées en fail-soft (bot kické / intent coupé) : warning, pas échec.
        const warnedGuilds = Object.entries(results).flatMap(([, r]) => r.warnings ?? []);
        if (warnedGuilds.length > 0) logger.warn(`[SyncMembersCron] Guildes ignorées: ${warnedGuilds.join(" | ")}`);
        const warnDetail = warnedGuilds.join(" | ");
        await recordCronExecution("sync_members", {
            success: summary.failedGuilds.length === 0,
            durationMs,
            summary: `Sync membres : ${summary.totalArchived} archivé(s), ${summary.totalReactivated} réactivé(s), ${summary.totalErrors} erreur(s) · essais : ${trialsNotified} fin(s), ${trialsSoonNotified} J-3${failDetail ? ` — ${failDetail}` : ""}${warnDetail ? ` — ignorée(s): ${warnDetail}` : ""}`,
            details: {
                ...summary,
                trialsNotified,
                trialsSoonNotified,
                failedGuilds: failedGuilds.map(([gid]) => gid),
                failDetail,
                warnedGuilds,
            },
        });

        return NextResponse.json({
            success: true,
            durationMs,
            guilds: Object.keys(results).length,
            trialsNotified,
            trialsSoonNotified,
            ticketsRenamed,
            ticketsReordered,
            ticketErrors,
            ...summary,
            details: results,
        });
    } catch (error) {
        logger.error("[SyncMembersCron] Fatal error:", { error });
        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("sync_members", {
            success: false,
            durationMs: Date.now() - startedAt,
            summary: `Erreur fatale: ${(error as Error).message || "Erreur interne"}`,
        });
        return NextResponse.json({ error: "Internal error" }, { status: 500 });
    }
}
