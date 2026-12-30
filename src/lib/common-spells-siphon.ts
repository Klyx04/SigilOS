/**
 * 🧪 **Sorts communs — normalisation pure et lecture du fichier généré**.
 *
 * Les sorts communs (débloqués par toutes les classes) sont les 9 sorts officiels listés
 * ci-dessous. Leurs données complètes (tous les grades, jets normaux + critiques, PA,
 * portée, crit, lancers, zone, description, icône) sont **siphonnées** depuis DofusDB par
 * `scripts/siphon-common-spells.ts` puis versionnées dans `src/data/common-spells.json`.
 *
 * ⚠️ Module PUR (aucun IO / aucun fetch) : `src/lib/common-spells.ts` le consomme côté
 * client comme côté serveur, sans jamais joindre DofusDB à l'exécution.
 *
 * Les `id` restent des identifiants **locaux stables** (≥ 99000, clé d'état React) ; l'id
 * officiel DofusDB est conservé dans `dofusdbId` pour la traçabilité.
 */

import type { ClassSpellDamage } from "@/lib/class-spells-siphon";
import { gradeFromLevel, normalizeSpell } from "@/lib/dofus-spell-normalize";

export interface CommonSpellSource {
    /** Identifiant local stable (clé React, hors plage des sorts de classe). */
    localId: number;
    /** Identifiant officiel DofusDB (`/spells?id=…`). */
    officialId: number;
    /** Libellé attendu (message d'erreur lisible ; le nom officiel fait foi). */
    label: string;
}

/**
 * Registre officiel des sorts communs.
 * Mesures DofusDB (prod) : les 9 entrées ci-dessous ; « Foudroiement » est absent du
 * catalogue (`GET /spells?name.fr=Foudroiement` → 0 résultat) et n'est donc pas listé.
 */
export const COMMON_SPELL_SOURCES: readonly CommonSpellSource[] = [
    { localId: 99001, officialId: 350, label: "Flamiche" },
    { localId: 99003, officialId: 368, label: "Libération" },
    { localId: 99004, officialId: 6708, label: "Cawotte" },
    { localId: 99005, officialId: 373, label: "Invocation de Chaferfu" },
    { localId: 99006, officialId: 214, label: "Invocation d'Arakne" },
    { localId: 99007, officialId: 293, label: "Marteau de Moon" },
    { localId: 99008, officialId: 364, label: "Boomerang Perfide" },
    { localId: 99009, officialId: 3506, label: "Maîtrise d'Arme" },
    { localId: 99010, officialId: 9348, label: "Nécronyx" },
];

/** Entrée de sort commun : contrat `ClassSpellDamage` + id officiel DofusDB. */
export interface CommonSpellDamage extends ClassSpellDamage {
    dofusdbId: number;
}

export const COMMON_SPELL_ICON_URL_RE = /^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/;

/** Niveau maximal pris en compte pour choisir le grade par défaut (forme canonique). */
const DEFAULT_CHAR_LEVEL = 200;

function toNumberList(v: unknown): number[] {
    if (!Array.isArray(v)) return [];
    return v.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0);
}

function officialImageUrl(raw: any): string | undefined {
    const direct = typeof raw?.img === "string" ? raw.img : typeof raw?.imageUrl === "string" ? raw.imageUrl : undefined;
    if (direct) return direct;
    const iconId = Number(raw?.iconId);
    if (Number.isFinite(iconId) && iconId > 0) return `https://api.dofusdb.fr/img/spells/sort_${iconId}.png`;
    return undefined;
}

/**
 * Normalise les réponses brutes DofusDB (`/spells` + `/spell-levels`) en catalogue de sorts
 * communs complet. **Strict** : un sort officiel manquant ou sans aucun grade lève une erreur
 * (on ne publie jamais un catalogue tronqué ou inventé).
 */
export function normalizeCommonSpellsFromDofusDb(
    rawSpells: readonly any[],
    rawLevels: readonly any[],
): CommonSpellDamage[] {
    const spellById = new Map<number, any>();
    for (const raw of rawSpells ?? []) {
        const id = Number(raw?.id);
        if (Number.isFinite(id) && id > 0) spellById.set(id, raw);
    }
    const levelById = new Map<number, any>();
    for (const level of rawLevels ?? []) {
        const id = Number(level?.id);
        if (Number.isFinite(id) && id > 0) levelById.set(id, level);
    }

    const out: CommonSpellDamage[] = [];
    for (const source of COMMON_SPELL_SOURCES) {
        const raw = spellById.get(source.officialId);
        if (!raw) {
            throw new Error(
                `[common-spells] sort officiel absent de DofusDB : ${source.label} (id ${source.officialId})`,
            );
        }

        const levelIds = toNumberList(raw.spellLevels);
        const levels = levelIds
            .map((levelId) => levelById.get(levelId))
            .filter((level): level is any => Boolean(level))
            .sort((a, b) =>
                (Number(a.grade ?? 0) - Number(b.grade ?? 0))
                || (Number(a.minPlayerLevel ?? 1) - Number(b.minPlayerLevel ?? 1)),
            );
        if (levels.length === 0) {
            throw new Error(
                `[common-spells] aucun grade résolu pour ${source.label} (id DofusDB ${source.officialId})`,
            );
        }

        const accessible = levels.filter((l) => Number(l.minPlayerLevel ?? 1) <= DEFAULT_CHAR_LEVEL);
        const chosen = (accessible.length > 0 ? accessible[accessible.length - 1] : levels[0]) || levels[0];

        const normalized = normalizeSpell({ ...raw, _level: chosen });
        if (!normalized) {
            throw new Error(
                `[common-spells] normalisation impossible pour ${source.label} (id DofusDB ${source.officialId})`,
            );
        }

        const imageUrl = officialImageUrl(raw);
        if (!imageUrl || !COMMON_SPELL_ICON_URL_RE.test(imageUrl)) {
            throw new Error(
                `[common-spells] icône officielle invalide pour ${source.label} (id DofusDB ${source.officialId}) : ${String(imageUrl)}`,
            );
        }

        const description = normalized.description?.trim() ? normalized.description.trim() : undefined;
        const grades = levels.map((level) => gradeFromLevel(level));

        out.push({
            ...normalized,
            id: source.localId,
            dofusdbId: source.officialId,
            imageUrl,
            description,
            isVariant: false,
            grades,
        });
    }

    return out;
}

/** Fichier statique versionné `src/data/common-spells.json`. */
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
 * Parse et valide le fichier généré. Fail-closed : toute entrée corrompue ou incomplète lève
 * une erreur explicite plutôt que d'afficher un sort sans jets ou avec un id hors plage.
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
