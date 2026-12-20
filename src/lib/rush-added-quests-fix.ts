/**
 * Correction **données** des quêtes ajoutées au Rush Sylvestre (mesure du 20/12/2026).
 *
 * La base (543 séquences, locale = bêta) porte 6 quêtes ajoutées le 23/11 avec des
 * métadonnées incomplètes :
 *  - `625 Là-haut sur la montagne` manque (alors que 626 la requiert) ;
 *  - `626 Le pic qui glace` est rangée avant 2014 dans « Dofus des Veilleurs », loin
 *    de sa chaîne 619→624 du bloc Frigost, sans position, succès ni lien DPLN ;
 *  - `1317 Malédiction !` porte DEUX `prereq_text` (La destinée ET La fatalité, en ET),
 *    donc elle est impossible à valider ; le client dit « au choix » (710 | 711 | 1316) ;
 *  - `710 La destinée` / `711 La fatalité` n'ont ni alignement, ni prérequis, ni
 *    position de départ réelle (DofusDex donne l'étape du bateau, pas le lancement) ;
 *  - `614 Full contact`, `894`, `1939`, `1988` : positions non canoniques ou absentes,
 *    succès/liens/conseils manquants.
 *
 * Le module est **pur** : il calcule un plan (création de 625, déplacement de 626,
 * mises à jour) sans toucher la base ni muter l'entrée. `scripts/fix-rush-added-quests.ts`
 * l'applique en transaction (dry-run par défaut). Les définitions sont mesurées sur
 * DofusNoobs (pages des 6 quêtes + 625) et le graphe client.
 */

import { normalizeRushDungeonName } from "@/lib/rush-dungeon-names";
import {
  alignmentVariantTag,
  hasRushAlignmentVariantTag,
} from "@/lib/rush-alignment-variant";

export type RushFixTag = Record<string, unknown> & { type?: string };

export type RushFixSequence = {
  id: string;
  milestoneId: string;
  order: number;
  subGuideName: string;
  subGuideRef?: string | null;
  questDbIds: number[];
  alignReq?: string | null;
  mapPositions?: unknown;
  activityTags?: unknown;
  tips?: string | null;
  dofusdbUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  dungeonId?: string | null;
  dungeonIds?: string[];
};

export type RushFixBlock = {
  id: string;
  title: string;
  sequences: RushFixSequence[];
};

export type RushFixDungeon = { id: string; name: string };

export type RushFixUpdateData = {
  milestoneId?: string;
  order?: number;
  alignReq?: string | null;
  mapPositions?: unknown[];
  activityTags?: RushFixTag[];
  tips?: string | null;
  dofusdbUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  dungeonId?: string | null;
  dungeonIds?: string[];
};

export type RushFixUpdate = {
  id: string;
  name: string;
  questDbIds: number[];
  blockTitle: string;
  changes: string[];
  data: RushFixUpdateData;
};

export type RushFixCreateData = {
  milestoneId: string;
  order: number;
  subGuideRef: string;
  subGuideName: string;
  questDbIds: number[];
  mapPositions: unknown[];
  activityTags: RushFixTag[];
  tips: string | null;
  dofusdbUrl: string | null;
  dofuspourlesnoobsUrl: string | null;
  alignReq: string | null;
  dungeonId: string | null;
  dungeonIds: string[];
  isPartial: false;
  isPublished: false;
};

export type RushFixCreate = {
  questDbId: number;
  name: string;
  milestoneId: string;
  blockTitle: string;
  order: number;
  data: RushFixCreateData;
};

export type RushAddedQuestsPlan = {
  creates: RushFixCreate[];
  updates: RushFixUpdate[];
  issues: string[];
  noop: boolean;
};

const PENDING_SEQUENCE_PREFIX = "pending:";

/** Id temporaire d'une séquence pas encore créée (remplacé par l'id réel à l'écriture). */
export function pendingSequenceId(questDbId: number): string {
  return `${PENDING_SEQUENCE_PREFIX}${questDbId}`;
}

/** Remplace les ids `pending:<quête>` d'une structure JSON par les ids créés. */
export function resolvePendingSequenceIds<T>(
  value: T,
  idsByQuestId: ReadonlyMap<number, string>
): T {
  if (typeof value === "string" && value.startsWith(PENDING_SEQUENCE_PREFIX)) {
    const questDbId = Number(value.slice(PENDING_SEQUENCE_PREFIX.length));
    const resolved = Number.isInteger(questDbId) ? idsByQuestId.get(questDbId) : undefined;
    if (!resolved) {
      throw new Error(`Séquence créée introuvable pour l'id temporaire « ${value} ».`);
    }
    return resolved as T;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => resolvePendingSequenceIds(entry, idsByQuestId)) as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = resolvePendingSequenceIds(entry, idsByQuestId);
    }
    return out as T;
  }
  return value;
}

