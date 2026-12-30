import { AlertTriangle, Users } from "lucide-react";
import NextImage from "next/image";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import { cn } from "@/lib/utils";
import { DO_TAGS } from "@/lib/dofus-tags";
import { TagWithIcons } from "@/components/gallery/gallery-filters";
import type { DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { dofusbookItemIconId, dofusbookItemIconUrl } from "@/lib/dofusbook-utils";
import type { CappedPoints } from "@/lib/dofus-caps";
import type { SavedVariantDescription, VariantRefusal } from "@/lib/dofus-variant-utils";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { getIconId } from "@/lib/dofus-preview-build";
import { CARD_DOFUS_SLOTS, CARD_HAND_SLOTS, CARD_LEFT_SLOTS, CARD_RIGHT_SLOTS } from "@/components/dofus/preview/preview-constants";
import { ItemIcon } from "@/components/dofus/preview/item-icon";
import { FmBadges } from "@/components/dofus/preview/fm-badges";
import { SpriteGround } from "@/components/dofus/sprite-ground";

/** Miniature du build (paperdoll Duffus compacte + stats clés + variante). */
export function PreviewCard({
    title,
    url,
    className,
    tags,
    data,
    hasData,
    guessedClassId,
    resolvedClassName,
    classSpriteSlug,
    hasVariant,
    controlledVariantView,
    variantShown,
    variants,
    variantResult,
    setVariantView,
    cardStats,
    cardItems,
    variantDescriptions,
    paCapped,
    pmCapped,
    poCapped,
}: {
    title?: string;
    url?: string;
    className?: string;
    tags: string[];
    data: DofusbookPreviewData | null;
    hasData: boolean;
    guessedClassId: number;
    resolvedClassName: string;
    classSpriteSlug: string | null;
    hasVariant: boolean;
    controlledVariantView: boolean;
    variantShown: boolean;
    variants: Record<string, DofusbookItem>;
    variantResult: { data: DofusbookPreviewData | null; refusal: VariantRefusal | null };
    setVariantView: (next: boolean) => void;
    cardStats: DofusbookPreviewData["stats"] | null;
    cardItems: Record<string, DofusbookItem | null> | undefined;
    variantDescriptions: SavedVariantDescription[];
    paCapped: CappedPoints;
    pmCapped: CappedPoints;
    poCapped: CappedPoints;
}) {
    /** Un slot de la miniature : tuile carrée lisible ou emplacement vide invisible (alignement fixe). */
    const renderMiniGearSlot = (slot: { s: string }) => {
        if (!data) return null;
        const source = cardItems ?? data.items;
        const originalSource = data.items;
        const item = slot.s === "fa" ? (source?.["fa"] || source?.["mo"]) : source?.[slot.s];
        const originalItem = slot.s === "fa"
            ? (originalSource?.["fa"] || originalSource?.["mo"])
            : originalSource?.[slot.s];
        const isVariantSlot = variantShown && !!variants[slot.s];

        if (!item) {
            return <span key={slot.s} aria-hidden="true" className="w-full aspect-square rounded-[4px] border border-transparent" />;
        }
        const iconId = dofusbookItemIconId(item);
        return (
            <Tooltip key={slot.s}>
                <TooltipTrigger asChild>
                    <div
                        className={cn(
                            "w-full aspect-square rounded-[4px] flex items-center justify-center p-1 relative group/mini-slot bg-elevated border border-border",
                            isVariantSlot && "border-warning/70 bg-warning/10 ring-1 ring-warning/30"
                        )}
                    >
                        {iconId && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={dofusbookItemIconUrl(iconId)}
                                alt={isVariantSlot ? `Variante — ${item.name}` : item.name}
                                className="h-full w-full object-contain"
                                loading="lazy"
                            />
                        )}
                        {isVariantSlot && (
                            <span
                                aria-hidden="true"
                                className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-warning"
                            />
                        )}
                        {/* Exo/over du slot : pastille de rune (comme Dofusbook). */}
                        <FmBadges stats={data.smithmagic?.[slot.s]} className="-top-1 -left-1" />
                    </div>
                </TooltipTrigger>
                <TooltipContent className="bg-background border-border text-foreground p-2 rounded-lg text-caption shadow-lg max-w-[220px]">
                    {isVariantSlot && (
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-warning">Variante</p>
                    )}
                    <p className="font-bold">{item.name}</p>
                    {isVariantSlot && originalItem && originalItem.name !== item.name && (
                        <p className="text-muted-foreground">au lieu de {originalItem.name}</p>
                    )}
                </TooltipContent>
            </Tooltip>
        );
    };

    return (
        <div className={cn("group w-full max-w-[320px] mx-auto relative overflow-hidden bg-surface border border-border rounded-[4px] p-5 sm:p-6 transition-colors hover:border-border-strong cursor-pointer", className)}>

            {/* Bascule Stuff ⇄ Variante (miniature) — n'apparaît que si une variante existe.
                Masquée quand la surface pilote elle-même l'affichage (galerie : bouton dans le voile).
                `stopPropagation` : le bouton ne doit PAS ouvrir la fiche (DialogTrigger). */}
            {hasVariant && !controlledVariantView && (
                <button
                    type="button"
                    aria-pressed={variantShown}
                    onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setVariantView(!variantShown);
                    }}
                    title={variantShown ? "Revenir au stuff Dofusbook d'origine" : "Afficher la variante dans cette miniature"}
                    aria-label={variantShown ? "Afficher le stuff d'origine" : "Afficher la variante proposée"}
                    className={cn(
                        "absolute top-2 right-2 z-30 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors",
                        variantShown
                            ? "border-warning/50 bg-warning/20 text-warning"
                            : "border-border bg-background/80 text-muted-foreground hover:text-foreground",
                    )}
                >
                    <span aria-hidden="true" className={cn("w-1.5 h-1.5 rounded-full", variantShown ? "bg-warning" : "bg-muted-foreground/50")} />
                    Variante ({Object.keys(variants).length})
                </button>
            )}

            {/* Refus explicite (fail-closed) : la **cause** est dite — sans les paliers de
                panoplie, le total de la variante ne peut pas être recalculé. */}
            {variantShown && variantResult.refusal && (
                <span
                    role="status"
                    className="absolute top-2 left-2 z-30 inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[9px] font-semibold text-warning"
                    title={variantResult.refusal.details}
                >
                    <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                    {variantResult.refusal.message}
                </span>
            )}

            <div className="flex flex-col gap-4 relative z-10 h-full">
                {/* Header */}
                <div className="flex items-center gap-3">
                    <div className="relative w-11 h-11 shrink-0 bg-background rounded-[4px] border border-border flex items-center justify-center overflow-hidden">
                        {(data?.classId || guessedClassId) > 0 ? (
                            <NextImage
                                src={`/assets/dofus/classes/${getIconId(data?.classId || guessedClassId)}.png`}
                                alt={data?.className || "Class"}
                                width={38}
                                height={38}
                                className="object-contain p-0.5 relative z-10"
                            />
                        ) : (
                            <Users className="w-5 h-5 text-muted-foreground relative z-10" />
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                        <h3 className="font-extrabold text-sm text-foreground truncate uppercase tracking-tight leading-tight group-hover:text-success transition-colors" title={title || data?.name}>{title || data?.name || "Build Dofusbook"}</h3>
                        <div className="flex items-center gap-1.5 mt-1">
                            <span className="px-2 py-0.5 rounded-lg bg-background border border-border/80 text-[10px] font-extrabold text-foreground tracking-tight shadow-2xs">
                                Lvl {data?.level || "???"}
                            </span>
                            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider truncate">{resolvedClassName}</p>
                            {url && (
                                <span className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] border border-border bg-surface" title="Source Dofusbook">
                                    <SourceLinkIcon url={url} className="h-3.5 w-3.5 object-contain" fallbackClassName="hidden" />
                                </span>
                            )}
                        </div>
                    </div>
                </div>

                {/* Paperdoll Duffus : 4 slots à gauche, 4 à droite, sprite HD sur sol au centre
                    (arme/familier dessous), 6 Dofus en bas. Tuiles 38 px lisibles, cadres vides invisibles. */}
                <div className="relative w-full bg-background p-2.5 rounded-[4px] border border-border group-hover:border-border-strong transition-colors">

                    <TooltipProvider>
                        {hasData && data ? (
                            <div className="da-gearzone relative z-10 flex flex-col gap-2 p-1">
                                <div className="flex flex-col gap-2.5" style={{ padding: "0 11.5px" }}>
                                    <div
                                        className="grid items-start gap-2"
                                        style={{ gridTemplateColumns: "var(--da-slot) minmax(0, 1fr) var(--da-slot)" }}
                                    >
                                        <div className="grid gap-1.5" style={{ gridTemplateColumns: "var(--da-slot)" }}>
                                            {CARD_LEFT_SLOTS.map((s) => renderMiniGearSlot({ s }))}
                                        </div>
                                        <div className="flex min-w-0 flex-col items-center justify-between gap-1.5 self-stretch">
                                            <div
                                                className="relative flex min-h-0 w-full items-start justify-center"
                                                style={{ height: "calc(3 * var(--da-slot) + 2 * var(--da-gap))" }}
                                            >
                                                {classSpriteSlug ? (
                                                    <span
                                                        className="da-sprite-figure da-sprite-figure-sm"
                                                        style={{ height: "86%", maxHeight: "128px" }}
                                                    >
                                                        <SpriteGround />
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img
                                                            src={`/assets/dofus/classes/renders/${classSpriteSlug}-static.webp`}
                                                            alt={resolvedClassName}
                                                            loading="lazy"
                                                            decoding="async"
                                                        />
                                                    </span>
                                                ) : (
                                                    <Users className="relative z-10 w-10 h-10 text-muted-foreground/50" />
                                                )}
                                            </div>
                                            <div
                                                className="grid gap-1.5"
                                                style={{ gridTemplateColumns: "repeat(2, var(--da-slot))" }}
                                            >
                                                {CARD_HAND_SLOTS.map((s) => renderMiniGearSlot({ s }))}
                                            </div>
                                        </div>
                                        <div className="grid gap-1.5" style={{ gridTemplateColumns: "var(--da-slot)" }}>
                                            {CARD_RIGHT_SLOTS.map((s) => renderMiniGearSlot({ s }))}
                                        </div>
                                    </div>
                                    <div
                                        className="grid gap-1.5"
                                        style={{
                                            gridTemplateColumns: "repeat(6, var(--da-slot))",
                                            justifyContent: "space-between",
                                        }}
                                    >
                                        {CARD_DOFUS_SLOTS.map((s) => renderMiniGearSlot({ s }))}
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="absolute inset-0 flex flex-col items-center justify-center">
                                <SourceLinkIcon url={url} className="w-5 h-5 object-contain opacity-60" fallbackClassName="w-5 h-5 text-muted-foreground opacity-60" />
                            </div>
                        )}
                    </TooltipProvider>
                </div>

                {/* Bandeau Stats Clés (assets du jeu) sous la grille */}
                {hasData && data && (
                    <div className="flex items-center justify-center gap-2.5 py-1 px-3 bg-surface border border-border rounded-[4px] text-caption font-bold tabular-nums">
                        <span className="flex items-center gap-1 text-foreground">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/stats/pa.png" alt="PA" className="w-3.5 h-3.5 object-contain" loading="lazy" /> {paCapped.value}
                        </span>
                        <span className="text-muted-foreground/30">•</span>
                        <span className="flex items-center gap-1 text-foreground">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/stats/pm.png" alt="PM" className="w-3.5 h-3.5 object-contain" loading="lazy" /> {pmCapped.value}
                        </span>
                        <span className="text-muted-foreground/30">•</span>
                        <span className="flex items-center gap-1 text-foreground">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/stats/po.png" alt="PO" className="w-3.5 h-3.5 object-contain" loading="lazy" /> {poCapped.value}
                        </span>
                        {(cardStats?.cc ?? 0) > 0 && (
                            <>
                                <span className="text-muted-foreground/30">•</span>
                                <span className="flex items-center gap-1 text-foreground">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src="/assets/dofus/stats/critique.png" alt="Critique" className="w-3.5 h-3.5 object-contain" loading="lazy" /> {cardStats?.cc ?? 0}%
                                </span>
                            </>
                        )}
                    </div>
                )}

                {/* Récapitulatif de la variante — visible **sans ouvrir la fiche** : un clic sur
                    « Variante » remplace les icônes ci-dessus et liste ici les objets échangés. */}
                {variantShown && variantDescriptions.length > 0 && (
                    <div className="flex items-center gap-2 rounded-[4px] border border-warning/30 bg-warning/5 px-2 py-1.5">
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-warning shrink-0">
                            Variante
                        </span>
                        <div className="flex items-center gap-1 min-w-0">
                            {variantDescriptions.slice(0, 6).map((entry) => (
                                <span
                                    key={entry.slot}
                                    role="img"
                                    aria-label={`${entry.slotLabel} : ${entry.name}${entry.originalName ? ` (au lieu de ${entry.originalName})` : ""}`}
                                    title={`${entry.slotLabel} : ${entry.name}${entry.originalName ? ` — au lieu de ${entry.originalName}` : ""}`}
                                    className="w-6 h-6 rounded-[3px] bg-background border border-warning/40 flex items-center justify-center overflow-hidden shrink-0"
                                >
                                    <ItemIcon item={variants[entry.slot]} size={22} />
                                </span>
                            ))}
                            {variantDescriptions.length > 6 && (
                                <span className="text-caption font-semibold text-muted-foreground tabular-nums">
                                    +{variantDescriptions.length - 6}
                                </span>
                            )}
                        </div>
                    </div>
                )}

                {/* Tags */}
                {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                        {tags.slice(0, 4).map(tagId => {
                            const tagDef = DO_TAGS.find(t => t.id === tagId);
                            return tagDef ? (
                                <span key={tagId} className={cn("px-1.5 py-0.5 text-caption rounded font-black uppercase tracking-tighter inline-flex", tagDef.className)}>
                                    <TagWithIcons tag={tagDef} size={12} />
                                </span>
                            ) : null;
                        })}
                        {tags.length > 4 && (
                            <span className="px-1.5 py-0.5 text-caption rounded font-black uppercase tracking-tighter bg-surface text-muted-foreground border border-border">
                                +{tags.length - 4}
                            </span>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
