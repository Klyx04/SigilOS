#!/usr/bin/env tsx
/**
 * Lot P-2 Planning — backfill idempotent des congés historiques vers `ProfileAbsence`.
 *
 * Chaque `UserProfile` portant `vacationStart` sans aucune ligne `ProfileAbsence`
 * reçoit une absence `id = "legacy_" + profileId` (dates/reason historiques,
 * visibilité `GUILD`). La migration `20271230130000_add_profile_absences` fait
 * déjà ce backfill en SQL ; ce script permet de rattraper un profil créé/modifié
 * entre la migration et la mise en service, ou de rejouer sans effet de bord.
 *
 * Usage :
 *   npx -y tsx scripts/backfill-profile-absences.ts             # dry-run (défaut)
 *   npx -y tsx scripts/backfill-profile-absences.ts --execute   # écrit
 *
 * Idempotent : `legacy_<profileId>` est déterministe et ignoré s'il existe déjà
 * (ou si le profil a déjà une absence). Aucune donnée personnelle dans les logs.
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";

async function main() {
    if (!process.env.DATABASE_URL) {
        throw new Error("DATABASE_URL is required to run the profile absences backfill.");
    }

    const execute = process.argv.includes("--execute");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const db = new PrismaClient({ adapter: new PrismaPg(pool as any) });

    try {
        const profiles = await db.userProfile.findMany({
            where: { vacationStart: { not: null } },
            select: {
                id: true,
                guildId: true,
                vacationStart: true,
                vacationEnd: true,
                vacationReason: true,
                _count: { select: { absences: true } },
            },
        });

        const candidates = profiles.filter((profile) => profile._count.absences === 0);
        const alreadyCovered = profiles.length - candidates.length;

        console.log("--------------------------------------------------");
        console.log(`🔁 Backfill ProfileAbsence — ${new Date().toISOString()}`);
        console.log(
            `   ${profiles.length} profil(s) avec congé(s) historique(s) : ` +
            `${candidates.length} à convertir, ${alreadyCovered} déjà couvert(s).`,
        );

        if (!execute) {
            console.log("🧪 DRY RUN — aucune écriture. Relancer avec --execute.");
            return;
        }

        let created = 0;
        for (const profile of candidates) {
            if (!profile.vacationStart) continue;
            const id = `legacy_${profile.id}`;
            await db.profileAbsence.upsert({
                where: { id },
                update: {},
                create: {
                    id,
                    profileId: profile.id,
                    guildId: profile.guildId,
                    startDate: profile.vacationStart,
                    endDate: profile.vacationEnd,
                    reason: profile.vacationReason,
                    visibility: "GUILD",
                },
            });
            created += 1;
        }
        console.log(`✅ ${created} absence(s) historique(s) créée(s).`);
    } finally {
        await db.$disconnect().catch(() => { });
        await pool.end().catch(() => { });
    }
}

main().catch((error: unknown) => {
    console.error("❌ Backfill ProfileAbsence échoué :", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
