import { randomUUID } from "node:crypto";
import * as Sentry from "@sentry/nextjs";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { buildCronCheckIn, cronMonitorConfigFor } from "@/lib/cron-monitor";

export interface CronExecutionRecord {
    id: string;
    name: string;
    schedule: string;
    lastRun: string | null;
    durationMs: number | null;
    status: "success" | "error" | "unknown";
    summary: string | null;
    details?: any;
    lines?: string[];
}

export const KNOWN_CRON_TASKS: Record<string, { name: string; schedule: string; logFile?: string }> = {
    backup_db: {
        name: "Backup BDD (GPG → R2)",
        schedule: "Quotidien 03h00",
        logFile: "backup.log",
    },
    maintenance: {
        name: "Maintenance VPS",
        schedule: "Quotidien 04h00",
        logFile: "maintenance.log",
    },
    cleanup_logs: {
        name: "Purge Logs d'Audit",
        schedule: "Quotidien 03h05",
        logFile: "cleanup-logs.log",
    },
    creator_watch: {
        name: "Annonces de créateurs (live Twitch + vidéos YouTube)",
        schedule: "Toutes les 5 min",
        logFile: "creator-watch.log",
    },
    account_retention: {
        name: "Purge RGPD Comptes Orphelins",
        schedule: "Quotidien 06h00",
        logFile: "account-retention.log",
    },
    sync_members: {
        name: "Sync Membres Discord",
        schedule: "Toutes les 30 min",
        logFile: "sync-members.log",
    },
    avatar_resync: {
        name: "Resync Avatars Discord",
        schedule: "Quotidien 05h00",
        logFile: "avatar-resync.log",
    },
    mission_reset: {
        name: "Rappel Reset Missions",
        schedule: "Mardi 08h00",
        logFile: "missions_cron.log",
    },
    daily_summary: {
        name: "Rapport Quotidien Guilde",
        schedule: "Quotidien 08h30",
        logFile: "daily_report.log",
    },
    discord_status: {
        name: "Statut Discord",
        schedule: "Quotidien 09h00",
        logFile: "discord-status.log",
    },
    janitor: {
        name: "Janitor BDD (RGPD)",
        schedule: "Dans maintenance 04h00",
        logFile: "janitor.log",
    },
    cleanup_proofs: {
        name: "Purge Preuves Obsolètes",
        schedule: "Quotidien 04h10",
        logFile: "cleanup-proofs.log",
    },
    close_old_polls: {
        name: "Auto-clôture Sondages",
        schedule: "Quotidien 04h20",
        logFile: "close-old-polls.log",
    },
    sync_dofensive_maps: {
        name: "Sync Maps Dofensive",
        schedule: "Quotidien 03h30",
        logFile: "sync-dofensive-maps.log",
    },
    sync_monster_stats: {
        name: "Sync Stats Monstres",
        schedule: "Quotidien 03h45",
        logFile: "sync-monster-stats.log",
    },
    siphon_monster_assets: {
        name: "Siphon Visuels Monstres",
        schedule: "Quotidien 04h05 (dans maintenance)",
        logFile: "siphon-monster-assets.log",
    },
    loan_reminders: {
        name: "Rappels Prêts Coffre",
        schedule: "Quotidien 12h00",
        logFile: "loan-reminders.log",
    },
    cleanup_inactive_service_requests: {
        name: "Purge Demandes de Service Inactives",
        schedule: "Quotidien 04h40",
        logFile: "cleanup-inactive-service-requests.log",
    },
    check_links: {
        name: "Vérificateur de liens DofusDB/Dofensive",
        schedule: "Dimanches 04h15 (UTC)",
        logFile: "check-links.log",
    },
    cleanup_inactive_posts: {
        name: "Relance & Clôture Posts Inactifs (DJ/Quêtes/Songes)",
        schedule: "Quotidien 04h35 (UTC)",
        logFile: "cleanup-inactive-posts.log",
    },
    guild_orphan_watch: {
        name: "Détection Guildes Orphelines",
        schedule: "Quotidien 04h25 (UTC)",
        logFile: "guild-orphan-watch.log",
    },
    guild_purge: {
        name: "Purge des guildes supprimées (échéance J+30)",
        schedule: "Quotidien 04h45 (UTC)",
        logFile: "guild-purge.log",
    },
    ladder_sync: {
        name: "Sync Ladder Général/Succès",
        schedule: "Toutes les 12h",
        logFile: "ladder-sync.log",
    },
    status_ping: {
        name: "Ping Statut Global",
        schedule: "Toutes les 5 min (garde-fou fréquence God)",
        logFile: "status-ping.log",
    },
    data_watch: {
        name: "Guetteur Nouveautés DofusDB",
        schedule: "Hebdo dimanches 05h00 (UTC)",
        logFile: "data-watch.log",
    },
    class_watch: {
        name: "Veille des classes DofusDB (prod + bêta)",
        schedule: "Quotidien 04h45 (UTC)",
        logFile: "class-watch.log",
    },
    market_expire: {
        name: "Marché — Fins de vie & Rappels",
        schedule: "Toutes les 10 min",
        logFile: "market-expire.log",
    },
    raid_reminders: {
        name: "Rappel Raids — ping des inscrits (1 h avant)",
        schedule: "Toutes les 10 min",
        logFile: "raid-reminders.log",
    },
    calendar_auto_close: {
        name: "Calendrier — clôture d'office + purge Discord",
        schedule: "Toutes les 10 min",
        logFile: "calendar-auto-close.log",
    },
    event_reminders: {
        name: "Rappel Events — ping des inscrits (fenêtre notifyBefore)",
        schedule: "Toutes les 10 min",
        logFile: "event-reminders.log",
    },
    dj_reminders: {
        name: "Rappel DJ/Quêtes — ping des acceptés (1 h avant)",
        schedule: "Toutes les 10 min",
        logFile: "dj-reminders.log",
    },
    songes_reminders: {
        name: "Rappel Songes — ping des membres (1 h avant)",
        schedule: "Toutes les 10 min",
        logFile: "songes-reminders.log",
    },
    discord_channel_watch: {
        name: "Surveillance Salons Discord",
        schedule: "Quotidien 07h00",
        logFile: "discord-channel-watch.log",
    },
    sync_raid_spells: {
        name: "Sync Sorts Raid (spell-levels DofusDB)",
        schedule: "Quotidien 04h10 (UTC)",
        logFile: "sync-raid-spells.log",
    },
    publish_scheduled_polls: {
        name: "Sondages programmés — publication automatique",
        // « Toutes les 1 min » : même format que les autres tâches, pour que la
        // surveillance « tâche muette » (2× cadence + marge = ~32 min) s'applique.
        schedule: "Toutes les 1 min",
        logFile: "publish-scheduled-polls.log",
    },
    seniority_roles: {
        name: "Rôles automatiques par ancienneté",
        schedule: "Quotidien 04h30",
        logFile: "seniority-roles.log",
    },
};

