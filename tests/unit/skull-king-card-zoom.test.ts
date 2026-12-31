// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SKULL_KING_CARDS, type SkullKingConfig } from "@/lib/games/skull-king";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { SkullKingCardZoom } from "@/components/games/skull-king/SkullKingCardZoom";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const socketMock = vi.hoisted(() => {
    type Handler = (...args: unknown[]) => void;
    const handlers = new Map<string, Set<Handler>>();
    const emitted: Array<{ event: string; payload: unknown }> = [];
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

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;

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
        drawPileCount: 65,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 2,
            hand: ["G01", "X_SKULL_KING"],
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
        timer: {
            kind: "card",
            deadlineAt: 1_700_000_010_000,
            seat: 0,
            durationMs: 20_000,
            reserveMs: 0,
        },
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

function pressEscape() {
    act(() => {
        document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
    });
}

beforeEach(() => {
    socketMock.emitted.length = 0;
});

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
});

describe("Le Roi des Crânes — fiche lisible des cartes", () => {
    const SPECIAL_IDS = SKULL_KING_CARDS.filter((card) => card.kind === "special").map(
        (card) => card.id,
    );
    const EXPECTED_SPECIAL_KEYS = [
        "P_ROSIE",
        "P_BENDT",
        "P_RASCAL",
        "P_JUANITA",
        "P_HARRY",
        "X_TIGER",
        "X_SKULL_KING",
        "X_MERMAID_1",
        "X_MERMAID_2",
        "X_ESCAPE_1",
        "X_ESCAPE_2",
        "X_ESCAPE_3",
        "X_ESCAPE_4",
        "X_ESCAPE_5",
        "X_KRAKEN",
        "X_WHALE",
        "X_LOOT_1",
        "X_LOOT_2",
        "X_WILD15",
        "P_MARY",
        "X_FIRST_MATE",
        "X_STINGRAY",
        "X_WALK_PLANK",
        "X_DAVY_JONES",
        "X_LAST_VOLLEY",
    ];

    it("décrit les 25 cartes spéciales avec leur nom du catalogue et un effet propre", () => {
        expect([...SPECIAL_IDS].sort()).toEqual([...EXPECTED_SPECIAL_KEYS].sort());
        const descriptions = new Map<string, string>();
        for (const id of SPECIAL_IDS) {
            const card = SKULL_KING_CARDS.find((entry) => entry.id === id)!;
            const detail = getCardDetail(id);
            expect(detail.id, id).toBe(id);
            expect(detail.name, id).toBe(card.nameFr);
            expect(detail.familyLabel.length, id).toBeGreaterThan(2);
            expect(detail.valueLabel.length, id).toBeGreaterThan(2);
            expect(detail.description.length, id).toBeGreaterThan(30);
            expect(detail.description, id).not.toContain("non documenté");
            descriptions.set(id, detail.description);
        }
        expect(new Set(descriptions.values()).size).toBeGreaterThanOrEqual(19);
        expect(getCardDetail("X_KRAKEN").description).toContain("Détruit le pli entier");
        expect(getCardDetail("X_WHALE").description).toContain("plus haute valeur");
        expect(getCardDetail("X_STINGRAY").description).toContain("plus petite carte numérotée");
        expect(getCardDetail("X_DAVY_JONES").description).toContain("+20 par Créature marine");
        expect(getCardDetail("X_LAST_VOLLEY").description).toContain("carte supplémentaire");
        expect(getCardDetail("X_WALK_PLANK").description).toContain("Pirate standard");
        expect(getCardDetail("P_MARY").description).toContain("carte au hasard");
        expect(getCardDetail("X_FIRST_MATE").description).toContain("pouvoirs de tous les Pirates");
        expect(getCardDetail("X_WILD15").description).toContain("valeur 15");
        expect(getCardDetail("X_LOOT_1").description).toContain("alliance");
        expect(getCardDetail("X_MERMAID_1").description).toContain("+40");
        expect(getCardDetail("X_SKULL_KING").description).toContain("+30");
        expect(getCardDetail("X_TIGER").description).toContain("déclare Pirate ou Fuite");
        expect(getCardDetail("X_ESCAPE_1").description).toContain("Fuite");
        expect(getCardDetail("P_ROSIE").description).toContain("entamer le pli suivant");
        expect(getCardDetail("P_BENDT").description).toContain("pioche 2 cartes");
        expect(getCardDetail("P_RASCAL").description).toContain("parie 0, 10 ou 20");
        expect(getCardDetail("P_JUANITA").description).toContain("non distribuées");
        expect(getCardDetail("P_HARRY").description).toContain("mise de ±1");
    });

    it("décrit un échantillon de cartes couleur, les 7/8 de saison, le 0/14 et un id inconnu", () => {
        const g1 = getCardDetail("G01");
        expect(g1.name).toBe("Feuille de Vieux Grokoko 1");
        expect(g1.familyLabel).toBe("Carte couleur — Vert (Feuille de Vieux Grokoko)");
        expect(g1.valueLabel).toContain("Feuille de Vieux Grokoko");
        expect(g1.valueLabel).toContain("rang 1");
        expect(g1.description).toContain("couleur demandée");

        const k14 = getCardDetail("K14");
        expect(k14.name).toBe("Pavillon du Chouque 14");
        expect(k14.familyLabel).toBe("Atout — Noir/atout (Pavillon du Chouque)");
        expect(k14.valueLabel).toContain("atout");
        expect(k14.description).toContain("+20");

        const y14 = getCardDetail("Y14");
        expect(y14.description).toContain("+10");

        const b7x = getCardDetail("B07X");
        expect(b7x.name).toContain("7 de la Marée");
        expect(b7x.description).toContain("retire 5 points");

        const g8x = getCardDetail("G08X");
        expect(g8x.name).toContain("8 de la Marée");
        expect(g8x.description).toContain("+5");

        const k014 = getCardDetail("K00_14");
        expect(k014.name).toContain("0/14 du Cycle de Moon");
        expect(k014.valueLabel).toContain("0 ou 14");
        expect(k014.description).toContain("Interdite à 2 joueurs");

        const unknown = getCardDetail("INCONNU_99");
        expect(unknown.name).toBe("INCONNU_99");
        expect(unknown.valueLabel).toBe("Carte inconnue");
        expect(unknown.description).toContain("pas reconnue");
    });
});

