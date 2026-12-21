"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { RushMilestone } from "@/types/rush-guide-types";
import { buildRushAlignmentIndex } from "@/lib/rush-alignment-progress";
import {
  RushAlignmentOverviewPanel,
  type AlignmentOverviewCharacter,
} from "@/components/dofus-quests/rush/RushAlignmentOverviewPanel";
import { loadCommunityProgress } from "../_actions/public-community";

/**
 * Guide public — panneau Alignement.
 * · Vue « Moi » toujours disponible (progression locale du personnage actif).
 * · Vue « Entre membres » pour un visiteur connecté : chargée **à la demande** depuis
 *   la progression communautaire consentante du même serveur (aucun appel tant que
 *   l'onglet n'est pas ouvert).
 */
export function PublicAlignmentSection({
  milestones,
  completedSeqIds,
  meName,
  meClasse,
  meAlignment,
  meAlignmentOrder,
  canSeeCommunity,
  selfCharacters,
  onChangeAlignment,
  onGoToSequence,
  locale = "fr",
}: {
  milestones: readonly RushMilestone[];
  completedSeqIds: ReadonlySet<string>;
  meName: string;
  meClasse?: string | null;
  meAlignment?: string | null;
  meAlignmentOrder?: string | null;
  canSeeCommunity: boolean;
  /** Personnages du visiteur (multi actif inclus) — toujours visibles, jamais soumis au consentement. */
  selfCharacters?: readonly AlignmentOverviewCharacter[];
  onChangeAlignment?: () => void;
  onGoToSequence?: (sequenceId: string) => void;
  locale?: "fr" | "en";
}) {
  const index = useMemo(
    () => buildRushAlignmentIndex(milestones),
    [milestones]
  );
  const seqIdsByMilestone = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ms of milestones) {
      map.set(ms.id, (ms.sequences ?? []).map((seq) => seq.id));
    }
    return map;
  }, [milestones]);

  const [communityMembers, setCommunityMembers] = useState<AlignmentOverviewCharacter[] | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(false);

  // « Soi » toujours présent (multi inclus) : le consentement `showRushProgress` ne
  // conditionne que la communauté des autres visiteurs du même serveur.
  const selfRows = useMemo<AlignmentOverviewCharacter[]>(() => {
    if (selfCharacters && selfCharacters.length > 0) return [...selfCharacters];
    return [
      {
        key: "self::PRINCIPAL",
        ownerKey: "__self__",
        ownerLabel: meName,
        name: meName,
        characterSlot: "PRINCIPAL",
        isMule: false,
        isViewer: true,
        classe: meClasse ?? null,
        alignment: meAlignment ?? null,
        alignmentOrder: meAlignmentOrder ?? null,
        completedSequenceIds: completedSeqIds,
      },
    ];
  }, [selfCharacters, meName, meClasse, meAlignment, meAlignmentOrder, completedSeqIds]);

  const members = useMemo<AlignmentOverviewCharacter[]>(() => {
    if (!communityMembers) return selfRows;
    const selfNames = new Set(selfRows.map((entry) => entry.name.trim().toLowerCase()));
    return [
      ...selfRows,
      ...communityMembers.filter((entry) => !selfNames.has(entry.name.trim().toLowerCase())),
    ];
  }, [selfRows, communityMembers]);

  const loadMembers = useCallback(() => {
    if (!canSeeCommunity || requested.current) return;
    requested.current = true;
    setLoading(true);
    setError(null);
    void loadCommunityProgress()
      .then((result) => {
        if (!result.success) {
          requested.current = false;
          setError(result.error);
          setLoading(false);
          return;
        }
        const rows: AlignmentOverviewCharacter[] = result.members.map((member, i) => {
          const completed = new Set<string>(member.completedSteps);
          for (const milestoneId of member.completedMilestones) {
            for (const seqId of seqIdsByMilestone.get(milestoneId) ?? []) {
              completed.add(seqId);
            }
          }
          const owner = member.ownerName ?? member.muleOf ?? member.name;
          const key = `${owner}::${member.name}::${i}`;
          return {
            key,
            ownerKey: owner,
            ownerLabel: owner,
            name: member.name,
            characterSlot: member.muleOf ? member.name : "PRINCIPAL",
            isMule: !!member.muleOf,
            isViewer: member.name === meName,
            classe: member.dofusClass ?? null,
            alignment: null,
            alignmentOrder: null,
            completedSequenceIds: completed,
          };
        });
        setCommunityMembers(rows);
        setLoading(false);
      })
      .catch(() => {
        requested.current = false;
        setError(
          locale === "en"
            ? "Community alignment unavailable."
            : "Alignement communautaire indisponible."
        );
        setLoading(false);
      });
  }, [canSeeCommunity, seqIdsByMilestone, meName, locale]);

  return (
    <RushAlignmentOverviewPanel
      index={index}
      me={{
        name: meName,
        classe: meClasse ?? null,
        alignment: meAlignment,
        alignmentOrder: meAlignmentOrder,
        completedSequenceIds: completedSeqIds,
      }}
      members={members}
      canSeeMembers={canSeeCommunity}
      onLoadMembers={loadMembers}
      membersLoading={loading}
      membersError={error}
      onChangeAlignment={onChangeAlignment}
      onGoToSequence={onGoToSequence}
      locale={locale}
    />
  );
}
