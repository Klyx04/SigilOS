/**
 * Authentification machine de l'ingestion des snapshots client (Lot 2).
 *
 * Secret **dédié** `GAME_DATA_INGEST_SECRET` (jamais `CRON_SECRET`, jamais dans le dépôt),
 * transmis dans l'en-tête `x-game-data-secret`, comparé en temps constant.
 * Fail-closed : secret absent, trop court ou différent ⇒ refus.
 */

import { timingSafeEqual } from "crypto";

export const GAME_DATA_INGEST_SECRET_ENV = "GAME_DATA_INGEST_SECRET";
export const GAME_DATA_INGEST_SECRET_HEADER = "x-game-data-secret";
/** Longueur minimale acceptée (un secret court se devine ; le générateur fournit 64 hex). */
export const GAME_DATA_INGEST_SECRET_MIN_LENGTH = 16;

export type IngestEnv = Record<string, string | undefined>;

export function verifyGameDataIngestSecret(
    req: { headers: { get(name: string): string | null } },
    env: IngestEnv = process.env as IngestEnv,
): boolean {
    const secret = env[GAME_DATA_INGEST_SECRET_ENV];
    if (typeof secret !== "string" || secret.length < GAME_DATA_INGEST_SECRET_MIN_LENGTH) return false;
    const incoming = req.headers.get(GAME_DATA_INGEST_SECRET_HEADER);
    if (typeof incoming !== "string" || incoming.length === 0) return false;
    const incomingBuf = Buffer.from(incoming, "utf8");
    const secretBuf = Buffer.from(secret, "utf8");
    if (incomingBuf.length !== secretBuf.length) return false;
    try {
        return timingSafeEqual(incomingBuf, secretBuf);
    } catch {
        return false;
    }
}
