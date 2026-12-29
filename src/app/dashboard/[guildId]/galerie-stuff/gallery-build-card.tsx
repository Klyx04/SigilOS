"use client";

import type { ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Copy, ExternalLink, Loader2, RefreshCw, Share2, Star, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { DO_TAGS } from "@/lib/dofus-tags";
import { getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { canonicalClassId, dofusbookItemIconId, dofusbookItemIconUrl, type DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { TagWithIcons } from "@/components/gallery/gallery-filters";
import type { GalleryBuild } from "@/server/actions/gallery-actions";

/**
 * Carte **légère** de la galerie Stuff.
 *
 * Avant : chaque carte montait le `DofusbookPreview` complet (~1 100 lignes, 16 tooltips
 * Radix, état de variante, onglets et modale). La grille de 24 cartes payait donc 24
 * previews complets. Désormais la carte n'affiche que l'essentiel (tête + emblème de
 * classe, nom, niveau, 15 icônes d'objets sans tooltip, stats clés, auteur, actions) et
 * la fiche complète n'est montée qu'à l'ouverture de la modale.
 */
/** Disposition Dofusbook / Duffus : 4 slots à gauche, 4 à droite, arme/familier puis 6 Dofus en bas. */
const SLOTS: ReadonlyArray<{ s: string; c: number; r: number }> = [
    { s: "ch", c: 1, r: 1 }, { s: "ca", c: 1, r: 2 }, { s: "ce", c: 1, r: 3 }, { s: "bo", c: 1, r: 4 },
    { s: "am", c: 6, r: 1 }, { s: "a1", c: 6, r: 2 }, { s: "a2", c: 6, r: 3 }, { s: "br", c: 6, r: 4 },
    { s: "ar", c: 3, r: 4 }, { s: "fa", c: 4, r: 4 },
    { s: "d1", c: 1, r: 5 }, { s: "d2", c: 2, r: 5 }, { s: "d3", c: 3, r: 5 },
    { s: "d4", c: 4, r: 5 }, { s: "d5", c: 5, r: 5 }, { s: "d6", c: 6, r: 5 },
];

const frNumber = new Intl.NumberFormat("fr-FR");

export function resolveBuildClass(classId: string | number | undefined, previewData?: DofusbookPreviewData | null) {
    const dofusbookId = canonicalClassId(previewData?.classId ?? classId) || canonicalClassId(classId);
    if (!dofusbookId) return undefined;
    return getDofusClassByDofusbookId(dofusbookId);
}

export function BuildStatsLine({ previewData }: { previewData?: DofusbookPreviewData | null }) {
    const stats = previewData?.stats;
    const elements = previewData?.elements;
    if (!stats || typeof stats !== "object") return null;

    const mainMap: Array<[keyof NonNullable<typeof elements>, string]> = [
        ["fo", "FOR"], ["in", "INT"], ["ch", "CHA"], ["ag", "AGI"],
    ];
    let mainLabel: string | null = null;
    let mainValue = 0;
    if (elements && typeof elements === "object") {
        for (const [key, label] of mainMap) {
            const value = Number(elements[key]) || 0;
            if (value > mainValue) { mainValue = value; mainLabel = label; }
        }
    }

    return (
        <div className="flex flex-wrap items-center justify-center gap-1.5" aria-label="Statistiques clés du build">
            <StatChip icon="/assets/dofus/stats/pa.png" label="PA" value={String(stats.pa ?? "—")} />
            <StatChip icon="/assets/dofus/stats/pm.png" label="PM" value={String(stats.pm ?? "—")} />
            <StatChip icon="/assets/dofus/stats/po.png" label="PO" value={String(stats.po ?? "—")} />
            {mainLabel && mainValue > 0 && (
                <span className="da-galerie-stat">
                    <span className="tabular-nums font-bold text-foreground">{frNumber.format(mainValue)}</span>
                    <span className="text-muted-foreground">{mainLabel}</span>
                </span>
            )}
            {(stats.cc ?? 0) > 0 && (
                <StatChip icon="/assets/dofus/stats/critique.png" label="Crit." value={`${frNumber.format(stats.cc)}\u00A0%`} />
            )}
        </div>
    );
}

function StatChip({ icon, label, value }: { icon: string; label: string; value: string }) {
    return (
        <span className="da-galerie-stat" title={label}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={icon} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain" loading="lazy" />
            <span className="tabular-nums font-bold text-foreground">{value}</span>
        </span>
    );
}

export interface VariantToggle {
    active: boolean;
    onToggle: () => void;
    label: ReactNode;
}

interface GalleryBuildCardProps {
    build: GalleryBuild;
    previewData?: DofusbookPreviewData | null;
    isOwner: boolean;
    shareConfigured: boolean;
    refreshing: boolean;
    voting: boolean;
    sharing: boolean;
    variantToggle?: VariantToggle;
    onOpen: () => void;
    onRefresh: () => void;
    onVote: () => void;
    onShare: () => void;
}

export function GalleryBuildCard({
    build,
    previewData,
    isOwner,
    shareConfigured,
    refreshing,
    voting,
    sharing,
    variantToggle,
    onOpen,
    onRefresh,
    onVote,
    onShare,
}: GalleryBuildCardProps) {
    const cls = resolveBuildClass(build.classId, previewData);
    const level = Number(previewData?.level) || null;
    const items = previewData?.items ?? null;
    const tags = (build.tags ?? []).slice(0, 3).flatMap((tagId) => {
        const tag = DO_TAGS.find((t) => t.id === tagId);
        return tag ? [tag] : [];
    });
    const createdLabel = build.createdAt
        ? new Date(build.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })
        : null;

    return (
        <article className="da-galerie-card relative flex flex-col">
            <button
                type="button"
                onClick={onOpen}
                className="absolute inset-0 z-0 rounded-[inherit]"
                aria-label={`Ouvrir le build ${build.name}`}
            />
            <div className="relative z-10 pointer-events-none flex flex-1 flex-col gap-3 p-4">
                <header className="flex items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center" aria-hidden="true">
                        {cls ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={cls.icon} alt="" width={22} height={22} className="h-5 w-5 object-contain" loading="lazy" />
                        ) : (
                            <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        )}
                    </span>
                    <div className="min-w-0 flex-1">
                        <h3
                            className="da-galerie-buildname truncate"
                            title={build.name}
                            style={cls ? { color: cls.color } : undefined}
                        >
                            {build.name}
                        </h3>
                        <p className="truncate text-xs text-muted-foreground">
                            Niveau {level ?? "?"} · {cls?.name ?? (previewData?.className || "Classe inconnue")}
                        </p>
                    </div>
                </header>

                <div className="da-galerie-slots" aria-hidden="true">
                    {cls && (
                        <span className="da-galerie-stage" aria-hidden="true">
                            {/* Sprite de classe entier animé (idle), rendu local depuis le client Dofus. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={`/assets/dofus/classes/renders/${cls.id}.webp`}
                                alt=""
                                className="da-galerie-stage-sprite"
                                loading="lazy"
                                decoding="async"
                            />
                        </span>
                    )}
                    {SLOTS.map((slot) => {
                        const item = slot.s === "fa" ? (items?.["fa"] || items?.["mo"]) : items?.[slot.s];
                        const iconId = dofusbookItemIconId(item);
                        return (
                            <span
                                key={slot.s}
                                className={cn("da-galerie-slot", item && "da-galerie-slot-filled")}
                                style={{ gridColumnStart: slot.c, gridRowStart: slot.r }}
                                title={item?.name}
                            >
                                {item && iconId && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                        src={dofusbookItemIconUrl(iconId)}
                                        alt=""
                                        className="h-full w-full object-contain"
                                        loading="lazy"
                                        decoding="async"
                                    />
                                )}
                            </span>
                        );
                    })}
                </div>

                <BuildStatsLine previewData={previewData} />

                {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                        {tags.map((tag) => (
                            <span key={tag.id} className="da-galerie-tag">
                                <TagWithIcons tag={tag} size={12} />
                            </span>
                        ))}
                    </div>
                )}

                <div className="mt-auto flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-2">
                        <Avatar className="h-6 w-6 border border-border">
                            <AvatarImage src={build.author.image || undefined} />
                            <AvatarFallback className="bg-surface text-[10px] font-bold text-muted-foreground">
                                {build.author.name.substring(0, 2).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <span className="truncate">
                            Par <span className="font-semibold text-foreground">{build.author.name}</span>
                        </span>
                    </span>
                    {createdLabel && <span className="shrink-0 tabular-nums">{createdLabel}</span>}
                </div>
            </div>

            <div className="relative z-20 flex flex-wrap items-center gap-1.5 border-t border-border/60 px-4 py-2">
                {variantToggle && (
                    <button
                        type="button"
                        onClick={variantToggle.onToggle}
                        aria-pressed={variantToggle.active}
                        className={cn("da-galerie-chip", variantToggle.active && "da-galerie-chip-active")}
                        title={variantToggle.active ? "Revenir au stuff Dofusbook d'origine" : "Afficher la variante proposée"}
                    >
                        {variantToggle.label}
                    </button>
                )}
                <span className="ml-auto flex items-center gap-1">
                    <button
                        type="button"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="da-galerie-iconbtn"
                        title="Actualiser depuis Dofusbook"
                        aria-label="Actualiser les données du build"
                    >
                        <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        onClick={onVote}
                        disabled={voting}
                        className={cn("da-galerie-iconbtn gap-1", build.hasVoted && "da-galerie-iconbtn-active")}
                        title={build.hasVoted ? "Retirer mon vote" : "Voter pour ce build"}
                        aria-label={build.hasVoted ? "Retirer mon vote pour ce build" : "Voter pour ce build"}
                        aria-pressed={build.hasVoted}
                    >
                        <Star className={cn("h-4 w-4", build.hasVoted && "fill-current")} aria-hidden="true" />
                        {build.votesCount > 0 && <span className="text-[11px] font-bold tabular-nums">{build.votesCount}</span>}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            navigator.clipboard.writeText(build.url);
                            toast.success("Lien copié");
                        }}
                        className="da-galerie-iconbtn"
                        title="Copier le lien"
                        aria-label="Copier le lien du build"
                    >
                        <Copy className="h-4 w-4" aria-hidden="true" />
                    </button>
                    {isOwner && (
                        <button
                            type="button"
                            onClick={onShare}
                            disabled={sharing || !shareConfigured}
                            className="da-galerie-iconbtn"
                            title={shareConfigured ? "Partager sur Discord" : "Salon de partage non configuré"}
                            aria-label="Partager ce build sur Discord"
                        >
                            {sharing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Share2 className="h-4 w-4" aria-hidden="true" />}
                        </button>
                    )}
                    <a
                        href={build.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="da-galerie-iconbtn"
                        title="Ouvrir ce build sur Dofusbook"
                        aria-label="Ouvrir ce build sur Dofusbook"
                    >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                </span>
            </div>
        </article>
    );
}


