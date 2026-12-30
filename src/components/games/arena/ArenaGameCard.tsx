import React from "react";
import {
    Bomb,
    Compass,
    Crown,
    Hammer,
    HelpCircle,
    Loader2,
    Plus,
    Target,
} from "lucide-react";
import {
    ARENA_HELP_LABEL,
    ARENA_UNAVAILABLE_LABEL,
    type ArenaAction,
    type ArenaGameDef,
    type ArenaIconName,
} from "@/lib/games/arena-registry";
import type { TutorialGameId } from "@/lib/games/tutorials";

export function ArenaGameIcon({ name, size = 16 }: { name: ArenaIconName; size?: number }) {
    if (name === "bomb") return <Bomb size={size} strokeWidth={2} aria-hidden="true" />;
    if (name === "hammer") return <Hammer size={size} strokeWidth={2} aria-hidden="true" />;
    if (name === "plus") return <Plus size={size} aria-hidden="true" />;
    if (name === "compass") return <Compass size={size} aria-hidden="true" />;
    if (name === "crown") return <Crown size={size} strokeWidth={2} aria-hidden="true" />;
    return <Target size={size} strokeWidth={2} aria-hidden="true" />;
}

export type ArenaGameCardProps = {
    game: ArenaGameDef;
    enabled: boolean;
    maintenanceMessage?: string | null;
    guildId: string;
    isCreating?: boolean;
    joiningId?: string | null;
    onCreateGuessRoom: () => void;
    onSoloGuesser: () => void;
    onOpenTutorial: (gameId: TutorialGameId) => void;
};

function ActionButton({
    action,
    guildId,
    isCreating,
    joiningId,
    onCreateGuessRoom,
    onSoloGuesser,
}: {
    action: ArenaAction;
    guildId: string;
    isCreating: boolean;
    joiningId: string | null;
    onCreateGuessRoom: () => void;
    onSoloGuesser: () => void;
}) {
    if (action.kind === "link") {
        return (
            <a href={action.buildHref(guildId)} className="da-minijeux-arena-btn">
                <ArenaGameIcon name={action.icon} />
                {action.label}
            </a>
        );
    }
    if (action.kind === "solo-guesser") {
        return (
            <button
                type="button"
                className="da-minijeux-arena-btn"
                data-variant="ghost"
                onClick={onSoloGuesser}
            >
                <ArenaGameIcon name={action.icon} />
                {action.label}
            </button>
        );
    }
    return (
        <button
            type="button"
            className="da-minijeux-arena-btn"
            onClick={onCreateGuessRoom}
            disabled={isCreating || joiningId !== null}
        >
            {isCreating ? (
                <Loader2 className="da-minijeux-spin h-4 w-4" aria-hidden="true" />
            ) : (
                <ArenaGameIcon name={action.icon} />
            )}
            {action.label}
        </button>
    );
}

/**
 * Carte de jeu de l'Arène pilotée par `ARENA_GAMES` : même anatomie pour
 * chaque jeu (icône, badge, titre, tagline, description, actions + aide).
 */
export function ArenaGameCard({
    game,
    enabled,
    maintenanceMessage,
    guildId,
    isCreating = false,
    joiningId = null,
    onCreateGuessRoom,
    onSoloGuesser,
    onOpenTutorial,
}: ArenaGameCardProps) {
    return (
        <article
            className="da-minijeux-arena-card"
            data-game={game.id}
            data-disabled={enabled ? "false" : "true"}
        >
            <div className="da-minijeux-arena-card-head">
                <span className="da-minijeux-arena-card-icon">
                    <ArenaGameIcon name={game.icon} size={26} />
                </span>
                <span className="da-minijeux-arena-badge">
                    {enabled ? game.badge : "Maintenance"}
                </span>
            </div>
            <div className="da-minijeux-arena-card-body">
                <h3 className="da-title da-minijeux-arena-card-title text-2xl">{game.title}</h3>
                <p className="da-minijeux-arena-tagline">{game.tagline}</p>
                <p className="da-minijeux-arena-desc">
                    {enabled ? game.description : (maintenanceMessage || game.maintenanceFallback)}
                </p>
            </div>
            <div className="da-minijeux-arena-actions">
                {enabled ? (
                    game.actions.map((action) => (
                        <ActionButton
                            key={`${game.id}-${action.kind}-${action.label}`}
                            action={action}
                            guildId={guildId}
                            isCreating={isCreating}
                            joiningId={joiningId}
                            onCreateGuessRoom={onCreateGuessRoom}
                            onSoloGuesser={onSoloGuesser}
                        />
                    ))
                ) : (
                    <div className="da-minijeux-arena-unavailable">
                        {ARENA_UNAVAILABLE_LABEL}
                    </div>
                )}
                <button
                    type="button"
                    className="da-minijeux-arena-btn"
                    data-variant="ghost"
                    data-size="sm"
                    onClick={() => onOpenTutorial(game.tutorialGameId)}
                >
                    <HelpCircle size={15} aria-hidden="true" />
                    {ARENA_HELP_LABEL}
                </button>
            </div>
        </article>
    );
}