type QuestPos = {
  x: number;
  y: number;
  label: string;
  allowZaap?: boolean;
  zaapX?: number;
  zaapY?: number;
};

type QuestSuccess = { name: string; id: string; iconId: number };

type QuestDungeon = { name: string; tagName: string };

export type RushAddedQuestDefinition = {
  questDbId: number;
  name: string;
  pos?: QuestPos;
  alignReq?: string;
  /** Variante exclusive selon la cité, HORS série Ali (La destinée / La fatalité). */
  alignmentVariant?: boolean;
  tips?: string;
  dplnUrl?: string;
  dofusdbUrl?: string;
  success?: QuestSuccess;
  prereqs?: number[];
  dungeon?: QuestDungeon;
};

const DOFUSDB = (id: number) => `https://dofusdb.fr/fr/database/quest/${id}`;

const ADDED_QUESTS: readonly RushAddedQuestDefinition[] = [
  {
    questDbId: 614,
    name: "Full contact",
    pos: { x: -77, y: -42, label: "La Bourgade" },
    dofusdbUrl: DOFUSDB(614),
    dplnUrl: "https://www.dofuspourlesnoobs.com/full-contact.html",
    success: { name: "Fri carré", id: "552", iconId: 459 },
    prereqs: [613],
    tips: "Lance la quête auprès de la Maire Cantille à La Bourgade [-77, -42] : 23 PNJ à saluer dans la bourgade (dont le phare en [-85, -36]). Aucun combat ni donjon — idéale à faire pendant l'attente des Monologues du vaccin.",
  },
  {
    questDbId: 894,
    name: "Mieux vaut ne pas se fier à la première impression",
    pos: { x: 7, y: -19, label: "Bibliothèque d'Astrub" },
    dofusdbUrl: DOFUSDB(894),
    dplnUrl:
      "https://www.dofuspourlesnoobs.com/mieux-vaut-ne-pas-se-fier-a-la-premiere-impression.html",
    success: { name: "L'osmose", id: "585", iconId: 203 },
    tips: "Quête annexe sans prérequis (niveau 20 conseillé), lancée auprès de Prim à la bibliothèque d'Astrub [7, -19]. Prévoir 100 kamas, 5 Laines de Bouftou, 3 Limaille collante (tas de limaille en [9,-19], [10,-19] et [10,-20]) et 5 Crottes de Milirat (Milirats Strubiens aux égouts [5,-17]) ; combats contre 2 groupes de 3 Bandits Manchés ([-2,-21] et [-1,-21]), un tas de limaille et 5 Milirats. Ouvre « À la recherche des instants perdus ».",
  },
  {
    questDbId: 710,
    name: "La destinée",
    pos: { x: -32, y: -57, label: "Bonta" },
    alignReq: "bontarien",
    alignmentVariant: true,
    dofusdbUrl: DOFUSDB(710),
    dplnUrl: "https://www.dofuspourlesnoobs.com/la-destinee.html",
    success: { name: "L'âme de glace", id: "554", iconId: 459 },
    prereqs: [55, 612],
    tips: "Variante Bontarienne (lancement auprès d'Amayiro à Bonta [-32, -57]). Prérequis : Être Bontarien, Entraînement avec Tarche et La terre banquise (étape du bateau à [-34, -16]). Aucun combat, aucun donjon ; ouvre « Malédiction ! ».",
  },
  {
    questDbId: 711,
    name: "La fatalité",
    pos: { x: -25, y: 33, label: "Brâkmar" },
    alignReq: "brakmarien",
    alignmentVariant: true,
    dofusdbUrl: DOFUSDB(711),
    dplnUrl: "https://www.dofuspourlesnoobs.com/la-fataliteacute-prologue.html",
    success: { name: "L'âme de glace", id: "554", iconId: 459 },
    prereqs: [375, 612],
    tips: "Variante Brâkmarienne (lancement auprès d'Oto Mustam à Brâkmar [-25, 33]). Prérequis : Être Brâkmarien, Cliquetis fou et La terre banquise (étape du bateau à [-34, -16]). Aucun combat, aucun donjon ; ouvre « Malédiction ! ».",
  },
  {
    questDbId: 1939,
    name: "L'arme fatale",
    pos: { x: -10, y: -31, label: "Roche nécronyx", zaapX: -5, zaapY: -23 },
    dofusdbUrl: DOFUSDB(1939),
    dplnUrl: "https://www.dofuspourlesnoobs.com/l-arme-fatale.html",
    success: { name: "L'armée des morts", id: "1651", iconId: 459 },
    prereqs: [1938],
    tips: "Départ au Domaine des dieux (statue du temple de classe) auprès de Gobanos, puis roche nécronyx en [-10, -31] (zaap Plaine des Porkass [-5, -23]). Prévoir 5 Écume de mer, 5 Salikrone, 5 Patelle, 5 Bois d'Aquajou, 5 Quisnoa, 3 Pierre Angulaire, 3 Sel de Baleine et 2 Étoffe de la Cour Sombre ; drop 1 sacrifice de chaque (Maudits en Pyramide Maudite, Goules en Terres Désacrées, Armutins au Bastion des froides légions, Brûlâmes à la Caserne du Jour sans fin), taux de base 3 %. Aucun donjon ; donne le sort permanent Nécronyx.",
  },
  {
    questDbId: 1988,
    name: "L'histoire en mouvement",
    pos: { x: 7, y: -19, label: "Bibliothèque d'Astrub" },
    dofusdbUrl: DOFUSDB(1988),
    dplnUrl: "https://www.dofuspourlesnoobs.com/l-histoire-en-mouvement.html",
    success: { name: "La grande biblioquête", id: "1672", iconId: 203 },
    prereqs: [1960],
    tips: "Lance la quête auprès d'Aisling au 1er étage de la bibliothèque d'Astrub [7, -19], puis parle à Oz Dralett au 2e étage. Récupère le Livre calciné en [7, -16] (cliquer sur le Moule : combat contre le Feu de la force, réalisable en groupe) et rapporte-le à Aisling. Ouvre « Restauration rapide » ; succès La grande biblioquête.",
  },
  {
    questDbId: 625,
    name: "Là-haut sur la montagne",
    pos: { x: -61, y: -69, label: "Les Crocs de verre", allowZaap: false },
    dofusdbUrl: DOFUSDB(625),
    dplnUrl: "https://www.dofuspourlesnoobs.com/lagrave-haut-sur-la-montagne.html",
    success: { name: "Halte au péage", id: "553", iconId: 459 },
    prereqs: [624],
    dungeon: { name: "Cavernes du Kolosso", tagName: "Cavernes du Kolosso (niv. 190)" },
    tips: "Prérequis : niveau 190 et « Sans ma barbe, quelle barbe ». Parle au Professeur Xa aux Crocs de verre [-61, -69] et vaincs le Kolosso dans les Cavernes du Kolosso. Ouvre « Le pic qui glace » et l'accès au Mont Torrideau.",
  },
  {
    questDbId: 626,
    name: "Le pic qui glace",
    pos: { x: -63, y: -75, label: "Mont Torrideau", allowZaap: false },
    dofusdbUrl: DOFUSDB(626),
    dplnUrl: "https://www.dofuspourlesnoobs.com/le-pic-qui-glace.html",
    success: { name: "Halte au péage", id: "553", iconId: 459 },
    prereqs: [625],
    dungeon: {
      name: "Antichambre des Gloursons",
      tagName: "Antichambre des Gloursons (niv. 190)",
    },
    tips: "Prérequis : niveau 190 et « Là-haut sur la montagne ». Parle à Willy La Bille au Mont Torrideau [-63, -75] et vaincs le Glourséleste dans l'Antichambre des Gloursons. Débloque l'accès à Frigost 3 ; requise par « La dernière barbe avant la fin du monde » et « La garde meurt mais ne se rend pas ».",
  },
];

