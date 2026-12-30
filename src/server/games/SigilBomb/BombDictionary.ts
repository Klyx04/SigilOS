/**
 * Moteur de dictionnaire Sigil-Bomb.
 *
 * La logique (normalisation, validation, index de syllabes, tirage, candidats du bot)
 * est pure et testable en mémoire. Le chargement disque vit dans une fonction dédiée,
 * `loadBombDictionaryFromFiles`, appelée une seule fois et de façon paresseuse par
 * `SigilBombRoom` (premier salon créé). Le chargement reste synchrone : les JSON
 * minifiés (~6,2 Mo au total) sont lus et parsés une fois au premier salon, ce qui
 * peut représenter une courte latence à cet instant précis ; les salons suivants
 * réutilisent l'instance statique.
 */

import * as fs from "fs";
import * as path from "path";

export type DictionaryMode = "dofus" | "mixed" | "fr";
export type SyllableDifficulty = "easy" | "medium" | "hard";

/** Noms de classes / termes toujours acceptés, même absents du dictionnaire. */
export const ALWAYS_VALID: ReadonlySet<string> = new Set([
    "IOP", "CRA", "KAMA", "XELOR", "ENUTROF", "SACRIEUR", "OUGINAK",
    "ELIOTROPE", "HUPPERMAGE", "ZOBAL", "STEAMER", "SADIDA",
    "FECA", "SRAM", "ROUBLARD", "ECAFLIP", "PANDAWA", "OSAMODAS",
    "MASQUERAIDER", "FORGELANCE", "TWILIGHT", "TEMPORAL", "KROSMAGE",
    "GUILDE", "ALLIANCE", "PERCEPTEUR", "BONTARIEN", "BRAKMARIEN",
]);

/** Plafond de candidats stockés par syllabe (bornage mémoire de l'index). */
export const MAX_CANDIDATES_PER_SYLLABLE = 20;
/** Seuil minimal de mots jouables contenant une syllabe (hors repli). */
export const MIN_SYLLABLE_CANDIDATES = 3;
/** Bornes des mots indexés (les mots plus longs restent valides, hors index). */
export const MIN_INDEXED_WORD_LENGTH = 3;
export const MAX_INDEXED_WORD_LENGTH = 12;
/** Nombre de tours pendant lesquels une syllabe récente est évitée. */
export const RECENT_SYLLABLE_WINDOW = 5;

const HARD_RARE_MAX_CANDIDATES = 50;
/** Plafond de mots composés (déconstructibles) stockés par syllabe pour les indices. */
const MAX_HINT_WORDS_PER_SYLLABLE = 5;
/** Longueur maximale d'un composé collé proposé comme indice (netteté des entrées). */
export const MAX_HINT_COMPOUND_LENGTH = 16;
/** Probabilité (hors mode facile) de dériver les indices d'un mot composé. */
const HINT_WORD_CHANCE = 0.35;

const BOSS_KEYWORDS = [
    "HAREBOURG", "KORRIANDRE", "MAITRECORBAC", "BWORKER", "MINOTOROR",
    "MINOTOT", "DRACOUSSAL", "TANTGUEUL", "GEANT", "KRALAMOURE",
    "DAZAK", "CONTEUR", "KLIME", "NILEZA", "SYLARGH", "MISSIZ", "FRIZZ",
];

const TINY_WORDS = ["DE", "LE", "LA", "DU", "DES", "AU", "AUX", "EN"];

