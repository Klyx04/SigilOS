import { NextResponse } from 'next/server';
import { autoCloseExpiredPolls } from '@/server/polls/auto-close-core';
import { autoCloseExpiredPostDatePolls } from '@/server/polls/post-date-poll-service';
import { autoCloseExpiredDiscordPolls } from '@/server/polls/discord-poll-service';
import { verifyCronSecret } from "@/lib/cron-auth";
import { logger } from '@/lib/logger';

/**
 * 🗳️ CRON: Clôture automatique des sondages expirés et des sondages « sans date » de plus de 30 jours,
 * ainsi que des sondages de dates de posts et des sondages libres Discord (`/poll`) expirés.
 * Déclenché quotidiennement par le crontab VPS (maintenance.sh).
 * Protection : vérification du secret via `verifyCronSecret(req)`.
 */
export async function GET(req: Request) {
    if (!verifyCronSecret(req)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const startedAt = Date.now();

    try {
        const [result, postDateResult, discordPollResult] = await Promise.all([
            autoCloseExpiredPolls(),
            autoCloseExpiredPostDatePolls(),
            autoCloseExpiredDiscordPolls(),
        ]);
        const combined = {
            ...result,
            closedPostDatePolls: postDateResult.closed,
            closedDiscordPolls: discordPollResult.closed,
        };

        logger.info("[CRON Polls] Clôture des sondages expirés", combined);

        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("close_old_polls", {
            success: true,
            durationMs: Date.now() - startedAt,
            summary: `${combined.closed} sondage(s) fermé(s), ${combined.deletedEmbeds} embed(s) nettoyé(s), ${combined.closedPostDatePolls} sondage(s) de dates et ${combined.closedDiscordPolls} sondage(s) Discord fermé(s).`,
            details: combined,
        });

        return NextResponse.json({
            success: true,
            data: combined,
            message: `${combined.closed} sondage(s) fermé(s), ${combined.deletedEmbeds} embed(s) nettoyé(s), ${combined.closedPostDatePolls} sondage(s) de dates et ${combined.closedDiscordPolls} sondage(s) Discord fermé(s).`
        });
    } catch (e: any) {
        logger.error('[CRON Polls] Exception:', { error: e.message });
        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("close_old_polls", {
            success: false,
            durationMs: Date.now() - startedAt,
            summary: `Erreur: ${e.message || 'Internal Server Error'}`,
        });
        return NextResponse.json({ error: e.message || 'Internal Server Error' }, { status: 500 });
    }
}

export async function HEAD(req: Request) {
    return GET(req);
}
