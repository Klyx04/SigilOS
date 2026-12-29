/**
 * useBombSounds — Web Audio API synthesis for Sigil Bomb
 * No external files needed, everything is synthesized on the fly.
 */
"use client";
import { useCallback, useEffect, useRef } from "react";

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
    if (typeof window === "undefined") return null;
    const w = window as typeof window & { webkitAudioContext?: AudioContextCtor };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export function useBombSounds(masterVolume: number = 0.5, tickVolume: number = 0.5) {
    const ctxRef = useRef<AudioContext | null>(null);

    const getCtx = useCallback((): AudioContext | null => {
        try {
            if (!ctxRef.current) {
                const Ctor = getAudioContextCtor();
                if (!Ctor) return null;
                ctxRef.current = new Ctor();
            }
            const ctx = ctxRef.current;
            // Resume if suspended (browser policy)
            if (ctx.state === "suspended") {
                void ctx.resume().catch(() => {});
            }
            return ctx;
        } catch {
            return null;
        }
    }, []);

    // Ferme le contexte audio au démontage : plus de AudioContext orphelin.
    useEffect(() => {
        return () => {
            const ctx = ctxRef.current;
            ctxRef.current = null;
            if (!ctx) return;
            try {
                if (ctx.state !== "closed") {
                    void Promise.resolve(ctx.suspend()).catch(() => {});
                    void Promise.resolve(ctx.close()).catch(() => {});
                }
            } catch {
                // Contexte déjà fermé par le navigateur.
            }
        };
    }, []);

    /** Normal tick — short, clean click */
    const playTick = useCallback(() => {
        if (masterVolume * tickVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.connect(g);
            g.connect(ctx.destination);
            o.frequency.setValueAtTime(880, ctx.currentTime);
            o.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.06);
            g.gain.setValueAtTime(0.18 * masterVolume * tickVolume, ctx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
            o.start(ctx.currentTime);
            o.stop(ctx.currentTime + 0.07);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume, tickVolume]);

    /** Urgent tick — deeper, harder, lower pitch for last 3 seconds */
    const playUrgentTick = useCallback(() => {
        if (masterVolume * tickVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            // Main tick tone
            const o = ctx.createOscillator();
            const g = ctx.createGain();
            o.type = "square";
            o.connect(g);
            g.connect(ctx.destination);
            o.frequency.setValueAtTime(220, ctx.currentTime);
            o.frequency.exponentialRampToValueAtTime(110, ctx.currentTime + 0.1);
            g.gain.setValueAtTime(0.35 * masterVolume * tickVolume, ctx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.13);
            o.start(ctx.currentTime);
            o.stop(ctx.currentTime + 0.13);

            // Click layer
            const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.02), ctx.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            const gn = ctx.createGain();
            gn.gain.setValueAtTime(0.4 * masterVolume * tickVolume, ctx.currentTime);
            src.connect(gn);
            gn.connect(ctx.destination);
            src.start(ctx.currentTime);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume, tickVolume]);

    /** Explosion — Roublard bomb bam (sec : 0,7 s au lieu de 1,2 s) */
    const playExplosion = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const duration = 0.7;
            const bufLen = Math.floor(ctx.sampleRate * duration);
            const buf = ctx.createBuffer(2, bufLen, ctx.sampleRate);

            for (let ch = 0; ch < 2; ch++) {
                const data = buf.getChannelData(ch);
                for (let i = 0; i < bufLen; i++) {
                    // White noise decaying exponentially
                    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufLen, 2.5);
                }
            }

            const src = ctx.createBufferSource();
            src.buffer = buf;

            // Low-pass filter for "boom" character
            const lp = ctx.createBiquadFilter();
            lp.type = "lowpass";
            lp.frequency.setValueAtTime(900, ctx.currentTime);
            lp.frequency.exponentialRampToValueAtTime(70, ctx.currentTime + duration);

            // Gain envelope
            const g = ctx.createGain();
            g.gain.setValueAtTime(1.4 * masterVolume, ctx.currentTime);
            g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

            src.connect(lp);
            lp.connect(g);
            g.connect(ctx.destination);
            src.start(ctx.currentTime);
            src.stop(ctx.currentTime + duration);

            // Sub bass thump
            const sub = ctx.createOscillator();
            const subG = ctx.createGain();
            sub.type = "sine";
            sub.frequency.setValueAtTime(80, ctx.currentTime);
            sub.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.24);
            subG.gain.setValueAtTime(1.1 * masterVolume, ctx.currentTime);
            subG.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
            sub.connect(subG);
            subG.connect(ctx.destination);
            sub.start(ctx.currentTime);
            sub.stop(ctx.currentTime + 0.24);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /** Word success — bright chime, plus court */
    const playSuccess = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            [523, 659, 784].forEach((freq, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = "sine";
                o.frequency.value = freq;
                g.gain.setValueAtTime(0.12 * masterVolume, ctx.currentTime + i * 0.055);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.055 + 0.14);
                o.connect(g);
                g.connect(ctx.destination);
                o.start(ctx.currentTime + i * 0.055);
                o.stop(ctx.currentTime + i * 0.055 + 0.15);
            });
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /**
     * Double Kill — Two ascending notes, punchy
     * Triggered on 2 consecutive words found
     */
    const playDoubleKill = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            [660, 880].forEach((freq, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = "triangle";
                o.frequency.value = freq;
                g.gain.setValueAtTime(0.22 * masterVolume, ctx.currentTime + i * 0.075);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.075 + 0.18);
                o.connect(g);
                g.connect(ctx.destination);
                o.start(ctx.currentTime + i * 0.075);
                o.stop(ctx.currentTime + i * 0.075 + 0.19);
            });
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /**
     * Triple Kill — Three notes going up, dramatic
     * Triggered on 3 consecutive words found
     */
    const playTripleKill = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            [523, 659, 1047].forEach((freq, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = "sawtooth";
                o.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.085);
                o.frequency.exponentialRampToValueAtTime(freq * 1.05, ctx.currentTime + i * 0.085 + 0.14);
                g.gain.setValueAtTime(0.18 * masterVolume, ctx.currentTime + i * 0.085);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.085 + 0.22);
                o.connect(g);
                g.connect(ctx.destination);
                o.start(ctx.currentTime + i * 0.085);
                o.stop(ctx.currentTime + i * 0.085 + 0.23);
            });
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /**
     * Rampage — Big ascending sweep + bass hit
     * Triggered on 5 consecutive words found
     */
    const playRampage = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            // Sweeping ascending arp
            [440, 554, 659, 880, 1100].forEach((freq, i) => {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = "square";
                o.frequency.setValueAtTime(freq * 0.8, ctx.currentTime + i * 0.06);
                o.frequency.exponentialRampToValueAtTime(freq, ctx.currentTime + i * 0.06 + 0.1);
                g.gain.setValueAtTime(0.15 * masterVolume, ctx.currentTime + i * 0.06);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.06 + 0.18);
                o.connect(g);
                g.connect(ctx.destination);
                o.start(ctx.currentTime + i * 0.06);
                o.stop(ctx.currentTime + i * 0.06 + 0.19);
            });
            // Deep bass punch after arp
            const sub = ctx.createOscillator();
            const subG = ctx.createGain();
            sub.type = "sine";
            sub.frequency.setValueAtTime(100, ctx.currentTime + 0.36);
            sub.frequency.exponentialRampToValueAtTime(42, ctx.currentTime + 0.62);
            subG.gain.setValueAtTime(0.8 * masterVolume, ctx.currentTime + 0.36);
            subG.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.62);
            sub.connect(subG);
            subG.connect(ctx.destination);
            sub.start(ctx.currentTime + 0.36);
            sub.stop(ctx.currentTime + 0.63);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /**
     * Godlike — Epic fanfare, rare sound for huge streaks (10+)
     */
    const playGodlike = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            // Two-octave power chord + rising sweep
            [[261, 329, 392, 523], [523, 659, 784, 1047]].forEach((chord, chordIdx) => {
                chord.forEach((freq, noteIdx) => {
                    const o = ctx.createOscillator();
                    const g = ctx.createGain();
                    o.type = "sine";
                    o.frequency.setValueAtTime(freq, ctx.currentTime + chordIdx * 0.26 + noteIdx * 0.015);
                    g.gain.setValueAtTime(0.1 * masterVolume, ctx.currentTime + chordIdx * 0.26);
                    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + chordIdx * 0.26 + 0.42);
                    o.connect(g);
                    g.connect(ctx.destination);
                    o.start(ctx.currentTime + chordIdx * 0.26 + noteIdx * 0.015);
                    o.stop(ctx.currentTime + chordIdx * 0.26 + 0.5);
                });
            });
            // Sub boom
            const sub = ctx.createOscillator();
            const subG = ctx.createGain();
            sub.type = "sine";
            sub.frequency.setValueAtTime(60, ctx.currentTime + 0.46);
            sub.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.84);
            subG.gain.setValueAtTime(0.9 * masterVolume, ctx.currentTime + 0.46);
            subG.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.84);
            sub.connect(subG);
            subG.connect(ctx.destination);
            sub.start(ctx.currentTime + 0.46);
            sub.stop(ctx.currentTime + 0.85);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    /**
     * Sudden Death — Dramatic alarm / siren
     */
    const playSuddenDeath = useCallback(() => {
        if (masterVolume <= 0) return;
        try {
            const ctx = getCtx();
            if (!ctx) return;
            const duration = 1.4;

            // Siren sweep
            for (let i = 0; i < 2; i++) {
                const o = ctx.createOscillator();
                const g = ctx.createGain();
                o.type = i === 0 ? "sawtooth" : "square";
                o.frequency.setValueAtTime(440, ctx.currentTime);
                o.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.28);
                o.frequency.linearRampToValueAtTime(440, ctx.currentTime + 0.56);
                o.frequency.linearRampToValueAtTime(880, ctx.currentTime + 0.84);
                o.frequency.linearRampToValueAtTime(440, ctx.currentTime + 1.12);

                g.gain.setValueAtTime(0.08 * masterVolume, ctx.currentTime);
                g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

                o.connect(g);
                g.connect(ctx.destination);
                o.start(ctx.currentTime);
                o.stop(ctx.currentTime + duration);
            }

            // Sub impact
            const sub = ctx.createOscillator();
            const subG = ctx.createGain();
            sub.frequency.setValueAtTime(60, ctx.currentTime);
            sub.frequency.exponentialRampToValueAtTime(32, ctx.currentTime + 0.36);
            subG.gain.setValueAtTime(0.7 * masterVolume, ctx.currentTime);
            subG.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.36);
            sub.connect(subG);
            subG.connect(ctx.destination);
            sub.start(ctx.currentTime);
            sub.stop(ctx.currentTime + 0.36);
        } catch {
            // Audio indisponible : le jeu reste jouable.
        }
    }, [getCtx, masterVolume]);

    return { playTick, playUrgentTick, playExplosion, playSuccess, playDoubleKill, playTripleKill, playRampage, playGodlike, playSuddenDeath };
}