const REDIS_PREFIX = "cron:telemetry:";
const TTL_SECONDS = 7 * 24 * 60 * 60; // 7 jours

/**
 * Redis peut être momentanément fermé (arrêt/redéploiement du conteneur) quand un
 * cron écrit sa télémétrie. La télémétrie est explicitement non fatale : ce cas
 * connu reste visible en `warn` sans déclencher une alerte Sentry `error`.
 */
function isRedisClosedError(err: unknown): boolean {
    const message = err instanceof Error ? err.message : String(err ?? "");
    const code = typeof err === "object" && err !== null ? String((err as { code?: unknown }).code ?? "") : "";
    return (
        /connection is closed/i.test(message) ||
        /connection is closed/i.test(code) ||
        code === "ECONNRESET" ||
        code === "ECONNREFUSED"
    );
}

function logTelemetryFailure(context: string, payload: Record<string, unknown>, err: unknown): void {
    if (isRedisClosedError(err)) {
        logger.warn(`${context} (Redis momentanément fermé, non-fatal)`, payload);
        return;
    }
    logger.error(context, payload);
}
/** Nombre d'exécutions conservées **par tâche** (le journal God en affiche autant). */
export const CRON_HISTORY_LIMIT = 10;
/** Rétention de l'historique Redis, en jours — dite explicitement dans la console God. */
export const CRON_HISTORY_TTL_DAYS = 7;

