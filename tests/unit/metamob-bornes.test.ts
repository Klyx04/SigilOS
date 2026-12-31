import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  bulkUpdateMonsters,
  getOwnQuestSettings,
  updateMonsterTradeParams,
  updateQuestSettings,
  type QuestSettings,
} from "@/lib/metamob-client";

/**
 * Bornes officielles API Metamob (doc `help/api` mesurée le 21/12/2026) :
 * seuils 0–99, quantités 0–99 (200 max par lot), `trade_offer` 0..owned (≤ 99),
 * `trade_want` 0–99, `null` = calcul automatique (jamais remplacé par 0).
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const okResponse = (data: unknown = {}) =>
  ({
    ok: true,
    status: 200,
    json: async () => data,
    text: async () => JSON.stringify(data),
  }) as unknown as Response;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("updateMonsterTradeParams — bornes et null préservé", () => {
  it("borne trade_offer et trade_want à 0..99", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    await updateMonsterTradeParams(
      "quete-ocre",
      123,
      { trade_offer: 150, trade_want: 250 },
      { guildApiKey: "k" }
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ trade_offer: 99, trade_want: 99 });
  });

  it("conserve `null` (calcul automatique) et ne verrouille pas à 0", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    await updateMonsterTradeParams(
      "quete-ocre",
      123,
      { trade_offer: null, trade_want: 4 },
      { guildApiKey: "k" }
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ trade_offer: null, trade_want: 4 });

    fetchMock.mockClear();
    await updateMonsterTradeParams("quete-ocre", 123, {}, { guildApiKey: "k" });
    const [, init2] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init2.body))).toEqual({ trade_offer: null, trade_want: null });
  });

  it("ne force plus la réciprocité en supprimant trade_want quand trade_offer > 0", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    await updateMonsterTradeParams(
      "quete-ocre",
      123,
      { trade_offer: 2, trade_want: 3 },
      { guildApiKey: "k" }
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ trade_offer: 2, trade_want: 3 });
  });
});

describe("updateQuestSettings — réponse aux nouvelles bornes 0–99", () => {
  it("accepte des seuils à 99 et parallel_quests 8", async () => {
    const payload = {
      slug: "quete-ocre",
      parallel_quests: 8,
      current_step: 12,
      trade_mode: 1,
      trade_offer_threshold: 99,
      trade_want_threshold: 0,
      type_filters: { "3": { never_want: true } },
    };
    vi.stubGlobal("fetch", vi.fn(async () => okResponse({ data: payload })));
    const settings: QuestSettings = {
      parallel_quests: 8,
      trade_mode: 1,
      trade_offer_threshold: 99,
      trade_want_threshold: 0,
    };
    const result = await updateQuestSettings("quete-ocre", settings, { guildApiKey: "k" });
    expect(result.parallel_quests).toBe(8);
    expect(result.trade_offer_threshold).toBe(99);
    expect(result.type_filters?.["3"]?.never_want).toBe(true);
  });

  it("refuse une borne hors 0–99 renvoyée par l'API (fail-closed)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({ data: { slug: "quete-ocre", trade_offer_threshold: 100 } })
      )
    );
    await expect(
      updateQuestSettings("quete-ocre", { trade_offer_threshold: 100 }, { guildApiKey: "k" })
    ).rejects.toThrow(/Erreur/);
  });
});

describe("type_filters — réponse réelle API (Sentry JAVASCRIPT-NEXTJS-42)", () => {
  it("accepte `type_filters: []` (objet PHP vide sérialisé en tableau) et normalise en {}", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({ data: { slug: "quete-ocre", character_name: "Perso", type_filters: [] } })
      )
    );
    const settings = await getOwnQuestSettings("k", "quete-ocre");
    expect(settings.type_filters).toEqual({});
  });

  it("accepte un tableau d'entrées id/type_id et le normalise en objet indexé", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({
          data: {
            slug: "quete-ocre",
            type_filters: [
              { id: 1, never_offer: true },
              { type_id: 3, never_want: true, never_offer: false },
            ],
          },
        })
      )
    );
    const settings = await getOwnQuestSettings("k", "quete-ocre");
    expect(settings.type_filters).toEqual({
      "1": { never_offer: true },
      "3": { never_want: true, never_offer: false },
    });
  });

  it("borne le tableau d'entrées (max 20) et refuse une entrée sans clé valide", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({
          data: {
            slug: "quete-ocre",
            type_filters: Array.from({ length: 21 }, (_, i) => ({ id: i + 1, never_offer: true })),
          },
        })
      )
    );
    await expect(getOwnQuestSettings("k", "quete-ocre")).rejects.toThrow(/Format|invalide/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({ data: { slug: "quete-ocre", type_filters: [{ never_offer: true }] } })
      )
    );
    await expect(getOwnQuestSettings("k", "quete-ocre")).rejects.toThrow(/Format|invalide/);
  });

  it("conserve la forme objet documentée sans régression", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okResponse({ data: { slug: "quete-ocre", type_filters: { "3": { never_want: true } } } })
      )
    );
    const settings = await getOwnQuestSettings("k", "quete-ocre");
    expect(settings.type_filters?.["3"]?.never_want).toBe(true);
  });
});

describe("bulkUpdateMonsters — 0..99 et 200 monstres max", () => {
  it("borne chaque quantité et tronque le lot à 200", async () => {
    const fetchMock = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchMock);
    const monsters = Array.from({ length: 205 }, (_, index) => ({
      monster_id: index + 1,
      quantity: index === 0 ? 150 : index === 1 ? -3 : 2,
    }));
    await bulkUpdateMonsters("quete-ocre", monsters, { guildApiKey: "k" });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as {
      monsters: Array<{ monster_id: number; quantity: number }>;
    };
    expect(body.monsters).toHaveLength(200);
    expect(body.monsters[0].quantity).toBe(99);
    expect(body.monsters[1].quantity).toBe(0);
  });
});

describe("source — bornes UI, actions et documentation alignées", () => {
  it("le schéma serveur borne seuils/quantités/trades à 0–99 et type les réglages", () => {
    const src = read("src/server/actions/ocre-actions.ts");
    expect(src).toContain("OcreQuestSettingsInputSchema");
    expect(src).toContain("trade_offer_threshold: z.number().int().min(0).max(99)");
    expect(src).toContain("trade_want_threshold: z.number().int().min(0).max(99)");
    expect(src).toContain("quantity: z.number().int().min(0).max(99)");
    expect(src).not.toContain("quantity: z.number().int().min(0).max(30)");
    expect(src).toContain("quantity > 99");
  });

  it("l'UI propose les quêtes en parallèle 6–8 et borne les seuils/trades", () => {
    const settings = read("src/components/ocre/ocre-settings-modal.tsx");
    expect(settings).toContain("Array.from({ length: 10 }");
    expect(settings).toContain("max={99}");
    const card = read("src/components/ocre/ocre-monster-card.tsx");
    expect(card).toContain("currentQuantity >= 99");
    expect(card).toContain("Math.min(99");
  });

  it("la référence et le script de veille portent les bornes mesurées", () => {
    const doc = read("docs/reference/METAMOB-API.md");
    expect(doc).toContain("21/12/2026");
    expect(doc).toContain("0–99");
    expect(doc).toContain("trade_offer");
    expect(doc).toContain("null");
    const script = read("scripts/check-metamob-api.mjs");
    expect(script).toContain("/v1/quests/{slug}");
    expect(script).toContain("parallel_quests");
    expect(script).toContain("trade_offer_threshold");
    expect(script).toContain("features");
  });
});
