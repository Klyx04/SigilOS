"use client";

import { useMemo, useState } from "react";
import {
    RUNE_PWR_FAMILIES,
    RUNE_PWR_ROWS,
    type RunePwrFamily,
    type RunePwrRow,
} from "@/lib/guide-rune-data";
import {
    computeRunePoolOver,
    filterRunePwrRows,
    type GuideToolLocale,
} from "@/lib/guide-mini-tools";

interface PwrTableToolProps {
    locale: GuideToolLocale;
}

const COPY = {
    fr: {
        eyebrow: "Outil interactif",
        title: "Tableau PWR filtrable & calculateur puits / overmax",
        intro:
            "Recherchez une rune par nom ou par caractéristique, filtrez par famille, puis estimez votre puits (reliquat) et l'over restant avec la règle des 101 PWR.",
        searchLabel: "Rechercher une rune ou une caractéristique",
        searchPlaceholder: "Ex. vitalité, Ga PA, critique, sagesse…",
        familyLabel: "Famille",
        allFamilies: "Toutes les familles",
        families: {
            major: "Runes majeures",
            offense: "Offensif",
            defense: "Défensif & résistances",
            utility: "Utilitaire & progression",
            characteristics: "Caractéristiques",
        } satisfies Record<RunePwrFamily, string>,
        count: (shown: number, total: number) => `${shown} / ${total} runes affichées`,
        empty: "Aucune rune ne correspond à cette recherche.",
        columns: {
            name: "Caractéristique",
            simple: "Rune simple",
            pa: "Rune Pa",
            ra: "Rune Ra",
            weight: "Poids / pt",
            overMax: "Over max théorique",
        },
        calcTitle: "Calculateur de reliquat (puits) & overmax",
        calcRune: "Rune / caractéristique ciblée",
        calcRemoved: "Ligne lourde retirée (PWR)",
        calcRemovedHint: "Ex. +1 PA retiré = 100 PWR, +1 PM = 90, +1 PO = 51",
        calcPooled: "Reliquat déjà en puits (PWR)",
        calcOverUsed: "Over déjà consommé (PWR)",
        resultPool: "Puits disponible",
        resultPoolUnits: (units: string, rune: string) => `${units} × ${rune} finançables`,
        resultOver: "Over restant",
        resultOverUnits: (units: string, rune: string) => `soit +${units} ${rune} max`,
        overExceeded: "Over déjà au-delà du plafond de 101 PWR.",
        ruleNote:
            "Règle des 101 PWR : l'over restant = 101 − over déjà consommé ; estimation théorique, à adapter au jet de l'objet.",
    },
    en: {
        eyebrow: "Interactive tool",
        title: "Filterable PWR table & pool / overmax calculator",
        intro:
            "Search a rune by name or stat, filter by family, then estimate your pool (reliquat) and remaining over using the 101 PWR rule.",
        searchLabel: "Search a rune or stat",
        searchPlaceholder: "e.g. vitality, AP, critical, wisdom…",
        familyLabel: "Family",
        allFamilies: "All families",
        families: {
            major: "Major runes",
            offense: "Offense",
            defense: "Defense & resistances",
            utility: "Utility & progression",
            characteristics: "Characteristics",
        } satisfies Record<RunePwrFamily, string>,
        count: (shown: number, total: number) => `${shown} / ${total} runes shown`,
        empty: "No rune matches this search.",
        columns: {
            name: "Characteristic",
            simple: "Simple rune",
            pa: "Pa rune",
            ra: "Ra rune",
            weight: "Weight / unit",
            overMax: "Max theoretical over",
        },
        calcTitle: "Pool (reliquat) & overmax calculator",
        calcRune: "Target rune / characteristic",
        calcRemoved: "Heavy line removed (PWR)",
        calcRemovedHint: "e.g. +1 AP removed = 100 PWR, +1 MP = 90, +1 Range = 51",
        calcPooled: "Pool already available (PWR)",
        calcOverUsed: "Over already used (PWR)",
        resultPool: "Available pool",
        resultPoolUnits: (units: string, rune: string) => `${units} × ${rune} affordable`,
        resultOver: "Remaining over",
        resultOverUnits: (units: string, rune: string) => `up to +${units} ${rune}`,
        overExceeded: "Over already exceeds the 101 PWR cap.",
        ruleNote:
            "101 PWR rule: remaining over = 101 − over already used; theoretical estimate, adapt to the item's roll.",
    },
} as const;

