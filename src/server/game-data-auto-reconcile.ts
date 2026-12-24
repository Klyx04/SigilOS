/**
 * Lot 2 bis — **réconciliation automatique** des tables de jeu de la bêta après la clôture
 * d'un snapshot client stable sans anomalie.
 *
 * Garde-fous :
 *   · **bêta uniquement** (`NEXT_PUBLIC_APP_URL`/`DOMAIN_NAME`/`SENTRY_ENVIRONMENT`) : la prod
 *     n'écrit jamais automatiquement ; désactivable par `GAME_DATA_AUTO_RECONCILE=off` ;
 *   · snapshot stable uniquement (`environment !== "beta"`), sans anomalie, avec changements ;
 *   · délègue à `runGameDataReconciliation` (verrou partagé, journal `GameDataChangeLog`,
 *     aucune suppression, curation God préservée, passes A/B/C idempotentes) ;
 *   · rafraîchit le rapport d'audit puis notifie God (succès, partiel/refus ou échec) ;
 *   · ne fait jamais échouer le job de snapshot : erreurs journalisées + alerte God.
 */

import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { notifyGod } from "@/server/god-notifications";
import {
    runGameDataReconciliation,
    type GameDataReconcileReport,
} from "@/server/game-data-reconcile";

export interface AutoReconcileSnapshotInfo {
    id: string;
    clientVersion: string;
    environment: string;
    anomaly: boolean;
    hasChanges: boolean;
}

export type AutoReconcileSkipReason = "prod" | "disabled" | "beta-preview" | "anomaly" | "no-changes";

export type AutoReconcileDecision = { run: true } | { run: false; reason: AutoReconcileSkipReason };

export function isBetaRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
    // Détection d'environnement uniquement (jamais utilisée pour construire une URL).
    const isBetaAppUrl = String(env.NEXT_PUBLIC_APP_URL ?? "").toLowerCase();
    const domain = String(env.DOMAIN_NAME ?? "").toLowerCase();
    const sentry = String(env.SENTRY_ENVIRONMENT ?? "").toLowerCase();
    return isBetaAppUrl.includes("beta.sigilos.fr") || domain.includes("beta") || sentry === "beta";
}

export function decideAutoReconcile(
    snapshot: Pick<AutoReconcileSnapshotInfo, "environment" | "anomaly" | "hasChanges">,
    env: NodeJS.ProcessEnv = process.env,
): AutoReconcileDecision {
    const flag = String(env.GAME_DATA_AUTO_RECONCILE ?? "").trim().toLowerCase();
    if (flag === "off" || flag === "0" || flag === "false") return { run: false, reason: "disabled" };
    if (!isBetaRuntime(env)) return { run: false, reason: "prod" };
    if (snapshot.environment === "beta") return { run: false, reason: "beta-preview" };
    if (snapshot.anomaly) return { run: false, reason: "anomaly" };
    if (!snapshot.hasChanges) return { run: false, reason: "no-changes" };
    return { run: true };
}

export interface AutoReconcileOutcome {
    status: "skipped" | "applied" | "failed";
    reason?: AutoReconcileSkipReason | "busy" | "error";
    report?: GameDataReconcileReport;
    auditSummary?: { missingInDb: number; orphanInDb: number; divergent: number } | null;
}

