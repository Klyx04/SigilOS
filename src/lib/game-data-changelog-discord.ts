/**
 * Lot 2 ter — changelog Discord riche des snapshots client Dofus (Components V2).
 *
 * Module **pur** (aucun fs/DB/réseau) : catégories, formatage des effets, cartes avant/après,
 * pagination et payloads Discord Components V2 (Container, Section + Thumbnail, Text Display,
 * Action Rows, String Select). Le serveur (`src/server/game-data-changelog.ts`) fournit les
 * enregistrements en flux et stocke les pages pré-rendues ; les interactions `gd:` ne font que
 * relire une page déjà prête (< 3 s).
 *
 * Limites Discord vérifiées dans la doc officielle (23/12/2026) :
 *   · flag `IS_COMPONENTS_V2` = 1 << 15 (32768), `content`/`embeds` interdits avec ce flag ;
 *   · 40 composants max par message (conteneur, sections, textes, boutons, select compris) ;
 *   · 4 000 caractères max cumulés sur tous les Text Display ;
 *   · 25 options max par String Select ; libellé d'option ≤ 100 car. ; bouton ≤ 80 car. ;
 *   · custom_id unique par composant, 1–100 car.
 */

import { GAME_DATA_CLIENT_DATASET_LABEL, type GameDataClientDatasetName } from "@/lib/game-data-client-snapshots";

export const GAME_DATA_CHANGELOG_CHANNEL_ENV = "GAME_DATA_CHANGELOG_CHANNEL_ID";
export const DISCORD_COMPONENTS_V2_FLAG = 1 << 15;
export const CHANGELOG_ACCENT_COLOR = 0x2f7d5a;
export const CHANGELOG_MAX_TEXT_CHARS = 4000;
export const CHANGELOG_MAX_COMPONENTS = 40;
export const CHANGELOG_MAX_SELECT_OPTIONS = 25;
export const CHANGELOG_MAX_LINE_CHARS = 160;
export const CHANGELOG_MAX_EFFECT_LINES = 8;
export const CHANGELOG_MAX_CARDS_PER_DATASET = 40;
export const CHANGELOG_MAX_CARDS_PER_CATEGORY = 120;
export const CHANGELOG_CUSTOM_ID_PREFIX = "gd";
export const CHANGELOG_PAGE_TEXT_BUDGET = 3150;
export const CHANGELOG_PAGE_COMPONENT_BUDGET = 30;

export type ChangelogChangeType = "NEW" | "MODIFIED" | "REMOVED";

export const CHANGELOG_CATEGORY_IDS = [
    "all",
    "equipment",
    "resources",
    "item_sets",
    "maps",
    "dungeons",
    "monsters",
    "spells",
    "quests",
    "achievements",
    "geography",
    "others",
] as const;

export type ChangelogCategoryId = (typeof CHANGELOG_CATEGORY_IDS)[number];

export interface ChangelogCategoryDefinition {
    label: string;
    emoji: string;
    nounSingle: string;
    nounPlural: string;
}

export const CHANGELOG_CATEGORIES: Record<ChangelogCategoryId, ChangelogCategoryDefinition> = {
    all: { label: "Tous", emoji: "📦", nounSingle: "changement", nounPlural: "changements" },
    equipment: { label: "Équipements", emoji: "🛡️", nounSingle: "équipement modifié", nounPlural: "équipements modifiés" },
    resources: { label: "Ressources", emoji: "🌿", nounSingle: "ressource modifiée", nounPlural: "ressources modifiées" },
    item_sets: { label: "Panoplies", emoji: "🧩", nounSingle: "panoplie modifiée", nounPlural: "panoplies modifiées" },
    maps: { label: "Cartes", emoji: "🗺️", nounSingle: "carte modifiée", nounPlural: "cartes modifiées" },
    dungeons: { label: "Donjons", emoji: "🏰", nounSingle: "donjon modifié", nounPlural: "donjons modifiés" },
    monsters: { label: "Monstres", emoji: "👹", nounSingle: "monstre modifié", nounPlural: "monstres modifiés" },
    spells: { label: "Sorts", emoji: "✨", nounSingle: "sort modifié", nounPlural: "sorts modifiés" },
    quests: { label: "Quêtes", emoji: "📜", nounSingle: "quête modifiée", nounPlural: "quêtes modifiées" },
    achievements: { label: "Succès", emoji: "🏆", nounSingle: "succès modifié", nounPlural: "succès modifiés" },
    geography: { label: "Géographie", emoji: "🧭", nounSingle: "zone modifiée", nounPlural: "zones modifiées" },
    others: { label: "Autres", emoji: "🔧", nounSingle: "autre changement", nounPlural: "autres changements" },
};

