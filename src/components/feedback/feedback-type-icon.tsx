import {
    Bug,
    FileWarning,
    Gauge,
    Plus,
    SpellCheck,
    Palette,
    MessageSquare,
    type LucideIcon,
} from "lucide-react";
import type { FeedbackType } from "@/lib/feedback-types";

/**
 * Pictos Lucide des catégories de signalement — mapping centralisé.
 *
 * Remplace les emoji-icônes de `FEEDBACK_LABELS` (règle `docs/RULES.md`
 * § UI « Icônes et visuels » : un emoji ne remplace jamais une icône). Les
 * libellés restent la source unique côté texte.
 */
export const FEEDBACK_TYPE_ICONS: Record<FeedbackType, LucideIcon> = {
    BUG_TECHNIQUE: Bug,
    ERREUR_DONNEES: FileWarning,
    AMELIORATION: Gauge,
    NOUVELLE_FONCTIONNALITE: Plus,
    COQUILLE: SpellCheck,
    AFFICHAGE: Palette,
    AUTRE: MessageSquare,
};

export function FeedbackTypeIcon({
    type,
    className,
}: {
    type: FeedbackType;
    className?: string;
}) {
    const Icon = FEEDBACK_TYPE_ICONS[type] ?? MessageSquare;
    return <Icon className={className} aria-hidden="true" />;
}
