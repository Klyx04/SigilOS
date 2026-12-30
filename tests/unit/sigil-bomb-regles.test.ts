import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({
    db: {
        bombRank: { upsert: vi.fn(), update: vi.fn() },
        bombScore: { create: vi.fn() },
    },
}));

import {
    BOT_SUCCESS_RATE,
    SCORE_BASE,
    SCORE_COMBO_MAX,
    SCORE_DOFUS_BONUS,
    SCORE_LENGTH_MAX,
    SCORE_SPEED_MAX,
    computeBombScore,
    computeNextTurnTime,
    effectiveTurnTime,
    getBotSuccessRate,
    isRankedBombMatch,
    resolveSyllableDifficulty,
} from "@/server/games/SigilBomb/BombRules";
import { SigilBombRoom } from "@/server/games/SigilBomb/SigilBombRoom";
import {
    BombDictionary,
    MAX_HINT_COMPOUND_LENGTH,
    loadBombDictionaryFromFiles,
} from "@/server/games/SigilBomb/BombDictionary";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeIo() {
    const emit = vi.fn();
    return { io: { to: () => ({ emit }) } as any, emit };
}

function seedRoom() {
    const { io, emit } = makeIo();
    const room = new SigilBombRoom(io, { id: "room-test", guildId: "guild-test" });
    (room as any).players = [
        {
            id: "s1",
            userId: "u1",
            userName: "Alice",
            lives: 3,
            isConnected: true,
            isSpectator: false,
            wordsFound: 0,
            score: 0,
            combo: 0,
            alphabet: [],
            isReady: true,
            isBot: false,
        },
        {
            id: "s2",
            userId: "u2",
            userName: "Bob",
            lives: 3,
            isConnected: true,
            isSpectator: false,
            wordsFound: 0,
            score: 0,
            combo: 0,
            alphabet: [],
            isReady: true,
            isBot: false,
        },
    ];
    (room as any).hostId = "s1";
    (room as any).hostUserId = "u1";
    (room as any).state = "PLAYING";
    (room as any).currentTurnIndex = 0;
    (room as any).currentSyllable = "LA";
    (room as any).timeLeft = 8;
    return { room, emit };
}

afterEach(() => {
    vi.useRealTimers();
});

describe("Sigil-Bomb — barème de score serveur", () => {
    it("applique base, longueur, rapidité, combo et bonus Dofus", () => {
        const neutral = computeBombScore({
            wordLength: 3,
            isDofusWord: false,
            remainingTime: 0,
            maxTurnTime: 12,
            comboBefore: 0,
        });
        expect(neutral).toEqual({ base: 10, length: 0, speed: 0, combo: 0, dofus: 0, total: 10 });

        const full = computeBombScore({
            wordLength: 8,
            isDofusWord: true,
            remainingTime: 6,
            maxTurnTime: 12,
            comboBefore: 2,
        });
        expect(full).toEqual({
            base: 10,
            length: 10,
            speed: 5,
            combo: 4,
            dofus: SCORE_DOFUS_BONUS,
            total: 34,
        });
    });

    it("borne les bonus longueur, rapidité et combo", () => {
        const capped = computeBombScore({
            wordLength: 30,
            isDofusWord: true,
            remainingTime: 999,
            maxTurnTime: 12,
            comboBefore: 99,
        });
        expect(capped.length).toBe(SCORE_LENGTH_MAX);
        expect(capped.speed).toBe(SCORE_SPEED_MAX);
        expect(capped.combo).toBe(SCORE_COMBO_MAX);
        expect(capped.total).toBe(
            SCORE_BASE + SCORE_LENGTH_MAX + SCORE_SPEED_MAX + SCORE_COMBO_MAX + SCORE_DOFUS_BONUS,
        );
    });

    it("sanitise les entrées douteuses sans jamais produire de score négatif", () => {
        const dirty = computeBombScore({
            wordLength: Number.NaN,
            isDofusWord: false,
            remainingTime: -5,
            maxTurnTime: 0,
            comboBefore: -3,
        });
        expect(dirty.total).toBe(SCORE_BASE);
        expect(dirty.length).toBe(0);
        expect(dirty.speed).toBe(0);
        expect(dirty.combo).toBe(0);
    });
});

