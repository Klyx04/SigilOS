/**
 * Skull King — fil de la partie (journal d'actions) pur, testable sans DOM.
 *
 * Transforme les événements publics du moteur et les transitions de vue/salon
 * en entrées françaises concises, sans jamais exposer une main adverse, une
 * mise non révélée, une carte forcée ou un choix Cannonball/Grapeshot caché.
 */

import {
    getCard,
    suitLabelFr,
    type CardId,
    type PiratePower,
    type StandardSuit,
} from "./catalog";
import type { SkullKingLobbyPlayerMessage } from "./protocol";
import type { GameEvent, RoundScoreBreakdown, Stance } from "./types";
import { phaseNominalLabel } from "./ui";
import type { PlayerView } from "./view";

export const SKULL_KING_FEED_MAX = 60;

export type SkullKingFeedKind =
    | "system"
    | "lobby"
    | "round"
    | "bid"
    | "stance"
    | "card"
    | "power"
    | "trick"
    | "score"
    | "end";

export type SkullKingFeedTone =
    | "neutral"
    | "info"
    | "accent"
    | "good"
    | "warn"
    | "danger";

export interface SkullKingFeedEntry {
    id: string;
    kind: SkullKingFeedKind;
    tone: SkullKingFeedTone;
    text: string;
    at?: number;
}

export interface SkullKingFeedDraft {
    kind: SkullKingFeedKind;
    tone: SkullKingFeedTone;
    text: string;
}

export interface SkullKingFeedContext {
    players?: readonly { seat: number; name: string }[];
    ghostSeat?: number | null;
}

export interface SkullKingFeedBatch {
    entries: SkullKingFeedEntry[];
    nextSeq: number;
}

const POWER_LABELS: Readonly<Record<PiratePower, string>> = {
    rosie: "Jack Martel",
    bendt: "Pilpoil",
    rascal: "Gros Bob",
    juanita: "Nomoon",
    harry: "L'Égorgeur",
    mary: "Mamie Voudou",
};

const STANCE_LABELS: Readonly<Record<Stance, string>> = {
    grapeshot: "Grapeshot",
    cannonball: "Cannonball",
};

function draft(
    kind: SkullKingFeedKind,
    tone: SkullKingFeedTone,
    text: string,
): SkullKingFeedDraft {
    return { kind, tone, text };
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
    const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    return `${safe} ${safe > 1 ? pluralForm : singular}`;
}

function cardName(cardId: CardId | undefined): string | null {
    if (!cardId) return null;
    try {
        return getCard(cardId).nameFr;
    } catch {
        return null;
    }
}

/** Contexte de nommage dérivé de la vue publique (jamais d'une main secrète). */
export function feedContextFromView(view: PlayerView | null | undefined): SkullKingFeedContext {
    if (!view) return {};
    return {
        players: view.players.map((player) => ({ seat: player.seat, name: player.name })),
        ghostSeat: view.ghost?.seat ?? null,
    };
}

/** Nom lisible d'un siège à partir du seul contexte public. */
export function feedSeatName(
    context: SkullKingFeedContext,
    seat: number | null | undefined,
): string {
    if (seat === null || seat === undefined || !Number.isFinite(seat)) return "Un joueur";
    if (context.ghostSeat !== null && context.ghostSeat !== undefined && context.ghostSeat === seat) {
        return "Le Fantôme de Barbe-Grise";
    }
    const player = context.players?.find((entry) => entry.seat === seat);
    if (player && player.name.trim().length > 0) return player.name;
    return `Siège ${seat + 1}`;
}

function resolveContext(view: PlayerView, context: SkullKingFeedContext): SkullKingFeedContext {
    const hasPlayers = Boolean(context.players && context.players.length > 0);
    return {
        players: hasPlayers ? context.players : view.players.map((p) => ({ seat: p.seat, name: p.name })),
        ghostSeat: context.ghostSeat !== undefined ? context.ghostSeat : (view.ghost?.seat ?? null),
    };
}