/**
 * 🔔 Check-in Sentry du moniteur de cette tâche — « je viens de tourner » (ou « j'ai échoué »).
 *
 * **Un seul point de branchement pour les crons** : toutes les routes `/api/cron/*`
 * passent par `recordCronExecution` (vérifié le 11/10/2026 : 25/25 — tient
 * toujours avec `publish_scheduled_polls`, ajouté le 13/10/2026) ⇒ aucune route à
 * modifier, aucune oubliable, toute route future surveillée d'office.
 *
 * Jamais bloquant, jamais fatal : l'observabilité ne doit pas casser un cron (et en
 * développement le SDK Sentry est désactivé). Cadence non reconnue (`Automatique`, tâche
 * inconnue) ⇒ **aucun** envoi : on ne surveille pas au hasard.
 */
function notifySentryCronMonitor(
    cronId: string,
    payload: { success: boolean; durationMs?: number | null; scheduleLabel: string }
): void {
    try {
        const config = cronMonitorConfigFor(payload.scheduleLabel);
        if (!config) return;
        Sentry.captureCheckIn(
            {
                ...buildCronCheckIn(cronId, payload),
                // L'identifiant unique est généré à l'envoi (exigé par le protocole Sentry).
                checkInId: randomUUID(),
            },
            config
        );
    } catch (err) {
        logger.warn("[CronMonitor] check-in Sentry impossible (non-fatal)", { cronId, error: err });
    }
}

/**
 * Enregistre le résultat de l'exécution d'un cron dans Redis.
 */
export async function recordCronExecution(
    cronId: string,
    result: {
        success: boolean;
        durationMs?: number;
        summary?: string;
        details?: any;
    }
) {
    try {
        const meta = KNOWN_CRON_TASKS[cronId] || {
            name: cronId,
            schedule: "Automatique",
        };

        // 🔔 Surveillance Sentry **avant** l'écriture Redis : si Redis est en panne,
        // l'alerte « cette tâche ne tourne plus » doit partir quand même.
        notifySentryCronMonitor(cronId, {
            success: result.success,
            durationMs: result.durationMs ?? null,
            scheduleLabel: meta.schedule,
        });

        const record: CronExecutionRecord = {
            id: cronId,
            name: meta.name,
            schedule: meta.schedule,
            lastRun: new Date().toISOString(),
            durationMs: result.durationMs ?? null,
            status: result.success ? "success" : "error",
            summary: result.summary ?? (result.success ? "Exécution réussie" : "Échec d'exécution"),
            details: result.details,
            lines: result.summary ? [result.summary] : [],
        };

        const key = `${REDIS_PREFIX}${cronId}`;
        await redis.set(key, JSON.stringify(record), "EX", TTL_SECONDS);

        // Ajout à la liste d'historique (10 dernières exécutions)
        const historyKey = `${REDIS_PREFIX}history:${cronId}`;
        await redis.lpush(historyKey, JSON.stringify(record));
        await redis.ltrim(historyKey, 0, CRON_HISTORY_LIMIT - 1);
        await redis.expire(historyKey, TTL_SECONDS);

        return true;
    } catch (err) {
        logTelemetryFailure("[CronTelemetry] Failed to record cron execution:", { cronId, error: err }, err);
        return false;
    }
}

/**
 * 🚨 Constat ops (14/09/2026) — **un cron refusé n'écrivait rien**.
 *
 * Avec un `x-cron-secret` absent ou erroné, la route renvoie `401` **avant**
 * `recordCronExecution` : le panneau **God → Tâches CRON** restait donc
 * « Inconnu » / « Jamais », indiscernable d'une tâche qui n'a jamais été
 * appelée (constat user : « la crontab est mise depuis hier, toujours en
 * inconnu »). On trace désormais **le refus lui-même** — sans secret, sans
 * payload, sans donnée de guilde.
 *
 * 🛡️ Throttle **Redis `SET NX EX 600`** : la route de cron est publique, un
 * tiers ne peut donc pas remplir Redis (au plus **une** trace par tâche et par
 * 10 minutes). Redis indisponible ⇒ aucune trace (l'appelant l'ignore).
 */
