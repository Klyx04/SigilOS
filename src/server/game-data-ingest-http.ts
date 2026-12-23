/**
 * Garde commune des routes machine d'ingestion des snapshots client (Lot 2).
 *
 *   · secret dédié `GAME_DATA_INGEST_SECRET` en temps constant (fail-closed) ;
 *   · rate-limit Redis par route (429 + Retry-After) ;
 *   · lecture du corps **en flux borné** (jamais `req.json()` / `arrayBuffer()` sans plafond) ;
 *   · aucun secret ni contenu utilisateur dans les logs.
 */

import { NextResponse } from "next/server";
import { verifyGameDataIngestSecret } from "@/lib/game-data-ingest-auth";
import { rateLimit } from "@/lib/ratelimit";
import { logger } from "@/lib/logger";

export async function guardGameDataIngest(
    req: Request,
    bucket: string,
    limit: number,
    windowMs = 60_000,
): Promise<NextResponse | null> {
    if (!verifyGameDataIngestSecret(req)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const rl = await rateLimit(`game-data-ingest:${bucket}`, limit, windowMs);
    if (!rl.success) {
        const retryAfter = Math.max(1, Math.ceil((rl.reset - Date.now()) / 1000));
        return NextResponse.json(
            { error: "Trop de requêtes" },
            { status: 429, headers: { "Retry-After": String(retryAfter) } },
        );
    }
    return null;
}

export type BoundedBodyResult =
    | { ok: true; buffer: Buffer }
    | { ok: false; response: NextResponse };

/**
 * Lit le corps de la requête en flux et s'arrête dès `maxBytes` dépassé (+1 octet toléré pour
 * détecter le dépassement sans tout charger). `Content-Length` est un pré-contrôle rapide.
 */
export async function readBoundedRequestBody(req: Request, maxBytes: number): Promise<BoundedBodyResult> {
    const declared = req.headers.get("content-length");
    if (declared !== null) {
        const length = Number(declared);
        if (!Number.isFinite(length) || length < 0) {
            return { ok: false, response: NextResponse.json({ error: "Content-Length invalide" }, { status: 400 }) };
        }
        if (length > maxBytes) {
            return { ok: false, response: NextResponse.json({ error: "Payload trop volumineux" }, { status: 413 }) };
        }
    }
    if (!req.body) {
        return { ok: true, buffer: Buffer.alloc(0) };
    }
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            total += value.byteLength;
            if (total > maxBytes) {
                try {
                    await reader.cancel();
                } catch {
                    // flux déjà fermé
                }
                return { ok: false, response: NextResponse.json({ error: "Payload trop volumineux" }, { status: 413 }) };
            }
            chunks.push(value);
        }
    } catch (error) {
        logger.warn("[GameDataIngest] lecture du corps interrompue", {
            error: error instanceof Error ? error.message : String(error),
        });
        return { ok: false, response: NextResponse.json({ error: "Corps illisible" }, { status: 400 }) };
    } finally {
        try {
            reader.releaseLock();
        } catch {
            // déjà libéré
        }
    }
    return { ok: true, buffer: Buffer.concat(chunks, total) };
}
