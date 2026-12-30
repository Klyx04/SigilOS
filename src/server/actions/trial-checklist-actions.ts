"use server";

import { z } from "zod";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { setMemberTrialState } from "@/server/actions/member-lifecycle-actions";
import {
    buildTrialSnapshot,
    isTrialCriterionKind,
    summarizeTrialProgress,
    type TrialChecklistProgress,
    type TrialCriterionKind,
} from "@/lib/trial-checklist";

export type TrialTemplateItemView = {
    id?: string;
    order: number;
    kind: TrialCriterionKind;
    label: string;
    description: string | null;
    required: boolean;
    targetId: string | null;
    targetName: string | null;
    targetImageUrl: string | null;
    targetMeta: unknown | null;
};

export type TrialTemplateView = {
    id: string;
    name: string;
    description: string | null;
    durationDays: number | null;
    isDefault: boolean;
    autoValidate: boolean;
    items: TrialTemplateItemView[];
};

export type TrialTemplateChoice = {
    id: string;
    name: string;
    durationDays: number | null;
    isDefault: boolean;
    itemCount: number;
};

export type TrialCatalogDungeon = {
    id: string;
    name: string;
    level: number;
    bossName: string;
    imageUrl: string | null;
};

export type TrialCatalogTitan = {
    id: string;
    name: string;
    level: number;
    imageUrl: string | null;
};

export type MemberTrialChecklistView = {
    id: string;
    templateId: string | null;
    templateName: string | null;
    autoValidate: boolean;
    assignedAt: string;
    completedAt: string | null;
    validatedAt: string | null;
    progress: TrialChecklistProgress;
    items: {
        id: string;
        order: number;
        kind: TrialCriterionKind;
        label: string;
        description: string | null;
        required: boolean;
        targetId: string | null;
        targetName: string | null;
        targetImageUrl: string | null;
        checked: boolean;
        checkedAt: string | null;
        checkedByName: string | null;
        note: string | null;
    }[];
};

const subjectSchema = z
    .object({
        profileId: z.string().trim().min(1).max(64).nullable().optional(),
        discordId: z.string().trim().regex(/^\d{5,25}$/).nullable().optional(),
    })
    .refine((value) => Boolean(value.profileId || value.discordId), {
        message: "Membre cible manquant",
    });

const templateItemSchema = z.object({
    kind: z.enum([
        "DUNGEON",
        "BOSS",
        "SUCCESS",
        "QUEST",
        "PROFILE",
        "AVAILABILITY",
        "EVENT",
        "VOICE",
        "LEVEL",
        "CUSTOM",
        "RULES",
    ]),
    label: z.string().trim().min(2).max(160),
    description: z.string().trim().max(600).nullable().optional(),
    required: z.boolean().default(true),
    targetId: z.string().trim().max(80).nullable().optional(),
    targetName: z.string().trim().max(160).nullable().optional(),
    targetImageUrl: z
        .string()
        .trim()
        .max(500)
        .refine((value) => value.startsWith("/") || /^https?:\/\//i.test(value), "URL d'image invalide")
        .nullable()
        .optional(),
    targetMeta: z
        .unknown()
        .optional()
        .refine((value) => {
            if (value === undefined || value === null) return true;
            try {
                return JSON.stringify(value).length <= 2000;
            } catch {
                return false;
            }
        }, "Métadonnées trop volumineuses"),
});

const templateSchema = z.object({
    id: z.string().trim().max(64).optional(),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).nullable().optional(),
    durationDays: z.number().int().min(1).max(180).nullable().optional(),
    isDefault: z.boolean().default(false),
    autoValidate: z.boolean().default(false),
    items: z.array(templateItemSchema).min(1).max(40),
});

async function requireStaff(guildId: string) {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return null;
    if (!ctx.isAdmin && !ctx.canManageMembers) return null;
    return ctx;
}

