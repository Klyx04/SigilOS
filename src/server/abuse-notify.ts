/**
 * Signalement d'abus depuis une route serveur (assets-dofus : cache-miss / plafond
 * disque) vers God. Le détecteur (seuils + déduplication) vit dans `@/lib/abuse-detector` ;
 * `notifyGod` est importé **dynamiquement** pour ne pas charger Prisma/Discord dans les
 * tests de route qui n'atteignent jamais un seuil.
 */
import { createAbuseDetector, buildAbuseGodPayload, type AbuseAlert, type AbuseKind } from "@/lib/abuse-detector";
import { getClientIp } from "@/lib/client-ip";
import { logger } from "@/lib/logger";

const detector = createAbuseDetector();

type ReqLike = { headers: { get(name: string): string | null } };

export async function reportApiAbuse(
    kind: AbuseKind,
    req: ReqLike,
    opts: { pathname: string; detail?: string; action?: string; method?: string },
): Promise<void> {
    const ip = getClientIp(req);
    const alert: AbuseAlert | null = detector.record({
        kind,
        ip,
        path: opts.pathname,
        detail: opts.detail,
    });
    if (!alert) return;

    const payload = buildAbuseGodPayload({
        alert,
        method: opts.method ?? "GET",
        pathname: opts.pathname,
        userAgent: req.headers.get("user-agent"),
        action: opts.action ?? "comportement dégradé (fail-closed)",
    });

    try {
        const { notifyGod } = await import("@/server/god-notifications");
        await notifyGod({
            title: payload.title,
            message: payload.message,
            type: payload.type,
            success: payload.success,
            metadata: payload.metadata,
            fields: payload.fields,
            dedupeKey: `api-abuse:${kind}:${ip}`,
            dedupeWindowMs: 60 * 60_000,
        });
    } catch (error) {
        logger.warn("[AbuseNotify] alerte God impossible", {
            error: error instanceof Error ? error.message : String(error),
        });
    }
}