const NEUTRAL_VARIANT_QUEST_ID = 1316;
const MALEDICTION_QUEST_ID = 1317;
const ALIGNMENT_ALTERNATIVES = [710, 711, 1316] as const;
const QUEST_625_ID = 625;
const QUEST_626_ID = 626;
const ANCHOR_624_ID = 624;

const REQUIRED_EXISTING_QUESTS = [
  614, 626, 710, 711, 894, 1939, 1988, 1316, 1317, 55, 375, 612, 613, 624, 1938, 1960,
] as const;

const REQUIRED_DUNGEONS = ["Cavernes du Kolosso", "Antichambre des Gloursons"] as const;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function normalizeText(value: unknown): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function tagsOf(value: unknown): RushFixTag[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is RushFixTag => Boolean(entry) && typeof entry === "object"
  ).map((entry) => ({ ...entry }));
}

function posTagName(x: number, y: number): string {
  return `[${x},${y}]`;
}

type SequenceRef = { id: string; name: string };

type TagContext = {
  prereqRef: (questDbId: number) => SequenceRef;
  seqIdOf: (questDbId: number) => string | null;
  seqNameOf: (questDbId: number) => string | null;
};

function applyTagSpecs(
  currentTags: readonly RushFixTag[],
  spec: RushAddedQuestDefinition,
  ctx: TagContext
): { tags: RushFixTag[]; changes: string[] } {
  let tags = currentTags.map((tag) => ({ ...tag }));
  const changes: string[] = [];

  const changedSince = (before: string) => canonicalJson(tags) !== before;

  // 1. Position canonique (remplace un tag malformé x/y/label sans `name`).
  if (spec.pos) {
    const before = canonicalJson(tags);
    const existingPosIndex = tags.findIndex((tag) => tag.type === "pos_tags");
    const existingPos = existingPosIndex >= 0 ? tags[existingPosIndex] : undefined;
    const desiredName = posTagName(spec.pos.x, spec.pos.y);
    const sameCoords =
      existingPos !== undefined &&
      (existingPos.name === desiredName ||
        (Number(existingPos.x) === spec.pos.x && Number(existingPos.y) === spec.pos.y));
    const preservedMapId =
      sameCoords && existingPos?.mapId !== undefined ? { mapId: existingPos.mapId } : {};
    const nextPos: RushFixTag = {
      type: "pos_tags",
      name: desiredName,
      worldId: 1,
      allowZaap: spec.pos.allowZaap ?? true,
      ...(spec.pos.zaapX !== undefined && spec.pos.zaapY !== undefined
        ? { zaapX: spec.pos.zaapX, zaapY: spec.pos.zaapY }
        : {}),
      ...preservedMapId,
    };
    tags = tags.filter((tag) => tag.type !== "pos_tags");
    if (existingPosIndex >= 0) {
      tags.splice(Math.min(existingPosIndex, tags.length), 0, nextPos);
    } else {
      tags.push(nextPos);
    }
    if (changedSince(before)) changes.push(`tag pos_tags ${desiredName}`);
  }

  // 2. Succès officiel (id Ankama stable + icône client).
  if (spec.success) {
    const before = canonicalJson(tags);
    const desired: RushFixTag = {
      type: "succes",
      name: spec.success.name,
      id: spec.success.id,
      iconId: spec.success.iconId,
    };
    const matches = (tag: RushFixTag) =>
      tag.type === "succes" &&
      (String(tag.id ?? "") === spec.success!.id ||
        normalizeText(tag.name) === normalizeText(spec.success!.name));
    const firstIndex = tags.findIndex(matches);
    tags = tags.filter((tag) => !matches(tag));
    if (firstIndex >= 0) {
      tags.splice(Math.min(firstIndex, tags.length), 0, desired);
    } else {
      tags.push(desired);
    }
    if (changedSince(before)) changes.push(`succès ${spec.success.name}`);
  }

  // 3. Prérequis explicites (ET), résolus par id de séquence stable (T-2c).
  for (const prereqQuestId of spec.prereqs ?? []) {
    const before = canonicalJson(tags);
    const ref = ctx.prereqRef(prereqQuestId);
    const desired: RushFixTag = { type: "prereq_text", id: ref.id, name: ref.name };
    const matches = (tag: RushFixTag) =>
      tag.type === "prereq_text" &&
      ((typeof tag.id === "string" && tag.id === ref.id) ||
        normalizeText(tag.name) === normalizeText(ref.name));
    const firstIndex = tags.findIndex(matches);
    tags = tags.filter((tag) => !matches(tag));
    if (firstIndex >= 0) {
      tags.splice(Math.min(firstIndex, tags.length), 0, desired);
    } else {
      tags.push(desired);
    }
    if (changedSince(before)) changes.push(`prérequis ${ref.name}`);
  }

  // 4. Donjon requis (tag affiché + ids internes gérés à part par le plan).
  if (spec.dungeon) {
    const before = canonicalJson(tags);
    const desired: RushFixTag = { type: "donjon", name: spec.dungeon.tagName };
    const matches = (tag: RushFixTag) =>
      tag.type === "donjon" &&
      normalizeText(tag.name) === normalizeText(spec.dungeon!.tagName);
    const firstIndex = tags.findIndex(matches);
    tags = tags.filter((tag) => !matches(tag));
    if (firstIndex >= 0) {
      tags.splice(Math.min(firstIndex, tags.length), 0, desired);
    } else {
      tags.push(desired);
    }
    if (changedSince(before)) changes.push(`donjon ${spec.dungeon.name}`);
  }

  // 5. Variante d'alignement hors série de cité (filtrée par la route, pas comptée Ali).
  if (spec.alignmentVariant) {
    const before = canonicalJson(tags);
    if (!hasRushAlignmentVariantTag({ activityTags: tags })) {
      tags.push(alignmentVariantTag());
    }
    if (changedSince(before)) changes.push("variante d'alignement (hors série)");
  }

  return { tags, changes };
}

