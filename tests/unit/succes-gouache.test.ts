/**
 * Verrou DA « Gouache Wakfu » des 3 modules de la refonte Succès :
 * · portée `DA_DASHBOARD_SCOPE` + `da-portal` + en-tête `gouache` ;
 * · CSS dédié en tokens `--da-*` uniquement, sans filtre ni flou ;
 * · contrôles tactiles ≥ 44 px et largeurs fluides `min(..., 100vw - 2rem)`.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("DA Gouache — pages Succès / Encyclopédie / Défis", () => {
  const PAGES = [
    ["src/app/dashboard/[guildId]/succes/page.tsx", "da-succes-page", "da-succes-header"],
    ["src/app/dashboard/[guildId]/encyclopedie/page.tsx", "da-encyclo-page", "da-encyclo-header"],
    ["src/app/dashboard/[guildId]/defis/page.tsx", "da-defis-page", "da-defis-header"],
  ] as const;

  for (const [path, pageClass, headerClass] of PAGES) {
    it(`${path} : portée DA, da-portal, scène et classes dédiées`, () => {
      const src = read(path);
      expect(src).toContain("DA_DASHBOARD_SCOPE");
      expect(src).toContain("da-portal");
      expect(src).toContain(pageClass);
      expect(src).toContain(headerClass);
      expect(src).toContain("gouache");
      expect(src).toContain("sceneSrc=");
      expect(src).toContain("UnifiedModuleHeader");
    });
  }

  it("le CSS dédié n'utilise que des tokens --da-*, sans couleur en dur ni filtre", () => {
    const css = read("src/app/da-wakfu.css");
    const start = css.indexOf("Refonte Succès & Avis");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start);
    expect(block).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(block).not.toMatch(/\b(?:rgb|rgba|hsl)\(/i);
    expect(block).not.toContain("backdrop-filter");
    expect(block).not.toMatch(/filter\s*:/);
    // Rayons de la refonte : jamais au-delà de 12 px.
    for (const match of block.matchAll(/border-radius\s*:\s*([^;]+);/g)) {
      expect(match[1], match[0]).not.toMatch(/\b(?:1[3-9]|[2-9]\d)px\b/);
    }
  });

  it("les contrôles critiques ont une cible tactile ≥ 44 px", () => {
    for (const file of [
      "src/components/succes/SuccesAvisClient.tsx",
      "src/components/succes/SuccesAvisTracker.tsx",
      "src/components/succes/SuccesMemberDrawer.tsx",
      "src/components/succes/CompareGroupModal.tsx",
      "src/components/succes/SuccesDefiTab.tsx",
    ]) {
      const src = read(file);
      expect(src, `${file} min-h-11`).toContain("min-h-11");
    }
  });

  it("les modales/tiroirs utilisent des largeurs fluides (jamais de px fixe qui déborde)", () => {
    for (const file of [
      "src/components/succes/SuccesMemberDrawer.tsx",
      "src/components/succes/CompareGroupModal.tsx",
    ]) {
      const src = read(file);
      expect(src).toContain("da-modal da-portal");
      expect(src).toContain("DA_DASHBOARD_SCOPE");
      expect(src).toContain("w-[min(");
      expect(src).toContain("100vw-2rem");
      expect(src).toMatch(/max-h-\[(?:85|90)dvh\]/);
    }
  });
});
