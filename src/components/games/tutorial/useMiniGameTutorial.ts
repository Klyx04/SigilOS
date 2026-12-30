"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getTutorialDeck, type TutorialGameId } from "@/lib/games/tutorials";
import {
    normalizeTutorialViewerKey,
    readTutorialProgress,
    shouldAutoOpenTutorial,
} from "@/lib/games/tutorials/progress";

/**
 * État d'ouverture du tutoriel d'un jeu + ouverture automatique unique à
 * l'écran d'entrée / lobby (`canAutoOpen` ne doit jamais être vrai en partie).
 */
export function useMiniGameTutorial({
    gameId,
    viewerKey,
    canAutoOpen,
}: {
    gameId: TutorialGameId;
    viewerKey?: string | null;
    canAutoOpen: boolean;
}) {
    const deck = getTutorialDeck(gameId);
    const [open, setOpen] = useState(false);
    const checkedRef = useRef<string | null>(null);

    useEffect(() => {
        if (!canAutoOpen) return;
        const checkKey = `${gameId}:${normalizeTutorialViewerKey(viewerKey)}`;
        if (checkedRef.current === checkKey) return;
        checkedRef.current = checkKey;
        const progress = readTutorialProgress(gameId, viewerKey);
        if (shouldAutoOpenTutorial(deck.version, progress)) {
            setOpen(true);
        }
    }, [canAutoOpen, deck.version, gameId, viewerKey]);

    const openTutorial = useCallback(() => setOpen(true), []);
    const closeTutorial = useCallback(() => setOpen(false), []);

    return { open, openTutorial, closeTutorial, deck };
}
