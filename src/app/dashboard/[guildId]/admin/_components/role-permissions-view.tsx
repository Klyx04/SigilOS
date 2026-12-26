"use client";

import { useMemo, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
    GUILD_MODULE_LABELS,
    MODULE_ORDER,
    PERMISSION_DETAILS,
    PERMISSION_GUILD_MODULES,
    PERMISSION_MODULES,
    PERMISSIONS,
    type PermissionId,
    type PermissionModule,
} from "@/lib/permissions";
import { ROLE_PRESETS, getRolePermissionStatus } from "@/lib/rbac-presets";
import { cn } from "@/lib/utils";

type Role = {
    id: string;
    name: string;
    color: number;
};

type Props = {
    roles: Role[];
    guildId: string;
    permState: Record<PermissionId, string[]>;
    onTogglePermission: (permissionId: PermissionId, roleId: string, enabled: boolean) => void;
    onApplyPreset: (roleId: string, presetId: string) => void;
    hiddenPermissions?: PermissionId[];
    moduleStates?: Record<string, boolean>;
    canGrantSensitive?: boolean;
};

function roleColorHex(color: number): string | undefined {
    if (!color) return undefined;
    return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

const PERMISSIONS_BY_MODULE = MODULE_ORDER.reduce((acc, moduleKey) => {
    acc[moduleKey] = (Object.entries(PERMISSION_DETAILS) as [PermissionId, { module: PermissionModule }][])
        .filter(([, details]) => details.module === moduleKey)
        .map(([permissionId]) => permissionId);
    return acc;
}, {} as Record<PermissionModule, PermissionId[]>);

/**
 * Vue « Par rôle Discord » de la matrice RBAC : un seul rôle sélectionné,
 * ses permissions regroupées par domaine, les modèles rapides et l'état
 * effectif (modules actifs/inactifs). La matrice carte-par-permission reste
 * disponible dans l'onglet « Par permission (avancé) ».
 */
export function RolePermissionsView({
    roles,
    guildId,
    permState,
    onTogglePermission,
    onApplyPreset,
    hiddenPermissions = [],
    moduleStates,
    canGrantSensitive = false,
}: Props) {
    const [selectedRoleId, setSelectedRoleId] = useState(
        () => roles.find((role) => Object.values(permState).some((roleIds) => roleIds.includes(role.id)))?.id ?? "",
    );

    const selectedRole = roles.find((role) => role.id === selectedRoleId);
    const hidden = useMemo(() => new Set(hiddenPermissions), [hiddenPermissions]);
    const status = useMemo(
        () => selectedRoleId
            ? getRolePermissionStatus(permState, selectedRoleId, hiddenPermissions)
            : { assigned: [], effective: [], inactive: [] },
        [permState, selectedRoleId, hiddenPermissions],
    );
    const assigned = useMemo(() => new Set(status.assigned), [status.assigned]);
    const usablePresets = ROLE_PRESETS.filter((preset) => !preset.requiresSensitive || canGrantSensitive);
    const hasDashboard = assigned.has(PERMISSIONS.DASHBOARD_LOGIN);

    if (roles.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-border-strong bg-elevated/20 p-8 text-center">
                <p className="text-sm font-semibold text-foreground">Aucun rôle Discord disponible</p>
                <p className="mt-1 text-xs text-muted-foreground">
                    Vérifiez que le bot est bien présent sur le serveur, puis rechargez la page.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <section className="space-y-4 rounded-xl border border-border bg-elevated/40 p-5">
                <p className="text-xs leading-relaxed text-muted-foreground">
                    Un droit s&apos;applique seulement si la permission est cochée <strong className="text-foreground">et</strong> son module
                    activé. Les administrateurs Discord ont tous les droits sans configuration ; chacun peut créer et fermer ses propres
                    activités, fermer celles des autres demande <strong className="text-foreground">Modération des Activités</strong>.
                </p>
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                        <label
                            htmlFor="rbac-role-select"
                            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                        >
                            Rôle Discord à configurer
                        </label>
                        <Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
                            <SelectTrigger id="rbac-role-select" className="h-11 w-full sm:w-72">
                                <SelectValue placeholder="Choisir un rôle Discord" />
                            </SelectTrigger>
                            <SelectContent>
                                {roles.map((role) => (
                                    <SelectItem key={role.id} value={role.id}>
                                        {role.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {selectedRole && (
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="inline-flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2">
                                <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: roleColorHex(selectedRole.color) || "var(--muted-foreground)" }}
                                />
                                <span className="truncate text-sm font-semibold text-foreground">{selectedRole.name}</span>
                            </span>
                            <span className={cn(
                                "rounded-lg border px-2.5 py-1.5 text-xs font-bold",
                                hasDashboard
                                    ? "border-success/30 bg-success/10 text-success"
                                    : "border-border bg-surface text-muted-foreground",
                            )}>
                                {hasDashboard ? "Accès dashboard ✓" : "Sans accès dashboard"}
                            </span>
                            <span className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-bold text-foreground">
                                {status.effective.length} permission{status.effective.length > 1 ? "s" : ""} active{status.effective.length > 1 ? "s" : ""}
                            </span>
                        </div>
                    )}
                </div>

                {!selectedRole ? (
                    <p className="text-sm text-muted-foreground">
                        Sélectionnez un rôle Discord pour voir ses droits et les ajuster. Les modifications ne sont
                        enregistrées qu&apos;après avoir cliqué sur <strong>Sauvegarder</strong>.
                    </p>
                ) : (
                    <>
                        {selectedRole.id === guildId && (
                            <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                                Rôle <strong>@everyone</strong> : les permissions cochées s&apos;appliquent à tous les membres du serveur.
                            </p>
                        )}

                        {status.inactive.length > 0 && (
                            <p className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                                {status.inactive.length} permission{status.inactive.length > 1 ? "s" : ""} attribuée{status.inactive.length > 1 ? "s" : ""} à ce rôle
                                {status.inactive.length > 1 ? " sont inopérantes" : " est inopérante"} car le module correspondant est désactivé
                                (attribution conservée, elle redeviendra active à la réactivation).
                            </p>
                        )}

                        {assigned.has(PERMISSIONS.GAME_OPERATIONS) && !assigned.has(PERMISSIONS.GAME_MODERATE) && (
                            <p className="rounded-xl border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
                                Ce rôle organise ses propres activités : il ferme ses propres posts et runs. Pour fermer ou rouvrir
                                ceux des autres membres, cochez aussi <strong>Modération des Activités</strong>.
                            </p>
                        )}
                        {assigned.has(PERMISSIONS.GAME_MODERATE) && !assigned.has(PERMISSIONS.GAME_OPERATIONS) && (
                            <p className="rounded-xl border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
                                <strong>Modération des Activités</strong> ouvre la consultation et la clôture des posts/runs des autres,
                                sans création ni inscription : ajoutez <strong>Organisateur d&apos;Activités</strong> si ce rôle doit aussi
                                créer ou rejoindre des activités.
                            </p>
                        )}

                        <div className="space-y-2">
                            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                Modèles rapides (ajoutent leurs permissions au rôle)
                            </p>
                            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                {usablePresets.map((preset) => {
                                    const sensitiveBlocked = Boolean(preset.requiresSensitive && selectedRole.id === guildId);
                                    return (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            disabled={sensitiveBlocked}
                                            onClick={() => onApplyPreset(selectedRole.id, preset.id)}
                                            title={sensitiveBlocked ? "Le rôle @everyone ne peut pas recevoir une permission sensible." : undefined}
                                            className="min-h-11 rounded-xl border border-border bg-surface/60 p-3 text-left transition-colors hover:border-border-strong hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <span className="block text-sm font-semibold text-foreground">{preset.label}</span>
                                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{preset.description}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {!canGrantSensitive && (
                                <p className="text-xs text-muted-foreground">
                                    Les modèles contenant une permission sensible sont réservés aux administrateurs Discord.
                                </p>
                            )}
                        </div>
                    </>
                )}
            </section>

            {selectedRole && (
                <div className="space-y-8">
                    {MODULE_ORDER.map((moduleKey) => {
                        const permissionModule = PERMISSION_MODULES[moduleKey];
                        const modulePermissions = PERMISSIONS_BY_MODULE[moduleKey].filter((permissionId) => !hidden.has(permissionId));
                        if (modulePermissions.length === 0) return null;
                        const enabledCount = modulePermissions.filter((permissionId) => assigned.has(permissionId)).length;

                        return (
                            <section key={moduleKey} className="space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                                    <div className="flex min-w-0 items-center gap-3">
                                        <div
                                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-lg"
                                            style={{ backgroundColor: `${permissionModule.color}20`, border: `1px solid ${permissionModule.color}40` }}
                                        >
                                            <span>{permissionModule.icon}</span>
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="text-base font-bold tracking-tight" style={{ color: permissionModule.color }}>
                                                {permissionModule.label}
                                            </h3>
                                            <p className="text-xs text-muted-foreground">
                                                {enabledCount} / {modulePermissions.length} pour ce rôle
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                                    {modulePermissions.map((permissionId) => {
                                        const details = PERMISSION_DETAILS[permissionId];
                                        const checked = assigned.has(permissionId);
                                        const sensitiveLocked = Boolean(details.sensitive && !canGrantSensitive);
                                        const inputId = `role-perm-${selectedRole.id}-${permissionId.replace(/[^a-z0-9]/gi, "-")}`;
                                        const guildModules = (PERMISSION_GUILD_MODULES[permissionId] || []).map((key) => ({
                                            key,
                                            enabled: Boolean(moduleStates?.[key]),
                                        }));

                                        return (
                                            <div
                                                key={permissionId}
                                                className={cn(
                                                    "flex min-w-0 items-start gap-3 rounded-xl border p-3 transition-colors",
                                                    checked
                                                        ? "border-border-strong bg-elevated/60"
                                                        : "border-border bg-elevated/20",
                                                )}
                                            >
                                                <Checkbox
                                                    id={inputId}
                                                    checked={checked}
                                                    disabled={sensitiveLocked}
                                                    onCheckedChange={(value) => onTogglePermission(permissionId, selectedRole.id, value === true)}
                                                    className="mt-0.5"
                                                />
                                                <label
                                                    htmlFor={inputId}
                                                    className={cn(
                                                        "min-w-0 flex-1 select-none",
                                                        sensitiveLocked ? "cursor-not-allowed opacity-70" : "cursor-pointer",
                                                    )}
                                                >
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <span className="text-sm font-semibold text-foreground">{details.label}</span>
                                                        {details.sensitive && (
                                                            <span
                                                                className="rounded-md border px-2 py-0.5 text-caption font-bold uppercase tracking-wide"
                                                                style={{
                                                                    color: permissionModule.color,
                                                                    borderColor: `${permissionModule.color}50`,
                                                                    backgroundColor: `${permissionModule.color}15`,
                                                                }}
                                                                title="Réservée aux administrateurs Discord : un gestionnaire délégué ne peut ni l'octroyer ni la révoquer."
                                                            >
                                                                🔐 Sensible
                                                            </span>
                                                        )}
                                                        {sensitiveLocked && (
                                                            <span className="text-xs text-muted-foreground">(admin Discord requis)</span>
                                                        )}
                                                    </span>
                                                    <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                                                        {details.description}
                                                    </span>
                                                    {guildModules.length > 0 && moduleStates && (
                                                        <span className="mt-2 flex flex-wrap items-center gap-1.5">
                                                            <span className="text-xs font-medium text-muted-foreground">Module :</span>
                                                            {guildModules.map((guildModule) => (
                                                                <span
                                                                    key={guildModule.key}
                                                                    title={guildModule.enabled ? "Module activé" : "Module désactivé — permission inopérante"}
                                                                    className={cn(
                                                                        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-bold",
                                                                        guildModule.enabled
                                                                            ? "border-success/30 bg-success/10 text-success"
                                                                            : "border-border bg-muted/20 text-muted-foreground",
                                                                    )}
                                                                >
                                                                    <span className={cn(
                                                                        "h-1.5 w-1.5 rounded-full",
                                                                        guildModule.enabled ? "bg-success" : "bg-muted-foreground",
                                                                    )} />
                                                                    {GUILD_MODULE_LABELS[guildModule.key] || guildModule.key}
                                                                </span>
                                                            ))}
                                                        </span>
                                                    )}
                                                </label>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>
                        );
                    })}

                    {hiddenPermissions.length > 0 && (
                        <p className="px-1 text-xs text-muted-foreground">
                            {hiddenPermissions.length} permission{hiddenPermissions.length > 1 ? "s" : ""} masquée{hiddenPermissions.length > 1 ? "s" : ""} car
                            leur module est désactivé. Les attributions existantes sont conservées.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
