import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import {
    SkullKingGameEnd,
    SkullKingRoundScore,
} from "@/components/games/skull-king/SkullKingScore";
import { SkullKingAbilityPrompt } from "@/components/games/skull-king/SkullKingAbilityPrompt";
import type {
    AbilityPrompt,
    PiratePower,
    RoundScoreBreakdown,
    SkullKingConfig,
} from "@/lib/games/skull-king";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { SkullKingLobbyPlayerMessage } from "@/lib/games/skull-king/protocol";

const CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

const LOBBY_PLAYERS: SkullKingLobbyPlayerMessage[] = [
    {
        id: "p1",
        name: "Alice",
        avatar: null,
        isBot: false,
        botLevel: null,
        ready: true,
        connected: true,
        isHost: true,
        absent: false,
        left: false,
    },
    {
        id: "bot-1",
        name: "Mousse",
        avatar: null,
        isBot: true,
        botLevel: "mousse",
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
    },
];

function sampleView(overrides: Partial<PlayerView> = {}): PlayerView {
    return {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: { ...CONFIG },
        hostPlayerId: "p1",
        round: 2,
        totalRounds: 10,
        cardsDealt: 3,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 60,
        discardPileCount: 4,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 2,
            hand: ["G01", "Y02"],
            bid: 1,
            bidSubmitted: true,
            tricksWon: 0,
            score: 20,
            hasForcedCard: false,
            forcedCard: null,
            rascalBet: null,
            stance: null,
            stanceChosen: false,
            peekedCards: null,
        },
        players: [
            {
                id: "p1",
                name: "Alice",
                seat: 0,
                isBot: false,
                handCount: 2,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 20,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "bot-1",
                name: "Mousse",
                seat: 1,
                isBot: true,
                handCount: 2,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
        ],
        ghost: null,
        trick: {
            index: 1,
            leaderSeat: 0,
            plays: [{ seat: 1, cardId: "G02", isExtraVolley: false }],
            demandedSuit: "G",
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        },
        roundTricks: [],
        lastResolution: null,
        pendingAbility: null,
        roundScore: null,
        roundHistory: [],
        winnerSeats: null,
        winnerIds: null,
        ...overrides,
    };
}

function breakdown(
    seat: number,
    overrides: Partial<RoundScoreBreakdown> = {},
): RoundScoreBreakdown {
    return {
        round: 1,
        seat,
        bid: 1,
        tricksWon: 1,
        cardsDealt: 1,
        scoringMode: "classic",
        stance: "grapeshot",
        outcome: "exact",
        base: 20,
        bonusLines: [],
        bonusTotal: 0,
        sideBet: 0,
        total: 20,
        ...overrides,
    };
}

function rootTag(html: string): string {
    // React 19 peut préfixer le rendu par des balises <link> de préchargement.
    const tag = html.match(/<div\b[^>]*>/)?.[0];
    if (!tag) throw new Error("Balise racine absente du rendu");
    return tag;
}

function expectRootHooks(html: string, classes: string[], dataSheet?: string): void {
    const tag = rootTag(html);
    const classAttr = tag.match(/\bclass="([^"]*)"/)?.[1] ?? "";
    const rootClasses = new Set(classAttr.split(/\s+/).filter(Boolean));
    for (const cls of classes) {
        expect(rootClasses.has(cls), `classe « ${cls} » absente de « ${classAttr} »`).toBe(
            true,
        );
    }
    if (dataSheet !== undefined) {
        expect(tag).toContain(`data-sheet="${dataSheet}"`);
    }
}

function textOutsideTags(markup: string): string {
    let text = "";
    let inTag = false;
    for (const char of markup) {
        if (char === "<") {
            inTag = true;
        } else if (char === ">") {
            inTag = false;
        } else if (!inTag) {
            text += char;
        }
    }
    return text;
}

function buttons(html: string): Array<{ attrs: string; text: string }> {
    return [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
        attrs: match[1],
        text: textOutsideTags(match[2])
            .replace(/&#x27;|&apos;/g, "'")
            .replace(/&amp;/g, "&")
            .trim(),
    }));
}

function decodeHtml(value: string): string {
    return value
        .replace(/&#x27;|&apos;/g, "'")
        .replace(/&amp;/g, "&");
}

function expectAccessibleButtons(html: string, expectedLabels: string[]): void {
    const rendered = buttons(html);
    expect(rendered.length).toBeGreaterThan(0);
    for (const button of rendered) {
        const labelled = /aria-label="[^"]+"/.test(button.attrs);
        expect(labelled || button.text.length > 0, "bouton sans nom accessible").toBe(true);
    }
    for (const label of expectedLabels) {
        expect(
            rendered.some((button) => button.text === label || button.attrs.includes(label)),
            `bouton « ${label} » absent`,
        ).toBe(true);
    }
}

