/**
 * Sondages — **mapping catégorie → icône Lucide** (source unique côté UI).
 *
 * Les cinq catégories portaient un emoji picto (`💡🔧🎉🎯📋`) dispersé entre
 * les tuiles, la carte et la fiche. Une icône d'interface est un picto Lucide,
 * jamais un emoji (docs/RULES.md § UI « Icônes et visuels ») : ce mapping est
 * le seul endroit où l'on choisit l'icône et le ton d'une catégorie.
 */

import { Calendar, Folder, Lightbulb, Target, Wrench, type LucideIcon } from "lucide-react";

export type PollCategoryKey = "SUGGESTION" | "AMELIORATION" | "EVENT" | "MISSION" | "AUTRE";

export const POLL_CATEGORY_ICONS: Record<PollCategoryKey, LucideIcon> = {
    SUGGESTION: Lightbulb,
    AMELIORATION: Wrench,
    EVENT: Calendar,
    MISSION: Target,
    AUTRE: Folder,
};

/** Tons sémantiques : les jetons produit sont remappés en `--da-*` sous la portée Gouache. */
export const POLL_CATEGORY_TONES: Record<PollCategoryKey, { text: string; bar: string }> = {
    SUGGESTION: { text: "text-info", bar: "bg-info" },
    AMELIORATION: { text: "text-success", bar: "bg-success" },
    EVENT: { text: "text-warning", bar: "bg-warning" },
    MISSION: { text: "text-danger", bar: "bg-danger" },
    AUTRE: { text: "text-muted-foreground", bar: "bg-muted-foreground" },
};

export function getPollCategoryIcon(category: string): LucideIcon {
    return POLL_CATEGORY_ICONS[category as PollCategoryKey] ?? Folder;
}

export function getPollCategoryTone(category: string): { text: string; bar: string } {
    return POLL_CATEGORY_TONES[category as PollCategoryKey] ?? POLL_CATEGORY_TONES.AUTRE;
}
