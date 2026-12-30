/**
 * Normalisation et tokenisation françaises pures du copilote de recherche.
 *
 * Règles (déterministes, sans dépendance) :
 *  - minuscules, ligatures œ/æ, accents retirés (NFD) ;
 *  - apostrophes et ponctuation remplacées par des espaces ;
 *  - élisions françaises retirées (`l'`, `d'`, `qu'`, `c'`, `n'`…) ;
 *  - pluriels simples retirés (`s`, `x` de `-aux`/`-eux`/`-oux`), avec une
 *    liste d'invariants (`dofus`, `succes`, `kamas`, `boss`, `cours`…).
 *
 * Les mêmes règles s'appliquent à la requête et au lexique : une comparaison
 * de tokens normalisés ne dépend jamais de la casse, des accents ou du pluriel.
 */

const APOSTROPHES = /[’'`´]/g;
const NON_ALPHANUMERIC = /[^a-z0-9]+/g;

/** Élisions françaises courantes (après éclatement sur l'apostrophe). */
const ELISIONS = new Set([
    "l",
    "d",
    "qu",
    "c",
    "j",
    "m",
    "t",
    "s",
    "n",
    "jusqu",
    "lorsqu",
    "puisqu",
    "quelqu",
    "quoiqu",
    "presqu",
]);

/** Mots qui se terminent par `s`/`x` sans être des pluriels à tronquer. */
const KEEP_PLURAL = new Set([
    "dofus",
    "succes",
    "kamas",
    "boss",
    "cours",
    "tapis",
    "prix",
    "fils",
    "sens",
    "plus",
    "moins",
    "dans",
    "sans",
    "sous",
    "tous",
    "vous",
    "nous",
    "mes",
    "tes",
    "ses",
    "les",
    "des",
    "ces",
    "eux",
    "deux",
    "trois",
    "faux",
    "mieux",
    "vieux",
    "yeux",
    "cieux",
    "dieux",
    "stress",
    "process",
    "business",
]);

/**
 * Pluriel simple : retire un `s` final (hors invariants et `-ss`) ou le `x`
 * final des formes `-aux` / `-eux` / `-oux`. Volontairement conservateur.
 */
function stripSimplePlural(token: string): string {
    if (token.length < 4 || KEEP_PLURAL.has(token)) return token;
    if (token.endsWith("s") && !token.endsWith("ss")) return token.slice(0, -1);
    if (token.endsWith("x") && /(aux|eux|oux)$/.test(token)) return token.slice(0, -1);
    return token;
}

function toRawTokens(input: string): string[] {
    const lowered = (input ?? "")
        .toLowerCase()
        .replace(/œ/g, "oe")
        .replace(/æ/g, "ae");
    const withoutDiacritics = lowered.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const cleaned = withoutDiacritics.replace(APOSTROPHES, " ").replace(NON_ALPHANUMERIC, " ");
    return cleaned
        .split(/\s+/)
        .filter(Boolean)
        .map(stripSimplePlural)
        .filter((token) => token.length > 0 && !ELISIONS.has(token));
}

/** Normalise un texte FR en une chaîne de tokens séparés par une espace. */
export function normalizeSearchText(input: string): string {
    return toRawTokens(input).join(" ");
}

/** Tokenise un texte FR normalisé (mêmes règles que `normalizeSearchText`). */
export function tokenizeSearchText(input: string): string[] {
    return toRawTokens(input);
}

/**
 * Mots-outils français courants, sous leur forme normalisée. Les phrases
 * (ex. « qui a fait ») sont comparées sur la requête complète, pas sur ces
 * tokens filtrés.
 */
export const FRENCH_STOPWORDS: ReadonlySet<string> = new Set(
    [
        "le",
        "la",
        "les",
        "l",
        "un",
        "une",
        "des",
        "du",
        "de",
        "d",
        "au",
        "aux",
        "et",
        "ou",
        "donc",
        "ni",
        "mais",
        "car",
        "que",
        "qu",
        "qui",
        "quoi",
        "dont",
        "où",
        "en",
        "dans",
        "sur",
        "sous",
        "avec",
        "sans",
        "pour",
        "par",
        "vers",
        "entre",
        "chez",
        "ce",
        "cet",
        "cette",
        "ces",
        "mon",
        "ma",
        "mes",
        "ton",
        "ta",
        "tes",
        "son",
        "sa",
        "ses",
        "notre",
        "nos",
        "votre",
        "vos",
        "leur",
        "leurs",
        "me",
        "te",
        "se",
        "nous",
        "vous",
        "ils",
        "elles",
        "il",
        "elle",
        "on",
        "je",
        "tu",
        "est",
        "sont",
        "es",
        "suis",
        "sommes",
        "êtes",
        "etes",
        "soit",
        "avoir",
        "ai",
        "as",
        "a",
        "avons",
        "avez",
        "ont",
        "faire",
        "fait",
        "plus",
        "moins",
        "très",
        "tres",
        "bien",
        "tout",
        "tous",
        "toute",
        "toutes",
        "quel",
        "quelle",
        "quels",
        "quelles",
        "comment",
        "pourquoi",
        "quand",
        "combien",
    ]
        .map((word) => normalizeSearchText(word))
        .filter(Boolean),
);

/**
 * Distance d'édition de Levenshtein, bornée par `maxDistance` (retourne
 * `maxDistance + 1` dès que le seuil est dépassé pour éviter du travail inutile).
 */
export function editDistance(a: string, b: string, maxDistance = Number.POSITIVE_INFINITY): number {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > maxDistance) return maxDistance + 1;
    if (a.length === 0) return b.length <= maxDistance ? b.length : maxDistance + 1;
    if (b.length === 0) return a.length <= maxDistance ? a.length : maxDistance + 1;

    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
        const current = new Array<number>(b.length + 1);
        current[0] = i;
        let rowMin = current[0];
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            const value = Math.min(
                (previous[j] ?? 0) + 1,
                (current[j - 1] ?? 0) + 1,
                (previous[j - 1] ?? 0) + cost,
            );
            current[j] = value;
            if (value < rowMin) rowMin = value;
        }
        if (rowMin > maxDistance) return maxDistance + 1;
        previous = current;
    }
    const distance = previous[b.length] ?? maxDistance + 1;
    return distance <= maxDistance ? distance : maxDistance + 1;
}

