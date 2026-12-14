/**
 * ============================================================
 * DOFUS QUEST SEEDER V3 — NON DESTRUCTIF (L3)
 * ============================================================
 * Usage :
 *   npx tsx scripts/seed-argent-tree.ts --dofus <slug>            # dry-run (défaut)
 *   npx tsx scripts/seed-argent-tree.ts --dofus <slug> --apply    # écrit en transaction
 *   npx tsx scripts/seed-argent-tree.ts                           # tous les fichiers compilés (dry-run)
 *
 * Lit : prisma/seed-data/dofus-quests/dofus-items.json + tous les `*-compiled.json`
 * Écrit (avec --apply seulement) : DofusItem + DofusQuestChain + DofusQuestEntry
 * Jamais : suppression, écriture sur PlayerDofusQuestProgress.
 * ============================================================
 */

import "dotenv/config";
import { db } from "../src/lib/prisma";
import { formatDofusSyncReport, DofusSyncValidationError } from "../src/lib/dofus-sync";
import { runDofusSync } from "../src/server/dofus-sync-service";

function parseArgs(argv: string[]): { apply: boolean; dofusSlug: string | null } {
    let apply = false;
    let dofusSlug: string | null = null;
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--apply") {
            apply = true;
        } else if (arg === "--dry-run") {
            apply = false;
        } else if (arg === "--dofus") {
            const value = argv[++i];
            if (!value) throw new DofusSyncValidationError("--dofus attend un slug");
            dofusSlug = value.trim().toLowerCase();
        } else if (arg.startsWith("--dofus=")) {
            dofusSlug = arg.slice("--dofus=".length).trim().toLowerCase();
        } else {
            throw new DofusSyncValidationError(`Argument inconnu : ${arg}`);
        }
    }
    if (dofusSlug !== null && !/^[a-z0-9][a-z0-9-]{0,63}$/.test(dofusSlug)) {
        throw new DofusSyncValidationError(`Slug invalide : ${dofusSlug}`);
    }
    return { apply, dofusSlug };
}

async function main() {
    try {
        const { apply, dofusSlug } = parseArgs(process.argv.slice(2));
        const report = await runDofusSync({ apply, dofusSlug });
        console.log(formatDofusSyncReport(report));
        if (report.operations > report.maxOperations) {
            console.error(`❌ Plafond dépassé (${report.operations} > ${report.maxOperations}).`);
            process.exitCode = 1;
            return;
        }
        if (!apply) {
            console.log("ℹ️  Dry-run terminé — aucune écriture. Relancer avec --apply pour appliquer.");
        } else {
            console.log("✅ Synchronisation non destructive appliquée.");
        }
    } catch (error) {
        const message = error instanceof DofusSyncValidationError
            ? error.message
            : error instanceof Error ? error.message : String(error);
        console.error(`❌ Synchronisation impossible : ${message}`);
        process.exitCode = 1;
    } finally {
        await db.$disconnect();
    }
}

void main();
