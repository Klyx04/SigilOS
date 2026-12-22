/**
 * Audit exhaustif du guide **Rush Sylvestre** (22/12/2026, corrigé après
 * confrontation Dofusyelle / Ganymède / client 3.8.4.9) — plan de correction
 * des **données** du guide `rush-sylvestre`.
 *
 * Mesure :
 *  · **2 ajouts** : `2566 Patt patrouille` (quête de classe Bellaphone, 20ᵉ classe ;
 *    les 19 autres sont déjà dans le guide) et `651 Les rescapés de Frigost`
 *    (chaîne 650 → 7 quêtes Frigost → 651, recross-check DofusNoobs) ;
 *  · **21 quêtes non nécessaires** (bloc « Dofus des Veilleurs » : 12 quêtes
 *    d'accès aux dimensions + `1858/1859`, `1939`, `2014` ; Frigost `597/611` ;
 *    `703` ; `2538` ; `158`). Les 6 quêtes nécessaires à « Bienvenue à Frigost »
 *    et « L'essentiel est dans Lac Gelé » (`614`, `577-579`, `628-629`) sont
 *    conservées / restaurées ;
 *  · **3 doublons** de `questDbIds` (`1962`, `2424`, `2122`) ;
 *  · **2 prérequis obsolètes retirés** (`1781←1423`, `231←1462`) et **24 liens
 *    de prérequis conservés** (sur 71 liens DofusNoobs : 46 « bloque une étape »
 *    dont `2136←2051`, et 1 conditionnel `2411←2050`, sont des avertissements,
 *    pas des prérequis).
 *
 * Décisions de l'audit : le Dofus Argenté n'est requis qu'en **objet**
 * (échangeable après 124 jours), pas via ses 58 quêtes ; `2051 Le silence est
 * d'Aure` est **hors route** (à ne pas lancer avant `2136`, sinon Rathrosk
 * disparaît) et les 25 quêtes `1487-1516` (`Le pays des Vermeils`) ne servent
 * qu'à `2051`. Les 40 quêtes Dofus Argenté et `2051` ne sont donc pas ajoutées.
 *
 * Le module est **pur** : il calcule un plan sans toucher la base ni muter l'entrée.
 * `scripts/fix-rush-sylvestre-audit.ts` l'applique en transaction (dry-run par défaut).
 */

import auditRaw from "@/data/rush-sylvestre-audit-fix.json";
import { pendingSequenceId } from "@/lib/rush-added-quests-fix";

export type RushAuditTag = Record<string, unknown> & { type?: string };

export type RushAuditSequence = {
  id: string;
  milestoneId: string;
  order: number;
  subGuideName: string;
  subGuideRef?: string | null;
  questDbIds: number[];
  alignReq?: string | null;
  alignOrderCode?: string | null;
  alignLevelReq?: number | null;
  classReq?: string | null;
  mapPositions?: unknown;
  activityTags?: unknown;
  tips?: string | null;
  note?: string | null;
  dofusdbUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  dungeonId?: string | null;
  dungeonIds?: string[];
  isOptional?: boolean;
  isPartial?: boolean;
  isPublished?: boolean;
};

export type RushAuditBlock = {
  id: string;
  title: string;
  sequences: readonly RushAuditSequence[];
};

export type RushAuditRemovalReason = "unnecessary" | "duplicate";

export type RushAuditRemoval = {
  sequenceId: string;
  name: string;
  questDbIds: number[];
  blockTitle: string;
  reason: RushAuditRemovalReason;
};

export type RushAuditUpdateData = {
  order?: number;
  activityTags?: RushAuditTag[];
};

export type RushAuditUpdate = {
  id: string;
  name: string;
  questDbIds: number[];
  blockTitle: string;
  changes: string[];
  data: RushAuditUpdateData;
};

export type RushAuditCreateData = {
  milestoneId: string;
  order: number;
  subGuideRef: string;
  subGuideName: string;
  questDbIds: number[];
  mapPositions: unknown[];
  activityTags: RushAuditTag[];
  constraints: unknown | null;
  tips: string | null;
  note: string | null;
  dofusdbUrl: string;
  dofuspourlesnoobsUrl: string;
  alignReq: null;
  alignOrderCode: null;
  alignLevelReq: null;
  classReq: string | null;
  dungeonId: null;
  dungeonIds: string[];
  isPartial: false;
  isPublished: false;
};

export type RushAuditCreate = {
  questDbId: number;
  name: string;
  blockTitle: string;
  order: number;
  data: RushAuditCreateData;
};

