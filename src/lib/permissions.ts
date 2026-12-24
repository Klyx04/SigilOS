export const PERMISSIONS = {
    // ⬇️  ACCÈS PLATEFORME — PRIORITAIRE
    DASHBOARD_LOGIN: "dashboard:login",

    // System & Global Admin
    SYSTEM_GOD: "system:god",
    SYSTEM_CONFIG: "system:config",
    SYSTEM_RBAC: "system:rbac",

    // Staff & Supervision
    STAFF_MEMBER_MGMT: "staff:member_mgmt",
    /** Suppression DÉFINITIVE du profil d'un membre pour la guilde (B-3, action destructive). */
    STAFF_MEMBER_DELETE: "staff:member_delete",
    STAFF_CONTENT: "staff:content",
    STAFF_AUDIT: "staff:audit",
    STAFF_REACTION_ROLES: "staff:reaction_roles",
    STAFF_TICKETS: "staff:tickets",
    /** Module « Sondages programmés » — créneaux publiés automatiquement (staff). */
    STAFF_SCHEDULED_POLLS: "staff:scheduled_polls",

    // Modules & Information
    PRESENTATION_VIEW: "presentation:view",
    COMMANDS_VIEW: "commands:view",

    // Community
    COMMUNITY_ACCESS: "community:access",
    COMMUNITY_MOD: "community:mod",
    AVAILABILITY_VIEW: "availability:view",

    // Missions
    MISSIONS_PLAY: "missions:play",
    MISSIONS_OFFICER: "missions:officer",

    // Défis PvM de guilde (onglet Défi)
    CHALLENGES_MANAGE: "challenges:manage",

    // Game & Activities
    GAME_VIEW: "game:view",
    GAME_OPERATIONS: "game:operations",
    SUCCESS_VIEW: "success:view",
    RAID_OFFICER: "game:raid_officer",
    RAID_MEMBER: "game:raid_member",
    POINTS_MANAGE: "points:manage",

    // Marché (module « marche »)
    MARKET_TRADE: "market:trade",
    MARKET_MODERATE: "market:moderate",
} as const;

export const PERMISSION_IDS = PERMISSIONS;

export type PermissionId = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/**
 * Modèle « Pilote de guilde » : délègue le pilotage complet du dashboard
 * (membres, réglages, RBAC) à un rôle Discord sans donner la permission native
 * Administrateur Discord. `system:god` couvre toutes les permissions du
 * dashboard, `system:rbac` ouvre la matrice (sans pouvoir octroyer les
 * permissions sensibles : garde anti-escalade côté serveur).
 * Réservé à l'application par un admin Discord natif (ou God).
 */
export const GUILD_PILOT_ROLE_PERMISSIONS: PermissionId[] = [
    PERMISSIONS.DASHBOARD_LOGIN,
    PERMISSIONS.SYSTEM_GOD,
    PERMISSIONS.SYSTEM_RBAC,
];

export type PermissionModule = "access" | "admin" | "missions" | "game" | "community" | "info";

export const MODULE_ORDER: PermissionModule[] = ["access", "admin", "missions", "game", "community", "info"];

export const PERMISSION_MODULES: Record<PermissionModule, { label: string; icon: string; color: string }> = {
    access: { label: "Accès & Identité", icon: "🚪", color: "#22c55e" },
    admin: { label: "Système & Staff", icon: "🛡️", color: "#f59e0b" },
    missions: { label: "Missions", icon: "📜", color: "#3b82f6" },
    // Ordre aligné sur MODULE_ORDER (access, admin, missions, game, community, info)
    game: { label: "Activités Dofus", icon: "🎮", color: "#10b981" },
    community: { label: "Communauté", icon: "🤝", color: "#6366f1" },
    info: { label: "Information", icon: "📖", color: "#a855f7" },
};

