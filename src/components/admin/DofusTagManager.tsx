"use client";

import { useState, useTransition, useEffect, useMemo } from "react";
import { getDofusItemsForTagging, updateDofusTags } from "@/server/actions/dofus-quest-admin-actions";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Loader2, Star, Sparkles, Tag, Crown } from "lucide-react";

type DofusTag = {
    id: string;
    name: string;
    nameShort: string;
    slug: string;
    imageUrl: string | null;
    localImageUrl: string | null;
    color: string | null;
    isPrimordial: boolean;
    isMeta: boolean;
    isSylvestreReq: boolean;
    displayOrder: number;
    rarity: string;
    filterCategory: string;
};

const TAG_CONFIG = [
    { key: "isPrimordial", label: "Primordial", icon: Crown, desc: "Dofus de niveau haut, difficile à obtenir" },
    { key: "isSylvestreReq", label: "Prérequis Sylvestre", icon: Star, desc: "Requis pour obtenir le Dofus Sylvestre" },
    { key: "isMeta", label: "Méta / Objectif final", icon: Sparkles, desc: "Dofus final comme le Sylvestre (1 max)" },
] as const;

/**
 * Réglages **éditoriaux** des Dofus (L6 God).
 *
 * Le contenu des quêtes vient du client (DofusDex ISO) ; ces tags ne sont pas ISO
 * mais pilotent l'affichage (Primordial, Prérequis Sylvestre, Méta, ordre, filtre).
 * Aucune création/suppression de Dofus ni import d'image ici : les Dofus manquants
 * sont créés par le sync DofusDex depuis `dofus-items.json`, et les icônes vivent
 * dans `public/module-dofus/` (aucun upload).
 */
