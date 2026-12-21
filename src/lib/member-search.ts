/**
 * Recherche de membres par pseudo — règle pure partagée par les sélecteurs
 * d'inscription (ajout sur un post existant et création de post).
 *
 * Insensible à la casse et aux accents : « azi » retrouve « Azïnux », « ardamire »
 * retrouve « Ardamine ». Le détail (rôle, guilde…) participe aussi à la recherche.
 */

export interface MemberSearchable {
    name: string;
    detail?: string | null;
}

export function normalizeMemberSearch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

export function filterMembersBySearch<T extends MemberSearchable>(
    members: readonly T[],
    query: string
): T[] {
    const needle = normalizeMemberSearch(query);
    if (!needle) return [...members];
    return members.filter((member) =>
        normalizeMemberSearch(`${member.name} ${member.detail ?? ""}`).includes(needle)
    );
}