async function resolveGuild(guildId: string) {
    return db.guildConfig.findUnique({
        where: { discordGuildId: guildId },
        select: { id: true, discordGuildId: true },
    });
}

function mapChecklist(checklist: {
    id: string;
    templateId: string | null;
    templateName: string | null;
    autoValidate: boolean;
    assignedAt: Date;
    completedAt: Date | null;
    validatedAt: Date | null;
    items: {
        id: string;
        order: number;
        kind: string;
        label: string;
        description: string | null;
        required: boolean;
        targetId: string | null;
        targetName: string | null;
        targetImageUrl: string | null;
        checked: boolean;
        checkedAt: Date | null;
        checkedByName: string | null;
        note: string | null;
    }[];
}, includeNotes: boolean): MemberTrialChecklistView {
    const items = checklist.items.map((item) => ({
        id: item.id,
        order: item.order,
        kind: (isTrialCriterionKind(item.kind) ? item.kind : "CUSTOM") as TrialCriterionKind,
        label: item.label,
        description: item.description,
        required: item.required,
        targetId: item.targetId,
        targetName: item.targetName,
        targetImageUrl: item.targetImageUrl,
        checked: item.checked,
        checkedAt: item.checkedAt ? item.checkedAt.toISOString() : null,
        checkedByName: includeNotes ? item.checkedByName : null,
        note: includeNotes ? item.note : null,
    }));
    return {
        id: checklist.id,
        templateId: checklist.templateId,
        templateName: checklist.templateName,
        autoValidate: checklist.autoValidate,
        assignedAt: checklist.assignedAt.toISOString(),
        completedAt: checklist.completedAt ? checklist.completedAt.toISOString() : null,
        validatedAt: checklist.validatedAt ? checklist.validatedAt.toISOString() : null,
        progress: summarizeTrialProgress(items),
        items,
    };
}

/** Modèles de critères de la guilde + catalogue donjons/titans (staff uniquement). */
export async function getTrialTemplates(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: {
        templates: TrialTemplateView[];
        catalog: { dungeons: TrialCatalogDungeon[]; titans: TrialCatalogTitan[] };
    };
}> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };

    try {
        const [templates, dungeons, titans] = await Promise.all([
            db.trialChecklistTemplate.findMany({
                where: { guildId: guild.id },
                include: { items: { orderBy: { order: "asc" } } },
                orderBy: [{ isDefault: "desc" }, { name: "asc" }],
                take: 20,
            }),
            db.dungeon.findMany({
                orderBy: { name: "asc" },
                take: 260,
                select: { id: true, name: true, level: true, bossName: true, imageUrl: true },
            }),
            db.titan.findMany({
                orderBy: { name: "asc" },
                take: 100,
                select: { id: true, name: true, level: true, imageUrl: true },
            }),
        ]);

        return {
            success: true,
            data: {
                templates: templates.map((template) => ({
                    id: template.id,
                    name: template.name,
                    description: template.description,
                    durationDays: template.durationDays ?? null,
                    isDefault: template.isDefault,
                    autoValidate: template.autoValidate,
                    items: template.items.map((item) => ({
                        id: item.id,
                        order: item.order,
                        kind: (isTrialCriterionKind(item.kind) ? item.kind : "CUSTOM") as TrialCriterionKind,
                        label: item.label,
                        description: item.description,
                        required: item.required,
                        targetId: item.targetId,
                        targetName: item.targetName,
                        targetImageUrl: item.targetImageUrl,
                        targetMeta: item.targetMeta ?? null,
                    })),
                })),
                catalog: { dungeons, titans },
            },
        };
    } catch (error) {
        logger.error("[getTrialTemplates]", error);
        return { success: false, error: "Modèles d'essai indisponibles" };
    }
}

