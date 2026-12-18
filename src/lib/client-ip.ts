import { isIP } from "node:net";

/**
 * IP client pour les limiteurs de débit (IPv4 + IPv6).
 *
 * On ne fait confiance qu'à `x-real-ip`, posé/surchargé par Caddy (jamais
 * `x-forwarded-for`, falsifiable par le client). Une valeur absente ou invalide
 * tombe dans le bucket partagé `"untrusted"` (fail-closed).
 */
export const UNTRUSTED_CLIENT_IP = "untrusted";

export function normalizeClientIp(raw: string | null | undefined): string {
    let value = (raw ?? "").trim();
    if (!value) return UNTRUSTED_CLIENT_IP;
    if (value.startsWith("[") && value.endsWith("]")) {
        value = value.slice(1, -1);
    }
    const zoneIndex = value.indexOf("%");
    if (zoneIndex !== -1) {
        value = value.slice(0, zoneIndex);
    }
    if (isIP(value) === 0) return UNTRUSTED_CLIENT_IP;
    return value.toLowerCase();
}

export function getClientIp(req: { headers: { get(name: string): string | null } }): string {
    return normalizeClientIp(req.headers.get("x-real-ip"));
}