export const PERMISSION_DETAILS: Record<PermissionId, { label: string; description: string; module: PermissionModule; modules: string[]; sensitive?: boolean }> = {
    // Access
    [PERMISSIONS.DASHBOARD_LOGIN]: { 
        label: "Accès Dashboard", 
        description: "Accès de base au Cockpit. Permet la connexion et la consultation des ressources fondamentales.", 
        module: "access",
        modules: ["Accueil", "Docs", "Wiki Membre", "Resources"]
    },
    
    // Info
    [PERMISSIONS.PRESENTATION_VIEW]: { 
        label: "Voir Présentation", 
        description: "Consulter la page de présentation, de recrutement et lire les objectifs de la guilde en jeu.", 
        module: "info",
        modules: ["Présentation", "Objectifs"]
    },
    [PERMISSIONS.COMMANDS_VIEW]: { 
        label: "Guide des Commandes Bot", 
        description: "Consulter la page visuelle des commandes slash Discord de la guilde, leur syntaxe et les salons autorisés.", 
        module: "community",
        modules: ["Commandes Bot", "Discord"]
    },

    // Admin
    [PERMISSIONS.STAFF_MEMBER_MGMT]: { 
        label: "Ressources Humaines", 
        description: "Gestion globale du Roster, synchronisation des données, archivage et relances d'inactivité.", 
        module: "admin",
        modules: ["Annuaire (Admin)", "Synchronisation", "Relances", "Vacances"]
    },
    [PERMISSIONS.STAFF_MEMBER_DELETE]: {
        label: "Supprimer un profil de guilde",
        description: "Supprime DÉFINITIVEMENT le profil d'un membre pour cette guilde (données de guilde purgées, sans exclusion réversible). S'il revient, il repart comme un nouvel arrivant. Action irréversible.",
        module: "admin",
        modules: ["Suppression de profil"],
        sensitive: true
    },

    [PERMISSIONS.STAFF_CONTENT]: { 
        label: "Communication Interne", 
        description: "Droit d'édition totale sur le contenu de la page de présentation et accès au Wiki Officier.", 
        module: "admin",
        modules: ["Édition Présentation", "Wiki Officier", "Admin Docs"]
    },
    [PERMISSIONS.STAFF_AUDIT]: { 
        label: "Supervision & Analytics", 
        description: "Accès aux Audit Logs administrateurs (actions sensibles, historique des modifications).", 
        module: "admin",
        modules: ["Audit Logs"]
    },
    [PERMISSIONS.STAFF_REACTION_ROLES]: { 
        label: "Rôles par Réaction & Menus", 
        description: "Créer, modifier, déployer et synchroniser les panneaux de reaction roles (boutons, listes, réactions).", 
        module: "admin",
        modules: ["Reaction Roles", "Déploiement Discord", "Packs d'Icônes"]
    },
    [PERMISSIONS.STAFF_TICKETS]: { 
        label: "Support & Tickets Discord", 
        description: "Gérer le bot de tickets, les catégories, formulaires d'intake, réclamations staff et clôtures.", 
        module: "admin",
        modules: ["Tickets Discord", "Panneaux", "SLA & Modals", "Transcripts"]
    },
    [PERMISSIONS.STAFF_SCHEDULED_POLLS]: {
        label: "Sondages programmés",
        description: "Programmer des sondages (date, heure, minute) dans le salon défini par la guilde, choisir les rôles à mentionner parmi ceux autorisés, annuler ou publier un créneau en avance.",
        module: "admin",
        modules: ["Sondages programmés", "Créneaux", "Publication Discord"]
    },
    [PERMISSIONS.SYSTEM_CONFIG]: { 
        label: "Paramétrage Technique", 
        description: "Configuration des intégrations Discord (rôles/webhooks), Metamob, Dofus et modules.", 
        module: "admin",
        modules: ["Réglages", "Intégrations", "Webhooks", "Metamob"]
    },
    [PERMISSIONS.SYSTEM_RBAC]: { 
        label: "Gestion des Accès", 
        description: "Gérer le mapping des permissions et attribuer des droits RBAC — hors permissions sensibles (Administrateur Suprême, Gestion des Accès), réservées aux admins Discord natifs, sans appel.",
        module: "admin",
        modules: ["Matrice RBAC", "Permissions Individuelles"],
        sensitive: true,
    },
    [PERMISSIONS.SYSTEM_GOD]: { 
        label: "Administrateur Suprême", 
        description: "Toutes les permissions du dashboard de la guilde (lecture + gestion). Exclus : interrupteurs des modules et transfert de propriété (natifs Discord), panel God (staff plateforme).",
        module: "admin",
        modules: ["Toutes permissions (hors toggles modules)"],
        sensitive: true,
    },

    // Community
    [PERMISSIONS.COMMUNITY_ACCESS]: { 
        label: "Participation Sociale", 
        description: "Accès sans restriction à l'Annuaire, au Calendrier de guilde et aux sondages actifs.", 
        module: "community",
        modules: ["Annuaire", "Calendrier", "Sondages"]
    },
    [PERMISSIONS.COMMUNITY_MOD]: { 
        label: "Modération & Animation", 
        description: "Droit de créer, de modifier et de supprimer des événements dans le calendrier de guilde.", 
        module: "community",
        modules: ["Gestion Calendrier"]
    },
    [PERMISSIONS.AVAILABILITY_VIEW]: {
        label: "Voir les Disponibilités",
        description: "Consulter les disponibilités et absences des membres dans l'annuaire et remplir son planning perso (module Disponibilités).",
        module: "community",
        modules: ["Annuaire (Disponibilités)", "Profil (Planning)"]
    },


    // Missions
    [PERMISSIONS.MISSIONS_PLAY]: { 
        label: "Joueur de Missions", 
        description: "Accès aux missions de la semaine, consultation des objectifs et progression.", 
        module: "missions",
        modules: ["Missions (Joueur)", "Progression"]
    },
    [PERMISSIONS.MISSIONS_OFFICER]: { 
        label: "Officier de Missions", 
        description: "Configuration des objectifs, création de missions, validation des preuves et boutique.", 
        module: "missions",
        modules: ["Gestion Missions", "Validation", "Boutique", "Bonus"]
    },
    [PERMISSIONS.CHALLENGES_MANAGE]: {
        label: "Gérer les défis PvM",
        description: "Créer, modifier et supprimer les défis PvM personnalisés de la guilde (critères, donjons, succès, classes, stuff, textes).",
        module: "game",
        modules: ["Défis PvM", "Onglet Défi"],
    },

    // Game
    [PERMISSIONS.GAME_VIEW]: { 
        label: "Encyclopédie de Jeu", 
        description: "Accès global au tracker Ocre, ladders, quêtes, mini-jeux et carte interactive.", 
        module: "game",
        modules: ["Ocre", "Ladder", "Quêtes", "Worldmap", "Mini-Jeux", "Galerie Stuff"]
    },
    [PERMISSIONS.GAME_OPERATIONS]: { 
        label: "Organisation d'Activités", 
        description: "Organisation des runs de Songes, services VIP et gestion du module Donjons & Quêtes.", 
        module: "game",
        modules: ["Songes", "Services VIP", "Donjons & Quêtes (Finder)"]
    },
    // #138 — module Succès dédié (Mes Succès + Succès Commun), indépendant du finder DJ.
    [PERMISSIONS.SUCCESS_VIEW]: {
        label: "Succès",
        description: "Consulter sa checklist de succès de donjons, cocher sa progression et voir l'annuaire « qui a quoi » dans la guilde.",
        module: "game",
        modules: ["Mes Succès", "Succès Commun"]
    },
    [PERMISSIONS.RAID_OFFICER]: { 
        label: "Gestion des Raids", 
        description: "Autorisation de créer, modifier et clôturer des Raids Officiels 3.6.", 
        module: "game",
        modules: ["Création Raid", "Clôture Raid", "Gestion Points"]
    },
    [PERMISSIONS.RAID_MEMBER]: { 
        label: "Participation aux Raids", 
        description: "Autorisation de s'inscrire et de participer aux Raids Officiels (Dashboard & Discord).", 
        module: "game",
        modules: ["Inscription Raid", "Canaux Raid"]
    },
    [PERMISSIONS.POINTS_MANAGE]: {
        label: "Gestion des Points de Contribution",
        description: "Personnaliser les points attribués à la clôture des posts DJ / quêtes et des runs Songes.",
        module: "game",
        modules: ["Points de Contribution"]
    },
    // Marché — « participer au marché » (voir le catalogue, publier, réserver, offrir).
    [PERMISSIONS.MARKET_TRADE]: {
        label: "Marché — Participer",
        description: "Voir le catalogue du Marché, publier ses annonces (équipements, lots de ressources) et interagir (réserver, négocier).",
        module: "game",
        modules: ["Marché", "Mes annonces"]
    },
    // Marché — modération (retirer/restaurer une annonce, traiter les signalements).
    [PERMISSIONS.MARKET_MODERATE]: {
        label: "Marché — Modérer",
        description: "Retirer ou restaurer une annonce, traiter les signalements et clôturer les dossiers du Marché.",
        module: "game",
        modules: ["Modération Marché", "Signalements"],
        sensitive: true,
    },
};

