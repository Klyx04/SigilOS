import { FileText, type LucideIcon } from "lucide-react";

/**
 * Métadonnée d'un document — **assets Dofus réels** (`public/assets/dofus/...`)
 * par slug et par catégorie. Un écran de doc doit identifier son sujet d'un coup
 * d'œil avec les pictos du produit, pas avec une rangée de glyphes génériques.
 *
 * Le repli `icon` (Lucide) reste disponible pour les slugs inconnus : un nouveau
 * guide ajouté en God ne s'affiche jamais sans icône.
 */
export interface DocMetaInfo {
    icon?: LucideIcon;
    iconSrc?: string;
}

const MODULE = (name: string) => `/assets/dofus/modules/${name}`;
const GAME_ICON = (name: string) => `/assets/dofus/game-icons/${name}`;

export const DOC_META_REGISTRY: Record<string, DocMetaInfo> = {
    // Progression
    introduction: { iconSrc: MODULE("havenbag.png") },
    missions: { iconSrc: MODULE("guildatons.png") },
    "quete-ocre": { iconSrc: MODULE("dofus_ocre.png") },
    ladder: { iconSrc: MODULE("ladder.png") },
    succes: { iconSrc: MODULE("success.png") },
    "quetes-dofus": { iconSrc: MODULE("dofus.png") },
    defis: { iconSrc: GAME_ICON("crossed-swords.png") },
    kamas: { iconSrc: MODULE("kamas.png") },
    songes: { iconSrc: MODULE("songes_run.png") },

    // Outils & Services
    encyclopedie: { iconSrc: MODULE("encyclopedia_2x.png") },
    marche: { iconSrc: MODULE("auctionHouseEquipments.png") },
    "donjons-et-quetes": { iconSrc: MODULE("quest.png") },
    "galerie-stuff": { iconSrc: MODULE("cosmetics.png") },
    services: { iconSrc: MODULE("key.png") },
    planning: { iconSrc: MODULE("calendar.png") },
    worldmap: { iconSrc: MODULE("map.png") },
    "mini-jeux": { iconSrc: MODULE("dice.png") },
    ressources: { iconSrc: MODULE("resources.png") },

    // Communauté
    members: { iconSrc: MODULE("social.png") },
    calendar: { iconSrc: MODULE("calendar.png") },
    sondages: { iconSrc: MODULE("chat.png") },
    signalements: { iconSrc: GAME_ICON("circle-warning.png") },
    "admin-presentation": { iconSrc: MODULE("bannerCard.png") },

    // Administration
    "commandes-discord": { iconSrc: MODULE("bot_command.png") },
    "admin-getting-started": { iconSrc: MODULE("guide.png") },
    "admin-pilotage": { iconSrc: MODULE("guildActivity_2x.png") },
    "admin-sondages-programmes": { iconSrc: MODULE("calendar.png") },
    "admin-settings": { iconSrc: GAME_ICON("hammer.png") },
    "admin-permissions": { iconSrc: GAME_ICON("shield.png") },
    "admin-marche": { iconSrc: MODULE("auctionHouseEquipments.png") },
    "admin-modules": { iconSrc: "/assets/nav/grid.png" },
    "admin-members": { iconSrc: MODULE("social.png") },
    "module-recrutement-cycle-de-vie": { iconSrc: MODULE("guildatons.png") },
    "admin-missions": { iconSrc: MODULE("guildatons.png") },
    "admin-validation": { iconSrc: GAME_ICON("circle-tick.png") },
    "admin-points": { iconSrc: MODULE("kamas.png") },
    "admin-reaction-roles": { iconSrc: GAME_ICON("star-filled.png") },
    "admin-tickets": { iconSrc: MODULE("ticket.png") },
    "admin-logs": { iconSrc: MODULE("timeline.png") },
    "admin-api-keys": { iconSrc: MODULE("key.png") },
};

export const CATEGORY_META: Record<string, DocMetaInfo> = {
    "Progression & Objectifs": { iconSrc: MODULE("dofus.png") },
    "Outils & Services": { iconSrc: MODULE("key.png") },
    "Communauté & Guilde": { iconSrc: MODULE("social.png") },
    "Administration & Staff": { iconSrc: MODULE("guild.png") },
    "Spécifications Techniques": { iconSrc: MODULE("spells.png") },
};

export function getDocMeta(slug: string): DocMetaInfo {
    return DOC_META_REGISTRY[slug] || {
        icon: FileText,
    };
}
