/**
 * Routeur d'intention pur et déterministe du copilote de recherche.
 *
 * Aucun I/O, aucun accès base : une phrase française libre est normalisée,
 * comparée à un lexique Dofus (avec tolérance aux fautes et synonymes), puis
 * convertie en domaines ordonnés (max 4) et filtres structurés. Les dates
 * relatives sont calculées avec `now` injectable dans le fuseau Europe/Paris.
 */
import {
    COPILOT_DOMAINS,
    COPILOT_LIMITS,
    SEARCH_ELEMENTS,
    type SearchDomainId,
    type SearchElement,
    type SearchFilters,
    type SearchIntent,
} from "@/lib/search/contract";
import {
    FRENCH_STOPWORDS,
    isFuzzyTokenMatch,
    normalizeSearchText,
    tokenizeSearchText,
} from "@/lib/search/normalize";
import { DOFUS_CLASSES } from "@/lib/dofus-data";

const FUZZY_WEIGHT_FACTOR = 0.75;
const MIN_DOMAIN_SCORE = 1.5;
const FALLBACK_DOMAINS: SearchDomainId[] = ["pages", "members", "builds", "gameData"];
const FALLBACK_CONFIDENCE = 0.2;

type LexiconEntry = {
    term: string;
    isPhrase: boolean;
    weight: number;
};

type DomainLexicon = Partial<Record<SearchDomainId, readonly (string | readonly [string, number])[]>>;

function buildLexicon(definition: DomainLexicon): Record<SearchDomainId, LexiconEntry[]> {
    const result = {} as Record<SearchDomainId, LexiconEntry[]>;
    for (const domain of COPILOT_DOMAINS) {
        const entries = definition[domain] ?? [];
        result[domain] = entries
            .map((raw) => {
                const [rawTerm, rawWeight] = typeof raw === "string" ? [raw, undefined] : raw;
                const term = normalizeSearchText(rawTerm);
                const isPhrase = term.includes(" ");
                const weight = rawWeight ?? (isPhrase ? 4 : 2);
                return term ? { term, isPhrase, weight } : null;
            })
            .filter((entry): entry is LexiconEntry => entry !== null);
    }
    return result;
}

/**
 * Lexique Dofus / dashboard, volontairement resserré : un mot générique de
 * faible poids (`objet`, `legendaire`) ne suffit pas à lui seul à choisir un
 * domaine (seuil `MIN_DOMAIN_SCORE`).
 */
