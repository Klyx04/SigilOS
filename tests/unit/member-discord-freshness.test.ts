import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getDisplayName } from "@/lib/display-name";

const read = (path: string) => readFileSync(path, "utf8");
const DISCORD = "src/server/discord.ts";
const LIFECYCLE = "src/server/actions/member-lifecycle-actions.ts";
const PROFILE_ACTIONS = "src/server/actions/profile-actions.ts";

describe("fraîcheur pseudo / rôle Discord (admin/members + annuaire)", () => {
  it("le nom d'affichage garde la priorité de l'annuaire (pseudo serveur avant pseudo Dofus)", () => {
    expect(getDisplayName({ discordNickname: "Ulamog (ami)", pseudoDofus: "Ulamog" })).toBe(
      "Ulamog (ami)"
    );
    expect(getDisplayName({ pseudoDofus: "Ulamog", discordNickname: null })).toBe("Ulamog");
    expect(getDisplayName({ pseudoDofus: null, discordNickname: null })).toBe("Membre");
  });

  it("la fiche cycle de vie (admin/members) utilise la même règle que l'annuaire", () => {
    const lifecycle = read(LIFECYCLE);
    expect(lifecycle).toContain('import { getDisplayName } from "@/lib/display-name";');
    expect(lifecycle).toContain("getDisplayName({");
    expect(lifecycle).not.toContain(
      'const displayName = p.pseudoDofus || p.discordNickname || p.user?.name || "Membre";'
    );
  });

  it("listGuildMembers accepte une lecture fraîche sans cache 10 min", () => {
    const discord = read(DISCORD);
    expect(discord).toContain("options?: { fresh?: boolean }");
    expect(discord).toContain("options?.fresh");
    expect(discord).toContain("if (!options?.fresh) {");
  });

  it("admin/members et l'annuaire demandent des rôles/pseudos Discord frais", () => {
    expect(read(LIFECYCLE)).toContain("listGuildMembers(guildId, 1000, { fresh: true })");
    const actions = read(PROFILE_ACTIONS);
    expect(actions).toContain("listGuildMembers(guildId, 1000, { fresh: true })");
    expect(actions).toContain("liveDisplayName");
    expect(actions).toContain("livePrimaryRole");
    expect(actions).toContain("resolvedDisplayName");
  });

  it("le bot répercute immédiatement un changement de rôle dans UserProfile", () => {
    const bot = read("services/discord-bot/index.ts");
    expect(bot).toContain("discordRoleName: topRole?.name ?? null");
    expect(bot).toContain("discordRoleColor: topRole?.color ?? null");
    expect(bot).toContain("providerAccountId: newMember.user.id");
  });
});
