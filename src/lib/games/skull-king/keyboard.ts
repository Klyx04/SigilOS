/**
 * Raccourcis clavier purs du Chouque (testables sans DOM) :
 * correspondance touche → intention d'interface, garde de frappe et de modale.
 * Aucune règle métier ici : le composant reste seul juge de la légalité de l'action.
 */

export type SkullKingKeyboardEventLike = {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
    target?: unknown;
};

export type SkullKingKeyboardContext = {
    phase: string | null;
    isMyTurn?: boolean;
    bidPanelOpen?: boolean;
    cardsDealt?: number;
    hand?: readonly string[];
    selectableCardIds?: readonly string[];
    playableCardIds?: readonly string[];
    selectedCardId?: string | null;
    focusedCardId?: string | null;
    spectator?: boolean;
    absent?: boolean;
    tutorialOpen?: boolean;
    leaveDialogOpen?: boolean;
    modalOpen?: boolean;
    /** Vrai si la modale de mise est la seule modale ouverte (au premier plan). */
    bidModalOpen?: boolean;
};

export type SkullKingKeyboardAction =
    | { type: "focus-card"; cardId: string; index: number }
    | { type: "select-bid"; value: number }
    | { type: "confirm-bid" }
    | { type: "play-selected"; cardId: string }
    | { type: "toggle-tutorial" }
    | { type: "toggle-scoreboard" }
    | { type: "open-help" }
    | { type: "close-modal" }
    | { type: "escape" };

type TargetElementLike = {
    tagName?: unknown;
    isContentEditable?: unknown;
    getAttribute?: (name: string) => string | null;
};

function asTargetElement(target: unknown): TargetElementLike | null {
    return target && typeof target === "object" ? (target as TargetElementLike) : null;
}

function targetTagName(element: TargetElementLike): string {
    return typeof element.tagName === "string" ? element.tagName.toUpperCase() : "";
}

function targetAttribute(element: TargetElementLike, name: string): string | null {
    return typeof element.getAttribute === "function" ? element.getAttribute(name) : null;
}

/** Vrai si la frappe appartient à un champ d'édition : on ne l'intercepte jamais. */
export function isEditableKeyboardTarget(target: unknown): boolean {
    const element = asTargetElement(target);
    if (!element) return false;
    const tag = targetTagName(element);
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (element.isContentEditable === true) return true;
    const editable = targetAttribute(element, "contenteditable");
    if (editable !== null && editable.toLowerCase() !== "false") return true;
    const role = targetAttribute(element, "role");
    if (role === "textbox" || role === "combobox" || role === "searchbox") return true;
    return false;
}

function isHandCardTarget(target: unknown): boolean {
    const element = asTargetElement(target);
    if (!element) return false;
    return targetAttribute(element, "data-sk-card") !== null;
}

function isOtherInteractiveTarget(target: unknown): boolean {
    const element = asTargetElement(target);
    if (!element) return false;
    if (isHandCardTarget(element)) return false;
    const tag = targetTagName(element);
    if (
        tag === "BUTTON" ||
        tag === "A" ||
        tag === "SUMMARY" ||
        tag === "OPTION" ||
        tag === "SELECT" ||
        tag === "TEXTAREA" ||
        tag === "INPUT"
    ) {
        return true;
    }
    const role = targetAttribute(element, "role");
    return (
        role === "button" ||
        role === "link" ||
        role === "menuitem" ||
        role === "tab" ||
        role === "checkbox" ||
        role === "switch" ||
        role === "radio" ||
        role === "option"
    );
}

function adjacentSelectableCard(
    context: SkullKingKeyboardContext,
    delta: number,
): { cardId: string; index: number } | null {
    const hand = context.hand ?? [];
    if (hand.length === 0) return null;
    const selectable = new Set(context.selectableCardIds ?? []);
    const candidates = hand
        .map((cardId, index) => ({ cardId, index }))
        .filter((entry) => selectable.has(entry.cardId));
    if (candidates.length === 0) return null;
    const currentId = context.focusedCardId ?? context.selectedCardId ?? null;
    const currentPosition = candidates.findIndex((entry) => entry.cardId === currentId);
    if (currentPosition === -1) {
        return delta > 0 ? candidates[0] : candidates[candidates.length - 1];
    }
    const nextPosition = currentPosition + (delta > 0 ? 1 : -1);
    if (nextPosition < 0 || nextPosition >= candidates.length) return null;
    return candidates[nextPosition];
}

/**
 * Traduit une frappe en action de jeu. Retourne `null` quand la touche ne
 * concerne pas le jeu (frappe éditée, modificateur, modale, cible native).
 */
export function resolveSkullKingKeyboardAction(
    event: SkullKingKeyboardEventLike,
    context: SkullKingKeyboardContext,
): SkullKingKeyboardAction | null {
    if (isEditableKeyboardTarget(event.target)) return null;
    if (event.ctrlKey || event.metaKey || event.altKey) return null;
    const key = typeof event.key === "string" ? event.key : "";
    if (!key) return null;

    if (context.modalOpen) {
        if (context.bidModalOpen && context.bidPanelOpen) {
            // Modale de mise au premier plan : seuls chiffres et Entrée passent,
            // Échap est géré par le piège de focus de la modale.
            if (key === "Escape") return null;
            if (!context.spectator && !context.absent) {
                if (/^[0-9]$/.test(key)) {
                    const value = Number(key);
                    const max = context.cardsDealt ?? 0;
                    return value <= max ? { type: "select-bid", value } : null;
                }
                if (key === "Enter") return { type: "confirm-bid" };
            }
            return null;
        }
        if (key === "Escape") return { type: "close-modal" };
        if ((key === "t" || key === "T") && context.tutorialOpen) {
            return { type: "toggle-tutorial" };
        }
        return null;
    }

    if (key === "Escape") return { type: "escape" };
    if (key === "t" || key === "T") return { type: "toggle-tutorial" };
    if (key === "s" || key === "S") return { type: "toggle-scoreboard" };
    if (key === "?" || (key === "/" && event.shiftKey)) return { type: "open-help" };

    if (context.spectator || context.absent) return null;
    if (isOtherInteractiveTarget(event.target)) return null;

    if (context.bidPanelOpen) {
        if (/^[0-9]$/.test(key)) {
            const value = Number(key);
            const max = context.cardsDealt ?? 0;
            return value <= max ? { type: "select-bid", value } : null;
        }
        if (key === "Enter") return { type: "confirm-bid" };
        return null;
    }

    if (context.phase !== "TRICK_PLAY" && context.phase !== "BIDDING") return null;
    const hand = context.hand ?? [];
    if (hand.length === 0) return null;

    if (key === "ArrowRight" || key === "ArrowLeft") {
        const next = adjacentSelectableCard(context, key === "ArrowRight" ? 1 : -1);
        return next ? { type: "focus-card", cardId: next.cardId, index: next.index } : null;
    }

    if (context.phase === "TRICK_PLAY" && /^[1-9]$/.test(key)) {
        const index = Number(key) - 1;
        const cardId = hand[index];
        if (!cardId) return null;
        const selectable = context.selectableCardIds ?? [];
        if (!selectable.includes(cardId)) return null;
        return { type: "focus-card", cardId, index };
    }

    if (
        context.phase === "TRICK_PLAY" &&
        (key === "Enter" || key === " " || key === "Spacebar")
    ) {
        const cardId = context.selectedCardId ?? null;
        if (!cardId || !context.isMyTurn) return null;
        if (!hand.includes(cardId)) return null;
        if (!(context.playableCardIds ?? []).includes(cardId)) return null;
        return { type: "play-selected", cardId };
    }

    return null;
}
