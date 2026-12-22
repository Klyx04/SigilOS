/**
 * Plan de correction du guide Rush Sylvestre (audit du 22/12/2026).
 * Le plan est pur : on construit une copie synthétique du guide, on vérifie les
 * compteurs/arêtes clés, puis on rejoue le plan sur le résultat pour prouver
 * l'idempotence (aucune écriture au second passage).
 */
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import auditRaw from "@/data/rush-sylvestre-audit-fix.json";
import {
  planRushSylvestreAuditFix,
  type RushAuditBlock,
  type RushAuditSequence,
  type RushAuditTag,
  type RushSylvestreAuditPlan,
} from "@/lib/rush-sylvestre-audit-fix";
import { resolvePendingSequenceIds } from "@/lib/rush-added-quests-fix";

type AuditShape = {
  removedQuestDbIds: number[];
  duplicateKeepBlocks: Array<{ questDbId: number; keepBlockTitle: string }>;
  prereqRemovals: Array<[number, number]>;
  prereqAdditions: Array<[number, number]>;
  insertions: Array<{ block: string; anchor: number | null; questIds: number[] }>;
  additions: Array<{
    questDbId: number;
    name: string;
    block: string | null;
    prereqs: number[];
    classReq: string | null;
    success: { id: string; name: string; iconId: number } | null;
  }>;
};
const AUDIT = auditRaw as unknown as AuditShape;

const NAMES: Record<number, string> = {
  158: "Ça est frugal, une fois",
  231: "Le nouveau monde",
  650: "L'essentiel est dans Lac Gelé",
  1317: "Malédiction !",
  1327: "Le givre des révélations",
  1423: "Protéger et sévir",
  1462: "La magicienne des marécages",
  1530: "La cité de l'indicible mal",
  1613: "Crise d'identité",
  1781: "Le Dofus et l'alchimiste",
  1849: "Il a fui, il a tout compris",
  1859: "Faire le mort",
  1958: "Les principes d'Archie m'aident",
  1959: "On marche sur des œufs",
  1960: "Ça sent le gaz",
  2009: "Conseil de classe",
  1962: "Balade en forêt",
  1991: "Légende d'automne",
  2048: "Dans la gueule du dragon",
  2050: "La fin... ou le commencement",
  2122: "Les quatre volontés",
  2132: "Mort et renouveau",
  2136: "L'avis de la Mort",
  2150: "À la croisée des mondes",
  2488: "Qui nous protège du Protecteur ?",
  2424: "Le poids de son regard",
  2470: "La routine anodine du chevalier citadin",
  1510: "Espionnage industriel",
  589: "Bricole Girl",
  590: "Promenons-nous dans les bois",
  591: "Les chasseurs",
  592: "Il préfère la mort en mer",
  593: "Chauffage à moindre frais",
  594: "À la recherche de Dan Lavy",
  595: "À qui profite le boufmouth",
  651: "Les rescapés de Frigost",
};

function nameOf(qid: number): string {
  return NAMES[qid] ?? AUDIT.additions.find((a) => a.questDbId === qid)?.name ?? `Quête ${qid}`;
}

function seq(
  block: string,
  qid: number,
  order: number,
  tags: RushAuditTag[] = [],
  id = `${block}-${qid}-${order}`,
  name = nameOf(qid)
): RushAuditSequence {
  return {
    id,
    milestoneId: `m-${block}`,
    order,
    subGuideName: name,
    subGuideRef: name,
    questDbIds: [qid],
    activityTags: tags,
    mapPositions: [],
    classReq: null,
  };
}

