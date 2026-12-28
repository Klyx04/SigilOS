"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Send, Settings, UserPlus } from "lucide-react";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { GameIcon } from "@/components/shared/game-icon";
import {
    appendWelcomePersonalNote,
    fillWelcomeTemplate,
    splitWelcomePreviewParts,
} from "@/lib/trial-checklist";
import {
    getWelcomeComposerData,
    getWelcomeMemberPreview,
    sendWelcomeEmbed,
    type WelcomeComposerData,
    type WelcomeMemberContext,
} from "@/server/actions/welcome-actions";

interface MemberWelcomeDialogProps {
    guildId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    memberRef: { profileId?: string | null; discordId?: string | null };
    displayName: string;
    welcomeSentAt?: string | null;
    welcomeSentByName?: string | null;
    onSent?: (result: { welcomeSentAt: string; welcomeSentByName: string }) => void;
}

export function MemberWelcomeDialog({
    guildId,
    open,
    onOpenChange,
    memberRef,
    displayName,
    welcomeSentAt,
    welcomeSentByName,
    onSent,
}: MemberWelcomeDialogProps) {
    const [loading, setLoading] = useState(false);
    const [config, setConfig] = useState<WelcomeComposerData | null>(null);
    const [preview, setPreview] = useState<(WelcomeMemberContext & { guildName: string }) | null>(null);
    const [roleIds, setRoleIds] = useState<string[]>([]);
    const [personalNote, setPersonalNote] = useState("");
    const [isSending, startSend] = useTransition();

    const refKey = `${memberRef.profileId ?? ""}|${memberRef.discordId ?? ""}`;

    useEffect(() => {
        if (!open) return;
        let active = true;
        setLoading(true);
        setPersonalNote("");
        Promise.all([getWelcomeComposerData(guildId), getWelcomeMemberPreview(guildId, memberRef)])
            .then(([cfgRes, prevRes]) => {
                if (!active) return;
                if (cfgRes.success && cfgRes.data) {
                    setConfig(cfgRes.data);
                    setRoleIds(cfgRes.data.pingRoleIds);
                } else {
                    setConfig(null);
                    toast.error(cfgRes.error || "Configuration de bienvenue indisponible");
                }
                if (prevRes.success && prevRes.data) {
                    setPreview(prevRes.data);
                } else {
                    setPreview(null);
                }
            })
            .catch(() => {
                if (active) toast.error("Impossible de charger l'aperçu de bienvenue.");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, guildId, refKey]);

    const previewTitle = config && preview ? fillWelcomeTemplate(config.title, preview.vars) : config?.title ?? "";
    const rawDescription =
        config && preview
            ? appendWelcomePersonalNote(fillWelcomeTemplate(config.description, preview.vars), personalNote)
            : "";
    const descriptionParts = splitWelcomePreviewParts(rawDescription, preview?.displayName || displayName);
    const selectedRoles = (config?.availablePingRoles ?? []).filter((role) => roleIds.includes(role.id));
    const alreadySent = Boolean(welcomeSentAt);

    function handleSend() {
        if (!config) return;
        if (!config.channelId) {
            toast.error("Configure d'abord un salon de bienvenue dans Paramètres ▸ Bienvenue.");
            return;
        }
        startSend(async () => {
            const res = await sendWelcomeEmbed(guildId, {
                member: memberRef,
                title: config.title,
                description: config.description,
                personalNote: personalNote.trim() || undefined,
                roleIds,
            });
            if (!res.success) {
                toast.error(res.error || "Envoi impossible");
                return;
            }
            toast.success(`Embed de bienvenue envoyé pour ${displayName}`);
            if (res.data) onSent?.(res.data);
            onOpenChange(false);
        });
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <UserPlus className="h-4 w-4 text-accent" aria-hidden="true" />
                        Accueillir {displayName} sur Discord
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                        Le modèle est repris des réglages de la guilde. Tu peux ajouter un mot perso juste pour cet envoi.
                    </DialogDescription>
                </DialogHeader>

                {loading ? (
                    <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                        Préparation de l&apos;embed…
                    </div>
                ) : !config ? (
                    <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        Impossible de charger le modèle de bienvenue.
                    </p>
                ) : (
                    <div className="space-y-4">
                        {alreadySent && welcomeSentAt && (
                            <div className="flex items-center gap-2 rounded-md border border-success/40 bg-surface px-3 py-2 text-xs text-success">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                    Déjà accueilli le{" "}
                                    {new Date(welcomeSentAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                                    {welcomeSentByName ? ` par ${welcomeSentByName}` : ""}. Renvoyer publiera un nouveau message.
                                </span>
                            </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background/40 px-3 py-2 text-xs">
                            {config.channelId ? (
                                <span className="font-medium text-success">
                                    Salon cible · {config.channelType === "forum" ? "Forum (nouveau sujet)" : "Salon textuel"}
                                </span>
                            ) : (
                                <span className="font-medium text-warning">Aucun salon de bienvenue configuré</span>
                            )}
                            <Link
                                href={`/dashboard/${guildId}/admin/settings?tab=bienvenue`}
                                className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
                            >
                                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                                Régler
                            </Link>
                        </div>

                        <div className="space-y-1.5">
                            <p className="text-caption uppercase tracking-wide text-muted-foreground">
                                Aperçu Discord
                            </p>
                            <p className="text-xs text-muted-foreground">
                                Mentions :{" "}
                                <span className="font-medium text-foreground">
                                    {[...selectedRoles.map((r) => `@${r.name}`), `@${preview?.displayName || displayName}`].join(" ")}
                                </span>
                            </p>
                            <div className="rounded-lg border border-border bg-surface p-3.5">
                                <div className="flex items-start gap-3">
                                    <span className="h-10 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                                    <div className="min-w-0 flex-1 space-y-2">
                                        <p className="text-sm font-semibold text-foreground">{previewTitle || "Titre de l'embed"}</p>
                                        <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
                                            {descriptionParts.map((part, idx) =>
                                                part.kind === "mention" ? (
                                                    <span
                                                        key={idx}
                                                        className="rounded bg-accent-soft px-1 py-0.5 font-medium text-accent"
                                                    >
                                                        {part.text}
                                                    </span>
                                                ) : (
                                                    <span key={idx}>{part.text}</span>
                                                ),
                                            )}
                                        </p>
                                        {preview && (
                                            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2 text-caption text-muted-foreground">
                                                <Avatar className="h-6 w-6 rounded-md">
                                                    <AvatarImage src={preview.image ?? undefined} alt="" />
                                                    <AvatarFallback className="rounded-md text-[10px]">
                                                        {preview.displayName.slice(0, 2).toUpperCase()}
                                                    </AvatarFallback>
                                                </Avatar>
                                                <span className="inline-flex items-center gap-1">
                                                    {preview.classIconUrl ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={preview.classIconUrl} alt="" className="h-4 w-4 object-contain" />
                                                    ) : (
                                                        <GameIcon src="shiny-sword.png" className="h-3.5 w-3.5" />
                                                    )}
                                                    {preview.vars.classe}
                                                </span>
                                                <span>· {preview.vars.niveau}</span>
                                                <span>· {preview.vars.succes} succès</span>
                                                <span>· {preview.vars.serveur}</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <label className="block space-y-1.5">
                            <span className="text-xs font-medium text-foreground">Mot perso du staff (optionnel)</span>
                            <Textarea
                                value={personalNote}
                                onChange={(e) => setPersonalNote(e.target.value)}
                                maxLength={400}
                                rows={2}
                                placeholder="Ex. Ravi de t'avoir parmi nous, n'hésite pas à passer en vocal ce soir !"
                                className="text-xs"
                            />
                        </label>

                        {config.availablePingRoles.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-xs font-medium text-muted-foreground">
                                    Rôles à mentionner ({selectedRoles.length}/{config.availablePingRoles.length})
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    {config.availablePingRoles.map((role) => {
                                        const checked = roleIds.includes(role.id);
                                        return (
                                            <label
                                                key={role.id}
                                                className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background/40 px-2.5 py-1.5 text-xs text-foreground"
                                            >
                                                <Checkbox
                                                    checked={checked}
                                                    onCheckedChange={(next) =>
                                                        setRoleIds((prev) =>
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
                            </div>
                        )}
                    </div>
                )}

                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSending}>
                        Annuler
                    </Button>
                    <Button
                        type="button"
                        onClick={handleSend}
                        disabled={isSending || loading || !config || !config.channelId}
                        className="gap-2"
                    >
                        {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        {alreadySent ? "Renvoyer sur Discord" : "Envoyer sur Discord"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
