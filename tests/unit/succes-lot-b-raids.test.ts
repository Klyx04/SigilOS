/**
 * Lot B (retours bêta 27/12) — onglet **Raids** dans Succès & Avis.
 *  · catalogue pur dérivé du client (catégorie Raid 208) : 2 raids, 8 succès, 19 monstres ;
 *  · ids déterministes (aucune migration) + ensure idempotent côté serveur ;
 *  · Donjons exclut anomalies et raids (données, jamais de noms en dur) ;
 *  · l'onglet Raids affiche les succès cochables et leurs monstres associés.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  RAID_CATALOG,
  RAID_DUNGEON_IDS,
  findRaidAchievementById,
  isSyntheticRaidDungeonId,
  listRaidMobs,
  raidMobsForAchievementId,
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
      expect(readFileSync(`public${RAID_CATALOG.find((r) => r.dungeonId === id)!.imageUrl}`)).toBeTruthy();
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
    expect(read("src/server/actions/raid-achievement-actions.ts")).toContain('"use server"');
  });

  it("l'action de lecture est gardée par l'auth + canViewSucces", () => {
    expect(ACTIONS).toContain("getUserContext(parsed.data.guildId)");
    expect(ACTIONS).toContain("user.canViewSucces");
    expect(ACTIONS).toContain("ensureRaidCatalogRows()");
    expect(ACTIONS).toContain("visibleDungeonAchievements(");
    expect(ACTIONS).toContain("mobs: definition.mobs");
  });

  it("le toggle valide la cible de raid et garantit les lignes avant l'écriture", () => {
    expect(FINDER).toContain("isSyntheticRaidDungeonId(dungeonId)");
    expect(FINDER).toContain("findRaidAchievementById(achievementId)");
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
  });

  it("les Donjons excluent anomalies et raids (filtre sur la donnée)", () => {
    expect(CLIENT).toMatch(/!d\.isAnomalyBoss && !d\.isRaidBoss/);
    expect(CLIENT).toMatch(/tab === "raids"\s*\?\s*!!d\.isRaidBoss/);
  });

  it("chaque succès de raid affiche ses monstres associés", () => {
    expect(CLIENT).toContain("RaidMobChips");
    expect(CLIENT).toContain("Monstres associés");
    expect(CLIENT).toContain("achievement.mobs");
    expect(CLIENT).toContain("raidMobsForAchievementId(entry.achievementId)");
  });
});