const DOMAIN_LEXICON = buildLexicon({
    pages: [
        "page",
        "tableau de bord",
        "dashboard",
        "accueil",
        "galerie de stuff",
        "galerie",
        "carte du monde",
        "worldmap",
        "annuaire",
        ["ou est", 3],
        ["comment aller", 3],
        "acceder",
        "parametre",
        "reglage",
        "marche",
        "planning",
        "calendrier",
        "hub",
        "guild hub",
        "profil",
    ],
    members: [
        "membre",
        "staff",
        "equipe",
        "roster",
        "annuaire",
        "doyen",
        ["doyenne", 4],
        "ancien",
        "ancienne",
        "anciennete",
        ["qui est", 3],
        "pseudo",
        "joueur",
    ],
    guildRules: ["reglement", "regle", "charte", "consigne", "presentation interieure"],
    services: [
        "service",
        "propose",
        "proposer",
        "proposent",
        "proposition",
        "prestataire",
        "disponible",
        "qui propose",
        "quel service",
    ],
    crafts: [
        "craft",
        "artisan",
        "fabrication",
        "fabriquer",
        "forger",
        "forge",
        "metier",
        ["objet legendaire", 3],
        ["legendaire", 1],
    ],
    loans: ["pret", "preter", "prete", "emprunt", "emprunter", "loan", "preteur"],
    builds: ["stuff", "build", "equipement", "tenue"],
    events: [
        "event",
        "evenement",
        "sortie",
        "agenda",
        "calendrier",
        "soiree",
        ["week end", 3],
        ["ce week end", 3],
        // Planification / programme : ce qui est prévu, planifié, organisé.
        ["planifie", 2],
        ["planifiee", 2],
        ["prevu", 2],
        ["prevue", 2],
        ["programme", 2],
        ["programmee", 2],
        ["organise", 2],
        ["organisee", 2],
        ["cette semaine", 2],
        ["cet apres midi", 2],
        ["ce soir", 2],
        ["ce matin", 2],
    ],
    missions: ["mission", "hebdomadaire", "hebdo", "guildaton", "mission de la semaine", "objectif de la semaine"],
    polls: ["sondage", "vote", "voter", "poll", "enquete"],
    minigames: [
        "mini jeu",
        "minijeu",
        "minigame",
        "gartic",
        "geoguess",
        "geoguesser",
        ["bomb", 2],
    ],
    dofusProgress: [
        ["qui a fait", 4],
        ["quel dofus", 3],
        ["progression dofus", 4],
        ["dofus", 1.5],
    ],
    rushProgress: ["sylvestre", "rush", "rush sylvestre", "ou en est", "ou en sont", "guide sylvestre", "avancement"],
    dungeons: ["donjon", "dj", "quete", "donjons et quetes", "run donjon"],
    achievements: [
        "succes",
        ["haut fait", 4],
        "achievement",
        "anomalie",
        "mob anomalie",
        "trophee",
        ["exploit", 2],
    ],
    docs: ["doc", "documentation", "guide", "tuto", "tutoriel", "wiki", "manuel", "faq", "aide"],
    gameData: [
        ["item", 3],
        ["objet", 1],
        "monstre",
        "encyclopedie",
        "bestiaire",
        "zone",
        ["est quoi", 4],
    ],
    almanax: ["almanax", "almanach", "offrande", "bonne fortune", "dofus du jour"],
    resources: ["ressource", "lien utile", "ressource utile", ["outil", 3], ["actualite", 2], ["news", 2]],
    commands: [
        ["commande", 4],
        ["commande slash", 4],
        ["guide des commandes", 4],
        ["travel", 3],
        ["slash", 3],
        ["bot", 2],
        ["discord", 2],
    ],
    changelog: ["changelog", "nouveaute", "mise a jour", "release", ["version", 2], "quoi de neuf"],
    tracker: ["tracker", "signalement", "bug", "feedback", ["probleme", 2]],
});

const CLASS_INDEX = DOFUS_CLASSES.map((name) => ({
    canonical: name,
    normalized: normalizeSearchText(name),
})).filter((entry) => entry.normalized.length > 0);

const AUTHOR_EXCLUDED_WORDS: ReadonlySet<string> = new Set(
    [
        "la",
        "le",
        "les",
        "guilde",
        "semaine",
        "monde",
        "ce",
        "cet",
        "cette",
        "un",
        "une",
        "des",
        "du",
        "dofus",
        "stuff",
        "build",
        "service",
        "services",
        "sylvestre",
        "classe",
        "niveau",
        "jeu",
        "jeux",
        "event",
        "events",
        "sondage",
        "sondages",
    ]
        .map((word) => normalizeSearchText(word))
        .filter(Boolean),
);

const GENERIC_TARGETS: ReadonlySet<string> = new Set(
    [
        "quel service",
        "quoi",
        "ce service",
        "un service",
        "des services",
        "les services",
        "service",
        "quelque chose",
        "item",
        "objet",
        "monstre",
        "boss",
        "zone",
        "donjon",
        "dofus",
        "ressource",
        "truc",
        "chose",
        "mob",
        "de",
        "du",
        "des",
        "les",
        "la",
        "le",
        "bot",
        "discord",
        "slash",
        "guide",
    ]
        .map((word) => normalizeSearchText(word))
        .filter(Boolean),
);

const DATE_BOUNDED_PERIODS: ReadonlySet<string> = new Set(["today", "tomorrow", "week", "weekend"]);

/**
 * Domaines dont l'outil accepte une cible libre (nom d'événement, de donjon,
 * d'objet, de sondage…) : sert de repli générique quand aucune règle
 * spécialisée n'a extrait de cible.
 */
const LOOSE_TARGET_DOMAINS: ReadonlySet<SearchDomainId> = new Set<SearchDomainId>([
    "events",
    "dungeons",
    "dofusProgress",
    "achievements",
    "loans",
    "polls",
    "missions",
    "resources",
    "docs",
    "gameData",
    "crafts",
    "services",
]);

const DOMAIN_KEYWORD_TOKENS: ReadonlySet<string> = new Set(
    Object.values(DOMAIN_LEXICON)
        .flat()
        .filter((entry) => !entry.isPhrase)
        .map((entry) => entry.term),
);

