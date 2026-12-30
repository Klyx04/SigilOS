const ROOM_ID_PATTERN = /^[A-Za-z0-9_:-]{3,100}$/;
const PUBLIC_ROOM_PATTERN = /^public:[A-Z0-9]{4,12}$/;

/** Valide un identifiant de salon reçu depuis un paramètre d'URL (guilde ou `public:<CODE>`). */
export function sanitizeRoomParam(value: unknown): string | null {
    if (Array.isArray(value)) return sanitizeRoomParam(value[0]);
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return ROOM_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/** Normalise une saisie de code public (`abc123` → `public:ABC123`) sans jamais inventer de préfixe guilde. */
export function normalizePublicRoomCode(value: unknown): string | null {
    const safe = sanitizeRoomParam(value);
    if (!safe) return null;
    const upper = safe.toUpperCase();
    const candidate = upper.startsWith("PUBLIC:") ? `public:${upper.slice(7)}` : `public:${upper}`;
    return PUBLIC_ROOM_PATTERN.test(candidate) ? candidate : null;
}

/** Construit le lien de partage d'un salon public Sigil-Guesser. */
export function buildPublicGuesserRoomShareUrl(origin: string, roomId: string): string {
    const safeRoom = sanitizeRoomParam(roomId);
    if (!safeRoom || !PUBLIC_ROOM_PATTERN.test(safeRoom)) {
        throw new Error("Identifiant de salon public invalide");
    }
    const base = origin.replace(/\/+$/, "");
    return `${base}/sigil-guesser?room=${encodeURIComponent(safeRoom)}`;
}

/** Lit un drapeau booléen d'URL (`?spectate=true`). */
export function isSpectateParam(value: unknown): boolean {
    if (Array.isArray(value)) return isSpectateParam(value[0]);
    return typeof value === "string" && (value === "true" || value === "1");
}

/** Construit le lien de partage d'un salon Sigil-Guesser. */
export function buildGuesserRoomShareUrl(origin: string, guildId: string, roomId: string): string {
    const safeRoom = sanitizeRoomParam(roomId);
    if (!safeRoom) throw new Error("Identifiant de salon invalide");
    const base = origin.replace(/\/+$/, "");
    return `${base}/dashboard/${encodeURIComponent(guildId)}/mini-jeux?room=${encodeURIComponent(safeRoom)}`;
}
