import { z } from "zod";
import { EMPTY_DEFI_CRITERIA, defiCriteriaSchema } from "@/lib/defi-criteria";

/**
 * Forme d'écriture d'un défi de guilde (éditeur staff → server action).
 * Pure, partagée client/serveur ; les enums/plages sont bornés ici.
 */
export const defiWriteSchema = z.object({
    name: z.string().trim().min(1, "Nom requis").max(150),
    description: z.string().trim().max(4000).optional().default(""),
    iconUrl: z.string().trim().max(500).optional().default(""),
    imageUrl: z.string().trim().max(500).optional().default(""),
    zone: z.string().trim().max(150).optional().default(""),
    level: z.number().int().min(0).max(1000).nullable().optional(),
    dofensiveUrl: z.string().trim().max(500).optional().default(""),
    dpnlUrl: z.string().trim().max(500).optional().default(""),
    dofuspourlesnoobsUrl: z.string().trim().max(500).optional().default(""),
    bosses: z
        .array(
            z.object({
                name: z.string().trim().min(1).max(150),
                dofusdbId: z.number().int().positive().nullable().optional(),
                imageUrl: z.string().trim().max(500).nullable().optional(),
                /** Donjon d'origine dans l'Encyclopédie (lien fiche boss) — optionnel, id borné. */
                dungeonId: z
                    .string()
                    .trim()
                    .regex(/^[a-z0-9_-]{1,64}$/i, "Identifiant de donjon invalide")
                    .nullable()
                    .optional(),
            }),
        )
        .max(10)
        .optional()
        .default([]),
    isPermanent: z.boolean().optional().default(true),
    startDate: z.coerce.date().nullable().optional(),
    endDate: z.coerce.date().nullable().optional(),
    criteria: defiCriteriaSchema.optional().default(EMPTY_DEFI_CRITERIA),
});

export type DefiWriteInput = z.input<typeof defiWriteSchema>;
export type DefiWriteValues = z.infer<typeof defiWriteSchema>;

/** Bornes de la fenêtre d'événement : permanent → dates ignorées ; sinon début/fin requis, fin ≥ début. */
export function normalizeDefiWindow(input: Pick<DefiWriteValues, "isPermanent" | "startDate" | "endDate">): {
    startDate: Date | null;
    endDate: Date | null;
    error?: string;
} {
    if (input.isPermanent) return { startDate: null, endDate: null };
    const startDate = input.startDate ? new Date(input.startDate) : null;
    const endDate = input.endDate ? new Date(input.endDate) : null;
    if (!startDate || !endDate) {
        return {
            startDate: null,
            endDate: null,
            error: "Renseigne les dates de début et de fin (ou passe le défi en permanent).",
        };
    }
    if (endDate < startDate) {
        return { startDate, endDate, error: "La date de fin doit être après la date de début." };
    }
    return { startDate, endDate };
}
