/**
 * Gardes — retours user sur l'overlay du guide Rush :
 *
 *  1. « ok mais pour le chapitre faut pouvoir changer quand on veut quand même » :
 *     `goToNextMs` **saute** les chapitres déjà validés (`nextBlockIndex`) ⇒ aucun
 *     moyen de rejoindre un chapitre d'où on vient. La barre **partagée**
 *     (`RushOverlayChapterBar`) est montée dans l'overlay.
 *     (Le 07/10/2026, la vue de jeu compacte qui le doublait en version « inline »
 *     a été supprimée avec tout le mode compact : un seul sélecteur.)
 *  2. « ca serait bien d'avoir les bulles profil avec mini modale scrollable aussi sur
 *     l'overlay dans chaque quête » : les bulles ne se calculaient que pour le chapitre
 *     COURANT (`row.milestoneId !== currentMs.id` filtré) et les résultats de recherche
 *     passaient `bookmarkers={[]}` ⇒ aucune bulle hors du chapitre courant ; et la liste de
 *     la mini-modale n'avait pas `min-h-0` ⇒ elle **débordait au lieu de défiler** dans une
 *     fenêtre PiP réduite.
 *
 * 🛡️ Lecture seule : on verrouille le **câblage des sources** (commentaires retirés) plus un
 * **rendu réel** du chip de bulles. Aucune base, aucun rendu de page.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RushOverlayMemberBubbles } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayMemberBubbles";
import { buildRushOverlayCommunity } from "@/lib/guide-progress-helpers";

/** Retire les commentaires : on verrouille le code, pas la prose. */
const codeOf = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const BASE = "src/app/overlay/guide/[guildId]/[slug]";
const OVERLAY = `${BASE}/GuideOverlayClient.tsx`;
const TREE = `${BASE}/components/RushOverlayChapterBar.tsx`;
const LIST_ITEM = `${BASE}/components/RushOverlayQuestListItem.tsx`;
const BUBBLES = `${BASE}/components/RushOverlayMemberBubbles.tsx`;
const MEMBERS_MODAL = `${BASE}/components/RushOverlayMembersModal.tsx`;

describe("overlay — changer de chapitre à tout moment (sélecteur partagé unique)", () => {
  it("le sélecteur partagé est la barre de navigation (aucune variante dupliquée)", () => {
    const tree = codeOf(TREE);
    expect(tree).not.toMatch(/variant/);
    expect(tree).not.toMatch(/isInline/);
    // Une seule barre : c'est le seul rendu (chrome + liste déroulante + jauge fusionnés).
    // Depuis la DA « Gouache Wakfu », elle porte la classe du dock de la maquette.
    expect(tree).toMatch(/className=\{cn\("da-dock", className\)\}/);
    expect(tree).toMatch(/const showProgress = !!activeMs && total > 0;/);
  });

  it("l'overlay câble la navigation chapitres sur ce sélecteur", () => {
    const overlay = codeOf(OVERLAY);
    expect(overlay).toMatch(/chapters=\{milestones\}/);
    expect(overlay).toMatch(/onSelectChapter=\{selectChapter\}/);
    expect(overlay).toMatch(/doneByMs=\{completedStepsByMs\}/);
  });

  it("le mode compact n'existe plus (aucun code mort)", () => {
    expect(existsSync("src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayCompact.tsx")).toBe(false);
  });

  it("le médaillon porte le Dofus du bloc, avec le picto de quête en repli", () => {
    const tree = codeOf(TREE);
    // Parité dashboard / guide public : l'ancre du bloc est l'ASSET du Dofus,
    // jamais un glyphe générique — et un bloc sans Dofus garde le picto de quête.
    expect(tree).toContain('import { getDofusMeta } from "@/lib/rush-dofus-meta"');
    expect(tree).toMatch(
      /getDofusMeta\(activeMs\?\.dofusId\)\?\.imageUrl \?\? "\/assets\/dofus-ui\/pictos\/etape\.png"/
    );
    // La liste déroulante nomme aussi le Dofus de chaque chapitre.
    expect(tree).toMatch(/getDofusMeta\(ms\.dofusId\)/);
  });
});

