/**
 * Socle de tutoriel immersif des mini-jeux — types déclaratifs.
 * Les contenus vivent dans `src/lib/games/tutorials/{guesser,bomb,atelier}.ts`
 * (aucun texte de tutoriel en dur dans un composant).
 */

export type TutorialGameId = "guesser" | "bomb" | "atelier" | "skullking";

export type TutorialStepKind = "narrative" | "interactive" | "tip";

export type TutorialScene =
    | "guesser-tile"
    | "guesser-map"
    | "guesser-score"
    | "guesser-modes"
    | "guesser-community"
    | "bomb-syllable"
    | "bomb-word"
    | "bomb-fuse"
    | "bomb-lives"
    | "bomb-sudden"
    | "bomb-lobby"
    | "atelier-craft"
    | "atelier-recipe"
    | "atelier-options"
    | "atelier-score"
    | "atelier-lobby"
    | "skull-bid"
    | "skull-suits"
    | "skull-cycle"
    | "skull-trick"
    | "skull-advanced"
    | "skull-score"
    | "skull-lobby";

export type BombSyllableDemo = {
    kind: "bomb-syllable";
    syllable: string;
    options: string[];
};

export type AtelierIngredientDemo = {
    kind: "atelier-ingredient";
    itemName: string;
    knownIngredients: string[];
    options: string[];
    correctIndex: number;
};

export type GuesserPinDemo = {
    kind: "guesser-pin";
    fragmentLabel: string;
    targetSpotId: string;
    spots: {
        id: string;
        label: string;
        x: number;
        y: number;
    }[];
};

export type SkullTrickDemo = {
    kind: "skull-trick";
    prompt: string;
    cards: { cardId: string; label: string }[];
    correctIndex: number;
    explanation: string;
};

export type TutorialDemo =
    | BombSyllableDemo
    | AtelierIngredientDemo
    | GuesserPinDemo
    | SkullTrickDemo;

export type TutorialStep = {
    id: string;
    kind: TutorialStepKind;
    title: string;
    body: string;
    tip?: string;
    scene: TutorialScene;
    demo?: TutorialDemo;
};

export type TutorialDeck = {
    gameId: TutorialGameId;
    /** Incrémenter pour reproposer le tutoriel aux joueurs qui l'ont déjà vu. */
    version: number;
    estimatedSeconds: number;
    kicker: string;
    title: string;
    subtitle: string;
    steps: TutorialStep[];
};
