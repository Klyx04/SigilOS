import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { suitNameFr } from "@/lib/games/skull-king/catalog";
import {
    bidSubmitLabel,
    isBidConfirmEnabled,
    seatGridColumns,
    shouldConfirmLeave,
} from "@/lib/games/skull-king/ui";
import type { PlayerView, TrickRecordView } from "@/lib/games/skull-king/view";
import { cardAssetUrl, cardBackUrl } from "@/lib/games/skull-king/protocol";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import {
    SkullKingCardBack,
    SkullKingCardFace,
    cardBackPreloadUrls,
    cardPreloadUrlsForHand,
    preloadImages,
} from "@/components/games/skull-king/SkullKingCard";
import { SkullKingLeaveDialog } from "@/components/games/skull-king/SkullKingLeaveDialog";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function sampleView(): PlayerView {
    return {
        ruleVersion: "2024.1",
        version: 4,
        phase: "TRICK_PLAY",
        config: {
            includeAdvanced: false,
            includeExtension: false,
            scoringMode: "classic",
            cannonball: false,
            piratePowers: false,
        },
        hostPlayerId: "p1",
        round: 1,
        totalRounds: 10,
        cardsDealt: 2,
        roundLeaderSeat: 0,
        turnSeat: 1,
        bidsRevealed: true,
        drawPileCount: 66,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Alice",
            seat: 0,
            isBot: false,
            handCount: 1,
            hand: ["G01"],
            bid: 1,
            bidSubmitted: true,
            tricksWon: 0,
            score: 0,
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
                handCount: 1,
                bid: 1,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "p2",
                name: "Mousse",
                seat: 1,
                isBot: true,
                handCount: 1,
                bid: 0,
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
            index: 0,
            leaderSeat: 0,
            plays: [],
            demandedSuit: null,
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
    };
}

function resolution(overrides: Partial<TrickRecordView> = {}): TrickRecordView {
    return {
        trickIndex: 0,
        leaderSeat: 0,
        plays: [
            { seat: 0, cardId: "K14", isExtraVolley: false, removed: null },
            { seat: 1, cardId: "G02", isExtraVolley: false, removed: null },
        ],
        winnerSeat: 0,
        winningPlayIndex: 0,
        destroyed: false,
        discarded: false,
        nextLeaderSeat: 0,
        davySeat: null,
        davyDestroyedCardIds: [],
        removedPirateCardIds: [],
        activeCreature: null,
        lootAlliances: [],
        volleyOwnerSeat: null,
        ...overrides,
    };
}

function renderTable(view: PlayerView): string {
    return renderToStaticMarkup(
        React.createElement(SkullKingTable, {
            view,
            lobbyPlayers: [],
            activeSeat: view.turnSeat,
            lastWinnerTick: 1,
        }),
    );
}

describe("Le Roi des Crânes — noms des couleurs", () => {
    it("traduit chaque couleur en son nom français lisible", () => {
        expect(suitNameFr("G")).toBe("Feuille de Vieux Grokoko");
        expect(suitNameFr("Y")).toBe("Pulpe de Nodkoko");
        expect(suitNameFr("B")).toBe("Carte de Moon");
        expect(suitNameFr("K")).toBe("Pavillon du Chouque");
    });

    it("retombe sur un libellé sûr sans jamais exposer une lettre brute", () => {
        for (const invalid of ["Z", "", "Y ", null, undefined, 42]) {
            const label = suitNameFr(invalid as unknown as "Y");
            expect(label).toBe("Couleur inconnue");
            expect(label).not.toMatch(/^[GYBK]$/);
        }
    });
});