function cardPlayText(event: GameEvent, seatLabel: string): string {
    const base = cardName(event.cardId) ?? "une carte";
    const details: string[] = [];
    if (event.tigress === "pirate") details.push("Pirate");
    else if (event.tigress === "escape") details.push("en Fuite");
    if (event.zeroFourteen === 0 || event.zeroFourteen === 14) {
        details.push(String(event.zeroFourteen));
    }
    if (event.wildSuit === "G" || event.wildSuit === "Y" || event.wildSuit === "B") {
        details.push(`couleur ${suitLabelFr(event.wildSuit as StandardSuit)}`);
    }
    if (event.isExtraVolley) details.push("Dernière Salve");
    const suffix = details.length > 0 ? ` (${details.join(", ")})` : "";
    return `${seatLabel} joue ${base}${suffix}.`;
}

/**
 * Traduit un événement public du moteur en brouillons d'entrées.
 * Ne lit que les champs publics de l'événement (mise non révélée, main,
 * posture cachée et carte forcée ne sont jamais exposées).
 */
export function describeGameEvent(
    event: GameEvent,
    context: SkullKingFeedContext = {},
): SkullKingFeedDraft[] {
    switch (event.type) {
        case "GAME_STARTED": {
            const round = event.round ?? 1;
            return [draft("system", "accent", `La partie commence — manche ${round}.`)];
        }
        case "ROUND_STARTED": {
            const round = event.round ?? 1;
            const cards = event.cardsDealt ?? 0;
            const leaderSeat = event.roundLeaderSeat;
            const leader =
                leaderSeat !== undefined && leaderSeat !== null
                    ? `, ${feedSeatName(context, leaderSeat)} entame`
                    : "";
            const dealt = cards > 1 ? "distribuées" : "distribuée";
            return [
                draft(
                    "round",
                    "accent",
                    `Manche ${round} : ${plural(cards, "carte")} ${dealt} à chaque joueur${leader}.`,
                ),
            ];
        }
        case "BID_SUBMITTED":
            return [
                draft("bid", "neutral", `${feedSeatName(context, event.seat)} a posé sa mise.`),
            ];
        case "BIDS_REVEALED": {
            const bids = Array.isArray(event.bids)
                ? [...event.bids].sort((a, b) => a.seat - b.seat)
                : [];
            if (bids.length === 0) {
                return [draft("bid", "accent", "Les mises sont révélées.")];
            }
            return bids.map((bid) =>
                draft(
                    "bid",
                    "accent",
                    `${feedSeatName(context, bid.seat)} : mise ${bid.bid}.`,
                ),
            );
        }
        case "STANCE_CHOSEN": {
            const name = feedSeatName(context, event.seat);
            if (event.stance === "grapeshot" || event.stance === "cannonball") {
                return [draft("stance", "info", `${name} choisit ${STANCE_LABELS[event.stance]}.`)];
            }
            return [draft("stance", "neutral", `${name} a choisi sa posture en secret.`)];
        }
        case "CARD_PLAYED":
            return [draft("card", "info", cardPlayText(event, feedSeatName(context, event.seat)))];
        case "TRICK_RESOLVED": {
            if (event.destroyed) {
                return [draft("trick", "danger", "La Tortue Colossale de Moon détruit le pli.")];
            }
            if (event.discarded) {
                return [draft("trick", "warn", "Le pli est écarté.")];
            }
            if (event.winnerSeat !== null && event.winnerSeat !== undefined) {
                const index =
                    event.trickIndex !== undefined && Number.isFinite(event.trickIndex)
                        ? ` ${event.trickIndex + 1}`
                        : "";
                return [
                    draft(
                        "trick",
                        "good",
                        `${feedSeatName(context, event.winnerSeat)} remporte le pli${index}.`,
                    ),
                ];
            }
            return [draft("trick", "neutral", "Pli résolu sans vainqueur.")];
        }
        case "POWER_USED": {
            const name = feedSeatName(context, event.seat);
            const label = event.power ? POWER_LABELS[event.power] : undefined;
            return [
                draft(
                    "power",
                    "accent",
                    label ? `${name} active le pouvoir de ${label}.` : `${name} active un pouvoir de pirate.`,
                ),
            ];
        }
        case "POWER_DECLINED":
            return [
                draft("power", "neutral", `${feedSeatName(context, event.seat)} passe son pouvoir.`),
            ];
        case "FORCED_CARD_SET":
            return [
                draft(
                    "power",
                    "warn",
                    `${feedSeatName(context, event.targetSeat)} devra jouer la carte forcée par Mamie Voudou au prochain pli.`,
                ),
            ];
        case "PEEKED":
            return [
                draft(
                    "power",
                    "neutral",
                    `${feedSeatName(context, event.seat)} consulte la pioche en privé.`,
                ),
            ];
        case "ROUND_SCORED": {
            const round = event.round;
            return [
                draft(
                    "score",
                    "accent",
                    round !== undefined && round !== null
                        ? `Manche ${round} terminée — décompte des points.`
                        : "Manche terminée — décompte des points.",
                ),
            ];
        }
        case "GAME_ENDED": {
            const seats = Array.isArray(event.winnerSeats)
                ? [...new Set(event.winnerSeats)].sort((a, b) => a - b)
                : [];
            const names = seats.map((seat) => feedSeatName(context, seat));
            if (names.length === 0) return [draft("end", "accent", "Partie terminée.")];
            if (names.length === 1) {
                return [draft("end", "good", `${names[0]} remporte la partie !`)];
            }
            return [draft("end", "good", `Victoire partagée : ${names.join(", ")} !`)];
        }
        case "GAME_ABORTED":
            return [draft("end", "danger", "Partie annulée.")];
        case "REMATCH_STARTED":
            return [draft("system", "accent", "La revanche commence !")];
        default:
            return [];
    }
}