function applyMaledictionTags(
  currentTags: readonly RushFixTag[],
  ctx: TagContext
): { tags: RushFixTag[]; changes: string[] } {
  let tags = currentTags.map((tag) => ({ ...tag }));
  const changes: string[] = [];

  const variantIds = new Set<string>();
  const variantNames = new Set<string>();
  for (const questId of [710, 711]) {
    const id = ctx.seqIdOf(questId);
    if (id) variantIds.add(id);
    const name = ctx.seqNameOf(questId);
    if (name) variantNames.add(normalizeText(name));
  }

  // Retire les deux prérequis ET (La destinée + La fatalité) issus de l'ajout du 23/11.
  const beforeRemoval = canonicalJson(tags);
  tags = tags.filter((tag) => {
    if (tag.type !== "prereq_text") return true;
    const id = typeof tag.id === "string" ? tag.id : null;
    const name = normalizeText(tag.name);
    return !((id && variantIds.has(id)) || (name && variantNames.has(name)));
  });
  if (canonicalJson(tags) !== beforeRemoval) {
    changes.push("prérequis La destinée / La fatalité retirés (variantes exclusives)");
  }

  // Groupe « au choix » du client : une seule des trois variantes suffit.
  const beforeExpr = canonicalJson(tags);
  const desiredExpr: RushFixTag = {
    type: "prereq_expr",
    name: "Au choix",
    alternatives: ALIGNMENT_ALTERNATIVES.map((questId) => ({ questId })),
  };
  const firstExprIndex = tags.findIndex((tag) => tag.type === "prereq_expr");
  tags = tags.filter((tag) => tag.type !== "prereq_expr");
  if (firstExprIndex >= 0) {
    tags.splice(Math.min(firstExprIndex, tags.length), 0, desiredExpr);
  } else {
    tags.push(desiredExpr);
  }
  if (canonicalJson(tags) !== beforeExpr) {
    changes.push("prérequis « au choix » : La destinée | La fatalité | La rivalité");
  }

  return { tags, changes };
}