describe("Le Roi des Crânes — dernier pli résolu affiché", () => {
    it("affiche le nouveau pli vide avec son entameur au lieu de rester bloqué sur le dernier pli", () => {
        const view = sampleView();
        view.trick = {
            index: 1,
            leaderSeat: 1,
            plays: [],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };
        view.lastResolution = resolution();

        const html = renderTable(view);
        expect(html).toContain("Pli 2");
        expect(html).toContain("Mousse entame le pli");
        expect(html).toContain("Aucune carte posée sur ce pli.");
        expect(html).not.toContain("Dernier pli (Pli 1)");
        expect(html).not.toContain("Pli remporté par Alice");
        expect(html).not.toContain("/assets/games/skull-king/cards/v1/K14-420.webp");
        expect(html).not.toContain('data-resolved="true"');
    });

    it("quand le joueur mène le nouveau pli vide, affiche « À toi d'entamer le pli. »", () => {
        const view = sampleView();
        view.trick = {
            index: 1,
            leaderSeat: 0,
            plays: [],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };
        view.lastResolution = resolution();

        const html = renderTable(view);
        expect(html).toContain("Pli 2");
        expect(html).toContain("Alice entame le pli");
        expect(html).toMatch(/À toi d(?:&#x27;|')entamer le pli\./);
        expect(html).toContain("Aucune carte posée sur ce pli.");
        expect(html).not.toContain("Dernier pli (Pli 1)");
    });

    it("bascule sur le pli courant dès qu'une carte y est posée", () => {
        const view = sampleView();
        view.trick = {
            index: 1,
            leaderSeat: 1,
            plays: [{ seat: 1, cardId: "G03", isExtraVolley: false }],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };
        view.lastResolution = resolution();

        const html = renderTable(view);
        expect(html).toContain("Pli 2");
        expect(html).toContain("/assets/games/skull-king/cards/v1/G03-420.webp");
        expect(html).not.toContain("Dernier pli (Pli 1)");
        expect(html).not.toContain("/assets/games/skull-king/cards/v1/K14-420.webp");
        expect(html).not.toContain("Pli remporté par Alice");
    });

    it("conserve le dernier pli à la résolution, au score et en fin de partie", () => {
        const view = sampleView();
        view.trick = null;
        view.phase = "ROUND_SCORING";
        view.lastResolution = resolution();

        const html = renderTable(view);
        expect(html).toContain("Dernier pli (Pli 1)");
        expect(html).toContain("Pli remporté par Alice");
        expect(html).toContain("/assets/games/skull-king/cards/v1/K14-420.webp");
    });

    it("affiche les issues détruit et écarté du dernier pli", () => {
        const destroyedView = sampleView();
        destroyedView.trick = null;
        destroyedView.lastResolution = resolution({
            destroyed: true,
            winnerSeat: null,
            winningPlayIndex: null,
            plays: [{ seat: 0, cardId: "X_KRAKEN", isExtraVolley: false, removed: null }],
        });
        expect(renderTable(destroyedView)).toContain("Pli détruit par la Tortue Colossale de Moon");

        const discardedView = sampleView();
        discardedView.trick = null;
        discardedView.lastResolution = resolution({
            discarded: true,
            winnerSeat: null,
            winningPlayIndex: null,
        });
        expect(renderTable(discardedView)).toContain("Pli écarté");
    });

    it("garde le message d'entame au premier pli d'une manche sans résolution précédente", () => {
        const view = sampleView();
        view.trick = {
            index: 0,
            leaderSeat: 0,
            plays: [],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };
        view.lastResolution = null;

        const html = renderTable(view);
        expect(html).toContain("Pli 1");
        expect(html).toContain("Alice entame le pli");
        expect(html).toContain("Aucune carte posée sur ce pli.");
        expect(html).not.toContain("Dernier pli");
    });

    it("affiche les noms des couleurs demandées et déclarées, jamais la lettre brute", () => {
        const view = sampleView();
        view.trick = {
            index: 0,
            leaderSeat: 0,
            plays: [
                { seat: 0, cardId: "X_WILD15", wildSuit: "G", isExtraVolley: false },
                { seat: 1, cardId: "Y07", isExtraVolley: false },
            ],
            demandedSuit: "Y",
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };

        const html = renderTable(view);
        expect(html).toContain("Couleur demandée : Jaune (Pulpe de Nodkoko)");
        expect(html).toContain("Couleur : Vert (Feuille de Vieux Grokoko)");
        expect(html).toContain('data-suit="Y"');
        expect(html).toContain('data-suit="G"');
        expect(html).not.toMatch(/Couleur demandée : [GYBK]\b/);
        expect(html).not.toMatch(/Couleur : [GYBK]\b/);
    });
});

describe("Le Roi des Crânes — mise sans valeur par défaut", () => {
    it("n'autorise la validation qu'après un choix explicite", () => {
        expect(bidSubmitLabel(null)).toBe("Choisis ta mise");
        expect(bidSubmitLabel(0)).toBe("Valider la mise 0");
        expect(bidSubmitLabel(3)).toBe("Valider la mise 3");
        expect(isBidConfirmEnabled(null, false)).toBe(false);
        expect(isBidConfirmEnabled(null, true)).toBe(false);
        expect(isBidConfirmEnabled(0, false)).toBe(true);
        expect(isBidConfirmEnabled(2, true)).toBe(false);
    });

    it("le composant part sans sélection, se réinitialise et garde le garde-fou à la soumission", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(game).toContain("useState<number | null>(null)");
        expect(game).not.toMatch(/\[bidValue,\s*setBidValue\]\s*=\s*useState(?:<number>)?\(0\)/);
        expect(game).toMatch(/setBidValue\(null\)/);
        // La grille de mise vit dans la modale dédiée (v4) : mêmes garanties.
        const bidModal = codeOnly(
            read("src/components/games/skull-king/SkullKingBiddingModal.tsx"),
        );
        expect(bidModal).toMatch(/aria-pressed=\{bidValue === value\}/);
        expect(bidModal).toContain("bidSubmitLabel(bidValue)");
        expect(bidModal).toContain("isBidConfirmEnabled(bidValue, pending)");
        expect(game).toMatch(/if \(!view \|\| pending \|\| bidValue === null\) return;/);
    });
});

describe("Le Roi des Crânes — confirmation avant de quitter", () => {
    it("ne demande confirmation qu'en partie hors écran de fin", () => {
        expect(shouldConfirmLeave("IN_GAME", "TRICK_PLAY")).toBe(true);
        expect(shouldConfirmLeave("IN_GAME", "BIDDING")).toBe(true);
        expect(shouldConfirmLeave("IN_GAME", "ROUND_SCORING")).toBe(true);
        expect(shouldConfirmLeave("IN_GAME", "GAME_END")).toBe(false);
        expect(shouldConfirmLeave("LOBBY", "BIDDING")).toBe(false);
        expect(shouldConfirmLeave(null, "TRICK_PLAY")).toBe(false);
    });

    it("rend une modale accessible qui prévient de l'abandon du siège", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingLeaveDialog, {
                open: true,
                busy: false,
                onCancel: () => undefined,
                onConfirm: () => undefined,
            }),
        );
        expect(html).toContain('role="dialog"');
        expect(html).toContain('aria-modal="true"');
        expect(html).toContain("aria-labelledby");
        expect(html).toContain("aria-describedby");
        expect(html).toContain("Quitter la partie ?");
        expect(html.toLowerCase()).toContain("en cours");
        expect(html.toLowerCase()).toContain("bot");
        expect(html).toContain("Rester à la table");
        expect(html).toContain("Quitter la partie");
        expect(renderToStaticMarkup(
            React.createElement(SkullKingLeaveDialog, {
                open: false,
                busy: false,
                onCancel: () => undefined,
                onConfirm: () => undefined,
            }),
        )).toBe("");
    });

    it("n'émet room:leave qu'après confirmation et laisse le lobby direct", () => {
        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(game).toContain("SkullKingLeaveDialog");
        expect(game).toContain("shouldConfirmLeave(state?.status, view?.phase)");
        expect(game).toContain("setLeaveConfirmOpen(true)");
        expect(game).toContain("onConfirm={handleLeave}");
        expect(game).toContain("onLeave={handleLeave}");
        expect(game.match(/"skullking:room:leave"/g) ?? []).toHaveLength(1);
    });
});

