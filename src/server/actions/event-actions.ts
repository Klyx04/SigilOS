"use server";

import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";

import { getKralamoureEventDetails, MetamobApiError } from "@/lib/metamob-client";
import { decrypt } from "@/lib/encryption";
import { getMetamobServerName, resolveMetamobServer } from "@/lib/metamob-servers";
import { syncGuildKralamoureEvents } from "@/server/kralamoure-events";
import {
    KRALAMOURE_IMAGE_PATH,
    eventIllustrationRef,
    isKralamoureEvent,
    resolveEventImagePath,
} from "@/lib/calendar-event-images";

export type UpcomingEvent = {
    id: string;
    title: string;
    startDate: string; // ISO string — Date objects crash Next.js server→client serialization
    type: string;
    participantsCount: number;
    /** Illustration réelle (donjon / titan / Kralamoure) — sinon le visuel du type. */
    imageUrl?: string | null;
    metadata?: any;
};

/**
 * Illustration d'un événement : la **vraie fiche** (donjon / titan) quand la source la
 * nomme, sinon le visuel du type (`resolveEventImagePath`).
 *
 * Bornée : au plus une requête par nature, sur les noms des événements retournés
 * (≤ `limit`). Le `metadata` ne part pas au client — seul `imageUrl` en sort.
 */
async function withIllustrations(events: UpcomingEvent[]): Promise<UpcomingEvent[]> {
    const refs = new Map<string, { kind: "dungeon" | "titan"; name: string }>();
    for (const event of events) {
        const ref = eventIllustrationRef(event.metadata, event.title);
        if (ref) refs.set(event.id, ref);
    }

    const dungeonNames = [...new Set([...refs.values()].filter((r) => r.kind === "dungeon").map((r) => r.name))];
    const titanNames = [...new Set([...refs.values()].filter((r) => r.kind === "titan").map((r) => r.name))];

    const dungeonRows = dungeonNames.length
        ? await db.dungeon.findMany({
              where: { name: { in: dungeonNames } },
              select: { name: true, imageUrl: true },
          })
        : [];
    const titanRows = titanNames.length
        ? await db.titan.findMany({
              where: { name: { in: titanNames } },
              select: { name: true, imageUrl: true },
          })
        : [];

    const imageByName = new Map<string, string>();
    for (const row of [...dungeonRows, ...titanRows]) {
        if (row.imageUrl) imageByName.set(row.name, row.imageUrl);
    }

    return events.map((event) => {
        const rest = { ...event };
        delete rest.metadata;

        const real = isKralamoureEvent(event.type, event.metadata)
            ? KRALAMOURE_IMAGE_PATH
            : (() => {
                  const ref = refs.get(event.id);
                  return ref ? imageByName.get(ref.name) : undefined;
              })();

        return {
            ...rest,
            imageUrl: real ?? resolveEventImagePath(event.type, event.metadata),
        };
    });
}

