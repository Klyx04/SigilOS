import { describe, expect, it } from "vitest";
import {
  pendingSequenceId,
  planRushAddedQuestsFix,
  resolvePendingSequenceIds,
  type RushAddedQuestsPlan,
  type RushFixBlock,
  type RushFixSequence,
  type RushFixTag,
} from "@/lib/rush-added-quests-fix";

/**
 * Garde - correction des donnees des quetes ajoutees au Rush Sylvestre (20/12/2026).
 *
 * Etat de depart reproduit la base locale/beta mesuree : 543 sequences, 625 absente,
 * 626 rangee avant 2014 dans « Dofus des Veilleurs », 1317 portant DEUX prereq_text
 * (La destinee ET La fatalite, donc impossible a valider), 710/711 sans alignement,
 * positions non canoniques ou absentes.
 */

const DUNGEONS = [
  { id: "d-kolosso", name: "Cavernes du Kolosso" },
  { id: "d-glourseleste", name: "Antichambre des Gloursons" },
];

const seq = (
  id: string,
  milestoneId: string,
  order: number,
  questDbIds: number[],
  subGuideName: string,
  extra: Partial<RushFixSequence> = {}
): RushFixSequence => ({
  id,
  milestoneId,
  order,
  questDbIds,
  subGuideName,
  alignReq: null,
  mapPositions: [],
  activityTags: [],
  tips: null,
  dofusdbUrl: null,
  dofuspourlesnoobsUrl: null,
  dungeonId: null,
  dungeonIds: [],
  ...extra,
});

