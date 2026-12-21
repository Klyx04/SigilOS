"use server";

/**
 * Guide public du Rush — couture des actions « rush multi-compte ».
 * Le composant client public n'importe aucun code `@/server/` (verrou parité) :
 * l'implémentation gardée (session, consentement, rate limit) vit dans `src/server/public-rush-multi.ts`.
 */

import {
  clearPublicRushMulti,
  savePublicRushMulti,
  switchPublicRushMultiActive,
  type PublicRushMultiResult,
} from "@/server/public-rush-multi";

export async function saveMyRushMulti(raw: unknown): Promise<PublicRushMultiResult> {
  return savePublicRushMulti(raw);
}

export async function switchMyRushMultiActive(raw: unknown): Promise<PublicRushMultiResult> {
  return switchPublicRushMultiActive(raw);
}

export async function clearMyRushMulti(): Promise<PublicRushMultiResult> {
  return clearPublicRushMulti();
}
