/**
 * Synchronisation des ouvertures Kralamoure Metamob → calendrier de guilde.
 *
 * Le module Quête Ocre vit désormais dans le profil : il n'y a plus de bouton
 * « Importer » par événement. Les ouvertures du serveur configuré pour la guilde
 * sont donc importées automatiquement (création / mise à jour du compteur de
 * participants) et les imports devenus obsolètes (autre serveur ou événement
 * retiré de Metamob) sont annulés en douceur.
 *
 * Le cache Metamob `/v1/kralove` est volontairement court (60 s, clé par serveur
 * et date) et le client n'utilise pas le cache partagé 24 h : le nombre de
 * joueurs doit suivre la réalité, comme dans la fiche détail.
 */
import { db } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { getKralamoureEvents, type KralamoureEvent } from "@/lib/metamob-client";

const FEED_CACHE_TTL_SECONDS = 60;
const SYNC_COOLDOWN_SECONDS = 60;
const KRALAMOURE_DURATION_MS = 60 * 60 * 1000;
const KRALAMOURE_LOCATION = "Antre du Kralamoure Géant (-60, -8)";

/** Compte technique créateur des imports automatiques (aucun membre ne devient « créateur »). */
export const KRALAMOURE_SYSTEM_USER_ID = "system-kralamoure";
export const KRALAMOURE_SYSTEM_USER_NAME = "Metamob";

async function ensureKralamoureSystemUser(): Promise<string> {
    await db.user.upsert({
        where: { id: KRALAMOURE_SYSTEM_USER_ID },
        create: { id: KRALAMOURE_SYSTEM_USER_ID, name: KRALAMOURE_SYSTEM_USER_NAME },
        update: { name: KRALAMOURE_SYSTEM_USER_NAME },
    });
    return KRALAMOURE_SYSTEM_USER_ID;
}

export interface SyncGuildKralamoureInput {
    /** Identifiant interne `GuildConfig.id` — jamais le snowflake Discord. */
    guildId: string;
    /** Serveur Metamob filtré (table `metamob-servers.ts`). */
    serverId: number;
    serverName: string;
    /** Clé Metamob déchiffrée (utilisateur ou membre de la guilde en repli). */
    guildApiKey?: string | null;
    /** Date `YYYY-MM-DD` attendue par `GET /v1/kralove?from=` (toujours aujourd'hui). */
    from: string;
    now?: Date;
}

export interface SyncGuildKralamoureResult {
    ok: boolean;
    events: KralamoureEvent[];
}

type GuildEventRow = {
    id: string;
    title: string;
    description: string | null;
    startDate: Date;
    endDate: Date;
    status: string;
    metadata: unknown;
};

function buildDescription(event: KralamoureEvent): string {
    return [
        `**Organisateur :** ${event.creator || "Inconnu"}`,
        event.description ? `\n${event.description}` : "",
        `\nImporté depuis Metamob`,
    ].join("\n");
}

async function loadKralamoureFeed(input: SyncGuildKralamoureInput): Promise<SyncGuildKralamoureResult> {
    if (!input.guildApiKey) return { ok: false, events: [] };

    const cacheKey = `krala:events:feed:${input.serverId}:${input.from}`;
    try {
        const cached = await redis.get(cacheKey).catch(() => null);
        if (cached) {
            const parsed = JSON.parse(cached) as { ok?: boolean; events?: unknown };
            if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
                return {
                    ok: parsed.ok,
                    events: parsed.ok && Array.isArray(parsed.events) ? (parsed.events as KralamoureEvent[]) : [],
                };
            }
        }
    } catch {
        // Cache illisible = simple lecture réseau.
    }

    try {
        const events = await getKralamoureEvents({
            serverId: input.serverId,
            from: input.from,
            guildApiKey: input.guildApiKey,
            cacheFirst: false,
            revalidate: 0,
        });
        const list = Array.isArray(events) ? events : [];
        await redis.set(cacheKey, JSON.stringify({ ok: true, events: list }), "EX", FEED_CACHE_TTL_SECONDS).catch(() => {});
        return { ok: true, events: list };
    } catch (error) {
        // Compte privé / clé invalide / amont indisponible : cas d'exploitation, hors Sentry.
        logger.warn("[KralamoureSync] Metamob indisponible ou refusé", error);
        await redis
            .set(cacheKey, JSON.stringify({ ok: false, events: [] }), "EX", FEED_CACHE_TTL_SECONDS)
            .catch(() => {});
        return { ok: false, events: [] };
    }
}

