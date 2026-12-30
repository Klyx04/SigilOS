"use client";

import { useState, useEffect, useMemo, useRef, memo } from "react";
import { getClassName, processDofusbookRawData, dofusbookItemIconUrl, dofusbookItemIconId, dofusbookCharacteristicRows, isDofusbookNonStatCode, DOFUSBOOK_STAT_LABELS as statLabelMapping, type DofusbookPreviewData, type DofusbookItem } from "@/lib/dofusbook-utils";
import { dofusClassIconForDofusbookId, resolveDofusClassId } from "@/lib/dofus-assets";
import { bakeDofusbookFromBrowser } from "@/lib/dofusbook-client-bake";
import { Users, Loader2, Zap, Move, Shield, Sparkles, RefreshCw, Copy, X, RotateCcw, Check, AlertTriangle } from "lucide-react";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import NextImage from "next/image";
import { cn } from "@/lib/utils";
import { DO_TAGS } from "@/lib/dofus-tags";
import { TagWithIcons } from "@/components/gallery/gallery-filters";
import { resolveDofusStatTheme, dofusStatAssetUrl } from "@/lib/dofus-stats-theme";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { DofusSpellsTab } from "@/components/dofus/dofus-spells-tab";
import { DofusWeaponTab } from "@/components/dofus/dofus-weapon-tab";
import type { BuildStatsForSpells } from "@/lib/dofus-spells";
import { getRuneForStat } from "@/lib/dofus-runes";
import { ItemVariantModal } from "@/components/dofus/item-variant-modal";
import { applyVariantsToBuild, describeSavedVariants, explainVariantRefusal, hasSavedVariant, normalizeSavedVariants, sameSavedVariant, type SavedVariant, type VariantItemSets, type VariantRefusal } from "@/lib/dofus-variant-utils";
import { applyDofusbookDracorune } from "@/lib/market/dofusbook-dracorunes";
import { clearLocalVariant, readLocalVariant, writeLocalVariant } from "@/lib/dofus-variant-storage";
import { effectiveSlotIds } from "@/lib/dofus-variant-rules";
import { renderDofusbookConstraints } from "@/lib/dofus-criteria";
import { getVariantItemSets, saveBuildVariant } from "@/server/actions/gallery-actions";
import { resolveItemPassive } from "@/lib/dofus-passives";
import { computePods, formatPods } from "@/lib/dofus-pods";
import { SpriteGround } from "@/components/dofus/sprite-ground";
import { capActionPoints, capMovementPoints, capRange, capSummons, MAX_AP, MAX_MP, MAX_RANGE, MAX_SUMMONS } from "@/lib/dofus-caps";

/** Icônes des onglets : vrais assets du jeu (aucune illustration IA). */
const BUILD_TABS = [
    { id: "build", label: "Build", icon: "/assets/dofus/game-icons/crossed-swords.png" },
    { id: "sorts", label: "Sorts", icon: "/assets/dofus-ui/pictos/sort.png" },
    { id: "equipement", label: "Équipement", icon: "/assets/dofus/game-icons/chest.png" },
    { id: "arme", label: "Arme", icon: "/assets/dofus/game-icons/shiny-sword.png" },
] as const;

type BuildTabId = (typeof BUILD_TABS)[number]["id"];

type ClothData = { name: string; count: number; total: number; clothItems?: DofusbookItem[]; bonuses?: Record<string, number> };

/**
 * `statLabelMapping` est importé sous cet alias depuis `@/lib/dofusbook-utils`
 * (`DOFUSBOOK_STAT_LABELS`) : table **pure et testée** (codes réels des payloads
 * Dofusbook, libellés ancrés sur le référentiel DofusDB). Ne pas la redéclarer ici.
 */

interface DofusbookPreviewProps {
    url: string;
    title?: string;
    className?: string;
    tags?: string[];
    classId?: number;
    initialData?: DofusbookPreviewData;
    /** Guilde courante : permet d'**enregistrer** les données récupérées par le navigateur. */
    guildId?: string;
    /**
     * **Variante proposée par le joueur** (assainie côté serveur). Le stuff Dofusbook d'origine
     * reste la référence : la variante s'affiche par-dessus (`applyVariantsToBuild`), et le JSON
     * du build n'est jamais réécrit.
     */
    savedVariants?: Record<string, DofusbookItem>;
    /**
     * **Panoplies du build** (paliers complets + `objet → panoplie`), résolues côté serveur.
     *
     * Indispensables : le payload Dofusbook ne porte que le palier **actif** d'une panoplie,
     * donc sans elles une variante qui change une pièce ne peut pas être recalculée. Absent
     * ou incomplet ⇒ la variante n'est **pas** calculée et l'UI l'affiche (fail-closed),
     * jamais un total faux.
     */
    itemSets?: VariantItemSets | null;
    /** Id du build (dans `dofusBookLinks`) — requis pour enregistrer la variante. */
    variantBuildId?: string;
    /** Vrai pour l'auteur du build : affiche « Enregistrer la variante ». */
    canPersistVariant?: boolean;
    /**
     * Affichage **contrôlé** de la variante (`base` = stuff Dofusbook, `variant` = variante).
     * Utile aux surfaces qui portent leur propre bouton (galerie) : le badge interne est alors
     * masqué pour éviter un doublon.
     */
    variantView?: "base" | "variant";
    /** Appelé quand le membre bascule (mode contrôlé). */
    onVariantViewChange?: (next: "base" | "variant") => void;
    /**
     * Mode **modale seule** : ne rend pas la carte déclencheuse (la galerie affine
     * une carte légère à côté et ne monte ce composant complet qu'à l'ouverture).
     */
    modalOnly?: boolean;
    /** Ouvre/ferme la modale en mode contrôlé (`modalOnly`). */
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    /** Porte la modale sous la DA Gouache (portail Radix hors de l'arbre `data-da`). */
    modalGouache?: boolean;
}

const parseDofusbookSmithmagic = (smithmagic: any, items: any) => {
    if (!smithmagic || typeof smithmagic !== "object") return [];
    
    const entries: Array<{
        stat: string;
        value: number;
        slotKey: string;
        itemName: string;
        itemImage: string;
    }> = [];
    
    const slotMapping: Record<string, string> = {
        "1": "coiffe", "2": "cape", "3": "amulette", "4": "anneau1",
        "5": "anneau2", "6": "ceinture", "7": "bottes", "8": "corps-a-corps",
        "9": "bouclier", "15": "familier"
    };
    
    for (const [slotKey, fmStats] of Object.entries(smithmagic)) {
        if (!fmStats || typeof fmStats !== "object") continue;
        
        const resolvedSlot = slotMapping[slotKey] || slotKey;
        const item = items?.[slotKey];
        if (!item) continue;

        // ⚠️ IconId DofusDB (`picture`) — l'id interne Dofusbook affichait une autre icône.
        const iconId = dofusbookItemIconId(item);
        
        for (const [statKey, val] of Object.entries(fmStats as Record<string, any>)) {
            const numVal = Number(val);
            if (!numVal || numVal === 0) continue;
            
            entries.push({
                stat: statLabelMapping[statKey] || statKey,
                value: numVal,
                slotKey: resolvedSlot,
                itemName: item.name || "Équipement",
                itemImage: iconId ? dofusbookItemIconUrl(iconId) : ""
            });
        }
    }
    
    return entries;
};

// Dofusbook 19 = Forgelance (icône 20), 20 = Bellaphone (icône 21).
const getIconId = (id: number) => {
    const icon = dofusClassIconForDofusbookId(id);
    return icon ? Number(icon.match(/classes\/(\d+)\.png/)?.[1] ?? id) : id;
};

/**
 * Recouvre le build (déjà draconisé) par les variantes locales — même règle
 * unique `applyVariantsToBuild`, refus motivé conservé si le recalcul est
 * impossible (panoplies absentes/incohérentes).
 */
function applyVariantOverlay(
    data: DofusbookPreviewData | null,
    variants: Record<string, DofusbookItem>,
    resolvedItemSets: VariantItemSets | null,
): { data: DofusbookPreviewData | null; refusal: VariantRefusal | null } {
    if (!data || Object.keys(variants).length === 0) return { data, refusal: null };
    const computed = applyVariantsToBuild(data, variants, resolvedItemSets);
    return {
        data: computed ?? data,
        refusal: computed === null ? explainVariantRefusal(data, variants, resolvedItemSets) : null,
    };
}

/** Convertit un `DofusbookPreviewData` en stats exploitables par `computeSpellDamage`. */
function spellsBuild(data: DofusbookPreviewData): BuildStatsForSpells {
    return {
        elements: {
            fo: data.elements?.fo ?? 0,
            in: data.elements?.in ?? 0,
            ch: data.elements?.ch ?? 0,
            ag: data.elements?.ag ?? 0,
            sa: data.elements?.sa ?? 0,
            pu: data.elements?.pu ?? 0,
        },
        damages: {
            neutre: data.damages?.neutre ?? 0,
            terre: data.damages?.terre ?? 0,
            feu: data.damages?.feu ?? 0,
            eau: data.damages?.eau ?? 0,
            air: data.damages?.air ?? 0,
            general: data.damages?.general ?? 0,
            critique: data.damages?.critique ?? 0,
            poussee: data.damages?.poussee ?? 0,
            armes: data.damages?.armes ?? 0,
            sorts: data.damages?.sorts ?? 0,
            melee: data.damages?.melee ?? 0,
            distance: data.damages?.distance ?? 0,
            finaux: data.damages?.finaux ?? 0,
        },
    };
}

const SLOT_LABELS: Record<string, string> = {
    am: "Amulette", ca: "Cape", ch: "Coiffe", ce: "Ceinture", bo: "Bottes",
    a1: "Anneau 1", a2: "Anneau 2", ar: "Arme", fa: "Familier", mo: "Monture",
    br: "Bouclier", d1: "Dofus 1", d2: "Dofus 2", d3: "Dofus 3", d4: "Dofus 4", d5: "Dofus 5", d6: "Dofus 6",
};

