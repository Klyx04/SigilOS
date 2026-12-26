"use client";

import { MultiSelect, type Option } from "@/components/ui/multi-select";
import { type PermissionId, PERMISSION_DETAILS, PERMISSIONS, GUILD_MODULE_LABELS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { Lock } from "lucide-react";

type Props = {
    permissionId: PermissionId;
    allRoles: Option[];
    allUsers: Option[];
    selectedRoleIds: string[];
    selectedUserIds: string[];
    onRolesChange: (roles: string[]) => void;
    onUsersChange: (users: string[]) => void;
    onSave: () => void;
    moduleColor?: string;
    locked?: boolean;    // grise la carte tant que DASHBOARD_ACCESS n'est pas configuré
    /** Permission sensible hors admin Discord : lecture seule (le serveur refuse toute modification). */
    sensitiveLocked?: boolean;
    hideUsers?: boolean; // cache la section "Membres Spécifiques"
    /**
     * Liens croisés §9 : toggles de guilde gouvernant cette permission
     * ({ key: ModuleKey, enabled }). Absent = aucun lien (toujours affichée).
     */
    guildModules?: Array<{ key: string; enabled: boolean }>;
};

export function PermissionCard({
    permissionId,
    allRoles,
    allUsers,
    selectedRoleIds,
    selectedUserIds,
    onRolesChange,
    onUsersChange,
    moduleColor,
    locked = false,
    sensitiveLocked = false,
    hideUsers = false,
    guildModules = [],
}: Props) {
    const details = PERMISSION_DETAILS[permissionId];
    const isConfigured = selectedRoleIds.length > 0 || selectedUserIds.length > 0;
    const isReadOnly = locked || sensitiveLocked;

    return (
        <div
            aria-disabled={isReadOnly || undefined}
            className={cn(
                "group relative flex flex-col gap-5 p-5 rounded-2xl border transition-colors duration-200",
                isReadOnly
                    ? "bg-surface/40 border-border opacity-50 cursor-not-allowed select-none"
                    : isConfigured
                        ? "bg-elevated/60 border-border-strong"
                        : "bg-elevated/20 border-border hover:bg-elevated/40"
            )}
            style={{
                borderColor: !isReadOnly && isConfigured ? `${moduleColor}50` : undefined
            }}
        >
            {/* Locked overlay */}
            {locked && (
                <div role="note" className="absolute inset-0 rounded-2xl z-20 flex flex-col items-center justify-center gap-2 pointer-events-auto cursor-not-allowed">
                    <Lock aria-hidden="true" className="w-5 h-5 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground font-medium text-center px-4">
                        Configurez d&apos;abord<br />🚪 Accès Dashboard
                    </p>
                </div>
            )}
            {sensitiveLocked && !locked && (
                <div role="note" className="absolute inset-0 rounded-2xl z-20 flex flex-col items-center justify-center gap-2 pointer-events-auto cursor-not-allowed">
                    <Lock aria-hidden="true" className="w-5 h-5 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground font-medium text-center px-4">
                        Réservé aux<br />administrateurs Discord
                    </p>
                </div>
            )}

            <div className="flex items-start justify-between gap-3 relative z-10">
                <div className="space-y-3">
                    <div className="flex items-center gap-2.5">
                        <div
                            className="w-2.5 h-2.5 rounded-full"
                            style={{
                                backgroundColor: isConfigured && !isReadOnly ? moduleColor : '#52525b'
                            }}
                        />
                        <h3 className="text-sm font-semibold text-foreground tracking-tight leading-none">
                            {details.label}
                        </h3>
                        {details.sensitive && (
                            <span
                                className="px-2 py-0.5 rounded-md text-caption font-bold uppercase tracking-wide border"
                                style={{
                                    color: moduleColor,
                                    borderColor: `${moduleColor}50`,
                                    backgroundColor: `${moduleColor}15`,
                                }}
                                title="Réservée aux administrateurs Discord : un gestionnaire délégué ne peut ni l'octroyer ni la révoquer."
                            >
                                🔐 Sensible
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-foreground leading-relaxed max-w-[240px]">
                        {details.description}
                    </p>
                    
                    {/* Modules / paramètres débloqués (#66) */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-xs font-medium text-muted-foreground">Débloque :</span>
                        {details.modules.map((mod, i) => (
                            <span 
                                key={i}
                                className="px-2 py-0.5 rounded-md bg-surface border border-border text-xs text-foreground"
                            >
                                {mod}
                            </span>
                        ))}
                    </div>
                    {guildModules.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs font-medium text-muted-foreground">Module :</span>
                            {guildModules.map((m) => (
                                <span
                                    key={m.key}
                                    title={m.enabled ? "Module activé" : "Module désactivé — permission inopérante"}
                                    className={cn(
                                        "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-bold",
                                        m.enabled
                                            ? "bg-success/10 border-success/30 text-success"
                                            : "bg-muted/20 border-border text-muted-foreground"
                                    )}
                                >
                                    <span className={cn(
                                        "w-1.5 h-1.5 rounded-full",
                                        m.enabled ? "bg-success" : "bg-muted-foreground"
                                    )} />
                                    {GUILD_MODULE_LABELS[m.key] || m.key}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                {isConfigured && !isReadOnly && (
                    <div
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold border shrink-0"
                        style={{ color: 'white', borderColor: `${moduleColor}60`, backgroundColor: moduleColor }}
                    >
                        Active
                    </div>
                )}
            </div>

            <div className="grid gap-4 relative z-10">
                <div className="space-y-2">
                    <label className="text-xs font-semibold text-foreground/60 uppercase tracking-wide ml-1 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-muted" />
                        Rôles Discord
                    </label>
                    <MultiSelect
                        options={allRoles}
                        selected={selectedRoleIds}
                        onChange={isReadOnly ? () => {} : onRolesChange}
                        placeholder={
                            permissionId === PERMISSIONS.DASHBOARD_LOGIN
                                ? "Tous les membres (accès de base)"
                                : "Aucun rôle assigné (Admins uniquement)"
                        }
                        className="bg-muted/50 border-border hover:border-border-strong transition-colors text-foreground"
                    />
                </div>
                {!hideUsers && (
                    <div className="space-y-2">
                        <label className="text-xs font-semibold text-foreground/60 uppercase tracking-wide ml-1 flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-muted" />
                            Membres Spécifiques
                        </label>
                        <MultiSelect
                            options={allUsers}
                            selected={selectedUserIds}
                            onChange={isReadOnly ? () => {} : onUsersChange}
                            placeholder="Aucun membre assigné"
                            className="bg-muted/50 border-border hover:border-border-strong transition-colors text-foreground"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
