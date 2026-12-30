import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { getRuneForStat } from "@/lib/dofus-runes";
import { parseDofusbookSmithmagic } from "@/lib/dofus-preview-build";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Carte Forgemagie (Exo / Over) de l'onglet Build : synthèse Duffus + liste par objet. */
export function ForgePanel({
    data,
    setSelected,
}: {
    data: DofusbookPreviewData;
    setSelected: (sel: SelectedBuildItem) => void;
}) {
    return (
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
    );
}
