import { z } from "zod";

/**
 * Critères PvM d'un défi de guilde (`Defi.criteria`).
 *
 * Module pur partagé client/serveur : l'éditeur staff, les actions serveur et
 * l'affichage membre lisent la même forme. Tout est borné (longueurs, tailles de
 * listes, plages 1–8 / 1–200 / 1–99) : un critère invalide est refusé, jamais
 * stocké à moitié. Les champs sont optionnels : un défi « libre » n'a que son
 * titre et sa description.
 */
export const DEFI_TARGET_TYPES = ["DUNGEON", "MULTI_DUNGEON", "MONSTER", "FREE"] as const;
export type DefiTargetType = (typeof DEFI_TARGET_TYPES)[number];

/** Ambiance visuelle d'une taille de groupe (badges/couleurs — jamais une règle métier). */
export type DefiGroupSizeTone = "solo" | "duo" | "small" | "group" | "raid";

export const DEFI_GROUP_SIZE_TONE_LABELS: Record<DefiGroupSizeTone, string> = {
    solo: "Solo",
    duo: "Duo",
    small: "Petit groupe",
    group: "Groupe",
    raid: "Raid",
};

/** Tons par plage : (1,1) solo, (2,2) duo, max ≤ 4 petit groupe, max ≤ 6 groupe, 7-8 raid. */
export function defiGroupSizeTone(min: number, max: number): DefiGroupSizeTone {
    const safeMax = Math.min(8, Math.max(1, Number.isFinite(max) ? Math.trunc(max) : 8));
    const safeMin = Math.min(safeMax, Math.max(1, Number.isFinite(min) ? Math.trunc(min) : 1));
    if (safeMin === 1 && safeMax === 1) return "solo";
    if (safeMin === 2 && safeMax === 2) return "duo";
    if (safeMax <= 4) return "small";
    if (safeMax <= 6) return "group";
    return "raid";
}

