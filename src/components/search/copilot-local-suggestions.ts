/**
 * Suggestions locales de pages du dashboard (navigation instantanée, sans
 * appel serveur). Les permissions viennent du `UserContext` résolu côté serveur.
 */

export type LocalSuggestion = {
    title: string;
    href: string;
    category: string;
    iconSrc?: string;
};

export type LocalSuggestionFlags = {
    canViewDashboard?: boolean;
    canViewDocs?: boolean;
    canViewProfile?: boolean;
    canViewMissions?: boolean;
    canViewLadder?: boolean;
    canViewSucces?: boolean;
    canViewDefis?: boolean;
    canViewQuests?: boolean;
    canViewEncyclopedie?: boolean;
    canViewSonges?: boolean;
    canViewStuffGallery?: boolean;
    canViewServices?: boolean;
    canViewMarket?: boolean;
    canViewAvailability?: boolean;
    canViewWorldmap?: boolean;
    canViewMiniGames?: boolean;
    canViewPolls?: boolean;
    canViewRoster?: boolean;
    canViewCalendar?: boolean;
    isMember?: boolean;
    canViewResources?: boolean;
    canViewCommands?: boolean;
    canManageMembers?: boolean;
    canManageRelance?: boolean;
    canValidateMissions?: boolean;
    canViewSettings?: boolean;
    canManageRBAC?: boolean;
    canViewAuditLogs?: boolean;
};

type SuggestionDefinition = LocalSuggestion & { visible: (flags: LocalSuggestionFlags) => boolean };

