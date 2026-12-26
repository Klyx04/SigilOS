import { PERMISSIONS, type PermissionId } from "@/lib/permissions";

/**
 * Modèles de rôles proposés dans la vue « Par rôle » de la matrice RBAC.
 * Ce sont des raccourcis d'**ajout** : appliquer un modèle ajoute les permissions
 * manquantes au rôle sélectionné sans retirer ses permissions existantes ni
 * toucher aux autres rôles.
 */
export type RolePreset = {
    id: string;
    label: string;
    description: string;
    permissions: PermissionId[];
    /** Contient au moins une permission sensible : réservé aux admins Discord natifs. */
    requiresSensitive?: boolean;
};

export const ROLE_PRESETS: RolePreset[] = [
    {
        id: "member",
        label: "Membre",
        description: "Accès au dashboard, à l'annuaire, au calendrier, aux sondages et aux ressources.",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.COMMUNITY_ACCESS,
        ],
    },
    {
        id: "activity-organizer",
        label: "Organisateur d'activités",
        description: "Crée ses posts Donjons & Quêtes et ses runs Songes, et ferme lui-même ses propres posts et runs.",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.COMMUNITY_ACCESS,
            PERMISSIONS.GAME_OPERATIONS,
        ],
    },
    {
        id: "activity-moderator",
        label: "Modérateur d'activités",
        description: "Ferme ou rouvre les posts et runs des autres membres (motif obligatoire, action tracée, sans points pour le staff).",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.COMMUNITY_ACCESS,
            PERMISSIONS.GAME_OPERATIONS,
            PERMISSIONS.GAME_MODERATE,
        ],
    },
    {
        id: "calendar-manager",
        label: "Gestionnaire du calendrier",
        description: "Crée, modifie, annule, clôture et supprime tous les événements du calendrier, y compris ceux des autres membres.",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.COMMUNITY_ACCESS,
            PERMISSIONS.COMMUNITY_MOD,
        ],
    },
    {
        id: "raid-officer",
        label: "Officier de raid",
        description: "Crée, modifie et clôture les raids officiels ; peut aussi s'inscrire aux raids.",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.COMMUNITY_ACCESS,
            PERMISSIONS.RAID_OFFICER,
            PERMISSIONS.RAID_MEMBER,
        ],
    },
    {
        id: "member-manager",
        label: "Gestionnaire des membres",
        description: "Gère le roster (annuaire admin), la synchronisation Discord, les relances d'inactivité et les vacances.",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.STAFF_MEMBER_MGMT,
        ],
    },
    {
        id: "market-moderator",
        label: "Modérateur du marché",
        description: "Participe au marché et modère les annonces et signalements (permission sensible : admin Discord requis).",
        permissions: [
            PERMISSIONS.DASHBOARD_LOGIN,
            PERMISSIONS.MARKET_TRADE,
            PERMISSIONS.MARKET_MODERATE,
        ],
        requiresSensitive: true,
    },
];

export function getRolePreset(presetId: string): RolePreset | undefined {
    return ROLE_PRESETS.find((preset) => preset.id === presetId);
}

/**
 * Ajoute au rôle les permissions d'un modèle (union) sans retirer l'existant
 * et sans muter l'état reçu. Retourne l'état inchangé si le modèle est inconnu.
 */
export function applyRolePresetToState(
    permState: Record<PermissionId, string[]>,
    roleId: string,
    presetId: string,
): Record<PermissionId, string[]> {
    const preset = getRolePreset(presetId);
    if (!preset) return permState;
    const next: Record<PermissionId, string[]> = { ...permState };
    for (const permissionId of preset.permissions) {
        const current = new Set(next[permissionId] || []);
        current.add(roleId);
        next[permissionId] = Array.from(current);
    }
    return next;
}

/**
 * Statut des permissions d'une cible (rôle Discord ou membre précis) :
 * attribuées, effectives (module actif) et inopérantes (attribuées mais
 * masquées car leur module est désactivé).
 */
export function getPermissionStatusForTarget(
    mapping: Record<string, string[]>,
    targetId: string,
    hiddenPermissions: readonly PermissionId[] = [],
): { assigned: PermissionId[]; effective: PermissionId[]; inactive: PermissionId[] } {
    const hidden = new Set<string>(hiddenPermissions);
    const assigned: PermissionId[] = [];
    for (const [permissionId, targetIds] of Object.entries(mapping)) {
        if (Array.isArray(targetIds) && targetIds.includes(targetId)) {
            assigned.push(permissionId as PermissionId);
        }
    }
    const effective = assigned.filter((permissionId) => !hidden.has(permissionId));
    const inactive = assigned.filter((permissionId) => hidden.has(permissionId));
    return { assigned, effective, inactive };
}
