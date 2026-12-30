import type { TutorialDeck } from "./types";

export const guesserTutorial: TutorialDeck = {
    gameId: "guesser",
    version: 1,
    estimatedSeconds: 60,
    kicker: "Sigil-Guesser",
    title: "Comment jouer à Sigil-Guesser ?",
    subtitle: "Une tuile, une carte, un repère à poser.",
    steps: [
        {
            id: "zaap",
            kind: "narrative",
            title: "Le Zaap t'a égaré",
            body: "Un incident de Zaap te projette dans une région du Monde des Douze. Une tuile HD s'affiche : retrouve l'endroit exact sur la carte pour rentrer.",
            scene: "guesser-tile",
        },
        {
            id: "fragment",
            kind: "narrative",
            title: "Lis le fragment",
            body: "Architecture, végétation, relief, couleurs, détails du sol : tout dans la tuile est un indice. Le nom et les coordonnées de la carte restent scellés pendant la manche.",
            tip: "En mode Spécial, la cible peut se cacher sur n'importe quel monde.",
            scene: "guesser-tile",
        },
        {
            id: "demo-repere",
            kind: "interactive",
            title: "Place ton repère",
            body: "Le fragment montre une place de village bordée d'arbres. Clique sur la zone de la mini-carte qui correspond le mieux.",
            scene: "guesser-map",
            demo: {
                kind: "guesser-pin",
                fragmentLabel: "Une place de village bordée d'arbres, au cœur des terres.",
                targetSpotId: "place",
                spots: [
                    { id: "cote", label: "Côte rocheuse", x: 18, y: 68 },
                    { id: "place", label: "Place du village", x: 52, y: 42 },
                    { id: "foret", label: "Forêt profonde", x: 80, y: 22 },
                ],
            },
        },
        {
            id: "valide",
            kind: "narrative",
            title: "Valide et découvre la distance",
            body: "Quand ton repère est posé, valide avant la fin du chrono. Le serveur calcule la distance et ton score, puis révèle la solution, ton choix et la distance parcourue sur la carte.",
            scene: "guesser-score",
        },
        {
            id: "manches",
            kind: "tip",
            title: "Enchaîne les manches",
            body: "En Normal, cinq manches de 30 s sur le Monde des Douze. En Spécial, cinq manches de 10 s où le monde de la carte est affiché automatiquement : à toi de viser la bonne zone.",
            tip: "Solo public : aucun score n'est enregistré, la partie reste un entraînement.",
            scene: "guesser-modes",
        },
        {
            id: "salons",
            kind: "tip",
            title: "Salons, amis et Panthéon",
            body: "Crée ou rejoins un salon public avec un pseudo invité (classement public séparé, 90 jours) ou un salon de guilde avec ton Panthéon interne. Les spectateurs peuvent suivre une partie en direct.",
            tip: "Anti-triche : la carte cible est tirée et scellée côté serveur.",
            scene: "guesser-community",
        },
    ],
};
