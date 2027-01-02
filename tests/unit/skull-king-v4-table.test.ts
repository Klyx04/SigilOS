// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    ambientSpec,
    ambientParticles,
    sceneTrickCardSize,
    SCENE_CARD_ASPECT,
    SCENE_TRICK_CARD_MAX_HEIGHT,
    SCENE_TRICK_CARD_MIN_HEIGHT,
} from "@/components/games/skull-king/scene/choreography";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import { SkullKingBiddingModal, bidHandColumns } from "@/components/games/skull-king/SkullKingBiddingModal";
import { SkullKingHandOverlay, handOverlayColumns } from "@/components/games/skull-king/SkullKingHandOverlay";
import {
    SkullKingCardMemo,
    memoFilterCards,
    SKULL_KING_MEMO_FILTERS,
} from "@/components/games/skull-king/SkullKingCardMemo";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { SkullKingConfig } from "@/lib/games/skull-king/types";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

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

function samplePlayer(
    seat: number,
    overrides: Partial<PlayerView["players"][number]> = {},
): PlayerView["players"][number] {
    return {
        id: seat === 0 ? "p1" : `bot-${seat}`,
        name: seat === 0 ? "Alice" : `Mousse ${seat}`,
        seat,
        isBot: seat !== 0,
        handCount: 5,
        bid: seat === 0 ? 2 : null,
        bidSubmitted: seat === 0,
        tricksWon: 0,
        score: 0,
        hasForcedCard: false,
        rascalBet: null,
        stance: null,
        ...overrides,
    };
}

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    const hand = ["G01", "Y02", "B03", "K04", "X_KRAKEN"];
    const players = [
        samplePlayer(0),
        samplePlayer(1, { bid: 1, bidSubmitted: true }),
        samplePlayer(2, { bid: 1, bidSubmitted: true }),
    ];
    return {
        ruleVersion: "2024.1",
        version: 4,
        phase: "BIDDING",
        config: { ...CLASSIC_CONFIG },
        hostPlayerId: "p1",
        round: 3,
        totalRounds: 10,
        cardsDealt: 5,
        roundLeaderSeat: 0,
        turnSeat: null,
        bidsRevealed: false,
        drawPileCount: 40,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: hand.length,
            hand,
            bid: null,
            bidSubmitted: false,
            tricksWon: 0,
            score: 20,
            hasForcedCard: false,
            forcedCard: null,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            peekedCards: null,
        },
        players,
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
        roomId: "SK-V4",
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
                    name: "Mousse 1",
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
                initialRoomId: "SK-V4",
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

