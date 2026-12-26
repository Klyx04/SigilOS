"use client";

import { useState, useTransition, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { updateRBACMapping } from "@/server/actions/admin-actions";
import {
    PERMISSIONS,
    GUILD_PILOT_ROLE_PERMISSIONS,
    type PermissionId,
} from "@/lib/permissions";
import { ROLE_PRESETS, applyRolePresetToState } from "@/lib/rbac-presets";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PermissionTargetView, type TargetMemberOption } from "./permission-target-view";
import { Save, ShieldAlert, Loader2, CheckCircle2 } from "lucide-react";
import { getDisplayName } from "@/lib/display-name";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes-guard";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

type Role = {
    id: string;
    name: string;
    color: number;
};

type Props = {
    guildId: string;
    roles: Role[];
    members: any[];
    currentMapping: Record<string, PermissionId[]>;
    currentUsersMapping: Record<string, PermissionId[]>;
    // Chantier #72 — kill-switch God « Membres Spécifiques » (PlatformConfig) :
    // quand la plateforme le désactive, les sélecteurs par membre sont masqués
    // (lecture seule) ; le serveur rejette de toute façon toute écriture.
    usersMappingEnabled: boolean;
    /**
     * Refonte onboarding §9 — permissions masquées car leurs modules sont
     * désactivés (toggle guilde OFF ou verrou God). Mappings conservés en BDD
     * (affichage seul) ; le compteur est affiché, pas le contenu.
     */
    hiddenPermissions?: PermissionId[];
    /**
     * Liens croisés §9 — état effectif des toggles (pour les chips
     * "Module : Actif/Inactif" des cartes). Absent = pas de chips.
     */
    moduleStates?: Record<string, boolean>;
    /** Admin Discord natif ou God : seul habilité à octroyer le modèle Pilote (permissions sensibles). */
    canGrantSensitive?: boolean;
};

