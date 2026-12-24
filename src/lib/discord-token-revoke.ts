/**
 * Révocation des tokens OAuth Discord d'un utilisateur (RGPD / suppression de compte).
 *
 * Endpoint officiel : `POST /oauth2/token/revoke` (RFC 7009).
 * Doc Discord : « When you revoke a token, any active access or refresh tokens
 * associated with that authorization will be revoked. »
 *
 * Best-effort : un échec réseau ou Discord ne doit JAMAIS empêcher la
 * suppression locale déjà effectuée. Aucun token n'est journalisé.
 */
import { logger } from "@/lib/logger";

const DISCORD_REVOKE_URL = "https://discord.com/api/v10/oauth2/token/revoke";
const REVOKE_TIMEOUT_MS = 3000;

export async function revokeDiscordOAuthToken(params: {
    accessToken?: string | null;
    refreshToken?: string | null;
}): Promise<boolean> {
    const token = params.refreshToken || params.accessToken;
    if (!token) return false;

    const clientId = process.env.AUTH_DISCORD_ID || process.env.DISCORD_CLIENT_ID;
    const clientSecret = process.env.AUTH_DISCORD_SECRET || process.env.DISCORD_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
        logger.warn("[DiscordRevoke] secrets OAuth absents — révocation ignorée");
        return false;
    }

    try {
        const body = new URLSearchParams({ token });
        const res = await fetch(DISCORD_REVOKE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
                Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
            },
            body: body.toString(),
            signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
        });
        if (!res.ok) {
            logger.warn("[DiscordRevoke] Discord a refusé la révocation", { status: res.status });
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[DiscordRevoke] révocation impossible (best-effort)", {
            err: error instanceof Error ? error.message : String(error),
        });
        return false;
    }
}