/** Crée ou met à jour un modèle (les essais en cours gardent leur copie). */
export async function saveTrialTemplate(
    guildId: string,
    input: unknown,
): Promise<{ success: boolean; error?: string; id?: string }> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const parsed = templateSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Modèle invalide" };
    const limit = await rateLimit(`trial-template:${guildId}:${ctx.id ?? "anon"}`, 20, 60_000);
    if (!limit.success) return { success: false, error: "Trop de modifications — réessaie dans une minute." };

    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };

    try {
        let existingId: string | null = null;
        if (parsed.data.id) {
            const existing = await db.trialChecklistTemplate.findFirst({
                where: { id: parsed.data.id, guildId: guild.id },
                select: { id: true },
            });
            if (!existing) return { success: false, error: "Modèle introuvable" };
            existingId = existing.id;
        }

        const snapshot = buildTrialSnapshot(
            parsed.data.items.map((item) => ({
                kind: item.kind,
                label: item.label,
                description: item.description ?? null,
                required: item.required,
                targetId: item.targetId ?? null,
                targetName: item.targetName ?? null,
                targetImageUrl: item.targetImageUrl ?? null,
                targetMeta: item.targetMeta ?? null,
            })),
        );
        const savedId = await db.$transaction(async (tx) => {
            if (parsed.data.isDefault) {
                await tx.trialChecklistTemplate.updateMany({
                    where: { guildId: guild.id, ...(existingId ? { NOT: { id: existingId } } : {}) },
                    data: { isDefault: false },
                });
            }
            const record = existingId
                ? await tx.trialChecklistTemplate.update({
                      where: { id: existingId },
                      data: {
                          name: parsed.data.name,
                          description: parsed.data.description?.trim() || null,
                          durationDays: parsed.data.durationDays ?? null,
                          isDefault: parsed.data.isDefault,
                          autoValidate: parsed.data.autoValidate,
                      },
                      select: { id: true },
                  })
                : await tx.trialChecklistTemplate.create({
                      data: {
                          guildId: guild.id,
                          name: parsed.data.name,
                          description: parsed.data.description?.trim() || null,
                          durationDays: parsed.data.durationDays ?? null,
                          isDefault: parsed.data.isDefault,
                          autoValidate: parsed.data.autoValidate,
                          createdById: ctx.id ?? null,
                      },
                      select: { id: true },
                  });
            await tx.trialChecklistTemplateItem.deleteMany({ where: { templateId: record.id } });
            await tx.trialChecklistTemplateItem.createMany({
                data: snapshot.map((item) => ({
                    templateId: record.id,
                    order: item.order,
                    kind: item.kind,
                    label: item.label,
                    description: item.description,
                    required: item.required,
                    targetId: item.targetId,
                    targetName: item.targetName,
                    targetImageUrl: item.targetImageUrl,
                    targetMeta: item.targetMeta as never,
                })),
            });
            return record.id;
        });

        return { success: true, id: savedId };
    } catch (error) {
        logger.error("[saveTrialTemplate]", error);
        return { success: false, error: "Enregistrement impossible" };
    }
}

export async function deleteTrialTemplate(
    guildId: string,
    templateId: string,
): Promise<{ success: boolean; error?: string }> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const parsed = z.string().trim().min(1).max(64).safeParse(templateId);
    if (!parsed.success) return { success: false, error: "Modèle invalide" };
    const limit = await rateLimit(`trial-template-delete:${guildId}:${ctx.id ?? "anon"}`, 10, 60_000);
    if (!limit.success) return { success: false, error: "Trop d'actions — réessaie dans une minute." };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };
    try {
        const existing = await db.trialChecklistTemplate.findFirst({
            where: { id: parsed.data, guildId: guild.id },
            select: { id: true },
        });
        if (!existing) return { success: false, error: "Modèle introuvable" };
        await db.trialChecklistTemplate.delete({ where: { id: existing.id } });
        return { success: true };
    } catch (error) {
        logger.error("[deleteTrialTemplate]", error);
        return { success: false, error: "Suppression impossible" };
    }
}

