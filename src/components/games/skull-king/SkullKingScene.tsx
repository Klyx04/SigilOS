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
import type { SkullKingAudioCue } from "@/lib/games/skull-king/audio-cues";
import { cardAssetUrl, cardBackUrl } from "@/lib/games/skull-king/protocol";
import {
    FX_SEAT_VICTORY_MS,
    advanceFxElapsed,
    clampFxDelta,
    pirateCaptureFreeze,
    seatVictoryFrame,
} from "./scene/v4-fx";
import {
    V5_BID_FLIP_MS,
    V5_EFFECT_DURATION_MS,
    V5_TURN_TRANSITION_MS,
    buildV5Timeline,
    v5BidRevealFrame,
    v5BidStaggerMs,
    v5CollectFrame,
    v5DealFrame,
    v5EffectFrame,
    v5PlayFrame,
    v5ScoreFrame,
    v5ShakeAt,
    v5SpecialsForPlays,
    v5TurnFrame,
    type V5EffectFrame,
    type V5EffectKind,
} from "./scene/v5-choreography";
import {
    EMPTY_TIMELINE,
    activeTurnSeat,
    advanceTimeline,
    ambientSpec,
    buildSceneSnapshot,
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
    setShadow: (opacity: number, offsetY: number) => void;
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
    /**
     * Callback des cues audio planifiés de la timeline v5. Appelé une fois par
     * cue au moment où la transition démarre, avec `atMs` relatif à l'instant
     * courant : le directeur audio les planifie sur `AudioContext.currentTime`
     * (latence compensée), pas dans un minuteur React.
     */
    onCue?: (cue: SkullKingAudioCue) => void;
    /**
     * Variante par lot (recommandée) : reçoit tous les cues d'une transition
     * avec un seul `currentTime` de référence pour une planification exacte.
     */
    onCues?: (cues: readonly SkullKingAudioCue[]) => void;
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
    onCue,
    onCues,
}: SkullKingSceneProps) {
    const hostRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const snapshotRef = useRef<SceneSnapshot | null>(null);
    const timelineRef = useRef<SceneTimelineState>(EMPTY_TIMELINE);
    const seatsRef = useRef<readonly number[]>([]);
    const selfSeatRef = useRef<number | null>(null);
    const trickPlayCountRef = useRef(1);
    const onCueRef = useRef<SkullKingSceneProps["onCue"]>(onCue);
    const onCuesRef = useRef<SkullKingSceneProps["onCues"]>(onCues);

    useEffect(() => {
        onCueRef.current = onCue;
    }, [onCue]);

    useEffect(() => {
        onCuesRef.current = onCues;
    }, [onCues]);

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
        const plan = buildV5Timeline({
            cues,
            snapshot: next,
            prev,
            reducedMotion,
            quality,
        });
        const emitBatch = onCuesRef.current;
        const emitOne = onCueRef.current;
        if (
            (emitBatch || emitOne) &&
            plan.audio.length > 0 &&
            prev !== null &&
            !(typeof document !== "undefined" && document.hidden)
        ) {
            try {
                if (emitBatch) {
                    emitBatch(plan.audio);
                } else if (emitOne) {
                    for (const audioCue of plan.audio) emitOne(audioCue);
                }
            } catch {
                // Le son reste optionnel : une erreur de callback ne casse pas la scène.
            }
        }
        if (cues.length > 0) {
            timelineRef.current = pushCues(timelineRef.current, cues);
        }
    }, [view, reducedMotion, quality]);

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
                let fxElapsedMs = 0;

                const world = new PIXI.Container();
                const ambientLayer = new PIXI.Container();
                const effectLayer = new PIXI.Container();
                const cardLayer = new PIXI.Container();
                const haloLayer = new PIXI.Container();
                world.addChild(ambientLayer, effectLayer, cardLayer, haloLayer);
                app.stage.addChild(world);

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
                        setShadow(opacity: number, offsetY: number) {
                            if (destroyed) return;
                            shadow.alpha = clamp01(opacity);
                            shadow.y = Number.isFinite(offsetY) ? offsetY : 0;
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
                    let lastFace: boolean | null = null;
                    return {
                        container,
                        update(elapsed, local) {
                            container.visible = elapsed >= cue.delayMs;
                            const frame = v5DealFrame({
                                start,
                                end,
                                elapsedMs: local,
                                durationMs: cue.durationMs,
                                flipMs: cue.flipMs,
                                faceUp: cue.faceUp,
                                seat: cue.seat,
                                reducedMotion,
                            });
                            if (lastFace !== frame.faceUp) {
                                lastFace = frame.faceUp;
                                card.setShowFace(frame.faceUp);
                            }
                            card.container.x = frame.x;
                            card.container.y = frame.y;
                            card.container.rotation = frame.rotation;
                            card.container.scale.set(frame.scaleX, frame.scaleY);
                            card.setShadow(frame.shadowOpacity, frame.shadowOffset);
                            container.alpha = frame.alpha;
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
                    const entries = cue.entries.map((entry, index) => {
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
                        return { wrapper, value, badge, index, baseY: seat.y - 18 };
                    });
                    return {
                        container,
                        update(elapsed, local) {
                            container.visible = elapsed >= cue.delayMs;
                            for (const entry of entries) {
                                const frame = v5BidRevealFrame({
                                    index: entry.index,
                                    elapsedMs: local,
                                    durationMs: cue.durationMs,
                                    staggerMs: v5BidStaggerMs(
                                        entries.length,
                                        cue.durationMs,
                                    ),
                                    flipMs: V5_BID_FLIP_MS,
                                    reducedMotion,
                                });
                                entry.wrapper.visible = frame.visible;
                                entry.wrapper.position.y = entry.baseY - frame.lift;
                                entry.wrapper.rotation = frame.rotation;
                                entry.wrapper.scale.set(
                                    frame.scaleX * frame.pop,
                                    frame.scaleY * frame.pop,
                                );
                                entry.wrapper.alpha = frame.alpha;
                                entry.value.visible = frame.revealed;
                                entry.badge.visible = frame.revealed;
                            }
                            container.alpha = 1;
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
                    return {
                        container,
                        update(elapsed, local) {
                            container.visible = elapsed >= cue.delayMs;
                            const frame = v5PlayFrame({
                                start,
                                end,
                                elapsedMs: local,
                                durationMs: cue.durationMs,
                                liftMs: cue.liftMs,
                                tiltDeg: cue.tiltDeg,
                                reducedMotion,
                            });
                            card.container.x = frame.x;
                            card.container.y = frame.y;
                            card.container.rotation = frame.rotation;
                            card.container.scale.set(frame.scale, frame.scale);
                            card.setShadow(frame.shadowOpacity, frame.shadowOffset);
                            container.alpha = frame.alpha;
                        },
                        destroy() {
                            card.destroy();
                            container.destroy({ children: true });
                        },
                    };
                };

                const drawV5SpecialOverlay = (
                    graphics: PixiGraphics,
                    effect: V5EffectKind,
                    center: Point,
                    frame: V5EffectFrame,
                    localMs: number,
                ) => {
                    const p = clamp01(frame.progress);
                    const alpha = Math.max(0, frame.glow);
                    if (alpha <= 0.001) return;
                    const span = Math.max(120, Math.min(stageWidth * 0.7, 520));
                    if (effect === "cannon") {
                        if (frame.flash > 0) {
                            graphics
                                .circle(center.x, center.y, 26 + 54 * (1 - p))
                                .fill({ color: palette.amber, alpha: frame.flash * 0.55 });
                        }
                        for (let ray = 0; ray < 6; ray += 1) {
                            const angle = (ray / 6) * Math.PI * 2 + 0.3;
                            const reach = 28 + 52 * easeOutCubic(p);
                            graphics
                                .moveTo(center.x, center.y)
                                .lineTo(
                                    center.x + Math.cos(angle) * reach,
                                    center.y + Math.sin(angle) * reach,
                                )
                                .stroke({
                                    width: 2.5,
                                    color: ray % 2 === 0 ? palette.amber : palette.warn,
                                    alpha: alpha * 0.8,
                                });
                        }
                        return;
                    }
                    if (effect === "capture") {
                        for (const dir of [-1, 1]) {
                            graphics
                                .moveTo(
                                    center.x - span * 0.32,
                                    center.y + dir * 30 * (1 - p * 0.4),
                                )
                                .quadraticCurveTo(
                                    center.x,
                                    center.y - dir * 18,
                                    center.x + span * 0.32,
                                    center.y - dir * 26 * (1 - p * 0.4),
                                )
                                .stroke({
                                    width: 3 - p,
                                    color: dir < 0 ? palette.foam : palette.acc2,
                                    alpha: alpha * 0.8,
                                });
                        }
                        graphics
                            .circle(center.x, center.y, 18 + 28 * p)
                            .stroke({
                                width: 2,
                                color: palette.amber,
                                alpha: alpha * 0.7,
                            });
                        return;
                    }
                    if (effect === "mermaid") {
                        for (let ring = 0; ring < 3; ring += 1) {
                            const t = clamp01(p + ring * 0.18);
                            graphics
                                .circle(center.x, center.y, 18 + 44 * easeOutCubic(t))
                                .stroke({
                                    width: 2,
                                    color: ring % 2 === 0 ? palette.foam : palette.acc2,
                                    alpha: alpha * (1 - t) * 0.7,
                                });
                        }
                        return;
                    }
                    if (effect === "tigress") {
                        for (let ring = 0; ring < 3; ring += 1) {
                            const t = clamp01(p + ring * 0.22);
                            graphics
                                .circle(center.x, center.y, 22 + 52 * easeOutCubic(t))
                                .stroke({
                                    width: 3 - ring * 0.4,
                                    color: ring === 0 ? palette.warn : palette.amber,
                                    alpha: alpha * (1 - t) * 0.65,
                                });
                        }
                        return;
                    }
                    if (effect === "loot") {
                        for (let dot = 0; dot < 6; dot += 1) {
                            const angle = (dot / 6) * Math.PI * 2 + localMs / 900;
                            const dist = 20 + 38 * easeOutCubic(p);
                            graphics
                                .circle(
                                    center.x + Math.cos(angle) * dist,
                                    center.y + Math.sin(angle) * dist,
                                    2.4,
                                )
                                .fill({
                                    color: dot % 2 === 0 ? palette.amber : palette.foam,
                                    alpha: alpha * (1 - p * 0.5),
                                });
                        }
                        return;
                    }
                    if (effect === "wild15") {
                        for (let ray = 0; ray < 8; ray += 1) {
                            const angle = (ray / 8) * Math.PI * 2 + p * 0.4;
                            const inner = 16 + 22 * p;
                            const outer = inner + 22 * alpha;
                            graphics
                                .moveTo(
                                    center.x + Math.cos(angle) * inner,
                                    center.y + Math.sin(angle) * inner,
                                )
                                .lineTo(
                                    center.x + Math.cos(angle) * outer,
                                    center.y + Math.sin(angle) * outer,
                                )
                                .stroke({
                                    width: 2,
                                    color: ray % 2 === 0 ? palette.amber : palette.ink,
                                    alpha: alpha * 0.75,
                                });
                        }
                    }
                };

                const createCollectView = (cue: CollectCue): CueView => {
                    const container = new PIXI.Container();
                    const center = centerPoint();
                    const count = cue.plays.length;
                    const layout = cardSize(Math.max(1, count));
                    const specials = v5SpecialsForPlays(cue.plays, cue.activeCreature ?? null);
                    const primaryEffect = specials[0] ?? null;
                    const seenSeats = new Map<number, number>();
                    const cards = cue.plays.map((play: ScenePlay, index: number) => {
                        const card = createCard(play.cardId, layout);
                        card.setShowFace(true);
                        const occurrence = seenSeats.get(play.seat) ?? 0;
                        seenSeats.set(play.seat, occurrence + 1);
                        const spreadX = (index - (count - 1) / 2) * layout.width * 0.6;
                        const spreadY = (index % 2 === 0 ? -1 : 1) * 4;
                        const measured = trickCardPoint(play.seat, occurrence);
                        const startX = measured?.x ?? center.x + spreadX;
                        const startY = measured?.y ?? center.y + spreadY;
                        card.container.position.set(startX, startY);
                        container.addChild(card.container);
                        return { card, index, seat: play.seat, startX, startY };
                    });
                    const targetSeat = cue.winnerSeat;
                    const dest = targetSeat !== null ? seatPoint(targetSeat) : center;
                    const overlay = new PIXI.Graphics();
                    container.addChild(overlay);
                    return {
                        container,
                        update(elapsed, local, progress) {
                            container.visible = elapsed >= cue.delayMs;
                            overlay.clear();
                            const freeze = pirateCaptureFreeze(local, { reducedMotion });
                            let haloDrawn = false;

                            for (const entry of cards) {
                                const frame = v5CollectFrame({
                                    index: entry.index,
                                    count: Math.max(1, count),
                                    start: { x: entry.startX, y: entry.startY },
                                    end: dest,
                                    winnerSeat: cue.winnerSeat,
                                    seat: entry.seat,
                                    elapsedMs: local,
                                    highlightMs: cue.highlightMs,
                                    durationMs: cue.durationMs,
                                    destination: cue.destination,
                                    effect: primaryEffect,
                                    reducedMotion,
                                });
                                const scale = frame.scale * frame.winnerScale;
                                entry.card.container.x = frame.x;
                                entry.card.container.y = frame.y + frame.winnerElevation;
                                entry.card.container.rotation = frame.rotation;
                                entry.card.container.scale.set(scale, scale);
                                entry.card.container.alpha = frame.alpha;
                                entry.card.setShadow(0.22, 4);
                                if (frame.haloOpacity > 0 && !haloDrawn) {
                                    haloDrawn = true;
                                    overlay
                                        .circle(dest.x, dest.y, Math.max(1, frame.haloRadius))
                                        .stroke({
                                            width: 2.5,
                                            color: palette.amber,
                                            alpha: frame.haloOpacity,
                                        });
                                    overlay
                                        .circle(dest.x, dest.y, Math.max(1, frame.haloRadius * 0.62))
                                        .stroke({
                                            width: 1.5,
                                            color: palette.foam,
                                            alpha: frame.haloOpacity * 0.55,
                                        });
                                }
                            }

                            if (targetSeat !== null) {
                                const victory = seatVictoryFrame(
                                    targetSeat,
                                    targetSeat,
                                    local / FX_SEAT_VICTORY_MS,
                                    { reducedMotion },
                                );
                                if (victory.active) {
                                    const seat = seatPoint(targetSeat);
                                    const y = seat.y + victory.lift - victory.bounce * 0.5;
                                    overlay
                                        .circle(seat.x, y, 24 + 12 * victory.glow)
                                        .stroke({
                                            width: 2.5,
                                            color: palette.amber,
                                            alpha: 0.85 * victory.glow,
                                        });
                                    overlay
                                        .circle(seat.x, y, 32 + 9 * victory.glow)
                                        .stroke({
                                            width: 1.5,
                                            color: palette.foam,
                                            alpha: 0.45 * victory.glow,
                                        });
                                }
                            }

                            if (freeze.active && freeze.flashOpacity > 0) {
                                overlay
                                    .rect(0, 0, stageWidth, stageHeight)
                                    .fill({ color: palette.foam, alpha: freeze.flashOpacity * 0.32 });
                            }

                            for (const special of specials) {
                                if (
                                    special === "kraken" ||
                                    special === "whale" ||
                                    special === "skull"
                                ) {
                                    continue;
                                }
                                const frame = v5EffectFrame(special, local, {
                                    durationMs: V5_EFFECT_DURATION_MS[special],
                                    reducedMotion,
                                });
                                if (!frame.active) continue;
                                drawV5SpecialOverlay(
                                    overlay,
                                    special,
                                    center,
                                    frame,
                                    local,
                                );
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
                            const frame = v5EffectFrame(cue.kind, local, {
                                durationMs: cue.durationMs,
                                reducedMotion,
                            });
                            container.visible = elapsed >= cue.delayMs && (frame.active || local <= 0);
                            const p = clamp01(progress);
                            const fade = Math.min(1, p * 6) * Math.min(1, (1 - p) * 6);
                            container.alpha = reducedMotion ? Math.max(0, fade) : Math.max(0, fade);
                            container.scale.set(frame.scale, frame.scale);
                            graphics.clear();
                            if (reducedMotion) {
                                graphics
                                    .circle(0, 0, 26 + 22 * easeOutCubic(p))
                                    .stroke({
                                        width: 2.5,
                                        color: palette.amber,
                                        alpha: 0.6 * Math.max(0, 1 - p),
                                    });
                                return;
                            }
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
                        return { wrapper, baseY, label, total: entry.total, lastText: "" };
                    });
                    return {
                        container,
                        update(elapsed, local) {
                            container.visible = elapsed >= cue.delayMs;
                            for (const entry of entries) {
                                const frame = v5ScoreFrame(local, entry.total, {
                                    durationMs: cue.durationMs,
                                    reducedMotion,
                                });
                                const text = `${frame.displayedValue > 0 ? "+" : ""}${frame.displayedValue}`;
                                if (entry.lastText !== text) {
                                    entry.lastText = text;
                                    entry.label.text = text;
                                }
                                entry.wrapper.scale.set(frame.pop, frame.pop);
                                entry.wrapper.alpha = frame.alpha;
                                entry.wrapper.y = entry.baseY - 10 * frame.progress;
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
                let lastTurnSeat: number | null | undefined = undefined;
                let turnChangedAtMs = 0;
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
                    if (turnSeat !== lastTurnSeat) {
                        lastTurnSeat = turnSeat;
                        turnChangedAtMs = fxElapsedMs;
                    }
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
                        const transition = v5TurnFrame(fxElapsedMs - turnChangedAtMs, {
                            seat: turnSeat,
                            selfSeat: selfSeatRef.current,
                            durationMs: V5_TURN_TRANSITION_MS,
                            reducedMotion,
                        });
                        if (transition.active) {
                            turnHalo
                                .circle(
                                    haloPoint.x,
                                    haloPoint.y,
                                    pulse * transition.pulseScale + transition.ringRadius * 0.35,
                                )
                                .stroke({
                                    width: 3,
                                    color: palette.foam,
                                    alpha: transition.ringOpacity * 0.75,
                                });
                            if (transition.focusAlpha > 0 && transition.isSelf) {
                                const hand =
                                    pointForSelector("hand", ".da-sk-hand") ??
                                    pointForSelector("hand-dock", ".da-sk-hand-dock");
                                if (hand) {
                                    turnHalo
                                        .roundRect(
                                            hand.x - 92,
                                            hand.y - 34,
                                            184,
                                            68,
                                            10,
                                        )
                                        .stroke({
                                            width: 2.5,
                                            color: palette.amber,
                                            alpha: transition.focusAlpha,
                                        });
                                }
                            }
                        }
                    }
                };

                const tick = (ticker: PixiTicker) => {
                    const delta = clampFxDelta(ticker.deltaMS);
                    fxElapsedMs = advanceFxElapsed(fxElapsedMs, delta);
                    timeSec = fxElapsedMs / 1000;
                    const state = advanceTimeline(timelineRef.current, delta);
                    timelineRef.current = state;
                    const shake = v5ShakeAt(state.cues, state.elapsedMs, { reducedMotion });
                    world.position.set(shake.x, shake.y);
                    if (ambient.enabled && ambientLayer) {
                        ambientLayer.alpha = reducedMotion
                            ? 1
                            : 0.94 + 0.06 * Math.sin(timeSec * 1.7);
                    }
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
    }, [ambient.enabled, ambient.count, reducedMotion, quality]);

    return (
        <div ref={hostRef} className="da-sk-scene" aria-hidden="true" data-scene="skull-king">
            <canvas ref={canvasRef} />
        </div>
    );
}
