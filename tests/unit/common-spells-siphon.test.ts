/**
 * Sorts communs complets — gardes du siphon (normalisation pure, JSON généré, zéro réseau).
 *
 * Fixtures réalistes (forme exacte des réponses DofusDB `/spells` + `/spell-levels`, sans
 * réseau) : on vérifie les grades, les jets normaux/critiques, la poussée, l'absence de jets
 * inventés et le fail-closed. On verrouille aussi le fichier généré versionné.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    COMMON_SPELL_SOURCES,
    normalizeCommonSpellsFromDofusDb,
    parseCommonSpellsFile,
    type CommonSpellDamage,
} from "@/lib/common-spells-siphon";
import { COMMON_SPELLS } from "@/lib/common-spells";

const codeOf = (p: string) =>
    readFileSync(p, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function effect(overrides: Record<string, unknown>) {
    return {
        effectElement: -1,
        diceNum: 0,
        diceSide: 0,
        value: 0,
        zoneDescr: { shape: 80, param1: 1, damageDecreaseStepPercent: 10, maxDamageDecreaseApplyCount: 4 },
        ...overrides,
    };
}

function level(overrides: Record<string, unknown>) {
    return {
        grade: 1,
        minPlayerLevel: 1,
        apCost: 2,
        minRange: 1,
        range: 6,
        criticalHitProbability: 5,
        maxCastPerTurn: 2,
        maxCastPerTarget: 1,
        minCastInterval: 0,
        castInLine: false,
        castInDiagonal: false,
        castTestLos: true,
        previewZones: [],
        effects: [],
        criticalEffect: [],
        ...overrides,
    };
}

/** Jeu réaliste minimal couvrant les 9 sorts officiels (dont 1 multi-grades, 1 multi-éléments). */
function buildFixtures() {
    const spells: any[] = [];
    const levels: any[] = [];
    let levelId = 1000;

    for (const source of COMMON_SPELL_SOURCES) {
        const levelsForSpell: any[] = [];
        const push = (lv: any) => {
            const id = levelId++;
            levelsForSpell.push(id);
            levels.push({ id, spellId: source.officialId, ...lv });
        };

        if (source.officialId === 350) {
            // Flamiche : « meilleur élément » (effet 2822), 2 grades, jets + critiques.
            push(level({
                grade: 1,
                minPlayerLevel: 97,
                range: 6,
                effects: [effect({ effectId: 2822, diceNum: 6, diceSide: 8 })],
                criticalEffect: [effect({ effectId: 2822, diceNum: 9, diceSide: 11 })],
            }));
            push(level({
                grade: 2,
                minPlayerLevel: 164,
                range: 8,
                effects: [effect({ effectId: 2822, diceNum: 8, diceSide: 10 })],
                criticalEffect: [effect({ effectId: 2822, diceNum: 11, diceSide: 13 })],
            }));
        } else if (source.officialId === 368) {
            // Libération : repousse de 2 (effet 5), aucune ligne de dégâts.
            push(level({
                grade: 1,
                minPlayerLevel: 1,
                apCost: 3,
                minRange: 0,
                range: 0,
                criticalHitProbability: 0,
                maxCastPerTurn: 1,
                minCastInterval: 2,
                castTestLos: false,
                effects: [effect({ effectId: 5, diceNum: 2 })],
            }));
        } else if (source.officialId === 364) {
            // Boomerang Perfide : 4 éléments alternatifs + critiques.
            const elements = [
                { effectId: 92, effectElement: 1 },
                { effectId: 94, effectElement: 2 },
                { effectId: 91, effectElement: 3 },
                { effectId: 93, effectElement: 4 },
            ];
            push(level({
                grade: 1,
                minPlayerLevel: 100,
                effects: elements.map((e) => effect({ ...e, diceNum: 21, diceSide: 23 })),
                criticalEffect: elements.map((e) => effect({ ...e, diceNum: 25, diceSide: 28 })),
            }));
        } else if (source.officialId === 293) {
            // Marteau de Moon : une ligne de dégâts, pas de jet critique dans la source.
            push(level({
                grade: 1,
                minPlayerLevel: 1,
                range: 8,
                criticalHitProbability: 0,
                effects: [effect({ effectId: 100, effectElement: 0, diceNum: 31, diceSide: 35 })],
            }));
        } else {
            // Sort utilitaire (invocation, état, buff) : aucune ligne de dégâts inventée.
            push(level({
                grade: 1,
                minPlayerLevel: source.officialId === 3506 ? 30 : 1,
                range: 3,
                criticalHitProbability: 0,
                effects: [effect({ effectId: 181, diceNum: 1, diceSide: 1 })],
            }));
        }

        // Cas réel DofusDB : description vide côté langues (seul `id` de texte est renseigné).
        const emptyDescription = source.officialId === 6708 || source.officialId === 293;

        spells.push({
            id: source.officialId,
            name: { id: `name-${source.officialId}`, fr: source.label },
            description: emptyDescription
                ? { id: `${600000 + source.officialId}`, fr: "", en: "", de: "", es: "", pt: "" }
                : { id: `desc-${source.officialId}`, fr: `Description officielle de ${source.label}.` },
            iconId: 10000 + source.officialId,
            img: `https://api.dofusdb.fr/img/spells/sort_${10000 + source.officialId}.png`,
            spellLevels: levelsForSpell,
        });
    }

    return { spells, levels };
}

