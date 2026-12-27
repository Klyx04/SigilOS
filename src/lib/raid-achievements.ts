/**
 * Catégorie **Raids** du module Succès (lot B — retours bêta 27/12/2026).
 *
 * Source de vérité **pure** (importable client + serveur) dérivée du client Dofus
 * (`achievements` + `achievement_objectives` + `achievement_categories` catégorie Raid 208) :
 *  · 2 raids (Sanctuaire des Jardins éternels, Gouffre du Gigalodon) ;
 *  · 8 succès simples cochables (Exploration / Gardiens / Monstres spéciaux / Monstres / Sel) ;
 *  · 19 monstres objectifs (`(Ef>id,0)`) affichés sous chaque succès.
 *
 * Les ids de lignes Prisma sont **déterministes** (`raid-ach-9043`, `raid-ch-9043`) : les
 * actions serveur peuvent les upsert sans migration et les coches vivent dans
 * `UserDungeonProgress` comme le reste des succès.
 */

export interface RaidMobObjective {
  id: number;
  name: string;
}

export interface RaidAchievementDefinition {
  /** Clé stable côté client (`sanctuaire-exploration`). */
  key: string;
  /** Id client Dofus (9043…) — sert de repère de catalogue. */
  clientId: number;
  /** Id Prisma déterministe de `DungeonAchievement`. */
  achievementId: string;
  /** Id Prisma déterministe de `Challenge`. */
  challengeId: string;
  slug: string;
  name: string;
  description: string;
  points: number;
  iconId: number;
  mobs: RaidMobObjective[];
}

export interface RaidDefinition {
  raidId: string;
  dungeonId: string;
  name: string;
  slug: string;
  bossName: string;
  level: number;
  imageUrl: string;
  achievements: RaidAchievementDefinition[];
}

/**
 * Objectif **granulaire** d'un succès de raid : un monstre = une coche simple
 * (`raid-ach-9044-8278`), ou pour Exploration / Sel (sans monstre) le succès lui-même.
 */
export interface RaidObjectiveDefinition {
  key: string;
  achievementId: string;
  challengeId: string;
  slug: string;
  /** Nom affiché : nom du monstre, ou nom du succès s'il n'a pas de monstre. */
  name: string;
  /** Nom unique en base (`Challenge.name` est @unique). */
  dbName: string;
  description: string;
  points: number;
  iconId: number;
  mob: RaidMobObjective | null;
  groupKey: string;
  groupName: string;
  groupIconId: number;
  groupHasMobs: boolean;
}

/** Vue consommée par l'onglet Succès & Avis (une ligne = un objectif cochable). */
export interface RaidTabAchievement {
  id: string;
  points: number;
  description: string | null;
  imageUrl: string | null;
  challenge: { id: string; name: string; iconUrl: string | null };
  /** Sprite réel du monstre objectif (null pour Exploration / Sel). */
  mobImageUrl: string | null;
  raidGroup: {
    key: string;
    name: string;
    iconUrl: string | null;
    hasMobs: boolean;
    index: number;
    total: number;
  };
}

export interface RaidTabEntry {
  id: string;
  name: string;
  bossName: string;
  slug: string;
  level: number;
  imageUrl: string | null;
  isRaidBoss: true;
  raidId: string;
  achievements: RaidTabAchievement[];
}

function mobs(entries: [number, string][]): RaidMobObjective[] {
  return entries.map(([id, name]) => ({ id, name }));
}

