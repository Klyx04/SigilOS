import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
    randomInt,
} from "node:crypto";

/**
 * Identité invité du Sigil-Guesser public — sans PII, sans compte.
 *
 * - `guestId` : identifiant aléatoire (128 bits, base64url), jamais dérivé d'une
 *   adresse IP, d'un snowflake Discord ou d'un e-mail.
 * - pseudo : borné et filtré côté serveur (pas de PII, noms réservés, grossièretés
 *   basiques).
 * - cookie httpOnly : charge utile chiffrée + authentifiée AES-256-GCM (même
 *   famille de secret que les tuiles de round), donc ni lisible ni forgeable.
 * - Les salons publics utilisent des identifiants `public:<CODE>` validés serveur.
 */

export const PUBLIC_GUESSER_GUEST_COOKIE = "sigilos_guesser_guest";
export const PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS = 30 * 24 * 60 * 60;
export const PUBLIC_GUESSER_GUEST_SECRET_ENV = "PUBLIC_GUESSER_GUEST_SECRET";
/** Repli de développement uniquement : interdit en production (échec explicite). */
export const PUBLIC_GUESSER_DEV_GUEST_SECRET_FALLBACK =
    "sigilos-dev-only-public-guesser-guest-secret-0123456789";

export const PUBLIC_GUESSER_PSEUDO_MIN = 3;
export const PUBLIC_GUESSER_PSEUDO_MAX = 20;
export const GUEST_ACTOR_PREFIX = "guest:";

export const PUBLIC_ROOM_PREFIX = "public:";
const PUBLIC_ROOM_ID_PATTERN = /^public:[A-Z0-9]{4,12}$/;
const PUBLIC_ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const GUEST_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const PSEUDO_CHARS_PATTERN = /^[\p{L}\p{N} _-]+$/u;
const PII_LONG_DIGITS = /\d{6,}/;

const RESERVED_PSEUDOS = new Set([
    "admin",
    "administrateur",
    "administratrice",
    "moderateur",
    "moderatrice",
    "modo",
    "staff",
    "sigilos",
    "sigilosos",
    "god",
    "owner",
    "root",
    "system",
    "systeme",
    "support",
    "ankama",
    "dofus",
    "serveur",
    "bot",
    "official",
    "officiel",
]);

/** Filtre de modération basique (comparaison par sous-chaîne, sans accents). */
const BLOCKED_SUBSTRINGS = [
    "connard",
    "connasse",
    "salope",
    "salaud",
    "pute",
    "putain",
    "merde",
    "encule",
    "enculé",
    "fdp",
    "nique",
    "ntm",
    "batard",
    "bâtard",
    "pédophile",
    "pedophile",
];

