import { cn } from "@/lib/utils";

/**
 * Déclencheurs de signalement — mêmes classes pour le bouton du module Dofus
 * et celui des surfaces publiques (DA unique, cible tactile ≥ 44 px).
 */
export const FEEDBACK_TRIGGER_CLASS =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:border-border-strong hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function feedbackTriggerClass(options?: {
    compact?: boolean;
    iconOnly?: boolean;
    className?: string;
}) {
    return cn(
        FEEDBACK_TRIGGER_CLASS,
        options?.compact && "px-2",
        options?.iconOnly && "w-11 px-0",
        options?.className,
    );
}
