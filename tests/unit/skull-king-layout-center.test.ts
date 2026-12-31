import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SkullKingTable } from "@/components/games/skull-king/SkullKingTable";
import type { PlayerView } from "@/lib/games/skull-king/view";
import type { SkullKingLobbyPlayerMessage } from "@/lib/games/skull-king/protocol";

const css = readFileSync(resolve(process.cwd(), "src/app/da-wakfu.css"), "utf8");

function view(): PlayerView {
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
        cardsDealt: 1,
        roundLeaderSeat: 0,
        turnSeat: 0,
        bidsRevealed: true,
        drawPileCount: 66,
        discardPileCount: 0,
        self: {
            id: "p1",
            name: "Wylan",
            seat: 0,
            isBot: false,
            handCount: 1,
            hand: ["G12"],
            bid: 0,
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
                name: "Wylan",
                seat: 0,
                isBot: false,
                handCount: 1,
                bid: 0,
                bidSubmitted: true,
                tricksWon: 0,
                score: 0,
                hasForcedCard: false,
                rascalBet: null,
                stance: null,
            },
            {
                id: "p2",
                name: "Amiral",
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

const LOBBY: SkullKingLobbyPlayerMessage[] = [
    {
        id: "p1",
        name: "Wylan",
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
        id: "p2",
        name: "Amiral",
        avatar: null,
        isBot: true,
        botLevel: "amiral",
        ready: true,
        connected: true,
        isHost: false,
        absent: false,
        left: false,
    },
];

describe("Skull King — centre du pli compact et sièges", () => {
    it("n'affiche ni carte décorative ni issue dupliquée sur un pli vide", () => {
        const html = renderToStaticMarkup(
            React.createElement(SkullKingTable, {
                view: view(),
                lobbyPlayers: LOBBY,
                activeSeat: 0,
                lastWinnerTick: 0,
            }),
        );
        expect(html).toContain('data-phase="TRICK_PLAY"');
        expect(html).toContain("Aucune carte posée sur ce pli.");
        expect(html).not.toContain("da-sk-trick-outcome");
        expect(html).toContain("Entame : Wylan");
        expect(html).not.toContain("Wylan entame le pli");
        expect(html).toContain("Bot · Amiral");
    });

    it("masque le centre du pli en mise et empêche les enfants du centre de se comprimer", () => {
        const start = css.indexOf("LE ROI DES CRÂNES — Skull King");
        const end = css.indexOf("Mini-jeux — Sigil-Guesser", start);
        const block = start >= 0 ? css.slice(start, end > start ? end : undefined) : "";
        expect(block).toMatch(
            /\.da-sk-stage-fit\[data-phase="BIDDING"\]\s*>\s*\.da-sk-center[\s\S]*?display:\s*none/,
        );
        expect(block).toMatch(
            /\.da-sk-stage-fit\s*>\s*\.da-sk-center\s*>\s*\*\s*\{[^}]*flex:\s*0 0 auto/,
        );
    });
});