export type RushSylvestreAuditPlan = {
  removals: RushAuditRemoval[];
  creates: RushAuditCreate[];
  updates: RushAuditUpdate[];
  issues: string[];
  noop: boolean;
};

type AuditSuccess = { id: string; name: string; iconId: number };
type AuditPosition = { x: number; y: number; zone: string; worldId: number };
type AuditAddition = {
  questDbId: number;
  name: string;
  block: string | null;
  prereqs: number[];
  success: AuditSuccess | null;
  classReq: string | null;
  position: AuditPosition | null;
  dofusdbUrl: string;
  dplnUrl: string;
  extraTags: RushAuditTag[];
  tips: string | null;
  note?: string | null;
  mapPositions?: unknown[];
  constraints?: unknown | null;
};
type AuditInsertion = {
  block: string;
  /** Titres équivalents (avant/après restructuration) pour retrouver le bloc. */
  blockAliases?: string[];
  anchor: number | null;
  questIds: number[];
};
type AuditData = {
  removedQuestDbIds: number[];
  duplicateKeepBlocks: Array<{
    questDbId: number;
    keepBlockTitle: string;
    keepBlockTitles?: string[];
  }>;
  prereqRemovals: Array<[number, number]>;
  prereqAdditions: Array<[number, number]>;
  insertions: AuditInsertion[];
  additions: AuditAddition[];
};

const AUDIT = auditRaw as unknown as AuditData;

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
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tagsOf(value: unknown): RushAuditTag[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is RushAuditTag => Boolean(entry) && typeof entry === "object")
    .map((entry) => JSON.parse(JSON.stringify(entry)) as RushAuditTag);
}

function posTagName(x: number, y: number): string {
  return `[${x},${y}]`;
}

type Located = {
  sequence: RushAuditSequence;
  blockTitle: string;
};

type FinalTarget = { qid: number; id: string; name: string; pending: boolean };

type Entry =
  | { kind: "existing"; located: Located; qid: number }
  | { kind: "new"; addition: AuditAddition; qid: number };

