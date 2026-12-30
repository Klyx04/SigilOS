/**
 * Barbofus — parseur du **nouveau** site (refonte Inertia, `data-page="app"` + DOM
 * `skin-page__*`). Source unique pour l'import (`scrapeSkinMetadata`) et le worker
 * `skin-cleanup` (contrôle 404 + rafraîchissement des skins existants).
 *
 * L'ancien scraper Alpine (`button p.text-lg`, `div.justify-self-end`, etc.) ne
 * correspondait plus au HTML rendu : classe détectée par fuzzy sur tout le `body`
 * (faux positif « Cra »), couleurs et équipements vides pour les nouveaux imports.
 * On lit désormais le JSON embarqué par Barbofus (`props.skin`), avec repli sur les
 * sélecteurs ciblés du nouveau DOM — jamais de recherche de classe dans le texte global.
 */
import { loadHtml } from "@/lib/html-lite";
import { matchDofusClass } from "@/lib/dofus-assets";

export interface BarbofusEquipmentEntry {
    name: string;
    type?: string;
    icon?: string;
}

export interface BarbofusSkinData {
    name: string;
    thumbnailUrl: string | null;
    provider: "BARBOFUS";
    colors: Record<string, string>;
    equipment: BarbofusEquipmentEntry[];
    metadata: {
        class?: string;
        gender?: string;
        head?: string;
        author?: string;
    };
}

const COLOR_LABELS = [
    "Peau",
    "Cheveux",
    "Vêtements 1",
    "Vêtements 2",
    "Vêtements 3",
    "Vêtements 4",
    "Guilde 1",
    "Guilde 2",
] as const;

const SLOT_LABELS: Record<string, string> = {
    hat: "Chapeau",
    cape: "Cape",
    weapon: "Arme",
    shield: "Bouclier",
    wings: "Ailes",
    costume: "Costume",
    pet: "Familier",
    mount: "Monture",
};

const NATURE_LABELS: Record<string, string> = {
    ceremonial: "Objet d'apparat",
    livingObject: "Objet vivant",
    mimisymbic: "Mimibiotable",
};

function cleanString(value: unknown): string {
    return typeof value === "string" ? value.trim() : "";
}

