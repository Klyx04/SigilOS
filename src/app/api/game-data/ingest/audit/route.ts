import { NextResponse } from "next/server";
import { guardGameDataIngest } from "@/server/game-data-ingest-http";
import { runGameDataAudit, writeGameDataAuditReport } from "@/server/game-data-audit";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

/**
 * 🔒 `POST /api/game-data/ingest/audit` — déclenche l'audit d'obsolescence base ↔ snapshot
 * (Lot 2 bis, **lecture seule**) et rafraîchit `private_uploads/game-data/audits/latest.json`.
 * Authentification machine dédiée (`x-game-data-secret`), rate-limit 4/min. Aucune écriture
 * dans les tables de données de jeu : seul le rapport JSON est stocké sur disque.
 */
export async function POST(req: Request) {
    const denied = await guardGameDataIngest(req, "audit", 4);
    if (denied) return denied;
    try {
        const report = await runGameDataAudit();
        await writeGameDataAuditReport(report);
        return NextResponse.json({
            ok: true,
            snapshot: report.snapshot,
            summary: report.summary,
            families: report.families.map((family) => ({
                dataset: family.dataset,
                table: family.table,
                label: family.label,
                snapshotCount: family.snapshotCount,
                databaseCount: family.databaseCount,
                missingInDb: family.missingInDb,
                orphanInDb: family.orphanInDb,
                divergent: family.divergent,
            })),
        });
    } catch (error) {
        logger.error("[GameDataAudit] route audit:", {
            error: error instanceof Error ? error.message : String(error),
        });
        if (error instanceof Error && error.name === "GameDataAuditBusyError") {
            return NextResponse.json({ error: "Audit déjà en cours" }, { status: 409 });
        }
        return NextResponse.json({ error: "Audit impossible" }, { status: 500 });
    }
}
