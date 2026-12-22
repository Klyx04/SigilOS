/**
 * Garde — le repère « Je suis ici » sert à VOIR les autres : les bulles de membres
 * s'affichent sur la QUÊTE où chacun a posé son repère, en interne comme dans l'overlay.
 *
 * 🎯 Défauts mesurés (user, 21/09/2026) :
 *   1. `setRushBookmark` stocke l'id de séquence BRUT (`"abc"`), mais la map du dashboard
 *      (`guildProgressBySeq`) ne gardait que les clés préfixées `seq:` ⇒ `seqMembers`
 *      toujours vide : **aucune bulle sous une quête**, alors que l'overlay — qui
 *      normalise les deux formes — les affichait bien ;
 *   2. l'affichage était en plus réservé à MON repère (`isThisBookmarked`) : le repère
 *      d'un coéquipier restait invisible ;
 *   3. le bouton « Ouvrir Overlay » vivait dans la barre du haut, loin du geste réel
 *      (« je regarde qui est là, puis j'ouvre l'overlay »).
 *
 * 🛡️ On verrouille le CÂBLAGE (lecture des sources, commentaires retirés) : la prose
 * ne doit pas faire passer le test. Lecture seule : aucun rendu, aucune base.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";

/** Retire les commentaires : on verrouille le code, pas la prose. */
function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const code = codeOnly(readFileSync(DASHBOARD, "utf8"));

/** Bloc source d'un `const` (de sa déclaration jusqu'à la fermeture de son `useMemo`). */
function blockOf(name: string): string {
  const start = code.indexOf(name);
  expect(start, `${name} introuvable`).toBeGreaterThan(-1);
  return code.slice(start, start + 2200);
}

const PROGRESS_LIB = "src/lib/rush-dofus-progress.ts";

describe("Dashboard Rush — repères de guilde visibles sur chaque quête", () => {
  it("normalise le préfixe `seq:` des repères guilde (sinon aucun repère réel n'est indexé)", () => {
    expect(code).toContain("buildRushQuestCharacters");
    expect(blockOf("const questCharacters=useMemo")).toMatch(/buildRushQuestCharacters\(/);
    const lib = codeOnly(readFileSync(PROGRESS_LIB, "utf8"));
    expect(lib).toMatch(/startsWith\("seq:"\)/);
    expect(lib).toMatch(/slice\(4\)/);
  });

  it("n'indexe que des ids de séquence qui EXISTENT dans le guide", () => {
    const lib = codeOnly(readFileSync(PROGRESS_LIB, "utf8"));
    // Les séquences du guide font foi : un step-key Ganymède legacy ne crée pas de bulle.
    expect(lib).toMatch(/const knownSeqIds = new Set<string>\(\)/);
    expect(lib).toMatch(/knownSeqIds\.has\(normalized\)/);
    // L'état de chaque personnage vient de sa progression (et de ses repères).
    expect(lib).toMatch(/raw\.isCompleted/);
    expect(lib).toMatch(/raw\.completedSteps/);
  });

  it("affiche les bulles dès qu'un membre a validé ou est sur la quête — y compris sur une carte bloquée", () => {
    expect(code).not.toMatch(/isThisBookmarked && !isSeqCompleted && seqMembers\.length > 0/);
    expect(code).toContain("questOwnerSummaries");
    expect(code).toMatch(/const membersButton =\s*questCharacters\.length > 0 \?/);
    // Une seule bulle par compte (`profileId`) : les mules restent dans le détail.
    expect(code).toMatch(/const memberStack = questMembers\.owners\.filter\(/);
    expect(code).toContain("profileId");
    // Une pastille dans la carte bloquée + une dans la carte normale.
    expect(code.split("{membersButton}").length - 1).toBeGreaterThanOrEqual(2);
  });

  it("les bulles restent cliquables : la rangée ouvre la liste des membres", () => {
    const idx = code.indexOf("const membersButton =");
    expect(idx).toBeGreaterThan(-1);
    // Le bouton des bulles ouvre la modale des membres.
    expect(code.slice(idx, idx + 700)).toMatch(/setMembersModalOpen\(true\)/);
    expect(code).toContain("<QuestMembersDialog");
    expect(code).toContain("Membres sur cette quête");
  });

  it("« Ouvrir Overlay » est rendu dans la carte Rush Live, plus dans la barre du haut", () => {
    const rushLive = code.indexOf("Rush Live");
    const openOverlay = code.indexOf("Ouvrir Overlay");
    const headerBar = code.indexOf("Pense-bête");
    expect(rushLive).toBeGreaterThan(-1);
    expect(headerBar).toBeGreaterThan(-1);
    // Il a quitté la barre du haut : là-bas il PRÉCÉDAIT le bouton « Pense-bête ».
    expect(openOverlay).toBeGreaterThan(headerBar);
    // …et il se lit après la carte « Rush Live » (même rangée).
    expect(openOverlay).toBeGreaterThan(rushLive);
  });
});
