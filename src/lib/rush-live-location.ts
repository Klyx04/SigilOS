/**
 * Rush Live — position lisible d'un joueur (règle pure, aucune I/O).
 *
 * Le heartbeat de présence ne portait que le bloc (`milestoneId`) : la modale
 * affichait « Sur • Départ Incarnam » même pour un membre sans repère « Je suis
 * ici », et ne montrait jamais la quête exacte. Cette règle compose :
 *   - le ou les repères exacts (`bookmarkMilestoneId` + `bookmarkSequenceId`, ou
 *     la liste `bookmarks` quand le joueur en a posé plusieurs dans des blocs
 *     différents) ;
 *   - le repli honnête « Aucun jalon posté » quand aucun repère n'existe ;
 *   - pour un membre hors ligne, le dernier bloc connu (donnée de base réelle) ;
 *   - la progression du bloc quand elle est fournie (`3/8 quêtes`).
 *
 * Partagée par le dashboard et l'overlay pour ne jamais diverger.
 */

export type RushLiveLocationSequence = {
  id: string;
  subGuideName?: string | null;
  subGuideRef?: string | null;
  /** Clé d'icône de la séquence (type de quête, preset, URL) — résolue par l'UI. */
  icon?: string | null;
};

export type RushLiveLocationMilestone = {
  id: string;
  title: string;
  /** Dofus du bloc (`dofusId`) : l'UI affiche son visuel à côté du repère. */
  dofusId?: string | null;
  sequences?: ReadonlyArray<RushLiveLocationSequence>;
};

export type RushLiveBookmarkInput = {
  milestoneId?: string | null;
  sequenceId?: string | null;
  doneSteps?: number | null;
  totalSteps?: number | null;
};

export type RushLiveLocationInput = {
  milestones: ReadonlyArray<RushLiveLocationMilestone>;
  bookmarkMilestoneId?: string | null;
  bookmarkSequenceId?: string | null;
  /** Tous les repères postés (un par bloc), prioritaire sur le couple unitaire. */
  bookmarks?: ReadonlyArray<RushLiveBookmarkInput> | null;
  /** Bloc affiché / dernier bloc de progression (jamais présenté comme un repère). */
  milestoneId?: string | null;
  context?: "live" | "offline";
  doneSteps?: number | null;
  totalSteps?: number | null;
};

export type RushLiveLocationBookmark = {
  milestoneId: string | null;
  sequenceId: string | null;
  questTitle: string | null;
  blockTitle: string | null;
  /** Icône de la quête (séquence) et Dofus du bloc, résolues côté UI. */
  sequenceIcon: string | null;
  dofusId: string | null;
  primary: string;
  secondary: string | null;
};

export type RushLiveLocation = {
  hasBookmark: boolean;
  blockTitle: string | null;
  questTitle: string | null;
  primary: string;
  secondary: string | null;
  /** Détail de chaque repère posté (0, 1 ou plusieurs blocs). */
  bookmarks: RushLiveLocationBookmark[];
};

function trimmed(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const clean = value.replace(/\u00a0/g, " ").trim();
  return clean.length > 0 ? clean : null;
}

function progressSuffix(doneSteps: number | null | undefined, totalSteps: number | null | undefined): string {
  if (typeof doneSteps !== "number" || typeof totalSteps !== "number") return "";
  if (!Number.isFinite(doneSteps) || !Number.isFinite(totalSteps)) return "";
  if (totalSteps <= 0 || doneSteps < 0 || doneSteps > totalSteps) return "";
  return ` · ${Math.floor(doneSteps)}/${Math.floor(totalSteps)} quêtes`;
}

