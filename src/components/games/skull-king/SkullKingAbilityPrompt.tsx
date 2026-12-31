"use client";

import React, { useState } from "react";
import type { AbilityPrompt, CardId, PiratePower } from "@/lib/games/skull-king";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { MiniGameButton, MiniGameChip, MiniGamePanel } from "@/components/games/shell/MiniGamePrimitives";
import { SkullKingCardFace, safeCardLabel, safeCardName } from "./SkullKingCard";

export type SkullKingAbilityIntent =
    | { kind: "use"; power?: PiratePower }
    | { kind: "skip" }
    | { kind: "choose-leader"; targetSeat: number }
    | { kind: "exchange"; discardCardIds: CardId[] }
    | { kind: "side-bet"; amount: 0 | 10 | 20 }
    | { kind: "peek" }
    | { kind: "adjust-bid"; delta: -1 | 0 | 1 }
    | { kind: "force-card"; targetSeat: number }
    | { kind: "walk-plank-target"; cardId: CardId };

const POWER_LABELS: Record<PiratePower, string> = {
    rosie: "La Marmitaine — désigner l'entameur du prochain pli",
    bendt: "Le Contrebandier — piocher 2 cartes puis en défausser 2",
    rascal: "Le Parieur — parier 0, 10 ou 20 points",
    juanita: "L'Oracle — regarder la pioche non distribuée",
    harry: "Le Colosse — ajuster sa mise de +/- 1",
    mary: "La Tisseuse — forcer une carte dans la main d'un joueur",
};

function playerName(view: PlayerView, seat: number): string {
    return view.players.find((player) => player.seat === seat)?.name ?? `Siège ${seat + 1}`;
}

