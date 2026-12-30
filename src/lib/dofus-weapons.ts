/**
 * Dégâts d'une arme Dofusbook — **règle pure** (aucun IO, utilisable client/serveur).
 *
 * 📌 Format des armes **mesuré** le 30/12/2026 sur le client Dofusbook
 * (`desktop/assets/cac-*.js` et le payload `stuffs/dofus/public/{id}`) :
 *   · `items[].effects` porte les jets de **base** d'une arme avec les codes
 *     `dn` (neutre), `dt` (terre), `df` (feu), `de` (eau), `da` (air) — `type: "D"` ;
 *     `vn`/`vt`/`vf`/`ve`/`va` sont les lignes de **vol de vie** (elles infligent aussi
 *     ces dégâts), `dme` = « meilleur élément » (choisi sur terre → air), `pvn…` = soins
 *     (ignorés pour les dégâts) ;
 *   · `items[].weapon` porte `cc_bonus` (% de CC de l'arme), `cc_hits` (bonus de dégâts
 *     ajouté au jet de base en coup critique), `po_max` (portée : ≤ 1 = mêlée, > 1 = distance) ;
 *   · `% Do Armes` = `dw` (et non `da`, qui est la ligne de dégâts Air d'une arme).
 *
 * Formule (source unique `dofus-spells.ts` : `applyBuild`, `elementStatFor`,
 * `fixedDamageForElement`) :
 *   normal  = floor(base × (1 + (statÉlément + Puissance) / 100)) + dommages fixes
 *             puis × (1 + (% Do Armes + % Mêlée ou Distance) / 100)
 *             puis × (1 + % Do Finaux / 100)
 *   critique = même formule avec `base + cc_hits` et `+ dommages critiques`.
 *   Le Neutre d'une arme utilise la Force (`fo`), comme Dofusbook (`dn` → `fo`).
 *   Portée inconnue ⇒ seul `% Do Armes` s'applique (jamais de % mêlée/distance supposé).
 *
 * 🔒 Fail-open : arme absente, jet manquant/non fini/négatif/nul, ou aucun code reconnu
 * ⇒ `null`. Aucune base de dégâts n'est inventée ; une ligne incomplète est ignorée.
 */

import {
    applyBuild,
    elementStatFor,
    fixedDamageForElement,
    type BuildStatsForSpells,
    type SpellElementKey,
} from "@/lib/dofus-spells";

export type WeaponDamageKind = "melee" | "distance" | "unknown";

export type WeaponEffectLike = {
    code?: string | null;
    /** Alias brut Dofusbook (`effects[].name`). */
    name?: string | null;
    min?: number | null;
    max?: number | null;
    value?: number | null;
    /** Type d'effet Dofusbook (`D` = ligne de dégâts d'arme, `E` = statistique). */
    type?: string | null;
};

/**
 * Métadonnées d'arme du payload Dofusbook (`items[].weapon`).
 * Les clés normalisées (`critChance`, `critBonus`, `rangeMax`…) et les clés brutes
 * (`cc_bonus`, `cc_hits`, `po_max`) sont acceptées.
 */
export type WeaponMetadataLike = {
    critChance?: number | null;
    critBonus?: number | null;
    rangeMin?: number | null;
    rangeMax?: number | null;
    apCost?: number | null;
    hitsCount?: number | null;
    cc_bonus?: number | null;
    cc_hits?: number | null;
    po_min?: number | null;
    po_max?: number | null;
    pa_cost?: number | null;
    hits_count?: number | null;
};

export type DofusWeaponLike = {
    effects?: WeaponEffectLike[] | null;
    weapon?: WeaponMetadataLike | null;
};

export type WeaponDamageOptions = {
    /** Force le mode de portée (sinon déduit de `weapon.rangeMax`). */
    kind?: "melee" | "distance";
};

export type WeaponDamageLineResult = {
    element: SpellElementKey;
    baseMin: number;
    baseMax: number;
    min: number;
    max: number;
    critMin: number;
    critMax: number;
    elementStat: number;
    steal: boolean;
    isBestElement: boolean;
};

export type WeaponDamageResult = {
    lines: WeaponDamageLineResult[];
    baseMin: number;
    baseMax: number;
    min: number;
    max: number;
    critMin: number;
    critMax: number;
    /** Bonus de dégâts du coup critique de l'arme (`cc_hits`). */
    critBonus: number;
    /** Chance de CC propre à l'arme (`cc_bonus`), bornée 0–100. */
    critChance: number;
    kind: WeaponDamageKind;
    /** Total des % appliqués (`% Do Armes` + `% Mêlée` ou `% Distance`). */
    percent: number;
};

const BASE_LINE_CODES: Record<string, { element: SpellElementKey | "meilleur"; steal: boolean }> = {
    dn: { element: "neutre", steal: false },
    dt: { element: "terre", steal: false },
    df: { element: "feu", steal: false },
    de: { element: "eau", steal: false },
    da: { element: "air", steal: false },
    dme: { element: "meilleur", steal: false },
    vn: { element: "neutre", steal: true },
    vt: { element: "terre", steal: true },
    vf: { element: "feu", steal: true },
    ve: { element: "eau", steal: true },
    va: { element: "air", steal: true },
};

type BaseLine = {
    element: SpellElementKey | "meilleur";
    min: number;
    max: number;
    steal: boolean;
};