/** Normalisation accent/casse pour rapprocher un nom de boss ou de donjon. */
export function normalizeDefiText(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

/** Libellé court et lisible de la plage de groupe. */
export function defiGroupSizeLabel(min: number, max: number): string {
    const safeMax = Math.min(8, Math.max(1, Number.isFinite(max) ? Math.trunc(max) : 8));
    const safeMin = Math.min(safeMax, Math.max(1, Number.isFinite(min) ? Math.trunc(min) : 1));
    if (safeMin === safeMax) {
        return `${safeMin} joueur${safeMin > 1 ? "s" : ""}`;
    }
    return `${safeMin} à ${safeMax} joueurs`;
}

export const DEFI_TARGET_TYPE_LABELS: Record<DefiTargetType, string> = {
    DUNGEON: "Donjon",
    MULTI_DUNGEON: "Plusieurs donjons",
    MONSTER: "Bestiaire / monstres",
    FREE: "Libre",
};

export const DEFI_TURNS_SCOPES = ["DUNGEON", "BOSS_ROOM"] as const;
export type DefiTurnsScope = (typeof DEFI_TURNS_SCOPES)[number];

export const DEFI_TURNS_SCOPE_LABELS: Record<DefiTurnsScope, string> = {
    DUNGEON: "Donjon entier (salles + boss)",
    BOSS_ROOM: "Salle du boss (boss compris)",
};

/** Asset Dofus local pour l'illustration par défaut d'un défi. */
export const DEFI_DEFAULT_IMAGE = "/assets/dofus/icons/challenges.png";

export const DEFI_ICON_ASSETS = [
    "/assets/dofus/icons/challenges.png",
    "/assets/dofus/icons/boss.png",
    "/assets/dofus/icons/crown.png",
    "/assets/dofus/icons/crossedSwords.png",
    "/assets/dofus/icons/archimonster.png",
    "/assets/dofus/icons/titan.png",
    "/assets/dofus/icons/success.png",
] as const;

export const defiDungeonAchievementSchema = z.object({
    id: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(150),
});

export const defiDungeonTargetSchema = z.object({
    dungeonId: z.string().trim().max(64).nullable().default(null),
    dungeonName: z.string().trim().min(1).max(150),
    achievements: z.array(defiDungeonAchievementSchema).max(40).default([]),
});

export const defiMonsterTargetSchema = z.object({
    id: z.number().int().positive().nullable().default(null),
    name: z.string().trim().min(1).max(150),
    level: z.number().int().min(0).max(1000).nullable().default(null),
    imageUrl: z.string().trim().max(500).default(""),
});

export const defiItemSchema = z.object({
    id: z.number().int().positive().nullable().default(null),
    name: z.string().trim().min(1).max(150),
    panoplyId: z.number().int().positive().nullable().default(null),
    panoplyName: z.string().trim().max(150).default(""),
    quantity: z.number().int().min(1).max(99).default(1),
});

export const defiClassCompositionSchema = z.object({
    classe: z.string().trim().min(1).max(40),
    count: z.number().int().min(1).max(8),
});

export const defiCriteriaSchema = z
    .object({
        targetType: z.enum(DEFI_TARGET_TYPES).default("DUNGEON"),
        dungeons: z.array(defiDungeonTargetSchema).max(12).default([]),
        monsters: z.array(defiMonsterTargetSchema).max(20).default([]),
        groupSizeMin: z.number().int().min(1).max(8).default(1),
        groupSizeMax: z.number().int().min(1).max(8).default(8),
        requiredClasses: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
        forbiddenClasses: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
        monoClass: z.boolean().default(false),
        classComposition: z.array(defiClassCompositionSchema).max(8).default([]),
        maxTurns: z.number().int().min(1).max(99).nullable().default(null),
        turnsScope: z.enum(DEFI_TURNS_SCOPES).default("DUNGEON"),
        maxLevel: z.number().int().min(1).max(200).nullable().default(null),
        items: z.array(defiItemSchema).max(20).default([]),
        strategy: z.string().trim().max(4000).default(""),
        conditionsText: z.string().trim().max(4000).default(""),
        recommendedStuff: z.string().trim().max(4000).default(""),
        notes: z.string().trim().max(2000).default(""),
        recommendedClasses: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    })
    .superRefine((value, ctx) => {
        if (value.groupSizeMin > value.groupSizeMax) {
            ctx.addIssue({
                code: "custom",
                path: ["groupSizeMin"],
                message: "La taille minimale dépasse la taille maximale du groupe.",
            });
        }
        const overlap = value.requiredClasses.filter((classe) =>
            value.forbiddenClasses.includes(classe),
        );
        if (overlap.length > 0) {
            ctx.addIssue({
                code: "custom",
                path: ["requiredClasses"],
                message: `Classe(s) à la fois requise(s) et interdite(s) : ${overlap.join(", ")}.`,
            });
        }
        const compositionTotal = value.classComposition.reduce(
            (total, entry) => total + entry.count,
            0,
        );
        if (compositionTotal > value.groupSizeMax) {
            ctx.addIssue({
                code: "custom",
                path: ["classComposition"],
                message: "La composition dépasse la taille maximale du groupe.",
            });
        }
    });

export type DefiCriteria = z.infer<typeof defiCriteriaSchema>;

export const EMPTY_DEFI_CRITERIA: DefiCriteria = defiCriteriaSchema.parse({});

/** Parse borné ; jette si invalide (écriture serveur). */
export function parseDefiCriteria(input: unknown): DefiCriteria {
    return defiCriteriaSchema.parse(input ?? {});
}

/** Lecture tolérante : un ancien défi sans critère (ou un JSON abîmé) retombe sur le vide. */
export function safeParseDefiCriteria(input: unknown): DefiCriteria {
    if (!input) return EMPTY_DEFI_CRITERIA;
    const parsed = defiCriteriaSchema.safeParse(input);
    return parsed.success ? parsed.data : EMPTY_DEFI_CRITERIA;
}

/** Résumé court et borné pour les badges/cartes (aucune règle métier). */
export function describeDefiCriteria(input: unknown): string[] {
    const criteria = safeParseDefiCriteria(input);
    const badges: string[] = [];
    if (criteria.dungeons.length > 0) {
        const achievementCount = criteria.dungeons.reduce(
            (total, dungeon) => total + dungeon.achievements.length,
            0,
        );
        badges.push(
            criteria.dungeons.length === 1
                ? criteria.dungeons[0].dungeonName
                : `${criteria.dungeons.length} donjons`,
        );
        if (achievementCount > 0) badges.push(`${achievementCount} succès visés`);
    }
    if (criteria.monsters.length > 0) {
        badges.push(`${criteria.monsters.length} monstre${criteria.monsters.length > 1 ? "s" : ""}`);
    }
    if (criteria.groupSizeMin !== 1 || criteria.groupSizeMax !== 8) {
        badges.push(
            criteria.groupSizeMin === criteria.groupSizeMax
                ? `Butin ${criteria.groupSizeMin}`
                : `Butin ${criteria.groupSizeMin}–${criteria.groupSizeMax}`,
        );
    }
    if (criteria.monoClass) badges.push("Mono-classe");
    if (criteria.requiredClasses.length > 0) {
        badges.push(`Classes requises : ${criteria.requiredClasses.join(", ")}`);
    }
    if (criteria.forbiddenClasses.length > 0) {
        badges.push(`Classes interdites : ${criteria.forbiddenClasses.join(", ")}`);
    }
    if (criteria.classComposition.length > 0) {
        badges.push(
            `Composition : ${criteria.classComposition.map((entry) => `${entry.count} ${entry.classe}`).join(", ")}`,
        );
    }
    if (criteria.maxTurns !== null) {
        badges.push(
            `≤ ${criteria.maxTurns} tour${criteria.maxTurns > 1 ? "s" : ""}${
                criteria.turnsScope === "BOSS_ROOM" ? " (salle du boss)" : ""
            }`,
        );
    }
    if (criteria.maxLevel !== null) badges.push(`Niv. max ${criteria.maxLevel}`);
    if (criteria.items.length > 0) {
        badges.push(`${criteria.items.length} item${criteria.items.length > 1 ? "s" : ""}/panoplie${criteria.items.length > 1 ? "s" : ""}`);
    }
    return badges;
}
