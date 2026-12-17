"use server";

/**
 * Guide public du Rush — couture serveur des avis de recherche ≤ 120.
 *
 * Même raison que les autres coutures : le composant client public n'importe aucun code
 * `@/server/` (verrou `rush-public-parity`). Les gardes (session, Zod, rate limit,
 * cible `isBountyMonster`) vivent dans `src/server/rush-avis.ts` et
 * `togglePublicBounty` (module Succès déjà audité).
 */

import { loadPublicRushAvisOverview, loadRushAvisCatalog } from "@/server/rush-avis";
import { togglePublicBounty } from "@/server/actions/public-profile-actions";

export async function loadPublicRushAvisCatalog() {
  try {
    return { success: true as const, bounties: await loadRushAvisCatalog() };
  } catch {
    return { success: false as const, error: "Impossible de charger les avis de recherche." };
  }
}

export async function loadMyRushAvis(characterSlot?: string) {
  return loadPublicRushAvisOverview(characterSlot);
}

export async function toggleMyRushAvis(raw: unknown) {
  return togglePublicBounty(raw);
}
