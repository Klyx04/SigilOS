"use client";

import React from "react";
import { RotateCcw } from "lucide-react";
import { MiniGameButton, MiniGamePanel } from "@/components/games/shell/MiniGamePrimitives";

export interface SkullKingVoteBarProps {
    /** Identifiants des joueurs humains actifs (hors bots, absents et départs). */
    activeHumanIds: string[];
    rematchVotes: string[];
    abortVotes: string[];
    /** Identifiant du joueur courant (null pour un spectateur). */
    viewerId: string | null;
    isHost: boolean;
    canVote: boolean;
    busy: boolean;
    onVoteRematch: (vote: boolean) => void;
    onVoteAbort: (vote: boolean) => void;
    onRematch: () => void;
}

export function SkullKingVoteBar({
    activeHumanIds,
    rematchVotes,
    abortVotes,
    viewerId,
    isHost,
    canVote,
    busy,
    onVoteRematch,
    onVoteAbort,
    onRematch,
}: SkullKingVoteBarProps) {
    const active = new Set(activeHumanIds);
    const rematch = new Set(rematchVotes.filter((id) => active.has(id)));
    const abort = new Set(abortVotes.filter((id) => active.has(id)));
    const total = active.size;
    const rematchCount = rematch.size;
    const abortCount = abort.size;
    const hasVotedRematch = viewerId !== null && rematch.has(viewerId);
    const hasVotedAbort = viewerId !== null && abort.has(viewerId);
    const allRematch = total > 0 && rematchCount === total;
    const allAbort = total > 0 && abortCount === total;
    const canCastVote = canVote && viewerId !== null && active.has(viewerId) && !busy;

    const summary = allAbort
        ? "Tous les joueurs ont voté l'arrêt : retour au salon."
        : allRematch
          ? "Tous les joueurs ont voté la revanche."
          : "La revanche ne démarre que lorsque tous les joueurs humains ont voté.";

    return (
        <MiniGamePanel className="da-sk-vote-bar" data-vote-bar="true">
            <div className="da-sk-vote-head">
                <div>
                    <p className="da-sk-kicker">Après la partie</p>
                    <h3 className="da-sk-vote-title">Revanche ou arrêt collectif</h3>
                </div>
                <p className="da-sk-muted" role="status" aria-live="polite">
                    Revanche {rematchCount}/{total} · Arrêter {abortCount}/{total}
                </p>
            </div>

            <div className="da-sk-vote-counts">
                <span className="da-sk-vote-count" data-kind="rematch">
                    Revanche {rematchCount}/{total}
                </span>
                <span className="da-sk-vote-count" data-kind="abort">
                    Arrêter {abortCount}/{total}
                </span>
            </div>

            <div className="da-sk-vote-actions">
                <MiniGameButton
                    variant={hasVotedRematch ? "ok" : "ghost"}
                    size="sm"
                    aria-pressed={hasVotedRematch}
                    disabled={!canCastVote}
                    onClick={() => onVoteRematch(!hasVotedRematch)}
                >
                    {hasVotedRematch ? "Vote revanche enregistré" : "Voter pour la revanche"}
                </MiniGameButton>
                <MiniGameButton
                    variant={hasVotedAbort ? "main" : "ghost"}
                    size="sm"
                    aria-pressed={hasVotedAbort}
                    disabled={!canCastVote}
                    onClick={() => onVoteAbort(!hasVotedAbort)}
                >
                    {hasVotedAbort ? "Vote d'arrêt enregistré" : "Voter pour arrêter"}
                </MiniGameButton>
                {isHost ? (
                    <MiniGameButton
                        variant="main"
                        disabled={!allRematch || busy}
                        onClick={onRematch}
                    >
                        <RotateCcw size={15} aria-hidden="true" />
                        Lancer la revanche
                    </MiniGameButton>
                ) : null}
            </div>

            <p className="da-sk-muted">{summary}</p>
            {!canVote ? (
                <p className="da-sk-muted">
                    Seuls les joueurs humains actifs de la partie peuvent voter.
                </p>
            ) : isHost && !allRematch ? (
                <p className="da-sk-muted">
                    Le bouton « Lancer la revanche » s&apos;active quand tous les joueurs humains
                    ont voté.
                </p>
            ) : !isHost ? (
                <p className="da-sk-muted">
                    L&apos;hôte lance la revanche quand tous les votes sont réunis.
                </p>
            ) : null}
            {allAbort ? (
                <p className="da-sk-muted" role="status">
                    Tous les joueurs ont voté l&apos;arrêt : la partie se termine.
                </p>
            ) : null}
        </MiniGamePanel>
    );
}