export const RAID_CATALOG: readonly RaidDefinition[] = [
  {
    raidId: "jardin-eternel",
    dungeonId: "raid-sanctuaire-jardins-eternels",
    name: "Sanctuaire des Jardins éternels",
    slug: "raid-sanctuaire-jardins-eternels",
    bossName: "Raid",
    level: 200,
    // Visuel réel du client (Reine Écarlate, gfx 2601) — jamais une illustration IA.
    imageUrl: "/assets/dofus/monsters/2601.webp",
    achievements: [
      {
        key: "sanctuaire-exploration",
        clientId: 9043,
        achievementId: "raid-ach-9043",
        challengeId: "raid-ch-9043",
        slug: "raid-sanctuaire-exploration",
        name: "Sanctuaire des Jardins éternels (Exploration)",
        description: "Récolter toutes les pages du manuscrit du Sanctuaire des Jardins éternels.",
        points: 1,
        iconId: 176,
        mobs: [],
      },
      {
        key: "sanctuaire-gardiens",
        clientId: 9044,
        achievementId: "raid-ach-9044",
        challengeId: "raid-ch-9044",
        slug: "raid-sanctuaire-gardiens",
        name: "Sanctuaire des Jardins éternels (Gardiens)",
        description:
          "Vaincre les gardiennes du Sanctuaire des Jardins éternels en réussissant un challenge.",
        points: 20,
        iconId: 466,
        mobs: mobs([
          [8278, "Reine Écarlate"],
          [8279, "Princesse Maudite"],
        ]),
      },
      {
        key: "sanctuaire-monstres-speciaux",
        clientId: 9045,
        achievementId: "raid-ach-9045",
        challengeId: "raid-ch-9045",
        slug: "raid-sanctuaire-monstres-speciaux",
        name: "Sanctuaire des Jardins éternels (Monstres spéciaux)",
        description:
          "Vaincre les monstres spéciaux du Sanctuaire des Jardins éternels en réussissant un challenge.",
        points: 10,
        iconId: 470,
        mobs: mobs([
          [8316, "Sentinelle de la Cour"],
          [8317, "Gardien du Clos"],
          [8318, "Veilleur de l'Ouvrage"],
          [8319, "Défenseur de la Réserve"],
        ]),
      },
      {
        key: "sanctuaire-monstres",
        clientId: 9046,
        achievementId: "raid-ach-9046",
        challengeId: "raid-ch-9046",
        slug: "raid-sanctuaire-monstres",
        name: "Sanctuaire des Jardins éternels (Monstres)",
        description:
          "Vaincre les monstres du Sanctuaire des Jardins éternel en réussissant un challenge.",
        points: 5,
        iconId: 468,
        mobs: mobs([
          [8285, "Tritulipe"],
          [8286, "Fracamélia"],
          [8287, "Muguégide"],
          [8288, "Dahliane"],
        ]),
      },
    ],
  },
  {
    raidId: "gigalodon",
    dungeonId: "raid-gouffre-gigalodon",
    name: "Gouffre du Gigalodon",
    slug: "raid-gouffre-gigalodon",
    bossName: "Raid",
    level: 200,
    // Visuel réel du client (Willorque, gfx 2635) — jamais une illustration IA.
    imageUrl: "/assets/dofus/monsters/2635.webp",
    achievements: [
      {
        key: "gigalodon-exploration",
        clientId: 9051,
        achievementId: "raid-ach-9051",
        challengeId: "raid-ch-9051",
        slug: "raid-gigalodon-exploration",
        name: "Gouffre du Gigalodon (Exploration)",
        description: "Explorer tous les étages du Gouffre du Gigalodon.",
        points: 1,
        iconId: 176,
        mobs: [],
      },
      {
        key: "gigalodon-gardiens",
        clientId: 9052,
        achievementId: "raid-ach-9052",
        challengeId: "raid-ch-9052",
        slug: "raid-gigalodon-gardiens",
        name: "Gouffre du Gigalodon (Gardiens)",
        description: "Vaincre les gardiens du Gouffre du Gigalodon en réussissant un challenge.",
        points: 20,
        iconId: 469,
        mobs: mobs([
          [8333, "Mureine"],
          [8332, "Exécrabe"],
          [8252, "Willorque"],
        ]),
      },
      {
        key: "gigalodon-monstres",
        clientId: 9053,
        achievementId: "raid-ach-9053",
        challengeId: "raid-ch-9053",
        slug: "raid-gigalodon-monstres",
        name: "Gouffre du Gigalodon (Monstres)",
        description: "Vaincre les monstres du Gouffre du Gigalodon en réussissant un challenge.",
        points: 10,
        iconId: 471,
        mobs: mobs([
          [8324, "Madrépire"],
          [8365, "Kokayou"],
          [8325, "Léviatank"],
          [8326, "Calarmure"],
          [8327, "Écaillon"],
          [8328, "Krak'Haine"],
        ]),
      },
      {
        key: "gigalodon-sel",
        clientId: 9054,
        achievementId: "raid-ach-9054",
        challengeId: "raid-ch-9054",
        slug: "raid-gigalodon-sel",
        name: "Gouffre du Gigalodon (Sel)",
        description: "Obtenir 100 sels des profondeurs dans le Gouffre du Gigalodon.",
        points: 5,
        iconId: 467,
        mobs: [],
      },
    ],
  },
];

