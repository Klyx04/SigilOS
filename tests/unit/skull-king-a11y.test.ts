// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    isEditableKeyboardTarget,
    resolveSkullKingKeyboardAction,
    type SkullKingKeyboardContext,
} from "@/lib/games/skull-king/keyboard";
import {
    SKULL_KING_TIMER_MILESTONES,
    nextTimerMilestone,
} from "@/components/games/skull-king/SkullKingLiveAssist";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { SkullKingConfig } from "@/lib/games/skull-king/types";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const socketMock = vi.hoisted(() => {
    type Handler = (...args: unknown[]) => void;
    type Emitted = { event: string; payload: unknown };
    const handlers = new Map<string, Set<Handler>>();
    const emitted: Emitted[] = [];
    const socket = {
        on(event: string, handler: Handler) {
            const set = handlers.get(event) ?? new Set<Handler>();
            set.add(handler);
            handlers.set(event, set);
            return socket;
        },
        emit(event: string, payload?: unknown) {
            emitted.push({ event, payload });
            return socket;
        },
        disconnect() {},
        removeAllListeners() {
            handlers.clear();
            return socket;
        },
    };
    return { socket, handlers, emitted };
});

vi.mock("socket.io-client", () => ({ io: () => socketMock.socket }));

const CLASSIC_CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    const view: PlayerView = {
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
            handCount: 2,
            hand: ["G01", "Y02"],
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
                handCount: 2,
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
                handCount: 2,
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
    };
    return { ...view, ...overrides };
}

function sampleState(overrides: Partial<SkullKingStateMessage> = {}): SkullKingStateMessage {
    return {
        roomId: "SK-TABLE1",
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

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mountGame() {
    const page = document.createElement("div");
    page.id = "skull-king-page";
    page.className = "da-sk-page";
    document.body.appendChild(page);
    const container = document.createElement("div");
    page.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container, page);
    act(() => {
        root.render(
            React.createElement(SkullKingGame, {
                guildId: "g-1",
                userId: "u-self",
                initialRoomId: "SK-TABLE1",
            }),
        );
    });
    const unmount = () => {
        const index = roots.indexOf(root);
        if (index >= 0) roots.splice(index, 1);
        act(() => root.unmount());
    };
    return { page, container, root, unmount };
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

function pressKey(
    target: EventTarget,
    key: string,
    init: KeyboardEventInit = {},
) {
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
    });
    act(() => {
        target.dispatchEvent(event);
    });
    return event;
}

function liveRegion(container: ParentNode, name: "event" | "assist" | "timer"): HTMLElement {
    const region = container.querySelector<HTMLElement>(`[data-sk-live="${name}"]`);
    if (!region) throw new Error(`Région live ${name} absente`);
    return region;
}

function emittedEvents(event: string) {
    return socketMock.emitted.filter((entry) => entry.event === event);
}

beforeEach(() => {
    socketMock.handlers.clear();
    socketMock.emitted.length = 0;
    window.localStorage.clear();
});

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
    socketMock.emitted.length = 0;
    vi.useRealTimers();
});

