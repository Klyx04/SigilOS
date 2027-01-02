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
import {
    getSkullKingAudioDirector,
    releaseSkullKingAudioDirector,
    type SkullKingAmbienceMode,
    type SkullKingAudioDirector,
    type SkullKingAudioQuality,
} from "@/lib/games/skull-king/audio-director";
import type { SkullKingAudioEventId } from "@/lib/games/skull-king/sound-profiles";
import type { SkullKingAudioCue } from "@/lib/games/skull-king/audio-cues";

export interface SkullKingSoundPlayOptions {
    /** Retarde le départ du son (ms) pour enchaîner deux effets sans les superposer. */
    delayMs?: number;
    volume?: number;
    /** Secondes restantes du chrono (tick plus tendu sous 3 s). */
    seconds?: number;
    /** Points gagnés (accord montant des sons de réussite). */
    points?: number;
}

export interface SkullKingCardAudioOptions {
    seat?: number | null;
    selfSeat?: number | null;
    playerCount?: number | null;
    isBot?: boolean;
    delayMs?: number;
    volume?: number;
}

export interface SkullKingEventAudioOptions extends SkullKingCardAudioOptions {
    seconds?: number;
    points?: number;
    pan?: number;
}

export interface UseSkullKingSoundOptions {
    /** Vrai quand une partie ou un salon est actif (ambiance autorisée). */
    active?: boolean;
    /** Pont du navire en jeu, taverne/quai plus calme au salon. */
    mode?: SkullKingAmbienceMode | "browser" | null;
    /** Animations réduites : pas d'ambiance, pas de tick, sons adoucis. */
    reducedMotion?: boolean;
    /** Qualité basse : polyphonie réduite et couches secondaires coupées. */
    quality?: SkullKingAudioQuality;
}

function resolveAmbienceMode(
    mode: UseSkullKingSoundOptions["mode"],
    active: boolean,
): SkullKingAmbienceMode | null {
    if (mode === "lobby") return "lobby";
    if (mode === "game") return "game";
    if (mode === "browser" || mode === null) return null;
    return active ? "game" : null;
}

/**
 * Sons du Chouque (Web Audio, aucun fichier) : directeur procédural, ambiance
 * « Bateau du Chouque / Île de Moon », spatialisation par siège et coupure
 * persistée. N'échoue jamais bruyamment : si l'audio est indisponible ou
 * bloqué par le navigateur, le jeu reste entièrement jouable.
 */
