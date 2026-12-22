import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RushAlignmentOverviewPanel,
  type AlignmentOverviewCharacter,
} from "@/components/dofus-quests/rush/RushAlignmentOverviewPanel";
import { GuildAlignmentPanel } from "@/components/dofus-quests/rush/GuildAlignmentPanel";
import { buildRushAlignmentIndex } from "@/lib/rush-alignment-progress";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";

/**
 * Gardes — alignement par personnage (panneau partagé, modale agrandie + édition
 * inline, visibilité publique chargée à la demande).
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const seq = (id: string, order: number, name: string): RushSequence => ({
  id,
  subGuideRef: id,
  subGuideName: name,
  isOptional: false,
  order,
  alignReq: "bontarien",
});

const guide: RushMilestone[] = [
  {
    id: "m1",
    chapter: 1,
    chapterLabel: "Chapitre 1",
    title: "Alignement",
    isOptional: false,
    order: 1,
    sequences: [
      seq("a1", 0, "Ali 1"),
      seq("a2", 1, "Ali 2"),
      seq("a3", 2, "Ali 3"),
      seq("a4", 3, "Ali 4"),
    ],
  },
];
const index = buildRushAlignmentIndex(guide);

const member = (
  overrides: Partial<AlignmentOverviewCharacter> = {}
): AlignmentOverviewCharacter => ({
  key: "p1::PRINCIPAL",
  ownerKey: "p1",
  ownerLabel: "Wylan",
  name: "Wylan",
  characterSlot: "PRINCIPAL",
  isMule: false,
  isViewer: true,
  alignment: "bontarien",
  alignmentOrder: null,
  completedSequenceIds: ["a1", "a3"],
  ...overrides,
});

describe("RushAlignmentOverviewPanel — mon personnage et entre membres", () => {
  it("affiche la cité déduite, la prochaine quête, le plus haut rang validé et le trou", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAlignmentOverviewPanel, {
        index,
        me: {
          name: "Wylan",
          alignment: "bontarien",
          alignmentOrder: null,
          completedSequenceIds: new Set(["a1", "a3"]),
        },
        members: null,
        onGoToSequence: () => {},
        onChangeAlignment: () => {},
      })
    );
    expect(html).toContain("Bontarien");
    expect(html).toContain("Prochaine :");
    expect(html).toContain("Ali 4");
    expect(html).toContain("Validé jusqu&#x27;à Ali 3");
    expect(html).toContain("trou Ali 2");
    expect(html).toContain("Quête(s) manquante(s) avant le plus haut rang validé : Ali 2.");
    expect(html).toContain("Aller à la quête");
    expect(html).toContain("Changer ma cité");
    expect(html).not.toContain("Entre membres");
  });

  it("groupe les personnages par compte avec classe, rôle et état par personnage", () => {
    const members: AlignmentOverviewCharacter[] = [
      member({ classe: "iop" }),
      member({
        key: "p1::MuleA",
        name: "MuleA",
        characterSlot: "MuleA",
        classe: "cra",
        isMule: true,
        isViewer: false,
        completedSequenceIds: ["a1", "a2"],
      }),
      member({
        key: "p2::PRINCIPAL",
        ownerKey: "p2",
        ownerLabel: "Arakne",
        name: "Arakne",
        isViewer: false,
        alignment: "brakmarien",
        completedSequenceIds: [],
      }),
    ];
    const html = renderToStaticMarkup(
      React.createElement(RushAlignmentOverviewPanel, {
        index,
        me: {
          name: "Wylan",
          classe: "iop",
          alignment: "bontarien",
          alignmentOrder: null,
          completedSequenceIds: new Set<string>(),
        },
        members,
        defaultScope: "members",
        canSeeMembers: true,
      })
    );
    expect(html).toContain("Entre membres");
    expect(html).toContain("Wylan");
    expect(html).toContain("2 personnages");
    expect(html).toContain("Arakne");
    // Le détail des personnages s'ouvre dans une modale (plus d'accordéon inline).
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("Wylan · MuleA");
    const source = read("src/components/dofus-quests/rush/RushAlignmentOverviewPanel.tsx");
    expect(source).toContain("<Dialog");
    expect(source).toContain("<RushAccountCharacters");
    expect(source).toContain("defaultExpanded");
    expect(source).toContain("groups={[openGroup]}");
    // Chaque personnage (principal + mule) garde sa classe et son rôle dans la modale.
    expect(source).toContain("classe: character.classe ?? null");
    expect(source).toContain("isMain: !character.isMule");
    expect(source).toContain("detail,");
    expect(source).toContain("trailing:");
  });

  it("un seul personnage par compte : ligne cliquable vers la modale", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAlignmentOverviewPanel, {
        index,
        me: {
          name: "Wylan",
          alignment: "bontarien",
          alignmentOrder: null,
          completedSequenceIds: new Set<string>(),
        },
        members: [member({ isMule: true, name: "MuleA", characterSlot: "MuleA" })],
        defaultScope: "members",
        canSeeMembers: true,
      })
    );
    expect(html).toContain("MuleA");
    expect(html).toContain("1 personnage");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain("2 personnages");
  });

  it("sans données de membres : onglet désactivé et état vide explicite", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAlignmentOverviewPanel, {
        index,
        me: {
          name: "Wylan",
          alignment: null,
          alignmentOrder: null,
          completedSequenceIds: new Set<string>(),
        },
        members: [],
        canSeeMembers: false,
      })
    );
    expect(html).not.toContain("Entre membres");
    expect(html).toContain("Choisis ta cité pour afficher la série.");
  });
});

describe("modale Alignement agrandie + édition inline", () => {
  const MODAL = "src/components/dofus-quests/rush/GuildAlignmentModal.tsx";

  it("la modale porte la largeur agrandie, un pied sticky et le formulaire inline", () => {
    const src = read(MODAL);
    expect(src).toContain("w-[min(760px,calc(100vw-1.5rem))]");
    expect(src).toContain("da-modal-foot shrink-0");
    expect(src).toContain('import { AlignmentChoiceForm } from "./AlignmentChoiceForm";');
    expect(src).toContain("Modifier mon alignement");
    expect(src).toContain("AlignmentChoiceForm");
    expect(src).toContain('setMode("edit")');
    expect(src).toContain('mode === "edit" && guildId');
    expect(src).toContain("if (!open) setMode(\"list\");");
  });

  it("le dashboard branche l'édition inline sur le personnage actif (mule comprise)", () => {
    const dash = read(
      "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx"
    );
    expect(dash).toContain("<GuildAlignmentModal");
    expect(dash).toContain("guildId={guildId}");
    expect(dash).toContain("mulePseudo={selectedCharacter !== \"PRINCIPAL\" ? selectedCharacter : undefined}");
    expect(dash).toContain("activeCharacterName={effectiveAltPseudo ?? currentUserProfile?.pseudoDofus ?? \"Mon personnage\"}");
  });

  it("le panneau affiche une ligne par personnage (mule de …) et les trous", () => {
    const html = renderToStaticMarkup(
      React.createElement(GuildAlignmentPanel, {
        members: [
          {
            profileId: "p1",
            userName: "Wylan",
            alignment: "bontarien",
            alignmentOrder: null,
            characterSlot: "PRINCIPAL",
            isSelf: true,
            alignmentSummary: {
              campLabel: "Bontarien",
              lastDoneRank: 3,
              current: { rank: 4, name: "Ali 4", label: "Ali 4" },
              gaps: [2],
              cityDone: false,
            },
          },
          {
            profileId: "p1",
            userName: "MuleA",
            alignment: "bontarien",
            alignmentOrder: null,
            characterSlot: "MuleA",
            ownerName: "Wylan",
            isMule: true,
            alignmentSummary: {
              campLabel: "Bontarien",
              lastDoneRank: 1,
              current: { rank: 2, name: "Ali 2", label: "Ali 2" },
              gaps: [],
              cityDone: false,
            },
          },
        ],
      })
    );
    expect(html).toContain("Wylan");
    expect(html).toContain("MuleA");
    expect(html).toContain("mule de Wylan");
    expect(html).toContain("trou Ali 2");
    expect(html).toContain("validé jusqu&#x27;à Ali 1");
  });
});

describe("alignement public — communauté chargée à la demande", () => {
  const SECTION = "src/app/guides/rush-sylvestre/_components/PublicAlignmentSection.tsx";

  it("n'appelle la communauté que si l'onglet est ouvert (aucun fetch au montage)", () => {
    const src = read(SECTION);
    expect(src).toContain("loadCommunityProgress");
    expect(src).toContain("if (!canSeeCommunity || requested.current) return;");
    expect(src).toContain("requested.current = true");
    expect(src).toContain("onLoadMembers={loadMembers}");
    expect(src).toContain("canSeeMembers={canSeeCommunity}");
    expect(src).not.toMatch(/useEffect\(/);
  });

  it("« soi + communauté » : le visiteur et ses personnages restent visibles sans consentement", () => {
    const src = read(SECTION);
    expect(src).toContain("selfCharacters?: readonly AlignmentOverviewCharacter[]");
    expect(src).toContain("const selfRows = useMemo<AlignmentOverviewCharacter[]>");
    expect(src).toContain("...selfRows,");
    expect(src).toContain("communityMembers.filter");
    const pub = read("src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx");
    expect(pub).toContain("publicSelfAlignmentCharacters");
    expect(pub).toContain("selfCharacters={publicSelfAlignmentCharacters}");
  });

  it("le guide public monte le panneau et le branche sur la session/visiteur", () => {
    const pub = read("src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx");
    expect(pub).toContain("<PublicAlignmentSection");
    expect(pub).toContain("canSeeCommunity={isConnected}");
    expect(pub).toContain("completedSeqIds={completedSeqIds}");
    expect(pub).toContain("onGoToSequence={scrollToStep}");
  });
});
