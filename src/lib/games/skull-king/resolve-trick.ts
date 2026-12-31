/**
 * Skull King — résolution pure d'un pli (§1.8 du plan).
 * Aucune I/O, aucun état : prend les cartes jouées dans l'ordre + la couleur
 * demandée + l'éventuelle cible de Supplice de la planche, retourne le gagnant,
 * les cartes retirées/détruites et l'entameur suivant (avant pouvoir de Rosie).
 */

import { getCard, STANDARD_SUITS, type CardDef, type CardId, type StandardSuit, type Suit } from "./catalog";
import { SkullKingError, type LootAlliance, type RemovedReason, type ResolvedPlay, type TrickPlay } from "./types";

export type PlayRole = "escape" | "pirate" | "mermaid" | "skullKing" | "second" | "numbered" | "creature" | "other";

export interface ResolveTrickInput {
    plays: readonly TrickPlay[];
    demandedSuit: Suit | null;
    /** Cible choisie par le joueur de Supplice de la planche (requise si un Pirate standard est présent). */
    plankTargetCardId?: CardId | null;
}

export interface ResolveTrickResult {
    plays: ResolvedPlay[];
    winnerSeat: number | null;
    winningPlayIndex: number | null;
    destroyed: boolean;
    discarded: boolean;
    nextLeaderSeat: number;
    davySeat: number | null;
    davyDestroyedCardIds: CardId[];
    removedPirateCardIds: CardId[];
    activeCreature: "kraken" | "whale" | "stingray" | null;
    lootAlliances: LootAlliance[];
}

interface PlayInfo {
    index: number;
    play: TrickPlay;
    card: CardDef;
    role: PlayRole;
    isNumberLike: boolean;
    numericValue: number | null;
    suit: Suit | null;
}

function isStandardSuit(value: unknown): value is StandardSuit {
    return typeof value === "string" && (STANDARD_SUITS as readonly string[]).includes(value);
}

/** Rôle effectif d'une carte jouée (Tigresse et 15 joker résolus par déclaration). */
export function getPlayRole(play: TrickPlay): PlayRole {
    const card = getCard(play.cardId);
    if (card.isWild15 || card.kind === "number") return "numbered";
    if (card.isTigress) {
        if (play.tigress === "pirate") return "pirate";
        if (play.tigress === "escape") return "escape";
        throw new SkullKingError("MISSING_DECLARATION", "Tigresse jouée sans déclaration Pirate/Fuite.");
    }
    if (card.isSecond) return "second";
    if (card.isPirate) return "pirate";
    if (card.isMermaid) return "mermaid";
    if (card.isSkullKing) return "skullKing";
    if (card.isCreature) return "creature";
    if (card.isEscape || card.isLoot) return "escape";
    return "other";
}

/** Valeur numérique effective (0/14 déclaré, 15 joker = 15), sinon null. */
export function getNumericValue(play: TrickPlay): number | null {
    const card = getCard(play.cardId);
    if (card.isWild15) return 15;
    if (card.kind !== "number") return null;
    if (card.isZeroFourteen) {
        if (play.zeroFourteen !== 0 && play.zeroFourteen !== 14) {
            throw new SkullKingError("MISSING_DECLARATION", "0/14 joué sans déclaration 0 ou 14.");
        }
        return play.zeroFourteen;
    }
    return card.rank;
}

function buildPlayInfo(play: TrickPlay, index: number, demandedSuit: Suit | null): PlayInfo {
    const card = getCard(play.cardId);
    if (card.isTigress && play.tigress !== "pirate" && play.tigress !== "escape") {
        throw new SkullKingError("MISSING_DECLARATION", "Tigresse jouée sans déclaration Pirate/Fuite.");
    }
    if (card.isZeroFourteen && play.zeroFourteen !== 0 && play.zeroFourteen !== 14) {
        throw new SkullKingError("MISSING_DECLARATION", "0/14 joué sans déclaration 0 ou 14.");
    }
    if (card.isWild15) {
        if (play.wildSuit !== undefined && !isStandardSuit(play.wildSuit)) {
            throw new SkullKingError("INVALID_DECLARATION", "15 joker : couleur standard invalide.");
        }
        if (demandedSuit === null && !isStandardSuit(play.wildSuit)) {
            throw new SkullKingError("MISSING_DECLARATION", "15 joker en tête : couleur jaune/violet/vert requise.");
        }
    }
    const role = getPlayRole(play);
    const numericValue = getNumericValue(play);
    const isNumberLike = role === "numbered";
    let suit: Suit | null = null;
    if (card.kind === "number") {
        suit = card.suit;
    } else if (card.isWild15) {
        if (demandedSuit === null) suit = play.wildSuit ?? null;
        else if (demandedSuit === "K") suit = null;
        else suit = demandedSuit;
    }
    return { index, play, card, role, isNumberLike, numericValue, suit };
}

