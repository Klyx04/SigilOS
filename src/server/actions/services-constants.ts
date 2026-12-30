import { logger } from "@/lib/logger";
/**
 * Shared constants for the Services Guilde module.
 * Separated from "use server" files since Next.js only allows
 * async function exports from server action files.
 */

// ---------------------------------------------------------------------------
// SERVICE CATEGORIES
// ---------------------------------------------------------------------------

export const CATEGORY_LABELS = {
    PASSAGE_DONJON: "Donjon",
    FORGEMAGIE: "Forgemagie",
    METIER: "Métier",
    PACK: "Pack",
    COMBAT_QUETE: "Combat de quête",
    QUETE: "Combat de quête / Dofus",
    OCRE: "Quête Ocre",
    TUTORAT: "Tutorat",
    AUTRE: "Autre",
} as const;

export const CATEGORY_COLORS_HEX = {
    PASSAGE_DONJON: 0x06b6d4,
    FORGEMAGIE: 0xf59e0b,
    METIER: 0x10b981,
    PACK: 0x14b8a6,
    COMBAT_QUETE: 0x8b5cf6,
    QUETE: 0x8b5cf6,
    OCRE: 0xeab308,
    TUTORAT: 0x3b82f6,
    AUTRE: 0x6b7280,
} as const;

// ---------------------------------------------------------------------------
// LOAN TYPES & STATUSES
// ---------------------------------------------------------------------------

export const LOAN_TYPE_LABELS = {
    KAMAS: "Kamas",
    STUFF: "Stuff / Équipement",
    RESSOURCES: "Ressources",
    AUTRE: "Autre",
} as const;

export const LOAN_STATUS_LABELS = {
    ACTIVE: "En cours",
    RETURNED: "Rendu",
    PARTIAL: "Partiel",
    CANCELLED: "Annulé",
} as const;
