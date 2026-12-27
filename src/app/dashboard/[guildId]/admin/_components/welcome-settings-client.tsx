"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { DiscordChannelPicker, DISCORD_FORUM_CHANNEL_TYPES } from "@/components/shared/DiscordChannelPicker";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    getWelcomeSettingsAdmin,
    updateWelcomeSettingsAdmin,
} from "@/server/actions/welcome-actions";

export function WelcomeSettingsClient({ guildId }: { guildId: string }) {
    const [loading, setLoading] = useState(true);
    const [enabled, setEnabled] = useState(false);
    const [dashboardEnabled, setDashboardEnabled] = useState(true);
    const [discordEnabled, setDiscordEnabled] = useState(false);
    const [channelId, setChannelId] = useState("");
    const [channelType, setChannelType] = useState<"text" | "forum">("text");
    const [pingRoleIds, setPingRoleIds] = useState<string[]>([]);
    const [roles, setRoles] = useState<{ id: string; name: string }[]>([]);
    const [isPending, startTransition] = useTransition();

    useEffect(() => {
        let active = true;
        getWelcomeSettingsAdmin(guildId).then((res) => {
            if (!active) return;
            if (res.success && res.data) {
                setEnabled(res.data.enabled);
                setDashboardEnabled(res.data.dashboardEnabled);
                setDiscordEnabled(res.data.discordEnabled);
                setChannelId(res.data.channelId);
                setChannelType(res.data.channelType);
                setPingRoleIds(res.data.pingRoleIds);
                setRoles(res.data.roles);
            } else {
                toast.error(res.error || "Réglages indisponibles");
            }
            setLoading(false);
        });
        return () => {
            active = false;
        };
    }, [guildId]);

    function handleSave() {
        startTransition(async () => {
            const res = await updateWelcomeSettingsAdmin(guildId, {
                enabled,
                dashboardEnabled,
                discordEnabled,
                channelId: channelId.trim() || null,
                channelType,
                pingRoleIds,
            });
            if (!res.success) {
                toast.error(res.error || "Enregistrement impossible");
                return;
            }
            toast.success("Réglages de bienvenue enregistrés");
        });
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
        );
    }

    return (
        <div className="space-y-5 rounded-lg border border-border bg-surface p-4 sm:p-5">
            <div>
                <h3 className="text-base font-semibold text-foreground">Bienvenue des nouveaux membres</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                    Salon d&apos;envoi (textuel ou forum), rôles autorisés à être mentionnés dans l&apos;embed et
                    interrupteurs d&apos;accueil. Le modèle et l&apos;envoi manuel vivent dans Membres &amp; Recrutement ▸ Bienvenue.
                </p>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background/40 p-2.5 text-sm text-foreground">
                    <Checkbox checked={enabled} onCheckedChange={(checked) => setEnabled(checked === true)} />
                    Module Bienvenue actif
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background/40 p-2.5 text-sm text-foreground">
                    <Checkbox checked={dashboardEnabled} onCheckedChange={(checked) => setDashboardEnabled(checked === true)} />
                    Journal sur le dashboard
                </label>
                <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background/40 p-2.5 text-sm text-foreground">
                    <Checkbox checked={discordEnabled} onCheckedChange={(checked) => setDiscordEnabled(checked === true)} />
                    Annonce Discord automatique
                </label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                    <Label className="text-xs text-muted-foreground">Salon de bienvenue (texte ou forum)</Label>
                    <DiscordChannelPicker
                        guildId={guildId}
                        value={channelId}
                        onChange={setChannelId}
                        allowedTypes={DISCORD_FORUM_CHANNEL_TYPES}
                        allowEmptyLabel="Aucun salon (envoi manuel désactivé)"
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="welcome-channel-type" className="text-xs text-muted-foreground">
                        Type d&apos;envoi
                    </Label>
                    <Select value={channelType} onValueChange={(value) => setChannelType(value as "text" | "forum")}>
                        <SelectTrigger id="welcome-channel-type" className="h-11">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="text">Salon textuel — un message</SelectItem>
                            <SelectItem value="forum">Forum — un nouveau sujet</SelectItem>
                        </SelectContent>
                    </Select>
                    <p className="text-caption text-muted-foreground">
                        Un forum reçoit un sujet dédié ; un salon textuel reçoit un message classique.
                    </p>
                </div>
            </div>

            <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">
                    Rôles autorisés dans les mentions de bienvenue ({pingRoleIds.length}/10)
                </Label>
                {roles.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border p-2.5 text-xs text-muted-foreground">
                        Aucun rôle Discord récupéré.
                    </p>
                ) : (
                    <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto rounded-md border border-border bg-background/40 p-2.5">
                        {roles.map((role) => {
                            const checked = pingRoleIds.includes(role.id);
                            return (
                                <label
                                    key={role.id}
                                    className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
                                >
                                    <Checkbox
                                        checked={checked}
                                        onCheckedChange={(next) =>
                                            setPingRoleIds((prev) =>
                                                next === true
                                                    ? [...new Set([...prev, role.id])].slice(0, 10)
                                                    : prev.filter((id) => id !== role.id),
                                            )
                                        }
                                    />
                                    @{role.name}
                                </label>
                            );
                        })}
                    </div>
                )}
                <p className="text-caption text-muted-foreground">
                    Fail-closed : toute mention dont le rôle n&apos;est pas dans cette liste est ignorée à l&apos;envoi.
                </p>
            </div>

            <div className="flex justify-end">
                <Button onClick={handleSave} disabled={isPending} className="gap-2">
                    {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Enregistrer
                </Button>
            </div>
        </div>
    );
}
