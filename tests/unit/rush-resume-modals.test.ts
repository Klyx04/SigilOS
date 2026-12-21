import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RushResumeModal } from "@/components/dofus-quests/rush/RushResumeModal";
import type { RushResumeChoice } from "@/lib/rush-resume";

/**
 * Gardes — modale « Reprendre ? » agrandie et partagée (dashboard, public, overlay),
 * et détail par personnage dans « Progression Donjons ».
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const choice = (overrides: Partial<RushResumeChoice> = {}): RushResumeChoice => ({
  seqId: "s1",
  milestoneId: "m1",
  name: "La quête du Bouftou",
  blockTitle: "Le royaume d'Amakna",
  chapter: 2,
  chapterLabel: "Chapitre 2 — Amakna",
  blockNumber: 7,
  alignmentLabel: "Ali 12",
  doneSteps: 2,
  totalSteps: 5,
  ...overrides,
});

describe("RushResumeModal — contenu détaillé et accessibilité", () => {
  it("un seul repère : nom de quête, bloc, chapitre, badge Ali et progression", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushResumeModal, {
        choices: [choice()],
        onResume: () => {},
        onClose: () => {},
      })
    );
    expect(html).toContain("Reprendre ?");
    expect(html).toContain("La quête du Bouftou");
    expect(html).toContain("Bloc 7");
    expect(html).toContain("Le royaume d&#x27;Amakna");
    expect(html).toContain("Chapitre 2 — Amakna");
    expect(html).toContain("Ali 12");
    expect(html).toContain("Bloc : 2/5 étapes validées");
    expect(html).toContain('role="dialog"');
    expect(html).toContain("da-modal da-portal");
    expect(html).toContain("max-w-[min(560px,calc(100vw-1.5rem))]");
  });

  it("plusieurs repères : liste ordonnée « Reprendre où ? »", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushResumeModal, {
        choices: [
          choice(),
          choice({
            seqId: "s2",
            milestoneId: "m2",
            name: "Le repère du Craqueleur",
            blockTitle: "Frigost",
            chapter: 3,
            chapterLabel: null,
            blockNumber: 9,
            alignmentLabel: null,
            doneSteps: 0,
            totalSteps: 4,
          }),
        ],
        onResume: () => {},
        onClose: () => {},
      })
    );
    expect(html).toContain("Reprendre où ?");
    expect(html).toContain("2 repères");
    expect(html).toContain("Le repère du Craqueleur");
    expect(html).toContain("Chapitre 3");
    expect(html).toContain("Bloc 9");
    expect(html).toContain("Frigost");
    expect(html).toContain("Plus tard");
  });

  it("compact (PiP) : même contenu dans une largeur réduite", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushResumeModal, {
        choices: [choice()],
        onResume: () => {},
        onClose: () => {},
        compact: true,
      })
    );
    expect(html).toContain("max-w-[min(360px,calc(100vw-1.5rem))]");
    expect(html).toContain("La quête du Bouftou");
  });

  it("Échap ferme sur le document porteur (PiP), focus initial et fond cliquable", () => {
    const src = read("src/components/dofus-quests/rush/RushResumeModal.tsx");
    expect(src).toContain("dialogRef.current?.ownerDocument");
    expect(src).toContain("doc?.defaultView");
    expect(src).toContain('view.addEventListener("keydown", onKey)');
    expect(src).not.toContain('window.addEventListener("keydown", onKey)');
    expect(src).toContain('if (event.key === "Escape")');
    expect(src).toContain("primaryRef.current?.focus()");
    expect(src).toContain("onClick={onClose}");
    expect(src).toContain("event.stopPropagation()");
  });
});

describe("les trois surfaces utilisent la modale partagée", () => {
  it("dashboard, public : RushResumeModal avec scroll vers la quête", () => {
    const dash = read(
      "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx"
    );
    expect(dash).toContain("<RushResumeModal");
    expect(dash).toMatch(/scrollToSequence\(choice\.seqId\)/);
    const pub = read("src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx");
    expect(pub).toContain("<RushResumeModal");
    expect(pub).toMatch(/scrollToStep\(choice\.seqId\)/);
  });

  it("overlay : enveloppe PiP qui porte le composant partagé dans ownerDocument", () => {
    const wrapper = read(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayResumeModal.tsx"
    );
    const wrapperCode = wrapper
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
    expect(wrapper).toContain('import { RushResumeModal } from "@/components/dofus-quests/rush/RushResumeModal"');
    expect(wrapper).toContain("ownerDocument");
    expect(wrapper).toContain("compact");
    expect(wrapper).toContain("createPortal");
    expect(wrapperCode).not.toMatch(/Reprendre où \?/);
    expect(wrapperCode).not.toContain("da-modal da-portal");
  });
});

describe("Progression Donjons — détail par personnage au clic", () => {
  const MODAL = "src/components/dofus-quests/rush/RushDungeonsOverviewModal.tsx";

  it("la pile de membres ouvre le détail unifié compte → personnages (classe + état)", () => {
    const src = read(MODAL);
    expect(src).toContain("aria-expanded={open}");
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-label="Détail des personnages"');
    expect(src).toContain("const stateOfMember = (member: RushOverviewMember) =>");
    expect(src).toContain('done.has(member.key) ? "done" : flagged.has(member.key) ? "flag" : "todo"');
    expect(src).toContain("Comptes ({groups.length}) · personnages ({members.length})");
    expect(src).toContain("<RushAccountCharacters");
    expect(src).toContain("classe: member.classe ?? null");
    expect(src).toContain("defaultExpanded");
    expect(src).toContain("const stateLabel =");
    expect(src).toContain("Fermer le détail des personnages");
    // Un avatar de membre est toujours dans la pastille dimensionnée du composant partagé
    // (l'ancien panneau rendait un avatar Discord sans taille → image géante).
    expect(src).not.toMatch(/<MemberAvatar\s+src=\{member\.avatar\}/);
  });

  it("garde les comptes groupés (mules sous leur propriétaire) et les avatars", () => {
    const src = read(MODAL);
    expect(src).toContain("groupRushOverviewMembersByOwner(members)");
    expect(src).toContain("group.owner");
    expect(src).toContain("group.members.map");
  });

  it("le tutoriel de l'overlay mentionne le multi et l'alignement (plus l'ancienne entrée)", () => {
    const tuto = read(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayTutorialModal.tsx"
    );
    expect(tuto).not.toContain("Qui peut t’aider");
    expect(tuto.toLowerCase()).toContain("multi");
    expect(tuto.toLowerCase()).toContain("alignement");
  });
});
