import { cn } from "@/lib/utils";
import { DOFUSBOOK_STAT_LABELS as statLabelMapping } from "@/lib/dofusbook-utils";
import { getRuneForStat } from "@/lib/dofus-runes";

/**
 * Pastilles de **forgemagie** sur un slot (exo PA/PM/PO, over Do Feu…) — vrais assets de runes,
 * comme Dofusbook. `smithmagic` porte déjà le **delta** par code (`computedSmithmagic`) : une
 * PA exo sur un anneau affiche donc l'icône de la rune Ga Pa sur l'anneau, à l'œil.
 */
export function FmBadges({ stats, className }: { stats?: Record<string, number> | null; className?: string }) {
    const entries = Object.entries(stats ?? {})
        .filter(([, value]) => Number(value) !== 0)
        .slice(0, 3);
    if (entries.length === 0) return null;

    return (
        <span className={cn("absolute z-20 inline-flex items-center gap-0.5", className)}>
            {entries.map(([code, value]) => {
                const rune = getRuneForStat(statLabelMapping[code] ?? code, Number(value));
                return (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        key={code}
                        src={rune.assetUrl}
                        alt=""
                        aria-hidden="true"
                        title={`${rune.runeName} ${value > 0 ? "+" : ""}${value}`}
                        className="w-3.5 h-3.5 object-contain rounded-[3px] bg-background/60"
                        loading="lazy"
                    />
                );
            })}
        </span>
    );
}