/** Normalisation identique à l'ancienne règle : majuscules, sans accents, trim. */
export function normalizeBombWord(word: string): string {
    return word
        .trim()
        .toUpperCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

interface SyllableEntry {
    /** Compteur exact par longueur de mot (indice = longueur 3..12). */
    counts: Uint32Array;
    /** Échantillon borné de mots candidats (références vers les mots du dico). */
    words: string[];
    /** Champs transitoires de remplissage par réservoir (remis à zéro après build). */
    tierStart: number;
    seenInTier: number;
}

interface HintEntry {
    words: string[];
    seen: number;
}

interface EligibleSyllable {
    syllable: string;
    entry: SyllableEntry;
    count: number;
    common: number;
    weight: number;
}

export interface BombDictionaryInput {
    dofusWords: readonly string[];
    mixedWords: readonly string[];
    categories?: Record<string, string>;
}

export interface SyllablePickOptions {
    mode: DictionaryMode;
    difficulty?: SyllableDifficulty;
    minWordLength?: number;
    /** Syllabes des tours précédents, de la plus ancienne à la plus récente. */
    recentSyllables?: readonly string[];
    rng?: () => number;
}

export interface SyllablePick {
    syllable: string;
    /** Mot candidat porteur de la syllabe (sert à dériver catégorie et indices). */
    word: string;
    category: string | null;
    /** Nombre de mots jouables (longueur >= minWordLength) contenant la syllabe. */
    candidateCount: number;
}

export interface BotCandidateOptions {
    mode: DictionaryMode;
    syllable: string;
    minWordLength?: number;
    usedWords?: ReadonlySet<string>;
    limit?: number;
}

export interface SyllableIndexStats {
    syllableCount: number;
    maxCandidates: number;
    totalCandidates: number;
}

function hashCandidate(word: string, syllable: string): number {
    let h = 2166136261;
    const data = `${syllable}:${word}`;
    for (let i = 0; i < data.length; i++) {
        h ^= data.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function isUpperLetter(code: number): boolean {
    return code >= 65 && code <= 90;
}

/** Sous-chaînes uniques de 2 et 3 lettres A-Z d'un mot. */
function extractSyllables(word: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < word.length - 1; i++) {
        const c0 = word.charCodeAt(i);
        const c1 = word.charCodeAt(i + 1);
        if (!isUpperLetter(c0) || !isUpperLetter(c1)) continue;
        const s2 = word.slice(i, i + 2);
        if (!out.includes(s2)) out.push(s2);
        if (i + 2 < word.length && isUpperLetter(word.charCodeAt(i + 2))) {
            const s3 = word.slice(i, i + 3);
            if (!out.includes(s3)) out.push(s3);
        }
    }
    return out;
}

function sanitizeMinWordLength(value: number | undefined): number {
    if (value === undefined || !Number.isFinite(value)) return 1;
    return Math.max(1, Math.floor(value));
}

function clampMinLengthToIndex(minLength: number): number {
    return Math.max(1, Math.min(minLength, MAX_INDEXED_WORD_LENGTH));
}

function countWordsFrom(entry: SyllableEntry, minLength: number, maxLength = MAX_INDEXED_WORD_LENGTH): number {
    const start = Math.max(1, minLength);
    const end = Math.min(maxLength, MAX_INDEXED_WORD_LENGTH);
    if (start > end) return 0;
    let total = 0;
    for (let len = start; len <= end; len++) total += entry.counts[len];
    return total;
}

function pickWeighted(items: EligibleSyllable[], rng: () => number): EligibleSyllable {
    const total = items.reduce((sum, item) => sum + item.weight, 0);
    if (total <= 0) return items[0];
    let cursor = rng() * total;
    for (const item of items) {
        cursor -= item.weight;
        if (cursor <= 0) return item;
    }
    return items[items.length - 1];
}

function pickRandom<T>(items: readonly T[], rng: () => number): T {
    const index = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
    return items[index];
}

export class BombDictionary {
    private readonly lists: Record<DictionaryMode, readonly string[]>;
    private readonly sets: Record<DictionaryMode, Set<string>>;
    private readonly dofusSet: Set<string>;
    private readonly categories: Map<string, string>;
    private deconstructionsCache: Map<string, string[]> | null = null;
    private suspiciousCompoundsCache: Set<string> | null = null;
    /** Index de syllabes construits à la demande, un seul fois par mode. */
    private readonly syllableIndices = new Map<DictionaryMode, Map<string, SyllableEntry>>();
    private readonly hintIndices = new Map<DictionaryMode, Map<string, HintEntry>>();

    constructor(input: BombDictionaryInput) {
        const dofusSet = new Set<string>();
        for (const raw of input.dofusWords) {
            const word = normalizeBombWord(raw);
            if (word) dofusSet.add(word);
        }
        const mixedSet = new Set<string>();
        for (const raw of input.mixedWords) {
            const word = normalizeBombWord(raw);
            if (word) mixedSet.add(word);
        }

        const dofusList = Array.from(dofusSet);
        const frList = Array.from(mixedSet);
        const unionSet = new Set<string>(dofusSet);
        for (const word of mixedSet) unionSet.add(word);
        const mixedList = Array.from(unionSet);

        this.dofusSet = dofusSet;
        this.lists = { dofus: dofusList, fr: frList, mixed: mixedList };
        this.sets = { dofus: dofusSet, fr: mixedSet, mixed: unionSet };

        const categories = new Map<string, string>();
        if (input.categories) {
            for (const [word, category] of Object.entries(input.categories)) {
                const key = normalizeBombWord(word);
                if (!key || typeof category !== "string") continue;
                let resolved = category;
                if (category === "Sort" && BOSS_KEYWORDS.some((k) => key.includes(k))) {
                    resolved = "Monstre (Boss)";
                }
                categories.set(key, resolved);
            }
        }
        this.categories = categories;
    }

    // ── Index paresseux (par mode) et déconstructions à la demande ──────────
    // Le constructeur ne fait que normaliser les mots et construire les Sets de
    // validation O(1) : la construction des index de syllabes (le coût mesuré du
    // premier chargement) est différée au premier usage d'un mode.
    private getDeconstructions(): Map<string, string[]> {
        if (!this.deconstructionsCache) {
            this.deconstructionsCache = this.buildDeconstructions(this.lists.dofus, this.sets.mixed);
        }
        return this.deconstructionsCache;
    }

    private getSuspiciousCompounds(): Set<string> {
        if (!this.suspiciousCompoundsCache) {
            this.suspiciousCompoundsCache = new Set(
                Array.from(this.getDeconstructions().keys()).filter((word) => word.length > 10),
            );
        }
        return this.suspiciousCompoundsCache;
    }

    private getSyllableIndex(mode: DictionaryMode): Map<string, SyllableEntry> {
        const cached = this.syllableIndices.get(mode);
        if (cached) return cached;
        const built = this.buildSyllableIndex(this.lists[mode], this.dofusSet);
        this.syllableIndices.set(mode, built);
        return built;
    }

    private getHintIndex(mode: DictionaryMode): Map<string, HintEntry> {
        const cached = this.hintIndices.get(mode);
        if (cached) return cached;
        const built = this.buildHintIndex(this.sets[mode]);
        this.hintIndices.set(mode, built);
        return built;
    }

    /** Construit l'index de syllabes d'un mode sans attendre le premier tour. */
    public prewarmIndex(mode: DictionaryMode): void {
        this.getSyllableIndex(mode);
    }

    private buildHintIndex(modeSet: ReadonlySet<string>): Map<string, HintEntry> {
        const index = new Map<string, HintEntry>();
        for (const word of this.getDeconstructions().keys()) {
            if (!modeSet.has(word)) continue;
            if (word.length > MAX_HINT_COMPOUND_LENGTH) continue;
            for (const syllable of extractSyllables(word)) {
                let entry = index.get(syllable);
                if (!entry) {
                    entry = { words: [], seen: 0 };
                    index.set(syllable, entry);
                }
                entry.seen++;
                if (entry.words.length < MAX_HINT_WORDS_PER_SYLLABLE) {
                    entry.words.push(word);
                } else {
                    const h = hashCandidate(word, syllable);
                    if (h % entry.seen < MAX_HINT_WORDS_PER_SYLLABLE) {
                        entry.words[h % MAX_HINT_WORDS_PER_SYLLABLE] = word;
                    }
                }
            }
        }
        return index;
    }

    private buildDeconstructions(dofusWords: readonly string[], allWords: ReadonlySet<string>): Map<string, string[]> {
        const result = new Map<string, string[]>();
        for (const word of dofusWords) {
            if (word.length < 7) continue;
            const parts: string[] = [];
            let remaining = word;
            let possible = true;

            while (remaining.length > 0) {
                let found = false;
                for (let len = Math.min(remaining.length, 12); len >= 3; len--) {
                    const sub = remaining.substring(0, len);
                    if (allWords.has(sub)) {
                        parts.push(sub);
                        remaining = remaining.substring(len);
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    for (const tiny of TINY_WORDS) {
                        if (remaining.startsWith(tiny)) {
                            parts.push(tiny);
                            remaining = remaining.substring(tiny.length);
                            found = true;
                            break;
                        }
                    }
                }
                if (!found) {
                    possible = false;
                    break;
                }
            }

            if (possible && parts.length >= 2) result.set(word, parts);
        }
        return result;
    }

    /**
     * Entrée douteuse : composé collé long (déconstructible en plusieurs mots,
     * > 10 lettres). Ces formes restent valides (couverture complète) mais
     * passent après les mots naturels dans les tirages, indices et le bot.
     */
    public isSuspiciousCompound(word: string): boolean {
        if (word.length <= 10) return false;
        return this.getSuspiciousCompounds().has(normalizeBombWord(word));
    }

    private buildSyllableIndex(
        modeWords: readonly string[],
        dofusSet: ReadonlySet<string>,
    ): Map<string, SyllableEntry> {
        const index = new Map<string, SyllableEntry>();
        // Priorité aux mots Dofus de 4-10 lettres, puis 4-10, puis Dofus, puis le reste.
        const tiers: [string[], string[], string[], string[]] = [[], [], [], []];

        for (const word of modeWords) {
            if (word.length < MIN_INDEXED_WORD_LENGTH || word.length > MAX_INDEXED_WORD_LENGTH) continue;
            const isDofus = dofusSet.has(word);
            const preferredLength = word.length >= 4 && word.length <= 10;
            let tier = 3;
            if (this.isSuspiciousCompound(word)) tier = 3;
            else if (isDofus && preferredLength) tier = 0;
            else if (preferredLength) tier = 1;
            else if (isDofus) tier = 2;
            tiers[tier].push(word);
        }

        for (const words of tiers) {
            if (words.length === 0) continue;
            for (const entry of index.values()) {
                entry.tierStart = entry.words.length;
                entry.seenInTier = 0;
            }
            for (const word of words) {
                const len = word.length;
                const syllables = extractSyllables(word);
                for (const syllable of syllables) {
                    let entry = index.get(syllable);
                    if (!entry) {
                        entry = {
                            counts: new Uint32Array(MAX_INDEXED_WORD_LENGTH + 1),
                            words: [],
                            tierStart: 0,
                            seenInTier: 0,
                        };
                        index.set(syllable, entry);
                    }
                    entry.counts[len]++;
                    if (entry.words.length < MAX_CANDIDATES_PER_SYLLABLE) {
                        entry.words.push(word);
                        entry.seenInTier++;
                    } else if (entry.tierStart < MAX_CANDIDATES_PER_SYLLABLE) {
                        // Réservoir borné à l'intérieur du tiers courant uniquement :
                        // les tiers prioritaires déjà présents ne sont jamais remplacés.
                        entry.seenInTier++;
                        const available = MAX_CANDIDATES_PER_SYLLABLE - entry.tierStart;
                        const h = hashCandidate(word, syllable);
                        if (h % entry.seenInTier < available) {
                            entry.words[entry.tierStart + (h % available)] = word;
                        }
                    }
                }
            }
        }

        for (const entry of index.values()) {
            entry.tierStart = 0;
            entry.seenInTier = 0;
        }
        return index;
    }

    public getWordCount(mode: DictionaryMode): number {
        return this.lists[mode].length;
    }

    public getModeWords(mode: DictionaryMode): readonly string[] {
        return this.lists[mode];
    }

    public hasNormalizedWord(mode: DictionaryMode, gluedWord: string): boolean {
        return this.sets[mode].has(gluedWord) || ALWAYS_VALID.has(gluedWord);
    }

    public isDofusWord(normalizedWord: string): boolean {
        return this.dofusSet.has(normalizedWord);
    }

    /** Validation complète (normalisation NFD + espaces retirés + longueur min). */
    public isValidWord(mode: DictionaryMode, word: string, minWordLength = 1): boolean {
        const glue = normalizeBombWord(word).replace(/\s+/g, "");
        return this.isValidNormalizedWord(mode, glue, minWordLength);
    }

    /** Validation O(1) d'un mot déjà normalisé et sans espaces (contrat de `submitWord`). */
    public isValidNormalizedWord(mode: DictionaryMode, glueWord: string, minWordLength = 1): boolean {
        const min = sanitizeMinWordLength(minWordLength);
        if (glueWord.length < min) return false;
        return this.sets[mode].has(glueWord) || ALWAYS_VALID.has(glueWord);
    }

    public getCategory(word: string): string | null {
        return this.categories.get(normalizeBombWord(word)) ?? null;
    }

    public getDeconstruction(word: string): readonly string[] | null {
        return this.getDeconstructions().get(normalizeBombWord(word)) ?? null;
    }

    /** Indices affichés (parties composées masquées) dérivés d'un mot candidat. */
    public getHintParts(word: string, rng: () => number = Math.random): string[] {
        const parts = this.getDeconstruction(word);
        if (!parts || parts.length <= 1) return [];
        const indices = Array.from({ length: parts.length }, (_, i) => i);
        for (let i = indices.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [indices[i], indices[j]] = [indices[j], indices[i]];
        }
        const selected = new Set(indices.slice(0, Math.min(2, indices.length)));
        return parts.map((part, i) => (selected.has(i) ? part : ""));
    }

    public getSyllables(mode: DictionaryMode): string[] {
        return Array.from(this.getSyllableIndex(mode).keys());
    }

    public getSyllableCandidates(mode: DictionaryMode, syllable: string): readonly string[] {
        const entry = this.getSyllableIndex(mode).get(normalizeBombWord(syllable));
        return entry ? entry.words : [];
    }

    public getPlayableCount(mode: DictionaryMode, syllable: string, minWordLength = 1): number {
        const entry = this.getSyllableIndex(mode).get(normalizeBombWord(syllable));
        if (!entry) return 0;
        return countWordsFrom(entry, clampMinLengthToIndex(sanitizeMinWordLength(minWordLength)));
    }

    public getIndexStats(mode: DictionaryMode): SyllableIndexStats {
        let maxCandidates = 0;
        let totalCandidates = 0;
        const index = this.getSyllableIndex(mode);
        for (const entry of index.values()) {
            const count = entry.words.length;
            if (count > maxCandidates) maxCandidates = count;
            totalCandidates += count;
        }
        return {
            syllableCount: index.size,
            maxCandidates,
            totalCandidates,
        };
    }

    /** Candidats du bot issus de l'index (aucun scan du dictionnaire complet). */
    public getBotCandidates(options: BotCandidateOptions): string[] {
        const syllable = normalizeBombWord(options.syllable).replace(/\s+/g, "");
        const entry = this.getSyllableIndex(options.mode).get(syllable);
        if (!entry) return [];

        const minLength = sanitizeMinWordLength(options.minWordLength);
        const used = options.usedWords;
        const limit = Math.max(
            1,
            Math.min(options.limit ?? MAX_CANDIDATES_PER_SYLLABLE, MAX_CANDIDATES_PER_SYLLABLE),
        );

        const available = entry.words.filter(
            (w) => w.includes(syllable) && w.length >= minLength && !(used && used.has(w)),
        );
        if (available.length === 0) return [];

        const medium = available.filter((w) => w.length >= 5 && w.length <= 10);
        const cleanMedium = medium.filter((w) => !this.isSuspiciousCompound(w));
        if (cleanMedium.length >= 3) return cleanMedium.slice(0, limit);
        if (medium.length >= 3) return medium.slice(0, limit);

        const natural = available.filter((w) => w.length >= 4 && w.length <= 12);
        const cleanNatural = natural.filter((w) => !this.isSuspiciousCompound(w));
        if (cleanNatural.length > 0) return cleanNatural.slice(0, limit);
        if (natural.length > 0) return natural.slice(0, limit);

        return available.slice(0, limit);
    }

    /** Mot d'indice proposé à l'explosion (même index borné, sans scan). */
    public findHintWord(
        mode: DictionaryMode,
        syllable: string,
        usedWords?: ReadonlySet<string>,
        minWordLength = 1,
    ): string | null {
        const normalizedSyllable = normalizeBombWord(syllable).replace(/\s+/g, "");
        const entry = this.getSyllableIndex(mode).get(normalizedSyllable);
        if (!entry) return null;
        const minLength = sanitizeMinWordLength(minWordLength);
        const available = entry.words.filter(
            (w) => w.length >= minLength && !(usedWords && usedWords.has(w)),
        );
        if (available.length === 0) return null;
        const preferred = available.filter((w) => w.length >= 4 && w.length <= 10);
        const cleanPreferred = preferred.filter((w) => !this.isSuspiciousCompound(w));
        if (cleanPreferred.length > 0) return cleanPreferred[0];
        const pool = preferred.length > 0 ? preferred : available;
        return pool[0];
    }

    public pickSyllable(options: SyllablePickOptions): SyllablePick | null {
        const mode = options.mode;
        const difficulty = options.difficulty ?? "medium";
        const minLength = clampMinLengthToIndex(sanitizeMinWordLength(options.minWordLength));
        const rng = options.rng ?? Math.random;
        const index = this.getSyllableIndex(mode);
        if (index.size === 0) return null;

        const recent = (options.recentSyllables ?? [])
            .map((s) => normalizeBombWord(s))
            .filter(Boolean);
        const recentSet = new Set(recent);
        const lastSet = recent.length > 0 ? new Set([recent[recent.length - 1]]) : new Set<string>();

        const exclusions: Array<Set<string>> = [recentSet];
        if (lastSet.size !== recentSet.size) exclusions.push(lastSet);
        exclusions.push(new Set());

        for (const excluded of exclusions) {
            for (const threshold of [MIN_SYLLABLE_CANDIDATES, 1]) {
                const picked = this.pickWithExclusions(index, mode, difficulty, minLength, excluded, threshold, rng);
                if (picked) return picked;
            }
        }
        return null;
    }

    private pickWithExclusions(
        index: Map<string, SyllableEntry>,
        mode: DictionaryMode,
        difficulty: SyllableDifficulty,
        minLength: number,
        excluded: ReadonlySet<string>,
        threshold: number,
        rng: () => number,
    ): SyllablePick | null {
        const eligible: EligibleSyllable[] = [];
        for (const [syllable, entry] of index) {
            if (excluded.has(syllable)) continue;
            const count = countWordsFrom(entry, minLength);
            if (count < threshold) continue;
            if (!entry.words.some((w) => w.length >= minLength && w.includes(syllable))) continue;
            const common = minLength <= 8
                ? countWordsFrom(entry, Math.max(4, minLength), 8)
                : 0;
            eligible.push({ syllable, entry, count, common, weight: 0 });
        }
        if (eligible.length === 0) return null;

        let chosen: EligibleSyllable | null = null;
        const twoLetter = eligible.filter((item) => item.syllable.length === 2);
        const threeLetter = eligible.filter((item) => item.syllable.length === 3);

        if (difficulty === "easy") {
            const commonTwo = twoLetter.filter((item) => item.common >= threshold);
            if (commonTwo.length > 0) {
                for (const item of commonTwo) item.weight = item.common;
                chosen = pickWeighted(commonTwo, rng);
            } else if (twoLetter.length > 0) {
                for (const item of twoLetter) item.weight = item.count;
                chosen = pickWeighted(twoLetter, rng);
            }
        } else if (difficulty === "hard") {
            const rareThree = threeLetter.filter(
                (item) => item.count >= threshold && item.count <= HARD_RARE_MAX_CANDIDATES,
            );
            const pool = rareThree.length > 0 ? rareThree : threeLetter;
            if (pool.length > 0) {
                for (const item of pool) item.weight = 1 / item.count;
                chosen = pickWeighted(pool, rng);
            }
        }

        if (!chosen && difficulty === "medium") {
            const useTwo = twoLetter.length > 0 && (threeLetter.length === 0 || rng() < 0.7);
            const pool = useTwo ? twoLetter : threeLetter;
            if (pool.length > 0) {
                for (const item of pool) item.weight = Math.sqrt(item.count);
                chosen = pickWeighted(pool, rng);
            }
        }

        if (!chosen) {
            for (const item of eligible) item.weight = Math.sqrt(item.count);
            chosen = pickWeighted(eligible, rng);
        }

        const candidates = chosen.entry.words.filter(
            (w) => w.length >= minLength && w.includes(chosen!.syllable),
        );
        if (candidates.length === 0) return null;
        let wordPool = candidates;
        if (difficulty === "easy") {
            const preferred = candidates.filter((w) => w.length >= 4 && w.length <= 8);
            if (preferred.length > 0) wordPool = preferred;
        } else {
            const preferred = candidates.filter((w) => w.length >= 4 && w.length <= 10);
            if (preferred.length > 0) wordPool = preferred;
        }
        // Qualité : hors composés collés longs quand des mots naturels existent.
        const cleanPool = wordPool.filter((w) => !this.isSuspiciousCompound(w));
        if (cleanPool.length > 0) wordPool = cleanPool;
        let word = pickRandom(wordPool, rng);
        // Conserver la fonction d'indices (mots composés) hors difficulté facile :
        // le mot porteur reste cohérent avec la syllabe et le dictionnaire actif.
        if (difficulty !== "easy" && rng() < HINT_WORD_CHANCE) {
            const hintEntry = this.getHintIndex(mode).get(chosen.syllable);
            const hintPool = hintEntry
                ? hintEntry.words.filter(
                    (w) => w.length >= minLength
                        && w.length <= MAX_HINT_COMPOUND_LENGTH
                        && w.includes(chosen!.syllable),
                )
                : [];
            if (hintPool.length > 0) word = pickRandom(hintPool, rng);
        }
        const category = this.getCategory(word) ?? (mode === "dofus" ? "Lore Dofus" : null);
        return {
            syllable: chosen.syllable,
            word,
            category,
            candidateCount: chosen.count,
        };
    }
}

export interface LoadBombDictionaryOptions {
    baseDir?: string;
    dofusPath?: string;
    mixedPath?: string;
}

/**
 * Chargement disque dédié (seul point d'IO du module). Synchrone et paresseux :
 * appelé une fois par `SigilBombRoom` au premier salon.
 */
export function loadBombDictionaryFromFiles(options: LoadBombDictionaryOptions = {}): BombDictionary {
    const baseDir = options.baseDir ?? process.cwd();
    const dofusPath = options.dofusPath ?? path.join(baseDir, "public/game-data/bomb-dictionary.json");
    const mixedPath = options.mixedPath ?? path.join(baseDir, "public/game-data/bomb-dictionary-mixed.json");

    let dofusWords: string[] = [];
    let mixedWords: string[] = [];
    let categories: Record<string, string> | undefined;

    if (fs.existsSync(dofusPath)) {
        const data = JSON.parse(fs.readFileSync(dofusPath, "utf-8")) as {
            words?: unknown;
            categories?: Record<string, string>;
        };
        if (Array.isArray(data.words)) {
            dofusWords = data.words.filter((w): w is string => typeof w === "string");
        }
        if (data.categories && typeof data.categories === "object") {
            categories = data.categories;
        }
    }

    if (fs.existsSync(mixedPath)) {
        const data = JSON.parse(fs.readFileSync(mixedPath, "utf-8")) as { words?: unknown };
        if (Array.isArray(data.words)) {
            mixedWords = data.words.filter((w): w is string => typeof w === "string");
        }
    }

    return new BombDictionary({ dofusWords, mixedWords, categories });
}
