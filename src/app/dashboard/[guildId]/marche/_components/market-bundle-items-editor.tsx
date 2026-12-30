"use client";

/**
 * Marché — édition d'un **lot multiple** (décision user du 14/09/2026).
 *
 * Bloc **autonome** (aucun état global, aucune I/O) : il édite la liste d'objets
 * et **le prix de chaque objet**, en refusant l'invalide via `bundleItemsSchema`
 * — la **même** règle que le serveur (§13.4 : zéro duplication).
 *
 * Additif : `market-create-client.tsx` l'importe à l'étape 2 quand la nature
 * vaut `BUNDLE` (props `items` + `onChange` uniquement).
 *
 * Règles visibles : **2 à 5 objets** · prix **par objet** (jamais global) · prix
 * à l'unité affiché pour comparer · total recalculé en direct (le serveur reste
 * la source de vérité, il rejoue `computeBundleTotal`).
 */

import { useState, type ReactNode } from "react";
import Image from "next/image";
import { AlertCircle, Package, Plus, Trash2 } from "lucide-react";
import {
    DRACORUNE_DEFINITIONS,
    DRACORUNE_RESISTANCE_ELEMENTS,
    DRACORUNE_TYPES,
    isDracoruneType,
    type DracoruneType,
} from "@/lib/market/dracorunes";

import {
    MARKET_BUNDLE_MAX_ITEMS,
    MARKET_BUNDLE_MIN_ITEMS,
    bundleItemsSchema,
    computeBundleTotal,
    computeItemUnitPrice,
    type BundleItemInput,
    type BundleItemStatInput,
} from "@/lib/market/bundle";
import type { MarketStatDraft } from "@/lib/market/effects";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MarketItemIcon } from "@/components/market/market-item-icon";
import { KamasAmount } from "@/components/market/kamas-amount";
import { MarketJetEditor } from "./market-jet-editor";

/** Objet vide d'un nouveau lot (prix à 1 kama : à corriger par le vendeur). */
export function emptyBundleItem(): BundleItemInput {
    return { name: "", quantity: 1, unitLabel: null, priceKamas: 1, stats: [] };
}

interface MarketBundleItemsEditorProps {
    items: BundleItemInput[];
    onChange: (items: BundleItemInput[]) => void;
    /** Objet suggéré par le catalogue (facultatif) : préremplit la 1ère ligne. */
    suggested?: Partial<BundleItemInput> | null;
    /**
     * Correctif 10/10/2026 — `true` par ligne quand l'objet est un équipement
     * modifiable : seul ce cas ouvre l'éditeur de jet (une ressource comme
     * l'eau potable se vend brute, sans jet, sans miniature de stats).
     */
    jetEditable?: boolean[];
    /**
     * Recherche dans le catalogue **par ligne** (facultatif).
     *
     * Le parent fournit le sélecteur (il connaît le catalogue local) ; une
     * **instance par objet** garantit que chaque ligne cherche indépendamment —
     * l'utilisateur doit pouvoir trouver **n'importe quoi**, ligne par ligne.
     */
    renderPicker?: (
        index: number,
        onPick: (item: { ankamaId: number; name: string; iconUrl?: string | null }) => void
    ) => ReactNode;
    disabled?: boolean;
}

