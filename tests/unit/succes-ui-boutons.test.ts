/**
 * Deslop « trop de boutons » de l'écran Succès & Avis (retour user 27/12/2026).
 *  · plus de tuile compteur redondante dans la barre de progression (le compteur est dans les onglets/listes) ;
 *  · « Valider la tranche » n'apparaît que lorsqu'une tranche de niveau précise est choisie ;
 *  · les compteurs guilde et l'ouverture du tiroir membres ne font plus qu'un seul contrôle par succès.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CLIENT = readFileSync("src/components/succes/SuccesAvisClient.tsx", "utf8");

describe("Succès & Avis — moins de boutons, mêmes actions", () => {
  it("la tuile compteur redondante (Donjons/Anomalies/Raids) a quitté la barre de progression", () => {
    expect(CLIENT).not.toContain('{tab === "raids" ? "Raids" : anomalyOnly ? "Anomalies" : "Donjons"}');
    expect(CLIENT).not.toMatch(/rounded-lg border border-border bg-background\/60 px-3 py-1\.5 text-center/);
  });

  it("« Valider la tranche » n'est rendu que pour une tranche de niveau précise", () => {
    expect(CLIENT).toContain("canEditOwnSucces && levelBracketId !== ALL_SUCCES_LEVELS_ID");
    expect(CLIENT).toContain("ALL_SUCCES_LEVELS_ID");
  });

  it("un seul contrôle par succès combine compteurs guilde et ouverture du tiroir membres", () => {
    expect(CLIENT).toContain("setDrawerAchievement(achievement)");
    expect(CLIENT).toContain("{guildStats.completedCount}");
    expect(CLIENT).toContain("{guildStats.activeSeekerCount}");
    expect(CLIENT).not.toContain('"Voir les membres"');
  });
});
