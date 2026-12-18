/**
 * Missions — **référentiel d'images par catégorie** (source unique, pure).
 *
 * Pourquoi ce fichier existe (mesure du 15/10/2026) : le même tableau existait **deux fois**
 * dans les composants (`calendar/mission-picker.tsx:16` et `calendar/event-detail-modal.tsx:120`),
 * chacun avec son propre `fallbackImage` par catégorie. Un troisième exemplaire allait naître
 * avec l'icône des notifications — on l'extrait ici, et les deux écrans le consomment désormais.
 *
 * Les chemins sont des **assets locaux du jeu** (aucune URL distante, aucune image inventée) :
 * ils passent tels quels le garde `sanitizeNotificationImageUrl` quand ils partent dans une
 * notification.
 *
 * Importable côté client **comme** côté serveur : `import type` seul, aucun accès base.
 */

import type { MissionCategory } from "@prisma/client";

/**
 * Image d'une catégorie de mission (picto de repli quand aucun visuel précis n'existe).
 * **Assets Dofus réels uniquement** (aucune bannière générée) — un seul référentiel
 * pour les cartes, l'éditeur, le calendrier et les notifications.
 */
export const MISSION_CATEGORY_IMAGES: Record<MissionCategory, string> = {
    DONJON: "/assets/dofus-ui/pictos/donjon.png",
    REGULATION: "/assets/dofus-ui/pictos/combat-plusieurs.png",
    // Spirale réelle du client Dofus 3.8 (`uidarkstone_assets_all` → `icon_anomaly`),
    // remplace le portail `ano1.png` qui est l'illustration de mission, pas la catégorie.
    ANOMALIE: "/assets/dofus-ui/pictos/anomalie.png",
    SONGES: "/assets/dofus-ui/pictos/songes.png",
    EXPEDITION: "/assets/dofus/game-icons/zaap.png",
    EVENT: "/assets/dofus/game-icons/star-filled.png",
};

/**
 * Image d'une catégorie, robuste à une valeur inconnue : `null` plutôt qu'un chemin inventé
 * (fail-closed — une catégorie ajoutée demain ne doit pas produire une image cassée).
 */
export function missionCategoryImage(category: unknown): string | null {
    if (typeof category !== "string") return null;
    return MISSION_CATEGORY_IMAGES[category as MissionCategory] ?? null;
}
