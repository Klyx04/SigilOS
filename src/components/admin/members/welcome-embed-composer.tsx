"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Save, Send, Settings, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import type { RosterRow } from "@/lib/member-roster";
import { fillWelcomeTemplate } from "@/lib/trial-checklist";
import {
    getWelcomeComposerData,
    getWelcomeMemberPreview,
    saveWelcomeTemplate,
    sendWelcomeEmbed,
    type WelcomeComposerData,
    type WelcomeMemberContext,
} from "@/server/actions/welcome-actions";

type MemberOption = {
    key: string;
    label: string;
    ref: { profileId?: string | null; discordId?: string | null };
};

export function WelcomeEmbedComposer({
    guildId,
    rows,
}: {
    guildId: string;
    rows: RosterRow[];
}) {
    const options = useMemo<MemberOption[]>(() => {
        return rows
            .filter((row) => Boolean(row.profileId || row.discordId))
            .map((row) => ({
                key: row.key,
                label: row.displayName,
                ref: row.profileId ? { profileId: row.profileId } : { discordId: row.discordId },
            }));
    }, [rows]);

    const [loading, setLoading] = useState(true);
    const [config, setConfig] = useState<WelcomeComposerData | null>(null);
    const [selectedKey, setSelectedKey] = useState<string>("");
    const [preview, setPreview] = useState<(WelcomeMemberContext & { guildName: string }) | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    const [roleIds, setRoleIds] = useState<string[]>([]);
    const [isSaving, startSave] = useTransition();
    const [isSending, startSend] = useTransition();

    useEffect(() => {
        let active = true;
        (async () => {
            const res = await getWelcomeComposerData(guildId);
            if (!active) return;
            if (!res.success || !res.data) {
                toast.error(res.error || "Configuration indisponible");
                setLoading(false);
                return;
            }
            setConfig(res.data);
            setTitle(res.data.title);
            setDescription(res.data.description);
            setRoleIds(res.data.pingRoleIds);
            setSelectedKey((prev) => prev || options[0]?.key || "");
            setLoading(false);
        })();
        return () => {
            active = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guildId]);

    const selectedOption = options.find((option) => option.key === selectedKey) || null;

    useEffect(() => {
        if (!selectedOption) {
            setPreview(null);
            return;
        }
        let active = true;
        setPreviewLoading(true);
        getWelcomeMemberPreview(guildId, selectedOption.ref)
            .then((res) => {
                if (!active) return;
                if (res.success && res.data) setPreview(res.data);
                else {
                    setPreview(null);
                    if (res.error) toast.error(res.error);
                }
            })
            .catch(() => {
                if (active) setPreview(null);
            })
            .finally(() => {
                if (active) setPreviewLoading(false);
            });
        return () => {
            active = false;
        };
    }, [guildId, selectedOption?.key]);

    if (loading) {
        return (
            <div className="flex items-center justify-center py-12">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (!config) {
        return (
            <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                Impossible de charger le modèle de bienvenue.
            </p>
        );
    }

    const previewTitle = preview ? fillWelcomeTemplate(title, preview.vars) : title;
    const previewDescription = preview ? fillWelcomeTemplate(description, preview.vars) : description;
    const selectedRoles = (config.availablePingRoles || []).filter((role) => roleIds.includes(role.id));

    function handleSave() {
        startSave(async () => {
            const res = await saveWelcomeTemplate(guildId, { title, description });
            if (!res.success) {
                toast.error(res.error || "Enregistrement impossible");
                return;
            }
            toast.success("Modèle de bienvenue enregistré");
        });
    }

    function handleSend() {
        if (!selectedOption) {
            toast.error("Choisis le membre à accueillir.");
            return;
        }
        if (!config?.channelId) {
            toast.error("Configure d'abord un salon de bienvenue dans Paramètres ▸ Bienvenue.");
            return;
        }
        startSend(async () => {
            const res = await sendWelcomeEmbed(guildId, {
                member: selectedOption.ref,
                title,
                description,
                roleIds,
            });
            if (!res.success) {
                toast.error(res.error || "Envoi impossible");
                return;
            }
            toast.success(`Embed de bienvenue envoyé pour ${selectedOption.label}`);
        });
    }

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <section className="space-y-4 rounded-lg border border-border bg-surface p-4">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">Composer l&apos;accueil</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Le staff peut envoyer cet embed quand il veut. Les mentions Discord et les données de classe / succès sont injectées automatiquement.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background/40 p-2.5 text-xs">
                    {config.channelId ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-success">
                            Salon configuré · {config.channelType === "forum" ? "Forum (nouveau sujet)" : "Salon textuel (message)"}
                        </span>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-warning">
                            Aucun salon de bienvenue configuré
                        </span>
                    )}
                    <Link
                        href={`/dashboard/${guildId}/admin/settings?tab=bienvenue`}
                        className="ml-auto inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground"
                    >
                        <Settings className="h-3.5 w-3.5" />
                        Paramètres ▸ Bienvenue
                    </Link>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Membre à accueillir</span>
                        <select
                            value={selectedKey}
                            onChange={(e) => setSelectedKey(e.target.value)}
                            aria-label="Membre à accueillir"
                            className="h-10 w-full rounded-md border border-border bg-surface px-2.5 text-sm text-foreground"
                        >
                            {options.length === 0 && <option value="">Aucun membre disponible</option>}
                            {options.map((option) => (
                                <option key={option.key} value={option.key}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <div className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground">Placeholders disponibles</span>
                        <p className="rounded-md border border-border bg-background/40 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
                            {"{member} {pseudo} {guild} {classe} {niveau} {succes} {serveur}"}
                        </p>
                    </div>
                </div>

                <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Titre de l&apos;embed</span>
                    <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
                </label>

                <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Description de l&apos;embed</span>
                    <Textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        maxLength={2000}
                        rows={6}
                        className="text-sm leading-relaxed"
                    />
                </label>

                <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">
                        Rôles à mentionner (whitelist de la guilde, {selectedRoles.length}/10)
                    </p>
                    {config.availablePingRoles.length === 0 ? (
                        <p className="rounded-md border border-dashed border-border p-2.5 text-xs text-muted-foreground">
                            Aucun rôle autorisé. Choisis-les dans Paramètres ▸ Bienvenue.
                        </p>
                    ) : (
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
                                                    next === true ? [...new Set([...prev, role.id])].slice(0, 10) : prev.filter((id) => id !== role.id),
                                                )
                                            }
                                        />
                                        @{role.name}
                                    </label>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" onClick={handleSave} disabled={isSaving} className="gap-2">
                        {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        Enregistrer le modèle
                    </Button>
                    <Button onClick={handleSend} disabled={isSending || !selectedOption} className="gap-2">
                        {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                        Envoyer l&apos;embed
                    </Button>
                </div>
            </section>

            <aside className="space-y-3 rounded-lg border border-border bg-background/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Prévisualisation Discord</p>

                {previewLoading && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Calcul de l&apos;aperçu…
                    </div>
                )}

                <div className="space-y-2">
                    <p className="text-xs text-muted-foreground">
                        Mentions :{" "}
                        <span className="font-medium text-foreground">
                            {[...selectedRoles.map((role) => `@${role.name}`), preview ? `@${preview.displayName}` : "@Membre"].join(" ")}
                        </span>
                    </p>

                    <div className="rounded-lg border border-border bg-surface p-3.5">
                        <div className="flex items-start gap-3">
                            <span className="h-10 w-1 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                            <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex items-center gap-2">
                                    <UserPlus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                                    <p className="text-sm font-semibold text-foreground">{previewTitle || "Titre de l'embed"}</p>
                                </div>
                                <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/90">
                                    {previewDescription || "Description de l'embed"}
                                </p>
                                {preview && (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-caption text-muted-foreground">
                                        <Avatar className="h-7 w-7 rounded-md">
                                            <AvatarImage src={preview.image ?? undefined} alt="" />
                                            <AvatarFallback className="rounded-md text-[10px]">
                                                {preview.displayName.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span>Classe : {preview.vars.classe}</span>
                                        <span>· Niveau : {preview.vars.niveau}</span>
                                        <span>· {preview.vars.succes} succès</span>
                                        <span>· {preview.vars.serveur}</span>
                                    </div>
                                )}
                                <p className="border-t border-border pt-2 text-[10px] text-muted-foreground">
                                    Souhaité par le staff • {config.guildName} • SigilOS
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                {preview && (
                    <p className="text-caption text-muted-foreground">
                        Détection automatique : classe <strong className="text-foreground">{preview.vars.classe}</strong>, niveau{" "}
                        <strong className="text-foreground">{preview.vars.niveau}</strong>, succès{" "}
                        <strong className="text-foreground">{preview.vars.succes}</strong>.
                    </p>
                )}
            </aside>
        </div>
    );
}
