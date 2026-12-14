"use server";

import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { db } from "@/lib/prisma";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import { createGodAuditLog } from "@/server/actions/audit-actions";
import { DofusDexValidationError } from "@/lib/dofusdex";
import { runDofusDexSync, type DofusDexSyncResult } from "@/server/dofusdex-sync-service";

export type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

async function requireGodAccess(): Promise<string | null> {
    const session = await auth();
    if (!session?.user?.id) return null;
    const allowed = (await isSuperAdmin()) || (await canAccessBrick("game-data-quetes"));
    if (!allowed) return null;
    return session.user.id;
}

/** Dry-run DofusDex (lecture) : rapport + arbre par Dofus pour le God. */
export async function previewDofusDexImport(): Promise<ActionResponse<DofusDexSyncResult>> {
    const userId = await requireGodAccess();
    if (!userId) return { success: false, error: "Accès refusé" };
    const limited = await rateLimit(`dofusdex:preview:${userId}`, 30, 60_000);
    if (!limited.success) return { success: false, error: "Trop de demandes. Réessayez dans une minute." };

    try {
        const result = await runDofusDexSync({ apply: false });
        return { success: true, data: result };
    } catch (error) {
        const message = error instanceof DofusDexValidationError
            ? error.message
            : "Erreur lors de la prévisualisation DofusDex";
        logger.error("[previewDofusDexImport] error:", { error });
        return { success: false, error: message };
    }
}

/** Applique l'import DofusDex ISO (transaction, sans suppression, auditée). */
export async function applyDofusDexImport(): Promise<ActionResponse<DofusDexSyncResult>> {
    const userId = await requireGodAccess();
    if (!userId) return { success: false, error: "Accès refusé" };
    const limited = await rateLimit(`dofusdex:apply:${userId}`, 3, 60_000);
    if (!limited.success) return { success: false, error: "Trop de synchronisations. Réessayez dans une minute." };

    try {
        const result = await runDofusDexSync({ apply: true });
        await createGodAuditLog({
            action: "GOD_DOFUSDEX_SYNC",
            targetType: "DATA_SYNC",
            metadata: {
                op: "dofusdex-client-import",
                matchedDofus: result.report.matchedDofus,
                unmatched: result.report.unmatchedProgressions.length,
                chainsCreated: result.report.chains.created,
                chainsUpdated: result.report.chains.updated,
                entriesCreated: result.report.entries.created,
                entriesUpdated: result.report.entries.updated,
                entriesMoved: result.report.entries.moved,
                unresolvedDungeons: result.report.dungeons.unresolved,
                operations: result.report.operations,
            },
        });
        revalidatePath("/god/quetes-dofus");
        revalidatePath("/dashboard", "layout");
        return { success: true, data: result };
    } catch (error) {
        const message = error instanceof DofusDexValidationError
            ? error.message
            : "Erreur lors de l'import DofusDex";
        logger.error("[applyDofusDexImport] error:", { error });
        return { success: false, error: message };
    }
}

const AssignDungeonSchema = z.object({
    dungeonId: z.string().min(1).max(64),
    dofusdbId: z.number().int().positive().max(1_000_000),
}).strict();

/** Résolution manuelle d'un donjon : associe `Dungeon.dofusdbId` (id du client) à un donjon local. */
export async function assignDungeonDofusDbId(
    input: z.input<typeof AssignDungeonSchema>,
): Promise<ActionResponse<{ dungeonId: string; dofusdbId: number }>> {
    const userId = await requireGodAccess();
    if (!userId) return { success: false, error: "Accès refusé" };
    const parsed = AssignDungeonSchema.safeParse(input);
    if (!parsed.success) return { success: false, error: "Paramètres invalides" };
    const limited = await rateLimit(`dofusdex:dungeon:${userId}`, 20, 60_000);
    if (!limited.success) return { success: false, error: "Trop de demandes. Réessayez dans une minute." };

    try {
        const dungeon = await db.dungeon.findUnique({
            where: { id: parsed.data.dungeonId },
            select: { id: true, name: true, dofusdbId: true },
        });
        if (!dungeon) return { success: false, error: "Donjon introuvable" };
        if (dungeon.dofusdbId !== parsed.data.dofusdbId) {
            const conflict = await db.dungeon.findFirst({
                where: {
                    dofusdbId: parsed.data.dofusdbId,
                    id: { not: dungeon.id },
                },
                select: { id: true, name: true },
            });
            if (conflict) {
                return { success: false, error: `Id DofusDB déjà associé à « ${conflict.name} »` };
            }
        }
        await db.dungeon.update({
            where: { id: dungeon.id },
            data: { dofusdbId: parsed.data.dofusdbId },
        });
        await createGodAuditLog({
            action: "GOD_DOFUSDEX_SYNC",
            targetType: "DATA_SYNC",
            targetId: dungeon.id,
            oldValue: { dofusdbId: dungeon.dofusdbId },
            newValue: { dofusdbId: parsed.data.dofusdbId },
            metadata: { op: "dungeon-assign-dofusdb", dungeonName: dungeon.name },
        });
        revalidatePath("/god/quetes-dofus");
        return { success: true, data: { dungeonId: dungeon.id, dofusdbId: parsed.data.dofusdbId } };
    } catch (error) {
        logger.error("[assignDungeonDofusDbId] error:", { error });
        return { success: false, error: "Erreur lors de l'association du donjon" };
    }
}

/** Liste locale des donjons (pour la résolution manuelle dans le God, aucun appel DofusDB). */
export async function listDungeonsForDofusDex(): Promise<
    ActionResponse<Array<{ id: string; slug: string; name: string; bossName: string; level: number; dofusdbId: number | null }>>
> {
    const userId = await requireGodAccess();
    if (!userId) return { success: false, error: "Accès refusé" };
    const limited = await rateLimit(`dofusdex:dungeons:${userId}`, 30, 60_000);
    if (!limited.success) return { success: false, error: "Trop de demandes. Réessayez dans une minute." };

    try {
        const dungeons = await db.dungeon.findMany({
            select: { id: true, slug: true, name: true, bossName: true, level: true, dofusdbId: true },
            orderBy: [{ level: "asc" }, { name: "asc" }],
        });
        return { success: true, data: dungeons };
    } catch (error) {
        logger.error("[listDungeonsForDofusDex] error:", { error });
        return { success: false, error: "Erreur lors du chargement des donjons" };
    }
}
