// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import { SkullKingHandOverlay } from "@/components/games/skull-king/SkullKingHandOverlay";
import { SkullKingCardMemo } from "@/components/games/skull-king/SkullKingCardMemo";
import { SkullKingScoreboard } from "@/components/games/skull-king/SkullKingScoreboard";
import { SkullKingRoomBrowser } from "@/components/games/skull-king/SkullKingLobby";
import { botPortraitUrl, portraitInitials } from "@/components/games/skull-king/SkullKingPortrait";
import {
    cardMemoSummary,
    cardValueSummary,
    NUMBERED_CARD_SUMMARY,
} from "@/components/games/skull-king/skull-king-card-copy";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";
import { SKULL_KING_CARDS } from "@/lib/games/skull-king";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView, TrickRecordView } from "@/lib/games/skull-king/view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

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

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    return {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: {
            includeAdvanced: false,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        },
        hostPlayerId: "p1",
        round: 2,
        totalRounds: 10,
        cardsDealt: 3,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 60,
        discardPileCount: 1,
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
            score: 20,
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
                score: 20,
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
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "bot-2",
                name: "Capitaine",
                seat: 2,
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
            {
                id: "bot-3",
                name: "Amiral",
                seat: 3,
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
        ...overrides,
    };
}

function sampleResolution(overrides: Partial<TrickRecordView> = {}): TrickRecordView {
    return {
        trickIndex: 0,
        leaderSeat: 0,
        plays: [
            { seat: 0, cardId: "G14", isExtraVolley: false, removed: null },
            { seat: 1, cardId: "Y02", isExtraVolley: false, removed: null },
        ],
        winnerSeat: 0,
        winningPlayIndex: 0,
        destroyed: false,
        discarded: false,
        nextLeaderSeat: 1,
        davySeat: null,
        davyDestroyedCardIds: [],
        removedPirateCardIds: [],
        activeCreature: null,
        lootAlliances: [],
        volleyOwnerSeat: null,
        ...overrides,
    };
}

const LOBBY_PLAYERS = {
    mousse: {
        id: "bot-1",
        name: "Mousse",
        avatar: null,
        isBot: true,
        botLevel: "mousse" as const,
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
    },
    capitaine: {
        id: "bot-2",
        name: "Capitaine",
        avatar: null,
        isBot: true,
        botLevel: "capitaine" as const,
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
    },
    amiral: {
        id: "bot-3",
        name: "Amiral",
        avatar: null,
        isBot: true,
        botLevel: "amiral" as const,
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
    },
    human: {
        id: "p1",
        name: "Alice",
        avatar: "https://cdn.discordapp.com/avatars/1/a.png",
        isBot: false,
        botLevel: null,
        ready: true,
        connected: true,
        isHost: true,
        absent: false,
        left: false,
    },
};

function sampleState(overrides: Partial<SkullKingStateMessage> = {}): SkullKingStateMessage {
    return {
        roomId: "SK-V5",
        status: "IN_GAME",
        view: sampleView(),
        lobby: {
            hostUserId: "u-self",
            players: [
                LOBBY_PLAYERS.human,
                LOBBY_PLAYERS.mousse,
                LOBBY_PLAYERS.capitaine,
                LOBBY_PLAYERS.amiral,
            ],
            spectators: 0,
            config: { ...sampleView().config },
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

function mountGame(state?: SkullKingStateMessage) {
    const page = document.createElement("div");
    page.id = "skull-king-page";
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
                initialRoomId: "SK-V5",
            }),
        );
    });
    if (state) emitServerEvent("skullking:state", state);
    return { container, page, root };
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

let fullscreenElement: Element | null = null;
const originalFullscreenElement = Object.getOwnPropertyDescriptor(
    document,
    "fullscreenElement",
);

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
    if (originalFullscreenElement) {
        Object.defineProperty(document, "fullscreenElement", originalFullscreenElement);
    } else {
        delete (document as { fullscreenElement?: unknown }).fullscreenElement;
    }
});

function setFullscreen(element: Element | null) {
    fullscreenElement = element;
    act(() => {
        document.dispatchEvent(new Event("fullscreenchange"));
    });
}

function mockFullscreen() {
    fullscreenElement = null;
    Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => fullscreenElement,
    });
}

