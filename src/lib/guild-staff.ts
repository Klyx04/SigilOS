/**
 * État-major de la guilde — résolution des pseudos texte vers les membres Discord.
 *
 * La présentation stocke des pseudos (`presentationFounder`, `presentationCoLeaders`,
 * `presentationTeam`). Pour afficher leur avatar Discord sans migration, on rapproche
 * chaque pseudo du roster (pseudo Dofus, surnom Discord, nom de compte). Un pseudo
 * inconnu reste sans avatar : le composant affiche les initiales, jamais un faux.
 */

export type StaffDirectoryMember = {
    pseudoDofus?: string | null;
    discordNickname?: string | null;
    user?: { name?: string | null; image?: string | null } | null;
};

export type ResolvedStaffMember = {
    name: string;
    image: string | null;
};

/** Normalise un pseudo : sans suffixe `(LEAD)`/`[STAFF]`, sans accents, minuscule, alphanumérique. */
export function normalizeStaffName(raw: string | null | undefined): string {
    if (typeof raw !== "string") return "";
    return raw
        .replace(/\([^)]*\)/g, " ")
        .replace(/\[[^\]]*\]/g, " ")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/**
 * Associe chaque pseudo de l'état-major à un membre du roster.
 * Clé du résultat = pseudo d'origine (tel que stocké dans la présentation).
 */
export function resolveStaffDirectory(
    staffNames: readonly (string | null | undefined)[],
    members: readonly StaffDirectoryMember[],
): Record<string, ResolvedStaffMember> {
    const byKey = new Map<string, ResolvedStaffMember>();
    for (const member of members) {
        const display = member.pseudoDofus || member.discordNickname || member.user?.name || "";
        const image = member.user?.image ?? null;
        if (!display && !image) continue;
        const candidates = [member.pseudoDofus, member.discordNickname, member.user?.name]
            .map((value) => normalizeStaffName(value))
            .filter(Boolean);
        for (const key of candidates) {
            if (!byKey.has(key)) {
                byKey.set(key, { name: display || key, image });
            }
        }
    }

    const out: Record<string, ResolvedStaffMember> = {};
    for (const name of staffNames) {
        if (typeof name !== "string" || !name.trim()) continue;
        const key = normalizeStaffName(name);
        const found = key ? byKey.get(key) : undefined;
        if (found) out[name] = found;
    }
    return out;
}

/** Initiales de repli (2 caractères max) pour un pseudo sans avatar. */
export function staffInitials(name: string): string {
    const clean = (name || "").replace(/\([^)]*\)/g, "").replace(/\[[^\]]*\]/g, "").trim();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
