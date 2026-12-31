// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    buildScoreboard,
    formatSignedScore,
    scoreboardCellLabel,
    scoreboardRowLabel,
} from "@/lib/games/skull-king/scoreboard";
import type {
    BonusLine,
    RoundHistoryEntry,
    RoundScoreBreakdown,
    SkullKingConfig,
} from "@/lib/games/skull-king/types";
import type { PlayerPublicView, PlayerView } from "@/lib/games/skull-king/view";
import type {
    SkullKingLobbyPlayerMessage,
    SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import { SkullKingScoreboard } from "@/components/games/skull-king/SkullKingScoreboard";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const socketMock = vi.hoisted(() => {
    type Handler = (...args: unknown[]) => void;
    const handlers = new Map<string, Set<Handler>>();
    const socket = {
        on(event: string, handler: Handler) {
            const set = handlers.get(event) ?? new Set<Handler>();
            set.add(handler);
            handlers.set(event, set);
            return socket;
        },
        emit() {
            return socket;
        },
        disconnect() {},
        removeAllListeners() {
            handlers.clear();
            return socket;
        },
    };
    return { socket, handlers };
});

vi.mock("socket.io-client", () => ({ io: () => socketMock.socket }));

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;

const CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function lobbyPlayer(
    id: string,
    name: string,
    seat: number,
    overrides: Partial<SkullKingLobbyPlayerMessage> = {},
): SkullKingLobbyPlayerMessage {
    return {
        id,
        name,
        avatar: null,
        isBot: false,
        botLevel: null,
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
        ...overrides,
    };
}

function publicPlayer(
    id: string,
    name: string,
    seat: number,
    overrides: Partial<PlayerPublicView> = {},
): PlayerPublicView {
    return {
        id,
        name,
        seat,
        isBot: false,
        handCount: 2,
        bid: null,
        bidSubmitted: true,
        tricksWon: 0,
        score: 0,
        hasForcedCard: false,
        rascalBet: null,
        stance: null,
        ...overrides,
    };
}

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    const view: PlayerView = {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: { ...CONFIG },
        hostPlayerId: "p1",
        round: 1,
        totalRounds: 10,
        cardsDealt: 2,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 66,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 2,
            hand: ["G01", "X_KRAKEN"],
            bid: 1,
            bidSubmitted: true,
            tricksWon: 0,
            score: 0,
            hasForcedCard: false,
            forcedCard: null,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            peekedCards: null,
        },
        players: [
            publicPlayer("p1", "Alice", 0, { bid: 1 }),
            publicPlayer("bot-1", "Mousse", 1, { isBot: true, bid: 0 }),
            publicPlayer("p2", "Barbe", 2, { bid: 2 }),
        ],
        ghost: null,
        trick: null,
        roundTricks: [],
        lastResolution: null,
        pendingAbility: null,
        roundScore: null,
        roundHistory: [],
        winnerSeats: null,
        winnerIds: null,
        ...overrides,
    };
    return view;
}

function breakdown(
    seat: number,
    overrides: Partial<RoundScoreBreakdown> = {},
): RoundScoreBreakdown {
    return {
        round: 1,
        seat,
        bid: 1,
        tricksWon: 1,
        cardsDealt: 1,
        scoringMode: "classic",
        stance: "grapeshot",
        outcome: "exact",
        base: 20,
        bonusLines: [],
        bonusTotal: 0,
        sideBet: 0,
        total: 20,
        ...overrides,
    };
}

function historyEntry(
    round: number,
    cardsDealt: number,
    scores: RoundScoreBreakdown[],
): RoundHistoryEntry {
    return { round, cardsDealt, scores };
}

