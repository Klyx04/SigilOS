/**
 * Règles pures du module Succès & Avis — « Je cherche » et comparaison de groupe.
 *
 * Aucun I/O ici : les actions serveur et les composants partagent ces règles.
 * Le TTL de 30 jours évite les recherches fantômes : un membre qui ne relance
 * pas son toggle disparaît des « recherches actives » sans perdre sa progression.
 */

export const SEEK_TTL_DAYS = 30;
export const SEEK_TTL_MS = SEEK_TTL_DAYS * 24 * 60 * 60 * 1000;

/** Date d'expiration d'une recherche active (maintenant + 30 jours). */
export function computeSeekExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + SEEK_TTL_MS);
}

/** Une recherche est-elle encore active à l'instant `now` ? */
export function isSeekActive(
  expiresAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!expiresAt) return false;
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() > now.getTime();
}

/**
 * Succès manquants **pour le groupe** : un succès est retenu dès qu'il manque à
 * AU MOINS UN des membres sélectionnés (union de leurs manquants). C'est la
 * lecture utile pour planifier une sortie : un membre qui a déjà tout validé ne
 * doit pas masquer les succès encore manquants aux autres.
 * Sans membre sélectionné, la réponse est vide (jamais « tout manquant »).
 */
export function computeCommonMissingAchievements<T extends { id: string }>(
  achievements: readonly T[],
  completedByProfile: Record<string, Iterable<string>>,
  profileIds: readonly string[]
): T[] {
  const uniqueIds = [...new Set(profileIds)];
  if (uniqueIds.length === 0) return [];
  const completedSets = uniqueIds.map((id) => new Set(completedByProfile[id] ?? []));
  return achievements.filter((achievement) =>
    completedSets.some((set) => !set.has(achievement.id))
  );
}

export type SuccesSeekFilter = "seeking" | "missing" | "completed";

export const SEEK_FILTER_LABELS: Record<SuccesSeekFilter, string> = {
  seeking: "En recherche",
  missing: "Non coché",
  completed: "Validé",
};

/** Filtre les membres d'un succès selon l'état demandé (pur, testable). */
export function filterAchievementMembers<
  T extends { id: string },
>(members: readonly T[], options: {
  filter: SuccesSeekFilter;
  completedIds: ReadonlySet<string>;
  seekingIds: ReadonlySet<string>;
}): T[] {
  const { filter, completedIds, seekingIds } = options;
  return members.filter((member) => {
    const done = completedIds.has(member.id);
    if (filter === "completed") return done;
    if (filter === "missing") return !done;
    return !done && seekingIds.has(member.id);
  });
}
