"use client";

import React, { useId, useState } from "react";
import Link from "next/link";
import {
    BookOpen,
    Bot,
    Check,
    Copy,
    Crown,
    Link2,
    LogIn,
    Play,
    RefreshCw,
    Trash2,
    Trophy,
    UserMinus,
    Users,
} from "lucide-react";
import type { SkullKingConfig } from "@/lib/games/skull-king";
import type { SkullKingPalmaresData } from "@/server/games/SkullKing/SkullKingPersistence";
import {
    SKULL_KING_BOT_LEVEL_COPY,
    SKULL_KING_BOT_LEVEL_OPTIONS,
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    SKULL_KING_TEMPO_HINT,
    describeSkullKingConfig,
    describeSkullKingTempo,
} from "@/lib/games/skull-king/lobby-copy";
import {
    classAvatarUrl,
    SKULL_KING_PRESETS,
    SKULL_KING_TEMPO_LABELS,
    type BotLevel,
    type SkullKingActiveRoomMessage,
    type SkullKingPreset,
    type SkullKingPresetId,
    type SkullKingRoomSummary,
    type SkullKingStateMessage,
    type SkullKingTempo,
} from "@/lib/games/skull-king/protocol";
import {
    MiniGameButton,
    MiniGameChip,
    MiniGamePanel,
} from "@/components/games/shell/MiniGamePrimitives";
import {
    SkullKingAdvancedReminder,
    SkullKingOnboardingDialog,
    useSkullKingOnboarding,
} from "./SkullKingOnboarding";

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
    const scoring = SKULL_KING_SCORING_COPY;
    const advanced = SKULL_KING_OPTION_COPY.includeAdvanced;
    const extension = SKULL_KING_OPTION_COPY.includeExtension;
    const powers = SKULL_KING_OPTION_COPY.piratePowers;
    const cannonball = SKULL_KING_OPTION_COPY.cannonball;
    const cannonballAvailable = config.scoringMode === "rascal";
    return (
        <div className="da-sk-config">
            <div className="da-sk-config-group" role="group" aria-label="Mode de score">
                <div className="da-sk-config-head">
                    <span className="da-sk-config-label">Mode de score</span>
                    <div className="da-sk-toggle-row">
                        <MiniGameButton
                            variant={toggleStyle(config.scoringMode === "classic")}
                            size="sm"
                            aria-pressed={config.scoringMode === "classic"}
                            disabled={disabled}
                            onClick={() => onChange({ scoringMode: "classic", cannonball: false })}
                        >
                            {scoring.classic.label}
                        </MiniGameButton>
                        <MiniGameButton
                            variant={toggleStyle(config.scoringMode === "rascal")}
                            size="sm"
                            aria-pressed={config.scoringMode === "rascal"}
                            disabled={disabled}
                            onClick={() => onChange({ scoringMode: "rascal" })}
                        >
                            {scoring.rascal.label}
                        </MiniGameButton>
                    </div>
                </div>
                <p className="da-sk-config-help">
                    {`${scoring.classic.label} : ${scoring.classic.help}`}
                </p>
                <p className="da-sk-config-help">
                    {`${scoring.rascal.label} : ${scoring.rascal.help}`}
                </p>
            </div>
            <div className="da-sk-config-group" role="group" aria-label={advanced.label}>
                <div className="da-sk-config-head">
                    <span className="da-sk-config-label">{advanced.label}</span>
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
                        {config.includeAdvanced ? advanced.onLabel : advanced.offLabel}
                    </MiniGameButton>
                </div>
                <p className="da-sk-config-help">{advanced.help}</p>
            </div>
            <div className="da-sk-config-group" role="group" aria-label={extension.label}>
                <div className="da-sk-config-head">
                    <span className="da-sk-config-label">{extension.label}</span>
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
                        {config.includeExtension ? extension.onLabel : extension.offLabel}
                    </MiniGameButton>
                </div>
                <p className="da-sk-config-help">{extension.help}</p>
            </div>
            <div className="da-sk-config-group" role="group" aria-label={powers.label}>
                <div className="da-sk-config-head">
                    <span className="da-sk-config-label">{powers.label}</span>
                    <MiniGameButton
                        variant={toggleStyle(config.piratePowers)}
                        size="sm"
                        aria-pressed={config.piratePowers}
                        disabled={disabled}
                        onClick={() => onChange({ piratePowers: !config.piratePowers })}
                    >
                        {config.piratePowers ? powers.onLabel : powers.offLabel}
                    </MiniGameButton>
                </div>
                <p className="da-sk-config-help">{powers.help}</p>
            </div>
            <div className="da-sk-config-group" role="group" aria-label={cannonball.label}>
                <div className="da-sk-config-head">
                    <span className="da-sk-config-label">{cannonball.label}</span>
                    <MiniGameButton
                        variant={toggleStyle(config.cannonball)}
                        size="sm"
                        aria-pressed={config.cannonball}
                        disabled={disabled || !cannonballAvailable}
                        onClick={() => onChange({ cannonball: !config.cannonball })}
                    >
                        {config.cannonball ? cannonball.onLabel : cannonball.offLabel}
                    </MiniGameButton>
                </div>
                <p className="da-sk-config-help">{cannonball.help}</p>
                {!cannonballAvailable ? (
                    <p className="da-sk-config-note">{SKULL_KING_CANNONBALL_NOTE}</p>
                ) : null}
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

function formatPalmaresDate(iso: string): string {
    const date = new Date(iso);
    if (!Number.isFinite(date.getTime())) return "—";
    return date.toLocaleDateString("fr-FR", { timeZone: "UTC" });
}

/**
 * Palmarès du Roi des Crânes : classement de guilde, dernières parties et
 * historique du joueur connecté. Le chargement est déclenché à la demande via
 * la server action sécurisée (auth + RBAC + isolation guildId côté serveur).
 */
export function SkullKingPalmaresSection({
    guildId,
    initialData = null,
}: {
    guildId: string;
    initialData?: SkullKingPalmaresData | null;
}) {
    const [data, setData] = useState<SkullKingPalmaresData | null>(initialData);
    const [open, setOpen] = useState(Boolean(initialData));
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const panelId = useId();
    const titleId = useId();

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const { getSkullKingPalmares } = await import(
                "@/server/actions/skull-king-stats-actions"
            );
            const next = await getSkullKingPalmares(guildId, 5);
            setData(next);
            setOpen(true);
        } catch {
            setError("Palmarès momentanément indisponible.");
        } finally {
            setLoading(false);
        }
    };

    const toggle = () => {
        if (open) {
            setOpen(false);
            return;
        }
        if (data) {
            setOpen(true);
            return;
        }
        void load();
    };

    return (
        <MiniGamePanel className="da-sk-panel-pad">
            <section aria-labelledby={titleId}>
                <div className="da-sk-section-head">
                    <div>
                        <p className="da-sk-kicker">Palmarès de guilde</p>
                        <h2 className="da-sk-section-title" id={titleId}>
                            Le tableau des Corsaires
                        </h2>
                    </div>
                    <MiniGameButton
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        aria-controls={panelId}
                        disabled={loading}
                        onClick={toggle}
                    >
                        <Trophy size={14} aria-hidden="true" />
                        {loading ? "Chargement..." : open ? "Masquer le palmarès" : "Voir le palmarès"}
                    </MiniGameButton>
                </div>
                {error ? (
                    <p className="da-sk-inline-error" role="alert">
                        {error}
                    </p>
                ) : null}
                <div id={panelId} hidden={!open}>
                    {open && data ? (
                        <div className="da-sk-palmares-content">
                            <div>
                                <h3 className="da-sk-config-label">Classement</h3>
                                {data.leaderboard.length === 0 ? (
                                    <p className="da-sk-muted">
                                        Aucune partie terminée enregistrée pour le moment. Les bots
                                        ne sont pas classés.
                                    </p>
                                ) : (
                                    <div className="da-sk-ranking" aria-label="Classement de la guilde">
                                        {data.leaderboard.map((entry) => (
                                            <div key={entry.rank} className="da-sk-ranking-row">
                                                <span className="da-sk-rank">{entry.rank}</span>
                                                <span className="da-sk-ranking-name">
                                                    {entry.userName}
                                                </span>
                                                <span className="da-sk-ranking-score">
                                                    {entry.wins} victoire{entry.wins > 1 ? "s" : ""} ·{" "}
                                                    {entry.matches} partie
                                                    {entry.matches > 1 ? "s" : ""} · meilleur{" "}
                                                    {entry.bestScore} pts
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div>
                                <h3 className="da-sk-config-label">Dernières parties</h3>
                                {data.recentMatches.length === 0 ? (
                                    <p className="da-sk-muted">
                                        Aucune partie terminée dans cette guilde.
                                    </p>
                                ) : (
                                    <ul className="da-sk-bonus-list" aria-label="Dernières parties">
                                        {data.recentMatches.map((match, index) => (
                                            <li key={`${match.endedAt}-${index}`}>
                                                <span>
                                                    {formatPalmaresDate(match.endedAt)} ·{" "}
                                                    {match.roundsPlayed}/{match.totalRounds} manches ·{" "}
                                                    {match.winnerNames.length > 0
                                                        ? `vainqueur : ${match.winnerNames.join(", ")}`
                                                        : "sans vainqueur"}
                                                </span>
                                                <strong>
                                                    {match.players
                                                        .slice(0, 3)
                                                        .map(
                                                            (player) =>
                                                                `${player.name}${
                                                                    player.isBot ? " (bot)" : ""
                                                                } ${player.score}`,
                                                        )
                                                        .join(" · ")}
                                                </strong>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>

                            <div>
                                <h3 className="da-sk-config-label">Mon historique</h3>
                                {data.myHistory.length === 0 ? (
                                    <p className="da-sk-muted">
                                        Aucune partie terminée pour toi dans cette guilde.
                                    </p>
                                ) : (
                                    <ul
                                        className="da-sk-bonus-list"
                                        aria-label="Mon historique"
                                    >
                                        {data.myHistory.map((entry, index) => (
                                            <li key={`${entry.endedAt}-${index}`}>
                                                <span>
                                                    {formatPalmaresDate(entry.endedAt)} ·{" "}
                                                    {entry.placement}
                                                    {entry.placement === 1 ? "er" : "e"} /{" "}
                                                    {entry.playerCount || "?"} ·{" "}
                                                    {entry.roundsPlayed}/{entry.totalRounds} manches
                                                </span>
                                                <strong>
                                                    {entry.score} pts
                                                    {entry.isWinner ? " · Vainqueur" : ""}
                                                </strong>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </div>
                        </div>
                    ) : null}
                </div>
            </section>
        </MiniGamePanel>
    );
}

export function SkullKingRoomBrowser({
    roomList,
    activeRoom,
    connected,
    busy,
    draftConfig,
    presetId,
    onPresetSelect,
    onDraftConfigChange,
    onCreate,
    onJoin,
    onList,
    viewerId = null,
    guildId = null,
}: {
    roomList: SkullKingRoomSummary[];
    activeRoom: SkullKingActiveRoomMessage | null;
    connected: boolean;
    busy: boolean;
    draftConfig: SkullKingConfig;
    presetId: SkullKingPresetId | null;
    onPresetSelect: (preset: SkullKingPreset) => void;
    onDraftConfigChange: (partial: Partial<SkullKingConfig>) => void;
    onCreate: () => void;
    onJoin: (roomId: string, spectate?: boolean) => void;
    onList: () => void;
    /** Identifiant du joueur pour mémoriser la découverte par joueur. */
    viewerId?: string | null;
    /** Guilde résolue côté serveur : affiche le palmarès quand fournie. */
    guildId?: string | null;
}) {
    const [joinCode, setJoinCode] = useState("");
    const [joinError, setJoinError] = useState<string | null>(null);
    const onboarding = useSkullKingOnboarding(viewerId);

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
            {activeRoom ? (
                <div className="da-sk-resume-banner" role="region" aria-label="Reprendre ma partie">
                    <div className="da-sk-resume-copy">
                        <p className="da-sk-kicker">Reprendre ma partie</p>
                        <p className="da-sk-resume-title">
                            {activeRoom.status === "IN_GAME"
                                ? `Partie en cours dans le salon ${activeRoom.roomId}${
                                      activeRoom.round !== null && activeRoom.totalRounds !== null
                                          ? ` — manche ${activeRoom.round}/${activeRoom.totalRounds}`
                                          : ""
                                  }.`
                                : `Ton salon ${activeRoom.roomId} est encore ouvert.`}
                            {activeRoom.absent
                                ? " Ton siège est joué par un bot : reprends le contrôle en rejoignant."
                                : ""}
                        </p>
                    </div>
                    <MiniGameButton
                        variant="main"
                        disabled={busy || !connected}
                        onClick={() => onJoin(activeRoom.roomId)}
                    >
                        <LogIn size={15} aria-hidden="true" />
                        Reprendre
                    </MiniGameButton>
                </div>
            ) : null}
            <p className="da-sk-note">
                Parties amicales en guilde. Les parties terminées rejoignent le palmarès et
                l&apos;historique de la guilde ; les bots ne sont pas classés.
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
                    <SkullKingAdvancedReminder
                        config={draftConfig}
                        seen={onboarding.seen}
                        onOpen={onboarding.openOnboarding}
                        onAcknowledge={onboarding.markSeen}
                    />
                    <div className="da-sk-config-actions">
                        <p className="da-sk-config-help" aria-live="polite">
                            {`Ta partie : ${configSummary(draftConfig)}`}
                        </p>
                        <MiniGameButton
                            variant="ghost"
                            onClick={onboarding.openOnboarding}
                        >
                            <BookOpen size={15} aria-hidden="true" />
                            Découvrir les bases
                        </MiniGameButton>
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
            {guildId ? <SkullKingPalmaresSection guildId={guildId} /> : null}
            <SkullKingOnboardingDialog
                open={onboarding.open}
                onClose={onboarding.closeOnboarding}
                onComplete={onboarding.markSeen}
            />
        </div>
    );
}

export function SkullKingLobbyRoom({
    state,
    guildId,
    busy,
    copied,
    linkCopied,
    onCopyCode,
    onCopyLink,
    onConfigUpdate,
    onTempoChange,
    onReady,
    onAddBot,
    onRemoveBot,
    onKick,
    onStart,
    onLeave,
}: {
    state: SkullKingStateMessage;
    guildId: string;
    busy: boolean;
    copied: boolean;
    linkCopied: boolean;
    onCopyCode: () => void;
    onCopyLink: () => void;
    onConfigUpdate: (partial: Partial<SkullKingConfig>) => void;
    onTempoChange: (tempo: SkullKingTempo) => void;
    onReady: (ready: boolean) => void;
    onAddBot: (level: BotLevel) => void;
    onRemoveBot: (botId: string) => void;
    onKick: (playerId: string) => void;
    onStart: () => void;
    onLeave: () => void;
}) {
    const lobby = state.lobby;
    const you = lobby.you;
    const isHost = Boolean(you?.isHost);
    const me = lobby.players.find((player) => player.id === you?.playerId);
    const activePreset = SKULL_KING_PRESETS.find((preset) => sameConfig(preset.config, lobby.config));
    const full = lobby.players.length >= lobby.maxPlayers;
    const tempoOptions: readonly SkullKingTempo[] = ["tranquille", "normal", "rapide"];
    const [editing, setEditing] = useState(false);
    const editPanelId = useId();
    const configRows = describeSkullKingConfig(lobby.config);
    const tempoDescription = describeSkullKingTempo(lobby.tempo);
    const onboarding = useSkullKingOnboarding(you?.userId ?? null);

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
                        <MiniGameButton variant="ghost" size="sm" onClick={onCopyLink}>
                            {linkCopied ? (
                                <Check size={14} aria-hidden="true" />
                            ) : (
                                <Link2 size={14} aria-hidden="true" />
                            )}
                            {linkCopied ? "Lien copié" : "Copier le lien"}
                        </MiniGameButton>
                        <span className="da-sk-muted" aria-live="polite">
                            {copied
                                ? "Code du salon copié dans le presse-papiers."
                                : linkCopied
                                  ? "Lien direct du salon copié dans le presse-papiers."
                                  : ""}
                        </span>
                    </div>
                    <p className="da-sk-note">
                        Partage le code {state.roomId} ou le lien direct à tes alliés de la guilde.
                        Les parties terminées rejoignent le palmarès de la guilde (bots exclus du
                        classement). Rythme des chronos : {SKULL_KING_TEMPO_LABELS[lobby.tempo]}.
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
                                                {
                                                    SKULL_KING_BOT_LEVEL_COPY[
                                                        player.botLevel ?? "mousse"
                                                    ].badge
                                                }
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
                                    {isHost && !player.isBot && !player.isHost && player.id !== you?.playerId ? (
                                        <MiniGameButton
                                            variant="ghost"
                                            size="sm"
                                            className="da-sk-kick-btn"
                                            aria-label={`Exclure ${player.name} du salon`}
                                            disabled={busy}
                                            onClick={() => onKick(player.id)}
                                        >
                                            <UserMinus size={14} aria-hidden="true" />
                                            Exclure
                                        </MiniGameButton>
                                    ) : null}
                                </span>
                            </div>
                        ))}
                    </div>

                    {isHost ? (
                        <div className="da-sk-bot-controls">
                            <span className="da-sk-config-label">Ajouter un bot (non classé)</span>
                            <div className="da-sk-toggle-row">
                                {SKULL_KING_BOT_LEVEL_OPTIONS.map((option) => (
                                    <MiniGameButton
                                        key={option.level}
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy || full}
                                        title={option.help}
                                        aria-label={`Ajouter un bot ${option.label} — ${option.help}`}
                                        onClick={() => onAddBot(option.level)}
                                    >
                                        <Bot size={14} aria-hidden="true" />
                                        {option.label}
                                    </MiniGameButton>
                                ))}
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
                            <h2 className="da-sk-section-title">Réglages de la partie</h2>
                        </div>
                        <MiniGameChip tone="amber">{activePreset?.label ?? "Personnalisé"}</MiniGameChip>
                    </div>
                    <dl className="da-sk-config-summary">
                        {configRows.map((row) => (
                            <div key={row.label} className="da-sk-config-summary-row">
                                <dt>{row.label}</dt>
                                <dd>{row.value}</dd>
                            </div>
                        ))}
                        <div className="da-sk-config-summary-row">
                            <dt>Rythme des chronos</dt>
                            <dd>
                                {SKULL_KING_TEMPO_LABELS[lobby.tempo]} — {tempoDescription}
                            </dd>
                        </div>
                    </dl>
                    {isHost ? (
                        <SkullKingAdvancedReminder
                            config={lobby.config}
                            seen={onboarding.seen}
                            onOpen={onboarding.openOnboarding}
                            onAcknowledge={onboarding.markSeen}
                        />
                    ) : null}
                    <div className="da-sk-config-actions">
                        <MiniGameButton
                            variant="ghost"
                            size="sm"
                            onClick={onboarding.openOnboarding}
                        >
                            <BookOpen size={14} aria-hidden="true" />
                            Découvrir les bases
                        </MiniGameButton>
                    </div>
                    {!isHost || !editing ? (
                        <p className="da-sk-note">{SKULL_KING_TEMPO_HINT}</p>
                    ) : null}
                    {isHost ? (
                        <>
                            <div className="da-sk-config-actions">
                                <MiniGameButton
                                    variant={editing ? "main" : "ghost"}
                                    size="sm"
                                    aria-expanded={editing}
                                    aria-controls={editing ? editPanelId : undefined}
                                    disabled={busy}
                                    onClick={() => setEditing((value) => !value)}
                                >
                                    {editing ? "Terminé" : "Modifier les réglages"}
                                </MiniGameButton>
                            </div>
                            {editing ? (
                                <div id={editPanelId} className="da-sk-config">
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
                                    <div className="da-sk-config-row">
                                        <span className="da-sk-config-label">
                                            Rythme des chronos
                                        </span>
                                        <div
                                            className="da-sk-toggle-row"
                                            role="group"
                                            aria-label="Rythme des chronos"
                                        >
                                            {tempoOptions.map((tempo) => (
                                                <MiniGameButton
                                                    key={tempo}
                                                    variant={
                                                        lobby.tempo === tempo ? "main" : "ghost"
                                                    }
                                                    size="sm"
                                                    aria-pressed={lobby.tempo === tempo}
                                                    disabled={busy}
                                                    onClick={() => onTempoChange(tempo)}
                                                >
                                                    {SKULL_KING_TEMPO_LABELS[tempo]}
                                                </MiniGameButton>
                                            ))}
                                        </div>
                                    </div>
                                    <p className="da-sk-muted">{tempoDescription}</p>
                                    <p className="da-sk-note">{SKULL_KING_TEMPO_HINT}</p>
                                </div>
                            ) : null}
                        </>
                    ) : (
                        <p className="da-sk-muted">
                            L&apos;hôte choisit le preset, les options et le rythme. Tu peux
                            consulter les règles à tout moment avec « Comment jouer ? ».
                        </p>
                    )}
                </MiniGamePanel>
            </div>
            <SkullKingOnboardingDialog
                open={onboarding.open}
                onClose={onboarding.closeOnboarding}
                onComplete={onboarding.markSeen}
            />
        </div>
    );
}