/** Affecte une copie du modèle (ou du modèle par défaut) à un membre. */
export async function assignTrialChecklist(
    guildId: string,
    rawSubject: unknown,
    templateId?: string | null,
): Promise<{ success: boolean; error?: string; checklistId?: string; alreadyAssigned?: boolean }> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const subject = subjectSchema.safeParse(rawSubject);
    if (!subject.success) return { success: false, error: subject.error.issues[0]?.message || "Membre invalide" };
    const limit = await rateLimit(`trial-assign:${guildId}:${ctx.id ?? "anon"}`, 30, 60_000);
    if (!limit.success) return { success: false, error: "Trop d'actions — réessaie dans une minute." };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };

    try {
        const profileId = subject.data.profileId ?? null;
        const discordId = subject.data.discordId ?? null;
        if (profileId) {
            const profile = await db.userProfile.findFirst({
                where: { id: profileId, guildId: guild.id },
                select: { id: true },
            });
            if (!profile) return { success: false, error: "Profil introuvable dans cette guilde" };
        }

        const existing = await db.memberTrialChecklist.findFirst({
            where: {
                guildId: guild.id,
                ...(profileId ? { profileId } : { discordId }),
            },
            select: { id: true },
        });
        if (existing) return { success: true, checklistId: existing.id, alreadyAssigned: true };

        const template = templateId
            ? await db.trialChecklistTemplate.findFirst({
                  where: { id: templateId, guildId: guild.id },
                  include: { items: { orderBy: { order: "asc" } } },
              })
            : await db.trialChecklistTemplate.findFirst({
                  where: { guildId: guild.id, isDefault: true },
                  include: { items: { orderBy: { order: "asc" } } },
              });
        if (!template) return { success: false, error: "Aucun modèle d'essai configuré" };
        if (template.items.length === 0) return { success: false, error: "Le modèle d'essai est vide" };

        const snapshot = buildTrialSnapshot(
            template.items.map((item) => ({
                kind: (isTrialCriterionKind(item.kind) ? item.kind : "CUSTOM") as TrialCriterionKind,
                label: item.label,
                description: item.description,
                required: item.required,
                targetId: item.targetId,
                targetName: item.targetName,
                targetImageUrl: item.targetImageUrl,
                targetMeta: item.targetMeta ?? null,
            })),
        );

        const created = await db.memberTrialChecklist.create({
            data: {
                guildId: guild.id,
                profileId,
                discordId,
                templateId: template.id,
                templateName: template.name,
                autoValidate: template.autoValidate,
                assignedById: ctx.id ?? null,
                items: {
                    create: snapshot.map((item) => ({
                        order: item.order,
                        kind: item.kind,
                        label: item.label,
                        description: item.description,
                        required: item.required,
                        targetId: item.targetId,
                        targetName: item.targetName,
                        targetImageUrl: item.targetImageUrl,
                        targetMeta: item.targetMeta as never,
                    })),
                },
            },
            select: { id: true },
        });

        if (template.durationDays && template.durationDays >= 1) {
            const targetEndsAt = new Date(Date.now() + template.durationDays * 86_400_000);
            if (profileId) {
                await db.userProfile.updateMany({
                    where: { id: profileId, guildId: guild.id, trialEndsAt: null },
                    data: { trialEndsAt: targetEndsAt },
                });
            } else if (discordId) {
                await db.memberRegistryEntry.updateMany({
                    where: { guildId: guild.id, discordId, trialEndsAt: null },
                    data: { trialEndsAt: targetEndsAt },
                });
            }
        }

        return { success: true, checklistId: created.id, alreadyAssigned: false };
    } catch (error) {
        logger.error("[assignTrialChecklist]", error);
        return { success: false, error: "Affectation impossible" };
    }
}

