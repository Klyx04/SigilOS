"use server";

import { auth } from "@/auth";
import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { revalidatePath } from "next/cache";
import { getUserContext, type ActionResponse } from "./user-actions";
import { createAuditLog } from "./audit-actions";
import { evaluateBadgeTriggersForProfile } from "@/server/badge-triggers";
import { slugifyName } from "@/lib/defi-slug";
import { defiCriteriaSchema, type DefiCriteria } from "@/lib/defi-criteria";
import {
    defiWriteSchema,
    normalizeDefiWindow,
    type DefiWriteInput,
    type DefiWriteValues,
} from "@/lib/defi-form";

// ============================================================================
// Module « Défi » — défis PvM par guilde.
//   · lecture membre : `getUserDefisData` / `getGuildDefisForPicker`
//   · progression « je l'ai fait » : `toggleDefiCompleted`
//   · éditeur staff (admin ou `challenges:manage`) : create/update/delete
// La liste ne lit QUE les défis de la guilde (jamais les anciens défis globaux
// God restés en filet avec `guildId = null`).
// ============================================================================

export type SerializedGuildDefi = {
    id: string;
    guildId: string | null;
    name: string;
    slug: string;
    description: string | null;
    iconUrl: string | null;
    imageUrl: string | null;
    criteria: unknown;
    zone: string | null;
    level: number | null;
    dofensiveUrl: string | null;
    dpnlUrl: string | null;
    dofuspourlesnoobsUrl: string | null;
    bossNames: unknown;
    isPermanent: boolean;
    /** Défi officiel (copie d'un ancien défi global) vs défi custom créé par le staff. */
    isOfficial: boolean;
    startDate: string | null;
    endDate: string | null;
    createdAt: string | null;
    updatedAt: string | null;
};

function serializeDefi(defi: any): SerializedGuildDefi {
    return {
        id: defi.id,
        guildId: defi.guildId ?? null,
        name: defi.name,
        slug: defi.slug,
        description: defi.description ?? null,
        iconUrl: defi.iconUrl ?? null,
        imageUrl: defi.imageUrl ?? null,
        criteria: defi.criteria ?? null,
        zone: defi.zone ?? null,
        level: defi.level ?? null,
        dofensiveUrl: defi.dofensiveUrl ?? null,
        dpnlUrl: defi.dpnlUrl ?? null,
        dofuspourlesnoobsUrl: defi.dofuspourlesnoobsUrl ?? null,
        bossNames: defi.bossNames ?? [],
        isPermanent: defi.isPermanent ?? true,
        isOfficial: defi.isOfficial ?? false,
        startDate: defi.startDate ? new Date(defi.startDate).toISOString() : null,
        endDate: defi.endDate ? new Date(defi.endDate).toISOString() : null,
        createdAt: defi.createdAt ? new Date(defi.createdAt).toISOString() : null,
        updatedAt: defi.updatedAt ? new Date(defi.updatedAt).toISOString() : null,
    } as SerializedGuildDefi;
}

async function resolveInternalGuildId(guildId: string): Promise<string | null> {
    if (!guildId) return null;
    const guild = await db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true },
    });
    return guild?.id ?? null;
}

async function requireGuildDefiManager(guildId: string) {
    const user = await getUserContext(guildId);
    if (!user.isAuthenticated || !user.profileId) {
        return { ok: false as const, error: "Non authentifié" };
    }
    // `canManageChallenges` porte déjà `challenges:manage` OU admin ET le module `defis`.
    if (!user.canManageChallenges) {
        return { ok: false as const, error: "Accès refusé" };
    }
    const internalGuildId = await resolveInternalGuildId(guildId);
    if (!internalGuildId) return { ok: false as const, error: "Guilde introuvable" };
    return { ok: true as const, user, internalGuildId };
}

async function logDefiAudit(
    guildId: string,
    guard: { user: { id?: string; name?: string } },
    action: "DEFI_CREATED" | "DEFI_UPDATED" | "DEFI_DELETED",
    targetId: string,
    payload: Record<string, unknown>,
) {
    try {
        await createAuditLog({
            guildId,
            actorUserId: guard.user.id ?? "",
            actorName: guard.user.name || "Membre",
            action,
            targetType: "DEFI",
            targetId,
            ...(action === "DEFI_DELETED" ? { oldValue: payload } : { newValue: payload }),
        });
    } catch (error) {
        // L'audit ne doit jamais casser l'écriture métier déjà validée.
        logger.error(`[defi-audit] ${action} error:`, error);
    }
}