describe("siphon des sorts communs — normalisation pure", () => {
    it("normalise les 9 sorts officiels avec leurs ids locaux stables et toutes leurs données", () => {
        const { spells, levels } = buildFixtures();
        const normalized = normalizeCommonSpellsFromDofusDb(spells, levels);

        expect(normalized.map((s) => s.id)).toEqual(COMMON_SPELL_SOURCES.map((s) => s.localId));
        expect(normalized.map((s) => s.dofusdbId)).toEqual(COMMON_SPELL_SOURCES.map((s) => s.officialId));
        expect(normalized.map((s) => s.name)).toEqual(COMMON_SPELL_SOURCES.map((s) => s.label));
        for (const spell of normalized) {
            expect(spell.id).toBeGreaterThanOrEqual(99000);
            expect(spell.grades?.length ?? 0).toBeGreaterThanOrEqual(1);
            expect(spell.imageUrl).toMatch(/^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/);
            expect(spell.isVariant).toBe(false);
        }

        const flamiche = normalized.find((s) => s.dofusdbId === 350)!;
        expect(flamiche.grades).toHaveLength(2);
        // Grade par défaut = plus haut grade accessible niv. 200.
        expect(flamiche.grade).toBe(2);
        expect(flamiche.damages).toEqual([expect.objectContaining({ min: 8, max: 10 })]);
        expect(flamiche.critDamages).toEqual([expect.objectContaining({ min: 11, max: 13 })]);
        expect(flamiche.grades?.[0]).toMatchObject({
            grade: 1,
            minPlayerLevel: 97,
            maxRange: 6,
            damages: [expect.objectContaining({ min: 6, max: 8 })],
            critDamages: [expect.objectContaining({ min: 9, max: 11 })],
        });
        expect(flamiche.grades?.[1].damages[0]).toMatchObject({ min: 8, max: 10 });
        expect(flamiche.grades?.[1].critDamages?.[0]).toMatchObject({ min: 11, max: 13 });
    });

    it("conserve les lignes multi-éléments, les jets critiques et les poussées de la source", () => {
        const { spells, levels } = buildFixtures();
        const normalized = normalizeCommonSpellsFromDofusDb(spells, levels);

        const boomerang = normalized.find((s) => s.dofusdbId === 364)!;
        expect(boomerang.damages.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.damages.every((d) => d.min === 21 && d.max === 23)).toBe(true);
        expect(boomerang.critDamages?.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.critDamages?.every((d) => d.min === 25 && d.max === 28)).toBe(true);

        const liberation = normalized.find((s) => s.dofusdbId === 368)!;
        expect(liberation.damages).toEqual([]);
        expect(liberation.critDamages).toBeUndefined();
        expect(liberation.effectDetails?.[0]).toMatchObject({ label: "Repousse de 2", pushDistance: 2 });

        const marteau = normalized.find((s) => s.dofusdbId === 293)!;
        expect(marteau.damages).toHaveLength(1);
        expect(marteau.critDamages).toBeUndefined();
        // Description officielle vide ⇒ absente (`id` de texte DofusDB jamais promu en texte).
        expect(marteau.description).toBeUndefined();
        expect(normalized.find((s) => s.dofusdbId === 6708)!.description).toBeUndefined();
    });

    it("n'invente aucun jet : un sort utilitaire reste sans dommages ni critiques", () => {
        const { spells, levels } = buildFixtures();
        const normalized = normalizeCommonSpellsFromDofusDb(spells, levels);
        for (const source of COMMON_SPELL_SOURCES) {
            if ([350, 293, 364].includes(source.officialId)) continue;
            const spell = normalized.find((s) => s.dofusdbId === source.officialId)!;
            for (const grade of spell.grades ?? []) {
                expect(grade.damages).toEqual([]);
                expect(grade.critDamages ?? []).toEqual([]);
            }
            expect(spell.damages).toEqual([]);
        }
    });

    it("échoue explicitement si un sort officiel manque ou n'a aucun grade", () => {
        const { spells, levels } = buildFixtures();
        expect(() =>
            normalizeCommonSpellsFromDofusDb(spells.filter((s) => s.id !== 350), levels),
        ).toThrow(/Flamiche.*350/);

        const spellsWithoutLevels = buildFixtures().spells;
        expect(() => normalizeCommonSpellsFromDofusDb(spellsWithoutLevels, [])).toThrow(/aucun grade/);
    });
});