export const PERMISSION_LABELS: Record<PermissionId, string> =
    Object.fromEntries(
        Object.entries(PERMISSION_DETAILS).map(([k, v]) => [k, v.label])
    ) as Record<PermissionId, string>;

/**
 * Un **rôle Discord** (mapping RBAC) permet-il de **voter** à un sondage ?
 *
 * « Voter » = la permission `community:access` (« Participation Sociale » :
 * « … et aux sondages actifs ») — c'est exactement la garde de `castVote` — ou
 * la permission d'administration (`system:god`), puisqu'un admin vote toujours
 * (`canViewPolls` inclut `isAdminFinal`).
 *
 * Pourquoi ici : le filtre de participation ne doit proposer que des rôles dont
 * les membres **peuvent** voter ; offrir « BOTS » ou un rôle sans accès ne filtre
 * rien d'utile (mesure bêta du 14/10/2026).
 *
 * `rolesMapping` **absent ou vide** (RBAC non configuré) ⇒ `true` : on n'invente
 * pas une restriction que la guilde n'a pas posée, le filtre reste complet.
 */
export function roleCanVote(
    rolesMapping: Record<string, string[] | null | undefined> | null | undefined,
    roleId: string,
): boolean {
    if (!rolesMapping || Object.keys(rolesMapping).length === 0) return true;
    const perms = rolesMapping[roleId];
    if (!Array.isArray(perms) || perms.length === 0) return false;
    return perms.includes(PERMISSIONS.COMMUNITY_ACCESS) || perms.includes(PERMISSIONS.SYSTEM_GOD);
}