function buildFixture(): RushAuditBlock[] {
  const needed = new Set<number>([
    2502, 650, 1317, 1849, 2150, 1781, 231, 2136, 1958, 1959, 2470, 1960, 1991, 1510, 2050,
    2048, 1962, 2424, 2122, 650, 718,
  ]);
  for (const id of AUDIT.removedQuestDbIds) needed.add(id);
  for (const rule of AUDIT.duplicateKeepBlocks) needed.add(rule.questDbId);
  for (const [dependent, target] of AUDIT.prereqRemovals) {
    needed.add(dependent);
    needed.add(target);
  }
  for (const [dependent, target] of AUDIT.prereqAdditions) {
    needed.add(dependent);
    needed.add(target);
  }
  for (const insertion of AUDIT.insertions) {
    if (insertion.anchor != null) needed.add(insertion.anchor);
    for (const qid of insertion.questIds) needed.add(qid);
  }
  for (const addition of AUDIT.additions) {
    needed.add(addition.questDbId);
    for (const prereq of addition.prereqs) needed.add(prereq);
  }

  const placed = new Set<number>();
  const blocks: RushAuditBlock[] = [];
  const makeBlock = (title: string, qids: number[], tagsByQid: Record<number, RushAuditTag[]> = {}) => {
    const sequences = qids.map((qid, index) => seq(title, qid, index, tagsByQid[qid] ?? []));
    for (const qid of qids) placed.add(qid);
    blocks.push({ id: `m-${title}`, title, sequences });
  };

  makeBlock("Incarnam", [2502]);
  makeBlock("Astrub", [1958, 1959, 2470, 1960, 1991, 1962]);
  makeBlock(
    "Dofus des Veilleurs",
    [
      1317, 1849, 1510, 1530, 612, 613, 614, 649, 589, 650, 577, 578, 628, 629, 579,
    ],
    {
      1317: [{ type: "prereq_text", name: "Faire le mort" }],
      1849: [{ type: "prereq_text", name: "Crise d'identité" }],
      1510: [],
    }
  );
  makeBlock("Six sur six", [2050]);
  makeBlock("Ravageurs", [2424]);
  makeBlock("Dofus Ébène", [2424], {});
  // Doublon 2424 dans un autre bloc : le garder dans Ravageurs uniquement.
  blocks[blocks.length - 1].sequences[0].id = "ebene-2424-dup";
  makeBlock("Les quatres cavaliers", [2122]);
  makeBlock("Zone Guerre", [2122, 2136], {
    2136: [{ type: "prereq_text", name: "Les quatre volontés" }],
  });
  blocks[blocks.length - 1].sequences[0].id = "zone-guerre-2122-dup";
  makeBlock("Frigost", [590, 591, 592, 593, 594, 595]);
  blocks.push({
    id: "m-Pre",
    title: "Prérequis",
    sequences: [seq("Prérequis", 1962, 0, [], "pre-1962-dup")],
  });
  makeBlock("Base", [231, 1781, 2150, 2048], {
    231: [{ type: "prereq_text", name: "La magicienne des marécages" }],
    1781: [{ type: "prereq_text", name: "Protéger et sévir" }],
    2150: [{ type: "prereq_text", name: "Ça est frugal, une fois" }],
  });
  // Les quêtes supprimées hors Veilleurs et cibles restantes dans un bloc générique.
  const additionQids = new Set(AUDIT.additions.map((addition) => addition.questDbId));
  const rest = [...needed].filter(
    (qid) => !placed.has(qid) && qid !== 2424 && qid !== 2122 && !additionQids.has(qid)
  );
  makeBlock("Reste", rest);
  return blocks;
}

function applyPlan(
  blocks: readonly RushAuditBlock[],
  plan: RushSylvestreAuditPlan
): RushAuditBlock[] {
  const removed = new Set(plan.removals.map((r) => r.sequenceId));
  const createdIds = new Map(plan.creates.map((c) => [c.questDbId, `created-${c.questDbId}`]));
  const updates = new Map(plan.updates.map((u) => [u.id, u]));
  return blocks.map((block) => {
    const sequences: RushAuditSequence[] = [];
    for (const current of block.sequences) {
      if (removed.has(current.id)) continue;
      const update = updates.get(current.id);
      const next: RushAuditSequence = { ...current };
      if (update?.data.order !== undefined) next.order = update.data.order;
      if (update?.data.activityTags !== undefined) {
        next.activityTags = resolvePendingSequenceIds(update.data.activityTags, createdIds);
      }
      sequences.push(next);
    }
    for (const create of plan.creates.filter((c) => c.data.milestoneId === block.id)) {
      sequences.push({
        id: `created-${create.questDbId}`,
        milestoneId: block.id,
        order: create.order,
        subGuideName: create.name,
        subGuideRef: create.data.subGuideRef,
        questDbIds: create.data.questDbIds,
        classReq: create.data.classReq,
        mapPositions: create.data.mapPositions,
        activityTags: resolvePendingSequenceIds(create.data.activityTags, createdIds),
      });
    }
    sequences.sort((a, b) => a.order - b.order);
    return { ...block, sequences };
  });
}