/**
 * Classement normal (§1.6/§1.8 étape 7) sur une liste d'index candidats.
 * Retourne l'index du pli gagnant, ou null si aucun candidat ne peut gagner.
 */
function resolveNormalIndex(candidates: readonly PlayInfo[], demandedSuit: Suit | null): number | null {
    const eligible = candidates.filter((info) => info.role !== "other" && info.role !== "creature");
    if (eligible.length === 0) return null;

    const allEscapes = eligible.every((info) => info.role === "escape");
    if (allEscapes) {
        return eligible.reduce((best, current) => (current.index < best.index ? current : best)).index;
    }

    const nonEscapes = eligible.filter((info) => info.role !== "escape");
    if (nonEscapes.length === 0) return null;

    const pickFirst = (roles: readonly PlayRole[]): PlayInfo | null => {
        const matches = nonEscapes
            .filter((info) => roles.includes(info.role))
            .sort((a, b) => a.index - b.index);
        return matches.length > 0 ? matches[0] : null;
    };

    const skullKings = nonEscapes.filter((info) => info.role === "skullKing");
    const mermaids = nonEscapes.filter((info) => info.role === "mermaid");
    const seconds = nonEscapes.filter((info) => info.role === "second");
    const pirates = nonEscapes.filter((info) => info.role === "pirate");

    if (skullKings.length > 0) {
        // Cycle : Pirate + Sirène + Skull King => la Sirène (première jouée) gagne toujours.
        if (mermaids.length > 0) return pickFirst(["mermaid"])!.index;
        return skullKings.sort((a, b) => a.index - b.index)[0].index;
    }

    if (mermaids.length > 0) {
        // Sirène perd contre Pirate ; gagne contre Skull King / Second / numérotées.
        // Décision SigilOS : Sirène + Pirate + Second (cycle à 3) => la Sirène gagne.
        if (pirates.length > 0 && seconds.length === 0) return pickFirst(["pirate"])!.index;
        return pickFirst(["mermaid"])!.index;
    }

    if (seconds.length > 0) return pickFirst(["second"])!.index;
    if (pirates.length > 0) return pickFirst(["pirate"])!.index;

    const numbered = nonEscapes.filter((info) => info.role === "numbered" && info.numericValue !== null);
    if (numbered.length === 0) return null;

    const categoryOf = (info: PlayInfo): number => {
        const isBlack = info.suit === "K";
        if (isBlack) return 3; // atout noir
        if (demandedSuit !== null && demandedSuit !== "K" && info.suit === demandedSuit) return 2;
        return 1;
    };

    let best = numbered[0];
    let bestCat = categoryOf(best);
    let bestValue = best.numericValue!;
    for (let i = 1; i < numbered.length; i++) {
        const candidate = numbered[i];
        const cat = categoryOf(candidate);
        const value = candidate.numericValue!;
        const better =
            cat > bestCat ||
            (cat === bestCat && value > bestValue) ||
            // Égalité de rang/catégorie : la première jouée l'emporte (index plus petit).
            false;
        if (better) {
            best = candidate;
            bestCat = cat;
            bestValue = value;
        }
    }
    return best.index;
}

/**
 * Gagnant hypothétique d'un pli sans les Créatures marines (ou sans la Créature
 * active) : sert à désigner l'entameur après Kraken, ou après une Baleine/Raie
 * qui n'a laissé aucune carte numérotée. `ignoreRemovals` permet d'ignorer les
 * retraits provoqués par la Créature active elle-même (effet annulé).
 */
