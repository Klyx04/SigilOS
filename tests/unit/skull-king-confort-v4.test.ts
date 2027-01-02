// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    SKULL_KING_CHAT_AVATAR_MAX_LENGTH,
    normalizeSkullKingChatAvatar,
    type SkullKingLobbyPlayerMessage,
} from "@/lib/games/skull-king/protocol";
import { suitLabelFr } from "@/lib/games/skull-king/catalog";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { resolveSkullKingKeyboardAction } from "@/lib/games/skull-king/keyboard";
import {
    SKULL_KING_ROUND_BANNER_MS,
    SKULL_KING_TURN_BANNER_MS,
    SkullKingTurnBanner,
    resolveTurnBanner,
} from "@/components/games/skull-king/SkullKingTurnBanner";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import { SkullKingRoundScore } from "@/components/games/skull-king/SkullKingScore";
import {
    SkullKingChat,
    parseChatMessagePayload,
} from "@/components/games/skull-king/SkullKingChat";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;

const LOBBY_PLAYERS: SkullKingLobbyPlayerMessage[] = [
    {
        id: "p1",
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
        id: "bot-1",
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
];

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
        discardPileCount: 2,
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

const roots: Root[] = [];
const containers: HTMLElement[] = [];

function mount(element: React.ReactElement) {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    containers.push(container);
    act(() => {
        root.render(element);
    });
    return { container, root };
}

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    vi.useRealTimers();
});

describe("Le Chouque v4 — couleurs explicites", () => {
    it("ajoute le nom de couleur clair devant le nom thématique", () => {
        expect(suitLabelFr("G")).toBe("Vert (Feuille de Vieux Grokoko)");
        expect(suitLabelFr("Y")).toBe("Jaune (Pulpe de Nodkoko)");
        expect(suitLabelFr("B")).toBe("Bleu (Carte de Moon)");
        expect(suitLabelFr("K")).toBe("Noir/atout (Pavillon du Chouque)");
        expect(suitLabelFr("Z")).toBe("Couleur inconnue");
    });
});

describe("Le Chouque v4 — fond de parchemin sans ovales", () => {
    it("ne contient plus de gros blobs ovales mais garde un grain fin", () => {
        const svg = read("public/assets/games/skull-king/ui/texture-parchment.svg");
        expect(svg).toContain("<svg");
        expect(svg).toContain("</svg>");
        expect(svg).not.toMatch(/<ellipse\b/);
        expect(svg).not.toMatch(/<image\b/);
        const shapes = svg.match(/<(?:path|circle)\b/g) ?? [];
        expect(shapes.length).toBeGreaterThanOrEqual(24);
        const paths = svg.match(/<path\b/g) ?? [];
        expect(paths.length).toBeGreaterThanOrEqual(8);
        // Aucune grosse tache : les anciens blobs étaient des chemins fermés (Z).
        expect(svg).not.toMatch(/<path[^>]*Z"/);
        expect(svg.length).toBeLessThan(8 * 1024);
    });
});

describe("Le Chouque v4 — bannière de manche et de tour", () => {
    it("résout la manche, mon tour, le tour d'un bot et le pouvoir", () => {
        const bidding = sampleView({
            phase: "BIDDING",
            turnSeat: null,
            round: 3,
            cardsDealt: 4,
            roundLeaderSeat: 1,
            self: { ...sampleView().self!, bidSubmitted: false, bid: null },
        });
        const round = resolveTurnBanner({ view: bidding, selfSeat: 0 });
        expect(round).toMatchObject({
            kind: "round",
            title: "MANCHE 3",
            subtitle: "4 cartes · Mousse entame",
            ownTurn: false,
            durationMs: SKULL_KING_ROUND_BANNER_MS,
        });
        expect(resolveTurnBanner({ view: bidding, selfSeat: 0, previousKey: round!.key })).toMatchObject({
            kind: "bid",
            title: "À toi de miser",
            ownTurn: true,
        });

        const myTurn = resolveTurnBanner({ view: sampleView(), selfSeat: 0 });
        expect(myTurn).toMatchObject({
            kind: "turn",
            title: "C'EST À TOI",
            subtitle: "Clique une carte puis valide.",
            ownTurn: true,
            durationMs: SKULL_KING_TURN_BANNER_MS,
        });
        expect(
            resolveTurnBanner({ view: sampleView(), selfSeat: 0, previousKey: myTurn!.key }),
        ).toBeNull();

        const botTurn = resolveTurnBanner({
            view: sampleView({ turnSeat: 1 }),
            selfSeat: 0,
        });
        expect(botTurn).toMatchObject({
            title: "Au tour de Mousse",
            subtitle: "réfléchit…",
            ownTurn: false,
        });

        const ability = resolveTurnBanner({
            view: sampleView({
                phase: "ABILITY_PENDING",
                pendingAbility: {
                    kind: "offer",
                    playerId: 0,
                    prompt: {
                        kind: "offer",
                        playerId: 0,
                        sourceCardId: "P_ROSIE",
                        power: "rosie",
                    },
                },
            }),
            selfSeat: 0,
        });
        expect(ability).toMatchObject({ kind: "ability", title: "Choisis ton pouvoir", ownTurn: true });
        expect(resolveTurnBanner({ view: null, selfSeat: 0 })).toBeNull();
    });

    it("rend une région live accessible, sans spam au premier état puis affiche et s'efface", () => {
        const view = sampleView();
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTurnBanner, {
                view,
                status: "IN_GAME",
                selfSeat: 0,
            }),
        );
        expect(html).toContain('role="status"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain("da-sk-turn-banner-layer");

        vi.useFakeTimers();
        const { container, root } = mount(
            React.createElement(SkullKingTurnBanner, {
                view,
                status: "IN_GAME",
                selfSeat: 0,
            }),
        );
        expect(container.textContent?.trim()).toBe("");
        act(() => {
            root.render(
                React.createElement(SkullKingTurnBanner, {
                    view: sampleView({ turnSeat: 1 }),
                    status: "IN_GAME",
                    selfSeat: 0,
                }),
            );
        });
        expect(container.textContent).toContain("Au tour de Mousse");
        act(() => {
            vi.advanceTimersByTime(SKULL_KING_TURN_BANNER_MS);
        });
        expect(container.textContent?.trim()).toBe("");

        act(() => {
            root.render(
                React.createElement(SkullKingTurnBanner, {
                    view: null,
                    status: "LOBBY",
                    selfSeat: 0,
                }),
            );
        });
        act(() => {
            root.render(
                React.createElement(SkullKingTurnBanner, {
                    view: sampleView({
                        phase: "BIDDING",
                        turnSeat: null,
                        round: 1,
                        cardsDealt: 1,
                        roundLeaderSeat: 0,
                        self: { ...sampleView().self!, bidSubmitted: false },
                    }),
                    status: "IN_GAME",
                    selfSeat: 0,
                }),
            );
        });
        expect(container.textContent).toContain("MANCHE 1");
    });

    it("porte la DA : pointer-events none, mouvement réduit désactivé", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).toMatch(/\.da-sk-turn-banner\s*\{[^}]*pointer-events:\s*none/);
        expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*\.da-sk-turn-banner/);
    });
});