const TEMPORAL_TARGET_WORDS: ReadonlySet<string> = new Set(
    [
        "cette",
        "semaine",
        "weekend",
        "week",
        "end",
        "aujourd",
        "hui",
        "demain",
        "soir",
        "matin",
        "midi",
        "apres",
        "jour",
        "jours",
        "cours",
        "encours",
        "venir",
        "prochain",
        "prochaine",
        "prochainement",
        "planifie",
        "planifiee",
        "planifies",
        "planifiees",
        "prevu",
        "prevue",
        "prevus",
        "prevues",
        "programme",
        "programmee",
        "programmes",
        "programmees",
        "organise",
        "organisee",
        "organises",
        "organisees",
        "passe",
        "passee",
        "anterieur",
        "anterieure",
        "debut",
        "fin",
        "duree",
        "horaire",
        "heure",
        "heures",
        "date",
        "dates",
        // Qualificatifs génériques qui ne désignent jamais une cible nommée.
        "dernier",
        "derniere",
        "derniers",
        "dernieres",
        "recent",
        "recente",
        "recents",
        "recentes",
        "nouveau",
        "nouvelle",
        "nouveaux",
        "nouvelles",
        "premier",
        "premiere",
        "meilleur",
        "meilleure",
        "meilleurs",
        "meilleures",
        "utile",
        "utiles",
        "important",
        "importants",
        "importante",
        "importantes",
        "dispo",
        "disponible",
        "disponibles",
        "actif",
        "actifs",
        "active",
        "actives",
    ].map((word) => normalizeSearchText(word)),
);

const REQUEST_TARGET_WORDS: ReadonlySet<string> = new Set(
    [
        "cherche",
        "chercher",
        "cherches",
        "trouve",
        "trouver",
        "trouves",
        "trouvez",
        "montre",
        "montrer",
        "montrez",
        "voir",
        "vois",
        "liste",
        "lister",
        "donne",
        "donner",
        "donnez",
        "dis",
        "dire",
        "dites",
        "sais",
        "savoir",
        "besoin",
        "veux",
        "voudrais",
        "aimerais",
        "peux",
        "peut",
        "peuvent",
        "pourrais",
        "svp",
        "stp",
        "merci",
        "please",
        "bonjour",
        "bonsoir",
        "salut",
        "coucou",
        "hello",
        "monde",
        "info",
        "infos",
        "renseignement",
        "renseignements",
        "detail",
        "details",
        "question",
        "questions",
        "pas",
        "non",
        "oui",
        "ok",
        "okay",
    ].map((word) => normalizeSearchText(word)),
);

const LOOSE_TARGET_EXCLUDED: ReadonlySet<string> = new Set(
    [...FRENCH_STOPWORDS, ...GENERIC_TARGETS, ...DOMAIN_KEYWORD_TOKENS, ...TEMPORAL_TARGET_WORDS, ...REQUEST_TARGET_WORDS],
);

const MIN_LEVEL_WORDS = new Set(["min", "minimum", "mini"]);
const MAX_LEVEL_WORDS = new Set(["max", "maximum", "maxi"]);
const LEVEL_WORDS = new Set(["niveau", "niv", "lvl", "level"]);
const UPCOMING_WORDS = new Set([
    "prevu",
    "prevue",
    "prochain",
    "prochaine",
    "prochainement",
    "planifie",
    "planifiee",
    "venir",
]);
const PAST_WORDS = new Set(["passe", "passee", "anterieur", "anterieure"]);

type CalendarDate = { year: number; month: number; day: number };

const MONTHS: Record<string, number> = {
    janvier: 1,
    fevrier: 2,
    mars: 3,
    avril: 4,
    mai: 5,
    juin: 6,
    juillet: 7,
    aout: 8,
    septembre: 9,
    octobre: 10,
    novembre: 11,
    decembre: 12,
};

function pad2(value: number): string {
    return String(value).padStart(2, "0");
}

function formatCalendarDate(date: CalendarDate): string {
    return `${date.year}-${pad2(date.month)}-${pad2(date.day)}`;
}

function addDays(date: CalendarDate, days: number): CalendarDate {
    const value = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
    return {
        year: value.getUTCFullYear(),
        month: value.getUTCMonth() + 1,
        day: value.getUTCDate(),
    };
}

