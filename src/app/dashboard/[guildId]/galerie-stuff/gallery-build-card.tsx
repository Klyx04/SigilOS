"use client";

import type { ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Copy, Eye, Loader2, Pencil, RefreshCw, Shirt, Star, Trash2, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { DiscordIcon } from "@/components/shared/icons";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import { toast } from "sonner";
import { DO_TAGS } from "@/lib/dofus-tags";
import { formatParisDate } from "@/lib/date-format";
import { getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { canonicalClassId, dofusbookItemIconId, dofusbookItemIconUrl, type DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { TagWithIcons } from "@/components/gallery/gallery-filters";
import { SpriteGround } from "@/components/dofus/sprite-ground";
import type { GalleryBuild } from "@/server/actions/gallery-actions";

/**
 * Carte **légère** de la galerie Stuff (façon Duffus).
 *
 * Avant : chaque carte montait le `DofusbookPreview` complet (~1 100 lignes, 16 tooltips
 * Radix, état de variante, onglets et modale). La grille de 24 cartes payait donc 24
 * previews complets. Désormais la carte n'affiche que l'essentiel (emblème de classe, nom,
 * niveau, paperdoll compact autour du sprite de classe, stats clés, auteur, actions) et la
 * fiche complète n'est montée qu'à l'ouverture de la modale.
 *
 * Constat user du 29/12/2026 : l'ancienne grille 6×5 carrée laissait le sprite (bas de
 * résolution, flou) manger toute la place et écrasait les icônes (≈ 25 px) ; une version
 * sans sprite a été refusée (« mais où est le sprite ? »). Disposition retenue, calquée sur
 * Duffus : 4 slots à gauche, 4 à droite, sprite de classe **HD** (≈ 150 px de haut) au
 * centre avec arme/familier dessous, 6 Dofus en bas — tuiles de 44 px (icônes ≈ 36 px).
 */
const LEFT_SLOTS = ["ch", "ca", "ce", "bo"] as const;
const RIGHT_SLOTS = ["am", "a1", "a2", "br"] as const;
const HAND_SLOTS = ["ar", "fa"] as const;
const DOFUS_SLOTS = ["d1", "d2", "d3", "d4", "d5", "d6"] as const;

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
    refreshing?: boolean;
    voting?: boolean;
    sharing: boolean;
    variantToggle?: VariantToggle;
    onOpen: () => void;
    onRefresh?: () => void;
    onVote?: () => void;
    onShare?: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
}

export function GalleryBuildCard({
    build,
    previewData,
    isOwner,
    shareConfigured,
    refreshing = false,
    voting = false,
    sharing,
    variantToggle,
    onOpen,
    onRefresh,
    onVote,
    onShare,
    onEdit,
    onDelete,
}: GalleryBuildCardProps) {
    const cls = resolveBuildClass(build.classId, previewData);
    const level = Number(previewData?.level) || null;
    const items = previewData?.items ?? null;
    const renderSlot = (slot: string) => {
        const item = slot === "fa" ? (items?.["fa"] || items?.["mo"]) : items?.[slot];
        const iconId = dofusbookItemIconId(item);
        return (
            <span
                key={slot}
                className={cn("da-galerie-gear-item", !item && "da-galerie-gear-item-empty")}
                aria-hidden={!item}
            >
                {item && iconId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={dofusbookItemIconUrl(iconId)}
                        alt=""
                        loading="lazy"
                        decoding="async"
                    />
                ) : item ? (
                    <Shirt className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                ) : null}
            </span>
        );
    };
    const tags = (build.tags ?? []).slice(0, 3).flatMap((tagId) => {
        const tag = DO_TAGS.find((t) => t.id === tagId);
        return tag ? [tag] : [];
    });
    const createdLabel = build.createdAt
        ? formatParisDate(build.createdAt, { day: "numeric", month: "short" })
        : null;

    return (
        <article className="da-galerie-card relative flex flex-col">
            <button
                type="button"
                onClick={onOpen}
                tabIndex={-1}
                aria-hidden="true"
                className="absolute inset-0 z-0 rounded-[inherit]"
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

                <div className="da-gearzone da-galerie-gearzone" aria-hidden="true">
                    <div className="da-galerie-paperdoll">
                        <div className="da-galerie-paperdoll-col">{LEFT_SLOTS.map(renderSlot)}</div>
                        <div className="da-galerie-paperdoll-center">
                            <span className="da-galerie-paperdoll-stage">
                                {cls ? (
                                    <span className="da-sprite-figure">
                                        {/* Sol isométrique peint ancré aux pieds (jetons DA). */}
                                        <SpriteGround />
                                        {/* Sprite de classe entier animé, rendu local HD (même asset que la modale). */}
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={`/assets/dofus/classes/renders/${cls.id}.webp`}
                                            alt=""
                                            className="da-galerie-paperdoll-sprite"
                                            loading="lazy"
                                            decoding="async"
                                        />
                                    </span>
                                ) : (
                                    <Users className="relative z-10 h-8 w-8 text-muted-foreground" aria-hidden="true" />
                                )}
                            </span>
                            <div className="da-galerie-paperdoll-hand">{HAND_SLOTS.map(renderSlot)}</div>
                        </div>
                        <div className="da-galerie-paperdoll-col">{RIGHT_SLOTS.map(renderSlot)}</div>
                    </div>
                    <div className="da-galerie-dofus">
                        {DOFUS_SLOTS.map(renderSlot)}
                    </div>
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
                <button
                    type="button"
                    onClick={onOpen}
                    className="da-galerie-detail-btn"
                    aria-label={`Voir le détail du build ${build.name}`}
                >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Voir le détail
                </button>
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
                    {onRefresh && (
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
                    )}
                    {onVote && (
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
                    )}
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
                    {onEdit && (
                        <button
                            type="button"
                            onClick={onEdit}
                            className="da-galerie-iconbtn"
                            title="Modifier ce build"
                            aria-label="Modifier ce build"
                        >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                    {onDelete && (
                        <button
                            type="button"
                            onClick={onDelete}
                            className="da-galerie-iconbtn"
                            title="Supprimer ce build"
                            aria-label="Supprimer ce build"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                    {isOwner && onShare && (
                        <button
                            type="button"
                            onClick={onShare}
                            disabled={sharing || !shareConfigured}
                            className="da-galerie-iconbtn"
                            title={shareConfigured ? "Partager sur Discord" : "Salon de partage non configuré"}
                            aria-label="Partager ce build sur Discord"
                        >
                            {sharing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <DiscordIcon className="h-4 w-4" />}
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
                        <SourceLinkIcon url={build.url} className="h-4 w-4 object-contain" fallbackClassName="h-4 w-4" />
                    </a>
                </span>
            </div>
        </article>
    );
}


