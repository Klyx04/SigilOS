/**
 * Option « succès déjà validés » sur les posts Donjons & Quêtes :
 * règles pures, action de lecture et branchement UI / embed Discord.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  extractDjPostAchievementTargets,
  targetAchievementIds,
  summarizeTargetFit,
  findOwnedWantedAchievements,
  formatOwnerLinesForEmbed,
} from "@/lib/dj-post-achievement-fit";

const read = (path: string) => readFileSync(path, "utf8");

describe("Cibles de succès d'un post DJ", () => {
  it("post simple : wantedAchievementIds + noms du donjon", () => {
    const targets = extractDjPostAchievementTargets({
      wantedAchievementIds: ["a1", "a2"],
      dungeon: {
        name: "Crypte de Kardorim",
        achievements: [
          { id: "a1", challenge: { name: "Zombie", iconUrl: "/icons/zombie.png", slug: "zombie" } },
          { id: "a2", challenge: { name: "Duo", iconUrl: "/icons/duo.png", slug: "duo" } },
          { id: "a3", challenge: { name: "Spécial", iconUrl: "/icons/special.png", slug: "special" } },
        ],
      },
    });
    expect(targets).toHaveLength(1);
    expect(targets[0].key).toBe("single");
    expect(targets[0].achievementIds).toEqual(["a1", "a2"]);
    expect(targets[0].names).toEqual({ a1: "Zombie", a2: "Duo" });
    expect(targets[0].icons.a1).toEqual({ iconUrl: "/icons/zombie.png", slug: "zombie" });
  });

  it("post multi : une cible par donjon qui a des succès visés", () => {
    const targets = extractDjPostAchievementTargets({
      dungeonsJson: [
        {
          dungeonId: "d1",
          name: "Donjon A",
          wantedAchievementIds: ["a1"],
          achievements: [{ id: "a1", name: "Premier" }],
        },
        { dungeonId: "d2", name: "Donjon B", wantedAchievementIds: [], achievements: [] },
        {
          dungeonId: "d3",
          name: "Donjon C",
          wantedAchievementIds: ["c1", "c2"],
          achievements: [{ id: "c1", name: "Duo" }],
        },
      ],
    });
    expect(targets.map((t) => t.key)).toEqual(["dungeon:0", "dungeon:2"]);
    expect(targets[1].achievementIds).toEqual(["c1", "c2"]);
    expect(targets[1].names.c2).toBe("Succès visé");
    expect(targetAchievementIds(targets)).toEqual(["a1", "c1", "c2"]);
  });

  it("un post sans succès visé ne produit aucune cible", () => {
    expect(extractDjPostAchievementTargets({ wantedAchievementIds: [] })).toEqual([]);
  });
});

describe("Succès déjà validés par un membre", () => {
  const target = {
    key: "single",
    dungeonIndex: null,
    dungeonName: "Donjon",
    achievementIds: ["a1", "a2", "a3"],
    names: { a1: "Zombie", a2: "Duo", a3: "Spécial" },
    icons: {
      a1: { iconUrl: "/api/assets-dofus/achievements/a1", slug: "zombie" },
      a2: { iconUrl: null, slug: "duo" },
      a3: { iconUrl: null, slug: "special" },
    },
  };

  it("distingue partiel et tout validé", () => {
    const partial = summarizeTargetFit(target, new Set(["a1"]));
    expect(partial.completedNames).toEqual(["Zombie"]);
    expect(partial.someDone).toBe(true);
    expect(partial.allDone).toBe(false);
    const all = summarizeTargetFit(target, new Set(["a1", "a2", "a3"]));
    expect(all.allDone).toBe(true);
    expect(all.completedNames).toEqual(["Zombie", "Duo", "Spécial"]);
  });

  it("le candidat est prévenu pour les donjons qu'il vise uniquement (multi)", () => {
    const targets = extractDjPostAchievementTargets({
      dungeonsJson: [
        {
          dungeonId: "d1",
          name: "A",
          wantedAchievementIds: ["a1"],
          achievements: [{ id: "a1", name: "Zombie" }],
        },
        {
          dungeonId: "d2",
          name: "B",
          wantedAchievementIds: ["b1"],
          achievements: [{ id: "b1", name: "Duo" }],
        },
      ],
    });
    const owned = findOwnedWantedAchievements(targets, new Set(["a1"]), [1]);
    expect(owned.achievementIds).toEqual([]);
    const ownedOnFirst = findOwnedWantedAchievements(targets, new Set(["a1"]), [0]);
    expect(ownedOnFirst.names).toEqual(["Zombie"]);
  });

  it("le champ Discord reste borné sous 1024 caractères", () => {
    expect(formatOwnerLinesForEmbed([])).toBeNull();
    expect(formatOwnerLinesForEmbed([{ pseudo: "Wylan", achievementNames: ["Duo"] }])).toContain("Wylan");
    const many = Array.from({ length: 120 }, (_, i) => ({
      pseudo: `Membre-${i}`,
      achievementNames: ["Un succès au nom assez long pour saturer le champ Discord"],
    }));
    const value = formatOwnerLinesForEmbed(many) ?? "";
    expect(value.length).toBeLessThanOrEqual(1024);
  });
});

describe("Branchement UI et Discord", () => {
  const MODAL = read("src/components/dungeon-finder/DjPostDetailModal.tsx");
  const ACTIONS = read("src/server/actions/dj-post-achievement-actions.ts");
  const DJ = read("src/server/actions/dungeon-finder-actions.ts");

  it("l'action de lecture est gardée (auth, canViewFinder, rate-limit, isolation guilde)", () => {
    expect(ACTIONS).toContain("getUserContext(guildId)");
    expect(ACTIONS).toContain("canViewFinder");
    expect(ACTIONS).toContain("rateLimit(");
    expect(ACTIONS).toContain("where: { id: postId, guildId: guildConfig.id }");
    expect(ACTIONS).toContain("profile: { guildId: guildConfig.id, status: \"ACTIVE\" }");
    expect(ACTIONS).not.toContain("console.log");
  });

  it("la modale demande confirmation et affiche les pastilles sur les participants", () => {
    expect(MODAL).toContain("findOwnedWantedAchievements(");
    expect(MODAL).toContain("setJoinWarning(owned.names)");
    expect(MODAL).toContain("Confirmer ma candidature");
    expect(MODAL).toContain("FitPill");
    expect(MODAL).toContain("Déjà validés");
    expect(MODAL).toContain("fit.completedIds.map(");
    expect(MODAL).toContain("AchievementIcon");
    expect(MODAL).toContain("target.icons[id]");
    expect(MODAL).toContain("à découvrir");
    expect(MODAL).toContain("getDjPostAchievementFit");
  });

  it("les embeds Discord ajoutent le champ « Déjà validés »", () => {
    expect(DJ).toContain("buildAchievementOwnersField(");
    expect(DJ).toContain('Déjà validés');
  });
});
