"use client";

import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import { SKULL_KING_CARDS, type CardDef, type CardId } from "@/lib/games/skull-king";
import { getCardDetail } from "@/lib/games/skull-king/card-detail";
import type { PlayerView } from "@/lib/games/skull-king/view";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { MiniGameButton } from "@/components/games/shell/MiniGamePrimitives";
import { SkullKingCardFace } from "./SkullKingCard";
import { cardMemoSummary } from "./skull-king-card-copy";

export type SkullKingMemoFilterId =
    | "all"
    | "trick"
    | "color"
    | "trump"
    | "pirate"
    | "siren"
    | "skull"
    | "creature"
    | "special";

export interface SkullKingMemoFilterDef {
    readonly id: SkullKingMemoFilterId;
    readonly label: string;
    readonly match: (card: CardDef) => boolean;
}

export const SKULL_KING_MEMO_FILTERS: readonly SkullKingMemoFilterDef[] = [
    { id: "all", label: "Toutes", match: () => true },
    { id: "trick", label: "Cartes du pli", match: () => true },
    {
        id: "color",
        label: "Cartes couleur",
        match: (card) => card.family === "numbered" && !card.isTrump,
    },
    { id: "trump", label: "Atouts", match: (card) => card.isTrump },
    {
        id: "pirate",
        label: "Pirates",
        match: (card) => card.isPirate || card.family === "second",
    },
    { id: "siren", label: "Sirènes", match: (card) => card.isMermaid },
    { id: "skull", label: "Chouque", match: (card) => card.isSkullKing },
    { id: "creature", label: "Créatures", match: (card) => card.isCreature },
    {
        id: "special",
        label: "Effets & Fuites",
        match: (card) =>
            card.family === "tigress" ||
            card.family === "escape" ||
            card.family === "loot" ||
            card.family === "wild15" ||
            card.family === "walkPlank" ||
            card.family === "davyJones" ||
            card.family === "lastVolley",
    },
];

/** Cartes du pli en cours, puis dernier pli résolu s'il est encore affiché. */
export function memoFilterCards(
    view: PlayerView,
    filter: SkullKingMemoFilterId,
    query: string,
): CardDef[] {
    const needle = query.trim().toLowerCase();
    const matchesQuery = (card: CardDef): boolean => {
        if (!needle) return true;
        const detail = getCardDetail(card.id);
        return (
            detail.name.toLowerCase().includes(needle) ||
            detail.valueLabel.toLowerCase().includes(needle) ||
            detail.familyLabel.toLowerCase().includes(needle) ||
            detail.description.toLowerCase().includes(needle)
        );
    };
    if (filter === "trick") {
        const ids: CardId[] = [];
        const pushId = (cardId: CardId) => {
            if (!ids.includes(cardId)) ids.push(cardId);
        };
        for (const play of view.trick?.plays ?? []) pushId(play.cardId);
        for (const play of view.lastResolution?.plays ?? []) pushId(play.cardId);
        const byId = new Map(SKULL_KING_CARDS.map((card) => [card.id, card]));
        return ids
            .map((id) => byId.get(id))
            .filter((card): card is CardDef =>
                Boolean(card) && matchesQuery(card as CardDef),
            );
    }
    const def =
        SKULL_KING_MEMO_FILTERS.find((entry) => entry.id === filter) ??
        SKULL_KING_MEMO_FILTERS[0];
    return SKULL_KING_CARDS.filter((card) => def.match(card) && matchesQuery(card));
}

/**
 * Aide-mémoire des cartes : feuille modale accessible (role=dialog, Échap,
 * focus piégé) avec image réelle de chaque carte, nom, effet en une ligne
 * (`card-detail.ts`), filtres par famille, filtre « Cartes du pli » et
 * recherche texte. Le clic sur une carte ouvre sa fiche complète (zoom).
 */
