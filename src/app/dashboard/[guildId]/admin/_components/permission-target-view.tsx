"use client";

import { useMemo, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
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
import { ROLE_PRESETS, getPermissionStatusForTarget } from "@/lib/rbac-presets";
import { cn } from "@/lib/utils";

type Role = {
    id: string;
    name: string;
    color: number;
};

export type TargetMemberOption = {
    label: string;
    value: string;
};

type Props = {
    roles: Role[];
    members: TargetMemberOption[];
    guildId: string;
    usersMappingEnabled: boolean;
    permState: Record<PermissionId, string[]>;
    userState: Record<PermissionId, string[]>;
    onToggleRolePermission: (permissionId: PermissionId, roleId: string, enabled: boolean) => void;
    onToggleUserPermission: (permissionId: PermissionId, userId: string, enabled: boolean) => void;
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

const NO_HIDDEN_PERMISSIONS: PermissionId[] = [];

/**
 * Vue unique « Qui ? → Quoi ? » de la matrice RBAC.
 *
 * Une seule liste de droits, pour une seule cible à la fois : un rôle Discord
 * (modèles rapides disponibles) ou un membre précis (exception individuelle).
 * Les deux onglets historiques « par rôle » / « par permission » disparaissent :
 * il n'y a plus qu'un parcours et un seul bouton Sauvegarder.
 */
export function PermissionTargetView({
    roles,
    members,
    guildId,
    usersMappingEnabled,
    permState,
    userState,
    onToggleRolePermission,
    onToggleUserPermission,
    onApplyPreset,
    hiddenPermissions = NO_HIDDEN_PERMISSIONS,
    moduleStates,
    canGrantSensitive = false,
}: Props) {
    const initialRoleId = (
        roles.find((role) => Object.values(permState).some((roleIds) => roleIds.includes(role.id))) ?? roles[0]
    )?.id ?? "";
    const [targetType, setTargetType] = useState<"role" | "member">("role");
    const [selectedRoleId, setSelectedRoleId] = useState(initialRoleId);
    const [selectedMemberId, setSelectedMemberId] = useState(members[0]?.value ?? "");

    const hidden = useMemo(() => new Set(hiddenPermissions), [hiddenPermissions]);
    const targetId = targetType === "role" ? selectedRoleId : selectedMemberId;
    const selectedRole = roles.find((role) => role.id === selectedRoleId);
    const selectedMember = members.find((member) => member.value === selectedMemberId);
    const mapping = targetType === "role" ? permState : userState;

    const status = useMemo(
        () => targetId
            ? getPermissionStatusForTarget(mapping, targetId, hiddenPermissions)
            : { assigned: [] as PermissionId[], effective: [] as PermissionId[], inactive: [] as PermissionId[] },
        [mapping, targetId, hiddenPermissions],
    );
    const assigned = useMemo(() => new Set(status.assigned), [status.assigned]);
    const isRoleTarget = targetType === "role";
    const hasDashboard = assigned.has(PERMISSIONS.DASHBOARD_LOGIN);
    const selectedRoleIsEveryone = isRoleTarget && selectedRoleId === guildId;

    const usablePresets = ROLE_PRESETS.filter(
        (preset) => !preset.requiresSensitive || (canGrantSensitive && !selectedRoleIsEveryone),
    );

    const visibleByModule = MODULE_ORDER.map((moduleKey) => ({
        moduleKey,
        permissions: PERMISSIONS_BY_MODULE[moduleKey].filter((permissionId) => !hidden.has(permissionId)),
    })).filter((group) => group.permissions.length > 0);

    const handleToggle = (permissionId: PermissionId, enabled: boolean) => {
        if (!targetId) return;
        if (isRoleTarget) onToggleRolePermission(permissionId, targetId, enabled);
        else onToggleUserPermission(permissionId, targetId, enabled);
    };

    if (roles.length === 0) {
        return (
            <div className="rounded-lg border border-dashed border-border-strong bg-surface/20 p-8 text-center">
                <p className="text-sm font-semibold text-foreground">Aucun rôle Discord disponible</p>
                <p className="mt-1 text-xs text-muted-foreground">
                    Vérifiez que le bot est bien présent sur le serveur, puis rechargez la page.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <section className="space-y-4 rounded-lg border border-border bg-surface/50 p-4 sm:p-5">
                <p className="text-xs leading-relaxed text-muted-foreground">
                    <strong className="text-foreground">1.</strong> Choisissez qui reçoit les droits.{" "}
                    <strong className="text-foreground">2.</strong> Cochez ce qu&apos;il peut faire. Rien n&apos;est appliqué
                    avant de cliquer sur <strong className="text-foreground">Sauvegarder</strong>.
                </p>

                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="min-w-0 space-y-1.5">
                        <span id="rbac-target-type-label" className="text-xs font-semibold text-muted-foreground">
                            Destinataire
                        </span>
                        <div
                            role="group"
                            aria-labelledby="rbac-target-type-label"
                            className="inline-flex w-full rounded-lg border border-border bg-background/40 p-1 sm:w-auto"
                        >
                            <button
                                type="button"
                                aria-pressed={isRoleTarget}
                                onClick={() => setTargetType("role")}
                                className={cn(
                                    "min-h-11 flex-1 rounded-md px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:flex-none",
                                    isRoleTarget
                                        ? "bg-surface text-foreground"
                                        : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                                )}
                            >
                                Un rôle Discord
                            </button>
                            <button
                                type="button"
                                aria-pressed={!isRoleTarget}
                                disabled={!usersMappingEnabled || members.length === 0}
                                title={
                                    !usersMappingEnabled
                                        ? "Permissions individuelles désactivées par la plateforme"
                                        : members.length === 0
                                            ? "Aucun membre avec un compte Discord lié"
                                            : undefined
                                }
                                onClick={() => setTargetType("member")}
                                className={cn(
                                    "min-h-11 flex-1 rounded-md px-4 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none",
                                    !isRoleTarget
                                        ? "bg-surface text-foreground"
                                        : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
                                )}
                            >
                                Un membre précis
                            </button>
                        </div>
                    </div>

                    <div className="min-w-0 space-y-1.5">
                        <label htmlFor="rbac-target-select" className="block text-xs font-semibold text-muted-foreground">
                            {isRoleTarget ? "Rôle Discord à configurer" : "Membre à configurer"}
                        </label>
                        {isRoleTarget ? (
                            <Select value={selectedRoleId} onValueChange={setSelectedRoleId}>
                                <SelectTrigger id="rbac-target-select" className="h-11 w-full sm:w-72">
                                    <SelectValue placeholder="Choisir un rôle Discord" />
                                </SelectTrigger>
                                <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                    {roles.map((role) => (
                                        <SelectItem key={role.id} value={role.id}>
                                            {role.name}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        ) : (
                            <Select value={selectedMemberId} onValueChange={setSelectedMemberId}>
                                <SelectTrigger id="rbac-target-select" className="h-11 w-full sm:w-72">
                                    <SelectValue placeholder="Choisir un membre" />
                                </SelectTrigger>
                                <SelectContent {...DA_DASHBOARD_SCOPE} className="da-portal border-border bg-background">
                                    {members.map((member) => (
                                        <SelectItem key={member.value} value={member.value}>
                                            {member.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                </div>

                {selectedRole && isRoleTarget && (
                    <div className="space-y-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="inline-flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background/40 px-3 py-2">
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
                                    : "border-border bg-background/40 text-muted-foreground",
                            )}>
                                {hasDashboard ? "Accès dashboard ✓" : "Sans accès dashboard"}
                            </span>
                            <span className="rounded-lg border border-border bg-background/40 px-2.5 py-1.5 text-xs font-bold text-foreground">
                                {status.effective.length} permission{status.effective.length > 1 ? "s" : ""} active{status.effective.length > 1 ? "s" : ""}
                            </span>
                        </div>

                        {selectedRoleIsEveryone && (
                            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                                Rôle <strong>@everyone</strong> : les permissions cochées s&apos;appliquent à tous les membres du serveur.
                            </p>
                        )}
                        {status.inactive.length > 0 && (
                            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                                {status.inactive.length} permission{status.inactive.length > 1 ? "s" : ""} attribuée{status.inactive.length > 1 ? "s" : ""} à ce rôle
                                {status.inactive.length > 1 ? " sont inopérantes" : " est inopérante"} car le module correspondant est désactivé
                                (attribution conservée, elle redeviendra active à la réactivation).
                            </p>
                        )}
                        {assigned.has(PERMISSIONS.GAME_OPERATIONS) && !assigned.has(PERMISSIONS.GAME_MODERATE) && (
                            <p className="rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
                                Ce rôle organise ses propres activités : il ferme ses propres posts et runs. Pour fermer ou rouvrir
                                ceux des autres membres, cochez aussi <strong>Modération des Activités</strong>.
                            </p>
                        )}
                        {assigned.has(PERMISSIONS.GAME_MODERATE) && !assigned.has(PERMISSIONS.GAME_OPERATIONS) && (
                            <p className="rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
                                <strong>Modération des Activités</strong> ouvre la consultation et la clôture des posts/runs des autres,
                                sans création ni inscription : ajoutez <strong>Organisateur d&apos;Activités</strong> si ce rôle doit aussi
                                créer ou rejoindre des activités.
                            </p>
                        )}

                        {usablePresets.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-xs font-semibold text-muted-foreground">
                                    Modèles rapides (ajoutent leurs permissions au rôle)
                                </p>
                                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                                    {usablePresets.map((preset) => (
                                        <button
                                            key={preset.id}
                                            type="button"
                                            onClick={() => onApplyPreset(selectedRole.id, preset.id)}
                                            className="min-h-11 rounded-lg border border-border bg-background/40 p-3 text-left transition-colors hover:border-border-strong hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                                        >
                                            <span className="block text-sm font-semibold text-foreground">{preset.label}</span>
                                            <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{preset.description}</span>
                                        </button>
                                    ))}
                                </div>
                                {!canGrantSensitive && (
                                    <p className="text-xs text-muted-foreground">
                                        Les modèles contenant une permission sensible sont réservés aux administrateurs Discord.
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {selectedMember && !isRoleTarget && (
                    <div className="space-y-3">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="inline-flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background/40 px-3 py-2">
                                <span className="truncate text-sm font-semibold text-foreground">{selectedMember.label}</span>
                            </span>
                            <span className={cn(
                                "rounded-lg border px-2.5 py-1.5 text-xs font-bold",
                                hasDashboard
                                    ? "border-success/30 bg-success/10 text-success"
                                    : "border-border bg-background/40 text-muted-foreground",
                            )}>
                                {hasDashboard ? "Accès dashboard ✓" : "Sans accès dashboard"}
                            </span>
                            <span className="rounded-lg border border-border bg-background/40 px-2.5 py-1.5 text-xs font-bold text-foreground">
                                {status.effective.length} permission{status.effective.length > 1 ? "s" : ""} individuelle{status.effective.length > 1 ? "s" : ""}
                            </span>
                        </div>
                        <p className="rounded-lg border border-info/30 bg-info/10 px-3 py-2 text-xs text-info">
                            <strong>Exception individuelle</strong> : ces droits s&apos;ajoutent à ceux des rôles Discord du membre et le
                            concernent seul, même s&apos;il change de rôle. Cochez <strong>Accès Dashboard</strong> si aucun de ses rôles ne l&apos;ouvre.
                        </p>
                        {status.inactive.length > 0 && (
                            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
                                {status.inactive.length} permission{status.inactive.length > 1 ? "s" : ""} attribuée{status.inactive.length > 1 ? "s" : ""} à ce membre
                                {status.inactive.length > 1 ? " sont inopérantes" : " est inopérante"} car le module correspondant est désactivé.
                            </p>
                        )}
                    </div>
                )}

                {!targetId && (
                    <p className="text-sm text-muted-foreground">
                        {isRoleTarget
                            ? "Sélectionnez un rôle Discord pour voir ses droits et les ajuster."
                            : "Sélectionnez un membre pour lui accorder une exception individuelle."}
                    </p>
                )}
            </section>

            {targetId && (
                <div className="space-y-6">
                    {visibleByModule.map(({ moduleKey, permissions }) => {
                        const permissionModule = PERMISSION_MODULES[moduleKey];
                        const enabledCount = permissions.filter((permissionId) => assigned.has(permissionId)).length;

                        return (
                            <section key={moduleKey} className="space-y-2.5">
                                <div className="flex min-w-0 items-center gap-3 px-1">
                                    <div
                                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-lg"
                                        style={{ backgroundColor: `${permissionModule.color}20`, border: `1px solid ${permissionModule.color}40` }}
                                    >
                                        <span>{permissionModule.icon}</span>
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="text-base font-bold tracking-tight" style={{ color: permissionModule.color }}>
                                            {permissionModule.label}
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                            {enabledCount} / {permissions.length} {isRoleTarget ? "pour ce rôle" : "pour ce membre"}
                                        </p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                                    {permissions.map((permissionId) => {
                                        const details = PERMISSION_DETAILS[permissionId];
                                        const checked = assigned.has(permissionId);
                                        const sensitiveLocked = Boolean(details.sensitive && !canGrantSensitive);
                                        const inputId = `rbac-target-${targetId}-${permissionId.replace(/[^a-z0-9]/gi, "-")}`;
                                        const guildModules = (PERMISSION_GUILD_MODULES[permissionId] || []).map((key) => ({
                                            key,
                                            enabled: Boolean(moduleStates?.[key]),
                                        }));

                                        return (
                                            <div
                                                key={permissionId}
                                                className={cn(
                                                    "flex min-w-0 items-start gap-3 rounded-lg border p-3 transition-colors",
                                                    checked
                                                        ? "border-border-strong bg-surface"
                                                        : "border-border bg-background/30",
                                                )}
                                            >
                                                <Checkbox
                                                    id={inputId}
                                                    checked={checked}
                                                    disabled={sensitiveLocked}
                                                    onCheckedChange={(value) => handleToggle(permissionId, value === true)}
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
                                                                className="rounded-md border px-2 py-0.5 text-caption font-bold"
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

                </div>
            )}
        </div>
    );
}
