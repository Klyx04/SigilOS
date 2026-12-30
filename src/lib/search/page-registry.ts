/**
 * Registre unique des pages du dashboard connues du copilote.
 *
 * Reprend l'union dédupliquée des pages de `command-menu.tsx` et de
 * `search-actions.ts`. Chaque entrée déclare son chemin interne (construit avec
 * le `guildId` serveur), ses mots-clés français et sa règle de visibilité
 * (`visible(ctx)`, fail-closed : un drapeau absent/false masque la page).
 * Aucune route d'administration plateforme n'y figure.
 */
import type { UserContext } from "@/server/actions/user-actions";

export type DashboardPageCategory =
    | "Général"
    | "Compte"
    | "Progression"
    | "Outils"
    | "Communauté"
    | "Plateforme"
    | "Administration";

export type DashboardPageDefinition = {
    /** Identifiant stable (sans préfixe de carte). */
    id: string;
    title: string;
    /** Chemin interne complet, toujours construit à partir du `guildId` serveur. */
    href: (guildId: string) => string;
    category: DashboardPageCategory;
    keywords: readonly string[];
    icon?: string;
    visible: (ctx: UserContext) => boolean;
};

function dashboardHref(suffix: string): (guildId: string) => string {
    return (guildId) => {
        const base = `/dashboard/${guildId}`;
        return suffix ? `${base}${suffix}` : base;
    };
}

function flag(value: boolean | undefined): boolean {
    return value === true;
}