describe("Le Chouque v4 — tour évident, absence et score compact", () => {
    it("marque mon siège, le bot qui réfléchit et l'absence avec pastille", () => {
        const myTurnHtml = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView(),
                lobbyPlayers: LOBBY_PLAYERS,
                activeSeat: 0,
                lastWinnerTick: 0,
            }),
        );
        expect(myTurnHtml).toContain("À toi");
        expect(myTurnHtml).toContain('data-my-turn="true"');

        const botHtml = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView({ turnSeat: 1 }),
                lobbyPlayers: LOBBY_PLAYERS,
                activeSeat: 1,
                lastWinnerTick: 0,
            }),
        );
        expect(botHtml).toContain("réfléchit…");

        const absentHtml = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView(),
                lobbyPlayers: LOBBY_PLAYERS.map((player) =>
                    player.id === "p1" ? { ...player, absent: true, connected: false } : player,
                ),
                activeSeat: null,
                lastWinnerTick: 0,
            }),
        );
        expect(absentHtml).toContain("Bot actif · Je reviens");
    });

    it("rend un récap de manche compact avec détail repliable et lien tableau complet", () => {
        const view = sampleView({
            phase: "ROUND_SCORING",
            turnSeat: null,
            round: 1,
            cardsDealt: 1,
            roundScore: [
                {
                    round: 1,
                    seat: 0,
                    bid: 1,
                    tricksWon: 1,
                    cardsDealt: 1,
                    scoringMode: "classic",
                    stance: "grapeshot",
                    outcome: "exact",
                    base: 20,
                    bonusLines: [{ kind: "fourteenStandard", points: 20 }],
                    bonusTotal: 20,
                    sideBet: 0,
                    total: 40,
                },
            ],
        });
        const html = renderToStaticMarkup(
            React.createElement(SkullKingRoundScore, {
                view,
                lobbyPlayers: LOBBY_PLAYERS,
                scoreConfirmations: ["p1"],
                busy: false,
                canAct: true,
                onContinue: () => undefined,
                onOpenScoreboard: () => undefined,
            }),
        );
        expect(html).toContain("<details");
        expect(html).toContain("Détail");
        expect(html).toContain("Total 20");
        expect(html).toContain("Prêt");
        expect(html).toContain("Voir le tableau complet");
        expect(html).toContain("14 couleur capturé");
        expect(html).toContain("Confirmations 1/2");
    });

    it("ouvre le tableau des scores au clavier avec S sans intercepter les champs", () => {
        const context = {
            phase: "TRICK_PLAY",
            isMyTurn: true,
            bidPanelOpen: false,
            cardsDealt: 3,
            hand: ["G01"],
            selectableCardIds: ["G01"],
            playableCardIds: ["G01"],
            selectedCardId: "G01",
            focusedCardId: null,
            spectator: false,
            absent: false,
            tutorialOpen: false,
            modalOpen: false,
        };
        expect(
            resolveSkullKingKeyboardAction({ key: "s", target: { tagName: "BODY" } }, context),
        ).toEqual({ type: "toggle-scoreboard" });
        expect(
            resolveSkullKingKeyboardAction({ key: "S", target: { tagName: "BODY" } }, context),
        ).toEqual({ type: "toggle-scoreboard" });
        expect(
            resolveSkullKingKeyboardAction(
                { key: "s", target: { tagName: "TEXTAREA" } },
                context,
            ),
        ).toBeNull();
        expect(
            resolveSkullKingKeyboardAction(
                { key: "s", target: { tagName: "BODY" } },
                { ...context, modalOpen: true },
            ),
        ).toBeNull();
    });
});

