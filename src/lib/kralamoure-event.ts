/**
 * Compteur de participants d'un événement Kralamoure — **source unique** pour
 * le header, la carte, l'agenda et la fiche. La métadonnée `metamobParticipantsCount`
 * fait foi ; à défaut on retombe sur la longueur de la liste mise en cache
 * (`metamobParticipants`), puis sur 0. Jamais deux règles divergentes.
 */
export function kralamoureParticipantsCount(metadata: unknown): number {
    const meta = metadata as
        | { metamobParticipantsCount?: unknown; metamobParticipants?: unknown }
        | null
        | undefined;
    if (
        typeof meta?.metamobParticipantsCount === "number" &&
        Number.isFinite(meta.metamobParticipantsCount)
    ) {
        return Math.max(0, Math.trunc(meta.metamobParticipantsCount));
    }
    if (Array.isArray(meta?.metamobParticipants)) return meta.metamobParticipants.length;
    return 0;
}
