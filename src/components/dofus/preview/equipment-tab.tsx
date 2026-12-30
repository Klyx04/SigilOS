import { Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { DofusbookItem } from "@/lib/dofusbook-utils";
import { SLOT_LABELS } from "@/components/dofus/preview/preview-constants";
import { ItemIcon } from "@/components/dofus/preview/item-icon";
import { FmBadges } from "@/components/dofus/preview/fm-badges";
import type { SelectedBuildItem } from "@/components/dofus/preview/types";

/** Grille d'équipement détaillée pour l'onglet « Équipement » (clic = modale interne). */
export function EquipmentGrid({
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