export function isChangelogCategoryId(value: unknown): value is ChangelogCategoryId {
    return typeof value === "string" && (CHANGELOG_CATEGORY_IDS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------------------
// Lookups (id → nom / définition d'effet), construits en flux par le serveur
// ---------------------------------------------------------------------------

export interface ChangelogEffectDefinition {
    id: number;
    description: string;
    characteristic: number | null;
    isInPercent: boolean;
    operator: string | null;
}

export interface ChangelogItemType {
    name: string;
    superTypeId: number | null;
}

/** Super-type « Ressource diverse / matières » (types 9 : Céréale, Bois, Minerai…). */
export const CHANGELOG_RESOURCE_SUPER_TYPE_ID = 9;

export interface ChangelogLookups {
    itemTypes: Map<number, ChangelogItemType>;
    equipmentSuperTypes: Set<number>;
    itemSets: Map<number, string>;
    items: Map<number, string>;
    spells: Map<number, string>;
    spellTypes: Map<number, string>;
    maps: Map<number, string>;
    subareas: Map<number, string>;
    areas: Map<number, string>;
    superAreas: Map<number, string>;
    worldMaps: Map<number, string>;
    dungeons: Map<number, string>;
    quests: Map<number, string>;
    questCategories: Map<number, string>;
    achievements: Map<number, string>;
    monsterRaces: Map<number, string>;
    monsterSuperRaces: Map<number, string>;
    effects: Map<number, ChangelogEffectDefinition>;
    characteristics: Map<number, string>;
}

export function emptyChangelogLookups(): ChangelogLookups {
    return {
        itemTypes: new Map(),
        equipmentSuperTypes: new Set(),
        itemSets: new Map(),
        items: new Map(),
        spells: new Map(),
        spellTypes: new Map(),
        maps: new Map(),
        subareas: new Map(),
        areas: new Map(),
        superAreas: new Map(),
        worldMaps: new Map(),
        dungeons: new Map(),
        quests: new Map(),
        questCategories: new Map(),
        achievements: new Map(),
        monsterRaces: new Map(),
        monsterSuperRaces: new Map(),
        effects: new Map(),
        characteristics: new Map(),
    };
}

// ---------------------------------------------------------------------------
// Texte / formatage
// ---------------------------------------------------------------------------

export function escapeDiscordText(value: unknown): string {
    const text = String(value ?? "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return text.replace(/([\\*_`~|>])/g, "\\$1");
}

export function shortText(value: string, max: number): string {
    const clean = value.replace(/\s+/g, " ").trim();
    return clean.length <= max ? clean : `${clean.slice(0, Math.max(1, max - 1))}…`;
}

/** Tronque sans écraser les retours à la ligne (rendu multi-lignes des cartes Discord). */
function truncatePreservingLines(value: string, max: number): string {
    return value.length <= max ? value : `${value.slice(0, Math.max(1, max - 1))}…`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function asNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
    return null;
}

function asString(value: unknown): string | null {
    return typeof value === "string" && value.trim() ? value.trim() : null;
}

function idList(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value
        .map((item) => (typeof item === "number" ? item : Number(item)))
        .filter((item) => Number.isFinite(item));
}

function namesFromIds(ids: readonly number[], map: Map<number, string>, max = 5): string {
    if (ids.length === 0) return "Aucun";
    const names = ids.slice(0, max).map((id) => escapeDiscordText(map.get(id) ?? `#${id}`));
    return names.join(", ") + (ids.length > max ? ` … +${ids.length - max}` : "");
}

const STAT_EMOJIS: [RegExp, string][] = [
    [/résistance.*feu|feu/i, "🔥"],
    [/résistance.*eau|eau/i, "💧"],
    [/résistance.*air|air/i, "🌪️"],
    [/résistance.*terre|terre/i, "🪨"],
    [/résistance.*neutre|neutre/i, "✨"],
    [/vitalité|points de vie/i, "❤️"],
    [/force/i, "💪"],
    [/agilité/i, "🍃"],
    [/chance/i, "🍀"],
    [/sagesse/i, "📖"],
    [/intelligence/i, "🧠"],
    [/initiative/i, "⚡"],
    [/dommage/i, "⚔️"],
    [/esquive|fuite/i, "💨"],
    [/soin/i, "💚"],
    [/pa\b|action/i, "🟡"],
    [/pm\b|mouvement/i, "🔵"],
    [/portée|\bpo\b/i, "🎯"],
    [/invocation/i, "🐾"],
    [/taux de coup critique|critique/i, "💥"],
];

/** Comparaison d'effets insensible à l'ordre (un simple réordonnancement n'est pas un changement). */
function sameEffectSet(a: unknown, b: unknown): boolean {
    const norm = (value: unknown): string[] =>
        Array.isArray(value) ? value.map((effect) => JSON.stringify(effect)).sort() : [];
    const left = norm(a);
    const right = norm(b);
    return left.length === right.length && left.every((item, index) => item === right[index]);
}

function emojiForLabel(label: string): string {
    for (const [pattern, emoji] of STAT_EMOJIS) {
        if (pattern.test(label)) return emoji;
    }
    return "✦";
}

function stripEffectTemplate(description: string): string {
    return description
        .replace(/\{\{[^}]*\}\}/g, "")
        .replace(/#\d+/g, "")
        .replace(/^[+\-−\s]+/, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** Formate un effet du client (`EffectInstanceDice`) en ligne lisible (nom + valeur + emoji). */
export function formatEffectLine(effect: unknown, lookups: ChangelogLookups): string {
    const record = asRecord(effect);
    if (!record) return "Effet inconnu";
    const effectId = asNumber(record.effect_id) ?? asNumber(record.base_effect_id) ?? 0;
    const definition = lookups.effects.get(effectId) ?? lookups.effects.get(asNumber(record.base_effect_id) ?? -1);
    const diceNum = asNumber(record.dice_num) ?? 0;
    const diceSide = asNumber(record.dice_side) ?? 0;
    const rawValue = asNumber(record.value) ?? 0;
    const min = diceNum !== 0 ? diceNum : rawValue;
    const max = diceSide;
    const absMin = Math.abs(min);
    const absMax = Math.abs(max);
    const amount = absMax > 0 && absMax !== absMin ? `${absMin} à ${absMax}` : `${absMin}`;
    const description = definition?.description ?? "";
    let label: string | null = stripEffectTemplate(description);
    if (!label) {
        const characteristicId = definition?.characteristic ?? null;
        label = characteristicId !== null ? lookups.characteristics.get(characteristicId) ?? null : null;
    }
    if (!label) label = `Effet #${effectId}`;
    label = shortText(label, 80);
    // Effet sans valeur numérique (ex. « Statut légendaire ») : libellé seul, jamais « +0 ».
    if (!/#\d+/.test(description)) {
        return `${emojiForLabel(label)} ${escapeDiscordText(label)}`;
    }
    const negative = description.trimStart().startsWith("-") || definition?.operator === "-" || min < 0 || max < 0;
    const sign = negative ? "−" : "+";
    const separator = label.startsWith("%") ? "" : " ";
    return `${emojiForLabel(label)} ${sign}${amount}${separator}${escapeDiscordText(label)}`;
}

export function formatEffectList(effects: unknown, lookups: ChangelogLookups, maxLines = CHANGELOG_MAX_EFFECT_LINES): string[] {
    if (!Array.isArray(effects) || effects.length === 0) return [];
    const lines = effects.slice(0, maxLines).map((effect) => shortText(formatEffectLine(effect, lookups), CHANGELOG_MAX_LINE_CHARS));
    if (effects.length > maxLines) lines.push(`… ${effects.length - maxLines} autre(s) effet(s)`);
    return lines;
}

// ---------------------------------------------------------------------------
// Cartes
// ---------------------------------------------------------------------------

export interface ChangelogCardBlock {
    heading: string;
    lines: string[];
}

export interface ChangelogCard {
    key: string;
    dataset: GameDataClientDatasetName;
    category: ChangelogCategoryId;
    changeType: ChangelogChangeType;
    title: string;
    subtitle: string | null;
    thumbnailUrl: string | null;
    summaryLines: string[];
    beforeBlock: ChangelogCardBlock | null;
    afterBlock: ChangelogCardBlock | null;
}

const CHANGE_LABELS: Record<ChangelogChangeType, string> = {
    NEW: "🆕 Nouveau",
    MODIFIED: "✏️ Modifié",
    REMOVED: "🗑️ Retiré",
};

interface CardInput {
    dataset: GameDataClientDatasetName;
    key: string;
    changeType: ChangelogChangeType;
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    lookups: ChangelogLookups;
    baseUrl: string;
}

function cardBase(
    input: CardInput,
    fields: {
        title: string;
        subtitle?: string | null;
        category: ChangelogCategoryId;
        thumbnailPath?: string | null;
        summaryLines?: string[];
        beforeBlock?: ChangelogCardBlock | null;
        afterBlock?: ChangelogCardBlock | null;
    },
): ChangelogCard {
    return {
        key: input.key,
        dataset: input.dataset,
        category: fields.category,
        changeType: input.changeType,
        title: shortText(fields.title, 100),
        subtitle: fields.subtitle ? shortText(fields.subtitle, 160) : null,
        thumbnailUrl: fields.thumbnailPath ? `${input.baseUrl.replace(/\/$/, "")}${fields.thumbnailPath}` : null,
        summaryLines: fields.summaryLines ?? [],
        beforeBlock: fields.beforeBlock ?? null,
        afterBlock: fields.afterBlock ?? null,
    };
}

function summaryLine(label: string, beforeText: string | null, afterText: string | null, changeType: ChangelogChangeType): string {
    if (changeType === "MODIFIED") {
        return `**${label}** : ${escapeDiscordText(beforeText ?? "—")} → ${escapeDiscordText(afterText ?? "—")}`;
    }
    return `**${label}** : ${escapeDiscordText(afterText ?? beforeText ?? "—")}`;
}

function itemCategory(record: Record<string, unknown>, lookups: ChangelogLookups): ChangelogCategoryId {
    const typeId = asNumber(record.type_id);
    const type = typeId !== null ? lookups.itemTypes.get(typeId) : undefined;
    const superTypeId = type?.superTypeId ?? null;
    if (superTypeId === CHANGELOG_RESOURCE_SUPER_TYPE_ID) return "resources";
    if (superTypeId !== null && lookups.equipmentSuperTypes.has(superTypeId)) return "equipment";
    return "others";
}

function buildItemCard(input: CardInput): ChangelogCard | null {
    const before = input.before;
    const after = input.after;
    const record = (after ?? before) ?? {};
    const id = asNumber(record.id) ?? input.key;
    const title = asString(record.name) ?? `Objet #${id}`;
    const typeId = asNumber(record.type_id);
    const typeName = typeId !== null ? input.lookups.itemTypes.get(typeId)?.name ?? null : null;
    const setId = asNumber(record.item_set_id);
    const setName = setId !== null && setId > 0 ? input.lookups.itemSets.get(setId) ?? null : null;
    const level = asNumber(record.level);
    const subtitle =
        input.changeType === "REMOVED" ? "Retiré du client" : [level ? `Niveau ${level}` : null, typeName, setName].filter(Boolean).join(" · ") || null;
    const category = itemCategory(record, input.lookups);
    const summaryLines: string[] = [];
    let beforeBlock: ChangelogCardBlock | null = null;
    let afterBlock: ChangelogCardBlock | null = null;

    if (input.changeType === "MODIFIED" && before && after) {
        if (asString(before.name) !== asString(after.name)) {
            summaryLines.push(summaryLine("Nom", asString(before.name), asString(after.name), "MODIFIED"));
        }
        if ((asNumber(before.level) ?? 0) !== (asNumber(after.level) ?? 0)) {
            summaryLines.push(summaryLine("Niveau", String(asNumber(before.level) ?? 0), String(asNumber(after.level) ?? 0), "MODIFIED"));
        }
        const beforeTypeId = asNumber(before.type_id);
        const afterTypeId = asNumber(after.type_id);
        if (beforeTypeId !== afterTypeId) {
            summaryLines.push(
                summaryLine(
                    "Type",
                    beforeTypeId !== null ? input.lookups.itemTypes.get(beforeTypeId)?.name ?? `#${beforeTypeId}` : null,
                    afterTypeId !== null ? input.lookups.itemTypes.get(afterTypeId)?.name ?? `#${afterTypeId}` : null,
                    "MODIFIED",
                ),
            );
        }
        const beforeSetId = asNumber(before.item_set_id) ?? 0;
        const afterSetId = asNumber(after.item_set_id) ?? 0;
        if (beforeSetId !== afterSetId) {
            summaryLines.push(
                summaryLine(
                    "Panoplie",
                    beforeSetId > 0 ? input.lookups.itemSets.get(beforeSetId) ?? `#${beforeSetId}` : "Aucune",
                    afterSetId > 0 ? input.lookups.itemSets.get(afterSetId) ?? `#${afterSetId}` : "Aucune",
                    "MODIFIED",
                ),
            );
        }
        if (asString(before.description) !== asString(after.description)) {
            summaryLines.push(summaryLine("Description", asString(before.description), asString(after.description), "MODIFIED"));
        }
        if ((asNumber(before.price) ?? 0) !== (asNumber(after.price) ?? 0)) {
            summaryLines.push(summaryLine("Prix de base", String(asNumber(before.price) ?? 0), String(asNumber(after.price) ?? 0), "MODIFIED"));
        }
        if (!sameEffectSet(before.effects, after.effects)) {
            beforeBlock = { heading: "Anciens effets", lines: formatEffectList(before.effects, input.lookups) };
            afterBlock = { heading: "Nouveaux effets", lines: formatEffectList(after.effects, input.lookups) };
        }
        if (summaryLines.length === 0 && !beforeBlock) return null;
    } else if (input.changeType === "NEW") {
        if (level) summaryLines.push(`**Niveau** : ${level}`);
        if (typeName) summaryLines.push(`**Type** : ${escapeDiscordText(typeName)}`);
        if (setName) summaryLines.push(`**Panoplie** : ${escapeDiscordText(setName)}`);
        if (asString(after?.description)) summaryLines.push(`**Description** : ${escapeDiscordText(shortText(asString(after?.description) ?? "", 140))}`);
        const effects = formatEffectList(after?.effects, input.lookups);
        if (effects.length > 0) afterBlock = { heading: "Effets", lines: effects };
    }

    return cardBase(input, {
        title,
        subtitle,
        category,
        thumbnailPath: `/api/assets-dofus/items/${id}`,
        summaryLines,
        beforeBlock,
        afterBlock,
    });
}

function formatTierLines(record: Record<string, unknown> | null, lookups: ChangelogLookups): string[] {
    const tiers = Array.isArray(record?.effects) ? (record?.effects as unknown[]) : [];
    const lines: string[] = [];
    for (let index = 1; index < tiers.length; index += 1) {
        const tier = tiers[index];
        if (!Array.isArray(tier) || tier.length === 0) continue;
        const formatted = tier
            .slice(0, 6)
            .map((effect) => shortText(formatEffectLine(effect, lookups), 90))
            .join(" · ");
        lines.push(`Palier ${index + 1} pièces : ${formatted}${tier.length > 6 ? " …" : ""}`);
        if (lines.length >= 8) break;
    }
    return lines;
}

function buildItemSetCard(input: CardInput): ChangelogCard | null {
    const before = input.before;
    const after = input.after;
    const record = (after ?? before) ?? {};
    const id = asNumber(record.id) ?? input.key;
    const title = asString(record.name) ?? `Panoplie #${id}`;
    const itemIds = idList(record.items);
    const subtitle = input.changeType === "REMOVED" ? "Retirée du client" : `${itemIds.length} pièce(s)`;
    const summaryLines: string[] = [];
    let beforeBlock: ChangelogCardBlock | null = null;
    let afterBlock: ChangelogCardBlock | null = null;

    if (input.changeType === "MODIFIED" && before && after) {
        if (asString(before.name) !== asString(after.name)) {
            summaryLines.push(summaryLine("Nom", asString(before.name), asString(after.name), "MODIFIED"));
        }
        const beforeIds = idList(before.items);
        const afterIds = idList(after.items);
        const added = afterIds.filter((itemId) => !beforeIds.includes(itemId));
        const removed = beforeIds.filter((itemId) => !afterIds.includes(itemId));
        if (added.length > 0) summaryLines.push(`**Pièce(s) ajoutée(s)** : ${namesFromIds(added, input.lookups.items)}`);
        if (removed.length > 0) summaryLines.push(`**Pièce(s) retirée(s)** : ${namesFromIds(removed, input.lookups.items)}`);
        if (!sameEffectSet(before.effects, after.effects)) {
            beforeBlock = { heading: "Anciens paliers", lines: formatTierLines(before, input.lookups) };
            afterBlock = { heading: "Nouveaux paliers", lines: formatTierLines(after, input.lookups) };
        }
        if (summaryLines.length === 0 && !beforeBlock) return null;
    } else if (input.changeType === "NEW") {
        summaryLines.push(`**Pièces** : ${namesFromIds(itemIds, input.lookups.items)}`);
        const tiers = formatTierLines(after, input.lookups);
        if (tiers.length > 0) afterBlock = { heading: "Paliers", lines: tiers };
    }

    return cardBase(input, { title, subtitle, category: "item_sets", summaryLines, beforeBlock, afterBlock });
}

function spellLevelTitle(record: Record<string, unknown>, lookups: ChangelogLookups, fallback: string): string {
    const spellId = asNumber(record.spellId) ?? asNumber(record.spell_id);
    const spellName = spellId !== null ? lookups.spells.get(spellId) : null;
    const level = asNumber(record.minPlayerLevel);
    const grade = asNumber(record.grade);
    const suffix = [level ? `niveau ${level}` : null, grade !== null ? `palier ${grade}` : null].filter(Boolean).join(" · ");
    return [spellName ?? `Sort #${spellId ?? fallback}`, suffix].filter(Boolean).join(" — ");
}

function buildSpellLevelCard(input: CardInput): ChangelogCard | null {
    const before = input.before;
    const after = input.after;
    const record = (after ?? before) ?? {};
    const id = asNumber(record.id) ?? input.key;
    const spellId = asNumber(record.spellId) ?? asNumber(record.spell_id);
    const title = spellLevelTitle(record, input.lookups, String(id));
    const summaryLines: string[] = [];
    let beforeBlock: ChangelogCardBlock | null = null;
    let afterBlock: ChangelogCardBlock | null = null;

    if (input.changeType === "MODIFIED" && before && after) {
        if ((asNumber(before.apCost) ?? 0) !== (asNumber(after.apCost) ?? 0)) {
            summaryLines.push(summaryLine("PA", String(asNumber(before.apCost) ?? 0), String(asNumber(after.apCost) ?? 0), "MODIFIED"));
        }
        if ((asNumber(before.minPlayerLevel) ?? 0) !== (asNumber(after.minPlayerLevel) ?? 0)) {
            summaryLines.push(
                summaryLine(
                    "Niveau requis",
                    String(asNumber(before.minPlayerLevel) ?? 0),
                    String(asNumber(after.minPlayerLevel) ?? 0),
                    "MODIFIED",
                ),
            );
        }
        if ((asNumber(before.range) ?? 0) !== (asNumber(after.range) ?? 0)) {
            summaryLines.push(summaryLine("Portée", String(asNumber(before.range) ?? 0), String(asNumber(after.range) ?? 0), "MODIFIED"));
        }
        if (!sameEffectSet(before.effects, after.effects)) {
            beforeBlock = { heading: "Anciens effets", lines: formatEffectList(before.effects, input.lookups) };
            afterBlock = { heading: "Nouveaux effets", lines: formatEffectList(after.effects, input.lookups) };
        }
        if (summaryLines.length === 0 && !beforeBlock) return null;
    } else if (input.changeType === "NEW") {
        if (asNumber(after?.apCost)) summaryLines.push(`**PA** : ${asNumber(after?.apCost)}`);
        if (asNumber(after?.range)) summaryLines.push(`**Portée** : ${asNumber(after?.range)}`);
        const effects = formatEffectList(after?.effects, input.lookups);
        if (effects.length > 0) afterBlock = { heading: "Effets", lines: effects };
    }

    return cardBase(input, {
        title,
        category: "spells",
        thumbnailPath: spellId !== null ? `/api/assets-dofus/spells/${spellId}` : null,
        summaryLines,
        beforeBlock,
        afterBlock,
    });
}

function countLines(field: string, before: Record<string, unknown>, after: Record<string, unknown>): string | null {
    const a = Array.isArray(before[field]) ? (before[field] as unknown[]).length : 0;
    const b = Array.isArray(after[field]) ? (after[field] as unknown[]).length : 0;
    if (a !== b) return `**${field === "red" ? "Cases rouges" : field === "blue" ? "Cases bleues" : field === "blocked" ? "Cases bloquées" : "Trous"}** : ${a} → ${b}`;
    return null;
}

function buildDungeonMapCard(input: CardInput): ChangelogCard | null {
    const before = input.before;
    const after = input.after;
    const record = (after ?? before) ?? {};
    const id = asNumber(record.id) ?? input.key;
    const title = asString(record.name) ?? `Salle #${id}`;
    const dungeonIds = idList(record.dungeon_ids);
    const subtitle = dungeonIds.length ? namesFromIds(dungeonIds, input.lookups.dungeons, 3) : null;
    const summaryLines: string[] = [];
    if (input.changeType === "MODIFIED" && before && after) {
        for (const field of ["red", "blue", "blocked", "holes"] as const) {
            const line = countLines(field, before, after);
            if (line) summaryLines.push(line);
        }
        const gridFields = ["red", "blue", "blocked", "holes"] as const;
        const anyJsonChanged = gridFields.some(
            (field) => JSON.stringify(before[field] ?? []) !== JSON.stringify(after[field] ?? []),
        );
        if (anyJsonChanged && summaryLines.length === 0) {
            summaryLines.push("**Grille tactique** : contenu des cases modifié (mêmes compteurs)");
        }
        if (summaryLines.length === 0) return null;
    }
    return cardBase(input, {
        title,
        subtitle,
        category: "dungeons",
        summaryLines,
    });
}

interface GenericFieldPolicy {
    key: string;
    label: string;
    format?: (value: unknown, record: Record<string, unknown>, lookups: ChangelogLookups) => string | null;
    block?: boolean;
}

interface GenericDatasetPolicy {
    category: (record: Record<string, unknown>, lookups: ChangelogLookups) => ChangelogCategoryId;
    title: (record: Record<string, unknown>, lookups: ChangelogLookups, key: string) => string;
    subtitle?: (record: Record<string, unknown>, lookups: ChangelogLookups) => string | null;
    thumbnailPath?: (record: Record<string, unknown>) => string | null;
    fields: GenericFieldPolicy[];
}

const formatText = (max = 140) => (value: unknown) => {
    const text = asString(value);
    return text ? shortText(text, max) : null;
};
const formatNumber = (value: unknown) => {
    const n = asNumber(value);
    return n !== null ? String(n) : null;
};
const formatBool = (value: unknown) => {
    if (typeof value === "boolean") return value ? "Oui" : "Non";
    const n = asNumber(value);
    return n !== null ? (n !== 0 ? "Oui" : "Non") : null;
};
const formatNameFrom = (mapKey: "itemSets" | "spells" | "subareas" | "dungeons" | "worldMaps" | "questCategories" | "achievements" | "monsterSuperRaces" | "characteristics" | "quests" | "spellTypes" | "monsterRaces") =>
    (value: unknown, _record: Record<string, unknown>, lookups: ChangelogLookups) => {
        const n = asNumber(value);
        if (n === null) return null;
        if (["itemSets"].includes(mapKey) && n <= 0) return "Aucune";
        return lookups[mapKey].get(n) ?? `#${n}`;
    };
const formatNameListFrom = (mapKey: "items" | "spells" | "achievements" | "dungeons") =>
    (value: unknown, _record: Record<string, unknown>, lookups: ChangelogLookups) => {
        const ids = idList(value);
        if (ids.length === 0) return null;
        return namesFromIds(ids, lookups[mapKey], 5);
    };

const formatItemList = (value: unknown) => {
    if (!Array.isArray(value)) return null;
    if (value.length === 0) return "Aucun";
    const parts = value.slice(0, 5).map((entry) => {
        const record = asRecord(entry);
        const name = asString(record?.name) ?? `#${asNumber(record?.id) ?? "?"}`;
        const qty = asNumber(record?.quantity);
        return escapeDiscordText(`${name}${qty && qty > 1 ? ` ×${qty}` : ""}`);
    });
    return parts.join(", ") + (value.length > 5 ? ` … +${value.length - 5}` : "");
};

const formatIngredients = (value: unknown) => {
    if (!Array.isArray(value)) return null;
    const sorted = [...value]
        .map((entry) => asRecord(entry))
        .filter((entry): entry is Record<string, unknown> => !!entry)
        .map((entry) => ({
            id: asNumber(entry.id) ?? 0,
            text: `${escapeDiscordText(asString(entry.name) ?? `#${asNumber(entry.id) ?? "?"}`)} ×${asNumber(entry.quantity) ?? "?"}`,
        }))
        .sort((a, b) => a.id - b.id);
    if (sorted.length === 0) return "Aucun";
    return sorted.slice(0, 6).map((entry) => entry.text).join(", ") + (sorted.length > 6 ? ` … +${sorted.length - 6}` : "");
};

const formatPrerequisites = (value: unknown) => {
    const record = asRecord(value);
    if (!record) return null;
    const groups = Array.isArray(record.and_groups) ? (record.and_groups as unknown[]).length : 0;
    const orGroups = Array.isArray(record.or_groups) ? (record.or_groups as unknown[]).length : 0;
    const negated = Array.isArray(record.negated) ? (record.negated as unknown[]).length : 0;
    if (groups === 0 && orGroups === 0 && negated === 0) return "Aucun";
    return `${groups} groupe(s) ET, ${orGroups} groupe(s) OU, ${negated} exclusion(s)`;
};

const DATASET_POLICIES: Partial<Record<GameDataClientDatasetName, GenericDatasetPolicy>> = {
    maps: {
        category: () => "maps",
        title: (r, _l, key) => asString(r.name) ?? `Carte #${key}`,
        subtitle: (r, l) => {
            const sub = asNumber(r.sub_area_id);
            const subName = sub !== null ? l.subareas.get(sub) ?? null : null;
            return subName;
        },
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "sub_area_id", label: "Sous-zone", format: formatNameFrom("subareas") },
            { key: "pos_x", label: "Position X", format: formatNumber },
            { key: "pos_y", label: "Position Y", format: formatNumber },
            { key: "world_map", label: "Monde", format: formatNameFrom("worldMaps") },
        ],
    },
    dungeons: {
        category: () => "dungeons",
        title: (r, _l, key) => asString(r.name) ?? `Donjon #${key}`,
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "min_level", label: "Niveau minimum", format: formatNumber },
            { key: "optimal_player_level", label: "Niveau optimal", format: formatNumber },
            { key: "difficulty", label: "Difficulté", format: formatNumber },
            { key: "available_in_lobby", label: "Disponible dans le lobby", format: formatBool },
            { key: "boss_names", label: "Boss", format: formatText(140) },
            { key: "achievements", label: "Succès liés", format: formatNameListFrom("achievements") },
        ],
    },
    monsters: {
        category: () => "monsters",
        title: (r, _l, key) => asString(r.name) ?? `Monstre #${key}`,
        thumbnailPath: (r) => {
            const id = asNumber(r.id);
            return id !== null ? `/api/assets-dofus/monsters/${id}` : null;
        },
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "is_bounty", label: "Avis de recherche", format: formatBool },
            { key: "race", label: "Race", format: formatNameFrom("monsterRaces") },
            { key: "spells", label: "Sorts", format: formatNameListFrom("spells") },
        ],
    },
    monster_races: {
        category: () => "monsters",
        title: (r, _l, key) => asString(r.name) ?? `Race #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    monster_super_races: {
        category: () => "monsters",
        title: (r, _l, key) => asString(r.name) ?? `Super-race #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    spells: {
        category: () => "spells",
        title: (r, _l, key) => asString(r.name) ?? `Sort #${key}`,
        thumbnailPath: (r) => {
            const id = asNumber(r.id);
            return id !== null ? `/api/assets-dofus/spells/${id}` : null;
        },
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "description", label: "Description", format: formatText(160) },
            { key: "type_id", label: "Type", format: formatNameFrom("spellTypes") },
        ],
    },
    spell_states: {
        category: () => "spells",
        title: (r, _l, key) => asString(r.name) ?? `État de sort #${key}`,
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "description", label: "Description", format: formatText(160) },
        ],
    },
    spell_types: {
        category: () => "spells",
        title: (r, _l, key) => asString(r.long_name) ?? asString(r.short_name) ?? `Type de sort #${key}`,
        fields: [
            { key: "long_name", label: "Nom long", format: formatText(100) },
            { key: "short_name", label: "Nom court", format: formatText(60) },
        ],
    },
    quests: {
        category: () => "quests",
        title: (r, _l, key) => asString(r.name) ?? `Quête #${key}`,
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "level_min", label: "Niveau min", format: formatNumber },
            { key: "level_max", label: "Niveau max", format: formatNumber },
            { key: "category_id", label: "Catégorie", format: formatNameFrom("questCategories") },
            { key: "is_dungeon_quest", label: "Quête de donjon", format: formatBool },
            { key: "is_party_quest", label: "Quête de groupe", format: formatBool },
            { key: "repeat_limit", label: "Répétable", format: formatNumber },
            { key: "prerequisites", label: "Prérequis", format: formatPrerequisites },
        ],
    },
    quest_steps: {
        category: () => "quests",
        title: (r, _l, key) => asString(r.name) ?? `Étape #${key}`,
        subtitle: (r, l) => {
            const q = asNumber(r.quest_id);
            return q !== null ? l.quests.get(q) ?? null : null;
        },
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "description", label: "Description", format: formatText(160) },
            { key: "optimal_level", label: "Niveau optimal", format: formatNumber },
        ],
    },
    quest_objectives: {
        category: () => "quests",
        title: (r, _l, key) => asString(r.type_name) ?? `Objectif #${key}`,
        fields: [
            { key: "type_name", label: "Type", format: formatText(120) },
            { key: "map_id", label: "Carte", format: (v, _r, l) => {
                const n = asNumber(v);
                return n && n > 0 ? l.maps.get(n) ?? `Carte #${n}` : null;
            } },
        ],
    },
    quest_categories: {
        category: () => "quests",
        title: (r, _l, key) => asString(r.name) ?? `Catégorie #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    quest_objective_types: {
        category: () => "quests",
        title: (r, _l, key) => asString(r.name) ?? `Type d'objectif #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    achievements: {
        category: () => "achievements",
        title: (r, _l, key) => asString(r.name) ?? `Succès #${key}`,
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "description", label: "Description", format: formatText(160) },
            { key: "points", label: "Points", format: formatNumber },
            { key: "level", label: "Niveau", format: formatNumber },
            { key: "category_name", label: "Catégorie", format: formatText(80) },
        ],
    },
    achievement_objectives: {
        category: () => "achievements",
        title: (r, _l, key) => asString(r.name) ?? `Objectif de succès #${key}`,
        subtitle: (r, l) => {
            const a = asNumber(r.achievement_id);
            return a !== null ? l.achievements.get(a) ?? null : null;
        },
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    achievement_rewards: {
        category: () => "achievements",
        title: (r, l, key) => {
            const a = asNumber(r.achievement_id);
            const name = a !== null ? l.achievements.get(a) : null;
            return name ? `Récompense — ${name}` : `Récompense de succès #${key}`;
        },
        fields: [
            { key: "items", label: "Objets", format: formatItemList },
            {
                key: "kamas_ratio",
                label: "Kamas (ratio)",
                format: (v) => {
                    const n = asNumber(v);
                    return n && n !== 0 ? String(n) : null;
                },
            },
            {
                key: "experience_ratio",
                label: "Expérience (ratio)",
                format: (v) => {
                    const n = asNumber(v);
                    return n && n !== 0 ? String(n) : null;
                },
            },
            {
                key: "guild_points",
                label: "Points de guilde",
                format: (v) => {
                    const n = asNumber(v);
                    return n && n !== 0 ? String(n) : null;
                },
            },
        ],
    },
    achievement_categories: {
        category: () => "achievements",
        title: (r, _l, key) => asString(r.name) ?? `Catégorie de succès #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    world_maps: {
        category: () => "geography",
        title: (r, _l, key) => asString(r.name) ?? `Monde #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    super_areas: {
        category: () => "geography",
        title: (r, _l, key) => asString(r.name) ?? `Super-zone #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    areas: {
        category: () => "geography",
        title: (r, _l, key) => asString(r.name) ?? `Zone #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    subareas: {
        category: () => "geography",
        title: (r, _l, key) => asString(r.name) ?? `Sous-zone #${key}`,
        fields: [
            { key: "name", label: "Nom", format: formatText(100) },
            { key: "dungeon_id", label: "Donjon", format: (v, _r, l) => {
                const n = asNumber(v);
                return n && n > 0 ? l.dungeons.get(n) ?? `Donjon #${n}` : null;
            } },
        ],
    },
    effects: {
        category: () => "others",
        title: (r, _l, key) => {
            const desc = asString(r.description);
            return desc ? `Effet — ${shortText(desc, 80)}` : `Effet #${key}`;
        },
        fields: [
            { key: "description", label: "Description", format: formatText(140) },
            { key: "characteristic", label: "Caractéristique", format: formatNameFrom("characteristics") },
            { key: "is_in_percent", label: "En pourcentage", format: formatBool },
        ],
    },
    characteristics: {
        category: () => "others",
        title: (r, _l, key) => asString(r.name) ?? `Caractéristique #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    item_types: {
        category: () => "others",
        title: (r, _l, key) => asString(r.name) ?? `Type d'objet #${key}`,
        fields: [{ key: "name", label: "Nom", format: formatText(100) }],
    },
    item_super_types: {
        category: () => "others",
        title: (r, _l, key) => `Super-type #${key}`,
        fields: [
            { key: "possible_positions", label: "Emplacements", format: (v) => (Array.isArray(v) ? `${v.length} emplacement(s)` : null) },
        ],
    },
    recipes: {
        category: () => "others",
        title: (r, _l, key) => {
            const name = asString(r.result_name);
            return name ? `Recette — ${name}` : `Recette #${key}`;
        },
        fields: [
            { key: "result_name", label: "Résultat", format: formatText(100) },
            { key: "result_level", label: "Niveau", format: formatNumber },
            { key: "ingredients", label: "Ingrédients", format: formatIngredients },
        ],
    },
    breeds: {
        category: () => "others",
        title: (r, _l, key) => asString(r.short_name) ?? asString(r.name) ?? `Classe #${key}`,
        fields: [
            { key: "short_name", label: "Nom", format: formatText(60) },
            { key: "short_description", label: "Description courte", format: formatText(140) },
            { key: "description", label: "Description", format: formatText(160) },
        ],
    },
};

