/**
 * Lot C (retours bêta 27/12) — simulateur tactique V2 (dashboard + overlay via SpellRangeGrid).
 *  · peinture obstacle/trou : la case peinte bloque la portée, y compris sur grille libre ;
 *  · grille libre : obstacles en relief + trous creusés réellement rendus ;
 *  · carte réelle : tranche de dalle isométrique, puits de trou, curseur peinture ;
 *  · plein écran : plus de bouton « Réduire » dupliqué, rail résumé utile à la place du vide.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("Simulateur tactique V2 — peinture et rendu", () => {
  const GRID = read("src/components/succes/SpellRangeGrid.tsx");
  const LEGEND = read("src/components/succes/SimulationTacticalLegend.tsx");

  it("une case peinte (obstacle OU trou) ne peut jamais être ciblée", () => {
    const fnStart = GRID.indexOf("const isCellInRange = (x: number, y: number): boolean => {");
    const fnEnd = GRID.indexOf("// Nombre de cases couvertes", fnStart);
    const body = GRID.slice(fnStart, fnEnd);
    expect(body).toContain("const targetState = cellState(x, y);");
    expect(body).toContain("targetState === CellState.OBSTACLE || targetState === CellState.HOLE");
  });

  it("la grille libre rend les obstacles peints en prismes et les trous en puits", () => {
    const freeStart = GRID.indexOf("GRILLE LIBRE : damier isométrique");
    const freeEnd = GRID.indexOf("PREVIEW D'EFFETS", freeStart);
    const free = GRID.slice(freeStart, freeEnd);
    expect(free).toContain("const paintedMode = paintedCells[`${x},${y}`];");
    expect(free).toContain("const freeState = cellState(x, y);");
    expect(free).toContain("const isHole = freeState === CellState.HOLE;");
    expect(free).toContain("const obs = freeState === CellState.OBSTACLE;");
    expect(free).toContain("if (obs) {");
    expect(free).toContain("if (isHole) {");
    expect(free).toContain('paintedMode === "obstacle"');
    expect(free).toContain('paintedMode === "hole"');
    // La peinture bloque aussi la portée affichée.
    expect(free).toContain("const inRange = !obs && !isHole && isCellInRange(x, y);");
  });

  it("la carte réelle a du relief (tranche de dalle, puits, contraste) et un curseur peinture", () => {
    expect(GRID).toContain("C.slabLeft");
    expect(GRID).toContain("C.slabRight");
    expect(GRID).toContain("const SLAB_H = 5;");
    expect(GRID).toContain("Tranche de dalle");
    expect(GRID).toContain("Trou V2");
    expect(GRID).toContain('paintMode && "cursor-crosshair"');
    expect(GRID).toContain("data-paint-mode={paintMode ?? undefined}");
    // Contrats existants préservés (verrou peinture + zone AoE).
    expect(GRID).toContain("fillColor = isTokenCell ? \"#f2b53a\" : \"#e0a320\";");
    expect(GRID).toContain('stroke={hole ? "#ffffff" : "#ffcf5e"}');
    expect(GRID).toContain('key={`paint-${key}`}');
  });

  it("la légende reste alignée sur la nouvelle palette du plateau", () => {
    expect(LEGEND).toContain('background="#B8AF87"');
    expect(LEGEND).toContain('background="#6F6B57"');
    expect(LEGEND).toContain('background="#0b0b0f"');
  });
});

describe("Simulateur tactique V2 — plein écran et rail", () => {
  const GRID = read("src/components/succes/SpellRangeGrid.tsx");

  it("le bouton « Réduire » n'est plus dupliqué dans la barre du plateau en plein écran", () => {
    expect(GRID).toContain('<span className={fullscreen ? "hidden" : undefined}>{fullscreenToggle()}</span>');
    // Le compteur historique reste à 2 appels (barre + en-tête de modale).
    expect((GRID.match(/\{fullscreenToggle\(\)\}/g) || []).length).toBe(2);
  });

  it("le rail plein écran porte un résumé de plateau (plus de grand vide)", () => {
    const asideStart = GRID.indexOf("<aside");
    const aside = GRID.slice(asideStart);
    expect(aside).toContain("Résumé du plateau");
    expect(aside).toContain("{simT.simulatedSpell}");
    expect(aside).toContain("{simT.entity}");
    expect(aside).toContain("{simT.map}");
    expect(aside).toContain("{damagePanel(true)}");
    expect(aside).toContain("{legendPanel(true)}");
  });
});
