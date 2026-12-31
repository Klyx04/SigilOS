"use client";

import React, { useEffect, useRef } from "react";
import type {
    Application as PixiApplication,
    Container as PixiContainer,
    Graphics as PixiGraphics,
    Text as PixiText,
    Texture as PixiTexture,
    Ticker as PixiTicker,
} from "pixi.js";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { CardId } from "@/lib/games/skull-king/catalog";
import { cardAssetUrl, cardBackUrl } from "@/lib/games/skull-king/protocol";
import {
    EMPTY_TIMELINE,
    activeTurnSeat,
    advanceTimeline,
    ambientSpec,
    buildSceneSnapshot,
    clampDeltaMs,
    cueLocalElapsedMs,
    cueProgress,
    deriveSceneCues,
    isPersistentCue,
    pushCues,
    sceneTrickCardSize,
    skipTimeline,
    timelineIsIdle,
    turnCue,
    type BidRevealCue,
    type CollectCue,
    type DealCue,
    type EffectCue,
    type LeaderMarkerCue,
    type PlayCue,
    type PodiumCue,
    type RoundClearCue,
    type SceneCue,
    type ScenePlay,
    type SceneSnapshot,
    type SceneTimelineState,
    type ScoreCue,
} from "./scene/choreography";

/** Couleurs numériques de repli : lues d'abord depuis les jetons `--da-*`. */
const FALLBACK_COLORS = {
    amber: 0xd9a441,
    acc: 0x3f8f6b,
    acc2: 0x8ab17d,
    ink: 0xf4ecd8,
    warn: 0xc9553d,
    field: 0x1e2a24,
    outline: 0x0f1714,
    foam: 0xf2eee2,
};

interface ScenePalette {
    amber: number;
    acc: number;
    acc2: number;
    ink: number;
    warn: number;
    field: number;
    outline: number;
    foam: number;
}

interface Point {
    x: number;
    y: number;
}

interface CueView {
    container: PixiContainer;
    update: (elapsedMs: number, localMs: number, progress: number) => void;
    destroy: () => void;
}

interface CardHandle {
    container: PixiContainer;
    setShowFace: (show: boolean) => void;
    destroy: () => void;
}

function clamp01(value: number): number {
    if (!Number.isFinite(value)) return 0;
    return Math.max(0, Math.min(1, value));
}

function easeOutCubic(t: number): number {
    const p = clamp01(t);
    return 1 - (1 - p) ** 3;
}

function easeInOutQuad(t: number): number {
    const p = clamp01(t);
    return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
}

function readPalette(
    host: HTMLElement,
    createColor: (value: string) => { toNumber: () => number } | null,
): ScenePalette {
    let style: CSSStyleDeclaration | null = null;
    try {
        style = getComputedStyle(host);
    } catch {
        style = null;
    }
    const pick = (token: string, fallback: number): number => {
        const raw = style?.getPropertyValue(token).trim() ?? "";
        if (!raw || !createColor) return fallback;
        try {
            const color = createColor(raw);
            return color ? color.toNumber() : fallback;
        } catch {
            return fallback;
        }
    };
    return {
        amber: pick("--da-amber", FALLBACK_COLORS.amber),
        acc: pick("--da-acc", FALLBACK_COLORS.acc),
        acc2: pick("--da-acc2", FALLBACK_COLORS.acc2),
        ink: pick("--da-ink", FALLBACK_COLORS.ink),
        warn: pick("--da-warn", FALLBACK_COLORS.warn),
        field: pick("--da-field", FALLBACK_COLORS.field),
        outline: pick("--da-outline", FALLBACK_COLORS.outline),
        foam: FALLBACK_COLORS.foam,
    };
}

export interface SkullKingSceneProps {
    view: PlayerView;
    quality?: "low" | "high";
    reducedMotion?: boolean;
}

/**
 * Couche décorative PixiJS v8 (WebGL2) de la table du Chouque.
 * Le canvas est `aria-hidden` et `pointer-events: none` : toute l'interaction
 * et l'accessibilité restent portées par le DOM. PixiJS est importé
 * paresseusement dans l'effet, jamais au niveau module (SSR et tests jsdom
 * restent sans WebGL). En cas d'échec, la scène disparaît silencieusement.
 */