describe("Le Roi des Crânes — module clavier pur", () => {
    const baseContext = (): SkullKingKeyboardContext => ({
        phase: "TRICK_PLAY",
        isMyTurn: true,
        bidPanelOpen: false,
        cardsDealt: 3,
        hand: ["G01", "Y02", "X_KRAKEN"],
        selectableCardIds: ["G01", "Y02"],
        playableCardIds: ["G01", "Y02"],
        selectedCardId: "G01",
        focusedCardId: null,
        spectator: false,
        absent: false,
        tutorialOpen: false,
        modalOpen: false,
    });

    it("parcourt la main aux flèches et aux chiffres en sautant les cartes non sélectionnables", () => {
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowRight", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "focus-card", cardId: "Y02", index: 1 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowLeft", target: { tagName: "BODY" } },
                { ...baseContext(), selectedCardId: null, focusedCardId: null },
            ),
        ).toEqual({ type: "focus-card", cardId: "Y02", index: 1 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowLeft", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "2", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "focus-card", cardId: "Y02", index: 1 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "3", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "9", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toBeNull();
    });

    it("joue la carte sélectionnée avec Entrée ou Espace seulement au bon tour", () => {
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "play-selected", cardId: "G01" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: " ", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "play-selected", cardId: "G01" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BODY" } },
                { ...baseContext(), isMyTurn: false },
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BODY" } },
                { ...baseContext(), selectedCardId: "X_KRAKEN" },
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BUTTON", getAttribute: () => null } },
                baseContext(),
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                {
                    key: "Enter",
                    target: {
                        tagName: "BUTTON",
                        getAttribute: (name: string) => (name === "data-sk-card" ? "G01" : null),
                    },
                },
                baseContext(),
            ),
        ).toEqual({ type: "play-selected", cardId: "G01" });
    });

    it("présélectionne la mise aux chiffres et la valide avec Entrée", () => {
        const bidding: SkullKingKeyboardContext = {
            ...baseContext(),
            phase: "BIDDING",
            isMyTurn: false,
            bidPanelOpen: true,
            cardsDealt: 3,
        };
        expect(
            resolveSkullKingKeyboardAction(
                { key: "0", target: { tagName: "BODY" } },
                bidding,
            ),
        ).toEqual({ type: "select-bid", value: 0 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "3", target: { tagName: "BODY" } },
                bidding,
            ),
        ).toEqual({ type: "select-bid", value: 3 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "4", target: { tagName: "BODY" } },
                bidding,
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BODY" } },
                bidding,
            ),
        ).toEqual({ type: "confirm-bid" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowRight", target: { tagName: "BODY" } },
                bidding,
            ),
        ).toBeNull();
    });

    it("n'autorise que chiffres/Entrée derrière la modale de mise et bloque S/T/?", () => {
        const bidModal: SkullKingKeyboardContext = {
            ...baseContext(),
            phase: "BIDDING",
            isMyTurn: false,
            bidPanelOpen: true,
            cardsDealt: 3,
            modalOpen: true,
            bidModalOpen: true,
        };
        expect(
            resolveSkullKingKeyboardAction(
                { key: "2", target: { tagName: "BODY" } },
                bidModal,
            ),
        ).toEqual({ type: "select-bid", value: 2 });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "4", target: { tagName: "BODY" } },
                bidModal,
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Enter", target: { tagName: "BODY" } },
                bidModal,
            ),
        ).toEqual({ type: "confirm-bid" });
        for (const key of ["s", "S", "t", "?", "ArrowRight", "Escape"]) {
            expect(
                resolveSkullKingKeyboardAction(
                    { key, target: { tagName: "BODY" }, shiftKey: key === "?" },
                    bidModal,
                ),
                key,
            ).toBeNull();
        }
        // Une autre modale (zoom, tutoriel, etc.) bloque aussi S et ?.
        const otherModal = { ...baseContext(), modalOpen: true };
        expect(
            resolveSkullKingKeyboardAction(
                { key: "s", target: { tagName: "BODY" } },
                otherModal,
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "?", shiftKey: true, target: { tagName: "BODY" } },
                otherModal,
            ),
        ).toBeNull();
    });

    it("gère T, ?, Échap et les modales sans intercepter les champs ni les modificateurs", () => {
        expect(
            resolveSkullKingKeyboardAction(
                { key: "t", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "toggle-tutorial" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "?", target: { tagName: "BODY" }, shiftKey: true },
                baseContext(),
            ),
        ).toEqual({ type: "open-help" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Escape", target: { tagName: "BODY" } },
                baseContext(),
            ),
        ).toEqual({ type: "escape" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowRight", target: { tagName: "BODY" } },
                { ...baseContext(), modalOpen: true },
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "Escape", target: { tagName: "BODY" } },
                { ...baseContext(), modalOpen: true },
            ),
        ).toEqual({ type: "close-modal" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "t", target: { tagName: "BODY" } },
                { ...baseContext(), modalOpen: true, tutorialOpen: true },
            ),
        ).toEqual({ type: "toggle-tutorial" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "t", target: { tagName: "BODY" } },
                { ...baseContext(), modalOpen: true, tutorialOpen: false },
            ),
        ).toBeNull();

        const editableTargets = [
            { tagName: "INPUT" },
            { tagName: "TEXTAREA" },
            { tagName: "SELECT" },
            { tagName: "DIV", getAttribute: (name: string) => (name === "contenteditable" ? "true" : null) },
        ];
        for (const target of editableTargets) {
            expect(isEditableKeyboardTarget(target)).toBe(true);
            expect(
                resolveSkullKingKeyboardAction({ key: "1", target }, baseContext()),
            ).toBeNull();
            expect(
                resolveSkullKingKeyboardAction({ key: "Enter", target }, baseContext()),
            ).toBeNull();
            expect(
                resolveSkullKingKeyboardAction({ key: "t", target }, baseContext()),
            ).toBeNull();
        }
        for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
            expect(
                resolveSkullKingKeyboardAction(
                    { key: "ArrowRight", target: { tagName: "BODY" }, ...modifier },
                    baseContext(),
                ),
            ).toBeNull();
        }
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowRight", target: { tagName: "BODY" } },
                { ...baseContext(), spectator: true },
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "ArrowRight", target: { tagName: "BODY" } },
                { ...baseContext(), absent: true },
            ),
        ).toBeNull();
    });

    it("annonce les paliers de chrono sans répétition ni retour en arrière", () => {
        expect(SKULL_KING_TIMER_MILESTONES).toEqual([10, 5, 3, 2, 1]);
        expect(nextTimerMilestone(11, new Set())).toBeNull();
        expect(nextTimerMilestone(10, new Set())).toEqual({
            announce: 10,
            passed: [10],
            message: "Il reste 10 secondes.",
        });
        expect(nextTimerMilestone(10, new Set([10]))).toBeNull();
        expect(nextTimerMilestone(4, new Set())).toEqual({
            announce: 5,
            passed: [10, 5],
            message: "Il reste 5 secondes.",
        });
        expect(nextTimerMilestone(1, new Set([10, 5]))).toEqual({
            announce: 1,
            passed: [3, 2, 1],
            message: "Il reste 1 seconde.",
        });
        expect(nextTimerMilestone(1, new Set([10, 5, 3, 2, 1]))).toBeNull();
        expect(nextTimerMilestone(0, new Set())).toBeNull();
    });
});

