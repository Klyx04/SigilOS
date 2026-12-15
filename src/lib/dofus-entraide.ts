/**
 * Entraide Dofus (L6) — regroupement pur des membres par étape en cours.
 *
 * On ne rejoue pas la progression Rush ici : l'onglet Avancement guilde sert à
 * voir **qui bloque sur quelle quête Dofus** et à lancer une sortie. Les données
 * viennent de `getGuildDofusStats` (PlayerDofusProgress + PlayerDofusQuestProgress
 * en statut IN_PROGRESS pour le personnage principal).
 */
export type EntraideMemberProgress = {
    profileId: string;
    pseudo: string;
    image: string | null;
    percent: number;
    isObtained: boolean;
    currentQuestNames?: string[];
};

export type EntraideDofusStat = {
    dofusId: string;
    slug: string;
    name: string;
    nameShort: string;
    imageUrl: string | null;
    color?: string | null;
    filterCategory?: string;
    totalMembers: number;
    obtainedCount: number;
    obtainedPercent: number;
    membersProgress: EntraideMemberProgress[];
};

export type EntraideStepGroup = {
    step: string;
    members: EntraideMemberProgress[];
};

export const UNKNOWN_STEP = "Étape non précisée";

export function groupDofusMembersByStep(
    members: ReadonlyArray<EntraideMemberProgress>
): EntraideStepGroup[] {
    const groups = new Map<string, EntraideMemberProgress[]>();
    for (const member of members) {
        if (member.isObtained) continue;
        const step = member.currentQuestNames?.find((name) => name.trim())?.trim() || UNKNOWN_STEP;
        const list = groups.get(step);
        if (list) list.push(member);
        else groups.set(step, [member]);
    }
    return [...groups.entries()]
        .map(([step, list]) => ({
            step,
            members: [...list].sort((a, b) => b.percent - a.percent || a.pseudo.localeCompare(b.pseudo, "fr")),
        }))
        .sort((a, b) => b.members.length - a.members.length || a.step.localeCompare(b.step, "fr"));
}

export type EntraideDofusCard = EntraideDofusStat & {
    inProgressCount: number;
    obtainedMembers: EntraideMemberProgress[];
    stepGroups: EntraideStepGroup[];
    topStep: EntraideStepGroup | null;
};

export function buildEntraideCards(stats: ReadonlyArray<EntraideDofusStat>): EntraideDofusCard[] {
    return stats.map((stat) => {
        const inProgress = stat.membersProgress.filter((member) => !member.isObtained);
        const stepGroups = groupDofusMembersByStep(inProgress);
        return {
            ...stat,
            inProgressCount: inProgress.length,
            obtainedMembers: stat.membersProgress.filter((member) => member.isObtained),
            stepGroups,
            topStep: stepGroups[0] ?? null,
        };
    });
}

export function countActiveDofusMembers(cards: ReadonlyArray<EntraideDofusCard>): number {
    const profiles = new Set<string>();
    for (const card of cards) {
        for (const member of card.membersProgress) {
            if (member.isObtained || member.percent > 0) profiles.add(member.profileId);
        }
    }
    return profiles.size;
}
