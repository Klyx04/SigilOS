/**
 * Purge **définitive** d'une guilde — le seul endroit qui supprime vraiment.
 *
 * 📌 Décision du 01/11/2026 : la désactivation (propriétaire ou retrait du bot) pose une échéance
 * `scheduledDeletion`. Ce module la consomme, et il est partagé par les deux appelants :
 * - le **cron** `guild-purge` (guilde arrivée à échéance) ;
 * - **God** (`hardDeleteGuild`, suppression immédiate assumée).
 *
 * 🔒 Garde : sans `force`, on ne purge **que** si `deletedAt` est posé **et** l'échéance atteinte
 * (`isGuildPurgeDue`). Une guilde active ne peut pas disparaître par ce chemin.
 *
 * Ce qui part avec : la config et **toutes** les relations en cascade (profils, événements, tickets,
 * marché…), la ligne `AllowedGuild`, les caches, et le bot quitte le serveur Discord.
 * S'y ajoutent le **stockage disque** de la guilde (`guild-purge-storage.ts` : `private_uploads`
 * et ancien `public/uploads/proofs`), les **images de docs** de la guilde non partagées,
 * les **tickets support** liés, et les **tables cloisonnées sans cascade** (courses Songes,
 * mini-jeux, empreintes d'images, journal marché…), supprimées explicitement sur `guildId IN
 * (id interne, snowflake Discord)` selon la clé réellement écrite par chaque module.
 *
 * 🧹 **Zéro trace (décision user 24/12/2026)** : plus de ligne `AuditLog GUILD_PURGED`
 * conservant l'identité de la guilde. Un échec de nettoyage secondaire (stockage, tables,
 * images docs, tickets) n'annule pas la purge DB mais déclenche une alerte God best-effort.
 */
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { isGuildPurgeDue, GUILD_DELETION_GRACE_DAYS } from "@/lib/guild-deletion";
import { purgeGuildStorage, selectUnreferencedDocImageFilenames } from "@/server/guild-purge-storage";
import { deleteStoredFile } from "@/lib/storage-utils";
import { GUILD_SCOPED_TABLES } from "@/server/guild-scoped-tables";

type OrphanCleanupResult = { tables: number; failed: number; failedTables: string[] };

/**
 * Tables **cloisonnées par `guildId`** sans clé étrangère vers `GuildConfig` : la cascade
 * Prisma ne les emporte pas. Liste unique dans `guild-scoped-tables.ts` ; suppression
 * best-effort isolée : l'échec d'une table n'empêche ni les autres nettoyages ni la purge
 * déjà faite en base.
 */