function pressKey(key: string) {
    act(() => {
        document.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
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
    vi.useRealTimers();
});

describe("Le Chouque v4 — scène sans particules et tailles de cartes dynamiques", () => {
    const sceneSource = read("src/components/games/skull-king/SkullKingScene.tsx");
    const choreoSource = read("src/components/games/skull-king/scene/choreography.ts");

    it("n'affiche plus de particules/bulles dans la scène Pixi et garde l'ambiance sobre", () => {
        expect(sceneSource).not.toContain("ambientParticles(");
        expect(sceneSource).not.toContain("ambientParticlePosition");
        expect(sceneSource).not.toContain("ambientDots");
        expect(sceneSource).not.toContain("ambientParticlesSpec");
        expect(sceneSource).toContain("drawAmbient");
        expect(sceneSource).toContain("palette.amber");
        // Les fonctions pures d'ambiance restent exportées pour les tests existants.
        expect(choreoSource).toContain("export function ambientSpec");
        expect(choreoSource).toContain("export function ambientParticles");
        expect(
            ambientSpec({
                sceneEnabled: true,
                hidden: false,
                quality: "high",
                reducedMotion: false,
            }).enabled,
        ).toBe(true);
        expect(ambientParticles(7, 3)).toHaveLength(3);
    });

    it("supprime le plafond fixe de 68 px et calcule une taille selon l'espace et le pli", () => {
        expect(sceneSource).not.toMatch(/Math\.min\(68/);
        expect(sceneSource).toContain("sceneTrickCardSize(");
        expect(sceneSource).toContain("trickCardPoint");
        const desktop = sceneTrickCardSize({
            stageWidth: 1280,
            stageHeight: 620,
            playCount: 1,
            seatCount: 4,
        });
        expect(desktop.height).toBeGreaterThan(68);
        expect(desktop.height).toBeLessThanOrEqual(SCENE_TRICK_CARD_MAX_HEIGHT);
        expect(desktop.width).toBe(Math.round(desktop.height * SCENE_CARD_ASPECT));

        const fullscreen = sceneTrickCardSize({
            stageWidth: 1920,
            stageHeight: 1080,
            playCount: 1,
            seatCount: 2,
        });
        expect(fullscreen.height).toBe(SCENE_TRICK_CARD_MAX_HEIGHT);

        const base = sceneTrickCardSize({
            stageWidth: 390,
            stageHeight: 420,
            playCount: 4,
            seatCount: 4,
        });
        expect(base.height).toBeGreaterThanOrEqual(72);
        expect(base.height).toBeLessThanOrEqual(110);

        const busy = sceneTrickCardSize({
            stageWidth: 390,
            stageHeight: 420,
            playCount: 9,
            seatCount: 9,
        });
        expect(busy.height).toBeLessThan(base.height);
        expect(busy.height).toBeGreaterThanOrEqual(SCENE_TRICK_CARD_MIN_HEIGHT);

        const compact = sceneTrickCardSize({
            stageWidth: 360,
            stageHeight: 260,
            playCount: 8,
            seatCount: 9,
        });
        expect(compact.height).toBeGreaterThanOrEqual(SCENE_TRICK_CARD_MIN_HEIGHT);
        expect(compact.height).toBeLessThanOrEqual(desktop.height);
        expect(compact.width).toBeGreaterThan(0);
    });
});

describe("Le Chouque v4 — table ovale, sièges en arc et pastille de plis", () => {
    it("rend une table ovale, des sièges en arc avec variables de courbure et la pastille Plis x/y", () => {
        const players = Array.from({ length: 8 }, (_, seat) =>
            samplePlayer(seat, {
                bid: seat === 0 ? 2 : 1,
                bidSubmitted: true,
                tricksWon: seat === 1 ? 1 : 0,
            }),
        );
        const view = sampleView({
            phase: "TRICK_PLAY",
            cardsDealt: 5,
            bidsRevealed: true,
            players,
            self: {
                ...sampleView().self!,
                bid: 2,
                bidSubmitted: true,
            },
            trick: {
                ...sampleView().trick!,
                plays: [{ seat: 1, cardId: "G03", isExtraVolley: false }],
            },
        });
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view,
                lobbyPlayers: [],
                activeSeat: 1,
                lastWinnerTick: 1,
                onCardClick: () => undefined,
            }),
        );
        expect(html).toContain('data-table-shape="oval"');
        expect(html).toContain('data-layout="arc"');
        expect(html).toContain('data-count="7"');
        expect(html).toContain("--da-sk-seat-cols:4");
        expect(html).toContain("--da-sk-seat-tilt");
        expect(html).toContain("--da-sk-seat-lift");
        expect(html).not.toContain("--da-sk-seat-x");
        expect(html).not.toContain("--da-sk-seat-y");
        expect(html).toContain("Plis 0 / 2");
        expect(html).toContain('data-tricks-state="hit"');
        expect(html).toContain('data-tricks-state="under"');
        expect(html).toContain('class="da-sk-trick-card"');
        expect(html).toContain('data-seat="1"');
        expect(html).toContain('data-clickable="true"');
        expect(html.match(/class="da-sk-seat/g)?.length ?? 0).toBeGreaterThanOrEqual(7);
        // Les adversaires non révélés ne laissent jamais filtrer leur mise.
        const hidden = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView({
                    bidsRevealed: false,
                    self: { ...sampleView().self!, bid: 2, bidSubmitted: true },
                }),
                lobbyPlayers: [],
                activeSeat: null,
                lastWinnerTick: 0,
            }),
        );
        expect(hidden).toContain("Plis 0 / ?");
        expect(hidden).toContain("Plis 0 / 2");
    });

    it("déclare en CSS le tapis ovale, le liseré bois, les cartes agrandies et les modales v4", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE CHOUQUE — v4");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        for (const needle of [
            ".da-sk-stage::before",
            ".da-sk-stage::after",
            "border-radius: 50%",
            "texture-wood.svg",
            "var(--da-acc2)",
            ".da-sk-seats > .da-sk-seat",
            "--da-sk-seat-tilt",
            ".da-sk-tricks-pill[data-tricks-state=\"hit\"]",
            ".da-sk-trick-card",
            "clamp(4.75rem, 8.5vw, 6.9rem)",
            ".da-sk-hand-dock .da-sk-hand-card",
            "clamp(4rem, 10vw, 5.25rem)",
            ".da-sk-bid-overlay",
            ".da-sk-bid-dialog",
            ".da-sk-bid-hand",
            ".da-sk-hand-overlay-dialog",
            ".da-sk-hand-overlay-cards",
            ".da-sk-memo-dialog",
            ".da-sk-memo-facets",
            "prefers-reduced-motion: reduce",
        ]) {
            expect(block, needle).toContain(needle);
        }
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        // Exceptions documentées : le tapis ovale (::before/::after) et les
        // médaillons circulaires (portrait et initiales) utilisent 50 %.
        const percentRules = [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(
            (match) => /border-radius:\s*[^;]*%/.test(match[2]),
        );
        expect(percentRules.length).toBe(4);
        for (const match of percentRules) {
            const selector = match[1].trim().replace(/\s+/g, " ");
            const radii = [...match[2].matchAll(/border-radius:\s*([^;]+);/g)];
            for (const radius of radii) {
                if (!radius[1].includes("%")) continue;
                expect(radius[1].trim(), selector).toBe("50%");
            }
            expect(selector).toMatch(
                /\.da-sk-stage::(?:before|after)\b|\.da-sk-portrait-(?:img|initials)\b/,
            );
        }
        for (const pseudo of ["::before", "::after"]) {
            const rule = block.match(
                new RegExp(`\\.da-sk-stage${pseudo}\\s*\\{([^}]*)\\}`),
            );
            expect(rule?.[1], `ovale ${pseudo}`).toContain("border-radius: 50%");
        }
        for (const match of block.matchAll(/border-radius:\s*([^;]+);/g)) {
            for (const px of match[1].match(/(\d+(?:\.\d+)?)px/g) ?? []) {
                expect(parseFloat(px), match[0]).toBeLessThanOrEqual(12);
            }
            if (match[1].includes("%")) {
                expect(match[1].trim(), match[0]).toBe("50%");
            }
        }
        expect(block).toContain('[data-sk-dialog="true"]');
        // La table reste affichée pendant la mise (pas de display:none résiduel).
        expect(block).toMatch(
            /\.da-sk-stage\[data-phase="BIDDING"\][\s\S]{0,120}display:\s*grid/,
        );
    });
});

