import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
import { verifyCronSecret } from "@/lib/cron-auth";
import { logger } from "@/lib/logger";
import { createSystemAuditLog, syncDofensiveMaps } from "@/lib/dofensive-sync";
import { boundCronList } from "@/lib/cron-metrics";
import { isLegacyWriterDormant } from "@/lib/game-data-source-mode";

/**
 * 🗺️ CRON quotidien : synchronisation locale des maps et donjons Dofensive.
 * Siphonne et met à jour les données dans PostgreSQL pour permettre un fonctionnement
 * local-first sans requêter Dofensive en direct.
 *
 * 🔒 Sécurité : Protégé par verifyCronSecret (x-cron-secret / Authorization Bearer).
 */
export async function GET(req: Request) {
    if (!verifyCronSecret(req)) {
        // 🔎 Télémétrie du refus (throttlée Redis 1×/10 min, sans secret) : le panneau
        // God « Tâches CRON » affichait « Inconnu — Aucune exécution récente » alors que
        // la tâche était déclenchée mais rejetée en 401 (secret de crontab absent/erroné
        // ou URL d'un autre environnement). Le panneau montre désormais « Refusé (401) »,
        // comme `market-expire` — plus de faux « jamais exécuté ».
        const { recordCronRefusal } = await import("@/lib/cron-telemetry");
        await recordCronRefusal("sync_dofensive_maps");
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const startedAt = Date.now();

    // Mode source `maps` = client (défaut bêta) : les cartes/salles viennent du snapshot client
    // (`dungeon_maps` + `dungeons`). Ce cron Dofensive reste réactivable par
    // `GAME_DATA_SOURCE_MAPS=secours`, comme tous les écrivains legacy.
    if (isLegacyWriterDormant("maps")) {
        logger.info("[Cron:SyncDofensiveMaps] En veille — source client propriétaire des cartes.");
        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("sync_dofensive_maps", {
            success: true,
            durationMs: Date.now() - startedAt,
            summary: "En veille — source client propriétaire (GAME_DATA_SOURCE_MAPS=secours pour réactiver).",
            details: { skipped: true, reason: "source-client", synced: 0, errors: 0 },
        });
        return NextResponse.json({
            success: true,
            skipped: true,
            reason: "source-client",
            synced: 0,
            unchanged: 0,
            skippedFresh: 0,
            syncedMaps: [],
            errors: [],
        });
    }

    try {
        const result = await syncDofensiveMaps();
        logger.info("[Cron:SyncDofensiveMaps] Synchronisation terminée:", result);

        // Visibilité dans le Dashboard GOD (Audit Logs & Alertes) — sans session utilisateur.
        await createSystemAuditLog({
            cron: "sync-dofensive-maps",
            targetId: "sync-dofensive-maps",
            synced: result.synced,
            unchanged: result.unchanged,
            skippedFresh: result.skippedFresh,
            errorsCount: result.errors.length,
            errors: result.errors.slice(0, 5),
        });

        // 🔕 Notification **uniquement s'il y a du neuf ou une erreur** (décision user
        // 20/12/2026) : Dofensive publie rarement, et une notification quotidienne verte
        // « 0 synchronisée, 703 inchangées » n'apprenait rien (bruit permanent dans le salon
        // God). Le bilan complet reste dans la télémétrie / le journal des tâches CRON.
        const mapLines = (result.syncedMaps ?? []).map(
            (m) => `${m.dungeonName} : ${m.name} (#${m.mapId})${m.isBoss ? " 👑 Boss" : ""}`,
        );
        const mapsBound = boundCronList(mapLines);
        const errorsBound = boundCronList(result.errors);
        const shouldNotify = result.synced > 0 || result.errors.length > 0;

        if (shouldNotify) {
            const { notifyGod } = await import("@/server/god-notifications");
            const embedFields: { name: string; value: string; inline?: boolean }[] = [
                {
                    name: "📊 Bilan synchronisation",
                    value: `**${result.synced}** mise(s) à jour • **${result.unchanged}** inchangée(s) • **${result.skippedFresh}** fraîche(s)`,
                    inline: false,
                },
            ];

            if (mapLines.length > 0) {
                embedFields.push({
                    name: `🗺️ Cartes mises à jour (${mapLines.length})`,
                    value: boundCronList(mapLines, 30).text,
                    inline: false,
                });
            }

            if (result.errors.length > 0) {
                embedFields.push({
                    name: `⚠️ Erreurs (${result.errors.length})`,
                    value: boundCronList(result.errors, 10).text,
                    inline: false,
                });
            }

            await notifyGod({
                title: result.errors.length > 0
                    ? "Siphon Maps Dofensive — erreurs"
                    : `Siphon Maps Dofensive : ${result.synced} carte(s) mise(s) à jour`,
                message: result.errors.length > 0
                    ? `${result.synced} map(s) synchronisée(s), ${result.unchanged} inchangée(s) — ${result.errors.length} erreur(s) à regarder.`
                    : `${result.synced} map(s) synchronisée(s) depuis Dofensive (${result.unchanged} inchangée(s)).`,
                type: "WORKER_SYNC",
                success: result.errors.length === 0,
                fields: embedFields,
                metadata: {
                    synced: result.synced,
                    unchanged: result.unchanged,
                    skippedFresh: result.skippedFresh,
                    mapsCount: mapLines.length,
                    errorsCount: result.errors.length,
                    erreurs: errorsBound.shown,
                },
            });
        }

        // Télémétrie panel God « Tâches CRON » — listes complètes (bornées, perte dite).
        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("sync_dofensive_maps", {
            success: result.errors.length === 0,
            durationMs: Date.now() - startedAt,
            summary: `${result.synced} maps synchronisées, ${result.unchanged} inchangées (${result.errors.length} erreur(s))`,
            details: {
                synced: result.synced,
                unchanged: result.unchanged,
                skippedFresh: result.skippedFresh,
                cartes: mapsBound.text,
                erreurs: errorsBound.text,
            },
        });

        return NextResponse.json({ success: true, result });
    } catch (error: any) {
        logger.error("[Cron:SyncDofensiveMaps] Erreur:", { error: String(error) });
        const { recordCronExecution } = await import("@/lib/cron-telemetry");
        await recordCronExecution("sync_dofensive_maps", {
            success: false,
            durationMs: Date.now() - startedAt,
            summary: `Erreur: ${String(error)}`,
        });
        return NextResponse.json({ error: "Internal Error" }, { status: 500 });
    }
}