/** Construit une carte pour un changement (null si aucun champ affichable n'a changé). */
export function buildChangelogCard(input: CardInput): ChangelogCard | null {
    switch (input.dataset) {
        case "items":
            return buildItemCard(input);
        case "item_sets":
            return buildItemSetCard(input);
        case "spell_levels":
            return buildSpellLevelCard(input);
        case "dungeon_maps":
            return buildDungeonMapCard(input);
        default:
            break;
    }
    const policy = DATASET_POLICIES[input.dataset];
    if (!policy) return null;
    const before = input.before;
    const after = input.after;
    const record = (after ?? before) ?? {};
    let title = policy.title(record, input.lookups, input.key);
    const category = policy.category(record, input.lookups);
    const summaryLines: string[] = [];
    let beforeBlock: ChangelogCardBlock | null = null;
    let afterBlock: ChangelogCardBlock | null = null;

    if (input.changeType === "MODIFIED" && before && after) {
        let anyFieldDiff = false;
        for (const field of policy.fields) {
            const formatter = field.format ?? ((value: unknown) => {
                const text = asString(value);
                return text ? shortText(text, CHANGELOG_MAX_LINE_CHARS) : null;
            });
            const beforeValue = formatter(before[field.key], before, input.lookups);
            const afterValue = formatter(after[field.key], after, input.lookups);
            if (beforeValue === afterValue) continue;
            if (beforeValue === null && afterValue === null) continue;
            // Ne pas réagir à un simple changement d'ordre sans contenu (comparaison texte).
            if (JSON.stringify(before[field.key] ?? null) === JSON.stringify(after[field.key] ?? null)) continue;
            anyFieldDiff = true;
            if (field.block) {
                const oldLines = beforeValue ? beforeValue.split("\n") : [];
                const newLines = afterValue ? afterValue.split("\n") : [];
                beforeBlock = { heading: "Avant", lines: oldLines };
                afterBlock = { heading: "Après", lines: newLines };
            } else {
                summaryLines.push(summaryLine(field.label, beforeValue, afterValue, "MODIFIED"));
            }
        }
        if (!anyFieldDiff) return null;
    } else if (input.changeType === "NEW") {
        let count = 0;
        for (const field of policy.fields) {
            if (count >= 4) break;
            const formatter = field.format ?? ((value: unknown) => {
                const text = asString(value);
                return text ? shortText(text, CHANGELOG_MAX_LINE_CHARS) : null;
            });
            const value = formatter(after?.[field.key], after ?? {}, input.lookups);
            if (value === null || value === undefined) continue;
            if (field.block) {
                afterBlock = { heading: field.label, lines: value.split("\n") };
            } else {
                summaryLines.push(`**${field.label}** : ${escapeDiscordText(value)}`);
            }
            count += 1;
        }
    }

    if (title.length === 0) title = `${input.dataset} #${input.key}`;
    // Les entrées REMOVED n'ont pas de champs détaillés : titre + sous-titre suffisent.
    if (summaryLines.length === 0 && !beforeBlock && input.changeType === "MODIFIED") return null;

    return cardBase(input, {
        title,
        subtitle: policy.subtitle?.(record, input.lookups) ?? null,
        category,
        thumbnailPath: policy.thumbnailPath?.(record) ?? null,
        summaryLines,
        beforeBlock,
        afterBlock,
    });
}

