import { Gift, HandHeart, Heart, PartyPopper, Star, ThumbsUp, Trophy, Flame, type LucideIcon } from "lucide-react";

/**
 * Humeurs de réponse God à un signalement.
 *
 * `value` conserve le format historique stocké dans `transcript.replies[].emoji`
 * (compatibilité avec les réponses déjà enregistrées et la notification membre) ;
 * l'interface n'affiche que le picto Lucide `icon`, jamais l'emoji comme icône.
 */
export interface FeedbackReplyMood {
    value: string;
    icon: LucideIcon;
    label: string;
}

export const FEEDBACK_REPLY_MOODS: readonly FeedbackReplyMood[] = [
    { value: "🎉", icon: PartyPopper, label: "Félicitations" },
    { value: "🏆", icon: Trophy, label: "Bravo" },
    { value: "💖", icon: Heart, label: "Merci" },
    { value: "👏", icon: HandHeart, label: "Apprécié" },
    { value: "👍", icon: ThumbsUp, label: "Bien joué" },
    { value: "⭐", icon: Star, label: "Excellent" },
    { value: "🔥", icon: Flame, label: "Urgent réglé" },
    { value: "🎁", icon: Gift, label: "Cadeau" },
];
