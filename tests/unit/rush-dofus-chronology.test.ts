import { describe, expect, it } from "vitest";
import {
  RUSH_DOFUS_CHRONOLOGY_BANDS,
  dofusChronologyPosition,
  sortByDofusChronology,
} from "@/lib/rush-dofus-chronology";

describe("chronologie des Dofus du bandeau Rush", () => {
  it("classe les Dofus dans l'ordre des paliers et garde les traversés", () => {
    const sorted = sortByDofusChronology([
      { id: "sylvestre", optional: false },
      { id: "des_veilleurs", optional: true },
      { id: "argente", optional: true },
      { id: "emeraude", optional: false },
      { id: "ivoire", optional: false },
    ]);
    expect(sorted.map((item) => item.id)).toEqual([
      "argente",
      "emeraude",
      "des_veilleurs",
      "ivoire",
      "sylvestre",
    ]);
    expect(sorted.filter((item) => item.optional).map((item) => item.id)).toEqual([
      "argente",
      "des_veilleurs",
    ]);
  });

  it("place le Dofus du Cauchemar dans la même bande que la fin de rush", () => {
    expect(dofusChronologyPosition("du_cauchemar").band.id).toBe("150-200");
    expect(dofusChronologyPosition("cauchemar").band.id).toBe("150-200");
    expect(RUSH_DOFUS_CHRONOLOGY_BANDS.map((band) => band.levelLabel)).toEqual([
      "1–40",
      "40–100",
      "100–150",
      "150–200",
    ]);
  });

  it("range un Dofus inconnu dans la bande de repli sans le perdre", () => {
    const pos = dofusChronologyPosition("inconnu");
    expect(pos.band.id).toBe("autres");
    expect(pos.band.levelLabel).toBe("—");
  });
});
