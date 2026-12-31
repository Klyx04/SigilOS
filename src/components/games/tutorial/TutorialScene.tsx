"use client";

import React, { useState } from "react";
import {
    Bomb,
    Check,
    Clock,
    Compass,
    Hammer,
    Heart,
    MapPin,
    Package,
    Sparkles,
    Target,
    Timer,
    Trophy,
    Users,
    Zap,
} from "lucide-react";
import type {
    AtelierIngredientDemo,
    BombSyllableDemo,
    GuesserPinDemo,
    SkullTrickDemo,
    TutorialDemo as TutorialDemoData,
    TutorialScene as TutorialSceneId,
} from "@/lib/games/tutorials/types";
import { cardAssetUrl } from "@/lib/games/skull-king/protocol";

/**
 * Illustrations originales (CSS/SVG + pictos Lucide, aucune image IA ni artwork
 * Ankama) et micro-démos interactives sans serveur des tutoriels de mini-jeux.
 */

function SceneArt({ scene }: { scene: TutorialSceneId }) {
    const art: Record<TutorialSceneId, { icon: React.ReactNode; label: string }> = {
        "guesser-tile": {
            icon: <MapPin size={46} aria-hidden="true" />,
            label: "Tuile peinte à localiser",
        },
        "guesser-map": {
            icon: <Compass size={46} aria-hidden="true" />,
            label: "Carte du Monde des Douze",
        },
        "guesser-score": {
            icon: <Target size={46} aria-hidden="true" />,
            label: "Repère, distance et score",
        },
        "guesser-modes": {
            icon: <Timer size={46} aria-hidden="true" />,
            label: "Normal 30 s · Spécial 10 s",
        },
        "guesser-community": {
            icon: <Users size={46} aria-hidden="true" />,
            label: "Salons et Panthéon",
        },
        "bomb-syllable": {
            icon: <Bomb size={46} aria-hidden="true" />,
            label: "Une syllabe au centre de la table",
        },
        "bomb-word": {
            icon: <Sparkles size={46} aria-hidden="true" />,
            label: "Valide un mot qui la contient",
        },
        "bomb-fuse": {
            icon: <Timer size={46} aria-hidden="true" />,
            label: "La mèche se transmet",
        },
        "bomb-lives": {
            icon: <Heart size={46} aria-hidden="true" />,
            label: "Vies, série et alphabet",
        },
        "bomb-sudden": {
            icon: <Zap size={46} aria-hidden="true" />,
            label: "Mort subite : temps réduit",
        },
        "bomb-lobby": {
            icon: <Trophy size={46} aria-hidden="true" />,
            label: "Salons, solo et Panthéon",
        },
        "atelier-craft": {
            icon: <Hammer size={46} aria-hidden="true" />,
            label: "L'établi de Kerubim",
        },
        "atelier-recipe": {
            icon: <Package size={46} aria-hidden="true" />,
            label: "Recette et ingrédient mystère",
        },
        "atelier-options": {
            icon: <Check size={46} aria-hidden="true" />,
            label: "Cinq propositions, une vérité",
        },
        "atelier-score": {
            icon: <Clock size={46} aria-hidden="true" />,
            label: "Jusqu'à 1 250 points par manche",
        },
        "atelier-lobby": {
            icon: <Users size={46} aria-hidden="true" />,
            label: "Échauffez l'établi en équipe",
        },
        "skull-bid": {
            icon: <Target size={46} aria-hidden="true" />,
            label: "Annonce le nombre exact de plis",
        },
        "skull-suits": {
            icon: <Compass size={46} aria-hidden="true" />,
            label: "Quatre couleurs, Pavillon du Chouque à l'atout",
        },
        "skull-cycle": {
            icon: <Sparkles size={46} aria-hidden="true" />,
            label: "Pirate > Sirène > Chouque > Pirate",
        },
        "skull-trick": {
            icon: <Trophy size={46} aria-hidden="true" />,
            label: "Qui remporte le pli ?",
        },
        "skull-advanced": {
            icon: <Zap size={46} aria-hidden="true" />,
            label: "Tortue Colossale de Moon, Baleine de Moon, Œuf de Kokoko et pouvoirs",
        },
        "skull-score": {
            icon: <Clock size={46} aria-hidden="true" />,
            label: "20 par pli réussi, -10 par écart",
        },
        "skull-lobby": {
            icon: <Users size={46} aria-hidden="true" />,
            label: "Salon de guilde, bots et presets",
        },
    };
    const current = art[scene];
    return (
        <div className="da-mg-tutorial-art" data-scene={scene} aria-hidden="true">
            <span className="da-mg-tutorial-art-icon">{current.icon}</span>
            <span className="da-mg-tutorial-art-label">{current.label}</span>
            <span className="da-mg-tutorial-art-stroke" />
        </div>
    );
}

