// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    formatTimerTotal,
    phaseNominalLabel,
    timerTotalSeconds,
} from "@/lib/games/skull-king/ui";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { AbilityPrompt, SkullKingConfig } from "@/lib/games/skull-king/types";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";
import { phaseLabel } from "@/components/games/skull-king/SkullKingTable";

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
            spectators: 1,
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
        timer: {
            kind: "card",
            deadlineAt: 1_700_000_010_000,
            seat: 0,
            durationMs: 20_000,
            reserveMs: 15_000,
        },
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
        ...overrides,
    };
}

function sampleLobbyState(): SkullKingStateMessage {
    const base = sampleState();
    if (!base.lobby) throw new Error("Fixture lobby incomplète");
    return {
        ...base,
        status: "LOBBY",
        view: null,
        timer: null,
        lobby: { ...base.lobby, canStart: true },
    };
}

const roots: Root[] = [];
const containers: HTMLElement[] = [];

let fullscreenEnabled = false;
let fullscreenElement: Element | null = null;
let originalFullscreenEnabled: PropertyDescriptor | undefined;
let originalFullscreenElement: PropertyDescriptor | undefined;
let originalExitFullscreen: PropertyDescriptor | undefined;

function restoreProperty(target: object, key: string, descriptor: PropertyDescriptor | undefined) {
    if (descriptor) {
        Object.defineProperty(target, key, descriptor);
        return;
    }
    delete (target as unknown as Record<string, unknown>)[key];
}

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

function findFullscreenButton(container: ParentNode): HTMLButtonElement | null {
    const find = () =>
        Array.from(container.querySelectorAll("button")).find((button) => {
            const text = button.textContent?.trim() ?? "";
            return text === "Plein écran" || text === "Quitter le plein écran";
        }) ?? null;
    const existing = find();
    if (existing) return existing;
    const more = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Plus d\'options"]',
    );
    if (more && more.getAttribute("aria-expanded") !== "true") {
        act(() => {
            more.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
    }
    return find();
}

beforeEach(() => {
    fullscreenEnabled = false;
    fullscreenElement = null;
    originalFullscreenEnabled = Object.getOwnPropertyDescriptor(document, "fullscreenEnabled");
    originalFullscreenElement = Object.getOwnPropertyDescriptor(document, "fullscreenElement");
    originalExitFullscreen = Object.getOwnPropertyDescriptor(document, "exitFullscreen");
    Object.defineProperty(document, "fullscreenEnabled", {
        configurable: true,
        get: () => fullscreenEnabled,
    });
    Object.defineProperty(document, "fullscreenElement", {
        configurable: true,
        get: () => fullscreenElement,
    });
});

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
    restoreProperty(document, "fullscreenEnabled", originalFullscreenEnabled);
    restoreProperty(document, "fullscreenElement", originalFullscreenElement);
    restoreProperty(document, "exitFullscreen", originalExitFullscreen);
});

