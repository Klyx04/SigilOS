/**
 * Mode vitrine du bandeau de statistiques — métrique de remplacement sans
 * requête supplémentaire (groupes actifs ou prochain rendez-vous déjà chargés).
 */
export interface VitrineMetric {
    value: string;
    label: string;
    detail?: string;
}

export function buildVitrineMetric(input: {
    activeGroupsCount: number;
    nextEventTitle?: string | null;
}): VitrineMetric {
    const raw = Number.isFinite(input.activeGroupsCount) ? Math.floor(input.activeGroupsCount) : 0;
    const count = Math.max(0, raw);
    const nextTitle = typeof input.nextEventTitle === "string" && input.nextEventTitle.trim()
        ? input.nextEventTitle.trim()
        : null;

    if (count > 0) {
        return {
            value: String(count),
            label: count > 1 ? "groupes actifs" : "groupe actif",
            detail: nextTitle ? `Prochain : ${nextTitle}` : undefined,
        };
    }
    if (nextTitle) {
        return { value: nextTitle, label: "prochain rendez-vous" };
    }
    return { value: "Aucun", label: "groupe actif" };
}