function midGameView(): PlayerView {
    const bonus: BonusLine[] = [{ kind: "mermaidByPirate", points: 20 }];
    const history: RoundHistoryEntry[] = [
        historyEntry(1, 1, [
            breakdown(0, { round: 1, bid: 1, tricksWon: 1, total: 20 }),
            breakdown(1, {
                round: 1,
                bid: 0,
                tricksWon: 1,
                outcome: "miss",
                base: -10,
                total: -10,
            }),
            breakdown(2, {
                round: 1,
                bid: 0,
                tricksWon: 0,
                base: 10,
                total: 10,
            }),
        ]),
        historyEntry(2, 2, [
            breakdown(0, {
                round: 2,
                bid: 2,
                tricksWon: 2,
                cardsDealt: 2,
                base: 40,
                bonusLines: bonus,
                bonusTotal: 20,
                sideBet: 10,
                total: 70,
            }),
            breakdown(1, {
                round: 2,
                bid: 1,
                tricksWon: 0,
                cardsDealt: 2,
                outcome: "miss",
                base: -10,
                total: -10,
            }),
            breakdown(2, {
                round: 2,
                bid: 1,
                tricksWon: 0,
                cardsDealt: 2,
                outcome: "miss",
                base: -10,
                total: -10,
            }),
        ]),
    ];
    return sampleView({
        round: 3,
        cardsDealt: 3,
        roundHistory: history,
        players: [
            publicPlayer("p1", "Alice", 0, { bid: 2, tricksWon: 1, score: 90 }),
            publicPlayer("bot-1", "Mousse", 1, {
                isBot: true,
                bid: 1,
                tricksWon: 0,
                score: -20,
            }),
            publicPlayer("p2", "Barbe", 2, { bid: 0, tricksWon: 2, score: 0 }),
        ],
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 3,
            hand: ["G01"],
            bid: 2,
            bidSubmitted: true,
            tricksWon: 1,
            score: 90,
            hasForcedCard: false,
            forcedCard: null,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            peekedCards: null,
        },
    });
}

function renderScoreboard(
    view: PlayerView,
    lobbyPlayers: SkullKingLobbyPlayerMessage[] = [],
    onClose?: () => void,
): string {
    return renderToStaticMarkup(
        React.createElement(SkullKingScoreboard, {
            view,
            lobbyPlayers,
            onClose,
        }),
    );
}