/** Disposition Duffus de la miniature : 4 slots à gauche, 4 à droite, sprite au centre, 6 Dofus en bas. */
const CARD_LEFT_SLOTS = ["ch", "ca", "ce", "bo"] as const;
const CARD_RIGHT_SLOTS = ["am", "a1", "a2", "br"] as const;
const CARD_HAND_SLOTS = ["ar", "fa"] as const;
const CARD_DOFUS_SLOTS = ["d1", "d2", "d3", "d4", "d5", "d6"] as const;

/**
 * Icône d'item 100 % interne : proxy auto-siphon (aucun hotlink Dofusbook/DofusDB).
 * L'id utilisé est l'`iconId` DofusDB (`item.picture`) — jamais l'id interne Dofusbook
 * ni l'id Ankama, qui produisaient des icônes d'autres items (voir `dofusbookItemIconId`).
 */
function ItemIcon({ item, size = 44, className }: { item: DofusbookItem; size?: number; className?: string }) {
    // Priorité à l'asset **local** porté par l'objet (variantes du catalogue) : Dofusbook n'expose
    // pas d'`iconId` pour ces objets, et l'id Ankama tombait sur l'icône d'un autre item.
    const localIcon = typeof item.iconUrl === "string" && item.iconUrl.startsWith("/") ? item.iconUrl : null;
    const iconId = dofusbookItemIconId(item);
    if (!localIcon && !iconId) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={localIcon ?? dofusbookItemIconUrl(iconId as number)}
            alt={item.name}
            width={size}
            height={size}
            loading="lazy"
            className={cn("object-contain", className)}
        />
    );
}

export type SelectedBuildItem = { item: DofusbookItem; slotLabel: string };

/**
 * Pastilles de **forgemagie** sur un slot (exo PA/PM/PO, over Do Feu…) — vrais assets de runes,
 * comme Dofusbook. `smithmagic` porte déjà le **delta** par code (`computedSmithmagic`) : une
 * PA exo sur un anneau affiche donc l'icône de la rune Ga Pa sur l'anneau, à l'œil.
 */
function FmBadges({ stats, className }: { stats?: Record<string, number> | null; className?: string }) {
    const entries = Object.entries(stats ?? {})
        .filter(([, value]) => Number(value) !== 0)
        .slice(0, 3);
    if (entries.length === 0) return null;

    return (
        <span className={cn("absolute z-20 inline-flex items-center gap-0.5", className)}>
            {entries.map(([code, value]) => {
                const rune = getRuneForStat(statLabelMapping[code] ?? code, Number(value));
                return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={code}
                        src={rune.assetUrl}
                        alt=""
                        aria-hidden="true"
                        title={`${rune.runeName} ${value > 0 ? "+" : ""}${value}`}
                        className="w-3.5 h-3.5 object-contain rounded-[3px] bg-background/60"
                        loading="lazy"
                    />
                );
            })}
        </span>
    );
}

