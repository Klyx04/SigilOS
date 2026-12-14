import { describe, expect, it } from "vitest";
import {
    DOFUSDEX_COVERAGE_INDEX,
    type DofusCoverageIndexEntry,
} from "@/lib/dofusdex-index";
import {
    computeDofusCoverage,
    dofusCoverageQuestRefs,
    dofusCoverageQuestRefsByDofus,
    type DofusCoverageMilestone,
} from "@/lib/rush-dofus-coverage";

/**
 * Garde de la règle « carte Dofus = quêtes officielles, pas blocs taggés ».
 *
 * Fixture synthétique : les 13 Dofus à cœur complet mesurés dans le guide, une carte
 * partielle (Argenté) et un Dofus hors module (Réunification). Les cas Dorigami/Tacheté
 * verrouillent les trois anneaux et la coche « Obtenu ».
 */

const INDEX = DOFUSDEX_COVERAGE_INDEX;

const CARD_IDS = [
    "emeraude",
    "des_veilleurs",
    "pourpre",
    "domakuro",
    "dorigami",
    "turquoise",
    "ocre",
    "tachete",
    "ivoire",
    "ebene",
    "du_cauchemar",
    "dom_de_pin",
    "sylvestre",
] as const;

function entry(metaId: string): DofusCoverageIndexEntry {
    const found = INDEX.entries.find((item) => item.metaId === metaId);
    if (!found) throw new Error(`Dofus ${metaId} absent de l'index DofusDex`);
    return found;
}

function entryByName(name: string): DofusCoverageIndexEntry {
    const found = INDEX.entries.find((item) => item.name === name);
    if (!found) throw new Error(`Dofus ${name} absent de l'index DofusDex`);
    return found;
}

type BuiltFixture = {
    milestones: DofusCoverageMilestone[];
    seqIds: Map<string, string>;
};

