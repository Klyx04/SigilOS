'use client'

import { MISSION_CATEGORY_IMAGES } from "@/lib/mission-category-images";

/**
 * Shared Mission Category Configuration
 * Used by both MissionCard and MissionEditor for consistent theming.
 *
 * 🎨 DA (règle `docs/RULES.md` § UI) : **aucune palette en dur**. Les six catégories
 * s'appuient uniquement sur les tokens sémantiques (`danger`, `success`, `warning`,
 * `info`) ; l'accent d'action de l'écran (sélection, bouton principal) reste `warning`.
 * `glowColor` a été retiré : lu nulle part, et une ombre colorée est un motif interdit.
 * Les icônes de catégorie sont les **assets Dofus réels** (`MISSION_CATEGORY_IMAGES`),
 * rendues par `MissionCategoryIcon` — plus de glyphes Lucide génériques.
 */

export const MISSION_CATEGORIES = ["DONJON", "REGULATION", "ANOMALIE", "SONGES", "EXPEDITION", "EVENT"] as const;

export type MissionCategoryType = typeof MISSION_CATEGORIES[number];

export const CATEGORY_CONFIG: Record<MissionCategoryType, {
    iconSrc: string;
    color: string;
    bgColor: string;
    borderColor: string;
    label: string;
}> = {
    DONJON: {
        iconSrc: MISSION_CATEGORY_IMAGES.DONJON,
        color: "text-danger",
        bgColor: "bg-danger/10",
        borderColor: "border-danger/25",
        label: "Donjon"
    },
    REGULATION: {
        iconSrc: MISSION_CATEGORY_IMAGES.REGULATION,
        color: "text-success",
        bgColor: "bg-success/10",
        borderColor: "border-success/25",
        label: "Régulation"
    },
    ANOMALIE: {
        iconSrc: MISSION_CATEGORY_IMAGES.ANOMALIE,
        color: "text-warning",
        bgColor: "bg-warning/10",
        borderColor: "border-warning/25",
        label: "Anomalie"
    },
    SONGES: {
        iconSrc: MISSION_CATEGORY_IMAGES.SONGES,
        color: "text-info",
        bgColor: "bg-info/10",
        borderColor: "border-info/25",
        label: "Songes"
    },
    EXPEDITION: {
        iconSrc: MISSION_CATEGORY_IMAGES.EXPEDITION,
        color: "text-info",
        bgColor: "bg-info/10",
        borderColor: "border-info/25",
        label: "Expédition"
    },
    EVENT: {
        iconSrc: MISSION_CATEGORY_IMAGES.EVENT,
        color: "text-warning",
        bgColor: "bg-warning/10",
        borderColor: "border-warning/25",
        label: "Événement"
    }
};