describe("Le Chouque v5 — portail des modales en plein écran", () => {
    it("déplace l'hôte de la modale dans l'élément plein écran puis le ramène dans body", () => {
        mockFullscreen();
        const page = document.createElement("div");
        page.id = "skull-king-page";
        const root = document.createElement("div");
        root.className = "da-sk-root";
        root.setAttribute("data-da", "wakfu");
        root.setAttribute("data-block", "emeraude");
        root.setAttribute("data-theme", "sombre");
        page.appendChild(root);
        document.body.appendChild(page);
        const host = document.createElement("div");
        root.appendChild(host);
        const modalRoot = createRoot(host);
        roots.push(modalRoot);
        containers.push(page);

        act(() => {
            modalRoot.render(
                React.createElement(
                    MiniGameDialog,
                    {
                        open: true,
                        onClose: () => undefined,
                        titleId: "v5-dialog-title",
                        descriptionId: "v5-dialog-desc",
                    },
                    React.createElement("h2", { id: "v5-dialog-title" }, "Modale v5"),
                    React.createElement("p", { id: "v5-dialog-desc" }, "Contenu"),
                ),
            );
        });
        const portalHost = document.querySelector<HTMLElement>(".da-minijeux-dialog-portal");
        expect(portalHost).not.toBeNull();
        expect(portalHost?.parentElement).toBe(document.body);
        expect(portalHost?.getAttribute("data-da")).toBe("wakfu");
        expect(portalHost?.getAttribute("data-block")).toBe("emeraude");
        expect(portalHost?.getAttribute("data-theme")).toBe("sombre");
        expect(portalHost?.getAttribute("data-sk-dialog")).toBe("true");
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Modale v5");

        setFullscreen(page);
        expect(portalHost?.parentElement).toBe(page);
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Modale v5");
        expect(portalHost?.getAttribute("data-da")).toBe("wakfu");
        expect(portalHost?.getAttribute("data-sk-dialog")).toBe("true");

        setFullscreen(null);
        expect(portalHost?.parentElement).toBe(document.body);
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Modale v5");
    });

    it("monte directement la modale dans l'élément déjà plein écran", () => {
        mockFullscreen();
        const page = document.createElement("div");
        page.id = "skull-king-page";
        document.body.appendChild(page);
        const container = document.createElement("div");
        container.className = "da-sk-root";
        container.setAttribute("data-da", "wakfu");
        page.appendChild(container);
        fullscreenElement = page;
        const root = createRoot(container);
        roots.push(root);
        containers.push(page);

        act(() => {
            root.render(
                React.createElement(
                    MiniGameDialog,
                    {
                        open: true,
                        onClose: () => undefined,
                        titleId: "v5-dialog-2",
                    },
                    React.createElement("h2", { id: "v5-dialog-2" }, "Déjà plein écran"),
                ),
            );
        });
        const portalHost = document.querySelector<HTMLElement>(".da-minijeux-dialog-portal");
        expect(portalHost).not.toBeNull();
        expect(portalHost?.parentElement).toBe(page);
        expect(page.querySelector('[role="dialog"]')?.textContent).toContain(
            "Déjà plein écran",
        );
    });
});