function weekdayOf(date: CalendarDate): number {
    return new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
}

function parisCalendarDate(now: Date): CalendarDate {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Europe/Paris",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(now);
    const byType: Record<string, string> = {};
    for (const part of parts) {
        if (part.type !== "literal") byType[part.type] = part.value;
    }
    return {
        year: Number(byType.year),
        month: Number(byType.month),
        day: Number(byType.day),
    };
}

/** Formate une date absolue en `AAAA-MM-JJ` dans le fuseau Europe/Paris. */
export function formatParisYmd(date: Date): string {
    return formatCalendarDate(parisCalendarDate(date));
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
    if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return false;
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return day <= maxDay;
}

function cleanTarget(raw: string): string | undefined {
    const cleaned = raw
        .replace(/[?.!,;:]+$/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 80);
    if (!cleaned) return undefined;
    const normalized = normalizeSearchText(cleaned);
    if (!normalized || GENERIC_TARGETS.has(normalized)) return undefined;
    return cleaned;
}

function extractAuthor(rawQuery: string, domains: SearchDomainId[]): string | undefined {
    if (domains.includes("rushProgress")) {
        const rushAuthor = rawQuery.match(/\bo[uù]\s+en\s+est\s+([\p{L}][\p{L}\p{N}_-]{1,29})\s+sur\b/iu);
        if (rushAuthor?.[1]) {
            const candidate = rushAuthor[1];
            const normalized = normalizeSearchText(candidate);
            if (normalized && !AUTHOR_EXCLUDED_WORDS.has(normalized) && !FRENCH_STOPWORDS.has(normalized)) {
                return candidate;
            }
        }
    }

    const pattern = /\b(?:de|par)\s+([\p{L}][\p{L}\p{N}_-]{1,29})/giu;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rawQuery)) !== null) {
        const candidate = match[1];
        if (!candidate) continue;
        const normalized = normalizeSearchText(candidate);
        if (!normalized || AUTHOR_EXCLUDED_WORDS.has(normalized) || FRENCH_STOPWORDS.has(normalized)) continue;
        return candidate;
    }
    return undefined;
}