/** Modale interne d'item : infos + effets du build + forgemagie, assets du jeu, aucun lien externe. */
function ItemDetailModal({
    selection,
    clothName,
    fmLines,
    onClose,
}: {
    selection: SelectedBuildItem;
    clothName?: string | null;
    fmLines?: Array<{ stat: string; value: number }>;
    onClose: () => void;
}) {
    const { item, slotLabel } = selection;
    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label={item.name}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
            onClick={onClose}
        >
            <div
                className="w-full max-w-md bg-background border border-border rounded-[4px] p-5 flex flex-col gap-4"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-start gap-3">
                    <div className="w-14 h-14 rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden shrink-0">
                        <ItemIcon item={item} size={48} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{slotLabel}</p>
                        <h4 className="text-base font-bold text-foreground leading-tight">{item.name}</h4>
                        <p className="text-caption text-muted-foreground mt-0.5">
                            {[item.typeName, typeof item.level === "number" ? `Niv. ${item.level}` : null, clothName].filter(Boolean).join(" · ") || "Équipement du build"}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fermer"
                        className="p-1.5 rounded-[4px] text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                {(() => {
                    const passive = resolveItemPassive(item);
                    const hasSp = (item.effects || []).some((fx) => fx.code === "sp");
                    /**
                     * 🧨 Constat du 26/10/2026 (capture user « **at** +185 » sur un Dofus Ocre) : le
                     * payload Dofusbook contient aussi des effets **non statistiques**. Le rendu
                     * imprimait le code brut faute de libellé — la ligne « at » est une **attitude**
                     * (émote) dont la valeur est un id, jamais un montant. Elle sort de la liste, comme
                     * `sp` (rendu dans « Pouvoir Passif »).
                     */
                    const regularEffects = (item.effects || []).filter(
                        (fx) => !isDofusbookNonStatCode(fx.code),
                    );
                    const hasPassive = !!passive || hasSp;
                    // Conditions réelles fournies par Dofusbook (`constraints`) — jamais inventées.
                    const restriction = renderDofusbookConstraints(item.constraints);

                    return (
                        <div className="flex flex-col gap-2.5 border-t border-border pt-3">
                            {/* Pouvoir Passif — texte OFFICIEL (catalogue DofusDB), jamais inventé. */}
                            {hasPassive && (
                                <div className="flex flex-col gap-1.5 p-3 rounded-[6px] bg-warning/10 border border-warning/25">
                                    <div className="flex items-center gap-1.5 text-xs font-black text-warning uppercase tracking-wide">
                                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                                        <span>Pouvoir Passif</span>
                                    </div>
                                    {passive ? (
                                        <p className="text-caption font-medium text-foreground leading-relaxed whitespace-pre-line">
                                            {passive.text}
                                        </p>
                                    ) : (
                                        <p className="text-caption font-medium text-muted-foreground leading-relaxed">
                                            Effet passif officiel non disponible pour cet objet.
                                        </p>
                                    )}
                                </div>
                            )}

                            {/* Effets & Caractéristiques numériques standard */}
                            {regularEffects.length > 0 ? (
                                <div className="flex flex-col gap-1">
                                    {regularEffects.map((fx, index) => {
                                        const theme = resolveDofusStatTheme(null, null, fx.code, null);
                                        const label = statLabelMapping[fx.code] || fx.code;
                                        const range = fx.min !== fx.max ? `${fx.min}–${fx.max}` : `${fx.value}`;
                                        return (
                                            <div key={`${fx.code}-${index}`} className="flex items-center justify-between py-1 border-b border-border/40 last:border-0">
                                                <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground min-w-0">
                                                    {theme && (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={dofusStatAssetUrl(theme.asset)} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                    )}
                                                    <span className="truncate">{label}</span>
                                                </span>
                                                <span
                                                    className={cn(
                                                        "font-bold tabular-nums text-caption whitespace-nowrap ml-2",
                                                        // Malus en rouge, bonus en vert — comme Dofusbook.
                                                        fx.value < 0 || fx.max < 0
                                                            ? "text-danger"
                                                            : fx.value > 0 || fx.max > 0
                                                                ? "text-success"
                                                                : "text-foreground",
                                                    )}
                                                >
                                                    {fx.value > 0 && fx.min === fx.max ? `+${range}` : range}
                                                </span>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : !hasPassive ? (
                                <p className="text-caption text-muted-foreground">
                                    Caractéristiques détaillées non exposées par ce build.
                                </p>
                            ) : null}

                            {/* Conditions d'équipement (iso Dofusbook : « PA < 12 ou PM < 6 ») */}
                            {restriction && (
                                <div className="flex items-start gap-1.5 rounded-[4px] border border-warning/30 bg-warning/5 px-2 py-1.5">
                                    <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                                    <p className="text-[11px] leading-snug text-foreground">
                                        <span className="font-semibold text-warning">Condition</span> : {restriction}
                                    </p>
                                </div>
                            )}
                        </div>
                    );
                })()}

                {fmLines && fmLines.length > 0 && (
                    <div className="flex flex-col gap-1.5 border-t border-border pt-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Forgemagie sur cet objet</p>
                        <div className="flex flex-wrap gap-1.5">
                            {fmLines.map((fm, i) => {
                                const rune = getRuneForStat(fm.stat, fm.value);
                                return (
                                    <span
                                        key={i}
                                        className={cn(
                                            "inline-flex items-center gap-1.5 px-2 py-0.5 border rounded-[4px] text-[11px] font-bold tabular-nums",
                                            rune.isExo ? "bg-warning/15 border-warning/30 text-warning" : "bg-elevated border-border text-foreground"
                                        )}
                                        title={rune.runeName}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={rune.assetUrl} alt="" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                        <span>{fm.value > 0 ? `+${fm.value}` : fm.value} {fm.stat}</span>
                                    </span>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

/** Grille d'équipement détaillée pour l'onglet « Équipement » (clic = modale interne). */
function EquipmentGrid({
    items,
    variants = {},
    smithmagic,
    onSelect,
    onOpenVariant,
}: {
    items?: Record<string, DofusbookItem | null>;
    variants?: Record<string, DofusbookItem>;
    /** Exo/over par slot (`smithmagic` du build) → pastilles de runes sur les icônes. */
    smithmagic?: Record<string, Record<string, number>> | null;
    onSelect: (sel: SelectedBuildItem) => void;
    onOpenVariant?: (slot: string) => void;
}) {
    if (!items || Object.keys(items).length === 0) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center p-12 bg-surface rounded-[4px] border border-border text-center gap-5">
                <div className="w-16 h-16 rounded-[4px] bg-surface border border-border flex items-center justify-center">
                    <Users className="w-8 h-8 text-muted-foreground" />
                </div>
                <div className="max-w-xs">
                    <h4 className="text-lg font-bold text-foreground uppercase mb-2">Aucun équipement</h4>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                        Les données d'équipement n'ont pas encore été chargées pour ce build.
                    </p>
                </div>
            </div>
        );
    }

    const entries = Object.entries(items).filter(([, it]) => !!it) as [string, DofusbookItem][];
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
            {entries.map(([slot, item]) => {
                const isVariant = !!variants[slot];
                return (
                    <div key={slot} className="relative group/eq flex items-center">
                        <button
                            type="button"
                            onClick={() => onSelect({ item, slotLabel: SLOT_LABELS[slot] || slot })}
                            className={cn(
                                "flex-1 flex items-center gap-3 bg-surface p-3 rounded-[4px] border transition-colors group text-left cursor-pointer",
                                isVariant
                                    ? "border-warning/60 bg-warning/5"
                                    : "border-border hover:border-border-strong hover:bg-elevated"
                            )}
                        >
                            <div className="w-12 h-12 bg-elevated border border-border rounded-[4px] flex items-center justify-center overflow-hidden shrink-0 relative">
                                <ItemIcon item={item} size={44} />
                                {isVariant && (
                                    <span className="absolute top-0.5 left-0.5 px-1 py-0.2 rounded bg-warning text-[8px] font-black text-black">
                                        VAR
                                    </span>
                                )}
                                <FmBadges stats={smithmagic?.[slot]} className="-top-1 -right-1" />
                            </div>
                            <div className="min-w-0 flex-1 pr-14">
                                <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">
                                    {SLOT_LABELS[slot] || slot} {isVariant && "• Variante active"}
                                </p>
                                <p className="text-label font-bold text-foreground truncate">{item.name}</p>
                            </div>
                        </button>
                        {onOpenVariant && (
                            <button
                                type="button"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenVariant(slot);
                                }}
                                title={`Changer la variante (${SLOT_LABELS[slot] || slot})`}
                                className={cn(
                                    "absolute right-2.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded border text-caption font-bold flex items-center gap-1 shadow-xs transition-colors cursor-pointer",
                                    isVariant
                                        ? "bg-warning text-black border-warning font-black"
                                        : "bg-surface border-border hover:bg-elevated text-muted-foreground hover:text-foreground"
                                )}
                            >
                                <span>⇄</span>
                                <span className="text-[10px] hidden sm:inline">Variante</span>
                            </button>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/** Slot d'équipement : clic = modale interne (plus aucun lien DofusDB) + bouton switch variante. */
function GearSlotItem({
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

export const DofusbookPreview = memo(function DofusbookPreview({ url, title, className, tags = [], classId, initialData, guildId, savedVariants, itemSets = null, variantBuildId, canPersistVariant = false, variantView, onVariantViewChange, modalOnly = false, open, onOpenChange, modalGouache = false }: DofusbookPreviewProps) {
    const [data, setData] = useState<DofusbookPreviewData | null>(initialData || null);
    const [loading, setLoading] = useState(!initialData);
    const [lastRefresh, setLastRefresh] = useState(0);
    const [activeTab, setActiveTab] = useState<BuildTabId>("build");
    // Item sélectionné pour la modale interne (aucun appel réseau : données du build).
    const [selected, setSelected] = useState<SelectedBuildItem | null>(null);

    // Système de variantes d'équipement interactives (0 synchro Dofusbook destructive)
    const [variants, setVariants] = useState<Record<string, DofusbookItem>>(
        () => normalizeSavedVariants(savedVariants),
    );
    const [variantModalSlot, setVariantModalSlot] = useState<string | null>(null);
    /**
     * Affichage : `false` = stuff Dofusbook d'origine, `true` = variante proposée par le joueur.
     * Le basculement ne modifie **rien** côté Dofusbook : seule la donnée affichée change.
     */
    const [showVariant, setShowVariant] = useState(false);
    const [savingVariant, setSavingVariant] = useState(false);
    /** État de publication affiché : rien / en cours / publié / brouillon local. */
    const [variantStatus, setVariantStatus] = useState<"idle" | "saving" | "saved" | "local">("idle");
    /** Dernière version **publiée** (ou reçue du serveur) — évite de rejouer une écriture inutile. */
    const persistedVariantRef = useRef<SavedVariant>(normalizeSavedVariants(savedVariants));
    /** Build dont la variante a été restaurée : un refetch de la page ne doit pas écraser une édition. */
    const restoredVariantBuildRef = useRef<string | null>(null);
    /** Vrai dès que le membre touche un slot : une **restauration** ne doit jamais publier d'office. */
    const variantEditedRef = useRef(false);

    // 1. Restauration — le serveur d'abord, sinon le **brouillon local**. Ne s'applique qu'au
    //    changement de build : avant le 23/10/2026 cet effet dépendait de l'identité du prop, donc
    //    un simple rafraîchissement de la galerie effaçait la variante en cours d'édition.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current === variantBuildId) return;
        restoredVariantBuildRef.current = variantBuildId;

        const fromServer = normalizeSavedVariants(savedVariants);
        persistedVariantRef.current = fromServer;
        if (hasSavedVariant(fromServer)) {
            setVariants(fromServer);
            setShowVariant(true);
            setVariantStatus("saved");
            return;
        }
        // 🔒 Lecture seule (stuff d'un autre membre) : **aucun** brouillon local n'est relu. Sinon
        // l'édition d'un visiteur se superposerait à la variante affichée de l'auteur.
        const draft = canPersistVariant ? readLocalVariant(variantBuildId) : {};
        if (hasSavedVariant(draft)) {
            setVariants(draft);
            setShowVariant(true);
            setVariantStatus("local");
        }
    }, [variantBuildId, savedVariants, canPersistVariant]);

    // 2. Le serveur a changé (republication) et aucune édition n'est en cours : on s'aligne.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current !== variantBuildId) return;
        const fromServer = normalizeSavedVariants(savedVariants);
        if (sameSavedVariant(fromServer, persistedVariantRef.current)) return;
        if (!sameSavedVariant(variants, persistedVariantRef.current)) return; // édition en cours
        persistedVariantRef.current = fromServer;
        setVariants(fromServer);
    }, [savedVariants, variantBuildId, variants]);

    // 3. Persistance : **auto-enregistrement** (auteur) après 800 ms d'inactivité, et brouillon
    //    local systématique tant que la variante n'est pas publiée. Rien ne se perd en quittant
    //    la modale, l'écran ou en rechargeant la page.
    useEffect(() => {
        if (!variantBuildId || restoredVariantBuildRef.current !== variantBuildId) return;
        // 🔒 Un visiteur ne modifie **rien** : ni brouillon local, ni publication. Le stuff d'un
        // autre membre reste en lecture seule (la bascule d'affichage, elle, reste disponible).
        if (!canPersistVariant) return;
        const unchanged = sameSavedVariant(variants, persistedVariantRef.current);
        if (unchanged) return;

        writeLocalVariant(variantBuildId, variants);

        // Une simple **restauration** (brouillon local retrouvé) ne publie rien : il faut une
        // édition explicite du membre.
        if (!variantEditedRef.current) {
            setVariantStatus("local");
            return;
        }

        const canPublish = !!guildId;
        const timer = setTimeout(async () => {
            if (!canPublish) {
                setVariantStatus("local");
                return;
            }
            const snapshot = variants;
            setSavingVariant(true);
            setVariantStatus("saving");
            try {
                const res = await saveBuildVariant(guildId!, variantBuildId, snapshot);
                if (res.success) {
                    persistedVariantRef.current = normalizeSavedVariants(snapshot);
                    clearLocalVariant(variantBuildId);
                    setVariantStatus("saved");
                } else {
                    setVariantStatus("local");
                }
            } catch {
                setVariantStatus("local");
            } finally {
                setSavingVariant(false);
            }
        }, 800);

        return () => clearTimeout(timer);
    }, [variants, variantBuildId, canPersistVariant, guildId]);

    const hasVariant = Object.keys(variants).length > 0;

    /** Affichage piloté par la surface (galerie) ou par l'état interne (profil, fiche). */
    const controlledVariantView = variantView !== undefined;
    const variantShown = controlledVariantView ? variantView === "variant" : showVariant;
    /**
     * Ouvre l'éditeur de variante d'un slot — **réservé à l'auteur**. `undefined` ⇒ le bouton
     * n'est pas rendu (un visiteur ne peut pas éditer le stuff d'un autre membre).
     */
    const openVariantSlot = canPersistVariant ? setVariantModalSlot : undefined;
    const setVariantView = (next: boolean) => {
        if (controlledVariantView) onVariantViewChange?.(next ? "variant" : "base");
        else setShowVariant(next);
    };

    /**
     * Contexte de panoplies **rattrapé côté serveur** quand la page a été rendue avant la
     * synchronisation (cas réel du 26/10/2026) : la variante redevient calculable sans
     * rechargement, au lieu d'afficher un refus transitoire.
     */
    const [resolvedItemSets, setResolvedItemSets] = useState<VariantItemSets | null>(itemSets ?? null);
    useEffect(() => {
        setResolvedItemSets(itemSets ?? null);
    }, [itemSets]);

    const contextRequestedRef = useRef(false);
    useEffect(() => {
        if (itemSets || resolvedItemSets || contextRequestedRef.current) return;
        if (!guildId || !hasVariant || !data?.items) return;
        const ids = [...new Set(
            Object.values(variants)
                .map((item) => Number(item?.official || item?.id || 0))
                .filter((id) => Number.isInteger(id) && id > 0),
        )].slice(0, 64);
        if (ids.length === 0) return;

        contextRequestedRef.current = true;
        let cancelled = false;
        getVariantItemSets(guildId, ids)
            .then((response) => {
                if (!cancelled && response.success && response.data) setResolvedItemSets(response.data);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [itemSets, resolvedItemSets, guildId, hasVariant, data?.items, variants]);

    /**
     * Dracorune 3.8 déclarée sur le build (source unique : module pur
     * `dofusbook-dracorunes`). Appliquée **avant** les variantes et les sorts ;
     * sans déclaration exploitable, `baseData === data` (stats inchangées).
     */
    const baseData = useMemo(() => applyDofusbookDracorune(data).data, [data]);

    /** Build effectif avec les variantes appliquées (données Dofusbook d'origine préservées). */
    const variantResult = useMemo(
        // `resolvedItemSets` = panoplies du build : sans elles, un changement de pièce ne peut pas
        // recalculer les bonus ⇒ refus **motivé** (jamais un total faux, jamais un badge muet).
        () => applyVariantOverlay(baseData, variants, resolvedItemSets),
        [baseData, variants, resolvedItemSets],
    );

    const effectiveData = variantShown ? variantResult.data : baseData;

    /**
     * Stats du build pour les sorts — recalculées instantanément avec les variantes.
     */
    const buildForSpells = useMemo(() => spellsBuild((effectiveData ?? {}) as DofusbookPreviewData), [effectiveData]);

    const idMatch = url.match(/(?:equipement\/(?:[a-z]+\/)?([\d]+)|d-bk\.net\/(?:fr\/)?d\/([a-zA-Z0-9]+))/i);
    const buildId = idMatch ? (idMatch[1] || idMatch[2]) : null;

    const fetchBuild = async (force: boolean = false, silent: boolean = false) => {
        if (!buildId) return;

        if (force) {
            const now = Date.now();
            const cooldown = 30000; // 30s
            if (now - lastRefresh < cooldown) {
                const remaining = Math.ceil((cooldown - (now - lastRefresh)) / 1000);
                toast.error(`Veuillez attendre ${remaining}s avant de rafraîchir à nouveau`);
                return;
            }
            setLastRefresh(now);
        }

        if (!silent) setLoading(true);
        try {
            // 1) Bake « navigateur » : Dofusbook (Cloudflare) refuse les clients serveur
            //    → seul un vrai navigateur passe. Il appelle le worker CF via une URL
            //    signée, puis les données sont enregistrées côté serveur (profil propriétaire).
            const baked = await bakeDofusbookFromBrowser(url, guildId, { force });
            if (baked.ok) {
                setData(baked.data);
                if (force && !silent) {
                    // `changed === false` = le relais a rendu un payload **identique**. Ce n'est
                    // PAS la preuve que rien n'a bougé sur Dofusbook : mesuré le 26/10/2026, un
                    // relais obsolète ignore `force=1` et sert son cache 24 h (même payload, aucun
                    // en-tête `X-Cache`). On le dit, avec l'action — sans annoncer une fausse MAJ.
                    if (baked.changed === false) {
                        toast.warning("Rien de neuf reçu du relais Dofusbook — s'il sert encore son cache, réessaie plus tard (ou fais redéployer le relais).");
                    } else {
                        toast.success(baked.persisted ? "Données actualisées" : "Données actualisées (affichage seul)");
                    }
                }
                return;
            }

            if (baked.status === 404 || baked.status === 410) {
                toast.error(
                    baked.removed
                        ? "Ce build n'existe plus sur Dofusbook — il a été retiré de la galerie."
                        : "Ce build n'existe plus sur Dofusbook — il sera retiré au prochain contrôle.",
                );
                if (modalOnly && baked.removed) onOpenChange?.(false);
                return;
            }

            // 2) Repli : proxy serveur (cache Redis 24 h / données « stale »)
            const response = await fetch(`/api/dofusbook/proxy/${buildId}`, {
                headers: force ? { "Cache-Control": "no-cache" } : {}
            });

            if (response.headers.get("X-Throttled") === "true") {
                toast.info("Données déjà à jour (cache récent)");
            }

            if (response.ok) {
                const raw = await response.json();
                if (raw) {
                    setData(processDofusbookRawData(buildId, raw));
                    if (force && response.headers.get("X-Throttled") !== "true" && !silent) {
                        toast.success("Données actualisées");
                    }
                }
            } else if (force && !silent) {
                // 403 / 429 / 5xx = Dofusbook refuse l'appel serveur (challenge anti-bot) :
                // on conserve les dernières données connues.
                toast.warning(baked.error || "Dofusbook bloque temporairement les requêtes — dernières données connues conservées.");
            }
        } catch (err) {
            if (force && !silent) toast.error("Erreur réseau");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!buildId) { setLoading(false); return; }
        if (!initialData) {
            fetchBuild(false);
            return;
        }
        // Données au vieux format (sans effets d'items pour la modale) :
        // refresh silencieux via le cache brut (aucun appel Dofusbook).
        if ((initialData as { v?: number }).v !== 2) {
            fetchBuild(false, true);
        } else {
            setLoading(false);
        }
    }, [buildId, initialData]);

    /**
     * Détail Total / ⚡ / Base / Parcho par caractéristique primaire (colonnes du panneau
     * Dofusbook). Vide pour une préview au format antérieur (sans `characteristics`) :
     * aucun tableau plutôt que des zéros inventés — « Actualiser » régénère le détail.
     */
    const characteristicRows = useMemo(() => dofusbookCharacteristicRows(effectiveData), [effectiveData]);

    const hasData = !!data;

    const { guessedClassId } = useMemo(() => {
        const searchString = `${title} ${url.split('/').pop()} ${tags.join(' ')}`.toLowerCase();
        const classesMap: Record<string, number> = {
            "feca": 1, "osamodas": 2, "osa": 2, "enutrof": 3, "enu": 3, "sram": 4, "xelor": 5, "xel": 5,
            "ecaflip": 6, "eca": 6, "eniripsa": 7, "eni": 7, "iop": 8, "cra": 9, "sadida": 10, "sadi": 10,
            "sacrieur": 11, "sacri": 11, "pandawa": 12, "panda": 12, "roublard": 13, "roub": 13,
            "zobal": 14, "steamer": 15, "steam": 15, "eliotrope": 16, "elio": 16,
            "huppermage": 17, "hupper": 17, "ouginak": 18, "ougi": 18, "forgelance": 19, "forg": 19,
            "bellaphone": 20, "bella": 20
        };

        let gId = classId || data?.classId || 0;
        if (!gId) {
            for (const [key, id] of Object.entries(classesMap)) {
                if (searchString.includes(key)) {
                    gId = id;
                    break;
                }
            }
        }

        return { guessedClassId: gId };
    }, [title, url, tags, classId, data?.classId]);

    const resolvedClassName = data?.className && data.className !== "Inconnu"
        ? data.className
        : (getClassName(guessedClassId) || "Classe inconnue");

    /** Slug du sprite entier animé (même rendu que la carte galerie, profil et modale). */
    const classSpriteSlug = resolveDofusClassId(resolvedClassName)
        ?? (guessedClassId ? resolveDofusClassId(getClassName(guessedClassId)) : null);

    if (loading) {
        return (
            <div className={cn("flex items-center justify-center bg-surface/50 rounded-[2.5rem] border border-border min-h-[300px]", className)}>
                <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
            </div>
        );
    }

    /**
     * Publie la variante dans la galerie (champ `variants` du build, JSON).
     * ⚠️ Le stuff Dofusbook (`url`, `previewData`) n'est **jamais** réécrit : la synchro reste intacte.
     */
    const persistVariant = async () => {
        if (!guildId || !variantBuildId || savingVariant) return;
        setSavingVariant(true);
        setVariantStatus("saving");
        try {
            const res = await saveBuildVariant(guildId, variantBuildId, variants);
            if (res.success) {
                persistedVariantRef.current = normalizeSavedVariants(variants);
                clearLocalVariant(variantBuildId);
                setVariantStatus("saved");
                toast.success("Variante enregistrée — visible par la guilde dans la galerie.");
            } else {
                writeLocalVariant(variantBuildId, variants);
                setVariantStatus("local");
                toast.error(res.error || "Impossible d'enregistrer la variante.");
            }
        } catch {
            writeLocalVariant(variantBuildId, variants);
            setVariantStatus("local");
            toast.error("Erreur réseau : la variante n'a pas été enregistrée.");
        } finally {
            setSavingVariant(false);
        }
    };

    // Stats affichées sur la miniature : celles du stuff d'origine (Dracorune comprise), ou celles
    // de la variante quand la bascule est active (les calculs sont déjà faits par `applyVariantsToBuild`).
    // ⚠️ `variantShown` (et non `showVariant`) : en galerie l'affichage est piloté par la carte,
    // sinon les stats resteraient celles de la variante alors que la bascule est sur « Stuff ».
    // Le repli sur `effectiveData` couvre le stuff d'origine (Dracorune déjà appliquée).
    const cardStats = (variantShown && effectiveData ? effectiveData.stats : null) ?? effectiveData?.stats ?? data?.stats ?? null;

    /**
     * Objets **affichés** dans la miniature : ceux de la variante quand la bascule est active.
     * Avant, la grille lisait `data.items` en dur ⇒ cliquer « Variante » ne changeait que les
     * stats, jamais les icônes (constat user du 25/10/2026).
     */
    const cardItems = variantShown && effectiveData ? effectiveData.items : data?.items;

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

    /** Récapitulatif des objets remplacés, affiché sous la grille quand la variante est active. */
    const variantDescriptions = describeSavedVariants(variants, data?.items);

    /**
     * 🔒 **Plafonds du jeu** (12 PA / 6 PM — Dofus Wiki § Action Point / Movement Point) :
     * au-delà, le bonus d'**équipement** n'est pas compté. On affiche donc la valeur plafonnée
     * et on **dit** ce qui est ignoré (constat user du 26/10/2026 : « 13 PA, c'est impossible »).
     */
    const paCapped = capActionPoints(effectiveData?.stats?.pa ?? data?.stats?.pa);
    const pmCapped = capMovementPoints(effectiveData?.stats?.pm ?? data?.stats?.pm);
    /**
     * Portée et invocations sont plafonnées **aussi** (Dofus Wiki, même page) :
     * « You can only have a maximum of **6 Range** » et « a maximum of **6 Summons** » — au-delà,
     * le bonus d'équipement n'est pas compté. Même traitement : on affiche la valeur plafonnée
     * et on dit le point ignoré.
     */
    const poCapped = capRange(effectiveData?.stats?.po ?? data?.stats?.po);
    const invoCapped = capSummons(effectiveData?.stats?.invo ?? data?.stats?.invo);
    const paHint = paCapped.ignored > 0 ? `+${paCapped.ignored} ignoré (plafond ${MAX_AP})` : undefined;
    const pmHint = pmCapped.ignored > 0 ? `+${pmCapped.ignored} ignoré (plafond ${MAX_MP})` : undefined;
    const poHint = poCapped.ignored > 0 ? `+${poCapped.ignored} ignoré (plafond ${MAX_RANGE})` : undefined;
    const invoHint = invoCapped.ignored > 0 ? `+${invoCapped.ignored} ignoré (plafond ${MAX_SUMMONS})` : undefined;

    /** La variante affichée diffère-t-elle de la version publiée (bouton « Publier » utile) ? */
    const variantDirty = hasVariant && !sameSavedVariant(variants, persistedVariantRef.current);

    /**
     * Contexte d'évaluation des **conditions d'objet** d'une variante (valeurs du build effectif).
     * `activeSets` = panoplies déjà actives (≥ 2 pièces) — la règle `pk` (Dofus 3.7) se base
     * dessus. Le candidat retire ensuite son propre apport PA/PM (cf. `ItemVariantModal`).
     */
    const conditionContext = {
        // ⚠️ Valeurs **plafonnées** (12 PA / 6 PM) : une condition « PA < 12 » se juge sur le
        // total réel du personnage, pas sur un cumul au-delà du plafond du jeu.
        pa: paCapped.value,
        pm: pmCapped.value,
        vit: Number(effectiveData?.stats?.vit ?? data?.stats?.vit ?? 0),
        sa: Number(effectiveData?.elements?.sa ?? data?.elements?.sa ?? 0),
        fo: Number(effectiveData?.elements?.fo ?? data?.elements?.fo ?? 0),
        in: Number(effectiveData?.elements?.in ?? data?.elements?.in ?? 0),
        ch: Number(effectiveData?.elements?.ch ?? data?.elements?.ch ?? 0),
        ag: Number(effectiveData?.elements?.ag ?? data?.elements?.ag ?? 0),
        activeSets: Array.isArray(effectiveData?.cloths) ? effectiveData.cloths.length : 0,
        level: Number(data?.level ?? 200),
    };

    /** État lisible de la variante : plus de couple ambigu « Enregistré / Enregistrer ». */
    const variantStatusLabel = savingVariant || variantStatus === "saving"
        ? "Publication en cours…"
        : variantStatus === "saved" && !variantDirty
            ? "Publiée dans la galerie"
            : "Brouillon local — non publié";
    const variantStatusTone = savingVariant || variantStatus === "saving"
        ? "border-warning/30 bg-warning/10 text-warning"
        : variantStatus === "saved" && !variantDirty
            ? "border-success/30 bg-success/10 text-success"
            : "border-border bg-background text-muted-foreground";

    /** Retire tous les objets variés et revient au stuff Dofusbook d'origine. */
    const resetVariant = () => {
        variantEditedRef.current = true;
        setVariants({});
        setVariantView(false);
    };

    const cardContent = (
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

    const modalContent = (
            <DialogContent
                {...(modalGouache ? DA_DASHBOARD_SCOPE : {})}
                className={cn(
                    "flex max-h-[96dvh] w-[96vw] max-w-[1600px] flex-col overflow-hidden rounded-[4px] border-border bg-background p-0",
                    modalGouache && "da-portal da-modal",
                )}
            >
                <TooltipProvider>
                    {/* Seul corps défilant : `.da-modal` impose `overflow: hidden` (modale flex) ;
                        le scroll doit vivre ici pour Build / Sorts / Équipement sur toutes les tailles. */}
                    <div className="relative flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 custom-scrollbar sm:p-6 lg:p-8">
                        {/* Navigation des Onglets : Build / Sorts / Équipement */}
                        <div className="relative z-10 w-full flex flex-wrap items-center justify-between gap-3 bg-surface p-2 rounded-lg border border-border">
                            <div className="flex items-center gap-1.5 flex-1 max-w-2xl">
                                {BUILD_TABS.map((tab) => (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id)}
                                        className={cn(
                                            "flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] text-label font-bold uppercase tracking-wider transition-colors cursor-pointer",
                                            activeTab === tab.id
                                                ? "bg-elevated text-foreground border border-border"
                                                : "text-muted-foreground hover:text-foreground hover:bg-elevated"
                                        )}
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src={tab.icon} alt="" aria-hidden="true" className="w-4 h-4 object-contain" loading="lazy" />
                                        {tab.label}
                                    </button>
                                ))}
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-2">
                                {hasVariant && (
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="inline-flex items-center gap-2">
                                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                Affichage
                                            </span>
                                            {/* Bascule Stuff ⇄ Variante (modale) — même état que la miniature. */}
                                            <div className="flex items-center rounded-lg border border-border bg-background p-0.5" role="group" aria-label="Stuff d'origine ou variante proposée">
                                                <button
                                                    type="button"
                                                    aria-pressed={!variantShown}
                                                    onClick={() => setVariantView(false)}
                                                    className={cn(
                                                        "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                                                        !variantShown ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground",
                                                    )}
                                                >
                                                    Stuff
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-pressed={variantShown}
                                                    onClick={() => setVariantView(true)}
                                                    className={cn(
                                                        "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors",
                                                        variantShown ? "bg-warning/20 text-warning" : "text-muted-foreground hover:text-foreground",
                                                    )}
                                                >
                                                    Variante ({Object.keys(variants).length})
                                                </button>
                                            </div>
                                        </div>

                                        {/* Variante **non calculable** : la cause exacte est affichée
                                            (panoplies non chargées / non reconnues / incohérentes). */}
                                        {variantShown && variantResult.refusal && (
                                            <span
                                                role="status"
                                                className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-[10px] font-semibold text-warning"
                                                title={variantResult.refusal.details}
                                            >
                                                <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                                {variantResult.refusal.message}
                                            </span>
                                        )}

                                        {/* Un seul état lisible (plus de couple « Enregistré / Enregistrer »). */}
                                        <span
                                            role="status"
                                            className={cn(
                                                "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold",
                                                variantStatusTone,
                                            )}
                                            title={
                                                variantStatusLabel === "Publiée dans la galerie"
                                                    ? "Variante publiée : visible par la guilde (le stuff Dofusbook reste inchangé)"
                                                    : variantStatusLabel === "Publication en cours…"
                                                        ? "Enregistrement de la variante en cours…"
                                                        : "Conservée sur cet appareil, pas encore visible par la guilde"
                                            }
                                        >
                                            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current" />
                                            {variantStatusLabel}
                                        </span>
                                        {/* Publication : uniquement quand la variante diffère de la version publiée. */}
                                        {canPersistVariant && variantBuildId && guildId && variantDirty && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={persistVariant}
                                                disabled={savingVariant}
                                                className="h-8 gap-1.5 rounded-lg border-warning/40 bg-warning/10 text-caption font-semibold text-warning hover:bg-warning/20 hover:text-warning"
                                                title="Publier cette variante dans la galerie (le stuff Dofusbook reste inchangé)"
                                            >
                                                <Check className="w-3.5 h-3.5" />
                                                {savingVariant ? "Publication…" : "Publier la variante"}
                                            </Button>
                                        )}
                                        {canPersistVariant && (
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="ghost"
                                                onClick={resetVariant}
                                                className="h-8 gap-1.5 rounded-lg text-caption font-semibold text-muted-foreground hover:text-foreground"
                                                title="Retirer les objets variés et revenir au stuff Dofusbook d'origine"
                                            >
                                                <RotateCcw className="w-3.5 h-3.5" />
                                                Réinitialiser
                                            </Button>
                                        )}
                                    </div>
                                )}
                                <Button 
                                    variant="outline" 
                                    size="sm" 
                                    onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        fetchBuild(true);
                                    }}
                                    disabled={loading}
                                    className="bg-surface/80 border-border hover:bg-elevated text-muted-foreground hover:text-foreground rounded-lg h-9 px-3 text-caption font-semibold"
                                >
                                    <RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", loading && "animate-spin")} />
                                    Actualiser
                                </Button>
                            </div>
                        </div>

                        {/* Contenu de l'onglet actif */}
                        <div className="relative z-10 w-full">
                            {activeTab === "build" && data ? (
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start">
                                    
                                    {/* ─── COLONNE GAUCHE (4 cols) : Caractéristiques & Éléments & Résistances ─── */}
                                    <div className="lg:col-span-4 flex flex-col gap-3 min-w-0">
                                        
                                        {/* 1. Éléments Primaires (vraies icônes Dofus : set officiel `assets/dofus/stats/*`) */}
                                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-1.5">
                                            {([
                                                { label: "Vitalité", val: effectiveData?.stats?.vit ?? data.stats?.vit ?? 0, img: "/assets/dofus/stats/pv.png", text: "text-danger", bg: "bg-danger/10", border: "border-danger/20" },
                                                { label: "Sagesse", val: effectiveData?.elements?.sa ?? data.elements?.sa ?? 0, img: "/assets/dofus/stats/sagesse.png", text: "text-foreground", bg: "bg-surface", border: "border-border" },
                                                { label: "Force", val: effectiveData?.elements?.fo ?? data.elements?.fo ?? 0, img: "/assets/module-succes/terre.png", text: "text-warning", bg: "bg-warning/10", border: "border-warning/20" },
                                                { label: "Intelligence", val: effectiveData?.elements?.in ?? data.elements?.in ?? 0, img: "/assets/module-succes/Intelligence.png", text: "text-danger", bg: "bg-danger/10", border: "border-danger/20" },
                                                { label: "Chance", val: effectiveData?.elements?.ch ?? data.elements?.ch ?? 0, img: "/assets/module-succes/eau.png", text: "text-info", bg: "bg-info/10", border: "border-info/20" },
                                                { label: "Agilité", val: effectiveData?.elements?.ag ?? data.elements?.ag ?? 0, img: "/assets/module-succes/Agility.png", text: "text-success", bg: "bg-success/10", border: "border-success/20" },
                                            ] as { label: string; val: number; img: string; text: string; bg: string; border: string }[]).map((el) => (
                                                <div key={el.label} className={cn("flex items-center gap-2 min-w-0 p-2 rounded-[4px] border", el.bg, el.border)}>
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={el.img} alt="" aria-hidden="true" className="w-4 h-4 object-contain shrink-0" loading="lazy" />
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-[10px] font-semibold text-muted-foreground leading-tight truncate">{el.label}</p>
                                                        <span className={cn("block text-sm font-bold tabular-nums leading-tight", el.text)}>
                                                            {el.val}
                                                        </span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        {/* 2. Tableau des Caractéristiques de Combat */}
                                        <div className="bg-surface p-3.5 sm:p-4 rounded-[4px] border border-border flex flex-col gap-2.5 min-w-0">
                                            <h4 className="text-caption font-bold text-foreground/80 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                                                <Move className="w-3.5 h-3.5 text-success shrink-0" /> Statistiques Générales
                                            </h4>

                                            {/* Détail des caractéristiques primaires — mêmes colonnes que le
                                                panneau Dofusbook (`+` / Base / Parcho), Puissance comprise. */}
                                            {characteristicRows.length > 0 && (
                                                <div className="flex flex-col text-[11px] sm:text-caption">
                                                    <div className="grid grid-cols-[minmax(0,1fr)_2.5rem_1.5rem_2.25rem_2.25rem] items-center gap-x-1 pb-1 border-b border-border/60 text-[10px] font-semibold text-muted-foreground">
                                                        <span className="truncate">Caractéristique</span>
                                                        <span className="text-right">Total</span>
                                                        <span className="inline-flex items-center justify-end" title="Caractéristique + Puissance (valeur effective des dommages)">
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src="/assets/dofus/stats/puissance.png" alt="" aria-hidden="true" className="w-3 h-3 object-contain" loading="lazy" />
                                                        </span>
                                                        <span className="text-right" title="Points investis à la main (capital)">Base</span>
                                                        <span className="text-right" title="Parchotage (parchemins de caractéristique)">Parcho</span>
                                                    </div>

                                                    {characteristicRows.map((row) => (
                                                        <div
                                                            key={row.key}
                                                            title={row.breakdown}
                                                            className="grid grid-cols-[minmax(0,1fr)_2.5rem_1.5rem_2.25rem_2.25rem] items-center gap-x-1 py-[3px] border-b border-border/40 leading-tight hover:bg-elevated/40 transition-colors"
                                                        >
                                                            <span className="flex items-center gap-1.5 min-w-0">
                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                <img src={dofusStatAssetUrl(row.asset)} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                                <span className={cn("truncate font-semibold", row.color)}>{row.label}</span>
                                                            </span>
                                                            <span className={cn("text-right font-bold tabular-nums", row.color)}>{row.total}</span>
                                                            <span className="text-right tabular-nums text-muted-foreground">{row.power ?? "—"}</span>
                                                            <span className={cn("text-right tabular-nums", row.base ? "text-muted-foreground" : "text-muted-foreground/40")}>{row.base}</span>
                                                            <span className={cn("text-right tabular-nums", row.scroll ? "text-muted-foreground" : "text-muted-foreground/40")}>{row.scroll}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}

                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] sm:text-caption">
                                                {([
                                                    { label: "Points d'Action (PA)", val: paCapped.value, hint: paHint, img: "/assets/dofus/stats/pa.png", color: "text-info" },
                                                    { label: "Points de Mouvement", val: pmCapped.value, hint: pmHint, img: "/assets/dofus/stats/pm.png", color: "text-success" },
                                                    { label: "Portée (PO)", val: poCapped.value, hint: poHint, img: "/assets/dofus/stats/po.png", color: "text-success" },
                                                    { label: "% Coup Critique", val: `${effectiveData?.stats?.cc ?? data.stats?.cc ?? 0}%`, img: "/assets/dofus/stats/critique.png", color: "text-danger" },
                                                    { label: "Invocations", val: invoCapped.value, hint: invoHint, img: "/assets/dofus/stats/invocation.png", color: "text-warning" },
                                                    { label: "Soins", val: effectiveData?.stats?.so ?? data.stats?.so ?? 0, img: "/assets/dofus/stats/soin.png", color: "text-danger" },
                                                    { label: "Initiative", val: effectiveData?.stats?.ini ?? data.stats?.ini ?? 0, img: "/assets/dofus/stats/initiative.png", color: "text-foreground" },
                                                    { label: "Prospection", val: effectiveData?.stats?.pp ?? data.stats?.pp ?? 0, img: "/assets/dofus/stats/pp.png", color: "text-info" },
                                                    // Capacité (`1000 + 5 × Force` + pods d'équipement, cf. `src/lib/dofus-pods.ts`).
                                                    // Force inconnue ⇒ « — » : jamais un total par défaut.
                                                    {
                                                        label: "Pods",
                                                        val: formatPods(computePods({
                                                            force: effectiveData?.elements?.fo ?? data.elements?.fo,
                                                            itemPods: effectiveData?.stats?.pod ?? data.stats?.pod,
                                                        })),
                                                        img: "/assets/dofus/stats/pod.png",
                                                        color: "text-warning",
                                                    },
                                                    { label: "Fuite", val: effectiveData?.stats?.fuite ?? data.stats?.fuite ?? 0, img: "/assets/dofus/stats/fuite.png", color: "text-info" },
                                                    { label: "Tacle", val: effectiveData?.stats?.tacle ?? data.stats?.tacle ?? 0, img: "/assets/dofus/stats/tacle.png", color: "text-success" },
                                                    { label: "Retrait PA / PM", val: `${effectiveData?.stats?.retpa ?? data.stats?.retpa ?? 0} / ${effectiveData?.stats?.retpm ?? data.stats?.retpm ?? 0}`, img: "/assets/dofus/stats/sablier.png", color: "text-warning" },
                                                    { label: "Esquive PA / PM", val: `${effectiveData?.stats?.epa ?? data.stats?.epa ?? 0} / ${effectiveData?.stats?.epm ?? data.stats?.epm ?? 0}`, img: "/assets/dofus/stats/sablier.png", color: "text-info" },
                                                    { label: "Do Critique", val: effectiveData?.damages?.critique ?? data.damages?.critique ?? 0, img: "/assets/dofus/stats/dmgCritique.png", color: "text-danger" },
                                                ] as { label: string; val: number | string; hint?: string; img: string; color: string }[]).map((s) => (
                                                    <div key={s.label} className="flex items-center justify-between gap-2 py-1 border-b border-border/40 leading-tight min-w-0">
                                                        <span className="text-muted-foreground truncate inline-flex items-center gap-1.5 min-w-0">
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src={s.img} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                            <span className="truncate">{s.label}</span>
                                                        </span>
                                                        <span className={cn("font-bold tabular-nums whitespace-nowrap", s.color)}>
                                                            {s.val}
                                                            {/* Plafond du jeu : le bonus excédentaire est **dit**, pas masqué. */}
                                                            {s.hint && (
                                                                <span className="ml-1 text-[10px] font-semibold text-warning" title={s.hint}>
                                                                    ({s.hint})
                                                                </span>
                                                            )}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* 3. Dommages Fixes & % Dommages */}
                                        <div className="bg-surface p-3.5 sm:p-4 rounded-[4px] border border-border flex flex-col gap-2.5 min-w-0">
                                            <h4 className="text-caption font-bold text-foreground/80 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                                                <Zap className="w-3.5 h-3.5 text-warning shrink-0" /> Dommages Fixes & %
                                            </h4>

                                            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] sm:text-caption">
                                                {([
                                                    { label: "Do Terre", val: effectiveData?.damages?.terre ?? data.damages?.terre ?? 0, img: "/assets/dofus/stats/terre.png", color: "text-warning" },
                                                    { label: "Do Feu", val: effectiveData?.damages?.feu ?? data.damages?.feu ?? 0, img: "/assets/dofus/stats/feu.png", color: "text-danger" },
                                                    { label: "Do Eau", val: effectiveData?.damages?.eau ?? data.damages?.eau ?? 0, img: "/assets/dofus/stats/eau.png", color: "text-info" },
                                                    { label: "Do Air", val: effectiveData?.damages?.air ?? data.damages?.air ?? 0, img: "/assets/dofus/stats/air.png", color: "text-success" },
                                                    { label: "Do Neutre", val: effectiveData?.damages?.neutre ?? data.damages?.neutre ?? 0, img: "/assets/dofus/stats/neutre.png", color: "text-foreground" },
                                                    { label: "Do Généraux", val: effectiveData?.damages?.general ?? data.damages?.general ?? 0, color: "text-foreground" },
                                                ] as { label: string; val: number; img?: string; color: string }[]).map((d) => (
                                                    <div key={d.label} className="flex items-center justify-between gap-2 py-1 border-b border-border/40 leading-tight min-w-0">
                                                        <span className="text-muted-foreground font-medium inline-flex items-center gap-1.5 min-w-0">
                                                            {d.img && (
                                                                // eslint-disable-next-line @next/next/no-img-element
                                                                <img src={d.img} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                            )}
                                                            <span className="truncate">{d.label}</span>
                                                        </span>
                                                        <span className={cn("font-bold tabular-nums whitespace-nowrap", d.color)}>+{d.val}</span>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-1.5 pt-1">
                                                {[
                                                    { label: "% Do Sorts", val: effectiveData?.damages?.sorts ?? data.damages?.sorts ?? 0, img: "/assets/dofus/stats/dmgSort.png" },
                                                    { label: "% Do Mêlée", val: effectiveData?.damages?.melee ?? data.damages?.melee ?? 0, img: "/assets/dofus/stats/dmgMelee.png" },
                                                    { label: "% Do Dist.", val: effectiveData?.damages?.distance ?? data.damages?.distance ?? 0, img: "/assets/dofus/stats/dmgDistance.png" },
                                                    { label: "% Do Armes", val: effectiveData?.damages?.armes ?? data.damages?.armes ?? 0, img: "/assets/dofus/stats/dmgArme.png" },
                                                ].map((p) => (
                                                    <div key={p.label} className="flex items-center justify-between gap-1 bg-background/40 px-2 py-1 rounded-[4px] border border-border/70 min-w-0">
                                                        <span className="text-[10px] text-muted-foreground font-semibold inline-flex items-center gap-1 min-w-0">
                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                            <img src={p.img} alt="" aria-hidden="true" className="w-3 h-3 object-contain shrink-0" loading="lazy" />
                                                            <span className="truncate">{p.label}</span>
                                                        </span>
                                                        <span className="font-bold text-foreground text-caption tabular-nums whitespace-nowrap">+{p.val}%</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* 4. Résistances élémentaires (icônes bouclier du set officiel) */}
                                        <div className="bg-surface p-3.5 rounded-[4px] border border-border flex flex-col gap-2 min-w-0">
                                            <h4 className="text-caption font-bold text-foreground/80 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                                                <Shield className="w-3.5 h-3.5 text-success shrink-0" /> Résistances élémentaires
                                            </h4>
                                            <div className="grid grid-cols-5 gap-1.5">
                                                {[
                                                    { label: "Neutre", val: effectiveData?.resists?.neutre ?? data.resists?.neutre ?? 0, img: "/assets/dofus/stats/resNeutre.png", color: "text-foreground", bg: "bg-background/40" },
                                                    { label: "Terre", val: effectiveData?.resists?.terre ?? data.resists?.terre ?? 0, img: "/assets/dofus/stats/resTerre.png", color: "text-warning", bg: "bg-warning/10" },
                                                    { label: "Feu", val: effectiveData?.resists?.feu ?? data.resists?.feu ?? 0, img: "/assets/dofus/stats/resFeu.png", color: "text-danger", bg: "bg-danger/10" },
                                                    { label: "Eau", val: effectiveData?.resists?.eau ?? data.resists?.eau ?? 0, img: "/assets/dofus/stats/resEau.png", color: "text-info", bg: "bg-info/10" },
                                                    { label: "Air", val: effectiveData?.resists?.air ?? data.resists?.air ?? 0, img: "/assets/dofus/stats/resAir.png", color: "text-success", bg: "bg-success/10" },
                                                ].map((r) => (
                                                    <div key={r.label} className={cn("min-w-0 flex flex-col items-center gap-0.5 py-1.5 px-0.5 rounded-[4px] border border-border/60", r.bg)}>
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img src={r.img} alt="" aria-hidden="true" className="w-4 h-4 object-contain" loading="lazy" />
                                                        <span className="text-[9px] sm:text-[10px] text-muted-foreground font-semibold leading-none truncate max-w-full">
                                                            {r.label}
                                                        </span>
                                                        <span className={cn("font-bold text-caption tabular-nums leading-none mt-0.5", r.color)}>
                                                            {r.val}%
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                        {/* 5. Résistances secondaires & renvoi (mêmes assets bouclier, mesurées 25/10/2026) */}
                                        <div className="bg-surface px-3.5 py-2.5 rounded-[4px] border border-border min-w-0">
                                            <div className="grid grid-cols-5 gap-1.5">
                                                {[
                                                    { label: "Ré Crit.", val: effectiveData?.resists?.critique ?? data.resists?.critique ?? 0, suffix: "", img: "/assets/dofus/stats/resCritique.png", color: "text-danger" },
                                                    { label: "Ré Pouss.", val: effectiveData?.resists?.poussee ?? data.resists?.poussee ?? 0, suffix: "", img: "/assets/dofus/stats/resPoussee.png", color: "text-warning" },
                                                    { label: "Mêlée", val: effectiveData?.resists?.melee ?? data.resists?.melee ?? 0, suffix: "%", img: "/assets/dofus/stats/resMelee.png", color: "text-danger" },
                                                    { label: "Dist.", val: effectiveData?.resists?.distance ?? data.resists?.distance ?? 0, suffix: "%", img: "/assets/dofus/stats/resDistance.png", color: "text-info" },
                                                    { label: "Renvoi", val: effectiveData?.resists?.renvoi ?? data.resists?.renvoi ?? 0, suffix: "", img: "/assets/dofus/stats/renvoi.png", color: "text-info" },
                                                ].map((r) => (
                                                    <div key={r.label} className="min-w-0 flex flex-col items-center gap-0.5">
                                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                                        <img src={r.img} alt="" aria-hidden="true" className="w-4 h-4 object-contain" loading="lazy" />
                                                        <span className="text-[9px] sm:text-[10px] text-muted-foreground font-semibold leading-none truncate max-w-full">
                                                            {r.label}
                                                        </span>
                                                        <span className={cn("font-bold text-caption tabular-nums leading-none mt-0.5", r.color)}>
                                                            {r.val}{r.suffix}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>

                                    </div>

                                    {/* ─── COLONNE CENTRALE (4 cols) : Personnage, Slots Symétriques & Vitals ─── */}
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

                                    {/* ─── COLONNE DROITE (4 cols) : Panoplies, Forgemagie & Actions ─── */}
                                    <div className="lg:col-span-4 flex flex-col gap-3 min-w-0">
                                        
                                        {/* 1. Carte Panoplies & Bonus de sets */}
                                        <div className="bg-surface p-4 rounded-[4px] border border-border flex flex-col gap-2.5 min-w-0">
                                            <h4 className="text-caption font-bold text-foreground/80 flex items-center gap-1.5 border-b border-border/60 pb-1.5">
                                                <Shield className="w-3.5 h-3.5 text-success shrink-0" /> Bonus de Panoplie(s)
                                            </h4>

                                            {data.cloths && data.cloths.length > 0 ? (
                                                <div className="flex flex-col">
                                                    {data.cloths.map((cloth, idx) => (
                                                        <div key={idx} className="flex flex-col gap-1.5 py-2.5 border-b border-border/50 last:border-b-0 last:pb-0 first:pt-0">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                                                    <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-success shrink-0" />
                                                                    <span className="text-label font-bold text-foreground truncate">{cloth.name}</span>
                                                                </span>
                                                                <span
                                                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] bg-success/10 border border-success/25 text-[11px] font-bold text-success tabular-nums shrink-0"
                                                                    title="Panoplie active"
                                                                >
                                                                    <Check className="w-3 h-3" aria-hidden="true" />
                                                                    {cloth.count}/{cloth.total}
                                                                </span>
                                                            </div>

                                                            {/* Miniatures des items portés (clic = modale interne) */}
                                                            {cloth.clothItems && cloth.clothItems.length > 0 && (
                                                                <div className="flex flex-wrap items-center gap-1">
                                                                    {cloth.clothItems.map((item) => (
                                                                        <button
                                                                            key={item.id}
                                                                            type="button"
                                                                            onClick={() => setSelected({ item, slotLabel: cloth.name })}
                                                                            title={item.name}
                                                                            aria-label={`${item.name} (${cloth.name})`}
                                                                            className="w-7 h-7 rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden hover:border-border-strong transition-colors cursor-pointer"
                                                                        >
                                                                            <ItemIcon item={item} size={24} />
                                                                        </button>
                                                                    ))}
                                                                </div>
                                                            )}

                                                            {/* Liste des stats conférées par la panoplie */}
                                                            {cloth.bonuses && Object.keys(cloth.bonuses).length > 0 && (
                                                                <div className="grid grid-cols-1 xl:grid-cols-2 gap-x-3 gap-y-0.5 pt-1 border-t border-border/40">
                                                                    {Object.entries(cloth.bonuses).map(([stat, val]) => {
                                                                        const label = statLabelMapping[stat] || stat;
                                                                        // Asset officiel de la stat (jamais d'icône inventée : inconnu ⇒ pas d'icône).
                                                                        const theme = resolveDofusStatTheme(null, null, stat, label);
                                                                        return (
                                                                            <div
                                                                                key={stat}
                                                                                title={theme?.label ?? label}
                                                                                className="flex items-center justify-between gap-2 text-[11px] leading-tight min-w-0"
                                                                            >
                                                                                <span className="inline-flex items-center gap-1.5 min-w-0 text-muted-foreground">
                                                                                    {theme && (
                                                                                        // eslint-disable-next-line @next/next/no-img-element
                                                                                        <img
                                                                                            src={dofusStatAssetUrl(theme.asset)}
                                                                                            alt=""
                                                                                            aria-hidden="true"
                                                                                            className="w-3.5 h-3.5 object-contain shrink-0"
                                                                                            loading="lazy"
                                                                                        />
                                                                                    )}
                                                                                    <span className="truncate">{label}</span>
                                                                                </span>
                                                                                <span className="font-bold text-success tabular-nums whitespace-nowrap">
                                                                                    {val > 0 ? `+${val}` : val}
                                                                                </span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-caption text-muted-foreground py-2 text-center">
                                                    Aucun bonus de panoplie actif.
                                                </p>
                                            )}
                                        </div>

                                        {/* 2. Carte Forgemagie (Exo / Over, compacte avec vraies runes) */}
                                        <div className="bg-surface p-4 rounded-[4px] border border-border flex flex-col gap-2.5 min-w-0">
                                            {(() => {
                                                const fmEntries = parseDofusbookSmithmagic(data.smithmagic, data.items);
                                                const exoCount = fmEntries.filter((fm) => getRuneForStat(fm.stat, fm.value).isExo).length;
                                                const overCount = fmEntries.length - exoCount;

                                                return (
                                                    <>
                                                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-1.5">
                                                            <h4 className="text-caption font-bold text-foreground/80 flex items-center gap-1.5">
                                                                <Sparkles className="w-3.5 h-3.5 text-warning shrink-0" /> Forgemagie (Exo / Over)
                                                            </h4>
                                                            {fmEntries.length > 0 && (
                                                                <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                                                                    {exoCount > 0 && (
                                                                        <span className="px-1.5 py-0.5 rounded-[4px] bg-warning/15 text-warning border border-warning/30">
                                                                            {exoCount} Exo{exoCount > 1 ? "s" : ""}
                                                                        </span>
                                                                    )}
                                                                    {overCount > 0 && (
                                                                        <span className="px-1.5 py-0.5 rounded-[4px] bg-success/10 text-success border border-success/25">
                                                                            {overCount} Over{overCount > 1 ? "s" : ""}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {/* Synthèse Duffus : toutes les forgemagies exo/over du build en badges, ou état vide explicite. */}
                                                        <div className="flex flex-col gap-1.5 rounded-[4px] border border-border/70 bg-background/40 p-2.5">
                                                            <span className="text-[11px] font-semibold text-muted-foreground">Forgemagie globale</span>
                                                            {fmEntries.length === 0 ? (
                                                                <p className="text-caption text-muted-foreground">Aucune forgemagie globale</p>
                                                            ) : (
                                                                <div className="flex flex-wrap gap-1">
                                                                    {fmEntries.map((fm, idx) => {
                                                                        const rune = getRuneForStat(fm.stat, fm.value);
                                                                        return (
                                                                            <span
                                                                                key={idx}
                                                                                title={`${rune.runeName} — ${fm.itemName}`}
                                                                                className={cn(
                                                                                    "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-bold tabular-nums",
                                                                                    rune.isExo
                                                                                        ? "bg-warning/10 border-warning/30 text-warning"
                                                                                        : "bg-success/10 border-success/25 text-success"
                                                                                )}
                                                                            >
                                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                                <img src={rune.assetUrl} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                                                <span className="whitespace-nowrap">{fm.value > 0 ? `+${fm.value}` : fm.value} {fm.stat}</span>
                                                                            </span>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>

                                                        {fmEntries.length === 0 ? (
                                                            <p className="text-caption text-muted-foreground py-1 text-center">
                                                                Aucune forgemagie (Exo/Over) détectée.
                                                            </p>
                                                        ) : (
                                                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-2 max-h-[320px] overflow-y-auto pr-1 custom-scrollbar">
                                                                {fmEntries.map((fm, idx) => {
                                                                    const rune = getRuneForStat(fm.stat, fm.value);
                                                                    const target = data.items ? Object.values(data.items).find((it) => it?.name === fm.itemName) ?? null : null;

                                                                    return (
                                                                        <button
                                                                            key={idx}
                                                                            type="button"
                                                                            disabled={!target}
                                                                            onClick={() => target && setSelected({ item: target, slotLabel: fm.slotKey })}
                                                                            className={cn(
                                                                                "flex items-center gap-2 p-2 rounded-[4px] border transition-colors text-left group min-w-0",
                                                                                target ? "cursor-pointer hover:border-border-strong hover:bg-elevated" : "cursor-default",
                                                                                rune.isExo
                                                                                    ? "bg-warning/10 border-warning/30 hover:border-warning/50"
                                                                                    : "bg-surface border-border hover:border-success/40"
                                                                            )}
                                                                        >
                                                                            {/* Vraie Rune du jeu */}
                                                                            <div
                                                                                className="w-8 h-8 rounded-[4px] bg-background border border-border flex items-center justify-center overflow-hidden shrink-0"
                                                                                title={rune.runeName}
                                                                            >
                                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                                <img
                                                                                    src={rune.assetUrl}
                                                                                    alt={rune.runeName}
                                                                                    width={26}
                                                                                    height={26}
                                                                                    className="object-contain p-0.5"
                                                                                    loading="lazy"
                                                                                />
                                                                            </div>

                                                                            {/* Stat & Équipement */}
                                                                            <div className="min-w-0 flex-1">
                                                                                <div className="flex items-center justify-between gap-1">
                                                                                    <span className={cn(
                                                                                        "text-[12px] font-bold tabular-nums tracking-tight truncate",
                                                                                        rune.isExo ? "text-warning" : "text-success"
                                                                                    )}>
                                                                                        {fm.value > 0 ? `+${fm.value}` : fm.value} {fm.stat}
                                                                                    </span>
                                                                                </div>
                                                                                <div className="flex items-center gap-1.5 mt-0.5">
                                                                                    {fm.itemImage && (
                                                                                        // eslint-disable-next-line @next/next/no-img-element
                                                                                        <img src={fm.itemImage} alt="" className="w-3.5 h-3.5 object-contain shrink-0" loading="lazy" />
                                                                                    )}
                                                                                    <span className="text-[10px] text-muted-foreground truncate block font-medium" title={fm.itemName}>
                                                                                        {fm.itemName}
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </>
                                                );
                                            })()}
                                        </div>

                                        {/* 3. Boutons d'Action */}
                                        <div className="flex flex-col gap-2 pt-1">
                                            <Button
                                                variant="outline"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(url);
                                                    toast.success("Lien copié !");
                                                }}
                                                aria-label="Copier le lien du build"
                                                className="w-full h-10 rounded-[4px] bg-surface/80 border-border text-label font-semibold text-foreground hover:bg-elevated"
                                            >
                                                <Copy className="w-4 h-4 text-muted-foreground" /> Copier le lien du build
                                            </Button>
                                            <a
                                                href={url}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="w-full h-10 bg-surface/80 text-foreground hover:bg-elevated rounded-[4px] text-center text-label font-semibold transition-colors flex items-center justify-center gap-2 border border-border"
                                            >
                                                <SourceLinkIcon url={url} className="w-4 h-4 object-contain" fallbackClassName="w-4 h-4 text-muted-foreground" /> Ouvrir sur Dofusbook
                                            </a>
                                        </div>

                                    </div>

                                </div>
                            ) : activeTab === "arme" ? (
                                <DofusWeaponTab
                                    weapon={effectiveData?.items?.["ar"] ?? null}
                                    stats={buildForSpells}
                                />
                            ) : activeTab === "sorts" ? (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center justify-between border-b border-border pb-4">
                                        <div>
                                            <h3 className="text-xl font-black text-foreground uppercase tracking-tight">Sorts de classe & Variantes</h3>
                                            <p className="text-caption text-muted-foreground">
                                                Dégâts réels calculés selon les statistiques élémentaires, la puissance et les dommages fixes du stuff.
                                            </p>
                                        </div>
                                    </div>
                                    <DofusSpellsTab
                                        classId={data?.classId || guessedClassId}
                                        level={data?.level || 200}
                                        build={buildForSpells}
                                    />
                                </div>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    <div className="flex items-center justify-between border-b border-border pb-4">
                                        <div>
                                            <h3 className="text-xl font-bold text-foreground uppercase tracking-tight">Inventaire d'équipement</h3>
                                            <p className="text-caption text-muted-foreground">
                                                Détail de tous les équipements — cliquez sur un objet pour voir sa fiche.
                                            </p>
                                        </div>
                                    </div>
                                    <EquipmentGrid
                                        items={effectiveData?.items}
                                        variants={variants}
                                        smithmagic={data?.smithmagic}
                                        onSelect={setSelected}
                                        // 🔒 Seul l'auteur peut changer une variante : la fiche d'un
                                        // autre membre s'ouvre en lecture seule (galerie, profil visité).
                                        onOpenVariant={canPersistVariant ? setVariantModalSlot : undefined}
                                    />
                                </div>
                            )}
                        </div>

                    </div>
                    {selected && data && (() => {
                        const fmEntries = parseDofusbookSmithmagic(data.smithmagic, data.items);
                        const fmLines = fmEntries.filter((fm) => fm.itemName === selected.item.name).map((fm) => ({ stat: fm.stat, value: fm.value }));
                        const clothName = data.cloths?.find((c) => c.clothItems?.some((ci) => ci.id === selected.item.id))?.name ?? null;
                        return (
                            <ItemDetailModal
                                selection={selected}
                                clothName={clothName}
                                fmLines={fmLines}
                                onClose={() => setSelected(null)}
                            />
                        );
                    })()}

                    {/* Modale de sélection de variante interactive (style Duffus) —
                        réservée à l'auteur du build : aucune édition sur le stuff d'un autre membre. */}
                    {canPersistVariant && (
                        <ItemVariantModal
                            slot={variantModalSlot}
                            currentVariant={variantModalSlot ? variants[variantModalSlot] : null}
                            originalItem={variantModalSlot ? data?.items?.[variantModalSlot] : null}
                            buildLevel={data?.level || 200}
                            unavailableIds={effectiveSlotIds(effectiveData?.items, variants)
                                .filter((entry) => entry.slot !== variantModalSlot)
                                .map((entry) => entry.id)}
                            conditionContext={conditionContext}
                            hasShield={!!effectiveData?.items?.br}
                            onSelect={(s, it) => {
                                variantEditedRef.current = true;
                                setVariants((prev) => ({ ...prev, [s]: it }));
                                toast.success(`Variante appliquée : ${it.name} — Caractéristiques & dégâts recalculés en direct !`);
                            }}
                            onRemoveVariant={(s) => {
                                variantEditedRef.current = true;
                                setVariants((prev) => {
                                    const next = { ...prev };
                                    delete next[s];
                                    return next;
                                });
                                toast.info("Variante retirée : objet d'origine restauré.");
                            }}
                            onClose={() => setVariantModalSlot(null)}
                        />
                    )}
                </TooltipProvider>
            </DialogContent>
    );

    if (modalOnly) {
        return (
            <Dialog open={open} onOpenChange={onOpenChange}>
                {modalContent}
            </Dialog>
        );
    }

    return (
        <Dialog>
            <DialogTrigger asChild>
                {cardContent}
            </DialogTrigger>
            {modalContent}
        </Dialog>
    );
});