function toBatch(
    drafts: readonly SkullKingFeedDraft[],
    startSeq: number,
    at?: number,
): SkullKingFeedBatch {
    const safeStart = Number.isFinite(startSeq) ? Math.max(0, Math.floor(startSeq)) : 0;
    const hasAt = at !== undefined && Number.isFinite(at);
    const entries = drafts.map((item, index): SkullKingFeedEntry => {
        const entry: SkullKingFeedEntry = {
            id: `${item.kind}-${safeStart + index + 1}`,
            kind: item.kind,
            tone: item.tone,
            text: item.text,
        };
        if (hasAt) entry.at = at;
        return entry;
    });
    return { entries, nextSeq: safeStart + entries.length };
}

/** Entrées datées/idées d'un événement public. */
export function feedEntriesForEvent(
    event: GameEvent,
    context: SkullKingFeedContext = {},
    startSeq = 0,
    at?: number,
): SkullKingFeedBatch {
    return toBatch(describeGameEvent(event, context), startSeq, at);
}

function scoreDraft(
    breakdown: RoundScoreBreakdown,
    context: SkullKingFeedContext,
): SkullKingFeedDraft {
    const name = feedSeatName(context, breakdown.seat);
    const total = Number.isFinite(breakdown.total) ? breakdown.total : 0;
    const sign = total > 0 ? `+${total}` : String(total);
    const outcome =
        breakdown.outcome === "exact"
            ? "mise tenue"
            : breakdown.outcome === "glancing"
              ? "mise à moitié"
              : "mise manquée";
    const tone: SkullKingFeedTone = total > 0 ? "good" : total < 0 ? "warn" : "neutral";
    return draft(
        "score",
        tone,
        `${name} : ${sign} ${Math.abs(total) > 1 ? "points" : "point"} (mise ${breakdown.bid}, ${plural(breakdown.tricksWon, "pli")}, ${outcome}).`,
    );
}

/**
 * Entrées dérivées des transitions de vue (score public, entrée en jeu,
 * début des plis). Ne lit jamais la main, la pioche, les mises masquées ni
 * les cartes forcées.
 */
