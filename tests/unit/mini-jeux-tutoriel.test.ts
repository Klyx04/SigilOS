import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    TUTORIAL_DECKS,
    getTutorialDeck,
    isTutorialGameId,
    type TutorialDeck,
    type TutorialGameId,
} from "@/lib/games/tutorials";
import {
    TUTORIAL_STORAGE_PREFIX,
    markTutorialSeen,
    normalizeTutorialViewerKey,
    readTutorialProgress,
    shouldAutoOpenTutorial,
    tutorialStorageKey,
    writeTutorialProgress,
    type TutorialStorageLike,
} from "@/lib/games/tutorials/progress";
import {
    ARENA_GAMES,
    ARENA_GAME_IDS,
    ARENA_HELP_LABEL,
    getArenaGame,
} from "@/lib/games/arena-registry";
import { ArenaGameCard } from "@/components/games/arena/ArenaGameCard";

const read = (path: string) => readFileSync(path, "utf8");
const codeOnly = (source: string) =>
    source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const HEX_COLOR = /#[0-9a-fA-F]{3,8}\b/;
const EMOJI = /[\p{Extended_Pictographic}\u{fe0f}]/u;

function memoryStorage(): TutorialStorageLike & { values: Map<string, string> } {
    const values = new Map<string, string>();
    return {
        values,
        getItem: (key) => values.get(key) ?? null,
        setItem: (key, value) => {
            values.set(key, value);
        },
    };
}

describe("tutoriels de mini-jeux — decks déclaratifs", () => {
    it("expose exactement les quatre decks attendus, Skull King compris", () => {
        expect(Object.keys(TUTORIAL_DECKS).sort()).toEqual([
            "atelier",
            "bomb",
            "guesser",
            "skullking",
        ]);
        expect(isTutorialGameId("bomb")).toBe(true);
        expect(isTutorialGameId("atelier")).toBe(true);
        expect(isTutorialGameId("guesser")).toBe(true);
        expect(isTutorialGameId("skullking")).toBe(true);
        expect(isTutorialGameId("inconnu")).toBe(false);
        for (const id of ["guesser", "bomb", "atelier", "skullking"] as TutorialGameId[]) {
            const deck = getTutorialDeck(id);
            expect(deck.gameId).toBe(id);
            expect(deck.version).toBeGreaterThanOrEqual(1);
            expect(deck.estimatedSeconds).toBeGreaterThan(0);
            expect(deck.steps.length).toBeGreaterThanOrEqual(5);
            expect(deck.steps.length).toBeLessThanOrEqual(id === "skullking" ? 7 : 6);
            const ids = deck.steps.map((step) => step.id);
            expect(new Set(ids).size).toBe(ids.length);
            for (const step of deck.steps) {
                expect(step.title.trim().length).toBeGreaterThan(3);
                expect(step.body.trim().length).toBeGreaterThan(30);
                expect(step.scene).toBeTruthy();
            }
            const demoSteps = deck.steps.filter((step) => step.kind === "interactive");
            expect(demoSteps.length).toBeGreaterThanOrEqual(1);
            for (const step of demoSteps) expect(step.demo).toBeTruthy();
            expect(JSON.stringify(deck)).not.toMatch(EMOJI);
        }
        const skullDeck = TUTORIAL_DECKS.skullking;
        const skullDemo = skullDeck.steps.find((step) => step.kind === "interactive")?.demo;
        expect(skullDemo).toMatchObject({ kind: "skull-trick" });
        if (skullDemo?.kind === "skull-trick") {
            expect(skullDemo.cards.length).toBeGreaterThanOrEqual(3);
            expect(skullDemo.correctIndex).toBeGreaterThanOrEqual(0);
            expect(skullDemo.correctIndex).toBeLessThan(skullDemo.cards.length);
            expect(skullDemo.cards[skullDemo.correctIndex].cardId).toBe("X_MERMAID_1");
            expect(skullDemo.explanation.toLowerCase()).toContain("sirène");
        }
    });

    it("reste fidèle aux règles réelles de chaque jeu", () => {
        const bomb = JSON.stringify(TUTORIAL_DECKS.bomb).toLowerCase();
        for (const needle of ["syllabe", "mèche", "vie bonus", "alphabet", "mort subite", "panthéon"]) {
            expect(bomb, needle).toContain(needle);
        }
        const atelier = JSON.stringify(TUTORIAL_DECKS.atelier).toLowerCase();
        for (const needle of ["ingrédient masqué", "recette", "250", "1 250", "chrono", "panthéon"]) {
            expect(atelier, needle).toContain(needle);
        }
        const guesser = JSON.stringify(TUTORIAL_DECKS.guesser).toLowerCase();
        for (const needle of ["tuile", "mode spécial", "30 s", "10 s", "salon", "panthéon"]) {
            expect(guesser, needle).toContain(needle);
        }
        const skull = JSON.stringify(TUTORIAL_DECKS.skullking).toLowerCase();
        for (const needle of [
            "mise",
            "atout",
            "sirène",
            "chouque",
            "cycle",
            "tortue colossale",
            "baleine",
            "œuf de kokoko",
            "20",
            "-10",
            "rascal",
            "salon",
        ]) {
            expect(skull, needle).toContain(needle);
        }
    });
});

