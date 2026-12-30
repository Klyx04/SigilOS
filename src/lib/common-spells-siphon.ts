/**
 * 🧪 **Sorts communs — normalisation pure et lecture du fichier généré (repli) / du grimoire DB**.
 *
 * Source primaire à l'exécution : le snapshot client (`spell_types` « Communs » + « Variantes
 * Communs », `spells`, `spell_levels`) écrit par la **Passe F** dans `ClassSpellbook` #0
 * (voir `src/lib/common-spells-snapshot.ts`). Le fichier `src/data/common-spells.json` reste
 * un **repli statique hors snapshot**, régénéré depuis DofusDB par
 * `npx tsx scripts/siphon-common-spells.ts --apply` (`/spell-variants?breedId=19`).
 *
 * Mesure DofusDB du 30/12/2026 : `GET /spell-variants?breedId=19` → **12 paires = 24 sorts**
 * (type 21 « Communs » + type 463 « Variantes Communs »). On ne code plus de liste d'ids en dur.
 *
 * ⚠️ Module PUR (aucun IO / aucun fetch) : utilisé côté client, serveur et script.
 * Les `id` restent des identifiants **locaux stables** (≥ 99000, clé d'état React) dérivés de
 * l'id officiel (`commonSpellLocalId`) ; l'id officiel est conservé dans `dofusdbId`.
 */

import type { ClassSpellDamage, ClassSpellGrade } from "@/lib/class-spells-siphon";
import { gradeFromLevel, normalizeSpell, pickL10n } from "@/lib/dofus-spell-normalize";

/** Breed DofusDB « Communs » (mesuré le 30/12/2026 : 12 paires de variantes, pied de page inclus). */
export const COMMON_SPELL_DOFUSDB_BREED_ID = 19;
/** Types DofusDB des sorts communs : 21 = « Communs », 463 = « Variantes Communs ». */
export const COMMON_SPELL_DOFUSDB_TYPE_IDS = { base: 21, variant: 463 } as const;

/** Préfixe des ids locaux stables des sorts communs (hors plage des sorts de classe). */
export const COMMON_SPELL_LOCAL_ID_BASE = 99_000_000;

export function commonSpellLocalId(officialId: number): number {
    const id = Math.trunc(Number(officialId));
    if (!Number.isFinite(id) || id <= 0) {
        throw new Error(`[common-spells] id officiel invalide : ${String(officialId)}`);
    }
    return COMMON_SPELL_LOCAL_ID_BASE + id;
}

/** Entrée de sort commun : contrat `ClassSpellDamage` + id officiel DofusDB. */
export interface CommonSpellDamage extends ClassSpellDamage {
    dofusdbId: number;
}

export const COMMON_SPELL_ICON_URL_RE = /^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/;

/** Niveau maximal pris en compte pour choisir le grade par défaut (forme canonique). */
const DEFAULT_CHAR_LEVEL = 200;

function toNumberList(v: unknown): number[] {
    if (Array.isArray(v)) {
        return v.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
    }
    if (typeof v === "string" && v.trim()) {
        return v
            .split(/\s+/)
            .map((n) => Number(n))
            .filter((n) => Number.isFinite(n) && n > 0);
    }
    return [];
}

function officialImageUrl(raw: any): string | undefined {
    const direct = typeof raw?.img === "string" ? raw.img : typeof raw?.imageUrl === "string" ? raw.imageUrl : undefined;
    if (direct) return direct;
    const iconId = Number(raw?.iconId);
    if (Number.isFinite(iconId) && iconId > 0) return `https://api.dofusdb.fr/img/spells/sort_${iconId}.png`;
    return undefined;
}

export interface CommonSpellVariantPair {
    /** Id de la ligne `/spell-variants` (clé du groupe base + variante). */
    id: number;
    /** `[base (type 21), variante (type 463)]`. */
    spells: any[];
}

/**
 * Ne garde que les paires de sorts communs de `/spell-variants?breedId=19` : 2 sorts dont les
 * types sont 21 (base) et 463 (variante). Écarte les paires hors communs que DofusDB rattache
 * aussi au breed 19 (donjons / sorts déclenchés, mesuré le 30/12/2026). Tri déterministe par
 * nom du sort de base.
 */
