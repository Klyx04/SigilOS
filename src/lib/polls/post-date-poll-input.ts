import { z } from "zod";
import {
    POST_DATE_POLL_DEFAULT_DURATION_HOURS,
    POST_DATE_POLL_MAX_OPTIONS,
    POST_DATE_POLL_MIN_OPTIONS,
    POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH,
} from "./post-date-poll";

/**
 * Entrée « sondage de dates » d'un formulaire de création de post.
 * Les bornes fines (futur, horizon, doublons, tri) vivent dans
 * `normalizeDatePollOptions` ; ce schéma borne seulement la forme et la taille.
 */
export const DatePollOptionInputSchema = z.object({
    startsAt: z.union([z.date(), z.string().min(1).max(64)]),
    label: z.string().max(POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH).nullable().optional(),
});

export const DatePollInputSchema = z
    .object({
        options: z.array(DatePollOptionInputSchema).min(POST_DATE_POLL_MIN_OPTIONS).max(POST_DATE_POLL_MAX_OPTIONS),
        allowMultipleVotes: z.boolean().optional().default(false),
        mentionParticipants: z.boolean().optional().default(false),
        durationHours: z.number().int().min(1).max(720).optional().default(POST_DATE_POLL_DEFAULT_DURATION_HOURS),
    })
    .strict();

export type DatePollInput = z.infer<typeof DatePollInputSchema>;
