/**
 * Avis de recherche internes — coche par personnage, « Je cherche » 30 jours et
 * résumé de guilde compact (plus de mur de pseudos en lecture seule).
 */
import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const ACTIONS = "src/server/actions/dungeon-achievement-actions.ts";
const SOCIAL_ACTIONS = "src/server/actions/succes-social-actions.ts";
const AVIS_TRACKER = "src/components/succes/SuccesAvisTracker.tsx";
const CLIENT = "src/components/succes/SuccesAvisClient.tsx";
const MIGRATION = "prisma/migrations/20270207000001_user_dungeon_progress_character_slot/migration.sql";
const SEEKS_MIGRATION = "prisma/migrations/20270215000000_add_succes_seeks/migration.sql";

describe("Avis de recherche internes — coche, recherche active et résumé compact", () => {
  it("la coche d'avis est gardée, bornée et ciblée sur un avis siphonné", () => {
    const code = read(ACTIONS);
    const start = code.indexOf("export async function toggleUserBounty");
    const next = code.indexOf("export async function", start + 1);
    const body = code.slice(start, next === -1 ? undefined : next);

    expect(body).toContain("getUserContext(guildId)");
    expect(body).toContain("canEditOwnSucces");
    expect(body).toContain("rateLimit(");
    expect(body).toContain("isBountyMonster: true");
    expect(body).toContain("userId_bountyId_characterSlot");
    expect(body).toContain("characterSlot");
    expect(body).not.toContain("metamobApiKey");
    expect(body).not.toContain("console.log");
  });

  it("le résumé d'avis ne lit que la guilde et les membres ACTIFs, sans renvoyer toute la liste", () => {
    const code = read(SOCIAL_ACTIONS);
    const start = code.indexOf("export async function getBountyGuildSummary");
    const next = code.indexOf("export async function getBountyMembers", start + 1);
    const body = code.slice(start, next === -1 ? undefined : next);

    expect(body).toContain("canViewGuildSucces");
    expect(body).toContain("resolveInternalGuildId(guildId)");
    expect(body).toContain('status: "ACTIVE"');
    expect(body).toContain("expiresAt: { gt: new Date() }");
    expect(body).toContain("completedCount: completedIds.size");
    expect(body).toContain("activeSeekers: seekers.slice(0, 12)");
    expect(body).not.toContain("metamobApiKey");
    expect(body).not.toContain("console.log");
  });

  it("le tiroir des membres d'un avis est paginé (24) et gardé comme le résumé", () => {
    const code = read(SOCIAL_ACTIONS);
    const start = code.indexOf("export async function getBountyMembers");
    const next = code.indexOf("export async function getSuccesGuildMembers", start + 1);
    const body = code.slice(start, next === -1 ? undefined : next);
    expect(body).toContain("getUserContext(guildId)");
    expect(body).toContain("canViewGuildSucces");
    expect(body).toContain("isBountyMonster: true");
    expect(body).toContain("paginate(searched, page)");
    expect(code).toContain("const MEMBER_PAGE_SIZE = 24;");
  });

  it("l'écran Avis coche le personnage sélectionné et propose « Je cherche »", () => {
    const code = read(AVIS_TRACKER);
    expect(code).toContain("getMySuccesCharacters");
    expect(code).toContain("getUserBountyCompletions");
    expect(code).toContain("toggleUserBounty");
    expect(code).toContain("toggleBountySeek");
    expect(code).toContain("characterSlot");
    expect(code).toContain("Avis fait");
    expect(code).toContain("Marquer fait");
    expect(code).toContain("Je cherche");
    expect(code).toContain("getBountyMembers");
    expect(code).not.toContain("Cherchent encore");
  });

  it("le module Succès & Avis rend l'écran Avis (et plus l'ancien annuaire read-only)", () => {
    const client = read(CLIENT);
    expect(client).toContain("SuccesAvisTracker");
    expect(client).toContain('rawTab === "avis"');
    expect(existsSync("src/components/succes/SuccesAvisDirectory.tsx")).toBe(false);
  });

  it("la migration du tracker est additive (colonne + unicité, aucun DROP de données)", () => {
    const code = read(MIGRATION).replace(/--[^\n]*/g, "");
    expect(code).toMatch(
      /ADD COLUMN IF NOT EXISTS "characterSlot" TEXT NOT NULL DEFAULT 'PRINCIPAL'/
    );
    expect(code).toMatch(
      /CREATE UNIQUE INDEX IF NOT EXISTS "UserDungeonProgress_profileId_achievementId_characterSlot_key"/
    );
    expect(code).not.toMatch(/DROP\s+(TABLE|COLUMN)\b/i);
  });

  it("la migration des recherches actives est additive et sans suppression", () => {
    const code = read(SEEKS_MIGRATION).replace(/--[^\n]*/g, "");
    expect(code).toContain('CREATE TABLE IF NOT EXISTS "BountySeek"');
    expect(code).toContain('CREATE TABLE IF NOT EXISTS "DungeonAchievementSeek"');
    expect(code).not.toMatch(/DROP\s+(TABLE|COLUMN)\b/i);
  });
});