function fixture(): RushFixBlock[] {
  const astrub = "b-astrub";
  const veilleurs = "b-veilleurs";
  const frigost = "b-frigost";

  return [
    {
      id: astrub,
      title: "Astrub",
      sequences: [
        seq("s-1960", astrub, 22, [1960], "Ça sent le gaz", {
          activityTags: [{ type: "pos_tags", name: "[4,-19]", worldId: 1, allowZaap: true }],
        }),
        seq("s-1988", astrub, 25, [1988], "L'histoire en mouvement", {
          mapPositions: [{ x: 7, y: -19, label: "Bibliothèque d'Astrub", worldId: 1 }],
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/1988",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/l-histoire-en-mouvement.html",
          tips: "Rendez-vous en [7, -19] (Bibliothèque d'Astrub). Zaap : Astrub (Cité).",
          activityTags: [
            {
              x: 7,
              y: -19,
              type: "pos_tags",
              label: "Bibliothèque d'Astrub",
              mapId: 192415748,
              worldId: 1,
              zaapCommand: "/zaap Astrub (Cité) then /travel 7 -19",
              travelCommand: "/travel 7 -19",
            },
            { name: "Oz Dralett", type: "npc" },
            { id: "s-1960", name: "Ça sent le gaz", type: "prereq_text" },
          ],
        }),
        seq("s-1989", astrub, 26, [1989], "Restauration rapide", {
          activityTags: [
            { id: "1672", name: "La grande biblioquête", type: "succes", iconId: 203 },
            { name: "[7,-19]", type: "pos_tags", mapId: 192415748, worldId: 1, allowZaap: true },
            { id: "s-1988", name: "L'histoire en mouvement", type: "prereq_text" },
          ],
        }),
        seq("s-2000", astrub, 27, [2000], "Bûcherons en détresse", {
          activityTags: [
            { name: "[0,-25]", type: "pos_tags", worldId: 1, allowZaap: true },
            { name: "Balade en forêt", type: "prereq_text" },
          ],
        }),
        seq("s-894", astrub, 28, [894], "Mieux vaut ne pas se fier à la première impression", {
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/894",
          dofuspourlesnoobsUrl:
            "https://www.dofuspourlesnoobs.com/mieux-vaut-ne-pas-se-fier-a-la-premiere-impression.html",
        }),
        seq("s-1990", astrub, 29, [1990], "De vrais rats de bibliothèque", {
          activityTags: [
            { name: "Restauration rapide", type: "prereq_text" },
            { name: "Bûcherons en détresse", type: "prereq_text" },
            { id: "1672", name: "La grande biblioquête", type: "succes", iconId: 203 },
            { name: "[7,-19]", type: "pos_tags", worldId: 1, allowZaap: true },
          ],
        }),
      ],
    },
    {
      id: veilleurs,
      title: "Dofus des Veilleurs",
      sequences: [
        seq("s-55", veilleurs, 0, [55], "Entraînement avec Tarche", {
          alignReq: "bontarien",
          activityTags: [{ name: "[-32,-57]", type: "pos_tags", worldId: 1, allowZaap: true }],
        }),
        seq("s-375", veilleurs, 1, [375], "Cliquetis fou", {
          alignReq: "brakmarien",
          activityTags: [{ name: "[-25,33]", type: "pos_tags", worldId: 1, allowZaap: true }],
        }),
        seq("s-1938", veilleurs, 2, [1938], "La colère des dieux", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/1938",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/la-colere-des-dieux.html",
          activityTags: [
            { name: "Le fléau de Burin", type: "prereq_text" },
            { id: "1651", name: "L'armée des morts", type: "succes", iconId: 459 },
          ],
        }),
        seq("s-1939", veilleurs, 3, [1939], "L'arme fatale", {
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/1939",
          activityTags: [{ id: "s-1938", name: "La colère des dieux", type: "prereq_text" }],
        }),
        seq("s-612", veilleurs, 4, [612], "La terre banquise", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/612",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/la-terre-banquise.html",
          activityTags: [
            { name: "Allumer le feu", type: "prereq_text" },
            { id: "552", name: "Fri carré", type: "succes", iconId: 459 },
            { name: "[-34,-16]", type: "pos_tags", mapId: 167380484, worldId: 1, allowZaap: true },
          ],
        }),
        seq("s-613", veilleurs, 5, [613], "La maire de glace", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/613",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/la-maire-de-glace.html",
          activityTags: [
            { name: "La terre banquise", type: "prereq_text" },
            { id: "552", name: "Fri carré", type: "succes", iconId: 459 },
            { name: "[-81,-37]", type: "pos_tags", mapId: 54175012, worldId: 1, allowZaap: true },
          ],
        }),
        seq("s-614", veilleurs, 6, [614], "Full contact", {
          mapPositions: [{ x: -77, y: -42, label: "La bourgade", worldId: 1 }],
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/614",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/full-contact.html",
          activityTags: [
            {
              x: -77,
              y: -42,
              type: "pos_tags",
              label: "La bourgade",
              mapId: 54535191,
              worldId: 1,
            },
            { id: "s-613", name: "La maire de glace", type: "prereq_text" },
          ],
        }),
        seq("s-1316", veilleurs, 7, [1316], "La rivalité", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/1316",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/la-rivalite.html",
          activityTags: [
            { id: "554", name: "L'âme de glace", type: "succes", iconId: 459 },
            { name: "[4,-6]", type: "pos_tags", mapId: 95684097, worldId: 1, allowZaap: true },
          ],
        }),
        seq("s-710", veilleurs, 8, [710], "La destinée", {
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/710",
        }),
        seq("s-711", veilleurs, 9, [711], "La fatalité", {
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/711",
        }),
        seq("s-1317", veilleurs, 10, [1317], "Malédiction !", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/1317",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/maleacutediction.html",
          activityTags: [
            { name: "solo · Gardien du Destin ×1", type: "combat_solo" },
            { name: "Faire le mort", type: "prereq_text" },
            { id: "554", name: "L'âme de glace", type: "succes", iconId: 459 },
            { name: "[-25,33]", type: "pos_tags", mapId: 216530944, worldId: 1, allowZaap: true },
            { id: "s-710", name: "La destinée", type: "prereq_text" },
            { id: "s-711", name: "La fatalité", type: "prereq_text" },
          ],
        }),
        seq("s-626", veilleurs, 11, [626], "Le pic qui glace", {
          dofusdbUrl: "https://dofusdb.fr/fr/database/quest/626",
        }),
        seq("s-2014", veilleurs, 12, [2014], "La dernière barbe avant la fin du monde", {
          activityTags: [
            { id: "s-626", name: "Le pic qui glace", type: "prereq_text" },
            { name: "[-70,-69]", type: "pos_tags", worldId: 1, allowZaap: true },
          ],
        }),
        seq("s-1910", veilleurs, 13, [1910], "La garde meurt mais ne se rend pas", {
          activityTags: [{ id: "s-626", name: "Le pic qui glace", type: "prereq_text" }],
        }),
      ],
    },
    {
      id: frigost,
      title: "Frigost",
      sequences: [
        seq("s-avant", frigost, 0, [615], "Les monologues du vaccin"),
        seq("s-624", frigost, 1, [624], "Sans ma barbe, quelle barbe", {
          dofusdbUrl: "https://dofusdb.fr/database/quest/624",
          dofuspourlesnoobsUrl: "https://www.dofuspourlesnoobs.com/sans-ma-barbe-quelle-barbe.html",
          activityTags: [
            { name: "Antre du Korriandre (niv. 180)", type: "donjon" },
            { name: "Chauffage à moindre frais", type: "prereq_text" },
            { id: "553", name: "Halte au péage", type: "succes", iconId: 459 },
            { name: "[-73,-69]", type: "pos_tags", mapId: 60036612, worldId: 1, allowZaap: true },
          ],
        }),
        seq("s-597", frigost, 2, [597], "Un ami qui ne vous veut pas que du bien"),
        seq("s-611", frigost, 3, [611], "Le travail c'est la santé"),
        seq("s-1318", frigost, 4, [1318], "Mission Solution"),
        seq("s-1326", frigost, 5, [1326], "Chaud et froid"),
        seq("s-1327", frigost, 6, [1327], "Le givre des révélations"),
      ],
    },
  ];
}

