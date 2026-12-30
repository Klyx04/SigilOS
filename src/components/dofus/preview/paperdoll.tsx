import { Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DofusbookItem, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import type { CappedPoints } from "@/lib/dofus-caps";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { SpriteGround } from "@/components/dofus/sprite-ground";
import { ItemIcon } from "@/components/dofus/preview/item-icon";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Slot d'équipement : clic = modale interne (plus aucun lien DofusDB) + bouton switch variante. */
export function GearSlotItem({
    slot,
    item,
    label,
    isVariant,
    onSelect,
    onOpenVariant,
}: {
    slot: string;
    item: DofusbookItem | null | undefined;
    label: string;
    isVariant?: boolean;
    onSelect?: (sel: SelectedBuildItem) => void;
    onOpenVariant?: (slot: string) => void;
}) {
    return (
        <div className="relative group/slot-container">
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        disabled={!item}
                        onClick={() => item && onSelect?.({ item, slotLabel: label })}
                        aria-label={item ? `${label} : ${item.name}` : `${label} vide`}
                        className={cn(
                            "w-12 h-12 sm:w-14 sm:h-14 rounded-[4px] flex items-center justify-center p-1.5 relative transition-colors group/slot",
                            isVariant
                                ? "bg-warning/10 border-2 border-warning hover:bg-warning/15 cursor-pointer"
                                : item
                                  ? "bg-surface border border-border hover:border-border-strong hover:bg-elevated cursor-pointer"
                                  : "bg-surface/30 border border-border/30 opacity-30 cursor-default"
                        )}
                    >
                        {item ? (
                            <ItemIcon item={item} size={48} />
                        ) : (
                            <span className="text-[10px] text-muted-foreground font-semibold opacity-50">
                                {slot}
                            </span>
                        )}
                        {isVariant && (
                            <span className="absolute -top-1.5 -left-1.5 px-1 py-0.2 rounded-[3px] bg-warning text-[8px] font-bold text-black">
                                VAR
                            </span>
                        )}
                    </button>
                </TooltipTrigger>
                {item && (
                    <TooltipContent className="bg-background border border-border text-foreground p-2 rounded-[4px] max-w-[220px] text-center" side="top">
                        <p className="text-[10px] font-semibold text-muted-foreground">
                            {label} {isVariant && "• Variante active"}
                        </p>
                        <p className="font-bold text-body-sm text-foreground">{item.name}</p>
                    </TooltipContent>
                )}
            </Tooltip>

            {/* Bouton switch / variante (style Duffus) */}
            {onOpenVariant && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onOpenVariant(slot);
                    }}
                    title={`Changer de variante pour ${label}`}
                    aria-label={`Changer de variante pour ${label}`}
                    className={cn(
                        "absolute -bottom-1 -right-1 w-5 h-5 rounded-[4px] flex items-center justify-center text-[10px] font-bold transition-colors z-20 cursor-pointer",
                        isVariant
                            ? "bg-warning text-black ring-1 ring-background"
                            : "bg-surface border border-border text-muted-foreground hover:bg-elevated hover:text-foreground opacity-70 group-hover/slot-container:opacity-100"
                    )}
                >
                    ⇄
                </button>
            )}
        </div>
    );
}

