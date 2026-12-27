/**
 * Écran Succès & Avis — charte anti-slop, vrais assets et DA Gouache.
 *
 * Demande user du 25/10/2026 : « supprime le placeholder icône IA à côté du texte dans
 * le bouton “Chercher un groupe” partout et mets un vrai asset » + « trop de boutons
 * sombres sur sombre ». Le CTA garde l'asset Dofus et un contraste lisible.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

function codeOnly(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

const CLIENT = codeOnly(readFileSync("src/components/succes/SuccesAvisClient.tsx", "utf8"));
const AVIS = codeOnly(readFileSync("src/components/succes/SuccesAvisTracker.tsx", "utf8"));
const RUSH = codeOnly(
  readFileSync("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx", "utf8")
);

describe("Bouton « Chercher un groupe »", () => {
  it("utilise l'asset Dofus dans les écrans Succès et Rush", () => {
    expect(CLIENT).toMatch(/GameIcon src="crossed-swords\.png"/);
    expect(RUSH).toMatch(/GameIcon src="crossed-swords\.png"/);
  });

  it("n'utilise plus d'icône générique dans ce bouton", () => {
    expect(CLIENT).not.toMatch(/<Swords[^>]*\/> Chercher un groupe/);
    expect(CLIENT).not.toMatch(/<Users[^>]*\/> Chercher un groupe/);
    expect(RUSH).not.toMatch(/<Users[^>]*\/>\s*\n\s*Chercher un groupe/);
  });
});

describe("Contraste des actions", () => {
  it("les CTA ne sont plus sombres sur sombre", () => {
    expect(CLIENT).toContain("border-border-strong bg-elevated");
  });

  it("plus de graisse ni de casse décoratives sur ces CTA", () => {
    expect(CLIENT).not.toMatch(/Chercher un groupe[\s\S]{0,200}uppercase/);
    expect(CLIENT).not.toMatch(/Tout cocher[\s\S]{0,200}font-black/);
    expect(CLIENT).not.toMatch(/Valider la tranche[\s\S]{0,200}font-black/);
  });
});

describe("DA Gouache — plus de palette zinc/ambre/émeraude en dur dans les composants", () => {
  for (const [name, source] of [
    ["Succès & Avis", CLIENT],
    ["Avis", AVIS],
    ["Encyclopédie", codeOnly(readFileSync("src/components/encyclopedie/EncyclopedieClient.tsx", "utf8"))],
  ] as const) {
    it(`${name} : tokens sémantiques uniquement`, () => {
      expect(source).not.toMatch(/\b(?:bg|text|border)-(?:zinc|slate|gray|emerald|amber|rose|indigo)-/);
    });
  }
});
