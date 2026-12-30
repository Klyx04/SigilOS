const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

/** Valide un identifiant de salon reçu depuis un paramètre d'URL. */
export function sanitizeRoomParam(value: unknown): string | null {
    if (Array.isArray(value)) return sanitizeRoomParam(value[0]);
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return ROOM_ID_PATTERN.test(trimmed) ? trimmed : null;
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