/** Colonne centrale de l'onglet Build : titre, sprite sur sol, 8 slots, vitals et 6 Dofus. */
export function BuildPaperdoll({
    title,
    data,
    effectiveData,
    resolvedClassName,
    classSpriteSlug,
    variants,
    modalGouache,
    paCapped,
    pmCapped,
    poCapped,
    setSelected,
    openVariantSlot,
}: {
    title?: string;
    data: DofusbookPreviewData;
    effectiveData: DofusbookPreviewData | null;
    resolvedClassName: string;
    classSpriteSlug: string | null;
    variants: Record<string, DofusbookItem>;
    modalGouache: boolean;
    paCapped: CappedPoints;
    pmCapped: CappedPoints;
    poCapped: CappedPoints;
    setSelected: (sel: SelectedBuildItem) => void;
    openVariantSlot?: (slot: string) => void;
}) {
    return (
        <div className="lg:col-span-4 flex flex-col items-center justify-center gap-4 bg-surface/30 p-4 sm:p-6 rounded-[4px] border border-border relative overflow-hidden min-w-0">

            {/* Titre & Classe Centrés */}
            <div className="text-center z-10 min-w-0 max-w-full">
                <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-[4px] bg-surface border border-border text-caption font-semibold text-muted-foreground mb-1">
                    <span>{resolvedClassName}</span>
                    <span aria-hidden="true">•</span>
                    <span className="text-foreground font-bold tabular-nums">Niv. {data.level}</span>
                </div>
                <h3 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight line-clamp-1">
                    {title || data.name}
                </h3>
            </div>

            {/* Grille Symétrique Équipement & Personnage (Style Duffus / DofusDB) */}
            <div className="relative w-full max-w-[340px] aspect-[4/3.8] flex items-center justify-center my-2 z-10">

                {/* Sprite de classe entier animé (idle) sur sol isométrique peint —
                    même rendu HD que la carte galerie. Sans modalGouache (modale profil
                    legacy), on porte la portée DA le temps du sol pour les jetons. */}
                <div
                    {...(!modalGouache ? DA_DASHBOARD_SCOPE : {})}
                    className="absolute inset-0 flex items-center justify-center pointer-events-none z-0"
                >
                    {classSpriteSlug ? (
                        <span
                            className="da-sprite-figure da-sprite-figure-lg"
                            style={{ height: "88%" }}
                        >
                            <SpriteGround />
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={`/assets/dofus/classes/renders/${classSpriteSlug}.webp`}
                                alt={resolvedClassName}
                                loading="lazy"
                                decoding="async"
                            />
                        </span>
                    ) : (
                        <Users className="w-16 h-16 text-muted-foreground/50" />
                    )}
                </div>

                {/* Disposition des 8 slots principaux autour du personnage */}
                <div className="w-full h-full flex justify-between items-center relative z-10 px-2">
                    {/* Colonne Gauche (4 slots) */}
                    <div className="flex flex-col gap-2.5">
                        <GearSlotItem
                            slot="ch"
                            item={effectiveData?.items?.['ch']}
                            label="Coiffe"
                            isVariant={!!variants['ch']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="ca"
                            item={effectiveData?.items?.['ca']}
                            label="Cape"
                            isVariant={!!variants['ca']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="ce"
                            item={effectiveData?.items?.['ce']}
                            label="Ceinture"
                            isVariant={!!variants['ce']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="bo"
                            item={effectiveData?.items?.['bo']}
                            label="Bottes"
                            isVariant={!!variants['bo']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                    </div>

                    {/* Colonne Droite (4 slots) */}
                    <div className="flex flex-col gap-2.5">
                        <GearSlotItem
                            slot="am"
                            item={effectiveData?.items?.['am']}
                            label="Amulette"
                            isVariant={!!variants['am']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="a1"
                            item={effectiveData?.items?.['a1']}
                            label="Anneau 1"
                            isVariant={!!variants['a1']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="a2"
                            item={effectiveData?.items?.['a2']}
                            label="Anneau 2"
                            isVariant={!!variants['a2']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                        <GearSlotItem
                            slot="br"
                            item={effectiveData?.items?.['br']}
                            label="Bouclier"
                            isVariant={!!variants['br']}
                            onSelect={setSelected}
                            onOpenVariant={openVariantSlot}
                        />
                    </div>
                </div>

                {/* Slots Arme & Familier (Au centre, sous le personnage) */}
                <div className="absolute bottom-1 flex items-center gap-3 z-10">
                    <GearSlotItem
                        slot="ar"
                        item={effectiveData?.items?.['ar']}
                        label="Arme"
                        isVariant={!!variants['ar']}
                        onSelect={setSelected}
                        onOpenVariant={openVariantSlot}
                    />
                    <GearSlotItem
                        slot="fa"
                        item={effectiveData?.items?.['fa'] || effectiveData?.items?.['mo']}
                        label="Familier / Monture"
                        isVariant={!!variants['fa'] || !!variants['mo']}
                        onSelect={setSelected}
                        onOpenVariant={openVariantSlot}
                    />
                </div>
            </div>

            {/* Bandeau Vitals (set officiel `assets/dofus/stats/*`) */}
            <div className="flex flex-wrap items-center justify-center gap-1.5 bg-surface px-3 py-2 rounded-[4px] border border-border z-10 max-w-full">
                <div className="flex items-center gap-1.5 px-2 py-1 bg-elevated rounded-[4px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/pv.png" alt="Vitalité" className="w-4 h-4 object-contain" loading="lazy" />
                    <span className="font-bold text-body-sm text-foreground tabular-nums">{effectiveData?.stats?.vit ?? data.stats?.vit ?? 0}</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-info/10 border border-info/20 rounded-[4px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/pa.png" alt="PA" className="w-4 h-4 object-contain" loading="lazy" />
                    <span className="font-bold text-body-sm text-info tabular-nums">{paCapped.value} PA</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-success/10 border border-success/20 rounded-[4px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/pm.png" alt="PM" className="w-4 h-4 object-contain" loading="lazy" />
                    <span className="font-bold text-body-sm text-success tabular-nums">{pmCapped.value} PM</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-success/10 border border-success/20 rounded-[4px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/po.png" alt="PO" className="w-4 h-4 object-contain" loading="lazy" />
                    <span className="font-bold text-body-sm text-success tabular-nums">{poCapped.value} PO</span>
                </div>
                <div className="flex items-center gap-1.5 px-2 py-1 bg-danger/10 border border-danger/20 rounded-[4px]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/assets/dofus/stats/critique.png" alt="Critique" className="w-4 h-4 object-contain" loading="lazy" />
                    <span className="font-bold text-body-sm text-danger tabular-nums">{effectiveData?.stats?.cc ?? data.stats?.cc ?? 0}%</span>
                </div>
            </div>

            {/* Rangée des 6 Dofus / Trophées */}
            <div className="w-full flex items-center justify-center gap-2 pt-2 border-t border-border/50 z-10">
                {['d1', 'd2', 'd3', 'd4', 'd5', 'd6'].map((slot, idx) => (
                    <GearSlotItem
                        key={slot}
                        slot={slot}
                        item={effectiveData?.items?.[slot]}
                        label={`Dofus / Trophée ${idx + 1}`}
                        isVariant={!!variants[slot]}
                        onSelect={setSelected}
                        onOpenVariant={openVariantSlot}
                    />
                ))}
            </div>

        </div>
    );
}
