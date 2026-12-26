/**
 * Règle pure — liste des administrateurs natifs Discord affichés dans
 * « État & Gouvernance » : humains uniquement (les bots ne sont pas un
 * secours humain), dédupliqués par identifiant Discord, propriétaire Discord
 * inclus même sans rôle Administrateur, plafonnés pour l'affichage.
 */
export type NativeAdminMemberLike = {
    user?: {
        id?: string;
        bot?: boolean;
        username?: string;
        global_name?: string | null;
    } | null;
    nick?: string | null;
    roles?: string[] | null;
};

export type NativeAdminEntry = {
    id: string;
    label: string;
};

export function listNativeAdminMembers(
    members: readonly NativeAdminMemberLike[],
    adminRoleIds: readonly string[],
    discordOwnerId: string | null | undefined,
    limit = 12,
): { entries: NativeAdminEntry[]; total: number } {
    const adminRoles = new Set(adminRoleIds);
    const seen = new Map<string, string>();

    for (const member of members) {
        const user = member?.user;
        if (!user?.id || user.bot) continue;
        const isOwner = Boolean(discordOwnerId) && user.id === discordOwnerId;
        const isAdmin = (member.roles ?? []).some((roleId) => adminRoles.has(roleId));
        if (!isOwner && !isAdmin) continue;
        const label = (member.nick || user.global_name || user.username || user.id).trim();
        if (label && !seen.has(user.id)) seen.set(user.id, label);
    }

    const allEntries: NativeAdminEntry[] = [...seen.entries()].map(([id, label]) => ({ id, label }));
    return {
        entries: allEntries.slice(0, Math.max(0, limit)),
        total: allEntries.length,
    };
}
