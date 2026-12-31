"use client";

import React, { useEffect, useRef, useState } from "react";
import type { PlayerView } from "@/lib/games/skull-king/view";

export const SKULL_KING_ROUND_BANNER_MS = 1_800;
export const SKULL_KING_TURN_BANNER_MS = 1_400;

export type SkullKingTurnBannerKind = "round" | "bid" | "turn" | "ability";

export interface SkullKingTurnBannerContent {
    key: string;
    kind: SkullKingTurnBannerKind;
    title: string;
    subtitle: string;
    ownTurn: boolean;
    durationMs: number;
}

export interface ResolveTurnBannerInput {
    view: PlayerView | null;
    selfSeat?: number | null;
    /** Clé de la dernière bannière déjà affichée (ou initialisée à l'hydratation). */
    previousKey?: string | null;
    /** Surcharge de résolution des noms (tests, fantôme). */
    playerName?: (seat: number) => string;
}

function seatName(view: PlayerView, seat: number): string {
    const player = view.players.find((entry) => entry.seat === seat);
    if (player) return player.name;
    if (view.ghost && view.ghost.seat === seat) return "Le Fantôme de Barbe-Grise";
    return `Siège ${seat + 1}`;
}

function isBotSeat(view: PlayerView, seat: number): boolean {
    return Boolean(view.players.find((entry) => entry.seat === seat)?.isBot);
}

/**
 * Logique pure de la bannière de manche/tour du Chouque.
 *
 * - Début de manche (phase BIDDING, clé de manche nouvelle) : « MANCHE N » ~1,8 s.
 * - Tour de carte / pouvoir / mise du joueur : « C'EST À TOI ! » ou « Au tour de X » ~1,4 s.
 * - Retourne `null` si la clé a déjà été annoncée (aucun spam à l'hydratation).
 */
export function resolveTurnBanner({
    view,
    selfSeat = view?.self?.seat ?? null,
    previousKey = null,
    playerName,
}: ResolveTurnBannerInput): SkullKingTurnBannerContent | null {
    if (!view) return null;
    const nameOf = playerName ?? ((seat: number) => seatName(view, seat));
    const roundKey = `round:${view.round}:${view.cardsDealt}:${view.roundLeaderSeat}`;
    if (view.phase === "BIDDING" && roundKey !== previousKey) {
        const leader = nameOf(view.roundLeaderSeat);
        const cards = view.cardsDealt;
        return {
            key: roundKey,
            kind: "round",
            title: `MANCHE ${view.round}`,
            subtitle: `${cards} carte${cards > 1 ? "s" : ""} · ${leader} entame`,
            ownTurn: false,
            durationMs: SKULL_KING_ROUND_BANNER_MS,
        };
    }

    if (view.phase === "TRICK_PLAY" && view.turnSeat !== null) {
        const seat = view.turnSeat;
        const plays = view.trick?.plays.length ?? 0;
        const trickIndex = view.trick?.index ?? 0;
        const key = `turn:${view.round}:${trickIndex}:${plays}:${seat}`;
        if (key === previousKey) return null;
        const own = selfSeat !== null && seat === selfSeat;
        const bot = isBotSeat(view, seat);
        return {
            key,
            kind: "turn",
            title: own ? "C'EST À TOI !" : `Au tour de ${nameOf(seat)}`,
            subtitle: own
                ? "Choisis ta carte et pose-la."
                : bot
                  ? "réfléchit…"
                  : "Prépare ta carte.",
            ownTurn: own,
            durationMs: SKULL_KING_TURN_BANNER_MS,
        };
    }

    if (view.phase === "ABILITY_PENDING" && view.pendingAbility) {
        const pending = view.pendingAbility;
        const seat = pending.playerId;
        const key = `ability:${view.round}:${view.trick?.index ?? 0}:${seat}:${pending.kind}`;
        if (key === previousKey) return null;
        const own = selfSeat !== null && seat === selfSeat;
        return {
            key,
            kind: "ability",
            title: own ? "Choisis ton pouvoir" : `Au tour de ${nameOf(seat)}`,
            subtitle: own ? "Un pouvoir de pirate se déclenche." : "Pouvoir en attente.",
            ownTurn: own,
            durationMs: SKULL_KING_TURN_BANNER_MS,
        };
    }

    if (view.phase === "BIDDING" && view.self && !view.self.bidSubmitted) {
        const seat = view.self.seat;
        const key = `bid:${view.round}:${view.cardsDealt}:${seat}`;
        if (key === previousKey) return null;
        return {
            key,
            kind: "bid",
            title: "À toi de miser",
            subtitle: "Combien de plis vas-tu remporter ?",
            ownTurn: true,
            durationMs: SKULL_KING_TURN_BANNER_MS,
        };
    }

    return null;
}

/**
 * Bannière éphémère de manche/tour, visible par tous, au-dessus de la table.
 * `pointer-events: none`, `role="status"`/`aria-live="polite"`, silencieuse à
 * l'hydratation ou à la reconnexion (premier état reçu).
 */
export function SkullKingTurnBanner({
    view,
    status,
    selfSeat,
}: {
    view: PlayerView | null;
    status: "LOBBY" | "IN_GAME" | null;
    selfSeat?: number | null;
}) {
    const [banner, setBanner] = useState<SkullKingTurnBannerContent | null>(null);
    const previousStatusRef = useRef<"LOBBY" | "IN_GAME" | null | undefined>(undefined);
    const lastKeyRef = useRef<string | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = null;
        };
    }, []);

    useEffect(() => {
        const previousStatus = previousStatusRef.current;
        previousStatusRef.current = status;
        if (status !== "IN_GAME" || !view) {
            lastKeyRef.current = null;
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = null;
            setBanner(null);
            return;
        }
        // Hydratation / reconnexion / premier état reçu : on mémorise sans afficher.
        if (previousStatus !== "IN_GAME" && previousStatus !== "LOBBY") {
            const seeded = resolveTurnBanner({ view, selfSeat, previousKey: lastKeyRef.current });
            if (seeded) lastKeyRef.current = seeded.key;
            return;
        }
        const next = resolveTurnBanner({
            view,
            selfSeat,
            previousKey: lastKeyRef.current,
        });
        if (!next) return;
        lastKeyRef.current = next.key;
        setBanner(next);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = null;
            setBanner(null);
        }, next.durationMs);
    }, [view, status, selfSeat]);

    return (
        <div
            className="da-sk-turn-banner-layer"
            data-visible={banner ? "true" : "false"}
            aria-hidden={banner ? undefined : true}
        >
            <div
                className="da-sk-turn-banner"
                role="status"
                aria-live="polite"
                aria-atomic="true"
                data-kind={banner?.kind}
                data-own-turn={banner?.ownTurn ? "true" : undefined}
            >
                {banner ? (
                    <>
                        <strong className="da-sk-turn-banner-title">{banner.title}</strong>
                        {banner.subtitle ? (
                            <span className="da-sk-turn-banner-sub">{banner.subtitle}</span>
                        ) : null}
                    </>
                ) : null}
            </div>
        </div>
    );
}

export default SkullKingTurnBanner;
