/**
 * Module « Marché » — **référentiel des Dracorunes** (DOFUS 3.8, « L'Éveil des
 * Bellaphones », 08/12/2026) : les 6 runes, leurs règles d'application et la
 * transformation pure des statistiques d'un objet draconisé.
 *
 * Fichier **PUR** (aucune I/O, aucun Prisma, aucun React) : partagé par l'UI
 * (assistant, carte, fiche), les server actions (garde serveur) et les tests.
 *
 * Règles officielles (devblog Ankama 3.8 « Équipements et Dracorunes », 16/11/2026) :
 *   • **une seule Dracorune par objet** ; un objet draconisé ne se forge plus
 *     (la Dracorune passe en dernier, sur un objet exo/over/transcendé) ;
 *   • les 4 **élémentaires** (Émeraude, Turquoise, Pourpre, Ocre) remplacent une
 *     caractéristique élémentaire et ses dommages par l'élément de la rune, à
 *     100 % de la valeur ; la cible ne doit pas déjà être présente sur l'objet ;
 *   • la **Dracorune Ivoire** convertit les résistances élémentaires (fixes et
 *     %) vers un élément de résistance encore absent (jamais Critique, Poussée,
 *     Mêlée ni Distance) ;
 *   • la **Dracorune Ébène** convertit toutes les caractéristiques et dommages
 *     élémentaires **positifs** en Puissance + Dommages, à 70 % de la **plus
 *     haute** valeur (jamais la somme) ; les malus négatifs restent en place ;
 *   • exclusions : panoplies **Volkorne**, **Boréale** et **Nocturlabe** ;
 *   • les valeurs restent **déclaratives** (D34/D35) : on bloque l'impossible
 *     (exclusion, cible déjà présente, mauvaise famille), jamais une valeur.
 */

import { z } from "zod";

export const DRACORUNE_TYPES = [
    "EMERAUDE",
    "TURQUOISE",
    "POURPRE",
    "OCRE",
    "IVOIRE",
    "EBENE",
] as const;

export type DracoruneType = (typeof DRACORUNE_TYPES)[number];

export type DracoruneFamily = "ELEMENTAIRE" | "RESISTANCE" | "EBENE";

export type DracoruneResistanceElement = "Neutre" | "Terre" | "Feu" | "Eau" | "Air";
export type DracoruneOffensiveElement = "Air" | "Eau" | "Feu" | "Terre";

export interface DracoruneDefinition {
    type: DracoruneType;
    label: string;
    shortLabel: string;
    family: DracoruneFamily;
    /** Icône officielle du Dofus primordial associé (asset local, sans métadonnée). */
    iconUrl: string;
    /** Élément cible (runes élémentaires). */
    element?: DracoruneOffensiveElement;
    /** Libellé de la caractéristique cible (« Agilité »…). */
    statLabel?: string;
    /** Libellé des dommages cibles (« Dommages Air »…). */
    damageLabel?: string;
    /** Transformation en pourcentage (100 % sauf Ébène = 70 %). */
    ratio: number;
    description: string;
}