function hypotheticalWinnerSeat(
    infos: readonly PlayInfo[],
    outPlays: readonly ResolvedPlay[],
    demandedSuit: Suit | null,
    ignoreRemovals: readonly RemovedReason[] = [],
): number | null {
    const candidates = infos.filter((info) => {
        if (info.role === "creature") return false;
        const removed = outPlays[info.index].removed;
        if (removed === null) return true;
        return ignoreRemovals.includes(removed);
    });
    const winnerIndex = resolveNormalIndex(candidates, demandedSuit);
    return winnerIndex === null ? null : infos[winnerIndex].play.seat;
}

/**
 * Résout un pli complet. Ne mute jamais l'entrée.
 * Décisions §1.10 appliquées : ordre Davy > Créatures (dernière jouée) > Planche
 * > classement ; Kraken + Baleine => entameur = gagnant sans les deux ; Baleine
 * ou Raie seule sans numérotée => l'entameur suivant est le gagnant
 * hypothétique sans la Créature (règle officielle du livret), avec repli sur le
 * joueur de la Créature ; Davy sans carte gagnante => l'entameur initial du pli
 * relance ; Davy crédite les Créatures même si le pli est écarté.
 */
export function resolveTrick(input: ResolveTrickInput): ResolveTrickResult {
    if (!Array.isArray(input.plays) || input.plays.length === 0) {
        throw new SkullKingError("TRICK_NOT_READY", "Résolution impossible : aucun pli joué.");
    }
    const seenCards = new Set<CardId>();
    for (const play of input.plays) {
        if (!Number.isInteger(play.seat) || play.seat < 0) {
            throw new SkullKingError("INVALID_TARGET", "Siège de carte invalide dans le pli.");
        }
        if (seenCards.has(play.cardId)) {
            throw new SkullKingError("INVALID_CARD", `Carte jouée deux fois dans le même pli : ${play.cardId}.`);
        }
        seenCards.add(play.cardId);
    }

    const infos = input.plays.map((play, index) => buildPlayInfo(play, index, input.demandedSuit));
    const outPlays: ResolvedPlay[] = input.plays.map((play) => ({ ...play, removed: null }));
    const removePlay = (index: number, reason: RemovedReason): void => {
        if (outPlays[index].removed === null) outPlays[index].removed = reason;
    };

    const walkPlankInfo = infos.find((info) => info.card.id === "X_WALK_PLANK") ?? null;
    const standardPirateInfos = infos.filter((info) => info.card.isStandardPirate);
    if (input.plankTargetCardId != null) {
        if (!walkPlankInfo) {
            throw new SkullKingError("INVALID_TARGET", "Cible de Planche fournie sans carte Supplice de la planche.");
        }
        const target = infos.find((info) => info.play.cardId === input.plankTargetCardId);
        if (!target || !target.card.isStandardPirate) {
            throw new SkullKingError("INVALID_TARGET", "Cible de Planche invalide (Pirate standard attendu).");
        }
    }
    if (walkPlankInfo && standardPirateInfos.length > 0 && !input.plankTargetCardId) {
        throw new SkullKingError(
            "INVALID_TARGET",
            "Supplice de la planche : une cible Pirate standard doit être choisie.",
        );
    }

    const davyInfo = infos.find((info) => info.card.id === "X_DAVY_JONES") ?? null;
    const creatureInfos = infos.filter((info) => info.role === "creature");
    const davyDestroyedCardIds: CardId[] = [];
    let davySeat: number | null = null;
    let activeCreature: ResolveTrickResult["activeCreature"] = null;
    let destroyed = false;
    let discarded = false;
    let winnerIndex: number | null = null;
    let nextLeaderSeat = input.plays[0].seat;

    if (davyInfo) {
        davySeat = davyInfo.play.seat;
        removePlay(davyInfo.index, "davy");
        for (const creature of creatureInfos) {
            removePlay(creature.index, "davy");
            davyDestroyedCardIds.push(creature.play.cardId);
        }
    }

    // Étape 3 (§1.8) : effet de la dernière Créature marine jouée (Davy préalable
    // neutralise déjà toutes les Créatures). Les spéciales de la Baleine/Raie sont
    // retirées dès cette étape.
    let lastCreature: PlayInfo | null = null;
    if (!davyInfo && creatureInfos.length > 0) {
        lastCreature = creatureInfos[creatureInfos.length - 1];
        const family = lastCreature.card.family;
        activeCreature = family === "kraken" || family === "whale" || family === "stingray" ? family : null;
        if (activeCreature === "kraken") {
            destroyed = true;
        } else if (activeCreature === "whale" || activeCreature === "stingray") {
            const reason: RemovedReason = activeCreature === "whale" ? "whale" : "stingray";
            for (const info of infos) {
                if (!info.isNumberLike && outPlays[info.index].removed === null) {
                    removePlay(info.index, reason);
                }
            }
        }
    }

    // Étape 4 (§1.8) : Supplice de la planche retire le Pirate standard choisi,
    // avant de déterminer le gagnant ; une carte déjà détruite par une Créature
    // marine le reste (raison d'origine conservée, aucun retrait Planche).
    const removedPirateCardIds: CardId[] = [];
    if (walkPlankInfo && input.plankTargetCardId) {
        const target = infos.find((info) => info.play.cardId === input.plankTargetCardId);
        if (target && outPlays[target.index].removed === null) {
            outPlays[target.index].removed = "plank";
            removedPirateCardIds.push(target.play.cardId);
        }
    }

    if (!davyInfo && activeCreature === "kraken" && lastCreature) {
        winnerIndex = null;
        const hypothetical = hypotheticalWinnerSeat(infos, outPlays, input.demandedSuit);
        nextLeaderSeat = hypothetical ?? lastCreature.play.seat;
    } else if (!davyInfo && (activeCreature === "whale" || activeCreature === "stingray") && lastCreature) {
        const numericCandidates = infos.filter(
            (info) => info.isNumberLike && outPlays[info.index].removed === null && info.numericValue !== null,
        );
        if (numericCandidates.length === 0) {
            discarded = true;
            winnerIndex = null;
            const reason: RemovedReason = activeCreature === "whale" ? "whale" : "stingray";
            const hypothetical = hypotheticalWinnerSeat(infos, outPlays, input.demandedSuit, [reason]);
            nextLeaderSeat = hypothetical ?? lastCreature.play.seat;
        } else {
            let best = numericCandidates[0];
            for (let i = 1; i < numericCandidates.length; i++) {
                const candidate = numericCandidates[i];
                const candValue = candidate.numericValue!;
                const bestValue = best.numericValue!;
                const isBetter =
                    activeCreature === "whale" ? candValue > bestValue : candValue < bestValue;
                // Égalité : la première jouée gagne (index plus petit, jamais remplacé).
                if (isBetter) best = candidate;
            }
            winnerIndex = best.index;
            nextLeaderSeat = best.play.seat;
        }
    } else {
        const remaining = infos.filter((info) => outPlays[info.index].removed === null);
        winnerIndex = resolveNormalIndex(remaining, input.demandedSuit);
        if (winnerIndex === null) {
            discarded = true;
            // Davy Jones sans carte gagnante (ou pli écarté) : l'entameur initial du pli relance.
            nextLeaderSeat = input.plays[0].seat;
        } else {
            nextLeaderSeat = infos[winnerIndex].play.seat;
        }
    }

    const winnerSeat = winnerIndex === null ? null : infos[winnerIndex].play.seat;
    const lootAlliances: LootAlliance[] = [];
    if (winnerSeat !== null) {
        for (const info of infos) {
            if (!info.card.isLoot) continue;
            if (outPlays[info.index].removed !== null) continue;
            if (info.play.seat === winnerSeat) continue;
            lootAlliances.push({ lootSeat: info.play.seat, winnerSeat });
        }
    }

    return {
        plays: outPlays,
        winnerSeat,
        winningPlayIndex: winnerIndex,
        destroyed,
        discarded,
        nextLeaderSeat,
        davySeat,
        davyDestroyedCardIds,
        removedPirateCardIds,
        activeCreature,
        lootAlliances,
    };
}