describe("données générées `src/data/common-spells.json` — catalogue complet statique", () => {
    const rawFile = JSON.parse(readFileSync("src/data/common-spells.json", "utf8"));

    it("est valide au parseur fail-closed et couvre les 9 sorts officiels", () => {
        const parsed = parseCommonSpellsFile(rawFile);
        expect(parsed).toHaveLength(COMMON_SPELL_SOURCES.length);
        expect(parsed.map((s) => s.dofusdbId)).toEqual(COMMON_SPELL_SOURCES.map((s) => s.officialId));
        expect(parsed.map((s) => s.id)).toEqual(COMMON_SPELL_SOURCES.map((s) => s.localId));
        expect(parsed.map((s) => s.name)).not.toContain("Foudroiement");
        expect(rawFile.source).toContain("api.dofusdb.fr");
        expect(rawFile.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it("chaque sort a ≥ 1 grade, des icônes officielles et des jets cohérents avec la source", () => {
        for (const spell of COMMON_SPELLS as CommonSpellDamage[]) {
            expect(spell.grades?.length ?? 0).toBeGreaterThanOrEqual(1);
            expect(spell.dofusdbId).toBeGreaterThan(0);
            expect(spell.id).toBeGreaterThanOrEqual(99000);
            expect(spell.imageUrl).toMatch(/^https:\/\/api\.dofusdb\.fr\/img\/spells\/sort_\d+\.png$/);
            const grades = spell.grades ?? [];
            // Le grade par défaut est bien l'un des grades officiels, avec les mêmes attributs.
            const chosen = grades.find((g) => g.grade === spell.grade);
            expect(chosen, `${spell.name} : grade par défaut absent des grades`).toBeDefined();
            expect(spell.apCost).toBe(chosen!.apCost);
            expect(spell.maxRange).toBe(chosen!.maxRange);
            expect(spell.damages).toEqual(chosen!.damages);
            for (const grade of grades) {
                for (const dmg of [...grade.damages, ...(grade.critDamages ?? [])]) {
                    expect(Number.isFinite(dmg.min)).toBe(true);
                    expect(Number.isFinite(dmg.max)).toBe(true);
                    expect(dmg.min).toBeGreaterThan(0);
                    expect(dmg.max).toBeGreaterThanOrEqual(dmg.min);
                }
            }
            // Aucune description fantôme : soit absente (source vide), soit un vrai texte français.
            if (spell.description !== undefined) {
                expect(spell.description).toMatch(/\p{L}/u);
                expect(spell.description).not.toMatch(/^\d+$/);
            }
        }
    });

    it("porte tous les grades et les jets normaux + critiques des sorts offensifs", () => {
        const byId = new Map(COMMON_SPELLS.map((s) => [s.id, s] as const));
        const flamiche = byId.get(99001)!;
        expect(flamiche.grades?.map((g) => g.grade)).toEqual([1, 2]);
        expect(flamiche.grades?.[1].damages[0]).toMatchObject({ min: 8, max: 10 });
        expect(flamiche.grades?.[1].critDamages?.[0]).toMatchObject({ min: 11, max: 13 });

        const boomerang = byId.get(99008)!;
        expect(boomerang.grades?.length).toBeGreaterThanOrEqual(2);
        expect(boomerang.damages.map((d) => d.element)).toEqual(["terre", "feu", "eau", "air"]);
        expect(boomerang.critDamages?.length).toBe(4);

        // Sorts multi-grades : Libération, Cawotte/Chaferfu/Arakne, Maîtrise d'Arme, Nécronyx.
        expect(byId.get(99003)!.grades?.map((g) => g.grade)).toEqual([1, 2, 3]);
        expect(byId.get(99006)!.grades?.length).toBeGreaterThanOrEqual(2);
        expect(byId.get(99009)!.grades?.map((g) => g.grade)).toEqual([1, 2, 3]);
    });

    it("le loader client est pur : JSON statique, aucun fetch ni import serveur", () => {
        const src = codeOf("src/lib/common-spells.ts");
        expect(src).toContain('from "@/data/common-spells.json"');
        expect(src).toContain("parseCommonSpellsFile");
        expect(src).not.toMatch(/\bfetch\s*\(/);
        expect(src).not.toMatch(/dofusdbFetch/);
        // Seul un import de TYPE est toléré depuis le module serveur des grimoires.
        expect(src).toMatch(/import type \{[^}]*\} from "@\/lib\/class-spells-siphon";/);
        expect(src).not.toMatch(/\nimport\s+\{[^}]*\}\s+from\s+"@\/lib\/class-spells-siphon"/);
        expect(src).not.toContain('from "@/lib/prisma"');
        expect(src).not.toContain('from "@/lib/logger"');
        // Le fichier de normalisation partagé reste pur lui aussi.
        const siphon = codeOf("src/lib/common-spells-siphon.ts");
        expect(siphon).not.toMatch(/\bfetch\s*\(/);
        expect(siphon).not.toContain("dofusdbFetch");
    });
});