export async function getUpcomingGuildEvents(guildId: string, limit = 5): Promise<UpcomingEvent[]> {
    const session = await auth();
    if (!session?.user?.id) return [];

    const cacheKey = `guild:events:upcoming:${guildId}:${session.user.id}:${limit}`;

    try {
        const cached = await redis.get(cacheKey).catch(() => null);
        if (cached) return JSON.parse(cached) as UpcomingEvent[];

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, dofusServerId: true, dofusServerName: true }
        });
        if (!guildConfig) return [];

        const userProfile = await db.userProfile.findFirst({
            where: {
                userId: session.user.id,
                guildId: guildConfig.id
            },
            select: { metamobServerId: true, metamobApiKey: true }
        });

    const now = new Date();

    // Serveur de la guilde d'abord (le module Ocre vit par membre, mais les
    // ouvertures importées dans le calendrier suivent le serveur de la guilde).
    const configuredServer = resolveMetamobServer({
        dofusServerId: guildConfig.dofusServerId,
        dofusServerName: guildConfig.dofusServerName,
    });
    const fallbackServerId = userProfile?.metamobServerId ?? null;
    const kralaServer = configuredServer ?? (
        fallbackServerId
            ? { id: fallbackServerId, name: getMetamobServerName(fallbackServerId) ?? "Serveur" }
            : null
    );

    // 3. Synchroniser / importer les ouvertures Kralamoure du serveur de la guilde
    //    avant de lire les événements (le compteur affiché doit être le même que la fiche).
    let kralaEvents: any[] = [];
    if (kralaServer) {
        // 🔑 La clé API est **chiffrée en base** : envoyée brute, elle fait répondre
        // « Erreur 400 de l'API » (mesure Sentry du 09/11/2026, `JAVASCRIPT-NEXTJS-2N`).
        // Même règle que `getMyOcreProgress` : on déchiffre, sinon pas d'en-tête.
        let apiKey = userProfile?.metamobApiKey
            ? (decrypt(userProfile.metamobApiKey) || undefined)
            : undefined;
        if (!apiKey) {
            const memberWithKey = await db.userProfile.findFirst({
                where: { guildId: guildConfig.id, metamobApiKey: { not: null }, status: "ACTIVE" },
                select: { metamobApiKey: true },
                orderBy: { metamobLastSync: "desc" },
            });
            apiKey = memberWithKey?.metamobApiKey
                ? (decrypt(memberWithKey.metamobApiKey) || undefined)
                : undefined;
        }

        try {
            const sync = await syncGuildKralamoureEvents({
                guildId: guildConfig.id,
                serverId: kralaServer.id,
                serverName: kralaServer.name,
                guildApiKey: apiKey,
                from: now.toISOString().slice(0, 10),
                now,
            });
            kralaEvents = sync.events;
        } catch (err) {
            // Configuration utilisateur (clé absente/invalide) ou amont indisponible :
            // ce n'est PAS une panne du produit → `warn` (docker logs), hors Sentry.
            logger.warn("[getUpcomingGuildEvents] Failed to fetch Kralamoure events:", err);
            kralaEvents = [];
        }
    }

    // 2. Fetch Internal Guild Events
    const dbEventsPromise = db.guildEvent.findMany({
        where: {
            guildId: guildConfig.id,
            startDate: { gte: now },
            status: { not: "CANCELLED" }
        },
        orderBy: { startDate: "asc" },
        take: limit, // Fetch more than needed to allow merging
        select: {
            id: true,
            title: true,
            startDate: true,
            type: true,
            metadata: true,
            _count: {
                select: { participants: { where: { status: "REGISTERED" } } }
            }
        }
    });

    const dbEvents = await dbEventsPromise;

    // 4. Normalize & Merge
    const normalizedDbEvents: UpcomingEvent[] = dbEvents.map(e => {
        const meta = e.metadata as any;
        return {
            id: e.id,
            title: e.title,
            startDate: e.startDate.toISOString(),
            type: e.type,
            participantsCount: ((e.type as any) === "KRALAMOURE" || meta?.isKralamoure)
                ? (meta?.metamobParticipantsCount ?? e._count.participants)
                : e._count.participants,
            metadata: e.metadata ?? undefined,
        };
    });

    const normalizedKralaEvents: UpcomingEvent[] = kralaEvents.map((k: any) => ({
        id: `krala-${k.id}`,
        title: `Ouverture Kralamoure`,
        startDate: new Date(k.event_datetime).toISOString(),
        type: "KRALAMOURE",
        participantsCount: k.participants_count || 0
    }));

    // 6. Salons Sigil-Guesser actifs : cache lobby réel (lobby:guild:v2:<guildId>),
    // alimenté par `getActiveGeoguesserSessions` — les anciennes clés skribbl/gartic
    // et `guild:<id>:geoguesser:rooms` n'ont plus d'écrivain.
    const geoRoomsRaw = await redis
        .get(`lobby:guild:v2:${guildId}`)
        .catch(() => null);

    const sessions: UpcomingEvent[] = [];

    const parseGeoRooms = (rawData: string | null) => {
        if (!rawData) return;
        try {
            const rooms = JSON.parse(rawData);
            if (!Array.isArray(rooms)) return;
            rooms.forEach((r: any) => {
                const roomId = r.roomId || r.id;
                if (!roomId) return;
                const participantsCount = Array.isArray(r.participants)
                    ? r.participants.filter((p: any) => !p.isSpectator).length
                    : Number(r.playerCount) || 0;
                sessions.push({
                    id: `game-GEOGUESSER-${roomId}`,
                    title: `🌍 Guesser (${r.hostName || 'Inconnu'})`,
                    startDate: new Date().toISOString(), // Active now
                    type: "GAME_GEOGUESSER",
                    participantsCount,
                    metadata: {
                        roomId,
                        isLive: true,
                        state: r.status || r.state || 'LOBBY', // Needed to know if we can join or just spec
                    }
                });
            });
        } catch (e) {
            logger.warn("[getUpcomingGuildEvents] Salons Geoguesser illisibles", {
                error: e instanceof Error ? e.message : String(e),
            });
        }
    };

    parseGeoRooms(geoRoomsRaw);

    // 7. Combine, Deduplicate and Sort (Prioritize live games)
    // Map DB events by their Metamob ID for easy lookup
    const dbMetamobIds = new Set(
        normalizedDbEvents
            .filter(e => (e as any).metadata?.metamobId)
            .map(e => (e as any).metadata.metamobId.toString())
    );

    // Merge: Include live games, all DB events, and ONLY non-imported Kralamoure events
    const allEvents = [
        ...sessions,
        ...normalizedDbEvents.map(dbEv => {
            // If it's an imported Krala event, try to find the live version to update count
            const meta = (dbEv as any).metadata;
            if (meta?.isKralamoure && meta?.metamobId) {
                const liveMatch = normalizedKralaEvents.find(k => k.id === `krala-${meta.metamobId}`);
                if (liveMatch) {
                    return { ...dbEv, participantsCount: liveMatch.participantsCount };
                }
            }
            return dbEv;
        }),
        ...normalizedKralaEvents.filter(k => {
            const id = k.id.replace("krala-", "");
            return !dbMetamobIds.has(id);
        })
    ].sort((a, b) => {
        // Priority to live games
        const aLive = (a.metadata as any)?.isLive;
        const bLive = (b.metadata as any)?.isLive;
        return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
    });

    const result = await withIllustrations(allEvents.slice(0, limit));
    await redis.set(cacheKey, JSON.stringify(result), "EX", 15).catch(() => {});
    return result;
    } catch (error) {
        logger.error("[getUpcomingGuildEvents] Error:", error);
        return [];
    }
}