describe("Sigil-Bomb — bombe transmise avec le temps restant", () => {
    it("transmet la mèche restante sans la remettre à plein", () => {
        expect(
            computeNextTurnTime({ remainingTime: 9, turnTime: 12, minTurnDuration: 2, suddenDeath: false }),
        ).toBe(9);
        expect(
            computeNextTurnTime({ remainingTime: 5, turnTime: 12, minTurnDuration: 2, suddenDeath: false }),
        ).toBe(5);
    });

    it("respecte le plancher de mèche et le plafond de mort subite", () => {
        expect(
            computeNextTurnTime({ remainingTime: 0, turnTime: 12, minTurnDuration: 2, suddenDeath: false }),
        ).toBe(2);
        expect(
            computeNextTurnTime({ remainingTime: 11, turnTime: 12, minTurnDuration: 2, suddenDeath: true }),
        ).toBe(effectiveTurnTime(12, true));
        expect(
            computeNextTurnTime({ remainingTime: 10, turnTime: 5, minTurnDuration: 10, suddenDeath: false }),
        ).toBe(5);
    });

    it("réduit le temps maximal en mort subite (30 %)", () => {
        expect(effectiveTurnTime(12, false)).toBe(12);
        expect(effectiveTurnTime(12, true)).toBe(8);
        expect(effectiveTurnTime(20, true)).toBe(14);
        expect(effectiveTurnTime(5, true)).toBe(4);
    });
});

describe("Sigil-Bomb — courbe de difficulté et bot", () => {
    it("fait monter la difficulté par paliers selon les échanges", () => {
        expect(resolveSyllableDifficulty("easy", 0)).toBe("easy");
        expect(resolveSyllableDifficulty("easy", 3)).toBe("easy");
        expect(resolveSyllableDifficulty("easy", 4)).toBe("medium");
        expect(resolveSyllableDifficulty("easy", 10)).toBe("hard");
        expect(resolveSyllableDifficulty("medium", 7)).toBe("medium");
        expect(resolveSyllableDifficulty("medium", 8)).toBe("hard");
        expect(resolveSyllableDifficulty("hard", 0)).toBe("hard");
    });

    it("calibre le bot par difficulté (jamais 88 % partout)", () => {
        expect(BOT_SUCCESS_RATE.easy).toBeGreaterThan(BOT_SUCCESS_RATE.medium);
        expect(BOT_SUCCESS_RATE.medium).toBeGreaterThan(BOT_SUCCESS_RATE.hard);
        expect(new Set([BOT_SUCCESS_RATE.easy, BOT_SUCCESS_RATE.medium, BOT_SUCCESS_RATE.hard]).size).toBe(3);
        for (const difficulty of ["easy", "medium", "hard"] as const) {
            const rate = getBotSuccessRate(difficulty);
            expect(rate).toBeGreaterThan(0);
            expect(rate).toBeLessThan(1);
        }
    });

    it("exclut le solo contre bot du classement", () => {
        expect(isRankedBombMatch(true, 2)).toBe(false);
        expect(isRankedBombMatch(false, 1)).toBe(false);
        expect(isRankedBombMatch(false, 0)).toBe(false);
        expect(isRankedBombMatch(false, 2)).toBe(true);
    });
});

describe("Sigil-Bomb — salle serveur : score, mèche et combo", () => {
    it("crédite le score enrichi et transmet le temps restant au tour suivant", () => {
        const { room, emit } = seedRoom();
        try {
            (room as any).submitWord("s1", "LARVE");
            const success = emit.mock.calls.find((call) => call[0] === "bomb:word-success")?.[1];
            expect(success).toBeTruthy();
            expect(success.playerId).toBe("s1");
            expect(success.points).toBe(26); // base 10 + longueur 4 + rapidité 7 + Dofus 5
            expect(success.score).toBe(26);
            expect(success.combo).toBe(1);
            expect((room as any).players[0].score).toBe(26);
            expect((room as any).players[0].wordsFound).toBe(1);
            // 8 s restantes transmises (pas de remise à 12 s).
            expect((room as any).timeLeft).toBe(8);
            expect((room as any).exchangesPlayed).toBe(1);
        } finally {
            room.destroy();
        }
    }, 20_000);

    it("cumule le combo sur des réussites consécutives du même joueur", () => {
        const { room, emit } = seedRoom();
        try {
            (room as any).submitWord("s1", "LARVE");
            (room as any).currentTurnIndex = 0;
            (room as any).currentSyllable = "LA";
            (room as any).timeLeft = 6;
            emit.mockClear();
            (room as any).submitWord("s1", "LARVEBLEUE");
            const success = emit.mock.calls.find((call) => call[0] === "bomb:word-success")?.[1];
            expect(success).toBeTruthy();
            expect(success.breakdown.combo).toBe(2);
            expect(success.combo).toBe(2);
            expect(success.points).toBe(
                computeBombScore({
                    wordLength: "LARVEBLEUE".length,
                    isDofusWord: true,
                    remainingTime: 6,
                    maxTurnTime: 12,
                    comboBefore: 1,
                }).total,
            );
        } finally {
            room.destroy();
        }
    }, 20_000);

    it("remet la mèche à plein après une explosion et casse le combo", () => {
        const { room } = seedRoom();
        try {
            (room as any).players[0].combo = 4;
            (room as any).timeLeft = 0;
            (room as any).handleExplosion();
            expect((room as any).players[0].lives).toBe(2);
            expect((room as any).players[0].combo).toBe(0);
            expect((room as any).currentTurnIndex).toBe(1);
            expect((room as any).timeLeft).toBe(12);
        } finally {
            room.destroy();
        }
    }, 20_000);
});