type PendingUpdate = {
  sequence: RushFixSequence;
  blockTitle: string;
  data: RushFixUpdateData;
  changes: string[];
};

function addPendingUpdate(
  map: Map<string, PendingUpdate>,
  sequence: RushFixSequence,
  blockTitle: string,
  data: RushFixUpdateData,
  changes: string[]
): void {
  if (changes.length === 0) return;
  const existing = map.get(sequence.id);
  if (existing) {
    existing.data = { ...existing.data, ...data };
    existing.changes.push(...changes);
    return;
  }
  map.set(sequence.id, { sequence, blockTitle, data: { ...data }, changes: [...changes] });
}

function assignOrder(
  map: Map<string, PendingUpdate>,
  sequence: RushFixSequence,
  sourceBlock: RushFixBlock,
  targetBlock: RushFixBlock,
  nextOrder: number
): void {
  const data: RushFixUpdateData = {};
  const changes: string[] = [];
  if (sequence.milestoneId !== targetBlock.id) {
    data.milestoneId = targetBlock.id;
    changes.push(`déplacée vers « ${targetBlock.title} »`);
  }
  if (sequence.order !== nextOrder) {
    data.order = nextOrder;
    changes.push(`ordre ${sequence.order} → ${nextOrder}`);
  }
  if (changes.length) addPendingUpdate(map, sequence, sourceBlock.title, data, changes);
}

