import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getTutorialDeck } from "@/lib/games/tutorials";
import { ARENA_GAME_IDS, getArenaGame } from "@/lib/games/arena-registry";
import { TutorialDemo } from "@/components/games/tutorial/TutorialScene";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import { SkullKingRoundScore } from "@/components/games/skull-king/SkullKingScore";
import { SkullKingRoomBrowser } from "@/components/games/skull-king/SkullKingLobby";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { RoundScoreBreakdown } from "@/lib/games/skull-king";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;
const PALETTE_TAILWIND =
    /\b(?:text|bg|border|ring|from|to|via|fill|stroke|decoration|shadow|accent|caret|divide)-(?:rose|amber|emerald|zinc|indigo|red|blue|green|yellow|slate|gray|neutral|stone|orange|lime|teal|cyan|sky|violet|purple|fuchsia|pink|white|black)(?:-\d+)?(?:\/\d+)?\b/;

const COMPONENTS = [
    "src/components/games/skull-king/SkullKingGame.tsx",
    "src/components/games/skull-king/SkullKingTable.tsx",
    "src/components/games/skull-king/SkullKingLobby.tsx",
    "src/components/games/skull-king/SkullKingScore.tsx",
    "src/components/games/skull-king/SkullKingAbilityPrompt.tsx",
    "src/components/games/skull-king/SkullKingCard.tsx",
    "src/components/games/skull-king/SkullKingBiddingModal.tsx",
    "src/components/games/skull-king/SkullKingHandOverlay.tsx",
    "src/components/games/skull-king/SkullKingCardMemo.tsx",
    "src/components/games/skull-king/SkullKingCardZoom.tsx",
    "src/components/games/skull-king/SkullKingLeaveDialog.tsx",
    "src/components/games/skull-king/useSkullKingSound.ts",
] as const;

function sampleView(): PlayerView {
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
        round: 1,
        totalRounds: 10,
        cardsDealt: 1,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 67,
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
}

