"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { hasFilledAvailability } from "@/lib/dofus-assets";
import { resolveStaffDirectory, type ResolvedStaffMember } from "@/lib/guild-staff";
import { getUserContext } from "@/server/actions/user-actions";

export type GuildHubOnboardingStep = {
    id: "profil" | "reglement" | "discord" | "dispos" | "presentation";
    title: string;
    description: string;
    done: boolean;
    href: string | null;
    external?: boolean;
    actionLabel: string;
};

export type GuildHubOverview = {
    guildName: string;
    discordInvite: string | null;
    profile: {
        pseudoDofus: string | null;
        classe: string | null;
        introduction: string | null;
        hasSeenWelcome: boolean;
    };
    onboarding: GuildHubOnboardingStep[];
    recentMembers: {
        id: string;
        displayName: string;
        classe: string | null;
        joinedAt: string;
        image: string | null;
    }[];
};

const guildIdSchema = z.string().trim().min(1).max(80);

function displayNameOf(member: {
    pseudoDofus?: string | null;
    discordNickname?: string | null;
    user?: { name?: string | null } | null;
}): string {
    return member.pseudoDofus || member.discordNickname || member.user?.name || "Membre";
}

/**
 * Aperçu de l'onglet Bienvenue : étapes du nouveau membre, derniers arrivants.
 * Garde membre AVANT toute lecture ; aucune donnée sensible (pas d'XP ni de rôles).
 */
export async function getGuildHubOverview(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: GuildHubOverview;
}> {
    if (!guildIdSchema.safeParse(guildId).success) {
        return { success: false, error: "Requête invalide" };
    }
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { success: false, error: "Non autorisé" };
    }
    // L'aperçu Bienvenue (derniers arrivants) suit la garde de l'onglet : canViewWelcome.
    if (!ctx.canViewWelcome && !ctx.isSuperAdmin) {
        return { success: false, error: "Accès refusé" };
    }

    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true, name: true, presentationDiscord: true },
        });
        if (!guild) return { success: false, error: "Guilde introuvable" };

        const [profile, recent] = await Promise.all([
            ctx.id
                ? db.userProfile.findFirst({
                      where: { userId: ctx.id, guildId: guild.id },
                      select: {
                          pseudoDofus: true,
                          classe: true,
                          introduction: true,
                          availability: true,
                          preferredActivities: true,
                          hasSeenWelcome: true,
                      },
                  })
                : Promise.resolve(null),
            db.userProfile.findMany({
                where: { guildId: guild.id, status: "ACTIVE" },
                orderBy: { createdAt: "desc" },
                take: 6,
                select: {
                    id: true,
                    pseudoDofus: true,
                    discordNickname: true,
                    classe: true,
                    createdAt: true,
                    user: { select: { name: true, image: true } },
                },
            }),
        ]);

        const preferred = Array.isArray(profile?.preferredActivities) ? profile.preferredActivities : [];
        const profileDone = Boolean(
            profile?.pseudoDofus &&
                profile?.classe &&
                ((profile.introduction && profile.introduction.trim().length > 0) || preferred.length > 0),
        );
        const availabilityDone = hasFilledAvailability((profile?.availability ?? null) as never);

        const onboarding: GuildHubOnboardingStep[] = [
            {
                id: "profil",
                title: "Compléter mon profil",
                description: "Pseudo Dofus, classe et quelques mots pour que la guilde te connaisse.",
                done: profileDone,
                href: `/dashboard/${guildId}/profile`,
                actionLabel: profileDone ? "Ouvrir mon profil" : "Compléter",
            },
            {
                id: "reglement",
                title: "Lire le règlement intérieur",
                description: "Les règles de vie, l'essai, les absences et les sorties — en cinq minutes.",
                done: false,
                href: `/dashboard/${guildId}/guild-hub?tab=reglement`,
                actionLabel: "Lire le règlement",
            },
            ...(guild.presentationDiscord
                ? [
                      {
                          id: "discord" as const,
                          title: "Rejoindre le Discord",
                          description: "Le QG de la guilde : annonces, sorties, vocal et entraide.",
                          done: false,
                          href: guild.presentationDiscord,
                          external: true,
                          actionLabel: "Ouvrir Discord",
                      },
                  ]
                : []),
            {
                id: "dispos",
                title: "Renseigner mes disponibilités",
                description: "Indique tes créneaux habituels pour être compté dans les sorties.",
                done: availabilityDone,
                href: `/dashboard/${guildId}/profile?tab=planning`,
                actionLabel: availabilityDone ? "Modifier" : "Renseigner",
            },
            {
                id: "presentation",
                title: "Découvrir la guilde",
                description: "Son histoire, son état-major et son centre de recrutement.",
                done: false,
                href: `/dashboard/${guildId}/guild-hub?tab=presentation`,
                actionLabel: "Voir la présentation",
            },
        ];

        return {
            success: true,
            data: {
                guildName: guild.name,
                discordInvite: guild.presentationDiscord ?? null,
                profile: {
                    pseudoDofus: profile?.pseudoDofus ?? null,
                    classe: profile?.classe ?? null,
                    introduction: profile?.introduction ?? null,
                    hasSeenWelcome: Boolean(profile?.hasSeenWelcome),
                },
                onboarding,
                recentMembers: recent.map((member) => ({
                    id: member.id,
                    displayName: displayNameOf(member),
                    classe: member.classe ?? null,
                    joinedAt: new Date(member.createdAt).toISOString(),
                    image: member.user?.image ?? null,
                })),
            },
        };
    } catch (error) {
        logger.error("[getGuildHubOverview]", error);
        return { success: false, error: "Aperçu indisponible" };
    }
}

const staffNamesSchema = z.array(z.string().min(1).max(80)).max(30);

/** Nettoie l'état-major sans faire échouer tout l'annuaire sur une entrée hors borne. */
function normalizeStaffNamesInput(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return raw
        .filter((name): name is string => typeof name === "string")
        .map((name) => name.trim().slice(0, 80))
        .filter(Boolean)
        .slice(0, 30);
}

/**
 * Résout les avatars Discord de l'état-major (pseudos texte → roster dashboard).
 * Aucune migration : le rapprochement se fait par pseudo Dofus / surnom / nom.
 * Fail-soft : Discord ou DB indisponible ⇒ annuaire vide, initiales côté UI.
 */
export async function resolveGuildStaffDirectory(
    guildId: string,
    staffNames: string[],
): Promise<{ success: boolean; directory: Record<string, ResolvedStaffMember> }> {
    if (!guildIdSchema.safeParse(guildId).success) {
        return { success: false, directory: {} };
    }
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.canViewPresentation) {
        return { success: false, directory: {} };
    }
    const parsed = staffNamesSchema.safeParse(normalizeStaffNamesInput(staffNames));
    if (!parsed.success) return { success: false, directory: {} };

    try {
        const guild = await db.guildConfig.findUnique({
            where: { discordGuildId: guildId },
            select: { id: true },
        });
        if (!guild) return { success: false, directory: {} };

        const members = await db.userProfile.findMany({
            where: { guildId: guild.id, status: "ACTIVE" },
            select: {
                pseudoDofus: true,
                discordNickname: true,
                user: { select: { name: true, image: true } },
            },
        });
        return { success: true, directory: resolveStaffDirectory(parsed.data, members) };
    } catch (error) {
        logger.warn("[resolveGuildStaffDirectory]", { error: String(error) });
        return { success: false, directory: {} };
    }
}
