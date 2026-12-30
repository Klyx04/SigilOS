"use server";

/**
 * Sigil-Guesser public — classement public séparé des ladders de guilde.
 *
 * Lecture publique bornée (top 20 + rang personnel éventuel via cookie invité).
 * Aucune entrée utilisateur, aucune notion de guilde, aucune donnée personnelle :
 * seul un pseudo invité filtré et un score calculé côté serveur sont exposés.
 */

import { cookies } from "next/headers";
import { logger } from "@/lib/logger";
import { db } from "@/lib/prisma";
import {
    openPublicGuestCookie,
    PUBLIC_GUESSER_GUEST_COOKIE,
} from "@/lib/public-guesser-guest";
import { PUBLIC_GUESSER_LADDER_LIMIT } from "@/lib/public-guesser-ladder";

export interface PublicGuesserLadderEntry {
    rank: number;
    pseudo: string;
    bestScore: number;
    gamesPlayed: number;
}

export interface PublicGuesserLadderResult {
    entries: PublicGuesserLadderEntry[];
    me: PublicGuesserLadderEntry | null;
    unavailable?: boolean;
}

const PUBLIC_ORDER_BY = [
    { bestScore: "desc" as const },
    { updatedAt: "asc" as const },
    { guestId: "asc" as const },
];

export async function getPublicGuesserLadder(): Promise<PublicGuesserLadderResult> {
    try {
        const rows = await db.publicGuesserRank.findMany({
            orderBy: PUBLIC_ORDER_BY,
            take: PUBLIC_GUESSER_LADDER_LIMIT,
            select: {
                guestId: true,
                pseudo: true,
                bestScore: true,
                gamesPlayed: true,
            },
        });

        const entries: PublicGuesserLadderEntry[] = rows.map((row, index) => ({
            rank: index + 1,
            pseudo: row.pseudo,
            bestScore: row.bestScore,
            gamesPlayed: row.gamesPlayed,
        }));

        let me: PublicGuesserLadderEntry | null = null;
        try {
            const cookieStore = await cookies();
            const guest = openPublicGuestCookie(
                cookieStore.get(PUBLIC_GUESSER_GUEST_COOKIE)?.value,
            );
            if (guest) {
                const mine = await db.publicGuesserRank.findUnique({
                    where: { guestId: guest.guestId },
                    select: {
                        guestId: true,
                        pseudo: true,
                        bestScore: true,
                        gamesPlayed: true,
                        updatedAt: true,
                    },
                });
                if (mine) {
                    const better = await db.publicGuesserRank.count({
                        where: {
                            OR: [
                                { bestScore: { gt: mine.bestScore } },
                                {
                                    bestScore: mine.bestScore,
                                    updatedAt: { lt: mine.updatedAt },
                                },
                                {
                                    bestScore: mine.bestScore,
                                    updatedAt: mine.updatedAt,
                                    guestId: { lt: mine.guestId },
                                },
                            ],
                        },
                    });
                    me = {
                        rank: better + 1,
                        pseudo: mine.pseudo,
                        bestScore: mine.bestScore,
                        gamesPlayed: mine.gamesPlayed,
                    };
                }
            }
        } catch (identityError) {
            // Cookie illisible / contexte hors requête : on rend quand même le top public.
            logger.debug("[SigilGuesser] rang personnel public indisponible", {
                error: identityError instanceof Error ? identityError.message : String(identityError),
            });
        }

        return { entries, me };
    } catch (error) {
        logger.error("[SigilGuesser] lecture du classement public impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
        return { entries: [], me: null, unavailable: true };
    }
}