describe("Le Chouque v4 — avatars du chat", () => {
    it("normalise uniquement les URL Discord http(s) et les chemins locaux bornés", () => {
        expect(normalizeSkullKingChatAvatar("https://cdn.discordapp.com/avatars/1/a.png")).toBe(
            "https://cdn.discordapp.com/avatars/1/a.png",
        );
        expect(normalizeSkullKingChatAvatar("http://media.discordapp.net/a.png")).toBe(
            "http://media.discordapp.net/a.png",
        );
        expect(normalizeSkullKingChatAvatar("/assets/dofus/classes/1.png")).toBe(
            "/assets/dofus/classes/1.png",
        );
        expect(normalizeSkullKingChatAvatar("//evil.example/a.png")).toBeNull();
        expect(normalizeSkullKingChatAvatar("javascript:alert(1)")).toBeNull();
        expect(normalizeSkullKingChatAvatar("https://evil.example/a.png")).toBeNull();
        expect(normalizeSkullKingChatAvatar("data:image/png;base64,AAAA")).toBeNull();
        expect(normalizeSkullKingChatAvatar("")).toBeNull();
        expect(normalizeSkullKingChatAvatar(null)).toBeNull();
        expect(
            normalizeSkullKingChatAvatar(`https://cdn.discordapp.com/${"a".repeat(SKULL_KING_CHAT_AVATAR_MAX_LENGTH)}`),
        ).toBeNull();
    });

    it("valide l'avatar au parse et affiche image ou repli initiales colorées", () => {
        const base = {
            id: "chat-1",
            senderId: "u1",
            name: "Alice",
            text: "Bonjour",
            at: 1_700_000_000_000,
        };
        expect(parseChatMessagePayload({ message: { ...base, avatar: "javascript:x" } })).toMatchObject({
            avatar: null,
        });
        const parsed = parseChatMessagePayload({
            message: { ...base, avatar: "https://cdn.discordapp.com/avatars/1/a.png" },
        });
        expect(parsed?.avatar).toBe("https://cdn.discordapp.com/avatars/1/a.png");

        const html = renderToStaticMarkup(
            React.createElement(SkullKingChat, {
                messages: [
                    {
                        id: "chat-1",
                        senderId: "u1",
                        name: "Alice",
                        avatar: "https://cdn.discordapp.com/avatars/1/a.png",
                        text: "Bonjour",
                        at: 1_700_000_000_000,
                    },
                    {
                        id: "chat-2",
                        senderId: "u2",
                        name: "Bob Martin",
                        avatar: null,
                        text: "Salut",
                        at: 1_700_000_001_000,
                    },
                ],
                onSend: () => true,
            }),
        );
        expect(html).toContain('data-sk-chat-avatar="image"');
        expect(html).toContain("https://cdn.discordapp.com/avatars/1/a.png");
        expect(html).toContain('data-sk-chat-avatar="initials"');
        expect(html).toContain("BM");

        const chatCss = read("src/components/games/skull-king/skull-king-chat.module.css");
        expect(chatCss).not.toMatch(HEX_COLOR);
        expect(chatCss).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        expect(chatCss).toMatch(/\.avatar\s*\{[^}]*width:\s*30px/);
    });

    it("retombe sur les initiales si l'image échoue", () => {
        const { container } = mount(
            React.createElement(SkullKingChat, {
                messages: [
                    {
                        id: "chat-1",
                        senderId: "u1",
                        name: "Alice",
                        avatar: "https://cdn.discordapp.com/avatars/1/a.png",
                        text: "Bonjour",
                        at: 1_700_000_000_000,
                    },
                ],
                onSend: () => true,
            }),
        );
        const image = container.querySelector('[data-sk-chat-avatar="image"] img');
        expect(image).not.toBeNull();
        act(() => {
            image!.dispatchEvent(new Event("error"));
        });
        expect(container.querySelector('[data-sk-chat-avatar="image"]')).toBeNull();
        expect(container.querySelector('[data-sk-chat-avatar="initials"]')?.textContent).toBe("AL");
    });
});