export const DRACORUNE_DEFINITIONS: Record<DracoruneType, DracoruneDefinition> = {
    EMERAUDE: {
        type: "EMERAUDE",
        label: "Dracorune Émeraude",
        shortLabel: "Émeraude",
        family: "ELEMENTAIRE",
        iconUrl: "/module-dofus/Dofus_Emeraude.png",
        element: "Air",
        statLabel: "Agilité",
        damageLabel: "Dommages Air",
        ratio: 1,
        description: "Convertit une caractéristique et ses dommages élémentaires en Agilité / Air (100 %).",
    },
    TURQUOISE: {
        type: "TURQUOISE",
        label: "Dracorune Turquoise",
        shortLabel: "Turquoise",
        family: "ELEMENTAIRE",
        iconUrl: "/module-dofus/Dofus_Turquoise.png",
        element: "Eau",
        statLabel: "Chance",
        damageLabel: "Dommages Eau",
        ratio: 1,
        description: "Convertit une caractéristique et ses dommages élémentaires en Chance / Eau (100 %).",
    },
    POURPRE: {
        type: "POURPRE",
        label: "Dracorune Pourpre",
        shortLabel: "Pourpre",
        family: "ELEMENTAIRE",
        iconUrl: "/module-dofus/Dofus_Pourpre.png",
        element: "Feu",
        statLabel: "Intelligence",
        damageLabel: "Dommages Feu",
        ratio: 1,
        description: "Convertit une caractéristique et ses dommages élémentaires en Intelligence / Feu (100 %).",
    },
    OCRE: {
        type: "OCRE",
        label: "Dracorune Ocre",
        shortLabel: "Ocre",
        family: "ELEMENTAIRE",
        iconUrl: "/module-dofus/Dofus_Ocre.png",
        element: "Terre",
        statLabel: "Force",
        damageLabel: "Dommages Terre",
        ratio: 1,
        description: "Convertit une caractéristique et ses dommages élémentaires en Force / Terre (100 %).",
    },
    IVOIRE: {
        type: "IVOIRE",
        label: "Dracorune Ivoire",
        shortLabel: "Ivoire",
        family: "RESISTANCE",
        iconUrl: "/module-dofus/Dofus_Ivoire.png",
        ratio: 1,
        description: "Convertit les résistances élémentaires vers un élément encore absent (fixes et %).",
    },
    EBENE: {
        type: "EBENE",
        label: "Dracorune Ébène",
        shortLabel: "Ébène",
        family: "EBENE",
        iconUrl: "/module-dofus/Dofus_Ebene.png",
        ratio: 0.7,
        description: "Convertit les caractéristiques et dommages élémentaires positifs en Puissance + Dommages (70 % du plus haut).",
    },
};

/** Éléments ciblables par la Dracorune Ivoire (jamais Critique/Poussée/Mêlée/Distance). */
export const DRACORUNE_RESISTANCE_ELEMENTS: readonly DracoruneResistanceElement[] = [
    "Neutre",
    "Terre",
    "Feu",
    "Eau",
    "Air",
] as const;

/** Panoplies exclues (comparaison normalisée : sans accents ni casse). */
export const DRACORUNE_FORBIDDEN_SETS = [
    "volkorne",
    "boreale",
    "nocturlabe",
    "rhineetle",
    "borealis",
    "nocturnowl",
] as const;

export function isDracoruneType(value: unknown): value is DracoruneType {
    return typeof value === "string" && (DRACORUNE_TYPES as readonly string[]).includes(value);
}

export function getDracoruneDefinition(type: string | null | undefined): DracoruneDefinition | null {
    return isDracoruneType(type) ? DRACORUNE_DEFINITIONS[type] : null;
}

export function dracoruneIconUrl(type: string | null | undefined): string | null {
    return getDracoruneDefinition(type)?.iconUrl ?? null;
}

export function dracoruneLabel(type: string | null | undefined): string | null {
    return getDracoruneDefinition(type)?.label ?? null;
}