/**
 * Rôle **autorisé dashboard** — le filtre de rôles du module Membres ne propose que ceux-là.
 *
 * Pourquoi ici : la liste proposait **tous** les rôles Discord du serveur (rôles de jeu,
 * classes, cosmétiques : une vingtaine d'entrées dont la plupart ne filtrent rien d'utile,
 * mesure bêta du 14/10/2026). Un rôle qui n'est mappé à **aucune** permission n'ouvre aucune
 * page : il n'a rien à faire dans le filtre. Les lignes « hors dashboard » restent affichées et
 * filtrables par les autres facettes (statut, inscription, recherche) — ce filtre ne les touche pas.
 *
 * `rolesMapping` **absent ou vide** (RBAC non configuré) ⇒ `true` : on n'invente pas une
 * restriction que la guilde n'a pas posée, le filtre reste complet.
 */
export function roleHasDashboardAccess(
    rolesMapping: Record<string, string[] | null | undefined> | null | undefined,
    roleId: string,
): boolean {
    if (!rolesMapping || Object.keys(rolesMapping).length === 0) return true;
    const perms = rolesMapping[roleId];
    return Array.isArray(perms) && perms.length > 0;
}

/**
 * Rôles Discord qui peuvent **gérer les membres** — donc lever une exclusion.
 *
 * Source unique : les **mêmes** permissions que `getUserContext` (`user-actions.ts`) —
 * `STAFF_MEMBER_MGMT` ouvre `canManageMembers`, `SYSTEM_GOD` ouvre l'admin de guilde.
 * Sert à l'écran « Membre exclu » : on affiche **quels rôles** contacter, jamais des personnes
 * (décision du 25/10/2026 — pas d'annuaire exposé à un membre exclu).
 *
 * `rolesMapping` absent ⇒ aucune liste (l'écran retombe sur « contacte ton staff »).
 */
export function rolesGrantingMemberManagement(
    rolesMapping: Record<string, string[] | null | undefined> | null | undefined,
): string[] {
    if (!rolesMapping) return [];
    return Object.entries(rolesMapping)
        .filter(([, perms]) => {
            if (!Array.isArray(perms)) return false;
            return perms.includes(PERMISSIONS.STAFF_MEMBER_MGMT) || perms.includes(PERMISSIONS.SYSTEM_GOD);
        })
        .map(([roleId]) => roleId);
}

export function getPermissionsByModule(module: PermissionModule): PermissionId[] {
    return (Object.entries(PERMISSION_DETAILS) as [PermissionId, { module: PermissionModule }][])
        .filter(([, details]) => details.module === module)
        .map(([permId]) => permId);
}

/**
 * Refonte onboarding §9 — permissions masquées quand leurs modules de guilde
 * sont désactivés (toggle guilde OFF ou verrou God). Clé = PermissionId,
 * valeur = ModuleKeys (toggles `GuildModulesState`) dont AU MOINS un doit être
 * actif pour afficher la permission. Absent de la map = toujours affichée
 * (dashboard:login, system:*, commandes bot, réglages…).
 * Les mappings BDD sont CONSERVÉS (affichage seul) → réactivation sans perte.
 */