describe("Le Roi des Crânes — préchargement des cartes", () => {
    it("précharge le dos et la main en 280 et 420 sans télécharger tout le catalogue", () => {
        const handUrls = cardPreloadUrlsForHand(["G01", "X_SKULL_KING", "G01"]);
        expect(handUrls).toEqual([
            cardAssetUrl("G01", 280),
            cardAssetUrl("G01", 420),
            cardAssetUrl("X_SKULL_KING", 280),
            cardAssetUrl("X_SKULL_KING", 420),
        ]);
        expect(cardBackPreloadUrls()).toEqual([cardBackUrl(280)]);
        expect(cardPreloadUrlsForHand([])).toEqual([]);
        expect(handUrls.every((url) => url.startsWith("/assets/games/skull-king/cards/v1/"))).toBe(true);
        expect(handUrls.some((url) => url.includes("card-back"))).toBe(false);
    });

    it("utilise les mêmes URLs que les images rendues et injecte un chargeur sans réseau", () => {
        const created: Array<{ decoding: string; src: string }> = [];
        const urls = [...cardBackPreloadUrls(), ...cardPreloadUrlsForHand(["G01"])];
        const count = preloadImages(urls, () => {
            const image = { decoding: "", src: "" };
            created.push(image);
            return image;
        });
        expect(count).toBe(urls.length);
        expect(created.map((image) => image.src)).toEqual(urls);
        expect(created.every((image) => image.decoding === "async")).toBe(true);

        const rendered = renderToStaticMarkup(
            React.createElement(
                React.Fragment,
                null,
                React.createElement(SkullKingCardBack, { size: 280 }),
                React.createElement(SkullKingCardFace, { cardId: "G01", size: 280, loading: "eager" }),
                React.createElement(SkullKingCardFace, { cardId: "G01", size: 420, loading: "eager" }),
            ),
        );
        const renderedSrc = [...rendered.matchAll(/src="([^"]+)"/g)].map((match) => match[1]);
        expect([...new Set(renderedSrc)].sort()).toEqual([...urls].sort());

        expect(preloadImages(urls)).toBe(0);
    });

    it("garde lazy par défaut et rend la main et le pli immédiatement visibles", () => {
        const lazyFace = renderToStaticMarkup(
            React.createElement(SkullKingCardFace, { cardId: "G01", size: 280 }),
        );
        expect(lazyFace).toContain('loading="lazy"');
        expect(lazyFace).toContain('decoding="async"');

        const eagerFace = renderToStaticMarkup(
            React.createElement(SkullKingCardFace, { cardId: "G01", size: 280, loading: "eager" }),
        );
        expect(eagerFace).toContain('loading="eager"');

        const lazyBack = renderToStaticMarkup(
            React.createElement(SkullKingCardBack, { size: 280 }),
        );
        expect(lazyBack).toContain('loading="lazy"');

        const view = sampleView();
        view.trick = {
            index: 0,
            leaderSeat: 0,
            plays: [{ seat: 0, cardId: "G03", isExtraVolley: false }],
            demandedSuit: null,
            suitOpen: false,
            suitLockedFree: false,
            extraVolleySeat: null,
            extraVolleyDone: false,
            skippedSeats: [],
        };
        const html = renderTable(view);
        expect(html).toMatch(/src="[^"]*G03-420\.webp"[^>]*loading="eager"/);

        const game = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(game).toContain("cardBackPreloadUrls");
        expect(game).toContain("cardPreloadUrlsForHand");
        expect(game).toContain("preloadImages");
        expect(game).toMatch(/SkullKingCardFace cardId=\{cardId\} size=\{280\} loading="eager"/);
    });
});