export async function recordCronRefusal(cronId: string): Promise<boolean> {
    try {
        const claimed = await redis.set(`cron:refusal:${cronId}`, "1", "EX", 600, "NX");
        if (!claimed) return false;
        return await recordCronExecution(cronId, {
            success: false,
            summary:
                "Refusé (401) : en-tête « x-cron-secret » absent ou invalide — vérifier la ligne de crontab (secret réel + URL de CET environnement) puis relancer.",
        });
    } catch (err) {
        logTelemetryFailure("[CronTelemetry] Failed to record cron refusal:", { cronId, error: err }, err);
        return false;
    }
}

/**
 * Récupère le statut de tous les crons enregistrés.
 */
export async function getAllCronStatuses(): Promise<CronExecutionRecord[]> {
    try {
        const cronIds = Object.keys(KNOWN_CRON_TASKS);
        const keys = cronIds.map((id) => `${REDIS_PREFIX}${id}`);
        const values = await redis.mget(...keys);

        return cronIds.map((id, index) => {
            const raw = values[index];
            const meta = KNOWN_CRON_TASKS[id];

            if (raw) {
                try {
                    const parsed = JSON.parse(raw);
                    return {
                        ...parsed,
                        name: meta.name,
                        schedule: meta.schedule,
                    };
                } catch {
                    // Fallthrough to default unknown
                }
            }

            return {
                id,
                name: meta.name,
                schedule: meta.schedule,
                lastRun: null,
                durationMs: null,
                status: "unknown",
                summary: "Aucune exécution récente enregistrée",
                lines: [],
            };
        });
    } catch (err) {
        logTelemetryFailure("[CronTelemetry] Failed to get all cron statuses:", { error: err }, err);
        return Object.entries(KNOWN_CRON_TASKS).map(([id, meta]) => ({
            id,
            name: meta.name,
            schedule: meta.schedule,
            lastRun: null,
            durationMs: null,
            status: "unknown",
            summary: "Erreur de lecture Redis",
            lines: [],
        }));
    }
}

/**
 * Récupère l'historique des exécutions (10 dernières) d'un cron depuis Redis.
 */
export async function getCronHistory(cronId: string): Promise<CronExecutionRecord[]> {
    try {
        const historyKey = `${REDIS_PREFIX}history:${cronId}`;
        const rows = await redis.lrange(historyKey, 0, CRON_HISTORY_LIMIT - 1);
        return rows
            .map((raw) => {
                try {
                    return JSON.parse(raw) as CronExecutionRecord;
                } catch {
                    return null;
                }
            })
            .filter((r): r is CronExecutionRecord => r !== null);
    } catch (err) {
        logTelemetryFailure("[CronTelemetry] Failed to get cron history:", { cronId, error: err }, err);
        return [];
    }
}

/** Une tâche et son historique (structurellement compatible avec `CronJournalSource`). */
export interface CronHistorySource {
    cronId: string;
    name: string;
    schedule: string;
    records: CronExecutionRecord[];
}

/**
 * Lit l'historique de **toutes** les tâches connues, en une passe.
 *
 * `ok: false` = Redis indisponible. L'appelant doit le **dire** : un journal vide ne
 * signifie pas « aucune exécution » — c'est exactement la confusion que l'onglet
 * « Tâches CRON » corrige déjà pour les statuts (`unknown` vs « jamais tourné »).
 */
export async function getAllCronHistories(): Promise<{ ok: boolean; sources: CronHistorySource[] }> {
    try {
        const sources = await Promise.all(
            Object.entries(KNOWN_CRON_TASKS).map(async ([cronId, meta]) => {
                const rows = await redis.lrange(`${REDIS_PREFIX}history:${cronId}`, 0, CRON_HISTORY_LIMIT - 1);
                const records: CronExecutionRecord[] = [];
                for (const raw of rows) {
                    try {
                        records.push(JSON.parse(raw) as CronExecutionRecord);
                    } catch {
                        // Ligne illisible : ignorée — une entrée corrompue ne vide pas le journal.
                    }
                }
                return { cronId, name: meta.name, schedule: meta.schedule, records };
            }),
        );
        return { ok: true, sources };
    } catch (err) {
        logTelemetryFailure("[CronTelemetry] Failed to read cron histories:", { error: err }, err);
        return { ok: false, sources: [] };
    }
}
