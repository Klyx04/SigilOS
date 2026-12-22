/**
 * Restructuration éditoriale du guide Rush Sylvestre (audit du 22/12/2026) :
 * fusions Eliocalypse / Ocre / Six sur six, renommages, chapitres lisibles,
 * déplacement de `1484-1486` et création des deux blocs vides de fin.
 * Le plan est pur ; on vérifie le résultat simulé puis l'idempotence.
 */
import { describe, expect, it } from "vitest";
import {
  planRushSylvestreStructureFix,
  type RushStructureBlock,
  type RushStructurePlan,
  type RushStructureSequence,
} from "@/lib/rush-sylvestre-structure-fix";

function makeBlock(
  id: string,
  title: string,
  order: number,
  qids: number[] | Array<number[]> = [],
  overrides: Partial<RushStructureBlock> = {}
): RushStructureBlock {
  const groups: number[][] =
    qids.length === 0
      ? []
      : Array.isArray(qids[0])
        ? (qids as number[][])
        : (qids as number[]).map((qid) => [qid]);
  const sequences: RushStructureSequence[] = groups.map((group, index) => ({
    id: `${id}-s${index}`,
    order: index,
    questDbIds: group,
  }));
  return {
    id,
    title,
    order,
    chapter: 1,
    chapterLabel: "Route Sylvestre — partie 1",
    description: "Description historique",
    type: "QUETE_SERIE",
    dofusId: null,
    tips: null,
    sequences,
    children: [],
    ...overrides,
  };
}

function buildGuide(): RushStructureBlock[] {
  return [
    makeBlock("intro", "Introduction", 0),
    makeBlock("incarnam", "Incarnam", 1, [2502]),
    makeBlock("astrub", "Astrub", 2, [1958, 1959, 1960]),
    makeBlock("prereq-prim", "Les prérequis des Dofus Primordiaux", 3, [900]),
    makeBlock("veilleurs", "Route Dofus des Veilleurs", 4, [[1317], [1484, 1485, 1486]], {
      dofusId: "des_veilleurs",
      type: "DOFUS",
      tips: "Conseil Veilleurs",
    }),
    makeBlock("align1", "Alignement - Partie 1/4", 5, [1]),
    makeBlock("emeraude", "Route Dofus Emeraude", 6, [200], { dofusId: "emeraude", type: "DOFUS" }),
    makeBlock("pourpre", "Route  Dofus Pourpre", 7, [210], { dofusId: "pourpre", type: "DOFUS" }),
    makeBlock("align2", "Alignement - Partie 2/4", 8, [2]),
    makeBlock("turquoise", "Route  Dofus Turquoise", 9, [220], {
      dofusId: "turquoise",
      type: "DOFUS",
    }),
    makeBlock("align3", "Alignement - Partie 3/4", 10, [3]),
    makeBlock("ebene", "Route Dofus Ébène", 11, [230], { dofusId: "ebene", type: "DOFUS" }),
    makeBlock("align4", "Alignement - Partie 4/4", 12, [4]),
    makeBlock("ordres", "Les quêtes d'Ordres", 13, [5]),
    makeBlock("ivoire", "Route Dofus Ivoire", 14, [240], { dofusId: "ivoire", type: "DOFUS" }),
    makeBlock("ocre-obtention", "Obtention Dofus Ocre", 15, [439], {
      type: "DOFUS",
      children: [{ id: "child-ocre", title: "Obtention Dofus Ocre", position: 0.5, order: 0 }],
    }),
    makeBlock("ocre-ambre", "Ocre d'Ambre", 16, [440, 441], {
      dofusId: "ocre",
      type: "DOFUS",
      tips: "Conseil Ocre",
      children: [{ id: "child-ambre", title: "Bannière Ocre", position: 9999, order: 0 }],
    }),
    makeBlock("quatre-six", "Succès Quatre sur six", 17, [6]),
    makeBlock("frigost", "Quêtes nécessaires Frigost", 18, [650]),
    makeBlock("pandala", "Pandala", 19, [700], { dofusId: "domakuro" }),
    makeBlock("silvosse", "Début Quêtes de Silvosse", 20, [800]),
    makeBlock("elio-res-1", "Prérequis des 4 Séries Eliocalypse", 21, [2122, 2123, 2124], {
      tips: "Conseil Résonance",
    }),
    makeBlock("elio-res-2", "Succès Eliocalypse : Résonance", 22, [2125], {
      tips: "Conseil Résonance 2",
    }),
    makeBlock("elio-res-3", "Les quatres cavaliers", 23, [2126]),
    makeBlock("elio-rav-1", "Zone Ravageurs - Cauchemar", 24, [2130]),
    makeBlock("elio-rav-2", "Ravageurs", 25, [2131, 2132], { tips: "Conseil Ravagés" }),
    makeBlock("archipel", "Archipel de Valonia", 26, [9000]),
    makeBlock("elio-cav-1", "Zone Servitude 1ère quête", 27, [2140, 2141]),
    makeBlock("elio-cav-2", "Zone Servitude Suite et Fin", 28, [2142]),
    makeBlock("elio-guerre-1", "Zone Guerre + 4 Cava Fin Cauchemar", 29, [2136, 2137]),
    makeBlock("elio-guerre-2", "Zone Guerre", 30, [2138]),
    makeBlock("six-1", "Prérequis Six sur Six", 31, [2048, 2049, 2050]),
    makeBlock("six-2", "Six sur six", 32, [2150]),
    makeBlock("sylvestre", "Fin du Sylvestre et Obtention du Graal !", 33, [2488], {
      dofusId: "sylvestre",
      type: "DOFUS",
    }),
  ];
}

