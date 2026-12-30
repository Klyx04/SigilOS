import { atelierTutorial } from "./atelier";
import { bombTutorial } from "./bomb";
import { guesserTutorial } from "./guesser";
import type { TutorialDeck, TutorialGameId } from "./types";

export const TUTORIAL_DECKS: Record<TutorialGameId, TutorialDeck> = {
    guesser: guesserTutorial,
    bomb: bombTutorial,
    atelier: atelierTutorial,
};

export function getTutorialDeck(gameId: TutorialGameId): TutorialDeck {
    return TUTORIAL_DECKS[gameId];
}

export function isTutorialGameId(value: unknown): value is TutorialGameId {
    return value === "guesser" || value === "bomb" || value === "atelier";
}

export type {
    AtelierIngredientDemo,
    BombSyllableDemo,
    GuesserPinDemo,
    TutorialDeck,
    TutorialDemo,
    TutorialGameId,
    TutorialScene,
    TutorialStep,
    TutorialStepKind,
} from "./types";