function updateFor(plan: RushAddedQuestsPlan, questId: number) {
  const update = plan.updates.find((entry) => entry.questDbIds.includes(questId));
  if (!update) throw new Error(`Aucune mise a jour planifiee pour ${questId}`);
  return update;
}

function tagsOf(tags: unknown): RushFixTag[] {
  return Array.isArray(tags) ? (tags as RushFixTag[]) : [];
}

function posTag(tags: unknown): RushFixTag | undefined {
  return tagsOf(tags).find((tag) => tag.type === "pos_tags");
}

function prereqTags(tags: unknown): RushFixTag[] {
  return tagsOf(tags).filter((tag) => tag.type === "prereq_text");
}

function applyPlanToFixture(blocks: RushFixBlock[], plan: RushAddedQuestsPlan): RushFixBlock[] {
  const createdIds = new Map<number, string>();
  for (const create of plan.creates) createdIds.set(create.questDbId, `s-${create.questDbId}`);

  const result = structuredClone(blocks);
  for (const create of plan.creates) {
    const block = result.find((entry) => entry.id === create.milestoneId)!;
    block.sequences.push({
      id: createdIds.get(create.questDbId)!,
      milestoneId: create.milestoneId,
      order: create.order,
      subGuideName: create.data.subGuideName,
      subGuideRef: create.data.subGuideRef,
      questDbIds: create.data.questDbIds,
      alignReq: create.data.alignReq,
      mapPositions: create.data.mapPositions,
      activityTags: resolvePendingSequenceIds(create.data.activityTags, createdIds) as RushFixTag[],
      tips: create.data.tips,
      dofusdbUrl: create.data.dofusdbUrl,
      dofuspourlesnoobsUrl: create.data.dofuspourlesnoobsUrl,
      dungeonId: create.data.dungeonId,
      dungeonIds: create.data.dungeonIds,
    });
  }
  for (const update of plan.updates) {
    let found = false;
    for (const block of result) {
      const target = block.sequences.find((entry) => entry.id === update.id);
      if (!target) continue;
      found = true;
      const data = structuredClone(update.data) as Record<string, unknown>;
      if (Array.isArray(data.activityTags)) {
        data.activityTags = resolvePendingSequenceIds(data.activityTags, createdIds);
      }
      if (data.milestoneId && data.milestoneId !== block.id) {
        block.sequences = block.sequences.filter((entry) => entry.id !== update.id);
        const destination = result.find((entry) => entry.id === data.milestoneId)!;
        Object.assign(target, data);
        destination.sequences.push(target);
      } else {
        delete data.milestoneId;
        Object.assign(target, data);
      }
    }
    if (!found) throw new Error(`Sequence ${update.id} introuvable dans la fixture`);
  }
  return result;
}

