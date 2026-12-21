import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildRushOverlayCommunity,
  type RushOverlayCommunityRow,
} from "@/lib/guide-progress-helpers";

/**
 * Gardes — performance de l'overlay Rush : la progression de guilde est **projetée**
 * (alignement, repères par séquence, présence par bloc) avant d'être envoyée à la PiP.
 * `allProgress` complet (une ligne par membre × personnage × bloc + `completedSteps`)
 * ne doit plus traverser le payload ni les props serveur.
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOf = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const row = (overrides: Partial<RushOverlayCommunityRow> = {}): RushOverlayCommunityRow => ({
  profileId: "p1",
  milestoneId: "m1",
  userName: "Wylan",
  userAvatar: "/a.png",
  currentStep: null,
  alignment: "bontarien",
  alignmentOrder: "coeur_vaillant",
  alignmentLevel: 3,
  ...overrides,
});

describe("buildRushOverlayCommunity — projection compacte", () => {
  it("déduplique les membres par profil et conserve camp / Ordre / tranche", () => {
    const community = buildRushOverlayCommunity([
      row(),
      row({ milestoneId: "m2" }),
      row({ profileId: "p2", userName: "Arakne", alignment: "brakmarien" }),
    ]);
    expect(community.members).toHaveLength(2);
    expect(community.members[0]).toMatchObject({
      profileId: "p1",
      userName: "Wylan",
      alignment: "bontarien",
      alignmentOrder: "coeur_vaillant",
      alignmentLevel: 3,
    });
  });

  it("indexe les repères par séquence, normalise `seq:` et déduplique un membre multi-personnage", () => {
    const community = buildRushOverlayCommunity([
      row({ currentStep: "seq:s1" }),
      row({ currentStep: "s1" }),
      row({ profileId: "p2", userName: "Arakne", currentStep: "s2" }),
    ]);
    expect(community.bookmarkersBySeq.s1).toEqual([{ name: "Wylan", avatar: "/a.png" }]);
    expect(community.bookmarkersBySeq.s2).toEqual([{ name: "Arakne", avatar: "/a.png" }]);
  });

  it("filtre les repères et les blocs selon la route visible", () => {
    const community = buildRushOverlayCommunity(
      [
        row({ milestoneId: "m1", currentStep: "s1" }),
        row({ milestoneId: "m2", currentStep: "s2" }),
      ],
      {
        validSeqIds: new Set(["s1"]),
        validMilestoneIds: new Set(["m1"]),
      }
    );
    expect(Object.keys(community.bookmarkersBySeq)).toEqual(["s1"]);
    expect(Object.keys(community.membersByMilestone)).toEqual(["m1"]);
  });

  it("regroupe la présence par bloc, dédupliquée par membre, avec le repère éventuel", () => {
    const community = buildRushOverlayCommunity([
      row({ currentStep: "seq:s1" }),
      row({ currentStep: "seq:s1" }),
      row({ profileId: "p2", userName: "Arakne", currentStep: "s3" }),
    ]);
    expect(community.membersByMilestone.m1).toEqual([
      { name: "Wylan", avatar: "/a.png", stepId: "s1" },
      { name: "Arakne", avatar: "/a.png", stepId: "s3" },
    ]);
  });

  it("ne transporte plus aucun `completedSteps` : la projection ne garde que l'identité et le repère", () => {
    const community = buildRushOverlayCommunity([
      row({ currentStep: null }),
    ] as RushOverlayCommunityRow[]);
    expect(JSON.stringify(community)).not.toContain("completedSteps");
    expect(community.membersByMilestone.m1).toEqual([
      { name: "Wylan", avatar: "/a.png", stepId: undefined },
    ]);
  });
});

describe("overlay — plus de `allProgress` complet dans le payload", () => {
  const STORE = "src/store/rush-overlay-store.ts";
  const ACTIONS = "src/server/actions/rush-overlay-actions.ts";
  const OVERLAY_PAGE = "src/app/overlay/guide/[guildId]/[slug]/page.tsx";
  const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
  const HOST = "src/app/dashboard/[guildId]/_components/rush-overlay-host.tsx";
  const SHELL = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";

  it("le store et le host portent la projection `community`", () => {
    const store = codeOf(STORE);
    expect(store).toContain("community: RushOverlayCommunity");
    expect(store).not.toMatch(/allProgress:/);
    const host = codeOf(HOST);
    expect(host).toContain("community={payload.community}");
    expect(host).not.toContain("allProgress");
  });

  it("l'action serveur projette avant de répondre (jamais allProgress dans le payload)", () => {
    const src = codeOf(ACTIONS);
    expect(src).toContain("buildRushOverlayCommunity");
    expect(src).toContain("validSeqIds");
    expect(src).toContain("validMilestoneIds");
    expect(src).toContain("community,");
    expect(src).not.toMatch(/allProgress:\s*progressRes/);
  });

  it("le dashboard projette la progression locale pour le store (sync inclus)", () => {
    const src = codeOf(DASHBOARD);
    expect(src).toContain("buildRushOverlayCommunity(guildProgress, {");
    expect(src).not.toContain("allProgress: guildProgress");
  });

  it("la page overlay directe et le shell utilisent la projection compacte", () => {
    const page = codeOf(OVERLAY_PAGE);
    expect(page).toContain("buildRushOverlayCommunity");
    expect(page).toContain("community={community}");
    expect(page).not.toContain("allProgress={allProgress}");
    const shell = codeOf(SHELL);
    expect(shell).toContain("community?: RushOverlayCommunity | null");
    expect(shell).toContain("overlayCommunity.bookmarkersBySeq");
    expect(shell).toContain("overlayCommunity.membersByMilestone");
    // Le repli legacy reste confiné à la projection, pas des boucles sur allProgress.
    expect(shell).not.toMatch(/for \(const row of allProgress\)/);
  });
});