/** Liste des défis + état de progression du membre courant (coche / qui a fait). */
export async function getUserDefisData(guildId: string): Promise<ActionResponse<{
    defis: SerializedGuildDefi[];
    completedDefiIds: string[];
    members: { id: string; pseudo: string; image: string | null; dofusClass: string | null }[];
    progress: { defiId: string; profileId: string; pseudo: string; image: string | null; dofusClass: string | null; completedAt: string | null }[];
    /** Badges DEFI_COUNT déjà débloqués par les membres (affichés dans le palmarès). */
    defiBadges: { profileId: string; name: string; imageUrl: string }[];
}>> {
    const user = await getUserContext(guildId);
    if (!user.canViewDefis) return { success: false, error: "Accès refusé" };

    try {
        const internalGuildId = await resolveInternalGuildId(guildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };

        const [guildProfiles, defis] = await Promise.all([
            db.userProfile.findMany({
                where: { guildId: internalGuildId, status: "ACTIVE" },
                select: {
                    id: true,
                    pseudoDofus: true,
                    classe: true,
                    discordNickname: true,
                    user: { select: { name: true, image: true } },
                },
            }),
            db.defi.findMany({
                where: { guildId: internalGuildId },
                orderBy: [
                    { isOfficial: "desc" },
                    { isPermanent: "desc" },
                    { startDate: "desc" },
                    { name: "asc" },
                ],
            }),
        ]);

        const profileIds = guildProfiles.map((p) => p.id);
        const defiIds = defis.map((d) => d.id);

        const [progress, badgeRows] = await Promise.all([
            profileIds.length > 0 && defiIds.length > 0
                ? db.userDefiProgress.findMany({
                      where: { profileId: { in: profileIds }, defiId: { in: defiIds } },
                      select: { defiId: true, profileId: true, completedAt: true },
                  })
                : Promise.resolve([]),
            profileIds.length > 0
                ? db.userBadge.findMany({
                      where: {
                          profileId: { in: profileIds },
                          badge: { triggerType: "DEFI_COUNT" },
                      },
                      select: {
                          profileId: true,
                          badge: { select: { name: true, imageUrl: true } },
                      },
                      take: 2000,
                  })
                : Promise.resolve([]),
        ]);

        const profileMap = new Map(guildProfiles.map((p) => [p.id, p]));

        const completedDefiIds = progress
            .filter((p) => p.profileId === user.profileId)
            .map((p) => p.defiId);

        return {
            success: true,
            data: {
                defis: defis.map(serializeDefi),
                completedDefiIds,
                members: guildProfiles.map((p) => ({
                    id: p.id,
                    pseudo: p.pseudoDofus || p.discordNickname || p.user?.name || "Membre",
                    image: p.user?.image || null,
                    dofusClass: p.classe || null,
                })),
                progress: progress.map((p) => {
                    const prof = profileMap.get(p.profileId);
                    return {
                        defiId: p.defiId,
                        profileId: p.profileId,
                        pseudo: prof?.pseudoDofus || prof?.discordNickname || prof?.user?.name || "Membre",
                        image: prof?.user?.image || null,
                        dofusClass: prof?.classe || null,
                        completedAt: p.completedAt?.toISOString?.() ?? null,
                    };
                }),
                defiBadges: badgeRows.map((row) => ({
                    profileId: row.profileId,
                    name: row.badge.name,
                    imageUrl: row.badge.imageUrl,
                })),
            },
        };
    } catch (error) {
        logger.error("[getUserDefisData] Error:", error);
        return { success: false, error: "Erreur lors du chargement des défis" };
    }
}

/** Défis de la guilde pour le sélecteur du mode Défi (DJ / quête). */
export async function getGuildDefisForPicker(guildId: string): Promise<ActionResponse<SerializedGuildDefi[]>> {
    const user = await getUserContext(guildId);
    if (!user.canViewDefis && !user.canViewFinder) return { success: false, error: "Accès refusé" };
    try {
        const internalGuildId = await resolveInternalGuildId(guildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };
        const defis = await db.defi.findMany({
            where: { guildId: internalGuildId },
            orderBy: [
                { isOfficial: "desc" },
                { isPermanent: "desc" },
                { startDate: "desc" },
                { name: "asc" },
            ],
            select: {
                id: true,
                guildId: true,
                name: true,
                slug: true,
                description: true,
                zone: true,
                level: true,
                imageUrl: true,
                iconUrl: true,
                criteria: true,
                isPermanent: true,
                startDate: true,
                endDate: true,
            },
        });
        return { success: true, data: defis.map(serializeDefi) };
    } catch (error) {
        logger.error("[getGuildDefisForPicker] Error:", error);
        return { success: false, error: "Erreur lors du chargement des défis" };
    }
}

