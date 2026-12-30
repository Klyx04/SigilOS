"use client";

import { useState } from "react";
import {
    Check,
    CheckCircle2,
    Copy,
    Hash,
    Lock,
    Search,
    ShieldAlert,
    Swords,
    Terminal,
    UserRound,
    Users,
    Zap,
    type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { type SlashCommandDefinition } from "@/lib/slash-commands-catalog";

export interface CommandPermissionInfo {
    command: SlashCommandDefinition;
    isEnabled: boolean;
    roleIds: string[];
    channelIds: string[];
}

interface CommandsVisualGuideProps {
    matrix: CommandPermissionInfo[];
    discordRoles: { id: string; name: string; color?: number }[];
    discordChannels: { id: string; name: string }[];
    userRoleIds: string[];
    isAdmin: boolean;
    guildName: string;
}

type Tone = "info" | "warning" | "success" | "danger" | "muted";

const TONE_TEXT: Record<Tone, string> = {
    info: "text-info",
    warning: "text-warning",
    success: "text-success",
    danger: "text-danger",
    muted: "text-muted-foreground",
};

const TONE_BADGE: Record<Tone, string> = {
    info: "border-info/30 bg-info/10 text-info",
    warning: "border-warning/30 bg-warning/10 text-warning",
    success: "border-success/30 bg-success/10 text-success",
    danger: "border-danger/30 bg-danger/10 text-danger",
    muted: "border-border bg-elevated text-muted-foreground",
};

const TONE_BORDER: Record<Tone, string> = {
    info: "border-l-info",
    warning: "border-l-warning",
    success: "border-l-success",
    danger: "border-l-danger",
    muted: "border-l-border-strong",
};

const CATEGORY_CONFIG: Record<string, { label: string; icon: LucideIcon; tone: Tone }> = {
    UTILITAIRE: { label: "Utilitaires", icon: Zap, tone: "warning" },
    DONJONS_QUETES: { label: "Donjons & Quêtes", icon: Swords, tone: "info" },
    PROFIL: { label: "Profil & Badges", icon: UserRound, tone: "success" },
    COMMUNAUTE: { label: "Communauté", icon: Users, tone: "info" },
    STAFF: { label: "Staff", icon: ShieldAlert, tone: "muted" },
};

type EmbedPreview = {
    tone: Tone;
    title: string;
    description: string;
    fields?: { name: string; value: string }[];
    footer: string;
};

/** Aperçus Discord : contenu textuel propre, sans emoji-icône (règle docs/RULES.md § UI). */
const EMBED_PREVIEWS: Record<string, EmbedPreview> = {
    almanax: {
        tone: "warning",
        title: "Almanax du Jour",
        description: "Offrande du jour et bonus actif dans la guilde.",
        fields: [
            { name: "Offrande", value: "3 Plumes de Piou Bleu" },
            { name: "Bonus", value: "+50 % d'XP sur les Plaines de Cania" },
            { name: "Date", value: "Aujourd'hui à 12:00" },
        ],
        footer: "SigilOS • Almanax",
    },
    profil: {
        tone: "info",
        title: "Fiche Aventurier",
        description: "Classe, succès, métiers 200 et activités du membre.",
        fields: [
            { name: "Classe & niveau", value: "Iop 200 (Oméga 45)" },
            { name: "Succès", value: "1 450 points" },
            { name: "Activités", value: "Donjons, Songes, Métiers" },
        ],
        footer: "SigilOS • Profil",
    },
    boss: {
        tone: "danger",
        title: "Comte Harebourg (Niv. 200)",
        description: "Maître de la Tour de la Clepsydre. Consultez ses sorts et sa tactique avant l'affrontement.",
        fields: [
            { name: "PV", value: "28 000" },
            { name: "PA / PM", value: "16 / 6" },
            { name: "Résistances", value: "Neutre 25 % · Terre 20 % · Feu 30 % · Eau 15 % · Air 25 %" },
        ],
        footer: "SigilOS • Bestiaire",
    },
    monstre: {
        tone: "info",
        title: "Mansot Royal (Niv. 140)",
        description: "Chef de la colonie de Mansots. Faiblesses et drops notables.",
        fields: [
            { name: "PV", value: "8 400" },
            { name: "PA / PM", value: "12 / 5" },
            { name: "Résistances", value: "Neutre 15 % · Terre 10 % · Feu 35 % · Eau 0 % · Air 20 %" },
        ],
        footer: "SigilOS • Bestiaire",
    },
    metiers: {
        tone: "success",
        title: "Artisans de la guilde",
        description: "Membres équipés pour fabriquer ou transformer vos objets.",
        fields: [
            { name: "Métier", value: "Cordonnier" },
            { name: "Niveau maximum", value: "200" },
            { name: "Disponibles", value: "3 membres" },
        ],
        footer: "SigilOS • Métiers",
    },
    ocre: {
        tone: "warning",
        title: "Quête de l'Éternelle Moisson",
        description: "Position et statut d'un archimonstre de la quête Ocre.",
        fields: [
            { name: "Archimonstre", value: "Tournade" },
            { name: "Zone", value: "Île des Wabbits" },
            { name: "Statut", value: "À vaincre" },
        ],
        footer: "SigilOS • Quête Ocre",
    },
    legendaire: {
        tone: "warning",
        title: "Clairvoyance de Mériana",
        description: "Artisans disponibles en guilde pour fabriquer cet objet légendaire.",
        fields: [
            { name: "Métier requis", value: "Cordonnier (Niv. 200)" },
            { name: "Catégorie", value: "Bottes" },
            { name: "Artisans éligibles", value: "2 membres" },
        ],
        footer: "SigilOS • Artisanat légendaire",
    },
    poll: {
        tone: "info",
        title: "Sondage de la guilde",
        description: "Crée un sondage dans le salon courant : question, options, durée et votes multiples.",
        fields: [
            { name: "Question", value: "Quel donjon ce soir ?" },
            { name: "Options", value: "3 choix" },
            { name: "Durée", value: "24 heures" },
        ],
        footer: "SigilOS • Sondages",
    },
};

const FALLBACK_PREVIEW: EmbedPreview = {
    tone: "info",
    title: "/commande",
    description: "Description de la commande Discord.",
    footer: "SigilOS • Discord",
};

function StatusBadge({ state }: { state: "disabled" | "allowed" | "role" }) {
    if (state === "disabled") {
        return (
            <span className={cn("inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold", TONE_BADGE.danger)}>
                <Lock className="h-3 w-3" aria-hidden="true" /> Désactivée
            </span>
        );
    }
    if (state === "allowed") {
        return (
            <span className={cn("inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold", TONE_BADGE.success)}>
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Accessible
            </span>
        );
    }
    return (
        <span
            className={cn("inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold", TONE_BADGE.warning)}
            title="Tu ne possèdes pas le rôle requis"
        >
            <Lock className="h-3 w-3" aria-hidden="true" /> Rôle requis
        </span>
    );
}

export function CommandsVisualGuide({
    matrix,
    discordRoles,
    discordChannels,
    userRoleIds,
    isAdmin,
    guildName,
}: CommandsVisualGuideProps) {
    const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
    const [searchQuery, setSearchQuery] = useState("");
    const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

    const rolesMap = new Map(discordRoles.map((r) => [r.id, r]));
    const channelsMap = new Map(discordChannels.map((c) => [c.id, c.name]));

    const filtered = matrix.filter((item) => {
        const matchesCategory = selectedCategory === "ALL" || item.command.category === selectedCategory;
        const query = searchQuery.trim().toLowerCase();
        const matchesSearch =
            !query ||
            item.command.name.toLowerCase().includes(query) ||
            item.command.description.toLowerCase().includes(query) ||
            item.command.usage.toLowerCase().includes(query);
        return matchesCategory && matchesSearch;
    });

    const enabledCount = matrix.filter((m) => m.isEnabled).length;
    const categories = Object.entries(CATEGORY_CONFIG).filter(([key]) =>
        matrix.some((item) => item.command.category === key),
    );

    const handleCopy = (text: string, name: string) => {
        void navigator.clipboard.writeText(text);
        setCopiedCmd(name);
        toast.success(`Commande ${text} copiée dans le presse-papier.`);
        setTimeout(() => setCopiedCmd(null), 2000);
    };

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-info">
                        <Terminal className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-sm font-bold text-foreground">Guide des commandes Discord</p>
                        <p className="text-xs text-muted-foreground">
                            Syntaxe, salons et rôles configurés pour la guilde {guildName}.
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground">
                        <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
                        <span><strong className="font-bold text-foreground">{enabledCount}</strong> commandes actives</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-muted-foreground">
                        Tapez <code className="rounded border border-border bg-elevated px-1.5 py-0.5 font-mono text-[11px] font-bold text-foreground">/</code> dans Discord
                    </span>
                </div>
            </div>

            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par catégorie">
                    <button
                        type="button"
                        onClick={() => setSelectedCategory("ALL")}
                        aria-pressed={selectedCategory === "ALL"}
                        className={cn(
                            "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                            selectedCategory === "ALL"
                                ? "border-border-strong bg-elevated text-foreground"
                                : "border-border bg-surface text-muted-foreground hover:text-foreground",
                        )}
                    >
                        Toutes
                        <span className="text-[11px] text-muted-foreground">{matrix.length}</span>
                    </button>
                    {categories.map(([key, config]) => {
                        const Icon = config.icon;
                        const count = matrix.filter((m) => m.command.category === key).length;
                        const active = selectedCategory === key;
                        return (
                            <button
                                key={key}
                                type="button"
                                onClick={() => setSelectedCategory(key)}
                                aria-pressed={active}
                                className={cn(
                                    "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                                    active
                                        ? "border-border-strong bg-elevated text-foreground"
                                        : "border-border bg-surface text-muted-foreground hover:text-foreground",
                                )}
                            >
                                <Icon className={cn("h-3.5 w-3.5", active ? TONE_TEXT[config.tone] : "text-muted-foreground")} aria-hidden="true" />
                                {config.label}
                                <span className="text-[11px] text-muted-foreground">{count}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="relative w-full lg:w-72">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <Input
                        type="text"
                        placeholder="Rechercher une commande..."
                        aria-label="Rechercher une commande Discord"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="h-9 border-border bg-surface pl-9 text-xs text-foreground"
                    />
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface p-10 text-center">
                    <Terminal className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
                    <p className="text-sm font-bold text-foreground">Aucune commande trouvée</p>
                    <p className="text-xs text-muted-foreground">
                        Modifiez vos filtres ou votre recherche pour afficher les commandes disponibles.
                    </p>
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {filtered.map((item) => {
                        const preview = EMBED_PREVIEWS[item.command.name] ?? {
                            ...FALLBACK_PREVIEW,
                            title: `/${item.command.name}`,
                            description: item.command.description,
                        };
                        const isUserRoleAllowed =
                            isAdmin || item.roleIds.length === 0 || item.roleIds.some((r) => userRoleIds.includes(r));
                        const canExecute = item.isEnabled && isUserRoleAllowed;
                        const catInfo = CATEGORY_CONFIG[item.command.category] ?? {
                            label: item.command.category,
                            icon: Terminal,
                            tone: "info" as Tone,
                        };
                        const CatIcon = catInfo.icon;
                        const status = !item.isEnabled ? "disabled" : canExecute ? "allowed" : "role";

                        return (
                            <article
                                key={item.command.name}
                                className={cn(
                                    "flex min-w-0 flex-col rounded-lg border border-border bg-surface",
                                    !item.isEnabled && "opacity-70",
                                )}
                            >
                                <div className="space-y-4 p-4">
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0 space-y-2">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="rounded-lg border border-border bg-elevated px-2.5 py-1 font-mono text-sm font-bold text-foreground">
                                                    /{item.command.name}
                                                </span>
                                                <span className={cn("inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold", TONE_BADGE[catInfo.tone])}>
                                                    <CatIcon className="h-3 w-3" aria-hidden="true" />
                                                    {catInfo.label}
                                                </span>
                                            </div>
                                            <p className="text-xs text-muted-foreground">{item.command.description}</p>
                                        </div>
                                        <div className="shrink-0">
                                            <StatusBadge state={status} />
                                        </div>
                                    </div>

                                    <div className="space-y-1.5">
                                        <p className="text-[11px] font-semibold text-muted-foreground">Syntaxe d'utilisation</p>
                                        <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                                            <code className="min-w-0 truncate font-mono text-xs font-semibold text-info select-all">
                                                {item.command.usage}
                                            </code>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(item.command.usage, item.command.name)}
                                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                                                title="Copier la commande"
                                                aria-label={`Copier la commande ${item.command.name}`}
                                            >
                                                {copiedCmd === item.command.name ? (
                                                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                                                ) : (
                                                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                                )}
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
                                        <div className="min-w-0 space-y-1.5">
                                            <p className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                                <Hash className="h-3 w-3" aria-hidden="true" />
                                                Salons Discord
                                            </p>
                                            <div className="flex flex-wrap gap-1">
                                                {item.channelIds.length === 0 ? (
                                                    <span className={cn("rounded-lg border px-2 py-0.5 text-[11px] font-semibold", TONE_BADGE.success)}>
                                                        Partout
                                                    </span>
                                                ) : (
                                                    item.channelIds.map((cId) => (
                                                        <span
                                                            key={cId}
                                                            className="inline-flex max-w-full items-center gap-0.5 rounded-lg border border-border bg-elevated px-2 py-0.5 text-[11px] font-semibold text-foreground"
                                                        >
                                                            <span className="text-muted-foreground">#</span>
                                                            <span className="truncate">{channelsMap.get(cId) || cId}</span>
                                                        </span>
                                                    ))
                                                )}
                                            </div>
                                        </div>

                                        <div className="min-w-0 space-y-1.5">
                                            <p className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                                                <Users className="h-3 w-3" aria-hidden="true" />
                                                Rôles Discord
                                            </p>
                                            <div className="flex flex-wrap gap-1">
                                                {item.roleIds.length === 0 ? (
                                                    <span className={cn("rounded-lg border px-2 py-0.5 text-[11px] font-semibold", TONE_BADGE.info)}>
                                                        Tous les membres
                                                    </span>
                                                ) : (
                                                    item.roleIds.map((rId) => {
                                                        const role = rolesMap.get(rId);
                                                        const isPossessed = userRoleIds.includes(rId);
                                                        return (
                                                            <span
                                                                key={rId}
                                                                className={cn(
                                                                    "inline-flex max-w-full items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold",
                                                                    isPossessed
                                                                        ? "border-success/30 bg-success/10 text-success"
                                                                        : "border-border bg-elevated text-muted-foreground",
                                                                )}
                                                            >
                                                                <span className="truncate">{role?.name || "Rôle Discord"}</span>
                                                                {isPossessed && <Check className="h-3 w-3 shrink-0" aria-hidden="true" />}
                                                            </span>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-1.5 border-t border-border pt-3">
                                        <p className="text-[11px] font-semibold text-muted-foreground">Aperçu du message Discord</p>
                                        <div className="rounded-lg border border-border bg-background p-3 text-xs">
                                            <div className="mb-2 flex flex-wrap items-center gap-2">
                                                <div className="flex h-5 w-5 items-center justify-center rounded-full border border-border bg-info/10 text-[10px] font-bold text-info">
                                                    S
                                                </div>
                                                <span className="text-xs font-bold text-foreground">SigilOS</span>
                                                <span className="rounded border border-info/30 bg-info/10 px-1 text-[10px] font-semibold text-info">BOT</span>
                                                <span className="text-[11px] text-muted-foreground">Aujourd'hui à 12:00</span>
                                            </div>
                                            <div className={cn("space-y-2 rounded-lg border border-border border-l-4 bg-surface p-3", TONE_BORDER[preview.tone])}>
                                                <p className="text-sm font-bold text-foreground">{preview.title}</p>
                                                <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                                                    {preview.description}
                                                </p>
                                                {preview.fields && preview.fields.length > 0 && (
                                                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                                                        {preview.fields.map((field) => (
                                                            <div key={field.name} className="min-w-0 space-y-0.5">
                                                                <p className="text-[10px] font-semibold text-muted-foreground">{field.name}</p>
                                                                <p className="break-words text-[11px] font-medium text-foreground">{field.value}</p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                                <p className="border-t border-border pt-1 text-[10px] text-muted-foreground">{preview.footer}</p>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
