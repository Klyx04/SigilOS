/**
 * Règles pures du module Succès & Avis — « Je cherche » et comparaison de groupe.
 *
 * Aucun I/O ici : les actions serveur et les composants partagent ces règles.
 *
 * Décision produit du 27/12/2026 : « Je cherche » est **sans expiration** (plus de TTL 30 jours).
 * Zéro migration : la colonne `expiresAt` reste non nullable et reçoit une sentinelle lointaine ;
 * les lectures ne filtrent plus sur la date (les anciennes lignes à 30 jours restent actives).
 */
import { resolveDofusClassId } from "@/lib/dofus-assets";

export const SEEK_INDEFINITE_EXPIRY_ISO = "9999-12-31T23:59:59.999Z";

/** Date d'expiration d'une recherche active : sentinelle indéfinie. */
export function computeSeekExpiry(_now: Date = new Date()): Date {
  return new Date(SEEK_INDEFINITE_EXPIRY_ISO);
}

/** Une recherche valide est active sans limite de durée (les lignes historiques aussi). */
export function isSeekActive(
  expiresAt: Date | string | null | undefined,
  _now: Date = new Date()
): boolean {
  if (!expiresAt) return false;
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  return !Number.isNaN(date.getTime());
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

/** Filtre les membres par classe (id `cra` ou libellé `Cra`, insensible casse/accents). */
export function filterMembersByClass<T extends { classe?: string | null }>(
  members: readonly T[],
  classe: string | null | undefined
): T[] {
  const wantedRaw = String(classe ?? "").trim();
  if (!wantedRaw) return [...members];
  const wantedId = resolveDofusClassId(wantedRaw);
  const wantedNorm = wantedRaw.toLowerCase();
  return members.filter((member) => {
    const value = String(member.classe ?? "").trim();
    if (!value) return false;
    if (wantedId && resolveDofusClassId(value) === wantedId) return true;
    return value.toLowerCase() === wantedNorm;
  });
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