function applyStructure(
  blocks: readonly RushStructureBlock[],
  plan: RushStructurePlan
): RushStructureBlock[] {
  const byId = new Map<string, RushStructureBlock>(
    blocks.map((block) => [
      block.id,
      {
        ...block,
        sequences: block.sequences.map((sequence) => ({ ...sequence })),
        children: (block.children ?? []).map((child) => ({ ...child })),
      },
    ])
  );
  for (const update of plan.blockUpdates) {
    const block = byId.get(update.id)!;
    Object.assign(block, update.data);
  }
  for (const create of plan.blockCreates) {
    byId.set(`created-${create.key}`, {
      id: `created-${create.key}`,
      title: create.title,
      order: create.order,
      chapter: create.chapter,
      chapterLabel: create.chapterLabel,
      description: create.description,
      type: create.type,
      dofusId: create.dofusId,
      tips: create.tips,
      sequences: [],
      children: [],
    });
  }
  const sequenceById = new Map<string, RushStructureSequence>();
  for (const block of byId.values()) {
    for (const sequence of block.sequences) sequenceById.set(sequence.id, sequence);
  }
  for (const move of plan.sequenceMoves) {
    const source = byId.get(move.fromMilestoneId)!;
    source.sequences = source.sequences.filter((sequence) => sequence.id !== move.sequenceId);
    const target = byId.get(move.toMilestoneId)!;
    const sequence = sequenceById.get(move.sequenceId)!;
    target.sequences = [...target.sequences, { ...sequence, order: move.order }];
  }
  for (const update of plan.sequenceOrderUpdates) {
    const block = byId.get(update.milestoneId)!;
    const sequence = block.sequences.find((candidate) => candidate.id === update.sequenceId)!;
    sequence.order = update.order;
  }
  for (const move of plan.childMoves) {
    const source = byId.get(move.fromMilestoneId)!;
    const target = byId.get(move.toMilestoneId)!;
    const child = (source.children ?? []).find((candidate) => candidate.id === move.childId);
    source.children = (source.children ?? []).filter((candidate) => candidate.id !== move.childId);
    target.children = [
      ...(target.children ?? []),
      {
        ...(child ?? { id: move.childId, title: move.childTitle }),
        position: move.position,
        order: move.order,
      },
    ];
  }
  for (const deletion of plan.blockDeletes) byId.delete(deletion.id);
  return [...byId.values()]
    .map((block) => ({
      ...block,
      sequences: [...block.sequences].sort((a, b) => a.order - b.order),
    }))
    .sort((a, b) => a.order - b.order);
}