describe("planRushAddedQuestsFix - structure (625 + 626)", () => {
  it("cree 625 et deplace 626 juste apres 624 dans Frigost", () => {
    const blocks = fixture();
    const plan = planRushAddedQuestsFix({ blocks, dungeons: DUNGEONS });

    expect(plan.issues).toEqual([]);
    expect(plan.noop).toBe(false);
    expect(plan.creates).toHaveLength(1);
    const create = plan.creates[0];
    expect(create.questDbId).toBe(625);
    expect(create.name).toBe("Là-haut sur la montagne");
    expect(create.milestoneId).toBe("b-frigost");
    expect(create.blockTitle).toBe("Frigost");
    expect(create.order).toBe(2);
    expect(create.data.subGuideName).toBe("Là-haut sur la montagne");
    expect(create.data.questDbIds).toEqual([625]);
    expect(create.data.mapPositions).toEqual([
      { x: -61, y: -69, label: "Les Crocs de verre", worldId: 1 },
    ]);
    expect(create.data.dungeonId).toBe("d-kolosso");
    expect(create.data.dungeonIds).toEqual(["d-kolosso"]);
    expect(create.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/lagrave-haut-sur-la-montagne.html"
    );
    const createdTags = tagsOf(create.data.activityTags);
    expect(createdTags).toContainEqual({ type: "donjon", name: "Cavernes du Kolosso (niv. 190)" });
    expect(posTag(createdTags)).toEqual({
      type: "pos_tags",
      name: "[-61,-69]",
      worldId: 1,
      allowZaap: false,
    });
    expect(prereqTags(createdTags)).toEqual([
      { type: "prereq_text", id: "s-624", name: "Sans ma barbe, quelle barbe" },
    ]);
    expect(createdTags).toContainEqual({
      type: "succes",
      name: "Halte au péage",
      id: "553",
      iconId: 459,
    });

    const move626 = updateFor(plan, 626);
    expect(move626.data.milestoneId).toBe("b-frigost");
    expect(move626.data.order).toBe(3);
    expect(move626.changes.join(" | ")).toContain("déplacée vers « Frigost »");
    const tags626 = tagsOf(move626.data.activityTags);
    expect(posTag(tags626)).toEqual({
      type: "pos_tags",
      name: "[-63,-75]",
      worldId: 1,
      allowZaap: false,
    });
    expect(prereqTags(tags626)).toEqual([
      {
        type: "prereq_text",
        id: pendingSequenceId(625),
        name: "Là-haut sur la montagne",
      },
    ]);
    expect(tags626).toContainEqual({
      type: "donjon",
      name: "Antichambre des Gloursons (niv. 190)",
    });
    expect(tags626).toContainEqual({
      type: "succes",
      name: "Halte au péage",
      id: "553",
      iconId: 459,
    });
    expect(move626.data.dungeonId).toBe("d-glourseleste");
    expect(move626.data.dungeonIds).toEqual(["d-glourseleste"]);
    expect(move626.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/le-pic-qui-glace.html"
    );

    // Les suivantes de Frigost decalent de 2, le trou de Veilleurs se referme.
    expect(updateFor(plan, 597).data).toEqual({ order: 4 });
    expect(updateFor(plan, 1327).data).toEqual({ order: 8 });
    expect(updateFor(plan, 2014).data).toEqual({ order: 11 });
    expect(updateFor(plan, 1910).data).toEqual({ order: 12 });
    // Les tags de 2014/1910 (prereq 626) restent intacts.
    expect(updateFor(plan, 2014).data.activityTags).toBeUndefined();
    expect(updateFor(plan, 1910).data.activityTags).toBeUndefined();
  });

  it("ne touche pas a l'entree fournie (plan pur)", () => {
    const blocks = fixture();
    const before = JSON.stringify(blocks);
    planRushAddedQuestsFix({ blocks, dungeons: DUNGEONS });
    expect(JSON.stringify(blocks)).toBe(before);
  });
});