function tagsOfQid(blocks: readonly RushAuditBlock[], qid: number): RushAuditTag[] {
  for (const block of blocks) {
    for (const sequence of block.sequences) {
      if (sequence.questDbIds.includes(qid)) {
        return Array.isArray(sequence.activityTags)
          ? (sequence.activityTags as RushAuditTag[])
          : [];
      }
    }
  }
  throw new Error(`Quête ${qid} absente`);
}

describe("planRushSylvestreAuditFix — audit exhaustif du guide Rush Sylvestre", () => {
  it("ajoute 2 quêtes (2566 + 651), retire 21 quêtes non nécessaires + 3 doublons, sans anomalie", () => {
    const plan = planRushSylvestreAuditFix({ blocks: buildFixture() });
    expect(plan.issues).toEqual([]);
    expect(plan.removals).toHaveLength(24);
    expect(plan.removals.filter((r) => r.reason === "unnecessary")).toHaveLength(21);
    expect(plan.removals.filter((r) => r.reason === "duplicate")).toHaveLength(3);
    expect(plan.removals.map((r) => r.questDbIds[0])).not.toContain(614);
    expect(plan.removals.map((r) => r.questDbIds[0])).not.toContain(577);
    expect(plan.creates).toHaveLength(2);
    expect(plan.creates.map((c) => c.questDbId)).toEqual([2566, 651]);
    const creation651 = plan.creates.find((c) => c.questDbId === 651)!;
    expect(creation651.blockTitle).toBe("Frigost");
    expect(creation651.data.activityTags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "succes", id: "551", name: "La maire dénie" }),
        expect.objectContaining({ type: "prereq_text", name: "L'essentiel est dans Lac Gelé" }),
        expect.objectContaining({ type: "prereq_text", name: "Bricole Girl" }),
        expect.objectContaining({ type: "prereq_text", name: "À qui profite le boufmouth" }),
        expect.objectContaining({ type: "pos_tags", name: "[-77,-42]" }),
      ])
    );
    expect(creation651.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/les-rescapeacutes-de-frigost.html"
    );
    expect(plan.creates.find((c) => c.questDbId === 2566)?.data.classReq).toBe("bellaphone");
    expect(plan.creates.find((c) => c.questDbId === 2566)?.data.activityTags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "prereq_text", name: "Conseil de classe" }),
        expect.objectContaining({ type: "succes", id: "1678" }),
      ])
    );
    // Les doublons sont retirés dans le bloc non prioritaire.
    const duplicateRemovals = plan.removals.filter((r) => r.reason === "duplicate");
    expect(duplicateRemovals.map((r) => [r.blockTitle, r.questDbIds[0]])).toEqual(
      expect.arrayContaining([
        ["Prérequis", 1962],
        ["Dofus Ébène", 2424],
        ["Zone Guerre", 2122],
      ])
    );
    // 1317 : tag mort retiré ; « L'essentiel est dans Lac Gelé » est un
    // avertissement « bloque une étape », pas un prérequis.
    const next = applyPlan(buildFixture(), plan);
    const tags1317 = tagsOfQid(next, 1317);
    expect(tags1317.some((t) => t.type === "prereq_text" && t.name === "Faire le mort")).toBe(false);
    expect(
      tags1317.some((t) => t.type === "prereq_text" && t.name === "L'essentiel est dans Lac Gelé")
    ).toBe(false);
    // 2136 : ne reçoit pas 2051 (piège « bloque une étape »).
    expect(
      plan.updates.some(
        (u) =>
          u.questDbIds.includes(2136) &&
          u.data.activityTags?.some(
            (t) => t.type === "prereq_text" && t.name === "Le silence est d'Aure"
          )
      )
    ).toBe(false);
    // 2488 : garde les vrais prérequis, pas les « bloque une étape ».
    const tags2488 = tagsOfQid(next, 2488);
    expect(tags2488.some((t) => t.type === "prereq_text" && t.name === "Mort et renouveau")).toBe(true);
    expect(tags2488.some((t) => t.type === "prereq_text" && t.name === "Le givre des révélations")).toBe(true);
    expect(tags2488.some((t) => t.type === "prereq_text" && t.name === "Dites-le avec des fleurs")).toBe(false);
    expect(tags2488.some((t) => t.type === "prereq_text" && t.name === "Pas de fumée sans feu")).toBe(false);
    // Tags explicitement retirés (1781←1423, 231←1462, 2150←158).
    const updates = new Map(plan.updates.map((u) => [u.questDbIds[0], u]));
    expect(updates.get(1781)?.changes.some((c) => c.includes("Protéger et sévir"))).toBe(true);
    expect(updates.get(231)?.changes.some((c) => c.includes("La magicienne des marécages"))).toBe(true);
    expect(updates.get(2150)?.changes.some((c) => c.includes("Ça est frugal"))).toBe(true);
  });

  it("est idempotent : un second passage ne produit aucune correction", () => {
    const blocks = buildFixture();
    const first = planRushSylvestreAuditFix({ blocks });
    expect(first.issues).toEqual([]);
    const nextBlocks = applyPlan(blocks, first);
    const second = planRushSylvestreAuditFix({ blocks: nextBlocks });
    expect(second.issues).toEqual([]);
    expect(second.noop).toBe(true);
    expect(second.removals).toEqual([]);
    expect(second.creates).toEqual([]);
    expect(second.updates).toEqual([]);
  });

  it("place 2566 après les quêtes de classe et n'ajoute pas 2051", () => {
    const blocks = buildFixture();
    const plan = planRushSylvestreAuditFix({ blocks });
    const next = applyPlan(blocks, plan);
    const astrub = next.find((b) => b.title === "Astrub")!;
    const order2470 = astrub.sequences.find((s) => s.questDbIds.includes(2470))!.order;
    const order2566 = astrub.sequences.find((s) => s.questDbIds.includes(2566))!.order;
    expect(order2566).toBe(order2470 + 1);
    expect(next.some((b) => b.sequences.some((s) => s.questDbIds.includes(2051)))).toBe(false);
    const six = next.find((b) => b.title === "Six sur six")!;
    expect(six.sequences.map((s) => s.questDbIds[0])).toEqual([2050]);
  });

  it("re-résout les ids de prérequis périmés ou temporaires (pending:) vers les séquences réelles", () => {
    const blocks = buildFixture();
    const all = blocks.flatMap((block) => block.sequences);
    const seq1317 = all.find((s) => s.questDbIds.includes(1317))!;
    const target589 = all.find((s) => s.questDbIds.includes(589))!;
    const target650 = all.find((s) => s.questDbIds.includes(650))!;
    seq1317.activityTags = [
      ...(Array.isArray(seq1317.activityTags) ? seq1317.activityTags : []),
      { type: "prereq_text", id: "id-perime", name: "Bricole Girl" },
      { type: "prereq_text", id: "pending:650", name: "L'essentiel est dans Lac Gelé" },
    ];
    const plan = planRushSylvestreAuditFix({ blocks });
    expect(plan.issues).toEqual([]);
    const update = plan.updates.find((entry) => entry.id === seq1317.id);
    expect(update?.data.activityTags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "prereq_text", id: target589.id, name: "Bricole Girl" }),
        expect.objectContaining({
          type: "prereq_text",
          id: target650.id,
          name: "L'essentiel est dans Lac Gelé",
        }),
      ])
    );
    const next = applyPlan(blocks, plan);
    expect(planRushSylvestreAuditFix({ blocks: next }).noop).toBe(true);
  });

  it("le script d'application résout les ids pending des séquences créées", () => {
    const script = readFileSync("scripts/fix-rush-sylvestre-audit.ts", "utf8");
    expect(script).toMatch(/resolvePendingSequenceIds\(create\.data\.activityTags,\s*createdIds\)/);
  });
});