function parseNumber(raw: string): number {
    const cleaned = raw.replace(/\s/g, "").replace(",", ".");
    if (!cleaned) return 0;
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : 0;
}

function formatWeight(value: number, locale: GuideToolLocale): string {
    return new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR", {
        maximumFractionDigits: 2,
    }).format(value);
}

export function PwrTableTool({ locale }: PwrTableToolProps) {
    const t = COPY[locale];
    const [query, setQuery] = useState("");
    const [family, setFamily] = useState<RunePwrFamily | "all">("all");
    const [runeId, setRuneId] = useState<string>("force-intelligence-chance-agilite");
    const [removedPwr, setRemovedPwr] = useState("100");
    const [pooledPwr, setPooledPwr] = useState("0");
    const [overUsedPwr, setOverUsedPwr] = useState("0");

    const filtered = useMemo(
        () => filterRunePwrRows(RUNE_PWR_ROWS, query, family, locale),
        [query, family, locale]
    );
    const selectedRune: RunePwrRow =
        RUNE_PWR_ROWS.find((row) => row.id === runeId) ?? RUNE_PWR_ROWS[0];
    const result = useMemo(
        () =>
            computeRunePoolOver({
                weightPerPoint: selectedRune.weightPerPoint,
                removedLinePwr: parseNumber(removedPwr),
                pooledPwr: parseNumber(pooledPwr),
                overUsedPwr: parseNumber(overUsedPwr),
            }),
        [selectedRune.weightPerPoint, removedPwr, pooledPwr, overUsedPwr]
    );

    const fmt = (value: number, digits = 2) =>
        new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR", {
            maximumFractionDigits: digits,
        }).format(value);
    const selectedName = selectedRune[locale].name;

    return (
        <section
            aria-labelledby="outil-pwr-title"
            className="da-landing-panel p-4 sm:p-5 mb-8 space-y-5"
        >
            <div className="space-y-1.5">
                <p className="da-landing-tag w-fit text-[var(--da-acc-ink)]">{t.eyebrow}</p>
                <h2
                    id="outil-pwr-title"
                    className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground"
                >
                    {t.title}
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">{t.intro}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)] gap-3 items-end">
                <div className="space-y-1.5 min-w-0">
                    <label htmlFor="pwr-search" className="text-xs font-semibold text-muted-foreground">
                        {t.searchLabel}
                    </label>
                    <input
                        id="pwr-search"
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={t.searchPlaceholder}
                        className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                    />
                </div>
                <div className="space-y-1.5 min-w-0">
                    <label htmlFor="pwr-family" className="text-xs font-semibold text-muted-foreground">
                        {t.familyLabel}
                    </label>
                    <select
                        id="pwr-family"
                        value={family}
                        onChange={(event) => setFamily(event.target.value as RunePwrFamily | "all")}
                        className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                    >
                        <option value="all">{t.allFamilies}</option>
                        {RUNE_PWR_FAMILIES.map((item) => (
                            <option key={item} value={item}>
                                {t.families[item]}
                            </option>
                        ))}
                    </select>
                </div>
            </div>

            <p className="text-xs text-muted-foreground" aria-live="polite">
                {t.count(filtered.length, RUNE_PWR_ROWS.length)}
            </p>

            <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-[36rem] text-left text-xs">
                    <thead className="bg-elevated/60 text-muted-foreground">
                        <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.columns.name}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.columns.simple}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.columns.pa}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.columns.ra}</th>
                            <th scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">{t.columns.weight}</th>
                            <th scope="col" className="px-3 py-2 font-semibold">{t.columns.overMax}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filtered.map((row) => {
                            const text = row[locale];
                            return (
                                <tr key={row.id} className="border-t border-border/70 align-top">
                                    <td className="px-3 py-2 font-semibold text-foreground">{text.name}</td>
                                    <td className="px-3 py-2 text-foreground/80">{text.simple}</td>
                                    <td className="px-3 py-2 text-foreground/80">{text.pa}</td>
                                    <td className="px-3 py-2 text-foreground/80">{text.ra}</td>
                                    <td className="px-3 py-2 font-mono text-foreground whitespace-nowrap">
                                        {formatWeight(row.weightPerPoint, locale)}
                                    </td>
                                    <td className="px-3 py-2 text-foreground/80">{text.overMax}</td>
                                </tr>
                            );
                        })}
                        {filtered.length === 0 && (
                            <tr>
                                <td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">
                                    {t.empty}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <div className="rounded-lg border border-border bg-background/40 p-4 space-y-4">
                <h3 className="text-base font-semibold text-foreground">{t.calcTitle}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5 min-w-0 sm:col-span-2">
                        <label htmlFor="pwr-calc-rune" className="text-xs font-semibold text-muted-foreground">
                            {t.calcRune}
                        </label>
                        <select
                            id="pwr-calc-rune"
                            value={selectedRune.id}
                            onChange={(event) => setRuneId(event.target.value)}
                            className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                        >
                            {RUNE_PWR_ROWS.map((row) => (
                                <option key={row.id} value={row.id}>
                                    {row[locale].name} — {formatWeight(row.weightPerPoint, locale)} PWR/pt
                                </option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1.5 min-w-0">
                        <label htmlFor="pwr-removed" className="text-xs font-semibold text-muted-foreground">
                            {t.calcRemoved}
                        </label>
                        <input
                            id="pwr-removed"
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={removedPwr}
                            onChange={(event) => setRemovedPwr(event.target.value)}
                            className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                        />
                        <p className="text-[11px] text-muted-foreground">{t.calcRemovedHint}</p>
                    </div>
                    <div className="space-y-1.5 min-w-0">
                        <label htmlFor="pwr-pooled" className="text-xs font-semibold text-muted-foreground">
                            {t.calcPooled}
                        </label>
                        <input
                            id="pwr-pooled"
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={pooledPwr}
                            onChange={(event) => setPooledPwr(event.target.value)}
                            className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                        />
                    </div>
                    <div className="space-y-1.5 min-w-0">
                        <label htmlFor="pwr-over-used" className="text-xs font-semibold text-muted-foreground">
                            {t.calcOverUsed}
                        </label>
                        <input
                            id="pwr-over-used"
                            type="number"
                            min="0"
                            step="any"
                            inputMode="decimal"
                            value={overUsedPwr}
                            onChange={(event) => setOverUsedPwr(event.target.value)}
                            className="w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]"
                        />
                    </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" aria-live="polite">
                    <div className="rounded-md border border-border bg-elevated/40 p-3">
                        <p className="text-[11px] text-muted-foreground">{t.resultPool}</p>
                        <p className="font-mono text-lg font-semibold text-[var(--da-acc-ink)]">
                            {fmt(result.poolPwr)} PWR
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            {t.resultPoolUnits(fmt(result.poolUnits, 0), selectedName)}
                        </p>
                    </div>
                    <div className="rounded-md border border-border bg-elevated/40 p-3">
                        <p className="text-[11px] text-muted-foreground">{t.resultOver}</p>
                        <p className="font-mono text-lg font-semibold text-[var(--da-acc-ink)]">
                            {fmt(result.overRemainingPwr)} PWR
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                            {t.resultOverUnits(fmt(result.overMaxUnits, 0), selectedName)}
                        </p>
                    </div>
                    <div className="rounded-md border border-border bg-elevated/40 p-3 flex items-center">
                        <p className="text-xs text-muted-foreground">
                            {result.overCapExceeded ? t.overExceeded : t.ruleNote}
                        </p>
                    </div>
                </div>
            </div>
        </section>
    );
}