/** Liste légère des modèles disponibles pour l'affectation dans la fiche membre (staff). */
export async function listTrialTemplateChoices(guildId: string): Promise<{
    success: boolean;
    error?: string;
    data?: TrialTemplateChoice[];
}> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };
    try {
        const templates = await db.trialChecklistTemplate.findMany({
            where: { guildId: guild.id },
            orderBy: [{ isDefault: "desc" }, { name: "asc" }],
            take: 20,
            select: {
                id: true,
                name: true,
                durationDays: true,
                isDefault: true,
                _count: { select: { items: true } },
            },
        });
        return {
            success: true,
            data: templates.map((t) => ({
                id: t.id,
                name: t.name,
                durationDays: t.durationDays ?? null,
                isDefault: t.isDefault,
                itemCount: t._count.items,
            })),
        };
    } catch (error) {
        logger.error("[listTrialTemplateChoices]", error);
        return { success: false, error: "Modèles indisponibles" };
    }
}

export async function getMemberTrialChecklist(
    guildId: string,
    rawSubject: unknown,
): Promise<{ success: boolean; error?: string; data?: MemberTrialChecklistView | null }> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const subject = subjectSchema.safeParse(rawSubject);
    if (!subject.success) return { success: false, error: "Membre invalide" };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };
    try {
        const checklist = await db.memberTrialChecklist.findFirst({
            where: {
                guildId: guild.id,
                ...(subject.data.profileId ? { profileId: subject.data.profileId } : { discordId: subject.data.discordId }),
            },
            include: { items: { orderBy: { order: "asc" } } },
        });
        return { success: true, data: checklist ? mapChecklist(checklist, true) : null };
    } catch (error) {
        logger.error("[getMemberTrialChecklist]", error);
        return { success: false, error: "Checklist indisponible" };
    }
}

/** Lecture fiche membre (/members/[slug]) : notes staff masquées aux non-staff. */
export async function getTrialChecklistForProfile(
    guildId: string,
    rawProfileId: string,
): Promise<{ success: boolean; error?: string; data?: MemberTrialChecklistView | null }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) return { success: false, error: "Non autorisé" };
    if (!ctx.canViewRoster && !ctx.isAdmin && !ctx.canManageMembers) return { success: false, error: "Accès refusé" };
    const parsed = z.string().trim().min(1).max(64).safeParse(rawProfileId);
    if (!parsed.success) return { success: false, error: "Profil invalide" };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };
    try {
        const checklist = await db.memberTrialChecklist.findFirst({
            where: { guildId: guild.id, profileId: parsed.data },
            include: { items: { orderBy: { order: "asc" } } },
        });
        const isStaff = Boolean(ctx.isAdmin || ctx.canManageMembers);
        return { success: true, data: checklist ? mapChecklist(checklist, isStaff) : null };
    } catch (error) {
        logger.error("[getTrialChecklistForProfile]", error);
        return { success: false, error: "Checklist indisponible" };
    }
}

/** Lecture de sa propre checklist (profil membre), sans notes staff. */
export async function getMyTrialChecklist(
    guildId: string,
): Promise<{ success: boolean; error?: string; data?: MemberTrialChecklistView | null }> {
    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId) return { success: false, error: "Non autorisé" };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };
    try {
        const checklist = await db.memberTrialChecklist.findFirst({
            where: { guildId: guild.id, profileId: ctx.profileId },
            include: { items: { orderBy: { order: "asc" } } },
        });
        return { success: true, data: checklist ? mapChecklist(checklist, false) : null };
    } catch (error) {
        logger.error("[getMyTrialChecklist]", error);
        return { success: false, error: "Checklist indisponible" };
    }
}

const toggleSchema = z.object({
    itemId: z.string().trim().min(1).max(64),
    checked: z.boolean(),
    note: z.string().trim().max(500).nullable().optional(),
});

