"use client";

/**
 * Sondages — **tuiles de thématique** partagées par les deux modales de création
 * (sondage classique et sondage programmé).
 *
 * Pourquoi un composant unique : les deux modales affichaient la même liste de
 * catégories de deux façons différentes — un `select` nu côté module staff, des
 * tuiles côté module membre. Deux rendus, deux largeurs, deux resynchronisations
 * le jour où une catégorie change ; ici, une seule source (et le juste milieu
 * demandé : vivant, jamais bariolé). Les pictos viennent du mapping partagé
 * `poll-category-icons.ts` (Lucide, jamais d'emoji).
 *
 * Contraintes de rendu : **3 colonnes** sur petit écran (un libellé comme
 * « AMÉLIORATION » débordait en 5 colonnes), 5 au-delà ; le texte est borné à sa
 * tuile (`overflow-hidden`, `break-words`, `hyphens-auto`).
 */

import { cn } from "@/lib/utils";
import { POLL_CATEGORY_ICONS, POLL_CATEGORY_TONES } from "./poll-category-icons";

export const POLL_CATEGORY_OPTIONS = [
    { value: "SUGGESTION", label: "Suggestion" },
    { value: "AMELIORATION", label: "Amélioration" },
    { value: "EVENT", label: "Événement" },
    { value: "MISSION", label: "Mission" },
    { value: "AUTRE", label: "Autres" },
] as const;

export type PollCategoryValue = (typeof POLL_CATEGORY_OPTIONS)[number]["value"];

export function PollCategoryTiles({
    value,
    onChange,
    className,
}: {
    value: string;
    onChange: (value: PollCategoryValue) => void;
    className?: string;
}) {
    return (
        <div className={cn("grid grid-cols-3 sm:grid-cols-5 gap-2", className)}>
            {POLL_CATEGORY_OPTIONS.map((option) => {
                const isSelected = value === option.value;
                const Icon = POLL_CATEGORY_ICONS[option.value];
                const tone = POLL_CATEGORY_TONES[option.value];
                return (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => onChange(option.value)}
                        aria-pressed={isSelected}
                        className={cn(
                            "da-sondages-tile relative flex flex-col items-center justify-center gap-1 p-2.5 rounded-lg border transition-colors overflow-hidden min-w-0",
                            isSelected ? "bg-surface border-border-strong" : "bg-surface/60 border-border hover:bg-surface opacity-70"
                        )}
                    >
                        <Icon
                            className={cn("h-4 w-4 shrink-0", isSelected ? tone.text : "text-muted-foreground")}
                            aria-hidden="true"
                        />
                        <span className={cn(
                            "text-[10px] leading-tight font-semibold uppercase tracking-tight text-center break-words hyphens-auto max-w-full min-w-0 w-full",
                            isSelected ? tone.text : "text-muted-foreground"
                        )}>
                            {option.label}
                        </span>
                    </button>
                );
            })}
        </div>
    );
}