function buildFixture(options: { halfArgenté?: boolean } = {}): BuiltFixture {
    const seqIds = new Map<string, string>();

    const makeSequence = (
        prefix: string,
        role: "core" | "linked" | "prerequisite",
        questId: number
    ) => {
        const id = `${prefix}:${role}:${questId}`;
        seqIds.set(id, id);
        return {
            id,
            subGuideRef: `Q${questId}`,
            subGuideName: `Quête ${questId}`,
            questDbIds: [questId],
            isSuccess: false,
        };
    };

    const makeMilestone = (
        title: string,
        order: number,
        entries: Array<{ entry: DofusCoverageIndexEntry; prefix: string }>
    ): DofusCoverageMilestone => {
        const sequences = [];
        for (const { entry: item, prefix } of entries) {
            for (const questId of item.coreQuestIds) {
                sequences.push(makeSequence(prefix, "core", questId));
            }
            for (const questId of item.linkedQuestIds) {
                sequences.push(makeSequence(prefix, "linked", questId));
            }
            for (const questId of item.prereqQuestIds) {
                sequences.push(makeSequence(prefix, "prerequisite", questId));
            }
        }
        return {
            id: `ms-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            title,
            order,
            chapterLabel: title,
            sequences,
        };
    };

    const milestones: DofusCoverageMilestone[] = [];
    milestones.push(
        makeMilestone("Pandala", 20, [
            { entry: entry("domakuro"), prefix: "domakuro" },
            { entry: entry("dorigami"), prefix: "dorigami" },
            { entry: entry("tachete"), prefix: "tachete" },
        ])
    );
    milestones.push(
        makeMilestone("Archipel de Valonia", 25, [
            { entry: entry("dom_de_pin"), prefix: "dom_de_pin" },
        ])
    );

    let order = 100;
    for (const metaId of CARD_IDS) {
        if (["domakuro", "dorigami", "tachete", "dom_de_pin"].includes(metaId)) continue;
        milestones.push(makeMilestone(entry(metaId).name, order, [{ entry: entry(metaId), prefix: metaId }]));
        order += 1;
    }

    // Dofus hors module : cœur complet, aucun `RUSH_DOFUS_META`.
    const reunification = entryByName("Réunification");
    milestones.push(
        makeMilestone("Réunification", 40, [{ entry: reunification, prefix: "reunification" }])
    );

    if (options.halfArgenté !== false) {
        const argente = entry("argente");
        const half = Math.max(1, Math.ceil(argente.coreQuestIds.length / 2));
        milestones.push({
            id: "ms-argente",
            title: "Astrub",
            order: 30,
            chapterLabel: "Astrub",
            sequences: argente.coreQuestIds.slice(0, half).map((questId) =>
                makeSequence("argente", "core", questId)
            ),
        });
    }

    return { milestones, seqIds };
}

function allCoreSequenceIds(fixture: BuiltFixture, metaId: string): string[] {
    return entry(metaId).coreQuestIds.map((questId) => {
        const id = fixture.seqIds.get(`${metaId}:core:${questId}`);
        if (!id) throw new Error(`Séquence cœur absente pour ${metaId}/${questId}`);
        return id;
    });
}

function allLinkedSequenceIds(fixture: BuiltFixture, metaId: string): string[] {
    return entry(metaId).linkedQuestIds.map((questId) => {
        const id = fixture.seqIds.get(`${metaId}:linked:${questId}`);
        if (!id) throw new Error(`Séquence liée absente pour ${metaId}/${questId}`);
        return id;
    });
}

function prereqSequenceIds(fixture: BuiltFixture, metaId: string): string[] {
    return entry(metaId).prereqQuestIds.map((questId) => {
        const id = fixture.seqIds.get(`${metaId}:prerequisite:${questId}`);
        if (!id) throw new Error(`Séquence prérequis absente pour ${metaId}/${questId}`);
        return id;
    });
}

describe("index DofusDex — rôles des quêtes", () => {
    it("Dorigami : 3 quêtes de cœur, 8 prérequis, aucun étape liée", () => {
        const dorigami = entry("dorigami");
        expect(dorigami.coreQuestIds).toEqual([2179, 2198, 2180]);
        expect(dorigami.linkedQuestIds).toEqual([]);
        expect(dorigami.prereqQuestIds).toHaveLength(8);
        expect(dorigami.coreAchievementIds).toEqual([3078]);
    });

    it("Tacheté : 3 quêtes de cœur + 2158 en étape liée, pas dans le cœur", () => {
        const tachete = entry("tachete");
        expect(tachete.coreQuestIds).toEqual([2200, 2201, 2202]);
        expect(tachete.linkedQuestIds).toEqual([2158]);
        expect(tachete.prereqQuestIds).toEqual([]);
    });

    it("Domakuro garde ses 8 quêtes de succès, sans absorber Dorigami/Tacheté", () => {
        expect(entry("domakuro").coreQuestIds).toHaveLength(8);
    });

    it("un Dofus hors module n'a pas de `metaId`", () => {
        expect(entryByName("Réunification").metaId).toBeNull();
    });
});

describe("cartes Dofus — périmètre et compteurs", () => {
    it("le guide synthétique produit exactement les 13 cartes à cœur complet", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        expect(result.cards.map((card) => card.id).sort()).toEqual([...CARD_IDS].sort());
    });

    it("Dorigami et Tacheté remontent depuis Pandala, sans découper le bloc", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        const dorigami = result.cards.find((card) => card.id === "dorigami");
        const tachete = result.cards.find((card) => card.id === "tachete");

        expect(dorigami).toMatchObject({
            core: { done: 0, present: 3, total: 3 },
            prereq: { done: 0, present: 8, total: 8 },
            firstBlockOrder: 20,
        });
        expect(dorigami?.blocks.map((block) => block.title)).toContain("Pandala");
        expect(tachete).toMatchObject({
            core: { done: 0, present: 3, total: 3 },
            linked: { done: 0, present: 1, total: 1 },
            firstBlockOrder: 20,
        });
        expect(tachete?.blocks.map((block) => block.title)).toContain("Pandala");
    });

    it("Dom de Pin remonte depuis Valonia, avec ses 16 quêtes de cœur", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        const domDePin = result.cards.find((card) => card.id === "dom_de_pin");
        expect(domDePin).toMatchObject({
            core: { done: 0, present: 16, total: 16 },
            firstBlockOrder: 25,
        });
        expect(domDePin?.blocks.map((block) => block.title)).toContain("Archipel de Valonia");
    });

    it("les gros blocs ne gonflent plus les compteurs : Domakuro 8, Cauchemar 39, Sylvestre 10", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        const byId = new Map(result.cards.map((card) => [card.id, card]));
        expect(byId.get("domakuro")?.core.total).toBe(8);
        expect(byId.get("du_cauchemar")?.core.total).toBe(39);
        expect(byId.get("du_cauchemar")?.linked.total).toBe(1);
        expect(byId.get("sylvestre")?.core.total).toBe(10);
        expect(byId.get("sylvestre")?.linked.total).toBe(1);
        expect(byId.get("pourpre")?.core.total).toBe(8);
        expect(byId.get("pourpre")?.linked.total).toBe(1);
        expect(byId.get("ocre")?.core.total).toBe(8);
        expect(byId.get("des_veilleurs")?.core.total).toBe(15);
    });

    it("une carte partielle reste dans « traversés », jamais dans les cartes principales", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        const argente = result.partial.find((card) => card.id === "argente");
        expect(argente).toBeDefined();
        expect(argente?.core.present).toBeLessThan(argente?.core.total ?? 0);
        expect(result.cards.some((card) => card.id === "argente")).toBe(false);
    });

    it("un cœur complet hors module reste inconnu, jamais affiché", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        expect(result.unknown.some((card) => card.label === "Réunification")).toBe(true);
        expect(result.cards.some((card) => card.label === "Réunification")).toBe(false);
    });
});

describe("coche « Obtenu » — cœur, étape liée, prérequis suivis", () => {
    it("Tacheté 3/3 sans 2158 : cœur plein, pas de coche", () => {
        const fixture = buildFixture();
        const coreIds = allCoreSequenceIds(fixture, "tachete");
        const result = computeDofusCoverage(fixture.milestones, coreIds, INDEX);
        const tachete = result.cards.find((card) => card.id === "tachete");
        expect(tachete).toMatchObject({
            core: { done: 3, present: 3, total: 3 },
            linked: { done: 0, present: 1, total: 1 },
            obtained: false,
        });
    });

    it("Tacheté 3/3 + 2158 : la coche s'allume", () => {
        const fixture = buildFixture();
        const done = [...allCoreSequenceIds(fixture, "tachete"), ...allLinkedSequenceIds(fixture, "tachete")];
        const result = computeDofusCoverage(fixture.milestones, done, INDEX);
        const tachete = result.cards.find((card) => card.id === "tachete");
        expect(tachete).toMatchObject({
            core: { done: 3, present: 3, total: 3 },
            linked: { done: 1, present: 1, total: 1 },
            obtained: true,
        });
    });

    it("Dorigami 3/3 avec 6/8 prérequis suivis : pas de coche (fail-closed)", () => {
        const fixture = buildFixture();
        const prereqs = prereqSequenceIds(fixture, "dorigami");
        const done = [...allCoreSequenceIds(fixture, "dorigami"), ...prereqs.slice(0, 6)];
        const result = computeDofusCoverage(fixture.milestones, done, INDEX);
        const dorigami = result.cards.find((card) => card.id === "dorigami");
        expect(dorigami).toMatchObject({
            core: { done: 3, present: 3, total: 3 },
            prereq: { done: 6, present: 8, total: 8 },
            obtained: false,
        });
    });

    it("Dorigami 3/3 + 8/8 prérequis : la coche s'allume", () => {
        const fixture = buildFixture();
        const done = [...allCoreSequenceIds(fixture, "dorigami"), ...prereqSequenceIds(fixture, "dorigami")];
        const result = computeDofusCoverage(fixture.milestones, done, INDEX);
        const dorigami = result.cards.find((card) => card.id === "dorigami");
        expect(dorigami).toMatchObject({
            core: { done: 3, present: 3, total: 3 },
            prereq: { done: 8, present: 8, total: 8 },
            obtained: true,
        });
    });

    it("une étape liée absente du guide ne bloque pas la coche Obtenu", () => {
        const fixture = buildFixture();
        const withoutLinked = fixture.milestones.map((milestone) => ({
            ...milestone,
            sequences: milestone.sequences.filter(
                (sequence) => !sequence.id.startsWith("tachete:linked:")
            ),
        }));
        const result = computeDofusCoverage(
            withoutLinked,
            allCoreSequenceIds(fixture, "tachete"),
            INDEX
        );
        const tachete = result.cards.find((card) => card.id === "tachete");
        expect(tachete).toMatchObject({
            core: { done: 3, present: 3, total: 3 },
            linked: { done: 0, present: 0, total: 1 },
            obtained: true,
        });
        expect(tachete?.missingLinkedQuestIds).toEqual([2158]);
    });

    it("un bandeau de séquence n'est pas une quête, même s'il porte un id", () => {
        const fixture = buildFixture();
        const banner: DofusCoverageMilestone = {
            id: "ms-banner",
            title: "Bandeau",
            order: 2,
            chapterLabel: "Bandeau",
            sequences: [
                {
                    id: "banner:2200",
                    subGuideRef: "B2200",
                    subGuideName: "Bandeau Tacheté",
                    questDbIds: [2200],
                    isSuccess: false,
                    activityTags: [{ type: "sequence_banner", kind: "combat_tactique" }],
                },
            ],
        };
        const result = computeDofusCoverage(
            [...fixture.milestones, banner],
            ["banner:2200"],
            INDEX
        );
        const tachete = result.cards.find((card) => card.id === "tachete");
        expect(tachete?.core.done).toBe(0);
    });

    it("un succès n'est pas une quête : le marquer ne remplit pas le cœur", () => {
        const fixture = buildFixture();
        const success: DofusCoverageMilestone = {
            id: "ms-succes",
            title: "Succès",
            order: 1,
            chapterLabel: "Succès",
            sequences: [
                {
                    id: "succes:2200",
                    subGuideRef: "S2200",
                    subGuideName: "Succès Tacheté",
                    questDbIds: [2200],
                    isSuccess: true,
                },
            ],
        };
        const result = computeDofusCoverage(
            [...fixture.milestones, success],
            ["succes:2200"],
            INDEX
        );
        const tachete = result.cards.find((card) => card.id === "tachete");
        expect(tachete?.core.done).toBe(0);
    });
});

describe("fiche Dofus — quêtes transversales", () => {
    it("Dorigami liste ses 3 quêtes de cœur et ses 8 prérequis depuis Pandala", () => {
        const fixture = buildFixture();
        const refs = dofusCoverageQuestRefs(fixture.milestones, entry("dorigami"));
        expect(refs).toHaveLength(11);
        expect(refs.filter((ref) => ref.role === "core")).toHaveLength(3);
        expect(refs.filter((ref) => ref.role === "prerequisite")).toHaveLength(8);
        expect(refs.every((ref) => ref.milestoneId === "ms-pandala")).toBe(true);
    });

    it("Tacheté liste 3 quêtes de cœur et 2158 en étape liée", () => {
        const fixture = buildFixture();
        const refs = dofusCoverageQuestRefs(fixture.milestones, entry("tachete"));
        expect(refs).toHaveLength(4);
        expect(refs.filter((ref) => ref.role === "core")).toHaveLength(3);
        expect(refs.find((ref) => ref.role === "linked")?.questDbIds).toEqual([2158]);
    });

    it("l'index par Dofus couvre les cartes principales et les traversées", () => {
        const fixture = buildFixture();
        const result = computeDofusCoverage(fixture.milestones, [], INDEX);
        const byDofus = dofusCoverageQuestRefsByDofus(
            fixture.milestones,
            INDEX,
            [...result.cards, ...result.partial]
        );
        expect(Object.keys(byDofus)).toContain("dorigami");
        expect(Object.keys(byDofus)).toContain("tachete");
        expect(Object.keys(byDofus)).toContain("argente");
    });
});
