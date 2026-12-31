// @vitest-environment jsdom
import React, { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    SKULL_KING_FEED_MAX,
    feedContextFromView,
    feedEntriesForEvent,
    feedSeatName,
    lobbyFeedEntries,
    mergeFeedEntries,
    viewFeedEntries,
    type SkullKingFeedContext,
    type SkullKingFeedEntry,
} from "@/lib/games/skull-king/feed";
import type {
    GameEvent,
    RoundScoreBreakdown,
    SkullKingConfig,
} from "@/lib/games/skull-king/types";
import type {
    SkullKingLobbyPlayerMessage,
    SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { SkullKingFeed } from "@/components/games/skull-king/SkullKingFeed";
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
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;

const CONTEXT: SkullKingFeedContext = {
    players: [
        { seat: 0, name: "Alice" },
        { seat: 1, name: "Mousse" },
    ],
    ghostSeat: null,
};

function entriesFor(
    event: GameEvent,
    context: SkullKingFeedContext = CONTEXT,
    startSeq = 0,
): SkullKingFeedEntry[] {
    return feedEntriesForEvent(event, context, startSeq, 1_700_000_000_000).entries;
}

function texts(entries: readonly SkullKingFeedEntry[]): string[] {
    return entries.map((entry) => entry.text);
}

const CLASSIC_CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function breakdown(seat: number, overrides: Partial<RoundScoreBreakdown> = {}): RoundScoreBreakdown {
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

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    return {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: { ...CLASSIC_CONFIG },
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
            handCount: 1,
            hand: ["G01"],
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
            {
                id: "p1",
                name: "Alice",
                seat: 0,
                isBot: false,
                handCount: 1,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "bot-1",
                name: "Mousse",
                seat: 1,
                isBot: true,
                handCount: 1,
                bid: 0,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
        ],
        ghost: null,
        trick: {
            index: 0,
            leaderSeat: 0,
            plays: [],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        },
        roundTricks: [],
        lastResolution: null,
        pendingAbility: null,
        roundScore: null,
        roundHistory: [],
        winnerSeats: null,
        winnerIds: null,
        ...overrides,
    };
}

function sampleState(overrides: Partial<SkullKingStateMessage> = {}): SkullKingStateMessage {
    return {
        roomId: "SK-FEED1",
        status: "IN_GAME",
        view: sampleView(),
        lobby: {
            hostUserId: "u-self",
            players: [
                {
                    id: "p-self",
                    name: "Alice",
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
                    id: "p-bot",
                    name: "Mousse",
                    avatar: null,
                    isBot: true,
                    botLevel: "mousse",
                    ready: true,
                    connected: true,
                    isHost: false,
                    absent: false,
                    left: false,
                },
            ],
            spectators: 0,
            config: { ...CLASSIC_CONFIG },
            tempo: "normal",
            maxPlayers: 8,
            canStart: false,
            you: {
                userId: "u-self",
                isHost: true,
                isSpectator: false,
                playerId: "p-self",
                ready: true,
            },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
        ...overrides,
    };
}

function lobbyPlayer(
    id: string,
    name: string,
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

describe("Le Roi des Crânes — fil de la partie pur", () => {
    it("traduit chaque type d'événement public en entrée française lisible", () => {
        const started = entriesFor({ type: "GAME_STARTED", round: 1 });
        expect(started).toHaveLength(1);
        expect(started[0].text).toContain("La partie commence");
        expect(started[0].kind).toBe("system");
        expect(started[0].tone).toBe("accent");
        expect(started[0].id).toBe("system-1");
        expect(started[0].at).toBe(1_700_000_000_000);

        const round = entriesFor({
            type: "ROUND_STARTED",
            round: 2,
            cardsDealt: 3,
            roundLeaderSeat: 1,
        });
        expect(round[0].text).toBe(
            "Manche 2 : 3 cartes distribuées à chaque joueur, Mousse entame.",
        );
        expect(round[0].kind).toBe("round");

        const bidSubmitted = entriesFor({ type: "BID_SUBMITTED", seat: 0 });
        expect(bidSubmitted[0].text).toBe("Alice a posé sa mise.");
        expect(bidSubmitted[0].text).not.toMatch(/\d/);

        const revealed = entriesFor({
            type: "BIDS_REVEALED",
            bids: [
                { seat: 1, bid: 0 },
                { seat: 0, bid: 2 },
            ],
        });
        expect(texts(revealed)).toEqual(["Alice : mise 2.", "Mousse : mise 0."]);
        expect(revealed.every((entry) => entry.kind === "bid")).toBe(true);

        const stance = entriesFor({ type: "STANCE_CHOSEN", seat: 0, stance: "grapeshot" });
        expect(stance[0].text).toBe("Alice choisit Grapeshot.");
        const hiddenStance = entriesFor({
            type: "STANCE_CHOSEN",
            seat: 0,
            stance: "cannonball",
        });
        expect(hiddenStance[0].text).toBe("Alice choisit Cannonball.");

        const card = entriesFor({ type: "CARD_PLAYED", seat: 0, cardId: "G01" });
        expect(card[0].text).toBe("Alice joue Feuille de Vieux Grokoko 1.");
        expect(card[0].kind).toBe("card");
        expect(card[0].tone).toBe("info");

        const tigress = entriesFor({
            type: "CARD_PLAYED",
            seat: 1,
            cardId: "X_TIGER",
            tigress: "escape",
        });
        expect(tigress[0].text).toBe("Mousse joue Tigrokoko (en Fuite).");
        const zeroFourteen = entriesFor({
            type: "CARD_PLAYED",
            seat: 0,
            cardId: "G00_14",
            zeroFourteen: 14,
        });
        expect(zeroFourteen[0].text).toContain("(14)");
        const wild = entriesFor({
            type: "CARD_PLAYED",
            seat: 0,
            cardId: "X_WILD15",
            wildSuit: "Y",
        });
        expect(wild[0].text).toContain("couleur Jaune (Pulpe de Nodkoko)");
        const volley = entriesFor({
            type: "CARD_PLAYED",
            seat: 0,
            cardId: "X_LAST_VOLLEY",
            isExtraVolley: true,
        });
        expect(volley[0].text).toContain("(Dernière Salve)");
        const unknownCard = entriesFor({ type: "CARD_PLAYED", seat: 0, cardId: "INCONNU_1" });
        expect(unknownCard[0].text).toBe("Alice joue une carte.");
        expect(unknownCard[0].text).not.toContain("INCONNU_1");

        const ghostContext: SkullKingFeedContext = { ...CONTEXT, ghostSeat: 2 };
        expect(feedSeatName(ghostContext, 2)).toBe("Le Fantôme de Barbe-Grise");
        const ghostPlay = entriesFor(
            { type: "CARD_PLAYED", seat: 2, cardId: "G02" },
            ghostContext,
        );
        expect(ghostPlay[0].text).toContain("Le Fantôme de Barbe-Grise joue");

        const trick = entriesFor({
            type: "TRICK_RESOLVED",
            trickIndex: 2,
            winnerSeat: 1,
        });
        expect(trick[0].text).toBe("Mousse remporte le pli 3.");
        expect(trick[0].tone).toBe("good");
        expect(entriesFor({ type: "TRICK_RESOLVED", destroyed: true })[0].text).toBe(
            "La Tortue Colossale de Moon détruit le pli.",
        );
        expect(entriesFor({ type: "TRICK_RESOLVED", discarded: true })[0].text).toBe(
            "Le pli est écarté.",
        );
        expect(entriesFor({ type: "TRICK_RESOLVED", winnerSeat: null })[0].text).toBe(
            "Pli résolu sans vainqueur.",
        );

        expect(entriesFor({ type: "POWER_USED", seat: 0, power: "rosie" })[0].text).toBe(
            "Alice active le pouvoir de Jack Martel.",
        );
        expect(entriesFor({ type: "POWER_DECLINED", seat: 1 })[0].text).toBe(
            "Mousse passe son pouvoir.",
        );
        expect(entriesFor({ type: "FORCED_CARD_SET", targetSeat: 1 })[0].text).toBe(
            "Mousse devra jouer la carte forcée par Mamie Voudou au prochain pli.",
        );
        expect(entriesFor({ type: "PEEKED", seat: 0 })[0].text).toBe(
            "Alice consulte la pioche en privé.",
        );
        expect(entriesFor({ type: "ROUND_SCORED", round: 3 })[0].text).toBe(
            "Manche 3 terminée — décompte des points.",
        );
        expect(entriesFor({ type: "GAME_ENDED", winnerSeats: [0] })[0].text).toBe(
            "Alice remporte la partie !",
        );
        expect(entriesFor({ type: "GAME_ENDED", winnerSeats: [1, 0, 1] })[0].text).toBe(
            "Victoire partagée : Alice, Mousse !",
        );
        expect(entriesFor({ type: "GAME_ENDED", winnerSeats: [] })[0].text).toBe(
            "Partie terminée.",
        );
        expect(entriesFor({ type: "GAME_ABORTED" })[0].text).toBe("Partie annulée.");
        expect(entriesFor({ type: "REMATCH_STARTED" })[0].text).toBe("La revanche commence !");
    });

    it("ne révèle jamais une mise non annoncée, une main adverse, une posture ou une carte forcée", () => {
        const submittedWithExtra = entriesFor({
            type: "BID_SUBMITTED",
            seat: 1,
            bid: 4,
        } as unknown as GameEvent);
        expect(submittedWithExtra[0].text).toBe("Mousse a posé sa mise.");
        expect(submittedWithExtra[0].text).not.toContain("4");

        const hiddenStance = entriesFor({ type: "STANCE_CHOSEN", seat: 0 });
        expect(hiddenStance[0].text).toBe("Alice a choisi sa posture en secret.");
        expect(hiddenStance[0].text).not.toMatch(/Grapeshot|Cannonball/);

        const forcedWithCard = entriesFor({
            type: "FORCED_CARD_SET",
            targetSeat: 1,
            cardId: "K14",
        } as unknown as GameEvent);
        expect(forcedWithCard[0].text).not.toMatch(/K14|Pavillon du Chouque/);

        const view = sampleView({
            phase: "BIDDING",
            bidsRevealed: false,
            roundScore: null,
        });
        if (view.self) view.self.hand = ["X_KRAKEN", "K14"];
        if (view.players[0]) view.players[0].bid = 7;
        if (view.players[1]) view.players[1].bid = 5;
        const lines = texts(viewFeedEntries(view, null, {}, 0).entries);
        expect(lines).toEqual(["Partie en cours : manche 1/10 — Mise."]);
        expect(lines.join(" ")).not.toMatch(/Tortue|Pavillon|X_KRAKEN|K14| 7| 5/);

        const noScoreYet = texts(
            viewFeedEntries(view, sampleView(), {}, 0).entries,
        );
        expect(noScoreYet).toEqual([]);
    });

    it("dérive les entrées des transitions de vue (début des plis, scores publics) sans doublon", () => {
        const seeded = viewFeedEntries(sampleView(), null, {}, 0, 1_700_000_000_000);
        expect(texts(seeded.entries)).toEqual(["Partie en cours : manche 1/10 — Jeu de carte."]);
        expect(seeded.entries[0].at).toBe(1_700_000_000_000);

        const beforeTricks = sampleView({
            phase: "BID_REVEAL",
            trick: null,
            round: 1,
        });
        const playing = sampleView({
            phase: "TRICK_PLAY",
            trick: {
                index: 0,
                leaderSeat: 1,
                plays: [],
                demandedSuit: null,
                suitOpen: false,
                suitLockedFree: false,
                extraVolleySeat: null,
                extraVolleyDone: false,
                skippedSeats: [],
            },
        });
        expect(texts(viewFeedEntries(playing, beforeTricks, {}, 0).entries)).toEqual([
            "Les plis commencent — Mousse entame.",
        ]);
        expect(viewFeedEntries(playing, playing, {}, 0).entries).toEqual([]);

        const scoring = sampleView({
            phase: "ROUND_SCORING",
            turnSeat: null,
            roundScore: [
                breakdown(1, { bid: 0, tricksWon: 1, outcome: "miss", total: -10 }),
                breakdown(0, { total: 20 }),
            ],
        });
        const scoreEntries = viewFeedEntries(scoring, playing, {}, 0).entries;
        expect(texts(scoreEntries)).toEqual([
            "Alice : +20 points (mise 1, 1 pli, mise tenue).",
            "Mousse : -10 points (mise 0, 1 pli, mise manquée).",
        ]);
        expect(scoreEntries[0].tone).toBe("good");
        expect(scoreEntries[1].tone).toBe("warn");
        expect(viewFeedEntries(scoring, scoring, {}, 0).entries).toEqual([]);

        const context = feedContextFromView(sampleView());
        expect(context.players?.map((player) => player.name)).toEqual(["Alice", "Mousse"]);
    });

    it("suit les arrivées, départs, bots, absences et reprises du salon", () => {
        const base = [
            lobbyPlayer("u1", "Alice", { isHost: true }),
            lobbyPlayer("u2", "Bob"),
            lobbyPlayer("b1", "Mousse", { isBot: true, botLevel: "mousse" }),
        ];
        expect(lobbyFeedEntries(base, null).entries).toEqual([]);

        const arrived = [
            ...base.map((player) =>
                player.id === "u2" ? { ...player, absent: true, connected: false } : player,
            ),
            lobbyPlayer("u3", "Chloé"),
        ];
        const arrivedEntries = lobbyFeedEntries(arrived, base);
        expect(texts(arrivedEntries.entries)).toEqual([
            "Bob est absent : un bot joue à sa place.",
            "Chloé rejoint le salon.",
        ]);
        expect(arrivedEntries.entries[0].tone).toBe("warn");

        const absentBob = base.map((player) =>
            player.id === "u2" ? { ...player, absent: true, connected: false } : player,
        );
        const rejoined = base.map((player) =>
            player.id === "u2" ? { ...player, absent: false, connected: true } : player,
        );
        expect(texts(lobbyFeedEntries(rejoined, absentBob).entries)).toEqual([
            "Bob reprend sa place.",
        ]);

        const leftGame = base.map((player) =>
            player.id === "u2" ? { ...player, absent: true, connected: false, left: true } : player,
        );
        expect(texts(lobbyFeedEntries(leftGame, base).entries)).toEqual([
            "Bob quitte la partie : un bot joue à sa place.",
        ]);

        const botsChanged = [
            base[0],
            base[1],
            base[2],
            lobbyPlayer("b2", "Capitaine", { isBot: true, botLevel: "capitaine" }),
        ];
        expect(texts(lobbyFeedEntries(botsChanged, base).entries)).toEqual([
            "Bot ajouté : Capitaine.",
        ]);
        expect(texts(lobbyFeedEntries(base, botsChanged).entries)).toEqual([
            "Bot retiré : Capitaine.",
        ]);
        expect(texts(lobbyFeedEntries([base[0], base[2]], base).entries)).toEqual([
            "Bob quitte le salon.",
        ]);
    });

    it("borne à 60 entrées, déduplique par id et reste déterministe", () => {
        let state: SkullKingFeedEntry[] = [];
        let seq = 0;
        for (let i = 0; i < 70; i += 1) {
            const batch = feedEntriesForEvent(
                { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
                CONTEXT,
                seq,
                1_700_000_000_000 + i,
            );
            seq = batch.nextSeq;
            state = mergeFeedEntries(state, batch.entries);
        }
        expect(SKULL_KING_FEED_MAX).toBe(60);
        expect(state).toHaveLength(60);
        expect(state[0].id).toBe("card-11");
        expect(state[state.length - 1].id).toBe("card-70");
        const numbers = state.map((entry) => Number(entry.id.split("-")[1]));
        expect(numbers).toEqual([...numbers].sort((a, b) => a - b));

        const sample = feedEntriesForEvent(
            { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
            CONTEXT,
            0,
        );
        const again = feedEntriesForEvent(
            { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
            CONTEXT,
            0,
        );
        expect(again).toEqual(sample);
        expect(sample.entries[0]).not.toHaveProperty("at");

        const once = mergeFeedEntries([], sample.entries);
        expect(mergeFeedEntries(once, sample.entries)).toEqual(once);
        expect(mergeFeedEntries(sample.entries, sample.entries)).toHaveLength(1);

        const a: SkullKingFeedEntry = { id: "a", kind: "card", tone: "info", text: "A" };
        const b: SkullKingFeedEntry = { id: "b", kind: "card", tone: "info", text: "B" };
        const c: SkullKingFeedEntry = { id: "c", kind: "card", tone: "info", text: "C" };
        expect(mergeFeedEntries([a, b], [b, c]).map((entry) => entry.id)).toEqual([
            "a",
            "b",
            "c",
        ]);
    });
});

describe("Le Roi des Crânes — composant Fil de la partie", () => {
    const entries: SkullKingFeedEntry[] = [
        { id: "round-1", kind: "round", tone: "accent", text: "Manche 1 : 2 cartes distribuées à chaque joueur." },
        { id: "card-2", kind: "card", tone: "info", text: "Alice joue Feuille de Vieux Grokoko 1." },
        { id: "trick-3", kind: "trick", tone: "good", text: "Alice remporte le pli 1." },
        { id: "power-4", kind: "power", tone: "accent", text: "Mousse active le pouvoir de Jack Martel." },
    ];

    it("rend un journal accessible, icônique par type et sans hex ni emoji", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingFeed, { entries }),
        );
        expect(html).toContain('role="region"');
        expect(html).toContain('aria-label="Fil de la partie"');
        expect(html).toContain("Fil de la partie");
        expect(html).toContain('role="log"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('aria-relevant="additions"');
        expect(html).toContain("Replier");
        expect(html).toContain('aria-expanded="true"');
        expect(html).toContain("aria-controls=");
        const decoded = html.replace(/&#x27;|&apos;/g, "'").replace(/&amp;/g, "&");
        for (const entry of entries) expect(decoded).toContain(entry.text);
        expect(html.match(/lucide-/g)?.length ?? 0).toBeGreaterThanOrEqual(entries.length);
        expect(html).not.toMatch(HEX_COLOR);
        expect(html).not.toMatch(EMOJI);
        expect(html).not.toMatch(/gradient|backdrop-blur/);
        expect(html).toContain("da-sk-feed-side");

        const sheetHtml = renderToStaticMarkup(
            React.createElement(SkullKingFeed, {
                id: "da-sk-feed-sheet",
                variant: "sheet",
                entries,
                onClose: () => undefined,
            }),
        );
        expect(sheetHtml).toContain("da-sk-sheet");
        expect(sheetHtml).toContain('data-sheet="feed"');
        expect(sheetHtml).toContain('id="da-sk-feed-sheet"');
        expect(sheetHtml).toContain("Fermer le fil de la partie");
        expect(sheetHtml).not.toContain(HEX_COLOR);

        const emptyHtml = renderToStaticMarkup(
            React.createElement(SkullKingFeed, { entries: [] }),
        );
        expect(emptyHtml).toContain("Les actions de la partie s&#x27;afficheront ici.");
    });

    it("replie et déplie la liste au clic", () => {
        const container = document.createElement("div");
        document.body.appendChild(container);
        const root = createRoot(container);
        act(() => {
            root.render(React.createElement(SkullKingFeed, { entries }));
        });
        const toggle = Array.from(container.querySelectorAll("button")).find(
            (button) => button.textContent?.includes("Replier"),
        );
        expect(toggle).not.toBeUndefined();
        expect(container.querySelector('[role="log"]')?.hasAttribute("hidden")).toBe(false);

        act(() => {
            toggle?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        const expand = Array.from(container.querySelectorAll("button")).find(
            (button) => button.textContent?.includes("Déplier"),
        );
        expect(expand?.getAttribute("aria-expanded")).toBe("false");
        expect(container.querySelector('[role="log"]')?.hasAttribute("hidden")).toBe(true);

        act(() => {
            expand?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        });
        expect(container.querySelector('[role="log"]')?.hasAttribute("hidden")).toBe(false);

        act(() => root.unmount());
        container.remove();
    });
});

describe("Le Roi des Crânes — fil branché dans la partie", () => {
    const roots: Root[] = [];
    const containers: HTMLElement[] = [];

    afterEach(() => {
        for (const root of roots.splice(0)) {
            act(() => root.unmount());
        }
        for (const container of containers.splice(0)) container.remove();
        document.body.innerHTML = "";
        socketMock.handlers.clear();
    });

    beforeEach(() => {
        socketMock.handlers.clear();
    });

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
                    initialRoomId: "SK-FEED1",
                }),
            );
        });
        return { container, root };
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

    it("ajoute une entrée visible quand un événement CARD_PLAYED arrive et suit les transitions", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());

        const sidebar = container.querySelector(".da-sk-feed-side");
        expect(sidebar).not.toBeNull();
        expect(sidebar?.textContent).toContain("Partie en cours : manche 1/10");

        emitServerEvent("skullking:event", {
            event: { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
        });
        expect(sidebar?.textContent).toContain("Alice joue Feuille de Vieux Grokoko 1.");
        expect(sidebar?.querySelectorAll(".da-sk-feed-entry")).toHaveLength(2);
        expect(sidebar?.querySelector('[role="log"]')?.getAttribute("aria-live")).toBe("polite");

        const scoringView = sampleView({
            phase: "ROUND_SCORING",
            turnSeat: null,
            roundScore: [breakdown(0, { total: 20 })],
        });
        emitServerEvent("skullking:state", sampleState({ view: scoringView }));
        expect(sidebar?.textContent).toContain(
            "Alice : +20 points (mise 1, 1 pli, mise tenue).",
        );

        emitServerEvent("skullking:event", {
            event: { type: "GAME_ENDED", winnerSeats: [0] },
        });
        expect(sidebar?.textContent).toContain("Alice remporte la partie !");
        expect(sidebar?.querySelectorAll(".da-sk-feed-entry").length ?? 0).toBeLessThanOrEqual(
            SKULL_KING_FEED_MAX,
        );
    });

    it("ouvre et ferme la feuille mobile du fil depuis le HUD", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        emitServerEvent("skullking:event", {
            event: { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
        });

        const toggle = container.querySelector(".da-sk-feed-toggle");
        expect(toggle).not.toBeNull();
        expect(toggle?.getAttribute("aria-expanded")).toBe("false");
        click(toggle!);
        expect(toggle?.getAttribute("aria-expanded")).toBe("true");

        const sheet = container.querySelector('.da-sk-sheet[data-sheet="feed"]');
        expect(sheet).not.toBeNull();
        expect(sheet?.textContent).toContain("Alice joue Feuille de Vieux Grokoko 1.");
        const close = Array.from(sheet?.querySelectorAll("button") ?? []).find((button) =>
            button.textContent?.includes("Fermer"),
        );
        expect(close).not.toBeUndefined();
        click(close!);
        expect(container.querySelector('.da-sk-sheet[data-sheet="feed"]')).toBeNull();
    });

    it("garde la feuille CSS du fil localisée dans le bloc Skull King sans dette DA", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        const end = css.indexOf("Mini-jeux — Sigil-Guesser interne", start);
        const block = start >= 0 ? css.slice(start, end > start ? end : undefined) : "";
        for (const needle of [
            ".da-sk-game-layout",
            ".da-sk-feed-side",
            ".da-sk-feed-sheet",
            ".da-sk-feed-toggle",
            ".da-sk-feed-list",
            ".da-sk-feed-entry",
            "@media (min-width: 1024px)",
            "prefers-reduced-motion",
        ]) {
            expect(block).toContain(needle);
        }
        expect(block).toMatch(/\.da-sk-feed-side\s*\{\s*display:\s*none/);
        expect(block).toMatch(
            /@media \(min-width: 1024px\)\s*\{[\s\S]*?\.da-sk-feed-side\s*\{\s*display:\s*flex/,
        );
        expect(block).not.toMatch(HEX_COLOR);
    });
});
