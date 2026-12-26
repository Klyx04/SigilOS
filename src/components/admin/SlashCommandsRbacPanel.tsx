"use client";

import { useState, useMemo } from "react";
import { 
    Terminal, 
    ShieldCheck, 
    Save, 
    Hash,
    RefreshCw
} from "lucide-react";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Button } from "@/components/ui/button";
import { MultiSelect, type Option } from "@/components/ui/multi-select";
import { toast } from "sonner";
import { updateGuildSlashCommandPermissionAction, syncGuildCommandsAction } from "@/server/actions/slash-command-actions";

interface CommandItem {
    command: {
        name: string;
        description: string;
        usage: string;
        category: string;
        staffOnly?: boolean;
    };
    isEnabled: boolean;
    roleIds: string[];
    channelIds?: string[];
    config?: { addRoleId: string | null; removeRoleId: string | null } | null;
}

export function SlashCommandsRbacPanel({
    guildId,
    initialMatrix,
    discordRoles,
    discordChannels = []
}: {
    guildId: string;
    initialMatrix: CommandItem[];
    discordRoles: { id: string; name: string; color?: string }[];
    discordChannels?: { id: string; name: string }[];
}) {
    const [matrix, setMatrix] = useState<CommandItem[]>(
        initialMatrix.map(m => ({ ...m, channelIds: m.channelIds || [], config: m.config ?? null }))
    );
    const [isSaving, setIsSaving] = useState<string | null>(null);
    const [isSyncing, setIsSyncing] = useState(false);

    const handleSyncAll = async () => {
        setIsSyncing(true);
        try {
            const res = await syncGuildCommandsAction(guildId);
            if (!res.success) {
                toast.error(res.error || "Discord a refusé la synchronisation");
            } else if (res.throttled) {
                toast.info("Synchronisation déjà en cours — patiente quelques secondes.");
            } else {
                toast.success(`${res.count ?? 0} commande(s) synchronisée(s) avec Discord`);
                if (res.permissionDrift?.length) {
                    toast.info(
                        `Écart de dérogations sur ${res.permissionDrift.slice(0, 3).join(", ")} : un bot ne peut pas les écrire. Le bot les fait respecter à l'exécution ; pour les masquer aussi, règle-les dans Discord → Intégrations.`
                    );
                }
            }
        } catch {
            toast.error("Erreur de communication avec le serveur");
        } finally {
            setIsSyncing(false);
        }
    };

    const handleConfigChange = (commandName: string, patch: { addRoleId?: string | null; removeRoleId?: string | null }) => {
        setMatrix(prev => prev.map(item => {
            if (item.command.name !== commandName) return item;
            const current = item.config ?? { addRoleId: null, removeRoleId: null };
            return { ...item, config: { ...current, ...patch } };
        }));
    };

    // Helper sécurisé pour parser la couleur Discord (nombre entier ou hex string)
    const parseRoleColor = (rawColor: unknown): number | undefined => {
        if (typeof rawColor === "number") return rawColor > 0 ? rawColor : undefined;
        if (typeof rawColor === "string") {
            const cleaned = rawColor.replace(/^#/, "").trim();
            const parsed = parseInt(cleaned, 16);
            return !isNaN(parsed) && parsed > 0 ? parsed : undefined;
        }
        return undefined;
    };

    // Options mémorisées pour les dropdowns fluides
    const roleOptions: Option[] = useMemo(() => {
        return discordRoles.map(r => ({
            label: r.name,
            value: r.id,
            color: parseRoleColor(r.color)
        }));
    }, [discordRoles]);

    const channelOptions: Option[] = useMemo(() => {
        return discordChannels.map(c => ({
            label: `# ${c.name}`,
            value: c.id
        }));
    }, [discordChannels]);

    const handleToggleEnabled = (commandName: string) => {
        setMatrix(prev => prev.map(item => {
            if (item.command.name === commandName) {
                return { ...item, isEnabled: !item.isEnabled };
            }
            return item;
        }));
    };

    const handleRolesChange = (commandName: string, roleIds: string[]) => {
        setMatrix(prev => prev.map(item => {
            if (item.command.name === commandName) {
                return { ...item, roleIds };
            }
            return item;
        }));
    };

    const handleChannelsChange = (commandName: string, channelIds: string[]) => {
        setMatrix(prev => prev.map(item => {
            if (item.command.name === commandName) {
                return { ...item, channelIds };
            }
            return item;
        }));
    };

    const handleSave = async (commandName: string) => {
        const item = matrix.find(m => m.command.name === commandName);
        if (!item) return;

        setIsSaving(commandName);
        try {
            const res = await updateGuildSlashCommandPermissionAction({
                guildId,
                commandName,
                roleIds: item.roleIds,
                channelIds: item.channelIds || [],
                isEnabled: item.isEnabled,
                config: item.config ?? null,
            });

            if (res.success) {
                if (res.sync && !res.sync.ok) {
                    toast.warning(
                        `Enregistré — mais Discord a refusé la synchronisation : ${res.sync.error || "erreur inconnue"}`
                    );
                } else if (res.sync?.throttled) {
                    toast.success(`Permissions enregistrées (Discord venait d'être synchronisé).`);
                } else {
                    toast.success(
                        `Permissions pour /${commandName} enregistrées — le bot les applique à l'exécution.`
                    );
                    if (res.sync?.permissionDrift?.includes(`/${commandName}`)) {
                        toast.info(
                            `Discord applique encore une autre règle pour /${commandName} (dérogation posée à la main) : à corriger dans Discord → Intégrations.`
                        );
                    }
                }
            } else {
                toast.error(res.error || "Échec de l'enregistrement");
            }
        } catch {
            toast.error("Erreur de communication avec le serveur");
        } finally {
            setIsSaving(null);
        }
    };

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6">
            <div className="da-pilotage-panel p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-accent-soft da-pilotage-accent flex items-center justify-center border border-accent/20">
                            <Terminal className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div>
                            <h3 className="text-base font-bold text-foreground">Commandes Slash Discord</h3>
                            <p className="text-xs text-muted-foreground">
                                Rôles et salons sont appliqués par le bot <strong>à l&apos;exécution</strong> (refus
                                éphémère). Discord n&apos;autorise pas un bot à écrire les dérogations : pour
                                <em> masquer</em> aussi la commande, règle-la dans Discord → Intégrations.
                            </p>
                        </div>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleSyncAll()}
                        disabled={isSyncing}
                        className="text-xs shrink-0"
                    >
                        <RefreshCw className={cn("w-3.5 h-3.5 mr-1", isSyncing && "animate-spin")} />
                        {isSyncing ? "Synchronisation…" : "Resynchroniser Discord"}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {matrix.map((item) => (
                    <div 
                        key={item.command.name}
                        data-disabled={!item.isEnabled ? "true" : undefined}
                        className="da-pilotage-card p-4 flex flex-col justify-between gap-4"
                    >
                        <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <code className="text-sm font-bold font-mono da-pilotage-accent bg-accent-soft px-2 py-0.5 rounded-md">
                                            /{item.command.name}
                                        </code>
                                        <span className="text-[11px] font-semibold text-muted-foreground">
                                            {item.command.category}
                                        </span>
                                        {item.command.staffOnly && (
                                            <span className="text-[10px] font-semibold text-warning border border-warning/40 bg-warning/10 px-1.5 py-0.5 rounded-md">
                                                Staff
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground font-medium">
                                        {item.command.description}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => handleToggleEnabled(item.command.name)}
                                    aria-pressed={item.isEnabled}
                                    className={cn(
                                        "px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors shrink-0",
                                        item.isEnabled 
                                            ? "bg-success/10 text-success border-success/30"
                                            : "bg-danger/10 text-danger border-danger/30"
                                    )}
                                >
                                    {item.isEnabled ? "Activée" : "Désactivée"}
                                </button>
                            </div>

                            {/* Dropdown Rôles Discord */}
                            <div className="space-y-1.5 pt-2 border-t border-border/60">
                                <div className="flex items-center justify-between text-[11px]">
                                    <label className="font-semibold text-muted-foreground flex items-center gap-1.5">
                                        <ShieldCheck className="w-3.5 h-3.5 da-pilotage-accent" aria-hidden="true" />
                                        Rôles Discord Autorisés
                                    </label>
                                    <span className="text-[10px] font-mono">
                                        {item.roleIds.length === 0 ? (
                                            <span className="text-success font-semibold">Tous les membres</span>
                                        ) : (
                                            <span className="da-pilotage-accent font-semibold">{item.roleIds.length} rôle(s)</span>
                                        )}
                                    </span>
                                </div>
                                <MultiSelect
                                    options={roleOptions}
                                    selected={item.roleIds}
                                    onChange={(roles) => handleRolesChange(item.command.name, roles)}
                                    placeholder="Tous les membres (aucun filtre de rôle)"
                                    className="bg-muted/40 border-border hover:border-border-strong text-foreground text-xs min-h-[38px]"
                                    gouache
                                />
                            </div>

                            {/* Rôles +/− par défaut — /valider-recrue uniquement */}
                            {item.command.name === "valider-recrue" && (
                                <div className="space-y-1.5 pt-2 border-t border-border/60">
                                    <label className="font-semibold text-muted-foreground flex items-center gap-1.5 text-[11px]">
                                        <ShieldCheck className="w-3.5 h-3.5 da-pilotage-accent" aria-hidden="true" />
                                        Rôles appliqués par défaut
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        <label className="space-y-1 text-[11px] text-muted-foreground">
                                            Ajouter
                                            <select
                                                value={item.config?.addRoleId || ""}
                                                onChange={(e) => handleConfigChange(item.command.name, { addRoleId: e.target.value || null })}
                                                className="w-full bg-background/40 border border-border rounded-lg px-2 py-2 text-xs text-foreground"
                                            >
                                                <option value="">Aucun</option>
                                                {discordRoles.map((r) => (
                                                    <option key={r.id} value={r.id}>{r.name}</option>
                                                ))}
                                            </select>
                                        </label>
                                        <label className="space-y-1 text-[11px] text-muted-foreground">
                                            Retirer
                                            <select
                                                value={item.config?.removeRoleId || ""}
                                                onChange={(e) => handleConfigChange(item.command.name, { removeRoleId: e.target.value || null })}
                                                className="w-full bg-background/40 border border-border rounded-lg px-2 py-2 text-xs text-foreground"
                                            >
                                                <option value="">Aucun</option>
                                                {discordRoles.map((r) => (
                                                    <option key={r.id} value={r.id}>{r.name}</option>
                                                ))}
                                            </select>
                                        </label>
                                    </div>
                                    <p className="text-[10px] text-muted-foreground">
                                        Appliqués à chaque `/valider-recrue`, sauf rôles précisés dans la commande.
                                    </p>
                                </div>
                            )}

                            {/* Dropdown Salons Discord */}
                            <div className="space-y-1.5 pt-2 border-t border-border/60">
                                <div className="flex items-center justify-between text-[11px]">
                                    <label className="font-semibold text-muted-foreground flex items-center gap-1.5">
                                        <Hash className="w-3.5 h-3.5 da-pilotage-accent" aria-hidden="true" />
                                        Salons d&apos;exécution autorisés
                                    </label>
                                    <span className="text-[10px] font-mono">
                                        {(item.channelIds?.length || 0) === 0 ? (
                                            <span className="text-success font-semibold">Tous les salons</span>
                                        ) : (
                                            <span className="da-pilotage-accent font-semibold">{item.channelIds?.length} salon(s)</span>
                                        )}
                                    </span>
                                </div>
                                <MultiSelect
                                    options={channelOptions}
                                    selected={item.channelIds || []}
                                    onChange={(channels) => handleChannelsChange(item.command.name, channels)}
                                    placeholder="Tous les salons (exécutable partout)"
                                    className="bg-muted/40 border-border hover:border-border-strong text-foreground text-xs min-h-[38px]"
                                    gouache
                                />
                                <p className="text-[10px] text-muted-foreground">
                                    Discord masque une commande par <strong>rôle</strong>. Les salons sont un
                                    garde d&apos;exécution : hors de cette liste, le bot refuse proprement (message
                                    privé). Impossible côté Discord pour les salons de tickets, créés à la volée.
                                </p>
                            </div>
                        </div>

                        <div className="flex justify-end pt-2 border-t border-border/60">
                            <Button
                                size="sm"
                                disabled={isSaving === item.command.name}
                                onClick={() => handleSave(item.command.name)}
                                className="da-pilotage-primary h-11 px-4 rounded-lg text-xs gap-1.5"
                            >
                                <Save className="w-3.5 h-3.5" aria-hidden="true" />
                                {isSaving === item.command.name ? "Enregistrement..." : "Sauvegarder"}
                            </Button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