export function planRushAddedQuestsFix(input: {
  blocks: readonly RushFixBlock[];
  dungeons: readonly RushFixDungeon[];
}): RushAddedQuestsPlan {
  const { blocks, dungeons } = input;
  const issues: string[] = [];

  const byQuestId = new Map<number, Array<{ sequence: RushFixSequence; block: RushFixBlock }>>();
  for (const block of blocks) {
    for (const sequence of block.sequences) {
      for (const rawId of sequence.questDbIds ?? []) {
        const questDbId = Number(rawId);
        if (!Number.isInteger(questDbId)) continue;
        const list = byQuestId.get(questDbId) ?? [];
        list.push({ sequence, block });
        byQuestId.set(questDbId, list);
      }
    }
  }

  const findOne = (
    questDbId: number,
    required: boolean
  ): { sequence: RushFixSequence; block: RushFixBlock } | null => {
    const hits = byQuestId.get(questDbId) ?? [];
    if (hits.length === 0) {
      if (required) issues.push(`Quête ${questDbId} introuvable dans le guide.`);
      return null;
    }
    if (hits.length > 1) {
      issues.push(`Quête ${questDbId} présente ${hits.length} fois dans le guide.`);
      return null;
    }
    return hits[0];
  };

  const resolved = new Map<number, { sequence: RushFixSequence; block: RushFixBlock }>();
  for (const questDbId of REQUIRED_EXISTING_QUESTS) {
    const hit = findOne(questDbId, true);
    if (hit) resolved.set(questDbId, hit);
  }
  const existing625 = findOne(QUEST_625_ID, false);
  if (existing625) resolved.set(QUEST_625_ID, existing625);

  const dungeonIds = new Map<string, string>();
  for (const dungeon of dungeons) {
    dungeonIds.set(normalizeRushDungeonName(dungeon.name), dungeon.id);
  }
  for (const dungeonName of REQUIRED_DUNGEONS) {
    if (!dungeonIds.get(normalizeRushDungeonName(dungeonName))) {
      issues.push(`Donjon « ${dungeonName} » introuvable dans le catalogue.`);
    }
  }

  if (issues.length > 0) {
    return { creates: [], updates: [], issues, noop: false };
  }

  const seqOf = (questDbId: number): RushFixSequence => resolved.get(questDbId)!.sequence;
  const blockOf = (questDbId: number): RushFixBlock => resolved.get(questDbId)!.block;
  const seqNameByQuestId = new Map<number, string>();
  for (const [questDbId, entry] of resolved) {
    seqNameByQuestId.set(questDbId, entry.sequence.subGuideName.trim());
  }
  seqNameByQuestId.set(QUEST_625_ID, "Là-haut sur la montagne");

  const ctx: TagContext = {
    prereqRef: (questDbId) => {
      const existing = resolved.get(questDbId);
      if (existing) {
        return { id: existing.sequence.id, name: existing.sequence.subGuideName.trim() };
      }
      if (questDbId === QUEST_625_ID && !existing625) {
        return { id: pendingSequenceId(QUEST_625_ID), name: "Là-haut sur la montagne" };
      }
      throw new Error(`Référence de prérequis introuvable : quête ${questDbId}.`);
    },
    seqIdOf: (questDbId) => resolved.get(questDbId)?.sequence.id ?? null,
    seqNameOf: (questDbId) => seqNameByQuestId.get(questDbId) ?? null,
  };

  const pendingUpdates = new Map<string, PendingUpdate>();
  const anchor624 = seqOf(ANCHOR_624_ID);
  const seq626 = seqOf(QUEST_626_ID);
  const targetBlock = blockOf(ANCHOR_624_ID);

  // ── 1. Structure : 624 → 625 → 626 dans le bloc Frigost ─────────────────────
  const movingIds = new Set<string>([seq626.id]);
  if (existing625) movingIds.add(existing625.sequence.id);

  const targetSorted = [...targetBlock.sequences].sort((a, b) => a.order - b.order);
  const targetAnchorIndex = targetSorted.findIndex((entry) => entry.id === anchor624.id);
  const alreadyPositioned =
    Boolean(existing625) &&
    existing625!.block.id === targetBlock.id &&
    seq626.milestoneId === targetBlock.id &&
    targetSorted[targetAnchorIndex + 1]?.id === existing625!.sequence.id &&
    targetSorted[targetAnchorIndex + 2]?.id === seq626.id;

  let created625Order: number | null = null;

  if (!alreadyPositioned) {
    const affectedBlocks = new Set<RushFixBlock>([targetBlock]);
    if (existing625) affectedBlocks.add(existing625.block);
    affectedBlocks.add(blockOf(QUEST_626_ID));

    for (const block of affectedBlocks) {
      const originalSorted = [...block.sequences].sort((a, b) => a.order - b.order);
      const base = originalSorted[0]?.order ?? 0;
      const remaining = originalSorted.filter((entry) => !movingIds.has(entry.id));

      if (block.id !== targetBlock.id) {
        remaining.forEach((sequence, index) => {
          assignOrder(
            pendingUpdates,
            sequence,
            block,
            block,
            base + index
          );
        });
        continue;
      }

      const remainingAnchorIndex = remaining.findIndex((entry) => entry.id === anchor624.id);
      const desired: Array<{ kind: "new" } | { kind: "existing"; sequence: RushFixSequence }> = [];
      desired.push(...remaining.slice(0, remainingAnchorIndex + 1).map((sequence) => ({
        kind: "existing" as const,
        sequence,
      })));
      desired.push(existing625 ? { kind: "existing", sequence: existing625.sequence } : { kind: "new" });
      desired.push({ kind: "existing", sequence: seq626 });
      desired.push(...remaining.slice(remainingAnchorIndex + 1).map((sequence) => ({
        kind: "existing" as const,
        sequence,
      })));

      desired.forEach((entry, index) => {
        const nextOrder = base + index;
        if (entry.kind === "new") {
          created625Order = nextOrder;
          return;
        }
        const sourceBlock = blocks.find((candidate) =>
          candidate.sequences.some((sequence) => sequence.id === entry.sequence.id)
        )!;
        assignOrder(pendingUpdates, entry.sequence, sourceBlock, targetBlock, nextOrder);
      });
    }
  }

  // ── 2. Métadonnées des quêtes existantes ────────────────────────────────────
  for (const spec of ADDED_QUESTS) {
    const entry = resolved.get(spec.questDbId);
    if (!entry || spec.questDbId === QUEST_625_ID) continue;
    const sequence = entry.sequence;
    const data: RushFixUpdateData = {};
    const changes: string[] = [];

    if (spec.alignReq && (sequence.alignReq ?? null) !== spec.alignReq) {
      data.alignReq = spec.alignReq;
      changes.push(`alignement ${spec.alignReq}`);
    }

    if (spec.pos) {
      const desiredPositions = [
        { x: spec.pos.x, y: spec.pos.y, label: spec.pos.label, worldId: 1 },
      ];
      if (canonicalJson(sequence.mapPositions ?? []) !== canonicalJson(desiredPositions)) {
        data.mapPositions = desiredPositions;
        changes.push(`position ${posTagName(spec.pos.x, spec.pos.y)}`);
      }
    }

    const tagResult = applyTagSpecs(tagsOf(sequence.activityTags), spec, ctx);
    if (canonicalJson(tagResult.tags) !== canonicalJson(tagsOf(sequence.activityTags))) {
      data.activityTags = tagResult.tags;
      changes.push(...tagResult.changes);
    }

    if (spec.tips !== undefined && (sequence.tips ?? null) !== spec.tips) {
      data.tips = spec.tips;
      changes.push("conseil");
    }
    if (spec.dofusdbUrl && (sequence.dofusdbUrl ?? null) !== spec.dofusdbUrl) {
      data.dofusdbUrl = spec.dofusdbUrl;
      changes.push("lien DofusDB");
    }
    if (spec.dplnUrl && (sequence.dofuspourlesnoobsUrl ?? null) !== spec.dplnUrl) {
      data.dofuspourlesnoobsUrl = spec.dplnUrl;
      changes.push("lien DofusNoobs");
    }
    if (spec.dungeon) {
      const internalId = dungeonIds.get(normalizeRushDungeonName(spec.dungeon.name))!;
      const currentIds = sequence.dungeonIds ?? [];
      if (
        sequence.dungeonId !== internalId ||
        currentIds.length !== 1 ||
        currentIds[0] !== internalId
      ) {
        data.dungeonId = internalId;
        data.dungeonIds = [internalId];
        changes.push(`liaison donjon ${spec.dungeon.name}`);
      }
    }

    if (changes.length > 0) {
      addPendingUpdate(pendingUpdates, sequence, entry.block.title, data, changes);
    }
  }

  // 625 existante (rejeu partiel) : mêmes métadonnées, pas de création.
  if (existing625) {
    const spec625 = ADDED_QUESTS.find((spec) => spec.questDbId === QUEST_625_ID)!;
    const sequence = existing625.sequence;
    const data: RushFixUpdateData = {};
    const changes: string[] = [];
    if (spec625.pos) {
      const desiredPositions = [
        { x: spec625.pos.x, y: spec625.pos.y, label: spec625.pos.label, worldId: 1 },
      ];
      if (canonicalJson(sequence.mapPositions ?? []) !== canonicalJson(desiredPositions)) {
        data.mapPositions = desiredPositions;
        changes.push(`position ${posTagName(spec625.pos.x, spec625.pos.y)}`);
      }
    }
    const tagResult = applyTagSpecs(tagsOf(sequence.activityTags), spec625, ctx);
    if (canonicalJson(tagResult.tags) !== canonicalJson(tagsOf(sequence.activityTags))) {
      data.activityTags = tagResult.tags;
      changes.push(...tagResult.changes);
    }
    if (spec625.tips !== undefined && (sequence.tips ?? null) !== spec625.tips) {
      data.tips = spec625.tips;
      changes.push("conseil");
    }
    if (spec625.dofusdbUrl && (sequence.dofusdbUrl ?? null) !== spec625.dofusdbUrl) {
      data.dofusdbUrl = spec625.dofusdbUrl;
      changes.push("lien DofusDB");
    }
    if (spec625.dplnUrl && (sequence.dofuspourlesnoobsUrl ?? null) !== spec625.dplnUrl) {
      data.dofuspourlesnoobsUrl = spec625.dplnUrl;
      changes.push("lien DofusNoobs");
    }
    if (spec625.dungeon) {
      const internalId = dungeonIds.get(normalizeRushDungeonName(spec625.dungeon.name))!;
      const currentIds = sequence.dungeonIds ?? [];
      if (
        sequence.dungeonId !== internalId ||
        currentIds.length !== 1 ||
        currentIds[0] !== internalId
      ) {
        data.dungeonId = internalId;
        data.dungeonIds = [internalId];
        changes.push(`liaison donjon ${spec625.dungeon.name}`);
      }
    }
    if (changes.length > 0) {
      addPendingUpdate(pendingUpdates, sequence, existing625.block.title, data, changes);
    }
  }

  // ── 3. Variantes d'alignement : 1316 neutre + 1317 en « au choix » ──────────
  const seq1316 = seqOf(NEUTRAL_VARIANT_QUEST_ID);
  const data1316: RushFixUpdateData = {};
  const changes1316: string[] = [];
  if ((seq1316.alignReq ?? null) !== "neutre") {
    data1316.alignReq = "neutre";
    changes1316.push("alignement neutre");
  }
  const tags1316 = tagsOf(seq1316.activityTags);
  if (!hasRushAlignmentVariantTag({ activityTags: tags1316 })) {
    data1316.activityTags = [...tags1316, alignmentVariantTag()];
    changes1316.push("variante d'alignement (hors série)");
  }
  if (changes1316.length > 0) {
    addPendingUpdate(
      pendingUpdates,
      seq1316,
      blockOf(NEUTRAL_VARIANT_QUEST_ID).title,
      data1316,
      changes1316
    );
  }
  const seq1317 = seqOf(MALEDICTION_QUEST_ID);
  const maledictionTags = applyMaledictionTags(tagsOf(seq1317.activityTags), ctx);
  if (
    canonicalJson(maledictionTags.tags) !== canonicalJson(tagsOf(seq1317.activityTags))
  ) {
    addPendingUpdate(
      pendingUpdates,
      seq1317,
      blockOf(MALEDICTION_QUEST_ID).title,
      { activityTags: maledictionTags.tags },
      maledictionTags.changes
    );
  }

  // ── 4. Création de 625 si absente ───────────────────────────────────────────
  const creates: RushFixCreate[] = [];
  if (!existing625) {
    const spec625 = ADDED_QUESTS.find((spec) => spec.questDbId === QUEST_625_ID)!;
    if (created625Order === null) {
      issues.push("Ordre cible de la quête 625 introuvable (ancre 624).");
      return { creates: [], updates: [], issues, noop: false };
    }
    const tagResult = applyTagSpecs([], spec625, ctx);
    const internalDungeonId = dungeonIds.get(
      normalizeRushDungeonName(spec625.dungeon!.name)
    )!;
    creates.push({
      questDbId: QUEST_625_ID,
      name: spec625.name,
      milestoneId: targetBlock.id,
      blockTitle: targetBlock.title,
      order: created625Order,
      data: {
        milestoneId: targetBlock.id,
        order: created625Order,
        subGuideRef: spec625.name,
        subGuideName: spec625.name,
        questDbIds: [QUEST_625_ID],
        mapPositions: [
          {
            x: spec625.pos!.x,
            y: spec625.pos!.y,
            label: spec625.pos!.label,
            worldId: 1,
          },
        ],
        activityTags: tagResult.tags,
        tips: spec625.tips ?? null,
        dofusdbUrl: spec625.dofusdbUrl ?? null,
        dofuspourlesnoobsUrl: spec625.dplnUrl ?? null,
        alignReq: null,
        dungeonId: internalDungeonId,
        dungeonIds: [internalDungeonId],
        isPartial: false,
        isPublished: false,
      },
    });
  }

  const updates: RushFixUpdate[] = [...pendingUpdates.values()].map((entry) => ({
    id: entry.sequence.id,
    name: entry.sequence.subGuideName,
    questDbIds: [...(entry.sequence.questDbIds ?? [])],
    blockTitle: entry.blockTitle,
    changes: entry.changes,
    data: entry.data,
  }));

  return {
    creates,
    updates,
    issues,
    noop: creates.length === 0 && updates.length === 0,
  };
}