/** Toggle « je l'ai fait » sur un défi (par membre). Fail-closed : canEditOwnSucces + guilde. */
export async function toggleDefiCompleted(
    guildId: string,
    defiId: string
): Promise<ActionResponse<{ completed: boolean }>> {
    const user = await getUserContext(guildId);
    if (!user.canViewDefis) return { success: false, error: "Accès refusé" };
    if (!user.profileId) return { success: false, error: "Profil introuvable" };

    const limiter = await rateLimit(`defi-toggle:${guildId}:${user.profileId}`, 30, 60_000);
    if (!limiter.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const internalGuildId = await resolveInternalGuildId(guildId);
        if (!internalGuildId) return { success: false, error: "Guilde introuvable" };
        const defi = await db.defi.findFirst({
            where: { id: defiId, guildId: internalGuildId },
            select: { id: true },
        });
        if (!defi) return { success: false, error: "Défi introuvable" };

        const existing = await db.userDefiProgress.findUnique({
            where: { profileId_defiId: { profileId: user.profileId, defiId } },
        });

        if (existing) {
            await db.userDefiProgress.delete({ where: { id: existing.id } });
            return { success: true, data: { completed: false } };
        }

        await db.userDefiProgress.create({
            data: { profileId: user.profileId, defiId, source: "MANUAL" },
        });

        evaluateBadgeTriggersForProfile(user.profileId, "DEFI").catch((err) => {
            logger.error("[BadgeTrigger] Error evaluating defi trigger:", err);
        });

        return { success: true, data: { completed: true } };
    } catch (error) {
        logger.error("[toggleDefiCompleted] Error:", error);
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/**
 * Recherche de monstres pour l'éditeur de défi (et l'éditeur Rush).
 * Catalogue local d'abord, complété par `MonsterStat`.
 * Garde d'authentification : action appelée depuis le dashboard et depuis God.
 */
export async function searchMonstersForDefi(query: string): Promise<ActionResponse<any[]>> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };
    const LIMIT = 40;
    try {
        const q = (query || "").trim();
        const items: Array<{ value: string; label: string; subLabel?: string; imageUrl?: string | null }> = [];
        const seen = new Set<string>();
        const push = (name: string, subLabel?: string, imageUrl?: string | null) => {
            const clean = (name || "").trim();
            const key = clean.toLowerCase();
            if (!clean || seen.has(key)) return;
            seen.add(key);
            items.push({ value: clean, label: clean, subLabel, imageUrl: imageUrl ?? null });
        };

        const { searchLocalMonsters } = await import("@/lib/dungeon-monsters-siphon");
        for (const monster of searchLocalMonsters(q, LIMIT)) {
            const prefix = monster.subLabel ? `${monster.subLabel} · ` : "";
            push(monster.name, monster.level ? `${prefix}Niv. ${monster.level}` : monster.subLabel, monster.imageUrl);
        }

        if (items.length < LIMIT) {
            const where: any = q ? { monsterName: { contains: q, mode: "insensitive" } } : {};
            const found = await db.monsterStat.findMany({
                where,
                select: { monsterName: true, dungeonName: true },
                orderBy: { monsterName: "asc" },
                take: LIMIT,
            });
            for (const m of found) push(m.monsterName, m.dungeonName || undefined);
        }

        return { success: true, data: items.slice(0, LIMIT) };
    } catch (error) {
        logger.error("[searchMonstersForDefi] Error:", error);
        return { success: false, error: "Erreur recherche monstres" };
    }
}

/** Recherche locale d'objets / panoplies pour les recommandations de stuff. */
export async function searchDefiItemsAction(
    guildId: string,
    query: string
): Promise<ActionResponse<{
    items: { id: number; name: string; level: number; iconUrl: string | null; category: string }[];
    sets: { id: number; name: string; itemCount: number }[];
}>> {
    const user = await getUserContext(guildId);
    if (!user.canViewDefis && !user.canManageChallenges) return { success: false, error: "Accès refusé" };
    try {
        const q = (query || "").trim();
        if (q.length < 2) return { success: true, data: { items: [], sets: [] } };
        const [items, sets] = await Promise.all([
            db.gameItem.findMany({
                where: { name: { contains: q, mode: "insensitive" } },
                orderBy: { level: "desc" },
                take: 12,
                select: { ankamaId: true, name: true, level: true, iconUrl: true, category: true },
            }),
            db.gameItemSet.findMany({
                where: { name: { contains: q, mode: "insensitive" } },
                orderBy: { name: "asc" },
                take: 8,
                select: { id: true, name: true, itemCount: true },
            }),
        ]);
        return {
            success: true,
            data: {
                items: items.map((item) => ({
                    id: item.ankamaId,
                    name: item.name,
                    level: item.level,
                    iconUrl: item.iconUrl,
                    category: item.category,
                })),
                sets,
            },
        };
    } catch (error) {
        logger.error("[searchDefiItemsAction] Error:", error);
        return { success: false, error: "Erreur recherche objets" };
    }
}

