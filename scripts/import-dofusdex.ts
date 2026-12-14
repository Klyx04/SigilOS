/**
 * ============================================================
 * IMPORT DOFUSDEX ISO (L4) — dry-run par défaut
 * ============================================================
 * Usage :
 *   npx tsx scripts/import-dofusdex.ts              # dry-run (rapport, aucune écriture)
 *   npx tsx scripts/import-dofusdex.ts --apply      # import en transaction
 *
 * Lit :  public/game-data/dofusdex.json (client du jeu)
 * Écrit : DofusQuestChain (DOFUSDEX_*) + DofusQuestEntry (apply seulement)
 * Jamais : suppression, écriture sur PlayerDofusQuestProgress, appel DofusDB.
 * ============================================================
 */

import "dotenv/config";
import { db } from "../src/lib/prisma";
import {
    DofusDexValidationError,
    formatDofusDexSyncReport,
} from "../src/lib/dofusdex";
import { runDofusDexSync } from "../src/server/dofusdex-sync-service";

function parseArgs(argv: string[]): { apply: boolean } {
    let apply = false;
    for (const arg of argv) {
        if (arg === "--apply") apply = true;
        else if (arg === "--dry-run") apply = false;
        else throw new DofusDexValidationError(`Argument inconnu : ${arg}`);
    }
    return { apply };
}

async function main() {
    try {
        const { apply } = parseArgs(process.argv.slice(2));
        const result = await runDofusDexSync({ apply });
        console.log(formatDofusDexSyncReport(result.report));
        if (result.report.operations > result.report.maxOperations) {
            console.error(`❌ Plafond dépassé (${result.report.operations} > ${result.report.maxOperations}).`);
            process.exitCode = 1;
            return;
        }
        if (!apply) {
            console.log("ℹ️  Dry-run terminé — aucune écriture. Relancer avec --apply pour appliquer.");
        } else {
            console.log("✅ Import DofusDex ISO appliqué (aucune suppression).");
        }
    } catch (error) {
        const message = error instanceof DofusDexValidationError
            ? error.message
            : error instanceof Error ? error.message : String(error);
        console.error(`❌ Import DofusDex impossible : ${message}`);
        process.exitCode = 1;
    } finally {
        await db.$disconnect();
    }
}

void main();