export default function SkullKingScene({
    view,
    quality = "high",
    reducedMotion = false,
}: SkullKingSceneProps) {
    const hostRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const snapshotRef = useRef<SceneSnapshot | null>(null);
    const timelineRef = useRef<SceneTimelineState>(EMPTY_TIMELINE);
    const seatsRef = useRef<readonly number[]>([]);
    const selfSeatRef = useRef<number | null>(null);
    const trickPlayCountRef = useRef(1);

    // Ingestion des changements de vue : la chorégraphie pure décide des cues.
    useEffect(() => {
        const next = buildSceneSnapshot(view);
        const prev = snapshotRef.current;
        snapshotRef.current = next;
        seatsRef.current = next.seats;
        selfSeatRef.current = next.selfSeat;
        trickPlayCountRef.current = Math.max(
            1,
            view.trick?.plays.length ?? 0,
            view.lastResolution?.plays.length ?? 0,
        );
        const cues = deriveSceneCues(prev, next);
        if (prev === null && next.turnSeat !== null) {
            cues.push(turnCue(next.turnSeat));
        }
        if (cues.length > 0) {
            timelineRef.current = pushCues(timelineRef.current, cues);
        }
    }, [view]);

    const ambient = ambientSpec({
        sceneEnabled: true,
        hidden: false,
        quality,
        reducedMotion,
    });

    useEffect(() => {
        const host = hostRef.current;
        const canvas = canvasRef.current;
        if (!host || !canvas) return;
        const stage = host.parentElement;
        if (!stage) return;

        let disposed = false;
        let app: PixiApplication | null = null;
        let teardown: (() => void) | null = null;
        let releaseAssets: (() => void) | null = null;
        let resizeObserver: ResizeObserver | null = null;
        let onResizeWindow: (() => void) | null = null;
        let onVisibility: (() => void) | null = null;
        let onSkip: (() => void) | null = null;
        let playfieldNode: HTMLElement | null = null;

        const boot = async () => {
            try {
                const pixi = await import("pixi.js");
                if (disposed) return;
                const instance = new pixi.Application();
                await instance.init({
                    canvas,
                    width: Math.max(1, host.clientWidth),
                    height: Math.max(1, host.clientHeight),
                    backgroundAlpha: 0,
                    antialias: true,
                    preference: "webgl",
                    resolution: Math.min(
                        typeof window !== "undefined" && window.devicePixelRatio
                            ? window.devicePixelRatio
                            : 1,
                        2,
                    ),
                    autoDensity: true,
                    autoStart: false,
                });
                if (disposed) {
                    instance.destroy(true, { children: true, texture: false });
                    return;
                }
                app = instance;
                const PIXI = pixi;

                const palette = readPalette(host, (value) => new PIXI.Color(value));
                let stageWidth = Math.max(1, host.clientWidth);
                let stageHeight = Math.max(1, host.clientHeight);
                let timeSec = 0;

                const ambientLayer = new PIXI.Container();
                const effectLayer = new PIXI.Container();
                const cardLayer = new PIXI.Container();
                const haloLayer = new PIXI.Container();
                app.stage.addChild(ambientLayer, effectLayer, cardLayer, haloLayer);

                /* ----------------------------- Mesures DOM ----------------------------- */

                let layoutCache = new Map<string, Point>();

                const invalidateLayout = () => {
                    layoutCache = new Map();
                };

                const pointForSelector = (key: string, selector: string): Point | null => {
                    const cached = layoutCache.get(key);
                    if (cached) return cached;
                    const root = host.parentElement;
                    if (!root) return null;
                    const element = root.querySelector(selector);
                    if (!element) return null;
                    const hostRect = host.getBoundingClientRect();
                    const rect = element.getBoundingClientRect();
                    if (!Number.isFinite(rect.width) || rect.width <= 0 || rect.height <= 0) {
                        return null;
                    }
                    const point = {
                        x: rect.left - hostRect.left + rect.width / 2,
                        y: rect.top - hostRect.top + rect.height / 2,
                    };
                    layoutCache.set(key, point);
                    return point;
                };

                const fallbackSeatPoint = (seat: number): Point => {
                    const seats = seatsRef.current;
                    const index = Math.max(0, seats.indexOf(seat));
                    const count = Math.max(1, seats.length);
                    const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
                    return {
                        x: stageWidth / 2 + Math.cos(angle) * stageWidth * 0.3,
                        y: stageHeight * 0.42 + Math.sin(angle) * stageHeight * 0.2,
                    };
                };

                const seatPoint = (seat: number): Point =>
                    pointForSelector(`seat:${seat}`, `[data-seat="${seat}"]`) ??
                    fallbackSeatPoint(seat);

                const pilePoint = (): Point => {
                    const element = stage.querySelector(".da-sk-pile");
                    if (element) {
                        const hostRect = host.getBoundingClientRect();
                        const rect = element.getBoundingClientRect();
                        if (rect.width > 0 && rect.height > 0) {
                            return {
                                x: rect.left - hostRect.left + rect.width / 2,
                                y: rect.top - hostRect.top + rect.height / 2,
                            };
                        }
                    }
                    return { x: stageWidth * 0.2, y: stageHeight * 0.25 };
                };

                const centerPoint = (): Point => {
                    const measured =
                        pointForSelector("center", ".da-sk-center") ??
                        pointForSelector("trick", ".da-sk-trick");
                    return measured ?? { x: stageWidth / 2, y: stageHeight * 0.46 };
                };

                /** Une carte du joueur part de sa main DOM ; les adversaires de leur siège. */
                const playOriginPoint = (seat: number): Point => {
                    if (selfSeatRef.current !== null && seat === selfSeatRef.current) {
                        const fromHand =
                            pointForSelector("hand", ".da-sk-hand") ??
                            pointForSelector("hand-dock", ".da-sk-hand-dock");
                        if (fromHand) return fromHand;
                    }
                    return seatPoint(seat);
                };

                /**
                 * Position réelle d'une carte posée dans le DOM (`data-seat`) :
                 * les vols Pixi atterrissent ainsi exactement sur la carte DOM,
                 * même quand le centre s'élargit ou passe sur plusieurs rangées.
                 */
                const trickCardPoint = (seat: number, occurrence = 0): Point | null => {
                    const root = host.parentElement;
                    if (!root) return null;
                    const cards = root.querySelectorAll<HTMLElement>(
                        `.da-sk-trick-card[data-seat="${seat}"]`,
                    );
                    if (cards.length === 0) return null;
                    const element = cards[Math.min(occurrence, cards.length - 1)];
                    const hostRect = host.getBoundingClientRect();
                    const rect = element.getBoundingClientRect();
                    if (!Number.isFinite(rect.width) || rect.width <= 0 || rect.height <= 0) {
                        return null;
                    }
                    return {
                        x: rect.left - hostRect.left + rect.width / 2,
                        y: rect.top - hostRect.top + rect.height / 2,
                    };
                };

                const cardSize = (
                    playCount = trickPlayCountRef.current,
                ): { width: number; height: number } =>
                    sceneTrickCardSize({
                        stageWidth,
                        stageHeight,
                        playCount,
                        seatCount: seatsRef.current.length,
                    });

                /* ------------------------------ Textures ------------------------------- */

                const textureCache = new Map<string, Promise<PixiTexture | null>>();
                const loadTexture = (url: string): Promise<PixiTexture | null> => {
                    let pending = textureCache.get(url);
                    if (!pending) {
                        pending = PIXI.Assets.load<PixiTexture>(url).catch(() => null);
                        textureCache.set(url, pending);
                    }
                    return pending;
                };

                const createCard = (
                    faceCardId: string | null,
                    size?: { width: number; height: number },
                ): CardHandle => {
                    const { width, height } = size ?? cardSize();
                    const container = new PIXI.Container();
                    const shadow = new PIXI.Graphics();
                    shadow
                        .roundRect(-width / 2 + 2, -height / 2 + 3, width, height, 5)
                        .fill({ color: palette.outline, alpha: 0.35 });
                    const frame = new PIXI.Graphics();
                    frame
                        .roundRect(-width / 2, -height / 2, width, height, 5)
                        .fill({ color: palette.field, alpha: 0.95 })
                        .stroke({ width: 1.5, color: palette.outline, alpha: 0.9 });
                    const sprite = new PIXI.Sprite(PIXI.Texture.WHITE);
                    sprite.anchor.set(0.5);
                    container.addChild(shadow, frame, sprite);

                    let destroyed = false;
                    let backTexture: PixiTexture | null = null;
                    let faceTexture: PixiTexture | null = null;
                    let showFace = false;

                    const apply = () => {
                        if (destroyed) return;
                        const texture = showFace && faceTexture ? faceTexture : backTexture;
                        if (texture) {
                            sprite.texture = texture;
                            sprite.tint = 0xffffff;
                        } else {
                            sprite.texture = PIXI.Texture.WHITE;
                            sprite.tint = showFace ? palette.ink : palette.amber;
                        }
                        sprite.width = width;
                        sprite.height = height;
                    };

                    void loadTexture(cardBackUrl(280)).then((texture) => {
                        if (destroyed) return;
                        backTexture = texture;
                        apply();
                    });
                    if (faceCardId) {
                        void loadTexture(cardAssetUrl(faceCardId as CardId, 280)).then(
                            (texture) => {
                                if (destroyed) return;
                                faceTexture = texture;
                                apply();
                            },
                        );
                    }
                    apply();

                    return {
                        container,
                        setShowFace(value: boolean) {
                            if (showFace === value) return;
                            showFace = value;
                            apply();
                        },
                        destroy() {
                            destroyed = true;
                            container.destroy({ children: true });
                        },
                    };
                };

                const createText = (
                    text: string,
                    color: number,
                    fontSize = 15,
                ): PixiText =>
                    new PIXI.Text({
                        text,
                        style: {
                            fontFamily: "system-ui, sans-serif",
                            fontSize,
                            fontWeight: "700",
                            fill: color,
                        },
                    });

                /* ------------------------------- Vues de cues ------------------------------ */

                const createRoundClearView = (_cue: RoundClearCue): CueView => {
                    const container = new PIXI.Container();
                    const graphics = new PIXI.Graphics();
                    container.addChild(graphics);
                    return {
                        container,
                        update(_elapsed, _local, progress) {
                            const width = Math.max(1, stageWidth);
                            const height = Math.max(1, stageHeight);
                            const p = clamp01(progress);
                            graphics.clear();
                            const bandWidth = width * (0.18 + 0.82 * easeInOutQuad(p));
                            const bandHeight = Math.max(24, height * 0.18);
                            graphics
                                .roundRect(
                                    width / 2 - bandWidth / 2,
                                    height * 0.46 - bandHeight / 2,
                                    bandWidth,
                                    bandHeight,
                                    8,
                                )
                                .fill({
                                    color: palette.acc2,
                                    alpha: 0.2 * Math.sin(Math.PI * clamp01(p)),
                                });
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createDealView = (cue: DealCue): CueView => {
                    const container = new PIXI.Container();
                    const base = cardSize(4);
                    const card = createCard(cue.faceUp ? cue.cardId : null, {
                        width: base.width * 0.68,
                        height: base.height * 0.68,
                    });
                    container.addChild(card.container);
                    const start = pilePoint();
                    const end = seatPoint(cue.seat);
                    const arc = Math.min(42, Math.max(16, stageHeight * 0.09));
                    const direction = cue.seat % 2 === 0 ? 1 : -1;
                    let lastFace: boolean | null = null;
                    return {
                        container,
                        update(elapsed, local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const p = easeOutCubic(clamp01(progress));
                            const offset = Math.sin(Math.PI * p) * arc;
                            card.container.x =
                                lerp(start.x, end.x, p) + direction * 10 * Math.sin(Math.PI * p);
                            card.container.y = lerp(start.y, end.y, p) - offset;
                            card.container.rotation =
                                direction * 0.16 * Math.sin(Math.PI * p);
                            const flipStart = Math.max(0, cue.durationMs - cue.flipMs);
                            const flipT = clamp01((local - flipStart) / Math.max(1, cue.flipMs));
                            const face = cue.faceUp && flipT >= 0.5;
                            if (lastFace !== face) {
                                lastFace = face;
                                card.setShowFace(face);
                            }
                            const flipScale = cue.faceUp
                                ? Math.max(0.08, Math.abs(Math.cos(Math.PI * flipT)))
                                : 1 - 0.12 * Math.sin(Math.PI * flipT);
                            const entry = 0.86 + 0.14 * easeOutCubic(clamp01(local / 70));
                            card.container.scale.set(entry * flipScale, entry);
                            container.alpha = p >= 0.96 ? (1 - p) / 0.04 : 1;
                        },
                        destroy() {
                            card.destroy();
                            container.destroy({ children: true });
                        },
                    };
                };

                const createLeaderMarkerView = (cue: LeaderMarkerCue): CueView => {
                    const container = new PIXI.Container();
                    const graphics = new PIXI.Graphics();
                    container.addChild(graphics);
                    const point = seatPoint(cue.seat);
                    container.position.set(point.x, point.y);
                    return {
                        container,
                        update(elapsed, _local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const p = clamp01(progress);
                            const radius = 22 + 26 * easeOutCubic(p);
                            graphics.clear();
                            graphics
                                .circle(0, 0, radius)
                                .stroke({
                                    width: 3,
                                    color: palette.amber,
                                    alpha: (1 - p) * 0.85,
                                });
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createBidRevealView = (cue: BidRevealCue): CueView => {
                    const container = new PIXI.Container();
                    const entries = cue.entries.map((entry) => {
                        const seat = seatPoint(entry.seat);
                        const wrapper = new PIXI.Container();
                        wrapper.position.set(seat.x, seat.y - 18);
                        const back = new PIXI.Graphics();
                        back.roundRect(-17, -15, 34, 30, 6)
                            .fill({ color: palette.amber, alpha: 0.92 })
                            .stroke({ width: 1.5, color: palette.outline, alpha: 0.9 });
                        const value = createText(String(entry.value), palette.field, 16);
                        value.anchor.set(0.5);
                        const badge = new PIXI.Graphics();
                        badge.roundRect(-17, -15, 34, 30, 6)
                            .fill({ color: palette.foam, alpha: 0.96 })
                            .stroke({ width: 1.5, color: palette.amber, alpha: 0.95 });
                        wrapper.addChild(back, badge, value);
                        container.addChild(wrapper);
                        return { wrapper, value, badge };
                    });
                    return {
                        container,
                        update(elapsed, local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const flipDuration = cue.durationMs * 0.6;
                            const flipT = clamp01(local / Math.max(1, flipDuration));
                            const scaleX = Math.max(0.08, Math.abs(Math.cos(Math.PI * flipT)));
                            const revealed = flipT >= 0.5;
                            const settle = clamp01(
                                (local - flipDuration) / Math.max(1, cue.durationMs - flipDuration),
                            );
                            const pop = revealed ? 1 + 0.14 * Math.sin(Math.PI * settle) : 1;
                            for (const entry of entries) {
                                entry.wrapper.scale.set(scaleX * pop, pop);
                                entry.value.visible = revealed;
                                entry.badge.visible = revealed;
                            }
                            container.alpha = Math.min(1, progress * 8);
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createPlayView = (cue: PlayCue): CueView => {
                    const container = new PIXI.Container();
                    const card = createCard(cue.cardId);
                    card.setShowFace(true);
                    container.addChild(card.container);
                    const start = playOriginPoint(cue.seat);
                    const center = centerPoint();
                    const layout = cardSize();
                    const offsetIndex = cue.seat % 3;
                    const fallbackEnd: Point = {
                        x: center.x + (offsetIndex - 1) * layout.width * 0.85,
                        y: center.y + (cue.isExtraVolley ? layout.height * 0.35 : 0),
                    };
                    const end: Point = trickCardPoint(cue.seat, cue.isExtraVolley ? 1 : 0) ?? fallbackEnd;
                    const liftMs = Math.max(1, cue.liftMs);
                    const moveMs = 180;
                    const settleMs = Math.max(1, cue.durationMs - liftMs - moveMs);
                    const tilt = (cue.tiltDeg * Math.PI) / 180;
                    return {
                        container,
                        update(elapsed, local) {
                            container.visible = elapsed >= cue.delayMs;
                            const lift = easeOutCubic(clamp01(local / liftMs));
                            const move = easeOutCubic(clamp01((local - liftMs) / moveMs));
                            const settle = clamp01((local - liftMs - moveMs) / settleMs);
                            const startY = start.y - 12 * lift;
                            card.container.x = lerp(start.x, end.x, move);
                            card.container.y =
                                lerp(startY, end.y, move) -
                                16 * Math.sin(Math.PI * clamp01((local - liftMs) / moveMs)) *
                                    (1 - settle);
                            card.container.rotation =
                                tilt * move + tilt * 0.35 * Math.sin(Math.PI * settle);
                            const scale =
                                1 + 0.06 * lift - 0.04 * Math.sin(Math.PI * settle);
                            card.container.scale.set(scale, scale);
                            container.alpha = 1;
                        },
                        destroy() {
                            card.destroy();
                            container.destroy({ children: true });
                        },
                    };
                };

                const createCollectView = (cue: CollectCue): CueView => {
                    const container = new PIXI.Container();
                    const center = centerPoint();
                    const count = cue.plays.length;
                    const { width: cardW } = cardSize(count);
                    const seenSeats = new Map<number, number>();
                    const cards = cue.plays.map((play: ScenePlay, index: number) => {
                        const card = createCard(play.cardId, cardSize(count));
                        card.setShowFace(true);
                        const occurrence = seenSeats.get(play.seat) ?? 0;
                        seenSeats.set(play.seat, occurrence + 1);
                        const spreadX = (index - (count - 1) / 2) * cardW * 0.6;
                        const spreadY = (index % 2 === 0 ? -1 : 1) * 4;
                        const baseRotation = ((index % 5) - 2) * 0.04;
                        const measured = trickCardPoint(play.seat, occurrence);
                        const startX = measured?.x ?? center.x + spreadX;
                        const startY = measured?.y ?? center.y + spreadY;
                        card.container.position.set(startX, startY);
                        card.container.rotation = baseRotation;
                        container.addChild(card.container);
                        return {
                            card,
                            index,
                            startX,
                            startY,
                            baseRotation,
                        };
                    });
                    const targetSeat = cue.winnerSeat;
                    const dest = targetSeat !== null ? seatPoint(targetSeat) : center;
                    const moveMs = Math.max(1, cue.durationMs - cue.highlightMs);
                    return {
                        container,
                        update(elapsed, local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const highlightT = clamp01(local / Math.max(1, cue.highlightMs));
                            const moveT = clamp01((local - cue.highlightMs) / moveMs);
                            const ease = easeOutCubic(moveT);
                            for (const entry of cards) {
                                const isWinner =
                                    cue.winnerPlayIndex !== null && entry.index === cue.winnerPlayIndex;
                                const pulse =
                                    moveT <= 0 && isWinner
                                        ? 1 + 0.12 * Math.sin(Math.PI * highlightT)
                                        : 1;
                                if (cue.destination === "destroyed") {
                                    const sink = easeInOutQuad(moveT);
                                    entry.card.container.x = entry.startX + Math.sin(moveT * 8 + entry.index) * 8;
                                    entry.card.container.y = entry.startY + 64 * sink;
                                    entry.card.container.rotation = entry.baseRotation + 0.04 * sink;
                                    entry.card.container.scale.set(
                                        pulse * (1 - 0.8 * sink),
                                        pulse * (1 - 0.8 * sink),
                                    );
                                    container.alpha = 1 - moveT;
                                } else if (cue.destination === "discarded") {
                                    const dir = entry.index % 2 === 0 ? -1 : 1;
                                    const scatter = easeInOutQuad(moveT);
                                    entry.card.container.x = entry.startX + dir * 84 * scatter;
                                    entry.card.container.y =
                                        entry.startY + 18 * Math.sin(Math.PI * scatter);
                                    entry.card.container.rotation = entry.baseRotation + dir * 0.5 * scatter;
                                    entry.card.container.scale.set(
                                        pulse * (1 - 0.15 * scatter),
                                        pulse * (1 - 0.15 * scatter),
                                    );
                                    container.alpha = 1 - scatter * 0.9;
                                } else if (cue.destination === "none") {
                                    entry.card.container.scale.set(
                                        pulse * (1 - 0.2 * ease),
                                        pulse * (1 - 0.2 * ease),
                                    );
                                    container.alpha = 1 - moveT;
                                } else {
                                    const targetX = dest.x + (entry.index - (count - 1) / 2) * 4;
                                    const targetY = dest.y;
                                    entry.card.container.x = lerp(entry.startX, targetX, ease);
                                    entry.card.container.y =
                                        lerp(entry.startY, targetY, ease) -
                                        14 * Math.sin(Math.PI * ease);
                                    entry.card.container.rotation =
                                        entry.baseRotation +
                                        ((entry.index % 3) - 1) * 0.25 * ease;
                                    const scale = pulse * lerp(1, 0.55, ease);
                                    entry.card.container.scale.set(scale, scale);
                                    container.alpha = 1 - clamp01((moveT - 0.72) / 0.28);
                                }
                            }
                            void progress;
                        },
                        destroy() {
                            for (const entry of cards) entry.card.destroy();
                            container.destroy({ children: true });
                        },
                    };
                };

                const createEffectView = (cue: EffectCue): CueView => {
                    const container = new PIXI.Container();
                    const graphics = new PIXI.Graphics();
                    container.addChild(graphics);
                    const center = centerPoint();
                    container.position.set(center.x, center.y);
                    const span = Math.max(120, Math.min(stageWidth * 0.7, 520));
                    return {
                        container,
                        update(elapsed, local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const p = clamp01(progress);
                            const fade = Math.min(1, p * 6) * Math.min(1, (1 - p) * 6);
                            container.alpha = Math.max(0, fade);
                            graphics.clear();
                            if (cue.kind === "kraken") {
                                const sway = local / 1000;
                                graphics
                                    .circle(0, 0, 22 + 26 * p)
                                    .fill({ color: palette.outline, alpha: 0.32 });
                                for (let index = 0; index < 6; index += 1) {
                                    const angle =
                                        (index / 6) * Math.PI * 2 + sway * 0.6 + p * 0.4;
                                    const reach = 44 + 38 * easeOutCubic(p);
                                    const bend = Math.sin(sway * 3 + index) * 22;
                                    const midX = Math.cos(angle) * reach * 0.55 + Math.cos(angle + 1.4) * bend;
                                    const midY = Math.sin(angle) * reach * 0.55 + Math.sin(angle + 1.4) * bend;
                                    const tipX = Math.cos(angle) * reach;
                                    const tipY = Math.sin(angle) * reach;
                                    graphics
                                        .moveTo(0, 0)
                                        .quadraticCurveTo(midX, midY, tipX, tipY)
                                        .stroke({
                                            width: 5 - 1.5 * p,
                                            color: index % 2 === 0 ? palette.acc : palette.acc2,
                                            alpha: 0.85,
                                        });
                                    graphics
                                        .circle(tipX, tipY, 4.2)
                                        .fill({ color: palette.foam, alpha: 0.75 });
                                }
                            } else if (cue.kind === "whale") {
                                const phase = local / 260;
                                for (let wave = 0; wave < 3; wave += 1) {
                                    const offsetY = (wave - 1) * 22;
                                    const amplitude = 16 - wave * 3;
                                    const half = span / 2;
                                    graphics
                                        .moveTo(-half, offsetY + Math.sin(phase + wave) * 6)
                                        .bezierCurveTo(
                                            -half * 0.55,
                                            offsetY - amplitude,
                                            -half * 0.15,
                                            offsetY + amplitude,
                                            0,
                                            offsetY,
                                        )
                                        .bezierCurveTo(
                                            half * 0.15,
                                            offsetY - amplitude,
                                            half * 0.55,
                                            offsetY - amplitude,
                                            half,
                                            offsetY + Math.sin(phase + wave + 1) * 6,
                                        )
                                        .stroke({
                                            width: 4 - wave * 0.6,
                                            color: wave === 1 ? palette.foam : palette.acc2,
                                            alpha: 0.7 - wave * 0.12,
                                        });
                                }
                                for (let dot = 0; dot < 8; dot += 1) {
                                    const t = clamp01(p + dot / 16 - 0.1);
                                    const x = (dot / 7 - 0.5) * span * 0.8;
                                    const y = -24 - 46 * t + (dot % 2) * 12;
                                    graphics
                                        .circle(x, y, 2.4)
                                        .fill({ color: palette.foam, alpha: (1 - t) * 0.7 });
                                }
                            } else {
                                const radius = 18 + 44 * easeOutCubic(p);
                                graphics
                                    .circle(0, 0, radius)
                                    .stroke({
                                        width: 3,
                                        color: palette.amber,
                                        alpha: 0.85 * (1 - p * 0.5),
                                    });
                                graphics
                                    .circle(0, 0, Math.max(2, 12 - 8 * p))
                                    .fill({ color: palette.ink, alpha: 0.55 });
                                for (let ray = 0; ray < 8; ray += 1) {
                                    const angle = (ray / 8) * Math.PI * 2 + p * 0.5;
                                    const inner = radius * 0.6;
                                    const outer = radius * (1.05 + 0.1 * Math.sin(local / 80 + ray));
                                    graphics
                                        .moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner)
                                        .lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer)
                                        .stroke({
                                            width: 2.5,
                                            color: ray % 2 === 0 ? palette.amber : palette.warn,
                                            alpha: 0.8,
                                        });
                                }
                            }
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createScoreView = (cue: ScoreCue): CueView => {
                    const container = new PIXI.Container();
                    const entries = cue.entries.map((entry) => {
                        const point = seatPoint(entry.seat);
                        const wrapper = new PIXI.Container();
                        const baseY = point.y - 26;
                        wrapper.position.set(point.x, baseY);
                        const color = entry.total < 0 ? palette.warn : palette.amber;
                        const label = createText(
                            `${entry.total > 0 ? "+" : ""}${entry.total}`,
                            color,
                            15,
                        );
                        label.anchor.set(0.5);
                        const badge = new PIXI.Graphics();
                        badge
                            .roundRect(-22, -13, 44, 26, 7)
                            .fill({ color: palette.field, alpha: 0.92 })
                            .stroke({ width: 1.5, color, alpha: 0.9 });
                        const bonusDots: PixiGraphics[] = [];
                        for (let index = 0; index < Math.min(3, entry.bonusCount); index += 1) {
                            const dot = new PIXI.Graphics();
                            dot.circle(-14 + index * 9, 20, 3).fill({
                                color: palette.amber,
                                alpha: 0.9,
                            });
                            bonusDots.push(dot);
                        }
                        wrapper.addChild(badge, label, ...bonusDots);
                        container.addChild(wrapper);
                        return { wrapper, baseY };
                    });
                    return {
                        container,
                        update(elapsed, _local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const p = clamp01(progress);
                            const pop =
                                p < 0.4
                                    ? 0.7 + 0.42 * easeOutCubic(p / 0.4)
                                    : 1.12 - 0.12 * ((p - 0.4) / 0.6);
                            const rise = -10 * easeOutCubic(p);
                            const alpha = 1 - clamp01((p - 0.7) / 0.3);
                            for (const entry of entries) {
                                entry.wrapper.scale.set(pop, pop);
                                entry.wrapper.alpha = alpha;
                                entry.wrapper.y = entry.baseY + rise;
                            }
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createPodiumView = (cue: PodiumCue): CueView => {
                    const container = new PIXI.Container();
                    const graphics = new PIXI.Graphics();
                    container.addChild(graphics);
                    const seats = cue.winnerSeats.map((seat) => seatPoint(seat));
                    return {
                        container,
                        update(elapsed, _local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            const p = clamp01(progress);
                            const eased = easeOutCubic(p);
                            graphics.clear();
                            for (const point of seats) {
                                const radius = 16 + 48 * eased;
                                graphics
                                    .circle(point.x, point.y, radius)
                                    .stroke({
                                        width: 3,
                                        color: palette.amber,
                                        alpha: (1 - p) * 0.8,
                                    });
                                for (let spark = 0; spark < 10; spark += 1) {
                                    const angle = (spark / 10) * Math.PI * 2 + point.x * 0.01;
                                    const distance = 10 + 46 * eased;
                                    const size = 2.4 - 1.2 * p;
                                    graphics
                                        .circle(
                                            point.x + Math.cos(angle) * distance,
                                            point.y + Math.sin(angle) * distance,
                                            Math.max(0.6, size),
                                        )
                                        .fill({
                                            color: spark % 2 === 0 ? palette.amber : palette.foam,
                                            alpha: (1 - p) * 0.85,
                                        });
                                }
                            }
                        },
                        destroy() {
                            container.destroy({ children: true });
                        },
                    };
                };

                const createCueView = (cue: SceneCue): CueView | null => {
                    switch (cue.type) {
                        case "roundClear":
                            return createRoundClearView(cue);
                        case "deal":
                            return createDealView(cue);
                        case "leaderMarker":
                            return createLeaderMarkerView(cue);
                        case "bidReveal":
                            return createBidRevealView(cue);
                        case "play":
                            return createPlayView(cue);
                        case "collect":
                            return createCollectView(cue);
                        case "effect":
                            return createEffectView(cue);
                        case "score":
                            return createScoreView(cue);
                        case "podium":
                            return createPodiumView(cue);
                        default:
                            return null;
                    }
                };

                /* -------------------------------- Ambiance ------------------------------- */

                // Ambiance sobre v4 : lueur de lanterne chaude et vignette très douce,
                // sans aucune particule visible (les bulles ont été retirées).
                const drawAmbient = () => {
                    ambientLayer.removeChildren();
                    ambientLayer.visible = ambient.enabled;
                    if (!ambient.enabled) return;
                    const glow = new PIXI.Graphics();
                    const wide = Math.max(stageWidth, stageHeight);
                    glow.circle(stageWidth * 0.5, -stageHeight * 0.04, wide * 0.6).fill({
                        color: palette.amber,
                        alpha: 0.05,
                    });
                    glow.circle(stageWidth * 0.5, stageHeight * 0.2, Math.min(stageWidth, stageHeight) * 0.42).fill({
                        color: palette.amber,
                        alpha: 0.035,
                    });
                    const edgeX = Math.max(8, stageWidth * 0.07);
                    const edgeY = Math.max(8, stageHeight * 0.09);
                    glow.rect(0, 0, stageWidth, edgeY).fill({
                        color: palette.outline,
                        alpha: 0.14,
                    });
                    glow.rect(0, stageHeight - edgeY, stageWidth, edgeY).fill({
                        color: palette.outline,
                        alpha: 0.16,
                    });
                    glow.rect(0, 0, edgeX, stageHeight).fill({
                        color: palette.outline,
                        alpha: 0.12,
                    });
                    glow.rect(stageWidth - edgeX, 0, edgeX, stageHeight).fill({
                        color: palette.outline,
                        alpha: 0.12,
                    });
                    ambientLayer.addChild(glow);
                };
                drawAmbient();

                /* ---------------------------------- Halo --------------------------------- */

                const turnHalo = new PIXI.Graphics();
                haloLayer.addChild(turnHalo);
                let haloSeat: number | null = null;
                let haloPoint: Point | null = null;
                let haloFrames = 0;
                let unloadTextures: (() => void) | null = null;
                unloadTextures = () => {
                    for (const url of textureCache.keys()) {
                        void Promise.resolve(PIXI.Assets.unload(url)).catch(() => undefined);
                    }
                    textureCache.clear();
                };
                releaseAssets = unloadTextures;

                /* ------------------------------ Boucle de rendu ---------------------------- */

                const views = new Map<SceneCue, CueView>();
                const syncViews = (state: SceneTimelineState) => {
                    const activeAnimated = state.cues.filter((cue) => !isPersistentCue(cue));
                    const activeSet = new Set<SceneCue>(activeAnimated);
                    let hasNew = false;
                    for (const cue of activeAnimated) {
                        if (!views.has(cue)) hasNew = true;
                    }
                    if (hasNew) invalidateLayout();
                    for (const [cue, view] of views) {
                        if (!activeSet.has(cue)) {
                            view.destroy();
                            views.delete(cue);
                        }
                    }
                    for (const cue of activeAnimated) {
                        let view = views.get(cue);
                        if (!view) {
                            const created = createCueView(cue);
                            if (!created) continue;
                            view = created;
                            views.set(cue, view);
                            cardLayer.addChild(created.container);
                            created.container.visible = false;
                        }
                        const local = cueLocalElapsedMs(cue, state.elapsedMs);
                        const progress = cueProgress(cue, state.elapsedMs);
                        view.container.visible = state.elapsedMs >= cue.delayMs;
                        view.update(state.elapsedMs, local, progress);
                    }
                    const turnSeat = activeTurnSeat(state);
                    haloFrames += 1;
                    if (turnSeat !== haloSeat || haloFrames % 30 === 0) {
                        haloSeat = turnSeat;
                        haloPoint = turnSeat !== null ? seatPoint(turnSeat) : null;
                        haloFrames = 0;
                    }
                    turnHalo.clear();
                    if (haloPoint) {
                        const pulse = 28 + 4 * Math.sin(timeSec * 3);
                        turnHalo
                            .circle(haloPoint.x, haloPoint.y, pulse)
                            .stroke({ width: 2.5, color: palette.amber, alpha: 0.55 });
                        turnHalo
                            .circle(haloPoint.x, haloPoint.y, pulse + 7)
                            .stroke({ width: 1.5, color: palette.amber, alpha: 0.2 });
                    }
                };

                const tick = (ticker: PixiTicker) => {
                    const delta = clampDeltaMs(ticker.deltaMS);
                    timeSec += delta / 1000;
                    const state = advanceTimeline(timelineRef.current, delta);
                    timelineRef.current = state;
                    syncViews(state);
                };
                app.ticker.add(tick);

                /* ------------------------- Taille, visibilité, skip ------------------------ */

                const applySize = () => {
                    stageWidth = Math.max(1, host.clientWidth);
                    stageHeight = Math.max(1, host.clientHeight);
                    if (app) app.renderer.resize(stageWidth, stageHeight);
                    drawAmbient();
                    invalidateLayout();
                    haloPoint = null;
                    for (const view of views.values()) view.destroy();
                    views.clear();
                };

                if (typeof ResizeObserver !== "undefined") {
                    resizeObserver = new ResizeObserver(applySize);
                    resizeObserver.observe(host);
                } else {
                    onResizeWindow = applySize;
                    window.addEventListener("resize", onResizeWindow);
                }

                const handleVisibility = () => {
                    if (!app) return;
                    if (document.hidden) {
                        app.ticker.stop();
                    } else {
                        app.ticker.start();
                    }
                };
                onVisibility = handleVisibility;
                document.addEventListener("visibilitychange", onVisibility);

                playfieldNode = host.closest(".da-sk-playfield") ?? stage;
                const skipHandler = () => {
                    if (!timelineIsIdle(timelineRef.current)) {
                        timelineRef.current = skipTimeline(timelineRef.current);
                    }
                };
                onSkip = skipHandler;
                playfieldNode.addEventListener("pointerdown", skipHandler, { passive: true });

                if (!document.hidden) {
                    app.ticker.start();
                }

                teardown = () => {
                    if (playfieldNode) {
                        playfieldNode.removeEventListener("pointerdown", skipHandler);
                    }
                    document.removeEventListener("visibilitychange", handleVisibility);
                    if (onResizeWindow) window.removeEventListener("resize", onResizeWindow);
                    for (const view of views.values()) view.destroy();
                    views.clear();
                };
            } catch {
                // WebGL2 indisponible ou initialisation impossible : repli DOM intégral.
            }
        };

        void boot();

        return () => {
            disposed = true;
            if (teardown) {
                try {
                    teardown();
                } catch {
                    // Déjà détruit.
                }
            }
            if (resizeObserver) resizeObserver.disconnect();
            if (onResizeWindow) window.removeEventListener("resize", onResizeWindow);
            if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
            if (onSkip && playfieldNode) {
                playfieldNode.removeEventListener("pointerdown", onSkip);
            }
            if (app) {
                const current = app;
                app = null;
                try {
                    current.ticker.stop();
                    current.destroy(true, { children: true, texture: false });
                } catch {
                    // Contexte WebGL déjà perdu.
                }
            }
            if (releaseAssets) releaseAssets();
        };
    }, [ambient.enabled, ambient.count]);

    return (
        <div ref={hostRef} className="da-sk-scene" aria-hidden="true" data-scene="skull-king">
            <canvas ref={canvasRef} />
        </div>
    );
}