export function selectCommonSpellVariantPairs(rawVariants: readonly any[]): CommonSpellVariantPair[] {
    const pairs: CommonSpellVariantPair[] = [];
    (rawVariants ?? []).forEach((variant, index) => {
        const spells: any[] = Array.isArray(variant?.spells) ? variant.spells : [];
        if (spells.length !== 2) return;
        const base = spells.find((s: any) => Number(s?.typeId) === COMMON_SPELL_DOFUSDB_TYPE_IDS.base);
        const variantSpell = spells.find((s: any) => Number(s?.typeId) === COMMON_SPELL_DOFUSDB_TYPE_IDS.variant);
        if (!base || !variantSpell) return;
        pairs.push({
            id: Number(variant?.id ?? index + 1),
            spells: [base, variantSpell],
        });
    });
    return pairs.sort((a, b) =>
        String(pickL10n(a.spells[0]?.name) ?? "").localeCompare(String(pickL10n(b.spells[0]?.name) ?? ""), "fr"),
    );
}

/**
 * Normalise les réponses brutes DofusDB (`/spell-variants?breedId=19` + `/spell-levels`) en
 * catalogue complet de sorts communs (base + variantes). **Strict** : aucune paire, aucun grade
 * ou aucune icône valide ⇒ erreur explicite (jamais de catalogue tronqué ni inventé).
 */
export function normalizeCommonSpellsFromDofusDbVariants(
    rawVariants: readonly any[],
    rawLevels: readonly any[],
): CommonSpellDamage[] {
    const pairs = selectCommonSpellVariantPairs(rawVariants);
    if (pairs.length === 0) {
        throw new Error(
            `[common-spells] aucune paire de sorts communs dans /spell-variants (breed ${COMMON_SPELL_DOFUSDB_BREED_ID})`,
        );
    }
    const levelById = new Map<number, any>();
    for (const level of rawLevels ?? []) {
        const id = Number(level?.id);
        if (Number.isFinite(id) && id > 0) levelById.set(id, level);
    }

    const out: CommonSpellDamage[] = [];
    const seen = new Set<number>();
    for (const pair of pairs) {
        pair.spells.forEach((raw, slot) => {
            const officialId = Number(raw?.id);
            if (!Number.isFinite(officialId) || officialId <= 0) {
                throw new Error(`[common-spells] sort commun sans id valide dans la paire ${pair.id}`);
            }
            if (seen.has(officialId)) return;
            seen.add(officialId);

            const label = pickL10n(raw?.name) || `Sort ${officialId}`;
            const levelIds = toNumberList(raw?.spellLevels);
            const levels = levelIds
                .map((levelId) => levelById.get(levelId))
                .filter((level): level is any => Boolean(level))
                .sort(
                    (a, b) =>
                        Number(a.grade ?? 0) - Number(b.grade ?? 0) ||
                        Number(a.minPlayerLevel ?? 1) - Number(b.minPlayerLevel ?? 1),
                );
            if (levels.length === 0) {
                throw new Error(`[common-spells] aucun grade résolu pour ${label} (id DofusDB ${officialId})`);
            }

            const accessible = levels.filter((l) => Number(l.minPlayerLevel ?? 1) <= DEFAULT_CHAR_LEVEL);
            const chosen = (accessible.length > 0 ? accessible[accessible.length - 1] : levels[0]) || levels[0];

            const normalized = normalizeSpell({ ...raw, _level: chosen });
            if (!normalized) {
                throw new Error(`[common-spells] normalisation impossible pour ${label} (id DofusDB ${officialId})`);
            }

            const imageUrl = officialImageUrl(raw);
            if (!imageUrl || !COMMON_SPELL_ICON_URL_RE.test(imageUrl)) {
                throw new Error(
                    `[common-spells] icône officielle invalide pour ${label} (id DofusDB ${officialId}) : ${String(imageUrl)}`,
                );
            }

            const description = normalized.description?.trim() ? normalized.description.trim() : undefined;
            const grades: ClassSpellGrade[] = levels.map((level) => gradeFromLevel(level));
            const other = pair.spells[slot === 0 ? 1 : 0];

            out.push({
                ...normalized,
                id: commonSpellLocalId(officialId),
                dofusdbId: officialId,
                imageUrl,
                description,
                isVariant: slot === 1,
                variantPairId: pair.id,
                variantSpellId: other?.id ? Number(other.id) : undefined,
                variantSpellName: other ? pickL10n(other.name) : undefined,
                grades,
            });
        });
    }

    if (out.length === 0) {
        throw new Error("[common-spells] catalogue vide après normalisation");
    }
    return out;
}

