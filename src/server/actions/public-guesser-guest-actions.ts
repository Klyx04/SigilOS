"use server";

/**
 * Sigil-Guesser public — identité invité signée (sans PII, sans session).
 *
 * Le cookie `sigilos_guesser_guest` est httpOnly + chiffré/authentifié AES-256-GCM.
 * Il ne contient qu'un `guestId` aléatoire, un pseudo filtré et une expiration.
 * Aucune adresse IP, aucun snowflake, aucun e-mail.
 */

import { cookies, headers } from "next/headers";
import { logger } from "@/lib/logger";
import { normalizeClientIp, UNTRUSTED_CLIENT_IP } from "@/lib/client-ip";
import { rateLimit } from "@/lib/ratelimit";
import {
    generatePublicGuestId,
    generatePublicGuestPseudo,
    openPublicGuestCookie,
    PUBLIC_GUESSER_GUEST_COOKIE,
    PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS,
    sealPublicGuestCookie,
    validatePublicGuestPseudo,
} from "@/lib/public-guesser-guest";

const GUEST_ISSUE_LIMIT = 30;
const GUEST_ISSUE_WINDOW_MS = 60_000;

export type EnsurePublicGuesserGuestResponse =
    | { pseudo: string }
    | { error: string };

async function resolveClientIp(): Promise<string> {
    try {
        const headerList = await headers();
        return normalizeClientIp(headerList.get("x-real-ip"));
    } catch {
        return UNTRUSTED_CLIENT_IP;
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * Crée ou rafraîchit le cookie invité public. Un pseudo fourni est validé et
 * remplace l'ancien ; sinon le pseudo existant (ou un pseudo généré) est conservé.
 */
export async function ensurePublicGuesserGuest(
    rawPseudo?: string | null,
): Promise<EnsurePublicGuesserGuestResponse> {
    try {
        const ip = await resolveClientIp();
        const limiter = await rateLimit(
            `public-guesser:guest:issue:ip:${ip}`,
            GUEST_ISSUE_LIMIT,
            GUEST_ISSUE_WINDOW_MS,
        );
        if (!limiter.success) {
            return { error: "Trop de demandes d'identité invité. Réessaie dans un instant." };
        }

        const cookieStore = await cookies();
        const existing = openPublicGuestCookie(
            cookieStore.get(PUBLIC_GUESSER_GUEST_COOKIE)?.value,
        );

        let pseudo = existing?.pseudo ?? generatePublicGuestPseudo();
        if (typeof rawPseudo === "string" && rawPseudo.trim().length > 0) {
            const parsed = validatePublicGuestPseudo(rawPseudo);
            if (!parsed.ok) return { error: parsed.error };
            pseudo = parsed.value;
        }

        const guestId = existing?.guestId ?? generatePublicGuestId();
        const sealed = sealPublicGuestCookie({ guestId, pseudo });
        cookieStore.set(PUBLIC_GUESSER_GUEST_COOKIE, sealed, {
            httpOnly: true,
            sameSite: "lax",
            secure: process.env.NODE_ENV === "production",
            path: "/",
            maxAge: PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS,
        });
        return { pseudo };
    } catch (error) {
        logger.error("[SigilGuesser] émission de l'identité invité impossible", {
            error: errorMessage(error),
        });
        return { error: "Impossible de préparer ton identité de jeu. Réessaie dans un instant." };
    }
}
