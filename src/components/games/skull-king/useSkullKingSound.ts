"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
    SKULL_KING_SOUNDS,
    createSkullKingAudioContext,
    playSkullKingSound,
    readSkullKingSoundMuted,
    resumeSkullKingAudioContext,
    writeSkullKingSoundMuted,
    type SkullKingSoundId,
} from "@/lib/games/skull-king/sound";

export interface SkullKingSoundPlayOptions {
    /** Retarde le départ du son (ms) pour enchaîner deux effets sans les superposer. */
    delayMs?: number;
}

/**
 * Sons courts synthétisés du Roi des Crânes (Web Audio, aucun fichier) avec
 * coupure persistée. N'échoue jamais bruyamment : si l'audio est indisponible
 * ou bloqué par le navigateur, le jeu reste entièrement jouable.
 */
export function useSkullKingSound() {
    const [muted, setMuted] = useState(false);
    const mutedRef = useRef(false);
    const unlockedRef = useRef(false);
    const ctxRef = useRef<AudioContext | null>(null);

    useEffect(() => {
        const stored = readSkullKingSoundMuted();
        mutedRef.current = stored;
        setMuted(stored);
    }, []);

    const getCtx = useCallback((): AudioContext | null => {
        try {
            if (!ctxRef.current) {
                ctxRef.current = createSkullKingAudioContext();
            }
            const ctx = ctxRef.current;
            if (!ctx) return null;
            resumeSkullKingAudioContext(ctx);
            return ctx;
        } catch {
            return null;
        }
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const unlock = () => {
            unlockedRef.current = true;
            const ctx = getCtx();
            if (ctx && ctx.state === "suspended") {
                resumeSkullKingAudioContext(ctx);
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
        (id: SkullKingSoundId, options: SkullKingSoundPlayOptions = {}) => {
            if (mutedRef.current) return;
            if (!unlockedRef.current) return;
            if (typeof document !== "undefined" && document.hidden) return;
            if (!SKULL_KING_SOUNDS[id]) return;
            try {
                const ctx = getCtx();
                if (!ctx) return;
                playSkullKingSound(ctx, id, { delayMs: options.delayMs });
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
