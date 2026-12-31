"use client";

import React from "react";

/** Paliers de chrono annoncés au lecteur d'écran, du plus lointain au plus proche. */
export const SKULL_KING_TIMER_MILESTONES = [10, 5, 3, 2, 1] as const;

export type TimerMilestoneAnnouncement = {
    /** Palier le plus proche encore utile à annoncer. */
    announce: number;
    /** Tous les paliers franchis à marquer comme déjà annoncés. */
    passed: readonly number[];
    message: string;
};

/**
 * Calcule le prochain palier de chrono à annoncer sans répéter les paliers déjà
 * passés (un saut de 11 s à 2 s n'annonce que 2 s et marque 10/5/3 comme franchis).
 */
export function nextTimerMilestone(
    seconds: number,
    announced: ReadonlySet<number>,
): TimerMilestoneAnnouncement | null {
    if (!Number.isFinite(seconds) || seconds < 1) return null;
    const due = SKULL_KING_TIMER_MILESTONES.filter(
        (threshold) => seconds <= threshold && !announced.has(threshold),
    );
    if (due.length === 0) return null;
    const announce = due[due.length - 1];
    return {
        announce,
        passed: due,
        message: `Il reste ${announce} seconde${announce > 1 ? "s" : ""}.`,
    };
}

/**
 * Régions `aria-live` séparées des événements de partie : les messages de tour
 * et de chrono n'écrasent jamais le fil des événements (`liveMessage`).
 */
export function SkullKingLiveAssist({
    assistMessage,
    timerMessage,
    timerSeq,
}: {
    assistMessage: string;
    timerMessage: string;
    timerSeq: number;
}) {
    return (
        <>
            <p className="sr-only" role="status" aria-live="polite" data-sk-live="assist">
                {assistMessage}
            </p>
            <p className="sr-only" role="status" aria-live="polite" data-sk-live="timer">
                <span key={timerSeq}>{timerMessage}</span>
            </p>
        </>
    );
}