/** Seuil au-delà duquel les entrées RETIRÉES d'un dataset sont regroupées en une carte. */
export const CHANGELOG_REMOVED_GROUP_THRESHOLD = 8;
export const CHANGELOG_REMOVED_GROUP_NAMES = 12;

/**
 * Regroupe des suppressions massives (ex. 755 succès retirés d'un bundle bêta) en **une**
 * carte lisible : titre chiffré + premiers noms + renvoi vers God, au lieu de dizaines de
 * cartes « Retiré » identiques.
 */
export function buildRemovedGroupCard(
    dataset: GameDataClientDatasetName,
    category: ChangelogCategoryId,
    cards: readonly ChangelogCard[],
): ChangelogCard {
    const count = cards.length;
    const label = GAME_DATA_CLIENT_DATASET_LABEL[dataset];
    const plural = count > 1 ? "s" : "";
    const names = cards
        .slice(0, CHANGELOG_REMOVED_GROUP_NAMES)
        .map((card) => `• ${escapeDiscordText(card.title)}`);
    const extra = count - names.length;
    return {
        key: `removed-group-${dataset}-${category}`,
        dataset,
        category,
        changeType: "REMOVED",
        // Formulation neutre (évite les accords masculin/féminin : « quêtes retirés »).
        title: shortText(`${count} retrait${plural} — ${label}`, 100),
        subtitle: null,
        thumbnailUrl: null,
        summaryLines: [
            ...names,
            ...(extra > 0 ? [`… +${extra} autre${extra > 1 ? "s" : ""} (voir God)`] : []),
        ],
        beforeBlock: null,
        afterBlock: null,
    };
}

