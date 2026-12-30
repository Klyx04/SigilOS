import { AlertTriangle, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { DOFUSBOOK_STAT_LABELS as statLabelMapping, isDofusbookNonStatCode } from "@/lib/dofusbook-utils";
import { resolveDofusStatTheme, dofusStatAssetUrl } from "@/lib/dofus-stats-theme";
import { getRuneForStat } from "@/lib/dofus-runes";
import { renderDofusbookConstraints } from "@/lib/dofus-criteria";
import { resolveItemPassive } from "@/lib/dofus-passives";
import { ItemIcon } from "@/components/dofus/preview/item-icon";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Modale interne d'item : infos + effets du build + forgemagie, assets du jeu, aucun lien externe. */
export function ItemDetailModal({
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
