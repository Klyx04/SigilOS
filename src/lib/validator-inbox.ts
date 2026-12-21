/**
 * Boîte de validation staff — périmètre unique et cadence de polling.
 *
 * Avant, l'affichage initial (`getValidatorStats`) et le rafraîchissement
 * (`getPendingValidationsCount`) ne testaient pas les mêmes permissions : un
 * gestionnaire de membres recevait des statistiques puis un « Forbidden » toutes
 * les 5 s. Les deux actions consomment désormais ce résolveur pur.
 */

export interface ValidatorInboxContextLike {
    isAuthenticated?: boolean;
    isMember?: boolean;
    canManageMissions?: boolean;
    canValidateMissions?: boolean;
    canManageMembers?: boolean;
}

export interface ValidatorInboxScope {
    allowed: boolean;
    missions: boolean;
    achievements: boolean;
    kamas: boolean;
    reactivations: boolean;
}

export function resolveValidatorInboxScope(user: ValidatorInboxContextLike): ValidatorInboxScope {
    const missions = !!user.canManageMissions || !!user.canValidateMissions;
    const staff = !!user.canManageMembers;
    // Le Centre de Validation ouvre les succès et les retours dès
    // `canValidateMissions` (MISSIONS_OFFICER) : un validateur missions doit
    // donc voir ces compteurs, comme un gestionnaire de membres.
    const achievements = missions || staff;
    const kamas = missions || staff;
    const reactivations = missions || staff;
    const allowed = !!user.isAuthenticated && !!user.isMember && (missions || staff);

    return { allowed, missions, achievements, kamas, reactivations };
}

/** 5 s quand il y a des demandes à traiter, 30 s quand la boîte est vide. */
export function validatorInboxPollMs(total: number): number {
    return Number.isFinite(total) && total > 0 ? 5_000 : 30_000;
}