function BombSyllableDemoView({ demo }: { demo: BombSyllableDemo }) {
    const [picked, setPicked] = useState<string | null>(null);
    const syllable = demo.syllable.trim().toUpperCase();
    const isCorrect = picked !== null && picked.toUpperCase().includes(syllable);
    return (
        <div className="da-mg-demo" data-demo="bomb-syllable">
            <p className="da-mg-demo-prompt">
                Syllabe imposée : <strong>{demo.syllable}</strong>
            </p>
            <div className="da-mg-demo-options">
                {demo.options.map((word) => (
                    <button
                        key={word}
                        type="button"
                        className="da-mg-demo-option"
                        aria-pressed={picked === word}
                        data-correct={
                            picked === word ? (isCorrect ? "true" : "false") : undefined
                        }
                        onClick={() => setPicked(word)}
                    >
                        {word}
                    </button>
                ))}
            </div>
            <p
                className="da-mg-demo-feedback"
                role="status"
                aria-live="polite"
                data-correct={picked ? (isCorrect ? "true" : "false") : undefined}
            >
                {picked
                    ? isCorrect
                        ? `Bien vu ! ${picked} contient bien la syllabe ${demo.syllable}.`
                        : `${picked} ne contient pas la syllabe ${demo.syllable}. Réessaie !`
                    : "Clique sur un mot pour tester la validation."}
            </p>
        </div>
    );
}

function AtelierIngredientDemoView({ demo }: { demo: AtelierIngredientDemo }) {
    const [picked, setPicked] = useState<number | null>(null);
    const isCorrect = picked !== null && picked === demo.correctIndex;
    const correctLabel = demo.options[demo.correctIndex] ?? "la bonne réponse";
    return (
        <div className="da-mg-demo" data-demo="atelier-ingredient">
            <p className="da-mg-demo-prompt">
                Objet : <strong>{demo.itemName}</strong>
            </p>
            <ul className="da-mg-demo-recipe">
                {demo.knownIngredients.map((ingredient) => (
                    <li key={ingredient}>{ingredient}</li>
                ))}
                <li data-hidden="true">Ingrédient mystère</li>
            </ul>
            <div className="da-mg-demo-options da-mg-demo-options-grid">
                {demo.options.map((option, index) => (
                    <button
                        key={option}
                        type="button"
                        className="da-mg-demo-option"
                        aria-label={`Proposition ${index + 1} : ${option}`}
                        aria-pressed={picked === index}
                        data-correct={
                            picked === index
                                ? index === demo.correctIndex
                                    ? "true"
                                    : "false"
                                : undefined
                        }
                        onClick={() => setPicked(index)}
                    >
                        <span aria-hidden="true">{index + 1}</span>
                        {option}
                    </button>
                ))}
            </div>
            <p
                className="da-mg-demo-feedback"
                role="status"
                aria-live="polite"
                data-correct={picked !== null ? (isCorrect ? "true" : "false") : undefined}
            >
                {picked !== null
                    ? isCorrect
                        ? `Exact ! ${correctLabel} est l'ingrédient masqué.`
                        : `Non : ${demo.options[picked]} n'est pas l'ingrédient manquant. Observe la recette et réessaie.`
                    : "Clique sur une proposition pour tester."}
            </p>
        </div>
    );
}