describe("Le Chouque v5 — pli courant, dernier pli et score", () => {
    function renderTable(view: PlayerView) {
        return renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view,
                lobbyPlayers: [LOBBY_PLAYERS.human, LOBBY_PLAYERS.mousse],
                activeSeat: view.turnSeat,
                lastWinnerTick: 1,
            }),
        );
    }

    it("score et fin de partie gardent le dernier pli résolu", () => {
        for (const phase of ["ROUND_SCORING", "GAME_END", "TRICK_RESOLVE"] as const) {
            const view = sampleView({
                phase,
                turnSeat: null,
                lastResolution: sampleResolution(),
            });
            const html = renderTable(view);
            expect(html, phase).toContain("Dernier pli (Pli 1)");
            expect(html, phase).toContain("Pli remporté par Alice");
            expect(html, phase).toContain("/cards/v1/G14-420.webp");
            expect(html, phase).toContain('data-resolved="true"');
        }
    });

    it("un nouveau pli vide en TRICK_PLAY affiche PLI N, l'entameur et « À toi d'entamer »", () => {
        const view = sampleView({
            phase: "TRICK_PLAY",
            turnSeat: 0,
            trick: {
                ...sampleView().trick!,
                index: 1,
                leaderSeat: 0,
                plays: [],
            },
            lastResolution: sampleResolution(),
        });
        const html = renderTable(view);
        expect(html).toContain("Pli 2");
        expect(html).toContain("Alice entame le pli");
        expect(html).toContain("Aucune carte posée sur ce pli.");
        expect(html).toMatch(/À toi d(?:&#x27;|')entamer le pli\./);
        expect(html).not.toContain("Dernier pli");
        expect(html).not.toContain("Pli remporté par Alice");
        expect(html).toContain('data-display="current"');

        const botLeads = sampleView({
            phase: "TRICK_PLAY",
            turnSeat: 1,
            trick: {
                ...sampleView().trick!,
                index: 1,
                leaderSeat: 1,
                plays: [],
            },
            lastResolution: sampleResolution(),
        });
        const botHtml = renderTable(botLeads);
        expect(botHtml).toContain("Mousse entame le pli");
        expect(botHtml).not.toContain("À toi d");
        expect(botHtml).not.toContain("Dernier pli");
    });
});

describe("Le Chouque v5 — sièges médaillons, portraits et tour actif", () => {
    it("affiche des portraits originaux distincts pour les bots, l'avatar Discord et le repli initiales", () => {
        const view = sampleView();
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view,
                lobbyPlayers: [
                    LOBBY_PLAYERS.human,
                    LOBBY_PLAYERS.mousse,
                    LOBBY_PLAYERS.capitaine,
                    LOBBY_PLAYERS.amiral,
                ],
                activeSeat: 0,
                lastWinnerTick: 1,
            }),
        );
        expect(html).toContain("https://cdn.discordapp.com/avatars/1/a.png");
        expect(html).toContain("/assets/games/skull-king/portraits/bot-mousse.svg");
        expect(html).toContain("/assets/games/skull-king/portraits/bot-capitaine.svg");
        expect(html).toContain("/assets/games/skull-king/portraits/bot-amiral.svg");
        const urls = [botPortraitUrl("mousse"), botPortraitUrl("capitaine"), botPortraitUrl("amiral")];
        expect(new Set(urls).size).toBe(3);
        for (const url of urls) {
            expect(existsSync(resolve(process.cwd(), "public", url.replace(/^\//, "")))).toBe(true);
        }
        expect(portraitInitials("Bob Martin")).toBe("BM");
        expect(portraitInitials("Alice")).toBe("AL");
        // Lobby sans avatar Discord : repli initiales (jamais une image externe).
        const noAvatarHtml = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view,
                lobbyPlayers: [{ ...LOBBY_PLAYERS.human, avatar: null }],
                activeSeat: 0,
                lastWinnerTick: 1,
            }),
        );
        expect(noAvatarHtml).toContain('data-sk-portrait="initials"');
        expect(noAvatarHtml).toContain(">AL<");
    });

    it("marque le siège actif (anneau, chevron, chrono), le gagnant et l'entameur", () => {
        const view = sampleView({
            turnSeat: 1,
            trick: {
                ...sampleView().trick!,
                index: 1,
                leaderSeat: 2,
                plays: [],
            },
            lastResolution: sampleResolution(),
        });
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view,
                lobbyPlayers: [
                    LOBBY_PLAYERS.human,
                    LOBBY_PLAYERS.mousse,
                    LOBBY_PLAYERS.capitaine,
                    LOBBY_PLAYERS.amiral,
                ],
                activeSeat: 1,
                lastWinnerTick: 1,
                timer: {
                    kind: "card",
                    deadlineAt: 1_700_000_020_000,
                    seat: 1,
                    durationMs: 20_000,
                    reserveMs: 0,
                },
                serverTime: 1_700_000_000_000,
                serverOffset: 0,
            }),
        );
        expect(html).toContain('data-seat="1"');
        expect(html).toMatch(
            /class="da-sk-seat"[^>]*data-seat="1"[^>]*data-active="true"|data-seat="1"[^>]*data-active="true"/,
        );
        expect(html).toContain("da-sk-seat-chevron");
        expect(html).toContain("da-sk-turn-ring");
        expect(html).toMatch(/data-leader="true"/);
        expect(html).toContain("Entame");
        // Pas de badge visuel redondant : le libellé de tour reste sr-only.
        expect(html).toContain('class="sr-only da-sk-seat-turn-hint"');
        expect(html).not.toContain('class="da-sk-turn-tag"');
        expect(html).not.toContain('class="da-sk-turn-self"');

        const resolved = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView({
                    phase: "ROUND_SCORING",
                    turnSeat: null,
                    lastResolution: sampleResolution(),
                }),
                lobbyPlayers: [LOBBY_PLAYERS.human, LOBBY_PLAYERS.mousse],
                activeSeat: null,
                lastWinnerTick: 1,
            }),
        );
        expect(resolved).toMatch(/data-seat="0"[^>]*data-winner="true"|data-winner="true"[^>]*data-seat="0"/);
    });
});

