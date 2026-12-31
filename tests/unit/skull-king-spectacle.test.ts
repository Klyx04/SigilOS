import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    cardBlockReasonLabel,
    getCardPlayability,
    getPlayableCardIdsFromView,
} from "@/lib/games/skull-king/client-playable";
import {
    SKULL_KING_DEAL_CARD_MS,
    SKULL_KING_DEAL_MAX_MS,
    SKULL_KING_DRAG_PLAY_THRESHOLD_PX,
    SKULL_KING_RESOLUTION_EFFECT_LABELS,
    dealAnimationMs,
    dealStaggerMs,
    isPlayCardDrag,
    resolutionEffectKind,
    timerRemainingMs,
    timerRingFraction,
} from "@/lib/games/skull-king/ui";
import {
    SKULL_KING_SOUNDS,
    SKULL_KING_SOUND_IDS,
    SKULL_KING_SOUND_STORAGE_KEY,
    readSkullKingSoundMuted,
    writeSkullKingSoundMuted,
    type SkullKingSoundStorage,
} from "@/lib/games/skull-king/sound";
import type { SkullKingTimerMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView, TrickRecordView } from "@/lib/games/skull-king/view";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    const view: PlayerView = {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: {
            includeAdvanced: true,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        },
        hostPlayerId: "p1",
        round: 1,
        totalRounds: 10,
        cardsDealt: 3,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 60,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 3,
            hand: ["G01", "Y02", "X_KRAKEN"],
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
                handCount: 3,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "p2",
                name: "Mousse",
                seat: 1,
                isBot: true,
                handCount: 3,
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

function resolution(overrides: Partial<TrickRecordView> = {}): TrickRecordView {
    return {
        trickIndex: 0,
        leaderSeat: 0,
        plays: [
            { seat: 0, cardId: "K14", isExtraVolley: false, removed: null },
            { seat: 1, cardId: "G02", isExtraVolley: false, removed: null },
        ],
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
        ...overrides,
    };
}

function renderTable(view: PlayerView, timer: SkullKingTimerMessage | null = null): string {
    return renderToStaticMarkup(
        React.createElement(SkullKingTable, {
            view,
            lobbyPlayers: [],
            activeSeat: view.turnSeat,
            lastWinnerTick: 1,
            timer,
            serverTime: 1_000,
            serverOffset: 0,
        }),
    );
}

describe("Le Roi des Crânes — jouabilité et raisons des cartes", () => {
    it("explique pourquoi une carte hors couleur est interdite quand la couleur est demandée", () => {
        const view = sampleView();
        view.trick = { ...view.trick!, demandedSuit: "G" };
        const playable = getPlayableCardIdsFromView(view);
        expect(playable).toContain("G01");
        expect(playable).toContain("X_KRAKEN");
        expect(playable).not.toContain("Y02");

        const locked = getCardPlayability(view, "Y02");
        expect(locked).toEqual({ playable: false, selectable: false, reason: "follow-suit" });
        expect(cardBlockReasonLabel(locked.reason, view)).toBe(
            "Suit la couleur : Vert (Feuille de Vieux Grokoko)",
        );
    });

    it("respecte la carte forcée par La Tisseuse et nomme la carte imposée", () => {
        const view = sampleView();
        view.self = { ...view.self!, forcedCard: "Y02", hasForcedCard: true };
        expect(getCardPlayability(view, "Y02").playable).toBe(true);
        const locked = getCardPlayability(view, "G01");
        expect(locked).toEqual({ playable: false, selectable: false, reason: "forced" });
        expect(cardBlockReasonLabel(locked.reason, view)).toContain("Carte forcée");
        expect(cardBlockReasonLabel(locked.reason, view)).toContain("Pulpe de Nodkoko");
    });

    it("autorise la pré-sélection hors de son tour sans la déclarer jouable", () => {
        const view = sampleView();
        view.turnSeat = 1;
        expect(getPlayableCardIdsFromView(view)).toEqual([]);
        expect(getCardPlayability(view, "Y02")).toEqual({
            playable: false,
            selectable: true,
            reason: "not-turn",
        });
    });

    it("bloque tout quand le joueur est absent ou hors phase de pose", () => {
        const view = sampleView();
        expect(getCardPlayability(view, "G01", true)).toEqual({
            playable: false,
            selectable: false,
            reason: "absent",
        });
        expect(getCardPlayability(sampleView({ phase: "BIDDING" }), "G01").reason).toBe("phase");
        expect(getCardPlayability(null, "G01").selectable).toBe(false);
    });

    it("branche la raison sous la carte grisée et la pré-sélection dans la main", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(game).toContain("da-sk-hand-reason");
        expect(game).toContain("data-selectable={playability.selectable");
        expect(game).toContain("blockLabel");
        expect(game).toContain("pré-sélectionnable");
        expect(game).toContain("showLockReason");
        expect(game).toContain('playability.reason === "follow-suit"');
    });
});

