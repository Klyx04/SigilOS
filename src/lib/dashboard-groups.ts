/**
 * Dashboard — titres lisibles des groupes (DJ/Quêtes/Songes) et droit de renommage.
 *
 * Mesure du 27/12/2026 : un post DJ sans donjon (supprimé) ou sans nom de quête
 * s'affichait « Groupe sans nom » sur le dashboard. Règle unique : jamais de
 * titre vide, un repli explicite par type, et un titre personnalisé prioritaire.
 */

export type GroupTitleInput = {
    type?: string | null;
    title?: string | null;
    questName?: string | null;
    dungeonName?: string | null;
    dungeonNames?: readonly (string | null | undefined)[] | null;
    defiName?: string | null;
    titanName?: string | null;
    customTitle?: string | null;
};

function clean(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

export function resolveGroupTitle(input: GroupTitleInput): string {
    const custom = clean(input.customTitle);
    if (custom) return custom;

    const type = (input.type ?? "").toUpperCase();
    if (type === "DREAM") return clean(input.title) || "Songes";

    const dungeonNames = (input.dungeonNames ?? []).map((name) => clean(name)).filter(Boolean);
    if (type === "DUNGEON") {
        if (dungeonNames.length > 1) return dungeonNames.join(" + ");
        return dungeonNames[0] || clean(input.dungeonName) || clean(input.questName) || "Donjon inconnu";
    }

    if (type === "QUEST") {
        return clean(input.questName) || clean(input.defiName) || clean(input.titanName) || "Quête sans titre";
    }

    return (
        clean(input.title) ||
        clean(input.questName) ||
        clean(input.dungeonName) ||
        dungeonNames[0] ||
        "Groupe sans titre"
    );
}

export function canRenameDjGroup(input: {
    actorProfileId?: string | null;
    authorProfileId?: string | null;
    isStaff: boolean;
}): boolean {
    if (input.isStaff) return true;
    const actor = clean(input.actorProfileId);
    const author = clean(input.authorProfileId);
    return Boolean(actor && author && actor === author);
}
