/**
 * Chronologie d'affichage des Dofus du Rush Sylvestre (22/12/2026).
 *
 * Source unique de l'ordre « niveau Dofus » du bandeau : quatre moments du rush,
 * inspirés des paliers de niveau de Ganymède, sans graphe. Chaque carte reste
 * cliquable ; les Dofus traversés (couverture partielle) sont **optionnels**
 * dans la frise mais gardent leur place chronologique.
 */

export type RushDofusChronologyBand = {
  id: string;
  levelLabel: string;
  title: string;
  order: number;
};

export const RUSH_DOFUS_CHRONOLOGY_BANDS: readonly RushDofusChronologyBand[] = [
  { id: "1-40", levelLabel: "1–40", title: "Bases", order: 0 },
  { id: "40-100", levelLabel: "40–100", title: "Premiers Dofus", order: 1 },
  { id: "100-150", levelLabel: "100–150", title: "Cœur du rush", order: 2 },
  { id: "150-200", levelLabel: "150–200", title: "Fin de rush", order: 3 },
];

const OTHER_BAND: RushDofusChronologyBand = {
  id: "autres",
  levelLabel: "—",
  title: "Autres",
  order: 99,
};

type ChronologyEntry = { bandId: string; order: number };

const DOFUS_CHRONOLOGY: Readonly<Record<string, ChronologyEntry>> = {
  argente: { bandId: "1-40", order: 1 },
  emeraude: { bandId: "40-100", order: 1 },
  domakuro: { bandId: "40-100", order: 2 },
  ocre: { bandId: "40-100", order: 3 },
  pourpre: { bandId: "100-150", order: 1 },
  turquoise: { bandId: "100-150", order: 2 },
  ebene: { bandId: "100-150", order: 3 },
  dorigami: { bandId: "100-150", order: 4 },
  des_veilleurs: { bandId: "100-150", order: 5 },
  des_glaces: { bandId: "150-200", order: 1 },
  nebuleux: { bandId: "150-200", order: 2 },
  tachete: { bandId: "150-200", order: 3 },
  abyssal: { bandId: "150-200", order: 4 },
  forgelave: { bandId: "150-200", order: 5 },
  ivoire: { bandId: "150-200", order: 6 },
  du_cauchemar: { bandId: "150-200", order: 7 },
  dom_de_pin: { bandId: "150-200", order: 8 },
  sylvestre: { bandId: "150-200", order: 9 },
};

const DOFUS_ALIASES: Readonly<Record<string, string>> = {
  cauchemar: "du_cauchemar",
};

export type RushDofusChronologyPosition = {
  band: RushDofusChronologyBand;
  order: number;
};

/** Position chronologique d'un Dofus (bande + ordre dans la bande). */
export function dofusChronologyPosition(id: string): RushDofusChronologyPosition {
  const canonical = DOFUS_ALIASES[id] ?? id;
  const entry = DOFUS_CHRONOLOGY[canonical];
  if (!entry) return { band: OTHER_BAND, order: 999 };
  const band =
    RUSH_DOFUS_CHRONOLOGY_BANDS.find((candidate) => candidate.id === entry.bandId) ??
    OTHER_BAND;
  return { band, order: entry.order };
}

/** Trie des éléments porteurs d'un `id` de Dofus selon la frise chronologique. */
export function sortByDofusChronology<T extends { id: string; optional?: boolean }>(
  items: readonly T[]
): T[] {
  return [...items].sort((a, b) => {
    const pa = dofusChronologyPosition(a.id);
    const pb = dofusChronologyPosition(b.id);
    if (pa.band.order !== pb.band.order) return pa.band.order - pb.band.order;
    if (pa.order !== pb.order) return pa.order - pb.order;
    return a.id.localeCompare(b.id);
  });
}