describe("Le Roi des Crânes — feuille de marque (module pur)", () => {
    it("construit 10 colonnes de manches, masque les mises adverses avant révélation et ne fuit aucune main", () => {
        const view = sampleView({
            phase: "BIDDING",
            bidsRevealed: false,
            cardsDealt: 3,
            players: [
                publicPlayer("p1", "Alice", 0, { bid: 2 }),
                publicPlayer("bot-1", "Mousse", 1, { isBot: true, bid: 1 }),
                publicPlayer("p2", "Barbe", 2, { bid: 0 }),
            ],
        });
        view.self = {
            ...view.self!,
            bid: 2,
            hand: ["X_KRAKEN", "G14"],
            forcedCard: "Y02",
            peekedCards: ["B14"],
        };
        const board = buildScoreboard(view);

        expect(board.rounds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(board.activeRound).toBe(1);
        expect(board.live).toBe(true);
        expect(board.spectator).toBe(false);
        expect(board.hasHiddenBids).toBe(true);
        expect(board.players.map((row) => row.seat)).toEqual([0, 1, 2]);

        const alice = board.players[0];
        const mousse = board.players[1];
        const barbe = board.players[2];

        expect(alice.isSelf).toBe(true);
        expect(alice.cells[0].state).toBe("current");
        expect(alice.cells[0].bid).toBe(2);
        expect(alice.cells[0].bidHidden).toBe(false);
        expect(alice.cells[0].tricksWon).toBe(0);
        expect(alice.cells[0].score).toBeNull();

        expect(mousse.cells[0].bid).toBeNull();
        expect(mousse.cells[0].bidHidden).toBe(true);
        expect(barbe.cells[0].bid).toBeNull();
        expect(barbe.cells[0].bidHidden).toBe(true);
        expect(mousse.cells[1].state).toBe("upcoming");
        expect(mousse.cells[1].bid).toBeNull();
        expect(mousse.cells[1].tricksWon).toBeNull();

        const serialized = JSON.stringify(board);
        for (const secret of ["X_KRAKEN", "G14", "Y02", "B14", "peeked", "hand"]) {
            expect(serialized).not.toContain(secret);
        }
    });

    it("reconstruit les manches passées depuis roundHistory et sépare mise/plis de la manche en cours", () => {
        const board = buildScoreboard(midGameView());
        expect(board.activeRound).toBe(3);
        const alice = board.players[0];
        const mousse = board.players[1];

        const round1 = alice.cells[0];
        expect(round1.state).toBe("played");
        expect(round1.bid).toBe(1);
        expect(round1.tricksWon).toBe(1);
        expect(round1.score).toBe(20);
        expect(round1.outcome).toBe("exact");

        const round2 = alice.cells[1];
        expect(round2.state).toBe("played");
        expect(round2.bid).toBe(2);
        expect(round2.tricksWon).toBe(2);
        expect(round2.score).toBe(70);
        expect(round2.bonusTotal).toBe(20);
        expect(round2.sideBet).toBe(10);

        expect(mousse.cells[0].score).toBe(-10);
        expect(mousse.cells[0].outcome).toBe("miss");

        const current = alice.cells[2];
        expect(current.state).toBe("current");
        expect(current.bid).toBe(2);
        expect(current.tricksWon).toBe(1);
        expect(current.score).toBeNull();
        expect(alice.cells[3].state).toBe("upcoming");
        expect(board.players[0].total).toBe(90);
    });

    it("classe les totaux avec ex æquo et désigne tous les leaders", () => {
        const view = sampleView({
            players: [
                publicPlayer("p1", "Alice", 0, { score: 30 }),
                publicPlayer("bot-1", "Mousse", 1, { isBot: true, score: 30 }),
                publicPlayer("p2", "Barbe", 2, { score: 10 }),
            ],
        });
        view.self = { ...view.self!, score: 30 };
        const board = buildScoreboard(view);
        const [alice, mousse, barbe] = board.players;

        expect(alice.rank).toBe(1);
        expect(mousse.rank).toBe(1);
        expect(barbe.rank).toBe(3);
        expect(alice.tied).toBe(true);
        expect(mousse.tied).toBe(true);
        expect(barbe.tied).toBe(false);
        expect(alice.isLeader).toBe(true);
        expect(mousse.isLeader).toBe(true);
        expect(barbe.isLeader).toBe(false);
        expect(board.leaderIds).toEqual(["p1", "bot-1"]);
        expect(scoreboardRowLabel(alice)).toContain("ex æquo");
        expect(scoreboardRowLabel(alice)).toContain("total 30 points");
    });

    it("reprend les statuts du salon (absent, parti, bot) et le mode spectateur", () => {
        const lobby = [
            lobbyPlayer("p1", "Alice", 0, { absent: true }),
            lobbyPlayer("p2", "Barbe", 2, { left: true }),
        ];
        const board = buildScoreboard(
            sampleView({
                bidsRevealed: false,
                players: [
                    publicPlayer("p1", "Alice", 0, { bid: 1 }),
                    publicPlayer("bot-1", "Mousse", 1, { isBot: true, bid: 1 }),
                    publicPlayer("p2", "Barbe", 2, { bid: 2 }),
                ],
            }),
            lobby,
        );
        expect(board.players[0].status).toBe("absent");
        expect(board.players[1].status).toBe("active");
        expect(board.players[1].isBot).toBe(true);
        expect(board.players[2].status).toBe("left");

        const spectatorView = sampleView({ bidsRevealed: false });
        spectatorView.self = null;
        const spectatorBoard = buildScoreboard(spectatorView);
        expect(spectatorBoard.spectator).toBe(true);
        expect(spectatorBoard.hasHiddenBids).toBe(true);
        expect(spectatorBoard.players.every((row) => row.cells[0].bidHidden)).toBe(true);
    });

    it("borne les manches à 1..totalRounds et ignore un historique hors bornes", () => {
        const view = sampleView({
            totalRounds: 3,
            round: 12,
            roundHistory: [
                historyEntry(1, 1, [breakdown(0, { round: 1, total: 20 })]),
                historyEntry(9, 1, [breakdown(0, { round: 9, total: 999 })]),
            ],
        });
        const board = buildScoreboard(view);
        expect(board.rounds).toEqual([1, 2, 3]);
        expect(board.players[0].cells).toHaveLength(3);
        expect(board.activeRound).toBe(3);
        expect(board.players[0].cells[0].score).toBe(20);
        expect(board.players[0].cells[2].score).toBeNull();

        const zero = buildScoreboard(sampleView({ totalRounds: 0, round: 0 }));
        expect(zero.rounds).toEqual([1]);
        expect(zero.activeRound).toBe(1);

        const tiebreak = buildScoreboard(sampleView({ totalRounds: 11, round: 11 }));
        expect(tiebreak.rounds).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        expect(tiebreak.activeRound).toBe(11);

        const huge = buildScoreboard(sampleView({ totalRounds: 99 }));
        expect(huge.rounds).toHaveLength(15);
        expect(huge.rounds[14]).toBe(15);
    });

    it("produit des libellés accessibles explicites pour chaque état de case", () => {
        expect(formatSignedScore(0)).toBe("0");
        expect(formatSignedScore(20)).toBe("+20");
        expect(formatSignedScore(-10)).toBe("-10");

        const board = buildScoreboard(midGameView());
        const alice = board.players[0];
        const playedLabel = scoreboardCellLabel("Alice", alice.cells[1]);
        expect(playedLabel).toContain("mise 2");
        expect(playedLabel).toContain("2 plis remportés");
        expect(playedLabel).toContain("score +70");
        expect(playedLabel).toContain("Mise exacte");
        expect(playedLabel).toContain("bonus +20");
        expect(playedLabel).toContain("pari +10");

        const hiddenBoard = buildScoreboard(
            sampleView({
                phase: "BIDDING",
                bidsRevealed: false,
                players: [
                    publicPlayer("p1", "Alice", 0, { bid: 0 }),
                    publicPlayer("bot-1", "Mousse", 1, { isBot: true, bid: 1 }),
                ],
            }),
        );
        const hiddenLabel = scoreboardCellLabel("Mousse", hiddenBoard.players[1].cells[0]);
        expect(hiddenLabel).toContain("mise masquée");
        expect(hiddenLabel).not.toContain("mise 1");
        expect(scoreboardCellLabel("Mousse", hiddenBoard.players[1].cells[5])).toContain(
            "à venir",
        );
    });
});

describe("Le Roi des Crânes — tableau des scores (rendu SSR)", () => {
    it("rend une table sémantique avec caption, en-têtes, joueurs, totaux et manche courante", () => {
        const lobby = [
            lobbyPlayer("p1", "Alice", 0),
            lobbyPlayer("bot-1", "Mousse", 1, { isBot: true, botLevel: "mousse" }),
            lobbyPlayer("p2", "Barbe", 2, { absent: true }),
        ];
        const html = renderScoreboard(midGameView(), lobby, () => undefined);

        expect(html).toContain('<table class="da-sk-scoreboard"');
        expect(html).toContain("<caption");
        expect(html).toContain("Feuille de marque de la partie");
        expect(html).toContain('scope="col"');
        expect(html).toContain('scope="row"');
        expect(html).toContain("Manche 1");
        expect(html).toContain("Manche 10");
        expect(html).toContain("Total");
        expect(html).toContain("Alice");
        expect(html).toContain("Mousse");
        expect(html).toContain("Barbe");
        expect(html).toContain('data-current="true"');
        expect(html).toContain("en cours");
        expect(html).toContain("Toi");
        expect(html).toContain("Bot");
        expect(html).toContain("Absent");
        expect(html).toContain("+70");
        expect(html).toContain("90");
        expect(html).toContain('aria-label="Fermer le tableau des scores"');
        expect(html).toContain("Fermer");
        expect(html).not.toContain("X_KRAKEN");
        expect(html).not.toMatch(HEX_COLOR);
    });

    it("masque les mises adverses non révélées et affiche les ex æquo sans compter sur la couleur", () => {
        const view = sampleView({
            phase: "BIDDING",
            bidsRevealed: false,
            cardsDealt: 3,
            players: [
                publicPlayer("p1", "Alice", 0, { bid: 3, score: 20 }),
                publicPlayer("bot-1", "Mousse", 1, { isBot: true, bid: 1, score: 20 }),
                publicPlayer("p2", "Barbe", 2, { bid: 2, score: 0 }),
            ],
        });
        view.self = { ...view.self!, bid: 3, score: 20 };
        const html = renderScoreboard(view);
        expect(html).toContain("mise masquée");
        expect(html).not.toContain("mise 1");
        expect(html).not.toContain("mise 2");
        expect(html).toContain("mise 3");
        expect(html).toContain(">?<");
        expect(html).toContain("ex æquo");
        expect(html).toContain("Les mises adverses restent masquées");
        expect(html).not.toContain('aria-label="Fermer le tableau des scores"');
        expect(html).not.toMatch(HEX_COLOR);
    });

    it("garde les composants et le module sans dette DA ni debug", () => {
        for (const file of [
            "src/lib/games/skull-king/scoreboard.ts",
            "src/components/games/skull-king/SkullKingScoreboard.tsx",
        ]) {
            const code = codeOnly(read(file));
            expect(code, file).not.toMatch(HEX_COLOR);
            expect(code, file).not.toMatch(EMOJI);
            expect(code, file).not.toContain("console.log");
            expect(code, file).not.toContain("backdrop-blur");
            expect(code, file).not.toMatch(/linear-gradient|radial-gradient/);
        }
    });
});

function sampleState(overrides: Partial<SkullKingStateMessage> = {}): SkullKingStateMessage {
    return {
        roomId: "SK-SCORE1",
        status: "IN_GAME",
        view: sampleView(),
        lobby: {
            hostUserId: "u-self",
            players: [
                lobbyPlayer("p1", "Alice", 0, { isHost: true }),
                lobbyPlayer("bot-1", "Mousse", 1, { isBot: true, botLevel: "mousse" }),
                lobbyPlayer("p2", "Barbe", 2),
            ],
            spectators: 0,
            config: { ...CONFIG },
            tempo: "normal",
            maxPlayers: 8,
            canStart: false,
            you: {
                userId: "u-self",
                isHost: true,
                isSpectator: false,
                playerId: "p1",
                ready: true,
            },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
        ...overrides,
    };
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mountGame() {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container);
    act(() => {
        root.render(
            React.createElement(SkullKingGame, {
                guildId: "g-1",
                userId: "u-self",
                initialRoomId: "SK-SCORE1",
            }),
        );
    });
    return { container };
}

function emitServerEvent(event: string, payload?: unknown) {
    act(() => {
        for (const handler of socketMock.handlers.get(event) ?? []) handler(payload);
    });
}

function click(element: Element) {
    act(() => {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
}

function findHudScoresButton(container: ParentNode): HTMLButtonElement | null {
    return (
        Array.from(container.querySelectorAll("button")).find((button) =>
            (button.textContent ?? "").includes("Tableau des scores"),
        ) ?? null
    );
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
});

describe("Le Roi des Crânes — bouton HUD et feuille de marque en direct", () => {
    it("ouvre et ferme le tableau depuis le HUD, suit les mises à jour et répond à Échap", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());

        const button = findHudScoresButton(container);
        expect(button).not.toBeNull();
        expect(button?.getAttribute("aria-expanded")).toBe("false");
        expect(button?.getAttribute("aria-controls")).toBe("da-sk-scoreboard");
        expect(button?.textContent).toContain("0 pts");
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();

        click(button!);
        const opened = container.querySelector("#da-sk-scoreboard");
        expect(opened).not.toBeNull();
        expect(opened?.querySelector("table.da-sk-scoreboard")).not.toBeNull();
        expect(opened?.textContent).toContain("Tableau des scores");
        expect(findHudScoresButton(container)?.getAttribute("aria-expanded")).toBe("true");
        expect(opened?.textContent).toContain("Alice");
        expect(opened?.textContent).toContain("Mousse");
        expect(opened?.querySelector('.da-sk-sb-cell[data-current="true"]')).not.toBeNull();

        // Mise à jour en direct : la feuille suit la nouvelle vue.
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    round: 2,
                    cardsDealt: 2,
                    players: [
                        publicPlayer("p1", "Alice", 0, { bid: 1, score: 35 }),
                        publicPlayer("bot-1", "Mousse", 1, {
                            isBot: true,
                            bid: 0,
                            score: 15,
                        }),
                        publicPlayer("p2", "Barbe", 2, { bid: 2, score: 0 }),
                    ],
                    self: {
                        ...sampleView().self!,
                        bid: 1,
                        score: 35,
                    },
                }),
                serverTime: 1_700_000_001_000,
            }),
        );
        const updated = container.querySelector("#da-sk-scoreboard");
        expect(updated?.textContent).toContain("Manche 2/10");
        expect(updated?.textContent).toContain("35 pts");
        expect(updated?.textContent).toContain("35");
        expect(findHudScoresButton(container)?.textContent).toContain("35 pts");

        act(() => {
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        });
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();
        expect(findHudScoresButton(container)?.getAttribute("aria-expanded")).toBe("false");

        // Réouverture puis fermeture par la croix.
        click(findHudScoresButton(container)!);
        const reopen = container.querySelector("#da-sk-scoreboard");
        expect(reopen).not.toBeNull();
        const close = Array.from(reopen!.querySelectorAll("button")).find(
            (element) => element.getAttribute("aria-label") === "Fermer le tableau des scores",
        );
        expect(close).not.toBeUndefined();
        click(close!);
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();
        expect(findHudScoresButton(container)?.getAttribute("aria-expanded")).toBe("false");
    });
});
