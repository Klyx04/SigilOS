/**
 * Recherche structurée de builds (galerie de stuff) — logique pure.
 *
 * Aucune I/O ici : filtres, correspondance et classement opèrent sur des
 * `BuildCandidate` déjà chargés (la requête Prisma bornée vit dans
 * `src/server/search/tools/builds.ts`). Tout est déterministe et testable.
 *
 * Conventions mesurées dans le dépôt :
 *   · éléments Dofusbook (`previewData.elements`) : `fo` = Force/Terre,
 *     `in` = Intelligence/Feu, `ch` = Chance/Eau, `ag` = Agilité/Air ;
 *   · `GalleryBuild.classId` est stocké en **chaîne numérique Dofusbook**
 *     (`"1"` Féca … `"19"` Forgelance, `"20"` Bellaphone) — voir
 *     `resolveGalleryClassId` / `canonicalClassId` ;
 *   · `previewData.level`, `previewData.stats.pa/pm`, `previewData.elements`.
 */
import { DOFUS_CLASSES, getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import type { SearchElement, SearchIntent } from "@/lib/search/contract";

export const ELEMENT_STAT_KEY: Readonly<Record<Exclude<SearchElement, "multi">, "fo" | "in" | "ch" | "ag">> = {
    terre: "fo",
    feu: "in",
    eau: "ch",
    air: "ag",
};

export const ELEMENT_LABEL: Readonly<Record<SearchElement, string>> = {
    terre: "Terre",
    feu: "Feu",
    eau: "Eau",
    air: "Air",
    multi: "Multi",
};

/** Tolérance appliquée quand un niveau exact est demandé (« stuff eau 200 »). */
export const LEVEL_TOLERANCE = 20;

/**
 * Seuil de domination d'un élément : un élément est dominant si sa valeur est
 * strictement positive et représente au moins 70 % de la plus haute
 * caractéristique élémentaire du build. Deux éléments dominants ou plus ⇒ multi.
 */
export const ELEMENT_DOMINANCE_RATIO = 0.7;

/** Seuils appliqués aux requêtes « beaucoup de PA / PM ». */
export const HIGH_PA_THRESHOLD = 10;
export const HIGH_PM_THRESHOLD = 5;

export const MIN_BUILD_LEVEL = 1;
export const MAX_BUILD_LEVEL = 200;

type ElementOnly = Exclude<SearchElement, "multi">;

const ELEMENTS_ONLY: readonly ElementOnly[] = ["terre", "feu", "eau", "air"];

const BI_ELEMENT_TAGS: Readonly<Record<string, readonly [ElementOnly, ElementOnly]>> = {
    terrefeu: ["terre", "feu"],
    terreeau: ["terre", "eau"],
    terreair: ["terre", "air"],
    feueau: ["feu", "eau"],
    feuair: ["feu", "air"],
    eauair: ["eau", "air"],
};

/** Alias communautaires explicites (normalisés : minuscules, sans accent). */
const CLASS_ALIASES: Readonly<Record<string, readonly string[]>> = {
    bellaphone: ["bella", "bellas"],
    cra: ["cras"],
    ecaflip: ["eca", "flips"],
    eliotrope: ["elio", "elios"],
    eniripsa: ["eni", "eniripsas"],
    enutrof: ["enu", "enus"],
    feca: ["fecas"],
    forgelance: ["forge", "forgel", "forges"],
    huppermage: ["hupper", "hupp"],
    iop: ["yop", "yops", "iops"],
    osamodas: ["osa", "osas"],
    ouginak: ["oug", "ougs"],
    pandawa: ["panda", "pandas"],
    roublard: ["roub", "roubs"],
    sacrieur: ["sacri", "sacris"],
    sadida: ["sadi", "sadis"],
    sram: ["srams"],
    steamer: ["steam", "steams"],
    xelor: ["xel", "xels"],
    zobal: ["zobs"],
};

const STOP_WORDS = new Set([
    "a", "au", "aux", "avec", "bcp", "beaucoup", "build", "builds", "cherche", "chercher",
    "dans", "de", "des", "du", "element", "elements", "en", "est", "et", "galerie", "gros", "grosse",
    "la", "le", "les", "liste", "lvl", "lv", "ma", "max", "maximum", "mes", "mon", "niv", "niveau",
    "pa", "par", "pas", "plein", "pm", "po", "pour", "qui", "recherche", "sont", "stp", "stuff",
    "stuffs", "sur", "svp", "top", "trouve", "trouver", "un", "une", "voir",
]);

const HIGH_CUE_PATTERN = /\b(beaucoup|plein|max|maximum|bcp|gros|grosse|trop)\b/;

// -----------------------------------------------------------------------------
// Normalisation
// -----------------------------------------------------------------------------

/** Minuscules, accents retirés, espaces réduits (comparaison FR tolérante). */
export function normalizeSearchText(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

function finiteNumber(value: unknown): number | null {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string" && value.trim() && /^-?\d+(?:[.,]\d+)?$/.test(value.trim())) {
        const parsed = Number(value.trim().replace(",", "."));
        return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
}

function clampLevel(value: number): number {
    return Math.min(MAX_BUILD_LEVEL, Math.max(MIN_BUILD_LEVEL, Math.round(value)));
}

// -----------------------------------------------------------------------------
// Classes Dofus
// -----------------------------------------------------------------------------

export type BuildClassInfo = {
    /** Identifiant stocké dans `GalleryBuild.classId` (chaîne numérique Dofusbook). */
    classId: string;
    /** Slug stable (`iop`, `feca`…). */
    id: string;
    name: string;
    icon: string;
};

type ClassLookupEntry = BuildClassInfo & {
    exactKeys: readonly string[];
    fuzzyKeys: readonly string[];
};

function editDistance(a: string, b: string): number {
    const la = a.length;
    const lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;
    const d: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
    for (let i = 0; i <= la; i += 1) d[i][0] = i;
    for (let j = 0; j <= lb; j += 1) d[0][j] = j;
    for (let i = 1; i <= la; i += 1) {
        for (let j = 1; j <= lb; j += 1) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
            // Transposition adjacente (« sarm » → « sram »).
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
            }
        }
    }
    return d[la][lb];
}

