// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import SkullKingGame from "@/components/games/skull-king/SkullKingGame";
import type { SkullKingStateMessage } from "@/lib/games/skull-king/protocol";
import type { PlayerView, TrickRecordView } from "@/lib/games/skull-king/view";
import type { RoundScoreBreakdown } from "@/lib/games/skull-king/types";
import {
    SKULL_KING_AUDIO_CUE_TYPES,
    isRejectedSkullKingSoundName,
    type SkullKingAudioCue,
} from "@/lib/games/skull-king/audio-cues";
import { SKULL_KING_ALL_SOUND_IDS } from "@/lib/games/skull-king/sound";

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

const soundMock = vi.hoisted(() => ({
    options: [] as Array<Record<string, unknown>>,
    play: vi.fn(),
    playCard: vi.fn(),
    playEvent: vi.fn(),
    playCue: vi.fn(() => true),
    playCues: vi.fn((_cues: readonly SkullKingAudioCue[]) => 1),
    toggleMuted: vi.fn(),
    setAmbience: vi.fn(),
}));

const sceneMock = vi.hoisted(() => ({
    props: [] as Array<{ onCues?: (cues: readonly SkullKingAudioCue[]) => void }>,
}));

vi.mock("socket.io-client", () => ({ io: () => socketMock.socket }));

vi.mock("@/components/games/skull-king/useSkullKingSound", () => ({
    useSkullKingSound: (options: Record<string, unknown>) => {
        soundMock.options.push(options);
        return {
            muted: false,
            toggleMuted: soundMock.toggleMuted,
            play: soundMock.play,
            playCard: soundMock.playCard,
            playEvent: soundMock.playEvent,
            playCue: soundMock.playCue,
            playCues: soundMock.playCues,
            setAmbience: soundMock.setAmbience,
        };
    },
}));

vi.mock("@/components/games/skull-king/SkullKingScene", () => ({
    default: (props: { onCues?: (cues: readonly SkullKingAudioCue[]) => void }) => {
        sceneMock.props.push(props);
        return null;
    },
}));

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

function sampleScore(overrides: Partial<RoundScoreBreakdown> = {}): RoundScoreBreakdown {
    return {
        round: 2,
        seat: 0,
        bid: 2,
        tricksWon: 2,
        cardsDealt: 3,
        scoringMode: "classic",
        stance: "grapeshot",
        outcome: "exact",
        base: 40,
        bonusLines: [],
        bonusTotal: 0,
        sideBet: 0,
        total: 40,
        ...overrides,
    };
}