async function purgeGuildScopedOrphanRows(
    guildConfigId: string,
    ids: string[],
): Promise<OrphanCleanupResult> {
    const failedTables: string[] = [];
    for (const table of GUILD_SCOPED_TABLES) {
        try {
            await table.deleteForGuildIds(ids);
        } catch (error) {
            failedTables.push(table.name);
            logger.warn("[guild-purge] table cloisonnée non purgée", {
                table: table.name,
                guildConfigId,
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    return { tables: GUILD_SCOPED_TABLES.length, failed: failedTables.length, failedTables };
}

export type GuildPurgeResult =
    | { purged: true; guildId: string; name: string; discordGuildId: string }
    | { purged: false; guildId: string; reason: "not_found" | "not_due" };

export async function purgeGuildById(
    guildConfigId: string,
    options: {
        force?: boolean;
        now?: Date;
        /** Qui efface : le cron (aucune session) ou God (session). Jamais deviné. */
        actor?: { userId: string; name: string; source: "CRON" | "GOD" };
    } = {},
): Promise<GuildPurgeResult> {
    const now = options.now ?? new Date();
    const config = await db.guildConfig.findUnique({
        where: { id: guildConfigId },
        select: {
            id: true,
            name: true,
            discordGuildId: true,
            ownerId: true,
            createdAt: true,
            deletedAt: true,
            deletionReason: true,
            scheduledDeletion: true,
        },
    });

    if (!config) {
        return { purged: false, guildId: guildConfigId, reason: "not_found" };
    }

    if (!options.force && !isGuildPurgeDue(config, now)) {
        return { purged: false, guildId: config.id, reason: "not_due" };
    }

    const ids = [config.id, config.discordGuildId];

    // Images de docs de la guilde (dossier partagé `private_uploads/docs`) : on note
    // leurs références AVANT de supprimer les DocPage, pour ne retirer ensuite que
    // celles qu'aucune autre doc ne référence.
    let docsFailed = 0;
    let docsDeleted = 0;
    const guildDocContents = await db.docPage
        .findMany({
            where: { guildId: { in: ids } },
            select: { content: true },
        })
        .then((rows) => rows.map((row) => row.content))
        .catch((error) => {
            docsFailed++;
            logger.warn("[guild-purge] lecture des docs de guilde impossible", {
                guildId: config.id,
                err: error instanceof Error ? error.message : String(error),
            });
            return null;
        });

    // 1. La config et tout ce qui en dépend (cascades Prisma déclarées sur chaque relation).
    await db.guildConfig.delete({ where: { id: config.id } });

    // 1ter. Stockage disque (volume `private_uploads`) + tables cloisonnées sans cascade.
    //       Best-effort : la purge en base est déjà faite, un échec est compté et tracé.
    const storage = await purgeGuildStorage(config.id, config.discordGuildId);
    const orphanCleanup = await purgeGuildScopedOrphanRows(config.id, ids);

    // 1quater. Images de docs : supprimer uniquement celles qui ne sont plus référencées.
    if (guildDocContents && guildDocContents.length > 0) {
        try {
            const remainingDocs = await db.docPage.findMany({ select: { content: true } });
            const files = selectUnreferencedDocImageFilenames(
                guildDocContents,
                remainingDocs.map((row) => row.content),
            );
            for (const file of files) {
                const outcome = await deleteStoredFile(`/uploads/docs/${file}`);
                if (outcome === "deleted") docsDeleted++;
                else if (outcome === "failed" || outcome === "blocked") docsFailed++;
            }
        } catch (error) {
            docsFailed++;
            logger.warn("[guild-purge] purge des images de docs impossible", {
                guildId: config.id,
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    // 1quinquies. Tickets support liés à la guilde : supprimés avec elle.
    let ticketsFailed = false;
    let ticketsDeleted = 0;
    try {
        const removedTickets = await db.supportTicket.deleteMany({
            where: {
                OR: [
                    { guildId: { in: ids } },
                    { discordGuildId: config.discordGuildId },
                    { targetGuildId: config.discordGuildId },
                ],
            },
        });
        ticketsDeleted = removedTickets.count;
    } catch (error) {
        ticketsFailed = true;
        logger.warn("[guild-purge] suppression des tickets support impossible", {
            guildId: config.id,
            err: error instanceof Error ? error.message : String(error),
        });
    }

    // 1sexies. Un nettoyage secondaire en échec (disque, tables, docs, tickets) n'annule pas
    //           la purge déjà faite en base, mais alerte God en best-effort.
    if (!storage.ok || storage.failed > 0 || orphanCleanup.failed > 0 || docsFailed > 0 || ticketsFailed) {
        try {
            const { notifyGod } = await import("@/server/god-notifications");
            await notifyGod({
                title: "⚠️ Purge de guilde incomplète",
                message:
                    `La guilde « ${config.name} » a été supprimée, mais le nettoyage secondaire a échoué ` +
                    `(stockage : ${storage.failed}, tables : ${orphanCleanup.failed}, images docs : ${docsFailed}, tickets : ${ticketsFailed ? 1 : 0}).`,
                type: "SYSTEM",
                success: false,
                metadata: {
                    operation: "GUILD_PURGE_CLEANUP_FAILED",
                    guildId: config.id,
                    storageOk: storage.ok,
                    storageFailed: storage.failed,
                    orphanFailed: orphanCleanup.failed,
                    docsDeleted,
                    docsFailed,
                    ticketsDeleted,
                    ticketsFailed,
                },
            });
        } catch (error) {
            logger.warn("[guild-purge] alerte God d'un nettoyage incomplet échouée", {
                guildConfigId: config.id,
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    // 2. La whitelist, sinon la guilde « fantôme » réapparaît dans la console God.
    await db.allowedGuild.deleteMany({ where: { discordGuildId: config.discordGuildId } });

    // 3. Les caches (contexte membres, config mémoire, whitelist 60 s).
    try {
        const { purgeGuildCaches } = await import("./actions/god-lifecycle-actions");
        await purgeGuildCaches(config.discordGuildId);
    } catch (error) {
        logger.warn("[guild-purge] purge des caches échouée", {
            err: error instanceof Error ? error.message : String(error),
        });
    }

    // 4. Le bot sort du serveur : sans ça, une réinvitation re-provisionne la guilde et la purge
    //    semble n'avoir rien fait. Best-effort : un échec n'annule jamais la suppression.
    try {
        const { leaveGuild } = await import("@/server/discord");
        await leaveGuild(config.discordGuildId);
    } catch (error) {
        logger.warn("[guild-purge] sortie du bot échouée", {
            err: error instanceof Error ? error.message : String(error),
        });
    }

    return {
        purged: true,
        guildId: config.id,
        name: config.name,
        discordGuildId: config.discordGuildId,
    };
}

export type GuildPurgeBatch = {
    purged: Array<{ guildId: string; name: string }>;
    skipped: number;
    scanned: number;
};

/**
 * Passe de purge : **bornée** (20 par défaut), du plus ancien au plus récent. Sert le cron ;
 * God n'en a pas besoin (il cible une guilde).
 */
export async function purgeDueGuilds(
    options: { limit?: number; now?: Date } = {},
): Promise<GuildPurgeBatch> {
    const now = options.now ?? new Date();
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 200);

    const due = await db.guildConfig.findMany({
        // Garde d'état **dans le WHERE** : jamais une guilde active, jamais une échéance future.
        where: { deletedAt: { not: null }, scheduledDeletion: { lte: now } },
        select: { id: true },
        orderBy: { scheduledDeletion: "asc" },
        take: limit,
    });

    const purged: GuildPurgeBatch["purged"] = [];
    let skipped = 0;

    for (const row of due) {
        try {
            const result = await purgeGuildById(row.id, { now });
            if (result.purged) {
                purged.push({ guildId: result.guildId, name: result.name });
            } else {
                skipped++;
            }
        } catch (error) {
            skipped++;
            logger.error("[guild-purge] purge d'une guilde échouée", {
                guildId: row.id,
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    if (purged.length > 0) {
        try {
            const { notifyGod } = await import("@/server/god-notifications");
            await notifyGod({
                title: "🗑️ Purge automatique de guildes",
                message: `${purged.length} guilde(s) supprimée(s) définitivement après l'échéance de ${GUILD_DELETION_GRACE_DAYS} jours.\n${purged
                    .map((guild) => `- ${guild.name}`)
                    .join("\n")}`,
                type: "SYSTEM",
                success: true,
                metadata: { operation: "GUILD_PURGE_CRON", count: purged.length },
            });
        } catch (error) {
            logger.warn("[guild-purge] notification God échouée", {
                err: error instanceof Error ? error.message : String(error),
            });
        }
    }

    return { purged, skipped, scanned: due.length };
}