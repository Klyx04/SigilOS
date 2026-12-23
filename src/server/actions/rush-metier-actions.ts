"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getJob } from "@/lib/dofus-assets";
import { normalizeMetiers } from "@/lib/metiers";

const inputSchema = z
    .object({
        guildId: z.string().trim().min(1).max(80),
        metierName: z.string().trim().min(1).max(80),
        requiredLevel: z.number().int().min(1).max(200).nullable().optional(),
    })
    .strict();

export type RushMetierMember = {
    profileId: string;
    name: string;
    avatar?: string | null;
    classe?: string | null;
    level: number;
    qualified: boolean;
};

export type RushMetierMembersResult = {
    metierName: string;
    metierIcon: string;
    requiredLevel: number | null;
    members: RushMetierMember[];
};

const normalizeKey = (value: string) =>
    value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();

/**
 * 👥 Qui, dans la guilde (ou dans l'annuaire public quand `guildId === "public"`),
 * possède le métier demandé au niveau requis ? Lecture seule, bornée, cloisonnée
 * par guilde ; le tri met les membres qualifiés d'abord.
 */
export async function getRushMetierMembers(input: {
    guildId: string;
    metierName: string;
    requiredLevel?: number | null;
}): Promise<
    | { success: true; data: RushMetierMembersResult }
    | { success: false; error: string }
> {
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Requête invalide" };

    const { guildId, metierName, requiredLevel } = parsed.data;
    const job = getJob(metierName);
    const jobKey = normalizeKey(job?.name || metierName);
    const metierIcon = job?.icon || `/assets/rush-sylvestre/${jobKey.replace(/ /g, "-")}.png`;
    const required = requiredLevel ?? null;
    const isPublic = guildId === "public";

    try {
        const members: RushMetierMember[] = [];
        if (isPublic) {
            const ids = new Set<string>([job?.id?.toLowerCase() || normalizeKey(metierName), normalizeKey(metierName)]);
            if (job?.name) ids.add(normalizeKey(job.name));
            const rows = await db.publicProfession.findMany({
                where: {
                    metierId: { in: [...ids] },
                    level: { gte: 1 },
                    profile: { showOnDirectory: true },
                },
                select: {
                    level: true,
                    profile: { select: { id: true, pseudoDofus: true, classe: true } },
                },
                orderBy: { level: "desc" },
                take: 100,
            });
            for (const row of rows) {
                const level = Math.max(1, Math.min(200, row.level));
                members.push({
                    profileId: row.profile.id,
                    name: row.profile.pseudoDofus || "Visiteur",
                    classe: row.profile.classe,
                    level,
                    qualified: required == null || level >= required,
                });
            }
        } else {
            // Import paresseux : le module client peut importer cette action sans charger
            // la chaîne `auth` (next-auth) au rendu SSR/tests des composants Rush.
            const { getUserContext } = await import("./user-actions");
            const ctx = await getUserContext(guildId);
            if (!ctx.isAuthenticated || !ctx.isMember) {
                return { success: false, error: "Non autorisé" };
            }
            const guildConfig = await db.guildConfig.findUnique({
                where: { discordGuildId: guildId },
                select: { id: true },
            });
            if (!guildConfig) return { success: false, error: "Guilde introuvable" };
            const profiles = await db.userProfile.findMany({
                where: { guildId: guildConfig.id, status: "ACTIVE" },
                select: {
                    id: true,
                    pseudoDofus: true,
                    classe: true,
                    metiers: true,
                    user: { select: { name: true, image: true } },
                },
                take: 500,
            });
            for (const profile of profiles) {
                const entries = normalizeMetiers(profile.metiers);
                const match = entries.find(
                    (entry) =>
                        normalizeKey(entry.name) === jobKey ||
                        (!!job && (entry.id === job.id || normalizeKey(entry.id) === normalizeKey(job.id)))
                );
                if (!match) continue;
                const level = Math.max(1, Math.min(200, match.level));
                members.push({
                    profileId: profile.id,
                    name: profile.pseudoDofus || profile.user?.name || "Membre",
                    avatar: profile.user?.image ?? null,
                    classe: profile.classe,
                    level,
                    qualified: required == null || level >= required,
                });
            }
            members.sort(
                (a, b) =>
                    Number(b.qualified) - Number(a.qualified) ||
                    b.level - a.level ||
                    a.name.localeCompare(b.name, "fr")
            );
        }

        return {
            success: true,
            data: {
                metierName: job?.name || metierName,
                metierIcon,
                requiredLevel: required,
                members: members.slice(0, 120),
            },
        };
    } catch (error) {
        logger.warn("[getRushMetierMembers] lecture impossible", { error });
        return { success: false, error: "Impossible de charger les membres pour ce métier." };
    }
}
