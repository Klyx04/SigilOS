import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/client-ip";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import {
    NOT_FOUND_PATH_MAX,
    sanitizeNotFoundPath,
    sanitizeRefererHost,
    sanitizeUserAgent,
    shouldLogNotFound,
    type NotFoundLogRecord,
} from "@/lib/not-found-log";

const NotFoundPayloadSchema = z.object({
    path: z.string().min(1).max(NOT_FOUND_PATH_MAX * 2),
    referer: z.string().max(512).optional(),
});

/**
 * Réception publique bornée des **vraies** 404 montées côté client.
 * Aucune donnée sensible journalisée : chemin nettoyé sans query, hôte seul du
 * Referer, User-Agent tronqué, échantillonnage déterministe hors navigation interne.
 */
export async function POST(req: NextRequest) {
    const ip = getClientIp(req);
    const rl = await rateLimit(`not-found-log:${ip}`, 20, 60_000);
    if (!rl.success) {
        return NextResponse.json({ error: "Too many requests" }, { status: 429 });
    }

    let rawBody: unknown;
    try {
        rawBody = await req.json();
    } catch {
        return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const parsed = NotFoundPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
        return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const path = sanitizeNotFoundPath(parsed.data.path);
    const refererHost = sanitizeRefererHost(parsed.data.referer);

    if (shouldLogNotFound(path, refererHost !== null)) {
        const record: NotFoundLogRecord = {
            path,
            refererHost,
            userAgent: sanitizeUserAgent(req.headers.get("user-agent")),
        };
        try {
            logger.warn("[404] page introuvable", record);
        } catch {
            // La réponse HTTP reste propre même si le transport de log échoue.
        }
    }

    return new NextResponse(null, { status: 204 });
}
