import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    BombDictionary,
    MAX_CANDIDATES_PER_SYLLABLE,
    MIN_SYLLABLE_CANDIDATES,
    loadBombDictionaryFromFiles,
    normalizeBombWord,
    type DictionaryMode,
    type SyllableDifficulty,
} from "@/server/games/SigilBomb/BombDictionary";

const read = (file: string) => readFileSync(resolve(process.cwd(), file), "utf8");
const codeOnly = (source: string) =>
    source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function makeRng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const DOFUS_WORDS = 50044;
const MIXED_WORDS = 323337;
const MIXED_UNION_WORDS = 363428;

const dictionary = loadBombDictionaryFromFiles();

describe("Sigil-Bomb — moteur de dictionnaire indexé", () => {
    it("charge les JSON minifiés réels avec les bons effectifs", () => {
        const dofusRaw = read("public/game-data/bomb-dictionary.json");
        const mixedRaw = read("public/game-data/bomb-dictionary-mixed.json");
        expect(dofusRaw).not.toContain("\n");
        expect(mixedRaw).not.toContain("\n");
        expect(dofusRaw.length).toBeLessThan(2_000_000);
        expect(mixedRaw.length).toBeLessThanOrEqual(4_255_874);

        const dofusData = JSON.parse(dofusRaw) as { words: string[]; categories: Record<string, string> };
        const mixedData = JSON.parse(mixedRaw) as { words: string[] };
        expect(dofusData.words).toHaveLength(DOFUS_WORDS);
        expect(mixedData.words).toHaveLength(MIXED_WORDS);
        expect(Object.keys(dofusData.categories)).toHaveLength(DOFUS_WORDS);

        expect(dictionary.getWordCount("dofus")).toBe(DOFUS_WORDS);
        expect(dictionary.getWordCount("fr")).toBe(MIXED_WORDS);
        expect(dictionary.getWordCount("mixed")).toBe(MIXED_UNION_WORDS);
        expect(dictionary.getModeWords("mixed").length).toBe(MIXED_UNION_WORDS);
    });

    it("valide en O(1) via Set + ALWAYS_VALID, avec normalisation NFD et espaces", () => {
        expect(dictionary.hasNormalizedWord("dofus", "LARVEBLEUE")).toBe(true);
        expect(dictionary.isValidWord("dofus", "LARVEBLEUE", 1)).toBe(true);
        expect(dictionary.isValidWord("dofus", "larve bleue", 1)).toBe(true);
        expect(dictionary.isValidWord("dofus", "  Otomaï  ", 1)).toBe(true);
        expect(dictionary.isValidWord("dofus", "DOFUS", 1)).toBe(true);
        expect(dictionary.isValidNormalizedWord("dofus", "LARVEBLEUE", 1)).toBe(true);

        expect(dictionary.isValidWord("dofus", "XYZXYZ", 1)).toBe(false);
        expect(dictionary.isValidWord("dofus", "DESENDETTASSIEZ", 1)).toBe(false);
        expect(dictionary.isValidWord("fr", "désendettassiez", 1)).toBe(true);
        expect(dictionary.isValidWord("fr", "LARVEBLEUE", 1)).toBe(false);
        expect(dictionary.isValidWord("mixed", "DESENDETTASSIEZ", 1)).toBe(true);
        expect(dictionary.isValidWord("mixed", "LARVEBLEUE", 1)).toBe(true);

        // Whitelist de classes / termes, y compris absents du dictionnaire
        expect(dictionary.isValidWord("dofus", "IOP", 1)).toBe(true);
        expect(dictionary.isValidWord("fr", "KROSMAGE", 1)).toBe(true);
        expect(dictionary.isValidWord("dofus", "CRA", 1)).toBe(true);
        expect(dictionary.isValidWord("dofus", "", 1)).toBe(false);

        const engineSource = codeOnly(read("src/server/games/SigilBomb/BombDictionary.ts"));
        expect(engineSource).toContain("this.sets[mode].has(glueWord) || ALWAYS_VALID.has(glueWord)");
    });

    it("respecte minWordLength dans la validation, le tirage et les candidats du bot", () => {
        expect(dictionary.isValidWord("dofus", "LARVE", 5)).toBe(true);
        expect(dictionary.isValidWord("dofus", "LARVE", 6)).toBe(false);
        expect(dictionary.isValidWord("dofus", "IOP", 3)).toBe(true);
        expect(dictionary.isValidWord("dofus", "IOP", 4)).toBe(false);

        const rng = makeRng(7);
        for (const mode of ["dofus", "fr", "mixed"] as DictionaryMode[]) {
            for (let i = 0; i < 15; i++) {
                const pick = dictionary.pickSyllable({ mode, minWordLength: 7, rng });
                expect(pick).not.toBeNull();
                expect(pick!.word.length).toBeGreaterThanOrEqual(7);
                expect(pick!.word).toContain(pick!.syllable);
                expect(dictionary.isValidNormalizedWord(mode, pick!.word, 7)).toBe(true);
            }
        }

        const pick = dictionary.pickSyllable({ mode: "dofus", minWordLength: 8, rng })!;
        const botCandidates = dictionary.getBotCandidates({
            mode: "dofus",
            syllable: pick.syllable,
            minWordLength: 8,
            usedWords: new Set<string>(),
        });
        expect(botCandidates.length).toBeGreaterThan(0);
        for (const word of botCandidates) {
            expect(word.length).toBeGreaterThanOrEqual(8);
            expect(word).toContain(pick.syllable);
        }
    });

    it("tire les syllabes selon la difficulté (easy plus de candidats que hard, jamais sans candidat)", () => {
        const sample = (difficulty: SyllableDifficulty, seed: number, count = 200) => {
            const rng = makeRng(seed);
            const picks: NonNullable<ReturnType<BombDictionary["pickSyllable"]>>[] = [];
            for (let i = 0; i < count; i++) {
                const pick = dictionary.pickSyllable({ mode: "dofus", difficulty, rng });
                expect(pick, `${difficulty} #${i}`).not.toBeNull();
                picks.push(pick!);
            }
            const average = picks.reduce((sum, p) => sum + p.candidateCount, 0) / picks.length;
            return { picks, average };
        };

        const easy = sample("easy", 101);
        const medium = sample("medium", 202);
        const hard = sample("hard", 303);

        expect(easy.average).toBeGreaterThan(hard.average * 5);
        expect(easy.average).toBeGreaterThan(medium.average);
        expect(easy.picks.every((p) => p.syllable.length === 2)).toBe(true);
        expect(hard.picks.every((p) => p.syllable.length === 3)).toBe(true);

        for (const pool of [easy, medium, hard]) {
            for (const pick of pool.picks) {
                expect(pick.candidateCount).toBeGreaterThanOrEqual(MIN_SYLLABLE_CANDIDATES);
                expect(dictionary.getPlayableCount("dofus", pick.syllable, 1)).toBe(pick.candidateCount);
                expect(dictionary.getSyllableCandidates("dofus", pick.syllable).some((w) => w.includes(pick.syllable))).toBe(true);
                expect(dictionary.isValidWord("dofus", pick.word, 1)).toBe(true);
                expect(pick.word).toContain(pick.syllable);
                expect(pick.word.length).toBeGreaterThanOrEqual(3);
            }
        }
    });

    it("évite les syllabes récentes sans jamais bloquer un tour", () => {
        const rng = makeRng(909);
        const history: string[] = [];
        for (let i = 0; i < 120; i++) {
            const pick = dictionary.pickSyllable({
                mode: "dofus",
                difficulty: "medium",
                recentSyllables: history,
                rng,
            });
            expect(pick).not.toBeNull();
            expect(history).not.toContain(pick!.syllable);
            history.push(pick!.syllable);
            if (history.length > 5) history.shift();
        }

        // Repli sur un petit dictionnaire : le tirage reste possible même si toutes
        // les syllabes sont marquées récentes (pas de tour bloqué).
        const tiny = new BombDictionary({
            dofusWords: ["MAISON", "MAITRE"],
            mixedWords: [],
        });
        const tinySyllables = tiny.getSyllables("dofus");
        expect(tinySyllables.length).toBeGreaterThan(0);
        const first = tiny.pickSyllable({
            mode: "dofus",
            recentSyllables: tinySyllables,
            rng: makeRng(1),
        });
        expect(first).not.toBeNull();
        expect(first!.word).toContain(first!.syllable);
        expect(tiny.isValidWord("dofus", first!.word, 1)).toBe(true);
    });

    it("dérive catégorie et indices du mot candidat choisi pour la syllabe", () => {
        expect(dictionary.getCategory("LARVEBLEUE")).toBe("Monstre");
        expect(dictionary.getDeconstruction("BLACKTIWABBIT")).toEqual(["BLACK", "TIWABBIT"]);

        const fullHints = dictionary.getHintParts("BLACKTIWABBIT", makeRng(3));
        expect(fullHints).toEqual(["BLACK", "TIWABBIT"]);

        const rng = makeRng(4242);
        let compoundPicks = 0;
        for (let i = 0; i < 250; i++) {
            const pick = dictionary.pickSyllable({ mode: "dofus", difficulty: "medium", rng });
            expect(pick).not.toBeNull();
            expect(pick!.word).toContain(pick!.syllable);
            expect(dictionary.isValidWord("dofus", pick!.word, 1)).toBe(true);
            expect(dictionary.isDofusWord(normalizeBombWord(pick!.word))).toBe(true);

            const expectedCategory = dictionary.getCategory(pick!.word) ?? "Lore Dofus";
            expect(pick!.category).toBe(expectedCategory);
            expect(pick!.category).not.toBeNull();

            const parts = dictionary.getDeconstruction(pick!.word);
            const hints = dictionary.getHintParts(pick!.word, makeRng(i + 1));
            if (!parts || parts.length <= 1) {
                expect(hints).toEqual([]);
            } else {
                compoundPicks++;
                expect(hints).toHaveLength(parts.length);
                const shown = hints.filter(Boolean);
                expect(shown.length).toBeGreaterThan(0);
                expect(shown.length).toBeLessThanOrEqual(2);
                for (const part of shown) expect(parts).toContain(part);
            }
        }
        expect(compoundPicks).toBeGreaterThan(0);
    });

    it("fournit au bot des candidats issus de l'index, bornés et filtrés", () => {
        const rng = makeRng(55);
        for (const mode of ["dofus", "fr", "mixed"] as DictionaryMode[]) {
            for (let i = 0; i < 8; i++) {
                const pick = dictionary.pickSyllable({ mode, difficulty: "medium", rng })!;
                const used = new Set<string>();
                const pool = dictionary.getBotCandidates({
                    mode,
                    syllable: pick.syllable,
                    minWordLength: 1,
                    usedWords: used,
                });
                expect(pool.length).toBeGreaterThan(0);
                expect(pool.length).toBeLessThanOrEqual(MAX_CANDIDATES_PER_SYLLABLE);
                for (const word of pool) {
                    expect(word).toContain(pick.syllable);
                    expect(used.has(word)).toBe(false);
                    expect(dictionary.isValidNormalizedWord(mode, word, 1)).toBe(true);
                }
            }
        }

        const all = dictionary.getSyllableCandidates("dofus", "AN");
        expect(all.length).toBeGreaterThan(0);
        const mediumCount = all.filter((w) => w.length >= 5 && w.length <= 10).length;
        const mediumPool = dictionary.getBotCandidates({
            mode: "dofus",
            syllable: "AN",
            minWordLength: 1,
            usedWords: new Set<string>(),
        });
        expect(mediumPool.length).toBeGreaterThan(0);
        if (mediumCount >= 3) {
            expect(mediumPool.every((w) => w.length >= 5 && w.length <= 10)).toBe(true);
        }

        const first = all[0];
        const filtered = dictionary.getBotCandidates({
            mode: "dofus",
            syllable: "AN",
            minWordLength: 1,
            usedWords: new Set([first]),
        });
        expect(filtered).not.toContain(first);
        expect(dictionary.getBotCandidates({
            mode: "dofus",
            syllable: "AN",
            minWordLength: 1,
            usedWords: new Set(all),
        })).toEqual([]);

        const hint = dictionary.findHintWord("dofus", "AN", new Set<string>(), 1);
        expect(hint).not.toBeNull();
        expect(hint!).toContain("AN");
        expect(dictionary.findHintWord("dofus", "AN", new Set(all), 1)).toBeNull();
    });

    it("borne l'index de syllabes par mode (plafond par syllabe et volume total)", () => {
        for (const mode of ["dofus", "fr", "mixed"] as DictionaryMode[]) {
            const stats = dictionary.getIndexStats(mode);
            expect(stats.syllableCount).toBeGreaterThan(1000);
            expect(stats.maxCandidates).toBeLessThanOrEqual(MAX_CANDIDATES_PER_SYLLABLE);
            expect(stats.totalCandidates).toBeLessThanOrEqual(stats.syllableCount * MAX_CANDIDATES_PER_SYLLABLE);
            expect(stats.totalCandidates).toBeLessThan(200_000);

            for (const syllable of dictionary.getSyllables(mode)) {
                expect(syllable.length === 2 || syllable.length === 3).toBe(true);
                const candidates = dictionary.getSyllableCandidates(mode, syllable);
                expect(candidates.length).toBeGreaterThan(0);
                expect(candidates.length).toBeLessThanOrEqual(MAX_CANDIDATES_PER_SYLLABLE);
            }
        }
    });

    it("garde les invariants de source (plus de scans ni de reconstructions par tour)", () => {
        const room = codeOnly(read("src/server/games/SigilBomb/SigilBombRoom.ts"));
        expect(room).not.toContain("dict.includes");
        expect(room).not.toMatch(/dict\.filter\(\s*\(?\w+\)?\s*=>\s*\w+\.includes/);
        expect(room).not.toContain("new Set(dictionaryDofus)");
        expect(room).not.toContain("dictionaryDofus");
        expect(room).not.toContain("dictionaryMixed");
        expect(room).not.toContain("[...SigilBombRoom.dictionary");
        expect(room).not.toContain("readFileSync");
        expect(room).not.toContain("JSON.parse");
        expect(room).not.toContain("console.");
        expect(room).toContain("getActiveDictionary()");
        expect(room).toContain("getBotCandidates");
        expect(room).toContain("pickSyllable");
        expect(room).toContain("isValidNormalizedWord");
        expect(room).toContain("public destroy()");

        const activeDictStart = room.indexOf("private getActiveDictionary");
        const activeDictMethod = room.slice(activeDictStart, room.indexOf("public join", activeDictStart));
        expect(activeDictMethod).toContain("getModeWords");
        expect(activeDictMethod).not.toContain("...");

        const engine = codeOnly(read("src/server/games/SigilBomb/BombDictionary.ts"));
        expect(engine).toContain("export function loadBombDictionaryFromFiles");
        expect(engine).not.toContain("console.");

        const generator = codeOnly(read("scripts/generate-bomb-dictionary.ts"));
        expect(generator).toContain("JSON.stringify(output)");
        expect(generator).not.toContain("JSON.stringify(output, null, 2)");
    });
});
