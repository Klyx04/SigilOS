import fs from "node:fs";
import path from "node:path";

/** Pictogramme local de repli quand une icône d'objet n'est pas encore dans le volume. */
export const FALLBACK_ITEM_ICON_URL = "/assets/dofus/game-icons/dofus.png";

function defaultHasLocalItemIcon(ankamaId: number): boolean {
    try {
        return fs.existsSync(
            path.join(process.cwd(), "public", "uploads", "assets-dofus", "items", `${ankamaId}.webp`),
        );
    } catch {
        return false;
    }
}

/**
 * URL d'icône d'objet sans aucun 404 navigateur :
 * - fichier local présent → WebP statique versionné (`?v=`) servi directement ;
 * - fichier absent → pictogramme local de repli (200, jamais de requête proxy lente).
 *
 * La vérification d'existence est injectable pour les tests.
 */
export function resolveLocalItemIconUrl(
    ankamaId: number,
    updatedAt?: Date | string | null,
    hasLocalIcon: (ankamaId: number) => boolean = defaultHasLocalItemIcon,
): string {
    if (!Number.isInteger(ankamaId) || ankamaId <= 0 || !hasLocalIcon(ankamaId)) {
        return FALLBACK_ITEM_ICON_URL;
    }
    const version = updatedAt ? new Date(updatedAt).getTime() : NaN;
    return `/uploads/assets-dofus/items/${ankamaId}.webp${Number.isFinite(version) ? `?v=${version}` : ""}`;
}
