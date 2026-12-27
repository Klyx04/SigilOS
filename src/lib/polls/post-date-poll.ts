/**
 * Sondage de dates rattaché à un post (calendrier/raid, DJ/Quêtes, Songes) —
 * règles **pures**, une seule source pour le serveur, les formulaires et les tests.
 *
 * Aucune règle de fuseau n'est imposée : les dates sont des instants absolus
 * (`Date` UTC stocké en base) ; l'affichage navigateur et les timestamps Discord
 * `<t:…>` s'occupent de la locale de chaque joueur.
 */

import { DURATION_PRESETS, MAX_DURATION_HOURS, resolveDurationHours } from "./scheduling";
import { isDiscordSnowflake } from "@/lib/discord-ids";

export const POST_DATE_POLL_MIN_OPTIONS = 2;
export const POST_DATE_POLL_MAX_OPTIONS = 6;
export const POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH = 60;
export const POST_DATE_POLL_HORIZON_DAYS = 90;
export const POST_DATE_POLL_MIN_LEAD_MINUTES = 5;
export const POST_DATE_POLL_DEFAULT_DURATION_HOURS = 48;
export const POST_DATE_POLL_DURATION_PRESETS = DURATION_PRESETS;
export const POST_DATE_POLL_VOTE_RATE = { max: 30, windowMs: 60_000 } as const;
export const POST_DATE_POLL_EDIT_RATE = { max: 10, windowMs: 60_000 } as const;
/** Plafond de mentions utilisateurs dans un message Discord (limite contenu 2000 caractères). */
export const POST_DATE_POLL_MENTION_MAX_USERS = 80;

/** Type de post portant un sondage de dates (miroir des FK du modèle). */
export type PostPollSourceType = "CALENDAR_EVENT" | "DJ_POST" | "DREAM_RUN";

export type DatePollOptionInput = { startsAt: Date | string; label?: string | null };
export type NormalizedDatePollOption = { startsAt: Date; label: string | null };

export type DatePollOptionsResult =
    | { ok: true; options: NormalizedDatePollOption[] }
    | { ok: false; error: string };

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Deux instants de la même minute (UTC) sont un doublon de créneau. */
function minuteBucket(date: Date): number {
    return Math.floor(date.getTime() / MINUTE_MS);
}

/**
 * Valide et normalise 2 à 6 dates proposées :
 * - instants exploitables, dans le futur (≥ 5 min), horizon 90 jours ;
 * - aucun doublon à la même minute ;
 * - libellé optionnel borné (60 caractères) ;
 * - tri chronologique.
 */
export function normalizeDatePollOptions(raw: unknown, now: Date = new Date()): DatePollOptionsResult {
    if (!Array.isArray(raw)) return { ok: false, error: "Options de dates invalides." };
    if (raw.length < POST_DATE_POLL_MIN_OPTIONS || raw.length > POST_DATE_POLL_MAX_OPTIONS) {
        return {
            ok: false,
            error: `Propose entre ${POST_DATE_POLL_MIN_OPTIONS} et ${POST_DATE_POLL_MAX_OPTIONS} dates.`,
        };
    }

    const normalized: NormalizedDatePollOption[] = [];
    const seenMinutes = new Set<number>();

    for (const entry of raw as DatePollOptionInput[]) {
        const rawDate = entry?.startsAt;
        const startsAt = rawDate instanceof Date ? rawDate : new Date(String(rawDate ?? ""));
        if (Number.isNaN(startsAt.getTime())) {
            return { ok: false, error: "Une des dates proposées est invalide." };
        }
        const diffMinutes = (startsAt.getTime() - now.getTime()) / MINUTE_MS;
        if (diffMinutes < POST_DATE_POLL_MIN_LEAD_MINUTES) {
            return {
                ok: false,
                error: `Les dates proposées doivent être au moins ${POST_DATE_POLL_MIN_LEAD_MINUTES} minutes dans le futur.`,
            };
        }
        if (startsAt.getTime() - now.getTime() > POST_DATE_POLL_HORIZON_DAYS * DAY_MS) {
            return { ok: false, error: `Les dates proposées ne peuvent pas dépasser ${POST_DATE_POLL_HORIZON_DAYS} jours.` };
        }
        const bucket = minuteBucket(startsAt);
        if (seenMinutes.has(bucket)) {
            return { ok: false, error: "Deux dates proposées tombent sur le même créneau." };
        }
        seenMinutes.add(bucket);

        const rawLabel = typeof entry?.label === "string" ? entry.label.trim() : "";
        if (rawLabel.length > POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH) {
            return {
                ok: false,
                error: `Libellé trop long (max ${POST_DATE_POLL_OPTION_LABEL_MAX_LENGTH} caractères).`,
            };
        }
        normalized.push({ startsAt, label: rawLabel || null });
    }

    normalized.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    return { ok: true, options: normalized };
}