export const PERMISSION_GUILD_MODULES: Record<string, string[]> = {
    [PERMISSIONS.MISSIONS_PLAY]: ["missions"],
    [PERMISSIONS.MISSIONS_OFFICER]: ["missions"],
    [PERMISSIONS.GAME_VIEW]: ["songes", "donjons", "quests", "ocre", "minigames", "worldmap", "ladder", "services"],
    [PERMISSIONS.GAME_OPERATIONS]: ["songes", "donjons", "quests", "services"],
    [PERMISSIONS.SUCCESS_VIEW]: ["succes"],
    [PERMISSIONS.CHALLENGES_MANAGE]: ["succes"],
    [PERMISSIONS.RAID_OFFICER]: ["missions", "donjons", "calendar"],
    [PERMISSIONS.RAID_MEMBER]: ["missions", "donjons", "calendar"],
    [PERMISSIONS.POINTS_MANAGE]: ["missions", "donjons"],
    [PERMISSIONS.COMMUNITY_ACCESS]: ["roster", "profile", "calendar"],
    [PERMISSIONS.COMMUNITY_MOD]: ["calendar"],
    [PERMISSIONS.AVAILABILITY_VIEW]: ["availability", "calendar"],
    [PERMISSIONS.MARKET_TRADE]: ["marche"],
    [PERMISSIONS.MARKET_MODERATE]: ["marche"],
    [PERMISSIONS.PRESENTATION_VIEW]: ["presentation"],
    [PERMISSIONS.STAFF_MEMBER_MGMT]: ["roster", "profile"],
    [PERMISSIONS.STAFF_MEMBER_DELETE]: ["roster", "profile"],
    [PERMISSIONS.STAFF_CONTENT]: ["presentation", "docs"],
    [PERMISSIONS.STAFF_AUDIT]: ["logs"],
    [PERMISSIONS.STAFF_REACTION_ROLES]: ["reactionRoles"],
    [PERMISSIONS.STAFF_TICKETS]: ["tickets"],
    [PERMISSIONS.STAFF_SCHEDULED_POLLS]: ["scheduledPolls"],
    [PERMISSIONS.COMMANDS_VIEW]: ["commandes"],
};
/**
 * Retourne les PermissionIds à masquer de la matrice étant donné l'état
 * effectif des modules (déjà résolu avec le verrou God).
 */
export function getPermissionsHiddenByModules(
    modules: Record<string, boolean | undefined>
): PermissionId[] {
    return (Object.keys(PERMISSION_GUILD_MODULES) as PermissionId[]).filter((perm) => {
        const keys = PERMISSION_GUILD_MODULES[perm] || [];
        return keys.length > 0 && !keys.some((k) => modules[k]);
    });
}

/**
 * Liens croisés cartes Modules ↔ cartes RBAC (§9) : pour un ModuleKey de
 * guilde, les permissions qui le gouvernent (sens inverse de la map
 * ci-dessus). Vide = aucune RBAC dédiée (structurel).
 */
export function getPermissionsForGuildModule(moduleKey: string): PermissionId[] {
    return (Object.keys(PERMISSION_GUILD_MODULES) as PermissionId[]).filter((perm) =>
        (PERMISSION_GUILD_MODULES[perm] || []).includes(moduleKey)
    );
}

/** Libellés FR courts des toggles de guilde (cartes RBAC : état du module). */
export const GUILD_MODULE_LABELS: Record<string, string> = {
    presentation: "Présentation",
    roster: "Annuaire",
    calendar: "Calendrier",
    missions: "Missions",
    songes: "Songes",
    ocre: "Quête Ocre",
    ladder: "Classement",
    services: "Services",
    donjons: "Donjons & Quêtes",
    profile: "Profil",
    docs: "Documentation",
    gallery: "Galerie",
    availability: "Disponibilités",
    logs: "Audit Logs",
    polls: "Sondages",
    scheduledPolls: "Sondages programmés",
    reactionRoles: "Reaction Roles",
    tickets: "Tickets",
    quests: "Objectif Dofus",
    worldmap: "Carte du Monde",
    resources: "Ressources",
    commandes: "Commandes Bot",
    ladderSync: "Ladder Ankama",
    manualLadderSync: "Ladder OC",
    minigames: "Mini-Jeux",
    succes: "Succès",
    marche: "Marché",
    admin: "Admin",
};
