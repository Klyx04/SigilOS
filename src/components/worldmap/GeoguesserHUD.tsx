'use client';

import React, { useEffect, useState } from 'react';
import { Clock, Trophy, CheckCircle2, Loader2, Eye, Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useReducedMotion } from '@/lib/use-reduced-motion';

interface Participant {
    userId: string;
    userName: string;
    userAvatar?: string;
    score: number;
    hasGuessed?: boolean;
    isSpectator?: boolean;
    isConnected?: boolean;
}

interface GeoguesserHUDProps {
    round: number;
    maxRounds: number;
    timeLeft: number;
    score: number;
    gamePhase: 'playing' | 'result' | 'summary' | 'countdown';
    participants?: Participant[];
    spectators?: Participant[];
    currentUserId?: string;
    hasGuessed?: boolean;
    onReportMap?: () => void;
}

export default function GeoguesserHUD({
    round,
    maxRounds,
    timeLeft,
    score,
    gamePhase,
    participants = [],
    spectators = [],
    currentUserId,
    hasGuessed = false,
}: GeoguesserHUDProps) {
    const activePlayers = participants.filter(p => !p.isSpectator && p.isConnected !== false);
    const guessedCount = activePlayers.filter(p => p.hasGuessed).length;
    const totalActive = activePlayers.length;
    const reducedMotion = useReducedMotion();

    // Le plafond de la jauge suit le plus grand temps vu dans la manche (aucune
    // prop supplémentaire : le parent n'est pas modifié par ce lot).
    const [timeCeiling, setTimeCeiling] = useState(() => Math.max(timeLeft, 1));
    useEffect(() => {
        setTimeCeiling(prev => (timeLeft > prev ? timeLeft : prev));
    }, [timeLeft]);

    const safeTime = Math.max(0, timeLeft);
    const gaugePercent = Math.min(100, Math.max(0, (safeTime / Math.max(timeCeiling, 1)) * 100));
    const isUrgent = timeLeft <= 5;
    const isWarn = timeLeft <= 10 && !isUrgent;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            data-quality={reducedMotion ? "low" : "high"}
            className="da-portal da-minijeux-hud"
        >
            {/* Top Bar: Round + Timer + Score */}
            <div className="da-minijeux-hud-bar">
                <div className="da-minijeux-hud-chip">
                    <span>Round</span>
                    <span className="da-minijeux-hud-value">
                        {round}
                        <small> / {maxRounds}</small>
                    </span>
                </div>

                {/* Timer — fil de sève linéaire (plus de pulse) */}
                <div
                    className="da-minijeux-hud-timer"
                    data-warn={isWarn ? "true" : undefined}
                    data-urgent={isUrgent ? "true" : undefined}
                >
                    <div className="da-minijeux-hud-timer-top">
                        <Clock size={15} aria-hidden="true" />
                        <span>{safeTime}s</span>
                    </div>
                    <div
                        className="da-minijeux-sap-track"
                        role="progressbar"
                        aria-label="Temps restant"
                        aria-valuemin={0}
                        aria-valuemax={timeCeiling}
                        aria-valuenow={safeTime}
                    >
                        <span className="da-minijeux-sap-fill" style={{ width: `${gaugePercent}%` }} />
                    </div>
                </div>

                <div className="da-minijeux-hud-chip">
                    <Trophy size={13} className="da-minijeux-amber" aria-hidden="true" />
                    <span>Score</span>
                    <span className="da-minijeux-hud-value">{score}</span>
                </div>
            </div>

            {/* Sub-bar: Player Progress & Validation Status in Multiplayer */}
            {activePlayers.length > 1 && gamePhase === 'playing' && (
                <div className="da-minijeux-hud-sub">
                    <span className="da-minijeux-hud-sub-label">
                        Validations : <strong>{guessedCount}/{totalActive}</strong>
                    </span>

                    <span className="da-minijeux-hud-chip-sep" aria-hidden="true" />

                    <div className="da-minijeux-hud-players da-minijeux-scroll">
                        {activePlayers.map((p) => {
                            const isMe = p.userId === currentUserId;
                            return (
                                <div
                                    key={p.userId}
                                    className="da-minijeux-player-chip"
                                    data-guessed={p.hasGuessed ? "true" : undefined}
                                    title={`${p.userName} : ${p.hasGuessed ? 'A validé son choix' : 'En recherche...'}`}
                                >
                                    {p.hasGuessed ? (
                                        <CheckCircle2 size={10} aria-hidden="true" />
                                    ) : (
                                        <Loader2
                                            size={10}
                                            aria-hidden="true"
                                            className={cn('shrink-0', !reducedMotion && 'da-minijeux-spin')}
                                        />
                                    )}
                                    <span className="truncate max-w-[70px] font-medium">
                                        {isMe ? 'Toi' : p.userName}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Personal Status Badge if Guessed */}
            {hasGuessed && gamePhase === 'playing' && (
                <div className="da-minijeux-hud-status">
                    <Lock size={12} aria-hidden="true" />
                    <span>Position validée ! En attente de la fin du tour...</span>
                </div>
            )}

            {/* Spectators indicator */}
            {spectators.length > 0 && (
                <div className="da-minijeux-hud-spectators">
                    <Eye size={12} aria-hidden="true" />
                    <span>{spectators.length} spectateur{spectators.length > 1 ? 's' : ''}</span>
                </div>
            )}
        </div>
    );
}