function fuzzyThreshold(a: string, b: string): number {
    const shorter = Math.min(a.length, b.length);
    const longer = Math.max(a.length, b.length);
    if (shorter < 4) return 0;
    if (longer >= 8 && shorter >= 6) return 2;
    return longer >= 4 ? 1 : 0;
}

const CLASS_LOOKUP: readonly ClassLookupEntry[] = DOFUS_CLASSES.map((cls) => {
    const normalizedName = normalizeSearchText(cls.name);
    const aliases = (CLASS_ALIASES[cls.id] ?? []).map((alias) => normalizeSearchText(alias));
    return {
        classId: String(cls.dofusbookId),
        id: cls.id,
        name: cls.name,
        icon: cls.icon,
        exactKeys: [...new Set([cls.id, normalizedName, String(cls.dofusbookId), ...aliases])],
        fuzzyKeys: [cls.id, normalizedName],
    };
});

const CLASS_EXACT = new Map<string, ClassLookupEntry>();
for (const entry of CLASS_LOOKUP) {
    for (const key of entry.exactKeys) {
        if (!CLASS_EXACT.has(key)) CLASS_EXACT.set(key, entry);
    }
}

function toBuildClassInfo(entry: ClassLookupEntry): BuildClassInfo {
    return { classId: entry.classId, id: entry.id, name: entry.name, icon: entry.icon };
}

/**
 * Résout un nom, un slug, un alias ou un id Dofusbook vers le `classId`
 * réellement stocké dans `GalleryBuild.classId` (chaîne numérique Dofusbook).
 * Tolère accents, casse, alias (« yop », « panda », « forge »…) et une faute
 * simple (distance d'édition 1, ou 2 sur les noms longs).
 */
export function resolveBuildClassId(value: unknown): string | null {
    if (typeof value === "number") {
        if (!Number.isInteger(value)) return null;
        return getDofusClassByDofusbookId(value) ? String(value) : null;
    }
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
        const numeric = Number(trimmed);
        return getDofusClassByDofusbookId(numeric) ? String(numeric) : null;
    }
    const normalized = normalizeSearchText(trimmed);
    if (!normalized) return null;
    const exact = CLASS_EXACT.get(normalized);
    if (exact) return exact.classId;

    let best: { entry: ClassLookupEntry; distance: number } | null = null;
    for (const entry of CLASS_LOOKUP) {
        for (const candidate of entry.fuzzyKeys) {
            const threshold = fuzzyThreshold(normalized, candidate);
            if (threshold === 0) continue;
            if (Math.abs(normalized.length - candidate.length) > threshold) continue;
            const distance = editDistance(normalized, candidate);
            if (distance <= threshold && (!best || distance < best.distance)) {
                best = { entry, distance };
            }
        }
    }
    return best ? best.entry.classId : null;
}