describe("Le Roi des Crânes — libellés de phase et durée de chrono", () => {
    it("traduit chaque phase réelle en libellé humain", () => {
        expect(phaseNominalLabel("ROUND_START")).toBe("Début de manche");
        expect(phaseNominalLabel("BIDDING")).toBe("Mise");
        expect(phaseNominalLabel("BID_REVEAL")).toBe("Révélation des mises");
        expect(phaseNominalLabel("TRICK_PLAY")).toBe("Jeu de carte");
        expect(phaseNominalLabel("ABILITY_PENDING")).toBe("Pouvoir de pirate");
        expect(phaseNominalLabel("TRICK_RESOLVE")).toBe("Résolution du pli");
        expect(phaseNominalLabel("ROUND_SCORING")).toBe("Décompte des points");
        expect(phaseNominalLabel("GAME_END")).toBe("Fin de partie");
        expect(phaseNominalLabel("LOBBY")).toBe("Salon");
        expect(phaseNominalLabel("ABORTED")).toBe("Partie annulée");
        expect(phaseNominalLabel(null)).toBe("Salon");
        expect(phaseNominalLabel(undefined)).toBe("Salon");
        expect(phaseNominalLabel("UNKNOWN_PHASE")).toBe("Phase de jeu");
        expect(phaseNominalLabel("UNKNOWN_PHASE")).not.toBe("UNKNOWN_PHASE");
    });

    it("garde un seul libellé de phase, y compris ROUND_START, entre table et HUD", () => {
        expect(phaseLabel("ROUND_START")).toBe("Début de manche");
        expect(phaseLabel("BIDDING")).toBe(phaseNominalLabel("BIDDING"));
        expect(phaseLabel("TRICK_PLAY")).toBe(phaseNominalLabel("TRICK_PLAY"));
        expect(phaseLabel("ABILITY_PENDING")).toBe(phaseNominalLabel("ABILITY_PENDING"));
        expect(phaseLabel("ROUND_SCORING")).toBe(phaseNominalLabel("ROUND_SCORING"));
        expect(phaseLabel(null)).toBe("Salon");
    });

    it("convertit une durée de chrono en secondes entières sans dupliquer la validation", () => {
        expect(timerTotalSeconds(20_000)).toBe(20);
        expect(timerTotalSeconds(20_001)).toBe(21);
        expect(timerTotalSeconds(0)).toBeNull();
        expect(timerTotalSeconds(-1)).toBeNull();
        expect(timerTotalSeconds(null)).toBeNull();
        expect(timerTotalSeconds(undefined)).toBeNull();
        expect(timerTotalSeconds(Number.NaN)).toBeNull();
        expect(timerTotalSeconds(Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("formate la durée totale d'un chrono en minutes et secondes", () => {
        expect(formatTimerTotal(0)).toBe("0 s");
        expect(formatTimerTotal(-5)).toBe("0 s");
        expect(formatTimerTotal(Number.NaN)).toBe("0 s");
        expect(formatTimerTotal(30)).toBe("30 s");
        expect(formatTimerTotal(59.9)).toBe("59 s");
        expect(formatTimerTotal(60)).toBe("1 min");
        expect(formatTimerTotal(90)).toBe("1 min 30 s");
        expect(formatTimerTotal(125)).toBe("2 min 5 s");
    });
});

describe("Le Roi des Crânes — cadre plein écran, HUD et structure de jeu", () => {
    it("n'affiche le bouton plein écran que si document.fullscreenEnabled est vrai", () => {
        fullscreenEnabled = false;
        const { container } = mountGame();
        expect(findFullscreenButton(container)).toBeNull();
    });

    it("bascule le plein écran de #skull-king-page et suit fullscreenchange", () => {
        fullscreenEnabled = true;
        const { page, container } = mountGame();
        const requestFullscreen = vi.fn(() => {
            fullscreenElement = page;
            document.dispatchEvent(new Event("fullscreenchange"));
            return Promise.resolve();
        });
        Object.defineProperty(page, "requestFullscreen", {
            configurable: true,
            value: requestFullscreen,
        });
        const exitFullscreen = vi.fn(() => {
            fullscreenElement = null;
            document.dispatchEvent(new Event("fullscreenchange"));
            return Promise.resolve();
        });
        Object.defineProperty(document, "exitFullscreen", {
            configurable: true,
            value: exitFullscreen,
        });

        const button = findFullscreenButton(container);
        expect(button).not.toBeNull();
        expect(button?.getAttribute("aria-checked")).toBe("false");
        expect(button?.textContent).toContain("Plein écran");

        click(button!);
        expect(requestFullscreen).toHaveBeenCalledTimes(1);
        const active = findFullscreenButton(container);
        expect(active?.getAttribute("aria-checked")).toBe("true");
        expect(active?.textContent).toContain("Quitter le plein écran");

        click(active!);
        expect(exitFullscreen).toHaveBeenCalledTimes(1);
        const idle = findFullscreenButton(container);
        expect(idle?.getAttribute("aria-checked")).toBe("false");
        expect(idle?.textContent).toContain("Plein écran");
    });

    it("reste stable si le navigateur refuse le plein écran", async () => {
        fullscreenEnabled = true;
        const { page, container } = mountGame();
        const requestFullscreen = vi.fn(() => Promise.reject(new Error("refus")));
        Object.defineProperty(page, "requestFullscreen", {
            configurable: true,
            value: requestFullscreen,
        });
        click(findFullscreenButton(container)!);
        await act(async () => {
            await Promise.resolve();
        });
        expect(requestFullscreen).toHaveBeenCalledTimes(1);
        expect(findFullscreenButton(container)?.getAttribute("aria-checked")).toBe("false");
    });

    it("suit un changement plein écran externe (Échap)", () => {
        fullscreenEnabled = true;
        const { page, container } = mountGame();
        act(() => {
            fullscreenElement = page;
            document.dispatchEvent(new Event("fullscreenchange"));
        });
        expect(findFullscreenButton(container)?.getAttribute("aria-checked")).toBe("true");
        expect(findFullscreenButton(container)?.textContent).toContain("Quitter le plein écran");
        act(() => {
            fullscreenElement = null;
            document.dispatchEvent(new Event("fullscreenchange"));
        });
        expect(findFullscreenButton(container)?.getAttribute("aria-checked")).toBe("false");
    });

    it("retire l'écouteur fullscreenchange au démontage", () => {
        fullscreenEnabled = true;
        const removeSpy = vi.spyOn(document, "removeEventListener");
        const { unmount } = mountGame();
        act(() => unmount());
        expect(removeSpy).toHaveBeenCalledWith("fullscreenchange", expect.any(Function));
        removeSpy.mockRestore();
    });

    it("passe le shell en mode jeu, scinde le HUD et rend le chrono lisible", () => {
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
        try {
            const { container } = mountGame();
            emitServerEvent("skullking:state", sampleState());

            const shell = container.querySelector(".da-sk-root");
            expect(shell?.getAttribute("data-mode")).toBe("game");
            expect(container.querySelector(".da-sk-playfield")).not.toBeNull();
            const dock = container.querySelector(".da-sk-hand-dock");
            expect(dock).not.toBeNull();
            expect(dock?.querySelector(".da-sk-hand")).not.toBeNull();

            const meta = container.querySelector(".da-sk-hud-meta");
            const actions = container.querySelector(".da-sk-hud-actions");
            expect(meta).not.toBeNull();
            expect(actions).not.toBeNull();
            expect(meta?.textContent).toContain("Manche 1/10");
            expect(meta?.textContent).toContain("Jeu de carte");
            const actionsText = actions?.textContent ?? "";
            expect(actionsText).toContain("Salon");
            expect(actionsText).toContain("SK-TABLE1");

            const timer = actions?.querySelector('[role="timer"]');
            expect(timer).not.toBeNull();
            expect(timer?.textContent).toContain("Jeu de carte");
            expect(timer?.textContent).toContain("sur 20 s");
            expect(timer?.textContent).toContain("réserve 15s");
            expect(timer?.querySelector(".da-sk-timer-value")?.textContent).toBe("10s");
            expect(timer?.querySelector(".da-sk-timer-gauge-fill")?.getAttribute("style")).toContain(
                "width: 50%",
            );
            expect(timer?.getAttribute("aria-label")).toContain("Jeu de carte");
            expect(timer?.getAttribute("aria-label")).toContain("sur 20 s");
            expect(timer?.getAttribute("aria-label")).toContain("réserve 15 secondes");
        } finally {
            nowSpy.mockRestore();
        }
    });

    it("n'affiche pas de réserve quand elle est épuisée", () => {
        const nowSpy = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
        try {
            const { container } = mountGame();
            emitServerEvent(
                "skullking:state",
                sampleState({
                    timer: {
                        kind: "card",
                        deadlineAt: 1_700_000_010_000,
                        seat: 0,
                        durationMs: 20_000,
                        reserveMs: 0,
                    },
                }),
            );
            const timer = container.querySelector('[role="timer"]');
            expect(timer?.textContent).toContain("sur 20 s");
            expect(timer?.textContent).not.toContain("réserve");
            expect(timer?.getAttribute("aria-label")).not.toContain("réserve");
        } finally {
            nowSpy.mockRestore();
        }
    });

    it("masque le dock de main quand le pouvoir du joueur s'affiche en feuille", () => {
        const prompt: AbilityPrompt = {
            kind: "offer",
            playerId: 0,
            sourceCardId: "P_ROSIE",
            power: "rosie",
        };
        const { container } = mountGame();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    phase: "ABILITY_PENDING",
                    pendingAbility: { kind: "offer", playerId: 0, prompt },
                }),
            }),
        );
        expect(container.querySelector('.da-sk-sheet[data-sheet="ability"]')).not.toBeNull();
        expect(container.querySelector(".da-sk-hand-dock")).toBeNull();
    });

    it("garde la main quand le pouvoir en attente appartient à un autre joueur", () => {
        const prompt: AbilityPrompt = {
            kind: "offer",
            playerId: 1,
            sourceCardId: "P_ROSIE",
            power: "rosie",
        };
        const { container } = mountGame();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    phase: "ABILITY_PENDING",
                    pendingAbility: { kind: "offer", playerId: 1, prompt },
                }),
            }),
        );
        expect(container.querySelector('.da-sk-sheet[data-sheet="ability"]')).toBeNull();
        expect(container.querySelector(".da-sk-hand-dock")).not.toBeNull();
    });

    it("passe le shell en mode lobby et garde le contenu hors partie", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleLobbyState());
        expect(container.querySelector(".da-sk-root")?.getAttribute("data-mode")).toBe("lobby");
        expect(container.querySelector(".da-sk-playfield")).toBeNull();
    });

    it("passe le shell en mode browser avant toute salle", () => {
        const { container } = mountGame();
        expect(container.querySelector(".da-sk-root")?.getAttribute("data-mode")).toBe("browser");
    });
});

