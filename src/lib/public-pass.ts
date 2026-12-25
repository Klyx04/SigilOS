/**
 * Ticket de passage public — jeton **éphémère signé** (HMAC-SHA256) déposé en cookie
 * HttpOnly par le proxy quand un visiteur charge une page HTML.
 *
 * Pourquoi : nos pages publiques remettent un ticket valable 30 min à notre propre
 * interface ; les appels JSON anonymes sans ticket retombent sur un quota très bas
 * (cf. `public-api-guard.ts`). Un script `curl` doit désormais charger une page et
 * conserver le cookie ; nous, on ne touche à aucun composant client.
 *
 * Sécurité : la valeur ne contient qu'une expiration + un HMAC dérivé d'`AUTH_SECRET`
 * (séparation de domaine `sigilos-public-pass:v1`). Ce n'est PAS un secret : c'est un
 * ralentisseur, la vraie barrière reste les quotas + alertes.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const PUBLIC_PASS_COOKIE = "sigilos_public_pass";
export const PUBLIC_PASS_TTL_SECONDS = 30 * 60;
const PASS_DOMAIN = "sigilos-public-pass:v1";
const PASS_MAX_FUTURE_SKEW_SECONDS = 60;

function sign(expSeconds: number, secret: string): string {
    return createHmac("sha256", secret).update(`${PASS_DOMAIN}:${expSeconds}`).digest("hex");
}

/** Émet un jeton `v1.<exp>.<hmac>` valable 30 min. `null` si aucun secret n'est configuré. */
export function mintPublicPass(nowMs: number, secret: string): string | null {
    if (!secret) return null;
    const expSeconds = Math.floor(nowMs / 1000) + PUBLIC_PASS_TTL_SECONDS;
    return `v1.${expSeconds}.${sign(expSeconds, secret)}`;
}

/**
 * Secondes restantes avant expiration si le jeton est valide (signature + fenêtre),
 * `null` sinon. Permet au proxy de rafraîchir le cookie quand il approche de l'expiration.
 */
export function getPublicPassRemainingSeconds(
    value: string | null | undefined,
    nowMs: number,
    secret: string,
): number | null {
    if (!value || !secret) return null;
    const parts = value.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") return null;
    if (!/^\d+$/.test(parts[1]) || !/^[0-9a-f]{64}$/.test(parts[2])) return null;
    const expSeconds = Number(parts[1]);
    const nowSeconds = Math.floor(nowMs / 1000);
    if (!Number.isSafeInteger(expSeconds)) return null;
    if (expSeconds < nowSeconds) return null;
    if (expSeconds > nowSeconds + PUBLIC_PASS_TTL_SECONDS + PASS_MAX_FUTURE_SKEW_SECONDS) return null;

    const expected = Buffer.from(sign(expSeconds, secret), "utf8");
    const incoming = Buffer.from(parts[2], "utf8");
    if (expected.length !== incoming.length || !timingSafeEqual(expected, incoming)) return null;
    return expSeconds - nowSeconds;
}

export function verifyPublicPass(
    value: string | null | undefined,
    nowMs: number,
    secret: string,
): boolean {
    return getPublicPassRemainingSeconds(value, nowMs, secret) !== null;
}