export const PAGE_REGISTRY: readonly DashboardPageDefinition[] = [
    {
        id: "dashboard",
        title: "Tableau de bord",
        href: dashboardHref(""),
        category: "Général",
        icon: "/assets/dofus/modules/havenbag.png",
        keywords: ["dashboard", "accueil", "tableau de bord", "tableau", "bord", "vue d'ensemble", "cockpit"],
        visible: (ctx) => flag(ctx.canViewDashboard),
    },
    {
        id: "docs",
        title: "Documentation",
        href: () => "/docs",
        category: "Général",
        icon: "/assets/dofus/modules/guide.png",
        keywords: ["doc", "documentation", "guide", "tuto", "tutoriel", "aide", "wiki", "manuel", "faq"],
        visible: (ctx) => flag(ctx.canViewDocs),
    },
    {
        id: "profile",
        title: "Profil",
        href: dashboardHref("/profile"),
        category: "Compte",
        icon: "/assets/dofus/modules/character.png",
        keywords: ["profil", "perso", "compte", "personnage", "identite"],
        visible: (ctx) => flag(ctx.canViewProfile),
    },
    {
        id: "profile-settings",
        title: "Réglages du profil",
        href: dashboardHref("/profile?tab=settings"),
        category: "Compte",
        icon: "/assets/nav/cog.png",
        keywords: [
            "reglage",
            "reglages",
            "parametre",
            "parametres",
            "compte",
            "notification",
            "notifications",
            "settings",
            "configuration",
        ],
        visible: (ctx) => flag(ctx.canViewProfile),
    },
    {
        id: "profile-ocre",
        title: "Quête Ocre",
        href: dashboardHref("/profile?tab=ocre"),
        category: "Compte",
        keywords: ["ocre", "archi", "archimonstre", "monstre", "ame", "ames", "metamob", "quete ocre"],
        visible: (ctx) => flag(ctx.canViewProfile),
    },
    {
        id: "missions",
        title: "Missions hebdomadaires",
        href: dashboardHref("/missions"),
        category: "Progression",
        icon: "/assets/dofus/modules/guildatons.png",
        keywords: ["mission", "missions", "hebdo", "hebdomadaire", "guildatons", "guildaton", "xp", "semaine"],
        visible: (ctx) => flag(ctx.canViewMissions),
    },
    {
        id: "ladder",
        title: "Ladder",
        href: dashboardHref("/ladder"),
        category: "Progression",
        icon: "/assets/dofus/modules/ladder.png",
        keywords: ["ladder", "classement", "score", "top", "rang"],
        visible: (ctx) => flag(ctx.canViewLadder),
    },
    {
        id: "succes",
        title: "Succès",
        href: dashboardHref("/succes"),
        category: "Progression",
        icon: "/assets/dofus/modules/success.png",
        keywords: ["succes", "haut fait", "hauts faits", "objectif", "achievement", "trophee"],
        visible: (ctx) => flag(ctx.canViewSucces),
    },
    {
        id: "defis",
        title: "Défis de Guilde",
        href: dashboardHref("/defis"),
        category: "Progression",
        icon: "/assets/dofus/icons/challenges.png",
        keywords: ["defi", "defis", "challenge", "pvm", "defis de guilde"],
        visible: (ctx) => flag(ctx.canViewDefis),
    },
    {
        id: "quetes-dofus",
        title: "Objectif Dofus",
        href: dashboardHref("/quetes-dofus"),
        category: "Progression",
        icon: "/assets/dofus/modules/dofus.png",
        keywords: ["dofus", "quete", "quetes", "objectif", "objectifs", "oeuf", "tete"],
        visible: (ctx) => flag(ctx.canViewQuests),
    },
    {
        id: "encyclopedie",
        title: "Encyclopédie",
        href: dashboardHref("/encyclopedie"),
        category: "Outils",
        icon: "/assets/dofus/modules/encyclopedia_2x.png",
        keywords: ["encyclopedie", "objet", "objets", "item", "items", "monstre", "monstres", "boss", "bestiaire", "fiche"],
        visible: (ctx) => flag(ctx.canViewEncyclopedie),
    },
    {
        id: "donjons-et-quetes",
        title: "Donjons & Quêtes",
        href: dashboardHref("/donjons-et-quetes"),
        category: "Outils",
        icon: "/assets/dofus/modules/quest.png",
        keywords: ["donjon", "donjons", "dj", "boss", "quete", "quetes", "donjons et quetes"],
        visible: (ctx) => flag(ctx.canViewQuests),
    },
    {
        id: "songes",
        title: "Songes Infinis",
        href: dashboardHref("/songes"),
        category: "Outils",
        icon: "/assets/dofus/modules/songes_run.png",
        keywords: ["songe", "songes", "etage", "etages", "reve", "infini", "infinis"],
        visible: (ctx) => flag(ctx.canViewSonges),
    },
    {
        id: "galerie-stuff",
        title: "Galerie de Stuff",
        href: dashboardHref("/galerie-stuff"),
        category: "Outils",
        icon: "/assets/dofus/modules/cosmetics.png",
        keywords: [
            "stuff",
            "stuffs",
            "skin",
            "skins",
            "equipement",
            "equipements",
            "mode",
            "galerie",
            "build",
            "builds",
            "galerie de stuff",
        ],
        visible: (ctx) => flag(ctx.canViewStuffGallery),
    },
    {
        id: "services",
        title: "Services & Artisans",
        href: dashboardHref("/services"),
        category: "Outils",
        icon: "/assets/dofus/modules/key.png",
        keywords: [
            "artisan",
            "artisans",
            "metier",
            "metiers",
            "craft",
            "crafts",
            "passage",
            "pret",
            "prets",
            "service",
            "services",
            "entraide",
        ],
        visible: (ctx) => flag(ctx.canViewServices),
    },
    {
        id: "marche",
        title: "Marché",
        href: dashboardHref("/marche"),
        category: "Outils",
        icon: "/assets/dofus/modules/auctionHouseEquipments.png",
        keywords: ["marche", "vente", "achat", "annonce", "annonces", "kama", "kamas", "commerce"],
        visible: (ctx) => flag(ctx.canViewMarket),
    },
    {
        id: "planning",
        title: "Planning",
        href: dashboardHref("/planning"),
        category: "Outils",
        icon: "/assets/dofus/modules/calendar.png",
        keywords: ["planning", "disponibilite", "disponibilites", "absence", "absences", "vacances", "dispo"],
        visible: (ctx) => flag(ctx.canViewAvailability),
    },
    {
        id: "worldmap",
        title: "Carte du Monde",
        href: dashboardHref("/worldmap"),
        category: "Outils",
        icon: "/assets/dofus/modules/map.png",
        keywords: ["carte", "map", "monde", "worldmap", "avis", "recherche", "bounty", "zone", "zones"],
        visible: (ctx) => flag(ctx.canViewWorldmap),
    },
    {
        id: "mini-jeux",
        title: "Mini-Jeux",
        href: dashboardHref("/mini-jeux"),
        category: "Outils",
        icon: "/assets/dofus/modules/dice.png",
        keywords: [
            "jeu",
            "jeux",
            "mini",
            "mini jeu",
            "mini jeux",
            "minijeu",
            "minijeux",
            "gartic",
            "geoguess",
            "geoguesser",
            "bomb",
            "atelier",
        ],
        visible: (ctx) => flag(ctx.canViewMiniGames),
    },
    {
        id: "sondages",
        title: "Sondages",
        href: dashboardHref("/sondages"),
        category: "Communauté",
        icon: "/assets/dofus/modules/chat.png",
        keywords: ["sondage", "sondages", "vote", "voter", "poll", "polls", "enquete"],
        visible: (ctx) => flag(ctx.canViewPolls),
    },
    {
        id: "members",
        title: "Annuaire des membres",
        href: dashboardHref("/members"),
        category: "Communauté",
        icon: "/assets/dofus/modules/social.png",
        keywords: ["annuaire", "membre", "membres", "joueur", "joueurs", "roster", "equipe", "staff", "doyen"],
        visible: (ctx) => flag(ctx.canViewRoster),
    },
    {
        id: "calendar",
        title: "Calendrier",
        href: dashboardHref("/calendar"),
        category: "Communauté",
        icon: "/assets/dofus/modules/calendar.png",
        keywords: ["calendrier", "evenement", "evenements", "event", "events", "sortie", "sorties", "agenda"],
        visible: (ctx) => flag(ctx.canViewCalendar),
    },
    {
        id: "guild-hub",
        title: "La Guilde (Hub)",
        href: dashboardHref("/guild-hub"),
        category: "Communauté",
        icon: "/assets/dofus/modules/guild.png",
        keywords: ["hub", "guilde", "kama", "kamas", "banque", "guild hub", "tresorerie"],
        visible: (ctx) => flag(ctx.isMember),
    },
    {
        id: "ressources",
        title: "Ressources Dofus",
        href: dashboardHref("/ressources"),
        category: "Communauté",
        icon: "/assets/dofus/modules/resources.png",
        keywords: [
            "ressource",
            "ressources",
            "almanax",
            "actualite",
            "actualites",
            "lien",
            "liens",
            "outil",
            "outils",
            "news",
        ],
        visible: (ctx) => flag(ctx.canViewResources),
    },
    {
        id: "commandes",
        title: "Commandes Discord",
        href: dashboardHref("/commandes"),
        category: "Communauté",
        icon: "/assets/dofus/modules/bot_command.png",
        keywords: ["discord", "commande", "commandes", "bot", "slash", "travel", "guide des commandes", "commandes du bot"],
        visible: (ctx) => flag(ctx.canViewCommands),
    },
    {
        id: "changelog",
        title: "Mises à jour / Changelog",
        href: dashboardHref("/changelog"),
        category: "Plateforme",
        icon: "/assets/dofus/modules/timeline.png",
        keywords: ["changelog", "mise a jour", "mises a jour", "nouveaute", "nouveautes", "release", "version", "ajout"],
        visible: (ctx) => flag(ctx.isMember),
    },
    {
        id: "tracker",
        title: "Tracker de signalements",
        href: dashboardHref("/tracker"),
        category: "Plateforme",
        icon: "/assets/dofus/game-icons/circle-warning.png",
        keywords: ["tracker", "bug", "bugs", "signalement", "signalements", "feedback", "probleme"],
        visible: (ctx) => flag(ctx.isMember),
    },
    {
        id: "admin-members",
        title: "Membres & Recrutement",
        href: dashboardHref("/admin/members"),
        category: "Administration",
        icon: "/assets/dofus/modules/social.png",
        keywords: ["admin", "membre", "membres", "recrutement", "staff", "essai", "blacklist", "relance"],
        visible: (ctx) => flag(ctx.isAdmin) || flag(ctx.canManageMembers) || flag(ctx.canManageRelance),
    },
    {
        id: "admin-validation",
        title: "Validation",
        href: dashboardHref("/admin/validation"),
        category: "Administration",
        icon: "/assets/dofus/modules/success.png",
        keywords: ["valider", "validation", "admin", "mission", "missions"],
        visible: (ctx) => flag(ctx.canValidateMissions) || flag(ctx.isAdmin),
    },
    {
        id: "admin-settings",
        title: "Paramètres Admin",
        href: dashboardHref("/admin/settings"),
        category: "Administration",
        icon: "/assets/nav/cog.png",
        keywords: ["parametre", "parametres", "admin", "config", "configuration", "reglage", "reglages"],
        visible: (ctx) => flag(ctx.canViewSettings),
    },
    {
        id: "admin-permissions",
        title: "Rôles & Permissions",
        href: dashboardHref("/admin/permissions"),
        category: "Administration",
        icon: "/assets/dofus/game-icons/shield.png",
        keywords: ["rbac", "permission", "permissions", "role", "roles", "admin"],
        visible: (ctx) => flag(ctx.canManageRBAC),
    },
    {
        id: "admin-logs",
        title: "Logs d'audit",
        href: dashboardHref("/admin/logs"),
        category: "Administration",
        icon: "/assets/dofus/modules/timeline.png",
        keywords: ["log", "logs", "audit", "historique", "admin"],
        visible: (ctx) => flag(ctx.canViewAuditLogs),
    },
    {
        id: "missions-manage",
        title: "Gestion des Missions",
        href: dashboardHref("/missions/manage"),
        category: "Administration",
        icon: "/assets/dofus/modules/guildatons.png",
        keywords: ["admin", "mission", "missions", "gerer", "gestion"],
        visible: (ctx) => flag(ctx.canManageMissions),
    },
    {
        id: "admin-absence",
        title: "Suivi des absences",
        href: dashboardHref("/admin/absence"),
        category: "Administration",
        icon: "/assets/dofus/modules/calendar.png",
        keywords: ["admin", "absence", "absences", "vacances", "planning"],
        // Même garde que la page réelle : `canManageRelance` uniquement.
        visible: (ctx) => flag(ctx.canManageRelance),
    },
    {
        id: "admin-modules",
        title: "Modules de la guilde",
        href: dashboardHref("/admin/pilotage?tab=modules"),
        category: "Administration",
        icon: "/assets/nav/cog.png",
        keywords: ["module", "modules", "activation", "admin", "toggle"],
        visible: (ctx) => flag(ctx.isAdmin),
    },
    {
        id: "admin-points",
        title: "Points de contribution",
        href: dashboardHref("/admin/points"),
        category: "Administration",
        icon: "/assets/dofus/modules/timeline.png",
        keywords: ["point", "points", "contribution", "kama", "admin"],
        visible: (ctx) => flag(ctx.canManagePoints),
    },
];

/** Retourne les pages visibles pour un contexte utilisateur donné. */
export function getVisiblePages(ctx: UserContext): DashboardPageDefinition[] {
    return PAGE_REGISTRY.filter((page) => {
        try {
            return page.visible(ctx) === true;
        } catch {
            return false;
        }
    });
}
