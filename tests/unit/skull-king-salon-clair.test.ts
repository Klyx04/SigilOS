import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    SKULL_KING_CANNONBALL_NOTE,
    SKULL_KING_OPTION_COPY,
    SKULL_KING_SCORING_COPY,
    SKULL_KING_TEMPO_HINT,
    describeSkullKingConfig,
    describeSkullKingTempo,
} from "@/lib/games/skull-king/lobby-copy";
import {
    SKULL_KING_PRESETS,
    type SkullKingLobbyPlayerMessage,
    type SkullKingStateMessage,
} from "@/lib/games/skull-king/protocol";
import type { SkullKingConfig } from "@/lib/games/skull-king/types";
import {
    SkullKingLobbyRoom,
    SkullKingRoomBrowser,
} from "@/components/games/skull-king/SkullKingLobby";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");

/** Décode les entités HTML produites par React pour comparer le texte lisible. */
function textOf(html: string): string {
    return html
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">");
}

const CLASSIC_CONFIG: SkullKingConfig = {
    includeAdvanced: false,
    includeExtension: false,
    scoringMode: "classic",
    cannonball: false,
    piratePowers: false,
};

function samplePlayers(hostIds: { host: string; guest: string }): SkullKingLobbyPlayerMessage[] {
    return [
        {
            id: hostIds.host,
            name: "Capitaine",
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
            id: hostIds.guest,
            name: "Mousse",
            avatar: null,
            isBot: false,
            botLevel: null,
            ready: true,
            connected: true,
            isHost: false,
            absent: false,
            left: false,
        },
    ];
}

function sampleLobbyState(isHost: boolean): SkullKingStateMessage {
    const ids = { host: "u-host", guest: "u-guest" };
    return {
        roomId: "SK-SALON1",
        status: "LOBBY",
        view: null,
        lobby: {
            hostUserId: ids.host,
            players: samplePlayers(ids),
            spectators: 0,
            config: { ...CLASSIC_CONFIG },
            tempo: "normal",
            maxPlayers: 8,
            canStart: true,
            you: {
                userId: isHost ? ids.host : ids.guest,
                isHost,
                isSpectator: false,
                playerId: isHost ? ids.host : ids.guest,
                ready: true,
            },
        },
        timer: null,
        scoreConfirmations: [],
        serverTime: 1_700_000_000_000,
    };
}

function renderBrowser(draftConfig: SkullKingConfig = CLASSIC_CONFIG): string {
    return textOf(
        renderToStaticMarkup(
            React.createElement(SkullKingRoomBrowser, {
                roomList: [],
                activeRoom: null,
                connected: true,
                busy: false,
                draftConfig,
                presetId: "classique",
                onPresetSelect: () => undefined,
                onDraftConfigChange: () => undefined,
                onCreate: () => undefined,
                onJoin: () => undefined,
                onList: () => undefined,
            }),
        ),
    );
}

function renderLobby(isHost: boolean): string {
    return textOf(
        renderToStaticMarkup(
            React.createElement(SkullKingLobbyRoom, {
                state: sampleLobbyState(isHost),
                guildId: "g-1",
                busy: false,
                copied: false,
                linkCopied: false,
                onCopyCode: () => undefined,
                onCopyLink: () => undefined,
                onConfigUpdate: () => undefined,
                onTempoChange: () => undefined,
                onReady: () => undefined,
                onAddBot: () => undefined,
                onRemoveBot: () => undefined,
                onKick: () => undefined,
                onStart: () => undefined,
                onLeave: () => undefined,
            }),
        ),
    );
}

