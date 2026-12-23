import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  questOwnerSummaries,
  type RushQuestCharacter,
} from "@/lib/rush-dofus-progress";
import { buildRushOverlayCommunity } from "@/lib/guide-progress-helpers";
import { parsePenseBeteMetier, parsePenseBeteMetiers } from "@/lib/rush-pense-bete";
import {
  evaluateSuccess,
  effectiveSuccessIds,
  isDungeonChallengeSuccess,
  isDungeonOnlySuccess,
  type RushSuccessCatalog,
} from "@/lib/rush-success-graph";

const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");

const character = (
  profileId: string,
  slot: string,
  overrides: Partial<RushQuestCharacter> = {}
): RushQuestCharacter => ({
  key: `${profileId}::${slot}`,
  profileId,
  characterSlot: slot,
  name: slot === "PRINCIPAL" ? "Wylan" : slot,
  ownerName: slot === "PRINCIPAL" ? null : "Wylan",
  isMule: slot !== "PRINCIPAL",
  avatar: `/avatars/${slot}.png`,
  dofusClass: null,
  isViewer: false,
  doneSeqIds: new Set<string>(),
  currentSeqIds: new Set<string>(),
  ...overrides,
});

describe("pastille membres — une bulle par compte, mules dans le détail", () => {
  it("regroupe principal + mule sous le même profileId", () => {
    const chars = [
      character("p1", "PRINCIPAL", { doneSeqIds: new Set(["s1"]) }),
      character("p1", "MuleA", { currentSeqIds: new Set(["s1"]) }),
      character("p2", "PRINCIPAL", { name: "Arakne", ownerName: null }),
    ];
    const summary = questOwnerSummaries(chars, "s1");
    expect(summary.owners).toHaveLength(2);
    expect(summary.owners[0]).toMatchObject({ ownerKey: "p1", state: "done" });
    expect(summary.owners[0].characters).toHaveLength(2);
    expect(summary.owners[1]).toMatchObject({ ownerKey: "p2", state: "todo" });
    expect(summary.done).toHaveLength(1);
    expect(summary.here).toHaveLength(1);
  });
});

describe("overlay — projection des personnages par séquence", () => {
  it("transporte validé / en cours sans refaire fuiter completedSteps", () => {
    const community = buildRushOverlayCommunity(
      [
        {
          profileId: "p1",
          milestoneId: "m1",
          userName: "Wylan",
          characterSlot: "PRINCIPAL",
          isCompleted: false,
          completedSteps: ["seq:s1"],
          currentStep: "seq:s2",
        },
        {
          profileId: "p1",
          milestoneId: "m1",
          userName: "Wylan",
          characterSlot: "MuleA",
          isCompleted: true,
          completedSteps: [],
          currentStep: null,
        },
      ],
      {
        validSeqIds: new Set(["s1", "s2"]),
        milestones: [{ id: "m1", sequences: [{ id: "s1" }, { id: "s2" }] }],
      }
    );
    expect(community.characters).toHaveLength(2);
    const main = community.characters.find((entry) => entry.characterSlot === "PRINCIPAL");
    expect(main?.doneSeqIds).toEqual(["s1"]);
    expect(main?.currentSeqIds).toEqual(["s2"]);
    const mule = community.characters.find((entry) => entry.characterSlot === "MuleA");
    expect(mule?.doneSeqIds).toEqual(["s1", "s2"]);
    expect(JSON.stringify(community)).not.toContain("completedSteps");
  });

  it("l'overlay rend la pastille membres et la modale (quête verrouillée incluse)", () => {
    const item = read(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestListItem.tsx"
    );
    expect(item).toContain("questOwnerSummaries(questCharacters, seq.id)");
    expect(item).toContain("onOpenQuestMembers");
    expect(item).toContain("rowActions");
    const shell = read("src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx");
    expect(shell).toContain("RushOverlayQuestMembersModal");
    expect(shell).toContain("questCharacters={questCharacters}");
    const modal = read(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestMembersModal.tsx"
    );
    expect(modal).toContain("collapsible={false}");
  });
});

