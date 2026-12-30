#!/usr/bin/env -S npx tsx
/**
 * Lot 2 bis phase 2 — **outil ops** de réconciliation contrôlée base bêta ← snapshot stable.
 *
 * Le cœur vit dans `src/server/game-data-reconcile.ts` (partagé avec la réconciliation
 * automatique du worker bêta). Ce script ne fait que le branchement CLI/Prisma :
 *
 *   npx tsx scripts/reconcile-game-data.ts            # dry-run de toutes les passes
 *   npx tsx scripts/reconcile-game-data.ts a          # dry-run passe A
 *   npx tsx scripts/reconcile-game-data.ts --apply a  # applique A (puis b, c, d, e, f)
 *
 * Garde-fous (dans le cœur) : dry-run par défaut, aucune suppression, journal
 * `GameDataChangeLog`, verrou fichier partagé, curation God préservée, idempotent.
 * Sur la bêta : via la passerelle ops uniquement (`game-reconcile [--apply] [a|b|c|d|e|f|all]`).
 */
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { runGameDataReconciliation, type GameDataReconcilePass } from "../src/server/game-data-reconcile";

const ARGS = process.argv.slice(2);
const APPLY = ARGS.includes("--apply");
const PASS_RAW = (ARGS.find((arg) => arg !== "--apply") ?? "all").toLowerCase();
if (
    PASS_RAW !== "a" &&
    PASS_RAW !== "b" &&
    PASS_RAW !== "c" &&
    PASS_RAW !== "d" &&
    PASS_RAW !== "e" &&
    PASS_RAW !== "f" &&
    PASS_RAW !== "all"
) {
    throw new Error(`Passe inconnue : ${PASS_RAW} (attendu a|b|c|d|e|f|all)`);
}
const PASS: GameDataReconcilePass = PASS_RAW;

const cleanEnv = (value: string | undefined) =>
    value ? value.replace(/^['"]|['"]$/g, "").trim() : "";

function connectionString(): string {
    if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL) {
        throw new Error("DATABASE_URL requis en production (aucun fallback bêta).");
    }
    if (process.env.DATABASE_URL) return cleanEnv(process.env.DATABASE_URL);
    const user = cleanEnv(process.env.POSTGRES_USER) || "sigiluser";
    const password = encodeURIComponent(cleanEnv(process.env.POSTGRES_PASSWORD));
    const database = cleanEnv(process.env.POSTGRES_DB) || "sigilos";
    const host = process.env.DB_HOST || (process.env.NODE_ENV === "production" ? "db-beta" : "localhost");
    const port = process.env.DB_PORT || "5432";
    const scheme = "postgres" + "ql://";
    return `${scheme}${encodeURIComponent(user)}:${password}@${host}:${port}/${database}?schema=public`;
}

async function main(): Promise<void> {
    const pool = new Pool({ connectionString: connectionString() });
    const db = new PrismaClient({ adapter: new PrismaPg(pool) }) as PrismaClient;
    try {
        const report = await runGameDataReconciliation({
            db,
            baseDir: process.cwd(),
            pass: PASS,
            apply: APPLY,
            log: (line) => console.log(line),
        });
        console.log(
            `Résumé : ${report.totals.created} création(s), ${report.totals.updated} mise(s) à jour, ${report.totals.skipped} refus(s).`,
        );
    } finally {
        await db.$disconnect();
        await pool.end().catch(() => undefined);
    }
}

main().catch((error) => {
    console.error("ERREUR réconciliation :", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
});