export async function getExternalKralamoureDetails(kralaId: number, guildId: string, revalidate?: number) {
    const session = await auth();
    if (!session?.user?.id) return null;

    // SECURITY: Ensure user is a member of the requested guild
    const { getUserContext } = await import("@/server/actions/user-actions");
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return null;

    // We need an API key. Try user's key first, then any member's key.
    const userProfile = await db.userProfile.findFirst({
        where: { 
            userId: session.user.id, 
            metamobApiKey: { not: null }
        },
        select: { metamobApiKey: true }
    });

    let apiKey = userProfile?.metamobApiKey
        ? (decrypt(userProfile.metamobApiKey) || undefined)
        : undefined;
    let keySource = apiKey ? "user" : "none";

    // Fallback: grab any guild member's key if we still have none
    if (!apiKey) {
        const anyMemberWithKey = await db.userProfile.findFirst({
            where: { guildId: ctx.guildId, metamobApiKey: { not: null }, status: "ACTIVE" },
            select: { metamobApiKey: true },
            orderBy: { metamobLastSync: "desc" },
        });
        apiKey = anyMemberWithKey?.metamobApiKey
            ? (decrypt(anyMemberWithKey.metamobApiKey) || undefined)
            : undefined;
        keySource = apiKey ? "fallback-member" : "none";
    }

    // Diagnostic de résolution de la clé : `debug` (dev uniquement). Le chemin
    // d'ÉCHEC, lui, reste journalisé ci-dessous — c'est le seul exploitable.
    // ⚠️ Ni l'empreinte de la clé (fragment de secret) ni l'id Discord de guilde
    // (snowflake) ne partent dans les logs : Sentry est un sink partagé
    // (`docs/RULES.md` § Security — « rien de sensible dans les logs »).
    logger.debug("[getExternalKralamoureDetails] résolution de la clé", {
        kralaId,
        keySource,
        hasKey: !!apiKey,
    });

    if (!apiKey) return null; // No key anywhere — can't fetch

    try {
        const details = await getKralamoureEventDetails(kralaId, {
            guildApiKey: apiKey,
            revalidate: revalidate ?? 3600 // Default to 1h if not specified
        });
        return details;
    } catch (error) {
        // 404 Metamob = événement annulé/supprimé ou id inexistant : cas attendu
        // (l'UI affiche « Événement Metamob introuvable » ou le cache local), pas
        // une panne produit → `warn`, hors Issue Sentry. Le reste reste `error`.
        if (error instanceof MetamobApiError && error.code === "NOT_FOUND") {
            logger.warn("[getExternalKralamoureDetails] Événement introuvable (404), ignoré", { kralaId, keySource });
            return null;
        }
        logger.error("[getExternalKralamoureDetails] Failed:", { error, kralaId, keySource });
        return null;
    }
}