export function SkullKingAbilityPrompt({
    view,
    prompt,
    busy,
    onAction,
}: {
    view: PlayerView;
    prompt: AbilityPrompt;
    busy: boolean;
    onAction: (intent: SkullKingAbilityIntent) => void;
}) {
    const [selected, setSelected] = useState<CardId[]>([]);
    const ownerName = playerName(view, prompt.playerId);
    const sourceName = "sourceCardId" in prompt ? safeCardName(prompt.sourceCardId) : "";

    if (prompt.kind === "offer") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">Pouvoir de pirate</MiniGameChip>
                    <h2>Un pouvoir se déclenche</h2>
                    <p>
                        {ownerName} remporte le pli avec {sourceName || "son pirate"}.
                    </p>
                </div>
                <p className="da-sk-ability-power">{POWER_LABELS[prompt.power]}</p>
                <div className="da-sk-ability-actions">
                    <MiniGameButton
                        variant="main"
                        disabled={busy}
                        onClick={() => onAction({ kind: "use", power: prompt.power })}
                    >
                        Activer le pouvoir
                    </MiniGameButton>
                    <MiniGameButton
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onAction({ kind: "skip" })}
                    >
                        Passer
                    </MiniGameButton>
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "firstMate") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">Second du Roi</MiniGameChip>
                    <h2>Copie un pouvoir capturé</h2>
                    <p>
                        {ownerName} remporte le pli avec {sourceName || "Le Second du Roi"} et peut
                        utiliser un pouvoir de pirate capturé.
                    </p>
                </div>
                <div className="da-sk-ability-actions da-sk-ability-actions-wrap">
                    {prompt.available.map((entry) => (
                        <MiniGameButton
                            key={`${entry.cardId}-${entry.power}`}
                            variant="main"
                            disabled={busy}
                            onClick={() => onAction({ kind: "use", power: entry.power })}
                        >
                            {POWER_LABELS[entry.power]}
                        </MiniGameButton>
                    ))}
                    <MiniGameButton
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onAction({ kind: "skip" })}
                    >
                        Passer
                    </MiniGameButton>
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "rosieLeader") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">La Marmitaine</MiniGameChip>
                    <h2>Qui entame le prochain pli ?</h2>
                </div>
                <div className="da-sk-ability-options">
                    {prompt.options.map((seat) => (
                        <MiniGameButton
                            key={seat}
                            variant={seat === prompt.playerId ? "main" : "ghost"}
                            disabled={busy}
                            onClick={() => onAction({ kind: "choose-leader", targetSeat: seat })}
                        >
                            {playerName(view, seat)}
                            {seat === prompt.playerId ? " (toi)" : ""}
                        </MiniGameButton>
                    ))}
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "bendtDiscard") {
        const hand = view.self?.hand ?? [];
        const drawn = new Set(prompt.drawn);
        const toggle = (cardId: CardId) => {
            setSelected((current) => {
                if (current.includes(cardId)) return current.filter((id) => id !== cardId);
                if (current.length >= prompt.mustDiscard) return current;
                return [...current, cardId];
            });
        };
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">Le Contrebandier</MiniGameChip>
                    <h2>Défausse {prompt.mustDiscard} cartes</h2>
                    <p>
                        {ownerName} a pioché {prompt.drawn.length} carte
                        {prompt.drawn.length > 1 ? "s" : ""} : {prompt.drawn.map(safeCardName).join(", ")}.
                        Choisis {prompt.mustDiscard} cartes à défausser face cachée.
                    </p>
                </div>
                <div className="da-sk-ability-hand" role="group" aria-label="Cartes à défausser">
                    {hand.map((cardId) => {
                        const isSelected = selected.includes(cardId);
                        return (
                            <button
                                key={cardId}
                                type="button"
                                className="da-sk-choice-card"
                                aria-pressed={isSelected}
                                aria-label={`${safeCardLabel(cardId)}${isSelected ? ", sélectionnée" : ""}`}
                                disabled={busy}
                                data-selected={isSelected ? "true" : undefined}
                                data-drawn={drawn.has(cardId) ? "true" : undefined}
                                onClick={() => toggle(cardId)}
                            >
                                <SkullKingCardFace cardId={cardId} size={280} />
                                <span>{safeCardName(cardId)}</span>
                            </button>
                        );
                    })}
                </div>
                <div className="da-sk-ability-actions">
                    <span className="da-sk-stat" data-tone="cards">
                        {selected.length}/{prompt.mustDiscard} sélectionnée
                        {selected.length > 1 ? "s" : ""}
                    </span>
                    <MiniGameButton
                        variant="main"
                        disabled={busy || selected.length !== prompt.mustDiscard}
                        onClick={() => onAction({ kind: "exchange", discardCardIds: selected })}
                    >
                        Défausser ces cartes
                    </MiniGameButton>
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "rascalBet") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">Le Parieur</MiniGameChip>
                    <h2>Pari de Rascal</h2>
                    <p>
                        {ownerName} parie 0, 10 ou 20 points : le pari est gagné si sa mise de manche
                        est exacte, perdu sinon.
                    </p>
                </div>
                <div className="da-sk-ability-options">
                    {([0, 10, 20] as const).map((amount) => (
                        <MiniGameButton
                            key={amount}
                            variant={amount === 0 ? "main" : "ghost"}
                            disabled={busy}
                            onClick={() => onAction({ kind: "side-bet", amount })}
                        >
                            {amount === 0 ? "Ne rien parier" : `Parier ${amount} points`}
                        </MiniGameButton>
                    ))}
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "juanitaPeek") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">L'Oracle</MiniGameChip>
                    <h2>Regarder la pioche non distribuée</h2>
                    <p>
                        {ownerName} peut consulter en privé les cartes qui ne sont pas en jeu pour
                        cette manche. Personne d'autre ne verra cette information.
                    </p>
                </div>
                <div className="da-sk-ability-actions">
                    <MiniGameButton
                        variant="main"
                        disabled={busy}
                        onClick={() => onAction({ kind: "peek" })}
                    >
                        Regarder la pioche
                    </MiniGameButton>
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "harryBid") {
        const currentBid = view.self?.bid ?? 0;
        const deltas: Array<-1 | 0 | 1> = [-1, 0, 1];
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">Le Colosse</MiniGameChip>
                    <h2>Ajuster la mise de {ownerName}</h2>
                    <p>
                        Mise actuelle : <strong>{currentBid}</strong> (0 à {view.cardsDealt}).
                    </p>
                </div>
                <div className="da-sk-ability-options">
                    {deltas.map((delta) => {
                        const next = currentBid + delta;
                        const disabled =
                            busy || next < 0 || next > view.cardsDealt;
                        return (
                            <MiniGameButton
                                key={delta}
                                variant={delta === 0 ? "ghost" : "main"}
                                disabled={disabled}
                                onClick={() => onAction({ kind: "adjust-bid", delta })}
                            >
                                {delta === -1
                                    ? `Baisser à ${next}`
                                    : delta === 1
                                      ? `Augmenter à ${next}`
                                      : `Garder ${currentBid}`}
                            </MiniGameButton>
                        );
                    })}
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "maryTarget") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">La Tisseuse</MiniGameChip>
                    <h2>Forcer une carte au prochain pli</h2>
                    <p>
                        {ownerName} choisit un joueur : une carte au hasard de sa main devra être
                        jouée au prochain pli.
                    </p>
                </div>
                <div className="da-sk-ability-options">
                    {prompt.options.map((seat) => (
                        <MiniGameButton
                            key={seat}
                            variant="ghost"
                            disabled={busy}
                            onClick={() => onAction({ kind: "force-card", targetSeat: seat })}
                        >
                            {playerName(view, seat)}
                        </MiniGameButton>
                    ))}
                </div>
            </MiniGamePanel>
        );
    }

    if (prompt.kind === "walkPlankTarget") {
        return (
            <MiniGamePanel strong className="da-sk-ability da-sk-sheet" data-sheet="ability">
                <div className="da-sk-ability-head">
                    <MiniGameChip tone="acc">La Planche</MiniGameChip>
                    <h2>Retirer le Pirate du pli</h2>
                    <p>Choisis le Pirate standard à retirer du pli avant la résolution.</p>
                </div>
                <div className="da-sk-ability-hand" role="group" aria-label="Pirates du pli">
                    {prompt.options.map((cardId) => (
                        <button
                            key={cardId}
                            type="button"
                            className="da-sk-choice-card"
                            aria-label={`Retirer ${safeCardLabel(cardId)}`}
                            disabled={busy}
                            onClick={() => onAction({ kind: "walk-plank-target", cardId })}
                        >
                            <SkullKingCardFace cardId={cardId} size={280} />
                            <span>{safeCardName(cardId)}</span>
                        </button>
                    ))}
                </div>
            </MiniGamePanel>
        );
    }

    return null;
}
