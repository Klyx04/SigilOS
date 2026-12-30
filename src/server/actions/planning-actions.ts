"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getUserContext } from "./user-actions";
import { isModuleEnabled } from "./module-actions";
import type { PlanningMemberLike } from "@/lib/planning-availability";

const guildIdSchema = z.string().trim().min(1).max(80);

/**
 * DTO léger consommé par le calendrier de guilde (`GuildAbsenceCalendar`).
 * Aucun champ lourd du profil (legendaryCrafts, XP, skins…), dates en ISO
 * pour rester sérialisable RSC sans `JSON.parse(JSON.stringify(...))`.
 */
export type PlanningAbsenceDTO = {
    id: string;
    startDate: string;
    endDate: string | null;
    reason: string | null;
    visibility: string;
};

export type PlanningMember = PlanningMemberLike & {
    id: string;
    pseudoDofus: string | null;
    discordNickname: string | null;
    classe: string | null;
    discordRoleName: string | null;
    availability: unknown;
    vacationStart: string | null;
    vacationEnd: string | null;
    vacationReason: string | null;
    absences: PlanningAbsenceDTO[];
    user: {
        name: string | null;
        image: string | null;
    };
};

/**
 * Membres ACTIFS pour la page Planning : `select` strict, aucune corrélation
 * Discord temps réel (`fresh: true` / `fetchGuildRoles` supprimés — le rôle
 * stocké `discordRoleName` sert de repli d'affichage).
 *
 * Sécurité : auth + membre + `canViewAvailability` + module `availability`
 * fail-closed (miroir de la page `/planning`).
 */
export async function getPlanningMembers(
    guildId: string,
): Promise<{ success: boolean; error?: string; data?: PlanningMember[] }> {
    if (!guildIdSchema.safeParse(guildId).success) {
        return { success: false, error: "Requête invalide" };
    }

    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.isMember) {
        return { success: false, error: "Non autorisé" };
    }
    if (!user.canViewAvailability) {
        return { success: false, error: "Accès refusé" };
    }

    try {
        const moduleEnabled = await isModuleEnabled(guildId, "availability");
        if (!moduleEnabled) {
            return { success: false, error: "Module indisponible" };
        }

        const guildConfig = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guildConfig) return { success: false, error: "Guilde introuvable" };

        const profiles = await db.userProfile.findMany({
            where: { guildId: guildConfig.id, status: "ACTIVE" },
            orderBy: { pseudoDofus: "asc" },
            select: {
                id: true,
                pseudoDofus: true,
                discordNickname: true,
                classe: true,
                discordRoleName: true,
                availability: true,
                vacationStart: true,
                vacationEnd: true,
                vacationReason: true,
                absences: {
                    orderBy: { startDate: "asc" },
                    select: {
                        id: true,
                        startDate: true,
                        endDate: true,
                        reason: true,
                        visibility: true,
                    },
                },
                user: {
                    select: {
                        name: true,
                        image: true,
                    },
                },
            },
        });

        const data: PlanningMember[] = profiles.map((profile) => ({
            id: profile.id,
            pseudoDofus: profile.pseudoDofus ?? null,
            discordNickname: profile.discordNickname ?? null,
            classe: profile.classe ?? null,
            discordRoleName: profile.discordRoleName ?? null,
            availability: profile.availability ?? null,
            vacationStart: profile.vacationStart ? profile.vacationStart.toISOString() : null,
            vacationEnd: profile.vacationEnd ? profile.vacationEnd.toISOString() : null,
            vacationReason: profile.vacationReason ?? null,
            absences: profile.absences.map((absence) => ({
                id: absence.id,
                startDate: absence.startDate.toISOString(),
                endDate: absence.endDate ? absence.endDate.toISOString() : null,
                reason: absence.visibility === "PRIVATE" ? null : (absence.reason ?? null),
                visibility: absence.visibility,
            })),
            user: {
                name: profile.user?.name ?? null,
                image: profile.user?.image ?? null,
            },
        }));

        return { success: true, data };
    } catch (error: unknown) {
        logger.error("Get Planning Members Error", { error });
        return { success: false, error: "Erreur serveur" };
    }
}
