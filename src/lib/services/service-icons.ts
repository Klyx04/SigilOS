/**
 * Icônes officielles Dofus du module Services — source unique partagée par
 * l'UI (formulaire, cartes, contact) et les embeds (via le catalogue d'emojis
 * d'application Discord). Aucun glyphe générique ni visuel IA pour une catégorie.
 *
 * Fichier pur (aucun import serveur) : utilisable côté client et côté tests.
 */

/** Asset local par catégorie de service (chemins servis depuis `public/`). */
export const SERVICE_CATEGORY_ICONS: Record<string, string> = {
    PASSAGE_DONJON: "/assets/dofus-ui/pictos/donjon.png",
    FORGEMAGIE: "/assets/dofus/game-icons/hammer.png",
    METIER: "/assets/dofus-ui/pictos/metier.png",
    PACK: "/assets/dofus/game-icons/petsmount.png",
    COMBAT_QUETE: "/assets/dofus/icons/crossedSwords.png",
    QUETE: "/assets/dofus/icons/quests.png",
    OCRE: "/assets/icons/ocre.png",
    TUTORAT: "/assets/dofus-ui/pictos/plusieurs-personnes.png",
    AUTRE: "/assets/dofus-ui/pictos/etape.png",
};

export function serviceCategoryIconPath(category: string | null | undefined): string {
    return (category && SERVICE_CATEGORY_ICONS[category]) || SERVICE_CATEGORY_ICONS.PASSAGE_DONJON;
}

/** Icônes officielles des montures de la Quête Ocre. */
export const OCRE_PACK_ICONS = {
    boss: "/assets/dofus/icons/boss.png",
    archi: "/assets/dofus/icons/archimonster.png",
} as const;

/**
 * Icônes d'un pack Ocre d'après son libellé (« Pack Boss », « Pack Archi »,
 * « Pack Boss + Archi »). Un libellé libre inconnu ne fabrique aucune icône.
 */
export function serviceOcrePackIconPaths(packLabel: string | null | undefined): string[] {
    const key = (packLabel || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    if (!key) return [];
    const out: string[] = [];
    if (key.includes("boss")) out.push(OCRE_PACK_ICONS.boss);
    if (key.includes("archi")) out.push(OCRE_PACK_ICONS.archi);
    return out;
}