export const RAID_DUNGEON_IDS: readonly string[] = RAID_CATALOG.map((raid) => raid.dungeonId);

export function isSyntheticRaidDungeonId(dungeonId: string | null | undefined): boolean {
  return typeof dungeonId === "string" && RAID_DUNGEON_IDS.includes(dungeonId);
}

export function findRaidByDungeonId(
  dungeonId: string | null | undefined
): RaidDefinition | null {
  return RAID_CATALOG.find((raid) => raid.dungeonId === dungeonId) ?? null;
}

export function findRaidAchievementById(achievementId: string | null | undefined): {
  raid: RaidDefinition;
  achievement: RaidAchievementDefinition;
} | null {
  if (!achievementId) return null;
  for (const raid of RAID_CATALOG) {
    const achievement = raid.achievements.find((item) => item.achievementId === achievementId);
    if (achievement) return { raid, achievement };
  }
  return null;
}

/** Monstres objectifs associés à un succès de raid (vide pour Exploration / Sel). */
export function raidMobsForAchievementId(
  achievementId: string | null | undefined
): RaidMobObjective[] {
  return findRaidAchievementById(achievementId)?.achievement.mobs ?? [];
}

/** Tous les monstres de raid uniques (19) — pratique pour les tests et les compteurs. */
export function listRaidMobs(): RaidMobObjective[] {
  const byId = new Map<number, RaidMobObjective>();
  for (const raid of RAID_CATALOG) {
    for (const achievement of raid.achievements) {
      for (const mob of achievement.mobs) {
        if (!byId.has(mob.id)) byId.set(mob.id, mob);
      }
    }
  }
  return [...byId.values()];
}

/**
 * Objectifs granulaires d'un succès : **un par monstre** quand il y en a, sinon le succès
 * lui-même (Exploration / Sel). Les ids sont déterministes (`raid-ach-9044-8278`).
 */
export function raidObjectivesForAchievement(
  achievement: RaidAchievementDefinition
): RaidObjectiveDefinition[] {
  if (achievement.mobs.length === 0) {
    return [
      {
        key: achievement.key,
        achievementId: achievement.achievementId,
        challengeId: achievement.challengeId,
        slug: achievement.slug,
        name: achievement.name,
        dbName: achievement.name,
        description: achievement.description,
        points: achievement.points,
        iconId: achievement.iconId,
        mob: null,
        groupKey: achievement.key,
        groupName: achievement.name,
        groupIconId: achievement.iconId,
        groupHasMobs: false,
      },
    ];
  }
  return achievement.mobs.map((mob) => ({
    key: `${achievement.key}-${mob.id}`,
    achievementId: `${achievement.achievementId}-${mob.id}`,
    challengeId: `${achievement.challengeId}-${mob.id}`,
    slug: `${achievement.slug}-${mob.id}`,
    name: mob.name,
    dbName: `${mob.name} — ${achievement.name}`,
    description: achievement.description,
    points: achievement.points,
    iconId: achievement.iconId,
    mob,
    groupKey: achievement.key,
    groupName: achievement.name,
    groupIconId: achievement.iconId,
    groupHasMobs: true,
  }));
}

/** Tous les objectifs granulaires des 2 raids (22 : 19 monstres + 3 objectifs sans monstre). */
export function listRaidObjectives(): RaidObjectiveDefinition[] {
  const out: RaidObjectiveDefinition[] = [];
  for (const raid of RAID_CATALOG) {
    for (const achievement of raid.achievements) {
      out.push(...raidObjectivesForAchievement(achievement));
    }
  }
  return out;
}

/** Objectif granulaire par id Prisma déterministe. */
export function findRaidObjectiveById(achievementId: string | null | undefined): {
  raid: RaidDefinition;
  achievement: RaidAchievementDefinition;
  objective: RaidObjectiveDefinition;
} | null {
  if (!achievementId) return null;
  for (const raid of RAID_CATALOG) {
    for (const achievement of raid.achievements) {
      const objective = raidObjectivesForAchievement(achievement).find(
        (item) => item.achievementId === achievementId
      );
      if (objective) return { raid, achievement, objective };
    }
  }
  return null;
}