// ---------------------------------------------------------------------------
// Rendu Discord Components V2
// ---------------------------------------------------------------------------

export interface DiscordComponentPayload {
    type: number;
    [key: string]: unknown;
}

export interface ChangelogCategoryOption {
    id: ChangelogCategoryId;
    count: number;
}

export interface ChangelogEditionPageContext {
    snapshotId: string;
    fromVersion: string;
    toVersion: string;
    dateIso: string;
    baseUrl: string;
    category: ChangelogCategoryId;
    categories: ChangelogCategoryOption[];
    pageIndex: number;
    pageCount: number;
    totalCount: number;
    overflowCount: number;
}

export interface ChangelogMessagePayload {
    flags: number;
    allowed_mentions: { parse: [] };
    components: DiscordComponentPayload[];
}

export function cardMarkdown(card: ChangelogCard): string {
    const lines: string[] = [];
    const badge = CHANGE_LABELS[card.changeType];
    lines.push(`**${escapeDiscordText(card.title)}** · ${badge}`);
    if (card.subtitle) lines.push(`-# ${escapeDiscordText(card.subtitle)}`);
    for (const line of card.summaryLines) lines.push(line);
    if (card.beforeBlock && card.beforeBlock.lines.length > 0) {
        lines.push(`**${escapeDiscordText(card.beforeBlock.heading)}**`);
        for (const line of card.beforeBlock.lines) lines.push(`• ${line}`);
    }
    if (card.afterBlock && card.afterBlock.lines.length > 0) {
        lines.push(`**${escapeDiscordText(card.afterBlock.heading)}**`);
        for (const line of card.afterBlock.lines) lines.push(`• ${line}`);
    }
    return lines.join("\n");
}