describe("alignement + pense-bête + donjons", () => {
  it("la barre de route est fusionnée dans le panneau Alignement (pas de doublon)", () => {
    const overview = read("src/components/dofus-quests/rush/RushAlignmentOverviewPanel.tsx");
    expect(overview).toContain("routeBar?: React.ReactNode");
    expect(overview).toContain("{routeBar ? <div className=\"mb-3\">{routeBar}</div> : null}");
    expect(overview).toContain("orderIcon");
    const dash = read(
      "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx"
    );
    expect(dash).toContain('routeBar={<RushAlignmentPanel onChooseAlignment={() => setAlignmentEditOpen(true)} />}');
    expect(dash).not.toMatch(/<RushAlignmentPanel[^>]*\/>\s*<RushAlignmentOverviewPanel/);
  });

  it("pense-bête : métiers avec icône + niveau, et icônes d'objets locales", () => {
    expect(parsePenseBeteMetier("Paysan 200")).toMatchObject({
      name: "Paysan",
      level: 200,
    });
    expect(parsePenseBeteMetier("Paysan 200").icon).toContain("paysan");
    expect(parsePenseBeteMetier("Alchimiste").level).toBeNull();
    expect(parsePenseBeteMetiers(["Paysan 200", "Paysan 200", "Mineur 40"])).toHaveLength(2);
    const modal = read("src/components/dofus-quests/rush/RushPenseBeteModal.tsx");
    expect(modal).toContain("parsePenseBeteMetiers");
    expect(modal).toContain("ResourceImage");
    expect(modal).toContain("RushMetierMembersModal");
    const data = read("src/data/rush-sylvestre-pense-bete.ts");
    expect(data).toContain("Dragobon Réglisse");
  });

  it("donjons à prévoir : source canonique, groupes au choix, plus de nom de boss à droite", () => {
    const sidebar = read("src/components/dofus-quests/rush/RushChapterSidebar.tsx");
    expect(sidebar).toContain("getDungeons(seq as any)");
    expect(sidebar).toContain("un seul suffit");
    expect(sidebar).toContain("RushBossFicheButton");
    expect(sidebar).toContain("RushMetierMembersModal");
    expect(sidebar).not.toContain("{d.bossName ? <span");
    const card = read(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonCard.tsx"
    );
    expect(card).toContain("dungeonFicheHref(isPublic ? \"public\" : guildId, dj)");
    expect(card).toContain("RushBossFicheButton");
    const bossModal = read("src/components/dofus-quests/rush/RushBossFicheButton.tsx");
    expect(bossModal).toContain("DofusBossModal");
    const extras = read("src/server/actions/dofus-quest-extras-actions.ts");
    expect(extras).toContain('parsed.data.guildId !== "public"');
  });

  it("chronologie Dofus : clic lisible, fiche par-dessus sans fermer le graphe", () => {
    const src = read("src/components/dofus-quests/rush/RushDofusTimeline.tsx");
    expect(src).toContain("aria-expanded={open}");
    expect(src).toContain("detailOpen");
    expect(src).toContain("onPointerDownOutside");
    expect(src).not.toContain("closeAfterSelect");
  });

  it("masquer les étapes faites : libellé explicite blocs + étapes", () => {
    const toggle = read("src/components/dofus-quests/rush/RushHideDoneToggle.tsx");
    expect(toggle).toContain("Masquer les blocs et étapes terminés");
    expect(toggle).toContain("Afficher les blocs et étapes terminés");
    expect(toggle).toContain("La recherche montre tout");
  });
});

describe("succès — les succès de donjon sortent des succès imbriqués", () => {
  const graph = JSON.parse(
    readFileSync(path.join(process.cwd(), "public/game-data/success-graph.json"), "utf8")
  ) as { achievements: Array<{ id: number; name: string; questIds: number[]; successIds: number[]; itemIds: number[] }> };
  const catalog: RushSuccessCatalog = new Map(
    graph.achievements.map((row) => [
      row.id,
      {
        id: row.id,
        name: row.name,
        questIds: row.questIds ?? [],
        successIds: row.successIds ?? [],
        itemIds: row.itemIds ?? [],
      },
    ])
  );

  it("reconnaît Guerre (Zombie) et L'Art de la Guerre, pas un succès normal", () => {
    expect(isDungeonChallengeSuccess(catalog.get(2265)!)).toBe(true);
    expect(isDungeonChallengeSuccess(catalog.get(2266)!)).toBe(true);
    expect(isDungeonChallengeSuccess(catalog.get(2267)!)).toBe(true);
    expect(isDungeonOnlySuccess(2270, { catalog })).toBe(true);
    expect(isDungeonChallengeSuccess(catalog.get(1705)!)).toBe(false);
    expect(isDungeonOnlySuccess(1048, { catalog })).toBe(false);
  });

  it("La chevauchée fantastique n'expose plus les succès de donjon ; Six sur six garde ses OA", () => {
    const prereqs = effectiveSuccessIds(2298, { catalog });
    expect(prereqs).not.toContain(2265);
    expect(prereqs).not.toContain(2266);
    expect(prereqs).not.toContain(2267);
    expect(prereqs).not.toContain(2270);
    expect(prereqs).toContain(2303);
    const six = evaluateSuccess(1705, {
      catalog,
      guideQuests: [
        { id: 2048, name: "Q", done: false },
        { id: 2049, name: "Q", done: false },
        { id: 2050, name: "Q", done: false },
      ],
    });
    expect(six.prerequisites.map((row) => row.id)).toContain(565);
    expect(six.prerequisites.map((row) => row.id)).toContain(1048);
  });
});
