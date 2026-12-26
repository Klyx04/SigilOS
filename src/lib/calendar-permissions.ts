/**
 * Règles pures des droits calendrier — partagées entre les server actions
 * (`calendar-actions.ts`) et les écrans (`CalendarDashboard`, `EventForm`,
 * `EventDetailModal`) pour que l'UI et le serveur appliquent exactement la même règle.
 *
 * - Créer un **raid officiel** exige `RAID_OFFICER` (`canManageRaid`) ou admin.
 * - Créer un **autre événement** exige la gestion du calendrier (`canManageCalendar`) ou admin.
 * - Modifier un raid (existant ou promu) exige `RAID_OFFICER` ou admin ; un officier
 *   de raid peut donc modifier les raids des autres membres sans `COMMUNITY_MOD`.
 * - Un créateur garde la main sur son propre événement (hors raid sans `RAID_OFFICER`).
 */
export type CalendarPermissionFlags = {
    isAdmin?: boolean | null;
    canManageCalendar?: boolean | null;
    canManageRaid?: boolean | null;
};

export function canCreateCalendarEventType(type: string, flags: CalendarPermissionFlags): boolean {
    if (flags.isAdmin) return true;
    if (type === "RAID_OFFICIAL") return Boolean(flags.canManageRaid);
    return Boolean(flags.canManageCalendar);
}

export function canEditCalendarEvent(
    event: { creatorId?: string | null; type?: string | null },
    actor: CalendarPermissionFlags & { id?: string | null },
    nextType?: string | null,
): boolean {
    if (actor.isAdmin) return true;

    const isRaid = event.type === "RAID_OFFICIAL";
    const touchesRaid = isRaid || nextType === "RAID_OFFICIAL";
    if (touchesRaid && !actor.canManageRaid) return false;

    if (actor.canManageCalendar) return true;
    if (event.creatorId && event.creatorId === actor.id) return true;
    return Boolean(isRaid && actor.canManageRaid);
}