const CARD_TEXT_MAX = 2500;

function cardComponents(card: ChangelogCard): DiscordComponentPayload[] {
    const text = truncatePreservingLines(cardMarkdown(card), CARD_TEXT_MAX);
    if (card.thumbnailUrl) {
        return [
            {
                type: 9,
                components: [{ type: 10, content: text }],
                accessory: { type: 11, media: { url: card.thumbnailUrl } },
            },
        ];
    }
    return [{ type: 10, content: text }];
}

/** Pagine les cartes par catégorie en respectant les budgets texte + composants. */
export function paginateChangelogCards(cards: readonly ChangelogCard[]): ChangelogCard[][] {
    if (cards.length === 0) return [[]];
    const pages: ChangelogCard[][] = [];
    let current: ChangelogCard[] = [];
    let textSize = 0;
    let componentSize = 0;
    for (const card of cards) {
        const markdown = truncatePreservingLines(cardMarkdown(card), CARD_TEXT_MAX);
        const textCost = markdown.length + 2;
        const compCost = card.thumbnailUrl ? 4 : 2; // section+texte+thumbnail / texte + séparateur
        if (
            current.length > 0 &&
            (textSize + textCost > CHANGELOG_PAGE_TEXT_BUDGET || componentSize + compCost > CHANGELOG_PAGE_COMPONENT_BUDGET)
        ) {
            pages.push(current);
            current = [];
            textSize = 0;
            componentSize = 0;
        }
        current.push(card);
        textSize += textCost;
        componentSize += compCost;
    }
    if (current.length > 0) pages.push(current);
    return pages;
}

