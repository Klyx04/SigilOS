import { Check, Shield } from "lucide-react";
import { DOFUSBOOK_STAT_LABELS as statLabelMapping, type DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { resolveDofusStatTheme, dofusStatAssetUrl } from "@/lib/dofus-stats-theme";
import { ItemIcon } from "@/components/dofus/preview/item-icon";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Carte Panoplies & bonus de sets de l'onglet Build (miniatures cliquables + stats conférées). */
export function SetBonusesPanel({
    data,
    setSelected,
}: {
    data: DofusbookPreviewData;
    setSelected: (sel: SelectedBuildItem) => void;
}) {
    return (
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
    );
}