describe("Skull King — Salon clair : textes des options", () => {
    it("chaque option a un libellé et une explication en nos mots, sans « Extension Pack 2025 »", () => {
        expect(SKULL_KING_OPTION_COPY.includeExtension.label).toContain("Cartes légendaires");
        expect(SKULL_KING_OPTION_COPY.includeExtension.label).not.toContain("Extension Pack");
        for (const copy of Object.values(SKULL_KING_OPTION_COPY)) {
            expect(copy.label.length).toBeGreaterThan(2);
            expect(copy.help.length).toBeGreaterThan(30);
        }
        expect(SKULL_KING_SCORING_COPY.classic.help).toContain("20 points par pli");
        expect(SKULL_KING_SCORING_COPY.rascal.help).toContain("10 points par pli");
        expect(SKULL_KING_OPTION_COPY.includeAdvanced.help).toContain("Kraken");
        expect(SKULL_KING_OPTION_COPY.includeExtension.help).toContain("La Tisseuse");
        expect(SKULL_KING_OPTION_COPY.piratePowers.help).toContain("La Marmitaine");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("Grapeshot");
        expect(SKULL_KING_OPTION_COPY.cannonball.help).toContain("Cannonball");
        expect(SKULL_KING_CANNONBALL_NOTE).toContain("Rascal");
        expect(SKULL_KING_TEMPO_HINT).toContain("chrono");
        expect(SKULL_KING_TEMPO_HINT).toContain("réserve");
    });

    it("les presets parlent de cartes légendaires, plus de Extension Pack 2025", () => {
        const legende = SKULL_KING_PRESETS.find((preset) => preset.id === "legende");
        expect(legende).toBeDefined();
        expect(legende?.description).toContain("légendaires");
        expect(legende?.description).not.toContain("Extension Pack");
        const lobbySource = read("src/components/games/skull-king/SkullKingLobby.tsx");
        expect(lobbySource).not.toContain("Extension Pack 2025");
    });

    it("décrit les chronos de chaque rythme et le récapitulatif d'une config", () => {
        expect(describeSkullKingTempo("normal")).toBe(
            "Mise 30 s · Carte 20 s + réserve 30 s · Pouvoirs 20 s · Scores 20 s.",
        );
        expect(describeSkullKingTempo("tranquille")).toContain("Mise 60 s");
        expect(describeSkullKingTempo("tranquille")).toContain("Carte 40 s");
        expect(describeSkullKingTempo("rapide")).toContain("Mise 18 s");
        expect(describeSkullKingTempo("rapide")).toContain("réserve 18 s");

        const rows = describeSkullKingConfig({
            includeAdvanced: true,
            includeExtension: true,
            scoringMode: "rascal",
            cannonball: true,
            piratePowers: true,
        });
        const byLabel = new Map(rows.map((row) => [row.label, row.value]));
        expect(byLabel.get("Cartes")).toContain("93 cartes");
        expect(byLabel.get("Score")).toContain("Cannonball / Grapeshot");
        expect(byLabel.get("Pouvoirs des pirates")).toBe("Activés");
    });
});

describe("Skull King — Salon clair : création et lobby", () => {
    it("la création de salon explique chaque option et n'emploie plus le nom officiel de l'extension", () => {
        const html = renderBrowser();
        expect(html).not.toContain("Extension Pack");
        for (const copy of Object.values(SKULL_KING_OPTION_COPY)) {
            expect(html).toContain(copy.label);
            expect(html).toContain(copy.help);
        }
        expect(html).toContain(SKULL_KING_SCORING_COPY.classic.help);
        expect(html).toContain(SKULL_KING_SCORING_COPY.rascal.label);
        expect(html).toContain(SKULL_KING_CANNONBALL_NOTE);
        expect(html).toContain("70 cartes · Classique · sans pouvoirs");
    });

    it("le lobby hôte montre un récapitulatif et un bouton pour modifier, pas le formulaire complet", () => {
        const html = renderLobby(true);
        expect(html).toContain("Réglages de la partie");
        expect(html).toContain("Modifier les réglages");
        expect(html).toContain("70 cartes (base)");
        expect(html).toContain("Pouvoirs des pirates");
        expect(html).toContain("Rythme des chronos");
        expect(html).toContain(describeSkullKingTempo("normal"));
        expect(html).toContain(SKULL_KING_TEMPO_HINT);
        expect(html).not.toContain("da-sk-presets");
        expect(html).not.toContain("Choisis ton cap");
        expect(html).not.toContain("Extension Pack");
    });

    it("le lobby invité montre le même récapitulatif sans bouton de modification", () => {
        const html = renderLobby(false);
        expect(html).toContain("Réglages de la partie");
        expect(html).toContain("70 cartes (base)");
        expect(html).toContain(describeSkullKingTempo("normal"));
        expect(html).not.toContain("Modifier les réglages");
        expect(html).not.toContain("da-sk-presets");
    });

    it("le composant branche la source unique lobby-copy et le repli d'édition", () => {
        const lobby = read("src/components/games/skull-king/SkullKingLobby.tsx");
        for (const needle of [
            "lobby-copy",
            "SKULL_KING_OPTION_COPY",
            "SKULL_KING_SCORING_COPY",
            "describeSkullKingTempo",
            "describeSkullKingConfig",
            "Modifier les réglages",
        ]) {
            expect(lobby, needle).toContain(needle);
        }
    });
});
