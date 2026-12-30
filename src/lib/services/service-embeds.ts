/**
 * Assets et modèle des embeds Services : icône officielle de classe, avatar,
 * image donjon/objet, champs riches (passeur mentionné, succès/combos avec
 * pictos d'application Discord, tarifs, disponibilités).
 * Les chemins locaux `/assets/...` deviennent des URLs absolues pour Discord.
 */
import { DOFUS_CLASSES, matchDofusClass, resolveDofusClassId } from "@/lib/dofus-assets";
import { achievementEmojiName, classEmojiName } from "@/lib/discord-emoji-catalog";

export type ServiceEmojiResolver = (name: string) => string;

export function absoluteServiceAssetUrl(raw: string | null | undefined, appUrl: string): string | null {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) return null;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" ? parsed.toString() : null;
    } catch {
        // chemin local
    }
    if (!value.startsWith("/")) return null;
    try {
        return new URL(value, appUrl).toString();
    } catch {
        return null;
    }
}

export function serviceClassIconUrl(classe: string | null | undefined, appUrl: string): string | null {
    const canonical = matchDofusClass(classe);
    if (!canonical) return null;
    const cls = DOFUS_CLASSES.find((entry) => entry.name === canonical);
    if (!cls?.icon) return null;
    return absoluteServiceAssetUrl(cls.icon, appUrl);
}

export function serviceRenderSpriteUrl(classe: string | null | undefined, appUrl: string): string | null {
    const canonical = matchDofusClass(classe);
    if (!canonical) return null;
    const cls = DOFUS_CLASSES.find((entry) => entry.name === canonical);
    if (!cls?.id) return null;
    return absoluteServiceAssetUrl(`/assets/dofus/classes/renders/${cls.id}-static.webp`, appUrl);
}

// ---------------------------------------------------------------------------
// MODÈLE D'EMBED D'ANNONCE (pur — testable sans Discord)
// ---------------------------------------------------------------------------

export interface ServiceEmbedField {
    name: string;
    value: string;
    inline?: boolean;
}

export interface ServicePriceTier {
    label: string;
    price: string;
}

export interface ServiceCraftMeta {
    fmItems?: string;
    passTrans?: string;
    commandeExo?: string;
}

export const SERVICE_CATEGORY_EMOJI: Record<string, string> = {
    PASSAGE_DONJON: "dofus_dungeon",
    FORGEMAGIE: "dofus_hammer",
    METIER: "dofus_metier",
    PACK: "dofus_metier",
    COMBAT_QUETE: "dofus_quest",
    QUETE: "dofus_quest",
    OCRE: "dofus_ocre",
    TUTORAT: "dofus_tutorat",
    AUTRE: "dofus_note",
};

export function serviceCategoryEmoji(emoji: ServiceEmojiResolver, category: string): string {
    return emoji(SERVICE_CATEGORY_EMOJI[category] || "dofus_note");
}

/**
 * Pictos Discord d'un pack Ocre : Boss (`dofus_boss`), Archimonstre
 * (`dofus_archimonster`), ou les deux pour « Pack Boss + Archi ».
 */
