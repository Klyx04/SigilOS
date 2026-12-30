/**
 * Index statique du copilote (vague 3) — logique pure partagée build + navigateur.
 *
 * Seuls des contenus publics / de référence y entrent (commandes Discord non
 * staff, données de jeu du dépôt, guides PUBLIC). Les guides MEMBER/ADMIN et
 * toutes les données de guilde restent côté serveur, filtrés par RBAC.
 */
import { isFuzzyTokenMatch, normalizeSearchText, tokenizeSearchText } from "@/lib/search/normalize";

export const STATIC_INDEX_DIR = "/search-index";
export const STATIC_INDEX_MANIFEST_PATH = `${STATIC_INDEX_DIR}/manifest.json`;
export const STATIC_INDEX_CACHE_NAME = "sigil-search-index-v1";

export const STATIC_INDEX_SHARDS = ["commands", "game", "quests", "docs"] as const;
export type StaticIndexShardName = (typeof STATIC_INDEX_SHARDS)[number];

export const STATIC_INDEX_FLAGS = [
    "canViewCommands",
    "canViewQuests",
    "canViewEncyclopedie",
    "canViewWorldmap",
    "canViewSucces",
    "canViewDocs",
] as const;
export type StaticIndexFlag = (typeof STATIC_INDEX_FLAGS)[number];
export type StaticIndexFlags = Partial<Record<StaticIndexFlag, boolean>>;

export type StaticIndexEntry = {
    id: string;
    title: string;
    subtitle?: string;
    category: string;
    keywords?: string;
    /** Chemin interne ; `{guildId}` est remplacé côté navigateur par la guilde courante. */
    href: string;
    requires?: StaticIndexFlag;
    iconSrc?: string;
};

export type StaticIndexShard = {
    entries: StaticIndexEntry[];
};

export type StaticIndexManifest = {
    version: string;
    shards: Partial<Record<StaticIndexShardName, string>>;
};

export type StaticIndexData = {
    version: string;
    entries: StaticIndexEntry[];
};

export type StaticSuggestion = {
    title: string;
    href: string;
    category: string;
    iconSrc?: string;
};

type RawCommand = {
    name?: unknown;
    description?: unknown;
    usage?: unknown;
    category?: unknown;
    staffOnly?: unknown;
};

type RawDungeon = { id?: unknown; name?: unknown; bossName?: unknown; level?: unknown };
type RawZone = { id?: unknown; name?: unknown; level?: unknown };
type RawFamily = { id?: unknown; name?: unknown };
type RawChallenge = { id?: unknown; name?: unknown; description?: unknown };
type RawMonster = { name?: unknown; level?: unknown; familyName?: unknown };
type RawDofus = {
    slug?: unknown;
    name?: unknown;
    element?: unknown;
    rarity?: unknown;
    levelRecommended?: unknown;
};
type RawDoc = { slug?: unknown; title?: unknown; category?: unknown; accessLevel?: unknown };

export type StaticIndexSource = {
    commands?: readonly RawCommand[];
    gameData?: {
        dungeons?: readonly RawDungeon[];
        zones?: readonly RawZone[];
        families?: readonly RawFamily[];
        challenges?: readonly RawChallenge[];
        monsters?: readonly RawMonster[];
    };
    dofus?: readonly RawDofus[];
    quests?: Readonly<Record<string, string>> | readonly string[];
    docs?: readonly RawDoc[];
};

const COMMAND_CATEGORY_LABELS: Record<string, string> = {
    UTILITAIRE: "Utilitaires",
    DONJONS_QUETES: "Donjons & Quêtes",
    PROFIL: "Profil & Badges",
    COMMUNAUTE: "Communauté",
    STAFF: "Staff",
};

function cleanString(value: unknown, max = 160): string {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value)
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);
}

