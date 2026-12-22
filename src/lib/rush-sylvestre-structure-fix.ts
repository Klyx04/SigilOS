/**
 * Restructuration éditoriale du guide **Rush Sylvestre** (22/12/2026) :
 *  · fusionne les fragments Tougli (Eliocalypse, Servitude, Six sur six, Ocre) ;
 *  · renomme les blocs et remplace les « Route Sylvestre — partie 1..6 » par
 *    de vrais chapitres ;
 *  · déplace `1484-1486` (D'un monde à l'autre) dans « Prérequis Dofus primordiaux »
 *    et supprime le bloc « Dofus des Veilleurs » (renommé « Prérequis Ivoire & Ébène »).
 *
 * Le module est **pur** : il calcule le plan sans I/O. Le script
 * `scripts/fix-rush-sylvestre-audit.ts` applique les déplacements de séquences avec
 * `planRushProgressMove` pour conserver les coches des membres et des visiteurs.
 */

import { RUSH_CHILD_POSITION_END } from "@/lib/rush-block-children";

export type RushStructureSequence = {
  id: string;
  order: number;
  questDbIds: number[];
  isSuccess?: boolean;
  activityTags?: unknown;
};

export type RushStructureChild = {
  id: string;
  title: string;
  position?: number;
  order?: number;
};

export type RushStructureBlock = {
  id: string;
  title: string;
  order: number;
  chapter: number;
  chapterLabel: string;
  description: string | null;
  type: string;
  dofusId: string | null;
  tips: string | null;
  sequences: readonly RushStructureSequence[];
  children?: readonly RushStructureChild[];
};

export type RushStructureBlockUpdate = {
  id: string;
  name: string;
  blockTitle: string;
  data: {
    title?: string;
    order?: number;
    chapter?: number;
    chapterLabel?: string;
    description?: string | null;
    type?: string;
    dofusId?: string | null;
    tips?: string | null;
  };
  changes: string[];
};

export type RushStructureBlockCreate = {
  key: string;
  title: string;
  order: number;
  chapter: number;
  chapterLabel: string;
  description: null;
  type: string;
  dofusId: string | null;
  tips: null;
};

export type RushStructureBlockDelete = {
  id: string;
  title: string;
};

export type RushStructureSequenceMove = {
  sequenceId: string;
  name: string;
  questDbIds: number[];
  fromMilestoneId: string;
  toMilestoneId: string;
  toMilestoneTitle: string;
  order: number;
};

export type RushStructureSequenceOrderUpdate = {
  sequenceId: string;
  milestoneId: string;
  name: string;
  order: number;
  previousOrder: number;
};

export type RushStructureChildMove = {
  childId: string;
  childTitle: string;
  fromMilestoneId: string;
  toMilestoneId: string;
  position: number;
  order: number;
};

export type RushStructurePlan = {
  blockUpdates: RushStructureBlockUpdate[];
  blockCreates: RushStructureBlockCreate[];
  blockDeletes: RushStructureBlockDelete[];
  sequenceMoves: RushStructureSequenceMove[];
  sequenceOrderUpdates: RushStructureSequenceOrderUpdate[];
  childMoves: RushStructureChildMove[];
  issues: string[];
  noop: boolean;
};

type TargetSpec = {
  key: string;
  title: string;
  aliases: string[];
  chapter: number;
  chapterLabel: string;
  type: string;
  dofusId: string | null;
  createIfMissing?: boolean;
  pullQuestDbIds?: number[];
};