describe("Sigil-Bomb — qualité du dictionnaire", () => {
    const dictionary = loadBombDictionaryFromFiles();

    it("classe les composés collés longs comme douteux sans les retirer de la validation", () => {
        const tiny = new BombDictionary({
            dofusWords: ["BLACKTIWABBIT", "LARVE", "BLACK", "TIWABBIT"],
            mixedWords: [],
        });
        expect(tiny.isSuspiciousCompound("BLACKTIWABBIT")).toBe(true);
        expect(tiny.isSuspiciousCompound("LARVE")).toBe(false);
        // Couverture conservée : les entrées restent valides.
        expect(tiny.isValidWord("dofus", "BLACKTIWABBIT", 1)).toBe(true);
        expect(tiny.isValidWord("dofus", "LARVE", 1)).toBe(true);
        expect(tiny.getDeconstruction("BLACKTIWABBIT")).toEqual(["BLACK", "TIWABBIT"]);
    });

    it("privilégie les mots naturels dans les candidats du bot quand ils existent", () => {
        const pick = dictionary.pickSyllable({ mode: "dofus", difficulty: "medium", rng: () => 0.42 })!;
        const pool = dictionary.getBotCandidates({
            mode: "dofus",
            syllable: pick.syllable,
            minWordLength: 1,
            usedWords: new Set<string>(),
        });
        const suspicious = pool.filter((w) => dictionary.isSuspiciousCompound(w));
        if (pool.some((w) => !dictionary.isSuspiciousCompound(w))) {
            expect(suspicious).toEqual([]);
        }
    });

    it("ne tire plus de composés collés longs dans les mots courants neufs", () => {
        let a = 424242;
        const rng = () => {
            a = (a * 1664525 + 1013904223) >>> 0;
            return a / 4294967296;
        };
        for (let i = 0; i < 150; i++) {
            const pick = dictionary.pickSyllable({ mode: "dofus", difficulty: "easy", rng });
            expect(pick).not.toBeNull();
            expect(dictionary.isSuspiciousCompound(pick!.word)).toBe(false);
        }
        // En normal, les indices de composés restent possibles mais bornés en longueur.
        for (let i = 0; i < 150; i++) {
            const pick = dictionary.pickSyllable({ mode: "dofus", difficulty: "medium", rng });
            expect(pick).not.toBeNull();
            expect(pick!.word.length).toBeLessThanOrEqual(MAX_HINT_COMPOUND_LENGTH);
        }
    });
});

describe("Sigil-Bomb — invariants de source et UI", () => {
    it("le serveur applique BombRules et ne code plus de taux de bot en dur", () => {
        const room = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(room).toContain("computeBombScore");
        expect(room).toContain("computeNextTurnTime");
        expect(room).toContain("getBotSuccessRate");
        expect(room).toContain("isRankedBombMatch");
        expect(room).not.toContain("Math.random() < 0.88");
        expect(room).not.toContain("console.");

        const engine = codeOnly(read("src/server/games/SigilBomb/BombDictionary.ts"));
        expect(engine).toContain("isSuspiciousCompound");
    });

    it("une seule fermeture claire dans Sigil-Bomb (plus de croix plein écran superposée)", () => {
        const bomb = codeOnly(read("src/components/bomb/BombGame.tsx"));
        expect(bomb).not.toContain("da-minijeux-exit-fs");
        expect(bomb.match(/aria-label="Quitter la partie"/g) ?? []).toHaveLength(1);
        expect(bomb).toContain("da-minijeux-table");
        expect(bomb).toContain("turnTimeMax");
        expect(bomb).toContain("score");
    });

    it("la table de jeu reste Gouache : ni dégradé, ni flou, ni particule décorative", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("Mini-jeux — Bomb");
        const end = css.indexOf("HUD Guesser", start + 100);
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = css.slice(start, end);
        expect(block).not.toContain("gradient(");
        const backdropValues = [...block.matchAll(/backdrop-filter:\s*([^;]+);/g)].map((m) => m[1].trim());
        expect(backdropValues.every((value) => value.startsWith("none"))).toBe(true);
        expect(block).not.toContain("da-minijeux-exit-fs");
        expect(block).toContain(".da-minijeux-table");
        expect(block).toContain(".da-minijeux-score-chip");
        expect(block).toContain("prefers-reduced-motion");
    });
});

