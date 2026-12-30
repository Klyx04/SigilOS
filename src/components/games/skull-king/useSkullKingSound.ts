"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    SKULL_KING_SOUNDS,
    readSkullKingSoundMuted,
    writeSkullKingSoundMuted,
    type SkullKingSoundId,
} from "@/lib/games/skull-king/sound";

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
    if (typeof window === "undefined") return null;
    const w = window as typeof window & { webkitAudioContext?: AudioContextCtor };
    return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Sons courts synthétisés du Roi des Crânes (Web Audio, aucun fichier) avec
 * coupure persistée. N'échoue jamais bruyamment : si l'audio est indisponible
 * ou bloqué par le navigateur, le jeu reste entièrement jouable.
 */
export function useSkullKingSound() {
    const [muted, setMuted] = useState(false);
    const mutedRef = useRef(false);
    const ctxRef = useRef<AudioContext | null>(null);

    useEffect(() => {
        const stored = readSkullKingSoundMuted();
        mutedRef.current = stored;
        setMuted(stored);
    }, []);

    const getCtx = useCallback((): AudioContext | null => {
        try {
            if (!ctxRef.current) {
                const Ctor = getAudioContextCtor();
                if (!Ctor) return null;
                ctxRef.current = new Ctor();
            }
            const ctx = ctxRef.current;
            if (ctx.state === "suspended") {
                void ctx.resume().catch(() => undefined);
            }
            return ctx;
        } catch {
            return null;
        }
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const unlock = () => {
            const ctx = getCtx();
            if (ctx && ctx.state === "suspended") {
                void ctx.resume().catch(() => undefined);
            }
        };
        window.addEventListener("pointerdown", unlock, { passive: true });
        window.addEventListener("keydown", unlock);
        return () => {
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
        };
    }, [getCtx]);

    useEffect(() => {
        return () => {
            const ctx = ctxRef.current;
            ctxRef.current = null;
            if (!ctx) return;
            try {
                if (ctx.state !== "closed") {
                    void Promise.resolve(ctx.close()).catch(() => undefined);
                }
            } catch {
                // Contexte déjà fermé par le navigateur.
            }
        };
    }, []);

    const play = useCallback(
        (id: SkullKingSoundId) => {
            if (mutedRef.current) return;
            if (typeof document !== "undefined" && document.hidden) return;
            try {
                const ctx = getCtx();
                if (!ctx) return;
                const now = ctx.currentTime;
                for (const tone of SKULL_KING_SOUNDS[id]) {
                    const start = now + tone.delayMs / 1000;
                    const end = start + tone.durationMs / 1000;
                    const oscillator = ctx.createOscillator();
                    const gain = ctx.createGain();
                    oscillator.type = tone.type;
                    oscillator.frequency.setValueAtTime(tone.freq, start);
                    if (tone.endFreq !== undefined) {
                        oscillator.frequency.exponentialRampToValueAtTime(
                            Math.max(1, tone.endFreq),
                            end,
                        );
                    }
                    gain.gain.setValueAtTime(Math.max(0.0001, tone.gain), start);
                    gain.gain.exponentialRampToValueAtTime(0.0001, end);
                    oscillator.connect(gain);
                    gain.connect(ctx.destination);
                    oscillator.start(start);
                    oscillator.stop(end + 0.01);
                }
            } catch {
                // Audio indisponible : le jeu reste jouable.
            }
        },
        [getCtx],
    );

    const toggleMuted = useCallback(() => {
        const next = !mutedRef.current;
        mutedRef.current = next;
        writeSkullKingSoundMuted(next);
        setMuted(next);
    }, []);

    return { muted, toggleMuted, play };
}