export function MarketBundleItemsEditor({
    items,
    onChange,
    suggested,
    jetEditable,
    renderPicker,
    disabled = false,
}: MarketBundleItemsEditorProps) {
    const [touched, setTouched] = useState(false);
    const parsed = bundleItemsSchema.safeParse(items);
    const total = computeBundleTotal(items);

    const update = (index: number, patch: Partial<BundleItemInput>) => {
        onChange(items.map((item, position) => (position === index ? { ...item, ...patch } : item)));
    };

    const updateStats = (index: number, stats: MarketStatDraft[]) => {
        const mapped: BundleItemStatInput[] = stats.map((stat) => ({
            effectId: stat.effectId,
            characteristic: stat.characteristic ?? null,
            label: stat.label,
            naturalMin: stat.naturalMin ?? null,
            naturalMax: stat.naturalMax ?? null,
            actualValue: stat.actualValue,
            origin: stat.origin,
        }));
        update(index, { stats: mapped });
    };

    const addItem = () => {
        if (items.length >= MARKET_BUNDLE_MAX_ITEMS) return;
        const base = emptyBundleItem();
        onChange([
            ...items,
            items.length === 0 && suggested ? { ...base, ...suggested } : base,
        ]);
    };

    const removeItem = (index: number) => {
        if (items.length <= MARKET_BUNDLE_MIN_ITEMS) return;
        onChange(items.filter((_, position) => position !== index));
    };

    return (
        <div className="space-y-3 rounded-lg border border-border bg-surface/50 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <Package className="h-4 w-4 shrink-0 text-gold" aria-hidden="true" />
                    <span className="text-sm font-bold text-foreground">Objets du lot</span>
                    <span className="text-xs text-muted-foreground">
                        {items.length}/{MARKET_BUNDLE_MAX_ITEMS} · {MARKET_BUNDLE_MIN_ITEMS} minimum
                    </span>
                </div>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={addItem}
                    disabled={disabled || items.length >= MARKET_BUNDLE_MAX_ITEMS}
                    className="gap-1.5 border-gold/40 bg-gold/10 text-gold hover:bg-gold/20"
                >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Ajouter un objet
                </Button>
            </div>

            {items.length === 0 ? (
                <div className="flex items-center gap-3 rounded-lg border border-dashed border-border bg-background/40 px-3 py-4 text-xs text-muted-foreground">
                    <Package className="h-5 w-5 shrink-0" aria-hidden="true" />
                    Ajoute au moins {MARKET_BUNDLE_MIN_ITEMS} objets au lot pour continuer.
                </div>
            ) : (
                <ul className="space-y-2">
                    {items.map((item, index) => {
                        const unit = computeItemUnitPrice(item.priceKamas, item.quantity);
                        const hasName = item.name.trim().length > 0;
                        return (
                            <li key={index} className="space-y-3 rounded-lg border border-border bg-background/40 p-3">
                                <div className="flex items-center gap-2.5">
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-xs font-bold text-muted-foreground">
                                        {index + 1}
                                    </span>
                                    {hasName ? (
                                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                            <MarketItemIcon
                                                src={item.iconUrl ?? null}
                                                ankamaId={item.dofusDbItemId ?? null}
                                                alt={item.name}
                                                size={36}
                                                className="h-9 w-9 shrink-0 rounded-md border border-border bg-background/60 p-0.5"
                                                fallback={<Package className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
                                            />
                                            <span className="min-w-0 flex-1 truncate text-sm font-bold text-foreground">
                                                {item.name}
                                            </span>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                onClick={() =>
                                                    update(index, {
                                                        name: "",
                                                        dofusDbItemId: null,
                                                        iconUrl: null,
                                                        stats: [],
                                                        dracoruneType: null,
                                                        dracoruneTo: null,
                                                    })
                                                }
                                                disabled={disabled}
                                                className="h-8 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                                            >
                                                Changer
                                            </Button>
                                        </div>
                                    ) : (
                                        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-muted-foreground">
                                            Choisir un objet dans le catalogue
                                        </span>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => removeItem(index)}
                                        disabled={disabled || items.length <= MARKET_BUNDLE_MIN_ITEMS}
                                        title={
                                            items.length <= MARKET_BUNDLE_MIN_ITEMS
                                                ? `Un lot contient au moins ${MARKET_BUNDLE_MIN_ITEMS} objets`
                                                : "Retirer cet objet"
                                        }
                                        aria-label={`Retirer l'objet ${index + 1}`}
                                        className="shrink-0 rounded-lg border border-border p-2 text-muted-foreground transition-colors hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                                    >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                </div>

                                {!hasName && (
                                    <div className="rounded-lg border border-border bg-surface/40 p-2.5">
                                        {renderPicker?.(index, (picked) =>
                                            update(index, {
                                                dofusDbItemId: picked.ankamaId,
                                                name: picked.name,
                                                iconUrl: picked.iconUrl ?? null,
                                            })
                                        )}
                                    </div>
                                )}

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                                        Quantité
                                        <Input
                                            type="number"
                                            min={1}
                                            value={item.quantity}
                                            onChange={(event) =>
                                                update(index, { quantity: Number(event.target.value) || 1 })
                                            }
                                            disabled={disabled}
                                            className="h-9 bg-background"
                                        />
                                    </label>
                                    <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                                        Prix de cet objet (kamas)
                                        <div className="relative">
                                            <Input
                                                type="number"
                                                min={1}
                                                value={item.priceKamas}
                                                onChange={(event) =>
                                                    update(index, { priceKamas: Number(event.target.value) || 0 })
                                                }
                                                onBlur={() => setTouched(true)}
                                                disabled={disabled}
                                                className="h-9 bg-background pr-8"
                                            />
                                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gold">
                                                K
                                            </span>
                                        </div>
                                    </label>
                                </div>

                                {unit !== null && item.quantity > 1 && (
                                    <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                        Soit <KamasAmount value={unit} /> l&apos;unité.
                                    </p>
                                )}

                                {jetEditable?.[index] === true && item.dofusDbItemId != null && (
                                    <div className="rounded-lg border border-border bg-surface/40 p-2.5">
                                        <p className="text-xs font-bold text-foreground">
                                            Jet de {item.name || `l'objet n°${index + 1}`}
                                        </p>
                                        <p className="mb-2 text-[11px] text-muted-foreground">
                                            Ajuste la valeur réelle de chaque ligne. La miniature Discord
                                            de cet objet affichera ces stats.
                                        </p>
                                        <MarketJetEditor
                                            stats={(item.stats ?? []).map((stat) => ({
                                                effectId: stat.effectId,
                                                characteristic: stat.characteristic ?? null,
                                                label: stat.label,
                                                naturalMin: stat.naturalMin ?? null,
                                                naturalMax: stat.naturalMax ?? null,
                                                actualValue: stat.actualValue,
                                                origin: stat.origin ?? "NATIVE",
                                            }))}
                                            onChange={(stats) => updateStats(index, stats)}
                                        />
                                    </div>
                                )}

                                {jetEditable?.[index] === true && item.dofusDbItemId != null && (
                                    <div className="space-y-2 rounded-lg border border-border bg-surface/40 p-2.5">
                                        <p className="text-xs font-bold text-foreground">
                                            Dracorune 3.8 de {item.name || `l'objet n°${index + 1}`}
                                        </p>
                                        <p className="text-[11px] text-muted-foreground">
                                            Une seule Dracorune par objet, appliquée en dernier. Panoplies
                                            Volkorne, Boréale et Nocturlabe exclues.
                                        </p>
                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                            {DRACORUNE_TYPES.map((type) => {
                                                const def = DRACORUNE_DEFINITIONS[type];
                                                const selected = item.dracoruneType === type;
                                                return (
                                                    <button
                                                        key={type}
                                                        type="button"
                                                        aria-pressed={selected}
                                                        disabled={disabled}
                                                        onClick={() =>
                                                            update(index, {
                                                                dracoruneType: selected ? null : type,
                                                                dracoruneTo:
                                                                    selected || type !== "IVOIRE"
                                                                        ? null
                                                                        : item.dracoruneTo ?? "Feu",
                                                            })
                                                        }
                                                        className={
                                                            selected
                                                                ? "flex items-center gap-2 rounded-lg border border-gold/50 bg-gold/10 px-2 py-1.5 text-left"
                                                                : "flex items-center gap-2 rounded-lg border border-border bg-background/60 px-2 py-1.5 text-left hover:border-border-strong"
                                                        }
                                                    >
                                                        <Image
                                                            src={def.iconUrl}
                                                            alt=""
                                                            width={22}
                                                            height={22}
                                                            className="h-5 w-5 shrink-0 object-contain"
                                                        />
                                                        <span className="min-w-0 truncate text-[11px] font-bold text-foreground">
                                                            {def.shortLabel}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {item.dracoruneType === "IVOIRE" && (
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <span className="text-[11px] font-semibold text-muted-foreground">
                                                    Résistance cible :
                                                </span>
                                                {DRACORUNE_RESISTANCE_ELEMENTS.map((element) => (
                                                    <button
                                                        key={element}
                                                        type="button"
                                                        disabled={disabled}
                                                        onClick={() => update(index, { dracoruneTo: element })}
                                                        className={
                                                            item.dracoruneTo === element
                                                                ? "rounded-md border border-gold/50 bg-gold/10 px-2 py-1 text-[11px] font-bold text-gold"
                                                                : "rounded-md border border-border px-2 py-1 text-[11px] font-bold text-muted-foreground hover:border-border-strong"
                                                        }
                                                    >
                                                        {element}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        {isDracoruneType(item.dracoruneType) && (
                                            <p className="text-[11px] text-muted-foreground">
                                                {DRACORUNE_DEFINITIONS[item.dracoruneType as DracoruneType].description}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}

            {touched && !parsed.success && (
                <p className="flex items-start gap-1.5 text-xs text-danger">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {parsed.error.issues[0]?.message ?? "Lot invalide."}
                </p>
            )}

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Total du lot (recalculé côté serveur)</span>
                <span className="font-bold text-foreground">
                    <KamasAmount value={total} />
                </span>
            </div>
        </div>
    );
}
