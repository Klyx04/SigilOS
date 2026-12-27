/**
 * Hub « La Guilde » — règles pures d'affichage (règlement chapitré + manifeste).
 *
 * Aucune I/O : le HTML du règlement (TipTap, déjà assaini à l'écriture et au rendu
 * par `DocContent`) est découpé par titres `h2` pour construire un sommaire ancré
 * et des panneaux de chapitre. Les balises ne sont jamais réécrites au-delà de
 * l'ajout d'un `id` sûr (slug ASCII).
 */

export type RulesChapter = {
    id: string;
    title: string;
    html: string;
};

export type RulesChaptersResult = {
    introHtml: string;
    chapters: RulesChapter[];
};

const NAMED_ENTITIES: Record<string, string> = {
    nbsp: " ",
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
};

/** Décodage en **une seule passe** (aucun double-décodage possible de `&amp;lt;`). */
function decodeBasicEntities(input: string): string {
    return input.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
        if (entity.startsWith("#")) {
            const hex = entity[1] === "x" || entity[1] === "X";
            const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
            return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : match;
        }
        const named = NAMED_ENTITIES[entity.toLowerCase()];
        return named ?? match;
    });
}

function plainText(html: string): string {
    return decodeBasicEntities(html.replace(/<[^>]*>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
}

/** Slug ASCII stable d'un titre (accents retirés, emoji/punctuation → tirets). */
export function slugifyRuleHeading(text: string): string {
    const slug = plainText(text)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
    return slug || "chapitre";
}

/**
 * Découpe un HTML de règlement en chapitres `h2`.
 * - l'éventuel contenu avant le premier `h2` devient `introHtml` ;
 * - chaque `h2` reçoit un `id` unique (slug + suffixe `-2`, `-3`…) ;
 * - aucun `h2` ⇒ tout le contenu reste dans `introHtml` (un seul panneau).
 */
export function splitRulesIntoChapters(html: string | null | undefined): RulesChaptersResult {
    const source = typeof html === "string" ? html : "";
    const matches = [...source.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)];
    if (matches.length === 0) {
        return { introHtml: source.trim(), chapters: [] };
    }

    const usedIds = new Set<string>();
    const chapters: RulesChapter[] = [];
    const introHtml = source.slice(0, matches[0].index ?? 0).trim();

    for (let i = 0; i < matches.length; i += 1) {
        const match = matches[i];
        const start = match.index ?? 0;
        const endOfHeading = start + match[0].length;
        const nextStart = i + 1 < matches.length ? (matches[i + 1].index ?? source.length) : source.length;
        const inner = match[1] ?? "";
        const title = plainText(inner) || `Chapitre ${i + 1}`;
        const base = slugifyRuleHeading(title);
        let id = base;
        let suffix = 2;
        while (usedIds.has(id)) {
            id = `${base}-${suffix}`;
            suffix += 1;
        }
        usedIds.add(id);
        const body = source.slice(endOfHeading, nextStart).trim();
        chapters.push({
            id,
            title,
            html: `<h2 id="${id}">${inner}</h2>${body}`,
        });
    }

    return { introHtml, chapters };
}

export type ManifestoBlock =
    | { kind: "paragraph"; text: string }
    | { kind: "list"; items: string[] };

/** Met en forme un manifeste texte : paragraphes et listes `-`/`•`/`*`. */
export function parseManifesto(text: string | null | undefined): ManifestoBlock[] {
    const lines = (text ?? "").replace(/\r\n?/g, "\n").split("\n");
    const blocks: ManifestoBlock[] = [];
    let paragraph: string[] = [];
    let list: string[] = [];

    const flushParagraph = () => {
        const value = paragraph.join("\n").trim();
        if (value) blocks.push({ kind: "paragraph", text: value });
        paragraph = [];
    };
    const flushList = () => {
        if (list.length > 0) blocks.push({ kind: "list", items: list });
        list = [];
    };

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
            flushParagraph();
            flushList();
            continue;
        }
        const bullet = /^[-•*]\s+(.+)$/.exec(line);
        if (bullet) {
            flushParagraph();
            list.push(bullet[1].trim());
            continue;
        }
        flushList();
        paragraph.push(line);
    }
    flushParagraph();
    flushList();
    return blocks;
}