function extractRushTarget(rawQuery: string): string | undefined {
    const match = rawQuery.match(
        /\bo[uù]\s+en\s+est\s+[\p{L}][\p{L}\p{N}_-]{1,29}\s+sur\s+(?:le\s+|la\s+|l['’]\s*)?([\p{L}][\p{L}\p{N}_ -]{1,39})/iu,
    );
    return match?.[1] ? cleanTarget(match[1]) : undefined;
}

function extractCommandTarget(rawQuery: string): string | undefined {
    const slash = rawQuery.match(/\/([a-z0-9_-]{2,30})\b/i);
    if (slash?.[1]) {
        const normalized = normalizeSearchText(slash[1]);
        if (normalized && !GENERIC_TARGETS.has(normalized)) return slash[1].toLowerCase();
    }
    const word = rawQuery.match(/\bcommandes?\s+\/?([a-z0-9_-]{2,30})\b/i);
    if (word?.[1]) {
        const normalized = normalizeSearchText(word[1]);
        if (normalized && !GENERIC_TARGETS.has(normalized)) return word[1].toLowerCase();
    }
    return undefined;
}

function extractServiceTarget(rawQuery: string): string | undefined {
    const patterns = [
        /\b(?:le|la|les|l['’])\s*([^?.!,;]{2,80}?)\s+(?:est|sont)\s+propos[\p{L}]*\b/iu,
        /\bpropos[\p{L}]*\s+(?:le\s+|la\s+|les\s+|l['’]\s*)?([^?.!,;]{2,80})/iu,
    ];
    for (const pattern of patterns) {
        const match = rawQuery.match(pattern);
        if (match?.[1]) {
            const target = cleanTarget(match[1]);
            if (target) return target;
        }
    }
    return undefined;
}

function extractGameDataTarget(rawQuery: string): string | undefined {
    const match = rawQuery.match(
        /\b(?:c['’]est\s+quoi|qu['’]est[- ]ce\s+que)\s+(?:(?:ce|cet|cette|ces|le|la|les|l['’])\s+)?([\p{L}][\p{L}\p{N}_'’ -]{1,60})/iu,
    );
    return match?.[1] ? cleanTarget(match[1]) : undefined;
}

/**
 * Repli générique : extrait les mots porteurs de la requête (hors mots-outils,
 * mots-clés de domaine, vocabulaire de période et verbes de demande). Couvre
 * toutes les formulations humaines sans règle adossée à un exemple précis
 * (« des dj planifiés cette semaine ? des krala? » → « krala »).
 */
function extractLooseTarget(
    rawQuery: string,
    domains: SearchDomainId[],
    author?: string,
): string | undefined {
    if (!domains.some((domain) => LOOSE_TARGET_DOMAINS.has(domain))) return undefined;
    const tokens = tokenizeSearchText(rawQuery);
    const authorTokens = new Set(author ? tokenizeSearchText(author) : []);
    const candidates: string[] = [];
    for (const token of tokens) {
        if (token.length < 2) continue;
        if (/^\d+$/.test(token)) continue;
        if (FRENCH_STOPWORDS.has(token)) continue;
        if (LOOSE_TARGET_EXCLUDED.has(token)) continue;
        if (authorTokens.has(token)) continue;
        candidates.push(token);
        if (candidates.length >= 3) break;
    }
    const target = candidates.join(" ").trim();
    return target ? cleanTarget(target) : undefined;
}

function extractTarget(rawQuery: string, domains: SearchDomainId[], author?: string): string | undefined {
    if (domains.includes("commands")) {
        const command = extractCommandTarget(rawQuery);
        if (command) return command;
    }
    if (domains.includes("services")) {
        const service = extractServiceTarget(rawQuery);
        if (service) return service;
    }
    if (domains.includes("rushProgress")) {
        const rush = extractRushTarget(rawQuery);
        if (rush) return rush;
    }
    if (domains.includes("gameData")) {
        const gameData = extractGameDataTarget(rawQuery);
        if (gameData) return gameData;
    }
    return extractLooseTarget(rawQuery, domains, author);
}

function extractFilters(
    rawQuery: string,
    normalizedQuery: string,
    tokens: string[],
    contentTokens: string[],
    domains: SearchDomainId[],
    now: Date,
): SearchFilters {
    const filters: SearchFilters = {};
    const tokenSet = new Set(tokens);
    const contentSet = new Set(contentTokens);

    const elements = SEARCH_ELEMENTS.filter((element) => tokenSet.has(element)) as SearchElement[];
    if (elements.length > 0) filters.elements = elements;

    let className: string | undefined;
    for (const token of contentTokens) {
        const exact = CLASS_INDEX.find((entry) => entry.normalized === token);
        if (exact) {
            className = exact.canonical;
            break;
        }
    }
    if (!className) {
        for (const token of contentTokens) {
            const fuzzy = CLASS_INDEX.find((entry) => isFuzzyTokenMatch(token, entry.normalized));
            if (fuzzy) {
                className = fuzzy.canonical;
                break;
            }
        }
    }
    if (className) filters.className = className;

    // Niveaux : plage « entre X et Y », bornes min/max, niveau explicite ou
    // nombre nu dans une requête de build (ex. « stuff eau 200 Iop »).
    const rangeMatch = normalizedQuery.match(/\bentre\s+(\d{1,3})\s+et\s+(\d{1,3})\b/);
    if (rangeMatch) {
        const first = Number(rangeMatch[1]);
        const second = Number(rangeMatch[2]);
        if (first >= 1 && first <= 200 && second >= 1 && second <= 200) {
            filters.minLevel = Math.min(first, second);
            filters.maxLevel = Math.max(first, second);
        }
    }

    const bareNumbers: number[] = [];
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        if (!/^\d{1,3}$/.test(token)) continue;
        const value = Number(token);
        if (value < 1 || value > 200) continue;
        const previous = tokens[index - 1];
        if (previous && LEVEL_WORDS.has(previous)) {
            if (filters.level === undefined) filters.level = value;
        } else if (previous && MIN_LEVEL_WORDS.has(previous)) {
            filters.minLevel = value;
        } else if (previous && MAX_LEVEL_WORDS.has(previous)) {
            filters.maxLevel = value;
        } else {
            bareNumbers.push(value);
        }
    }
    if (
        filters.level === undefined &&
        filters.minLevel === undefined &&
        filters.maxLevel === undefined &&
        bareNumbers.length > 0 &&
        (domains.includes("builds") || elements.length > 0 || Boolean(className))
    ) {
        filters.level = bareNumbers[0];
    }
    if (filters.minLevel !== undefined && filters.maxLevel !== undefined && filters.minLevel > filters.maxLevel) {
        const swap = filters.minLevel;
        filters.minLevel = filters.maxLevel;
        filters.maxLevel = swap;
    }

    const author = extractAuthor(rawQuery, domains);
    if (author) filters.author = author;

    const target = extractTarget(rawQuery, domains, author);
    if (target) filters.target = target;

    const today = parisCalendarDate(now);
    const todayYmd = formatCalendarDate(today);
    const rawLower = rawQuery
        .toLowerCase()
        .replace(/œ/g, "oe")
        .replace(/æ/g, "ae")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

    const dateMatch = rawLower.match(
        /\b(\d{1,2})(?:er)?\s+(janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)(?:\s+(\d{4}))?\b/,
    );
    if (dateMatch) {
        const day = Number(dateMatch[1]);
        const month = MONTHS[dateMatch[2] ?? ""];
        if (month) {
            let year = dateMatch[3] ? Number(dateMatch[3]) : today.year;
            if (!dateMatch[3]) {
                const candidate = formatCalendarDate({ year, month, day });
                if (candidate < todayYmd) year += 1;
            }
            if (year >= 1970 && year <= 2100 && isValidCalendarDate(year, month, day)) {
                const ymd = formatCalendarDate({ year, month, day });
                filters.dateFrom = ymd;
                filters.dateTo = ymd;
                if (ymd === todayYmd) filters.period = "today";
            }
        }
    } else if (normalizedQuery.includes("aujourd hui")) {
        filters.dateFrom = todayYmd;
        filters.dateTo = todayYmd;
        filters.period = "today";
    } else if (contentSet.has("demain")) {
        const tomorrow = formatCalendarDate(addDays(today, 1));
        filters.dateFrom = tomorrow;
        filters.dateTo = tomorrow;
        filters.period = "tomorrow";
    } else if (normalizedQuery.includes("week end") || normalizedQuery.includes("weekend")) {
        const weekday = weekdayOf(today);
        let start: CalendarDate;
        let end: CalendarDate;
        if (weekday === 0) {
            start = addDays(today, -1);
            end = today;
        } else if (weekday === 6) {
            start = today;
            end = addDays(today, 1);
        } else {
            start = addDays(today, 6 - weekday);
            end = addDays(start, 1);
        }
        filters.dateFrom = formatCalendarDate(start);
        filters.dateTo = formatCalendarDate(end);
        filters.period = "weekend";
    } else if (
        (/\b(?:cette|la|de la|pour la|sur la|dans la)\s+semaine\b/.test(rawLower) ||
            normalizedQuery.includes("cette semaine")) &&
        !normalizedQuery.includes("mission de la semaine") &&
        !normalizedQuery.includes("objectif de la semaine")
    ) {
        const daysUntilSunday = (7 - weekdayOf(today)) % 7;
        filters.dateFrom = todayYmd;
        filters.dateTo = formatCalendarDate(addDays(today, daysUntilSunday));
        filters.period = "week";
    } else {
        const hasUpcoming =
            contentTokens.some((token) => UPCOMING_WORDS.has(token)) || normalizedQuery.includes("a venir");
        if (hasUpcoming) {
            filters.period = "upcoming";
            filters.dateFrom = todayYmd;
        } else if (normalizedQuery.includes("en cours")) {
            filters.period = "ongoing";
        } else if (contentTokens.some((token) => PAST_WORDS.has(token))) {
            filters.period = "past";
            filters.dateTo = todayYmd;
        }
    }

    return filters;
}

function detectDomains(
    normalizedQuery: string,
    tokens: string[],
    contentTokens: string[],
): { domains: SearchDomainId[]; confidence: number } {
    const paddedQuery = ` ${normalizedQuery} `;
    const contentSet = new Set(contentTokens);

    // Un token qui est déjà un mot-clé exact d'un domaine ne doit pas servir
    // de faute de frappe approximative à un autre domaine (`staff` ≠ `stuff`).
    const exactTokenTerms = new Set<string>();
    for (const domain of COPILOT_DOMAINS) {
        for (const entry of DOMAIN_LEXICON[domain]) {
            if (!entry.isPhrase && contentSet.has(entry.term)) exactTokenTerms.add(entry.term);
        }
    }
    const fuzzyTokens = contentTokens.filter((token) => token.length >= 4 && !exactTokenTerms.has(token));

    type DomainMatch = { score: number; exact: boolean; phrase: boolean };
    const matches = new Map<SearchDomainId, DomainMatch>();

    for (const domain of COPILOT_DOMAINS) {
        const match: DomainMatch = { score: 0, exact: false, phrase: false };
        for (const entry of DOMAIN_LEXICON[domain]) {
            if (entry.isPhrase) {
                if (paddedQuery.includes(` ${entry.term} `)) {
                    match.score += entry.weight;
                    match.phrase = true;
                }
                continue;
            }
            if (contentSet.has(entry.term)) {
                match.score += entry.weight;
                match.exact = true;
            } else if (
                entry.term.length >= 4 &&
                !exactTokenTerms.has(entry.term) &&
                fuzzyTokens.some((token) => isFuzzyTokenMatch(token, entry.term))
            ) {
                match.score += entry.weight * FUZZY_WEIGHT_FACTOR;
            }
        }
        if (match.score >= MIN_DOMAIN_SCORE) matches.set(domain, match);
    }

    // Désambiguïsations contextuelles : un mot fort d'un domaine ne doit pas
    // entraîner un domaine voisin sur un simple mot générique.
    const hasCommand = matches.has("commands");
    const hasExplicitDoc =
        contentTokens.some((token) => ["doc", "documentation", "wiki", "tuto", "tutoriel", "faq"].includes(token));
    if (hasCommand && !hasExplicitDoc) matches.delete("docs");

    if (contentTokens.includes("galerie")) matches.delete("builds");

    // Une correspondance par phrase complète est plus fiable qu'une faute
    // approximative isolée : on écarte les domaines purement approximatifs de
    // faible poids (`carte du monde` ne doit pas tirer `charte`).
    const hasPhraseMatch = [...matches.values()].some((match) => match.phrase);
    if (hasPhraseMatch) {
        for (const [domain, match] of matches.entries()) {
            if (!match.exact && !match.phrase && match.score < 2) matches.delete(domain);
        }
    }

    const ordered = [...matches.entries()].sort((left, right) => {
        if (right[1].score !== left[1].score) return right[1].score - left[1].score;
        return COPILOT_DOMAINS.indexOf(left[0]) - COPILOT_DOMAINS.indexOf(right[0]);
    });

    if (ordered.length === 0) {
        return { domains: [...FALLBACK_DOMAINS], confidence: FALLBACK_CONFIDENCE };
    }

    const domains = ordered
        .slice(0, COPILOT_LIMITS.maxDomainsPerQuery)
        .map(([domain]) => domain);
    const topScore = ordered[0]?.[1].score ?? 0;
    const confidence = Number(Math.min(0.95, 0.5 + Math.min(0.45, topScore / 20)).toFixed(2));
    return { domains, confidence };
}

/**
 * Analyse une phrase libre et retourne l'intention de recherche structurée.
 * Déterministe : même `query` + même `now` ⇒ même résultat.
 */
export function parseSearchIntent(query: string, now: Date = new Date()): SearchIntent {
    const rawQuery = typeof query === "string" ? query : "";
    const normalizedQuery = normalizeSearchText(rawQuery);
    const tokens = tokenizeSearchText(rawQuery);
    const contentTokens = tokens.filter((token) => !FRENCH_STOPWORDS.has(token) && token.length > 1);
    const detected = detectDomains(normalizedQuery, tokens, contentTokens);
    let domains: SearchDomainId[] = detected.domains;
    const filters = extractFilters(rawQuery, normalizedQuery, tokens, contentTokens, domains, now);

    // Une demande de donjons bornée dans le temps (« dj de cette semaine »,
    // « donjons prévus ce week-end ») concerne aussi le calendrier : les sorties
    // planifiées y vivent sous forme d'événements de guilde.
    if (
        filters.period &&
        DATE_BOUNDED_PERIODS.has(filters.period) &&
        domains.includes("dungeons") &&
        !domains.includes("events") &&
        domains.length < COPILOT_LIMITS.maxDomainsPerQuery
    ) {
        domains = ["events", ...domains];
    }

    return {
        rawQuery,
        normalizedQuery,
        domains,
        filters,
        confidence: detected.confidence,
    };
}