export function viewFeedEntries(
    view: PlayerView,
    previous: PlayerView | null,
    context: SkullKingFeedContext = {},
    startSeq = 0,
    at?: number,
): SkullKingFeedBatch {
    const resolved = resolveContext(view, context);
    const drafts: SkullKingFeedDraft[] = [];

    if (!previous) {
        drafts.push(
            draft(
                "system",
                "info",
                `Partie en cours : manche ${view.round}/${view.totalRounds} — ${phaseNominalLabel(view.phase)}.`,
            ),
        );
        return toBatch(drafts, startSeq, at);
    }

    if (
        view.phase === "TRICK_PLAY" &&
        previous.phase === "BID_REVEAL" &&
        previous.round === view.round
    ) {
        const leaderSeat = view.trick?.leaderSeat ?? view.roundLeaderSeat;
        drafts.push(
            draft(
                "round",
                "info",
                `Les plis commencent — ${feedSeatName(resolved, leaderSeat)} entame.`,
            ),
        );
    }

    const scoreIsNew =
        view.phase === "ROUND_SCORING" &&
        Array.isArray(view.roundScore) &&
        view.roundScore.length > 0 &&
        (previous.phase !== "ROUND_SCORING" ||
            previous.round !== view.round ||
            !previous.roundScore ||
            previous.roundScore.length === 0);

    if (scoreIsNew && view.roundScore) {
        for (const breakdown of [...view.roundScore].sort((a, b) => a.seat - b.seat)) {
            drafts.push(scoreDraft(breakdown, resolved));
        }
    }

    return toBatch(drafts, startSeq, at);
}

function lobbyLabel(player: SkullKingLobbyPlayerMessage): string {
    const name = player.name.trim();
    if (name.length > 0) return name;
    return player.isBot ? "Un bot" : "Un joueur";
}

/**
 * Entrées dérivées des changements du salon : arrivées, départs, ajout/retrait
 * de bot, absence remplacée par un bot et reprise de siège.
 */
export function lobbyFeedEntries(
    players: readonly SkullKingLobbyPlayerMessage[],
    previous: readonly SkullKingLobbyPlayerMessage[] | null,
    startSeq = 0,
    at?: number,
): SkullKingFeedBatch {
    if (!previous) return { entries: [], nextSeq: startSeq };

    const drafts: SkullKingFeedDraft[] = [];
    const previousById = new Map(previous.map((player) => [player.id, player]));
    const nextIds = new Set(players.map((player) => player.id));

    for (const player of players) {
        const name = lobbyLabel(player);
        const before = previousById.get(player.id);
        if (!before) {
            drafts.push(
                player.isBot
                    ? draft("lobby", "neutral", `Bot ajouté : ${name}.`)
                    : draft("lobby", "info", `${name} rejoint le salon.`),
            );
            continue;
        }
        if (!before.left && player.left) {
            drafts.push(
                draft("lobby", "warn", `${name} quitte la partie : un bot joue à sa place.`),
            );
            continue;
        }
        if (!before.absent && player.absent) {
            drafts.push(draft("lobby", "warn", `${name} est absent : un bot joue à sa place.`));
            continue;
        }
        if (before.absent && !player.absent && !player.left) {
            drafts.push(draft("lobby", "good", `${name} reprend sa place.`));
        }
    }

    for (const player of previous) {
        if (nextIds.has(player.id)) continue;
        const name = lobbyLabel(player);
        drafts.push(
            player.isBot
                ? draft("lobby", "neutral", `Bot retiré : ${name}.`)
                : draft("lobby", "neutral", `${name} quitte le salon.`),
        );
    }

    return toBatch(drafts, startSeq, at);
}

/** Fusionne, déduplique par identifiant et borne le fil (ordre chronologique). */
export function mergeFeedEntries(
    existing: readonly SkullKingFeedEntry[],
    incoming: readonly SkullKingFeedEntry[],
    max = SKULL_KING_FEED_MAX,
): SkullKingFeedEntry[] {
    const seen = new Set<string>();
    const merged: SkullKingFeedEntry[] = [];
    for (const entry of [...existing, ...incoming]) {
        if (!entry || typeof entry.id !== "string" || entry.id.length === 0) continue;
        if (seen.has(entry.id)) continue;
        seen.add(entry.id);
        merged.push(entry);
    }
    const limit = Number.isFinite(max) && max > 0 ? Math.floor(max) : SKULL_KING_FEED_MAX;
    return merged.length > limit ? merged.slice(merged.length - limit) : merged;
}