export function DofusTagManager() {
    const [items, setItems] = useState<DofusTag[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState<string | null>(null);
    const [, startTransition] = useTransition();

    const loadData = () => {
        setLoading(true);
        getDofusItemsForTagging().then((res) => {
            if (res.success && res.data) setItems(res.data);
            setLoading(false);
        });
    };

    useEffect(() => {
        loadData();
    }, []);

    const updateItemLocally = (id: string, updates: Partial<DofusTag>) => {
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...updates } : i)));
    };

    const handleTagToggle = async (item: DofusTag, tagKey: keyof Pick<DofusTag, "isPrimordial" | "isMeta" | "isSylvestreReq">) => {
        const newVal = !item[tagKey];
        if (tagKey === "isMeta" && newVal) {
            const existing = items.find((i) => i.isMeta && i.id !== item.id);
            if (existing) {
                toast.warning(`Le tag "Méta" est déjà attribué à : ${existing.name}. Retirez-le d'abord.`);
                return;
            }
        }
        updateItemLocally(item.id, { [tagKey]: newVal });
        setSaving(item.id);
        startTransition(async () => {
            const res = await updateDofusTags(item.id, { [tagKey]: newVal });
            setSaving(null);
            if (!res.success) {
                toast.error(res.error || "Erreur");
                updateItemLocally(item.id, { [tagKey]: !newVal });
            } else {
                toast.success(`Tag mis à jour pour "${item.nameShort}"`);
            }
        });
    };

    const handleFieldUpdate = async (item: DofusTag, field: "rarity" | "filterCategory", value: string) => {
        const next = value.trim();
        if (item[field] === next) return;
        updateItemLocally(item.id, { [field]: next });
        setSaving(item.id);
        startTransition(async () => {
            const res = await updateDofusTags(item.id, { [field]: next });
            setSaving(null);
            if (!res.success) {
                toast.error(res.error || "Erreur");
                updateItemLocally(item.id, { [field]: item[field] });
            }
        });
    };

    const handleOrderChange = async (item: DofusTag, direction: "up" | "down") => {
        const idx = items.findIndex((i) => i.id === item.id);
        const swapIdx = direction === "up" ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= items.length) return;
        const swapItem = items[swapIdx];
        const newItems = [...items];
        const newOrder1 = swapItem.displayOrder;
        const newOrder2 = item.displayOrder;
        [newItems[idx], newItems[swapIdx]] = [newItems[swapIdx], newItems[idx]];
        newItems[idx] = { ...newItems[idx], displayOrder: newOrder2 };
        newItems[swapIdx] = { ...newItems[swapIdx], displayOrder: newOrder1 };
        setItems(newItems);
        setSaving(item.id);
        await Promise.all([
            updateDofusTags(item.id, { displayOrder: newOrder1 }),
            updateDofusTags(swapItem.id, { displayOrder: newOrder2 }),
        ]);
        setSaving(null);
        toast.success("Ordre mis à jour");
    };

    const uniqueRarities = useMemo(() => Array.from(new Set(items.map((i) => i.rarity).filter(Boolean))), [items]);
    const uniqueCategories = useMemo(() => Array.from(new Set(items.map((i) => i.filterCategory).filter(Boolean))), [items]);

    if (loading && items.length === 0) {
        return (
            <div className="flex items-center justify-center py-20 gap-3 text-muted-foreground">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-sm font-bold uppercase tracking-widest">Chargement…</span>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface/40 p-4 text-sm text-muted-foreground leading-relaxed">
                <p className="flex items-center gap-2 font-semibold text-foreground mb-1">
                    <Tag className="w-4 h-4 text-info" /> Réglages éditoriaux (non ISO client)
                </p>
                <p>
                    Le contenu des quêtes vient du client (<strong>DofusDex ISO</strong>). Ces tags pilotent seulement l&apos;affichage
                    et les filtres : Primordial, Prérequis Sylvestre, Méta, rareté, catégorie et ordre. Les Dofus manquants sont
                    créés par le sync DofusDex depuis <code>dofus-items.json</code> ; l&apos;icône se dépose dans{" "}
                    <code>public/module-dofus/</code> (aucun import d&apos;image ici).
                </p>
            </div>

            <div className="flex flex-wrap gap-3">
                <div className="flex items-center gap-2">
                    <span className="text-caption font-bold uppercase text-muted-foreground tracking-widest">Raretés :</span>
                    {uniqueRarities.map((r) => (
                        <span key={r} className="px-2 py-0.5 bg-elevated border border-border rounded text-caption font-bold text-muted-foreground uppercase">
                            {r}
                        </span>
                    ))}
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-caption font-bold uppercase text-muted-foreground tracking-widest">Catégories :</span>
                    {uniqueCategories.map((c) => (
                        <span key={c} className="px-2 py-0.5 bg-info/10 border border-info/20 rounded text-caption font-bold text-info uppercase">
                            {c}
                        </span>
                    ))}
                </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border">
                <div className="overflow-x-auto">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-border bg-surface">
                                <th className="text-left px-4 py-3 text-caption font-bold uppercase tracking-widest text-muted-foreground">Dofus</th>
                                <th className="text-center px-3 py-3 text-caption font-bold uppercase tracking-widest text-muted-foreground">Rareté</th>
                                {TAG_CONFIG.map((tag) => (
                                    <th key={tag.key} className="text-center px-3 py-3 text-caption font-bold uppercase tracking-widest text-muted-foreground whitespace-nowrap">
                                        {tag.label}
                                    </th>
                                ))}
                                <th className="text-center px-3 py-3 text-caption font-bold uppercase tracking-widest text-muted-foreground whitespace-nowrap">Catégorie</th>
                                <th className="text-center px-3 py-3 text-caption font-bold uppercase tracking-widest text-muted-foreground">Ordre</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {items.map((item, idx) => {
                                const isSaving = saving === item.id;
                                const img = resolveDofusImageUrl(item.slug, item.localImageUrl || item.imageUrl, item.nameShort);
                                return (
                                    <tr key={item.id} className="hover:bg-surface/60 transition-colors">
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-3">
                                                <div className="w-9 h-9 rounded-lg flex-shrink-0 flex items-center justify-center border border-border bg-background">
                                                    {img ? (
                                                        // eslint-disable-next-line @next/next/no-img-element
                                                        <img src={img.replace(/^\/public/, "")} alt={item.nameShort} className="w-7 h-7 object-contain" />
                                                    ) : (
                                                        <div className="w-5 h-5 rounded-full" style={{ background: item.color || "var(--accent)" }} />
                                                    )}
                                                </div>
                                                <div>
                                                    <p className="text-sm font-semibold text-foreground">{item.nameShort}</p>
                                                    <p className="text-caption text-muted-foreground">{item.slug}</p>
                                                </div>
                                                {isSaving && <Loader2 className="w-3.5 h-3.5 text-muted-foreground animate-spin ml-1" />}
                                            </div>
                                        </td>
                                        <td className="px-3 py-3">
                                            <input
                                                type="text"
                                                defaultValue={item.rarity}
                                                list="dofus-rarities"
                                                onBlur={(e) => handleFieldUpdate(item, "rarity", e.target.value)}
                                                aria-label={`Rareté de ${item.name}`}
                                                className="w-full max-w-[120px] mx-auto block bg-muted/40 border border-border rounded-lg px-2 py-1 text-caption font-semibold text-foreground text-center focus:outline-none focus:border-border-strong"
                                            />
                                        </td>
                                        {TAG_CONFIG.map((tag) => {
                                            const Icon = tag.icon;
                                            const isActive = !!item[tag.key as keyof DofusTag];
                                            return (
                                                <td key={tag.key} className="text-center px-3 py-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleTagToggle(item, tag.key as any)}
                                                        disabled={isSaving}
                                                        title={tag.desc}
                                                        aria-pressed={isActive}
                                                        aria-label={`${tag.label} pour ${item.name}`}
                                                        className={`w-9 h-9 rounded-lg mx-auto flex items-center justify-center border transition-colors disabled:opacity-40 cursor-pointer ${
                                                            isActive
                                                                ? "bg-info/15 border-info text-info"
                                                                : "bg-surface border-border text-muted-foreground hover:text-foreground"
                                                        }`}
                                                    >
                                                        <Icon className="w-4 h-4" />
                                                    </button>
                                                </td>
                                            );
                                        })}
                                        <td className="px-3 py-3">
                                            <input
                                                type="text"
                                                defaultValue={item.filterCategory}
                                                list="dofus-categories"
                                                onBlur={(e) => handleFieldUpdate(item, "filterCategory", e.target.value)}
                                                aria-label={`Catégorie de ${item.name}`}
                                                className="w-full max-w-[110px] mx-auto block bg-muted/40 border border-border rounded-lg px-2 py-1 text-caption font-semibold text-muted-foreground text-center focus:outline-none focus:border-border-strong"
                                            />
                                        </td>
                                        <td className="text-center px-3 py-3">
                                            <div className="flex items-center justify-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleOrderChange(item, "up")}
                                                    disabled={idx === 0 || isSaving}
                                                    aria-label={`Monter ${item.name}`}
                                                    className="w-8 h-8 rounded-lg flex items-center justify-center bg-surface border border-border text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 cursor-pointer"
                                                >
                                                    <ArrowUp className="w-3.5 h-3.5" />
                                                </button>
                                                <span className="text-xs font-semibold text-muted-foreground w-6 text-center tabular-nums">{item.displayOrder}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => handleOrderChange(item, "down")}
                                                    disabled={idx === items.length - 1 || isSaving}
                                                    aria-label={`Descendre ${item.name}`}
                                                    className="w-8 h-8 rounded-lg flex items-center justify-center bg-surface border border-border text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 cursor-pointer"
                                                >
                                                    <ArrowDown className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>
            <datalist id="dofus-rarities">
                {uniqueRarities.map((r) => <option key={r} value={r} />)}
            </datalist>
            <datalist id="dofus-categories">
                {uniqueCategories.map((c) => <option key={c} value={c} />)}
            </datalist>
        </div>
    );
}
