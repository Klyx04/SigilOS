/**
 * Variantes d'alignement **hors série de cité** - règle pure.
 *
 * Mesure DofusNoobs (20/12/2026) : `710 La destinée` (Bontarien), `711 La fatalité`
 * (Brâkmarien) et `1316 La rivalité` (Neutre) sont trois versions exclusives d'une
 * même quête selon l'alignement, mais « n'ont strictement rien à voir avec les quêtes
 * d'alignement » (on peut continuer l'alignement 2 sans les faire).
 *
 * Elles portent `alignReq` pour que la route (`isSequenceOnRoute`) montre la bonne
 * version, ET ce tag pour être **exclues** de la numérotation `Ali N` et du compteur
 * de cité (`buildRushBranches`, `alignmentCountForCamp`, `findNextAlignmentCityQuest`).
 * Sans ce tag, `buildRushBranches` les comptait comme Ali 2 et décalait les 100/102
 * quêtes de cité d'un rang.
 */

export const RUSH_ALIGNMENT_VARIANT_TAG = "alignment_variant" as const;

export function alignmentVariantTag(): { type: typeof RUSH_ALIGNMENT_VARIANT_TAG } {
  return { type: RUSH_ALIGNMENT_VARIANT_TAG };
}

export function hasRushAlignmentVariantTag(
  seq: { activityTags?: unknown } | null | undefined
): boolean {
  const tags = Array.isArray(seq?.activityTags) ? seq.activityTags : [];
  return tags.some(
    (tag) =>
      Boolean(tag) &&
      typeof tag === "object" &&
      (tag as { type?: unknown }).type === RUSH_ALIGNMENT_VARIANT_TAG
  );
}