/**
 * Fin du vote : `now + durée` (48 h par défaut, bornée 1–720 h) **jamais après
 * la première date proposée**. Sans option, la durée seule s'applique.
 */
export function resolvePostPollExpiry(
    now: Date,
    durationHours: number | null | undefined,
    options: readonly { startsAt: Date | string }[],
): Date {
    const hours =
        resolveDurationHours(
            durationHours ?? POST_DATE_POLL_DEFAULT_DURATION_HOURS,
            POST_DATE_POLL_DEFAULT_DURATION_HOURS,
        ) ?? POST_DATE_POLL_DEFAULT_DURATION_HOURS;
    const natural = new Date(now.getTime() + Math.min(hours, MAX_DURATION_HOURS) * 60 * 60 * 1000);
    const times = options
        .map((o) => (o.startsAt instanceof Date ? o.startsAt.getTime() : new Date(o.startsAt).getTime()))
        .filter((t) => Number.isFinite(t));
    if (times.length === 0) return natural;
    const earliest = Math.min(...times);
    return earliest < natural.getTime() ? new Date(earliest) : natural;
}

/** Calendrier/raid : places occupées = REGISTERED ou CONFIRMED (jamais RESERVE/DECLINED). */
export function isCalendarParticipantEligible(status: string | null | undefined): boolean {
    return status === "REGISTERED" || status === "CONFIRMED";
}

/** DJ/Quêtes : solo les participants ACCEPTED (PENDING = file d'attente, REJECTED exclu). */
export function isDjParticipantEligible(status: string | null | undefined): boolean {
    return status === "ACCEPTED";
}

export interface PostDatePollVoteGateInput {
    poll: { status: string; expiresAt: Date | string };
    now?: Date;
    sourceOpen: boolean;
    isCreator: boolean;
    isEligibleParticipant: boolean;
}

export interface PostDatePollGateResult {
    allowed: boolean;
    reason?: "closed" | "expired" | "source_closed" | "not_eligible";
}

/**
 * Garde unique de vote (dashboard + bouton Discord) : sondage ACTIVE et non
 * expiré, post ouvert, et votant = créateur ou inscrit éligible (statut vérifié
 * **au moment du vote** : une promotion de file ouvre le droit, une radiation le
 * retire).
 */
export function canVoteOnPostDatePoll(input: PostDatePollVoteGateInput): PostDatePollGateResult {
    if (input.poll.status !== "ACTIVE") return { allowed: false, reason: "closed" };
    const expires = input.poll.expiresAt instanceof Date ? input.poll.expiresAt : new Date(input.poll.expiresAt);
    const now = input.now ?? new Date();
    if (Number.isNaN(expires.getTime()) || expires.getTime() <= now.getTime()) {
        return { allowed: false, reason: "expired" };
    }
    if (!input.sourceOpen) return { allowed: false, reason: "source_closed" };
    if (!input.isCreator && !input.isEligibleParticipant) {
        return { allowed: false, reason: "not_eligible" };
    }
    return { allowed: true };
}

export interface PollWinnerOption {
    id: string;
    startsAt: Date;
    votes: number;
}

/**
 * Options à égalité du meilleur score (triées par date). Aucun vote ⇒ aucun
 * gagnant ; égalité ⇒ toutes les ex æquo (le créateur choisit laquelle appliquer).
 */
export function computePollWinners<T extends PollWinnerOption>(options: readonly T[]): T[] {
    if (options.length === 0) return [];
    const maxVotes = Math.max(...options.map((o) => o.votes));
    if (maxVotes <= 0) return [];
    return options
        .filter((o) => o.votes === maxVotes)
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
}

export type AppliedPostDatesResult =
    | { ok: true; startDate: Date; endDate: Date | null }
    | { ok: false; error: string };

/**
 * Applique la date gagnante à un post :
 * - refuse une date déjà passée ;
 * - conserve la durée `endDate - startDate` (calendrier/raid) ou `endDate: null`.
 */