describe("planRushAddedQuestsFix - metadonnees des quetes", () => {
  const blocks = fixture();
  const plan = planRushAddedQuestsFix({ blocks, dungeons: DUNGEONS });

  it("614 Full contact : position canonique, succes, conseil", () => {
    const update = updateFor(plan, 614);
    expect(update.data.mapPositions).toEqual([
      { x: -77, y: -42, label: "La Bourgade", worldId: 1 },
    ]);
    const tags = tagsOf(update.data.activityTags);
    expect(posTag(tags)).toEqual({
      type: "pos_tags",
      name: "[-77,-42]",
      worldId: 1,
      allowZaap: true,
      mapId: 54535191,
    });
    expect(tags).toContainEqual({
      type: "succes",
      name: "Fri carré",
      id: "552",
      iconId: 459,
    });
    expect(prereqTags(tags)).toEqual([
      { type: "prereq_text", id: "s-613", name: "La maire de glace" },
    ]);
    expect(update.data.tips).toContain("Maire Cantille");
    expect(update.data.tips).toContain("23 PNJ");
  });

  it("894 : position [7,-19], succes L'osmose, conseil detaille", () => {
    const update = updateFor(plan, 894);
    expect(update.data.mapPositions).toEqual([
      { x: 7, y: -19, label: "Bibliothèque d'Astrub", worldId: 1 },
    ]);
    const tags = tagsOf(update.data.activityTags);
    expect(posTag(tags)).toEqual({
      type: "pos_tags",
      name: "[7,-19]",
      worldId: 1,
      allowZaap: true,
    });
    expect(tags).toContainEqual({
      type: "succes",
      name: "L'osmose",
      id: "585",
      iconId: 203,
    });
    expect(update.data.tips).toContain("Prim");
    expect(update.data.tips).toContain("Limaille collante");
  });

  it("710/711 : alignement, position de depart reelle, prerequis et succes", () => {
    const bonta = updateFor(plan, 710);
    expect(bonta.data.alignReq).toBe("bontarien");
    expect(bonta.data.mapPositions).toEqual([{ x: -32, y: -57, label: "Bonta", worldId: 1 }]);
    expect(bonta.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/la-destinee.html"
    );
    const bontaTags = tagsOf(bonta.data.activityTags);
    expect(posTag(bontaTags)).toEqual({
      type: "pos_tags",
      name: "[-32,-57]",
      worldId: 1,
      allowZaap: true,
    });
    expect(prereqTags(bontaTags)).toEqual([
      { type: "prereq_text", id: "s-55", name: "Entraînement avec Tarche" },
      { type: "prereq_text", id: "s-612", name: "La terre banquise" },
    ]);
    expect(bontaTags).toContainEqual({
      type: "succes",
      name: "L'âme de glace",
      id: "554",
      iconId: 459,
    });
    expect(bontaTags).toContainEqual({ type: "alignment_variant" });
    expect(bonta.data.tips).toContain("Amayiro");

    const brak = updateFor(plan, 711);
    expect(brak.data.alignReq).toBe("brakmarien");
    expect(brak.data.mapPositions).toEqual([{ x: -25, y: 33, label: "Brâkmar", worldId: 1 }]);
    expect(brak.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/la-fataliteacute-prologue.html"
    );
    const brakTags = tagsOf(brak.data.activityTags);
    expect(posTag(brakTags)).toEqual({
      type: "pos_tags",
      name: "[-25,33]",
      worldId: 1,
      allowZaap: true,
    });
    expect(prereqTags(brakTags)).toEqual([
      { type: "prereq_text", id: "s-375", name: "Cliquetis fou" },
      { type: "prereq_text", id: "s-612", name: "La terre banquise" },
    ]);
    expect(brakTags).toContainEqual({ type: "alignment_variant" });
    expect(brak.data.tips).toContain("Oto Mustam");
  });

  it("1316 devient neutre et 1317 passe en prerequis « au choix » (plus de ET impossible)", () => {
    const update1316 = updateFor(plan, 1316);
    expect(update1316.data.alignReq).toBe("neutre");
    const tags1316 = tagsOf(update1316.data.activityTags);
    expect(tags1316).toContainEqual({ type: "alignment_variant" });
    expect(tags1316).toContainEqual({
      type: "succes",
      name: "L'âme de glace",
      id: "554",
      iconId: 459,
    });

    const update1317 = updateFor(plan, 1317);
    const tags = tagsOf(update1317.data.activityTags);
    expect(prereqTags(tags)).toEqual([{ type: "prereq_text", name: "Faire le mort" }]);
    expect(tags.filter((tag) => tag.type === "prereq_expr")).toEqual([
      {
        type: "prereq_expr",
        name: "Au choix",
        alternatives: [{ questId: 710 }, { questId: 711 }, { questId: 1316 }],
      },
    ]);
    expect(tags).toContainEqual({
      type: "succes",
      name: "L'âme de glace",
      id: "554",
      iconId: 459,
    });
    expect(tags.some((tag) => tag.type === "combat_solo")).toBe(true);
  });

  it("1939 : position roche necronyx + zaap explicite, succes, lien DofusNoobs, ressources", () => {
    const update = updateFor(plan, 1939);
    const tags = tagsOf(update.data.activityTags);
    expect(posTag(tags)).toEqual({
      type: "pos_tags",
      name: "[-10,-31]",
      worldId: 1,
      allowZaap: true,
      zaapX: -5,
      zaapY: -23,
    });
    expect(tags).toContainEqual({
      type: "succes",
      name: "L'armée des morts",
      id: "1651",
      iconId: 459,
    });
    expect(prereqTags(tags)).toEqual([
      { type: "prereq_text", id: "s-1938", name: "La colère des dieux" },
    ]);
    expect(update.data.dofuspourlesnoobsUrl).toBe(
      "https://www.dofuspourlesnoobs.com/l-arme-fatale.html"
    );
    expect(update.data.tips).toContain("Écume de mer");
    expect(update.data.tips).toContain("Nécronyx");
  });

  it("1988 : tag position normalise (mapId garde), succes, npc et prerequis conserves", () => {
    const update = updateFor(plan, 1988);
    expect(update.data.mapPositions).toBeUndefined();
    const tags = tagsOf(update.data.activityTags);
    expect(posTag(tags)).toEqual({
      type: "pos_tags",
      name: "[7,-19]",
      worldId: 1,
      allowZaap: true,
      mapId: 192415748,
    });
    expect(tags).toContainEqual({ type: "npc", name: "Oz Dralett" });
    expect(tags).toContainEqual({
      type: "succes",
      name: "La grande biblioquête",
      id: "1672",
      iconId: 203,
    });
    expect(prereqTags(tags)).toEqual([
      { type: "prereq_text", id: "s-1960", name: "Ça sent le gaz" },
    ]);
    expect(update.data.tips).toContain("Aisling");
  });
});

