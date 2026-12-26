/**
 * Règle pure — bénéficiaires des points de contribution à la clôture d'une run Songes.
 *
 * - Le leader peut valider les participants (y compris un membre ajouté hors-liste
 *   qui a réellement participé) ; le leader lui-même n'est jamais récompensé.
 * - Un staff non-leader (`GAME_OPERATIONS`) qui clôture à la place du leader est
 *   borné aux membres réels de la run et ne peut jamais se récompenser lui-même.
 */
export function resolveSongesClosureRewardProfileIds(input: {
  validatedProfileIds: readonly string[];
  leaderProfileId: string | null;
  staffClosure: boolean;
  actorProfileId?: string | null;
  runMemberProfileIds?: readonly string[];
}): string[] {
  const requested = [
    ...new Set(
      input.validatedProfileIds.filter(
        (id): id is string => typeof id === "string" && id.length > 0
      )
    ),
  ];
  if (!input.staffClosure) {
    return requested.filter((id) => id !== input.leaderProfileId);
  }
  const members = new Set(input.runMemberProfileIds ?? []);
  return requested.filter(
    (id) =>
      id !== input.leaderProfileId &&
      id !== input.actorProfileId &&
      members.has(id)
  );
}
