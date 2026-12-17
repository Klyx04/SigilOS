/**
 * Rush Live — où en est réellement chaque joueur.
 *
 * La modale ne disait que le titre du bloc (« Sur • Départ Incarnam ») : un membre
 * sans repère « Je suis ici » était présenté comme posé sur le premier bloc, et le
 * repère exact (la quête) n'apparaissait jamais. On verrouille ici :
 *   1. la règle pure qui compose la position (repère + bloc + progression) ;
 *   2. le repli explicite « Aucun jalon posté » quand aucun repère n'est posé ;
 *   3. le transport du repère exact dans la présence (hook + serveur WebSocket) ;
 *   4. le câblage des surfaces (dashboard élargi + overlay qui montre qui l'a ouvert).
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describeRushLiveLocation } from "@/lib/rush-live-location";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOf = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const MILESTONES = [
  {
    id: "ms-1",
    title: "Départ Incarnam",
    dofusId: "ebene",
    sequences: [
      { id: "seq-1", subGuideName: "Bienvenue à Incarnam", subGuideRef: "RS-S1-Q1", icon: "principale" },
      { id: "seq-2", subGuideName: "  La sortie du temple  ", subGuideRef: "RS-S1-Q2" },
    ],
  },
  {
    id: "ms-2",
    title: "Astrob",
    sequences: [{ id: "seq-3", subGuideName: null, subGuideRef: "RS-S2-Q1" }],
  },
];

describe("describeRushLiveLocation — position exacte d'un joueur", () => {
  it("nomme le repère exact et son bloc quand un repère est posé", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-1",
      bookmarkSequenceId: "seq-1",
      milestoneId: "ms-1",
    });
    expect(loc.hasBookmark).toBe(true);
    expect(loc.questTitle).toBe("Bienvenue à Incarnam");
    expect(loc.blockTitle).toBe("Départ Incarnam");
    expect(loc.primary).toBe("Repère : « Bienvenue à Incarnam »");
    expect(loc.secondary).toBe("Bloc : Départ Incarnam");
    expect(loc.bookmarks[0].sequenceIcon).toBe("principale");
    expect(loc.bookmarks[0].dofusId).toBe("ebene");
  });

  it("nettoie le nom de quête et retombe sur la référence si le nom manque", () => {
    const trimmed = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-1",
      bookmarkSequenceId: "seq-2",
    });
    expect(trimmed.primary).toBe("Repère : « La sortie du temple »");

    const ref = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-2",
      bookmarkSequenceId: "seq-3",
    });
    expect(ref.primary).toBe("Repère : « RS-S2-Q1 »");
    expect(ref.secondary).toBe("Bloc : Astrob");
  });

  it("retrouve le bloc depuis la séquence quand seul l'identifiant de séquence est fourni", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkSequenceId: "seq-3",
    });
    expect(loc.hasBookmark).toBe(true);
    expect(loc.blockTitle).toBe("Astrob");
    expect(loc.primary).toBe("Repère : « RS-S2-Q1 »");
  });

  it("dit « Aucun jalon posté » quand aucun repère n'est posé (jamais le premier bloc supposé)", () => {
    const live = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: null,
      bookmarkSequenceId: null,
      milestoneId: "ms-1",
      context: "live",
    });
    expect(live.hasBookmark).toBe(false);
    expect(live.primary).toBe("Aucun jalon posté");
    expect(live.secondary).toBeNull();
    // Le bloc fourni par le heartbeat de repli n'est pas présenté comme un repère.
    expect(live.blockTitle).toBeNull();
  });

  it("en hors-ligne, garde le dernier bloc connu sous « Aucun jalon posté »", () => {
    const offline = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: null,
      bookmarkSequenceId: null,
      milestoneId: "ms-2",
      context: "offline",
    });
    expect(offline.hasBookmark).toBe(false);
    expect(offline.primary).toBe("Aucun jalon posté");
    expect(offline.secondary).toBe("Dernier bloc : Astrob");
  });

  it("gère un repère dont la séquence a disparu du guide sans inventer de quête", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-1",
      bookmarkSequenceId: "seq-inconnue",
      milestoneId: "ms-1",
    });
    expect(loc.hasBookmark).toBe(true);
    expect(loc.questTitle).toBeNull();
    expect(loc.primary).toBe("Repère dans « Départ Incarnam »");
    expect(loc.secondary).toBeNull();
  });

  it("ajoute la progression du bloc quand elle est fournie", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-1",
      bookmarkSequenceId: "seq-1",
      doneSteps: 1,
      totalSteps: 2,
    });
    expect(loc.secondary).toBe("Bloc : Départ Incarnam · 1/2 quêtes");
  });

  it("ignore une progression absente ou incohérente", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarkMilestoneId: "ms-1",
      bookmarkSequenceId: "seq-1",
      doneSteps: 4,
      totalSteps: 0,
    });
    expect(loc.secondary).toBe("Bloc : Départ Incarnam");
  });

  it("liste TOUS les repères quand un joueur en a posté plusieurs", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarks: [
        { milestoneId: "ms-1", sequenceId: "seq-1", doneSteps: 1, totalSteps: 2 },
        { milestoneId: "ms-2", sequenceId: "seq-3" },
      ],
      milestoneId: "ms-1",
    });
    expect(loc.hasBookmark).toBe(true);
    expect(loc.bookmarks).toHaveLength(2);
    expect(loc.bookmarks[0].primary).toBe("Repère : « Bienvenue à Incarnam »");
    expect(loc.bookmarks[0].secondary).toBe("Bloc : Départ Incarnam · 1/2 quêtes");
    expect(loc.bookmarks[1].primary).toBe("Repère : « RS-S2-Q1 »");
    expect(loc.bookmarks[1].secondary).toBe("Bloc : Astrob");
    expect(loc.primary).toBe("2 repères postés");
    expect(loc.secondary).toBeNull();
  });

  it("déduplique les repères identiques et ignore les entrées vides", () => {
    const loc = describeRushLiveLocation({
      milestones: MILESTONES,
      bookmarks: [
        { milestoneId: "ms-1", sequenceId: "seq-1" },
        { milestoneId: "ms-1", sequenceId: "seq-1" },
        { milestoneId: "", sequenceId: "" },
        { milestoneId: "ms-2", sequenceId: "seq-3" },
      ],
    });
    expect(loc.bookmarks).toHaveLength(2);
    expect(loc.primary).toBe("2 repères postés");
  });
});

describe("Rush Live — le repère exact circule dans la présence", () => {
  it("le hook client transporte les deux champs de repère au join et au heartbeat", () => {
    const hook = codeOf("src/hooks/use-guide-presence.ts");
    expect(hook).toContain("bookmarkMilestoneId?: string | null");
    expect(hook).toContain("bookmarkSequenceId?: string | null");
    // Le join et le heartbeat envoient les champs.
    expect(hook.match(/bookmarkMilestoneId/g)?.length).toBeGreaterThanOrEqual(3);
    expect(hook.match(/bookmarkSequenceId/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("le hook et le serveur transportent aussi la LISTE complète des repères", () => {
    const hook = codeOf("src/hooks/use-guide-presence.ts");
    expect(hook).toContain("bookmarks?:");
    expect(hook).toContain("bookmarksRef");
    expect(hook.match(/bookmarks:/g)?.length).toBeGreaterThanOrEqual(2);

    const server = codeOf("src/server/websocket/guide-presence.ts");
    expect(server).toContain("normalizePresenceBookmarks");
    expect(server).toContain("bookmarks?:");
    const start = server.indexOf("function publicPresenceMember");
    const block = server.slice(start, start + 1200);
    expect(block).toContain("bookmarks");
    expect(block).not.toContain("lastSeen");
  });

  it("le serveur WebSocket conserve et projette le repère sans fuiter lastSeen", () => {
    const server = codeOf("src/server/websocket/guide-presence.ts");
    expect(server).toContain("bookmarkMilestoneId?: string | null");
    expect(server).toContain("bookmarkSequenceId?: string | null");
    const start = server.indexOf("function publicPresenceMember");
    const block = server.slice(start, start + 1200);
    expect(block).toContain("bookmarkMilestoneId");
    expect(block).toContain("bookmarkSequenceId");
    expect(block).not.toContain("lastSeen");
  });
});

describe("Rush Live — dashboard : modale élargie, position exacte, overlay listé", () => {
  const dashboard = codeOf(
    "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx"
  );

  it("le dashboard envoie le repère exact (bloc + séquence) et lit la règle partagée", () => {
    expect(dashboard).toContain("bookmarkMilestoneId: bookmarkedMsId");
    expect(dashboard).toContain("bookmarkSequenceId: effectiveBookmarkSeqId");
    expect(dashboard).toContain("describeRushLiveLocation");
  });

  it("le dashboard envoie TOUS les repères posés (plusieurs blocs) et les affiche", () => {
    expect(dashboard).toContain("bookmarks: allBookmarks");
    expect(dashboard).toMatch(/Array\.from\(bookmarksByMs/);
    expect(dashboard).toContain("location.bookmarks.slice(0, 4)");
    expect(dashboard).toContain("autres repères");
  });

  it("chaque repère porte l'icône de quête et le Dofus du bloc", () => {
    expect(dashboard).toContain("resolveRushSeqIcon(bookmark.sequenceIcon)");
    expect(dashboard).toContain("/assets/icons/icone-quete.png");
    expect(dashboard).toContain("getDofusMeta(bookmark.dofusId)");
  });

  it("chaque repère est cliquable et emmène vers la quête / le bloc dans le guide", () => {
    expect(dashboard).toContain("onGoToSequence");
    expect(dashboard).toContain("Aller à cette quête dans le guide");
    expect(dashboard).toMatch(/setRushLiveModalOpen\(false\);\s*scrollToSequence\(sequenceId\)/);
    expect(dashboard).toMatch(/<RushLiveMemberRow[\s\S]{0,220}onGoToSequence=\{handleLiveGoToSequence\}/);
  });

  it("la modale Rush Live est plus grande et défile à l'intérieur", () => {
    expect(dashboard).toContain("sm:w-[min(760px,calc(100vw-2rem))]");
    expect(dashboard).toContain("sm:max-h-[min(88svh,calc(100dvh-2rem))]");
    expect(dashboard).toContain("min-h-0 flex-1 overflow-y-auto");
  });

  it("la modale affiche la position exacte et le repli sans repère", () => {
    expect(dashboard).toContain("location.primary");
    expect(dashboard).toContain("location.secondary");
  });

  it("elle annonce combien de personnes ont l'overlay ouvert", () => {
    expect(dashboard).toContain("sur l'overlay");
    expect(dashboard).toMatch(/surfaces\?\.includes\("overlay"\)/);
  });
});

describe("Rush Live — overlay : transmet le repère et montre qui l'a ouvert", () => {
  const overlay = codeOf("src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx");

  it("l'overlay transmet son repère et utilise la même règle de position", () => {
    expect(overlay).toContain("bookmarkMilestoneId:");
    expect(overlay).toContain("bookmarkSequenceId:");
    expect(overlay).toContain("describeRushLiveLocation");
    expect(overlay).toMatch(/Array\.from\(bookmarksByMs/);
    expect(overlay).toMatch(/bookmarks:\s*overlayBookmarks/);
  });

  it("la liste live de l'overlay n'affiche que les surfaces overlay et le dit", () => {
    expect(overlay).toContain("surfaces?.includes(\"overlay\")");
    expect(overlay).toContain("sur l'overlay");
  });

  it("l'overlay rend aussi les repères cliquables vers la quête", () => {
    expect(overlay).toContain("bookmarks: location.bookmarks");
    expect(overlay).toMatch(/onGoToSequence=\{\(sequenceId\) => \{[\s\S]{0,160}handleGoToDungeonStep\(sequenceId\)/);
    const modal = codeOf("src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayMembersModal.tsx");
    expect(modal).toContain("onGoToSequence");
    expect(modal).toContain("Aller à cette quête dans le guide");
  });
});