describe("planRushAddedQuestsFix - idempotence, resolution et garde-fous", () => {
  it("un second passage sur le resultat applique est un no-op", () => {
    const blocks = fixture();
    const plan = planRushAddedQuestsFix({ blocks, dungeons: DUNGEONS });
    const applied = applyPlanToFixture(blocks, plan);
    const second = planRushAddedQuestsFix({ blocks: applied, dungeons: DUNGEONS });
    expect(second.issues).toEqual([]);
    expect(second.creates).toEqual([]);
    expect(second.updates).toEqual([]);
    expect(second.noop).toBe(true);

    // Verification de l'etat applique : 624 -> 625 -> 626 suivis.
    const frigost = applied.find((block) => block.id === "b-frigost")!;
    const ordered = [...frigost.sequences].sort((a, b) => a.order - b.order);
    expect(ordered.map((entry) => entry.questDbIds[0])).toEqual([
      615, 624, 625, 626, 597, 611, 1318, 1326, 1327,
    ]);
    expect(ordered.map((entry) => entry.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const veilleurs = applied.find((block) => block.id === "b-veilleurs")!;
    expect(veilleurs.sequences.some((entry) => entry.questDbIds.includes(626))).toBe(false);
    const seq626 = ordered.find((entry) => entry.questDbIds.includes(626))!;
    expect(prereqTags(seq626.activityTags)).toEqual([
      { type: "prereq_text", id: "s-625", name: "Là-haut sur la montagne" },
    ]);
  });

  it("resolvePendingSequenceIds remplace l'id temporaire en profondeur", () => {
    const tags = [
      { type: "prereq_text", id: pendingSequenceId(625), name: "Là-haut sur la montagne" },
      { type: "pos_tags", name: "[-63,-75]" },
    ];
    const resolved = resolvePendingSequenceIds(tags, new Map([[625, "s-625"]]));
    expect(resolved).toEqual([
      { type: "prereq_text", id: "s-625", name: "Là-haut sur la montagne" },
      { type: "pos_tags", name: "[-63,-75]" },
    ]);
  });

  it("refuse sans ecrire si un repere manque (624) ou si un donjon est introuvable", () => {
    const without624 = fixture().map((block) => ({
      ...block,
      sequences: block.sequences.filter((entry) => !entry.questDbIds.includes(624)),
    }));
    const plan = planRushAddedQuestsFix({ blocks: without624, dungeons: DUNGEONS });
    expect(plan.issues.join(" ")).toContain("624");
    expect(plan.creates).toEqual([]);
    expect(plan.updates).toEqual([]);
    expect(plan.noop).toBe(false);

    const withoutDungeon = planRushAddedQuestsFix({
      blocks: fixture(),
      dungeons: DUNGEONS.filter((entry) => entry.name !== "Cavernes du Kolosso"),
    });
    expect(withoutDungeon.issues.join(" ")).toContain("Cavernes du Kolosso");
    expect(withoutDungeon.creates).toEqual([]);
  });
});