function GuesserPinDemoView({ demo }: { demo: GuesserPinDemo }) {
    const [picked, setPicked] = useState<string | null>(null);
    const isCorrect = picked === demo.targetSpotId;
    const target = demo.spots.find((spot) => spot.id === demo.targetSpotId);
    return (
        <div className="da-mg-demo" data-demo="guesser-pin">
            <p className="da-mg-demo-prompt">
                Fragment : <strong>{demo.fragmentLabel}</strong>
            </p>
            <div
                className="da-mg-demo-map"
                role="group"
                aria-label="Mini-carte : choisis la zone du repère"
            >
                {demo.spots.map((spot) => (
                    <button
                        key={spot.id}
                        type="button"
                        className="da-mg-demo-spot"
                        style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                        aria-label={`Placer le repère : ${spot.label}`}
                        aria-pressed={picked === spot.id}
                        data-correct={
                            picked === spot.id
                                ? spot.id === demo.targetSpotId
                                    ? "true"
                                    : "false"
                                : undefined
                        }
                        onClick={() => setPicked(spot.id)}
                    >
                        {picked === spot.id ? (
                            <MapPin size={16} aria-hidden="true" />
                        ) : (
                            <span className="da-mg-demo-spot-dot" aria-hidden="true" />
                        )}
                        <span>{spot.label}</span>
                    </button>
                ))}
            </div>
            <p
                className="da-mg-demo-feedback"
                role="status"
                aria-live="polite"
                data-correct={picked !== null ? (isCorrect ? "true" : "false") : undefined}
            >
                {picked !== null
                    ? isCorrect
                        ? `Bien joué ! Le repère est posé sur ${target?.label ?? "la bonne zone"}.`
                        : `Pas tout à fait : le fragment correspond à « ${target?.label ?? "une autre zone"} ». Réessaie !`
                    : "Clique sur une zone de la mini-carte."}
            </p>
        </div>
    );
}

function SkullTrickDemoView({ demo }: { demo: SkullTrickDemo }) {
    const [picked, setPicked] = useState<number | null>(null);
    const isCorrect = picked !== null && picked === demo.correctIndex;
    const winning = demo.cards[demo.correctIndex];
    return (
        <div className="da-mg-demo" data-demo="skull-trick">
            <p className="da-mg-demo-prompt">{demo.prompt}</p>
            <div className="da-mg-demo-cards" role="group" aria-label="Choisis la carte gagnante">
                {demo.cards.map((card, index) => (
                    <button
                        key={card.cardId}
                        type="button"
                        className="da-mg-demo-card"
                        aria-label={card.label}
                        aria-pressed={picked === index}
                        data-correct={
                            picked === index
                                ? index === demo.correctIndex
                                    ? "true"
                                    : "false"
                                : undefined
                        }
                        onClick={() => setPicked(index)}
                    >
                        <img
                            src={cardAssetUrl(card.cardId, 280)}
                            alt=""
                            loading="lazy"
                            decoding="async"
                        />
                        <span>{card.label}</span>
                    </button>
                ))}
            </div>
            <p
                className="da-mg-demo-feedback"
                role="status"
                aria-live="polite"
                data-correct={picked !== null ? (isCorrect ? "true" : "false") : undefined}
            >
                {picked !== null
                    ? isCorrect
                        ? `Bien joué ! ${demo.explanation}`
                        : `Non : ${demo.cards[picked].label} ne remporte pas ce pli. ${winning ? `${winning.label} gagne : ` : ""}${demo.explanation}`
                    : "Clique sur une carte pour tester le cycle des personnages."}
            </p>
        </div>
    );
}

export function TutorialDemo({ demo }: { demo: TutorialDemoData }) {
    if (demo.kind === "bomb-syllable") return <BombSyllableDemoView demo={demo} />;
    if (demo.kind === "atelier-ingredient") return <AtelierIngredientDemoView demo={demo} />;
    if (demo.kind === "skull-trick") return <SkullTrickDemoView demo={demo} />;
    return <GuesserPinDemoView demo={demo} />;
}

export function TutorialScene({ scene }: { scene: TutorialSceneId }) {
    return <SceneArt scene={scene} />;
}