function resolveBookmark(
  milestones: ReadonlyArray<RushLiveLocationMilestone>,
  input: RushLiveBookmarkInput
): RushLiveLocationBookmark | null {
  const bookmarkSeqId = trimmed(input.sequenceId);
  const bookmarkMsId = trimmed(input.milestoneId);
  if (!bookmarkSeqId && !bookmarkMsId) return null;

  let sequence: RushLiveLocationSequence | null = null;
  let sequenceMilestone: RushLiveLocationMilestone | null = null;

  if (bookmarkSeqId) {
    const preferred = bookmarkMsId ? milestones.find((ms) => ms.id === bookmarkMsId) ?? null : null;
    if (preferred) {
      const hit = (preferred.sequences ?? []).find((seq) => seq.id === bookmarkSeqId) ?? null;
      if (hit) {
        sequence = hit;
        sequenceMilestone = preferred;
      }
    }
    if (!sequence) {
      for (const ms of milestones) {
        const hit = (ms.sequences ?? []).find((seq) => seq.id === bookmarkSeqId) ?? null;
        if (hit) {
          sequence = hit;
          sequenceMilestone = ms;
          break;
        }
      }
    }
  }

  const bookmarkMilestone =
    sequenceMilestone ?? (bookmarkMsId ? milestones.find((ms) => ms.id === bookmarkMsId) ?? null : null);
  if (!bookmarkMilestone && !sequence) return null;

  const blockTitle = trimmed(bookmarkMilestone?.title);
  const questTitle = sequence
    ? trimmed(sequence.subGuideName) ?? trimmed(sequence.subGuideRef)
    : null;
  const suffix = progressSuffix(input.doneSteps, input.totalSteps);

  const sequenceIcon = trimmed(sequence?.icon) ?? null;
  const dofusId = trimmed(bookmarkMilestone?.dofusId) ?? null;

  if (questTitle) {
    return {
      milestoneId: bookmarkMilestone?.id ?? bookmarkMsId,
      sequenceId: bookmarkSeqId ?? sequence?.id ?? null,
      questTitle,
      blockTitle,
      sequenceIcon,
      dofusId,
      primary: `Repère : « ${questTitle} »`,
      secondary: blockTitle ? `Bloc : ${blockTitle}${suffix}` : null,
    };
  }
  if (blockTitle) {
    return {
      milestoneId: bookmarkMilestone?.id ?? bookmarkMsId,
      sequenceId: bookmarkSeqId,
      questTitle: null,
      blockTitle,
      sequenceIcon,
      dofusId,
      primary: `Repère dans « ${blockTitle} »`,
      secondary: null,
    };
  }
  return null;
}

export function describeRushLiveLocation(input: RushLiveLocationInput): RushLiveLocation {
  const { milestones } = input;

  const rawInputs: RushLiveBookmarkInput[] =
    Array.isArray(input.bookmarks) && input.bookmarks.length > 0
      ? [...input.bookmarks]
      : [
          {
            milestoneId: input.bookmarkMilestoneId,
            sequenceId: input.bookmarkSequenceId,
            doneSteps: input.doneSteps,
            totalSteps: input.totalSteps,
          },
        ];

  const bookmarks: RushLiveLocationBookmark[] = [];
  const seen = new Set<string>();
  for (const raw of rawInputs) {
    const resolved = resolveBookmark(milestones, raw);
    if (!resolved) continue;
    const key = `${resolved.milestoneId ?? ""}::${resolved.sequenceId ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bookmarks.push(resolved);
  }

  if (bookmarks.length === 1) {
    const only = bookmarks[0];
    return {
      hasBookmark: true,
      blockTitle: only.blockTitle,
      questTitle: only.questTitle,
      primary: only.primary,
      secondary: only.secondary,
      bookmarks,
    };
  }
  if (bookmarks.length > 1) {
    const first = bookmarks[0];
    return {
      hasBookmark: true,
      blockTitle: first.blockTitle,
      questTitle: first.questTitle,
      primary: `${bookmarks.length} repères postés`,
      secondary: null,
      bookmarks,
    };
  }

  const context = input.context ?? "live";
  if (context === "offline") {
    const lastBlockId = trimmed(input.milestoneId);
    const lastBlock = lastBlockId ? milestones.find((ms) => ms.id === lastBlockId) ?? null : null;
    const blockTitle = trimmed(lastBlock?.title);
    return {
      hasBookmark: false,
      blockTitle,
      questTitle: null,
      primary: "Aucun jalon posté",
      secondary: blockTitle ? `Dernier bloc : ${blockTitle}` : null,
      bookmarks: [],
    };
  }

  return {
    hasBookmark: false,
    blockTitle: null,
    questTitle: null,
    primary: "Aucun jalon posté",
    secondary: null,
    bookmarks: [],
  };
}