describe("Le Chouque v4 — modale de mise avec main agrandie", () => {
    it("rend la modale accessible avec titre, main entière, boutons 0..N et validation", () => {
        const view = sampleView();
        const html = renderToStaticMarkup(
            React.createElement(SkullKingBiddingModal, {
                open: true,
                view,
                bidValue: null,
                pending: false,
                onSelectBid: () => undefined,
                onSubmit: () => undefined,
                onDismiss: () => undefined,
            }),
        );
        expect(html).toContain('role="dialog"');
        expect(html).toContain('aria-modal="true"');
        expect(html).toContain('aria-labelledby="da-sk-bid-title"');
        expect(html).toContain("Manche 3 — Combien de plis vas-tu remporter ?");
        expect(html.match(/class="da-sk-bid-btn"/g)).toHaveLength(6);
        expect(html).toContain('aria-label="Mise 0"');
        expect(html).toContain('aria-label="Mise 5"');
        expect(html.match(/class="da-sk-bid-card"/g)).toHaveLength(5);
        for (const cardId of ["G01", "Y02", "B03", "K04", "X_KRAKEN"]) {
            expect(html).toContain(`/cards/v1/${cardId}-280.webp`);
        }
        expect(html).toContain("Choisis ta mise");
        expect(html).toContain("disabled");
        expect(html).toContain("--da-sk-bid-cols-sm:5");
        expect(html).toContain("--da-sk-bid-cols-lg:5");

        const chosen = renderToStaticMarkup(
            React.createElement(SkullKingBiddingModal, {
                open: true,
                view,
                bidValue: 2,
                pending: false,
                onSelectBid: () => undefined,
                onSubmit: () => undefined,
                onDismiss: () => undefined,
            }),
        );
        expect(chosen).toContain("Valider la mise 2");
        expect(chosen).toMatch(/aria-label="Mise 2" aria-pressed="true"/);

        const tenCards = Array.from({ length: 10 }, (_, index) => `G${String(index + 1).padStart(2, "0")}`);
        expect(bidHandColumns(tenCards.length, false)).toBe(5);
        expect(bidHandColumns(tenCards.length, true)).toBe(10);
        expect(bidHandColumns(1, true)).toBe(1);
        expect(bidHandColumns(6, false)).toBe(3);
        expect(
            renderToStaticMarkup(
                React.createElement(SkullKingBiddingModal, {
                    open: false,
                    view,
                    bidValue: null,
                    pending: false,
                    onSelectBid: () => undefined,
                    onSubmit: () => undefined,
                    onDismiss: () => undefined,
                }),
            ),
        ).toBe("");
    });

    it("sélectionne la mise, la valide, se masque/rouvre et laisse la table visible", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        const dialog = container.querySelector('[data-sk-modal="bid"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain("Manche 3 — Combien de plis vas-tu remporter ?");
        expect(container.querySelector(".da-sk-stage")).not.toBeNull();

        const bid3 = container.querySelector<HTMLButtonElement>('button[aria-label="Mise 3"]');
        expect(bid3?.getAttribute("aria-pressed")).toBe("false");
        click(bid3!);
        expect(bid3?.getAttribute("aria-pressed")).toBe("true");
        const submit = Array.from(dialog!.querySelectorAll<HTMLButtonElement>("button")).find(
            (button) => button.textContent?.includes("Valider la mise 3"),
        );
        expect(submit?.disabled).toBe(false);
        click(submit!);
        expect(socketMock.emitted.some((entry) => entry.event === "skullking:bid")).toBe(true);
        const bidEvent = socketMock.emitted.find((entry) => entry.event === "skullking:bid");
        expect(bidEvent?.payload).toMatchObject({ value: 3 });
        // Pendant l'envoi, la validation et les boutons sont désactivés.
        expect(container.querySelector<HTMLButtonElement>('button[aria-label="Mise 3"]')?.disabled).toBe(
            true,
        );

        // Masquer la modale (Échap ou bouton) laisse la table et un bouton de réouverture.
        click(
            container.querySelector<HTMLButtonElement>(
                'button[aria-label="Masquer la modale de mise"]',
            )!,
        );
        expect(container.querySelector('[data-sk-modal="bid"]')).toBeNull();
        const reopen = container.querySelector<HTMLButtonElement>(".da-sk-bid-reopen button");
        expect(reopen?.textContent).toContain("Choisir ma mise (6 choix)");
        click(reopen!);
        expect(container.querySelector('[data-sk-modal="bid"]')).not.toBeNull();

        // Une carte de la main ouvre sa fiche (zoom) sans casser la modale en dessous.
        const firstCard = container.querySelector<HTMLButtonElement>(".da-sk-bid-card");
        click(firstCard!);
        expect(container.querySelector('[role="dialog"]')?.textContent).toContain(
            "Feuille de Vieux Grokoko 1",
        );
        // Le piège de focus de la modale sous-jacente est suspendu : Tab parcourt le zoom.
        const zoomDialog = document
            .querySelector(".da-sk-zoom-desc")
            ?.closest<HTMLElement>('[role="dialog"]');
        expect(zoomDialog).not.toBeNull();
        const zoomClose = zoomDialog!.querySelector<HTMLButtonElement>(
            'button[aria-label="Fermer"]',
        );
        act(() => zoomClose!.focus());
        pressKey("Tab");
        expect(zoomDialog!.contains(document.activeElement)).toBe(true);
        expect(document.activeElement?.getAttribute("aria-label")).toBe("Carte précédente");

        // Mise enregistrée : la modale laisse place à l'attente compacte.
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    self: {
                        ...sampleView().self!,
                        bid: 3,
                        bidSubmitted: true,
                    },
                }),
            }),
        );
        expect(container.querySelector('[data-sk-modal="bid"]')).toBeNull();
        expect(container.querySelector(".da-sk-bid-wait")?.textContent).toContain(
            "En attente des autres mises",
        );
    });
});