describe("Le Roi des Crânes — gestes, distribution et chrono", () => {
    it("reconnaît un glisser vers le haut comme une pose, pas un glisser latéral", () => {
        expect(SKULL_KING_DRAG_PLAY_THRESHOLD_PX).toBeGreaterThanOrEqual(44);
        expect(isPlayCardDrag(0, -60)).toBe(true);
        expect(isPlayCardDrag(24, -52)).toBe(true);
        expect(isPlayCardDrag(120, -50)).toBe(false);
        expect(isPlayCardDrag(0, -20)).toBe(false);
        expect(isPlayCardDrag(Number.NaN, -60)).toBe(false);
    });

    it("borne la distribution à 70 ms par carte et 1,5 s au total", () => {
        expect(dealStaggerMs(0)).toBe(0);
        expect(dealStaggerMs(1)).toBe(0);
        expect(dealStaggerMs(2)).toBe(70);
        expect(dealStaggerMs(10)).toBe(70);
        expect(dealAnimationMs(10)).toBe(SKULL_KING_DEAL_CARD_MS + 9 * 70);
        expect(dealAnimationMs(10)).toBeLessThanOrEqual(SKULL_KING_DEAL_MAX_MS);
        for (const count of [2, 12, 30, 80]) {
            expect(dealAnimationMs(count)).toBeLessThanOrEqual(SKULL_KING_DEAL_MAX_MS);
            expect(dealStaggerMs(count)).toBeLessThanOrEqual(70);
        }
    });

    it("calcule le temps restant et la fraction de l'anneau de chrono", () => {
        expect(timerRemainingMs(5_000, 1_000, 0, null)).toBe(4_000);
        expect(timerRemainingMs(5_000, 1_000, 500, 1_000)).toBe(3_500);
        expect(timerRemainingMs(500, 1_000, 0, null)).toBe(0);
        expect(timerRingFraction(5_000, 10_000)).toBe(0.5);
        expect(timerRingFraction(12_000, 10_000)).toBe(1);
        expect(timerRingFraction(0, 10_000)).toBe(0);
        expect(timerRingFraction(5_000, undefined)).toBeNull();
        expect(timerRingFraction(5_000, 0)).toBeNull();
    });

    it("rend l'anneau de chrono sur le siège actif, l'origine des cartes et la révélation des mises", () => {
        const view = sampleView();
        view.turnSeat = 1;
        view.trick = {
            ...view.trick!,
            plays: [{ seat: 1, cardId: "G02", isExtraVolley: false }],
        };
        const timer: SkullKingTimerMessage = {
            kind: "card",
            deadlineAt: 6_000,
            seat: 1,
            durationMs: 10_000,
        };
        const html = renderTable(view, timer);
        expect(html).toContain("da-sk-turn-ring");
        expect(html).toContain("stroke-dasharray");
        expect(html).toContain('data-origin="seat"');

        const selfPlay = sampleView();
        selfPlay.trick = {
            ...selfPlay.trick!,
            plays: [{ seat: 0, cardId: "G01", isExtraVolley: false }],
        };
        expect(renderTable(selfPlay)).toContain('data-origin="self"');

        const reveal = sampleView({ phase: "BID_REVEAL", turnSeat: null });
        expect(renderTable(reveal)).toContain('data-bid-revealed="true"');

        const suitView = sampleView();
        suitView.trick = { ...suitView.trick!, demandedSuit: "G" };
        const suitHtml = renderTable(suitView);
        expect(suitHtml).toContain("lucide-feather");
        expect(suitHtml).toContain("Couleur demandée : Vert (Feuille de Vieux Grokoko)");
    });

    it("déclenche un effet dédié pour le Kraken, la Baleine et le Roi des Crânes", () => {
        expect(resolutionEffectKind([{ cardId: "X_KRAKEN" }])).toBe("kraken");
        expect(resolutionEffectKind([{ cardId: "X_WHALE" }])).toBe("whale");
        expect(resolutionEffectKind([{ cardId: "X_SKULL_KING" }])).toBe("skull");
        expect(resolutionEffectKind([{ cardId: "G01" }])).toBeNull();
        expect(resolutionEffectKind([], "kraken")).toBe("kraken");
        expect(SKULL_KING_RESOLUTION_EFFECT_LABELS.skull).toContain("Chouque");

        const view = sampleView();
        view.trick = { ...view.trick!, plays: [] };
        view.lastResolution = resolution({
            destroyed: true,
            winnerSeat: null,
            winningPlayIndex: null,
            activeCreature: "kraken",
            plays: [{ seat: 0, cardId: "X_KRAKEN", isExtraVolley: false, removed: null }],
        });
        const html = renderTable(view);
        expect(html).toContain("da-sk-effect");
        expect(html).toContain('data-kind="kraken"');
        expect(html).toContain("La Tortue Colossale de Moon renverse le pli");
        expect(html).toContain('data-collect-dir="seat"');
    });
});