/** Fichier statique versionné `src/data/common-spells.json` (repli hors snapshot). */
export interface CommonSpellsFile {
    /** Source officielle mesurée (information de traçabilité). */
    source: string;
    /** Date de génération (YYYY-MM-DD). */
    generatedAt?: string;
    spells: CommonSpellDamage[];
}

function assertFiniteNumber(value: unknown, context: string): number {
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error(`[common-spells] nombre invalide (${context})`);
    return n;
}

function validateGrade(raw: any, context: string): void {
    if (!raw || typeof raw !== "object") throw new Error(`[common-spells] grade invalide (${context})`);
    assertFiniteNumber(raw.grade, `${context}.grade`);
    assertFiniteNumber(raw.apCost, `${context}.apCost`);
    assertFiniteNumber(raw.minRange, `${context}.minRange`);
    assertFiniteNumber(raw.maxRange, `${context}.maxRange`);
    assertFiniteNumber(raw.criticalChance, `${context}.criticalChance`);
    if (!Array.isArray(raw.damages)) throw new Error(`[common-spells] damages absents (${context})`);
}

function validateSpell(raw: any, index: number): void {
    const context = `spells[${index}]`;
    if (!raw || typeof raw !== "object") throw new Error(`[common-spells] entrée invalide (${context})`);
    const id = assertFiniteNumber(raw.id, `${context}.id`);
    if (id < 99000) throw new Error(`[common-spells] id local < 99000 (${context}.id=${id})`);
    if (typeof raw.name !== "string" || raw.name.trim() === "") {
        throw new Error(`[common-spells] nom absent (${context})`);
    }
    if (typeof raw.imageUrl !== "string" || !COMMON_SPELL_ICON_URL_RE.test(raw.imageUrl)) {
        throw new Error(`[common-spells] icône officielle invalide (${context})`);
    }
    if (raw.description !== undefined) {
        if (typeof raw.description !== "string" || !/\p{L}/u.test(raw.description)) {
            throw new Error(`[common-spells] description invalide (${context})`);
        }
    }
    assertFiniteNumber(raw.dofusdbId, `${context}.dofusdbId`);
    if (raw.isVariant !== undefined && typeof raw.isVariant !== "boolean") {
        throw new Error(`[common-spells] isVariant invalide (${context})`);
    }
    assertFiniteNumber(raw.apCost, `${context}.apCost`);
    assertFiniteNumber(raw.minRange, `${context}.minRange`);
    assertFiniteNumber(raw.maxRange, `${context}.maxRange`);
    assertFiniteNumber(raw.criticalChance, `${context}.criticalChance`);
    if (!Array.isArray(raw.damages)) throw new Error(`[common-spells] damages absents (${context})`);
    if (!Array.isArray(raw.grades) || raw.grades.length === 0) {
        throw new Error(`[common-spells] aucun grade (${context})`);
    }
    raw.grades.forEach((grade: any, gradeIndex: number) => validateGrade(grade, `${context}.grades[${gradeIndex}]`));
}

/**
 * Parse et valide un catalogue de sorts communs (fichier statique ou ligne DB `ClassSpellbook`
 * #0). Fail-closed : toute entrée corrompue ou incomplète lève une erreur explicite plutôt
 * que d'afficher un sort sans jets ou avec un id hors plage.
 */
export function parseCommonSpellsFile(raw: unknown): CommonSpellDamage[] {
    if (!raw || typeof raw !== "object" || !Array.isArray((raw as CommonSpellsFile).spells)) {
        throw new Error("[common-spells] fichier généré invalide : tableau `spells` attendu");
    }
    const spells = (raw as CommonSpellsFile).spells as unknown[];
    spells.forEach((spell, index) => validateSpell(spell, index));

    const ids = spells.map((spell) => Number((spell as CommonSpellDamage).id));
    if (new Set(ids).size !== ids.length) {
        throw new Error("[common-spells] identifiants locaux en double");
    }
    return spells as CommonSpellDamage[];
}