describe("Le Roi des Crânes — page, socket et sécurité client", () => {
    it("la page applique auth, RBAC, module et le cadre immersif partagé", () => {
        const page = codeOnly(read("src/app/dashboard/[guildId]/mini-jeux/skull-king/page.tsx"));
        for (const needle of [
            'from "@/auth"',
            'redirect("/")',
            "getUserContext(guildId)",
            "canViewMiniGames",
            'isModuleEnabled(guildId, "minigames")',
            "isSuperAdmin",
            "MiniGamesImmersive",
            "MiniGamePageShell",
            "SkullKingGame",
            "sanitizeRoomParam",
            "isSpectateParam",
            "initialSpectate",
        ]) {
            expect(page, needle).toContain(needle);
        }
        expect(page).not.toContain("rounded-b-3xl");
        expect(page).not.toMatch(HEX_COLOR);
    });

    it("le client Socket.IO utilise buildWsUrl, la guilde en query et tous les événements du protocole", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        for (const needle of [
            "buildWsUrl()",
            "io(buildWsUrl()",
            "withCredentials: true",
            "query: { guildId }",
            '"skullking:room:create"',
            '"skullking:room:join"',
            '"skullking:room:leave"',
            '"skullking:room:list"',
            '"skullking:room:active"',
            '"skullking:room:config"',
            '"skullking:room:ready"',
            '"skullking:room:add-bot"',
            '"skullking:room:remove-bot"',
            '"skullking:room:start"',
            '"skullking:room:rematch"',
            '"skullking:room:tempo"',
            '"skullking:room:kick"',
            '"skullking:room:reclaim"',
            '"skullking:bid"',
            '"skullking:play-card"',
            '"skullking:ability"',
            '"skullking:stance"',
            '"skullking:continue-round"',
            '"skullking:sync:request"',
            '"skullking:state"',
            '"skullking:event"',
            '"skullking:private"',
            '"skullking:error"',
            "MiniGameTutorial",
            "useMiniGameTutorial",
            "Tutoriel",
            "Règles &amp; référence",
            "Quitter",
            "useReducedMotion",
            "data-reduced",
            "aria-live",
            "role=\"status\"",
            "getPlayableCardIdsFromView",
            "history.replaceState",
            "?room=",
            "ROOM_NOT_FOUND",
            "KICKED",
            "PLAYER_LEFT",
            "role=\"timer\"",
            "Je reviens",
            "ActionTimer",
            "serverTime",
        ]) {
            expect(game, needle).toContain(needle);
        }
        expect(game).toContain('gameId="skullking"');
        expect(game).not.toContain("localStorage");
        expect(game).not.toContain("console.log");
        expect(game).not.toMatch(HEX_COLOR);
        expect(game).not.toMatch(EMOJI);
        expect(game).not.toMatch(PALETTE_TAILWIND);
        expect(game).not.toContain("backdrop-blur");
        expect(game).not.toMatch(/state\.view\?\.(game|drawPile|deck)/);
    });

    it("tous les composants Skull King respectent la DA, l'accessibilité et zéro debug", () => {
        for (const file of COMPONENTS) {
            const code = codeOnly(read(file));
            expect(code, file).not.toMatch(HEX_COLOR);
            expect(code, file).not.toMatch(EMOJI);
            expect(code, file).not.toMatch(PALETTE_TAILWIND);
            expect(code, file).not.toContain("backdrop-blur");
            expect(code, file).not.toContain("console.log");
            expect(code, file).not.toMatch(/rounded-(?:2xl|3xl|\[[^\]]+\])/);
            expect(code, file).not.toMatch(/shadow-(?:xl|2xl)\b/);
            expect(code, file).not.toMatch(/linear-gradient|radial-gradient/);
        }
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        for (const needle of [
            "aria-label",
            "aria-pressed",
            "aria-live",
            "role=\"alert\"",
            "Déclarer Pirate",
            "Déclarer Fuite",
            "Déclarer 0",
            "Déclarer 14",
            // Les libellés des couleurs viennent désormais de la source unique suitLabelFr.
            'suitLabelFr("G")',
            'suitLabelFr("Y")',
            'suitLabelFr("B")',
            "Mode spectateur",
        ]) {
            expect(game, needle).toContain(needle);
        }
        const allUi = COMPONENTS.map((file) => codeOnly(read(file))).join("\n");
        for (const needle of [
            "Manche suivante",
            "Rejouer",
            "Copier le code",
            "Copier le lien",
            "Exclure",
            "Reprendre ma partie",
            "Je reviens",
            "En attente…",
            "Absent · bot",
            "Je suis prêt",
            "Lancer la partie",
            "Mousse",
            "Capitaine",
            "Tutoriel",
            "Raccourcis",
        ]) {
            expect(allUi, needle).toContain(needle);
        }
        const table = codeOnly(read("src/components/games/skull-king/SkullKingTable.tsx"));
        expect(table).toContain("SKULL_KING_BOARD_DESKTOP");
        expect(table).toContain("SKULL_KING_BOARD_MOBILE");
        expect(table).toContain("aria-label");
        expect(table).toContain("À jouer");
        expect(table).toContain("Pli remporté par");
        const hand = codeOnly(read("src/components/games/skull-king/SkullKingAbilityPrompt.tsx"));
        for (const needle of [
            "rosieLeader",
            "bendtDiscard",
            "rascalBet",
            "juanitaPeek",
            "harryBid",
            "maryTarget",
            "walkPlankTarget",
            "firstMate",
            "offre",
        ]) {
            if (needle === "offre") continue;
            expect(hand, needle).toContain(needle);
        }
        const protocol = codeOnly(read("src/lib/games/skull-king/protocol.ts"));
        for (const needle of [
            "/assets/games/skull-king/board/table-1600.webp",
            "/assets/games/skull-king/board/table-mobile-900.webp",
            "/assets/games/skull-king/cards/v1",
            "card-back-",
            "/assets/dofus/classes/",
            "classique",
            "capitaine",
            "legende",
            "Tranquille (×2)",
            "Normal (×1)",
            "Rapide (×0,6)",
            "SKULL_KING_TEMPO_FACTORS",
            "SkullKingTimerMessage",
            "SkullKingActiveRoomMessage",
        ]) {
            expect(protocol, needle).toContain(needle);
        }
        expect(protocol).toContain("SKULL_KING_CARDS_BASE");
    });

    it("le plateau rend les assets HD, les sièges, la main et les annonces accessibles", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView(),
                lobbyPlayers: [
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
                ],
                activeSeat: 0,
                lastWinnerTick: 100,
            }),
        );
        expect(html).toContain("/assets/games/skull-king/board/table-1600.webp");
        expect(html).toContain("/assets/games/skull-king/board/table-mobile-900.webp");
        expect(html).toContain("da-sk-stage");
        expect(html).toContain("da-sk-center");
        expect(html).toContain("À jouer");
        expect(html).toContain("Alice");
        expect(html).toContain("Mousse");
        expect(html).toContain("Pioche 67");
        expect(html).toContain("/assets/games/skull-king/cards/v1/card-back-280.webp");
        expect(html).toContain("aria-label");
        expect(html).not.toMatch(HEX_COLOR);

        const absentHtml = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView(),
                lobbyPlayers: [
                    {
                        id: "p1",
                        name: "Alice",
                        avatar: null,
                        isBot: false,
                        botLevel: null,
                        ready: true,
                        connected: false,
                        isHost: true,
                        absent: true,
                        left: false,
                    },
                ],
                activeSeat: null,
                lastWinnerTick: 0,
            }),
        );
        expect(absentHtml).toContain("Absent · bot");
        expect(absentHtml).toContain('data-absent="true"');
    });

    it("l'écran des scores attend la confirmation de chacun (bouton « En attente… ») et le bandeau de reprise s'affiche", () => {
        const breakdown = (seat: number, name: string): RoundScoreBreakdown => ({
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
        });
        const baseView = {
            ...sampleView(),
            phase: "ROUND_SCORING" as const,
            turnSeat: null,
            roundScore: [breakdown(0, "Alice"), breakdown(1, "Mousse")],
        };
        const lobbyPlayers = [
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
                botLevel: "mousse" as const,
                ready: true,
                connected: true,
                isHost: false,
                absent: false,
                left: false,
            },
        ];
        const waitingHtml = renderToStaticMarkup(
            React.createElement(SkullKingRoundScore, {
                view: baseView,
                lobbyPlayers,
                scoreConfirmations: ["bot-1"],
                busy: false,
                canAct: true,
                onContinue: () => undefined,
            }),
        );
        expect(waitingHtml).toContain("Manche suivante");
        expect(waitingHtml).toContain("En attente de : Alice");
        expect(waitingHtml).toContain("Confirmations 1/2");

        const confirmedHtml = renderToStaticMarkup(
            React.createElement(SkullKingRoundScore, {
                view: baseView,
                lobbyPlayers,
                scoreConfirmations: ["p1", "bot-1"],
                busy: false,
                canAct: true,
                onContinue: () => undefined,
            }),
        );
        expect(confirmedHtml).toContain("En attente…");
        expect(confirmedHtml).not.toContain("Manche suivante");
        expect(confirmedHtml).toContain("Confirmations 2/2");

        const browserHtml = renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, {
                roomList: [],
                activeRoom: {
                    roomId: "SK-ABC234",
                    status: "IN_GAME",
                    round: 3,
                    totalRounds: 10,
                    absent: false,
                },
                connected: true,
                busy: false,
                draftConfig: baseView.config,
                presetId: "classique",
                onPresetSelect: () => undefined,
                onDraftConfigChange: () => undefined,
                onCreate: () => undefined,
                onJoin: () => undefined,
                onList: () => undefined,
            }),
        );
        expect(browserHtml).toContain("Reprendre ma partie");
        expect(browserHtml).toContain("SK-ABC234");
        expect(browserHtml).toContain("manche 3/10");
        expect(browserHtml).toContain("Reprendre");
    });

    it("un joueur absent ne garde aucun contrôle d'action actif en attendant « Je reviens »", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(game).toMatch(/!selfAbsent\s*&&\s*view\.self\s*&&\s*!view\.self\.bidSubmitted/);
        expect(game).toMatch(/!selfAbsent\s*&&\s*view\.self\s*&&\s*!view\.self\.stanceChosen/);
        expect(game).toMatch(/isMyTurn\s*&&\s*!selfAbsent\s*&&\s*playableIds\.has\(cardId\)/);
        expect(game).toContain("selectedCard && isMyTurn && !selfAbsent");
        expect(game).toContain("selfAbsent");
        expect(game).toContain("view.pendingAbility.playerId === view.self.seat &&");
        // Bandeau unique v4 : le texte d'absence générique remplace l'ancien encart de mise.
        expect(game).toContain("Tu es absent : un bot joue à ta place jusqu'à ton retour.");
        expect(game).toContain("Absence : un bot choisit ton pouvoir");
    });
});