describe("Le Roi des Crânes — sons synthétisés et préférences", () => {
    it("propose 8 sons courts et coupables, tous sous 700 ms", () => {
        expect(SKULL_KING_SOUND_IDS).toHaveLength(8);
        expect(new Set(SKULL_KING_SOUND_IDS).size).toBe(8);
        for (const id of SKULL_KING_SOUND_IDS) {
            const tones = SKULL_KING_SOUNDS[id];
            expect(tones.length).toBeGreaterThan(0);
            for (const tone of tones) {
                expect(tone.durationMs).toBeGreaterThan(0);
                expect(tone.delayMs + tone.durationMs).toBeLessThanOrEqual(700);
                expect(tone.gain).toBeGreaterThan(0);
                expect(tone.gain).toBeLessThanOrEqual(1);
                expect(tone.freq).toBeGreaterThan(0);
            }
        }
    });

    it("persiste la coupure des sons sans jamais casser le jeu si le stockage échoue", () => {
        const memory = new Map<string, string>();
        const storage: SkullKingSoundStorage = {
            getItem: (key) => memory.get(key) ?? null,
            setItem: (key, value) => {
                memory.set(key, value);
            },
        };
        expect(readSkullKingSoundMuted(storage)).toBe(false);
        writeSkullKingSoundMuted(true, storage);
        expect(memory.get(SKULL_KING_SOUND_STORAGE_KEY)).toBe("1");
        expect(readSkullKingSoundMuted(storage)).toBe(true);
        writeSkullKingSoundMuted(false, storage);
        expect(readSkullKingSoundMuted(storage)).toBe(false);

        const broken: SkullKingSoundStorage = {
            getItem: () => {
                throw new Error("stockage bloqué");
            },
            setItem: () => {
                throw new Error("stockage bloqué");
            },
        };
        expect(readSkullKingSoundMuted(broken)).toBe(false);
        expect(() => writeSkullKingSoundMuted(true, broken)).not.toThrow();
        expect(readSkullKingSoundMuted(null)).toBe(false);
    });
});

describe("Le Roi des Crânes — câblage UI du spectacle", () => {
    it("branche le son, l'alerte de tour, la distribution et les gestes dans le jeu", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        for (const needle of [
            "useSkullKingSound",
            "toggleMuted",
            "Couper les sons",
            "Réactiver les sons",
            "À toi de jouer — ",
            "navigator.vibrate",
            "dealStaggerMs",
            "Passer la distribution",
            "onDoubleClick",
            "onPointerUp",
            "getCardPlayability",
            "cardBlockReasonLabel",
            "da-sk-hand-reason",
            "data-selectable",
        ]) {
            expect(game, needle).toContain(needle);
        }
        expect(game).not.toContain("localStorage");
        expect(game).not.toContain("console.log");

        const hook = codeOnly(
            read("src/components/games/skull-king/useSkullKingSound.ts"),
        );
        expect(hook).toContain("AudioContext");
        expect(hook).toContain("SKULL_KING_SOUNDS");
        expect(hook).not.toContain("console.");
        expect(hook).not.toContain("localStorage");
    });

    it("garde les fondus en animations réduites au lieu de tout couper", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        for (const needle of [
            ".da-sk-turn-ring",
            ".da-sk-effect",
            ".da-sk-hand-reason",
            "da-sk-deal",
            "da-sk-bid-flip",
            "da-sk-collect",
            "da-sk-fade-in",
            'data-reduced="true"',
            'prefers-reduced-motion: reduce',
        ]) {
            expect(block, needle).toContain(needle);
        }
        expect(block).not.toMatch(/\[data-reduced="true"\]\s*\*/);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        expect(block).not.toMatch(/\.da-sk-hand-card\s*\{[^}]*touch-action:\s*none/);
        expect(block).toMatch(
            /\.da-sk-hand-card\[data-playable="true"\]\s*\{[^}]*touch-action:\s*none/,
        );
        expect(block).toContain('.da-sk-root[data-reduced="true"] .da-sk-trick-card-img');
    });
});
