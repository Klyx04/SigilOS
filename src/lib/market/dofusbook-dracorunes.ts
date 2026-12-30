/**
 * Module « Marché » — **Dracorunes 3.8 sur un build Dofusbook** (lot 4c).
 *
 * Fichier **PUR** (aucune I/O, aucun Prisma, aucun React) : détecte une
 * déclaration de Dracorune portée par un build Dofusbook puis applique la
 * transformation officielle (`applyDracoruneToStats`, source unique dans
 * `./dracorunes.ts`) aux statistiques **effectives** du build, avant le calcul
 * des variantes et des sorts.
 *
 * ── Format réel mesuré du payload Dofusbook ──────────────────────────────────
 * Le JSON public de Dofusbook (`GET /api/stuffs/dofus/public/{id}`) et les
 * fixtures du dépôt (`tests/unit/dofusbook-utils.test.ts`, `dofus-pods`,
 * `dofus-set-bonuses`, `dofusbook-sync-force`) exposent :
 *   · `stuff` : `name`, `character_level`, `character_class`, `stuffItem`
 *     (`slot → id interne d'objet`), `stuffCarac` (`base_*` / `scroll_*`),
 *     `stuffFm.fm` (FM globale), `stuffFmItem` (FM par slot) ;
 *   · `items[]` : `{ id, name, picture, official, level, type, effects[],
 *     constraints }` — `effects[]` porte `{ name, min, max, value }` avec des
 *     **codes de statistiques** (`fo`, `in`, `ch`, `ag`, `vi`, `pa`, `dff`…),
 *     jamais de Dracorune ;
 *   · `cloths[]` : panoplies `{ name, count_item, items[], effects[] }` ;
 *   · `stuffStats` : repli de `stuffCarac` (`base_*` / `scroll_*`).
 * Le preview normalisé (`processDofusbookRawData`) n'a lui non plus **aucun
 * champ Dracorune** : `smithmagic` est le delta exo/over recalculé entre
 * `stuffFmItem` et les effets de base des objets, pas une déclaration 3.8.
 *
 * ── Limite et repli fail-open, sans invention ────────────────────────────────
 * Aucune Dracorune n'est **devinée** à partir d'un motif de statistiques ou
 * d'un simple nom de Dofus (« Dofus Émeraude » n'est pas une Dracorune). La
 * détection n'accepte qu'une déclaration explicite :
 *   · champ structuré (`dracoruneType`, `dracorune`, `dracoruneLabel`,
 *     `dracoruneTo` / `dracoruneTarget`) sur le build, `stuff`, un objet ou
 *     `smithmagic` ;
 *   · libellé contenant explicitement « Dracorune <rune> » (accents, casse et
 *     séparateurs normalisés) dans un nom d'objet/panoplie, un effet ou une
 *     clé/valeur de `smithmagic` ;
 *   · pour la Dracorune Ivoire, cible obligatoire dans `dracoruneTo` ou le
 *     libellé (`Résistance Feu`, `(Feu)`…).
 * En l'absence de déclaration exploitable, ou en cas de déclarations
 * contradictoires / cible invalide, la détection renvoie `null`, les
 * statistiques restent **inchangées** et `data` est renvoyé par référence.
 *
 * ── Limites de la transformation (documentées) ──────────────────────────────
 *   · le preview agrège les apports « équipement + panoplie + forgemagie »
 *     (`characteristics[].items`) : la Dracorune est appliquée à cette part
 *     d'équipement, jamais au capital ni au parchotage ; un bonus de panoplie
 *     n'est pas isolable dans le payload et suit donc la même transformation ;
 *   · les résistances exposées par le preview sont les **% élémentaires**
 *     (`rnp`/`rtp`/`rfp`/`rep`/`rap`) : les résistances fixes ne sont pas
 *     portées par le modèle, la Dracorune Ivoire ne convertit donc que les % ;
 *   · un build sans `characteristics` (ancien cache) retombe sur les totaux
 *     `elements` (capital inclus) — documenté, jamais inventé.
 */

import {
    DRACORUNE_DEFINITIONS,
    DRACORUNE_RESISTANCE_ELEMENTS,
    DRACORUNE_TYPES,
    applyDracoruneToStats,
    resistanceElementOfLabel,
    type DracoruneResistanceElement,
    type DracoruneTransformableStat,
    type DracoruneType,
} from "@/lib/market/dracorunes";
import type { DofusbookPreviewData } from "@/lib/dofusbook-utils";

