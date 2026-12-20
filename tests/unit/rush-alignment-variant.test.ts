import { describe, expect, it } from "vitest";
import {
  buildAlignmentSeries,
} from "@/lib/rush-alignment-series";
import {
  buildRushBranches,
  type RushBranchSequence,
} from "@/lib/rush-branches";
import {
  alignmentCountForCamp,
  findNextAlignmentCityQuest,
} from "@/lib/rush-guide-utils";
import {
  hasRushAlignmentVariantTag,
  RUSH_ALIGNMENT_VARIANT_TAG,
} from "@/lib/rush-alignment-variant";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";

/**
 * Garde - variantes d'alignement **hors serie de cite** (20/12/2026).
 *
 * Mesure DofusNoobs : `710 La destinee` (Bontarien), `711 La fatalite` (Brakmar) et
 * `1316 La rivalite` (Neutre) sont trois versions exclusives d'une meme quete selon
 * l'alignement, mais DPLN precise qu'elles n'ont « strictement rien a voir avec les
 * quetes d'alignement » : on peut continuer l'alignement 2 sans les faire.
 *
 * Elles portent donc `alignReq` pour le filtre de route MAIS un tag
 * `alignment_variant` qui les exclut de la numerotation Ali / du compteur de cite.
 */

const variantTag = { type: RUSH_ALIGNMENT_VARIANT_TAG };

const branchSeq = (
  id: string,
  overrides: Partial<RushBranchSequence> = {}
): RushBranchSequence => ({
  id,
  order: 0,
  subGuideName: id,
  alignReq: null,
  alignOrderCode: null,
  alignLevelReq: null,
  ...overrides,
});

const rushSeq = (id: string, overrides: Partial<RushSequence> = {}): RushSequence => ({
  id,
  subGuideRef: id,
  subGuideName: id,
  isOptional: false,
  order: 0,
  ...overrides,
});

const milestone = (id: string, order: number, sequences: RushSequence[]): RushMilestone => ({
  id,
  chapter: 1,
  chapterLabel: "Chapitre 1",
  title: id,
  isOptional: false,
  order,
  sequences,
});

describe("tag alignment_variant", () => {
  it("reconnait le tag sur activityTags", () => {
    expect(hasRushAlignmentVariantTag({ activityTags: [variantTag] })).toBe(true);
    expect(hasRushAlignmentVariantTag({ activityTags: [{ type: "pos_tags" }] })).toBe(false);
    expect(hasRushAlignmentVariantTag({})).toBe(false);
  });
});

describe("buildRushBranches exclut les variantes d'alignement de la serie de cite", () => {
  it("La destinee / La fatalite ne decalent pas les rangs Ali 1 et Ali 2", () => {
    const sequences = [
      // Bloc 1 : Ali 1 + variante d'alignement (comme dans Dofus des Veilleurs)
      branchSeq("ali1-bonta", { blockOrder: 1, order: 0, alignReq: "bontarien", subGuideName: "Entraînement avec Tarche" }),
      branchSeq("ali1-brak", { blockOrder: 1, order: 1, alignReq: "brakmarien", subGuideName: "Cliquetis fou" }),
      branchSeq("variante-bonta", {
        blockOrder: 1,
        order: 2,
        alignReq: "bontarien",
        subGuideName: "La destinée",
        activityTags: [variantTag],
      }),
      branchSeq("variante-brak", {
        blockOrder: 1,
        order: 3,
        alignReq: "brakmarien",
        subGuideName: "La fatalité",
        activityTags: [variantTag],
      }),
      branchSeq("variante-neutre", {
        blockOrder: 1,
        order: 4,
        alignReq: "neutre",
        subGuideName: "La rivalité",
        activityTags: [variantTag],
      }),
      // Bloc 2 : la vraie serie de cite
      branchSeq("ali2-bonta", { blockOrder: 2, order: 0, alignReq: "bontarien", subGuideName: "La serveuse Dame Cloude" }),
      branchSeq("ali2-brak", { blockOrder: 2, order: 1, alignReq: "brakmarien", subGuideName: "Le professionnel" }),
    ];

    const view = buildRushBranches(sequences);

    expect(view.pairs).toHaveLength(2);
    expect(view.pairs[0]).toMatchObject({
      position: 1,
      bontarien: { id: "ali1-bonta" },
      brakmarien: { id: "ali1-brak" },
    });
    expect(view.pairs[1]).toMatchObject({
      position: 2,
      bontarien: { id: "ali2-bonta" },
      brakmarien: { id: "ali2-brak" },
    });
    expect(view.camps[0].present).toBe(2);
    expect(view.camps[1].present).toBe(2);
    expect(view.orphans).toEqual([]);
  });

  it("les cibles 100 / 102 restent pleines malgre des variantes en plus", () => {
    const series: RushBranchSequence[] = [];
    for (let i = 0; i < 100; i += 1) {
      series.push(branchSeq(`b-${i + 1}`, { blockOrder: 2, order: i, alignReq: "bontarien" }));
    }
    for (let i = 0; i < 102; i += 1) {
      series.push(branchSeq(`k-${i + 1}`, { blockOrder: 2, order: i, alignReq: "brakmarien" }));
    }
    series.push(
      branchSeq("la-destinee", { blockOrder: 1, order: 10, alignReq: "bontarien", activityTags: [variantTag] }),
      branchSeq("la-fatalite", { blockOrder: 1, order: 11, alignReq: "brakmarien", activityTags: [variantTag] })
    );

    const view = buildRushBranches(series);

    expect(view.camps[0]).toMatchObject({ present: 100, missing: 0 });
    expect(view.camps[1]).toMatchObject({ present: 102, missing: 0 });
    expect(view.complete).toBe(true);
    expect(view.pairs[0].bontarien?.id).toBe("b-1");
    expect(view.pairs[0].brakmarien?.id).toBe("k-1");
  });
});

