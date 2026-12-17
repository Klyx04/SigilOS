/**
 * Avis de recherche ≤ niveau 120 — règles pures, aucune I/O.
 *
 * Pourquoi 120 : le Chasseur de primes (milice d'Amakna) donne 1 Primaton par avis
 * capturé de niveau ≤ 120, plafonné à 9 ; 3 Primatons = 1 fragment de la carte de
 * Cania, 3 fragments = la Carte de Cania (quête « Les bandits de Cania »).
 * Les coches partagent les tables du module Succès (`UserBountyCompletion` /
 * `PublicBountyCompletion`) : une seule source de vérité.
 */

export const RUSH_AVIS_MAX_LEVEL = 120;
export const RUSH_AVIS_PRIMATON_CAP = 9;
export const RUSH_AVIS_CANIA_QUEST_URL = "https://www.dofuspourlesnoobs.com/les-bandits-de-cania.html";
export const RUSH_AVIS_LOCAL_SUFFIX = "bounties";

export type RushAvisBounty = {
  id: string;
  name: string;
  level: number;
  zoneName: string | null;
  slug: string | null;
  imageUrl: string | null;
};

export type RushAvisDoneMember = {
  name: string;
  imageUrl?: string | null;
  classe?: string | null;
};

export type RushAvisDoneBy = Record<string, RushAvisDoneMember[]>;

export type RushAvisSummary = {
  total: number;
  done: number;
  primatons: number;
  fragments: number;
  remainingForNine: number;
};

/** Un avis compté pour les Primatons : niveau entier positif ≤ 120. */
export function isRushAvisLevel(level: number): boolean {
  return Number.isFinite(level) && level > 0 && level <= RUSH_AVIS_MAX_LEVEL;
}

/** Tri d'affichage : niveau croissant, puis nom français. */
export function sortRushAvisBounties<T extends { level: number; name: string }>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => a.level - b.level || a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
  );
}

/** Filtre ≤ 120 (et > 0) puis trie — appliqué côté serveur et côté UI. */
export function filterRushAvisBounties<T extends { level: number; name: string }>(rows: readonly T[]): T[] {
  return sortRushAvisBounties(rows.filter((row) => isRushAvisLevel(row.level)));
}

/**
 * Résumé de progression : avis faits parmi le catalogue, Primatons plafonnés à 9,
 * fragments de la carte de Cania (3 Primatons chacun, max 3).
 */
export function summarizeRushAvis(
  bounties: ReadonlyArray<{ id: string }>,
  checkedIds: Iterable<string>
): RushAvisSummary {
  const checked = new Set(checkedIds);
  let done = 0;
  for (const bounty of bounties) {
    if (checked.has(bounty.id)) done += 1;
  }
  const primatons = Math.min(done, RUSH_AVIS_PRIMATON_CAP);
  return {
    total: bounties.length,
    done,
    primatons,
    fragments: Math.floor(primatons / 3),
    remainingForNine: Math.max(0, RUSH_AVIS_PRIMATON_CAP - done),
  };
}

/** Lien vers la fiche publique de l'avis (`/boss/<slug|id>`). */
export function rushAvisFicheHref(bounty: Pick<RushAvisBounty, "id" | "slug">): string {
  const slug = typeof bounty.slug === "string" ? bounty.slug.trim() : "";
  return `/boss/${slug || bounty.id}`;
}

/**
 * Personnage local du guide public → slot Succès (`PRINCIPAL` ou pseudo de mule).
 * Une mule inconnue ou absente retombe sur le personnage principal.
 */
export function resolveRushAvisVisitorSlot(
  mules: ReadonlyArray<{ pseudo?: string | null }> | null | undefined,
  characterPseudo: string | null | undefined
): string {
  const target = typeof characterPseudo === "string" ? characterPseudo.trim().toLowerCase() : "";
  if (!target || !Array.isArray(mules)) return "PRINCIPAL";
  const hit = mules.find(
    (mule) => typeof mule?.pseudo === "string" && mule.pseudo.trim().toLowerCase() === target
  );
  return hit?.pseudo?.trim() || "PRINCIPAL";
}

/** Clé localStorage des avis invités : même préfixe que la progression du personnage. */
export function rushAvisLocalKey(prefix: string): string {
  return `${prefix}${RUSH_AVIS_LOCAL_SUFFIX}`;
}

/** Lit une liste d'identifiants d'avis depuis le JSON local (borné, dédupliqué, tolérant). */
export function parseRushAvisLocalChecks(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== "string") continue;
      const id = item.trim().slice(0, 64);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
      if (out.length >= 200) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function toggleRushAvisLocalId(ids: readonly string[], bountyId: string): string[] {
  const next = new Set(ids);
  if (next.has(bountyId)) next.delete(bountyId);
  else next.add(bountyId);
  return [...next];
}

export function readRushAvisLocalChecks(prefix: string): string[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return parseRushAvisLocalChecks(localStorage.getItem(rushAvisLocalKey(prefix)));
  } catch {
    return [];
  }
}

export function writeRushAvisLocalChecks(prefix: string, ids: readonly string[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(rushAvisLocalKey(prefix), JSON.stringify(ids));
  } catch {
    /* stockage indisponible : l'état reste en mémoire pour la session */
  }
}