describe("overlay — bulles profil sur CHAQUE quête (pas seulement le chapitre courant)", () => {
  it("les repères de guilde sont indexés pour tous les chapitres", () => {
    const overlay = codeOf(OVERLAY);
    // Le bloc « qui est ici, PAR QUÊTE » (ids de séquence valides + index par séquence)
    // ne doit plus dépendre du chapitre courant. La présence « sur ce chapitre »
    // (`chapterMembers`) garde, elle, son filtre par chapitre : ce n'est pas la même question.
    const start = overlay.indexOf("const validSeqIds = useMemo");
    const end = overlay.indexOf("const openSeqMembers");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = overlay.slice(start, end);
    expect(block).not.toMatch(/currentMs/);
    expect(block).toMatch(/for \(const ms of milestones\) for \(const s of ms\.sequences\) ids\.add\(s\.id\);/);
  });

  it("les résultats de recherche ne perdent plus leurs bulles", () => {
    const overlay = codeOf(OVERLAY);
    expect(overlay).not.toMatch(/bookmarkers=\{\[\]\}/);
    // Deux listes : les résultats de recherche ET le chapitre courant.
    expect(overlay.match(/bookmarkers=\{bookmarkersBySeq\.get\(seq\.id\) \|\| \[\]\}/g)?.length).toBe(2);
    expect(overlay.match(/onOpenBookmarkers=\{\(\) => openSeqMembers\(seq\)\}/g)?.length).toBe(2);
  });

  it("un membre présent deux fois (principal + mule) ne produit qu'UNE bulle", () => {
    const overlay = codeOf(OVERLAY);
    // La projection compacte (serveur) déduplique par membre et par séquence.
    expect(overlay).toContain("buildRushOverlayCommunity");
    expect(overlay).toMatch(/overlayCommunity\.bookmarkersBySeq/);
    const community = buildRushOverlayCommunity([
      {
        profileId: "p1",
        milestoneId: "m1",
        characterSlot: "PRINCIPAL",
        isCompleted: false,
        completedSteps: [],
        currentStep: "seq:s1",
        userName: "Arakne",
        profileSlug: "Arakne",
        alignment: "bontarien",
        alignmentOrder: null,
        alignmentLevel: 0,
      },
      {
        profileId: "p1",
        milestoneId: "m1",
        characterSlot: "Mule",
        isCompleted: false,
        completedSteps: [],
        currentStep: "s1",
        userName: "Arakne",
        profileSlug: "Arakne",
        alignment: "bontarien",
        alignmentOrder: null,
        alignmentLevel: 0,
      },
    ] as any);
    expect(community.members).toHaveLength(1);
    expect(community.bookmarkersBySeq.s1).toHaveLength(1);
    expect(community.membersByMilestone.m1).toHaveLength(1);
  });

  it("les bulles viennent d'une brique unique, partagée par la ligne de quête", () => {
    expect(codeOf(LIST_ITEM)).toMatch(
      /import \{ RushOverlayMemberBubbles, type OverlayBubbleMember \} from "\.\/RushOverlayMemberBubbles";/
    );
    // Plus aucune pile d'avatars recopiée dans la ligne de quête.
    expect(codeOf(LIST_ITEM)).not.toMatch(/bookmarkers\.slice\(0, 3\)/);
    expect(codeOf(BUBBLES)).toMatch(/export function RushOverlayMemberBubbles\(/);
  });
});

describe("overlay — la mini-modale des membres défile vraiment", () => {
  it("la liste est bornée ET défilante (min-h-0 dans un flex en hauteur bornée)", () => {
    const modal = codeOf(MEMBERS_MODAL);
    expect(modal).toMatch(/max-h-\[min\(70vh,22rem\)\]/);
    expect(modal).toMatch(/min-h-0 flex-1 space-y-1 overflow-y-auto/);
  });

  it("elle reste fermable (Échap + bouton) et annonce le compte", () => {
    const modal = codeOf(MEMBERS_MODAL);
    expect(modal).toMatch(/if \(e\.key === "Escape"\) onClose\(\);/);
    expect(modal).toMatch(/aria-label="Fermer"/);
    expect(modal).toMatch(/\{members\.length\}/);
  });
});

describe("overlay — enchaîner un chapitre et fermer la modale depuis la PiP", () => {
  const MODAL = `${BASE}/components/RushOverlayQuestDetailModal.tsx`;

  it("cocher la DERNIÈRE quête d'un chapitre ouvre le chapitre suivant (avec le toast de bloc)", () => {
    const overlay = codeOf(OVERLAY);
    // La bascule existait pour la case « tout le chapitre » (chemin invité + chemin
    // connecté) : elle doit désormais exister aussi pour la dernière quête cochée à la main,
    // sans quoi l'utilisateur restait sur un chapitre vide à 100 % (retour user 08/10/2026).
    // Depuis le 10/11, chaque bascule porte aussi le toast « Bloc validé / Dofus obtenu ».
    expect(
      overlay.match(/if \(!was\) \{\s*notifyBlockDone\(ms\);\s*goToNextMs\(\);/g)?.length
    ).toBe(2);
    expect(
      overlay.match(/if \(!was && allChecked\) \{\s*notifyBlockDone\(ms\);\s*goToNextMs\(\);/g)
        ?.length
    ).toBe(2);
  });

  it("Échap écoute la fenêtre du document qui PORTE la modale (PiP)", () => {
    const modal = codeOf(MODAL);
    // Dans une fenêtre Document Picture-in-Picture, le `window` global du module ne reçoit
    // aucun événement : c'est la fenêtre du document propriétaire du dialogue qu'il faut écouter.
    expect(modal).toMatch(/ownerDocument\.defaultView/);
    expect(modal).toMatch(/ref=\{dialogRef\}/);
    expect(modal).not.toMatch(/window\.addEventListener\("keydown", onKey\)/);
  });
});

describe("rendu réel du chip de bulles", () => {
  it("affiche la pile d'avatars, l'initiale de repli, le compte et la liste des pseudos", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushOverlayMemberBubbles, {
        members: [
          { name: "Arakne", avatar: "/a.png" },
          { name: "Bworker" },
          { name: "cipatte", avatar: "/c.png" },
          { name: "Dofus" },
        ],
        onOpen: () => {},
      })
    );

    // 2 avatars (Arakne, cipatte) + l'initiale du pseudo sans avatar (Bworker).
    expect(html.match(/<img/g)?.length).toBe(2);
    expect(html).toContain(">B<");
    expect(html).toContain(">4<");
    // Les pseudos des membres NON dessinés restent lisibles (survol + lecteur d'écran).
    expect(html).toContain("aria-label=\"Voir les membres ici (4) : Arakne, Bworker, cipatte, Dofus\"");
  });

  it("ne dessine jamais une bulle vide", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushOverlayMemberBubbles, { members: [], onOpen: () => {} })
    );
    expect(html).toBe("");
  });
});
