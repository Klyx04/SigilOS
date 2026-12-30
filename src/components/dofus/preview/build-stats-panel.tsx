import { Move, Shield, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DofusbookCharacteristicRow, DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { dofusStatAssetUrl } from "@/lib/dofus-stats-theme";
import type { CappedPoints } from "@/lib/dofus-caps";
import { computePods, formatPods } from "@/lib/dofus-pods";

/** Colonne gauche de l'onglet Build : éléments, caractéristiques, dommages et résistances. */
export function BuildStatsColumn({
    data,
    effectiveData,
    characteristicRows,
    paCapped,
    pmCapped,
    poCapped,
    invoCapped,
    paHint,
    pmHint,
    poHint,
    invoHint,
}: {
    data: DofusbookPreviewData;
    effectiveData: DofusbookPreviewData | null;
    characteristicRows: DofusbookCharacteristicRow[];
    paCapped: CappedPoints;
    pmCapped: CappedPoints;
    poCapped: CappedPoints;
    invoCapped: CappedPoints;
    paHint?: string;
    pmHint?: string;
    poHint?: string;
    invoHint?: string;
}) {
    return (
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
    );
}