describe("Le Roi des Crânes — clavier et lecteur d'écran dans le jeu monté", () => {
    it("parcourt la main aux flèches puis joue la carte sélectionnée avec Entrée", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());

        expect(liveRegion(container, "assist").textContent).toBe(
            "C'est à ton tour de jouer.",
        );
        const cards = Array.from(
            container.querySelectorAll<HTMLButtonElement>("[data-sk-card]"),
        );
        expect(cards.map((card) => card.dataset.skCard)).toEqual(["G01", "Y02"]);
        expect(cards[0].getAttribute("aria-label")).toContain("jouable");
        expect(cards[0].getAttribute("aria-pressed")).toBe("false");

        pressKey(document.body, "ArrowRight");
        expect(document.activeElement).toBe(cards[0]);
        expect(cards[0].getAttribute("aria-pressed")).toBe("true");
        expect(cards[0].getAttribute("aria-label")).toContain("sélectionnée");

        pressKey(document.activeElement ?? document.body, "ArrowRight");
        expect(document.activeElement).toBe(cards[1]);
        expect(cards[1].getAttribute("aria-pressed")).toBe("true");
        expect(cards[0].getAttribute("aria-pressed")).toBe("false");

        pressKey(document.activeElement ?? document.body, "Enter");
        const plays = emittedEvents("skullking:play-card");
        expect(plays).toHaveLength(1);
        expect(plays[0].payload).toMatchObject({
            cardId: "Y02",
            expectedVersion: 4,
        });
    });

    it("sélectionne une carte au chiffre et la joue avec Espace", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        const cards = Array.from(
            container.querySelectorAll<HTMLButtonElement>("[data-sk-card]"),
        );
        pressKey(document.body, "1");
        expect(document.activeElement).toBe(cards[0]);
        expect(cards[0].getAttribute("aria-pressed")).toBe("true");
        pressKey(document.activeElement ?? document.body, " ");
        expect(emittedEvents("skullking:play-card")).toHaveLength(1);
        expect(emittedEvents("skullking:play-card")[0].payload).toMatchObject({
            cardId: "G01",
        });
    });

    it("choisit la mise au chiffre puis la valide avec Entrée", () => {
        const view = sampleView({
            phase: "BIDDING",
            cardsDealt: 3,
            self: {
                ...sampleView().self!,
                handCount: 2,
                hand: ["G01", "Y02"],
                bid: null,
                bidSubmitted: false,
            },
        });
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState({ view }));

        expect(liveRegion(container, "assist").textContent).toBe("Choisis ta mise.");
        const bidButton = container.querySelector<HTMLButtonElement>(
            'button[aria-label="Mise 2"]',
        );
        expect(bidButton).not.toBeNull();
        expect(bidButton?.getAttribute("aria-pressed")).toBe("false");

        pressKey(document.body, "2");
        expect(bidButton?.getAttribute("aria-pressed")).toBe("true");
        expect(emittedEvents("skullking:bid")).toHaveLength(0);

        pressKey(document.body, "Enter");
        const bids = emittedEvents("skullking:bid");
        expect(bids).toHaveLength(1);
        expect(bids[0].payload).toMatchObject({ value: 2 });
    });

    it("n'intercepte pas la frappe dans un champ de saisie", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        const cards = Array.from(
            container.querySelectorAll<HTMLButtonElement>("[data-sk-card]"),
        );
        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();

        pressKey(input, "ArrowRight");
        pressKey(input, "1");
        pressKey(input, "Enter");
        pressKey(input, "t");

        expect(cards[0].getAttribute("aria-pressed")).toBe("false");
        expect(emittedEvents("skullking:play-card")).toHaveLength(0);
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it("ouvre le tutoriel avec T puis ?, et le ferme avec Échap", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());

        pressKey(document.body, "t");
        let dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain("Comment jouer");
        expect(liveRegion(container, "event")).toBeTruthy();

        pressKey(document.activeElement ?? document.body, "Escape");
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        pressKey(document.body, "?", { shiftKey: true });
        dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
        expect(dialog).not.toBeNull();

        pressKey(document.activeElement ?? document.body, "Escape");
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    });

    it("ouvre et ferme le tableau des scores avec S sans intercepter un champ de saisie", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();
        pressKey(document.body, "s");
        expect(container.querySelector("#da-sk-scoreboard")).not.toBeNull();
        const button = Array.from(container.querySelectorAll("button")).find(
            (item) => item.getAttribute("aria-controls") === "da-sk-scoreboard",
        );
        expect(button?.getAttribute("aria-expanded")).toBe("true");
        pressKey(document.body, "s");
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();

        const input = document.createElement("input");
        document.body.appendChild(input);
        input.focus();
        pressKey(input, "s");
        expect(container.querySelector("#da-sk-scoreboard")).toBeNull();
    });

    it("fusionne absence et statut dans une seule bande et pose la pastille sur mon siège", () => {
        const { container } = mountGame();
        const base = sampleState();
        const absentView = sampleView();
        absentView.self = { ...absentView.self!, id: "p-self" };
        absentView.players = absentView.players.map((player) =>
            player.seat === 0 ? { ...player, id: "p-self" } : player,
        );
        emitServerEvent("skullking:state", {
            ...base,
            view: absentView,
            lobby: {
                ...base.lobby,
                players: base.lobby.players.map((player) =>
                    player.id === "p-self" ? { ...player, absent: true } : player,
                ),
            },
        });
        const statusRow = container.querySelector(".da-sk-status-row");
        expect(statusRow?.textContent).toContain("Tu es absent");
        expect(statusRow?.querySelector("button")?.textContent).toContain("Je reviens");
        expect(container.querySelector(".da-sk-absent-banner")).toBeNull();
        expect(container.querySelector(".da-sk-self")?.textContent).toContain(
            "Bot actif · Je reviens",
        );
        expect(
            container.querySelector('.da-sk-self [data-absent="true"]'),
        ).not.toBeNull();

        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({ phase: "TRICK_RESOLVE", turnSeat: null }),
            }),
        );
        const resolutionRow = container.querySelector(".da-sk-status-row");
        expect(resolutionRow?.textContent).toContain("Résolution du pli");
        expect(container.textContent).not.toContain("Résolution du pli en cours...");
    });

    it("ferme le dialogue de sortie avec Échap", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        const more = container.querySelector<HTMLButtonElement>(
            'button[aria-label="Plus d\'options"]',
        );
        expect(more).not.toBeNull();
        click(more!);
        const quit = Array.from(container.querySelectorAll("button")).find(
            (button) => button.textContent?.trim() === "Quitter",
        );
        expect(quit).toBeTruthy();
        click(quit!);
        const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain("Quitter la partie ?");

        pressKey(document.activeElement ?? document.body, "Escape");
        expect(document.querySelector('[role="dialog"]')).toBeNull();
    });
});

