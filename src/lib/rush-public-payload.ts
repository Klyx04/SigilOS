/**
 * Projection pure et sans perte fonctionnelle du guide Rush Sylvestre
 * avant sérialisation RSC vers le client public (`/guides/rush-sylvestre`).
 *
 * Retire uniquement :
 * - les horodatages purement techniques (`createdAt`, `updatedAt`), jamais lus côté client ;
 * - les propriétés `null`, `undefined` ou chaînes vides `""` (les `false`, `0` et `[]` sont conservés) ;
 * - `seq.dungeon` lorsqu'un tableau `seq.dungeons` non vide est déjà présent.
 *
 * Préserve volontairement `activityTags[].monsters` car `RushTagBadge` lit
 * `monster.slug` (lien `/bestiaire/[slug]`) et `monster.monsterId` (miniature).
 */

const DROPPED_KEYS = new Set(["createdAt", "updatedAt"]);

function stripEmptyFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripEmptyFields);
  }
  if (!value || typeof value !== "object" || value instanceof Date) {
    return value;
  }
  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (DROPPED_KEYS.has(key)) continue;
    if (entry === null || entry === undefined || entry === "") continue;
    out[key] = stripEmptyFields(entry);
  }
  return out;
}

export function compactPublicRushGuide<T extends Record<string, unknown>>(guide: T): T {
  const compacted = stripEmptyFields(guide) as T;
  const milestones = compacted.milestones;

  if (Array.isArray(milestones)) {
    for (const ms of milestones) {
      if (!ms || typeof ms !== "object") continue;
      const sequences = (ms as Record<string, unknown>).sequences;
      if (!Array.isArray(sequences)) continue;
      for (const seq of sequences) {
        if (!seq || typeof seq !== "object") continue;
        const seqRecord = seq as Record<string, unknown>;
        if (Array.isArray(seqRecord.dungeons) && seqRecord.dungeons.length > 0 && "dungeon" in seqRecord) {
          delete seqRecord.dungeon;
        }
      }
    }
  }

  return compacted;
}
