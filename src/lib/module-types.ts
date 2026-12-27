// Shared types and constants for the Guild Modules system.
// This file has NO "use server" — it's safe to import from both client and server.

export type ModuleKey =
    // Général
    | "presentation"
    | "roster"
    | "calendar"
    // Fonctionnalités
    | "missions"
    | "songes"
    | "ocre"
    | "ladder"
    // Outils
    | "services"
    | "donjons"
    | "profile"
    | "docs"
    | "polls"
    // Planning
    | "availability"
    // Admin
    | "logs"
    | "admin"
    // Coming Soon
    | "quests"
    | "worldmap"
    | "resources"
    // Nouveau
    | "gallery"
    | "ladderSync"
    | "manualLadderSync"
    | "minigames"
    | "succes"
    | "encyclopedie"
    | "defis"
    | "reactionRoles"
    | "tickets"
    | "marche"
    | "commandes"
    /** Module staff « Sondages programmés » : créneaux publiés automatiquement. */
    | "scheduledPolls";

export type GuildModulesState = {
    // Général
    presentation: boolean;
    roster: boolean;
    calendar: boolean;
    // Fonctionnalités
    missions: boolean;
    songes: boolean;
    ocre: boolean;
    ladder: boolean;
    // Outils
    services: boolean;
    donjons: boolean;
    profile: boolean;
    docs: boolean;
    gallery: boolean;
    // Planning
    availability: boolean;
    // Admin
    logs: boolean;
    polls: boolean;
    admin: boolean;
    reactionRoles: boolean;
    tickets: boolean;
    // Coming Soon
    quests: boolean;
    worldmap: boolean;
    resources: boolean;
    // Nouveau
    ladderSync: boolean;
    manualLadderSync: boolean;
    minigames: boolean;
    succes: boolean;
    /** Module « Encyclopédie » (fiches de jeu : boss, avis, anomalies, titans, raids, monstres). */
    encyclopedie: boolean;
    /** Module « Défis de Guilde » (défis PvM officiels + custom, palmarès). */
    defis: boolean;
    /** Module « Marché » (annonces FM) — OFF par défaut (D15). */
    marche: boolean;
    commandes: boolean;
    /** Module staff « Sondages programmés » (publication automatique en salon). */
    scheduledPolls: boolean;
};

/**
 * États par défaut d'une NOUVELLE guilde (aucune ligne GuildModules en BDD).
 * « Rien d'actif par défaut sauf ce qui est nécessaire à l'arrivée » :
 * seul `admin` reste actif pour que l'admin puisse se configurer (settings,
 * permissions, modules). Tous les autres modules sont inactifs — l'admin les
 * active explicitement via /admin/modules, guidé par le tour d'accueil.
 *
 * ⚠️ Ce fallback ne concerne QUE les guildes sans enregistrement GuildModules.
 * Les guildes existantes avec une ligne GuildModules en BDD ne sont PAS
 * impactées (module-actions.ts ne reporte sur DEFAULT_MODULES que les champs
 * explicitement à `null`).
 */
export const DEFAULT_MODULES: GuildModulesState = {
    presentation: false,
    roster: false,
    calendar: false,
    missions: false,
    songes: false,
    ocre: false,
    ladder: false,
    services: false,
    donjons: false,
    profile: false,
    docs: false,
    gallery: false,
    availability: false,
    logs: false,
    polls: false,
    admin: true, // nécessaire à l'admin pour se configurer à l'arrivée
    reactionRoles: true,
    tickets: true,
    quests: false,
    worldmap: false,
    resources: false,
    ladderSync: false,
    manualLadderSync: false,
    minigames: false,
    succes: false,
    encyclopedie: false,
    defis: false,
    // Marché (annonces FM) : module inactif par défaut — l'admin l'active
    // explicitement (règle « rien d'actif sauf le nécessaire à l'arrivée »).
    marche: false,
    // Catalogue des commandes slash : piloté par toggle (cohérence
    // "désactivé = invisible"). Inactif par défaut pour les nouvelles guildes
    // (ligne absente) ; les guildes existantes gardent true via la migration.
    commandes: false,
    // Module staff « Sondages programmés » : inactif par défaut — publier un
    // sondage automatiquement dans un salon Discord n'est jamais un défaut
    // implicite, l'admin l'active explicitement (et le God peut le couper
    // globalement ou pour une guilde, comme n'importe quel module).
    scheduledPolls: false,
};

