import { GameIcon } from "@/components/shared/game-icon";
import { cn } from "@/lib/utils";
import { MISSION_CATEGORY_IMAGES } from "@/lib/mission-category-images";
import type { MissionCategory } from "@prisma/client";

/** Picto réel « toutes les missions » (carnet de quêtes Dofus). */
export const MISSION_ALL_ICON = "/assets/icons/icone-quete.png";

/**
 * Pictogramme **réel Dofus** d'une catégorie de mission — source unique pour
 * l'éditeur, la recherche, les cartes, le calendrier et les filtres.
 * Aucun glyphe générique, aucun emoji, aucune image générée.
 */
export function MissionCategoryIcon({
    category,
    className,
}: {
    category: MissionCategory | "ALL";
    className?: string;
}) {
    const src = category === "ALL"
        ? MISSION_ALL_ICON
        : MISSION_CATEGORY_IMAGES[category] ?? MISSION_CATEGORY_IMAGES.EVENT;

    return <GameIcon src={src} className={cn("object-contain select-none", className ?? "h-4 w-4")} />;
}
