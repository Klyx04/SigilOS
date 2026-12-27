/**
 * Règles pures « succès déjà validés » sur un post Donjons & Quêtes.
 *
 * Un post simple porte `wantedAchievementIds` + `dungeon.achievements` ; un post
 * multi porte ses succès visés par donjon dans `dungeonsJson` (snapshot).
 * Ces helpers extraient des cibles normalisées et comparent la progression
 * (`UserDungeonProgress` toutes classes/personnages confondus) d'un membre.
 */

import { getMultiDungeons } from "@/lib/dungeon-finder-utils";

export type DjPostAchievementTarget = {
  /** `"single"` ou `"dungeon:<index>"`. */
  key: string;
  dungeonIndex: number | null;
  dungeonName: string | null;
  achievementIds: string[];
  names: Record<string, string>;
  /** Vraie icône du succès (asset/proxy résolus par `AchievementIcon`). */
  icons: Record<string, { iconUrl: string | null; slug: string | null }>;
};

export function extractDjPostAchievementTargets(post: {
  wantedAchievementIds?: string[] | null;
  dungeon?: {
    name?: string | null;
    achievements?: Array<{
      id: string;
      challenge?: { name?: string | null; iconUrl?: string | null; slug?: string | null } | null;
      name?: string | null;
    }> | null;
  } | null;
  dungeonsJson?: unknown;
}): DjPostAchievementTarget[] {
  const entries = getMultiDungeons(post.dungeonsJson);
  if (entries.length > 0) {
    const targets: DjPostAchievementTarget[] = [];
    entries.forEach((entry, index) => {
      const wanted = (entry.wantedAchievementIds ?? []).filter(Boolean);
      if (wanted.length === 0) return;
      const wantedSet = new Set(wanted);
      const names: Record<string, string> = {};
      const icons: DjPostAchievementTarget["icons"] = {};
      for (const achievement of entry.achievements ?? []) {
        if (!wantedSet.has(achievement.id)) continue;
        names[achievement.id] = achievement.name || "Succès";
        icons[achievement.id] = {
          iconUrl: achievement.iconUrl ?? null,
          slug: achievement.slug ?? null,
        };
      }
      for (const id of wanted) {
        if (!names[id]) names[id] = "Succès visé";
        if (!icons[id]) icons[id] = { iconUrl: null, slug: null };
      }
      targets.push({
        key: `dungeon:${index}`,
        dungeonIndex: index,
        dungeonName: entry.name || null,
        achievementIds: [...new Set(wanted)],
        names,
        icons,
      });
    });
    return targets;
  }

  const wanted = (post.wantedAchievementIds ?? []).filter(Boolean);
  if (wanted.length === 0) return [];
  const wantedSet = new Set(wanted);
  const names: Record<string, string> = {};
  const icons: DjPostAchievementTarget["icons"] = {};
  for (const achievement of post.dungeon?.achievements ?? []) {
    if (!wantedSet.has(achievement.id)) continue;
    names[achievement.id] = achievement.challenge?.name || achievement.name || "Succès";
    icons[achievement.id] = {
      iconUrl: achievement.challenge?.iconUrl ?? null,
      slug: achievement.challenge?.slug ?? null,
    };
  }
  for (const id of wanted) {
    if (!names[id]) names[id] = "Succès visé";
    if (!icons[id]) icons[id] = { iconUrl: null, slug: null };
  }
  return [
    {
      key: "single",
      dungeonIndex: null,
      dungeonName: post.dungeon?.name ?? null,
      achievementIds: [...new Set(wanted)],
      names,
      icons,
    },
  ];
}

/** Tous les identifiants de succès visés par les cibles (borné, dédoublonné). */
export function targetAchievementIds(targets: readonly DjPostAchievementTarget[]): string[] {
  return [...new Set(targets.flatMap((target) => target.achievementIds))];
}

export type TargetFit = {
  completedIds: string[];
  missingIds: string[];
  completedNames: string[];
  allDone: boolean;
  someDone: boolean;
  total: number;
};

export function summarizeTargetFit(
  target: DjPostAchievementTarget,
  completedIds: ReadonlySet<string>
): TargetFit {
  const completed = target.achievementIds.filter((id) => completedIds.has(id));
  const missing = target.achievementIds.filter((id) => !completedIds.has(id));
  return {
    completedIds: completed,
    missingIds: missing,
    completedNames: completed.map((id) => target.names[id] ?? "Succès"),
    allDone: target.achievementIds.length > 0 && missing.length === 0,
    someDone: completed.length > 0,
    total: target.achievementIds.length,
  };
}

/**
 * Succès visés déjà validés par un candidat sur les donjons qu'il vise.
 * `dungeonIndexes` : null/undefined = post simple ou tous les donjons ;
 * tableau = seuls les donjons cochés (multi) sont contrôlés.
 */
export function findOwnedWantedAchievements(
  targets: readonly DjPostAchievementTarget[],
  completedIds: ReadonlySet<string>,
  dungeonIndexes?: readonly number[] | null
): { achievementIds: string[]; names: string[]; targetKeys: string[] } {
  const scoped = dungeonIndexes
    ? targets.filter((target) => target.dungeonIndex != null && dungeonIndexes.includes(target.dungeonIndex))
    : targets;
  const names: string[] = [];
  const achievementIds: string[] = [];
  const targetKeys: string[] = [];
  for (const target of scoped) {
    const fit = summarizeTargetFit(target, completedIds);
    if (fit.completedIds.length > 0) {
      targetKeys.push(target.key);
      achievementIds.push(...fit.completedIds);
      names.push(...fit.completedNames);
    }
  }
  return { achievementIds: [...new Set(achievementIds)], names, targetKeys };
}

/** Ligne compacte pour un embed Discord (tronquée proprement sous la limite champ). */
export function formatOwnerLinesForEmbed(
  lines: Array<{ pseudo: string; achievementNames: string[] }>,
  maxChars = 1024
): string | null {
  const cleaned = lines
    .filter((line) => line.achievementNames.length > 0)
    .map((line) => `• **${line.pseudo}** — ${line.achievementNames.join(", ")}`);
  if (cleaned.length === 0) return null;
  let out = "";
  for (const line of cleaned) {
    const next = out ? `${out}\n${line}` : line;
    if (next.length > maxChars) {
      if (!out) return `${line.slice(0, Math.max(0, maxChars - 1))}…`;
      break;
    }
    out = next;
  }
  return out || null;
}