/** Déclaration de Dracorune détectée sur un build Dofusbook. */
export interface DofusbookDracoruneDeclaration {
    type: DracoruneType;
    /** Cible de résistance (Dracorune Ivoire uniquement), `null` sinon/absente. */
    target: DracoruneResistanceElement | null;
}

/** Résultat pur de l'application d'une Dracorune à un build Dofusbook. */
export interface DofusbookDracoruneResult {
    declaration: DofusbookDracoruneDeclaration | null;
    /** Build transformé (clone) si `changed`, sinon **le même objet** en entrée. */
    data: DofusbookPreviewData | null;
    changed: boolean;
}

/** Normalise un texte (accents, casse, camelCase, séparateurs) en clé de comparaison. */
function normalizeText(value: unknown): string {
    return String(value ?? "")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Slug normalisé de chaque Dracorune (dérivé du référentiel, jamais recopié). */
const RUNE_BY_SLUG: Record<string, DracoruneType> = Object.fromEntries(
    DRACORUNE_TYPES.map((type) => [normalizeText(DRACORUNE_DEFINITIONS[type].shortLabel), type]),
);

const RESISTANCE_TOKEN_BY_SLUG: Record<string, DracoruneResistanceElement> = Object.fromEntries(
    DRACORUNE_RESISTANCE_ELEMENTS.map((element) => [normalizeText(element), element]),
);

/** Mention explicite « dracorune <rune> » (jamais un simple nom de Dofus). */
function parseDracoruneMention(value: unknown): DracoruneType | null {
    if (typeof value !== "string") return null;
    const tokens = normalizeText(value).split(" ").filter(Boolean);
    if (tokens.length === 0) return null;

    for (let i = 0; i < tokens.length; i += 1) {
        const token = tokens[i];
        // Formes collées : `dracorune_emeraude` est déjà séparée, `dracorunepourpre` ne l'est pas.
        if (token.startsWith("dracorune") && token.length > "dracorune".length) {
            const glued = RUNE_BY_SLUG[token.replace(/^dracorunes?/, "")];
            if (glued) return glued;
        }
        if (token === "dracorune" || token === "dracorunes") {
            for (let j = i + 1; j < Math.min(tokens.length, i + 4); j += 1) {
                const rune = RUNE_BY_SLUG[tokens[j]];
                if (rune) return rune;
            }
            return null;
        }
    }
    return null;
}

/**
 * Lit un libellé / identifiant de Dracorune explicite :
 *   · « Dracorune Émeraude », `dracorune_turquoise`, « Dracorune d'Ébène » ;
 *   · identifiant nu d'un champ dédié : `EMERAUDE`, `Ébène`.
 */
export function parseDracoruneTypeLabel(value: unknown): DracoruneType | null {
    if (typeof value !== "string") return null;
    const mention = parseDracoruneMention(value);
    if (mention) return mention;
    const tokens = normalizeText(value).split(" ").filter(Boolean);
    if (tokens.length === 1) return RUNE_BY_SLUG[tokens[0]] ?? null;
    return null;
}

/** Cible de résistance d'une Dracorune Ivoire (`Résistance Feu`, `Feu`, `Feu (%)`). */
export function normalizeDracoruneTarget(value: unknown): DracoruneResistanceElement | null {
    if (typeof value !== "string") return null;
    const tokens = normalizeText(value).split(" ").filter(Boolean);
    if (tokens[0] === "resistance" || tokens[0] === "res") tokens.shift();
    for (const token of tokens) {
        const element = RESISTANCE_TOKEN_BY_SLUG[token];
        if (element) return element;
    }
    return null;
}

/** Cible lue dans un libellé de Dracorune Ivoire (`Résistance Eau (%)`, `(Feu)`, `vers Terre`). */
function parseTargetFromText(value: unknown): DracoruneResistanceElement | null {
    if (typeof value !== "string") return null;
    const tokens = normalizeText(value).split(" ").filter(Boolean);
    for (let i = 0; i < tokens.length - 1; i += 1) {
        if (tokens[i] === "resistance") {
            const element = RESISTANCE_TOKEN_BY_SLUG[tokens[i + 1]];
            if (element) return element;
        }
    }
    const ivoireIndex = tokens.indexOf("ivoire");
    if (ivoireIndex === -1) return null;
    for (let i = ivoireIndex + 1; i < Math.min(tokens.length, ivoireIndex + 5); i += 1) {
        const element = RESISTANCE_TOKEN_BY_SLUG[tokens[i]];
        if (element) return element;
    }
    return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

interface Candidate {
    type: DracoruneType;
    target: DracoruneResistanceElement | null;
}

/**
 * Champs structurés explicites (`dracoruneType`, `dracorune`, `dracoruneLabel`,
 * `dracoruneTo` / `dracoruneTarget`, formes snake_case tolérées).
 */
function candidatesFromFields(record: Record<string, unknown>): Candidate[] {
    const found: Candidate[] = [];
    const nested = isRecord(record.dracorune) ? record.dracorune : null;
    const rawDracorune = typeof record.dracorune === "string" ? record.dracorune : null;
    const labelCandidates = [
        record.dracoruneLabel,
        record.dracorune_label,
        nested?.label,
        rawDracorune,
    ];
    const typeCandidates = [
        record.dracoruneType,
        record.dracorune_type,
        nested?.type,
        nested?.dracoruneType,
        ...labelCandidates,
    ];
    const targetCandidates = [
        record.dracoruneTo,
        record.dracorune_to,
        record.dracoruneTarget,
        record.dracorune_target,
        nested?.target,
        nested?.to,
        ...labelCandidates,
    ];

    const types = new Set<DracoruneType>();
    for (const candidate of typeCandidates) {
        const type = parseDracoruneTypeLabel(candidate);
        if (type) types.add(type);
    }
    if (types.size === 0) return found;
    for (const type of types) {
        let target: DracoruneResistanceElement | null = null;
        if (type === "IVOIRE") {
            for (const candidate of targetCandidates) {
                target = normalizeDracoruneTarget(candidate) ?? parseTargetFromText(candidate);
                if (target) break;
            }
        }
        found.push({ type, target });
    }
    return found;
}

function candidateFromText(value: unknown): Candidate | null {
    if (typeof value !== "string") return null;
    const type = parseDracoruneMention(value);
    if (!type) return null;
    return { type, target: type === "IVOIRE" ? parseTargetFromText(value) : null };
}

/** Collecte bornée (profondeur et volume limités) des déclarations explicites. */
function collectCandidates(build: unknown): Candidate[] {
    const candidates: Candidate[] = [];
    const seen = new Set<unknown>();

    const addRecordFields = (record: Record<string, unknown>) => {
        candidates.push(...candidatesFromFields(record));
    };
    const addText = (value: unknown) => {
        const candidate = candidateFromText(value);
        if (candidate) candidates.push(candidate);
    };
    const scanObjectTexts = (record: Record<string, unknown>, depth: number) => {
        if (depth > 2) return;
        for (const [key, value] of Object.entries(record)) {
            addText(key);
            if (typeof value === "string") addText(value);
            else if (isRecord(value) && !seen.has(value)) {
                seen.add(value);
                addRecordFields(value);
                scanObjectTexts(value, depth + 1);
            }
        }
    };

    const visitItem = (entry: unknown, depth: number) => {
        if (!isRecord(entry) || seen.has(entry)) return;
        seen.add(entry);
        addRecordFields(entry);
        addText(entry.name);
        addText(entry.label);
        addText(entry.code);
        if (Array.isArray(entry.effects)) visitContainer(entry.effects, depth + 1);
        if (Array.isArray(entry.stats)) visitContainer(entry.stats, depth + 1);
    };

    const visitContainer = (value: unknown, depth: number) => {
        if (depth > 3 || value == null) return;
        if (Array.isArray(value)) {
            for (const entry of value.slice(0, 64)) visitItem(entry, depth);
            return;
        }
        if (!isRecord(value) || seen.has(value)) return;
        seen.add(value);
        addRecordFields(value);

        if (value.stuff !== undefined) visitContainer(value.stuff, depth + 1);
        if (value.items !== undefined) {
            if (Array.isArray(value.items)) {
                visitContainer(value.items, depth + 1);
            } else if (isRecord(value.items)) {
                for (const item of Object.values(value.items)) visitItem(item, depth + 1);
            }
        }
        if (value.cloths !== undefined) visitContainer(value.cloths, depth + 1);
        if (value.effects !== undefined) visitContainer(value.effects, depth + 1);
        if (value.stats !== undefined && !Array.isArray(value.stats)) visitContainer(value.stats, depth + 1);
        if (isRecord(value.smithmagic)) {
            const fm = value.smithmagic;
            if (!seen.has(fm)) {
                seen.add(fm);
                addRecordFields(fm);
                scanObjectTexts(fm, 0);
            }
        }
    };

    // Le build Dofusbook porte son nom et ses sous-objets : seuls les champs
    // explicites et les contenants connus sont lus, jamais le titre du build.
    visitContainer(build, 0);
    return candidates;
}

/**
 * Détecte une Dracorune déclarée dans un build Dofusbook (preview ou payload
 * brut). Retourne `null` si rien d'exploitable n'est présent, si le libellé est
 * inconnu ou si plusieurs Dracorunes se contredisent (fail-open, sans invention).
 */
export function detectDofusbookDracorune(build: unknown): DofusbookDracoruneDeclaration | null {
    if (!build || typeof build !== "object") return null;
    const candidates = collectCandidates(build);
    if (candidates.length === 0) return null;

    const types = new Set(candidates.map((candidate) => candidate.type));
    if (types.size !== 1) return null;
    const type = [...types][0];
    if (type !== "IVOIRE") return { type, target: null };

    const targets = new Set(
        candidates
            .map((candidate) => candidate.target)
            .filter((target): target is DracoruneResistanceElement => target !== null),
    );
    if (targets.size > 1) return null;
    return { type, target: targets.size === 1 ? [...targets][0] : null };
}

// ---------------------------------------------------------------------------
// TRANSFORMATION PURE DES STATS DU BUILD
// ---------------------------------------------------------------------------

const ELEMENT_LABEL_FIELDS = [
    ["fo", "Force"],
    ["in", "Intelligence"],
    ["ch", "Chance"],
    ["ag", "Agilité"],
    ["sa", "Sagesse"],
    ["pu", "Puissance"],
] as const;

const DAMAGE_LABEL_FIELDS = [
    ["neutre", "Dommages Neutre"],
    ["terre", "Dommages Terre"],
    ["feu", "Dommages Feu"],
    ["eau", "Dommages Eau"],
    ["air", "Dommages Air"],
    ["general", "Dommages"],
] as const;

const RESIST_LABEL_FIELDS = [
    ["neutre", "Résistance Neutre (%)"],
    ["terre", "Résistance Terre (%)"],
    ["feu", "Résistance Feu (%)"],
    ["eau", "Résistance Eau (%)"],
    ["air", "Résistance Air (%)"],
] as const;

function linesForLabelFields<Key extends string>(
    fields: readonly (readonly [Key, string])[],
    read: (key: Key) => number,
): DracoruneTransformableStat[] {
    return fields.map(([key, label]) => ({ label, value: read(key) }));
}

function valuesByNormalizedLabel(lines: readonly DracoruneTransformableStat[]): Map<string, number> {
    const map = new Map<string, number>();
    for (const line of lines) {
        const key = normalizeText(line.label);
        map.set(key, (map.get(key) ?? 0) + line.value);
    }
    return map;
}

function clonePreview(data: DofusbookPreviewData): DofusbookPreviewData {
    const characteristics = data.characteristics
        ? (Object.fromEntries(
              Object.entries(data.characteristics).map(([key, value]) => [key, value ? { ...value } : value]),
          ) as DofusbookPreviewData["characteristics"])
        : data.characteristics;
    return {
        ...data,
        stats: data.stats ? { ...data.stats } : data.stats,
        elements: data.elements ? { ...data.elements } : data.elements,
        resists: data.resists ? { ...data.resists } : data.resists,
        damages: data.damages ? { ...data.damages } : data.damages,
        characteristics,
    };
}

function statsFingerprint(data: DofusbookPreviewData): string {
    return JSON.stringify({
        stats: data.stats,
        elements: data.elements,
        resists: data.resists,
        damages: data.damages,
        characteristics: data.characteristics,
    });
}

/**
 * Applique la Dracorune détectée aux statistiques effectives d'un build
 * Dofusbook (fonction pure : ne mute jamais `data`).
 *
 * - la part **équipement** des caractéristiques (`characteristics[].items`)
 *   est transformée, puis base + parchotage sont réajoutés ;
 * - les dommages élémentaires et les résistances % suivent la même règle ;
 * - les statistiques dérivées recalculables sans invention (Initiative,
 *   Prospection `floor(Chance/10)`, Tacle/Fuite `floor(Agilité/10)`) sont
 *   ajustées du delta des éléments ;
 * - sans déclaration (ou cible Ivoire absente/invalide), `data` est retourné
 *   tel quel avec `changed: false`.
 */
export function applyDofusbookDracorune(
    data: DofusbookPreviewData | null | undefined,
): DofusbookDracoruneResult {
    if (!data) return { declaration: null, data: null, changed: false };

    const declaration = detectDofusbookDracorune(data);
    if (!declaration) return { declaration: null, data, changed: false };
    if (declaration.type === "IVOIRE" && !declaration.target) {
        return { declaration, data, changed: false };
    }

    const before = statsFingerprint(data);
    const next = clonePreview(data);
    const target = declaration.target;
    const oldElements = data.elements ? { ...data.elements } : null;

    // 1. Caractéristiques élémentaires / Puissance / Sagesse.
    if (next.elements) {
        const lines = linesForLabelFields(ELEMENT_LABEL_FIELDS, (key) => {
            const characteristic = next.characteristics?.[key];
            if (characteristic && Number.isFinite(Number(characteristic.items))) {
                return Number(characteristic.items);
            }
            return Number(next.elements?.[key]) || 0;
        });
        const transformed = valuesByNormalizedLabel(
            applyDracoruneToStats(lines, declaration.type, target),
        );
        for (const [key, label] of ELEMENT_LABEL_FIELDS) {
            const itemsValue = transformed.get(normalizeText(label)) ?? 0;
            const characteristic = next.characteristics?.[key];
            if (characteristic) {
                const base = Number(characteristic.base) || 0;
                const scroll = Number(characteristic.scroll) || 0;
                next.characteristics![key] = {
                    ...characteristic,
                    items: itemsValue,
                    total: itemsValue + base + scroll,
                };
                next.elements[key] = itemsValue + base + scroll;
            } else {
                next.elements[key] = itemsValue;
            }
        }
    }

    // 2. Dommages fixes élémentaires + Dommages généraux (Ébène / Élémentaires).
    if (next.damages) {
        const lines = linesForLabelFields(DAMAGE_LABEL_FIELDS, (key) => {
            return Number((next.damages as Record<string, number>)[key]) || 0;
        });
        const transformed = valuesByNormalizedLabel(
            applyDracoruneToStats(lines, declaration.type, target),
        );
        const damages = next.damages as Record<string, number>;
        for (const [key, label] of DAMAGE_LABEL_FIELDS) {
            damages[key] = transformed.get(normalizeText(label)) ?? 0;
        }
    }

    // 3. Résistances élémentaires % (Ivoire ; les autres runes les conservent).
    if (next.resists) {
        const lines = linesForLabelFields(RESIST_LABEL_FIELDS, (key) => {
            return Number((next.resists as Record<string, number>)[key]) || 0;
        });
        const transformedLines = applyDracoruneToStats(lines, declaration.type, target);
        const byElement = new Map<string, number>();
        for (const line of transformedLines) {
            const element = resistanceElementOfLabel(line.label);
            if (element) byElement.set(normalizeText(element), line.value);
        }
        const resists = next.resists as Record<string, number>;
        for (const [key, label] of RESIST_LABEL_FIELDS) {
            const element = resistanceElementOfLabel(label);
            resists[key] = element ? (byElement.get(normalizeText(element)) ?? 0) : 0;
        }
    }

    // 4. Statistiques dérivées des éléments (recalcul exact par delta).
    if (next.stats && oldElements && next.elements) {
        const sumFour = (elements: NonNullable<DofusbookPreviewData["elements"]>) =>
            (Number(elements.fo) || 0) +
            (Number(elements.in) || 0) +
            (Number(elements.ch) || 0) +
            (Number(elements.ag) || 0);
        const iniDelta = sumFour(next.elements) - sumFour(oldElements);
        if (iniDelta !== 0 && typeof next.stats.ini === "number") {
            next.stats.ini += iniDelta;
        }

        const ppDelta =
            Math.floor((Number(next.elements.ch) || 0) / 10) -
            Math.floor((Number(oldElements.ch) || 0) / 10);
        if (ppDelta !== 0 && typeof next.stats.pp === "number") {
            next.stats.pp += ppDelta;
        }

        const agDelta =
            Math.floor((Number(next.elements.ag) || 0) / 10) -
            Math.floor((Number(oldElements.ag) || 0) / 10);
        if (agDelta !== 0) {
            if (typeof next.stats.tacle === "number") next.stats.tacle += agDelta;
            if (typeof next.stats.fuite === "number") next.stats.fuite += agDelta;
        }
    }

    const changed = statsFingerprint(next) !== before;
    if (!changed) return { declaration, data, changed: false };
    return { declaration, data: next, changed: true };
}
