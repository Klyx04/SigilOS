import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Jeton opaque d'une tuile HD de round Sigil-Guesser.
 *
 * Pendant un round, le navigateur ne doit jamais recevoir l'identifiant de la carte
 * (il le retrouverait dans `worldmap.json` pour obtenir les coordonnées exactes).
 * Le serveur scelle le `mapId` dans un jeton AES-256-GCM éphémère ; la route
 * `/api/games/geoguesser/round/[token]` le déchiffre et sert la même image.
 */

const TOKEN_VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TTL_MS = 60 * 60 * 1000; // 1 h maximum
const MAX_CIPHERTEXT_BYTES = 256;

interface RoundTokenPayload {
    mapId: number;
    exp: number;
}

function getKey(): Buffer {
    const secret = process.env.AUTH_SECRET;
    if (!secret || secret.length < 16) {
        throw new Error("AUTH_SECRET requis pour sceller les tuiles de round");
    }
    return createHash("sha256").update(`sigilos:geoguesser-round:${secret}`).digest();
}

export function sealRoundMapId(mapId: number, ttlMs: number = 5 * 60 * 1000, now: number = Date.now()): string {
    if (!Number.isSafeInteger(mapId) || mapId <= 0) {
        throw new Error("mapId invalide");
    }
    if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > MAX_TTL_MS) {
        throw new Error("durée de jeton invalide");
    }
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
    const payload = JSON.stringify({ mapId, exp: now + ttlMs } satisfies RoundTokenPayload);
    const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${TOKEN_VERSION}.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/** Fail-closed : toute anomalie (secret absent, jeton falsifié, expiré) renvoie `null`. */
export function openRoundMapId(token: string, now: number = Date.now()): number | null {
    try {
        const parts = String(token ?? "").split(".");
        if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) return null;
        const iv = Buffer.from(parts[1], "base64url");
        const tag = Buffer.from(parts[2], "base64url");
        const encrypted = Buffer.from(parts[3], "base64url");
        if (
            iv.length !== IV_BYTES ||
            tag.length !== TAG_BYTES ||
            encrypted.length === 0 ||
            encrypted.length > MAX_CIPHERTEXT_BYTES
        ) {
            return null;
        }
        const decipher = createDecipheriv("aes-256-gcm", getKey(), iv);
        decipher.setAuthTag(tag);
        const raw = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
        const parsed = JSON.parse(raw) as Partial<RoundTokenPayload>;
        if (!Number.isSafeInteger(parsed.mapId) || (parsed.mapId as number) <= 0) return null;
        if (typeof parsed.exp !== "number" || parsed.exp <= now) return null;
        return parsed.mapId as number;
    } catch {
        return null;
    }
}