export function PermissionsManager({
    guildId,
    roles,
    members,
    currentMapping,
    currentUsersMapping,
    usersMappingEnabled,
    hiddenPermissions = [],
    moduleStates,
    canGrantSensitive = false,
}: Props) {
    // Transform: DB (Role -> Perms)  ==>  UI (Perm -> Roles)
    const initialPermState: Record<PermissionId, string[]> = Object.values(PERMISSIONS).reduce((acc, perm) => {
        acc[perm] = [];
        return acc;
    }, {} as Record<PermissionId, string[]>);

    Object.entries(currentMapping).forEach(([roleId, perms]) => {
        perms.forEach((perm) => {
            if (initialPermState[perm]) {
                initialPermState[perm].push(roleId);
            }
        });
    });

    // Transform: DB (User -> Perms) ==>  UI (Perm -> Users)
    const initialUserState: Record<PermissionId, string[]> = Object.values(PERMISSIONS).reduce((acc, perm) => {
        acc[perm] = [];
        return acc;
    }, {} as Record<PermissionId, string[]>);

    Object.entries(currentUsersMapping).forEach(([discordUserId, perms]) => {
        perms.forEach((perm) => {
            if (initialUserState[perm]) {
                initialUserState[perm].push(discordUserId);
            }
        });
    });

    const [permState, setPermState] = useState(initialPermState);
    const [userState, setUserState] = useState(initialUserState);
    // #202 — snapshot « sauvegardé » : permet d'afficher un état « modifications non
    // sauvegardées » et un bouton Sauvegarder toujours visible (footer sticky bas).
    const [savedSnapshot, setSavedSnapshot] = useState<{ permState: Record<PermissionId, string[]>; userState: Record<PermissionId, string[]> }>({
        permState: initialPermState,
        userState: initialUserState,
    });
    const [isPending, startTransition] = useTransition();
    const [pilotRoleId, setPilotRoleId] = useState("");

    const handleRolePermissionToggle = (permId: PermissionId, roleId: string, enabled: boolean) => {
        setPermState((prev) => {
            const current = new Set(prev[permId] || []);
            if (enabled) current.add(roleId);
            else current.delete(roleId);
            const next = { ...prev, [permId]: Array.from(current) };
            if (enabled && permId !== PERMISSIONS.DASHBOARD_LOGIN) {
                const currentAccess = new Set(next[PERMISSIONS.DASHBOARD_LOGIN] || []);
                currentAccess.add(roleId);
                next[PERMISSIONS.DASHBOARD_LOGIN] = Array.from(currentAccess);
            }
            return next;
        });
    };

    const handleUserPermissionToggle = (permId: PermissionId, userId: string, enabled: boolean) => {
        setUserState((prev) => {
            const current = new Set(prev[permId] || []);
            if (enabled) current.add(userId);
            else current.delete(userId);
            return { ...prev, [permId]: Array.from(current) };
        });
    };

    /** Applique un modèle rapide au rôle (union, sans retirer ses permissions existantes). */
    const handleApplyRolePreset = (roleId: string, presetId: string) => {
        const preset = ROLE_PRESETS.find((item) => item.id === presetId);
        if (!preset) return;
        if (preset.requiresSensitive && (!canGrantSensitive || roleId === guildId)) {
            toast.error(
                roleId === guildId
                    ? "Le rôle @everyone ne peut pas recevoir un modèle contenant une permission sensible."
                    : "Ce modèle contient une permission sensible, réservé aux administrateurs Discord.",
            );
            return;
        }
        const role = roles.find((r) => r.id === roleId);
        setPermState((prev) => applyRolePresetToState(prev, roleId, presetId));
        toast.success(
            `Modèle « ${preset.label} » ajouté à ${role?.name || "ce rôle"} — cliquez sur Sauvegarder pour valider.`,
        );
    };

    const handleApplyPilotPreset = () => {
        if (!pilotRoleId || !canGrantSensitive || pilotRoleId === guildId) return;
        const role = roles.find((r) => r.id === pilotRoleId);
        setPermState((prev) => {
            const next = { ...prev };
            for (const perm of GUILD_PILOT_ROLE_PERMISSIONS) {
                const current = new Set(next[perm] || []);
                current.add(pilotRoleId);
                next[perm] = Array.from(current);
            }
            return next;
        });
        toast.success(
            `Modèle « Pilote de guilde » appliqué à ${role?.name || "ce rôle"} — cliquez sur Sauvegarder pour valider.`,
        );
    };

    const handleSave = () => {
        startTransition(async () => {
            // Reconstruct rolesMapping
            const rolesMapping: Record<string, PermissionId[]> = {};
            Object.entries(permState).forEach(([permId, roleIds]) => {
                roleIds.forEach((roleId) => {
                    if (!rolesMapping[roleId]) rolesMapping[roleId] = [];
                    if (!rolesMapping[roleId].includes(permId as PermissionId)) {
                        rolesMapping[roleId].push(permId as PermissionId);
                    }
                });
            });

            // Reconstruct usersMapping
            const usersMapping: Record<string, PermissionId[]> = {};
            // Chantier #72 — kill-switch God « Membres Spécifiques » : quand la plateforme
            // désactive les permissions individuelles, on renvoie l'existant INCHANGÉ
            // (jamais un payload vide ou recalculé qui ferait « semblant » d'effacer
            // des grants ; le serveur rejette toute modification de toute façon).
            if (usersMappingEnabled) {
                Object.entries(userState).forEach(([permId, userIds]) => {
                    userIds.forEach((discordUserId) => {
                        if (!usersMapping[discordUserId]) usersMapping[discordUserId] = [];
                        if (!usersMapping[discordUserId].includes(permId as PermissionId)) {
                            usersMapping[discordUserId].push(permId as PermissionId);
                        }
                    });
                });
            } else {
                Object.entries(currentUsersMapping).forEach(([discordUserId, perms]) => {
                    usersMapping[discordUserId] = [...perms];
                });
            }

            const res = await updateRBACMapping(guildId, rolesMapping, usersMapping);
            if (res.success) {
                // #202 — le snapshot « sauvegardé » suit l'état réel (l'indicateur se réinitialise).
                setSavedSnapshot({ permState, userState });
                toast.success("Permissions sauvegardées");
            } else {
                toast.error(res.error || "Erreur lors de la sauvegarde");
            }
        });
    };

    // Le rôle @everyone (id = guildId) n'est jamais proposé au modèle Pilote : l'octroyer
    // donnerait system:god + system:rbac à toute la guilde en un clic.
    const pilotRoleOptions = roles.filter(r => r.id !== guildId);

    // La clé du usersMapping DOIT être le Discord ID (snowflake) : getUserContext
    // lit `individualMapping[discordUserId]`. Le fallback `|| m.userId` (UUID interne)
    // rendait la permission silencieusement inopérante. Un membre sans compte Discord
    // lié ne peut pas se connecter → il est exclu (aucune permission individuelle possible).
    const memberOptions: TargetMemberOption[] = useMemo(() => members.flatMap((m) => {
        const discordAccount = m.user?.accounts?.find((a: any) => a.provider === "discord");
        if (!discordAccount?.providerAccountId) return [];
        return [{
            label: getDisplayName(m),
            value: discordAccount.providerAccountId,
        }];
    }), [members]);

    const totalConfigured = useMemo(() => Object.values(permState).filter((r) => r.length > 0).length, [permState]);
    const hiddenCount = hiddenPermissions.length;

    // #202 — des modifications locales non sauvegardées existent-elles ?
    const hasUnsavedChanges = useMemo(() => {
        const permChanged = (Object.keys(PERMISSIONS) as PermissionId[]).some((perm) => {
            const cur = (permState[perm] || []).slice().sort().join(",");
            const init = (savedSnapshot.permState[perm] || []).slice().sort().join(",");
            return cur !== init;
        });
        const userChanged = (Object.keys(PERMISSIONS) as PermissionId[]).some((perm) => {
            const cur = (userState[perm] || []).slice().sort().join(",");
            const init = (savedSnapshot.userState[perm] || []).slice().sort().join(",");
            return cur !== init;
        });
        return permChanged || userChanged;
    }, [permState, userState, savedSnapshot]);

    // Roles that have any permission but are missing DASHBOARD_ACCESS (need migration)
    const rolesNeedingMigration = useMemo(() => {
        const allMappedRoles = new Set<string>();
        Object.entries(permState).forEach(([permId, roleIds]) => {
            if (permId !== PERMISSIONS.DASHBOARD_LOGIN && roleIds.length > 0) {
                roleIds.forEach((id) => allMappedRoles.add(id));
            }
        });
        const withAccess = new Set(permState[PERMISSIONS.DASHBOARD_LOGIN] || []);
        return [...allMappedRoles].filter((rId) => !withAccess.has(rId));
    }, [permState]);

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6 relative">
            {/* ⚠️ Warning Banner: roles missing DASHBOARD_ACCESS */}
            {rolesNeedingMigration.length > 0 && (
                <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3">
                    <span className="text-lg mt-0.5" aria-hidden="true">⚠️</span>
                    <div className="min-w-0">
                        <p className="text-warning font-semibold text-sm">
                            Accès dashboard non explicite
                        </p>
                        <p className="text-warning/90 text-xs mt-1 leading-relaxed">
                            {rolesNeedingMigration.map((rId) => roles.find((r) => r.id === rId)?.name || rId).join(", ")} —
                            {" "}ces rôles ont des permissions mais pas <strong>Accès Dashboard</strong> coché.
                            Les nouvelles permissions cochées l&apos;ont automatiquement ajouté.
                            <strong> Pensez à sauvegarder.</strong>
                        </p>
                    </div>
                </div>
            )}

            {/* ⚠️ Chantier #72 — kill-switch God « Membres Spécifiques » désactivé */}
            {!usersMappingEnabled && (
                <div className="flex items-start gap-3 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3">
                    <span className="text-lg mt-0.5" aria-hidden="true">🚫</span>
                    <div className="min-w-0">
                        <p className="text-danger font-semibold text-sm">
                            Permissions « Membres Spécifiques » désactivées par la plateforme
                        </p>
                        <p className="text-danger/90 text-xs mt-1 leading-relaxed">
                            L&apos;option par membre est temporairement coupée (panel God). Les permissions de{" "}
                            <strong>rôles Discord</strong> restent entièrement configurables ; aucune modification
                            individuelle ne sera enregistrée.
                        </p>
                    </div>
                </div>
            )}

            {/* Refonte onboarding §9 — permissions masquées (modules désactivés) */}
            {hiddenCount > 0 && (
                <div className="flex items-start gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-3">
                    <span className="text-lg mt-0.5" aria-hidden="true">🔒</span>
                    <div className="min-w-0">
                        <p className="text-info font-semibold text-sm">
                            {hiddenCount} permission{hiddenCount > 1 ? "s" : ""} masquée{hiddenCount > 1 ? "s" : ""} — module{hiddenCount > 1 ? "s" : ""} désactivé{hiddenCount > 1 ? "s" : ""}
                        </p>
                        <p className="text-info/90 text-xs mt-1 leading-relaxed">
                            Leurs modules sont coupés (réglage guilde ou verrou staff) : inutile de les attribuer pour
                            l&apos;instant. Les attributions existantes sont conservées et redeviendront effectives à la réactivation.
                        </p>
                    </div>
                </div>
            )}

            {/* Modèle « Pilote de guilde » : continuité du pilotage sans admin Discord */}
            {canGrantSensitive && pilotRoleOptions.length > 0 && (
                <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface/50 p-4 sm:p-5 md:flex-row md:items-center md:justify-between">
                    <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">Modèle « Pilote de guilde »</p>
                        <p className="text-xs text-muted-foreground max-w-2xl">
                            Donne à un rôle Discord les droits complets du dashboard (membres, réglages, RBAC)
                            sans permission native Administrateur Discord : plusieurs membres peuvent ainsi
                            reprendre le pilotage si l&apos;admin Discord s&apos;arrête.
                        </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <Select value={pilotRoleId} onValueChange={setPilotRoleId}>
                            <SelectTrigger className="h-11 w-full sm:w-56" aria-label="Rôle à promouvoir pilote de guilde">
                                <SelectValue placeholder="Choisir un rôle Discord" />
                            </SelectTrigger>
                            <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                {pilotRoleOptions.map((role) => (
                                    <SelectItem key={role.id} value={role.id}>{role.name}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={handleApplyPilotPreset}
                            disabled={!pilotRoleId}
                            className="h-11"
                        >
                            Appliquer le modèle
                        </Button>
                    </div>
                </div>
            )}

            {/* Barre de progression (une seule action Sauvegarder : le pied sticky) */}
            <div className="flex min-w-0 items-center gap-4 rounded-lg border border-border bg-surface/90 p-4">
                <div className="rounded-lg border border-border bg-background/40 p-2.5">
                    <ShieldAlert className="w-5 h-5 text-primary" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground leading-tight">Permissions &amp; Accès</h2>
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                        <div className="h-2 w-28 sm:w-48 bg-surface rounded-full overflow-hidden border border-border">
                            <div
                                className="h-full bg-primary transition-all duration-200"
                                style={{ width: `${(totalConfigured / Object.values(PERMISSIONS).length) * 100}%` }}
                            />
                        </div>
                        <span className="text-xs font-semibold text-muted-foreground">
                            {totalConfigured} / {Object.values(PERMISSIONS).length} permissions attribuées
                        </span>
                    </div>
                </div>
            </div>

            <PermissionTargetView
                roles={roles}
                members={memberOptions}
                guildId={guildId}
                usersMappingEnabled={usersMappingEnabled}
                permState={permState}
                userState={userState}
                onToggleRolePermission={handleRolePermissionToggle}
                onToggleUserPermission={handleUserPermissionToggle}
                onApplyPreset={handleApplyRolePreset}
                hiddenPermissions={hiddenPermissions}
                moduleStates={moduleStates}
                canGrantSensitive={canGrantSensitive}
            />

            {/* Sticky Save Footer — #202 : sauvegarder sans re-scroller en haut */}
            <div className="sticky bottom-0 z-30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-surface/95 p-4">
                <div className="flex items-center gap-3 min-w-0">
                    {hasUnsavedChanges ? (
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-warning">
                            <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
                            Modifications non sauvegardées
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                            <CheckCircle2 className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
                            Toutes les modifications sont enregistrées
                        </span>
                    )}
                </div>
                <Button
                    onClick={handleSave}
                    disabled={isPending}
                    className="w-full sm:w-auto bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-6 h-11 rounded-lg transition-colors"
                >
                    {isPending ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                    {isPending ? "Synchronisation..." : "Sauvegarder"}
                </Button>
            </div>

            {/* #202 — garde anti-navigation : avertit si des permissions ne sont pas sauvegardées */}
            <UnsavedChangesGuard
                hasUnsavedChanges={hasUnsavedChanges}
                message="Vous avez des modifications de permissions non sauvegardées. Quitter cette page les perdra définitivement."
            />
        </div>
    );
}