export function computeAppliedPostDates(input: {
    startDate: Date;
    endDate?: Date | null;
    winnerStart: Date;
    now?: Date;
}): AppliedPostDatesResult {
    const now = input.now ?? new Date();
    const winner = new Date(input.winnerStart);
    if (Number.isNaN(winner.getTime())) return { ok: false, error: "Date gagnante invalide." };
    if (winner.getTime() <= now.getTime()) {
        return { ok: false, error: "La date gagnante est déjà passée : modifie la date du post à la main." };
    }
    if (!input.endDate) {
        return { ok: true, startDate: winner, endDate: null };
    }
    const duration = new Date(input.endDate).getTime() - new Date(input.startDate).getTime();
    if (!Number.isFinite(duration) || duration <= 0) {
        return { ok: true, startDate: winner, endDate: null };
    }
    return { ok: true, startDate: winner, endDate: new Date(winner.getTime() + duration) };
}

/** Nombre de votants distincts par option (pour l'affichage et l'édition). */
export function countVotesByOption(votes: readonly { optionId: string; voterProfileId?: string }[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const vote of votes) {
        counts[vote.optionId] = (counts[vote.optionId] ?? 0) + 1;
    }
    return counts;
}

/** Une option ayant déjà reçu un vote ne peut pas être supprimée. */
export function canRemovePollOption(optionId: string, votesByOption: Record<string, number>): boolean {
    return (votesByOption[optionId] ?? 0) === 0;
}

/** Solo ↔ multiple figé dès le premier vote (évite de casser des bulletins déjà exprimés). */
export function canToggleMultipleVotes(hasVotes: boolean): boolean {
    return !hasVotes;
}

/**
 * Un sondage est « actif » (bloque un nouveau sondage sur la même cible) seulement
 * s'il est ACTIVE et non expiré. Un sondage expiré mais pas encore passé par le cron
 * de clôture est traité comme clos : le lead peut donc le relancer à la volée.
 */
export function isPostDatePollActive(
    poll: { status: string; expiresAt: Date | string },
    now: Date = new Date(),
): boolean {
    if (poll.status !== "ACTIVE") return false;
    const expires = poll.expiresAt instanceof Date ? poll.expiresAt : new Date(poll.expiresAt);
    if (Number.isNaN(expires.getTime())) return false;
    return expires.getTime() > now.getTime();
}

/** Un sondage clos, annulé ou expiré peut être relancé par une nouvelle création. */
export function isPostDatePollRelaunchable(
    poll: { status: string; expiresAt: Date | string },
    now: Date = new Date(),
): boolean {
    return !isPostDatePollActive(poll, now);
}

/**
 * Cibles (donjons) encore disponibles pour créer un sondage : une cible reste
 * disponible dès qu'aucun sondage ACTIF non expiré n'y tourne déjà.
 */
export function resolveAvailablePollTargets<T extends { dungeonIndex: number | null | undefined }>(
    candidates: readonly T[],
    existingPolls: ReadonlyArray<{ dungeonIndex?: number | null; status: string; expiresAt: Date | string }>,
    now: Date = new Date(),
): T[] {
    const activeKeys = new Set<number | null>();
    for (const poll of existingPolls) {
        if (!isPostDatePollActive(poll, now)) continue;
        activeKeys.add(poll.dungeonIndex == null ? null : Number(poll.dungeonIndex));
    }
    return candidates.filter((candidate) => {
        const key = candidate.dungeonIndex == null ? null : Number(candidate.dungeonIndex);
        return !activeKeys.has(key);
    });
}

/**
 * Contenu de mention Discord (`<@id> <@id> …`) pour prévenir tous les inscrits
 * à la publication d'un sondage. Dédupliqué, snowflakes uniquement, borné pour
 * rester sous la limite de contenu Discord.
 */
export function buildPollMentionContent(
    discordUserIds: readonly (string | null | undefined)[],
    maxUsers: number = POST_DATE_POLL_MENTION_MAX_USERS,
): string | null {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const raw of discordUserIds) {
        const id = typeof raw === "string" ? raw.trim() : "";
        if (!id || seen.has(id) || !isDiscordSnowflake(id)) continue;
        seen.add(id);
        ids.push(id);
        if (ids.length >= maxUsers) break;
    }
    if (ids.length === 0) return null;
    return ids.map((id) => `<@${id}>`).join(" ");
}
