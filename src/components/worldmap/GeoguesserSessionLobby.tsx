"use client";

import { useMemo, useState } from "react";
import {
    CheckCircle2,
    Clock,
    Copy,
    Crown,
    Eye,
    Globe2,
    LogOut,
    Play,
    Users,
    X,
} from "lucide-react";
import { toast } from "sonner";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { MiniGameButton, MiniGameChip } from "@/components/games/shell/MiniGamePrimitives";

const ROUND_OPTIONS = [3, 5, 10, 20] as const;

type GameMode = "NORMAL" | "SPECIAL";

interface LobbyParticipant {
    userId?: string;
    id?: string;
    userName?: string;
    userAvatar?: string | null;
    isSpectator?: boolean;
    isConnected?: boolean;
    hasGuessed?: boolean;
}

export interface GeoguesserSessionLobbyProps {
    session: any;
    currentUserId?: string;
    isSoloMode: boolean;
    shareUrl: string;
    onUpdateSettings: (patch: { maxRounds?: number; gameMode?: GameMode }) => void;
    onStart: () => void;
    onLeave: () => void;
    onOpenHelp?: () => void;
}

/**
 * Lobby du Sigil-Guesser interne (salon de guilde / solo), en DA Gouache :
 * une seule source pour les réglages hôte, les modes expliqués, l'invitation
 * copiable, les participants et l'action Lancer / Quitter.
 */