export async function maybeAutoReconcileClientSnapshot(
    snapshot: AutoReconcileSnapshotInfo,
): Promise<AutoReconcileOutcome> {
    const decision = decideAutoReconcile(snapshot);
    if (!decision.run) {
        logger.info("[GameDataAutoReconcile] ignoré", {
            snapshotId: snapshot.id,
            clientVersion: snapshot.clientVersion,
            reason: decision.reason,
        });
        return { status: "skipped", reason: decision.reason };
    }

    try {
        const report = await runGameDataReconciliation({
            db: db as unknown as PrismaClient,
            baseDir: process.cwd(),
            pass: "all",
            apply: true,
            runIdPrefix: `game-data-reconcile:auto:${snapshot.id}`,
            log: () => undefined,
        });
        logger.info("[GameDataAutoReconcile] réconciliation appliquée", {
            snapshotId: snapshot.id,
            clientVersion: report.snapshot.clientVersion,
            totals: report.totals,
            passes: report.passes,
        });

        let auditSummary: { missingInDb: number; orphanInDb: number; divergent: number } | null = null;
        try {
            const { runGameDataAudit, writeGameDataAuditReport } = await import("@/server/game-data-audit");
            const audit = await runGameDataAudit();
            await writeGameDataAuditReport(audit);
            auditSummary = audit.summary;
        } catch (error) {
            logger.warn("[GameDataAutoReconcile] audit de contrôle échoué", {
                snapshotId: snapshot.id,
                error: error instanceof Error ? error.message : String(error),
            });
        }

        const partial = report.totals.skipped > 0;
        const passSummary = report.passes.map((pass) => `${pass.pass.toUpperCase()} +${pass.created}/~${pass.updated}`).join(" · ");
        const auditText = auditSummary
            ? ` Audit de contrôle : ${auditSummary.missingInDb} manquant(s), ${auditSummary.orphanInDb} orphelin(s), ${auditSummary.divergent} divergent(s).`
            : " Audit de contrôle non rafraîchi (voir logs worker).";
        const notified = await notifyGod({
            title: partial
                ? `⚠️ Réconciliation auto bêta partielle — snapshot ${report.snapshot.clientVersion}`
                : `🔄 Réconciliation auto bêta — snapshot ${report.snapshot.clientVersion}`,
            message:
                `Snapshot stable ${report.snapshot.clientVersion} (${report.snapshot.snapshotSha256.slice(0, 12)}) : ` +
                `${report.totals.created} création(s), ${report.totals.updated} mise(s) à jour, ${report.totals.skipped} refus(s)` +
                `${passSummary ? ` [${passSummary}]` : ""}.${auditText}` +
                " Aucune suppression ; journal GameDataChangeLog mis à jour.",
            type: "SYSTEM",
            success: !partial,
            fields: [
                { name: "Version client", value: report.snapshot.clientVersion, inline: true },
                { name: "Créations", value: String(report.totals.created), inline: true },
                { name: "Mises à jour", value: String(report.totals.updated), inline: true },
                { name: "Refus", value: String(report.totals.skipped), inline: true },
                ...(auditSummary
                    ? [
                          { name: "Audit — manquants", value: String(auditSummary.missingInDb), inline: true },
                          { name: "Audit — orphelins", value: String(auditSummary.orphanInDb), inline: true },
                          { name: "Audit — divergents", value: String(auditSummary.divergent), inline: true },
                      ]
                    : []),
            ],
        });
        if (!notified.success) {
            logger.warn("[GameDataAutoReconcile] notification God en échec", { snapshotId: snapshot.id });
        }
        return { status: "applied", report, auditSummary };
    } catch (error) {
        const busy = error instanceof Error && error.name === "GameDataReconcileBusyError";
        logger.error("[GameDataAutoReconcile] réconciliation auto en échec", {
            snapshotId: snapshot.id,
            clientVersion: snapshot.clientVersion,
            busy,
            error: error instanceof Error ? error.message : String(error),
        });
        try {
            const notified = await notifyGod({
                title: busy
                    ? `⚠️ Réconciliation auto bêta sautée — snapshot ${snapshot.clientVersion}`
                    : `⚠️ Réconciliation auto bêta en échec — snapshot ${snapshot.clientVersion}`,
                message: busy
                    ? "Une autre réconciliation est déjà en cours (verrou partagé) : relancer game-reconcile si nécessaire."
                    : "La réconciliation automatique du snapshot stable a échoué : les tables de jeu n'ont peut-être pas été mises à jour. Vérifier les logs worker puis relancer game-reconcile si nécessaire.",
                type: "SYSTEM",
                success: false,
                fields: [{ name: "Version client", value: snapshot.clientVersion, inline: true }],
            });
            if (!notified.success) {
                logger.warn("[GameDataAutoReconcile] alerte God en échec", { snapshotId: snapshot.id });
            }
        } catch (notifyError) {
            logger.warn("[GameDataAutoReconcile] alerte God impossible", {
                snapshotId: snapshot.id,
                error: notifyError instanceof Error ? notifyError.message : String(notifyError),
            });
        }
        return { status: "failed", reason: busy ? "busy" : "error" };
    }
}