function trigramDice(a: string, b: string): number {
    if (a.length < 3 || b.length < 3) return 0;
    const grams = (value: string): Set<string> => {
        const result = new Set<string>();
        for (let i = 0; i <= value.length - 3; i++) {
            result.add(value.slice(i, i + 3));
        }
        return result;
    };
    const left = grams(a);
    const right = grams(b);
    let intersection = 0;
    for (const gram of left) {
        if (right.has(gram)) intersection++;
    }
    const total = left.size + right.size;
    return total === 0 ? 0 : (2 * intersection) / total;
}

function isSingleDeletion(longer: string, shorter: string): boolean {
    if (longer.length !== shorter.length + 1) return false;
    for (let index = 0; index < longer.length; index++) {
        if (longer.slice(0, index) + longer.slice(index + 1) === shorter) return true;
    }
    return false;
}

function isAdjacentTransposition(left: string, right: string): boolean {
    if (left.length !== right.length) return false;
    let first = -1;
    for (let index = 0; index < left.length; index++) {
        if (left[index] !== right[index]) {
            first = index;
            break;
        }
    }
    if (first < 0 || first + 1 >= left.length) return false;
    if (left[first] !== right[first + 1] || left[first + 1] !== right[first]) return false;
    return (
        left.slice(0, first) + left[first + 1] + left[first] + left.slice(first + 2) === right
    );
}

/**
 * Tolérance aux fautes de frappe simple et conservatrice :
 *  - faute « lettre manquante » (token plus court d'un caractère que la cible) ;
 *  - même longueur : substitution/transposition proche (1 faute, 2 au-delà de
 *    8 caractères) ou trigrammes Dice ≥ 0,85, avec la même première lettre ;
 *  - lettre en trop tolérée uniquement sur les mots longs (≥ 7), pour éviter
 *    les faux positifs entre mots courts voisins (`guilde` ≠ `guide`).
 * Les tokens de moins de 4 caractères exigent une égalité exacte.
 */
export function isFuzzyTokenMatch(token: string, target: string): boolean {
    if (!token || !target) return false;
    if (token === target) return true;
    if (token.length < 4 || target.length < 4) return false;

    if (token.length < target.length) {
        return isSingleDeletion(target, token);
    }
    if (token.length > target.length) {
        return token.length >= 7 && isSingleDeletion(token, target);
    }

    if (token[0] !== target[0]) return false;
    if (isAdjacentTransposition(token, target)) return true;
    const maxDistance = token.length >= 8 ? 2 : 1;
    if (editDistance(token, target, maxDistance) <= maxDistance) return true;
    return token.length >= 5 && trigramDice(token, target) >= 0.85;
}
