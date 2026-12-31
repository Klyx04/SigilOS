import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
    chooseAdmiralAction,
    chooseAdmiralActionFromView,
    chooseCaptainAction,
    SKULL_KING_ADMIRAL_MAX_ROLLOUTS,
} from "@/lib/games/skull-king/bots";
import { applyAction, createGame } from "@/lib/games/skull-king/reducer";
import { createSeededRng, type Rng } from "@/lib/games/skull-king/rng";
import { getLegalActions } from "@/lib/games/skull-king/legal-moves";
import type {
    GameState,
    SkullKingAction,
    SkullKingConfig,
    Stance,
} from "@/lib/games/skull-king/types";
import { serializeViewFor, viewFor } from "@/lib/games/skull-king/view";
import {
    SKULL_KING_BOT_LEVEL_OPTIONS,
    SKULL_KING_BOT_LEVEL_COPY,
} from "@/lib/games/skull-king/lobby-copy";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import { SkullKingLobbyRoom } from "@/components/games/skull-king/SkullKingLobby";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

function players(count: number) {
    return Array.from({ length: count }, (_, index) => ({
        id: `p${index}`,
        name: `Joueur ${index}`,
    }));
}

function customGame(opts: {
    hands: string[][];
    config?: Partial<SkullKingConfig>;
    seed?: string;
    roundLeaderSeat?: number;
}): { state: GameState; rng: Rng } {
    const rng = createSeededRng(opts.seed ?? "custom");
    let state = createGame({
        players: players(opts.hands.length),
        config: opts.config,
        rng,
    });
    state = applyAction(state, { type: "START_GAME", playerId: state.hostPlayerId }, rng);
    state.round = 1;
    state.cardsDealt = opts.hands[0].length;
    state.roundTricks = [];
    state.tricksCompleted = 0;
    state.trick = null;
    state.turnSeat = null;
    state.skipFinalTrickSeats = [];
    state.forcedCards = {};
    state.peeksBySeat = {};
    state.pendingAbility = null;
    state.pendingNextLeaderSeat = null;
    state.lastResolution = null;
    state.roundScore = null;
    state.roundLeaderSeat = opts.roundLeaderSeat ?? 0;
    state.players.forEach((player, index) => {
        player.hand = [...(opts.hands[index] ?? [])];
        player.bid = null;
        player.bidSubmitted = false;
        player.tricksWon = 0;
        player.rascalBet = null;
        player.stance = null;
        player.stanceChosen = false;
        player.harryAdjusted = false;
    });
    if (state.ghost) {
        state.ghost.hand = [];
        state.ghost.tricksWon = 0;
    }
    state.drawPile = [];
    state.discardPile = [];
    state.bidsRevealed = false;
    state.phase = "BIDDING";
    return { state, rng };
}

function submitBids(state: GameState, rng: Rng, bids: number[]): GameState {
    let current = state;
    bids.forEach((bid, index) => {
        current = applyAction(current, { type: "SUBMIT_BID", playerId: `p${index}`, bid }, rng);
    });
    return current;
}

function startTricks(state: GameState, rng: Rng, stances?: Stance[]): GameState {
    let current = state;
    if (current.config.scoringMode === "rascal" && current.config.cannonball) {
        current.players.forEach((player, index) => {
            current = applyAction(
                current,
                {
                    type: "CHOOSE_STANCE",
                    playerId: player.id,
                    stance: stances?.[index] ?? "grapeshot",
                },
                rng,
            );
        });
        return current;
    }
    return applyAction(current, { type: "BEGIN_TRICKS", playerId: current.hostPlayerId }, rng);
}

function prepareRound(
    opts: Parameters<typeof customGame>[0] & { bids: number[] },
): { state: GameState; rng: Rng } {
    const { state, rng } = customGame(opts);
    const withBids = submitBids(state, rng, opts.bids);
    return { state: startTricks(withBids, rng), rng };
}

function signature(action: SkullKingAction | null): string {
    if (!action) return "null";
    const record = action as unknown as Record<string, unknown>;
    const keys = Object.keys(record)
        .filter((key) => key !== "actionId" && key !== "expectedVersion")
        .sort();
    return JSON.stringify(keys.map((key) => [key, record[key]]));
}