/** Infos d'affichage (nom, icône) d'une classe à partir de son id/slug/libellé. */
export function getBuildClassInfo(value: unknown): BuildClassInfo | null {
    const classId = resolveBuildClassId(value);
    if (!classId) return null;
    const entry = CLASS_EXACT.get(classId);
    return entry ? toBuildClassInfo(entry) : null;
}

// -----------------------------------------------------------------------------
// previewData et candidats
// -----------------------------------------------------------------------------

export type BuildCandidate = {
    id: string;
    name: string;
    tags?: readonly string[] | null;
    classId?: string | number | null;
    previewData?: unknown;
    votesCount?: number | null;
    authorPseudo?: string | null;
    authorAliases?: readonly (string | null | undefined)[];
};

export type ParsedBuildPreview = {
    level: number | null;
    pa: number | null;
    pm: number | null;
    classId: string | number | null;
    className: string | null;
    elements: Record<"fo" | "in" | "ch" | "ag", number>;
    damages: Partial<Record<ElementOnly, number>>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Lecture défensive de `previewData` (null, tableau, champs manquants ⇒ neutre). */
export function parseBuildPreview(raw: unknown): ParsedBuildPreview {
    const root = isRecord(raw) ? raw : {};
    const stats = isRecord(root.stats) ? root.stats : {};
    const elements = isRecord(root.elements) ? root.elements : {};
    const damages = isRecord(root.damages) ? root.damages : {};
    const levelRaw = finiteNumber(root.level);
    const level = levelRaw !== null && levelRaw > 0 ? levelRaw : null;
    const classIdRaw = root.classId;
    const classId = typeof classIdRaw === "string" || typeof classIdRaw === "number" ? classIdRaw : null;
    const classNameRaw = root.className;
    const className = typeof classNameRaw === "string" && classNameRaw.trim() ? classNameRaw.trim() : null;

    const parsedDamages: Partial<Record<ElementOnly, number>> = {};
    for (const element of ELEMENTS_ONLY) {
        const value = finiteNumber(damages[element]);
        if (value !== null) parsedDamages[element] = value;
    }

    return {
        level,
        pa: finiteNumber(stats.pa),
        pm: finiteNumber(stats.pm),
        classId,
        className,
        elements: {
            fo: finiteNumber(elements.fo) ?? 0,
            in: finiteNumber(elements.in) ?? 0,
            ch: finiteNumber(elements.ch) ?? 0,
            ag: finiteNumber(elements.ag) ?? 0,
        },
        damages: parsedDamages,
    };
}

function resolveCandidateClassId(build: BuildCandidate, preview: ParsedBuildPreview): string | null {
    return resolveBuildClassId(build.classId)
        ?? resolveBuildClassId(preview.classId)
        ?? resolveBuildClassId(preview.className);
}

function collectAuthorNames(build: BuildCandidate, authorPseudo?: string | null): string[] {
    const names: string[] = [];
    if (typeof authorPseudo === "string" && authorPseudo.trim()) names.push(authorPseudo);
    if (typeof build.authorPseudo === "string" && build.authorPseudo.trim()) names.push(build.authorPseudo);
    for (const alias of build.authorAliases ?? []) {
        if (typeof alias === "string" && alias.trim()) names.push(alias);
    }
    return names;
}

// -----------------------------------------------------------------------------
// Éléments
// -----------------------------------------------------------------------------

export type BuildElementProfile = {
    source: "preview" | "tags" | "none";
    /** Valeurs des 4 éléments (source `preview` uniquement). */
    values: Partial<Record<ElementOnly, number>>;
    /** Éléments dominants, du plus élevé au moins élevé. */
    dominant: ElementOnly[];
    isMulti: boolean;
};

function elementProfileFromPreview(preview: ParsedBuildPreview): BuildElementProfile | null {
    const values: Record<ElementOnly, number> = {
        terre: preview.elements.fo,
        feu: preview.elements.in,
        eau: preview.elements.ch,
        air: preview.elements.ag,
    };
    const maxValue = Math.max(...ELEMENTS_ONLY.map((element) => values[element]));
    if (!(maxValue > 0)) return null;
    const dominant = ELEMENTS_ONLY
        .filter((element) => values[element] > 0 && values[element] >= maxValue * ELEMENT_DOMINANCE_RATIO)
        .sort((a, b) => values[b] - values[a]);
    return {
        source: "preview",
        values,
        dominant,
        isMulti: dominant.length >= 2,
    };
}

function elementProfileFromTags(tags: readonly string[] | null | undefined): BuildElementProfile | null {
    const found = new Set<ElementOnly>();
    let tagMulti = false;
    for (const rawTag of tags ?? []) {
        if (typeof rawTag !== "string") continue;
        const tag = normalizeSearchText(rawTag).replace(/[^a-z0-9]/g, "");
        if (!tag) continue;
        if (tag === "multi" || tag === "multinocrit" || tag === "multielement") {
            tagMulti = true;
            continue;
        }
        if ((ELEMENTS_ONLY as readonly string[]).includes(tag)) {
            found.add(tag as ElementOnly);
            continue;
        }
        const pair = BI_ELEMENT_TAGS[tag];
        if (pair) {
            found.add(pair[0]);
            found.add(pair[1]);
            tagMulti = true;
        }
    }
    if (found.size === 0 && !tagMulti) return null;
    const dominant = ELEMENTS_ONLY.filter((element) => found.has(element));
    return {
        source: "tags",
        values: {},
        dominant,
        isMulti: tagMulti || found.size >= 2,
    };
}

/** Profil élémentaire d'un build : stats réelles d'abord, tags en repli. */
export function getBuildElementProfile(build: BuildCandidate, preview?: ParsedBuildPreview): BuildElementProfile {
    const parsed = preview ?? parseBuildPreview(build.previewData);
    const fromPreview = elementProfileFromPreview(parsed);
    if (fromPreview) return fromPreview;
    return elementProfileFromTags(build.tags) ?? { source: "none", values: {}, dominant: [], isMulti: false };
}

function elementProfileMatches(profile: BuildElementProfile, element: SearchElement): boolean {
    if (element === "multi") return profile.isMulti;
    return profile.dominant.includes(element);
}

// -----------------------------------------------------------------------------
// Critères extraits de l'intention
// -----------------------------------------------------------------------------

export type BuildSearchCriteria = {
    elements: SearchElement[];
    classId: string | null;
    /** Niveau exact demandé (affichage / tolérance), sinon null. */
    exactLevel: number | null;
    minLevel: number | null;
    maxLevel: number | null;
    author: string | null;
    minPa: number | null;
    minPm: number | null;
    textTerms: string[];
};

function detectElementsInText(normalizedText: string): SearchElement[] {
    const tokens = new Set(normalizedText.split(/[^a-z0-9]+/).filter(Boolean));
    const found: SearchElement[] = [];
    for (const element of ELEMENTS_ONLY) {
        if (tokens.has(element)) found.push(element);
    }
    if (
        tokens.has("multi")
        || tokens.has("multielement")
        || /\bmulti[- ]?elements?\b/.test(normalizedText)
    ) {
        found.push("multi");
    }
    return found;
}

function detectClassInText(normalizedText: string): string | null {
    for (const token of normalizedText.split(/[^a-z0-9]+/).filter(Boolean)) {
        // Un nombre nu dans le texte est un niveau, pas un id de classe.
        if (/^\d+$/.test(token)) continue;
        const resolved = resolveBuildClassId(token);
        if (resolved) return resolved;
    }
    return null;
}

function extractRequestedLevelFromText(normalizedText: string): number | null {
    if (!normalizedText) return null;
    const explicit = normalizedText.match(/\b(?:niveau|niv\.?|lvl|lv)\s*(\d{1,3})\b/);
    if (explicit) {
        const value = Number(explicit[1]);
        if (Number.isInteger(value) && value >= MIN_BUILD_LEVEL && value <= MAX_BUILD_LEVEL) return value;
    }
    const matches = normalizedText.matchAll(/\b(\d{1,3})\b(?!\s*(?:(?:pa|pm|po|votes?)\b|%))/g);
    for (const match of matches) {
        const value = Number(match[1]);
        if (Number.isInteger(value) && value >= MIN_BUILD_LEVEL && value <= MAX_BUILD_LEVEL) return value;
    }
    return null;
}

function extractTextTerms(normalizedText: string): string[] {
    const seen = new Set<string>();
    for (const token of normalizedText.split(/[^a-z0-9]+/)) {
        if (!token || token.length < 2) continue;
        if (/^\d+$/.test(token)) continue;
        if (STOP_WORDS.has(token)) continue;
        seen.add(token);
        if (seen.size >= 12) break;
    }
    return [...seen];
}

/** Transforme une intention (filtres du routeur + texte brut) en critères builds. */
export function extractBuildCriteria(intent: SearchIntent): BuildSearchCriteria {
    const rawQuery = typeof intent.rawQuery === "string" ? intent.rawQuery : "";
    const normalized = normalizeSearchText(rawQuery || intent.normalizedQuery || "");
    const filters = intent.filters ?? {};

    const routerElements = Array.isArray(filters.elements)
        ? filters.elements.filter((element): element is SearchElement =>
            element === "eau" || element === "feu" || element === "terre" || element === "air" || element === "multi",
        )
        : [];
    const elements = routerElements.length > 0
        ? [...new Set(routerElements)]
        : detectElementsInText(normalized);

    const classId = resolveBuildClassId(filters.className) ?? detectClassInText(normalized);

    let exactLevel: number | null = null;
    let minLevel: number | null = null;
    let maxLevel: number | null = null;
    const filterMin = finiteNumber(filters.minLevel);
    const filterMax = finiteNumber(filters.maxLevel);
    if (filterMin !== null || filterMax !== null) {
        const low = filterMin !== null ? clampLevel(filterMin) : MIN_BUILD_LEVEL;
        const high = filterMax !== null ? clampLevel(filterMax) : MAX_BUILD_LEVEL;
        minLevel = Math.min(low, high);
        maxLevel = Math.max(low, high);
    } else {
        const filterLevel = finiteNumber(filters.level);
        exactLevel = filterLevel !== null ? clampLevel(filterLevel) : extractRequestedLevelFromText(normalized);
        if (exactLevel !== null) {
            minLevel = Math.max(MIN_BUILD_LEVEL, exactLevel - LEVEL_TOLERANCE);
            maxLevel = Math.min(MAX_BUILD_LEVEL, exactLevel + LEVEL_TOLERANCE);
        }
    }

    let minPa: number | null = null;
    let minPm: number | null = null;
    if (HIGH_CUE_PATTERN.test(normalized)) {
        if (/\bpa\b/.test(normalized)) minPa = HIGH_PA_THRESHOLD;
        if (/\bpm\b/.test(normalized)) minPm = HIGH_PM_THRESHOLD;
    }

    const rawAuthor = typeof filters.author === "string" ? filters.author.trim() : "";
    const author = rawAuthor && normalizeSearchText(rawAuthor) ? rawAuthor : null;

    return {
        elements,
        classId,
        exactLevel,
        minLevel,
        maxLevel,
        author,
        minPa,
        minPm,
        textTerms: extractTextTerms(normalized),
    };
}

// -----------------------------------------------------------------------------
// Correspondance et classement
// -----------------------------------------------------------------------------

function safeVotes(build: BuildCandidate): number {
    const votes = finiteNumber(build.votesCount);
    return votes !== null && votes > 0 ? Math.floor(votes) : 0;
}

function matchesBuildCandidate(build: BuildCandidate, criteria: BuildSearchCriteria, authorPseudo?: string | null): boolean {
    const preview = parseBuildPreview(build.previewData);

    if (criteria.elements.length > 0) {
        const profile = getBuildElementProfile(build, preview);
        if (!criteria.elements.some((element) => elementProfileMatches(profile, element))) return false;
    }

    if (criteria.classId) {
        const candidateClassId = resolveCandidateClassId(build, preview);
        if (candidateClassId !== criteria.classId) return false;
    }

    if (criteria.minLevel !== null || criteria.maxLevel !== null) {
        if (preview.level === null) return false;
        if (criteria.minLevel !== null && preview.level < criteria.minLevel) return false;
        if (criteria.maxLevel !== null && preview.level > criteria.maxLevel) return false;
    }

    if (criteria.minPa !== null) {
        if (preview.pa === null || preview.pa < criteria.minPa) return false;
    }
    if (criteria.minPm !== null) {
        if (preview.pm === null || preview.pm < criteria.minPm) return false;
    }

    if (criteria.author) {
        const wanted = normalizeSearchText(criteria.author);
        if (wanted) {
            const names = collectAuthorNames(build, authorPseudo).map((name) => normalizeSearchText(name));
            if (!names.some((name) => name.includes(wanted))) return false;
        }
    }

    return true;
}

/**
 * Un build correspond-il aux critères de l'intention ?
 * Éléments (OR si plusieurs), classe, niveau (±20 sur un niveau exact),
 * seuils PA/PM (« beaucoup de ») et auteur (pseudo, insensible accents/casse).
 */
export function matchBuild(
    build: BuildCandidate,
    intent: SearchIntent,
    authorPseudo?: string | null,
): boolean {
    return matchesBuildCandidate(build, extractBuildCriteria(intent), authorPseudo);
}

function scoreMatch(build: BuildCandidate, criteria: BuildSearchCriteria, authorPseudo?: string | null): number {
    const preview = parseBuildPreview(build.previewData);
    const name = normalizeSearchText(build.name);
    const tags = (build.tags ?? [])
        .filter((tag): tag is string => typeof tag === "string")
        .map((tag) => normalizeSearchText(tag))
        .join(" ");
    const authors = collectAuthorNames(build, authorPseudo).map((author) => normalizeSearchText(author));

    let score = 0;
    for (const term of criteria.textTerms) {
        if (name.includes(term)) score += 6;
        if (tags.includes(term)) score += 4;
        if (authors.some((author) => author.includes(term))) score += 3;
    }

    if (criteria.elements.length > 0) {
        const profile = getBuildElementProfile(build, preview);
        if (criteria.elements.some((element) => elementProfileMatches(profile, element))) score += 2;
    }

    if (criteria.classId && resolveCandidateClassId(build, preview) === criteria.classId) {
        score += 1;
    }

    return score;
}

/**
 * Score de pertinence (texte : nom +6, tag +4, auteur +3 ; élément +2 ;
 * classe +1). Les votes servent de départage dans `rankBuilds`.
 */
export function scoreBuild(
    build: BuildCandidate,
    intent: SearchIntent,
    authorPseudo?: string | null,
): number {
    return scoreMatch(build, extractBuildCriteria(intent), authorPseudo);
}

/**
 * Filtre (`matchBuild`) puis trie : pertinence décroissante, votes décroissants,
 * puis nom croissant (déterministe). `limit` optionnel borne le résultat.
 */
export function rankBuilds<T extends BuildCandidate>(
    builds: readonly T[],
    intent: SearchIntent,
    limit?: number,
): T[] {
    const criteria = extractBuildCriteria(intent);
    const ranked: Array<{ build: T; score: number; votes: number }> = [];
    for (const build of builds) {
        if (!matchesBuildCandidate(build, criteria)) continue;
        ranked.push({
            build,
            score: scoreMatch(build, criteria),
            votes: safeVotes(build),
        });
    }
    ranked.sort((a, b) =>
        b.score - a.score
        || b.votes - a.votes
        || a.build.name.localeCompare(b.build.name, "fr", { sensitivity: "base" })
        || a.build.id.localeCompare(b.build.id),
    );
    const bounded = typeof limit === "number" && Number.isFinite(limit)
        ? ranked.slice(0, Math.max(0, Math.floor(limit)))
        : ranked;
    return bounded.map((entry) => entry.build);
}

// -----------------------------------------------------------------------------
// Stats clés pour les faits de carte
// -----------------------------------------------------------------------------

export type DominantElementStat = {
    element: ElementOnly;
    value: number;
};

export type BuildKeyStats = {
    level: number | null;
    pa: number | null;
    pm: number | null;
    classId: string | null;
    className: string | null;
    classIcon: string | null;
    dominantElements: DominantElementStat[];
    isMulti: boolean;
    /** Pourcentages « Do élément » si `previewData.damages` est présent. */
    elementPercents: Partial<Record<ElementOnly, number>>;
};

/** Extrait les stats affichables (PA, PM, niveau, classe, éléments dominants). */
export function extractBuildKeyStats(build: BuildCandidate): BuildKeyStats {
    const preview = parseBuildPreview(build.previewData);
    const profile = elementProfileFromPreview(preview);
    const classInfo = getBuildClassInfo(resolveCandidateClassId(build, preview));

    let dominantElements: DominantElementStat[] = [];
    if (profile) {
        dominantElements = profile.dominant
            .map((element) => ({ element, value: profile.values[element] ?? 0 }))
            .sort((a, b) => b.value - a.value);
    }

    const elementPercents: Partial<Record<ElementOnly, number>> = {};
    for (const element of ELEMENTS_ONLY) {
        const percent = preview.damages[element];
        if (percent !== undefined && Number.isFinite(percent) && percent !== 0) {
            elementPercents[element] = percent;
        }
    }

    return {
        level: preview.level,
        pa: preview.pa,
        pm: preview.pm,
        classId: classInfo?.classId ?? null,
        className: classInfo?.name ?? null,
        classIcon: classInfo?.icon ?? null,
        dominantElements,
        isMulti: profile?.isMulti ?? false,
        elementPercents,
    };
}
