/**
 * Planning — métadonnées partagées des 4 créneaux (matin / midi / soir / nuit).
 *
 * Source unique pour le calendrier de guilde, la heatmap de disponibilités et
 * les légendes : libellés, horaires, icône et **teinte DA** (`da-planning-slot--*`
 * → jetons `--da-planning-slot-*` définis dans `src/app/da-wakfu.css`).
 * Aucune couleur en dur ici : les classes `da-planning-slot*` portent la teinte.
 */
import { TIME_SLOT_CONFIG, type TimeSlot } from "./dofus-assets";

export type PlanningSlotIconName = "sunrise" | "sun" | "sunset" | "moon";

export type PlanningSlotTone = `da-planning-slot--${TimeSlot}`;

export interface PlanningSlotMeta {
    slot: TimeSlot;
    label: string;
    shortLabel: string;
    hours: string;
    shortHours: string;
    /** Modificateur de teinte (4 valeurs distinctes, jamais un nom de palette). */
    tone: PlanningSlotTone;
    icon: PlanningSlotIconName;
}

export const PLANNING_SLOT_ORDER: readonly TimeSlot[] = ["matin", "midi", "soir", "nuit"];

export const PLANNING_SLOTS: Record<TimeSlot, PlanningSlotMeta> = {
    matin: {
        slot: "matin",
        ...TIME_SLOT_CONFIG.matin,
        tone: "da-planning-slot--matin",
        icon: "sunrise",
    },
    midi: {
        slot: "midi",
        ...TIME_SLOT_CONFIG.midi,
        tone: "da-planning-slot--midi",
        icon: "sun",
    },
    soir: {
        slot: "soir",
        ...TIME_SLOT_CONFIG.soir,
        tone: "da-planning-slot--soir",
        icon: "sunset",
    },
    nuit: {
        slot: "nuit",
        ...TIME_SLOT_CONFIG.nuit,
        tone: "da-planning-slot--nuit",
        icon: "moon",
    },
};

export function getPlanningSlot(slot: TimeSlot): PlanningSlotMeta {
    return PLANNING_SLOTS[slot];
}