describe("Le Roi des Crânes — disposition de la table", () => {
    it("répartit les sièges adverses en colonnes bornées à deux rangées", () => {
        expect(seatGridColumns(0)).toBe(1);
        expect(seatGridColumns(1)).toBe(1);
        expect(seatGridColumns(2)).toBe(2);
        expect(seatGridColumns(3)).toBe(3);
        expect(seatGridColumns(4)).toBe(4);
        expect(seatGridColumns(5)).toBe(3);
        expect(seatGridColumns(6)).toBe(3);
        expect(seatGridColumns(7)).toBe(4);
        expect(seatGridColumns(8)).toBe(4);
        expect(seatGridColumns(9)).toBe(5);
    });

    it("sort le siège du joueur du conteneur des adversaires et pose les colonnes", () => {
        const view = sampleView();
        const html = renderTable(view);
        expect(html).toContain("da-sk-self");
        expect(html).toContain("da-sk-seats");
        expect(html).toContain("--da-sk-seat-cols:1");
        expect(html).not.toContain("--da-sk-seat-x");
        expect(html).not.toContain("--da-sk-seat-y");
    });

    it("la feuille CSS libère les piles et ne recouvre plus les sièges en absolu", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        const block = css.slice(start);
        const pileRule = block.match(/\[data-da="wakfu"\] \.da-sk-pile \{[^}]*\}/)?.[0] ?? "";
        expect(pileRule).toContain("min-width: 5.2rem");
        expect(pileRule).not.toContain("width: 2.6rem");
        expect(block).toMatch(/\.da-sk-pile \.da-sk-card-img\s*\{[^}]*width:\s*2\.6rem/);
        expect(block).not.toMatch(/\.da-sk-seat\s*\{[^}]*position:\s*absolute/);
        expect(block).toContain(".da-sk-self");
        expect(block).toContain("--da-sk-seat-cols");
    });
});