describe("Le Roi des Crânes — cadre CSS de la table lisible", () => {
    const css = read("src/app/da-wakfu.css");
    const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
    const sectionEnd = start >= 0 ? css.indexOf("Mini-jeux — Sigil-Guesser", start) : -1;
    const block =
        start >= 0 ? css.slice(start, sectionEnd > start ? sectionEnd : undefined) : "";

    it("la grille de jeu, la zone de jeu et le dock de main tiennent dans la hauteur", () => {
        expect(block).toMatch(/\.da-sk-root\[data-mode="game"\]\s*\{[^}]*display:\s*grid/);
        expect(block).toMatch(/\.da-sk-root\[data-mode="game"\]\s*\{[^}]*min-height:\s*0/);
        expect(block).toMatch(/\.da-sk-root\[data-mode="game"\]\s*\{[^}]*overflow:\s*hidden/);
        expect(block).toMatch(/\.da-sk-root\[data-mode="game"\]\s*\{[^}]*height:\s*100%/);
        expect(block).toMatch(/\.da-sk-playfield\s*\{[^}]*position:\s*relative/);
        expect(block).toMatch(/\.da-sk-playfield\s*\{[^}]*min-height:\s*0/);
        expect(block).toMatch(/\.da-sk-playfield\s*\{[^}]*overflow:\s*hidden/);
        expect(block).toMatch(/\.da-sk-hand-dock\s+\.da-sk-hand\s*\{[^}]*flex-wrap:\s*nowrap/);
        expect(block).toMatch(/\.da-sk-hand-dock\s+\.da-sk-hand\s*\{[^}]*overflow-x:\s*auto/);
        expect(block).toMatch(
            /\.da-sk-hand-dock\s+\.da-sk-hand\s*\{[^}]*scroll-snap-type:\s*x proximity/,
        );
        expect(block).toMatch(
            /\.da-sk-root\[data-mode="game"\]\s*>\s*\.da-mg-error\s*\{[^}]*grid-row:\s*2/,
        );
        expect(block).toMatch(
            /\.da-sk-root\s+\.da-minijeux-scene\s*\{[^}]*z-index:\s*-1/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s*>\s*\.da-sk-action-panel\s*\{[^}]*flex:\s*0 1 auto/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage\s*\{[^}]*flex:\s*1 1 0/,
        );
        expect(block).toMatch(/\.da-sk-hand-dock\s*\{[^}]*flex:\s*0 0 auto/);
        expect(block).toMatch(
            /\.da-sk-hand-dock\s*\{[^}]*max-height:\s*min\(42dvh,\s*19rem,\s*55%\)/,
        );
    });

    it("adapte le plateau, le centre et la main au cadre", () => {
        expect(block).toMatch(/\.da-sk-stage\.da-sk-stage-fit\s*\{[^}]*min-height:\s*0/);
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage\.da-sk-stage-fit\s*\{[^}]*display:\s*grid/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage\.da-sk-stage-fit\s*\{[^}]*grid-template-rows:\s*auto minmax\(0,\s*1fr\) auto/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage\.da-sk-stage-fit\s*\{[^}]*overflow:\s*hidden/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage-fit\s*>\s*\.da-sk-center\s*\{[^}]*max-height:\s*100%/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-stage-fit\s*>\s*\.da-sk-center\s*\{[^}]*overflow-y:\s*auto/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-center\[data-display="empty"\]\s+\.da-sk-trick-empty\s*\{[^}]*min-height:\s*0/,
        );
        expect(block).toMatch(
            /\.da-sk-playfield\s+\.da-sk-self\s+\.da-sk-seat\s*\{[^}]*flex-direction:\s*row/,
        );
        expect(block).toMatch(/\.da-sk-playfield\s+\.da-sk-center\s*\{[^}]*width:/);
        expect(block).toMatch(/\.da-sk-hand-dock\s+\.da-sk-hand-card\s*\{[^}]*min-width:\s*44px/);
        expect(block).toMatch(/\.da-sk-hand-dock\s+\.da-sk-hand-card\s*\{[^}]*min-height:\s*44px/);
        expect(block).toMatch(
            /\.da-sk-hand-dock\s+\.da-sk-hand-card\[data-playable="true"\]\s*\{[^}]*touch-action:\s*pan-x/,
        );
        expect(block).toMatch(
            /\.da-sk-drag-ghost\s*\{[^}]*position:\s*fixed[^}]*pointer-events:\s*none|\.da-sk-drag-ghost\s*\{[^}]*pointer-events:\s*none[\s\S]*?position:\s*fixed/,
        );
    });

    it("pose les tiroirs da-sk-sheet dans la zone de jeu sous les modales", () => {
        const sheet = block.match(/\.da-sk-sheet\s*\{[^}]*\}/)?.[0] ?? "";
        expect(sheet).toContain("position: absolute");
        expect(sheet).toContain("left: 0");
        expect(sheet).toContain("right: 0");
        expect(sheet).toContain("bottom: 0");
        expect(sheet).toContain("overflow-y: auto");
        expect(sheet).toMatch(/max-height:\s*min\(100%,\s*36rem\)/);
        const z = Number(sheet.match(/z-index:\s*(\d+)/)?.[1] ?? "999");
        expect(z).toBeGreaterThan(2);
        expect(z).toBeLessThan(50);
        expect(block).toMatch(
            /@media \(max-width: 480px\)\s*\{[\s\S]*?\.da-sk-sheet\s*\{[^}]*max-height:\s*60%/,
        );
        expect(block).toContain('.da-sk-sheet[data-sheet="score"]');
        expect(block).toContain('.da-sk-sheet[data-sheet="end"]');
        expect(block).toContain('.da-sk-sheet[data-sheet="ability"]');
    });

    it("adapte le plein écran de #skull-king-page et compacte sous 560 px de haut", () => {
        expect(block).toMatch(/#skull-king-page\.da-sk-page\s*\{[^}]*height:\s*calc\(100dvh - 6rem\)/);
        expect(block).toMatch(/#skull-king-page:fullscreen\s*\{[^}]*width:\s*100vw/);
        expect(block).toMatch(/#skull-king-page:fullscreen\s*\{[^}]*height:\s*100dvh/);
        expect(block).toMatch(/#skull-king-page:fullscreen\s*\{[^}]*border:\s*0/);
        expect(block).toMatch(/#skull-king-page:fullscreen\s*\{[^}]*border-radius:\s*0/);
        expect(block).toMatch(
            /#skull-king-page:fullscreen[\s\S]{0,300}\.da-sk-root\s*\{[^}]*height:\s*100%/,
        );
        const short = block.match(/@media \(max-height: 560px\)\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
        expect(short).toContain('.da-sk-root[data-mode="game"] .da-mg-header');
        expect(short).toContain(".da-sk-hud");
        expect(short).toContain(".da-sk-stage");
        expect(short).toContain(".da-sk-hand");
    });

    it("le chrono est lisible et la feuille reste dans la DA sans rayon > 12 px", () => {
        expect(block).toMatch(/\.da-sk-timer-value\s*\{[^}]*font:[^;]*\b(?:1[6-9]|2\d)px/);
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) =>
            match[1].trim(),
        );
        for (const radius of radii) {
            for (const value of radius.match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(value)).toBeLessThanOrEqual(12);
            }
        }
    });
});
