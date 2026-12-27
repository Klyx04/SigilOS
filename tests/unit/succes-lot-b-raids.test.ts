/**
 * Lot B (retours bêta 27/12) — onglet **Raids** dans Succès & Avis.
 *  · catalogue pur dérivé du client (catégorie Raid 208) : 2 raids, 8 succès, 19 monstres ;
 *  · ids déterministes (aucune migration) + ensure idempotent côté serveur ;
 *  · Donjons exclut anomalies et raids (données, jamais de noms en dur) ;
 *  · l'onglet Raids affiche les succès cochables et leurs monstres associés.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
  RAID_CATALOG,
  RAID_DUNGEON_IDS,
  findRaidAchievementById,
  findRaidObjectiveById,
  isSyntheticRaidDungeonId,
  listRaidMobs,
  listRaidObjectives,
  raidMobsForAchievementId,
  raidObjectivesForAchievement,
} from "@/lib/raid-achievements";

const read = (path: string) => readFileSync(path, "utf8");

describe("catalogue Raids — dérivé du client (catégorie 208)", () => {
  it("deux raids, huit succès simples cochables, ids déterministes", () => {
    expect(RAID_CATALOG).toHaveLength(2);
    expect(RAID_CATALOG.map((raid) => raid.name)).toEqual([
      "Sanctuaire des Jardins éternels",
      "Gouffre du Gigalodon",
    ]);
    const achievements = RAID_CATALOG.flatMap((raid) => raid.achievements);
    expect(achievements).toHaveLength(8);
    expect(achievements.map((a) => a.clientId)).toEqual([
      9043, 9044, 9045, 9046, 9051, 9052, 9053, 9054,
    ]);
    expect(new Set(achievements.map((a) => a.achievementId)).size).toBe(8);
    expect(new Set(achievements.map((a) => a.slug)).size).toBe(8);
    for (const achievement of achievements) {
      expect(achievement.achievementId).toBe(`raid-ach-${achievement.clientId}`);
      expect(achievement.challengeId).toBe(`raid-ch-${achievement.clientId}`);
      expect(achievement.description.length).toBeGreaterThan(10);
    }
    expect(new Set(RAID_DUNGEON_IDS).size).toBe(2);
    for (const id of RAID_DUNGEON_IDS) {
      expect(isSyntheticRaidDungeonId(id)).toBe(true);
      const raid = RAID_CATALOG.find((r) => r.dungeonId === id)!;
      // Visuels réels du client (jamais les illustrations IA du calendrier).
      expect(raid.imageUrl.startsWith("/assets/dofus/monsters/")).toBe(true);
      expect(raid.imageUrl).not.toContain("calendar_raid");
      expect(readFileSync(`public${raid.imageUrl}`)).toBeTruthy();
    }
    expect(isSyntheticRaidDungeonId("cmv011t9f0gv4d0ogx37bztam")).toBe(false);
  });

  it("les 19 monstres objectifs sont uniques et attachés aux bons succès", () => {
    expect(listRaidMobs()).toHaveLength(19);
    expect(findRaidAchievementById("raid-ach-9044")?.achievement.mobs.map((m) => m.name)).toEqual([
      "Reine Écarlate",
      "Princesse Maudite",
    ]);
    expect(raidMobsForAchievementId("raid-ach-9053").map((m) => m.id)).toEqual([
      8324, 8365, 8325, 8326, 8327, 8328,
    ]);
    // Exploration / Sel n'ont aucun monstre objectif.
    expect(raidMobsForAchievementId("raid-ach-9043")).toEqual([]);
    expect(raidMobsForAchievementId("raid-ach-9054")).toEqual([]);
    expect(raidMobsForAchievementId("inconnu")).toEqual([]);
  });

  it("granularité par monstre : 22 objectifs cochables (19 mobs + Exploration x2 + Sel)", () => {
    const objectives = listRaidObjectives();
    expect(objectives).toHaveLength(22);
    expect(new Set(objectives.map((o) => o.achievementId)).size).toBe(22);
    expect(new Set(objectives.map((o) => o.challengeId)).size).toBe(22);
    expect(new Set(objectives.map((o) => o.slug)).size).toBe(22);
    // Chaque mob a SON objectif déterministe ; le groupe reste le succès d'origine.
    expect(objectives.find((o) => o.achievementId === "raid-ach-9044-8278")).toMatchObject({
      name: "Reine Écarlate",
      groupKey: "sanctuaire-gardiens",
      groupName: "Sanctuaire des Jardins éternels (Gardiens)",
      groupHasMobs: true,
    });
    expect(findRaidObjectiveById("raid-ach-9044-8278")?.objective.mob?.id).toBe(8278);
    expect(findRaidObjectiveById("raid-ach-9044-8278")?.raid.dungeonId).toBe(
      "raid-sanctuaire-jardins-eternels"
    );
    // Exploration / Sel : l'objectif EST le succès (pas de monstre).
    expect(objectives.find((o) => o.achievementId === "raid-ach-9043")).toMatchObject({
      mob: null,
      groupHasMobs: false,
      name: "Sanctuaire des Jardins éternels (Exploration)",
    });
    expect(objectives.find((o) => o.achievementId === "raid-ach-9054")?.mob).toBeNull();
    expect(findRaidObjectiveById("raid-ach-9044")).toBeNull();
    expect(raidObjectivesForAchievement(
      RAID_CATALOG[0].achievements.find((a) => a.key === "sanctuaire-gardiens")!
    )).toHaveLength(2);
  });
});

describe("Serveur — ensure idempotent et coche des succès de raid", () => {
  const ENSURE = read("src/server/raid-achievements.ts");
  const ACTIONS = read("src/server/actions/raid-achievement-actions.ts");
  const FINDER = read("src/server/actions/dungeon-finder-actions.ts");
  const GAME = read("src/server/actions/game-data-actions.ts");

  it("matérialise les lignes Raids (Dungeon/Challenge/DungeonAchievement) sans migration", () => {
    expect(ENSURE).toContain("dungeon.upsert");
    expect(ENSURE).toContain("challenge.upsert");
    expect(ENSURE).toContain("dungeonAchievement.upsert");
    expect(ENSURE).toContain("isRaidBoss: true");
    expect(ENSURE).toContain("RAID_CATALOG");
    expect(ENSURE).toContain("listRaidObjectives()");
    expect(ENSURE).toContain("objective.achievementId");
    expect(read("src/server/actions/raid-achievement-actions.ts")).toContain('"use server"');
  });

  it("l'action de lecture est gardée par l'auth + canViewSucces et rend les objectifs granulaires", () => {
    expect(ACTIONS).toContain("getUserContext(parsed.data.guildId)");
    expect(ACTIONS).toContain("user.canViewSucces");
    expect(ACTIONS).toContain("ensureRaidCatalogRows()");
    expect(ACTIONS).toContain("listRaidObjectives()");
    expect(ACTIONS).toContain("mobImageUrl");
    expect(ACTIONS).toContain("raidGroup:");
    expect(ACTIONS).toContain("hasMobs: objective.groupHasMobs");
  });

  it("le toggle valide la cible de raid granulaire et garantit les lignes avant l'écriture", () => {
    expect(FINDER).toContain("isSyntheticRaidDungeonId(dungeonId)");
    expect(FINDER).toContain("findRaidObjectiveById(achievementId)");
    expect(FINDER).toContain("ensureRaidCatalogRows()");
    expect(FINDER).toContain("Succès de raid inconnu.");
    // Batch « tout cocher » : ensure avant la requête des succès.
    const batchStart = FINDER.indexOf("export async function toggleDungeonAchievements");
    const batch = FINDER.slice(batchStart, batchStart + 1200);
    expect(batch).toContain("ensureRaidCatalogRows()");
  });

  it("getDungeonsWithAchievements exclut les lignes synthétiques Raids (DJ, Défis, crons)", () => {
    expect(GAME).toContain("isSyntheticRaidDungeonId(dungeon.id)");
    const start = GAME.indexOf("export async function getDungeonsWithAchievements");
    const end = GAME.indexOf("export async function getRaidBossEntries");
    expect(GAME.slice(start, end)).toContain("isSyntheticRaidDungeonId(dungeon.id)");
  });
});

describe("UI Succès & Avis — onglet Raids et exclusion des Donjons", () => {
  const CLIENT = read("src/components/succes/SuccesAvisClient.tsx");

  it("déclare l'onglet Raids, charge le catalogue et route l'URL ?onglet=raids", () => {
    expect(CLIENT).toContain('rawTab === "raids"');
    expect(CLIENT).toContain("getRaidAchievements(guildId)");
    expect(CLIENT).toContain('onglet: "raids"');
    expect(CLIENT).toContain("Raids");
    // Icône réelle Dofus (jamais un picto générique lucide/IA).
    expect(CLIENT).toContain("/assets/dofus/icons/crossedSwords.png");
  });

  it("les Donjons excluent anomalies et raids (filtre sur la donnée)", () => {
    expect(CLIENT).toMatch(/!d\.isAnomalyBoss && !d\.isRaidBoss/);
    expect(CLIENT).toMatch(/tab === "raids"\s*\?\s*!!d\.isRaidBoss/);
  });

  it("chaque monstre objectif est une coche simple avec son sprite réel et son groupe de succès", () => {
    expect(CLIENT).toContain("achievement.mobImageUrl");
    expect(CLIENT).toContain("achievement.raidGroup?.hasMobs");
    expect(CLIENT).toContain("achievement.raidGroup.name");
    expect(CLIENT).not.toContain("RaidMobChips");
    expect(CLIENT).not.toContain("calendar_raid_");
    expect(existsSync("public/assets/dofus/monsters/2601.webp")).toBe(true);
    expect(existsSync("public/assets/dofus/monsters/2635.webp")).toBe(true);
  });
});
