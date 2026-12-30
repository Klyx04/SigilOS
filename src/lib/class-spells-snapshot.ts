/**
 * 🧙 **Grimoires de classe depuis le snapshot client** — adaptateur PUR (aucun IO, aucun fetch).
 *
 * Le snapshot client porte `spell_variants` (`{ id, breed_id, spell_ids: [base, variante] }`),
 * `spells` et `spell_levels`. Cet adaptateur reconstruit les grimoires 1-20 (ordre Dofusbook)
 * à partir des paires de variantes de chaque classe (breed → `DOFUS_CLASSES`), en réutilisant
 * la normalisation des niveaux client (`normalizeClientSpellLevel`) et les règles de dégâts
 * des sorts (`normalizeSpell` / `gradeFromLevel`).
 *
 * Le breed 19 (Communs) est exclu : les sorts communs sont construits par
 * `common-spells-snapshot.ts` (types canoniques 21/463, événementiel 497 exclu) et écrits dans
 * `ClassSpellbook` #0.
 */

import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import type { ClassSpellDamage, ClassSpellGrade } from "@/lib/class-spells-siphon";
import { normalizeClientSpellLevel } from "@/lib/common-spells-snapshot";
import { gradeFromLevel, normalizeSpell } from "@/lib/dofus-spell-normalize";

const DEFAULT_CHAR_LEVEL = 200;
const COMMON_BREED_ID = 19;

export interface SnapshotClassSpellbook {
    /** Id Dofusbook (1-20) : clé `ClassSpellbook.classId`. */
    classId: number;
    className: string;
    breedId: number;
    spells: ClassSpellDamage[];
}

export interface SnapshotClassSpellbooksInput {
    variants: readonly Record<string, unknown>[];
    spells: readonly Record<string, unknown>[];
    spellLevels: readonly Record<string, unknown>[];
}

function toRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function toInt(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Math.trunc(Number(value));
    return null;
}

function toNumberList(value: unknown): number[] {
    if (Array.isArray(value)) {
        return value
            .map((item) => toInt(item))
            .filter((n): n is number => n !== null && n > 0);
    }
    if (typeof value === "string" && value.trim()) {
        return value
            .split(/\s+/)
            .map((part) => toInt(part))
            .filter((n): n is number => n !== null && n > 0);
    }
    return [];
}

