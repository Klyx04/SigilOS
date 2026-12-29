"use client";

import { useState, useEffect, useTransition } from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, Save, AlertTriangle, Hash, Bell, Users } from "lucide-react";
import { toast } from "sonner";
import { UnsavedChangesGuard, isDirty } from "@/components/ui/unsaved-changes-guard";
import { getPollSettings, updatePollSettings } from "@/server/actions/poll-actions";
import { cn } from "@/lib/utils";
import { getDiscordRolesAction, updateAllowedPingRolesAction } from "@/server/actions/user-actions";
import { PingRolesSelector } from "@/components/admin/ping-roles-selector";
import { DiscordChannelPicker } from "@/components/shared/DiscordChannelPicker";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface PollSettingsClientProps {
    guildId: string;
}

export function PollSettingsClient({ guildId }: PollSettingsClientProps) {
    const [channelId, setChannelId] = useState<string>("");
    const [isLoading, setIsLoading] = useState(true);
    const [isPending, startTransition] = useTransition();
    const [isConfigured, setIsConfigured] = useState(false);
    const [pollsPingRoleIds, setPollsPingRoleIds] = useState<string[]>([]);
    const [discordRoles, setDiscordRoles] = useState<{ id: string, name: string, color: string }[]>([]);

    // — Détection « modifications non sauvegardées » (snapshot chargé vs état courant)
    const [initialConfig, setInitialConfig] = useState<{ channelId: string; pollsPingRoleIds: string[] } | null>(null);
    const hasUnsavedChanges = isDirty(
        { channelId, pollsPingRoleIds: [...pollsPingRoleIds].sort() },
        initialConfig ? { channelId: initialConfig.channelId, pollsPingRoleIds: [...initialConfig.pollsPingRoleIds].sort() } : null
    );

    useEffect(() => {
        async function loadConfig() {
            const [result, rolesRes] = await Promise.all([
                getPollSettings(guildId),
                getDiscordRolesAction(guildId, { ignoreWhitelist: true })
            ]);
            if (result.success && result.data) {
                setChannelId(result.data.pollsNotifyChannelId || "");
                setIsConfigured(!!result.data.pollsNotifyChannelId);
                setPollsPingRoleIds(result.data.pollsPingRoleIds || []);
                setInitialConfig({
                    channelId: result.data.pollsNotifyChannelId || "",
                    pollsPingRoleIds: result.data.pollsPingRoleIds || [],
                });
            }
            if (rolesRes.success && rolesRes.roles) {
                setDiscordRoles(rolesRes.roles.filter((r: any) => r.name !== "@everyone") as any);
            }
            setIsLoading(false);
        }
        loadConfig();
    }, [guildId]);

    const handleSave = () => {
        startTransition(async () => {
            const result = await updatePollSettings(guildId, {
                pollsNotifyChannelId: channelId.trim() || null
            });
            const pingRolesResult = await updateAllowedPingRolesAction(guildId, pollsPingRoleIds, "polls");

            if (result.success && pingRolesResult.success) {
                toast.success("Configuration des sondages sauvegardée !");
                setIsConfigured(!!channelId.trim());
                setInitialConfig({ channelId: channelId.trim(), pollsPingRoleIds: [...pollsPingRoleIds] });
            } else {
                toast.error(result.error || pingRolesResult.error || "Erreur lors de la sauvegarde");
            }
        });
    };

    if (isLoading) {
        return (
            <div {...DA_DASHBOARD_SCOPE} className="da-portal flex items-center justify-center min-h-[300px]">
                <Loader2 className="w-8 h-8 animate-spin text-info" />
            </div>
        );
    }

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-sondages-settings space-y-6">
            <UnsavedChangesGuard hasUnsavedChanges={hasUnsavedChanges} />
            <Card className="da-sondages-panel bg-surface border-border">
                <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <CardTitle className="flex items-center gap-2">
                            <span className="da-sondages-icon p-2 rounded-lg">
                                <Bell className="w-5 h-5" />
                            </span>
                            Notifications de Sondages
                        </CardTitle>
                        {isConfigured ? (
                            <Badge className="bg-success/10 text-success border-success/20">
                                Connecté à Discord
                            </Badge>
                        ) : (
                            <Badge variant="outline" className="text-muted-foreground">
                                Mode Manuel
                            </Badge>
                        )}
                    </div>
                    <CardDescription>
                        Configurez les paramètres par défaut pour la publication de vos sondages sur Discord.
                    </CardDescription>
                </CardHeader>

                <CardContent className="space-y-6">
                    {/* Channel ID */}
                    <div className="space-y-2">
                        <Label className="text-muted-foreground flex items-center gap-2">
                            <Hash className="w-3.5 h-3.5" />
                            Salon d'annonce par défaut
                        </Label>
                        <DiscordChannelPicker
                            guildId={guildId}
                            value={channelId}
                            onChange={setChannelId}
                        />
                        <p className="text-caption text-muted-foreground">
                            Le salon où les nouveaux sondages seront publiés automatiquement si l'option est cochée lors de la création.
                        </p>
                    </div>

                    {/* Whitelist of Ping Roles */}
                    <div className="space-y-2 pt-2 border-t border-border">
                        <Label className="text-muted-foreground flex items-center gap-2">
                            <Users className="w-3.5 h-3.5 text-info" />
                            Rôles autorisés pour les mentions (Whitelist)
                        </Label>
                        <p className="text-caption text-muted-foreground mb-2">
                            Définissez quels rôles Discord les créateurs de sondages peuvent mentionner lors de la publication.
                        </p>
                        <PingRolesSelector
                            value={pollsPingRoleIds}
                            onChange={setPollsPingRoleIds}
                            roles={discordRoles}
                            description="Si la liste est vide, aucun rôle Discord ne sera disponible pour le ping/sélection dans les modales de création (seuls les administrateurs verront toujours tous les rôles)."
                        />
                    </div>

                    <div className="pt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border">
                        <div className="flex items-center gap-2 text-warning/80">
                            <AlertTriangle className="w-4 h-4" />
                            <span className="text-caption font-medium uppercase tracking-wide">
                                Vérifiez que le bot a les droits d'écriture
                            </span>
                        </div>
                        <Button
                            onClick={handleSave}
                            disabled={isPending}
                            className="da-sondages-btn-main bg-info hover:bg-info text-info-foreground min-w-[140px]"
                        >
                            {isPending ? (
                                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                            ) : (
                                <Save className="w-4 h-4 mr-2" />
                            )}
                            Sauvegarder
                            {hasUnsavedChanges && !isPending && <span className="ml-2 w-2 h-2 rounded-full bg-warning" title="Modifications non sauvegardées" />}
                        </Button>
                    </div>
                </CardContent>
            </Card>

            {/* Help Card */}
            <Card className="da-sondages-panel bg-info/5 border-info/10">
                <CardContent className="p-4 flex gap-3">
                    <span className="da-sondages-icon p-2 rounded-lg shrink-0 h-fit">
                        <Hash className="w-4 h-4" />
                    </span>
                    <div className="space-y-1">
                        <h4 className="text-sm font-medium text-info">Comment choisir un salon ?</h4>
                        <p className="text-xs text-info/70 leading-relaxed">
                            Sélectionnez le salon dans la liste déroulante — plus besoin de copier son identifiant.
                        </p>
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}
