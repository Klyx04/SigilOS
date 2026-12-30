import { atelierTutorial } from "./atelier";
import { bombTutorial } from "./bomb";
import { guesserTutorial } from "./guesser";
import { skullKingTutorial } from "./skull-king";
import type { TutorialDeck, TutorialGameId } from "./types";

export const TUTORIAL_DECKS: Record<TutorialGameId, TutorialDeck> = {
    guesser: guesserTutorial,
    bomb: bombTutorial,
    atelier: atelierTutorial,
    skullking: skullKingTutorial,
};

export function getTutorialDeck(gameId: TutorialGameId): TutorialDeck {
    return TUTORIAL_DECKS[gameId];
}

export function isTutorialGameId(value: unknown): value is TutorialGameId {
    return (
        value === "guesser" ||
        value === "bomb" ||
        value === "atelier" ||
        value === "skullking"
    );
}

export type {
    AtelierIngredientDemo,
    BombSyllableDemo,
    GuesserPinDemo,
    SkullTrickDemo,
    TutorialDeck,
    TutorialDemo,
    TutorialGameId,
    TutorialScene,
    TutorialStep,
    TutorialStepKind,
} from "./types";