export function categorySelectLabel(category: ChangelogCategoryId, count: number): string {
    const label = `${CHANGELOG_CATEGORIES[category].label} (${count})`;
    return label.length <= 100 ? label : label.slice(0, 99) + "…";
}

export type ChangelogNavDirection = "prev" | "next";

/**
 * `custom_id` de bouton : `gd:<snapshotId>:p:<catégorie>:<page>:<prev|next>`.
 * La direction fait partie de l'identifiant pour rester **unique** même quand les deux
 * boutons sont désactivés sur une page unique (Discord refuse deux `custom_id` identiques).
 */
export function navCustomId(
    snapshotId: string,
    category: ChangelogCategoryId,
    pageIndex: number,
    direction: ChangelogNavDirection,
): string {
    return `${CHANGELOG_CUSTOM_ID_PREFIX}:${snapshotId}:p:${category}:${pageIndex}:${direction}`;
}

export function selectCustomId(snapshotId: string, category: ChangelogCategoryId, pageIndex: number): string {
    return `${CHANGELOG_CUSTOM_ID_PREFIX}:${snapshotId}:c:${category}:${pageIndex}`;
}

export function parseChangelogCustomId(
    raw: string,
): { snapshotId: string; kind: "nav" | "select"; category: ChangelogCategoryId; pageIndex: number } | null {
    const parts = raw.split(":");
    if (parts[0] !== CHANGELOG_CUSTOM_ID_PREFIX) return null;
    if (parts.length === 6) {
        const [, snapshotId, kindRaw, categoryRaw, pageRaw, directionRaw] = parts;
        if (kindRaw !== "p" || (directionRaw !== "prev" && directionRaw !== "next")) return null;
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(snapshotId)) return null;
        if (!isChangelogCategoryId(categoryRaw)) return null;
        if (!/^\d{1,4}$/.test(pageRaw)) return null;
        return { snapshotId, kind: "nav", category: categoryRaw, pageIndex: Number(pageRaw) };
    }
    if (parts.length !== 5) return null;
    const [, snapshotId, kindRaw, categoryRaw, pageRaw] = parts;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(snapshotId)) return null;
    if (kindRaw !== "c") return null;
    if (!isChangelogCategoryId(categoryRaw)) return null;
    if (!/^\d{1,4}$/.test(pageRaw)) return null;
    return { snapshotId, kind: "select", category: categoryRaw, pageIndex: Number(pageRaw) };
}