// ---------------------------------------------------------------------------
// Éditeur staff (admin ou `challenges:manage`)
// ---------------------------------------------------------------------------

async function resolveUniqueSlug(name: string, excludeId?: string): Promise<string> {
    const base = (slugifyName(name).slice(0, 120) || "defi").replace(/-+$/g, "") || "defi";
    let candidate = base;
    let index = 1;
    while (
        await db.defi.findFirst({
            where: { slug: candidate, ...(excludeId ? { id: { not: excludeId } } : {}) },
            select: { id: true },
        })
    ) {
        candidate = `${base}-${index++}`;
        if (candidate.length > 150) candidate = `${base.slice(0, 140)}-${index++}`;
    }
    return candidate;
}

function criteriaFromParsed(parsed: DefiWriteValues): DefiCriteria {
    return defiCriteriaSchema.parse(parsed.criteria ?? {});
}

/**
 * Ne conserve un `dungeonId` de boss que s'il désigne un donjon réel (lien Encyclopédie) ;
 * sinon `null` — le nom libre reste intact, jamais de pointeur inventé.
 */
async function sanitizeBossRefs(bosses: DefiWriteValues["bosses"]): Promise<DefiWriteValues["bosses"]> {
    const requested = [...new Set(
        bosses.map((boss) => boss.dungeonId).filter((id): id is string => Boolean(id)),
    )];
    if (requested.length === 0) return bosses;
    let validIds = new Set<string>();
    try {
        const rows = await db.dungeon.findMany({
            where: { id: { in: requested } },
            select: { id: true },
        });
        validIds = new Set(rows.map((row) => row.id));
    } catch {
        validIds = new Set();
    }
    return bosses.map((boss) => ({
        ...boss,
        dungeonId: boss.dungeonId && validIds.has(boss.dungeonId) ? boss.dungeonId : null,
    }));
}

/** Crée un défi PvM dans la guilde. */
export async function createGuildDefi(
    guildId: string,
    input: DefiWriteInput,
): Promise<ActionResponse<{ id: string }>> {
    const guard = await requireGuildDefiManager(guildId);
    if (!guard.ok) return { success: false, error: guard.error };

    const limit = await rateLimit(`defi-manage:${guildId}:${guard.user.id ?? "anon"}`, 30, 60_000);
    if (!limit.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const parsed = defiWriteSchema.parse(input);
        const window = normalizeDefiWindow(parsed);
        if (window.error) return { success: false, error: window.error };
        const slug = await resolveUniqueSlug(parsed.name);
        const bosses = await sanitizeBossRefs(parsed.bosses);
        const defi = await db.defi.create({
            data: {
                guildId: guard.internalGuildId,
                name: parsed.name,
                slug,
                description: parsed.description || null,
                iconUrl: parsed.iconUrl || null,
                criteria: criteriaFromParsed(parsed) as any,
                zone: parsed.zone || null,
                level: parsed.level ?? null,
                imageUrl: parsed.imageUrl || null,
                dofensiveUrl: parsed.dofensiveUrl || null,
                dpnlUrl: parsed.dpnlUrl || null,
                dofuspourlesnoobsUrl: parsed.dofuspourlesnoobsUrl || null,
                bossNames: bosses.length > 0 ? bosses : [],
                isPermanent: parsed.isPermanent ?? true,
                isOfficial: false,
                startDate: window.startDate,
                endDate: window.endDate,
            },
            select: { id: true },
        });
        await logDefiAudit(guildId, guard, "DEFI_CREATED", defi.id, { name: parsed.name });
        revalidatePath(`/dashboard/${guildId}/defis`);
        revalidatePath(`/dashboard/${guildId}/succes`);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        return { success: true, data: defi };
    } catch (error: any) {
        logger.error("[createGuildDefi] Error:", error);
        if (error instanceof z.ZodError) {
            return { success: false, error: error.issues[0]?.message || "Critères invalides" };
        }
        if (error?.code === "P2002") return { success: false, error: "Ce défi existe déjà" };
        return { success: false, error: "Erreur lors de la création" };
    }
}

