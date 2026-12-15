/**
 * Résumé **Rush Sylvestre** du hub Objectif Dofus (L2).
 *
 * Une seule règle pure, partagée par le serveur et testable sans rendu :
 *   · « étapes » = séquences de contenu (`info_sequence` et bandeaux exclus),
 *     variantes exclusives comptées pour une (`stepCounts`) ;
 *   · bloc actif = dernier bloc avec un repère « je suis ici » (`bookmarkedSeqId` /
 *     `currentStep`), sinon dernier bloc avec au moins une étape validée, sinon
 *     premier bloc cochable (non commencé) ;
 *   · un bloc non cochable (`SEPARATEUR`, `INFO`, `COMBAT_*`, `DOFUS_OBTAINED`)
 *     ne compte jamais dans les totaux et ne peut jamais être « le bloc actif ».
 */
import { isRushNonQuestBlock } from "@/lib/rush-block-types";
import { isInfoSequence, rushChapterNumbers } from "@/lib/rush-guide-utils";
import { stepCounts } from "@/lib/rush-choice-groups";

export type RushHubSequenceLike = {
  id: string;
  activityTags?: ReadonlyArray<{ type?: string | null; kind?: string | null }> | null;
};

export type RushHubMilestoneLike = {
  id: string;
  title?: string | null;
  type?: string | null;
  order?: number | null;
  sequences?: ReadonlyArray<RushHubSequenceLike> | null;
  playerProgress?: ReadonlyArray<{
    isCompleted?: boolean;
    completedSteps?: unknown;
    completedStepIds?: readonly string[] | null;
    currentStep?: string | null;
    bookmarkedSeqId?: string | null;
  }> | null;
};

export type RushHubActiveBlock = {
  id: string;
  chapter: number | null;
  title: string;
  done: number;
  total: number;
};

export type RushHubSummary = {
  totalSteps: number;
  completedSteps: number;
  percent: number;
  activeBlock: RushHubActiveBlock | null;
  /** Faux quand aucune étape n'est validée ni repérée (guide neuf). */
  started: boolean;
};

function resolveSeqId(raw: unknown): string | null {
  if (raw == null) return null;
  const value = String(raw);
  return value.startsWith("seq:") ? value.slice(4) : value;
}

function parseCompletedSteps(progress: NonNullable<RushHubMilestoneLike["playerProgress"]>[number]): Set<string> {
  const out = new Set<string>();
  if (Array.isArray(progress.completedStepIds)) {
    for (const id of progress.completedStepIds) {
      if (typeof id === "string" && id) out.add(id);
    }
    return out;
  }
  const raw = progress.completedSteps;
  if (Array.isArray(raw)) {
    for (const id of raw) {
      if (typeof id === "string" && id) out.add(id);
    }
  } else if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const id of parsed) {
          if (typeof id === "string" && id) out.add(id);
        }
      }
    } catch {
      // valeur legacy illisible : aucune étape validée devinée
    }
  }
  return out;
}

export function buildRushHubSummary(milestones: ReadonlyArray<RushHubMilestoneLike>): RushHubSummary {
  const indexed = milestones.map((ms, index) => ({ ms, index }));
  indexed.sort((a, b) => {
    const ao = typeof a.ms.order === "number" ? a.ms.order : a.index;
    const bo = typeof b.ms.order === "number" ? b.ms.order : b.index;
    return ao - bo || a.index - b.index;
  });
  const sorted = indexed.map((entry) => entry.ms);
  const chapterNumbers = rushChapterNumbers(
    sorted.map((ms) => ({ id: ms.id, type: ms.type ?? undefined }))
  );

  let totalSteps = 0;
  let completedSteps = 0;
  let bookmarkBlock: RushHubActiveBlock | null = null;
  let progressBlock: RushHubActiveBlock | null = null;
  let firstBlock: RushHubActiveBlock | null = null;

  for (const ms of sorted) {
    if (isRushNonQuestBlock(ms.type)) continue;
    const sequences = (ms.sequences ?? []).filter((seq) => !isInfoSequence(seq));
    const progress = ms.playerProgress?.[0];
    const completed = parseCompletedSteps(progress ?? {});
    if (progress?.isCompleted) {
      for (const seq of sequences) completed.add(seq.id);
    }
    const counts = stepCounts(sequences, completed);
    totalSteps += counts.total;
    completedSteps += counts.done;

    const block: RushHubActiveBlock = {
      id: ms.id,
      chapter: chapterNumbers.get(ms.id) ?? null,
      title: ms.title || "Bloc sans titre",
      done: counts.done,
      total: counts.total,
    };
    if (!firstBlock) firstBlock = block;

    const bookmarkId = resolveSeqId(progress?.bookmarkedSeqId ?? progress?.currentStep);
    if (bookmarkId && sequences.some((seq) => seq.id === bookmarkId)) {
      bookmarkBlock = block;
    }
    if (counts.done > 0) progressBlock = block;
  }

  const activeBlock = bookmarkBlock ?? progressBlock ?? firstBlock;
  const started = completedSteps > 0 || bookmarkBlock !== null;
  const percent = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

  return {
    totalSteps,
    completedSteps,
    percent,
    activeBlock,
    started,
  };
}