export function SkullKingCardMemo({
    open,
    view,
    onClose,
    onZoomCard,
}: {
    open: boolean;
    view: PlayerView;
    onClose: () => void;
    onZoomCard?: (cardId: CardId) => void;
}) {
    const [filter, setFilter] = useState<SkullKingMemoFilterId>("all");
    const [query, setQuery] = useState("");
    const trickCount = useMemo(() => {
        const ids = new Set<string>();
        for (const play of view.trick?.plays ?? []) ids.add(play.cardId);
        for (const play of view.lastResolution?.plays ?? []) ids.add(play.cardId);
        return ids.size;
    }, [view.trick?.plays, view.lastResolution?.plays]);
    const cards = useMemo(
        () => memoFilterCards(view, filter, query),
        [filter, query, view],
    );
    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId="da-sk-memo-title"
            descriptionId="da-sk-memo-desc"
            size="wide"
            className="da-sk-memo-dialog"
        >
            <div className="da-minijeux-dialog-head">
                <div>
                    <p className="da-sk-kicker">Aide-mémoire</p>
                    <h2 id="da-sk-memo-title" className="da-minijeux-dialog-title">
                        Aide-mémoire des cartes
                    </h2>
                </div>
                <MiniGameButton
                    variant="ghost"
                    size="sm"
                    onClick={onClose}
                    aria-label="Fermer l'aide-mémoire"
                >
                    <X size={15} aria-hidden="true" />
                    Fermer
                </MiniGameButton>
            </div>
            <div className="da-minijeux-dialog-body">
                <p id="da-sk-memo-desc" className="da-sk-muted da-sk-memo-desc">
                    Toutes les cartes du Chouque, leur famille et leur effet en une ligne.
                    Touche une carte pour lire sa fiche complète.
                </p>
                <div className="da-sk-memo-toolbar">
                    <label className="da-sk-memo-search-label">
                        <span className="sr-only">Rechercher une carte</span>
                        <input
                            type="search"
                            className="da-sk-input da-sk-memo-search"
                            placeholder="Rechercher une carte"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </label>
                    <span className="da-sk-memo-count" aria-live="polite">
                        {cards.length} carte{cards.length > 1 ? "s" : ""}
                    </span>
                </div>
                <div
                    className="da-sk-memo-facets"
                    role="group"
                    aria-label="Filtrer les cartes"
                >
                    {SKULL_KING_MEMO_FILTERS.map((entry) => (
                        <button
                            key={entry.id}
                            type="button"
                            className="da-sk-memo-facet"
                            aria-pressed={filter === entry.id}
                            data-filter={entry.id}
                            onClick={() => setFilter(entry.id)}
                        >
                            {entry.id === "trick"
                                ? `Cartes du pli (${trickCount})`
                                : entry.label}
                        </button>
                    ))}
                </div>
                {cards.length === 0 ? (
                    <p className="da-sk-muted da-sk-memo-empty" role="status">
                        {filter === "trick"
                            ? "Aucune carte posée sur le pli pour l'instant."
                            : "Aucune carte ne correspond à ta recherche."}
                    </p>
                ) : (
                    <ul className="da-sk-memo-list" aria-label="Liste des cartes">
                        {cards.map((card) => {
                            const detail = getCardDetail(card.id);
                            const summary = cardMemoSummary(card, detail);
                            return (
                                <li
                                    key={card.id}
                                    className="da-sk-memo-card"
                                    data-card-id={card.id}
                                >
                                    <button
                                        type="button"
                                        className="da-sk-memo-card-btn"
                                        aria-label={`Voir la fiche : ${detail.name}`}
                                        title={detail.description}
                                        onClick={() => onZoomCard?.(card.id)}
                                    >
                                        <SkullKingCardFace
                                            cardId={card.id}
                                            size={280}
                                            loading="lazy"
                                        />
                                    </button>
                                    <span className="da-sk-memo-card-name">
                                        {detail.name}
                                    </span>
                                    <span
                                        className="da-sk-memo-card-effect"
                                        title={detail.description}
                                    >
                                        {summary}
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </MiniGameDialog>
    );
}