/** Met à jour un défi de la guilde (isolation stricte par guildId, garde dans le WHERE). */
export async function updateGuildDefi(
    guildId: string,
    defiId: string,
    input: DefiWriteInput,
): Promise<ActionResponse<{ id: string }>> {
    const guard = await requireGuildDefiManager(guildId);
    if (!guard.ok) return { success: false, error: guard.error };

    const limit = await rateLimit(`defi-manage:${guildId}:${guard.user.id ?? "anon"}`, 30, 60_000);
    if (!limit.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const existing = await db.defi.findFirst({
            where: { id: defiId, guildId: guard.internalGuildId },
            select: { id: true, name: true, slug: true },
        });
        if (!existing) return { success: false, error: "Défi introuvable" };

        const parsed = defiWriteSchema.parse(input);
        const window = normalizeDefiWindow(parsed);
        if (window.error) return { success: false, error: window.error };
        const slug = parsed.name === existing.name ? existing.slug : await resolveUniqueSlug(parsed.name, defiId);
        const bosses = await sanitizeBossRefs(parsed.bosses);

        const updated = await db.defi.updateMany({
            where: { id: defiId, guildId: guard.internalGuildId },
            data: {
                name: parsed.name,
                slug,
                description: parsed.description || null,
                iconUrl: parsed.iconUrl || null,
                criteria: criteriaFromParsed(parsed) as any,
                zone: parsed.zone || null,
                level: parsed.level ?? null,
                imageUrl: parsed.imageUrl || null,
                dofensiveUrl: parsed.dofensiveUrl || null,
                dpnlUrl: parsed.dpnlUrl || null,
                dofuspourlesnoobsUrl: parsed.dofuspourlesnoobsUrl || null,
                bossNames: bosses.length > 0 ? bosses : [],
                isPermanent: parsed.isPermanent ?? true,
                startDate: window.startDate,
                endDate: window.endDate,
            },
        });
        if (updated.count === 0) return { success: false, error: "Défi introuvable" };
        await logDefiAudit(guildId, guard, "DEFI_UPDATED", defiId, { name: parsed.name, oldName: existing.name });
        revalidatePath(`/dashboard/${guildId}/defis`);
        revalidatePath(`/dashboard/${guildId}/succes`);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        return { success: true, data: { id: defiId } };
    } catch (error: any) {
        logger.error("[updateGuildDefi] Error:", error);
        if (error instanceof z.ZodError) {
            return { success: false, error: error.issues[0]?.message || "Critères invalides" };
        }
        if (error?.code === "P2002") return { success: false, error: "Ce défi existe déjà" };
        return { success: false, error: "Erreur lors de la mise à jour" };
    }
}

/** Supprime un défi de la guilde (refusé s'il est référencé par un post DJ). */
export async function deleteGuildDefi(guildId: string, defiId: string): Promise<ActionResponse> {
    const guard = await requireGuildDefiManager(guildId);
    if (!guard.ok) return { success: false, error: guard.error };

    const limit = await rateLimit(`defi-manage:${guildId}:${guard.user.id ?? "anon"}`, 30, 60_000);
    if (!limit.success) return { success: false, error: "Trop de requêtes — réessaie dans une minute." };

    try {
        const existing = await db.defi.findFirst({
            where: { id: defiId, guildId: guard.internalGuildId },
            select: { id: true, name: true },
        });
        if (!existing) return { success: false, error: "Défi introuvable" };
        const linkedPosts = await db.djSearchPost.count({
            where: { defiId, guildId: guard.internalGuildId },
        });
        if (linkedPosts > 0) {
            return { success: false, error: "Des posts Donjons & Quêtes référencent ce défi : ferme-les ou conserve le défi." };
        }
        const deleted = await db.defi.deleteMany({
            where: { id: defiId, guildId: guard.internalGuildId },
        });
        if (deleted.count === 0) return { success: false, error: "Défi introuvable" };
        await logDefiAudit(guildId, guard, "DEFI_DELETED", defiId, { name: existing.name });
        revalidatePath(`/dashboard/${guildId}/defis`);
        revalidatePath(`/dashboard/${guildId}/succes`);
        revalidatePath(`/dashboard/${guildId}/donjons-et-quetes`);
        return { success: true };
    } catch (error) {
        logger.error("[deleteGuildDefi] Error:", error);
        return { success: false, error: "Erreur lors de la suppression" };
    }
}