function stripDiacritics(value: string): string {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export type PublicPseudoValidation =
    | { ok: true; value: string }
    | { ok: false; error: string };

/** Valide et normalise un pseudo invité (fonction pure, utilisée action + WS). */
export function validatePublicGuestPseudo(raw: unknown): PublicPseudoValidation {
    if (typeof raw !== "string") {
        return { ok: false, error: "Choisis un pseudo." };
    }
    const normalized = raw.trim().replace(/\s+/g, " ");
    if (normalized.length < PUBLIC_GUESSER_PSEUDO_MIN) {
        return {
            ok: false,
            error: `Le pseudo doit contenir au moins ${PUBLIC_GUESSER_PSEUDO_MIN} caractères.`,
        };
    }
    if (normalized.length > PUBLIC_GUESSER_PSEUDO_MAX) {
        return {
            ok: false,
            error: `Le pseudo est limité à ${PUBLIC_GUESSER_PSEUDO_MAX} caractères.`,
        };
    }
    if (!PSEUDO_CHARS_PATTERN.test(normalized)) {
        return {
            ok: false,
            error: "Le pseudo accepte lettres, chiffres, espaces, tirets et soulignés uniquement.",
        };
    }
    if (!/\p{L}/u.test(normalized)) {
        return { ok: false, error: "Le pseudo doit contenir au moins une lettre." };
    }
    if (normalized.includes("@") || /https?:|www\./i.test(normalized) || PII_LONG_DIGITS.test(normalized)) {
        return { ok: false, error: "Pas de coordonnées personnelles dans le pseudo." };
    }
    const lowered = stripDiacritics(normalized).toLowerCase();
    if (RESERVED_PSEUDOS.has(lowered)) {
        return { ok: false, error: "Ce pseudo est réservé." };
    }
    if (BLOCKED_SUBSTRINGS.some((word) => lowered.includes(word))) {
        return { ok: false, error: "Ce pseudo n'est pas accepté." };
    }
    return { ok: true, value: normalized };
}

/** Pseudo déterministe sûr pour l'affichage / la persistance (fallback sans PII). */
export function sanitizePublicGuestPseudo(raw: unknown): string {
    const parsed = validatePublicGuestPseudo(raw);
    if (parsed.ok) return parsed.value;
    return "Joueur";
}

/** Génère un pseudo par défaut (« Joueur-AB12 »), sans lien avec l'utilisateur. */
export function generatePublicGuestPseudo(): string {
    const suffix = randomBytes(2).toString("hex").toUpperCase();
    return `Joueur-${suffix}`;
}

export function generatePublicGuestId(): string {
    return randomBytes(16).toString("base64url");
}

export function isValidPublicGuestId(value: unknown): value is string {
    return typeof value === "string" && GUEST_ID_PATTERN.test(value);
}

/** Identifiant acteur serveur d'un invité : `guest:<guestId>`, impossible à confondre avec un userId réel. */
export function toGuestActorId(guestId: string): string {
    return `${GUEST_ACTOR_PREFIX}${guestId}`;
}

export function parseGuestActorId(userId: unknown): string | null {
    if (typeof userId !== "string" || !userId.startsWith(GUEST_ACTOR_PREFIX)) return null;
    const guestId = userId.slice(GUEST_ACTOR_PREFIX.length);
    return isValidPublicGuestId(guestId) ? guestId : null;
}

export function isPublicRoomId(value: unknown): value is string {
    return typeof value === "string" && PUBLIC_ROOM_ID_PATTERN.test(value);
}

/** Normalise une saisie (`CODE`, `public:CODE`) en identifiant de salon public valide. */
export function normalizePublicRoomId(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const code = trimmed.toLowerCase().startsWith(PUBLIC_ROOM_PREFIX)
        ? trimmed.slice(PUBLIC_ROOM_PREFIX.length)
        : trimmed;
    const candidate = `${PUBLIC_ROOM_PREFIX}${code.toUpperCase()}`;
    return isPublicRoomId(candidate) ? candidate : null;
}

/** Code de salon aléatoire (6 caractères non ambigus), généré côté serveur. */
export function generatePublicRoomId(): string {
    let code = "";
    for (let i = 0; i < 6; i++) {
        code += PUBLIC_ROOM_CODE_ALPHABET[randomInt(PUBLIC_ROOM_CODE_ALPHABET.length)];
    }
    return `${PUBLIC_ROOM_PREFIX}${code}`;
}

/** Repli explicite du secret de signature/chiffrement de l'identité invité. */
export function getPublicGuesserGuestSecret(env: NodeJS.ProcessEnv = process.env): string {
    const dedicated = env[PUBLIC_GUESSER_GUEST_SECRET_ENV];
    const fallback = env.AUTH_SECRET;
    const secret =
        typeof dedicated === "string" && dedicated.length >= 16
            ? dedicated
            : typeof fallback === "string" && fallback.length >= 16
              ? fallback
              : null;
    if (secret) return secret;
    if (env.NODE_ENV === "production") {
        throw new Error(
            `${PUBLIC_GUESSER_GUEST_SECRET_ENV} ou AUTH_SECRET (>= 16 caractères) requis pour l'identité invité publique`,
        );
    }
    return PUBLIC_GUESSER_DEV_GUEST_SECRET_FALLBACK;
}

export interface PublicGuestIdentityPayload {
    guestId: string;
    pseudo: string;
    exp: number;
}

export interface PublicGuestIdentity {
    guestId: string;
    pseudo: string;
}

const TOKEN_VERSION = "g1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_CIPHERTEXT_BYTES = 512;

function deriveGuestKey(secret: string): Buffer {
    return createHash("sha256").update(`sigilos:public-guesser-guest:${secret}`).digest();
}

export function sealPublicGuestCookie(
    identity: PublicGuestIdentity,
    now: number = Date.now(),
    ttlSeconds: number = PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS,
    secret: string = getPublicGuesserGuestSecret(),
): string {
    if (!isValidPublicGuestId(identity.guestId)) {
        throw new Error("guestId invalide");
    }
    const pseudo = validatePublicGuestPseudo(identity.pseudo);
    if (!pseudo.ok) {
        throw new Error("pseudo invité invalide");
    }
    const safeTtl = Number.isFinite(ttlSeconds)
        ? Math.max(60, Math.min(Math.trunc(ttlSeconds), 365 * 24 * 3600))
        : PUBLIC_GUESSER_GUEST_COOKIE_TTL_SECONDS;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", deriveGuestKey(secret), iv);
    const payload = JSON.stringify({
        guestId: identity.guestId,
        pseudo: pseudo.value,
        exp: now + safeTtl * 1000,
    });
    const encrypted = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${TOKEN_VERSION}.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

/** Fail-closed : jeton absent, falsifié, expiré ou secret indisponible ⇒ `null`. */
export function openPublicGuestCookie(
    token: unknown,
    now: number = Date.now(),
    secret?: string,
): PublicGuestIdentity | null {
    try {
        const keySecret = secret ?? getPublicGuesserGuestSecret();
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
        const decipher = createDecipheriv("aes-256-gcm", deriveGuestKey(keySecret), iv);
        decipher.setAuthTag(tag);
        const raw = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
        const parsed = JSON.parse(raw) as Partial<PublicGuestIdentityPayload>;
        if (!isValidPublicGuestId(parsed.guestId)) return null;
        if (typeof parsed.exp !== "number" || !Number.isFinite(parsed.exp) || parsed.exp <= now) {
            return null;
        }
        const pseudo = validatePublicGuestPseudo(parsed.pseudo);
        if (!pseudo.ok) return null;
        return { guestId: parsed.guestId, pseudo: pseudo.value };
    } catch {
        return null;
    }
}

/** Extrait et vérifie le cookie invité d'un en-tête `Cookie` (handshake WS / action). */
export function readPublicGuestCookieFromHeader(
    cookieHeader: string | null | undefined,
    now: number = Date.now(),
): PublicGuestIdentity | null {
    if (!cookieHeader) return null;
    for (const part of cookieHeader.split(";")) {
        const separator = part.indexOf("=");
        if (separator === -1) continue;
        const name = part.slice(0, separator).trim();
        if (name !== PUBLIC_GUESSER_GUEST_COOKIE) continue;
        const rawValue = part.slice(separator + 1).trim();
        let value = rawValue;
        try {
            value = decodeURIComponent(rawValue);
        } catch {
            value = rawValue;
        }
        return openPublicGuestCookie(value, now);
    }
    return null;
}