export function serviceOcrePackEmojis(emoji: ServiceEmojiResolver, packLabel: string | null | undefined): string {
    const key = (packLabel || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    if (!key) return "";
    const parts: string[] = [];
    if (key.includes("boss")) parts.push(emoji("dofus_boss"));
    if (key.includes("archi")) parts.push(emoji("dofus_archimonster"));
    return parts.filter(Boolean).join(" ");
}

/**
 * Titre d'annonce propre : pour un passage donjon, seul le nom du donjon reste
 * dans le titre (les succès/combos vivent dans les champs de l'embed).
 */
export function cleanServiceListingTitle(input: {
    category: string;
    title: string;
    dungeonName?: string | null;
    price?: string | null;
}): string {
    const title = (input.title || "").trim();
    if (input.category === "PASSAGE_DONJON" && input.dungeonName?.trim()) {
        return `${input.dungeonName.trim()} — Passage donjon`;
    }
    if (input.category === "OCRE") {
        const pack = input.price?.trim();
        return pack ? `Quête Ocre — ${pack}` : "Quête Ocre";
    }
    return title;
}

function normalizeForMatch(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

/** Emoji d'application Discord d'un succès (repli catalogue si synchro absente). */
export function serviceAchievementEmoji(emoji: ServiceEmojiResolver, name: string): string {
    const slug = normalizeForMatch(name);
    if (!slug) return "";
    const emojiName = achievementEmojiName(`/game-data/achievements/${slug}.png`);
    if (!emojiName) return "";
    return emoji(emojiName);
}

export function serviceClassEmoji(emoji: ServiceEmojiResolver, classe: string | null | undefined): string {
    const name = classEmojiName(classe);
    if (!name) return "";
    return emoji(name);
}

export function parseServicePriceTiers(raw: unknown): ServicePriceTier[] {
    if (!Array.isArray(raw)) return [];
    const out: ServicePriceTier[] = [];
    for (const item of raw) {
        if (!item || typeof item !== "object") continue;
        const tier = item as { label?: unknown; price?: unknown };
        const label = typeof tier.label === "string" ? tier.label.trim() : "";
        const price = typeof tier.price === "string" ? tier.price.trim() : "";
        if (label || price) out.push({ label, price });
    }
    return out;
}

export function parseServiceStringArray(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    for (const value of raw) {
        if (typeof value !== "string") continue;
        const clean = value.trim();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        out.push(clean);
    }
    return out;
}

export function parseServiceCraftMeta(raw: unknown): ServiceCraftMeta {
    if (!raw || typeof raw !== "object") return {};
    const meta = raw as Record<string, unknown>;
    const read = (key: string) => (typeof meta[key] === "string" ? (meta[key] as string).trim() : "");
    const fmItems = read("fmItems");
    const passTrans = read("passTrans");
    const commandeExo = read("commandeExo");
    return {
        ...(fmItems ? { fmItems } : {}),
        ...(passTrans ? { passTrans } : {}),
        ...(commandeExo ? { commandeExo } : {}),
    };
}

/** Prix lisible : icône kamas d'application devant une somme chiffrée. */
export function formatServicePrice(emoji: ServiceEmojiResolver, price: string): string {
    const clean = price.trim();
    if (!clean) return "";
    return /\d/.test(clean) ? `${emoji("dofus_kamas")} ${clean}` : clean;
}

/** Étiquette de palier : les succès d'un combo reçoivent chacun leur picto. */
export function formatServiceTierLabel(
    emoji: ServiceEmojiResolver,
    category: string,
    label: string,
): string {
    const clean = label.trim();
    if (!clean) return "";
    if (category === "OCRE") {
        const packIcons = serviceOcrePackEmojis(emoji, clean);
        return packIcons ? `${packIcons} ${clean}` : clean;
    }
    if (category !== "PASSAGE_DONJON") return clean;
    const parts = clean.split(/\s+\+\s+/).map((part) => part.trim()).filter(Boolean);
    if (parts.length === 0) return clean;
    return parts
        .map((part) => {
            const icon = serviceAchievementEmoji(emoji, part);
            return icon ? `${icon} ${part}` : part;
        })
        .join(" + ");
}

function clamp(value: string, max: number): string {
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export interface ServiceListingEmbedInput {
    category: string;
    categoryLabel: string;
    status: string;
    title: string;
    price: string | null;
    availability: string | null;
    contactMethod: string | null;
    dungeonName: string | null;
    questName: string | null;
    dofusItemName: string | null;
    priceTiers: unknown;
    professions: unknown;
    selectedAchievementNames: unknown;
    craftMeta: unknown;
    providerName: string;
    providerMention: string | null;
    providerClass: string | null;
    emoji: ServiceEmojiResolver;
}

/**
 * Champs de l'embed d'annonce : chaque type de passage a ses champs dédiés,
 * le passeur est mentionné (`<@id>`) et les succès/combos portent leurs pictos.
 */
export function buildServiceListingFields(input: ServiceListingEmbedInput): ServiceEmbedField[] {
    const { emoji, category } = input;
    const fields: ServiceEmbedField[] = [];

    const providerClass = matchDofusClass(input.providerClass);
    const classEmoji = serviceClassEmoji(emoji, input.providerClass);
    const providerValue = [
        input.providerMention || input.providerName,
        providerClass ? `${classEmoji} ${providerClass}`.trim() : null,
    ].filter(Boolean).join(" · ");
    fields.push({ name: "Passeur", value: clamp(providerValue, 1024), inline: true });

    fields.push({
        name: "Catégorie",
        value: clamp(`${serviceCategoryEmoji(emoji, category)} ${input.categoryLabel}`, 1024),
        inline: true,
    });
    if (input.status !== "ACTIVE") {
        fields.push({
            name: "Statut",
            value: input.status === "PAUSED" ? "En pause" : "Fermée",
            inline: true,
        });
    }

    const professions = parseServiceStringArray(input.professions);
    const achievements = parseServiceStringArray(input.selectedAchievementNames);
    const tiers = parseServicePriceTiers(input.priceTiers);
    const craftMeta = parseServiceCraftMeta(input.craftMeta);

    if (category === "PASSAGE_DONJON") {
        if (input.dungeonName) {
            fields.push({
                name: "Donjon",
                value: clamp(`${emoji("dofus_dungeon")} **${input.dungeonName}**`, 1024),
                inline: true,
            });
        }
        if (achievements.length > 0) {
            const lines = achievements.map((name) => {
                const icon = serviceAchievementEmoji(emoji, name);
                return `${icon ? `${icon} ` : "- "}${name}`;
            });
            fields.push({ name: "Succès proposés", value: clamp(lines.join("\n"), 1024), inline: false });
        }
    } else if (category === "FORGEMAGIE") {
        if (professions.length > 0) {
            fields.push({
                name: "Métiers FM",
                value: clamp(`${emoji("dofus_hammer")} ${professions.join(" · ")}`, 1024),
                inline: true,
            });
        }
        if (input.dofusItemName) {
            fields.push({ name: "Objet lié", value: clamp(input.dofusItemName, 1024), inline: true });
        }
        if (craftMeta.fmItems) {
            fields.push({ name: "Items FM", value: clamp(craftMeta.fmItems, 1024), inline: true });
        }
        if (craftMeta.passTrans) {
            fields.push({ name: "Pass Trans", value: clamp(craftMeta.passTrans, 1024), inline: true });
        }
        if (craftMeta.commandeExo) {
            fields.push({
                name: "Commandes Exo / Over",
                value: craftMeta.commandeExo === "oui" ? "Oui" : clamp(craftMeta.commandeExo, 1024),
                inline: true,
            });
        }
    } else if (category === "METIER" || category === "PACK") {
        if (professions.length > 0) {
            fields.push({
                name: category === "PACK" ? "Packs / prestations" : "Métiers / prestations",
                value: clamp(`${emoji("dofus_rune")} ${professions.join(" · ")}`, 1024),
                inline: true,
            });
        }
    } else if (category === "QUETE" || category === "COMBAT_QUETE") {
        if (input.questName) {
            fields.push({
                name: "Quête / Dofus",
                value: clamp(`${emoji("dofus_quest")} **${input.questName}**`, 1024),
                inline: true,
            });
        }
    } else if (category === "OCRE") {
        if (input.price) {
            const packIcons = serviceOcrePackEmojis(emoji, input.price);
            fields.push({
                name: "Pack Ocre",
                value: clamp(`${emoji("dofus_ocre")} **${input.price}**${packIcons ? ` ${packIcons}` : ""}`, 1024),
                inline: true,
            });
        }
    } else if (category === "TUTORAT") {
        if (professions.length > 0) {
            const classLines = professions.map((value) => {
                const classId = resolveDofusClassId(value);
                const cls = DOFUS_CLASSES.find((entry) => entry.id === classId);
                if (!cls) return value;
                const icon = serviceClassEmoji(emoji, cls.id);
                return `${icon ? `${icon} ` : ""}${cls.name}`;
            });
            fields.push({ name: "Classes proposées", value: clamp(classLines.join(" · "), 1024), inline: false });
        }
    }

    if (tiers.length > 0) {
        const lines = tiers.map((tier) => {
            const label = formatServiceTierLabel(emoji, category, tier.label);
            const price = formatServicePrice(emoji, tier.price);
            if (label && price) return `${label} — ${price}`;
            return label || price;
        });
        fields.push({ name: "Tarifs / combos", value: clamp(lines.join("\n"), 1024), inline: false });
    } else if (input.price && category !== "OCRE") {
        fields.push({
            name: "Tarif",
            value: clamp(formatServicePrice(emoji, input.price), 1024),
            inline: true,
        });
    }

    if (input.availability) {
        fields.push({ name: "Disponibilités", value: clamp(input.availability, 1024), inline: true });
    }
    if (input.contactMethod) {
        fields.push({ name: "Contact", value: clamp(input.contactMethod, 1024), inline: true });
    }

    return fields;
}