function toPositiveInt(value: unknown): number | null {
    const num = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
    return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function searchHref(guildIdPlaceholder: string, suffix: string): string {
    return `/dashboard/${guildIdPlaceholder}/${suffix}`;
}

function entryId(prefix: string, raw: string, index: number): string {
    const slug = normalizeSearchText(raw).replace(/\s+/g, "-").slice(0, 60);
    return `${prefix}:${slug || index}`;
}

function measurePath(name: string): string {
    return `/dashboard/{guildId}/donjons-et-quetes?search=${encodeURIComponent(name)}`;
}

function buildCommands(commands: readonly RawCommand[]): StaticIndexEntry[] {
    const entries: StaticIndexEntry[] = [];
    for (const command of commands) {
        // Même périmètre que la page membre : jamais les commandes staffOnly.
        if (command?.staffOnly === true) continue;
        const name = cleanString(command?.name, 40).replace(/^\/+/, "");
        if (!name) continue;
        const description = cleanString(command?.description, 180);
        const usage = cleanString(command?.usage, 120);
        const categoryKey = cleanString(command?.category, 40);
        const categoryLabel = COMMAND_CATEGORY_LABELS[categoryKey] ?? categoryKey;
        entries.push({
            id: `command:${name}`,
            title: `/${name}`,
            subtitle: description || (categoryLabel ? `Commande — ${categoryLabel}` : "Commande Discord"),
            category: "Commande Discord",
            keywords: [description, usage, categoryLabel].filter(Boolean).join(" "),
            href: searchHref("{guildId}", "commandes"),
            requires: "canViewCommands",
            iconSrc: "/assets/dofus/modules/bot_command.png",
        });
    }
    return entries;
}

function buildGameEntries(gameData: StaticIndexSource["gameData"], dofus: readonly RawDofus[]): StaticIndexEntry[] {
    const entries: StaticIndexEntry[] = [];
    const data = gameData ?? {};

    for (const dungeon of data.dungeons ?? []) {
        const name = cleanString(dungeon?.name);
        if (!name) continue;
        const level = toPositiveInt(dungeon?.level);
        const boss = cleanString(dungeon?.bossName);
        const parts = ["Donjon", level ? `Nv. ${level}` : "", boss ? `Boss ${boss}` : ""].filter(Boolean);
        entries.push({
            id: `dungeon:${cleanString(dungeon?.id, 40) || normalizeSearchText(name)}`,
            title: name,
            subtitle: parts.join(" — "),
            category: "Donjon",
            keywords: boss,
            href: measurePath(name),
            requires: "canViewQuests",
            iconSrc: "/assets/dofus/modules/quest.png",
        });
    }

    for (const zone of data.zones ?? []) {
        const name = cleanString(zone?.name);
        if (!name) continue;
        const level = toPositiveInt(zone?.level);
        entries.push({
            id: `zone:${cleanString(zone?.id, 40) || normalizeSearchText(name)}`,
            title: name,
            subtitle: level ? `Zone Nv. ${level}` : "Zone",
            category: "Zone",
            href: searchHref("{guildId}", "worldmap"),
            requires: "canViewWorldmap",
            iconSrc: "/assets/dofus/modules/map.png",
        });
    }

    for (const dofusItem of dofus) {
        const name = cleanString(dofusItem?.name);
        const slug = cleanString(dofusItem?.slug, 80);
        if (!name || !slug) continue;
        const element = cleanString(dofusItem?.element, 60);
        const rarity = cleanString(dofusItem?.rarity, 40);
        entries.push({
            id: `dofus:${slug}`,
            title: name,
            subtitle: element || rarity ? `Dofus — ${element || rarity}` : "Dofus",
            category: "Dofus",
            keywords: [cleanString(dofusItem?.element, 40), cleanString(dofusItem?.rarity, 40)].filter(Boolean).join(" "),
            href: searchHref("{guildId}", `quetes-dofus/${encodeURIComponent(slug)}`),
            requires: "canViewQuests",
            iconSrc: "/assets/dofus/modules/dofus.png",
        });
    }

    for (const family of data.families ?? []) {
        const name = cleanString(family?.name);
        if (!name) continue;
        entries.push({
            id: `family:${cleanString(family?.id, 40) || normalizeSearchText(name)}`,
            title: name,
            subtitle: "Famille de monstres",
            category: "Famille",
            href: searchHref("{guildId}", "encyclopedie?onglet=monstres"),
            requires: "canViewEncyclopedie",
            iconSrc: "/assets/dofus/modules/encyclopedia_2x.png",
        });
    }

    for (const monster of data.monsters ?? []) {
        const name = cleanString(monster?.name);
        if (!name) continue;
        const level = toPositiveInt(monster?.level);
        const family = cleanString(monster?.familyName, 80);
        entries.push({
            id: `monster:${entryId("m", name, entries.length).slice(2)}`,
            title: name,
            subtitle: ["Monstre", level ? `Nv. ${level}` : "", family].filter(Boolean).join(" — "),
            category: "Monstre",
            keywords: family,
            href: searchHref("{guildId}", "encyclopedie?onglet=monstres"),
            requires: "canViewEncyclopedie",
            iconSrc: "/assets/dofus/modules/encyclopedia_2x.png",
        });
    }

    for (const challenge of data.challenges ?? []) {
        const name = cleanString(challenge?.name);
        if (!name) continue;
        entries.push({
            id: `challenge:${cleanString(challenge?.id, 40) || normalizeSearchText(name)}`,
            title: name,
            subtitle: "Défi de guilde",
            category: "Défi",
            keywords: cleanString(challenge?.description, 160),
            href: searchHref("{guildId}", "succes"),
            requires: "canViewSucces",
            iconSrc: "/assets/dofus/modules/success.png",
        });
    }

    return entries;
}

function buildQuestEntries(quests: StaticIndexSource["quests"]): StaticIndexEntry[] {
    const pairs: Array<[string, string]> = Array.isArray(quests)
        ? quests.map((name, index) => [String(index), name])
        : Object.entries(quests ?? {});
    const entries: StaticIndexEntry[] = [];
    for (const [key, value] of pairs) {
        const name = cleanString(value);
        if (!name) continue;
        entries.push({
            id: `quest:${cleanString(key, 40) || normalizeSearchText(name)}`,
            title: name,
            subtitle: "Quête",
            category: "Quête",
            href: measurePath(name),
            requires: "canViewQuests",
            iconSrc: "/assets/dofus/modules/quest.png",
        });
    }
    return entries;
}

function buildDocEntries(docs: readonly RawDoc[]): StaticIndexEntry[] {
    const entries: StaticIndexEntry[] = [];
    for (const doc of docs) {
        // Fichier statique public : seuls les guides PUBLIC y figurent.
        if (doc?.accessLevel !== "PUBLIC") continue;
        const slug = cleanString(doc?.slug, 80);
        const title = cleanString(doc?.title);
        if (!slug || !title) continue;
        const category = cleanString(doc?.category, 80) || "Documentation";
        entries.push({
            id: `doc:${slug}`,
            title,
            subtitle: category,
            category: "Guide",
            keywords: category,
            href: `/docs/${slug.replace(/[^a-zA-Z0-9/_-]/g, "")}`,
            requires: "canViewDocs",
            iconSrc: "/assets/dofus/modules/guide.png",
        });
    }
    return entries;
}

function sortEntries(entries: StaticIndexEntry[]): StaticIndexEntry[] {
    return entries.sort((left, right) => {
        if (left.category !== right.category) return left.category < right.category ? -1 : 1;
        if (left.title !== right.title) return left.title < right.title ? -1 : 1;
        return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
    });
}

/** Construit les shards déterministes à partir des catalogues du dépôt. */
export function buildStaticSearchIndex(
    source: StaticIndexSource,
): Record<StaticIndexShardName, StaticIndexEntry[]> {
    const commands = sortEntries(buildCommands(source.commands ?? []));
    const game = sortEntries(buildGameEntries(source.gameData, source.dofus ?? []));
    const quests = sortEntries(buildQuestEntries(source.quests ?? {}));
    const docs = sortEntries(buildDocEntries(source.docs ?? []));
    return { commands, game, quests, docs };
}

/** Chemin interne sûr (même règle que l'exécuteur serveur). */
export function isSafeStaticHref(href: string): boolean {
    if (typeof href !== "string" || href.length === 0 || href.length > 512) return false;
    if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return false;
    if (href.includes("\\") || href.includes("://")) return false;
    if (/(^|\/)\.\.(\/|$)/.test(href)) return false;
    return !/[\s\u0000-\u001f\u007f]/.test(href);
}

export function resolveStaticHref(entry: Pick<StaticIndexEntry, "href">, guildId: string): string | null {
    const replaced = entry.href.replaceAll("{guildId}", encodeURIComponent(guildId));
    return isSafeStaticHref(replaced) ? replaced : null;
}

export function isStaticEntryAllowed(entry: Pick<StaticIndexEntry, "requires">, flags: StaticIndexFlags): boolean {
    if (!entry.requires) return true;
    return flags[entry.requires] === true;
}

type ScoredEntry = { entry: StaticIndexEntry; score: number };

function scoreEntry(entry: StaticIndexEntry, normalizedQuery: string, queryTokens: string[]): number {
    const title = normalizeSearchText(entry.title);
    if (!title) return 0;
    let score = 0;
    if (title === normalizedQuery) score = 100;
    else if (title.startsWith(normalizedQuery)) score = 85;
    else if (title.includes(normalizedQuery)) score = 72;

    const haystack = normalizeSearchText(
        [entry.title, entry.subtitle ?? "", entry.category, entry.keywords ?? ""].join(" "),
    );
    if (score === 0 && haystack.includes(normalizedQuery)) score = 64;

    const hayTokens = haystack.split(" ").filter(Boolean);
    let matchedTokens = 0;
    let fuzzyTokens = 0;
    for (const token of queryTokens) {
        if (hayTokens.some((word) => word === token)) {
            matchedTokens += 1;
            continue;
        }
        if (token.length >= 3 && hayTokens.some((word) => word.startsWith(token) || word.includes(token))) {
            matchedTokens += 1;
            continue;
        }
        if (token.length >= 4 && hayTokens.some((word) => isFuzzyTokenMatch(token, word))) {
            matchedTokens += 1;
            fuzzyTokens += 1;
            continue;
        }
        return 0;
    }
    if (queryTokens.length > 0 && matchedTokens === queryTokens.length) {
        const tokenScore = 48 - fuzzyTokens * 8;
        score = Math.max(score, tokenScore);
    }
    return Math.max(0, score);
}

/**
 * Recherche locale instantanée (filtre permissions + classement pertinence).
 * Ne retourne que des href internes résolus pour la guilde courante.
 */
export function searchStaticIndex(
    entries: readonly StaticIndexEntry[],
    query: string,
    options: { guildId: string; flags: StaticIndexFlags; limit?: number },
): StaticSuggestion[] {
    const normalizedQuery = normalizeSearchText(query.trim());
    if (!normalizedQuery) return [];
    const queryTokens = tokenizeSearchText(query);
    if (queryTokens.length === 0) return [];
    const limit = Math.max(1, Math.min(options.limit ?? 8, 20));

    const scored: ScoredEntry[] = [];
    for (const entry of entries) {
        if (!isStaticEntryAllowed(entry, options.flags)) continue;
        const score = scoreEntry(entry, normalizedQuery, queryTokens);
        if (score > 0) scored.push({ entry, score });
    }
    scored.sort((left, right) => {
        if (right.score !== left.score) return right.score - left.score;
        if (left.entry.title !== right.entry.title) return left.entry.title < right.entry.title ? -1 : 1;
        return left.entry.id < right.entry.id ? -1 : 1;
    });

    const suggestions: StaticSuggestion[] = [];
    const seen = new Set<string>();
    for (const { entry } of scored) {
        const href = resolveStaticHref(entry, options.guildId);
        if (!href) continue;
        const key = `${href}|${entry.title}`;
        if (seen.has(key)) continue;
        seen.add(key);
        suggestions.push({
            title: entry.title,
            href,
            category: entry.category,
            ...(entry.iconSrc ? { iconSrc: entry.iconSrc } : {}),
        });
        if (suggestions.length >= limit) break;
    }
    return suggestions;
}

/** Valide une entrée de shard reçue du navigateur (défense en profondeur). */
export function sanitizeStaticEntry(raw: unknown): StaticIndexEntry | null {
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    const id = cleanString(record.id, 160);
    const title = cleanString(record.title, 160);
    const category = cleanString(record.category, 60);
    const rawHref = typeof record.href === "string" ? record.href : "";
    if (!id || !title || !category || !isSafeStaticHref(rawHref)) return null;
    // Fail-closed : une permission inconnue fait rejeter l'entrée (jamais « unrestricted »).
    if (record.requires !== undefined && record.requires !== null) {
        if (!STATIC_INDEX_FLAGS.includes(record.requires as StaticIndexFlag)) return null;
    }
    const requires =
        record.requires !== undefined && record.requires !== null
            ? (record.requires as StaticIndexFlag)
            : undefined;
    const subtitle = cleanString(record.subtitle, 200);
    const keywords = cleanString(record.keywords, 240);
    const iconSrc = typeof record.iconSrc === "string" && isSafeStaticHref(record.iconSrc) ? record.iconSrc : undefined;
    return {
        id,
        title,
        category,
        href: rawHref,
        ...(subtitle ? { subtitle } : {}),
        ...(keywords ? { keywords } : {}),
        ...(requires ? { requires } : {}),
        ...(iconSrc ? { iconSrc } : {}),
    };
}