describe("Le Chouque v4 — overlay de main et bouton Voir ma main", () => {
    it("rend toutes les cartes en grand au début de manche puis laisse place à la mise", () => {
        vi.useFakeTimers();
        try {
            const { container } = mountGame();
            // Premier état (hydratation) : aucun overlay.
            emitServerEvent(
                "skullking:state",
                sampleState({
                    view: sampleView({ phase: "TRICK_PLAY", cardsDealt: 2, round: 1 }),
                }),
            );
            expect(container.querySelector(".da-sk-hand-overlay")).toBeNull();

            // Nouvelle manche → overlay automatique qui masque d'abord la modale de mise.
            const hand = ["G01", "Y02", "B03"];
            emitServerEvent(
                "skullking:state",
                sampleState({
                    view: sampleView({
                        phase: "BIDDING",
                        round: 2,
                        cardsDealt: 3,
                        self: {
                            ...sampleView().self!,
                            handCount: hand.length,
                            hand,
                            bid: null,
                            bidSubmitted: false,
                        },
                    }),
                }),
            );
            const overlay = container.querySelector(".da-sk-hand-overlay");
            expect(overlay).not.toBeNull();
            expect(overlay?.querySelector(".da-sk-hand-overlay-dialog")?.getAttribute("role")).toBe(
                "dialog",
            );
            expect(overlay?.textContent).toContain("Ta main — 3 cartes");
            expect(overlay?.querySelectorAll(".da-sk-hand-overlay-card")).toHaveLength(3);
            expect(overlay?.textContent).toContain("Feuille de Vieux Grokoko 1");
            expect(container.querySelector('[data-sk-modal="bid"]')).toBeNull();

            act(() => {
                vi.advanceTimersByTime(3_100);
            });
            expect(container.querySelector(".da-sk-hand-overlay")).toBeNull();
            expect(container.querySelector('[data-sk-modal="bid"]')).not.toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("n'affiche rien à l'hydratation en BIDDING et se rouvre à la demande avec Échap", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        expect(container.querySelector(".da-sk-hand-overlay")).toBeNull();
        expect(container.querySelector('[data-sk-modal="bid"]')).not.toBeNull();

        const seeHand = container.querySelector<HTMLButtonElement>(".da-sk-hand-see");
        expect(seeHand?.textContent).toContain("Voir ma main");
        click(seeHand!);
        const overlay = container.querySelector(".da-sk-hand-overlay");
        expect(overlay).not.toBeNull();
        expect(overlay?.querySelectorAll(".da-sk-hand-overlay-card")).toHaveLength(5);
        expect(container.querySelector('[data-sk-modal="bid"]')).toBeNull();
        pressKey("Escape");
        expect(container.querySelector(".da-sk-hand-overlay")).toBeNull();
        expect(container.querySelector('[data-sk-modal="bid"]')).not.toBeNull();
    });

    it("ferme l'overlay quand une carte ouvre sa fiche (pas de timer coincé derrière le zoom)", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        click(container.querySelector<HTMLButtonElement>(".da-sk-hand-see")!);
        expect(container.querySelector(".da-sk-hand-overlay")).not.toBeNull();

        const overlayCard = container.querySelector<HTMLButtonElement>(".da-sk-hand-overlay-card");
        click(overlayCard!);
        expect(container.querySelector(".da-sk-hand-overlay")).toBeNull();
        const zoom = document
            .querySelector(".da-sk-zoom-desc")
            ?.closest<HTMLElement>('[role="dialog"]');
        expect(zoom?.textContent).toContain("Feuille de Vieux Grokoko 1");
        expect(zoom?.querySelector('[data-sk-zoom-source="hand"]')).not.toBeNull();
    });

    it("adapte les colonnes de l'overlay et respecte le mouvement réduit", () => {
        expect(handOverlayColumns(1, true)).toBe(1);
        expect(handOverlayColumns(10, true)).toBe(10);
        expect(handOverlayColumns(10, false)).toBe(5);
        expect(handOverlayColumns(4, false)).toBe(2);
        const html = renderToStaticMarkup(
            React.createElement(SkullKingHandOverlay, {
                open: true,
                hand: ["G01", "Y02"],
                round: 4,
                cardsDealt: 2,
                autoDismissMs: 0,
                onClose: () => undefined,
            }),
        );
        expect(html).toContain('aria-modal="true"');
        expect(html).toContain("Manche 4");
        expect(html).toContain("--da-sk-hand-overlay-cols-lg:2");
        expect(html).toContain("--da-sk-hand-overlay-cols-sm:2");
        const css = read("src/app/da-wakfu.css");
        const block = css.slice(css.indexOf("LE CHOUQUE — v4"));
        const reduced = block.slice(block.indexOf("@media (prefers-reduced-motion: reduce)"));
        expect(reduced).toContain("animation: none");
        expect(reduced).toContain(".da-sk-hand-overlay-dialog");
    });
});

describe("Le Chouque v4 — aide-mémoire et cartes du pli cliquables", () => {
    it("liste les cartes avec image réelle, nom et effet, filtrées par famille et par pli", () => {
        const view = sampleView({
            phase: "TRICK_PLAY",
            bidsRevealed: true,
            trick: {
                ...sampleView().trick!,
                plays: [
                    { seat: 1, cardId: "G03", isExtraVolley: false },
                    { seat: 2, cardId: "X_KRAKEN", isExtraVolley: false },
                ],
            },
            lastResolution: {
                trickIndex: 0,
                leaderSeat: 0,
                plays: [{ seat: 0, cardId: "K14", isExtraVolley: false, removed: null }],
                winnerSeat: 0,
                winningPlayIndex: 0,
                destroyed: false,
                discarded: false,
                nextLeaderSeat: 0,
                davySeat: null,
                davyDestroyedCardIds: [],
                removedPirateCardIds: [],
                activeCreature: null,
                lootAlliances: [],
                volleyOwnerSeat: null,
            },
        });
        expect(SKULL_KING_MEMO_FILTERS.map((entry) => entry.id)).toContain("trick");
        expect(memoFilterCards(view, "trick", "").map((card) => card.id)).toEqual([
            "G03",
            "X_KRAKEN",
            "K14",
        ]);
        expect(
            memoFilterCards(
                view,
                "trick",
                getCardDetail("X_KRAKEN").name.toLowerCase(),
            ).map((card) => card.id),
        ).toEqual(["X_KRAKEN"]);
        expect(memoFilterCards(view, "pirate", "").some((card) => card.id === "P_ROSIE")).toBe(true);
        expect(memoFilterCards(view, "all", "chouque").length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(
            React.createElement(SkullKingCardMemo, {
                open: true,
                view,
                onClose: () => undefined,
                onZoomCard: () => undefined,
            }),
        );
        expect(html).toContain('role="dialog"');
        expect(html).toContain('aria-modal="true"');
        expect(html).toContain("Aide-mémoire des cartes");
        expect(html).toContain("Cartes du pli (3)");
        expect(html).toContain("Rechercher une carte");
        expect(html).toContain('aria-label="Filtrer les cartes"');
        expect(html).toContain('class="da-sk-memo-card"');
        expect(html).toContain("/cards/v1/G01-280.webp");
        expect(html).toContain(getCardDetail("G01").name);
        expect(html).toContain(
            "Suit la couleur demandée ; la plus haute carte (ou le plus haut atout) remporte le pli.",
        );
        expect(html).toContain("da-sk-memo-card-effect");
        const css = read("src/app/da-wakfu.css");
        const effectRule = css.match(/\.da-sk-memo-card-effect\s*\{([^}]*)\}/g)?.at(-1) ?? "";
        expect(effectRule).toContain("-webkit-line-clamp: 2");
        expect(effectRule).toContain("white-space: normal");
    });

    it("ouvre l'aide-mémoire depuis le HUD, filtre le pli et ouvre la fiche d'une carte", () => {
        const { container } = mountGame();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    phase: "TRICK_PLAY",
                    bidsRevealed: true,
                    trick: {
                        ...sampleView().trick!,
                        plays: [{ seat: 1, cardId: "G03", isExtraVolley: false }],
                    },
                }),
            }),
        );
        const helpButton = container.querySelector<HTMLButtonElement>(
            'button[aria-label="Aide"]',
        );
        expect(helpButton).not.toBeNull();
        click(helpButton!);
        const memoButton = container.querySelector<HTMLButtonElement>(
            'button[aria-label="Aide-mémoire des cartes"]',
        );
        expect(memoButton).not.toBeNull();
        click(memoButton!);
        // MiniGameDialog est monté en portail dans document.body après hydratation.
        const memo = document.querySelector(".da-sk-memo-dialog");
        expect(memo).not.toBeNull();
        // Le portail du Chouque garde ses styles une fois hors de `.da-sk-root`.
        expect(memo?.closest('[data-sk-dialog="true"]')).not.toBeNull();
        expect(memo?.textContent).toContain("Aide-mémoire des cartes");
        expect(memo?.querySelectorAll(".da-sk-memo-card").length).toBeGreaterThan(50);

        const trickFilter = Array.from(
            memo!.querySelectorAll<HTMLButtonElement>(".da-sk-memo-facet"),
        ).find((button) => button.dataset.filter === "trick");
        click(trickFilter!);
        expect(trickFilter?.getAttribute("aria-pressed")).toBe("true");
        expect(memo?.querySelectorAll(".da-sk-memo-card")).toHaveLength(1);
        expect(memo?.querySelector('.da-sk-memo-card')?.getAttribute("data-card-id")).toBe("G03");

        const search = memo!.querySelector<HTMLInputElement>(".da-sk-memo-search");
        expect(search).not.toBeNull();
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value",
            )?.set;
            setter?.call(search, "introuvable");
            search!.dispatchEvent(new Event("input", { bubbles: true }));
        });

        // Retour à Toutes puis recherche par nom pour ouvrir une fiche.
        const allFilter = Array.from(
            memo!.querySelectorAll<HTMLButtonElement>(".da-sk-memo-facet"),
        ).find((button) => button.dataset.filter === "all");
        click(allFilter!);
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value",
            )?.set;
            setter?.call(search, "Chouque");
            search!.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const cardButton = memo!.querySelector<HTMLButtonElement>(".da-sk-memo-card-btn");
        expect(cardButton).not.toBeNull();
        click(cardButton!);
        expect(document.querySelector(".da-sk-memo-dialog")).toBeNull();
        expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Chouque");
    });

    it("ouvre une carte de la main depuis l'aide-mémoire sans navigation de main", () => {
        const { container } = mountGame();
        emitServerEvent("skullking:state", sampleState());
        click(container.querySelector<HTMLButtonElement>('button[aria-label="Aide"]')!);
        click(
            container.querySelector<HTMLButtonElement>(
                'button[aria-label="Aide-mémoire des cartes"]',
            )!,
        );
        const memo = document.querySelector(".da-sk-memo-dialog");
        expect(memo).not.toBeNull();
        const search = memo!.querySelector<HTMLInputElement>(".da-sk-memo-search");
        expect(search).not.toBeNull();
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                "value",
            )?.set;
            setter?.call(search, "Feuille de Vieux Grokoko 1");
            search!.dispatchEvent(new Event("input", { bubbles: true }));
        });
        const cardButton = memo!.querySelector<HTMLButtonElement>(".da-sk-memo-card-btn");
        expect(cardButton).not.toBeNull();
        click(cardButton!);
        const zoom = document
            .querySelector(".da-sk-zoom-desc")
            ?.closest<HTMLElement>('[role="dialog"]');
        expect(zoom?.textContent).toContain("Aide-mémoire");
        expect(zoom?.querySelector('[data-sk-zoom-source="detail"]')).not.toBeNull();
        expect(zoom?.querySelector('button[aria-label="Carte précédente"]')).toBeNull();
    });

    it("ouvre la fiche complète au clic sur une carte posée sur le pli", () => {
        const { container } = mountGame();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    phase: "TRICK_PLAY",
                    bidsRevealed: true,
                    trick: {
                        ...sampleView().trick!,
                        plays: [{ seat: 1, cardId: "G03", isExtraVolley: false }],
                    },
                }),
            }),
        );
        const trickCard = container.querySelector<HTMLButtonElement>(".da-sk-trick-card");
        expect(trickCard).not.toBeNull();
        expect(trickCard?.tagName).toBe("BUTTON");
        expect(trickCard?.getAttribute("data-seat")).toBe("1");
        click(trickCard!);
        const dialog = document.querySelector('[role="dialog"]');
        expect(dialog).not.toBeNull();
        expect(dialog?.textContent).toContain("Carte posée sur le pli");
        expect(dialog?.textContent).toContain(getCardDetail("G03").description);
        expect(
            dialog?.querySelector('[data-sk-zoom-source="detail"]'),
        ).not.toBeNull();
        expect(dialog?.querySelector('button[aria-label="Carte précédente"]')).toBeNull();
        expect(dialog?.querySelector(".da-sk-zoom-img")?.getAttribute("src")).toContain(
            "/G03-560.webp",
        );
    });
});