describe("tutoriels — mémorisation locale versionnée", () => {
    it("construit la clé sigilos:mg-tutorial:v1:<gameId>:<userId|guest|local>", () => {
        expect(TUTORIAL_STORAGE_PREFIX).toBe("sigilos:mg-tutorial:v1");
        expect(tutorialStorageKey("bomb", "user-1")).toBe("sigilos:mg-tutorial:v1:bomb:user-1");
        expect(tutorialStorageKey("guesser", "guest")).toBe("sigilos:mg-tutorial:v1:guesser:guest");
        expect(tutorialStorageKey("atelier", undefined)).toBe("sigilos:mg-tutorial:v1:atelier:local");
        expect(normalizeTutorialViewerKey("  ")).toBe("local");
    });

    it("lit, écrit et versionne sans jamais planter si le stockage manque", () => {
        const storage = memoryStorage();
        expect(readTutorialProgress("bomb", "user-1", storage)).toBeNull();
        expect(shouldAutoOpenTutorial(1, null)).toBe(true);

        const skipped = writeTutorialProgress("bomb", "user-1", 1, "skipped", storage);
        expect(skipped.seenVersion).toBe(1);
        expect(skipped.skippedAt).toBeTruthy();
        expect(skipped.completedAt).toBeUndefined();
        expect(storage.values.has("sigilos:mg-tutorial:v1:bomb:user-1")).toBe(true);

        const progress = readTutorialProgress("bomb", "user-1", storage);
        expect(progress?.seenVersion).toBe(1);
        expect(shouldAutoOpenTutorial(1, progress)).toBe(false);

        // Une nouvelle version du deck repropose le tutoriel.
        expect(shouldAutoOpenTutorial(2, progress)).toBe(true);

        const completed = markTutorialSeen("bomb", "user-1", 2, "completed", storage);
        expect(completed.seenVersion).toBe(2);
        expect(completed.completedAt).toBeTruthy();
        expect(completed.skippedAt).toBe(skipped.skippedAt);

        // Une version antérieure ne rétrograde jamais seenVersion.
        const older = writeTutorialProgress("bomb", "user-1", 1, "skipped", storage);
        expect(older.seenVersion).toBe(2);
    });

    it("ignore un contenu corrompu et silencieusement un stockage en panne", () => {
        const storage = memoryStorage();
        storage.values.set("sigilos:mg-tutorial:v1:atelier:local", "{pas-du-json");
        expect(readTutorialProgress("atelier", null, storage)).toBeNull();
        storage.values.set("sigilos:mg-tutorial:v1:atelier:local", JSON.stringify({ seenVersion: -5 }));
        expect(readTutorialProgress("atelier", null, storage)?.seenVersion).toBe(0);

        const broken: TutorialStorageLike = {
            getItem: () => {
                throw new Error("security error");
            },
            setItem: () => {
                throw new Error("quota");
            },
        };
        expect(readTutorialProgress("guesser", "guest", broken)).toBeNull();
        expect(() => writeTutorialProgress("guesser", "guest", 1, "completed", broken)).not.toThrow();
    });
});