function normalizeHex(value: unknown): string | null {
    const raw = cleanString(value);
    if (!/^#[0-9a-f]{6}$/i.test(raw)) return null;
    return raw.toLowerCase();
}

function absoluteUrl(raw: unknown, baseUrl: string): string | null {
    const value = cleanString(raw);
    if (!value) return null;
    try {
        const cleaned = value.startsWith("//") ? `https:${value}` : value;
        const resolved = new URL(cleaned, baseUrl);
        if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
        return resolved.href;
    } catch {
        return null;
    }
}

function resolveIconUrl(raw: unknown): string | undefined {
    const value = cleanString(raw);
    if (!value) return undefined;
    if (/^https?:\/\//i.test(value)) return value;
    if (value.startsWith("//")) return `https:${value}`;
    const path = value.replace(/^\/+/, "");
    if (path.startsWith("images/")) return `https://static.barbofus.com/${path}`;
    try {
        return new URL(`/${path}`, "https://barbofus.com").href;
    } catch {
        return undefined;
    }
}

function extractInertiaSkin($: ReturnType<typeof loadHtml>): Record<string, unknown> | null {
    // Lecture via le parseur HTML (parse5) — jamais de regex sur une balise `<script>`
    // (CodeQL `js/bad-tag-filter`) : un attribut `data-page="app"` unique porte le JSON.
    const script = $('script[data-page="app"]').first().text().trim();
    if (!script) return null;
    try {
        const parsed = JSON.parse(script) as { props?: { skin?: unknown } };
        const skin = parsed?.props?.skin;
        if (skin && typeof skin === "object" && !Array.isArray(skin)) {
            return skin as Record<string, unknown>;
        }
    } catch {
        // JSON invalide : on tente le repli DOM ciblé.
    }
    return null;
}

function extractColorsFromDom($: ReturnType<typeof loadHtml>): Record<string, string> {
    const colors: Record<string, string> = {};
    $(".skin-page__color").each((_, el) => {
        const label = $(el).find(".skin-page__color-name").text().trim();
        const hex = normalizeHex($(el).find(".skin-page__color-hex").text());
        if (label && hex && !colors[label]) colors[label] = hex;
    });
    return colors;
}

function extractItemsFromDom($: ReturnType<typeof loadHtml>): BarbofusEquipmentEntry[] {
    const equipment: BarbofusEquipmentEntry[] = [];
    const seen = new Set<string>();
    $(".skin-page__item").each((_, el) => {
        const name = $(el).find(".skin-page__item-name").text().trim();
        if (!name || seen.has(name)) return;
        seen.add(name);
        const slot = $(el).find(".skin-page__item-slot").text().trim();
        const nature = $(el).find(".skin-page__item-nature").text().trim();
        const icon = resolveIconUrl($(el).find("img").attr("src"));
        equipment.push({
            name,
            type: nature || slot || "Équipement",
            ...(icon ? { icon } : {}),
        });
    });
    return equipment;
}

function resolveClassFromBreed(raw: unknown): string | undefined {
    const value = cleanString(raw);
    if (!value) return undefined;
    // Classe canonique du référentiel uniquement (jamais une valeur libre de page).
    return matchDofusClass(value) ?? undefined;
}

/**
 * Parse le HTML d'une page skin Barbofus (`/fr/skin/<id>` ou `/unity-skin/<id>`).
 * Retourne `null` si la page ne contient aucune donnée de skin exploitable.
 */
export function parseBarbofusSkinHtml(html: string, pageUrl: string): BarbofusSkinData | null {
    const source = String(html ?? "");
    if (!source.trim()) return null;
    const $ = loadHtml(source);
    const inertia = extractInertiaSkin($);

    const domTitle = $("h1.skin-page__title").first().text().trim();
    const ogTitle = ($('meta[property="og:title"]').attr("content") || "").trim();
    const fallbackTitle = ogTitle.replace(/\s*-\s*BARBOFUS\s*$/i, "").trim() || domTitle;

    const inertiaName = cleanString(inertia?.name);
    const name = inertiaName || domTitle || fallbackTitle;
    // Une page d'erreur / soft-404 n'a ni JSON de skin ni titre `skin-page__title` :
    // ne jamais la confondre avec un skin valide (sinon « Oups ! » écraserait l'existant).
    if (!inertia && !domTitle) return null;

    let thumbnailUrl: string | null = null;
    let colors: Record<string, string> = {};
    let equipment: BarbofusEquipmentEntry[] = [];
    let characterClass: string | undefined;
    let gender: string | undefined;
    let head: string | undefined;
    let author: string | undefined;

    if (inertia) {
        const imageCandidates = [
            inertia.imageUrl,
            inertia.shareImageUrl,
        ];
        for (const candidate of imageCandidates) {
            thumbnailUrl = absoluteUrl(candidate, pageUrl);
            if (thumbnailUrl) break;
        }

        const breed = inertia.breed as { name?: unknown } | undefined;
        characterClass = resolveClassFromBreed(breed?.name);
        const genderValue = Number(inertia.gender);
        if (genderValue === 1) gender = "Femme";
        else if (genderValue === 0) gender = "Homme";

        const rawColors = Array.isArray(inertia.colors) ? inertia.colors : [];
        rawColors.forEach((raw, index) => {
            const hex = normalizeHex(raw);
            const label = COLOR_LABELS[index];
            if (label && hex) colors[label] = hex;
        });

        const rawItems = Array.isArray(inertia.items) ? inertia.items : [];
        const seen = new Set<string>();
        for (const rawItem of rawItems) {
            if (!rawItem || typeof rawItem !== "object") continue;
            const item = rawItem as Record<string, unknown>;
            const itemName = cleanString(item.name);
            if (!itemName || seen.has(itemName)) continue;
            seen.add(itemName);
            const slotKey = cleanString(item.slot);
            const natureKey = cleanString(item.nature);
            const icon = resolveIconUrl(item.iconPath);
            equipment.push({
                name: itemName,
                type: NATURE_LABELS[natureKey] || SLOT_LABELS[slotKey] || "Équipement",
                ...(icon ? { icon } : {}),
            });
        }

        const rawAuthor = inertia.author as { name?: unknown } | undefined;
        author = cleanString(rawAuthor?.name) || undefined;
        const face = Number(inertia.face);
        if (Number.isFinite(face) && face > 0) head = String(face);
    }

    // Repli DOM ciblé (nouvelle grille Barbofus) : complète ce que le JSON n'aurait pas.
    if (Object.keys(colors).length === 0) colors = extractColorsFromDom($);
    if (equipment.length === 0) equipment = extractItemsFromDom($);
    if (!characterClass) {
        const domClass = $(".skin-look__choice--class .skin-look__value").first().text().trim();
        if (domClass) characterClass = resolveClassFromBreed(domClass);
    }
    if (!gender) {
        const domGender = $(".skin-look__sex-button[aria-pressed='true'] .skin-look__sex-word").first().text().trim();
        if (/femme/i.test(domGender)) gender = "Femme";
        else if (/homme/i.test(domGender)) gender = "Homme";
    }
    if (!author) {
        author = $(".skin-page__author-link strong").first().text().trim() || undefined;
    }
    if (!thumbnailUrl) {
        const preloadHref = $('link[rel="preload"][as="image"]').attr("href");
        const preloadSkin = preloadHref && preloadHref.includes("/storage/images/skins/") ? preloadHref : null;
        thumbnailUrl = absoluteUrl(preloadSkin || $('meta[property="og:image"]').attr("content"), pageUrl);
    }

    return {
        name: name || "Skin Barbofus",
        thumbnailUrl,
        provider: "BARBOFUS",
        colors,
        equipment,
        metadata: {
            ...(characterClass ? { class: characterClass } : {}),
            ...(gender ? { gender } : {}),
            ...(head ? { head } : {}),
            ...(author ? { author } : {}),
        },
    };
}

/** Noms auto-générés par les anciens imports (jamais un renommage volontaire du joueur). */
export function isGenericBarbofusSkinName(name: string | null | undefined): boolean {
    const value = (name || "").trim().toLowerCase();
    if (!value) return true;
    if (value === "skin" || value === "nouveau skin" || value === "skin barbofus" || value === "barbofus") return true;
    if (value.startsWith("barbofus - galerie de skins")) return true;
    return false;
}

export interface StoredBarbofusSkin {
    name: string;
    thumbnailUrl: string | null;
    equipment: unknown;
    colors: unknown;
    metadata: unknown;
}

export interface BarbofusSkinUpdate {
    name?: string;
    thumbnailUrl?: string;
    equipment?: BarbofusEquipmentEntry[];
    colors?: Record<string, string>;
    metadata?: Record<string, unknown>;
}

function sameJson(left: unknown, right: unknown): boolean {
    return JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
}

/**
 * Calcule la mise à jour d'un `UserSkin` existant à partir d'un scrape frais.
 * - ne remplace jamais un nom personnalisé (seuls les noms auto-générés sont corrigés) ;
 * - ne vide jamais une palette / un équipement déjà connu si le nouveau parse est incomplet.
 */
export function computeBarbofusSkinUpdates(
    stored: StoredBarbofusSkin,
    scraped: BarbofusSkinData,
): BarbofusSkinUpdate | null {
    const updates: BarbofusSkinUpdate = {};

    const scrapedColors = scraped.colors && Object.keys(scraped.colors).length > 0 ? scraped.colors : null;
    if (scrapedColors && !sameJson(stored.colors, scrapedColors)) updates.colors = scrapedColors;

    if (Array.isArray(scraped.equipment) && scraped.equipment.length > 0 && !sameJson(stored.equipment, scraped.equipment)) {
        updates.equipment = scraped.equipment;
    }

    const thumb = scraped.thumbnailUrl?.trim();
    if (thumb && thumb !== (stored.thumbnailUrl || "").trim()) updates.thumbnailUrl = thumb;

    const existingMeta = stored.metadata && typeof stored.metadata === "object" && !Array.isArray(stored.metadata)
        ? (stored.metadata as Record<string, unknown>)
        : {};
    const scrapedMeta = Object.fromEntries(
        Object.entries(scraped.metadata || {}).filter(([, value]) => value !== undefined && value !== null && value !== ""),
    );
    const mergedMeta = { ...existingMeta, ...scrapedMeta };
    if (Object.keys(scrapedMeta).length > 0 && !sameJson(existingMeta, mergedMeta)) updates.metadata = mergedMeta;

    if (scraped.name && isGenericBarbofusSkinName(stored.name) && scraped.name.trim() !== stored.name) {
        updates.name = scraped.name.trim();
    }

    return Object.keys(updates).length > 0 ? updates : null;
}