describe("Sigil-Bomb — lobby de création, préparation de salle et plateau Gouache", () => {
    const bomb = codeOnly(read("src/components/bomb/BombGame.tsx"));
    const css = read("src/app/da-wakfu.css");
    const cssStart = css.indexOf("Mini-jeux — Bomb");
    const cssEnd = css.indexOf("HUD Guesser", cssStart + 100);
    const block = css.slice(cssStart, cssEnd);
    const styledBlock = css.slice(cssStart, css.indexOf("4 teintes de créneaux", cssStart));

    it("affiche la bombe Roublard, l'explication en 3 étapes et un tutoriel partagé accessible", () => {
        expect(bomb).toContain('/assets/dofus/classes/13.png');
        expect(bomb).toContain('alt="Bombe Roublard"');
        expect(bomb).not.toContain('<Zap className="w-8 h-8"');
        expect(bomb).toContain("Attrape la bombe, trouve un mot qui contient la syllabe");
        expect(bomb).toContain("Syllabe");
        expect(bomb).toContain("Passe la bombe");
        expect(bomb).toContain("Comment jouer ?");
        // Un seul contenu de tutoriel déclaratif, rendu sur l'écran de création ET en partie.
        const bombDeck = read("src/lib/games/tutorials/bomb.ts");
        expect(bombDeck).toContain("Le Principe");
        expect(bombDeck).toContain("Vie Bonus");
        expect(bomb).not.toContain("1. Le Principe");
        expect(bomb).toContain("<MiniGameTutorial");
        expect(bomb.match(/<BombTutorialModal/g) ?? []).toHaveLength(2);
        expect(bomb).toContain("da-minijeux-lobby-steps");
    });

    it("bloque le double-clic et affiche un état « Préparation de la salle… » résiliable", () => {
        expect(bomb).toContain("isCreatingRoom");
        expect(bomb).toContain("creatingRoomRef");
        expect(bomb).toContain("Préparation de la salle");
        expect(bomb).toContain("disabled={isCreatingRoom}");
        expect(bomb).toContain("aria-busy={isCreatingRoom");
        expect(bomb).toContain("15_000");
        // Garde-fous de reset : sync, erreur serveur et sortie du salon.
        expect(bomb).toContain("resetCreatingRoom()");
        expect(bomb).toContain("bomb:word-error");
        expect(bomb).toContain("bomb:sync");
    });

    it("remplace le carré sombre par un plateau peint clair et une bombe sans fond opaque", () => {
        expect(block).toContain("color-mix(in srgb, var(--da-amber)");
        expect(block).toContain(".da-minijeux-bomb");
        const bombCss = block.slice(block.indexOf(".da-minijeux-bomb {"), block.indexOf(".da-minijeux-bomb-img"));
        expect(bombCss).toContain("background: transparent");
        expect(bombCss).not.toContain("background: var(--da-field)");
        const tableAfter = block.slice(block.indexOf(".da-minijeux-table::after"), block.indexOf(".da-minijeux-arena-fill"));
        expect(tableAfter).not.toContain("background: var(--da-field)");
        expect(tableAfter).not.toContain("inset: 21%");
        expect(tableAfter).toContain("border-radius: 50%");
        expect(block).not.toContain("gradient(");
    });

    it("anime la bombe vivante, le lancer, la tension, le tampon et l'explosion", () => {
        expect(bomb).toContain("da-minijeux-bomb-spark");
        expect(bomb).toContain("data-tension");
        expect(bomb).toContain("da-minijeux-boom");
        expect(bomb).toContain("da-minijeux-stamp-star");
        expect(bomb).toContain('key={`bomb-${gameState.currentTurnIndex}');
        for (const keyframe of [
            "da-minijeux-bomb-idle",
            "da-minijeux-bomb-throw",
            "da-minijeux-bomb-panic",
            "da-minijeux-bomb-squash",
            "da-minijeux-spark",
            "da-minijeux-star-pop",
            "da-minijeux-boom",
        ]) {
            expect(styledBlock, keyframe).toContain(`@keyframes ${keyframe}`);
        }
        expect(styledBlock).toContain('[data-quality="low"] .da-minijeux-bomb');
        expect(styledBlock).toContain('[data-da="wakfu"] .da-minijeux-bomb,');
    });
});

