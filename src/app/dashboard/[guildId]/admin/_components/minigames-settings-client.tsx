"use client";

import { useEffect, useState, useTransition } from "react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Loader2, Save, Gamepad2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { UnsavedChangesGuard, isDirty } from "@/components/ui/unsaved-changes-guard";
import { DiscordChannelPicker } from "@/components/shared/DiscordChannelPicker";
import {
    getMiniGameNotifySettings,
    saveMiniGameNotifySettings,
} from "@/server/actions/minigames-settings-actions";

interface MiniGamesSettingsClientProps {
    guildId: string;
}

export function MiniGamesSettingsClient({ guildId }: MiniGamesSettingsClientProps) {
    const [channelId, setChannelId] = useState("");
    const [initialConfig, setInitialConfig] = useState<{ channelId: string } | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [isPending, startTransition] = useTransition();

    const hasUnsavedChanges = isDirty({ channelId }, initialConfig);

    useEffect(() => {
        let active = true;
        async function loadConfig() {
            const res = await getMiniGameNotifySettings(guildId);
            if (!active) return;
            if (res.success) {
                const next = res.data.skullKingNotifyChannelId ?? "";
                setChannelId(next);
                setInitialConfig({ channelId: next });
                setLoadError(null);
            } else {
                setLoadError(res.error || "Réglages indisponibles.");
            }
            setIsLoading(false);
        }
        loadConfig();
        return () => {
            active = false;
        };
    }, [guildId]);

    const handleSave = () => {
        startTransition(async () => {
            const trimmed = channelId.trim();
            const result = await saveMiniGameNotifySettings(guildId, trimmed || null);
            if (result.success) {
                toast.success("Réglages des mini-jeux enregistrés.");
                setChannelId(trimmed);
                setInitialConfig({ channelId: trimmed });
            } else {
                toast.error(result.error || "Erreur lors de la sauvegarde");
            }
        });
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-[300px]">
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300 text-left">
            <UnsavedChangesGuard hasUnsavedChanges={hasUnsavedChanges} />

            {loadError && (
                <div className="flex items-center gap-3 p-4 rounded-xl border border-warning/30 bg-warning/10 text-warning">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <p className="text-xs font-medium">{loadError}</p>
                </div>
            )}

            <Card className="bg-surface/60 border-border overflow-hidden max-w-4xl">
                <CardHeader>
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                        <CardTitle className="flex items-center gap-2 text-foreground font-black uppercase tracking-tighter">
                            <span className="bg-warning/20 text-warning p-2 rounded-lg">
                                <Gamepad2 className="w-5 h-5" />
                            </span>
                            Notifications de parties — Skull King
                        </CardTitle>
                        {channelId.trim() ? (
                            <Badge className="bg-success/10 text-success border-success/20">Actif</Badge>
                        ) : (
                            <Badge variant="outline" className="text-muted-foreground">Désactivé</Badge>
                        )}
                    </div>
                    <CardDescription className="text-xs font-medium text-muted-foreground">
                        Quand un salon du Roi des Crânes est créé, le bot publie un message avec un bouton
                        « Rejoindre le salon » qui ouvre le lobby directement dans SigilOS.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="space-y-2">
                        <Label className="text-caption uppercase font-black text-muted-foreground ml-1">
                            Salon Discord
                        </Label>
                        <DiscordChannelPicker
                            guildId={guildId}
                            value={channelId}
                            onChange={setChannelId}
                            placeholder="Sélectionner un salon..."
                            allowEmptyLabel="Désactivé (aucune notification)"
                        />
                        <p className="text-caption text-muted-foreground ml-1">
                            Une notification est envoyée à chaque salon créé, sans mention globale.
                            Laisse désactivé pour n&apos;envoyer aucun message Discord. Le bot doit pouvoir
                            voir et écrire dans le salon.
                        </p>
                    </div>
                </CardContent>
            </Card>

            <div className="flex justify-end max-w-4xl">
                <Button
                    onClick={handleSave}
                    disabled={isPending}
                    className="min-w-[200px] font-bold h-12"
                >
                    {isPending ? (
                        <Loader2 className="w-4 h-4 animate-spin mr-2" />
                    ) : (
                        <Save className="w-4 h-4 mr-2" />
                    )}
                    ENREGISTRER
                    {hasUnsavedChanges && !isPending && (
                        <span
                            className="ml-2 w-2 h-2 rounded-full bg-current animate-pulse"
                            title="Modifications non sauvegardées"
                        />
                    )}
                </Button>
            </div>
        </div>
    );
}
