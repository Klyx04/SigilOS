import { db } from "@/lib/prisma";
import {
    indexGuildLadderMembers,
    type GuildLadderMemberDisplay,
} from "@/lib/mini-games-ladder";

const MAX_LOOKUP_USERS = 200;

/**
 * Charge les membres **ACTIVE de la guilde courante** correspondant aux
 * `userIds` candidats d'un classement mini-jeu. Un membre parti (profil
 * ARCHIVED/supprimé ou autre guilde) est absent de la Map : l'entrée ladder
 * est donc filtrée côté action. Les identités renvoyées sont celles du profil
 * courant (pseudo + avatar Discord `User.image`), jamais celles figées dans
 * l'ancien score.
 */
export async function loadGuildLadderMembers(
    guildId: string,
    userIds: string[],
    fallbackNames?: Map<string, string | null>,
): Promise<Map<string, GuildLadderMemberDisplay>> {
    const uniqueIds = Array.from(
        new Set(userIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)),
    ).slice(0, MAX_LOOKUP_USERS);
    if (uniqueIds.length === 0) return new Map();

    const profiles = await db.userProfile.findMany({
        where: {
            status: "ACTIVE",
            userId: { in: uniqueIds },
            guild: { discordGuildId: guildId },
        },
        select: {
            userId: true,
            pseudoDofus: true,
            discordNickname: true,
            user: { select: { name: true, image: true } },
        },
    });

    return indexGuildLadderMembers(profiles, fallbackNames);
}