function parseBaseLine(effect: WeaponEffectLike | null | undefined): BaseLine | null {
    if (!effect || typeof effect !== "object") return null;
    const code = String(effect.code ?? effect.name ?? "").trim().toLowerCase();
    const spec = BASE_LINE_CODES[code];
    if (!spec) return null;
    if (effect.min == null || effect.max == null) return null;
    const min = Number(effect.min);
    const max = Number(effect.max);
    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    // Une base négative ou nulle n'est pas un jet exploitable : on n'invente rien.
    if (lo < 0 || hi <= 0) return null;
    return { element: spec.element, min: lo, max: hi, steal: spec.steal };
}

function finiteNumber(...values: unknown[]): number | null {
    for (const value of values) {
        if (value === null || value === undefined || value === "") continue;
        const n = Number(value);
        if (Number.isFinite(n)) return n;
    }
    return null;
}

export function computeWeaponDamage(
    weapon: DofusWeaponLike | null | undefined,
    build: BuildStatsForSpells,
    options: WeaponDamageOptions = {},
): WeaponDamageResult | null {
    if (!weapon || !Array.isArray(weapon.effects)) return null;
    const baseLines = weapon.effects
        .map((effect) => parseBaseLine(effect))
        .filter((line): line is BaseLine => line !== null);
    if (baseLines.length === 0) return null;

    const meta = weapon.weapon && typeof weapon.weapon === "object" ? weapon.weapon : null;
    const critChanceRaw = finiteNumber(meta?.critChance, meta?.cc_bonus);
    const critBonusRaw = finiteNumber(meta?.critBonus, meta?.cc_hits);
    const rangeMax = finiteNumber(meta?.rangeMax, meta?.po_max);
    const critChance = critChanceRaw === null ? 0 : Math.max(0, Math.min(100, critChanceRaw));
    const critBonus = critBonusRaw === null ? 0 : Math.max(0, critBonusRaw);

    const kind: WeaponDamageKind =
        options.kind ?? (rangeMax === null ? "unknown" : rangeMax > 1 ? "distance" : "melee");
    const percent =
        (build.damages.armes || 0) +
        (kind === "melee" ? build.damages.melee || 0 : kind === "distance" ? build.damages.distance || 0 : 0);
    const fixedGeneral = build.damages.general || 0;
    const fixedCrit = build.damages.critique || 0;
    const puissance = build.elements.pu || 0;
    const finaux = Math.max(0, Number(build.damages.finaux) || 0);
    const applyFinaux = (value: number) => (finaux > 0 ? Math.floor(value * (1 + finaux / 100)) : value);

    const computeForElement = (element: SpellElementKey, baseMin: number, baseMax: number) => {
        // Dofusbook : `dn` (Neutre arme) comme `dt` (Terre) utilisent la Force (`fo`).
        const elementStat = elementStatFor(build.elements, element === "neutre" ? "terre" : element);
        const fixed = fixedDamageForElement(build.damages, element) + fixedGeneral;
        const fixedOnCrit = fixed + fixedCrit;
        return {
            elementStat,
            min: applyFinaux(applyBuild(baseMin, elementStat, fixed, percent, puissance)),
            max: applyFinaux(applyBuild(baseMax, elementStat, fixed, percent, puissance)),
            critMin: applyFinaux(applyBuild(baseMin + critBonus, elementStat, fixedOnCrit, percent, puissance)),
            critMax: applyFinaux(applyBuild(baseMax + critBonus, elementStat, fixedOnCrit, percent, puissance)),
        };
    };

    const lines: WeaponDamageLineResult[] = [];
    for (const line of baseLines) {
        if (line.element === "meilleur") {
            // `dme` : meilleur des quatre éléments (le plus haut dégât max, ordre Dofusbook terre → air).
            const candidates = (["terre", "feu", "eau", "air"] as const).map((element) => ({
                element,
                ...computeForElement(element, line.min, line.max),
            }));
            let best = candidates[0];
            for (const candidate of candidates.slice(1)) {
                if (
                    candidate.max > best.max ||
                    (candidate.max === best.max && candidate.critMax > best.critMax)
                ) {
                    best = candidate;
                }
            }
            lines.push({
                element: best.element,
                baseMin: line.min,
                baseMax: line.max,
                min: best.min,
                max: best.max,
                critMin: best.critMin,
                critMax: best.critMax,
                elementStat: best.elementStat,
                steal: line.steal,
                isBestElement: true,
            });
        } else {
            const computed = computeForElement(line.element, line.min, line.max);
            lines.push({
                element: line.element,
                baseMin: line.min,
                baseMax: line.max,
                min: computed.min,
                max: computed.max,
                critMin: computed.critMin,
                critMax: computed.critMax,
                elementStat: computed.elementStat,
                steal: line.steal,
                isBestElement: false,
            });
        }
    }

    const sum = (key: "baseMin" | "baseMax" | "min" | "max" | "critMin" | "critMax") =>
        lines.reduce((total, line) => total + line[key], 0);

    return {
        lines,
        baseMin: sum("baseMin"),
        baseMax: sum("baseMax"),
        min: sum("min"),
        max: sum("max"),
        critMin: sum("critMin"),
        critMax: sum("critMax"),
        critBonus,
        critChance,
        kind,
        percent,
    };
}