/** Coche/décoche un critère (staff) ; valide l'essai automatiquement si le modèle le permet. */
export async function toggleMemberTrialItem(
    guildId: string,
    rawInput: unknown,
): Promise<{
    success: boolean;
    error?: string;
    data?: {
        progress: TrialChecklistProgress;
        autoValidated: boolean;
        autoValidateBlocked: string | null;
    };
}> {
    const ctx = await requireStaff(guildId);
    if (!ctx) return { success: false, error: "Accès réservé au staff" };
    const parsed = toggleSchema.safeParse(rawInput);
    if (!parsed.success) return { success: false, error: parsed.error.issues[0]?.message || "Critère invalide" };
    const limit = await rateLimit(`trial-toggle:${guildId}:${ctx.id ?? "anon"}`, 120, 60_000);
    if (!limit.success) return { success: false, error: "Trop d'actions — réessaie dans une minute." };
    const guild = await resolveGuild(guildId);
    if (!guild) return { success: false, error: "Guilde introuvable" };

    try {
        const item = await db.memberTrialChecklistItem.findFirst({
            where: { id: parsed.data.itemId, checklist: { guildId: guild.id } },
            include: {
                checklist: {
                    select: {
                        id: true,
                        profileId: true,
                        discordId: true,
                        autoValidate: true,
                        validatedAt: true,
                        completedAt: true,
                    },
                },
            },
        });
        if (!item) return { success: false, error: "Critère introuvable" };

        const now = new Date();
        const stateChanged = item.checked !== parsed.data.checked;
        await db.memberTrialChecklistItem.update({
            where: { id: item.id },
            data: {
                // Une simple note ne réécrit jamais la preuve de coche (date/auteur de validation).
                ...(stateChanged
                    ? {
                          checked: parsed.data.checked,
                          checkedAt: parsed.data.checked ? now : null,
                          checkedById: parsed.data.checked ? (ctx.id ?? null) : null,
                          checkedByName: parsed.data.checked ? (ctx.name || "Staff") : null,
                      }
                    : {}),
                ...(parsed.data.note !== undefined ? { note: parsed.data.note?.trim() || null } : {}),
            },
        });

        const allItems = await db.memberTrialChecklistItem.findMany({
            where: { checklistId: item.checklistId },
            select: { required: true, checked: true },
        });
        const progress = summarizeTrialProgress(allItems);
        await db.memberTrialChecklist.update({
            where: { id: item.checklistId },
            data: { completedAt: progress.allRequiredChecked ? (item.checklist.completedAt ?? now) : null },
        });

        let autoValidated = false;
        let autoValidateBlocked: string | null = null;
        if (
            stateChanged &&
            parsed.data.checked &&
            progress.allRequiredChecked &&
            item.checklist.autoValidate &&
            !item.checklist.validatedAt
        ) {
            const subject = item.checklist.profileId
                ? { profileId: item.checklist.profileId }
                : item.checklist.discordId
                  ? { discordId: item.checklist.discordId }
                  : null;
            if (!subject) {
                autoValidateBlocked = "Membre introuvable pour la validation automatique";
            } else {
                // Garde d'état atomique : une seule coche concurrente peut déclencher la validation.
                const claimed = await db.memberTrialChecklist.updateMany({
                    where: { id: item.checklistId, validatedAt: null, autoValidate: true },
                    data: { validatedAt: now },
                });
                if (claimed.count === 0) {
                    autoValidateBlocked = "Essai déjà validé";
                } else {
                    const result = await setMemberTrialState(guildId, subject, {
                        validated: true,
                        rolesConfirmed: false,
                    });
                    if (result.success) {
                        autoValidated = true;
                    } else {
                        // Relâche la réservation pour permettre une nouvelle tentative après correction.
                        await db.memberTrialChecklist.updateMany({
                            where: { id: item.checklistId, validatedAt: now },
                            data: { validatedAt: null },
                        });
                        autoValidateBlocked = result.error || "Validation automatique impossible";
                    }
                }
            }
        }

        return { success: true, data: { progress, autoValidated, autoValidateBlocked } };
    } catch (error) {
        logger.error("[toggleMemberTrialItem]", error);
        return { success: false, error: "Mise à jour impossible" };
    }
}
