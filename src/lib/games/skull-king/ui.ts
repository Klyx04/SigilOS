/**
 * Règles d'interface pures du Roi des Crânes (testables sans DOM) :
 * libellé de validation de mise, confirmation de sortie et grille des sièges.
 */

export function bidSubmitLabel(bid: number | null): string {
    return bid === null ? "Choisis ta mise" : `Valider la mise ${bid}`;
}

export function isBidConfirmEnabled(bid: number | null, pending: boolean): boolean {
    return bid !== null && !pending;
}

export function shouldConfirmLeave(
    status: "LOBBY" | "IN_GAME" | null | undefined,
    phase: string | null | undefined,
): boolean {
    return status === "IN_GAME" && phase !== "GAME_END";
}

/** Colonnes de sièges adverses : au plus quatre en une rangée, sinon deux rangées. */
export function seatGridColumns(enemyCount: number): number {
    if (!Number.isFinite(enemyCount) || enemyCount <= 1) return 1;
    const count = Math.floor(enemyCount);
    if (count <= 4) return count;
    return Math.ceil(count / 2);
}