export function useSkullKingSound(options: UseSkullKingSoundOptions = {}) {
    const { active = false, mode = null, reducedMotion = false, quality = "high" } = options;
    const [muted, setMuted] = useState(false);
    const mutedRef = useRef(false);
    const unlockedRef = useRef(false);
    const ctxRef = useRef<AudioContext | null>(null);
    const directorRef = useRef<SkullKingAudioDirector | null>(null);
    const reducedRef = useRef(reducedMotion);
    const qualityRef = useRef<SkullKingAudioQuality>(quality === "low" ? "low" : "high");
    const hiddenRef = useRef(
        typeof document !== "undefined" ? Boolean(document.hidden) : false,
    );
    const activeRef = useRef(active);
    const modeRef = useRef<SkullKingAmbienceMode | null>(
        resolveAmbienceMode(mode, active),
    );
    const overrideModeRef = useRef<SkullKingAmbienceMode | null | undefined>(undefined);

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

    const ensureDirector = useCallback((): SkullKingAudioDirector | null => {
        try {
            if (directorRef.current) return directorRef.current;
            const ctx = getCtx();
            if (!ctx) return null;
            const director = getSkullKingAudioDirector(ctx, {
                reducedMotion: reducedRef.current,
                muted: mutedRef.current,
                samples: "all",
                quality: qualityRef.current,
            });
            directorRef.current = director;
            return director;
        } catch {
            return null;
        }
    }, [getCtx]);

    const syncAmbience = useCallback(() => {
        const override = overrideModeRef.current;
        const wanted =
            override !== undefined
                ? override
                : activeRef.current
                  ? modeRef.current
                  : null;
        if (
            !unlockedRef.current ||
            mutedRef.current ||
            reducedRef.current ||
            hiddenRef.current ||
            !wanted
        ) {
            const existing = directorRef.current;
            if (existing) {
                try {
                    existing.stopAmbience();
                } catch {
                    // Ambiance déjà arrêtée.
                }
            }
            return;
        }
        const director = ensureDirector();
        if (!director) return;
        try {
            director.setMuted(mutedRef.current);
            director.setReducedMotion(reducedRef.current);
            director.startAmbience(wanted);
        } catch {
            // Ambiance optionnelle : le jeu reste jouable.
        }
    }, [ensureDirector]);

    useEffect(() => {
        const stored = readSkullKingSoundMuted();
        mutedRef.current = stored;
        setMuted(stored);
    }, []);

    useEffect(() => {
        activeRef.current = active;
        modeRef.current = resolveAmbienceMode(mode, active);
        reducedRef.current = reducedMotion;
        qualityRef.current = quality === "low" ? "low" : "high";
        const director = directorRef.current;
        if (director) {
            try {
                director.setReducedMotion(reducedMotion);
                director.setQuality(qualityRef.current);
            } catch {
                // Réglage optionnel.
            }
        }
        if (reducedMotion) {
            try {
                directorRef.current?.stopAmbience();
            } catch {
                // Ambiance déjà arrêtée.
            }
            return;
        }
        syncAmbience();
    }, [active, mode, reducedMotion, quality, syncAmbience]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const unlock = () => {
            unlockedRef.current = true;
            getCtx();
            syncAmbience();
        };
        window.addEventListener("pointerdown", unlock, { passive: true });
        window.addEventListener("keydown", unlock);
        return () => {
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
        };
    }, [getCtx, syncAmbience]);

    useEffect(() => {
        if (typeof document === "undefined") return;
        hiddenRef.current = Boolean(document.hidden);
        const onVisibility = () => {
            hiddenRef.current = Boolean(document.hidden);
            const ctx = ctxRef.current;
            if (document.hidden) {
                try {
                    directorRef.current?.pauseAmbience();
                } catch {
                    // Ambiance déjà en pause.
                }
                if (ctx && ctx.state === "running" && typeof ctx.suspend === "function") {
                    try {
                        void Promise.resolve(ctx.suspend()).catch(() => undefined);
                    } catch {
                        // Suspension refusée : silence déjà assuré par le mute/pause.
                    }
                }
                return;
            }
            if (ctx) resumeSkullKingAudioContext(ctx);
            syncAmbience();
        };
        document.addEventListener("visibilitychange", onVisibility);
        return () => document.removeEventListener("visibilitychange", onVisibility);
    }, [syncAmbience]);

    useEffect(() => {
        return () => {
            const director = directorRef.current;
            const ctx = ctxRef.current;
            directorRef.current = null;
            ctxRef.current = null;
            try {
                if (director) director.dispose();
            } catch {
                // Déjà libéré.
            }
            releaseSkullKingAudioDirector(ctx);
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
        (id: SkullKingSoundId, playOptions: SkullKingSoundPlayOptions = {}) => {
            if (mutedRef.current) return;
            if (!unlockedRef.current) return;
            if (typeof document !== "undefined" && document.hidden) return;
            if (!SKULL_KING_SOUNDS[id]) return;
            if (reducedRef.current && id === "tick") return;
            try {
                const ctx = getCtx();
                if (!ctx) return;
                const director = ensureDirector();
                if (director) {
                    director.playLegacy(id, {
                        delayMs: playOptions.delayMs,
                        volume: playOptions.volume ?? 1,
                        seconds: playOptions.seconds,
                        points: playOptions.points,
                        reducedMotion: reducedRef.current,
                    });
                    return;
                }
                playSkullKingSound(ctx, id, {
                    delayMs: playOptions.delayMs,
                    volume: (playOptions.volume ?? 1) * (reducedRef.current ? 0.55 : 1),
                    seconds: playOptions.seconds,
                    points: playOptions.points,
                    reducedMotion: reducedRef.current,
                });
            } catch {
                // Audio indisponible : le jeu reste jouable.
            }
        },
        [ensureDirector, getCtx],
    );

    const playCard = useCallback(
        (cardId: string, cardOptions: SkullKingCardAudioOptions = {}) => {
            if (mutedRef.current) return false;
            if (!unlockedRef.current) return false;
            if (!cardId) return false;
            if (typeof document !== "undefined" && document.hidden) return false;
            try {
                const director = ensureDirector();
                if (!director) return false;
                return director.playCard(cardId, {
                    seat: cardOptions.seat,
                    selfSeat: cardOptions.selfSeat,
                    playerCount: cardOptions.playerCount,
                    isBot: cardOptions.isBot,
                    delayMs: cardOptions.delayMs,
                    volume: cardOptions.volume,
                });
            } catch {
                return false;
            }
        },
        [ensureDirector],
    );

    const playEvent = useCallback(
        (event: SkullKingAudioEventId, eventOptions: SkullKingEventAudioOptions = {}) => {
            if (mutedRef.current) return false;
            if (!unlockedRef.current) return false;
            if (typeof document !== "undefined" && document.hidden) return false;
            if (reducedRef.current && event === "tick") return false;
            try {
                const director = ensureDirector();
                if (!director) return false;
                return director.playEvent(event, {
                    seat: eventOptions.seat,
                    selfSeat: eventOptions.selfSeat,
                    playerCount: eventOptions.playerCount,
                    isBot: eventOptions.isBot,
                    delayMs: eventOptions.delayMs,
                    volume: eventOptions.volume,
                    seconds: eventOptions.seconds,
                    points: eventOptions.points,
                    pan: eventOptions.pan,
                });
            } catch {
                return false;
            }
        },
        [ensureDirector],
    );

    /** Planifie un cue de la timeline du Chouque au timestamp Web Audio exact. */
    const playCue = useCallback(
        (cue: SkullKingAudioCue) => {
            if (mutedRef.current || !unlockedRef.current) return false;
            if (typeof document !== "undefined" && document.hidden) return false;
            if (!cue || typeof cue !== "object") return false;
            try {
                const director = ensureDirector();
                if (!director) return false;
                return director.playCue(cue);
            } catch {
                return false;
            }
        },
        [ensureDirector],
    );

    /** Planifie un lot ordonné de cues (une transition = un lot). */
    const playCues = useCallback(
        (cues: readonly SkullKingAudioCue[]) => {
            if (mutedRef.current || !unlockedRef.current) return 0;
            if (typeof document !== "undefined" && document.hidden) return 0;
            if (!Array.isArray(cues) || cues.length === 0) return 0;
            try {
                const director = ensureDirector();
                if (!director) return 0;
                return director.scheduleCues(cues);
            } catch {
                return 0;
            }
        },
        [ensureDirector],
    );

    const toggleMuted = useCallback(() => {
        const next = !mutedRef.current;
        mutedRef.current = next;
        writeSkullKingSoundMuted(next);
        setMuted(next);
        const director = directorRef.current;
        if (director) {
            try {
                director.setMuted(next);
            } catch {
                // Gain maître indisponible.
            }
        }
        if (next) {
            try {
                directorRef.current?.stopAmbience();
            } catch {
                // Ambiance déjà arrêtée.
            }
        } else {
            syncAmbience();
        }
    }, [syncAmbience]);

    const setAmbience = useCallback(
        (next: SkullKingAmbienceMode | null | undefined) => {
            overrideModeRef.current = next;
            syncAmbience();
        },
        [syncAmbience],
    );

    return {
        muted,
        toggleMuted,
        play,
        playCard,
        playEvent,
        playCue,
        playCues,
        setAmbience,
    };
}
