"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Info, Loader2, Save, Settings, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MemberCombobox, type MemberComboboxOption } from "@/components/shared/member-combobox";
import { GameIcon } from "@/components/shared/game-icon";
import type { RosterRow } from "@/lib/member-roster";
import {
    WELCOME_TEMPLATE_FIELDS,
    fillWelcomeTemplate,
    insertWelcomeTemplateField,
    splitWelcomePreviewParts,
} from "@/lib/trial-checklist";
import {
    getWelcomeComposerData,
    getWelcomeMemberPreview,
    saveWelcomeTemplate,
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
    const [activeField, setActiveField] = useState<"title" | "description">("description");
    const titleRef = useRef<HTMLInputElement>(null);
    const descriptionRef = useRef<HTMLTextAreaElement>(null);
    const [isSaving, startSave] = useTransition();

    const memberOptions = useMemo<MemberComboboxOption[]>(() => {
        const rowByKey = new Map(rows.map((row) => [row.key, row]));
        return options.map((option) => {
            const row = rowByKey.get(option.key);
            return {
                id: option.key,
                name: option.label,
                image: row?.avatar ?? null,
                detail: row?.pseudoDofus && row.pseudoDofus !== option.label ? row.pseudoDofus : row?.username ?? null,
            };
        });
    }, [options, rows]);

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
                else setPreview(null);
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
        // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const descriptionParts = splitWelcomePreviewParts(previewDescription, preview?.displayName || "Membre");

    function insertField(token: string) {
        const isTitle = activeField === "title";
        const input = isTitle ? titleRef.current : descriptionRef.current;
        if (!input) return;
        const maxLength = isTitle ? 120 : 2000;
        const inserted = insertWelcomeTemplateField(
            isTitle ? title : description,
            token,
            input.selectionStart,
            input.selectionEnd,
            maxLength,
        );
        if (isTitle) setTitle(inserted.value);
        else setDescription(inserted.value);
        requestAnimationFrame(() => {
            input.focus();
            input.setSelectionRange(inserted.cursor, inserted.cursor);
        });
    }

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

    return (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
            <section className="space-y-4 rounded-lg border border-border bg-surface p-4">
                <div>
                    <h3 className="text-sm font-semibold text-foreground">Modèle d&apos;accueil Discord</h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        Configure ici le texte utilisé par la guilde. Pour envoyer un accueil, clique sur{" "}
                        <strong className="text-foreground">« Accueillir sur Discord »</strong> directement dans la fiche du membre.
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

                <div className="space-y-1.5">
                    <span className="text-xs font-medium text-muted-foreground">Champs dynamiques — choix direct</span>
                    <div className="flex flex-wrap gap-2">
                        {WELCOME_TEMPLATE_FIELDS.map((field) => (
                            <button
                                key={field.token}
                                type="button"
                                onClick={() => insertField(field.token)}
                                title={`${field.hint} — insérer dans ${activeField === "title" ? "le titre" : "la description"}`}
                                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/40 px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-surface"
                            >
                                <GameIcon src={field.icon} className="h-4 w-4" />
                                {field.label}
                            </button>
                        ))}
                    </div>
                    <p className="text-caption text-muted-foreground">
                        Clique un champ pour l&apos;insérer au curseur. Pour les joueurs &gt; 200, <code className="text-foreground">{"{niveau}"}</code> affiche automatiquement le niveau Oméga (ex. <strong>Ω 23</strong>).
                    </p>
                </div>

                <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Titre de l&apos;embed</span>
                    <Input
                        ref={titleRef}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        onFocus={() => setActiveField("title")}
                        maxLength={120}
                    />
                </label>

                <label className="block space-y-1">
                    <span className="text-xs font-medium text-muted-foreground">Description de l&apos;embed</span>
                    <Textarea
                        ref={descriptionRef}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        onFocus={() => setActiveField("description")}
                        maxLength={2000}
                        rows={6}
                        className="text-sm leading-relaxed"
                    />
                </label>

                <div className="flex items-start gap-2 rounded-md border border-border bg-background/40 p-2.5 text-xs text-muted-foreground">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                        Rôles autorisés en mention :{" "}
                        {config.availablePingRoles.length > 0
                            ? config.availablePingRoles.map((r) => `@${r.name}`).join(", ")
                            : "aucun (à choisir dans Paramètres ▸ Bienvenue)"}
                        . Le staff pourra cocher/décocher les rôles et ajouter un mot perso à l&apos;envoi.
                    </span>
                </div>

                <div className="flex justify-end">
                    <Button onClick={handleSave} disabled={isSaving} className="gap-2">
                        {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        Enregistrer le modèle
                    </Button>
                </div>
            </section>

            <aside className="space-y-3 rounded-lg border border-border bg-background/50 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Aperçu du modèle</p>

                <div className="space-y-1">
                    <span className="text-caption text-muted-foreground">Tester l&apos;aperçu avec (aucun envoi)</span>
                    <MemberCombobox
                        options={memberOptions}
                        selectedId={selectedKey}
                        onSelect={(member) => setSelectedKey(member.id)}
                        placeholder={memberOptions.length === 0 ? "Aucun membre disponible" : "Choisir un exemple…"}
                        searchPlaceholder="Rechercher un pseudo…"
                        emptyText="Aucun membre trouvé."
                        disabled={memberOptions.length === 0}
                    />
                </div>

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
                            {[
                                ...(config.availablePingRoles || []).map((role) => `@${role.name}`),
                                preview ? `@${preview.displayName}` : "@Membre",
                            ].join(" ")}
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
                                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-caption text-muted-foreground">
                                        <Avatar className="h-7 w-7 rounded-md">
                                            <AvatarImage src={preview.image ?? undefined} alt="" />
                                            <AvatarFallback className="rounded-md text-[10px]">
                                                {preview.displayName.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span className="inline-flex items-center gap-1.5">
                                            {preview.classIconUrl ? (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    src={preview.classIconUrl}
                                                    alt=""
                                                    className="h-5 w-5 shrink-0 object-contain"
                                                />
                                            ) : (
                                                <GameIcon src="shiny-sword.png" className="h-4 w-4" />
                                            )}
                                            <span>{preview.vars.classe}</span>
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                            <GameIcon src="experience.png" className="h-4 w-4" />
                                            {preview.vars.niveau}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                            <GameIcon src="trophy-1.png" className="h-4 w-4" />
                                            {preview.vars.succes} succès
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                            <GameIcon src="zaap.png" className="h-4 w-4" />
                                            {preview.vars.serveur}
                                        </span>
                                    </div>
                                )}
                                <p className="border-t border-border pt-2 text-[10px] text-muted-foreground">
                                    Souhaité par le staff • {config.guildName} • SigilOS
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </aside>
        </div>
    );
}