function norm(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const CH1 = "Départ et bases";
const CH2 = "Dofus primordiaux — Émeraude, Pourpre, Turquoise";
const CH3 = "Dofus primordiaux — Ébène, Ivoire, Ocre";
const CH4 = "Prérequis du Sylvestre & Eliocalypse";
const CH5 = "Eliocalypse & Cauchemar";
const CH6 = "Obtention du Dofus Sylvestre";

const TARGETS: TargetSpec[] = [
  {
    key: "intro",
    title: "Introduction",
    aliases: ["Introduction"],
    chapter: 1,
    chapterLabel: CH1,
    type: "INFO",
    dofusId: null,
  },
  {
    key: "incarnam",
    title: "Départ Incarnam",
    aliases: ["Départ Incarnam", "Incarnam"],
    chapter: 1,
    chapterLabel: CH1,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "astrub",
    title: "Astrub",
    aliases: ["Astrub"],
    chapter: 1,
    chapterLabel: CH1,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "prereq_prim",
    title: "Prérequis Dofus primordiaux",
    aliases: [
      "Prérequis Dofus primordiaux",
      "Les prérequis des Dofus Primordiaux",
    ],
    chapter: 1,
    chapterLabel: CH1,
    type: "DOFUS",
    dofusId: null,
    pullQuestDbIds: [1484, 1485, 1486],
  },
  {
    key: "prereq_ivoire_ebene",
    title: "Prérequis Ivoire & Ébène",
    aliases: [
      "Prérequis Ivoire & Ébène",
      "Route Dofus des Veilleurs",
      "Dofus des Veilleurs",
    ],
    chapter: 1,
    chapterLabel: CH1,
    type: "DOFUS",
    dofusId: null,
  },
  {
    key: "align1",
    title: "Alignement — 1/4",
    aliases: [
      "Alignement — 1/4",
      "Alignement - 1/4",
      "Alignement -  1/4",
      "Alignement - Partie 1/4",
    ],
    chapter: 1,
    chapterLabel: CH1,
    type: "ALIGNEMENT",
    dofusId: null,
  },
  {
    key: "emeraude",
    title: "Dofus Émeraude",
    aliases: ["Dofus Émeraude", "Route Dofus Emeraude", "Dofus Emeraude"],
    chapter: 2,
    chapterLabel: CH2,
    type: "DOFUS",
    dofusId: "emeraude",
  },
  {
    key: "pourpre",
    title: "Dofus Pourpre",
    aliases: ["Dofus Pourpre", "Route Dofus Pourpre", "Route  Dofus Pourpre"],
    chapter: 2,
    chapterLabel: CH2,
    type: "DOFUS",
    dofusId: "pourpre",
  },
  {
    key: "align2",
    title: "Alignement — 2/4",
    aliases: [
      "Alignement — 2/4",
      "Alignement - 2/4",
      "Alignement -  2/4",
      "Alignement - Partie 2/4",
    ],
    chapter: 2,
    chapterLabel: CH2,
    type: "ALIGNEMENT",
    dofusId: null,
  },
  {
    key: "turquoise",
    title: "Dofus Turquoise",
    aliases: [
      "Dofus Turquoise",
      "Route Dofus Turquoise",
      "Route  Dofus Turquoise",
    ],
    chapter: 2,
    chapterLabel: CH2,
    type: "DOFUS",
    dofusId: "turquoise",
  },
  {
    key: "align3",
    title: "Alignement — 3/4",
    aliases: [
      "Alignement — 3/4",
      "Alignement - 3/4",
      "Alignement -  3/4",
      "Alignement - Partie 3/4",
    ],
    chapter: 2,
    chapterLabel: CH2,
    type: "ALIGNEMENT",
    dofusId: null,
  },
  {
    key: "ebene",
    title: "Dofus Ébène",
    aliases: [
      "Dofus Ébène",
      "Route Dofus Ébène",
      "Route  Dofus Ébène",
      "Dofus Ebene",
      "Route Dofus Ebene",
    ],
    chapter: 3,
    chapterLabel: CH3,
    type: "DOFUS",
    dofusId: "ebene",
  },
  {
    key: "align4",
    title: "Alignement — 4/4",
    aliases: [
      "Alignement — 4/4",
      "Alignement - 4/4",
      "Alignement -  4/4",
      "Alignement - Partie 4/4",
    ],
    chapter: 3,
    chapterLabel: CH3,
    type: "ALIGNEMENT",
    dofusId: null,
  },
  {
    key: "ordres",
    title: "Les quêtes d'Ordres",
    aliases: ["Les quêtes d'Ordres", "Ordres"],
    chapter: 3,
    chapterLabel: CH3,
    type: "ALIGNEMENT",
    dofusId: null,
  },
  {
    key: "ivoire",
    title: "Dofus Ivoire",
    aliases: ["Dofus Ivoire", "Route Dofus Ivoire", "Route  Dofus Ivoire"],
    chapter: 3,
    chapterLabel: CH3,
    type: "DOFUS",
    dofusId: "ivoire",
  },
  {
    key: "ocre",
    title: "Dofus Ocre — Ocre d'Ambre",
    aliases: [
      "Dofus Ocre — Ocre d'Ambre",
      "Ocre d'Ambre",
      "Obtention Dofus Ocre",
      "Dofus Ocre",
    ],
    chapter: 3,
    chapterLabel: CH3,
    type: "DOFUS",
    dofusId: "ocre",
  },
  {
    key: "quatre_six",
    title: "Quatre sur six",
    aliases: ["Quatre sur six", "Succès Quatre sur six"],
    chapter: 3,
    chapterLabel: CH3,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "frigost",
    title: "Frigost — prérequis",
    aliases: ["Frigost — prérequis", "Quêtes nécessaires Frigost", "Frigost"],
    chapter: 4,
    chapterLabel: CH4,
    type: "ZONE",
    dofusId: null,
  },
  {
    key: "pandala",
    title: "Pandala",
    aliases: ["Pandala"],
    chapter: 4,
    chapterLabel: CH4,
    type: "ZONE",
    dofusId: "domakuro",
  },
  {
    key: "silvosse_debut",
    title: "Silvosse — début",
    aliases: [
      "Silvosse — début",
      "Début Quêtes de Silvosse",
      "Début Quêtes de Silvosse ",
      "Silvosse",
    ],
    chapter: 4,
    chapterLabel: CH4,
    type: "ZONE",
    dofusId: null,
  },
  {
    key: "elio_resonance",
    title: "Eliocalypse : Résonance & prérequis",
    aliases: [
      "Eliocalypse : Résonance & prérequis",
      "Succès Eliocalypse : Résonance",
      "Eliocalypse : Résonance",
      "Prérequis des 4 Séries Eliocalypse",
      "Les quatres cavaliers",
    ],
    chapter: 4,
    chapterLabel: CH4,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "elio_ravages",
    title: "Eliocalypse : Ravagés & Cauchemar",
    aliases: [
      "Eliocalypse : Ravagés & Cauchemar",
      "Zone Ravagés Pandala 3",
      "Ravagés",
      "Zone Ravageurs - Cauchemar",
      "Ravageurs",
    ],
    chapter: 5,
    chapterLabel: CH5,
    type: "QUETE_SERIE",
    dofusId: "du_cauchemar",
  },
  {
    key: "archipel",
    title: "Archipel de Valonia",
    aliases: ["Archipel de Valonia"],
    chapter: 5,
    chapterLabel: CH5,
    type: "ZONE",
    dofusId: null,
  },
  {
    key: "elio_cavaliers",
    title: "Eliocalypse : les 4 Cavaliers",
    aliases: [
      "Eliocalypse : les 4 Cavaliers",
      "Zone Servitude 1ère quête",
      "Zone Servitude 1/2",
      "Zone Misère Avant le DJ",
      "Zone Misère",
      "Zone Corruption Avant le DJ",
      "Zone Corruption",
      "Les 4 Dj Eliocalypse",
      "Les donjons",
      "Zone Servitude Suite et Fin",
      "Zone Servitude 2/2",
    ],
    chapter: 5,
    chapterLabel: CH5,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "elio_guerre",
    title: "Eliocalypse : Zone Guerre & fin du Cauchemar",
    aliases: [
      "Eliocalypse : Zone Guerre & fin du Cauchemar",
      "Zone Guerre + 4 Cava Fin Cauchemar",
      "Zone Guerre",
    ],
    chapter: 5,
    chapterLabel: CH5,
    type: "ZONE",
    dofusId: "du_cauchemar",
  },
  {
    key: "six_six",
    title: "Six sur six",
    aliases: [
      "Six sur six",
      "Succès Six sur six",
      "Prérequis Six sur Six",
      "Prérequis Six sur Six ",
      "Six sur six - Prérequis",
    ],
    chapter: 6,
    chapterLabel: CH6,
    type: "QUETE_SERIE",
    dofusId: null,
  },
  {
    key: "sylvestre",
    title: "Dofus Sylvestre — obtention",
    aliases: [
      "Dofus Sylvestre — obtention",
      "Fin du Sylvestre et Obtention du Graal !",
      "Dofus Sylvestre",
    ],
    chapter: 6,
    chapterLabel: CH6,
    type: "DOFUS",
    dofusId: "sylvestre",
  },
  {
    key: "fin_rush",
    title: "Fin du Rush Sylvestre !",
    aliases: ["Fin du Rush Sylvestre !"],
    chapter: 6,
    chapterLabel: CH6,
    type: "DOFUS_OBTAINED",
    dofusId: "sylvestre",
    createIfMissing: true,
  },
  {
    key: "ensuite",
    title: "En attendant la suite ...",
    aliases: ["En attendant la suite ...", "En attendant la suite…", "Et ensuite ?"],
    chapter: 6,
    chapterLabel: CH6,
    type: "INFO",
    dofusId: null,
    createIfMissing: true,
  },
];

function mergeTips(blocks: readonly RushStructureBlock[]): string | null {
  let out = "";
  for (const block of blocks) {
    const candidate = (block.tips ?? "").trim();
    if (!candidate) continue;
    const nCand = norm(candidate);
    const nOut = norm(out);
    if (!out) out = candidate;
    else if (nOut.includes(nCand)) continue;
    else if (nCand.includes(nOut)) out = candidate;
    else out = `${out}\n\n${candidate}`;
  }
  return out || null;
}

/**
 * Calcule le plan de fusion/renommage/réordonnancement des blocs et séquences.
 * L'entrée doit être **post-audit** (doublons et quêtes inutiles déjà retirés).
 */
export function planRushSylvestreStructureFix(input: {
  blocks: readonly RushStructureBlock[];
}): RushStructurePlan {
  const issues: string[] = [];
  const aliasToSpec = new Map<string, number>();
  for (let i = 0; i < TARGETS.length; i++) {
    const spec = TARGETS[i];
    const titles = new Set([spec.title, ...spec.aliases].map(norm));
    for (const alias of titles) {
      if (aliasToSpec.has(alias)) {
        issues.push(`Alias de bloc en double : « ${alias} ».`);
      } else {
        aliasToSpec.set(alias, i);
      }
    }
  }

  const blocksBySpec = new Map<number, RushStructureBlock[]>();
  const unknownBlocks: RushStructureBlock[] = [];
  for (const block of input.blocks) {
    const specIndex = aliasToSpec.get(norm(block.title));
    if (specIndex === undefined) {
      unknownBlocks.push(block);
      continue;
    }
    const list = blocksBySpec.get(specIndex) ?? [];
    list.push(block);
    blocksBySpec.set(specIndex, list);
  }
  for (const block of unknownBlocks) {
    issues.push(`Bloc inconnu (non rattaché à la structure cible) : « ${block.title} ».`);
  }

  type SeqEntry = {
    sequence: RushStructureSequence;
    sourceBlock: RushStructureBlock;
    ownerSpec: number;
  };
  const entries: SeqEntry[] = [];
  for (const block of input.blocks) {
    const specIndex = aliasToSpec.get(norm(block.title));
    if (specIndex === undefined) continue;
    for (const sequence of block.sequences) {
      entries.push({ sequence, sourceBlock: block, ownerSpec: specIndex });
    }
  }

  // Déplacements ciblés de quêtes (ex. 1484-1486 → Prérequis Dofus primordiaux).
  for (let specIndex = 0; specIndex < TARGETS.length; specIndex++) {
    const pull = TARGETS[specIndex].pullQuestDbIds;
    if (!pull?.length) continue;
    for (const qid of pull) {
      const matches = entries.filter((entry) =>
        entry.sequence.questDbIds.map(Number).includes(qid)
      );
      if (matches.length === 0) continue;
      if (matches.length > 1) {
        issues.push(`Quête ${qid} en double avant restructuration.`);
      }
      for (const match of matches) match.ownerSpec = specIndex;
    }
  }

  const entriesBySpec = new Map<number, SeqEntry[]>();
  for (const entry of entries) {
    const list = entriesBySpec.get(entry.ownerSpec) ?? [];
    list.push(entry);
    entriesBySpec.set(entry.ownerSpec, list);
  }

  const blockUpdates: RushStructureBlockUpdate[] = [];
  const blockCreates: RushStructureBlockCreate[] = [];
  const blockDeletes: RushStructureBlockDelete[] = [];
  const sequenceMoves: RushStructureSequenceMove[] = [];
  const sequenceOrderUpdates: RushStructureSequenceOrderUpdate[] = [];
  const childMoves: RushStructureChildMove[] = [];

  for (let specIndex = 0; specIndex < TARGETS.length; specIndex++) {
    const spec = TARGETS[specIndex];
    const matched = [...(blocksBySpec.get(specIndex) ?? [])].sort(
      (a, b) => a.order - b.order || a.title.localeCompare(b.title)
    );

    if (matched.length === 0) {
      if (spec.createIfMissing) {
        blockCreates.push({
          key: spec.key,
          title: spec.title,
          order: specIndex,
          chapter: spec.chapter,
          chapterLabel: spec.chapterLabel,
          description: null,
          type: spec.type,
          dofusId: spec.dofusId,
          tips: null,
        });
      } else if ((entriesBySpec.get(specIndex)?.length ?? 0) > 0) {
        issues.push(
          `Bloc cible introuvable pour rattacher ${entriesBySpec.get(specIndex)!.length} séquence(s) : « ${spec.title} ».`
        );
      }
      continue;
    }

    // Survivant : le bloc qui porte le plus de séquences (moins de déplacements
    // de progression), puis le plus tôt dans la route.
    const survivor = [...matched].sort((a, b) => {
      if (b.sequences.length !== a.sequences.length) {
        return b.sequences.length - a.sequences.length;
      }
      return a.order - b.order || a.title.localeCompare(b.title);
    })[0];
    const orderedBlocks = [...matched].sort(
      (a, b) => a.order - b.order || a.title.localeCompare(b.title)
    );
    const specSeqs = [...(entriesBySpec.get(specIndex) ?? [])].sort((a, b) => {
      if (a.sourceBlock.order !== b.sourceBlock.order) {
        return a.sourceBlock.order - b.sourceBlock.order;
      }
      return a.sequence.order - b.sequence.order;
    });

    // Métadonnées du bloc cible.
    const nextTips = mergeTips(orderedBlocks);
    const next = {
      title: spec.title,
      order: specIndex,
      chapter: spec.chapter,
      chapterLabel: spec.chapterLabel,
      description: null,
      type: spec.type,
      dofusId: spec.dofusId,
      tips: nextTips,
    };
    const changes: string[] = [];
    const data: RushStructureBlockUpdate["data"] = {};
    if (survivor.title !== next.title) {
      data.title = next.title;
      changes.push(`titre : « ${survivor.title} » → « ${next.title} »`);
    }
    if (survivor.order !== next.order) {
      data.order = next.order;
      changes.push(`ordre ${survivor.order} → ${next.order}`);
    }
    if (survivor.chapter !== next.chapter) {
      data.chapter = next.chapter;
      changes.push(`chapitre ${survivor.chapter} → ${next.chapter}`);
    }
    if (survivor.chapterLabel !== next.chapterLabel) {
      data.chapterLabel = next.chapterLabel;
      changes.push(`libellé de chapitre → « ${next.chapterLabel} »`);
    }
    if ((survivor.description ?? null) !== next.description) {
      data.description = next.description;
      changes.push("description nettoyée");
    }
    if (survivor.type !== next.type) {
      data.type = next.type;
      changes.push(`type ${survivor.type} → ${next.type}`);
    }
    if ((survivor.dofusId ?? null) !== next.dofusId) {
      data.dofusId = next.dofusId;
      changes.push(`dofusId ${survivor.dofusId ?? "null"} → ${next.dofusId ?? "null"}`);
    }
    if ((survivor.tips ?? null) !== next.tips) {
      data.tips = next.tips;
      changes.push("tips fusionnés");
    }
    if (changes.length > 0) {
      blockUpdates.push({
        id: survivor.id,
        name: survivor.title,
        blockTitle: survivor.title,
        data,
        changes,
      });
    }

    let nextChildOrder = survivor.children?.length ?? 0;
    for (const block of matched) {
      if (block.id === survivor.id) continue;
      blockDeletes.push({ id: block.id, title: block.title });
      // Un sous-bloc (tips, obtention Dofus, séparateur…) ne doit jamais partir en
      // cascade avec le bloc fusionné : on le rattache à la fin du bloc survivant.
      for (const child of block.children ?? []) {
        childMoves.push({
          childId: child.id,
          childTitle: child.title,
          fromMilestoneId: block.id,
          toMilestoneId: survivor.id,
          position: RUSH_CHILD_POSITION_END,
          order: nextChildOrder,
        });
        nextChildOrder++;
      }
    }

    specSeqs.forEach((entry, index) => {
      const { sequence, sourceBlock } = entry;
      if (sourceBlock.id === survivor.id) {
        if (sequence.order !== index) {
          sequenceOrderUpdates.push({
            sequenceId: sequence.id,
            milestoneId: survivor.id,
            name: sequence.questDbIds.join(",") || sequence.id,
            order: index,
            previousOrder: sequence.order,
          });
        }
      } else {
        sequenceMoves.push({
          sequenceId: sequence.id,
          name: sequence.questDbIds.join(",") || sequence.id,
          questDbIds: sequence.questDbIds.map(Number),
          fromMilestoneId: sourceBlock.id,
          toMilestoneId: survivor.id,
          toMilestoneTitle: spec.title,
          order: index,
        });
      }
    });
  }

  // Un bloc inconnu empêche l'application : on préfère échouer explicitement.
  const noop =
    issues.length === 0 &&
    blockUpdates.length === 0 &&
    blockCreates.length === 0 &&
    blockDeletes.length === 0 &&
    sequenceMoves.length === 0 &&
    sequenceOrderUpdates.length === 0 &&
    childMoves.length === 0;

  return {
    blockUpdates,
    blockCreates,
    blockDeletes,
    sequenceMoves,
    sequenceOrderUpdates,
    childMoves,
    issues,
    noop,
  };
}