export function formatChangelogDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
    try {
        return new Intl.DateTimeFormat("fr-FR", {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "Europe/Paris",
        }).format(date);
    } catch {
        return date.toISOString().slice(0, 10);
    }
}

/** Construit le payload Components V2 d'une page (pré-rendu et stocké dans l'édition). */
export function buildChangelogMessagePayload(
    context: ChangelogEditionPageContext,
    cards: readonly ChangelogCard[],
): ChangelogMessagePayload {
    const definition = CHANGELOG_CATEGORIES[context.category];
    const noun = context.totalCount <= 1 ? definition.nounSingle : definition.nounPlural;
    const title = `## ${definition.emoji} ${context.totalCount} ${noun} entre la version ${escapeDiscordText(context.fromVersion)} et la version ${escapeDiscordText(context.toVersion)}`;
    const pageLine = `Page ${context.pageIndex + 1}/${Math.max(1, context.pageCount)}${
        context.overflowCount > 0 ? ` · +${context.overflowCount} autre(s) changement(s) non détaillé(s) — voir God` : ""
    }`;
    const headerText = shortText(`${title}\n${pageLine}`, 600);

    const components: DiscordComponentPayload[] = [{ type: 10, content: headerText }, { type: 14, divider: true, spacing: 1 }];
    if (cards.length === 0) {
        components.push({ type: 10, content: "Aucun changement détaillé dans cette catégorie." });
    } else {
        cards.forEach((card, index) => {
            components.push(...cardComponents(card));
            if (index < cards.length - 1) components.push({ type: 14, divider: false, spacing: 1 });
        });
    }
    components.push({ type: 14, divider: true, spacing: 1 });

    const prevDisabled = context.pageIndex <= 0;
    const nextDisabled = context.pageIndex >= Math.max(0, context.pageCount - 1);
    const buttonRow: DiscordComponentPayload[] = [
        {
            type: 2,
            style: 2,
            label: "◀ Précédent",
            custom_id: navCustomId(context.snapshotId, context.category, Math.max(0, context.pageIndex - 1), "prev"),
            disabled: prevDisabled,
        },
        {
            type: 2,
            style: 1,
            label: "Suivant ▶",
            custom_id: navCustomId(
                context.snapshotId,
                context.category,
                Math.min(Math.max(0, context.pageCount - 1), context.pageIndex + 1),
                "next",
            ),
            disabled: nextDisabled,
        },
    ];
    if (context.baseUrl) {
        buttonRow.push({ type: 2, style: 5, label: "Ouvrir SigilOS", url: context.baseUrl });
    }
    components.push({ type: 1, components: buttonRow });

    const options = context.categories.slice(0, CHANGELOG_MAX_SELECT_OPTIONS).map((category) => ({
        label: categorySelectLabel(category.id, category.count),
        value: category.id,
        default: category.id === context.category,
    }));
    if (options.length > 0) {
        components.push({
            type: 1,
            components: [
                {
                    type: 3,
                    custom_id: selectCustomId(context.snapshotId, context.category, context.pageIndex),
                    placeholder: "Choisir une catégorie…",
                    options,
                },
            ],
        });
    }

    components.push({
        type: 10,
        content: `-# SigilOS • ${formatChangelogDate(context.dateIso)} • DOFUS ${escapeDiscordText(context.toVersion)}`,
    });

    const payload: ChangelogMessagePayload = {
        flags: DISCORD_COMPONENTS_V2_FLAG,
        allowed_mentions: { parse: [] },
        components: [
            {
                type: 17,
                accent_color: CHANGELOG_ACCENT_COLOR,
                components,
            },
        ],
    };
    return payload;
}

/** Vérifie les limites Discord d'un payload (utilisé par les tests + avant envoi). */
export function validateChangelogPayload(payload: ChangelogMessagePayload): { ok: boolean; errors: string[] } {
    const errors: string[] = [];
    let componentCount = 0;
    let textChars = 0;
    const customIds = new Set<string>();
    const visit = (component: DiscordComponentPayload): void => {
        componentCount += 1;
        if (component.type === 10) textChars += String(component.content ?? "").length;
        if (typeof component.custom_id === "string") {
            if (customIds.has(component.custom_id)) errors.push(`custom_id dupliqué : ${component.custom_id}`);
            customIds.add(component.custom_id);
            if (component.custom_id.length > 100) errors.push("custom_id > 100 caractères");
        }
        if (component.type === 3) {
            const options = Array.isArray(component.options) ? component.options : [];
            if (options.length > CHANGELOG_MAX_SELECT_OPTIONS) errors.push("select > 25 options");
            for (const option of options) {
                const label = String((option as Record<string, unknown>)?.label ?? "");
                if (label.length > 100) errors.push("libellé d'option > 100 caractères");
            }
        }
        if (component.type === 2) {
            const label = String(component.label ?? "");
            if (label.length > 80) errors.push("libellé de bouton > 80 caractères");
        }
        const children = component.components;
        if (Array.isArray(children)) {
            for (const child of children) visit(child as DiscordComponentPayload);
        }
        const accessory = component.accessory;
        if (accessory && typeof accessory === "object") visit(accessory as DiscordComponentPayload);
    };
    for (const top of payload.components) visit(top);
    if (componentCount > CHANGELOG_MAX_COMPONENTS) errors.push(`${componentCount} composants > ${CHANGELOG_MAX_COMPONENTS}`);
    if (textChars > CHANGELOG_MAX_TEXT_CHARS) errors.push(`${textChars} caractères > ${CHANGELOG_MAX_TEXT_CHARS}`);
    return { ok: errors.length === 0, errors };
}
