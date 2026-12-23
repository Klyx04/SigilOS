/**
 * Rush Live — une seule entrée (et un seul avatar) par compte, mules dans le détail.
 *
 * Décision user du 23/12/2026 : « ce joueur a plusieurs mules mais il semble se
 * démultiplier dans le rush live ». Les compteurs « N en ligne » et le bouton de
 * l'overlay comptent des **comptes / joueurs** ; les personnages restent visibles
 * dans le détail (principal + mules), avec leur classe, leur badge Overlay et leurs
 * repères cliquables.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { groupRushLiveAccounts } from "@/lib/rush-live-accounts";
import { RushLiveAccountCard } from "@/components/dofus-quests/rush/RushLiveAccountCard";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const member = (over: Record<string, unknown> = {}) => ({
  profileId: "p-wylan",
  characterSlot: "PRINCIPAL",
  userName: "Wylan",
  userAvatar: "/avatars/wylan.png",
  surfaces: ["dashboard"],
  isViewer: false,
  ...over,
});

describe("groupRushLiveAccounts — un compte = une entrée", () => {
  it("regroupe principal + mules d'un même compte en une seule entrée", () => {
    const { accounts, characterCount } = groupRushLiveAccounts([
      member({ characterSlot: "Fanaki", userName: "Fanaki", surfaces: ["dashboard"] }),
      member({ characterSlot: "PRINCIPAL", userName: "Wylan", surfaces: ["overlay"], isViewer: true }),
      member({ characterSlot: "Ikheliwa", userName: "Ikheliwa", surfaces: ["overlay"] }),
    ]);

    expect(accounts).toHaveLength(1);
    expect(characterCount).toBe(3);
    const account = accounts[0];
    expect(account.profileId).toBe("p-wylan");
    expect(account.ownerLabel).toBe("Wylan");
    expect(account.avatar).toBe("/avatars/wylan.png");
    expect(account.isViewer).toBe(true);
    expect(account.surfaces).toEqual(expect.arrayContaining(["dashboard", "overlay"]));
    expect(account.onOverlay).toBe(true);
    // Le principal est toujours en tête, les mules suivent.
    expect(account.characters.map((c) => c.characterSlot)).toEqual([
      "PRINCIPAL",
      "Fanaki",
      "Ikheliwa",
    ]);
    expect(account.characters[0].isMain).toBe(true);
    expect(account.characters[1].isMain).toBe(false);
  });

  it("compte les comptes en ligne et les comptes présents sur l'overlay, pas les personnages", () => {
    const summary = groupRushLiveAccounts([
      member({ profileId: "p1", characterSlot: "PRINCIPAL", userName: "Wylan", surfaces: ["overlay"] }),
      member({ profileId: "p1", characterSlot: "Ikheliwa", userName: "Ikheliwa", surfaces: ["overlay"] }),
      member({ profileId: "p2", characterSlot: "PRINCIPAL", userName: "Moon", userAvatar: "/m.png", surfaces: ["dashboard"] }),
    ]);

    expect(summary.accounts).toHaveLength(2);
    expect(summary.characterCount).toBe(3);
    expect(summary.overlayAccountCount).toBe(1);
    expect(summary.overlayCharacterCount).toBe(2);
  });

  it("garde deux comptes distincts séparés même avec le même nom de personnage", () => {
    const summary = groupRushLiveAccounts([
      member({ profileId: "p1", userName: "Wylan" }),
      member({ profileId: "p2", userName: "Wylan", userAvatar: "/b.png" }),
    ]);
    expect(summary.accounts).toHaveLength(2);
    expect(new Set(summary.accounts.map((a) => a.profileId)).size).toBe(2);
  });

  it("dédoublonne défensivement le même personnage et fusionne ses surfaces", () => {
    const input = [
      member({ profileId: "p1", characterSlot: "Mule", userName: "Mule", surfaces: ["dashboard"] }),
      member({ profileId: "p1", characterSlot: "Mule", userName: "Mule", surfaces: ["overlay"] }),
    ];
    const summary = groupRushLiveAccounts(input);
    expect(summary.accounts).toHaveLength(1);
    expect(summary.characterCount).toBe(1);
    expect(summary.accounts[0].characters[0].surfaces).toEqual(
      expect.arrayContaining(["dashboard", "overlay"])
    );
    // La règle pure ne mute jamais l'entrée.
    expect(input[0].surfaces).toEqual(["dashboard"]);
  });

  it("sans principal en ligne, prend une mule comme représentant et accepte le libellé du compte", () => {
    const summary = groupRushLiveAccounts(
      [
        member({
          profileId: "p1",
          characterSlot: "Ikheliwa",
          userName: "Ikheliwa",
          userAvatar: "/moon.png",
          surfaces: ["dashboard"],
        }),
      ],
      { ownerLabelByProfile: new Map([["p1", "Moon"]]) }
    );
    expect(summary.accounts[0].ownerLabel).toBe("Moon");
    expect(summary.accounts[0].characters[0].name).toBe("Ikheliwa");
    expect(summary.accounts[0].avatar).toBe("/moon.png");
  });

  it("accepte aussi la forme overlay (name / avatar) et place le compte du lecteur en premier", () => {
    const summary = groupRushLiveAccounts<
      { profileId: string; characterSlot: string; name: string; avatar?: string; surfaces: string[]; isViewer?: boolean }
    >([
      { profileId: "p2", characterSlot: "PRINCIPAL", name: "Autre", avatar: "/a.png", surfaces: [] },
      {
        profileId: "p1",
        characterSlot: "PRINCIPAL",
        name: "Moi",
        avatar: "/moi.png",
        surfaces: ["overlay"],
        isViewer: true,
      },
    ]);
    expect(summary.accounts.map((a) => a.profileId)).toEqual(["p1", "p2"]);
    expect(summary.accounts[0].characters[0].name).toBe("Moi");
  });

  it("n'invente rien sur une liste vide", () => {
    const empty = groupRushLiveAccounts([]);
    expect(empty.accounts).toEqual([]);
    expect(empty.characterCount).toBe(0);
    expect(empty.overlayAccountCount).toBe(0);
  });
});

describe("RushLiveAccountCard — rendu compte → personnages", () => {
  it("un compte multi n'affiche qu'un seul avatar et liste les mules avec leurs badges", () => {
    const summary = groupRushLiveAccounts([
      member({ characterSlot: "PRINCIPAL", userName: "Wylan", surfaces: ["overlay"], isViewer: true }),
      member({ characterSlot: "Ikheliwa", userName: "Ikheliwa", surfaces: ["overlay"] }),
    ]);
    const account = summary.accounts[0];
    const html = renderToStaticMarkup(
      React.createElement(RushLiveAccountCard, {
        account: {
          profileId: account.profileId,
          ownerLabel: account.ownerLabel,
          avatar: account.avatar,
          isViewer: account.isViewer,
          characters: account.characters.map((entry) => ({
            key: entry.key,
            name: entry.name,
            classe: "iop",
            isMain: entry.isMain,
            isViewer: entry.isViewer,
            onOverlay: entry.surfaces.includes("overlay"),
            detail: React.createElement("span", null, `detail-${entry.characterSlot}`),
          })),
        },
      })
    );
    expect(html.match(/data-slot="member-avatar"/g)?.length ?? 0).toBe(1);
    expect(html).toContain("Wylan");
    expect(html).toContain("2 personnages");
    expect(html).toContain("Ikheliwa");
    expect(html).toContain("mule");
    expect(html).toContain("Overlay");
    expect(html).toContain("detail-PRINCIPAL");
    expect(html).toContain("detail-Ikheliwa");
  });

  it("un compte à un seul personnage garde une ligne compacte sans doublon de nom", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushLiveAccountCard, {
        account: {
          profileId: "p1",
          ownerLabel: "Wylan",
          avatar: "/w.png",
          characters: [
            { key: "p1::PRINCIPAL", name: "Wylan", classe: null, isMain: true, onOverlay: false },
          ],
        },
      })
    );
    expect(html.match(/data-slot="member-avatar"/g)?.length ?? 0).toBe(1);
    // Le nom n'apparaît qu'une fois : pas de ligne « personnage » redondante sous l'en-tête.
    expect(html.match(/Wylan/g)?.length ?? 0).toBe(1);
    expect(html).not.toContain("personnages");
  });

  it("une mule seule reste rattachée au libellé du compte et affiche son rôle", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushLiveAccountCard, {
        account: {
          profileId: "p1",
          ownerLabel: "Wylan",
          avatar: "/w.png",
          characters: [
            { key: "p1::Ikheliwa", name: "Ikheliwa", classe: null, isMain: false, onOverlay: true },
          ],
        },
      })
    );
    expect(html).toContain("Wylan");
    expect(html).toContain("Ikheliwa");
    expect(html).toContain("mule");
    expect(html).toContain("Overlay");
  });

  it("l'overlay ne marque « Moi » que sur le personnage actif, pas sur les autres mules du compte", () => {
    const code = read(
      "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx"
    );
    expect(code).toMatch(
      /\(m\.characterSlot \?\? "PRINCIPAL"\) === \(effectiveAltPseudo \?\? "PRINCIPAL"\)/
    );
  });
});

describe("câblage Rush Live — dashboard, overlay et bouton", () => {
  const DASHBOARD =
    "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
  const OVERLAY =
    "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
  const TOOLBAR =
    "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayToolbar.tsx";
  const MODAL =
    "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayMembersModal.tsx";

  it("le dashboard groupe les membres live par compte pour la tuile et la modale", () => {
    const code = read(DASHBOARD);
    expect(code).toContain("groupRushLiveAccounts(");
    expect(code).toContain("<RushLiveAccountCard");
    expect(code).toMatch(/liveAccounts\.accounts\.length/);
    expect(code).toMatch(/liveAccounts\.accounts\.slice\(0,\s*4\)/);
  });

  it("l'overlay groupe les membres live par compte pour la ligne large et la modale", () => {
    const code = read(OVERLAY);
    expect(code).toContain("groupRushLiveAccounts(");
    expect(code).toMatch(/overlayLiveAccounts\.accounts\.length/);
    expect(code).toMatch(/overlayLiveAccounts\.accounts\.slice\(0,\s*4\)/);
    expect(read(MODAL)).toContain("RushLiveAccountCard");
  });

  it("le bouton Rush Live de l'overlay compte les joueurs et non les personnages", () => {
    const code = read(TOOLBAR);
    expect(code).toMatch(/Rush Live : \$\{liveMembers\.length\} joueur/);
    expect(code).not.toMatch(/Rush Live : \$\{liveMembers\.length\} personnage/);
  });

  it("le CSS du bouton Rush Live de l'overlay suit la hauteur des autres contrôles", () => {
    const css = read("src/app/da-wakfu.css");
    expect(css).toMatch(/\.da-toolbar \.da-toolbar-live\s*\{[^}]*height:\s*30px/s);
    expect(read(TOOLBAR)).not.toMatch(/da-toolbar-live[^"]*px-2 py-1 text-\[11px\]/);
  });
});
