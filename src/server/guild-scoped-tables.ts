/**
 * Tables **cloisonnées par `guildId`** sans clé étrangère vers `GuildConfig`.
 *
 * Source unique partagée par :
 * - la purge d'une guilde (`guild-purge-core.ts`) : suppression par identifiants connus ;
 * - le nettoyage des orphelins déjà présents (`guild-orphan-cleanup.ts`) : comptage et
 *   suppression des lignes dont le `guildId` n'appartient plus à aucune `GuildConfig`.
 *
 * ⚠️ Deux espaces d'identifiants coexistent selon les tables : id interne `GuildConfig.id`
 * (CUID) ou snowflake Discord. Les appelants passent donc toujours l'union des deux.
 * Les modèles sont référencés explicitement (`db.dreamRun`, etc.) : un renommage Prisma
 * casse `tsc` au lieu de devenir un échec silencieux.
 *
 * Exceptions : `SupportTicket` n'est pas dans cette liste — il est supprimé explicitement
 * par `guild-purge-core.ts` lors de la suppression d'une guilde (et conservé par le
 * nettoyage orphelin heuristique).
 * `GodDelegate` / `GodAccessGrant` sont purgés uniquement lors de la suppression explicite
 * d'une guilde (`deleteForGuildIds`) : leur `guildId` est libre et leurs scopes God ne le
 * consultent pas — le nettoyage orphelin ne doit pas révoquer un accès God par heuristique.
 */
import { db } from "@/lib/prisma";

export type GuildScopedTableSpec = {
    name: string;
    /** Supprime les lignes d'une guilde supprimée (id interne + snowflake). */
    deleteForGuildIds: (ids: string[]) => Promise<{ count: number }>;
    /** Compte les lignes dont le `guildId` renseigné n'est dans aucun des identifiants connus. */
    countOrphans?: (knownIds: string[]) => Promise<number>;
    /** Supprime ces mêmes lignes orphelines et renvoie le nombre supprimé. */
    deleteOrphans?: (knownIds: string[]) => Promise<number>;
};

function guildIdsWhere(ids: string[]) {
    return { guildId: { in: ids } };
}

// `notIn` (SQL NOT IN) exclut naturellement les lignes `guildId` NULL (plateforme) ; on évite
// `not: null`, refusé par Prisma sur les champs requis. Le cast `any` est confiné ici : les
// délégués Prisma eux-mêmes restent typés.
function orphanWhere(knownIds: string[]): any {
    return { guildId: { notIn: knownIds } };
}

export const GUILD_SCOPED_TABLES: GuildScopedTableSpec[] = [
    {
        name: "DreamRun",
        deleteForGuildIds: (ids) => db.dreamRun.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.dreamRun.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.dreamRun.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "RaidLiveSession",
        deleteForGuildIds: (ids) => db.raidLiveSession.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.raidLiveSession.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.raidLiveSession.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "ImageHash",
        deleteForGuildIds: (ids) => db.imageHash.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.imageHash.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.imageHash.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "TimedRoleGrant",
        deleteForGuildIds: (ids) => db.timedRoleGrant.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.timedRoleGrant.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.timedRoleGrant.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "GuildRecoveryClaim",
        deleteForGuildIds: (ids) => db.guildRecoveryClaim.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.guildRecoveryClaim.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.guildRecoveryClaim.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "RushPresence",
        deleteForGuildIds: (ids) => db.rushPresence.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.rushPresence.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.rushPresence.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "BombRank",
        deleteForGuildIds: (ids) => db.bombRank.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.bombRank.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.bombRank.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "BombScore",
        deleteForGuildIds: (ids) => db.bombScore.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.bombScore.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.bombScore.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "AtelierRank",
        deleteForGuildIds: (ids) => db.atelierRank.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.atelierRank.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.atelierRank.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "AtelierScore",
        deleteForGuildIds: (ids) => db.atelierScore.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.atelierScore.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.atelierScore.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "SkullKingRank",
        deleteForGuildIds: (ids) => db.skullKingRank.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.skullKingRank.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.skullKingRank.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "SkullKingScore",
        deleteForGuildIds: (ids) => db.skullKingScore.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.skullKingScore.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.skullKingScore.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "SkullKingMatchPlayer",
        deleteForGuildIds: (ids) => db.skullKingMatchPlayer.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.skullKingMatchPlayer.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.skullKingMatchPlayer.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "SkullKingMatch",
        deleteForGuildIds: (ids) => db.skullKingMatch.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.skullKingMatch.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.skullKingMatch.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "GeoguesserRank",
        deleteForGuildIds: (ids) => db.geoguesserRank.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.geoguesserRank.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.geoguesserRank.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "GeoguesserScore",
        deleteForGuildIds: (ids) => db.geoguesserScore.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.geoguesserScore.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.geoguesserScore.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "GeoguesserSession",
        deleteForGuildIds: (ids) => db.geoguesserSession.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.geoguesserSession.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.geoguesserSession.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "BuildVote",
        deleteForGuildIds: (ids) => db.buildVote.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.buildVote.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.buildVote.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "MemberRegistryComment",
        deleteForGuildIds: (ids) => db.memberRegistryComment.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.memberRegistryComment.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.memberRegistryComment.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "MarketAuditLog",
        deleteForGuildIds: (ids) => db.marketAuditLog.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.marketAuditLog.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.marketAuditLog.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "TelemetryEvent",
        deleteForGuildIds: (ids) => db.telemetryEvent.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.telemetryEvent.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.telemetryEvent.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
    {
        name: "GodDelegate",
        deleteForGuildIds: (ids) => db.godDelegate.deleteMany({ where: guildIdsWhere(ids) }),
    },
    {
        name: "GodAccessGrant",
        deleteForGuildIds: (ids) => db.godAccessGrant.deleteMany({ where: guildIdsWhere(ids) }),
    },
    {
        name: "DocPage",
        deleteForGuildIds: (ids) => db.docPage.deleteMany({ where: guildIdsWhere(ids) }),
        countOrphans: (knownIds) => db.docPage.count({ where: orphanWhere(knownIds) }),
        deleteOrphans: async (knownIds) => (await db.docPage.deleteMany({ where: orphanWhere(knownIds) })).count,
    },
];