describe("Le Roi des Crânes — annonces aria-live du chrono", () => {
    function mountWithTimer(overrides: Partial<SkullKingStateMessage> = {}) {
        const mounted = mountGame();
        emitServerEvent(
            "skullking:state",
            sampleState({
                serverTime: 1_700_000_000_000,
                timer: {
                    kind: "card",
                    deadlineAt: 1_700_000_011_000,
                    seat: 0,
                    durationMs: 20_000,
                    reserveMs: 0,
                },
                ...overrides,
            }),
        );
        return mounted;
    }

    it("annonce 10 s, 5 s puis 1 s sans répétition et sans écraser les événements", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(1_700_000_000_000));
        const { container, unmount } = mountWithTimer();
        try {
            const timerRegion = liveRegion(container, "timer");
            expect(timerRegion.textContent).toBe("");

            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(timerRegion.textContent).toBe("Il reste 10 secondes.");
            const spanAt10 = timerRegion.querySelector("span");

            act(() => {
                vi.advanceTimersByTime(500);
            });
            expect(timerRegion.textContent).toBe("Il reste 10 secondes.");
            expect(timerRegion.querySelector("span")).toBe(spanAt10);

            act(() => {
                vi.advanceTimersByTime(4500);
            });
            expect(timerRegion.textContent).toBe("Il reste 5 secondes.");
            const spanAt5 = timerRegion.querySelector("span");
            expect(spanAt5).not.toBe(spanAt10);

            act(() => {
                vi.advanceTimersByTime(4000);
            });
            expect(timerRegion.textContent).toBe("Il reste 1 seconde.");
            const spanAt1 = timerRegion.querySelector("span");

            act(() => {
                vi.advanceTimersByTime(250);
            });
            expect(timerRegion.textContent).toBe("Il reste 1 seconde.");
            expect(timerRegion.querySelector("span")).toBe(spanAt1);

            emitServerEvent("skullking:event", {
                event: { type: "CARD_PLAYED", seat: 1, cardId: "G01" },
            });
            expect(liveRegion(container, "event").textContent).toContain("Mousse joue");
            expect(timerRegion.textContent).toBe("Il reste 1 seconde.");
        } finally {
            unmount();
            vi.useRealTimers();
        }
    });

    it("n'annonce rien pour le chrono d'un autre siège et réannonce après nouvelle échéance", () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(1_700_000_000_000));
        const { container, unmount } = mountWithTimer({
            timer: {
                kind: "card",
                deadlineAt: 1_700_000_011_000,
                seat: 1,
                durationMs: 20_000,
                reserveMs: 0,
            },
        });
        try {
            const timerRegion = liveRegion(container, "timer");
            act(() => {
                vi.advanceTimersByTime(10_000);
            });
            expect(timerRegion.textContent).toBe("");

            emitServerEvent(
                "skullking:state",
                sampleState({
                    serverTime: 1_700_000_010_000,
                    timer: {
                        kind: "card",
                        deadlineAt: 1_700_000_021_000,
                        seat: 0,
                        durationMs: 20_000,
                        reserveMs: 0,
                    },
                }),
            );
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(timerRegion.textContent).toBe("Il reste 10 secondes.");
        } finally {
            unmount();
            vi.useRealTimers();
        }
    });
});
