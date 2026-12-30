/**
 * Portrait d'un PNJ — règle **pure** (aucun IO, testée unitairement).
 *
 * Le client ne contient aucun PNG de PNJ, mais chaque PNJ porte un `look` que le
 * renderer Ankama transforme en portrait, généré hors ligne par l'outil privé et
 * servi depuis le volume local `/api/assets-dofus/npcs/<id>` (pack F7). Présent
 * ⇒ affiché, absent (404) ⇒ repli nom seul de `NpcBadge` (jamais d'image cassée).
 */

export interface NpcRef {
    id: number | null;
    name: string | null;
    /** Image importée en God (prioritaire sur la convention dans `NpcBadge`). */
    imageUrl: string | null;
}

/** Chemin du portrait local — `null` si l'id n'est pas exploitable. */
export function npcPortraitUrl(npcId: unknown): string | null {
    const id = Math.floor(Number(npcId));
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return `/api/assets-dofus/npcs/${id}`;
}

/**
 * Référence PNJ d'une entrée de quête (champs God : `npcName` + `npcId` et
 * `npcImageUrl` glissés dans `requirements`, sans migration —
 * `requirements: z.any()`).
 *
 * Lecture résiliente : le nom est lu depuis la colonne `npcName`, avec repli
 * sur `requirements.npc` (les saisies historiques n'écrivaient que
 * `requirements`, la colonne restait vide — sans ce repli le donneur
 * disparaîtrait après la suppression du faux badge « Prérequis: … »).
 */
export function extractNpcRef(
    entry: { npcName?: unknown; requirements?: unknown } | null | undefined,
): NpcRef {
    const rawName = typeof entry?.npcName === "string" && entry.npcName.trim() !== ""
        ? entry.npcName.trim()
        : null;
    const req = entry?.requirements as { npcId?: unknown; npcImageUrl?: unknown; npc?: unknown } | null | undefined;
    const legacyName = typeof req?.npc === "string" && req.npc.trim() !== ""
        ? req.npc.trim()
        : null;
    const name = rawName ?? legacyName;
    const fromId = Math.floor(Number(req?.npcId));
    const id = Number.isSafeInteger(fromId) && fromId > 0 ? fromId : null;
    const imageUrl = typeof req?.npcImageUrl === "string" && req.npcImageUrl.trim() !== ""
        ? req.npcImageUrl.trim()
        : null;
    return { id, name, imageUrl };
}