function expectLegal(state: GameState, playerId: string, action: SkullKingAction | null) {
    expect(action).not.toBeNull();
    const legal = getLegalActions(state, playerId).map(signature);
    expect(legal).toContain(signature(action));
}

function leadState(config?: Partial<SkullKingConfig>) {
    const prepared = prepareRound({
        hands: [
            ["G14", "G02", "X_TIGER"],
            ["G11", "G04", "Y05"],
            ["G10", "G03", "B06"],
        ],
        bids: [1, 0, 0],
        roundLeaderSeat: 2,
        config,
    });
    const afterLead = applyAction(
        prepared.state,
        { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
        prepared.rng,
    );
    return { state: afterLead, rng: prepared.rng };
}

describe("Skull King — bot Amiral (Monte-Carlo borné, vue filtrée)", () => {
    it("est déterministe avec le RNG injecté sur la mise, le jeu et un pouvoir", () => {
        const bidding = customGame({
            hands: [
                ["G14", "K13", "G02"],
                ["G05", "G06", "G07"],
                ["G08", "G09", "G10"],
            ],
        });
        const bidView = viewFor(bidding.state, "p0");
        const bidA = chooseAdmiralActionFromView(bidView, createSeededRng("amiral-bid"));
        const bidB = chooseAdmiralActionFromView(bidView, createSeededRng("amiral-bid"));
        expect(signature(bidA)).toBe(signature(bidB));
        expectLegal(bidding.state, "p0", bidA);

        const play = leadState();
        const playView = viewFor(play.state, "p0");
        const playA = chooseAdmiralActionFromView(playView, createSeededRng("amiral-play"));
        const playB = chooseAdmiralActionFromView(playView, createSeededRng("amiral-play"));
        expect(signature(playA)).toBe(signature(playB));
        expectLegal(play.state, "p0", playA);

        const offer = prepareRound({
            hands: [
                ["P_ROSIE", "G07"],
                ["G01", "G08"],
                ["G02", "G09"],
            ],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        let ability = applyAction(
            offer.state,
            { type: "PLAY_CARD", playerId: "p0", cardId: "P_ROSIE" },
            offer.rng,
        );
        ability = applyAction(
            ability,
            { type: "PLAY_CARD", playerId: "p1", cardId: "G01" },
            offer.rng,
        );
        ability = applyAction(
            ability,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G02" },
            offer.rng,
        );
        ability = applyAction(ability, { type: "RESOLVE_TRICK", playerId: "p0" }, offer.rng);
        expect(ability.phase).toBe("ABILITY_PENDING");
        const abilityView = viewFor(ability, "p0");
        const abilityA = chooseAdmiralActionFromView(
            abilityView,
            createSeededRng("amiral-ability"),
        );
        const abilityB = chooseAdmiralActionFromView(
            abilityView,
            createSeededRng("amiral-ability"),
        );
        expect(signature(abilityA)).toBe(signature(abilityB));
        expectLegal(ability, "p0", abilityA);
    });

    it("choisit toujours une action légale sur des vues variées (mise, stance, pli, pouvoir, score)", () => {
        const bidding = customGame({
            hands: [["G14"], ["G05"], ["G07"]],
        });
        expectLegal(
            bidding.state,
            "p0",
            chooseAdmiralAction(bidding.state, "p0", createSeededRng("legal-bid")),
        );

        const cannonball = customGame({
            hands: [["G14", "G02"], ["G11", "G04"], ["G10", "G03"]],
            config: { scoringMode: "rascal", cannonball: true },
        });
        const reveal = submitBids(cannonball.state, cannonball.rng, [1, 0, 0]);
        expect(reveal.phase).toBe("BID_REVEAL");
        expectLegal(
            reveal,
            "p0",
            chooseAdmiralAction(reveal, "p0", createSeededRng("legal-stance")),
        );

        const play = leadState();
        expectLegal(
            play.state,
            "p0",
            chooseAdmiralAction(play.state, "p0", createSeededRng("legal-play")),
        );

        const offer = prepareRound({
            hands: [
                ["P_ROSIE", "G07"],
                ["G01", "G08"],
                ["G02", "G09"],
            ],
            bids: [1, 0, 0],
            config: { piratePowers: true },
        });
        let ability = applyAction(
            offer.state,
            { type: "PLAY_CARD", playerId: "p0", cardId: "P_ROSIE" },
            offer.rng,
        );
        ability = applyAction(
            ability,
            { type: "PLAY_CARD", playerId: "p1", cardId: "G01" },
            offer.rng,
        );
        ability = applyAction(
            ability,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G02" },
            offer.rng,
        );
        ability = applyAction(ability, { type: "RESOLVE_TRICK", playerId: "p0" }, offer.rng);
        expectLegal(
            ability,
            "p0",
            chooseAdmiralAction(ability, "p0", createSeededRng("legal-ability")),
        );

        const round = prepareRound({
            hands: [["G14"], ["G05"], ["G07"]],
            bids: [1, 0, 0],
        });
        let scoring = applyAction(
            round.state,
            { type: "PLAY_CARD", playerId: "p0", cardId: "G14" },
            round.rng,
        );
        scoring = applyAction(scoring, { type: "PLAY_CARD", playerId: "p1", cardId: "G05" }, round.rng);
        scoring = applyAction(scoring, { type: "PLAY_CARD", playerId: "p2", cardId: "G07" }, round.rng);
        scoring = applyAction(scoring, { type: "RESOLVE_TRICK", playerId: "p0" }, round.rng);
        expect(scoring.phase).toBe("ROUND_SCORING");
        expectLegal(
            scoring,
            "p0",
            chooseAdmiralAction(scoring, "p0", createSeededRng("legal-score")),
        );
    });

    it("n'utilise aucune information cachée : même vue filtrée, même décision", () => {
        const first = leadState();
        const second = prepareRound({
            hands: [
                ["G14", "G02", "X_TIGER"],
                ["G05", "G06", "Y07"],
                ["G10", "G09", "B04"],
            ],
            bids: [1, 0, 0],
            roundLeaderSeat: 2,
        });
        const secondAfterLead = applyAction(
            second.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
            second.rng,
        );
        // Les vues du joueur p0 sont identiques (mêmes cartes publiques, mêmes comptes de mains).
        expect(serializeViewFor(first.state, "p0")).toBe(
            serializeViewFor(secondAfterLead, "p0"),
        );
        const decisionA = chooseAdmiralAction(
            first.state,
            "p0",
            createSeededRng("hidden-info"),
        );
        const decisionB = chooseAdmiralAction(
            secondAfterLead,
            "p0",
            createSeededRng("hidden-info"),
        );
        expect(signature(decisionA)).toBe(signature(decisionB));

        // La fonction de décision par vue ne reçoit que la vue filtrée.
        const fromView = chooseAdmiralActionFromView(
            viewFor(first.state, "p0"),
            createSeededRng("hidden-info"),
        );
        expect(signature(fromView)).toBe(signature(decisionA));
    });

    it("borne les rollouts via le budget et retombe proprement sur le repli Capitaine", () => {
        const play = leadState();
        const view = viewFor(play.state, "p0");
        let rollouts = 0;
        const capped = chooseAdmiralActionFromView(view, createSeededRng("budget"), {
            maxRollouts: 12,
            onRollout: () => {
                rollouts += 1;
            },
        });
        expect(rollouts).toBeGreaterThan(0);
        expect(rollouts).toBeLessThanOrEqual(12);
        expectLegal(play.state, "p0", capped);

        let zeroRollouts = 0;
        const fallbackZero = chooseAdmiralActionFromView(view, createSeededRng("budget"), {
            maxRollouts: 0,
            onRollout: () => {
                zeroRollouts += 1;
            },
        });
        expect(zeroRollouts).toBe(0);
        expectLegal(play.state, "p0", fallbackZero);
        expect(signature(fallbackZero)).toBe(
            signature(chooseCaptainAction(play.state, "p0", createSeededRng("cap-fallback"))),
        );

        let tinyRollouts = 0;
        const fallbackTiny = chooseAdmiralAction(play.state, "p0", createSeededRng("budget"), {
            maxRollouts: 1,
            onRollout: () => {
                tinyRollouts += 1;
            },
        });
        expect(tinyRollouts).toBe(0);
        expectLegal(play.state, "p0", fallbackTiny);
        expect(SKULL_KING_ADMIRAL_MAX_ROLLOUTS).toBeGreaterThanOrEqual(12);
    });

    it("ne plante pas sans vue joueur ni action légale et choisit un pli gagnant quand il faut", () => {
        const bidding = customGame({
            hands: [["G14"], ["G05"], ["G07"]],
        });
        const spectatorView = viewFor(bidding.state, null);
        expect(
            chooseAdmiralActionFromView(spectatorView, createSeededRng("spectator")),
        ).toBeNull();

        const needed = prepareRound({
            hands: [
                ["G14", "G02"],
                ["G11", "G04"],
                ["G10", "G03"],
            ],
            bids: [1, 0, 0],
            roundLeaderSeat: 2,
        });
        const afterLead = applyAction(
            needed.state,
            { type: "PLAY_CARD", playerId: "p2", cardId: "G10" },
            needed.rng,
        );
        const winning = chooseAdmiralAction(
            afterLead,
            "p0",
            createSeededRng("admiral-needs"),
        );
        expect(winning).toMatchObject({ type: "PLAY_CARD", playerId: "p0", cardId: "G14" });
    });

    it("le lobby propose les trois niveaux de bots non classés, dont Amiral", () => {
        expect(SKULL_KING_BOT_LEVEL_OPTIONS.map((option) => option.level)).toEqual([
            "mousse",
            "capitaine",
            "amiral",
        ]);
        expect(SKULL_KING_BOT_LEVEL_COPY.amiral.label).toContain("Amiral");
        expect(SKULL_KING_BOT_LEVEL_COPY.amiral.help).toContain("Jamais classé");

        const state: SkullKingStateMessage = {
            roomId: "SK-BOTS1",
            status: "LOBBY",
            view: null,
            lobby: {
                hostUserId: "u-host",
                players: [
                    {
                        id: "u-host",
                        name: "Hôte",
                        avatar: null,
                        isBot: false,
                        botLevel: null,
                        ready: true,
                        connected: true,
                        isHost: true,
                        absent: false,
                        left: false,
                    },
                    {
                        id: "bot-1",
                        name: "Amiral",
                        avatar: null,
                        isBot: true,
                        botLevel: "amiral",
                        ready: true,
                        connected: true,
                        isHost: false,
                        absent: false,
                        left: false,
                    },
                ],
                spectators: 0,
                config: {
                    includeAdvanced: false,
                    includeExtension: false,
                    scoringMode: "classic",
                    cannonball: false,
                    piratePowers: false,
                },
                tempo: "normal",
                maxPlayers: 8,
                canStart: true,
                you: {
                    userId: "u-host",
                    isHost: true,
                    isSpectator: false,
                    playerId: "u-host",
                    ready: true,
                },
            },
            timer: null,
            scoreConfirmations: [],
            serverTime: 1_700_000_000_000,
        };
        const html = renderToStaticMarkup(
            React.createElement(SkullKingLobbyRoom, {
                state,
                guildId: "g-1",
                busy: false,
                copied: false,
                linkCopied: false,
                onCopyCode: () => undefined,
                onCopyLink: () => undefined,
                onConfigUpdate: () => undefined,
                onTempoChange: () => undefined,
                onReady: () => undefined,
                onAddBot: () => undefined,
                onRemoveBot: () => undefined,
                onKick: () => undefined,
                onStart: () => undefined,
                onLeave: () => undefined,
            }),
        );
        expect(html).toContain("Amiral (expert)");
        expect(html).toContain("Bot Amiral");
        expect(html).toContain("Ajouter un bot (non classé)");
        expect(html).toContain(SKULL_KING_BOT_LEVEL_COPY.amiral.help);
    });

    it("le salon et le schéma d'ajout de bot câblent réellement le niveau Amiral", () => {
        const room = read("src/server/games/SkullKing/SkullKingRoom.ts");
        const manager = read("src/server/games/SkullKing/SkullKingManager.ts");
        expect(room).toContain("chooseAdmiralAction");
        expect(room).toContain('amiral: "Amiral"');
        expect(manager).toContain('z.enum(["mousse", "capitaine", "amiral"])');
    });
});