function normalizeKey(value: string | null | undefined): string {
    return String(value ?? "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

/** Champs persistés (miroir strict des colonnes Prisma, additif / nullable). */
export const MARKET_DRACORUNE_LIMITS = {
    LABEL_MAX: 80,
    FROM_MAX: 120,
    TO_MAX: 120,
} as const;

export const marketDracoruneFieldsSchema = z.object({
    dracoruneType: z
        .enum(DRACORUNE_TYPES, { message: "Dracorune inconnue." })
        .nullable()
        .optional(),
    dracoruneLabel: z
        .string()
        .trim()
        .max(MARKET_DRACORUNE_LIMITS.LABEL_MAX)
        .nullable()
        .optional(),
    dracoruneFrom: z
        .string()
        .trim()
        .max(MARKET_DRACORUNE_LIMITS.FROM_MAX)
        .nullable()
        .optional(),
    dracoruneTo: z
        .string()
        .trim()
        .max(MARKET_DRACORUNE_LIMITS.TO_MAX)
        .nullable()
        .optional(),
});

export type MarketDracoruneFields = z.infer<typeof marketDracoruneFieldsSchema>;

/** Ligne déclarée sur l'objet (libellé + valeur), pour les gardes. */
export interface DracoruneStatLine {
    label: string;
    actualValue?: number | null;
    origin?: string | null;
}

export interface DracoruneGuardInput {
    dracoruneType?: string | null;
    dracoruneTo?: string | null;
    /** Nature de l'annonce : une Dracorune ne s'applique qu'à un équipement. */
    isEquipmentListing: boolean;
    /** L'objet accepte la forge (équipement standard — politique catalogue). */
    forgeAllowed?: boolean;
    itemSetName?: string | null;
    stats?: readonly DracoruneStatLine[];
}

const ELEMENT_STAT_BY_KEY: Record<string, { element: Exclude<DracoruneOffensiveElement, "Air"> | "Air"; stat: string; damage: string }> = {
    force: { element: "Terre", stat: "Force", damage: "Dommages Terre" },
    terre: { element: "Terre", stat: "Force", damage: "Dommages Terre" },
    chance: { element: "Eau", stat: "Chance", damage: "Dommages Eau" },
    eau: { element: "Eau", stat: "Chance", damage: "Dommages Eau" },
    intelligence: { element: "Feu", stat: "Intelligence", damage: "Dommages Feu" },
    feu: { element: "Feu", stat: "Intelligence", damage: "Dommages Feu" },
    agilite: { element: "Air", stat: "Agilité", damage: "Dommages Air" },
    air: { element: "Air", stat: "Agilité", damage: "Dommages Air" },
};

export function isElementalCharacteristicLabel(label: string): boolean {
    const key = normalizeKey(label);
    return ["force", "chance", "intelligence", "agilite"].includes(key);
}

export function isElementalDamageLabel(label: string): boolean {
    return /^dommages\s+(feu|eau|terre|air|neutre)\b/.test(normalizeKey(label));
}

/** Élément d'une ligne (caractéristique ou dommages élémentaires), ou `null`. */
export function elementOfStatLabel(label: string): DracoruneOffensiveElement | "Neutre" | null {
    const key = normalizeKey(label);
    const direct = ELEMENT_STAT_BY_KEY[key];
    if (direct) return direct.element;
    const damage = /^dommages\s+(feu|eau|terre|air|neutre)/.exec(key);
    if (damage) {
        const map: Record<string, DracoruneOffensiveElement | "Neutre"> = {
            feu: "Feu",
            eau: "Eau",
            terre: "Terre",
            air: "Air",
            neutre: "Neutre",
        };
        return map[damage[1]] ?? null;
    }
    return null;
}

/** Élément de résistance d'une ligne (`Résistance Feu`, `Résistance Feu (%)`), ou `null`. */
export function resistanceElementOfLabel(label: string): DracoruneResistanceElement | null {
    const key = normalizeKey(label);
    const match = /^resistance\s+(feu|eau|terre|air|neutre)(\s*%)?$/.exec(key);
    if (!match) return null;
    const map: Record<string, DracoruneResistanceElement> = {
        feu: "Feu",
        eau: "Eau",
        terre: "Terre",
        air: "Air",
        neutre: "Neutre",
    };
    return map[match[1]] ?? null;
}

export function isResistanceLabel(label: string): boolean {
    return resistanceElementOfLabel(label) !== null;
}

function hasStat(stats: readonly DracoruneStatLine[], predicate: (label: string) => boolean): boolean {
    return stats.some((stat) => typeof stat.label === "string" && predicate(stat.label));
}

/**
 * Garde serveur + UI : renvoie le message de refus, ou `null` si la déclaration
 * est cohérente. « Bloquer l'impossible, tolérer le reste » : aucune valeur de
 * jet n'est jugée ici.
 */
export function validateDracoruneDeclaration(input: DracoruneGuardInput): string | null {
    const rawType = typeof input.dracoruneType === "string" ? input.dracoruneType.trim() : "";
    const rawTo = typeof input.dracoruneTo === "string" ? input.dracoruneTo.trim() : "";
    if (!rawType) {
        if (rawTo) return "Choisis une Dracorune avant de préciser sa cible.";
        return null;
    }
    const def = getDracoruneDefinition(rawType);
    if (!def) return "Dracorune inconnue : choisis parmi Émeraude, Turquoise, Pourpre, Ocre, Ivoire ou Ébène.";
    if (!input.isEquipmentListing) {
        return "Une Dracorune ne s'applique qu'à un équipement (pas à une ressource ni à un service).";
    }
    if (input.forgeAllowed === false) {
        return "Cet objet ne peut pas recevoir de Dracorune.";
    }

    const setKey = normalizeKey(input.itemSetName);
    if (setKey) {
        const forbidden = DRACORUNE_FORBIDDEN_SETS.find((entry) => setKey.includes(entry));
        if (forbidden) {
            const label =
                forbidden === "volkorne"
                    ? "Volkorne"
                    : forbidden === "boreale" || forbidden === "borealis"
                      ? "Boréale"
                      : "Nocturlabe";
            return `Les objets de la panoplie ${label} ne peuvent pas recevoir de Dracorune.`;
        }
    }

    const stats = input.stats ?? [];
    if (def.family === "ELEMENTAIRE") {
        const targetStat = def.statLabel ?? "";
        const targetDamage = def.damageLabel ?? "";
        if (hasStat(stats, (label) => normalizeKey(label) === normalizeKey(targetStat))) {
            return `${def.label} : la caractéristique ${targetStat} est déjà présente sur l'objet.`;
        }
        if (hasStat(stats, (label) => normalizeKey(label) === normalizeKey(targetDamage))) {
            return `${def.label} : des ${targetDamage} sont déjà présents sur l'objet.`;
        }
        return null;
    }

    if (def.family === "RESISTANCE") {
        const target = DRACORUNE_RESISTANCE_ELEMENTS.find(
            (element) => normalizeKey(element) === normalizeKey(rawTo.replace(/^résistance\s*/i, ""))
        );
        if (!target) {
            return "Dracorune Ivoire : choisis une résistance cible (Feu, Eau, Terre, Air ou Neutre).";
        }
        if (hasStat(stats, (label) => resistanceElementOfLabel(label) === target)) {
            return `Dracorune Ivoire : la résistance ${target} est déjà présente sur l'objet.`;
        }
        return null;
    }

    // Ébène : au moins une caractéristique ou des dommages élémentaires positifs.
    const hasPositiveElemental = stats.some((stat) => {
        const value = typeof stat.actualValue === "number" ? stat.actualValue : 0;
        if (value <= 0) return false;
        return isElementalCharacteristicLabel(stat.label) || isElementalDamageLabel(stat.label);
    });
    if (!hasPositiveElemental) {
        return "Dracorune Ébène : aucune caractéristique ou dommage élémentaire positif à convertir.";
    }
    return null;
}

export interface BuiltDracoruneFields {
    dracoruneType: DracoruneType;
    dracoruneLabel: string;
    dracoruneFrom: string;
    dracoruneTo: string;
}

/** Libellé cible d'une Dracorune (dépend de l'élément choisi pour Ivoire). */
export function dracoruneTargetLabel(type: DracoruneType, target?: string | null): string {
    const def = DRACORUNE_DEFINITIONS[type];
    if (def.family === "ELEMENTAIRE") return def.statLabel ?? def.shortLabel;
    if (def.family === "RESISTANCE") {
        const element = DRACORUNE_RESISTANCE_ELEMENTS.find(
            (candidate) => normalizeKey(candidate) === normalizeKey(String(target ?? "").replace(/^résistance\s*/i, ""))
        );
        return element ? `Résistance ${element}` : "Résistance";
    }
    return "Puissance + Dommages";
}

/**
 * Construit les 4 champs persistés à partir du type, des stats déclarées et de
 * la cible Ivoire. `from` résume les lignes réellement converties.
 */
export function buildDracoruneFields(input: {
    type: DracoruneType;
    stats?: readonly DracoruneStatLine[];
    target?: string | null;
}): BuiltDracoruneFields {
    const def = DRACORUNE_DEFINITIONS[input.type];
    const stats = input.stats ?? [];
    const to = dracoruneTargetLabel(input.type, input.target);
    let from = "";

    if (def.family === "ELEMENTAIRE") {
        const targetKey = normalizeKey(def.element ?? "");
        const labels = stats
            .filter((stat) => isElementalCharacteristicLabel(stat.label) || isElementalDamageLabel(stat.label))
            .filter((stat) => normalizeKey(elementOfStatLabel(stat.label) ?? "") !== targetKey)
            .map((stat) => stat.label.trim());
        from = [...new Set(labels)].join(" + ");
    } else if (def.family === "RESISTANCE") {
        const target = normalizeKey(to.replace(/^Résistance\s*/i, ""));
        const labels = stats
            .filter((stat) => {
                const element = resistanceElementOfLabel(stat.label);
                return element !== null && normalizeKey(element) !== target;
            })
            .map((stat) => resistanceElementOfLabel(stat.label) ?? stat.label.trim());
        from = [...new Set(labels)].join(" + ");
    } else {
        from = "Éléments positifs";
    }

    return {
        dracoruneType: input.type,
        dracoruneLabel: def.label,
        dracoruneFrom: from || "—",
        dracoruneTo: to,
    };
}

// ---------------------------------------------------------------------------
// TRANSFORMATION PURE (Dofusbook / dégâts — lot 4c)
// ---------------------------------------------------------------------------

export interface DracoruneTransformableStat {
    label: string;
    value: number;
}

/**
 * Transforme une liste de lignes (libellé + valeur) selon la Dracorune.
 * - élémentaires : toutes les caractéristiques/dommages élémentaires non cibles
 *   deviennent la cible (somme par nature, 100 %), les lignes cibles absentes
 *   sont créées ;
 * - Ivoire : toutes les résistances éléments (fixes et %) deviennent la cible
 *   (somme par nature et par fixe/%) ;
 * - Ébène : les caractéristiques élémentaires positives fusionnent en Puissance
 *   (max × 0,70), les dommages élémentaires positifs en Dommages (max × 0,70) ;
 *   les lignes négatives sont conservées telles quelles.
 */
export function applyDracoruneToStats(
    stats: readonly DracoruneTransformableStat[],
    type: DracoruneType,
    target?: string | null
): DracoruneTransformableStat[] {
    const def = DRACORUNE_DEFINITIONS[type];
    const out: DracoruneTransformableStat[] = [];
    const mergeKey = (label: string) => `${normalizeKey(label)}${/%/.test(label) ? " pct" : ""}`;
    const pushOrMerge = (label: string, value: number) => {
        const key = mergeKey(label);
        const existing = out.find((line) => mergeKey(line.label) === key);
        if (existing) existing.value += value;
        else out.push({ label, value });
    };

    if (def.family === "ELEMENTAIRE") {
        const targetStat = def.statLabel ?? "";
        const targetDamage = def.damageLabel ?? "";
        const targetElement = def.element;
        for (const stat of stats) {
            const element = elementOfStatLabel(stat.label);
            const isStat = isElementalCharacteristicLabel(stat.label);
            const isDamage = isElementalDamageLabel(stat.label);
            if (element && isStat) {
                if (element === targetElement) out.push({ ...stat });
                else pushOrMerge(targetStat, stat.value);
                continue;
            }
            if (element && isDamage) {
                if (element === targetElement) out.push({ ...stat });
                else pushOrMerge(targetDamage, stat.value);
                continue;
            }
            out.push({ ...stat });
        }
        return out;
    }

    if (def.family === "RESISTANCE") {
        const element = DRACORUNE_RESISTANCE_ELEMENTS.find(
            (candidate) => normalizeKey(candidate) === normalizeKey(String(target ?? "").replace(/^résistance\s*/i, ""))
        );
        if (!element) return stats.map((stat) => ({ ...stat }));
        for (const stat of stats) {
            const source = resistanceElementOfLabel(stat.label);
            if (!source) {
                out.push({ ...stat });
                continue;
            }
            const percent = /%/.test(stat.label);
            pushOrMerge(`Résistance ${element}${percent ? " (%)" : ""}`, stat.value);
        }
        return out;
    }

    // Ébène : max des positifs × 0,70, les négatifs restent.
    let maxElementalStat = 0;
    let maxElementalDamage = 0;
    const kept: DracoruneTransformableStat[] = [];
    for (const stat of stats) {
        const element = elementOfStatLabel(stat.label);
        const isStat = isElementalCharacteristicLabel(stat.label);
        const isDamage = isElementalDamageLabel(stat.label);
        if (element && stat.value > 0 && isStat) {
            maxElementalStat = Math.max(maxElementalStat, stat.value);
            continue;
        }
        if (element && stat.value > 0 && isDamage) {
            maxElementalDamage = Math.max(maxElementalDamage, stat.value);
            continue;
        }
        kept.push({ ...stat });
    }
    const power = Math.floor(maxElementalStat * def.ratio);
    const damage = Math.floor(maxElementalDamage * def.ratio);
    out.push(...kept);
    if (power > 0) pushOrMerge("Puissance", power);
    if (damage > 0) pushOrMerge("Dommages", damage);
    return out;
}