describe("buildAlignmentSeries ne numerote jamais une variante d'alignement", () => {
  it("Ali 1 = Tarche, Ali 2 = la vraie quete de cite, aucune pastille pour La destinee", () => {
    const guide = [
      milestone("veilleurs", 4, [
        rushSeq("tarche", { order: 0, alignReq: "bontarien", subGuideName: "Entraînement avec Tarche" }),
        rushSeq("cliquetis", { order: 1, alignReq: "brakmarien", subGuideName: "Cliquetis fou" }),
        rushSeq("destinee", {
          order: 2,
          alignReq: "bontarien",
          subGuideName: "La destinée",
          activityTags: [variantTag],
        }),
        rushSeq("fatalite", {
          order: 3,
          alignReq: "brakmarien",
          subGuideName: "La fatalité",
          activityTags: [variantTag],
        }),
      ]),
      milestone("alignement-1", 5, [
        rushSeq("cite2-bonta", { order: 0, alignReq: "bontarien", subGuideName: "La serveuse Dame Cloude" }),
        rushSeq("cite2-brak", { order: 1, alignReq: "brakmarien", subGuideName: "Le professionnel" }),
      ]),
    ];

    const series = buildAlignmentSeries(guide);

    expect(series.get("tarche")).toMatchObject({ label: "Ali 1" });
    expect(series.get("cliquetis")).toMatchObject({ label: "Ali 1" });
    expect(series.get("cite2-bonta")).toMatchObject({ label: "Ali 2" });
    expect(series.get("cite2-brak")).toMatchObject({ label: "Ali 2" });
    expect(series.get("destinee")).toBeUndefined();
    expect(series.get("fatalite")).toBeUndefined();
  });
});

describe("compteur et prochaine quete de cite ignorent les variantes d'alignement", () => {
  it("alignmentCountForCamp ne compte pas La destinee validee", () => {
    const guide = [
      milestone("m", 1, [
        rushSeq("cite1", { order: 0, alignReq: "bontarien", alignOrderCode: null }),
        rushSeq("destinee", {
          order: 1,
          alignReq: "bontarien",
          activityTags: [variantTag],
        }),
      ]),
    ];

    expect(alignmentCountForCamp(guide, new Set(["cite1"]), "bontarien")).toBe(1);
    expect(alignmentCountForCamp(guide, new Set(["cite1", "destinee"]), "bontarien")).toBe(1);
  });

  it("findNextAlignmentCityQuest ne propose jamais La destinee", () => {
    const guide = [
      milestone("m", 1, [
        rushSeq("cite1", { order: 0, alignReq: "bontarien", subGuideName: "Entraînement avec Tarche" }),
        rushSeq("destinee", {
          order: 1,
          alignReq: "bontarien",
          subGuideName: "La destinée",
          activityTags: [variantTag],
        }),
        rushSeq("cite2", { order: 2, alignReq: "bontarien", subGuideName: "La serveuse Dame Cloude" }),
      ]),
    ];

    const next = findNextAlignmentCityQuest(guide[0].sequences[0], guide, new Set(["cite1"]));
    expect(next?.seqId).toBe("cite2");
  });
});
