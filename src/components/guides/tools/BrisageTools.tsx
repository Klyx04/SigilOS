"use client";

import { useMemo, useState } from "react";
import {
    computeBrisageCmin,
    computeFocusConversion,
    type GuideToolLocale,
} from "@/lib/guide-mini-tools";

interface BrisageToolsProps {
    locale: GuideToolLocale;
}

const COPY = {
    fr: {
        eyebrow: "Outils interactifs",
        title: "Calculateur c_min & simulateur Focus 50 %",
        intro:
            "Deux calculs rapides avant de passer un équipement au concasseur : le seuil d'équilibre c_min et la conversion de densité avec Focus de statistique.",
        cminTitle: "Seuil d'équilibre (c_min)",
        cminFormula: "c_min = Coût de fabrication ÷ (Valeur estimée à 100 % × (1 − Frais HDV))",
        cminCost: "Coût de fabrication (kamas)",
        cminValue: "Valeur estimée à 100 % (kamas)",
        cminFee: "Frais HDV (%)",
        cminResult: "Coefficient minimal",
        cminHint: "En dessous de ce coefficient, l'opération est déficitaire après frais HDV.",
        cminInvalid: "Renseignez un coût ≥ 0 et une valeur > 0.",
        focusTitle: "Simulateur Focus 50 %",
        focusFormula: "Densité Focus = Densité ciblée + (Densité des autres ÷ 2)",
        focusTarget: "Densité de la statistique ciblée",
        focusOther: "Densité totale des autres statistiques",
        focusResult: "Densité Focus",
        focusStandard: "Total standard (sans focus)",
        focusLost: "Perte de densité (50 % des autres)",
        focusHint:
            "La statistique ciblée conserve 100 % de sa densité ; les autres lignes sont converties à 50 %.",
    },
    en: {
        eyebrow: "Interactive tools",
        title: "c_min calculator & Focus 50% simulator",
        intro:
            "Two quick calculations before crushing an item: the c_min break-even threshold and the density conversion with a stat Focus.",
        cminTitle: "Break-even threshold (c_min)",
        cminFormula: "c_min = Crafting cost ÷ (Value at 100% × (1 − Marketplace fee))",
        cminCost: "Crafting cost (kamas)",
        cminValue: "Estimated value at 100% (kamas)",
        cminFee: "Marketplace fee (%)",
        cminResult: "Minimum coefficient",
        cminHint: "Below this coefficient, the operation loses money after marketplace fees.",
        cminInvalid: "Enter a cost ≥ 0 and a value > 0.",
        focusTitle: "Focus 50% simulator",
        focusFormula: "Focus density = Target density + (Other densities ÷ 2)",
        focusTarget: "Target stat density",
        focusOther: "Total other stats density",
        focusResult: "Focus density",
        focusStandard: "Standard total (no focus)",
        focusLost: "Lost density (50% of other stats)",
        focusHint: "The target stat keeps 100% of its density; other lines are converted at 50%.",
    },
} as const;

function parseNumber(raw: string): number {
    const cleaned = raw.replace(/\s/g, "").replace(",", ".");
    if (!cleaned) return 0;
    const value = Number(cleaned);
    return Number.isFinite(value) ? value : 0;
}

