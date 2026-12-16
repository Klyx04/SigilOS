/**
 * **Membres pré-inscrits à la création d'un post DJ** — règle pure.
 *
 * Le créateur peut cocher des membres dès la création (modale simple ou modale
 * multi-donjons). Chaque membre suit **exactement** la règle de capacité d'une
 * inscription ordinaire (`resolveDjJoinCapacity`) : accepté tant qu'il reste une place
 * (créateur inclus), puis file d'attente (`PENDING`) — jamais de dépassement.
 *
 * Pur : aucune base, aucun réseau. Le serveur résout les profils actifs de la guilde,
 * filtre le créateur, écrit les lignes et met le post simple en `FULL` si besoin.
 */

import { resolveDjJoinCapacity } from "./dungeon-finder-utils";

export type DjPresetTarget = {
  profileId: string;
  userId: string;
};

export type DjPresetExistingParticipant = {
  profileId: string;
  status: string;
  dungeonIndex: number | null;
};

export type DjPresetEntry = {
  profileId: string;
  userId: string;
  status: "ACCEPTED" | "PENDING";
  dungeonIndex: number | null;
};

export function planDjPresetParticipants(input: {
  post: { dungeonsJson?: unknown; maxMembers: number };
  existingParticipants?: ReadonlyArray<DjPresetExistingParticipant>;
  targets: ReadonlyArray<DjPresetTarget>;
  dungeonIndex?: number | null;
}): { entries: DjPresetEntry[]; fullSimplePost: boolean } {
  const index = input.dungeonIndex ?? null;
  const simulated: DjPresetExistingParticipant[] = [...(input.existingParticipants ?? [])];
  const entries: DjPresetEntry[] = [];

  for (const target of input.targets) {
    const alreadyThere = simulated.some(
      (participant) =>
        participant.profileId === target.profileId &&
        (index === null ? true : participant.dungeonIndex === index)
    );
    if (alreadyThere) continue;

    const capacity = resolveDjJoinCapacity(
      {
        dungeonsJson: input.post.dungeonsJson,
        maxMembers: input.post.maxMembers,
        participants: simulated,
      },
      index
    );
    const status: DjPresetEntry["status"] = capacity.full ? "PENDING" : "ACCEPTED";
    entries.push({
      profileId: target.profileId,
      userId: target.userId,
      status,
      dungeonIndex: index,
    });
    simulated.push({ profileId: target.profileId, status, dungeonIndex: index });
  }

  let fullSimplePost = false;
  if (index === null && entries.length > 0) {
    fullSimplePost = resolveDjJoinCapacity(
      {
        dungeonsJson: input.post.dungeonsJson,
        maxMembers: input.post.maxMembers,
        participants: simulated,
      },
      null
    ).full;
  }

  return { entries, fullSimplePost };
}
