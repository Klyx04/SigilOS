/**
 * Rush — identité d'un **personnage** dans les vues membres (interne et public).
 *
 * Une seule règle pour retrouver la classe d'un personnage à partir du profil
 * (`UserProfile` ou `PublicProfile` : `classe` pour le principal, `altPseudos` pour
 * les mules), quel que soit le format de l'emplacement (`PRINCIPAL`, pseudo, ou slug
 * `<pseudo>-<serveur>` côté public). Aucune I/O.
 */

type ProfileLike = {
    classe?: string | null;
    altPseudos?: unknown;
} | null | undefined;

function clean(value: unknown, max = 40): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed.slice(0, max) : null;
}

function normalize(value: string): string {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * Classe déclarée du personnage désigné par `slot` (et éventuellement `characterName`).
 * Principal → `profile.classe` ; mule → `classe` de l'entrée `altPseudos` correspondante.
 * Fail-closed : `null` si rien ne correspond (jamais une classe inventée).
 */
export function resolveCharacterClass(
    profile: ProfileLike,
    slot: string | null | undefined,
    characterName?: string | null
): string | null {
    if (!profile) return null;
    const normalizedSlot = clean(slot);
    const isPrincipal = !normalizedSlot || normalizedSlot.toUpperCase() === "PRINCIPAL";
    if (isPrincipal) return clean(profile.classe);
    const alts = Array.isArray(profile.altPseudos) ? profile.altPseudos : [];
    const candidates = [characterName, normalizedSlot]
        .map((value) => clean(value))
        .filter((value): value is string => !!value);
    for (const candidate of candidates) {
        const needle = normalize(candidate);
        const mule = alts.find(
            (entry) =>
                entry &&
                typeof entry === "object" &&
                typeof (entry as { pseudo?: unknown }).pseudo === "string" &&
                normalize((entry as { pseudo: string }).pseudo) === needle
        ) as { classe?: unknown } | undefined;
        if (mule) return clean(mule.classe);
    }
    return null;
}