export function BrisageTools({ locale }: BrisageToolsProps) {
    const t = COPY[locale];
    const [craftCost, setCraftCost] = useState("40000");
    const [valueAt100, setValueAt100] = useState("16000");
    const [feePercent, setFeePercent] = useState("2");
    const [targetDensity, setTargetDensity] = useState("100");
    const [otherDensity, setOtherDensity] = useState("300");

    const cmin = useMemo(
        () =>
            computeBrisageCmin({
                craftCost: parseNumber(craftCost),
                valueAt100: parseNumber(valueAt100),
                feeRate: parseNumber(feePercent) / 100,
            }),
        [craftCost, valueAt100, feePercent]
    );
    const focus = useMemo(
        () =>
            computeFocusConversion({
                targetDensity: parseNumber(targetDensity),
                otherDensity: parseNumber(otherDensity),
            }),
        [targetDensity, otherDensity]
    );

    const numberLocale = locale === "en" ? "en-US" : "fr-FR";
    const fmt = (value: number, digits = 1) =>
        new Intl.NumberFormat(numberLocale, { maximumFractionDigits: digits }).format(value);

    const inputClass =
        "w-full min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:border-[var(--da-acc2)]";

    return (
        <section
            aria-labelledby="outil-brisage-title"
            className="da-landing-panel p-4 sm:p-5 mb-8 space-y-5"
        >
            <div className="space-y-1.5">
                <p className="da-landing-tag w-fit text-[var(--da-acc-ink)]">{t.eyebrow}</p>
                <h2
                    id="outil-brisage-title"
                    className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-foreground"
                >
                    {t.title}
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed max-w-3xl">{t.intro}</p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
                    <h3 className="text-base font-semibold text-foreground">{t.cminTitle}</h3>
                    <p className="font-mono text-[11px] sm:text-xs rounded-md border border-border bg-elevated/40 p-2 text-foreground/80 break-words">
                        {t.cminFormula}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1.5 min-w-0">
                            <label htmlFor="brisage-cost" className="text-xs font-semibold text-muted-foreground">
                                {t.cminCost}
                            </label>
                            <input
                                id="brisage-cost"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={craftCost}
                                onChange={(event) => setCraftCost(event.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div className="space-y-1.5 min-w-0">
                            <label htmlFor="brisage-value" className="text-xs font-semibold text-muted-foreground">
                                {t.cminValue}
                            </label>
                            <input
                                id="brisage-value"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={valueAt100}
                                onChange={(event) => setValueAt100(event.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div className="space-y-1.5 min-w-0">
                            <label htmlFor="brisage-fee" className="text-xs font-semibold text-muted-foreground">
                                {t.cminFee}
                            </label>
                            <input
                                id="brisage-fee"
                                type="number"
                                min="0"
                                max="99"
                                step="0.1"
                                inputMode="decimal"
                                value={feePercent}
                                onChange={(event) => setFeePercent(event.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                    <div aria-live="polite" className="rounded-md border border-border bg-elevated/40 p-3">
                        <p className="text-[11px] text-muted-foreground">{t.cminResult}</p>
                        <p className="font-mono text-2xl font-semibold text-[var(--da-acc-ink)]">
                            {cmin ? `${fmt(cmin.percent)} %` : "—"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {cmin ? t.cminHint : t.cminInvalid}
                        </p>
                    </div>
                </div>

                <div className="rounded-lg border border-border bg-background/40 p-4 space-y-3">
                    <h3 className="text-base font-semibold text-foreground">{t.focusTitle}</h3>
                    <p className="font-mono text-[11px] sm:text-xs rounded-md border border-border bg-elevated/40 p-2 text-foreground/80 break-words">
                        {t.focusFormula}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5 min-w-0">
                            <label htmlFor="focus-target" className="text-xs font-semibold text-muted-foreground">
                                {t.focusTarget}
                            </label>
                            <input
                                id="focus-target"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={targetDensity}
                                onChange={(event) => setTargetDensity(event.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div className="space-y-1.5 min-w-0">
                            <label htmlFor="focus-other" className="text-xs font-semibold text-muted-foreground">
                                {t.focusOther}
                            </label>
                            <input
                                id="focus-other"
                                type="number"
                                min="0"
                                step="any"
                                inputMode="decimal"
                                value={otherDensity}
                                onChange={(event) => setOtherDensity(event.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                    <div aria-live="polite" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-md border border-border bg-elevated/40 p-3">
                            <p className="text-[11px] text-muted-foreground">{t.focusResult}</p>
                            <p className="font-mono text-lg font-semibold text-[var(--da-acc-ink)]">
                                {fmt(focus.focusTotal)}
                            </p>
                        </div>
                        <div className="rounded-md border border-border bg-elevated/40 p-3">
                            <p className="text-[11px] text-muted-foreground">{t.focusStandard}</p>
                            <p className="font-mono text-lg font-semibold text-foreground">
                                {fmt(focus.standardTotal)}
                            </p>
                        </div>
                        <div className="rounded-md border border-border bg-elevated/40 p-3">
                            <p className="text-[11px] text-muted-foreground">{t.focusLost}</p>
                            <p className="font-mono text-lg font-semibold text-foreground">
                                {fmt(focus.lost)}
                            </p>
                        </div>
                    </div>
                    <p className="text-xs text-muted-foreground">{t.focusHint}</p>
                </div>
            </div>
        </section>
    );
}