export function planRushSylvestreAuditFix(input: {
  blocks: readonly RushAuditBlock[];
}): RushSylvestreAuditPlan {
  const { blocks } = input;
  const issues: string[] = [];
  const blockByTitle = new Map<string, RushAuditBlock>();
  for (const block of blocks) {
    if (blockByTitle.has(block.title)) {
      issues.push(`Bloc en double : « ${block.title} ».`);
    } else {
      blockByTitle.set(block.title, block);
    }
  }

  const additionsByQid = new Map<number, AuditAddition>();
  for (const definition of AUDIT.additions) {
    if (additionsByQid.has(definition.questDbId)) {
      issues.push(`Définition d'ajout en double pour la quête ${definition.questDbId}.`);
    }
    additionsByQid.set(definition.questDbId, definition);
  }
  const insertionCovered = new Set<number>();
  for (const insertion of AUDIT.insertions) {
    for (const qid of insertion.questIds) insertionCovered.add(qid);
  }
  for (const definition of AUDIT.additions) {
    if (definition.block == null) {
      issues.push(`Bloc d'ajout manquant pour la quête ${definition.questDbId}.`);
    }
    if (!insertionCovered.has(definition.questDbId)) {
      issues.push(`Insertion manquante pour la quête ${definition.questDbId}.`);
    }
  }

  const allLocated: Located[] = [];
  for (const block of blocks) {
    for (const sequence of block.sequences) {
      allLocated.push({ sequence, blockTitle: block.title });
    }
  }

  const removedBySequenceId = new Map<string, RushAuditRemovalReason>();
  const unnecessary = new Set(AUDIT.removedQuestDbIds);
  for (const located of allLocated) {
    const ids = located.sequence.questDbIds.map(Number);
    if (ids.some((id) => unnecessary.has(id))) {
      removedBySequenceId.set(located.sequence.id, "unnecessary");
    }
  }

  for (const rule of AUDIT.duplicateKeepBlocks) {
    const keepTitles = new Set(
      [rule.keepBlockTitle, ...(rule.keepBlockTitles ?? [])].map(normalizeText)
    );
    const hits = allLocated
      .filter((entry) => entry.sequence.questDbIds.map(Number).includes(rule.questDbId))
      .sort((a, b) => {
        const prefA = keepTitles.has(normalizeText(a.blockTitle)) ? 0 : 1;
        const prefB = keepTitles.has(normalizeText(b.blockTitle)) ? 0 : 1;
        if (prefA !== prefB) return prefA - prefB;
        if (a.sequence.order !== b.sequence.order) return a.sequence.order - b.sequence.order;
        return a.sequence.id.localeCompare(b.sequence.id);
      });
    const keep = hits[0];
    if (!keep) continue;
    for (const hit of hits.slice(1)) {
      removedBySequenceId.set(hit.sequence.id, "duplicate");
    }
  }

  const removals: RushAuditRemoval[] = [];
  for (const located of allLocated) {
    const reason = removedBySequenceId.get(located.sequence.id);
    if (!reason) continue;
    removals.push({
      sequenceId: located.sequence.id,
      name: located.sequence.subGuideName,
      questDbIds: located.sequence.questDbIds.map(Number),
      blockTitle: located.blockTitle,
      reason,
    });
  }

  const keptLocatedByBlock = new Map<string, Located[]>();
  for (const block of blocks) {
    keptLocatedByBlock.set(
      block.title,
      allLocated
        .filter(
          (entry) =>
            entry.blockTitle === block.title && !removedBySequenceId.has(entry.sequence.id)
        )
        .sort((a, b) => a.sequence.order - b.sequence.order)
    );
  }

  const finalByQid = new Map<number, FinalTarget>();
  const keptQids = new Set<number>();
  for (const located of allLocated) {
    if (removedBySequenceId.has(located.sequence.id)) continue;
    for (const qid of located.sequence.questDbIds.map(Number)) {
      keptQids.add(qid);
      if (!finalByQid.has(qid)) {
        finalByQid.set(qid, {
          qid,
          id: located.sequence.id,
          name: located.sequence.subGuideName,
          pending: false,
        });
      }
    }
  }
  for (const definition of AUDIT.additions) {
    if (!finalByQid.has(definition.questDbId)) {
      finalByQid.set(definition.questDbId, {
        qid: definition.questDbId,
        id: pendingSequenceId(definition.questDbId),
        name: definition.name,
        pending: true,
      });
    }
  }

  // Construction de l'ordre final par bloc : existants conservés + insertions.
  const entriesByBlock = new Map<string, Entry[]>();
  for (const block of blocks) {
    entriesByBlock.set(
      block.title,
      (keptLocatedByBlock.get(block.title) ?? []).map((located) => ({
        kind: "existing",
        located,
        qid: Number(located.sequence.questDbIds[0] ?? 0),
      }))
    );
  }
  for (const insertion of AUDIT.insertions) {
    const candidateTitles = [insertion.block, ...(insertion.blockAliases ?? [])];
    const block = candidateTitles
      .map((title) => blockByTitle.get(title))
      .find((candidate): candidate is RushAuditBlock => Boolean(candidate));
    if (!block) {
      issues.push(`Bloc d'insertion introuvable : « ${insertion.block} ».`);
      continue;
    }
    const entries = entriesByBlock.get(block.title)!;
    const missing = insertion.questIds.filter(
      (qid) =>
        !keptQids.has(qid) &&
        !entries.some((entry) =>
          entry.kind === "existing"
            ? entry.located.sequence.questDbIds.map(Number).includes(qid)
            : entry.qid === qid
        )
    );
    if (missing.length === 0) continue;
    let insertIndex: number;
    if (insertion.anchor == null) {
      insertIndex = entries.length;
    } else {
      const anchorIndex = entries.findIndex((entry) =>
        entry.kind === "existing"
          ? entry.located.sequence.questDbIds.map(Number).includes(insertion.anchor!)
          : entry.qid === insertion.anchor
      );
      if (anchorIndex < 0) {
        issues.push(
          `Ancre ${insertion.anchor} introuvable dans « ${insertion.block} » pour ${missing.join(",")}.`
        );
        continue;
      }
      insertIndex = anchorIndex + 1;
    }
    for (const qid of missing) {
      const addition = additionsByQid.get(qid);
      if (!addition) {
        issues.push(`Définition d'ajout introuvable pour la quête ${qid}.`);
        continue;
      }
      entries.splice(insertIndex, 0, { kind: "new", addition, qid });
      insertIndex++;
    }
  }

  const pendingUpdates = new Map<
    string,
    { located: Located; data: RushAuditUpdateData; changes: string[] }
  >();
  const addUpdate = (
    located: Located,
    data: RushAuditUpdateData,
    changes: string[]
  ): void => {
    if (changes.length === 0) return;
    const existing = pendingUpdates.get(located.sequence.id);
    if (existing) {
      existing.data = { ...existing.data, ...data };
      existing.changes.push(...changes);
      return;
    }
    pendingUpdates.set(located.sequence.id, {
      located,
      data: { ...data },
      changes: [...changes],
    });
  };

  // Normalisation / retrait des tags `prereq_text` existants (séquences conservées).
  const removedSequenceIds = new Set(removedBySequenceId.keys());
  const removedQuestIds = new Set(AUDIT.removedQuestDbIds);
  const origSeqQidsById = new Map<string, number[]>();
  const origNameToQids = new Map<string, Set<number>>();
  for (const located of allLocated) {
    const ids = located.sequence.questDbIds.map(Number);
    origSeqQidsById.set(located.sequence.id, ids);
    const key = normalizeText(located.sequence.subGuideName);
    if (!origNameToQids.has(key)) origNameToQids.set(key, new Set());
    for (const id of ids) origNameToQids.get(key)!.add(id);
  }
  const finalNameToQids = new Map<string, number[]>();
  for (const target of finalByQid.values()) {
    const key = normalizeText(target.name);
    const list = finalNameToQids.get(key) ?? [];
    if (!list.includes(target.qid)) list.push(target.qid);
    finalNameToQids.set(key, list);
  }
  const extraPrereqRemovals = new Map<number, Set<number>>();
  for (const [dependent, target] of AUDIT.prereqRemovals) {
    if (!extraPrereqRemovals.has(dependent)) extraPrereqRemovals.set(dependent, new Set());
    extraPrereqRemovals.get(dependent)!.add(target);
  }
  const prereqAdditionsByDependent = new Map<number, number[]>();
  for (const [dependent, target] of AUDIT.prereqAdditions) {
    const list = prereqAdditionsByDependent.get(dependent) ?? [];
    list.push(target);
    prereqAdditionsByDependent.set(dependent, list);
  }

  for (const block of blocks) {
    const entries = entriesByBlock.get(block.title) ?? [];
    for (const entry of entries) {
      if (entry.kind !== "existing") continue;
      const located = entry.located;
      const sequence = located.sequence;
      const dependentQid = Number(sequence.questDbIds[0] ?? 0);
      const currentTags = tagsOf(sequence.activityTags);
      const nextTags: RushAuditTag[] = [];
      const changes: string[] = [];

      for (const tag of currentTags) {
        if (tag.type !== "prereq_text") {
          nextTags.push(tag);
          continue;
        }
        const tagId = typeof tag.id === "string" ? tag.id : null;
        const tagName = normalizeText(tag.name);
        const targetQids = new Set<number>();
        if (tagId && origSeqQidsById.has(tagId)) {
          for (const id of origSeqQidsById.get(tagId)!) targetQids.add(id);
        }
        for (const id of origNameToQids.get(tagName) ?? []) targetQids.add(id);
        const finalTargets = finalNameToQids.get(tagName) ?? [];

        const explicitRemoval =
          dependentQid > 0 &&
          extraPrereqRemovals.get(dependentQid) !== undefined &&
          [...targetQids].some((id) => extraPrereqRemovals.get(dependentQid)!.has(id));
        const idRemoved = Boolean(tagId && removedSequenceIds.has(tagId));
        const nameStillExists = finalTargets.length > 0;
        const allTargetsGone =
          targetQids.size > 0 &&
          [...targetQids].every((id) => removedQuestIds.has(id));

        if (explicitRemoval || (allTargetsGone && !nameStillExists)) {
          changes.push(`prérequis retiré : ${String(tag.name ?? tag.id ?? "?")}`);
          continue;
        }
        if (idRemoved) {
          if (nameStillExists) {
            const keptQid = finalTargets[0];
            const target = finalByQid.get(keptQid);
            if (target && target.id !== tag.id) {
              nextTags.push({ ...tag, id: target.id, name: target.name });
              changes.push(`prérequis re-résolu : ${target.name}`);
              continue;
            }
          } else if (!nameStillExists && !allTargetsGone) {
            // id supprimé mais nom non résolu : on retire la référence morte.
            changes.push(`prérequis retiré (id supprimé) : ${String(tag.name ?? tag.id)}`);
            continue;
          }
        }
        const idKnown = Boolean(tagId && origSeqQidsById.has(tagId));
        if (tagId && !idKnown) {
          // Id périmé (copie inter-base) ou temporaire (`pending:<quête>`) : on le
          // re-résout vers la séquence réelle (qid pending, sinon libellé).
          const pendingQid = tagId.startsWith("pending:")
            ? Number(tagId.slice("pending:".length))
            : NaN;
          const candidateQids =
            Number.isInteger(pendingQid) && pendingQid > 0 ? [pendingQid] : finalTargets;
          const resolvedTarget = candidateQids
            .map((qid) => finalByQid.get(qid))
            .find((target): target is FinalTarget => Boolean(target));
          if (resolvedTarget && resolvedTarget.id !== tag.id) {
            nextTags.push({ ...tag, id: resolvedTarget.id, name: resolvedTarget.name });
            changes.push(`prérequis re-résolu : ${resolvedTarget.name}`);
            continue;
          }
        }
        nextTags.push(tag);
      }

      for (const prereqQid of prereqAdditionsByDependent.get(dependentQid) ?? []) {
        const target = finalByQid.get(prereqQid);
        if (!target) {
          issues.push(
            `Cible de prérequis introuvable : ${dependentQid} ← ${prereqQid} (${sequence.subGuideName}).`
          );
          continue;
        }
        const already = nextTags.some((tag) => {
          if (tag.type !== "prereq_text") return false;
          if (target.pending) return tag.id === target.id;
          if (typeof tag.id === "string" && origSeqQidsById.has(tag.id)) {
            return origSeqQidsById.get(tag.id)!.includes(prereqQid);
          }
          return normalizeText(tag.name) === normalizeText(target.name);
        });
        if (already) continue;
        nextTags.push({ type: "prereq_text", id: target.id, name: target.name });
        changes.push(`prérequis ajouté : ${target.name}`);
      }

      const data: RushAuditUpdateData = {};
      if (canonicalJson(nextTags) !== canonicalJson(currentTags)) {
        data.activityTags = nextTags;
        if (changes.length === 0) changes.push("prérequis mis à jour");
      }
      if (changes.length > 0) addUpdate(located, data, changes);
    }
  }

  const creates: RushAuditCreate[] = [];
  for (const block of blocks) {
    const entries = entriesByBlock.get(block.title) ?? [];
    entries.forEach((entry, index) => {
      if (entry.kind === "existing") {
        if (entry.located.sequence.order !== index) {
          addUpdate(entry.located, { order: index }, [`ordre ${entry.located.sequence.order} → ${index}`]);
        }
        return;
      }
      const addition = entry.addition;
      const tags: RushAuditTag[] = [];
      for (const extra of addition.extraTags) {
        tags.push(JSON.parse(JSON.stringify(extra)) as RushAuditTag);
      }
      for (const prereqQid of addition.prereqs) {
        const target = finalByQid.get(prereqQid);
        if (!target) {
          issues.push(
            `Prérequis introuvable pour la nouvelle quête ${addition.questDbId} : ${prereqQid}.`
          );
          continue;
        }
        tags.push({
          type: "prereq_text",
          id: target.pending ? pendingSequenceId(target.qid) : target.id,
          name: target.name,
        });
      }
      if (addition.success) {
        tags.push({
          type: "succes",
          id: addition.success.id,
          name: addition.success.name,
          iconId: addition.success.iconId,
        });
      }
      if (addition.position) {
        tags.push({
          type: "pos_tags",
          name: posTagName(addition.position.x, addition.position.y),
          worldId: addition.position.worldId,
          allowZaap: true,
        });
      }
      creates.push({
        questDbId: addition.questDbId,
        name: addition.name,
        blockTitle: block.title,
        order: index,
        data: {
          milestoneId: block.id,
          order: index,
          subGuideRef: addition.name,
          subGuideName: addition.name,
          questDbIds: [addition.questDbId],
          mapPositions:
            addition.mapPositions ?? (addition.position ? [addition.position] : []),
          activityTags: tags,
          constraints: addition.constraints ?? null,
          tips: addition.tips,
          note: addition.note ?? null,
          dofusdbUrl: addition.dofusdbUrl,
          dofuspourlesnoobsUrl: addition.dplnUrl,
          alignReq: null,
          alignOrderCode: null,
          alignLevelReq: null,
          classReq: addition.classReq,
          dungeonId: null,
          dungeonIds: [],
          isPartial: false,
          isPublished: false,
        },
      });
    });
  }

  if (issues.length > 0) {
    return { removals: [], creates: [], updates: [], issues, noop: false };
  }

  const updates: RushAuditUpdate[] = [...pendingUpdates.values()]
    .map((entry) => ({
      id: entry.located.sequence.id,
      name: entry.located.sequence.subGuideName,
      questDbIds: entry.located.sequence.questDbIds.map(Number),
      blockTitle: entry.located.blockTitle,
      changes: entry.changes,
      data: entry.data,
    }))
    .sort((a, b) => {
      if (a.blockTitle !== b.blockTitle) return a.blockTitle.localeCompare(b.blockTitle);
      if (a.data.order !== undefined && b.data.order !== undefined) {
        return a.data.order - b.data.order;
      }
      return a.name.localeCompare(b.name);
    });

  return {
    removals,
    creates,
    updates,
    issues,
    noop: removals.length === 0 && creates.length === 0 && updates.length === 0,
  };
}
