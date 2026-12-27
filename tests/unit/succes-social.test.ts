/**
 * Refonte Succès & Avis — règles pures « Je cherche » (TTL 30 j) et comparaison
 * de groupe, plus verrous de sécurité des actions serveur et de la migration.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import {
  SEEK_INDEFINITE_EXPIRY_ISO,
  computeSeekExpiry,
  isSeekActive,
  computeCommonMissingAchievements,
  filterAchievementMembers,
  filterMembersByClass,
} from "@/lib/succes-social";

const read = (path: string) => readFileSync(path, "utf8");

describe("Je cherche — recherche sans expiration (décision 27/12/2026)", () => {
  it("stocke une sentinelle lointaine : aucune migration de schéma nécessaire", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    const expiry = computeSeekExpiry(now);
    expect(SEEK_INDEFINITE_EXPIRY_ISO).toBe("9999-12-31T23:59:59.999Z");
    expect(expiry.toISOString()).toBe(SEEK_INDEFINITE_EXPIRY_ISO);
  });

  it("toute recherche valide reste active, y compris les anciennes lignes à 30 jours", () => {
    const now = new Date("2026-12-27T12:00:00Z");
    expect(isSeekActive(new Date(now.getTime() + 1000), now)).toBe(true);
    expect(isSeekActive(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(isSeekActive(null, now)).toBe(false);
    expect(isSeekActive("pas-une-date", now)).toBe(false);
  });
});

describe("Tiroir membres — filtre par classe", () => {
  const members = [
    { id: "p1", classe: "Iop" },
    { id: "p2", classe: "cra" },
    { id: "p3", classe: null },
  ];

  it("sans classe demandée, rend toute la liste", () => {
    expect(filterMembersByClass(members, null).map((m) => m.id)).toEqual(["p1", "p2", "p3"]);
    expect(filterMembersByClass(members, "  ").map((m) => m.id)).toEqual(["p1", "p2", "p3"]);
  });

  it("filtre sans tenir compte de la casse et ignore les membres sans classe", () => {
    expect(filterMembersByClass(members, "IOP").map((m) => m.id)).toEqual(["p1"]);
    expect(filterMembersByClass(members, "cra").map((m) => m.id)).toEqual(["p2"]);
    expect(filterMembersByClass(members, "Ecaflip")).toEqual([]);
  });
});

describe("Comparer un groupe — succès manquants pour le groupe (union)", () => {
  const achievements = [{ id: "a1" }, { id: "a2" }, { id: "a3" }, { id: "a4" }];

  it("garde un succès dès qu'il manque à AU MOINS UN des membres sélectionnés", () => {
    const result = computeCommonMissingAchievements(
      achievements,
      { p1: ["a1"], p2: ["a2"], p3: ["a1", "a3"] },
      ["p1", "p2", "p3"]
    );
    expect(result.map((a) => a.id)).toEqual(["a1", "a2", "a3", "a4"]);
  });

  it("écarte un succès seulement quand TOUS les membres sélectionnés l'ont validé", () => {
    const result = computeCommonMissingAchievements(
      [{ id: "a1" }, { id: "a2" }],
      { p1: ["a1"], p2: ["a1"] },
      ["p1", "p2"]
    );
    expect(result.map((a) => a.id)).toEqual(["a2"]);
  });

  it("sans membre sélectionné, la réponse est vide (jamais « tout manquant »)", () => {
    expect(computeCommonMissingAchievements(achievements, {}, [])).toEqual([]);
  });

  it("dédoublonne les membres et ignore les profils absents (considérés sans coche)", () => {
    const result = computeCommonMissingAchievements(
      [{ id: "a1" }, { id: "a2" }],
      { p1: ["a1"] },
      ["p1", "p1", "p2"]
    );
    expect(result.map((a) => a.id)).toEqual(["a1", "a2"]);
  });
});

describe("Tiroir membres — filtre seeking / missing / completed", () => {
  const members = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];

  it("« En recherche » exclut les membres ayant déjà validé le succès", () => {
    const result = filterAchievementMembers(members, {
      filter: "seeking",
      completedIds: new Set(["p2"]),
      seekingIds: new Set(["p1", "p2"]),
    });
    expect(result.map((m) => m.id)).toEqual(["p1"]);
  });

  it("« Non coché » et « Validé » partitionnent les membres", () => {
    const missing = filterAchievementMembers(members, {
      filter: "missing",
      completedIds: new Set(["p2"]),
      seekingIds: new Set(),
    });
    const completed = filterAchievementMembers(members, {
      filter: "completed",
      completedIds: new Set(["p2"]),
      seekingIds: new Set(),
    });
    expect(missing.map((m) => m.id)).toEqual(["p1", "p3"]);
    expect(completed.map((m) => m.id)).toEqual(["p2"]);
  });
});

describe("Actions serveur — gardes, bornes et isolation", () => {
  const ACTIONS = read("src/server/actions/succes-social-actions.ts");

  it("les toggles sont gardés par auth + canEditOwnSucces + rate-limit et vérifient leurs cibles", () => {
    const seek = ACTIONS.slice(
      ACTIONS.indexOf("export async function toggleAchievementSeek"),
      ACTIONS.indexOf("export async function toggleBountySeek")
    );
    expect(seek).toContain("getUserContext(guildId)");
    expect(seek).toContain("canEditOwnSucces");
    expect(seek).toContain("rateLimit(");
    expect(seek).toContain("where: { id: achievementId, dungeonId }");
    expect(seek).toContain("computeSeekExpiry()");
    expect(seek).toContain("characterSlot");
    expect(seek).toContain("resolveProfileCharacterSlot(");
    expect(seek).toContain("Personnage inconnu.");
    expect(seek).toContain("where: { profileId: user.profileId, achievementId: achievement.id, characterSlot }");
    expect(seek).toContain("Succès déjà validé.");

    const bounty = ACTIONS.slice(
      ACTIONS.indexOf("export async function toggleBountySeek"),
      ACTIONS.indexOf("export async function getDungeonGuildSummary")
    );
    expect(bounty).toContain("getUserContext(guildId)");
    expect(bounty).toContain("canEditOwnSucces");
    expect(bounty).toContain("isBountyMonster: true");
    expect(bounty).toContain("Avis déjà validé.");
  });

  it("le comparateur exige 2 à 4 membres ACTIFs de la guilde et un rate-limit", () => {
    const compare = ACTIONS.slice(
      ACTIONS.indexOf("export async function compareGuildMembersMissingAchievements")
    );
    expect(ACTIONS).toContain(".min(2).max(4)");
    expect(compare).toContain("getUserContext(guildId)");
    expect(compare).toContain("canViewGuildSucces");
    expect(compare).toContain("rateLimit(");
    expect(compare).toContain("where: { id: { in: profileIds }, guildId: internalGuildId, status: \"ACTIVE\" }");
    expect(compare).toContain("computeCommonMissingAchievements(");
    expect(compare).toContain("missingMembers:");
    expect(compare).toContain("!completedByProfile[profile.id]?.has(achievement.id)");
    expect(ACTIONS).toContain("take: 5000");
    expect(ACTIONS).toContain("take: 50_000");
  });

  it("les lectures « Je cherche » ne dépendent plus du TTL et les tiroirs filtrent par classe", () => {
    expect(ACTIONS).not.toMatch(/expiresAt:\s*\{\s*gt:/);
    expect(ACTIONS).toContain("classe: z.string().max(40).optional()");
    expect(ACTIONS).toContain("filterMembersByClass(");
  });

  it("les résumés compacts ne renvoient jamais toute la liste des membres", () => {
    expect(ACTIONS).toContain("missingCount: Math.max(0, members.length - done)");
    expect(ACTIONS).toContain("activeSeekers: seekers.slice(0, 12)");
    expect(ACTIONS).toContain("distinct: [\"profileId\"]");
    expect(ACTIONS).not.toContain("console.log");
  });

  it("la migration des seeks est additive (aucun DROP) et couvre succès + avis", () => {
    const path = "prisma/migrations/20270215000000_add_succes_seeks/migration.sql";
    expect(existsSync(path)).toBe(true);
    const sql = read(path).replace(/--[^\n]*/g, "");
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "DungeonAchievementSeek"');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "BountySeek"');
    expect(sql).toContain("expiresAt");
    expect(sql).not.toMatch(/DROP\s+(TABLE|COLUMN)\b/i);
  });
});
