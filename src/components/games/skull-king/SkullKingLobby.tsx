"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
    Bot,
    Check,
    Copy,
    Crown,
    LogIn,
    Play,
    RefreshCw,
    Trash2,
    Users,
} from "lucide-react";
import type { SkullKingConfig } from "@/lib/games/skull-king";
import {
    classAvatarUrl,
    SKULL_KING_PRESETS,
    type BotLevel,
    type SkullKingPreset,
    type SkullKingPresetId,
    type SkullKingRoomSummary,
    type SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";

function sameConfig(a: SkullKingConfig, b: SkullKingConfig): boolean {
    return (
        a.includeAdvanced === b.includeAdvanced &&
        a.includeExtension === b.includeExtension &&
        a.scoringMode === b.scoringMode &&
        a.cannonball === b.cannonball &&
        a.piratePowers === b.piratePowers
    );
}

export function configSummary(config: SkullKingConfig): string {
    const cards = config.includeExtension
        ? "93 cartes"
        : config.includeAdvanced
          ? "74 cartes"
          : "70 cartes";
    const score = config.scoringMode === "rascal"
        ? config.cannonball
            ? "Rascal + Cannonball"
            : "Rascal"
        : "Classique";
    const powers = config.piratePowers ? "pouvoirs" : "sans pouvoirs";
    return `${cards} · ${score} · ${powers}`;
}

function ConfigControls({
    config,
    onChange,
    disabled,
}: {
    config: SkullKingConfig;
    onChange: (partial: Partial<SkullKingConfig>) => void;
    disabled?: boolean;
}) {
    const toggleStyle = (active: boolean) => (active ? "main" : "ghost");
    return (
        <div className="da-sk-config">
            <div className="da-sk-config-row">
                <span className="da-sk-config-label">Mode de score</span>
                <div className="da-sk-toggle-row" role="group" aria-label="Mode de score">
                    <MiniGameButton
                        variant={toggleStyle(config.scoringMode === "classic")}
                        size="sm"
                        aria-pressed={config.scoringMode === "classic"}
                        disabled={disabled}
                        onClick={() => onChange({ scoringMode: "classic", cannonball: false })}
                    >
                        Classique
                    </MiniGameButton>
                    <MiniGameButton
                        variant={toggleStyle(config.scoringMode === "rascal")}
                        size="sm"
                        aria-pressed={config.scoringMode === "rascal"}
                        disabled={disabled}
                        onClick={() => onChange({ scoringMode: "rascal" })}
                    >
                        Rascal
                    </MiniGameButton>
                </div>
            </div>
            <div className="da-sk-config-row">
                <span className="da-sk-config-label">Cartes avancées</span>
                <MiniGameButton
                    variant={toggleStyle(config.includeAdvanced)}
                    size="sm"
                    aria-pressed={config.includeAdvanced}
                    disabled={disabled}
                    onClick={() =>
                        onChange({
                            includeAdvanced: !config.includeAdvanced,
                            ...(config.includeAdvanced ? { includeExtension: false } : {}),
                        })
                    }
                >
                    {config.includeAdvanced ? "Activées" : "Désactivées"}
                </MiniGameButton>
            </div>
            <div className="da-sk-config-row">
                <span className="da-sk-config-label">Extension Pack 2025</span>
                <MiniGameButton
                    variant={toggleStyle(config.includeExtension)}
                    size="sm"
                    aria-pressed={config.includeExtension}
                    disabled={disabled}
                    onClick={() =>
                        onChange(
                            config.includeExtension
                                ? { includeExtension: false }
                                : { includeExtension: true, includeAdvanced: true },
                        )
                    }
                >
                    {config.includeExtension ? "Activée (93)" : "Base + avancées"}
                </MiniGameButton>
            </div>
            <div className="da-sk-config-row">
                <span className="da-sk-config-label">Pouvoirs des 5 Pirates</span>
                <MiniGameButton
                    variant={toggleStyle(config.piratePowers)}
                    size="sm"
                    aria-pressed={config.piratePowers}
                    disabled={disabled}
                    onClick={() => onChange({ piratePowers: !config.piratePowers })}
                >
                    {config.piratePowers ? "Activés" : "Désactivés"}
                </MiniGameButton>
            </div>
            <div className="da-sk-config-row">
                <span className="da-sk-config-label">Cannonball / Grapeshot</span>
                <MiniGameButton
                    variant={toggleStyle(config.cannonball)}
                    size="sm"
                    aria-pressed={config.cannonball}
                    disabled={disabled || config.scoringMode !== "rascal"}
                    onClick={() => onChange({ cannonball: !config.cannonball })}
                >
                    {config.cannonball ? "Cannonball" : "Grapeshot"}
                </MiniGameButton>
            </div>
        </div>
    );
}

function PresetPicker({
    activeId,
    onSelect,
    disabled,
}: {
    activeId: SkullKingPresetId | null;
    onSelect: (preset: SkullKingPreset) => void;
    disabled?: boolean;
}) {
    return (
        <div className="da-sk-presets" role="group" aria-label="Presets de partie">
            {SKULL_KING_PRESETS.map((preset) => (
                <button
                    key={preset.id}
                    type="button"
                    className="da-sk-preset"
                    aria-pressed={activeId === preset.id}
                    disabled={disabled}
                    onClick={() => onSelect(preset)}
                >
                    <strong>{preset.label}</strong>
                    <span className="da-sk-preset-cards">{preset.cards}</span>
                    <small>{preset.description}</small>
                </button>
            ))}
        </div>
    );
}

export function SkullKingRoomBrowser({
    roomList,
    connected,
    busy,
    draftConfig,
    presetId,
    onPresetSelect,
    onDraftConfigChange,
    onCreate,
    onJoin,
    onList,
}: {
    roomList: SkullKingRoomSummary[];
    connected: boolean;
    busy: boolean;
    draftConfig: SkullKingConfig;
    presetId: SkullKingPresetId | null;
    onPresetSelect: (preset: SkullKingPreset) => void;
    onDraftConfigChange: (partial: Partial<SkullKingConfig>) => void;
    onCreate: () => void;
    onJoin: (roomId: string, spectate?: boolean) => void;
    onList: () => void;
}) {
    const [joinCode, setJoinCode] = useState("");
    const [joinError, setJoinError] = useState<string | null>(null);

    const submitJoin = (event: React.FormEvent) => {
        event.preventDefault();
        const code = joinCode.trim();
        if (!/^[A-Za-z0-9_-]{3,32}$/.test(code)) {
            setJoinError("Code de salon invalide (3 à 32 caractères alphanumériques).");
            return;
        }
        setJoinError(null);
        onJoin(code);
    };

    return (
        <div className="da-sk-browser">
            <p className="da-sk-note">
                Partie amicale en guilde, salons en mémoire : pas de classement ni d&apos;historique
                pour cette première version.
            </p>
            <div className="da-sk-lobby-grid">
                <MiniGamePanel className="da-sk-panel-pad">
                    <div className="da-sk-section-head">
                        <div>
                            <p className="da-sk-kicker">Salon de guilde</p>
                            <h2 className="da-sk-section-title">Créer un salon</h2>
                        </div>
                        <MiniGameChip tone={connected ? "ok" : "warn"}>
                            {connected ? "Connecté" : "Connexion..."}
                        </MiniGameChip>
                    </div>
                    <PresetPicker activeId={presetId} onSelect={onPresetSelect} disabled={busy} />
                    <ConfigControls
                        config={draftConfig}
                        onChange={onDraftConfigChange}
                        disabled={busy}
                    />
                    <div className="da-sk-lobby-actions">
                        <MiniGameButton
                            variant="main"
                            disabled={busy || !connected}
                            onClick={onCreate}
                        >
                            <Play size={15} aria-hidden="true" />
                            Créer le salon
                        </MiniGameButton>
                    </div>
                </MiniGamePanel>

                <MiniGamePanel className="da-sk-panel-pad">
                    <div className="da-sk-section-head">
                        <div>
                            <p className="da-sk-kicker">Rejoindre la table</p>
                            <h2 className="da-sk-section-title">Salons ouverts</h2>
                        </div>
                        <MiniGameButton
                            variant="ghost"
                            size="sm"
                            onClick={onList}
                            aria-label="Rafraîchir la liste des salons"
                        >
                            <RefreshCw size={14} aria-hidden="true" />
                            Rafraîchir
                        </MiniGameButton>
                    </div>
                    <form className="da-sk-join-form" onSubmit={submitJoin}>
                        <label className="da-sk-config-label" htmlFor="sk-join-code">
                            Code du salon
                        </label>
                        <div className="da-sk-join-row">
                            <input
                                id="sk-join-code"
                                className="da-sk-input"
                                value={joinCode}
                                maxLength={32}
                                autoComplete="off"
                                placeholder="SK-XXXXXX"
                                onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                            />
                            <MiniGameButton
                                type="submit"
                                variant="main"
                                disabled={busy || !connected}
                            >
                                <LogIn size={15} aria-hidden="true" />
                                Rejoindre
                            </MiniGameButton>
                        </div>
                        {joinError ? (
                            <p className="da-sk-inline-error" role="alert">
                                {joinError}
                            </p>
                        ) : null}
                    </form>

                    <div className="da-sk-room-list" aria-live="polite">
                        {roomList.length === 0 ? (
                            <p className="da-sk-muted">
                                Aucun salon ouvert pour le moment. Crée le premier salon de la
                                guilde.
                            </p>
                        ) : (
                            roomList.map((room) => (
                                <div key={room.roomId} className="da-sk-room-row">
                                    <div className="da-sk-room-copy">
                                        <span className="da-sk-room-code">{room.roomId}</span>
                                        <span className="da-sk-room-meta">
                                            {room.hostName} · {room.playerCount}/{room.maxPlayers}{" "}
                                            joueurs · {configSummary(room.config)}
                                        </span>
                                    </div>
                                    <div className="da-sk-room-actions">
                                        <MiniGameButton
                                            variant="main"
                                            size="sm"
                                            disabled={busy || !connected}
                                            onClick={() => onJoin(room.roomId)}
                                        >
                                            Rejoindre
                                        </MiniGameButton>
                                        <MiniGameButton
                                            variant="ghost"
                                            size="sm"
                                            disabled={busy || !connected}
                                            onClick={() => onJoin(room.roomId, true)}
                                        >
                                            Regarder
                                        </MiniGameButton>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </MiniGamePanel>
            </div>
        </div>
    );
}

export function SkullKingLobbyRoom({
    state,
    guildId,
    busy,
    copied,
    onCopyCode,
    onConfigUpdate,
    onReady,
    onAddBot,
    onRemoveBot,
    onStart,
    onLeave,
}: {
    state: SkullKingStateMessage;
    guildId: string;
    busy: boolean;
    copied: boolean;
    onCopyCode: () => void;
    onConfigUpdate: (partial: Partial<SkullKingConfig>) => void;
    onReady: (ready: boolean) => void;
    onAddBot: (level: BotLevel) => void;
    onRemoveBot: (botId: string) => void;
    onStart: () => void;
    onLeave: () => void;
}) {
    const lobby = state.lobby;
    const you = lobby.you;
    const isHost = Boolean(you?.isHost);
    const me = lobby.players.find((player) => player.id === you?.playerId);
    const activePreset = SKULL_KING_PRESETS.find((preset) => sameConfig(preset.config, lobby.config));
    const full = lobby.players.length >= lobby.maxPlayers;

    return (
        <div className="da-sk-lobby">
            <div className="da-sk-lobby-grid">
                <MiniGamePanel className="da-sk-panel-pad">
                    <div className="da-sk-section-head">
                        <div>
                            <p className="da-sk-kicker">Établi des Corsaires</p>
                            <h2 className="da-sk-section-title">Salon {state.roomId}</h2>
                        </div>
                        <MiniGameChip tone="acc">
                            <Users size={13} aria-hidden="true" />
                            {lobby.players.length}/{lobby.maxPlayers}
                        </MiniGameChip>
                    </div>
                    <div className="da-sk-code-row">
                        <span className="da-sk-code" aria-label={`Code du salon ${state.roomId}`}>
                            {state.roomId}
                        </span>
                        <MiniGameButton variant="ghost" size="sm" onClick={onCopyCode}>
                            {copied ? (
                                <Check size={14} aria-hidden="true" />
                            ) : (
                                <Copy size={14} aria-hidden="true" />
                            )}
                            {copied ? "Code copié" : "Copier le code"}
                        </MiniGameButton>
                        <span className="da-sk-muted" aria-live="polite">
                            {copied ? "Code du salon copié dans le presse-papiers." : ""}
                        </span>
                    </div>
                    <p className="da-sk-note">
                        Partie amicale en mémoire : pas de classement ni d&apos;historique pour cette
                        v1. Partage le code {state.roomId} à tes alliés de la guilde.
                    </p>

                    <div className="da-sk-seat-list" aria-label="Joueurs du salon">
                        {lobby.players.map((player, index) => (
                            <div
                                key={player.id}
                                className="da-sk-lobby-player"
                                data-self={you?.playerId === player.id ? "true" : undefined}
                            >
                                <span className="da-sk-avatar">
                                    {player.isBot ? (
                                        <span className="da-sk-avatar-bot" aria-hidden="true">
                                            <Bot size={18} />
                                        </span>
                                    ) : (
                                        <img
                                            src={player.avatar || classAvatarUrl(index)}
                                            alt=""
                                            loading="lazy"
                                            decoding="async"
                                        />
                                    )}
                                </span>
                                <span className="da-sk-lobby-player-copy">
                                    <span className="da-sk-lobby-player-name">
                                        {player.name}
                                        {you?.playerId === player.id ? (
                                            <span className="da-sk-mini-tag">Toi</span>
                                        ) : null}
                                        {player.isHost ? (
                                            <span className="da-sk-mini-tag" data-tone="host">
                                                <Crown size={11} aria-hidden="true" />
                                                Hôte
                                            </span>
                                        ) : null}
                                        {player.isBot ? (
                                            <span className="da-sk-mini-tag" data-tone="bot">
                                                {player.botLevel === "capitaine"
                                                    ? "Bot Capitaine"
                                                    : "Bot Mousse"}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className="da-sk-lobby-player-meta">
                                        {player.isBot
                                            ? "Remplit un siège et joue automatiquement"
                                            : !player.connected
                                              ? "Déconnecté"
                                              : player.isHost
                                                ? "Lance la partie quand tous les joueurs sont prêts"
                                                : player.ready
                                                  ? "Prêt"
                                                  : "En attente de prêt"}
                                    </span>
                                </span>
                                <span className="da-sk-lobby-player-state">
                                    {player.isBot || player.isHost || player.ready ? (
                                        <MiniGameChip tone="ok">Prêt</MiniGameChip>
                                    ) : (
                                        <MiniGameChip>En attente</MiniGameChip>
                                    )}
                                    {isHost && player.isBot ? (
                                        <MiniGameButton
                                            variant="ghost"
                                            size="sm"
                                            aria-label={`Retirer ${player.name}`}
                                            disabled={busy}
                                            onClick={() => onRemoveBot(player.id)}
                                        >
                                            <Trash2 size={14} aria-hidden="true" />
                                        </MiniGameButton>
                                    ) : null}
                                </span>
                            </div>
                        ))}
                    </div>

                    {isHost ? (
                        <div className="da-sk-bot-controls">
                            <span className="da-sk-config-label">Ajouter un bot</span>
                            <div className="da-sk-toggle-row">
                                <MiniGameButton
                                    variant="ghost"
                                    size="sm"
                                    disabled={busy || full}
                                    onClick={() => onAddBot("mousse")}
                                >
                                    <Bot size={14} aria-hidden="true" />
                                    Mousse (facile)
                                </MiniGameButton>
                                <MiniGameButton
                                    variant="ghost"
                                    size="sm"
                                    disabled={busy || full}
                                    onClick={() => onAddBot("capitaine")}
                                >
                                    <Bot size={14} aria-hidden="true" />
                                    Capitaine (avisé)
                                </MiniGameButton>
                            </div>
                        </div>
                    ) : null}

                    <div className="da-sk-lobby-actions">
                        {isHost ? (
                            <MiniGameButton
                                variant="main"
                                disabled={busy || !lobby.canStart}
                                onClick={onStart}
                            >
                                <Play size={15} aria-hidden="true" />
                                Lancer la partie
                            </MiniGameButton>
                        ) : (
                            <MiniGameButton
                                variant={me?.ready ? "ghost" : "main"}
                                disabled={busy}
                                onClick={() => onReady(!me?.ready)}
                            >
                                <Check size={15} aria-hidden="true" />
                                {me?.ready ? "Annuler prêt" : "Je suis prêt"}
                            </MiniGameButton>
                        )}
                        <MiniGameButton variant="ghost" onClick={onLeave}>
                            Quitter le salon
                        </MiniGameButton>
                        <Link
                            href={`/dashboard/${guildId}/mini-jeux`}
                            className="da-minijeux-btn"
                            data-variant="ghost"
                        >
                            Retour à l&apos;Arène
                        </Link>
                    </div>
                    {isHost && !lobby.canStart ? (
                        <p className="da-sk-muted">
                            Il faut au moins 2 joueurs et que tous les invités soient prêts pour
                            lancer l&apos;épreuve.
                        </p>
                    ) : null}
                </MiniGamePanel>

                <MiniGamePanel className="da-sk-panel-pad">
                    <div className="da-sk-section-head">
                        <div>
                            <p className="da-sk-kicker">Preset de salle</p>
                            <h2 className="da-sk-section-title">Choisis ton cap</h2>
                        </div>
                        <MiniGameChip tone="amber">{activePreset?.label ?? "Personnalisé"}</MiniGameChip>
                    </div>
                    {isHost ? (
                        <>
                            <PresetPicker
                                activeId={activePreset?.id ?? null}
                                onSelect={(preset) => onConfigUpdate(preset.config)}
                                disabled={busy}
                            />
                            <ConfigControls
                                config={lobby.config}
                                onChange={onConfigUpdate}
                                disabled={busy}
                            />
                        </>
                    ) : (
                        <div className="da-sk-config-readonly">
                            <MiniGameChip tone="acc">{configSummary(lobby.config)}</MiniGameChip>
                            <p className="da-sk-muted">
                                L&apos;hôte choisit le preset et les options. Tu peux consulter les
                                règles à tout moment avec « Comment jouer ? ».
                            </p>
                        </div>
                    )}
                </MiniGamePanel>
            </div>
        </div>
    );
}