describe("planRushSylvestreStructureFix — restructuration du guide Rush", () => {
  it("fusionne, renomme, range en 29 blocs et crée les deux blocs vides de fin", () => {
    const plan = planRushSylvestreStructureFix({ blocks: buildGuide() });
    expect(plan.issues).toEqual([]);
    expect(plan.blockCreates.map((block) => block.title)).toEqual([
      "Fin du Rush Sylvestre !",
      "En attendant la suite ...",
    ]);

    const result = applyStructure(buildGuide(), plan);
    expect(result).toHaveLength(29);
    expect(result.map((block) => block.order)).toEqual(
      Array.from({ length: 29 }, (_, index) => index)
    );

    // Blocs fusionnés/rattachés.
    const byTitle = new Map(result.map((block) => [block.title, block]));
    for (const title of [
      "Départ Incarnam",
      "Prérequis Dofus primordiaux",
      "Prérequis Ivoire & Ébène",
      "Dofus Émeraude",
      "Dofus Pourpre",
      "Dofus Turquoise",
      "Dofus Ébène",
      "Dofus Ivoire",
      "Dofus Ocre — Ocre d'Ambre",
      "Quatre sur six",
      "Frigost — prérequis",
      "Silvosse — début",
      "Eliocalypse : Résonance & prérequis",
      "Eliocalypse : Ravagés & Cauchemar",
      "Eliocalypse : les 4 Cavaliers",
      "Eliocalypse : Zone Guerre & fin du Cauchemar",
      "Six sur six",
      "Dofus Sylvestre — obtention",
      "Fin du Rush Sylvestre !",
      "En attendant la suite ...",
    ]) {
      expect(byTitle.has(title), `bloc cible manquant : ${title}`).toBe(true);
    }
    expect([...byTitle.keys()].some((title) => title.startsWith("Route "))).toBe(false);
    expect([...byTitle.values()].every((block) => block.description === null)).toBe(true);

    // Chapitres lisibles (plus de « Route Sylvestre — partie 1..6 »).
    expect(byTitle.get("Départ Incarnam")?.chapterLabel).toBe("Départ et bases");
    expect(byTitle.get("Dofus Émeraude")?.chapterLabel).toBe(
      "Dofus primordiaux — Émeraude, Pourpre, Turquoise"
    );
    expect(byTitle.get("Dofus Ébène")?.chapterLabel).toBe(
      "Dofus primordiaux — Ébène, Ivoire, Ocre"
    );
    expect(byTitle.get("Frigost — prérequis")?.chapterLabel).toBe(
      "Prérequis du Sylvestre & Eliocalypse"
    );
    expect(byTitle.get("Eliocalypse : les 4 Cavaliers")?.chapterLabel).toBe(
      "Eliocalypse & Cauchemar"
    );
    expect(byTitle.get("Dofus Sylvestre — obtention")?.chapterLabel).toBe(
      "Obtention du Dofus Sylvestre"
    );
    expect(
      [...byTitle.values()].some((block) => block.chapterLabel.includes("Route Sylvestre"))
    ).toBe(false);

    // D'un monde à l'autre (1484-1486) quitte les Veilleurs pour les prérequis primordiaux.
    const prereqPrim = byTitle.get("Prérequis Dofus primordiaux")!;
    const primQids = prereqPrim.sequences.flatMap((sequence) => sequence.questDbIds);
    expect(primQids).toEqual([900, 1484, 1485, 1486]);
    const ivoireEbene = byTitle.get("Prérequis Ivoire & Ébène")!;
    expect(ivoireEbene.sequences.flatMap((sequence) => sequence.questDbIds)).toEqual([1317]);
    expect(ivoireEbene.dofusId).toBeNull();
    expect(ivoireEbene.tips).toBe("Conseil Veilleurs");

    // Ocre : fusion, 439 en tête, conseils fusionnés, sous-blocs conservés à la fin.
    const ocre = byTitle.get("Dofus Ocre — Ocre d'Ambre")!;
    expect(ocre.sequences.flatMap((sequence) => sequence.questDbIds)).toEqual([439, 440, 441]);
    expect(ocre.tips).toBe("Conseil Ocre");
    expect(ocre.children?.map((child) => child.id)).toEqual(["child-ambre", "child-ocre"]);
    expect(ocre.children?.find((child) => child.id === "child-ocre")).toMatchObject({
      title: "Obtention Dofus Ocre",
      position: 9999,
      order: 1,
    });

    // Eliocalypse : fusions complètes.
    const resonance = byTitle.get("Eliocalypse : Résonance & prérequis")!;
    expect(resonance.dofusId).toBeNull();
    expect(resonance.sequences).toHaveLength(5);
    expect(resonance.tips).toContain("Conseil Résonance");
    expect(resonance.tips).toContain("Conseil Résonance 2");
    const ravages = byTitle.get("Eliocalypse : Ravagés & Cauchemar")!;
    expect(ravages.dofusId).toBe("du_cauchemar");
    expect(ravages.sequences).toHaveLength(3);
    const cavaliers = byTitle.get("Eliocalypse : les 4 Cavaliers")!;
    expect(cavaliers.sequences).toHaveLength(3);
    const guerre = byTitle.get("Eliocalypse : Zone Guerre & fin du Cauchemar")!;
    expect(guerre.dofusId).toBe("du_cauchemar");
    expect(guerre.sequences).toHaveLength(3);

    // Six sur six : 2150 rejoint 2048-2050.
    const six = byTitle.get("Six sur six")!;
    expect(six.sequences.flatMap((sequence) => sequence.questDbIds).sort()).toEqual([
      2048, 2049, 2050, 2150,
    ]);
  });

  it("est idempotent : un second passage ne produit aucune correction", () => {
    const first = planRushSylvestreStructureFix({ blocks: buildGuide() });
    expect(first.issues).toEqual([]);
    const nextBlocks = applyStructure(buildGuide(), first);
    const second = planRushSylvestreStructureFix({ blocks: nextBlocks });
    expect(second.issues).toEqual([]);
    expect(second.noop).toBe(true);
    expect(second.blockUpdates).toEqual([]);
    expect(second.blockDeletes).toEqual([]);
    expect(second.blockCreates).toEqual([]);
    expect(second.sequenceMoves).toEqual([]);
    expect(second.sequenceOrderUpdates).toEqual([]);
    expect(second.childMoves).toEqual([]);
  });

  it("signale un bloc inconnu et ne l'efface jamais silencieusement", () => {
    const plan = planRushSylvestreStructureFix({
      blocks: [makeBlock("mystere", "Bloc mystère", 0, [1])],
    });
    expect(plan.issues.some((issue) => issue.includes("Bloc inconnu"))).toBe(true);
    expect(plan.noop).toBe(false);
    expect(plan.blockDeletes).toEqual([]);
  });

  it("refuse de perdre des séquences si le bloc cible d'un déplacement manque", () => {
    const blocks = buildGuide().filter((block) => block.title !== "Les prérequis des Dofus Primordiaux");
    const plan = planRushSylvestreStructureFix({ blocks });
    expect(plan.issues.some((issue) => issue.includes("Prérequis Dofus primordiaux"))).toBe(true);
  });
});
