import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    FX_BET_FLIP_MS,
    FX_CARD_ARC_MS,
    FX_COLLECT_HALO_MS,
    FX_MAX_DELTA_MS,
    FX_PIRATE_CAPTURE_FREEZE_MAX_MS,
    FX_PIRATE_CAPTURE_FREEZE_MIN_MS,
    FX_PIRATE_CAPTURE_FREEZE_MS,
    FX_SEAT_VICTORY_MS,
    FX_SHAKE_DURATION_MS,
    FX_SHAKE_MAX_DURATION_MS,
    FX_SHAKE_MAX_PX,
    FX_SHAKE_MIN_DURATION_MS,
    advanceFxElapsed,
    arcCardPath,
    betFlipFrame,
    clampFxDelta,
    collectHaloFrame,
    normalizeFxProgress,
    pirateCaptureFreeze,
    screenShakeFrame,
    seatVictoryFrame,
    type FxShakeKind,
} from "@/components/games/skull-king/scene/v4-fx";

const SHAKE_KINDS: readonly FxShakeKind[] = ["kraken", "turtle", "whale", "capture", "cannon"];

function allFinite(value: unknown): boolean {
    if (typeof value === "number") return Number.isFinite(value);
    if (value && typeof value === "object") {
        return Object.values(value as Record<string, unknown>).every(allFinite);
    }
    return true;
}