async function reconcileDatabase(
    input: SyncGuildKralamoureInput,
    events: KralamoureEvent[],
): Promise<void> {
    const now = input.now ?? new Date();
    const startOfToday = new Date(now);
    startOfToday.setUTCHours(0, 0, 0, 0);

    const existingRows = (await db.guildEvent.findMany({
        where: {
            guildId: input.guildId,
            startDate: { gte: startOfToday },
        },
        select: {
            id: true,
            title: true,
            description: true,
            startDate: true,
            endDate: true,
            status: true,
            metadata: true,
        },
    })) as GuildEventRow[];

    const kralaRows = existingRows.filter((row) => {
        const meta = row.metadata as { isKralamoure?: unknown; metamobId?: unknown } | null;
        return meta?.isKralamoure === true && meta?.metamobId !== undefined && meta?.metamobId !== null;
    });
    const byMetamobId = new Map<number, GuildEventRow>();
    for (const row of kralaRows) {
        const id = Number((row.metadata as { metamobId?: unknown }).metamobId);
        if (!Number.isFinite(id)) continue;
        const current = byMetamobId.get(id);
        // Un import annulé ne doit pas masquer un jumeau encore actif.
        if (!current || (current.status === "CANCELLED" && row.status !== "CANCELLED")) {
            byMetamobId.set(id, row);
        }
    }

    const liveIds = new Set<number>();
    const targetServerName = input.serverName.trim().toLowerCase();
    let systemCreatorId: string | null = null;

    for (const event of events) {
        if (!event || typeof event.id !== "number") continue;
        const eventServerId = event.server?.id;
        if (eventServerId !== undefined && eventServerId !== input.serverId) continue;

        const startDate = new Date(event.event_datetime);
        if (Number.isNaN(startDate.getTime())) continue;
        const endDate = new Date(startDate.getTime() + KRALAMOURE_DURATION_MS);
        if (endDate.getTime() < now.getTime()) continue;

        liveIds.add(event.id);
        const eventServerName = event.server?.name?.trim() || input.serverName;
        const title = `Ouverture Kralamoure (${eventServerName})`;
        const description = buildDescription(event);
        const existing = byMetamobId.get(event.id);

        if (existing) {
            const prevMeta = (existing.metadata as Record<string, unknown> | null) ?? {};
            const autoCancelled = prevMeta.kralamoureAutoCancelled === true;
            const nextMeta: Record<string, unknown> = {
                ...prevMeta,
                isKralamoure: true,
                metamobId: event.id,
                metamobServerId: event.server?.id ?? input.serverId,
                serverName: eventServerName,
                metamobCreator: event.creator || prevMeta.metamobCreator || "",
                metamobParticipantsCount: event.participants_count ?? 0,
                metamobCharacterCount: event.character_count ?? prevMeta.metamobCharacterCount ?? 0,
            };
            delete nextMeta.kralamoureAutoCancelled;
            // Un import annulé par la synchro (autre serveur / disparition passagère)
            // revit ; une annulation manuelle du staff reste respectée.
            const nextStatus =
                existing.status === "CANCELLED"
                    ? autoCancelled
                        ? "PUBLISHED"
                        : "CANCELLED"
                    : existing.status;
            const changed =
                existing.title !== title ||
                (existing.description ?? "") !== description ||
                new Date(existing.startDate).getTime() !== startDate.getTime() ||
                new Date(existing.endDate).getTime() !== endDate.getTime() ||
                existing.status !== nextStatus ||
                JSON.stringify(prevMeta) !== JSON.stringify(nextMeta);

            if (changed) {
                await db.guildEvent.update({
                    where: { id: existing.id },
                    data: {
                        title,
                        description,
                        startDate,
                        endDate,
                        status: nextStatus as any,
                        metadata: nextMeta as any,
                    },
                });
            }
            continue;
        }

        if (!systemCreatorId) {
            systemCreatorId = await ensureKralamoureSystemUser();
        }
        await db.guildEvent.create({
            data: {
                guildId: input.guildId,
                creatorId: systemCreatorId,
                title,
                description,
                type: "EVENT_GUILD",
                status: "PUBLISHED",
                startDate,
                endDate,
                recurrence: "UNIQUE",
                location: KRALAMOURE_LOCATION,
                metadata: {
                    isKralamoure: true,
                    metamobId: event.id,
                    metamobServerId: event.server?.id ?? input.serverId,
                    serverName: eventServerName,
                    metamobCreator: event.creator || "",
                    metamobParticipantsCount: event.participants_count ?? 0,
                    metamobCharacterCount: event.character_count ?? 0,
                    metamobParticipants: [],
                },
            },
        });
    }

    // Annule en douceur les imports futurs qui ne correspondent plus au serveur
    // de la guilde ou qui ont disparu de Metamob (événement supprimé/annulé).
    for (const row of kralaRows) {
        if (row.status === "COMPLETED" || row.status === "CANCELLED") continue;
        if (new Date(row.endDate).getTime() < now.getTime()) continue;

        const meta = (row.metadata as Record<string, unknown> | null) ?? {};
        const metamobId = Number(meta.metamobId);
        const isLive = liveIds.has(metamobId);
        const rowServerName = typeof meta.serverName === "string" ? meta.serverName.trim().toLowerCase() : "";
        const rowServerId = Number(meta.metamobServerId ?? 0);
        const wrongServer =
            (Number.isFinite(rowServerId) && rowServerId > 0 && rowServerId !== input.serverId) ||
            (rowServerName.length > 0 && rowServerName !== targetServerName);

        if (!isLive || wrongServer) {
            const nextMeta = { ...meta, kralamoureAutoCancelled: true };
            await db.guildEvent.update({
                where: { id: row.id },
                data: { status: "CANCELLED", metadata: nextMeta as any },
            });
        }
    }
}

/**
 * Récupère les ouvertures du serveur puis importe/met à jour les événements de la guilde.
 * Fail-soft : une panne Metamob ou BDD ne casse jamais le calendrier.
 */
export async function syncGuildKralamoureEvents(
    input: SyncGuildKralamoureInput,
): Promise<SyncGuildKralamoureResult> {
    const feed = await loadKralamoureFeed(input);
    if (!feed.ok) return feed;

    const cooldownKey = `krala:sync:${input.guildId}:${input.serverId}`;
    try {
        const recentlySynced = await redis.get(cooldownKey).catch(() => null);
        if (!recentlySynced) {
            await reconcileDatabase(input, feed.events);
            await redis.set(cooldownKey, "1", "EX", SYNC_COOLDOWN_SECONDS).catch(() => {});
        }
    } catch (error) {
        logger.warn("[KralamoureSync] Synchronisation BDD en échec", error);
    }

    return feed;
}
