"use server";

/**
 * Actions God — audit d'obsolescence base ↔ snapshot client (Lot 2 bis, phase 1).
 * **Lecture seule** : aucune écriture dans les tables de données de jeu ; seul le rapport
 * JSON est stocké dans `private_uploads/game-data/audits/latest.json`.
 */

import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";
import {
    readGameDataAuditReport,
    runGameDataAudit,
    writeGameDataAuditReport,
} from "@/server/game-data-audit";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";
import type { GameDataAuditReport } from "@/lib/game-data-audit";

async function canAccessGameData(): Promise<boolean> {
    if (await isSuperAdmin()) return true;
    return canAccessBrick("game-data");
}

export async function getGameDataAuditReportAction(): Promise<{
    success: boolean;
    error?: string;
    data?: GameDataAuditReport | null;
}> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    return { success: true, data: await readGameDataAuditReport() };
}

export async function runGameDataAuditAction(): Promise<{
    success: boolean;
    error?: string;
    data?: GameDataAuditReport;
}> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non autorisé" };
    const rl = await rateLimit(`god-game-data-audit:${session.user.id}`, 4, 60_000);
    if (!rl.success) {
        return { success: false, error: "Trop d'audits lancés, réessaie dans un instant." };
    }
    try {
        const report = await runGameDataAudit();
        await writeGameDataAuditReport(report);
        revalidatePath("/god");
        return { success: true, data: report };
    } catch (error) {
        logger.error("[god] audit game-data:", {
            error: error instanceof Error ? error.message : String(error),
        });
        if (error instanceof Error && error.name === "GameDataAuditBusyError") {
            return { success: false, error: "Audit déjà en cours, réessaie dans un instant." };
        }
        return { success: false, error: "Audit impossible" };
    }
}