const LOBBY_PLAYERS = {
    human: {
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
};

function sampleState(overrides: Partial<SkullKingStateMessage> = {}): SkullKingStateMessage {
    return {
        roomId: "SK-V5I",
        status: "IN_GAME",
        view: sampleView(),
        lobby: {
            hostUserId: "u-self",
            players: [LOBBY_PLAYERS.human, LOBBY_PLAYERS.mousse],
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
                initialRoomId: "SK-V5I",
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

const originalGetContext = HTMLCanvasElement.prototype.getContext;
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
let webglAvailable = true;

function setReducedMotionPreference(matches: boolean) {
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: (query: string) => ({
            matches,
            media: query,
            onchange: null,
            addEventListener() {},
            removeEventListener() {},
            addListener() {},
            removeListener() {},
            dispatchEvent() {
                return false;
            },
        }),
    });
}

beforeEach(() => {
    webglAvailable = true;
    vi.clearAllMocks();
    soundMock.options.length = 0;
    sceneMock.props.length = 0;
    socketMock.handlers.clear();
    HTMLCanvasElement.prototype.getContext = function getContext(contextId: string) {
        if (contextId === "webgl2") {
            return webglAvailable ? ({} as WebGL2RenderingContext) : null;
        }
        return null;
    } as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
    for (const root of roots.splice(0)) {
        act(() => root.unmount());
    }
    for (const container of containers.splice(0)) container.remove();
    document.body.innerHTML = "";
    socketMock.handlers.clear();
    vi.clearAllMocks();
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    if (originalMatchMedia) {
        Object.defineProperty(window, "matchMedia", originalMatchMedia);
    } else {
        delete (window as unknown as Record<string, unknown>).matchMedia;
    }
});

describe("Chouque v5 — câblage audio scène/legacy", () => {
    it("passe quality au hook, expose playCues et transmet onSceneCues -> onCues", () => {
        const game = read("src/components/games/skull-king/SkullKingGame.tsx");
        for (const needle of [
            "playCues",
            'quality: reducedMotion ? "low" : "high"',
            "onSceneCues={playCues}",
        ]) {
            expect(game, needle).toContain(needle);
        }
        const table = read("src/components/games/skull-king/SkullKingTable.tsx");
        expect(table).toContain("onSceneCues?: (cues: readonly SkullKingAudioCue[]) => void;");
        expect(table).toContain("onCues={onSceneCues}");
        expect(table).toContain("sceneEnabled ? <SkullKingScene");
    });

    it("verrouille les gardes legacy et les sons conservés (tick, carte, pouvoirs)", () => {
        const game = read("src/components/games/skull-king/SkullKingGame.tsx");
        for (const needle of [
            'if (!sceneEnabledRef.current) playSound("deal");',
            'if (!sceneEnabledRef.current) playSound("turn");',
            'if (!sceneEnabledRef.current) playEvent("bid-reveal");',
            'if (!sceneEnabledRef.current) playSound(effect);',
            "if (sceneEnabledRef.current) return;",
        ]) {
            expect(game, needle).toContain(needle);
        }
        expect(game).toMatch(
            /if \(!sceneEnabledRef\.current\) \{\s+playSound\("collect", \{ delayMs: 40 \}\);\s+playSound\("win", \{ delayMs: 170 \}\);/,
        );
        expect(game).toMatch(
            /if \(!sceneEnabledRef\.current\) \{\s+playEvent\("collect-other"/,
        );
        expect(game).toMatch(
            /if \(!sceneEnabledRef\.current\) \{\s+playEvent\(selfWon \? "game-win" : "game-lose"\);/,
        );
        expect(game).toMatch(
            /if \(!sceneEnabledRef\.current\) \{\s+playSound\("land"\);/,
        );
        // Sons hors scène conservés.
        expect(game).toContain("playCard(event.cardId");
        expect(game).toContain('playSound("tick", { seconds });');
        expect(game).toContain('playEvent("power", {');
        expect(game).toContain('playEvent("ability", {');
        // Aucun son écarté par v5-anim ne revient.
        for (const id of SKULL_KING_ALL_SOUND_IDS) {
            expect(isRejectedSkullKingSoundName(id), id).toBe(false);
        }
        for (const type of SKULL_KING_AUDIO_CUE_TYPES) {
            expect(isRejectedSkullKingSoundName(type), type).toBe(false);
        }
        const director = read("src/lib/games/skull-king/audio-director.ts");
        expect(director).not.toContain("playShantyPhrase");
        expect(director).not.toContain("Tintement de chope");
        expect(director).not.toContain("Rumeur basse du quai");
        const hook = read("src/components/games/skull-king/useSkullKingSound.ts");
        expect(hook).toContain("playCue");
        expect(hook).toContain("playCues");
        expect(hook).not.toMatch(/\bconsole\./);
    });

    it("scène active : playCues reçoit les cues et aucun son legacy correspondant ne double", () => {
        mountGame(sampleState());
        expect(sceneMock.props.length).toBeGreaterThan(0);
        expect(soundMock.options.at(-1)).toEqual({
            active: true,
            mode: "game",
            reducedMotion: false,
            quality: "high",
        });
        const sceneProps = sceneMock.props.at(-1)!;
        expect(sceneProps.onCues).toBeTypeOf("function");
        expect(sceneProps.onCues).toBe(soundMock.playCues);

        const batch: SkullKingAudioCue[] = [
            { id: "scene:turn:1", type: "turn-self", atMs: 0 },
        ];
        act(() => sceneProps.onCues?.(batch));
        expect(soundMock.playCues).toHaveBeenCalledWith(batch);

        // Le tour initial ne passe pas par le son legacy quand la scène est active.
        expect(soundMock.play).not.toHaveBeenCalledWith("turn");

        emitServerEvent("skullking:event", { event: { type: "BIDS_REVEALED", bids: [] } });
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("bid-reveal");

        emitServerEvent("skullking:event", {
            event: { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
        });
        expect(soundMock.playCard).toHaveBeenCalledWith("G01", expect.any(Object));
        emitServerEvent("skullking:event", { event: { type: "CARD_PLAYED", seat: 1 } });
        expect(soundMock.play).not.toHaveBeenCalledWith("land");

        emitServerEvent("skullking:event", { event: { type: "POWER_USED", seat: 1 } });
        expect(soundMock.playEvent).toHaveBeenCalledWith("power", expect.any(Object));
        emitServerEvent("skullking:event", { event: { type: "PEEKED", seat: 0 } });
        expect(soundMock.playEvent).toHaveBeenCalledWith("ability", expect.any(Object));

        soundMock.playEvent.mockClear();
        emitServerEvent("skullking:event", { event: { type: "GAME_ENDED", winnerSeats: [0] } });
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("game-win");
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("game-lose");

        soundMock.play.mockClear();
        soundMock.playEvent.mockClear();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    version: 5,
                    phase: "ROUND_SCORING",
                    turnSeat: null,
                    roundScore: [sampleScore()],
                }),
            }),
        );
        expect(soundMock.play).not.toHaveBeenCalledWith("bid-win");
        expect(soundMock.play).not.toHaveBeenCalledWith("bid-lose");
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("score-big", expect.anything());
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("score", expect.anything());

        soundMock.play.mockClear();
        soundMock.playEvent.mockClear();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    version: 6,
                    phase: "TRICK_RESOLVE",
                    turnSeat: null,
                    lastResolution: sampleResolution(),
                }),
            }),
        );
        expect(soundMock.play).not.toHaveBeenCalledWith("collect", expect.anything());
        expect(soundMock.play).not.toHaveBeenCalledWith("win", expect.anything());
        expect(soundMock.playEvent).not.toHaveBeenCalledWith("collect-other", expect.anything());
    });

    it("scène inactive (WebGL absent) : tout le legacy reste actif", () => {
        webglAvailable = false;
        mountGame(sampleState());
        expect(sceneMock.props).toHaveLength(0);
        expect(soundMock.options.at(-1)).toEqual({
            active: true,
            mode: "game",
            reducedMotion: false,
            quality: "high",
        });

        expect(soundMock.play).toHaveBeenCalledWith("turn");

        emitServerEvent("skullking:event", { event: { type: "BIDS_REVEALED", bids: [] } });
        expect(soundMock.playEvent).toHaveBeenCalledWith("bid-reveal");

        emitServerEvent("skullking:event", { event: { type: "CARD_PLAYED", seat: 1 } });
        expect(soundMock.play).toHaveBeenCalledWith("land");
        emitServerEvent("skullking:event", {
            event: { type: "CARD_PLAYED", seat: 0, cardId: "G01" },
        });
        expect(soundMock.playCard).toHaveBeenCalledWith("G01", expect.any(Object));

        soundMock.playEvent.mockClear();
        emitServerEvent("skullking:event", { event: { type: "GAME_ENDED", winnerSeats: [0] } });
        expect(soundMock.playEvent).toHaveBeenCalledWith("game-win");

        soundMock.play.mockClear();
        soundMock.playEvent.mockClear();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    version: 5,
                    phase: "ROUND_SCORING",
                    turnSeat: null,
                    roundScore: [sampleScore()],
                }),
            }),
        );
        expect(soundMock.play).toHaveBeenCalledWith("bid-win");
        expect(soundMock.playEvent).toHaveBeenCalledWith("score-big", { delayMs: 240 });

        soundMock.play.mockClear();
        emitServerEvent(
            "skullking:state",
            sampleState({
                view: sampleView({
                    version: 6,
                    phase: "TRICK_RESOLVE",
                    turnSeat: null,
                    lastResolution: sampleResolution(),
                }),
            }),
        );
        expect(soundMock.play).toHaveBeenCalledWith("collect", { delayMs: 40 });
        expect(soundMock.play).toHaveBeenCalledWith("win", { delayMs: 170 });
    });

    it("reduced-motion : qualité basse, scène coupée et sons legacy actifs", () => {
        webglAvailable = true;
        setReducedMotionPreference(true);
        mountGame(sampleState());
        expect(sceneMock.props).toHaveLength(0);
        expect(soundMock.options.at(-1)).toEqual({
            active: true,
            mode: "game",
            reducedMotion: true,
            quality: "low",
        });
        emitServerEvent("skullking:event", { event: { type: "BIDS_REVEALED", bids: [] } });
        expect(soundMock.playEvent).toHaveBeenCalledWith("bid-reveal");
    });
});
