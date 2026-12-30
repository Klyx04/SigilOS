/**
 * 🧙 **Normalisation pure d'un sort DofusDB** (grade, dégâts, crit, effets, zone).
 *
 * Extrait de `src/lib/class-spells-siphon.ts` pour être partagé **sans IO** avec le
 * catalogue statique des sorts communs (`src/lib/common-spells-siphon.ts`).
 * Aucun import serveur (Prisma, logger, fetch) : utilisable côté client, serveur et script.
 */

import type { ClassSpellDamage, ClassSpellGrade } from "@/lib/class-spells-siphon";
import {
    spellDamageFromEffect,
    pushPullEffectsFromDofusDb,
    type SpellBaseDamage,
} from "@/lib/dofus-spells";

/**
 * DofusDB : name/description sont des objets { id, fr, en, ... } ; img = icône.
 *
 * ⚠️ Le champ `id` (identifiant de texte DofusDB, ex. `"490071"`) n'est **jamais** un texte
 * traduit : quand toutes les langues sont vides (`description: { id: "490071", fr: "", … }`),
 * on renvoie `undefined` au lieu du faux texte numérique.
 */
export function pickL10n(v: any): string | undefined {
    if (v == null) return undefined;
    if (typeof v === "string") return v.trim() ? v : undefined;
    if (typeof v === "object") {
        if (typeof v.fr === "string" && v.fr.trim()) return v.fr;
        if (typeof v.en === "string" && v.en.trim()) return v.en;
        const fallback = Object.entries(v).find(
            ([key, value]) => key !== "id" && typeof value === "string" && value.trim().length > 0,
        );
        return fallback ? (fallback[1] as string) : undefined;
    }
    return undefined;
}

/** Transforme un `spell-level` DofusDB en grade normalisé (dégâts, crit, zone, poussée). */
export function gradeFromLevel(level: any): ClassSpellGrade {
    const effects: any[] = Array.isArray(level.effects)
        ? level.effects
        : level.effects ? Object.values(level.effects) : [];

    const damages: SpellBaseDamage[] = [];
    for (const eff of effects) {
        const dmg = spellDamageFromEffect(eff);
        if (dmg) damages.push({ ...dmg, grade: Number(level.grade ?? level.level ?? level.id ?? 0) });
    }

    // Jet de dégâts en coup critique (criticalEffect).
    const critEffects: any[] = Array.isArray(level.criticalEffect)
        ? level.criticalEffect
        : level.criticalEffect ? Object.values(level.criticalEffect) : [];
    const critDamages: SpellBaseDamage[] = [];
    for (const eff of critEffects) {
        const dmg = spellDamageFromEffect(eff);
        if (dmg) critDamages.push({ ...dmg, grade: Number(level.grade ?? level.level ?? level.id ?? 0) });
    }

    const range = Number(level.range ?? level.maxRange ?? 0);
    const pz = (Array.isArray(level.previewZones) && level.previewZones.length > 0 ? level.previewZones[0] : null) || level.zone || null;

    // Effets **non-dégâts** du grade (repousse/attire) : la simulation tactique en a besoin
    // pour tracer ses flèches — le siphon ne gardait auparavant que les dégâts.
    const supportEffects = pushPullEffectsFromDofusDb(effects);

    return {
        grade: Number(level.grade ?? level.level ?? 0),
        minPlayerLevel: Number(level.minPlayerLevel ?? 1),
        apCost: Number(level.apCost ?? 0),
        minRange: Math.min(Number(level.minRange ?? 0), range || Number(level.minRange ?? 0)),
        maxRange: range,
        criticalChance: Number(level.criticalHitProbability ?? level.criticalChance ?? level.criticalHit ?? 0),
        maxCastPerTurn: Number(level.maxCastPerTurn ?? level.maxCastsPerTurn ?? 0),
        maxCastPerTarget: Number(level.maxCastPerTarget ?? level.maxCastsPerTarget ?? 0),
        minCastInterval: Number(level.minCastInterval ?? 0),
        // Contraintes de lancer (champs réels `spell-levels`, vérifiés en live :
        // `castInLine`/`castInDiagonal`/`castTestLos` ; LdV vraie par défaut).
        castInLine: Boolean(level.castInLine),
        castInDiagonal: Boolean(level.castInDiagonal),
        castTestLos: level.castTestLos !== false,
        zone: pz && typeof pz === "object"
            ? { shape: String(pz.type || pz.shape || "Cercle"), size: Number(pz.size ?? 0), range: Number(pz.range ?? range) }
            : null,
        damages,
        critDamages: critDamages.length > 0 ? critDamages : undefined,
        effectDetails: supportEffects.length > 0
            ? supportEffects.map((e) => ({
                  label: e.label,
                  duration: null,
                  triggers: [],
                  masks: [],
                  damage: null,
                  pushDistance: e.pushDistance,
              }))
            : null,
    };
}

/**
 * Extrait l'`iconId` d'un sort brut ou normalisé : champ `iconId` positif prioritaire, sinon
 * motif `sort_<n>` de `imageUrl`/`img` (URL DofusDB `img/spells/sort_<iconId>.png` ou chemin).
 * Une valeur absente/non positive (ex. `iconId: -1`, `sort_0.png`) rend `undefined`.
 */
export function extractSpellIconId(
    spell: { iconId?: unknown; imageUrl?: unknown; img?: unknown } | null | undefined,
): number | undefined {
    const direct = Number(spell?.iconId);
    if (Number.isInteger(direct) && direct > 0) return direct;
    const candidates = [spell?.imageUrl, spell?.img];
    for (const candidate of candidates) {
        if (typeof candidate !== "string") continue;
        const match = /\bsort_(\d{1,12})\b/i.exec(candidate);
        if (!match) continue;
        const fromUrl = Number(match[1]);
        if (Number.isInteger(fromUrl) && fromUrl > 0) return fromUrl;
    }
    return undefined;
}

/** Normalise un sort DofusDB (niveau `_level` ou dernier `spellLevels`) vers `ClassSpellDamage`. */
export function normalizeSpell(spell: any): ClassSpellDamage | null {
    const id = Number(spell?.id);
    if (!Number.isFinite(id) || id <= 0) return null;

    const level = spell?._level
        || (Array.isArray(spell?.spellLevels) ? spell.spellLevels[spell.spellLevels.length - 1] : null);
    if (!level) return null;

    const g = gradeFromLevel(level);
    const imageUrl = spell.imageUrl || spell.img;
    const iconId = extractSpellIconId({ iconId: spell.iconId, imageUrl, img: spell.img });

    return {
        id,
        name: pickL10n(spell.name) || `Sort ${id}`,
        imageUrl,
        ...(iconId !== undefined ? { iconId } : {}),
        description: pickL10n(spell.description),
        critMult: 1.5,
        ...g,
    };
}