describe("Le Chouque v5 — table, HUD, aide unique et confort", () => {
    it("déplace le bandeau de tour dans la barre de statut et garde la DA", () => {
        mockFullscreen();
        const { container } = mountGame(sampleState());
        const statusRow = container.querySelector(".da-sk-status-row");
        expect(statusRow?.querySelector(".da-sk-turn-banner-layer")).not.toBeNull();
        expect(statusRow?.textContent).toContain("C'est à toi — clique une carte puis valide.");
        expect(container.querySelector(".da-sk-playfield .da-sk-turn-banner-layer")).toBeNull();
        expect(statusRow?.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
        const css = read("src/app/da-wakfu.css");
        const v5 = css.slice(css.indexOf("LE CHOUQUE — v5"));
        expect(v5).toContain(".da-sk-status-row .da-sk-turn-banner-layer");
        expect(v5).toMatch(/\.da-sk-status-row:has\([\s\S]*data-visible="true"[\s\S]*\)\s*\.da-sk-status/);
        expect(v5).toMatch(/\.da-sk-status-row \.da-sk-turn-banner\s*\{[^}]*flex-direction:\s*row/);
    });

    it("n'a plus qu'un bouton Aide et un menu ⋯ avec sons, plein écran et quitter", () => {
        mockFullscreen();
        Object.defineProperty(document, "fullscreenEnabled", {
            configurable: true,
            get: () => true,
        });
        const { container } = mountGame(sampleState());
        expect(container.querySelector('button[aria-label="Aide"]')).not.toBeNull();
        expect(container.querySelector('button[aria-label="Plus d\'options"]')).not.toBeNull();
        const headerButtons = Array.from(container.querySelectorAll(".da-mg-header-actions button")).map(
            (button) => button.textContent?.trim(),
        );
        expect(headerButtons).not.toContain("Règles");
        expect(headerButtons).not.toContain("Comment jouer ?");

        click(container.querySelector('button[aria-label="Aide"]')!);
        const helpMenu = document.querySelector('[role="menu"][aria-label="Aide"]');
        expect(helpMenu?.textContent).toContain("Tutoriel");
        expect(helpMenu?.textContent).toContain("Règles & référence");
        expect(helpMenu?.textContent).toContain("Aide-mémoire");
        expect(helpMenu?.textContent).toContain("Raccourcis");
        click(container.querySelector('button[aria-label="Raccourcis clavier"]')!);
        const shortcuts = document.querySelector<HTMLElement>(".da-sk-shortcuts-dialog");
        expect(shortcuts?.textContent).toContain("Raccourcis clavier");
        expect(shortcuts?.querySelectorAll("kbd").length).toBeGreaterThanOrEqual(5);
        act(() => {
            document.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
            );
        });
        expect(document.querySelector(".da-sk-shortcuts-dialog")).toBeNull();

        click(container.querySelector('button[aria-label="Plus d\'options"]')!);
        const moreMenu = document.querySelector('[role="menu"][aria-label="Plus d\'options"]');
        expect(moreMenu?.textContent).toContain("Couper les sons");
        expect(moreMenu?.textContent).toContain("Plein écran");
        expect(moreMenu?.textContent).toContain("Quitter");
    });

    it("ouvre l'aide-mémoire via Aide et affiche le résumé court des cartes numérotées", () => {
        mockFullscreen();
        const view = sampleView();
        const memoHtml = renderToStaticMarkup(
            React.createElement(SkullKingCardMemo, {
                open: true,
                view,
                onClose: () => undefined,
            }),
        );
        expect(memoHtml).toContain(NUMBERED_CARD_SUMMARY);
        const g01 = SKULL_KING_CARDS.find((card) => card.id === "G01")!;
        expect(cardMemoSummary(g01, getCardDetail("G01"))).toBe(NUMBERED_CARD_SUMMARY);
        const { container } = mountGame(sampleState());
        click(container.querySelector('button[aria-label="Aide"]')!);
        click(container.querySelector('button[aria-label="Aide-mémoire des cartes"]')!);
        expect(document.querySelector(".da-sk-memo-dialog")).not.toBeNull();
    });

    it("affiche le chrono dans la fiche carte et remplace « Carte spéciale » par la famille réelle", () => {
        mockFullscreen();
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
        try {
            const { container } = mountGame(
                sampleState({
                    timer: {
                        kind: "card",
                        deadlineAt: 1_700_000_012_000,
                        seat: 0,
                        durationMs: 20_000,
                        reserveMs: 0,
                    },
                }),
            );
            // Le chrono est visible dans le HUD avant le zoom.
            expect(container.querySelector('[role="timer"]')).not.toBeNull();
            const zoomButtons = Array.from(
                container.querySelectorAll<HTMLButtonElement>(".da-sk-hand-zoom"),
            );
            expect(zoomButtons.length).toBeGreaterThanOrEqual(2);
            // Dernière carte de la main : X_KRAKEN (créature marine).
            click(zoomButtons[1]);
            const dialog = document.querySelector<HTMLElement>(".da-sk-zoom-desc")?.closest('[role="dialog"]');
            expect(dialog).not.toBeNull();
            expect(dialog?.querySelector('.da-sk-zoom-timer [role="timer"]')).not.toBeNull();
            expect(dialog?.querySelector(".da-sk-zoom-timer")?.textContent).toContain("12s");
            expect(dialog?.querySelector(".da-sk-zoom-value")?.textContent).toBe("Créature marine");
            expect(dialog?.querySelector(".da-sk-zoom-value")?.textContent).not.toContain(
                "Carte spéciale",
            );
        } finally {
            nowSpy.mockRestore();
        }
        const overlay = renderToStaticMarkup(
            React.createElement(SkullKingHandOverlay, {
                open: true,
                hand: ["X_KRAKEN", "P_ROSIE"],
                round: 2,
                cardsDealt: 2,
                onClose: () => undefined,
            }),
        );
        expect(overlay).toContain("Créature marine");
        expect(overlay).toContain("Pirate");
        expect(overlay).not.toContain("Carte spéciale");
        expect(cardValueSummary(getCardDetail("X_KRAKEN"))).toBe("Créature marine");
        expect(cardValueSummary(getCardDetail("P_ROSIE"))).toBe("Pirate");
    });

    it("compacte le dock de main : état vide propre et validation explicite", () => {
        mockFullscreen();
        const { container } = mountGame(
            sampleState({
                view: sampleView({
                    self: { ...sampleView().self!, hand: [], handCount: 0 },
                }),
            }),
        );
        const empty = container.querySelector(".da-sk-hand-dock-empty");
        expect(empty).not.toBeNull();
        expect(empty?.textContent).toContain("Main vide");
        expect(container.querySelector(".da-sk-hand")).toBeNull();

        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({ version: 5 }),
            }),
        );
        const firstCard = container.querySelector<HTMLButtonElement>(".da-sk-hand-card");
        expect(firstCard).not.toBeNull();
        click(firstCard!);
        expect(container.querySelector(".da-sk-declare")?.textContent).toContain(
            "Jouer cette carte",
        );
        expect(container.querySelector(".da-sk-hand-hint")?.textContent).toContain("Valide");
        expect(container.querySelector(".da-sk-my-turn-tag")).toBeNull();
    });

    it("garde le tableau des scores lisible sur desktop et la référence ≥ 14 px sans scroll horizontal", () => {
        mockFullscreen();
        const boardHtml = renderToStaticMarkup(
            React.createElement(SkullKingScoreboard, {
                view: sampleView(),
                lobbyPlayers: [],
            }),
        );
        expect(boardHtml).toContain("Les 10 manches se lisent en ligne");
        expect(boardHtml).toContain("data-sk-scroll-hint");
        const css = read("src/app/da-wakfu.css");
        const v5 = css.slice(css.indexOf("LE CHOUQUE — v5"));
        expect(v5).toContain(".da-sk-sb-scroll-hint");
        expect(v5).toMatch(/\.da-sk-sheet\[data-sheet="scoreboard"\][\s\S]*?width:\s*min\(94vw,\s*82rem\)/);
        expect(v5).toMatch(/data-phase="ROUND_SCORING"[\s\S]*?padding-bottom:/);
        const refCss = read("src/components/games/skull-king/skull-king-reference.module.css");
        expect(refCss).toMatch(/\.navScroll\s*\{[^}]*flex-wrap:\s*wrap/);
        expect(refCss).not.toMatch(/\.navScroll\s*\{[^}]*overflow-x:\s*auto/);
        expect(refCss).toMatch(/\.navLink\s*\{[^}]*white-space:\s*normal/);
        expect(refCss).toMatch(/\.paragraph\s*\{[^}]*font:[^;]*14\.5px/);
        expect(refCss).toMatch(/\.rowText\s*\{[^}]*font:[^;]*14px/);
        expect(refCss).toMatch(/\.pointCard\s*\{[^}]*font:[^;]*14px/);
        expect(refCss).toMatch(/\.calloutText\s*\{[^}]*font:[^;]*14px/);
        expect(refCss).toMatch(/\.sectionLead\s*\{[^}]*font:[^;]*14px/);
    });

    it("place le CTA de création au-dessus des options et replie les explications", () => {
        mockFullscreen();
        const html = renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, {
                roomList: [],
                activeRoom: null,
                connected: true,
                busy: false,
                draftConfig: sampleView().config,
                presetId: "classique",
                onPresetSelect: () => undefined,
                onDraftConfigChange: () => undefined,
                onCreate: () => undefined,
                onJoin: () => undefined,
                onList: () => undefined,
            }),
        );
        expect(html).toContain("da-sk-config-cta");
        expect(html).toContain("Créer le salon");
        expect(html.indexOf("Créer le salon")).toBeLessThan(html.indexOf('aria-label="Mode de score"'));
        expect(html).toContain("da-sk-config-more");
        expect(html).toContain("<details");
        expect(html).toContain("Explication des barèmes");
        // Les explications restent accessibles dans le DOM replié.
        expect(html).toContain("20 points par pli annoncé réussi");
    });

    it("respecte la DA Gouache dans le bloc v5 (tokens, pas de hex/gradient/flou/filter)", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE CHOUQUE — v5");
        expect(start).toBeGreaterThan(-1);
        const v5 = css.slice(start);
        expect(v5).toContain("var(--da-");
        expect(v5).toContain("color-mix(");
        expect(v5).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(v5).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        expect(v5).not.toMatch(/\bfilter\s*:/);
        expect(v5).toContain("prefers-reduced-motion: reduce");
        expect(v5).toContain('data-reduced="true"');
        for (const match of v5.matchAll(/border-radius:\s*([^;]+);/g)) {
            for (const px of match[1].match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(px), match[0]).toBeLessThanOrEqual(12);
            }
        }
        const percentRadii = [...v5.matchAll(/border-radius:\s*([^;]*%);/g)];
        expect(percentRadii.length).toBe(2);
        for (const match of percentRadii) {
            expect(match[1].trim()).toBe("50%");
        }
        expect(v5).toContain("/assets/games/skull-king/table/tavern-top.svg");
        for (const file of [
            "public/assets/games/skull-king/portraits/bot-mousse.svg",
            "public/assets/games/skull-king/portraits/bot-capitaine.svg",
            "public/assets/games/skull-king/portraits/bot-amiral.svg",
            "public/assets/games/skull-king/table/tavern-top.svg",
        ]) {
            const source = read(file);
            expect(source).toContain("<svg");
            const body = source.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, "");
            expect(body).not.toMatch(/<script|<text|https?:\/\/|href=/i);
        }
    });
});
