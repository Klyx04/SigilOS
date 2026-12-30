"use client";

import { useEffect, useState, useMemo, type ReactNode } from "react";
import { Loader2, Info, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { getClassSpells, type ClassSpellDamage } from "@/server/actions/dofus-spells-actions";
import {
    computeSpellDamage,
    castsPerTarget,
    castsPerTurn,
    spellZoneFromDamages,
    organizeSpellDamageGroups,
    cleanDofusText,
    isRenderableDofusEffectLine,
    type BuildStatsForSpells,
    type SpellElementKey,
    type SpellZoneSummary,
} from "@/lib/dofus-spells";
import { COMMON_SPELLS } from "@/lib/common-spells";
import { getClassName } from "@/lib/dofusbook-utils";
import { getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { resolveDofusAssetImageUrl, resolveSpellIconUrl } from "@/lib/dofus-image-url";
import { dofusStatAssetUrl, resolveDofusStatTheme } from "@/lib/dofus-stats-theme";
import { STAT_ICON_URLS, statIconForLabel } from "@/lib/dofus-stat-icons";

const frNumber = new Intl.NumberFormat("fr-FR");

const SPELL_FALLBACK_ICON = "/assets/dofus/modules/spells.png";

const STAT_ICON = {
    pa: STAT_ICON_URLS.pa,
    po: STAT_ICON_URLS.po,
    critique: STAT_ICON_URLS.critique,
    sablier: STAT_ICON_URLS.sablier,
    cible: "/assets/dofus/icons/target.png",
    puissance: STAT_ICON_URLS.puissance,
    dmgSort: STAT_ICON_URLS.dmgSort,
    dmgMelee: STAT_ICON_URLS.dmgMelee,
    dmgDistance: STAT_ICON_URLS.dmgDistance,
    dmgCritique: STAT_ICON_URLS.dmgCritique,
} as const;

const ELEMENT_ORDER: SpellElementKey[] = ["terre", "feu", "eau", "air", "neutre"];

/** Icône, libellé et tonalité officiels de chaque élément (assets `public/assets/dofus/stats/`). */
const ELEMENT_META: Record<SpellElementKey, { label: string; icon: string; text: string }> = {
    terre: {
        label: "Terre",
        text: "text-warning",
        icon: dofusStatAssetUrl(resolveDofusStatTheme(null, null, null, "Dommages Terre")?.asset ?? "terre.png"),
    },
    feu: {
        label: "Feu",
        text: "text-danger",
        icon: dofusStatAssetUrl(resolveDofusStatTheme(null, null, null, "Dommages Feu")?.asset ?? "feu.png"),
    },
    eau: {
        label: "Eau",
        text: "text-info",
        icon: dofusStatAssetUrl(resolveDofusStatTheme(null, null, null, "Dommages Eau")?.asset ?? "eau.png"),
    },
    air: {
        label: "Air",
        text: "text-success",
        icon: dofusStatAssetUrl(resolveDofusStatTheme(null, null, null, "Dommages Air")?.asset ?? "air.png"),
    },
    neutre: {
        label: "Neutre",
        text: "text-foreground",
        icon: dofusStatAssetUrl(resolveDofusStatTheme(null, null, null, "Dommages Neutre")?.asset ?? "neutre.png"),
    },
};

type SpellEffectDetail = NonNullable<ClassSpellDamage["effectDetails"]>[number];

interface SpellsTabProps {
    classId: number;
    level: number;
    build: BuildStatsForSpells;
}

type VariantFilter = "all" | "base" | "variant" | "common";
type ElementFilter = "all" | SpellElementKey | "utility";

function rangeText(min: number, max: number): string {
    return min === max
        ? frNumber.format(min)
        : `${frNumber.format(min)}–${frNumber.format(max)}`;
}

function formatSpellRange(minRange: number, maxRange: number): string {
    if (maxRange <= 0) return "0";
    if (maxRange <= 1) return "1 (mêlée)";
    if (minRange !== maxRange) return `${minRange}–${maxRange}`;
    return String(maxRange);
}

function normalizeElementKey(raw: string | null | undefined): SpellElementKey | null {
    const key = String(raw ?? "").toLowerCase().trim();
    if ((ELEMENT_ORDER as string[]).includes(key)) return key as SpellElementKey;
    if (key === "earth") return "terre";
    if (key === "fire") return "feu";
    if (key === "water") return "eau";
    if (key === "neutral") return "neutre";
    return null;
}

function elementKeyFromText(label: string): SpellElementKey | null {
    const patterns: Array<[SpellElementKey, RegExp]> = [
        ["terre", /\bterre\b/i],
        ["feu", /\bfeu\b/i],
        ["eau", /\beau\b/i],
        ["air", /\bair\b/i],
        ["neutre", /\bneutre\b/i],
    ];
    return patterns.find(([, pattern]) => pattern.test(label))?.[0] ?? null;
}

function effectTone(effect: SpellEffectDetail): string | null {
    const damageElement = normalizeElementKey(effect.damage?.element);
    if (damageElement) return ELEMENT_META[damageElement].text;
    const label = cleanDofusText(effect.label);
    const labelElement = elementKeyFromText(label);
    if (labelElement) return ELEMENT_META[labelElement].text;
    if (/\b(?:soin|vol de vie|vie)\b/i.test(label)) return "text-success";
    if ((effect.pushDistance ?? 0) > 0 || /\b(?:repouss|attir)/i.test(label)) return "text-info";
    return null;
}

function effectIconUrl(effect: SpellEffectDetail): string | null {
    const theme = resolveDofusStatTheme(null, null, null, effect.label);
    if (theme) return dofusStatAssetUrl(theme.asset);
    const byLabel = statIconForLabel(effect.label);
    if (byLabel) return byLabel;
    const damageElement = normalizeElementKey(effect.damage?.element);
    if (damageElement) return ELEMENT_META[damageElement].icon;
    if ((effect.pushDistance ?? 0) > 0) {
        return dofusStatAssetUrl(resolveDofusStatTheme(23)?.asset ?? "pm.png");
    }
    return null;
}

function renderEffectLabel(label: string, tone: string | null): ReactNode {
    const valueTone = tone ?? "text-foreground";
    const parts = label.split(/(\d+(?:\s*(?:à|–|-)\s*\d+)?\s*%?)/g);
    return parts.map((part, index) => {
        if (!part) return null;
        return /^\d/.test(part) ? (
            <span key={index} className={cn("font-semibold tabular-nums", valueTone)}>
                {part}
            </span>
        ) : (
            <span key={index}>{part}</span>
        );
    });
}

function zoneConditionLabel(
    zone: { shape: string; size: number } | null,
    summary: SpellZoneSummary | null,
): string | null {
    const shape = summary?.shape ?? zone?.shape;
    const size = summary ? summary.size : (zone?.size ?? 0);
    if (!shape) return null;
    if (shape === "Point" || shape === "+") return "Monocible";
    if (shape === "Inconnue") return "Zone spéciale";
    return `${shape}${size > 0 ? ` ${size}` : ""}`;
}

function SpellStat({
    icon,
    value,
    label,
    title,
    tone = "text-foreground",
}: {
    icon: string;
    value: string;
    label: string;
    title: string;
    tone?: string;
}) {
    return (
        <span className="inline-flex items-center gap-1 text-caption whitespace-nowrap" title={title}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src={icon}
                alt=""
                aria-hidden="true"
                className="w-3.5 h-3.5 object-contain shrink-0"
                loading="lazy"
            />
            <span className={cn("font-semibold tabular-nums", tone)}>{value}</span>
            <span className="text-muted-foreground">{label}</span>
        </span>
    );
}

export function DofusSpellsTab({ classId, level, build }: SpellsTabProps) {
    const [spells, setSpells] = useState<ClassSpellDamage[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);

    // Sélection du grade par sort : { [spellId]: gradeNumber }
    const [gradeSel, setGradeSel] = useState<Record<number, number>>({});
    // Sélection du palier/tier pour les sorts multi-paliers (ex: Tromperie) : { [spellId]: tierKey }
    const [tierSel, setTierSel] = useState<Record<number, string>>({});

    // Filtres & recherche
    const [searchQuery, setSearchQuery] = useState("");
    const [variantFilter, setVariantFilter] = useState<VariantFilter>("all");
    const [elementFilter, setElementFilter] = useState<ElementFilter>("all");

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        setSpells(null);

        if (!classId || !getDofusClassByDofusbookId(classId)) {
            setLoading(false);
            setError("Classe inconnue — impossible de lister les sorts. Sélectionnez une classe pour ce build.");
            return;
        }

        getClassSpells(classId, level || 200)
            .then((res) => {
                if (cancelled) return;
                if (!res.success || !res.data || res.data.spells.length === 0) {
                    setError(res.error || "Aucun sort détecté pour cette classe.");
                } else {
                    // Combine class spells + common spells (snapshot client via ClassSpellbook #0, repli statique)
                    const commonSpells = res.data.commonSpells?.length ? res.data.commonSpells : COMMON_SPELLS;
                    const allSpells = [...res.data.spells, ...commonSpells];
                    setSpells(allSpells);
                }
            })
            .catch(() => !cancelled && setError("Impossible de charger les sorts."))
            .finally(() => !cancelled && setLoading(false));

        return () => { cancelled = true; };
    }, [classId, level]);

    // Calcul des dégâts et stats par sort selon le grade sélectionné
    const computedSpells = useMemo(() => {
        if (!spells) return [];

        return spells.map((sp) => {
            const gradesList = sp.grades && sp.grades.length > 0 ? [...sp.grades].sort((a, b) => a.grade - b.grade) : null;
            const chosenGrade = gradeSel[sp.id] ?? sp.grade;
            const active = gradesList?.find((g) => g.grade === chosenGrade) ?? null;

            const dmgLines = (active ? active.damages : sp.damages) || [];
            const critLines = active ? active.critDamages : sp.critDamages;
            const gEffectDetails = (active?.effectDetails ?? sp.effectDetails) ?? [];
            const gLabel = active ? active.grade : sp.grade;
            const gMinPlayerLevel = active?.minPlayerLevel ?? sp.minPlayerLevel ?? 1;
            const maxRange = active ? active.maxRange : sp.maxRange;
            const minRange = active ? active.minRange : sp.minRange;
            const apCost = active ? active.apCost : sp.apCost;
            const critChance = active ? active.criticalChance : sp.criticalChance;
            const gMaxPerTurn = active ? active.maxCastPerTurn : sp.maxCastPerTurn;
            const gMaxPerTarget = active ? active.maxCastPerTarget : sp.maxCastPerTarget;
            const gInterval = active ? active.minCastInterval : sp.minCastInterval;
            const gZone = active ? active.zone : sp.zone;
            const gLos = active ? active.castTestLos !== false : sp.castTestLos !== false;
            const gLine = active ? !!active.castInLine : !!sp.castInLine;
            const gDiag = active ? !!active.castInDiagonal : !!sp.castInDiagonal;
            const gZoneSummary = spellZoneFromDamages(dmgLines);

            const kind: "sorts" | "melee" | "distance" = maxRange <= 1 ? "melee" : "distance";

            const parts = (dmgLines.length > 0 ? dmgLines : []).map((dmg, idx) => {
                const crit = critLines?.[idx];
                return computeSpellDamage(
                    { ...dmg, grade: gLabel },
                    build,
                    kind,
                    sp.critMult || 1.5,
                    crit ? { min: crit.min, max: crit.max } : undefined
                );
            });

            // Organisation en groupes logiques (paliers / jets exclusifs)
            const damageGroups = organizeSpellDamageGroups(dmgLines, parts);
            const activeTierKey = tierSel[sp.id] ?? damageGroups[0]?.tierKey ?? "all";
            const activeGroup = damageGroups.find((g) => g.tierKey === activeTierKey) ?? damageGroups[0];

            let result: {
                baseMin: number;
                baseMax: number;
                theoMin: number;
                theoMax: number;
                critMin: number;
                critMax: number;
                elementStat: number;
                critMult: number;
                grade: number;
                isExclusive?: boolean;
            } | null = null;

            if (parts.length > 0 && activeGroup) {
                const activeParts = activeGroup.items.map((it) => it.res);
                if (activeGroup.isExclusive) {
                    // Jets alternatifs (ex. Tromperie, un seul élément tiré) : la fourchette min-max globale
                    const mins = activeParts.map((p) => p.theoMin);
                    const maxs = activeParts.map((p) => p.theoMax);
                    const cMins = activeParts.map((p) => p.critMin);
                    const cMaxs = activeParts.map((p) => p.critMax);
                    result = {
                        baseMin: Math.min(...activeParts.map((p) => p.baseMin)),
                        baseMax: Math.max(...activeParts.map((p) => p.baseMax)),
                        theoMin: Math.min(...mins),
                        theoMax: Math.max(...maxs),
                        critMin: Math.min(...cMins),
                        critMax: Math.max(...cMaxs),
                        elementStat: activeParts[0]?.elementStat ?? 0,
                        critMult: activeParts[0]?.critMult ?? 1.5,
                        grade: gLabel,
                        isExclusive: true,
                    };
                } else {
                    // Cumulatif (ex. sort bi-élément ou mono)
                    result = {
                        baseMin: activeParts.reduce((a, p) => a + p.baseMin, 0),
                        baseMax: activeParts.reduce((a, p) => a + p.baseMax, 0),
                        theoMin: activeParts.reduce((a, p) => a + p.theoMin, 0),
                        theoMax: activeParts.reduce((a, p) => a + p.theoMax, 0),
                        critMin: activeParts.reduce((a, p) => a + p.critMin, 0),
                        critMax: activeParts.reduce((a, p) => a + p.critMax, 0),
                        elementStat: activeParts[0]?.elementStat ?? 0,
                        critMult: activeParts[0]?.critMult ?? 1.5,
                        grade: gLabel,
                        isExclusive: false,
                    };
                }
            }

            const primaryElement: SpellElementKey = (dmgLines[0]?.element) ?? "neutre";
            const isUtility = !result;
            const isCommon = sp.id >= 99000;

            const nPerTarget = castsPerTarget(gMaxPerTarget ?? 0, gMaxPerTurn ?? 0);
            const nPerTurn = castsPerTurn(gMaxPerTurn ?? 0);

            return {
                ...sp,
                gradesList,
                activeGrade: active,
                dmgLines,
                critLines,
                effectDetails: gEffectDetails,
                gAp: apCost,
                gMin: minRange,
                gMax: maxRange,
                gCrit: critChance,
                gMaxPerTurn,
                gMaxPerTarget,
                gInterval,
                gZone,
                gLos,
                gLine,
                gDiag,
                gZoneSummary,
                gLabel,
                gMinPlayerLevel,
                elements: parts,
                damageGroups,
                activeGroup,
                activeTierKey,
                result,
                nPerTarget,
                nPerTurn,
                primaryElement,
                isUtility,
                isCommon,
                kind,
            };
        });
    }, [spells, gradeSel, tierSel, build]);

    // Filtrage des sorts
    const filteredSpells = useMemo(() => {
        return computedSpells.filter((sp) => {
            // Filtre variante / commun
            if (variantFilter === "base" && (sp.isVariant || sp.isCommon)) return false;
            if (variantFilter === "variant" && (!sp.isVariant || sp.isCommon)) return false;
            if (variantFilter === "common" && !sp.isCommon) return false;

            // Filtre élément
            if (elementFilter === "utility" && !sp.isUtility) return false;
            if (elementFilter !== "all" && elementFilter !== "utility") {
                if (sp.isUtility) return false;
                const hasElement = sp.dmgLines.some((d) => d.element === elementFilter);
                if (!hasElement) return false;
            }

            // Recherche textuelle
            if (searchQuery.trim()) {
                const q = searchQuery.toLowerCase().trim();
                const matchName = sp.name.toLowerCase().includes(q);
                const matchVariant = sp.variantSpellName?.toLowerCase().includes(q);
                if (!matchName && !matchVariant) return false;
            }

            return true;
        });
    }, [computedSpells, variantFilter, elementFilter, searchQuery]);

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-20">
                <Loader2 className="w-8 h-8 animate-spin text-success" aria-hidden="true" />
                <p className="text-body-sm font-medium text-muted-foreground">
                    Chargement des sorts de {getClassName(classId)}…
                </p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 py-16 text-center px-6">
                <div className="w-12 h-12 rounded-[4px] bg-surface border border-border flex items-center justify-center">
                    <Info className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
                </div>
                <p className="text-sm text-muted-foreground max-w-md">{error}</p>
            </div>
        );
    }

    const [pctSorts, pctMelee, pctDist] = [
        build.damages.sorts || 0,
        build.damages.melee || 0,
        build.damages.distance || 0,
    ];

    const baseCount = computedSpells.filter((s) => !s.isVariant && !s.isCommon).length;
    const variantCount = computedSpells.filter((s) => s.isVariant && !s.isCommon).length;
    const commonCount = computedSpells.filter((s) => s.isCommon).length;

    const buildStats = [
        { label: "Puissance", value: frNumber.format(build.elements.pu || 0), icon: STAT_ICON.puissance, tone: "text-foreground" },
        { label: "% Do Sorts", value: `${pctSorts}%`, icon: STAT_ICON.dmgSort, tone: "text-foreground" },
        { label: "% Do Mêlée", value: `${pctMelee}%`, icon: STAT_ICON.dmgMelee, tone: "text-foreground" },
        { label: "% Do Dist.", value: `${pctDist}%`, icon: STAT_ICON.dmgDistance, tone: "text-foreground" },
    ];

    return (
        <div className="flex flex-col gap-5">
            {/* 1. Bandeau Stats du Build */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-surface border border-border rounded-[4px]">
                <div className="flex flex-wrap items-center gap-2 text-caption">
                    {buildStats.map((stat) => (
                        <span
                            key={stat.label}
                            className="inline-flex items-center gap-1.5 px-2 py-1 bg-background/40 border border-border rounded-[4px] font-medium text-muted-foreground"
                        >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={stat.icon}
                                alt=""
                                aria-hidden="true"
                                className="w-3.5 h-3.5 object-contain shrink-0"
                                loading="lazy"
                            />
                            {stat.label}
                            <span className={cn("font-bold tabular-nums", stat.tone)}>{stat.value}</span>
                        </span>
                    ))}
                    {(build.damages.critique || 0) > 0 && (
                        <span className="inline-flex items-center gap-1.5 px-2 py-1 bg-danger/10 border border-danger/30 rounded-[4px] font-medium text-danger">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={STAT_ICON.dmgCritique}
                                alt=""
                                aria-hidden="true"
                                className="w-3.5 h-3.5 object-contain shrink-0"
                                loading="lazy"
                            />
                            Do Crit.
                            <span className="font-bold tabular-nums">+{build.damages.critique}</span>
                        </span>
                    )}
                </div>

                <div className="text-caption text-muted-foreground font-semibold tabular-nums">
                    {filteredSpells.length} sort(s) affiché(s) sur {computedSpells.length}
                </div>
            </div>

            {/* 2. Barre d'outils : Recherche & Filtres */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {/* Filtre Type (Tous / Base / Variantes / Communs) */}
                <div className="flex items-center gap-1 bg-surface border border-border p-1 rounded-md shrink-0 overflow-x-auto max-w-full">
                    <button
                        type="button"
                        onClick={() => setVariantFilter("all")}
                        aria-pressed={variantFilter === "all"}
                        className={cn(
                            "px-3 py-1.5 rounded-[4px] text-caption font-semibold transition-colors cursor-pointer whitespace-nowrap",
                            variantFilter === "all" ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        Tous ({computedSpells.length})
                    </button>
                    <button
                        type="button"
                        onClick={() => setVariantFilter("base")}
                        aria-pressed={variantFilter === "base"}
                        className={cn(
                            "px-3 py-1.5 rounded-[4px] text-caption font-semibold transition-colors cursor-pointer whitespace-nowrap",
                            variantFilter === "base" ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        Base ({baseCount})
                    </button>
                    <button
                        type="button"
                        onClick={() => setVariantFilter("variant")}
                        aria-pressed={variantFilter === "variant"}
                        className={cn(
                            "px-3 py-1.5 rounded-[4px] text-caption font-semibold transition-colors cursor-pointer whitespace-nowrap",
                            variantFilter === "variant" ? "bg-elevated text-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        Variantes ({variantCount})
                    </button>
                    <button
                        type="button"
                        onClick={() => setVariantFilter("common")}
                        aria-pressed={variantFilter === "common"}
                        className={cn(
                            "px-3 py-1.5 rounded-[4px] text-caption font-semibold transition-colors cursor-pointer whitespace-nowrap",
                            variantFilter === "common" ? "bg-elevated text-warning" : "text-muted-foreground hover:text-foreground"
                        )}
                    >
                        Communs ({commonCount})
                    </button>
                </div>

                {/* Filtre par élément */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
                    {(["all", "terre", "feu", "eau", "air", "neutre", "utility"] as const).map((elem) => {
                        const isSelected = elementFilter === elem;
                        const label = elem === "all" ? "Tous" : elem === "utility" ? "Utilitaires" : ELEMENT_META[elem]?.label;
                        const icon = elem === "all" || elem === "utility" ? null : ELEMENT_META[elem]?.icon;
                        const colorClass = elem === "all" || elem === "utility" ? "text-foreground" : ELEMENT_META[elem]?.text;

                        return (
                            <button
                                key={elem}
                                type="button"
                                onClick={() => setElementFilter(elem)}
                                aria-pressed={isSelected}
                                className={cn(
                                    "px-2.5 py-1 rounded-[4px] text-caption font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5",
                                    isSelected
                                        ? "bg-foreground text-background"
                                        : "bg-surface border border-border text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                                )}
                            >
                                {icon && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={icon} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain" loading="lazy" />
                                )}
                                <span className={isSelected ? "text-background" : colorClass}>{label}</span>
                            </button>
                        );
                    })}
                </div>

                {/* Recherche */}
                <div className="relative min-w-[200px] sm:w-64">
                    <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Rechercher un sort…"
                        aria-label="Rechercher un sort"
                        className="w-full pl-9 pr-3 py-1.5 bg-surface border border-border rounded-md text-caption text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-success/50 transition-colors"
                    />
                </div>
            </div>

            {/* 3. Grille des sorts */}
            {filteredSpells.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-16 bg-surface border border-border rounded-[4px] text-center">
                    <Info className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
                    <p className="text-body-sm font-bold text-foreground">Aucun sort ne correspond à ces critères.</p>
                    <p className="text-caption text-muted-foreground">Essayez d'ajuster les filtres ou la recherche.</p>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
                    {filteredSpells.map((sp) => {
                        const meta = ELEMENT_META[sp.primaryElement];
                        const currentGrade = gradeSel[sp.id] ?? sp.gLabel;
                        const iconSrc = resolveSpellIconUrl(sp.iconId) ?? resolveDofusAssetImageUrl("spells", sp.id, sp.imageUrl) ?? SPELL_FALLBACK_ICON;
                        const description = cleanDofusText(sp.description);
                        const renderedEffects = (sp.effectDetails ?? [])
                            .map((eff, idx) => ({ eff, idx, label: cleanDofusText(eff.label) }))
                            .filter(({ label }) => isRenderableDofusEffectLine(label));
                        const zoneLabel = zoneConditionLabel(sp.gZone, sp.gZoneSummary);
                        const activeItems = sp.activeGroup?.items ?? [];
                        const hasCritBase = activeItems.some((item) => Boolean(sp.critLines?.[item.index]));
                        const singleCritBase = activeItems.length === 1
                            ? sp.critLines?.[activeItems[0].index] ?? null
                            : null;

                        return (
                            <article
                                key={sp.id}
                                className={cn(
                                    "flex flex-col gap-3 bg-surface p-3.5 sm:p-4 rounded-[4px] border transition-colors min-w-0",
                                    sp.isCommon
                                        ? "border-warning/40 hover:border-warning/70"
                                        : sp.isVariant
                                            ? "border-border hover:border-info/40"
                                            : "border-success/30 hover:border-success/60",
                                )}
                            >
                                {/* En-tête : icône officielle + grades, nom, type, description */}
                                <div className="flex items-start gap-3 min-w-0">
                                    <div className="flex flex-col items-center gap-1.5 shrink-0">
                                        <div className="w-14 h-14 rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden relative">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                                src={iconSrc}
                                                alt={sp.name}
                                                className="w-full h-full object-contain p-0.5"
                                                loading="lazy"
                                            />
                                        </div>

                                        {/* Sélecteur dynamique de grades */}
                                        {sp.gradesList && sp.gradesList.length > 1 ? (
                                            <div
                                                role="group"
                                                aria-label={`Grades de ${sp.name}`}
                                                className="flex items-center justify-center gap-0.5 flex-wrap max-w-[76px]"
                                            >
                                                {sp.gradesList.map((g) => {
                                                    const isCurrent = g.grade === currentGrade;
                                                    const isAccessible = (g.minPlayerLevel ?? 1) <= (level || 200);

                                                    return (
                                                        <button
                                                            key={g.grade}
                                                            type="button"
                                                            title={`Grade ${g.grade} (Niveau ${g.minPlayerLevel ?? 1})`}
                                                            aria-label={`Grade ${g.grade}, niveau requis ${g.minPlayerLevel ?? 1}`}
                                                            aria-pressed={isCurrent}
                                                            data-accessible={isAccessible}
                                                            onClick={() => setGradeSel((prev) => ({ ...prev, [sp.id]: g.grade }))}
                                                            className={cn(
                                                                "min-w-5 h-5 px-1 rounded-[4px] text-[10px] font-semibold tabular-nums transition-colors cursor-pointer",
                                                                isCurrent
                                                                    ? "bg-foreground text-background"
                                                                    : isAccessible
                                                                        ? "bg-background border border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                                                                        : "bg-background/40 border border-border/40 text-muted-foreground/40 hover:text-muted-foreground"
                                                            )}
                                                        >
                                                            {g.grade}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                                                Grade {sp.gLabel > 0 ? sp.gLabel : 1}
                                            </span>
                                        )}
                                        <span className="text-[10px] text-muted-foreground tabular-nums whitespace-nowrap">
                                            Niv. {sp.gMinPlayerLevel}
                                        </span>
                                    </div>

                                    <div className="min-w-0 flex-1">
                                        <h4 className="text-label font-bold text-foreground break-words leading-tight" title={sp.name}>
                                            {sp.name}
                                        </h4>
                                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                            {sp.isCommon ? (
                                                <>
                                                    <span className="px-1.5 py-0.5 bg-warning/10 border border-warning/40 text-warning text-[10px] font-semibold rounded-[4px]">
                                                        Commun
                                                    </span>
                                                    {sp.isVariant && (
                                                        <span className="px-1.5 py-0.5 bg-info/10 border border-info/30 text-info text-[10px] font-semibold rounded-[4px]">
                                                            Variante
                                                        </span>
                                                    )}
                                                </>
                                            ) : sp.isVariant ? (
                                                <span className="px-1.5 py-0.5 bg-info/10 border border-info/30 text-info text-[10px] font-semibold rounded-[4px]">
                                                    Variante
                                                </span>
                                            ) : (
                                                <span className="px-1.5 py-0.5 bg-background border border-border text-muted-foreground text-[10px] font-semibold rounded-[4px]">
                                                    Base
                                                </span>
                                            )}
                                            <span className={cn("inline-flex items-center gap-1 text-[11px] font-semibold", sp.isUtility ? "text-muted-foreground" : meta.text)}>
                                                {!sp.isUtility && (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={meta.icon} alt="" aria-hidden="true" className="w-3.5 h-3.5 object-contain" loading="lazy" />
                                                )}
                                                {sp.isUtility ? "Utilitaire" : meta.label}
                                            </span>
                                        </div>
                                        {description && (
                                            <p className="text-caption text-muted-foreground mt-1.5 break-words whitespace-pre-line">
                                                {description}
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {/* Ligne de stats officielle : PA / Portée / Critique / Lancers */}
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <SpellStat
                                        icon={STAT_ICON.pa}
                                        value={frNumber.format(sp.gAp)}
                                        label="PA"
                                        title="Coût en points d'action"
                                    />
                                    <SpellStat
                                        icon={STAT_ICON.po}
                                        value={formatSpellRange(sp.gMin, sp.gMax)}
                                        label="Portée"
                                        title={`Portée ${formatSpellRange(sp.gMin, sp.gMax)}`}
                                    />
                                    <SpellStat
                                        icon={STAT_ICON.critique}
                                        value={`${sp.gCrit}%`}
                                        label="Crit"
                                        title="Chance de coup critique"
                                    />
                                    <SpellStat
                                        icon={STAT_ICON.sablier}
                                        value={(sp.gMaxPerTurn ?? 0) > 0 ? frNumber.format(sp.gMaxPerTurn ?? 0) : "∞"}
                                        label="/ tour"
                                        title={(sp.gMaxPerTurn ?? 0) > 0 ? "Lancers par tour" : "Lancers illimités par tour"}
                                    />
                                    <SpellStat
                                        icon={STAT_ICON.cible}
                                        value={(sp.gMaxPerTarget ?? 0) > 0 ? frNumber.format(sp.gMaxPerTarget ?? 0) : "∞"}
                                        label="/ cible"
                                        title={(sp.gMaxPerTarget ?? 0) > 0 ? "Lancers par cible" : "Sans plafond par cible"}
                                    />
                                </div>

                                {/* Sélecteur de Palier pour les sorts multi-paliers (ex. Tromperie) */}
                                {sp.damageGroups && sp.damageGroups.length > 1 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/50">
                                        <span className="text-[11px] font-semibold text-muted-foreground">Palier :</span>
                                        <div className="flex items-center gap-1 flex-wrap">
                                            {sp.damageGroups.map((grp) => {
                                                const active = grp.tierKey === sp.activeTierKey;
                                                return (
                                                    <button
                                                        key={grp.tierKey}
                                                        type="button"
                                                        aria-pressed={active}
                                                        onClick={() => setTierSel((prev) => ({ ...prev, [sp.id]: grp.tierKey }))}
                                                        className={cn(
                                                            "px-2 py-0.5 rounded-[4px] text-[11px] font-semibold transition-colors cursor-pointer",
                                                            active
                                                                ? "bg-foreground text-background"
                                                                : "bg-background border border-border text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        {grp.tierLabel}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* Sections Dégâts + Coup critique */}
                                {sp.result && sp.activeGroup ? (
                                    <div className="flex flex-col gap-2 mt-auto">
                                        <div className="rounded-[4px] border border-border bg-background/40 p-2.5 flex flex-col gap-1.5">
                                            <p className="text-[11px] font-semibold text-muted-foreground">Dégâts par lancer</p>
                                            <ul className="flex flex-col gap-1">
                                                {sp.activeGroup.items.map((item) => {
                                                    const lineMeta = ELEMENT_META[item.dmg.element ?? "neutre"] ?? ELEMENT_META.neutre;
                                                    return (
                                                        <li
                                                            key={item.index}
                                                            className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-caption"
                                                        >
                                                            <span className="inline-flex items-center gap-1.5 min-w-0">
                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                <img
                                                                    src={lineMeta.icon}
                                                                    alt=""
                                                                    aria-hidden="true"
                                                                    className="w-3.5 h-3.5 object-contain shrink-0"
                                                                    loading="lazy"
                                                                />
                                                                <span className={cn("font-semibold", lineMeta.text)}>{lineMeta.label}</span>
                                                                <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                                                                    Base {rangeText(item.res.baseMin, item.res.baseMax)}
                                                                </span>
                                                            </span>
                                                            <span className={cn("font-bold tabular-nums whitespace-nowrap", lineMeta.text)}>
                                                                {rangeText(item.res.theoMin, item.res.theoMax)}
                                                            </span>
                                                        </li>
                                                    );
                                                })}
                                            </ul>

                                            <div className="flex flex-col gap-1 border-t border-border/60 pt-1.5 mt-0.5">
                                                <div className="flex items-baseline justify-between gap-2">
                                                    <span className="text-caption font-semibold text-muted-foreground">
                                                        {sp.result.isExclusive ? "Total par jet (aléatoire)" : "Total par lancer"}
                                                    </span>
                                                    <span className={cn("font-bold text-body-sm tabular-nums whitespace-nowrap", meta?.text ?? "text-foreground")}>
                                                        {rangeText(sp.result.theoMin, sp.result.theoMax)}
                                                    </span>
                                                </div>
                                                {sp.nPerTarget != null && sp.nPerTarget > 1 && (
                                                    <div className="flex items-baseline justify-between gap-2">
                                                        <span className="text-caption font-semibold text-muted-foreground">
                                                            Par cible (×{sp.nPerTarget})
                                                        </span>
                                                        <span className={cn("font-bold text-body-sm tabular-nums whitespace-nowrap", meta?.text ?? "text-foreground")}>
                                                            {rangeText(sp.result.theoMin * sp.nPerTarget, sp.result.theoMax * sp.nPerTarget)}
                                                        </span>
                                                    </div>
                                                )}
                                                {sp.nPerTurn != null && sp.nPerTurn > 1 && (
                                                    <div className="flex items-baseline justify-between gap-2">
                                                        <span className="text-caption font-semibold text-muted-foreground">
                                                            Par tour (×{sp.nPerTurn})
                                                        </span>
                                                        <span className="font-bold text-body-sm tabular-nums text-foreground whitespace-nowrap">
                                                            {rangeText(sp.result.theoMin * sp.nPerTurn, sp.result.theoMax * sp.nPerTurn)}
                                                        </span>
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        {/* COUP CRITIQUE */}
                                        <div className="rounded-[4px] border border-danger/25 bg-danger/5 p-2.5 flex flex-col gap-1.5">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="inline-flex items-center gap-1.5 text-caption font-semibold text-danger">
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img
                                                        src={STAT_ICON.critique}
                                                        alt=""
                                                        aria-hidden="true"
                                                        className="w-3.5 h-3.5 object-contain shrink-0"
                                                        loading="lazy"
                                                    />
                                                    Coup critique
                                                    <span className="text-muted-foreground font-normal tabular-nums">{sp.gCrit}%</span>
                                                </span>
                                                <span className="font-bold text-body-sm tabular-nums text-danger whitespace-nowrap">
                                                    {rangeText(sp.result.critMin, sp.result.critMax)}
                                                </span>
                                            </div>

                                            {sp.activeGroup.items.length > 1 && (
                                                <ul className="flex flex-col gap-1">
                                                    {sp.activeGroup.items.map((item) => {
                                                        const lineMeta = ELEMENT_META[item.dmg.element ?? "neutre"] ?? ELEMENT_META.neutre;
                                                        const critBase = sp.critLines?.[item.index];
                                                        return (
                                                            <li
                                                                key={`crit-${item.index}`}
                                                                className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-caption"
                                                            >
                                                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                    <img
                                                                        src={lineMeta.icon}
                                                                        alt=""
                                                                        aria-hidden="true"
                                                                        className="w-3.5 h-3.5 object-contain shrink-0"
                                                                        loading="lazy"
                                                                    />
                                                                    <span className={cn("font-semibold", lineMeta.text)}>{lineMeta.label}</span>
                                                                    {critBase && (
                                                                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">
                                                                            Base {rangeText(critBase.min, critBase.max)}
                                                                        </span>
                                                                    )}
                                                                </span>
                                                                <span className="font-semibold tabular-nums text-danger whitespace-nowrap">
                                                                    {rangeText(item.res.critMin, item.res.critMax)}
                                                                </span>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            )}

                                            {singleCritBase && (
                                                <p className="text-[11px] text-muted-foreground">
                                                    Jet critique de base : {rangeText(singleCritBase.min, singleCritBase.max)}
                                                </p>
                                            )}

                                            {!hasCritBase && (
                                                <p className="text-[11px] text-muted-foreground">
                                                    Jet critique de base non fourni par la source : multiplicateur ×{sp.result.critMult} appliqué.
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="mt-auto pt-2 border-t border-border flex items-center justify-between gap-2 text-caption text-muted-foreground">
                                        <span>Sort utilitaire / soutien</span>
                                        <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-background border border-border rounded-[4px] whitespace-nowrap">
                                            Niv. req {sp.gMinPlayerLevel}
                                        </span>
                                    </div>
                                )}

                                {/* Effets structurés disponibles (poussée/attirance, etc.) */}
                                {renderedEffects.length > 0 && (
                                    <div className="rounded-[4px] border border-border bg-background/40 p-2.5 flex flex-col gap-1.5">
                                        <p className="text-caption font-semibold text-foreground">Effets</p>
                                        <ul className="flex flex-col gap-1">
                                            {renderedEffects.map(({ eff, idx, label }) => {
                                                const icon = effectIconUrl(eff);
                                                const tone = effectTone(eff);
                                                const damageElement = normalizeElementKey(eff.damage?.element);
                                                const extraLines = [
                                                    ...(Array.isArray(eff.triggers) ? eff.triggers : []),
                                                    ...(Array.isArray(eff.masks) ? eff.masks : []),
                                                ]
                                                    .map((line) => cleanDofusText(line))
                                                    .filter(Boolean);
                                                const showPushDistance =
                                                    typeof eff.pushDistance === "number" &&
                                                    eff.pushDistance > 0 &&
                                                    !/\b(?:repouss|attir|case)/i.test(label);
                                                const showStructuredDamage =
                                                    Boolean(eff.damage) &&
                                                    Boolean(damageElement) &&
                                                    !/\b(?:dommages?|vol)\b/i.test(label);

                                                return (
                                                    <li key={`${sp.id}-eff-${idx}`} className="flex items-start gap-1.5 text-caption">
                                                        {icon && (
                                                            // eslint-disable-next-line @next/next/no-img-element
                                                            <img
                                                                src={icon}
                                                                alt=""
                                                                aria-hidden="true"
                                                                className="w-3.5 h-3.5 object-contain shrink-0 mt-0.5"
                                                                loading="lazy"
                                                            />
                                                        )}
                                                        <div className="min-w-0 flex-1 break-words">
                                                            <span className="text-foreground">
                                                                {renderEffectLabel(label, tone)}
                                                            </span>
                                                            {eff.duration && (
                                                                <span className="text-muted-foreground"> · {eff.duration}</span>
                                                            )}
                                                            {showStructuredDamage && eff.damage && damageElement && (
                                                                <span className={cn("ml-1.5 font-semibold tabular-nums", ELEMENT_META[damageElement].text)}>
                                                                    {rangeText(eff.damage.min, eff.damage.max)}
                                                                </span>
                                                            )}
                                                            {showPushDistance && typeof eff.pushDistance === "number" && (
                                                                <span className="ml-1.5 text-[11px] text-muted-foreground">
                                                                    {eff.pushDistance} case{eff.pushDistance > 1 ? "s" : ""}
                                                                </span>
                                                            )}
                                                            {extraLines.length > 0 && (
                                                                <span className="mt-0.5 flex flex-col gap-0.5 text-[11px] text-muted-foreground">
                                                                    {extraLines.map((line, lineIdx) => (
                                                                        <span key={lineIdx}>{line}</span>
                                                                    ))}
                                                                </span>
                                                            )}
                                                        </div>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}

                                {/* CONDITIONS DE LANCER */}
                                <div className="rounded-[4px] border border-border bg-background/40 p-2.5 flex flex-col gap-1.5">
                                    <p className="text-caption font-semibold text-foreground">Conditions de lancer</p>
                                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                                        <span
                                            className={cn(
                                                "px-1.5 py-0.5 rounded-[4px] border",
                                                sp.gLos
                                                    ? "border-border bg-surface text-muted-foreground"
                                                    : "border-warning/40 bg-warning/10 text-warning"
                                            )}
                                        >
                                            {sp.gLos ? "Ligne de vue requise" : "Sans ligne de vue"}
                                        </span>
                                        {sp.gLine && (
                                            <span className="px-1.5 py-0.5 rounded-[4px] border border-info/40 bg-info/10 text-info">
                                                Lancer en ligne uniquement
                                            </span>
                                        )}
                                        {sp.gDiag && (
                                            <span className="px-1.5 py-0.5 rounded-[4px] border border-info/40 bg-info/10 text-info">
                                                Lancer en diagonale uniquement
                                            </span>
                                        )}
                                        {zoneLabel && (
                                            <span className="px-1.5 py-0.5 rounded-[4px] border border-border bg-surface text-muted-foreground">
                                                Zone : {zoneLabel}
                                            </span>
                                        )}
                                        {(sp.gInterval ?? 0) > 0 && (
                                            <span className="px-1.5 py-0.5 rounded-[4px] border border-border bg-surface text-muted-foreground tabular-nums">
                                                Relance : {sp.gInterval} tour{(sp.gInterval ?? 0) > 1 ? "s" : ""}
                                            </span>
                                        )}
                                        <span className="px-1.5 py-0.5 rounded-[4px] border border-border bg-surface text-muted-foreground tabular-nums">
                                            Niveau requis : {sp.gMinPlayerLevel}
                                        </span>
                                    </div>
                                </div>

                                {/* Variante associée si connue */}
                                {sp.variantSpellName && (
                                    <div className="pt-2 border-t border-border/50 text-[11px] text-muted-foreground flex items-center justify-between gap-2">
                                        <span className="truncate">
                                            {sp.isVariant ? "Sort de base :" : "Variante :"}{" "}
                                            <strong className="text-foreground/80 font-semibold">{sp.variantSpellName}</strong>
                                        </span>
                                    </div>
                                )}
                            </article>
                        );
                    })}
                </div>
            )}

            <p className="text-caption text-muted-foreground mt-2">
                Dégâts théoriques calculés selon la formule Dofus 2 : base × (1 + (stat + puissance)/100) + dommages fixes, majorés par les % sorts/distance/mêlée.
                Pour les sorts à jets alternatifs (ex. Tromperie, tirage élémentaire), les totaux correspondent au jet de l'élément tiré selon le palier sélectionné.
            </p>
        </div>
    );
}