function renderAbility(prompt: AbilityPrompt, view: PlayerView = sampleView()): string {
    return renderToStaticMarkup(
        React.createElement(SkullKingAbilityPrompt, {
            view,
            prompt,
            busy: false,
            onAction: () => undefined,
        }),
    );
}

describe("Le Roi des Crânes — table lisible et panneaux en surcouche", () => {
    it("la table porte les hooks de cadrage compact sans perdre sièges, centre ni textes clés", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: sampleView(),
                lobbyPlayers: LOBBY_PLAYERS,
                activeSeat: 0,
                lastWinnerTick: 1,
            }),
        );

        expectRootHooks(html, ["da-sk-stage", "da-sk-stage-fit"]);
        expect(rootTag(html)).toContain('data-round="2"');
        expect(html).toContain('aria-label="Adversaires autour de la table"');
        expect(html).toContain('aria-label="Ton siège"');
        expect(html).toContain("da-sk-seats");
        expect(html).toContain("da-sk-center");
        expect(html).toContain("Pli 2");
        expect(html).toContain("Couleur demandée : Vert (Feuille de Vieux Grokoko)");
        expect(html).toContain("Pioche 60");
        expect(html).toContain("Défausse 4");
        expect(html).toContain("Alice");
        expect(html).toContain("Mousse");
        expect(html).toContain("À jouer");
        expect(html).toContain("Mise 1");
        expect(html).toContain("0 pli");
        expect(html).toContain("2 cartes");
        expect(html).toContain('data-origin="seat"');
    });

    it("le score de manche expose da-sk-sheet, garde le bouton continuer et la liste des scores", () => {
        const view = sampleView({
            phase: "ROUND_SCORING",
            turnSeat: null,
            round: 1,
            cardsDealt: 1,
            roundScore: [
                breakdown(0, {
                    bonusLines: [{ kind: "fourteenStandard", points: 20 }],
                }),
                breakdown(1, { bid: 0, tricksWon: 1, outcome: "miss", total: -10 }),
            ],
        });
        const html = renderToStaticMarkup(
            React.createElement(SkullKingRoundScore, {
                view,
                lobbyPlayers: LOBBY_PLAYERS,
                scoreConfirmations: ["bot-1"],
                busy: false,
                canAct: true,
                onContinue: () => undefined,
            }),
        );

        expectRootHooks(html, ["da-sk-score-panel", "da-sk-sheet"], "score");
        expect(html).toContain('class="da-sk-score-list"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain('role="status"');
        expect(html).toContain("Score de la manche 1");
        expect(html).toContain("Alice");
        expect(html).toContain("Mousse");
        expect(html).toContain("14 couleur capturé");
        expect(html).toContain("Confirmations 1/2");
        expect(html).toContain("En attente de : Alice");
        expectAccessibleButtons(html, ["Manche suivante"]);
    });

    it("la fin de partie expose da-sk-sheet et conserve classement et actions", () => {
        const view = sampleView({
            phase: "GAME_END",
            turnSeat: null,
            round: 10,
            roundScore: null,
            winnerSeats: [0],
            winnerIds: ["p1"],
        });
        const html = renderToStaticMarkup(
            React.createElement(SkullKingGameEnd, {
                view,
                lobbyPlayers: LOBBY_PLAYERS,
                guildId: "g-1",
                isHost: true,
                isSpectator: false,
                busy: false,
                onRematch: () => undefined,
                onLeave: () => undefined,
            }),
        );

        expectRootHooks(html, ["da-sk-end-panel", "da-sk-sheet"], "end");
        expect(html).toContain('class="da-sk-ranking"');
        expect(html).toContain('aria-live="polite"');
        expect(html).toContain("Alice remporte la partie !");
        expect(html).toContain("10 manches");
        expect(html).toContain('href="/dashboard/g-1/mini-jeux"');
        expect(html).toContain("Retour à l&#x27;Arène");
        expectAccessibleButtons(html, ["Rejouer", "Quitter le salon"]);
    });

    it("chaque pouvoir proposé porte les hooks de panneau et des boutons accessibles", () => {
        const powers: Array<{ power: PiratePower; label: string }> = [
            { power: "rosie", label: "Jack Martel" },
            { power: "bendt", label: "Pilpoil" },
            { power: "rascal", label: "Gros Bob" },
            { power: "juanita", label: "Nomoon" },
            { power: "harry", label: "L'Égorgeur" },
            { power: "mary", label: "Mamie Voudou" },
        ];
        for (const { power, label } of powers) {
            const html = renderAbility({
                kind: "offer",
                playerId: 0,
                sourceCardId: "P_ROSIE",
                power,
            });
            expectRootHooks(html, ["da-sk-ability", "da-sk-sheet"], "ability");
            expect(html).toContain("Pouvoir de pirate");
            expect(decodeHtml(html)).toContain(label);
            expectAccessibleButtons(html, ["Activer le pouvoir", "Passer"]);
        }
    });

    it("le Second du Roi expose les hooks et les pouvoirs copiés accessibles", () => {
        const html = renderAbility({
            kind: "firstMate",
            playerId: 0,
            sourceCardId: "X_FIRST_MATE",
            available: [{ cardId: "P_ROSIE", power: "rosie" }],
        });
        expectRootHooks(html, ["da-sk-ability", "da-sk-sheet"], "ability");
        expect(html).toContain("Copie un pouvoir capturé");
        expect(html).toContain("Jack Martel");
        expectAccessibleButtons(html, [
            "Jack Martel — désigner l'entameur du prochain pli",
            "Passer",
        ]);
    });

    it("les autres branches de pouvoir portent toutes da-sk-sheet et leurs actions", () => {
        const view = sampleView({ phase: "ABILITY_PENDING" });
        const cases: Array<{ prompt: AbilityPrompt; title: string; labels: string[] }> = [
            {
                prompt: {
                    kind: "rosieLeader",
                    playerId: 0,
                    sourceCardId: "P_ROSIE",
                    options: [0, 1],
                },
                title: "Qui entame le prochain pli ?",
                labels: ["Alice (toi)", "Mousse"],
            },
            {
                prompt: {
                    kind: "bendtDiscard",
                    playerId: 0,
                    sourceCardId: "P_BENDT",
                    drawn: ["G01", "Y02"],
                    mustDiscard: 2,
                },
                title: "Défausse 2 cartes",
                labels: ["Défausser ces cartes"],
            },
            {
                prompt: {
                    kind: "rascalBet",
                    playerId: 0,
                    sourceCardId: "P_RASCAL",
                },
                title: "Pari de Gros Bob",
                labels: ["Ne rien parier", "Parier 10 points", "Parier 20 points"],
            },
            {
                prompt: {
                    kind: "juanitaPeek",
                    playerId: 0,
                    sourceCardId: "P_JUANITA",
                },
                title: "Regarder la pioche non distribuée",
                labels: ["Regarder la pioche"],
            },
            {
                prompt: {
                    kind: "harryBid",
                    playerId: 0,
                    sourceCardId: "P_HARRY",
                },
                title: "Ajuster la mise de Alice",
                labels: ["Baisser à 0", "Garder 1", "Augmenter à 2"],
            },
            {
                prompt: {
                    kind: "maryTarget",
                    playerId: 0,
                    sourceCardId: "P_MARY",
                    options: [0, 1],
                },
                title: "Forcer une carte au prochain pli",
                labels: ["Alice", "Mousse"],
            },
            {
                prompt: {
                    kind: "walkPlankTarget",
                    playerId: 0,
                    sourceCardId: "X_WALK_PLANK",
                    options: ["P_ROSIE"],
                },
                title: "Retirer le Pirate du pli",
                labels: ["Retirer Jack Martel"],
            },
        ];

        for (const { prompt, title, labels } of cases) {
            const html = renderAbility(prompt, view);
            expectRootHooks(html, ["da-sk-ability", "da-sk-sheet"], "ability");
            expect(html, prompt.kind).toContain(title);
            expectAccessibleButtons(html, labels);
        }

        const bendtHtml = renderAbility(cases[1].prompt, view);
        expect(bendtHtml).toContain('aria-label="Cartes à défausser"');
        expect(bendtHtml).toContain('aria-pressed="false"');
        expect(bendtHtml).toContain('aria-label="Feuille de Vieux Grokoko');

        const plankHtml = renderAbility(cases[6].prompt, view);
        expect(plankHtml).toContain('aria-label="Pirates du pli"');
        expect(plankHtml).toContain('aria-label="Retirer ');
    });
});
