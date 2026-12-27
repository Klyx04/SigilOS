/**
 * Lot A (retours bêta 27/12) — verrous de comportement :
 *  · butin iso DofusDB (voir `game-data-monster-reconcile.test.ts`) et onglet Butin des Titans ;
 *  · icônes locales des challenges préservées / préférées au proxy sombre ;
 *  · fiche boss : quête ciblée (`?entry=`) + « qui l'a » en tiroir compact ;
 *  · recherche active : filtre de classe et durée indéfinie ;
 *  · images monstres : fallback apparence (`gfxId` → `.sprite.webp`) en mode client.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildChallengePatch,
  isChallengeDetailComplete,
  siphonChallengeDetails,
} from "@/lib/achievement-details-siphon";
import { getAchievementIconUrl } from "@/lib/achievement-icon";
import {
  gfxIdFromDofusDbImageUrl,
  monsterEntityIdFromProxyImageUrl,
} from "@/lib/dofus-monster-assets";

const read = (path: string) => readFileSync(path, "utf8");

const DOFUSDB_CHALLENGE = {
  name: { fr: "Prudent" },
  description: { fr: "Les ennemis ne doivent jamais subir de dommage." },
  iconId: 40,
};

function fakeChallengeDb(rows: {
  id: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
}[]) {
  const written: { id: string; data: Record<string, unknown> }[] = [];
  return {
    written,
    db: {
      challenge: {
        findMany: async () => rows,
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          written.push({ id: args.where.id, data: args.data });
        },
      },
    } as any,
  };
}

describe("Icônes de challenges — les badges locaux orange reprennent la main", () => {
  it("une icône locale /game-data/achievements/ rend le challenge déjà complet", () => {
    expect(
      isChallengeDetailComplete({
        id: "c1",
        name: "Prudent",
        description: "Les ennemis ne doivent jamais subir de dommage.",
        iconUrl: "/game-data/achievements/prudent.png",
      })
    ).toBe(true);
  });

  it("le siphon complète la description SANS écraser une icône locale", async () => {
    const { db, written } = fakeChallengeDb([
      {
        id: "c1",
        name: "Prudent",
        description: "Vaincre tel boss en validant le challenge dédié.",
        iconUrl: "/game-data/achievements/prudent.png",
      },
    ]);
    const patch = buildChallengePatch(DOFUSDB_CHALLENGE);
    expect(patch?.iconUrl).toBe("/api/assets-dofus/challenges/40");
    const report = await siphonChallengeDetails({
      db,
      apply: true,
      fetchImpl: (async () =>
        ({ ok: true, status: 200, json: async () => ({ data: [DOFUSDB_CHALLENGE] }) }) as never) as never,
    });
    expect(report.written).toBe(1);
    expect(written[0].data.description).toBe(DOFUSDB_CHALLENGE.description.fr);
    expect(written[0].data.iconUrl).toBe("/game-data/achievements/prudent.png");
  });

  it("un challenge sans icône locale reçoit toujours l'icône du proxy", async () => {
    const { db, written } = fakeChallengeDb([
      { id: "c2", name: "Prudent", description: "Vaincre tel boss en validant le challenge dédié.", iconUrl: null },
    ]);
    await siphonChallengeDetails({
      db,
      apply: true,
      fetchImpl: (async () =>
        ({ ok: true, status: 200, json: async () => ({ data: [DOFUSDB_CHALLENGE] }) }) as never) as never,
    });
    expect(written[0].data.iconUrl).toBe("/api/assets-dofus/challenges/40");
  });

  it("la résolution d'icône préfère le badge local connu même si la base porte le proxy sombre", () => {
    expect(getAchievementIconUrl("prudent", "/api/assets-dofus/challenges/40")).toBe(
      "/game-data/achievements/prudent.png"
    );
    expect(getAchievementIconUrl("duo", "/api/assets-dofus/challenges/10023")).toBe(
      "/game-data/achievements/duo.png"
    );
    // Un challenge réel sans badge local garde le proxy interne.
    expect(getAchievementIconUrl("passer-eponge", "/api/assets-dofus/challenges/977")).toBe(
      "/api/assets-dofus/challenges/977"
    );
  });
});

describe("Titans — onglets partagés et butin", () => {
  const TITAN = read("src/components/succes/SuccesTitanTab.tsx");

  it("consomme buildBossFicheTabs avec l'entité titan", () => {
    expect(TITAN).toMatch(/import \{[^}]*buildBossFicheTabs[^}]*\} from "@\/lib\/boss-fiche-tabs"/);
    expect(TITAN).toContain('buildBossFicheTabs({');
    expect(TITAN).toContain('entity: "titan"');
  });

  it("expose un onglet Butin branché sur les drops du monstre", () => {
    expect(TITAN).toContain("loot");
    expect(TITAN).toContain("Butin");
    expect(TITAN).toContain("stats?.drops");
    expect(TITAN).toContain("Aucun butin renseigné pour ce titan.");
  });
});

describe("Fiche boss — quête ciblée et « qui l'a » compact", () => {
  const QUESTS = read("src/components/succes/SuccesBossQuests.tsx");
  const TRAME = read("src/components/dofus-quests/DofusFicheTrame.tsx");
  const DOFUS_PAGE = read("src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx");

  it("le clic sur une quête vise l'entrée exacte de la fiche Dofus", () => {
    expect(QUESTS).toContain("dofusQuestTargetHref");
    expect(QUESTS).toContain("q.id");
    expect(DOFUS_PAGE).toContain("searchParams");
    expect(DOFUS_PAGE).toContain("entry");
    expect(DOFUS_PAGE).toContain("focusEntryId");
    expect(TRAME).toContain("focusEntryId");
    expect(TRAME).toContain("focusEntryWithUnfilter");
  });

  it("« Voir qui l'a » ouvre un tiroir compact avec recherche (plus de grille géante)", () => {
    expect(QUESTS).toContain("DialogContent");
    expect(QUESTS).toContain("Rechercher un membre");
    expect(QUESTS).toContain("max-h-");
    expect(QUESTS).not.toContain("grid grid-cols-1 gap-1.5 sm:grid-cols-2");
  });
});

describe("Recherche active — filtre de classe dans le tiroir", () => {
  const DRAWER = read("src/components/succes/SuccesMemberDrawer.tsx");
  const CLIENT = read("src/components/succes/SuccesAvisClient.tsx");
  const TRACKER = read("src/components/succes/SuccesAvisTracker.tsx");

  it("le tiroir expose un sélecteur de classe et transmet le filtre à l'action", () => {
    expect(DRAWER).toContain("classe");
    expect(DRAWER).toContain("DOFUS_CLASSES");
    expect(DRAWER).toContain("Toutes les classes");
    expect(CLIENT).toContain("classe");
    expect(TRACKER).toContain("classe");
  });

  it("les textes ne promettent plus « 30 jours »", () => {
    expect(CLIENT).not.toContain("(30 j)");
    expect(CLIENT).not.toContain("pour 30 jours");
    expect(TRACKER).not.toContain("(30 j)");
    expect(TRACKER).not.toContain("pour 30 jours");
    expect(TRACKER).not.toContain("pendant 30 jours");
  });
});

describe("Monstres — résolution de l'apparence depuis les données locales", () => {
  it("extrait l'id d'entité d'une URL proxy interne pour retrouver le gfxId", () => {
    expect(monsterEntityIdFromProxyImageUrl("/api/assets-dofus/monsters/8421")).toBe("8421");
    expect(monsterEntityIdFromProxyImageUrl("/api/assets-dofus/monsters/8421?x=1")).toBe("8421");
    expect(monsterEntityIdFromProxyImageUrl("https://api.dofusdb.fr/img/monsters/2513.png")).toBeNull();
    expect(monsterEntityIdFromProxyImageUrl(null)).toBeNull();
    expect(gfxIdFromDofusDbImageUrl("https://api.dofusdb.fr/img/monsters/2664.png")).toBe("2664");
  });

  it("le proxy sert une apparence locale (gfxId → sprite/cache 2x) avant de rendre le placeholder", () => {
    const route = read("src/app/api/assets-dofus/[type]/[id]/route.ts");
    expect(route).toContain("getUnityMonster");
    expect(route).toContain("spriteAssetFileName");
    expect(route).toContain("/assets/dofus/monsters");
    // Le fallback est évalué AVANT la sortie « mode client » qui rend le placeholder.
    expect(route.indexOf("spriteAssetFileName(")).toBeLessThan(route.indexOf("if (!remoteFetchAllowed) {"));
  });

  it("le cron de siphon résout aussi les monstres Passe E (URL proxy → gfxId local)", () => {
    const cron = read("src/app/api/cron/siphon-monster-assets/route.ts");
    expect(cron).toContain("monsterEntityIdFromProxyImageUrl");
    expect(cron).toContain("getUnityMonster");
  });
});