function toText(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

interface ClassVariantPair {
    breedId: number;
    classId: number;
    className: string;
    variantPairId: number;
    spellIds: [number, number];
}

/** Paires de variantes rattachées à une classe jouable (hors breed 19 Communs / donjons). */
function selectClassVariantPairs(variants: readonly Record<string, unknown>[]): ClassVariantPair[] {
    const classByBreed = new Map<number, (typeof DOFUS_CLASSES)[number]>(
        DOFUS_CLASSES.map((cls) => [cls.breed, cls] as const),
    );
    const pairs: ClassVariantPair[] = [];
    const seen = new Set<number>();
    for (const raw of variants ?? []) {
        const variant = toRecord(raw);
        const breedId = toInt(variant.breed_id ?? variant.breedId);
        if (breedId === null || breedId === COMMON_BREED_ID) continue;
        const cls = classByBreed.get(breedId);
        if (!cls) continue;
        const spellIds = toNumberList(variant.spell_ids ?? variant.spellIds);
        if (spellIds.length !== 2) continue;
        const variantPairId = toInt(variant.id) ?? pairs.length + 1;
        if (seen.has(variantPairId)) continue;
        seen.add(variantPairId);
        pairs.push({
            breedId,
            classId: cls.dofusbookId,
            className: cls.name,
            variantPairId,
            spellIds: [spellIds[0], spellIds[1]],
        });
    }
    return pairs;
}

/**
 * Ids des sorts de classe référencés par `spell_variants` (pour que la Passe F ne charge que
 * ces sorts et leurs niveaux, pas les 17 000 sorts / 35 000 niveaux du snapshot).
 */
export function collectClassSpellIdsFromVariants(variants: readonly Record<string, unknown>[]): number[] {
    const ids = new Set<number>();
    for (const pair of selectClassVariantPairs(variants)) {
        ids.add(pair.spellIds[0]);
        ids.add(pair.spellIds[1]);
    }
    return [...ids].sort((a, b) => a - b);
}

export function buildClassSpellbooksFromSnapshot(
    input: SnapshotClassSpellbooksInput,
): SnapshotClassSpellbook[] {
    const pairs = selectClassVariantPairs(input.variants);
    if (pairs.length === 0) {
        throw new Error("[class-spells] aucune paire de variantes de classe dans spell_variants du snapshot");
    }
    const spellsById = new Map<number, Record<string, unknown>>();
    for (const raw of input.spells ?? []) {
        const record = toRecord(raw);
        const id = toInt(record.id);
        if (id !== null && id > 0) spellsById.set(id, record);
    }
    const levelsById = new Map<number, Record<string, unknown>>();
    for (const raw of input.spellLevels ?? []) {
        const record = toRecord(raw);
        const id = toInt(record.id);
        if (id !== null && id > 0) levelsById.set(id, record);
    }

    const booksById = new Map<number, SnapshotClassSpellbook>();
    for (const pair of pairs) {
        const names = pair.spellIds.map((spellId) => toText(spellsById.get(spellId)?.name) ?? `Sort ${spellId}`);
        pair.spellIds.forEach((officialId, slot) => {
            const rawSpell = spellsById.get(officialId);
            if (!rawSpell) {
                throw new Error(
                    `[class-spells] sort ${officialId} (${names[slot]}, classe ${pair.className}) absent de spells du snapshot`,
                );
            }
            const levelIds = toNumberList(rawSpell.spell_levels ?? rawSpell.spellLevels);
            const rawLevels = levelIds
                .map((levelId) => levelsById.get(levelId))
                .filter((level): level is Record<string, unknown> => Boolean(level));
            if (rawLevels.length === 0) {
                throw new Error(
                    `[class-spells] aucun grade résolu pour ${names[slot]} (id ${officialId}, classe ${pair.className})`,
                );
            }
            const normalizedLevels = rawLevels
                .map((level) => normalizeClientSpellLevel(level))
                .sort(
                    (a, b) =>
                        Number(a.grade ?? 0) - Number(b.grade ?? 0) ||
                        Number(a.minPlayerLevel ?? 1) - Number(b.minPlayerLevel ?? 1),
                );
            const accessible = normalizedLevels.filter(
                (level) => Number(level.minPlayerLevel ?? 1) <= DEFAULT_CHAR_LEVEL,
            );
            const chosen = (accessible.length > 0 ? accessible[accessible.length - 1] : normalizedLevels[0]) as Record<
                string,
                unknown
            >;
            const iconId = toInt(rawSpell.icon_id ?? rawSpell.iconId);
            const imageUrl = iconId !== null && iconId > 0
                ? `https://api.dofusdb.fr/img/spells/sort_${iconId}.png`
                : undefined;
            const normalized = normalizeSpell({
                id: officialId,
                name: rawSpell.name,
                description: rawSpell.description,
                imageUrl,
                _level: chosen,
            });
            if (!normalized) {
                throw new Error(
                    `[class-spells] normalisation impossible pour ${names[slot]} (id ${officialId}, classe ${pair.className})`,
                );
            }
            const grades: ClassSpellGrade[] = normalizedLevels.map((level) => gradeFromLevel(level));
            const otherId = pair.spellIds[slot === 0 ? 1 : 0];
            const spell: ClassSpellDamage = {
                ...normalized,
                id: officialId,
                imageUrl,
                ...(iconId !== null && iconId > 0 ? { iconId } : {}),
                isVariant: slot === 1,
                variantPairId: pair.variantPairId,
                variantSpellId: otherId,
                variantSpellName: names[slot === 0 ? 1 : 0],
                grades,
            };
            let book = booksById.get(pair.classId);
            if (!book) {
                book = {
                    classId: pair.classId,
                    className: pair.className,
                    breedId: pair.breedId,
                    spells: [],
                };
                booksById.set(pair.classId, book);
            }
            book.spells.push(spell);
        });
    }

    const books = [...booksById.values()].sort((a, b) => a.classId - b.classId);
    for (const book of books) {
        book.spells.sort(
            (a, b) =>
                (a.variantPairId || 0) - (b.variantPairId || 0) ||
                Number(Boolean(a.isVariant)) - Number(Boolean(b.isVariant)) ||
                a.id - b.id,
        );
    }
    return books;
}