describe("Sigil-Bomb — réglages de salon et garde-fous de manche", () => {
    function makeLobbyRoom() {
        const { io, emit } = makeIo();
        const room = new SigilBombRoom(io, { id: "room-lobby", guildId: "guild-test" });
        (room as any).players = [
            {
                id: "s1", userId: "u1", userName: "Alice", lives: 3, isConnected: true,
                isSpectator: false, wordsFound: 0, score: 0, combo: 0, alphabet: [],
                isReady: true, isBot: false,
            },
            {
                id: "s2", userId: "u2", userName: "Bob", lives: 3, isConnected: true,
                isSpectator: false, wordsFound: 0, score: 0, combo: 0, alphabet: [],
                isReady: true, isBot: false,
            },
        ];
        (room as any).hostId = "s1";
        (room as any).hostUserId = "u1";
        return { room, emit };
    }

    it("applique tous les réglages valides (dont solo + bot) et borne les valeurs sales", () => {
        const { room } = makeLobbyRoom();
        try {
            (room as any).updateConfig("s1", {
                startingLives: 9,
                turnTime: 25,
                dictionaryMode: "fr",
                syllableDifficulty: "hard",
                minWordLength: 12,
                isSoloMode: true,
                minTurnDuration: 10,
                suddenDeathEnabled: true,
                suddenDeathExchanges: 40,
            });
            const cfg = (room as any).config;
            expect(cfg).toMatchObject({
                startingLives: 9,
                turnTime: 25,
                dictionaryMode: "fr",
                syllableDifficulty: "hard",
                minWordLength: 12,
                isSoloMode: true,
                minTurnDuration: 10,
                suddenDeathEnabled: true,
                suddenDeathExchanges: 40,
            });
            expect((room as any).players.some((p: any) => p.isBot)).toBe(true);
            expect((room as any).players.every((p: any) => p.lives === 9)).toBe(true);

            // Un non-hôte ne modifie rien.
            (room as any).updateConfig("s2", { turnTime: 5 });
            expect((room as any).config.turnTime).toBe(25);

            // La salle borne elle-même défensivement (le schéma Zod le fait déjà en amont).
            (room as any).updateConfig("s1", {
                turnTime: 999,
                startingLives: 0,
                minTurnDuration: 0,
                suddenDeathExchanges: 100,
            });
            expect((room as any).config).toMatchObject({
                turnTime: 25,
                startingLives: 1,
                minTurnDuration: 1,
                suddenDeathExchanges: 40,
            });
        } finally {
            room.destroy();
        }
    });

    it("refuse updateConfig, startGame et restart en pleine manche ; restart seulement sur GAME_END", () => {
        const { room } = seedRoom();
        try {
            expect((room as any).state).toBe("PLAYING");
            (room as any).updateConfig("s1", { turnTime: 25 });
            expect((room as any).config.turnTime).toBe(12);

            (room as any).startGame("s1");
            expect((room as any).state).toBe("PLAYING");

            (room as any).restartByHost("s1");
            expect((room as any).state).toBe("PLAYING");

            (room as any).state = "GAME_END";
            (room as any).restartByHost("s1");
            expect((room as any).state).toBe("LOBBY");
        } finally {
            room.destroy();
        }
    });

    it("ne diffuse la frappe que pour le porteur de la bombe et tronque le payload", () => {
        const { room, emit } = seedRoom();
        try {
            emit.mockClear();
            (room as any).handleTyping("s2", "TRICHE");
            expect(emit).not.toHaveBeenCalled();

            (room as any).handleTyping("s1", `A\nB${"C".repeat(50)}`);
            const typing = emit.mock.calls.find((call) => call[0] === "bomb:typing-update")?.[1];
            expect(typing).toBeTruthy();
            expect(typing.playerId).toBe("s1");
            expect(typing.text.length).toBeLessThanOrEqual(30);
            expect(typing.text).not.toContain("\n");
        } finally {
            room.destroy();
        }
    });

    it("syncStateTo répond au seul demandeur sans diffuser à toute la salle", () => {
        const { room, emit } = seedRoom();
        try {
            emit.mockClear();
            const socket = { emit: vi.fn() };
            room.syncStateTo(socket as any);
            expect(socket.emit).toHaveBeenCalledWith(
                "bomb:sync",
                expect.objectContaining({ id: "room-test", state: "PLAYING" }),
            );
            expect(emit).not.toHaveBeenCalled();
        } finally {
            room.destroy();
        }
    });
});
