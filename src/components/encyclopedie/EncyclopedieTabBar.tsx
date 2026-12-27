"use client";

import { cn } from "@/lib/utils";
import { ENCYCLOPEDIE_TABS, type EncyclopedieTab } from "@/lib/encyclopedie-tabs";

/**
 * Barre d'onglets **Encyclopédie** — rendue à l'identique par la page interne et
 * par l'overlay PiP (même ordre, mêmes libellés, mêmes icônes, même DA Gouache).
 */
export function EncyclopedieTabBar({
    active,
    onChange,
    locale = "fr",
    compact = false,
    className,
}: {
    active: EncyclopedieTab;
    onChange: (tab: EncyclopedieTab) => void;
    locale?: string;
    compact?: boolean;
    className?: string;
}) {
    const en = locale === "en";
    return (
        <div
            role="tablist"
            aria-label={en ? "Sheet type" : "Type de fiche"}
            className={cn(
                "da-encyclo-tabs flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background/60 p-1.5",
                compact && "da-overlay-tabs gap-1 p-1",
                className
            )}
        >
            {ENCYCLOPEDIE_TABS.map((tab) => {
                const isActive = active === tab.id;
                const label = en ? tab.labelEn : tab.label;
                return (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        title={en ? tab.subEn : tab.sub}
                        onClick={() => onChange(tab.id)}
                        className={cn(
                            "inline-flex min-h-11 items-center gap-2 rounded-md border px-3 text-xs font-bold transition-colors",
                            compact && "min-h-8 gap-1.5 px-2 text-[10px]",
                            isActive
                                ? "border-warning/60 bg-warning/10 text-foreground"
                                : "border-transparent text-muted-foreground hover:bg-elevated hover:text-foreground"
                        )}
                    >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={tab.icon}
                            alt=""
                            aria-hidden
                            className={cn("h-5 w-5 shrink-0 object-contain", compact && "h-3.5 w-3.5")}
                            onError={(event) => {
                                event.currentTarget.style.display = "none";
                            }}
                        />
                        <span>{label}</span>
                    </button>
                );
            })}
        </div>
    );
}