export function GeoguesserSessionLobby({
    session,
    currentUserId,
    isSoloMode,
    shareUrl,
    onUpdateSettings,
    onStart,
    onLeave,
    onOpenHelp,
}: GeoguesserSessionLobbyProps) {
    const [confirmLeave, setConfirmLeave] = useState(false);
    const [copied, setCopied] = useState(false);

    const participants: LobbyParticipant[] = session?.participants ?? [];
    const players = useMemo(
        () => participants.filter((participant) => !participant.isSpectator),
        [participants],
    );
    const spectators = useMemo(
        () => participants.filter((participant) => participant.isSpectator),
        [participants],
    );
    const connectedPlayers = players.filter(
        (participant) => participant.isConnected !== false,
    );
    const isHost = Boolean(currentUserId && session?.hostId === currentUserId);
    const canStart = isHost || isSoloMode;
    const waitingForPlayers = !isSoloMode && connectedPlayers.length < 2;
    const gameMode: GameMode = session?.gameMode === "SPECIAL" ? "SPECIAL" : "NORMAL";
    const maxRounds = Number(session?.maxRounds) || 5;
    const hostPlayer = players.find((participant) => participant.userId === session?.hostId);
    const emptySlots = isSoloMode
        ? 0
        : Math.max(0, 8 - players.length);

    const handleCopyShare = async () => {
        if (!shareUrl) return;
        try {
            await navigator.clipboard.writeText(shareUrl);
            setCopied(true);
            toast.success("Lien d'invitation copié !");
            window.setTimeout(() => setCopied(false), 2000);
        } catch {
            toast.error("Copie impossible : sélectionne le lien pour le copier.");
        }
    };

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-minijeux-guesser-lobby-overlay"
            role="region"
            aria-label="Salon Sigil-Guesser en attente"
        >
            <section className="da-minijeux-guesser-lobby">
                <header className="da-minijeux-guesser-lobby-head">
                    <div className="min-w-0">
                        <p className="da-minijeux-kicker">
                            {isSoloMode ? "Épreuve en solo" : "Salon de guilde"}
                        </p>
                        <h2 className="da-minijeux-title da-minijeux-guesser-lobby-title">
                            {isSoloMode ? "Prêt pour l'expédition ?" : "Salon d'attente"}
                        </h2>
                        <p className="da-minijeux-guesser-lobby-lead">
                            {isSoloMode
                                ? "Même tirage serveur que le multi, sans classement multi : entraîne-toi sur le Monde des Douze."
                                : "2 à 8 joueurs. L'hôte choisit les manches et le mode, chacun place sa mise puis valide ; distance et score sont calculés côté serveur."}
                        </p>
                    </div>
                    <div className="da-minijeux-guesser-lobby-head-actions">
                        <MiniGameChip tone={isSoloMode ? "acc" : "ok"}>
                            <Users size={13} aria-hidden="true" />
                            {isSoloMode ? "Solo" : `${players.length} / 8 joueurs`}
                        </MiniGameChip>
                        <MiniGameChip tone={gameMode === "SPECIAL" ? "amber" : "acc"}>
                            <Clock size={13} aria-hidden="true" />
                            {gameMode === "SPECIAL" ? "Spécial · 10 s" : "Normal · 30 s"}
                        </MiniGameChip>
                        <MiniGameChip>
                            {maxRounds} manches
                        </MiniGameChip>
                    </div>
                </header>

                <div className="da-minijeux-guesser-lobby-grid">
                    <div className="da-minijeux-guesser-lobby-side">
                        {!isSoloMode && (
                            <div className="da-minijeux-guesser-lobby-panel">
                                <p className="da-minijeux-kicker">Invitation</p>
                                <p className="da-minijeux-guesser-lobby-room-code" aria-label="Code du salon">
                                    {session?.id}
                                </p>
                                <label className="da-minijeux-guesser-lobby-field">
                                    <span className="da-minijeux-kicker">Lien d&apos;invitation</span>
                                    <input
                                        type="text"
                                        className="da-minijeux-input da-minijeux-guesser-lobby-link"
                                        value={shareUrl}
                                        readOnly
                                        aria-label="Lien d'invitation au salon"
                                        onFocus={(event) => event.currentTarget.select()}
                                    />
                                </label>
                                <MiniGameButton
                                    variant="main"
                                    onClick={() => void handleCopyShare()}
                                    disabled={!shareUrl}
                                    className="w-full"
                                >
                                    {copied ? (
                                        <CheckCircle2 size={16} aria-hidden="true" />
                                    ) : (
                                        <Copy size={16} aria-hidden="true" />
                                    )}
                                    {copied ? "Lien copié" : "Copier le lien d'invitation"}
                                </MiniGameButton>
                            </div>
                        )}

                        <div className="da-minijeux-guesser-lobby-panel">
                            <p className="da-minijeux-kicker">Modes de jeu</p>
                            <div className="da-minijeux-guesser-lobby-modes">
                                <button
                                    type="button"
                                    className="da-minijeux-guesser-lobby-mode"
                                    data-selected={gameMode === "NORMAL" ? "true" : "false"}
                                    aria-pressed={gameMode === "NORMAL"}
                                    disabled={!isHost || isSoloMode}
                                    onClick={() => onUpdateSettings({ gameMode: "NORMAL" })}
                                >
                                    <span className="da-minijeux-guesser-lobby-mode-title">
                                        <Globe2 size={15} aria-hidden="true" />
                                        Normal
                                    </span>
                                    <span className="da-minijeux-guesser-lobby-mode-desc">
                                        {maxRounds} manches sur le Monde des Douze, 30 s par manche.
                                        Idéal pour apprendre la carte à ton rythme.
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    className="da-minijeux-guesser-lobby-mode"
                                    data-selected={gameMode === "SPECIAL" ? "true" : "false"}
                                    aria-pressed={gameMode === "SPECIAL"}
                                    disabled={!isHost || isSoloMode}
                                    onClick={() => onUpdateSettings({ gameMode: "SPECIAL" })}
                                >
                                    <span className="da-minijeux-guesser-lobby-mode-title">
                                        <Clock size={15} aria-hidden="true" />
                                        Spécial
                                    </span>
                                    <span className="da-minijeux-guesser-lobby-mode-desc">
                                        10 s par manche, multi-mondes. Le monde de la carte cible est
                                        affiché automatiquement (pas de recherche dans un menu) :
                                        plus difficile.
                                    </span>
                                </button>
                            </div>
                            {!isHost && !isSoloMode && (
                                <p className="da-minijeux-guesser-lobby-note">
                                    Seul l&apos;hôte{hostPlayer?.userName ? ` (${hostPlayer.userName})` : ""} peut
                                    modifier le mode et le nombre de manches.
                                </p>
                            )}
                            {isSoloMode && (
                                <p className="da-minijeux-guesser-lobby-note">
                                    En solo, le mode Normal (30 s) s&apos;applique par défaut.
                                </p>
                            )}
                        </div>

                        {!isSoloMode && isHost && (
                            <div className="da-minijeux-guesser-lobby-panel">
                                <p className="da-minijeux-kicker">Nombre de manches</p>
                                <div
                                    className="da-minijeux-guesser-lobby-rounds"
                                    role="group"
                                    aria-label="Nombre de manches"
                                >
                                    {ROUND_OPTIONS.map((rounds) => (
                                        <button
                                            key={rounds}
                                            type="button"
                                            className="da-minijeux-guesser-lobby-round"
                                            data-selected={maxRounds === rounds ? "true" : "false"}
                                            aria-pressed={maxRounds === rounds}
                                            onClick={() => onUpdateSettings({ maxRounds: rounds })}
                                        >
                                            {rounds}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="da-minijeux-guesser-lobby-panel da-minijeux-guesser-lobby-format">
                            <p className="da-minijeux-kicker">Format</p>
                            {isSoloMode ? (
                                <p className="da-minijeux-guesser-lobby-note">
                                    <strong>Solo :</strong> 1 joueur, tirage et chrono serveur,
                                    aucune entrée au classement multi.
                                </p>
                            ) : (
                                <ul className="da-minijeux-guesser-lobby-facts">
                                    <li>2 à 8 joueurs dans un salon de guilde, spectateurs muets acceptés.</li>
                                    <li>L&apos;hôte choisit les manches et le mode ; tout le monde mise puis valide.</li>
                                    <li>Scores et distances calculés côté serveur, carte cible scellée avant la révélation.</li>
                                </ul>
                            )}
                        </div>
                    </div>

                    <div className="da-minijeux-guesser-lobby-main">
                        <div className="da-minijeux-guesser-lobby-panel">
                            <div className="da-minijeux-guesser-lobby-main-head">
                                <div className="min-w-0">
                                    <p className="da-minijeux-kicker">Participants connectés</p>
                                    <h3 className="da-minijeux-heading da-minijeux-guesser-lobby-subtitle">
                                        {players.length} / 8 places occupées
                                    </h3>
                                </div>
                                {!isSoloMode && waitingForPlayers && (
                                    <span className="da-minijeux-chip" data-tone="warn" role="status">
                                        En attente de joueurs (2 minimum)
                                    </span>
                                )}
                            </div>

                            <ul className="da-minijeux-guesser-lobby-players" aria-label="Joueurs du salon">
                                {players.map((participant) => {
                                    const participantUserId = String(participant.userId ?? "");
                                    const isMe = Boolean(currentUserId && participantUserId === currentUserId);
                                    const isParticipantHost = participantUserId === session?.hostId;
                                    const connected = participant.isConnected !== false;
                                    return (
                                        <li
                                            key={participantUserId || participant.id}
                                            className="da-minijeux-guesser-lobby-player"
                                            data-me={isMe ? "true" : "false"}
                                            data-host={isParticipantHost ? "true" : "false"}
                                        >
                                            <span className="da-minijeux-guesser-lobby-avatar">
                                                <MemberAvatar
                                                    src={participant.userAvatar}
                                                    name={participant.userName}
                                                    alt=""
                                                    fallbackClassName="da-minijeux-guesser-lobby-avatar-fallback"
                                                />
                                            </span>
                                            <span className="da-minijeux-guesser-lobby-player-copy">
                                                <span className="da-minijeux-guesser-lobby-player-name">
                                                    {participant.userName || "Joueur"}
                                                    {isMe && <span className="da-minijeux-chip">Toi</span>}
                                                </span>
                                                <span className="da-minijeux-guesser-lobby-player-status">
                                                    {isParticipantHost && (
                                                        <>
                                                            <Crown size={12} aria-hidden="true" />
                                                            Hôte
                                                        </>
                                                    )}
                                                    {!isParticipantHost && (
                                                        <CheckCircle2 size={12} aria-hidden="true" />
                                                    )}
                                                    {connected ? "Connecté · prêt" : "Déconnecté"}
                                                </span>
                                            </span>
                                        </li>
                                    );
                                })}
                                {Array.from({ length: emptySlots }).map((_, index) => (
                                    <li
                                        key={`empty-slot-${index}`}
                                        className="da-minijeux-guesser-lobby-player"
                                        data-empty="true"
                                        aria-hidden="true"
                                    >
                                        <span className="da-minijeux-guesser-lobby-avatar da-minijeux-guesser-lobby-avatar-empty">
                                            <Users size={16} aria-hidden="true" />
                                        </span>
                                        <span className="da-minijeux-guesser-lobby-player-copy">
                                            <span className="da-minijeux-guesser-lobby-player-name">Libre</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>

                            {spectators.length > 0 && (
                                <div className="da-minijeux-guesser-lobby-spectators">
                                    <span className="da-minijeux-kicker">
                                        <Eye size={13} aria-hidden="true" />
                                        {spectators.length} spectateur{spectators.length > 1 ? "s" : ""} en observation
                                    </span>
                                    <ul className="da-minijeux-guesser-lobby-spectator-list">
                                        {spectators.map((spectator) => (
                                            <li key={String(spectator.userId ?? spectator.id)}>
                                                <MemberAvatar
                                                    src={spectator.userAvatar}
                                                    name={spectator.userName}
                                                    alt=""
                                                    className="da-minijeux-guesser-lobby-spectator-avatar"
                                                    fallbackClassName="da-minijeux-guesser-lobby-avatar-fallback"
                                                />
                                                <span>{spectator.userName || "Spectateur"}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </div>

                        <div className="da-minijeux-guesser-lobby-actions">
                            {canStart ? (
                                <MiniGameButton
                                    variant="ok"
                                    size="lg"
                                    onClick={onStart}
                                    disabled={waitingForPlayers}
                                    aria-describedby={waitingForPlayers ? "guesser-lobby-waiting" : undefined}
                                >
                                    <Play size={17} aria-hidden="true" />
                                    {waitingForPlayers ? "En attente de joueurs" : "Lancer l'Épreuve"}
                                </MiniGameButton>
                            ) : (
                                <p className="da-minijeux-guesser-lobby-wait" role="status">
                                    En attente du lancement par l&apos;hôte
                                    {hostPlayer?.userName ? ` (${hostPlayer.userName})` : ""}.
                                </p>
                            )}
                            {waitingForPlayers && (
                                <p id="guesser-lobby-waiting" className="da-minijeux-guesser-lobby-note">
                                    Invite au moins un second joueur avec le lien ci-contre pour lancer la
                                    partie multi.
                                </p>
                            )}
                            {onOpenHelp && (
                                <MiniGameButton variant="ghost" onClick={onOpenHelp}>
                                    Comment jouer ?
                                </MiniGameButton>
                            )}
                            {confirmLeave ? (
                                <span className="da-minijeux-guesser-lobby-confirm" role="group" aria-label="Confirmer le départ">
                                    <MiniGameButton
                                        variant="danger"
                                        onClick={() => {
                                            setConfirmLeave(false);
                                            onLeave();
                                        }}
                                    >
                                        <LogOut size={16} aria-hidden="true" />
                                        {isHost ? "Confirmer la dissolution" : "Confirmer le départ"}
                                    </MiniGameButton>
                                    <MiniGameButton
                                        variant="ghost"
                                        onClick={() => setConfirmLeave(false)}
                                    >
                                        <X size={16} aria-hidden="true" />
                                        Annuler
                                    </MiniGameButton>
                                </span>
                            ) : (
                                <MiniGameButton
                                    variant="ghost"
                                    onClick={() => setConfirmLeave(true)}
                                >
                                    <LogOut size={16} aria-hidden="true" />
                                    {isHost ? "Dissoudre le salon" : "Quitter le salon"}
                                </MiniGameButton>
                            )}
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