describe("Arène — registre unique et cartes pilotées", () => {
    it("enregistre les quatre jeux avec tutoriel, rôle Panthéon et actions", () => {
        expect(ARENA_GAME_IDS).toEqual(["guesser", "bomb", "skullking", "atelier"]);
        expect(ARENA_HELP_LABEL).toBe("Comment jouer ?");
        for (const id of ARENA_GAME_IDS) {
            const game = getArenaGame(id);
            expect(game).toBeTruthy();
            expect(game?.tutorialGameId).toBe(id);
            expect(game?.actions.length).toBeGreaterThanOrEqual(1);
            expect(game?.ladderRole.length).toBeGreaterThan(2);
        }
        const skullAction = getArenaGame("skullking")?.actions[0];
        expect(getArenaGame("skullking")?.tutorialGameId).toBe("skullking");
        expect(getArenaGame("skullking")?.hasLadder).toBe(false);
        if (skullAction?.kind === "link") {
            expect(skullAction.buildHref("guild-1")).toBe(
                "/dashboard/guild-1/mini-jeux/skull-king",
            );
        }
        expect(getArenaGame("bomb")?.actions[0]).toMatchObject({
            kind: "link",
            buildHref: expect.any(Function),
        });
        const bombAction = getArenaGame("bomb")?.actions[0];
        if (bombAction?.kind === "link") {
            expect(bombAction.buildHref("guild-1")).toBe(
                "/dashboard/guild-1/mini-jeux/sigil-bomb",
            );
        }
        const atelierAction = getArenaGame("atelier")?.actions[0];
        if (atelierAction?.kind === "link") {
            expect(atelierAction.buildHref("guild-1")).toBe(
                "/dashboard/guild-1/mini-jeux/atelier-kerubim",
            );
        }
    });

    it("rend la même carte pour chaque jeu avec un bouton d'aide, même en maintenance", () => {
        for (const game of ARENA_GAMES) {
            const enabledHtml = renderToStaticMarkup(
                React.createElement(ArenaGameCard, {
                    game,
                    enabled: true,
                    guildId: "guild-1",
                    onCreateGuessRoom: () => {},
                    onSoloGuesser: () => {},
                    onOpenTutorial: () => {},
                }),
            );
            expect(enabledHtml).toContain("da-minijeux-arena-card");
            expect(enabledHtml).toContain(game.title.replace(/'/g, "&#x27;"));
            expect(enabledHtml).toContain("Comment jouer ?");
            expect(enabledHtml).toContain(game.badge);
            expect(enabledHtml).toContain(game.ladderRole === "Artisan" ? "Ouvrir l&#x27;Atelier" : "Créer un Salon");
            expect(enabledHtml).not.toContain(HEX_COLOR);

            const disabledHtml = renderToStaticMarkup(
                React.createElement(ArenaGameCard, {
                    game,
                    enabled: false,
                    maintenanceMessage: "Maintenance en cours",
                    guildId: "guild-1",
                    onCreateGuessRoom: () => {},
                    onSoloGuesser: () => {},
                    onOpenTutorial: () => {},
                }),
            );
            expect(disabledHtml).toContain("Maintenance");
            expect(disabledHtml).toContain("Indisponible");
            expect(disabledHtml).toContain("Comment jouer ?");
        }
    });
});

describe("harmonisation — source guards et intégration", () => {
    it("le tutoriel porte accessibilité, clavier, mouvement réduit et portail", () => {
        const source = codeOnly(read("src/components/games/tutorial/MiniGameTutorial.tsx"));
        for (const needle of [
            'role="dialog"',
            'aria-modal="true"',
            "aria-labelledby",
            'aria-live="polite"',
            'event.key === "Escape"',
            'event.key === "ArrowRight"',
            'event.key === "ArrowLeft"',
            'event.key === "Enter"',
            "data-quality",
            "data-reduced",
            "useReducedMotion",
            "createPortal",
            "markTutorialSeen",
        ]) {
            expect(source, needle).toContain(needle);
        }
        const scene = codeOnly(read("src/components/games/tutorial/TutorialScene.tsx"));
        expect(scene).toContain("role=\"status\"");
        expect(scene).toContain("aria-live=\"polite\"");
        for (const file of [
            "src/components/games/tutorial/MiniGameTutorial.tsx",
            "src/components/games/tutorial/TutorialScene.tsx",
            "src/components/games/shell/MiniGameHeader.tsx",
            "src/components/games/shell/MiniGamePrimitives.tsx",
            "src/components/games/arena/ArenaGameCard.tsx",
            "src/components/games/shell/MiniGameShell.tsx",
        ]) {
            const code = codeOnly(read(file));
            expect(code, file).not.toMatch(HEX_COLOR);
            expect(code, file).not.toMatch(EMOJI);
            expect(code, file).not.toContain("backdrop-blur");
        }
    });

    it("intègre le tutoriel dans les 3 jeux et l'Arène, sans localStorage dans les composants publics testés", () => {
        const bomb = codeOnly(read("src/components/bomb/BombGame.tsx"));
        expect(bomb).toContain("MiniGameTutorial");
        expect(bomb).toContain("useMiniGameTutorial");
        expect(bomb).toContain("Comment jouer ?");
        expect(bomb.match(/<BombTutorialModal/g) ?? []).toHaveLength(2);

        for (const path of [
            "src/app/sigil-guesser/_components/PublicGuesserClient.tsx",
            "src/app/sigil-guesser/_components/PublicGuesserRooms.tsx",
        ]) {
            const code = codeOnly(read(path));
            expect(code, path).toContain("Comment jouer ?");
            expect(code, path).toContain("MiniGameTutorial");
            expect(code, path).toContain("useMiniGameTutorial");
            expect(code, path).not.toContain("localStorage");
        }

        const atelier = codeOnly(read("src/components/atelier/AtelierKerubimGame.tsx"));
        expect(atelier).toContain("useMiniGameTutorial");
        expect(atelier).toContain("MiniGameTutorial");
        expect(atelier).toContain("Comment jouer ?");
        expect(atelier).toContain("canAutoOpen: phase === null || phase === \"LOBBY\"");
        expect(atelier).not.toContain("localStorage");

        const skullKing = codeOnly(read("src/components/games/skull-king/SkullKingGame.tsx"));
        expect(skullKing).toContain("useMiniGameTutorial");
        expect(skullKing).toContain("MiniGameTutorial");
        expect(skullKing).toContain('gameId="skullking"');
        expect(skullKing).toContain("Comment jouer ?");
        expect(skullKing).toContain('state.status === "LOBBY"');
        expect(skullKing).toContain("canAutoOpen");
        expect(skullKing).not.toContain("localStorage");

        const map = codeOnly(read("src/components/worldmap/interactive-map-v2.tsx"));
        expect(map).toContain("ARENA_GAMES");
        expect(map).toContain("ArenaGameCard");
        expect(map).toContain("MiniGameTutorial");
        expect(map).toContain("setHelpGameId");
        expect(map).toContain("Comment jouer ?");
    });

    it("le tour de module mentionne les 4 jeux et l'aide sans régression", () => {
        const provider = read("src/components/tour/tour-provider.tsx");
        const start = provider.indexOf("const MINIJEU_STEPS");
        const end = provider.indexOf("const PRESENTATION_STEPS", start);
        const steps = provider.slice(start, end);
        expect(steps).toContain("Sigil-Guesser, Sigil-Bomb, L'Atelier de Kerubim et Le Chouque");
        expect(steps).toContain("quatre épreuves de guilde");
        expect(steps).toContain("Comment jouer ?");
        expect(steps).toContain("minijeu-header");
        expect(steps).toContain("minijeu-board");
        expect(steps).toContain("sidebar-minigames");
    });

    it("les pages de mini-jeux partagent le même cadre responsive sans rounded-b-3xl", () => {
        const shell = codeOnly(read("src/components/games/shell/MiniGamePageShell.tsx"));
        expect(shell).toContain("da-mg-page");
        expect(shell).toContain("100dvh");
        expect(shell).toContain("sm:h-[calc(100dvh-7rem)]");
        expect(shell).toContain("lg:h-[calc(100dvh-8rem)]");
        for (const page of [
            "src/app/dashboard/[guildId]/mini-jeux/page.tsx",
            "src/app/dashboard/[guildId]/mini-jeux/sigil-bomb/page.tsx",
            "src/app/dashboard/[guildId]/mini-jeux/atelier-kerubim/page.tsx",
            "src/app/dashboard/[guildId]/mini-jeux/skull-king/page.tsx",
        ]) {
            const code = codeOnly(read(page));
            expect(code, page).toContain("MiniGamePageShell");
            expect(code, page).not.toContain("rounded-b-3xl");
            expect(code, page).not.toContain("rounded-2xl");
            expect(code, page).not.toContain("rounded-3xl");
        }
    });

    it("l'Atelier réutilise le socle partagé et son CSS commun reste sans dette DA", () => {
        const atelier = codeOnly(read("src/components/atelier/AtelierKerubimGame.tsx"));
        for (const symbol of [
            "MiniGameShell",
            "MiniGameHeader",
            "MiniGamePanel",
            "MiniGameButton",
            "MiniGameChip",
            "da-minijeux-btn",
        ]) {
            expect(atelier, symbol).toContain(symbol);
        }
        const primitives = codeOnly(read("src/components/games/shell/MiniGamePrimitives.tsx"));
        expect(primitives).toContain("da-minijeux-panel");
        expect(primitives).toContain("da-minijeux-chip");
        expect(primitives).toContain("da-minijeux-btn");
        expect(atelier).not.toContain("da-atelier-btn");
        expect(atelier).not.toContain("da-atelier-panel");
        expect(atelier).not.toContain("da-atelier-option");

        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("MINI-JEUX — SOCLE COMMUN");
        expect(start).toBeGreaterThan(-1);
        const block = css.slice(start);
        expect(block).toContain(".da-mg-header");
        expect(block).toContain(".da-mg-tutorial-dialog");
        expect(block).toContain(".da-mg-option");
        expect(block).toContain("prefers-reduced-motion");
        expect(block).not.toMatch(HEX_COLOR);
        expect(block).not.toMatch(/linear-gradient|radial-gradient|backdrop-filter|blur\(/);
        const radii = [...block.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());
        for (const radius of radii) {
            const px = radius.match(/(\d+(?:\.\d+)?)px/g) ?? [];
            for (const value of px) expect(parseFloat(value)).toBeLessThanOrEqual(12);
        }
    });

    it("les composants partagés ne contiennent aucun texte mort de tutoriel dans Bomb", () => {
        const bomb = codeOnly(read("src/components/bomb/BombGame.tsx"));
        expect(bomb).not.toContain("da-minijeux-tutor-grid");
        expect(bomb).not.toContain("1. Le Principe");
        const deck: TutorialDeck = getTutorialDeck("bomb");
        expect(deck.steps[0].title).toBe("Le Principe");
    });
});