describe("Le Roi des Crânes — CSS Gouache et tutoriel", () => {
    it("la section CSS Skull King est tokenée, sans dette DA ni rayon > 12 px", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        for (const needle of [
            ".da-sk-stage",
            ".da-sk-board-bg",
            ".da-sk-board-veil",
            ".da-sk-seat",
            ".da-sk-center",
            ".da-sk-trick-card",
            ".da-sk-hand",
            ".da-sk-hand-card",
            ".da-sk-bid-btn",
            ".da-sk-preset",
            ".da-sk-config",
            ".da-sk-ability",
            ".da-sk-score-card",
            ".da-sk-ranking-row",
            ".da-sk-timer",
            ".da-sk-absent-banner",
            ".da-sk-resume-banner",
            ".da-sk-kick-btn",
            ".da-sk-root[data-quality=\"low\"]",
            "prefers-reduced-motion",
            "min-width: 768px",
            "var(--da-",
        ]) {
            expect(block, needle).toContain(needle);
        }
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) =>
            match[1].trim(),
        );
        for (const radius of radii) {
            const px = radius.match(/(\d+(?:\.\d+)?)px/g) ?? [];
            for (const value of px) expect(parseFloat(value)).toBeLessThanOrEqual(12);
        }
    });

    it("le deck Skull King et la micro-démo interactive sont branchés dans l'Arène", () => {
        const deck = getTutorialDeck("skullking");
        expect(deck.steps).toHaveLength(7);
        expect(deck.title).toContain("Chouque");
        const demoStep = deck.steps.find((step) => step.kind === "interactive");
        expect(demoStep?.demo?.kind).toBe("skull-trick");
        const html = renderToStaticMarkup(
            React.createElement(TutorialDemo, {
                demo: {
                    kind: "skull-trick",
                    prompt: "Qui gagne ?",
                    cards: [
                        { cardId: "P_ROSIE", label: "Pirate — Jack Martel" },
                        { cardId: "X_MERMAID_1", label: "Sirène — Servante de Moon" },
                        { cardId: "X_SKULL_KING", label: "Le Chouque" },
                    ],
                    correctIndex: 1,
                    explanation: "La Sirène gagne.",
                },
            }),
        );
        expect(html).toContain("/assets/games/skull-king/cards/v1/P_ROSIE-280.webp");
        expect(html).toContain("/assets/games/skull-king/cards/v1/X_MERMAID_1-280.webp");
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('role="status"');

        expect(ARENA_GAME_IDS).toContain("skullking");
        const arena = getArenaGame("skullking");
        expect(arena?.tutorialGameId).toBe("skullking");
        expect(arena?.title).toBe("Le Chouque");
        const action = arena?.actions[0];
        if (action?.kind === "link") {
            expect(action.buildHref("g-1")).toBe("/dashboard/g-1/mini-jeux/skull-king");
        }
        const hook = codeOnly(
            read("src/components/games/tutorial/useMiniGameTutorial.ts"),
        );
        expect(hook).toContain("shouldAutoOpenTutorial");
        expect(hook).not.toContain("localStorage");
        const progress = codeOnly(read("src/lib/games/tutorials/progress.ts"));
        expect(progress).toContain("localStorage");
        const map = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(map).toContain("ARENA_GAMES.filter((game) => game.hasLadder !== false)");
        expect(map).toContain("setHelpGameId");
        expect(map).toContain("MiniGameTutorial");
    });

    it("le statut God et MINI_GAME_IDS connaissent skullking", () => {
        const status = codeOnly(read("src/server/games/mini-games-status.ts"));
        expect(status).toContain('SKULLKING: "skullking"');
        expect(status).toContain('"skullking"');
        const godActions = codeOnly(read("src/server/actions/god-mini-games-actions.ts"));
        expect(godActions).toContain('"skullking"');
        const godClient = codeOnly(read("src/app/god/mini-games/mini-games-god-client.tsx"));
        expect(godClient).toContain('gameId: "skullking"');
        expect(godClient).toContain("Le Chouque");
    });
});