describe("Chouque v4 — helpers FX purs (bornes, déterminisme, reducedMotion)", () => {
    it("expose des constantes bornées et un module sans dépendance PixiJS", () => {
        expect(FX_MAX_DELTA_MS).toBe(50);
        expect(FX_SHAKE_MAX_PX).toBe(6);
        expect(FX_PIRATE_CAPTURE_FREEZE_MS).toBe(300);
        expect(FX_PIRATE_CAPTURE_FREEZE_MS).toBeGreaterThanOrEqual(FX_PIRATE_CAPTURE_FREEZE_MIN_MS);
        expect(FX_PIRATE_CAPTURE_FREEZE_MS).toBeLessThanOrEqual(FX_PIRATE_CAPTURE_FREEZE_MAX_MS);
        expect(FX_CARD_ARC_MS).toBeGreaterThan(0);
        expect(FX_BET_FLIP_MS).toBeGreaterThan(0);
        expect(FX_COLLECT_HALO_MS).toBeGreaterThan(0);
        expect(FX_SEAT_VICTORY_MS).toBeGreaterThan(0);
        for (const kind of SHAKE_KINDS) {
            const duration = FX_SHAKE_DURATION_MS[kind];
            expect(duration, kind).toBeGreaterThanOrEqual(FX_SHAKE_MIN_DURATION_MS);
            expect(duration, kind).toBeLessThanOrEqual(FX_SHAKE_MAX_DURATION_MS);
            expect(duration, kind).toBeGreaterThanOrEqual(250);
            expect(duration, kind).toBeLessThanOrEqual(350);
        }
        const source = readFileSync(
            resolve(process.cwd(), "src/components/games/skull-king/scene/v4-fx.ts"),
            "utf8",
        );
        expect(source).not.toMatch(/from\s+["']pixi\.js["']/);
        expect(source).not.toMatch(/\bMath\.random\b/);
        expect(source).not.toMatch(/\bDate\.now\b/);
        expect(source).not.toMatch(/\bconsole\./);
    });

    it("borne le deltaTime à 50 ms et absorbe les entrées invalides", () => {
        expect(clampFxDelta(16)).toBe(16);
        expect(clampFxDelta(50)).toBe(50);
        expect(clampFxDelta(1000)).toBe(50);
        expect(clampFxDelta(Number.POSITIVE_INFINITY)).toBe(0);
        expect(clampFxDelta(Number.NaN)).toBe(0);
        expect(clampFxDelta(-30)).toBe(0);
        expect(clampFxDelta(0)).toBe(0);
        expect(clampFxDelta(60, 20)).toBe(20);
        expect(clampFxDelta(60, 500)).toBe(50);
        expect(clampFxDelta(60, -5)).toBe(0);

        expect(advanceFxElapsed(100, 16)).toBe(116);
        expect(advanceFxElapsed(100, 1000)).toBe(150);
        expect(advanceFxElapsed(Number.NaN, 16)).toBe(16);
        expect(advanceFxElapsed(50, Number.NaN)).toBe(50);
        expect(normalizeFxProgress(Number.NaN)).toBe(0);
        expect(normalizeFxProgress(-2)).toBe(0);
        expect(normalizeFxProgress(2)).toBe(1);
        expect(normalizeFxProgress(0.5)).toBe(0.5);
    });

    it("trace un arc de carte avec rotation, extrémités exactes et bornes", () => {
        const start = { x: 10, y: 400 };
        const end = { x: 300, y: 120 };
        const at0 = arcCardPath(start, end, 0, { fromRotation: -0.4, toRotation: 0.2 });
        expect(at0.x).toBeCloseTo(10, 6);
        expect(at0.y).toBeCloseTo(400, 6);
        expect(at0.rotation).toBeCloseTo(-0.4, 6);
        expect(at0.progress).toBe(0);

        const at1 = arcCardPath(start, end, 1, { fromRotation: -0.4, toRotation: 0.2 });
        expect(at1.x).toBeCloseTo(300, 6);
        expect(at1.y).toBeCloseTo(120, 6);
        expect(at1.rotation).toBeCloseTo(0.2, 6);
        expect(at1.progress).toBe(1);

        const mid = arcCardPath(start, end, 0.5, { fromRotation: -0.4, toRotation: 0.2 });
        const linearMidX = (start.x + end.x) / 2;
        const linearMidY = (start.y + end.y) / 2;
        expect(mid.y).toBeLessThan(linearMidY);
        expect(Math.hypot(mid.x - linearMidX, mid.y - linearMidY)).toBeGreaterThan(1);
        expect(mid.rotation).toBeCloseTo(-0.1, 6);
        expect(mid.progress).toBe(0.5);

        const spun = arcCardPath(start, end, 0.5, { spin: 1 });
        expect(spun.rotation).toBeCloseTo(Math.PI, 6);

        // Hors bornes et entrées invalides : clamp sans NaN.
        for (const t of [-5, 5, Number.NaN, Number.POSITIVE_INFINITY]) {
            const point = arcCardPath(start, end, t);
            expect(allFinite(point)).toBe(true);
            expect(point.progress === 0 || point.progress === 1).toBe(true);
        }
        const invalid = arcCardPath(
            { x: Number.NaN, y: Number.POSITIVE_INFINITY },
            { x: 0, y: 0 },
            Number.NaN,
            { lift: Number.NaN, fromRotation: Number.NaN, toRotation: Number.NaN, spin: Number.NaN },
        );
        expect(allFinite(invalid)).toBe(true);

        // Déterminisme strict.
        expect(arcCardPath(start, end, 0.37, { spin: 2 })).toEqual(
            arcCardPath(start, end, 0.37, { spin: 2 }),
        );
    });

    it("anime le flip de mise de façon bornée et le coupe en animations réduites", () => {
        const start = betFlipFrame(0);
        expect(start.scaleX).toBeCloseTo(1, 6);
        expect(start.lift).toBe(0);
        expect(start.rotation).toBe(0);
        expect(start.flipping).toBe(false);

        const mid = betFlipFrame(0.5);
        expect(mid.scaleX).toBeLessThan(0.01);
        expect(mid.lift).toBeGreaterThan(0);
        expect(mid.lift).toBeLessThanOrEqual(10);
        expect(mid.flipping).toBe(true);

        const end = betFlipFrame(1);
        expect(end.scaleX).toBeCloseTo(1, 6);
        expect(end.lift).toBeCloseTo(0, 6);
        expect(end.flipping).toBe(false);

        for (let step = 0; step <= 20; step += 1) {
            const frame = betFlipFrame(step / 20);
            expect(allFinite(frame)).toBe(true);
            expect(frame.scaleX).toBeGreaterThanOrEqual(0);
            expect(frame.scaleX).toBeLessThanOrEqual(1);
            expect(frame.lift).toBeGreaterThanOrEqual(0);
            expect(frame.lift).toBeLessThanOrEqual(10);
        }

        const reduced = betFlipFrame(0.5, { reducedMotion: true });
        expect(reduced.scaleX).toBe(1);
        expect(reduced.lift).toBe(0);
        expect(reduced.rotation).toBe(0);
        expect(reduced.flipping).toBe(false);
        expect(allFinite(betFlipFrame(Number.NaN))).toBe(true);
        expect(betFlipFrame(0.5)).toEqual(betFlipFrame(0.5));
    });

    it("anime le halo de ramassage de pli (rayon croissant, opacité en cloche)", () => {
        const start = collectHaloFrame(0, { baseRadius: 12, maxRadius: 48 });
        expect(start.radius).toBe(12);
        expect(start.opacity).toBe(0);

        const mid = collectHaloFrame(0.5, { baseRadius: 12, maxRadius: 48 });
        expect(mid.radius).toBeGreaterThan(12);
        expect(mid.radius).toBeLessThan(48);
        expect(mid.opacity).toBeCloseTo(1, 5);

        const end = collectHaloFrame(1, { baseRadius: 12, maxRadius: 48 });
        expect(end.radius).toBe(48);
        expect(end.opacity).toBe(0);

        let previousRadius = -1;
        for (let step = 0; step <= 15; step += 1) {
            const frame = collectHaloFrame(step / 15, { baseRadius: 12, maxRadius: 48 });
            expect(allFinite(frame)).toBe(true);
            expect(frame.opacity).toBeGreaterThanOrEqual(0);
            expect(frame.opacity).toBeLessThanOrEqual(1);
            expect(frame.radius).toBeGreaterThanOrEqual(previousRadius);
            previousRadius = frame.radius;
        }

        const reduced = collectHaloFrame(0.5, { reducedMotion: true, baseRadius: 12 });
        expect(reduced.opacity).toBe(0);
        expect(reduced.radius).toBe(12);

        const invalid = collectHaloFrame(Number.NaN, {
            baseRadius: Number.NaN,
            maxRadius: Number.POSITIVE_INFINITY,
        });
        expect(allFinite(invalid)).toBe(true);
        expect(collectHaloFrame(0.4)).toEqual(collectHaloFrame(0.4));
    });

    it("borne la secousse d'écran à 6 px et 250–350 ms pour toutes les créatures", () => {
        for (const kind of SHAKE_KINDS) {
            const duration = FX_SHAKE_DURATION_MS[kind];
            expect(screenShakeFrame(kind, 0).active).toBe(true);
            expect(screenShakeFrame(kind, duration).active).toBe(false);
            expect(screenShakeFrame(kind, duration).x).toBe(0);
            expect(screenShakeFrame(kind, -10).active).toBe(false);
            expect(screenShakeFrame(kind, Number.NaN).active).toBe(false);
            expect(screenShakeFrame(kind, duration / 2, { reducedMotion: true })).toEqual({
                x: 0,
                y: 0,
                amplitude: 0,
                active: false,
            });
            let maxAmplitude = 0;
            for (let step = 0; step < 60; step += 1) {
                const elapsed = (duration * step) / 60;
                const frame = screenShakeFrame(kind, elapsed);
                expect(allFinite(frame)).toBe(true);
                expect(frame.active).toBe(true);
                expect(Math.abs(frame.x)).toBeLessThanOrEqual(FX_SHAKE_MAX_PX + 1e-9);
                expect(Math.abs(frame.y)).toBeLessThanOrEqual(FX_SHAKE_MAX_PX + 1e-9);
                expect(frame.amplitude).toBeGreaterThanOrEqual(0);
                expect(frame.amplitude).toBeLessThanOrEqual(FX_SHAKE_MAX_PX);
                expect(Math.hypot(frame.x, frame.y)).toBeLessThanOrEqual(
                    FX_SHAKE_MAX_PX + 1e-9,
                );
                maxAmplitude = Math.max(maxAmplitude, Math.hypot(frame.x, frame.y));
                // Déterminisme.
                expect(screenShakeFrame(kind, elapsed)).toEqual(frame);
            }
            expect(maxAmplitude).toBeGreaterThan(0);
            // Intensité surdimensionnée : reste bornée à 6 px.
            const intense = screenShakeFrame(kind, duration * 0.15, { intensity: 99 });
            expect(Math.hypot(intense.x, intense.y)).toBeLessThanOrEqual(
                FX_SHAKE_MAX_PX + 1e-9,
            );
        }
    });

    it("gère le freeze-frame de capture Pirate→Sirène (~300 ms) et le reducedMotion", () => {
        const start = pirateCaptureFreeze(0);
        expect(start.active).toBe(true);
        expect(start.progress).toBe(0);
        expect(start.remainingMs).toBe(300);
        expect(start.flashOpacity).toBeGreaterThan(0);
        expect(start.flashOpacity).toBeLessThanOrEqual(1);

        const mid = pirateCaptureFreeze(150);
        expect(mid.active).toBe(true);
        expect(mid.progress).toBeCloseTo(0.5, 6);
        expect(mid.remainingMs).toBeCloseTo(150, 6);
        expect(mid.flashOpacity).toBeLessThan(start.flashOpacity);

        const end = pirateCaptureFreeze(300);
        expect(end.active).toBe(false);
        expect(end.remainingMs).toBe(0);
        expect(end.flashOpacity).toBe(0);
        expect(pirateCaptureFreeze(1000).active).toBe(false);
        expect(pirateCaptureFreeze(-1).active).toBe(false);
        expect(pirateCaptureFreeze(Number.NaN).active).toBe(false);

        for (let ms = 0; ms <= 300; ms += 10) {
            const frame = pirateCaptureFreeze(ms);
            expect(allFinite(frame)).toBe(true);
            expect(frame.flashOpacity).toBeGreaterThanOrEqual(0);
            expect(frame.flashOpacity).toBeLessThanOrEqual(1);
            expect(frame.progress).toBeGreaterThanOrEqual(0);
            expect(frame.progress).toBeLessThanOrEqual(1);
        }

        const short = pirateCaptureFreeze(0, { durationMs: 10 });
        expect(short.remainingMs).toBe(FX_PIRATE_CAPTURE_FREEZE_MIN_MS);
        const long = pirateCaptureFreeze(0, { durationMs: 9999 });
        expect(long.remainingMs).toBe(FX_PIRATE_CAPTURE_FREEZE_MAX_MS);

        const reduced = pirateCaptureFreeze(0, { reducedMotion: true });
        expect(reduced.active).toBe(false);
        expect(reduced.flashOpacity).toBe(0);
        expect(pirateCaptureFreeze(120)).toEqual(pirateCaptureFreeze(120));
    });

    it("anime la réaction de siège victorieux sans toucher les autres sièges", () => {
        const winner = seatVictoryFrame(2, 2, 0.25);
        expect(winner.isWinner).toBe(true);
        expect(winner.active).toBe(true);
        expect(winner.bounce).toBeGreaterThan(0);
        expect(winner.bounce).toBeLessThanOrEqual(8);
        expect(winner.lift).toBeLessThanOrEqual(0);
        expect(winner.lift).toBeGreaterThanOrEqual(-6);
        expect(winner.glow).toBeGreaterThanOrEqual(0);
        expect(winner.glow).toBeLessThanOrEqual(1);

        for (let step = 0; step <= 20; step += 1) {
            const frame = seatVictoryFrame(2, 2, step / 20);
            expect(allFinite(frame)).toBe(true);
            expect(frame.bounce).toBeGreaterThanOrEqual(0);
            expect(frame.bounce).toBeLessThanOrEqual(8);
            expect(frame.lift).toBeLessThanOrEqual(0);
            expect(frame.lift).toBeGreaterThanOrEqual(-6);
            expect(frame.glow).toBeGreaterThanOrEqual(0);
            expect(frame.glow).toBeLessThanOrEqual(1);
        }

        const other = seatVictoryFrame(1, 2, 0.25);
        expect(other.isWinner).toBe(false);
        expect(other.active).toBe(false);
        expect(other.bounce).toBe(0);
        expect(other.lift).toBe(0);
        expect(other.glow).toBe(0);

        expect(seatVictoryFrame(2, 2, 1).active).toBe(false);
        expect(seatVictoryFrame(2, 2, 0.25, { reducedMotion: true }).active).toBe(false);
        expect(seatVictoryFrame(2, null, 0.25).isWinner).toBe(false);
        expect(seatVictoryFrame(Number.NaN, 2, 0.25).isWinner).toBe(false);
        expect(allFinite(seatVictoryFrame(2, 2, Number.NaN))).toBe(true);
        expect(seatVictoryFrame(2, 2, 0.3)).toEqual(seatVictoryFrame(2, 2, 0.3));
    });
});