describe("Le Roi des Crânes — zoom de carte accessible", () => {
    it("rend la fiche modale en SSR (image 560, nom, description, fermer, DA)", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingCardZoom, {
                open: true,
                cardId: "X_SKULL_KING",
                hand: ["G01", "X_SKULL_KING"],

                onNavigate: () => undefined,
                onClose: () => undefined,
            }),
        );
        expect(html).toContain('role="dialog"');
        expect(html).toContain('aria-modal="true"');
        expect(html).toContain('aria-labelledby="da-sk-zoom-title"');
        expect(html).toContain('aria-describedby="da-sk-zoom-desc"');
        expect(html).toContain("Le Chouque");
        expect(html).toContain("/assets/games/skull-king/cards/v1/X_SKULL_KING-560.webp");
        expect(html).toContain('alt="Carte Le Chouque"');
        expect(html).toContain("Bat les cartes numérotées");
        expect(html).toContain('aria-label="Fermer"');
        expect(html).toContain('aria-label="Carte précédente"');
        expect(html).toContain('aria-label="Carte suivante"');
        expect(html).not.toMatch(HEX_COLOR);
        expect(html).not.toMatch(EMOJI);

        const empty = renderToStaticMarkup(
            React.createElement(SkullKingCardZoom, {
                open: false,
                cardId: "G01",
                onClose: () => undefined,
            }),
        );
        expect(empty).toBe("");
    });

    it("les nouveaux fichiers respectent la DA (pas de hex, emoji ni palette Tailwind)", () => {
        for (const file of [
            "src/components/games/skull-king/SkullKingCardZoom.tsx",
            "src/components/games/skull-king/SkullKingGame.tsx",
            "src/lib/games/skull-king/card-detail.ts",
        ]) {
            const code = codeOnly(read(file));
            expect(code, file).not.toMatch(HEX_COLOR);
            expect(code, file).not.toMatch(EMOJI);
            expect(code, file).not.toMatch(PALETTE_TAILWIND);
            expect(code, file).not.toContain("console.log");
            expect(code, file).not.toContain("backdrop-blur");
            expect(code, file).not.toMatch(/rounded-(?:2xl|3xl|\[[^\]]+\])/);
            expect(code, file).not.toMatch(/shadow-(?:xl|2xl)\b/);
            expect(code, file).not.toMatch(/linear-gradient|radial-gradient/);
        }
    });

    it("ouvre le zoom depuis chaque carte de la main sans poser la carte, Échap/fermer rendent le focus", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());

        const zoomButtons = Array.from(
            container.querySelectorAll<HTMLButtonElement>(".da-sk-hand-zoom"),
        );
        expect(zoomButtons).toHaveLength(2);
        for (const button of zoomButtons) {
            expect(button.tagName).toBe("BUTTON");
            expect(button.type).toBe("button");
            expect(button.disabled).toBe(false);
            expect(button.getAttribute("aria-label")).toMatch(/^Agrandir : /);
            expect(button.querySelector("svg")).not.toBeNull();
        }
        expect(zoomButtons[0].getAttribute("aria-label")).toBe("Agrandir : Feuille de Vieux Grokoko 1");
        expect(zoomButtons[1].getAttribute("aria-label")).toBe("Agrandir : Le Chouque");

        const cardButton = container.querySelector<HTMLButtonElement>(".da-sk-hand-card");
        expect(cardButton?.getAttribute("aria-pressed")).toBe("false");

        const trigger = zoomButtons[1];
        trigger.focus();
        expect(document.activeElement).toBe(trigger);
        click(trigger);

        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.getAttribute("aria-modal")).toBe("true");
        expect(dialog?.textContent).toContain("Le Chouque");
        expect(dialog?.querySelector("img")?.getAttribute("src")).toContain(
            "/X_SKULL_KING-560.webp",
        );
        expect(dialog?.textContent).toContain("Bat les cartes numérotées");
        expect(cardButton?.getAttribute("aria-pressed")).toBe("false");
        expect(
            socketMock.emitted.some((entry) => entry.event === "skullking:play-card"),
        ).toBe(false);

        const navButtons = Array.from(dialog!.querySelectorAll<HTMLButtonElement>("button"));
        const previous = navButtons.find(
            (button) => button.getAttribute("aria-label") === "Carte précédente",
        )!;
        click(previous);
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
            "Feuille de Vieux Grokoko 1",
        );

        pressEscape();
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(document.activeElement).toBe(trigger);

        trigger.focus();
        click(trigger);
        const closeButton = Array.from(
            document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button'),
        ).find((button) => button.getAttribute("aria-label") === "Fermer");
        expect(closeButton).toBeTruthy();
        click(closeButton!);
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(document.activeElement).toBe(trigger);
    });
});