export function buildLocalSuggestions(guildId: string, flags: LocalSuggestionFlags): LocalSuggestion[] {
    const definitions: SuggestionDefinition[] = [
        { title: "Tableau de bord", href: `/dashboard/${guildId}`, category: "Général", iconSrc: "/assets/dofus/modules/havenbag.png", visible: (f) => Boolean(f.canViewDashboard) },
        { title: "Documentation", href: "/docs", category: "Général", iconSrc: "/assets/dofus/modules/guide.png", visible: (f) => Boolean(f.canViewDocs) },
        { title: "Profil", href: `/dashboard/${guildId}/profile`, category: "Compte", iconSrc: "/assets/dofus/modules/character.png", visible: (f) => Boolean(f.canViewProfile) },
        { title: "Réglages", href: `/dashboard/${guildId}/profile?tab=settings`, category: "Compte", iconSrc: "/assets/nav/cog.png", visible: (f) => Boolean(f.canViewProfile) },
        { title: "Missions hebdomadaires", href: `/dashboard/${guildId}/missions`, category: "Progression", iconSrc: "/assets/dofus/modules/guildatons.png", visible: (f) => Boolean(f.canViewMissions) },
        { title: "Ladder", href: `/dashboard/${guildId}/ladder`, category: "Progression", iconSrc: "/assets/dofus/modules/ladder.png", visible: (f) => Boolean(f.canViewLadder) },
        { title: "Succès", href: `/dashboard/${guildId}/succes`, category: "Progression", iconSrc: "/assets/dofus/modules/success.png", visible: (f) => Boolean(f.canViewSucces) },
        { title: "Défis de Guilde", href: `/dashboard/${guildId}/defis`, category: "Progression", iconSrc: "/assets/dofus/icons/challenges.png", visible: (f) => Boolean(f.canViewDefis) },
        { title: "Objectif Dofus", href: `/dashboard/${guildId}/quetes-dofus`, category: "Progression", iconSrc: "/assets/dofus/modules/dofus.png", visible: (f) => Boolean(f.canViewQuests) },
        { title: "Encyclopédie", href: `/dashboard/${guildId}/encyclopedie`, category: "Outils", iconSrc: "/assets/dofus/modules/encyclopedia_2x.png", visible: (f) => Boolean(f.canViewEncyclopedie) },
        { title: "Donjons & Quêtes", href: `/dashboard/${guildId}/donjons-et-quetes`, category: "Outils", iconSrc: "/assets/dofus/modules/quest.png", visible: (f) => Boolean(f.canViewQuests) },
        { title: "Songes Infinis", href: `/dashboard/${guildId}/songes`, category: "Outils", iconSrc: "/assets/dofus/modules/songes_run.png", visible: (f) => Boolean(f.canViewSonges) },
        { title: "Galerie de Stuff", href: `/dashboard/${guildId}/galerie-stuff`, category: "Outils", iconSrc: "/assets/dofus/modules/cosmetics.png", visible: (f) => Boolean(f.canViewStuffGallery) },
        { title: "Services & Artisans", href: `/dashboard/${guildId}/services`, category: "Outils", iconSrc: "/assets/dofus/modules/key.png", visible: (f) => Boolean(f.canViewServices) },
        { title: "Marché", href: `/dashboard/${guildId}/marche`, category: "Outils", iconSrc: "/assets/dofus/modules/auctionHouseEquipments.png", visible: (f) => Boolean(f.canViewMarket) },
        { title: "Planning", href: `/dashboard/${guildId}/planning`, category: "Outils", iconSrc: "/assets/dofus/modules/calendar.png", visible: (f) => Boolean(f.canViewAvailability) },
        { title: "Carte du Monde", href: `/dashboard/${guildId}/worldmap`, category: "Outils", iconSrc: "/assets/dofus/modules/map.png", visible: (f) => Boolean(f.canViewWorldmap) },
        { title: "Mini-Jeux", href: `/dashboard/${guildId}/mini-jeux`, category: "Outils", iconSrc: "/assets/dofus/modules/dice.png", visible: (f) => Boolean(f.canViewMiniGames) },
        { title: "Sondages", href: `/dashboard/${guildId}/sondages`, category: "Communauté", iconSrc: "/assets/dofus/modules/chat.png", visible: (f) => Boolean(f.canViewPolls) },
        { title: "Annuaire des membres", href: `/dashboard/${guildId}/members`, category: "Communauté", iconSrc: "/assets/dofus/modules/social.png", visible: (f) => Boolean(f.canViewRoster) },
        { title: "Calendrier", href: `/dashboard/${guildId}/calendar`, category: "Communauté", iconSrc: "/assets/dofus/modules/calendar.png", visible: (f) => Boolean(f.canViewCalendar) },
        { title: "La Guilde (Hub)", href: `/dashboard/${guildId}/guild-hub`, category: "Communauté", iconSrc: "/assets/dofus/modules/guild.png", visible: (f) => Boolean(f.isMember) },
        { title: "Ressources Dofus", href: `/dashboard/${guildId}/ressources`, category: "Communauté", iconSrc: "/assets/dofus/modules/resources.png", visible: (f) => Boolean(f.canViewResources) },
        { title: "Commandes Discord", href: `/dashboard/${guildId}/commandes`, category: "Communauté", iconSrc: "/assets/dofus/modules/bot_command.png", visible: (f) => Boolean(f.canViewCommands) },
        { title: "Mises à jour / Changelog", href: `/dashboard/${guildId}/changelog`, category: "Plateforme", iconSrc: "/assets/dofus/modules/timeline.png", visible: () => true },
        { title: "Tracker de signalements", href: `/dashboard/${guildId}/tracker`, category: "Plateforme", iconSrc: "/assets/dofus/game-icons/circle-warning.png", visible: () => true },
        { title: "Membres & Recrutement", href: `/dashboard/${guildId}/admin/members`, category: "Administration", iconSrc: "/assets/dofus/modules/social.png", visible: (f) => Boolean(f.canManageMembers || f.canManageRelance) },
        { title: "Validation", href: `/dashboard/${guildId}/admin/validation`, category: "Administration", iconSrc: "/assets/dofus/modules/success.png", visible: (f) => Boolean(f.canValidateMissions) },
        { title: "Paramètres Admin", href: `/dashboard/${guildId}/admin/settings`, category: "Administration", iconSrc: "/assets/nav/cog.png", visible: (f) => Boolean(f.canViewSettings) },
        { title: "Rôles & Permissions", href: `/dashboard/${guildId}/admin/permissions`, category: "Administration", iconSrc: "/assets/dofus/game-icons/shield.png", visible: (f) => Boolean(f.canManageRBAC) },
        { title: "Logs d'audit", href: `/dashboard/${guildId}/admin/logs`, category: "Administration", iconSrc: "/assets/dofus/modules/timeline.png", visible: (f) => Boolean(f.canViewAuditLogs) },
    ];

    return definitions
        .filter((definition) => definition.visible(flags))
        .map((definition) => ({
            title: definition.title,
            href: definition.href,
            category: definition.category,
            iconSrc: definition.iconSrc,
        }));
}

export function normalizeSuggestionText(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("fr")
        .trim();
}

export function filterLocalSuggestions(items: readonly LocalSuggestion[], query: string): LocalSuggestion[] {
    const needle = normalizeSuggestionText(query);
    if (!needle) return [...items];
    return items.filter(
        (item) =>
            normalizeSuggestionText(item.title).includes(needle) ||
            normalizeSuggestionText(item.category).includes(needle),
    );
}
