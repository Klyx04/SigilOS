import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RushAccountCharacters,
  type RushAccountCharacterGroup,
} from "@/components/dofus-quests/rush/RushAccountCharacters";

/**
 * Liste membre unique « compte → personnages » : chaque personnage (principal + mules)
 * porte son avatar borné, sa **classe**, son rôle et son état. Verrou du défaut mesuré
 * sur Progression Donjons (avatar Discord sans taille → image géante dans le popover).
 */

const groups: RushAccountCharacterGroup[] = [
  {
    ownerKey: "Ikheliwa",
    ownerLabel: "Ikheliwa",
    characters: [
      {
        key: "p1::PRINCIPAL",
        name: "Ikheliwa",
        avatar: "/avatars/ikheliwa.png",
        classe: "iop",
        isMain: true,
        isViewer: true,
        badge: { label: "fait", tone: "done" },
        detail: "Ali 12 — prochaine : Ali 13",
      },
      {
        key: "p1::Liappunov",
        name: "Liappunov",
        avatar: null,
        classe: "cra",
        isMain: false,
        badge: { label: "pas fait", tone: "todo" },
      },
    ],
  },
  {
    ownerKey: "Wylan",
    ownerLabel: "Wylan",
    characters: [
      {
        key: "p2::PRINCIPAL",
        name: "Wylan",
        classe: "Féca",
        isMain: true,
        badge: { label: "repère", tone: "flag" },
      },
    ],
  },
];

describe("RushAccountCharacters — compte → personnages", () => {
  it("affiche chaque personnage avec classe, rôle, avatar borné et état", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAccountCharacters, {
        groups,
        defaultExpanded: true,
      })
    );
    expect(html).toContain("Ikheliwa");
    expect(html).toContain("Liappunov");
    expect(html).toContain("Wylan");
    expect(html).toContain("2 personnages");
    // Classes résolues (id ou libellé) : icône + nom.
    expect(html).toContain("Iop");
    expect(html).toContain("Cra");
    expect(html).toContain("Féca");
    expect(html).toContain('src="/assets/dofus/classes/');
    // Rôles et badges.
    expect(html).toContain("principal");
    expect(html).toContain("mule");
    expect(html).toContain("toi");
    expect(html).toContain("fait");
    expect(html).toContain("repère");
    expect(html).toContain("pas fait");
    // Avatar toujours contenu dans une pastille de taille fixe (jamais h-full seul).
    expect(html).toContain("grid h-6 w-6 shrink-0 place-items-center overflow-hidden rounded-full");
    expect(html).not.toContain(">PERSONNAGES (");
  });

  it("regroupe par compte et replie les comptes multi-personnages par défaut", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAccountCharacters, { groups })
    );
    expect(html).toContain('aria-expanded="false"');
    // Le compte à un seul personnage n'a pas d'en-tête redondant.
    expect(html).not.toContain("1 personnage</span></button>");
    expect(html).toContain("Wylan");
    expect(html).toContain("repère");
  });

  it("état vide explicite sans inventer de membre", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushAccountCharacters, {
        groups: [],
        emptyLabel: "Aucun alignement de membre à afficher.",
      })
    );
    expect(html).toContain("Aucun alignement de membre à afficher.");
  });

  it("les trois surfaces membres utilisent la même liste partagée", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (path: string) => readFileSync(path, "utf8");
    expect(read("src/components/dofus-quests/rush/RushDungeonsOverviewModal.tsx")).toContain(
      "<RushAccountCharacters"
    );
    expect(read("src/components/dofus-quests/rush/RushDofusDetailModal.tsx")).toContain(
      "<RushAccountCharacters"
    );
    expect(read("src/components/dofus-quests/rush/RushAlignmentOverviewPanel.tsx")).toContain(
      "<RushAccountCharacters"
    );
  });

  it("les actions serveur portent la classe de chaque personnage (interne + public)", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (path: string) => readFileSync(path, "utf8");
    const dungeons = read("src/server/actions/rush-dungeons-overview-actions.ts");
    expect(dungeons).toContain("resolveCharacterClass");
    expect(dungeons).toContain("resolveCharacterIdentity");
    expect(dungeons).toContain("unknownSlotIsPrincipal: true");
    expect(dungeons).toContain("classe: true");
    expect(dungeons).toContain("classe: member.classe");
    const community = read("src/server/rush-community.ts");
    expect(community).toContain("altPseudos: true");
    expect(community).toContain("resolveCharacterIdentity");
    expect(community).toContain("unknownSlotIsPrincipal: true");
    expect(community).toContain("dofusClass: identity.classe");
    // Le libellé de compte est dérivé du personnage principal, jamais du pseudo de compte.
    expect(community).not.toContain("ownerName: row.profile.pseudoDofus");
    expect(read("src/app/guides/rush-sylvestre/_components/PublicDofusProgressPanel.tsx")).toContain(
      "dofusClass: member.dofusClass ?? null"
    );
  });
});
