/**
 * Performance des loaders publics (audit P0/P1) :
 *  - `getUpcomingAlmanax` : cache positif + négatif borné, single-flight, timeout court ;
 *  - déduplication metadata/page par `React.cache` (Almanax, Bestiaire, Boss) ;
 *  - la quête Rush publique reste dédupliquée par le lecteur partagé (`cache`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/prisma", () => ({ db: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/super-admin-actions", () => ({ isSuperAdmin: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/security", () => ({ sanitizeHtml: (value: string) => value }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));

const read = (path: string) => readFileSync(path, "utf8");

function jsonResponse(payload: unknown) {
    return {
        ok: true,
        status: 200,
        json: async () => payload,
        text: async () => JSON.stringify(payload),
    } as unknown as Response;
}

const ALMANAX_ITEM = {
    date: "2026-12-30T00:00:00.000Z",
    bonus: { description: "Bonus", type: { name: "Type" } },
    tribute: { item: { name: "Ressource", image_urls: { icon: "", sd: "" } }, quantity: 1 },
};

async function importAction() {
    return await import("@/server/actions/resources-actions");
}

describe("getUpcomingAlmanax — cache court, single-flight et repli borné", () => {
    beforeEach(() => {
        vi.resetModules();
        vi.clearAllMocks();
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("déduplique deux appels concurrents puis sert le cache positif", async () => {
        let resolveDirect!: (value: Response) => void;
        const directPending = new Promise<Response>((resolve) => {
            resolveDirect = resolve;
        });
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("allorigins")) return Promise.resolve(jsonResponse({ contents: "[]" }));
            return directPending;
        });
        vi.stubGlobal("fetch", fetchMock);

        const { getUpcomingAlmanax } = await importAction();
        const first = getUpcomingAlmanax("fr");
        const second = getUpcomingAlmanax("fr");
        await Promise.resolve();
        resolveDirect(jsonResponse([ALMANAX_ITEM]));

        const [a, b] = await Promise.all([first, second]);
        expect(a).toEqual([ALMANAX_ITEM]);
        expect(b).toEqual([ALMANAX_ITEM]);
        // 1 seul appel direct pour l'appel unique (jamais 2× par appel concurrent) et aucun proxy
        // puisque le direct a répondu.
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("dofusdu.de") && !String(url).includes("allorigins"))).toHaveLength(1);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("allorigins"))).toHaveLength(0);

        const callsBefore = fetchMock.mock.calls.length;
        const third = await getUpcomingAlmanax("fr");
        expect(third).toEqual([ALMANAX_ITEM]);
        expect(fetchMock.mock.calls.length).toBe(callsBefore);
    });

    it("met en cache négatif une panne (aucun martèlement au second appel)", async () => {
        const fetchMock = vi.fn().mockRejectedValue(new Error("réseau KO"));
        vi.stubGlobal("fetch", fetchMock);

        const { getUpcomingAlmanax } = await importAction();
        expect(await getUpcomingAlmanax("fr")).toEqual([]);
        const callsAfterFirst = fetchMock.mock.calls.length;
        expect(callsAfterFirst).toBe(2); // direct en échec puis repli

        expect(await getUpcomingAlmanax("fr")).toEqual([]);
        expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
    });

    it("bascule sur le proxy quand le direct échoue, et isole les langues", async () => {
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("/en/almanax")) return Promise.resolve(jsonResponse([{ ...ALMANAX_ITEM, date: "2026-12-31T00:00:00.000Z" }]));
            if (url.includes("allorigins")) {
                return Promise.resolve(jsonResponse({ contents: JSON.stringify([ALMANAX_ITEM]) }));
            }
            return Promise.resolve({ ok: false, status: 503, json: async () => null, text: async () => "" } as unknown as Response);
        });
        vi.stubGlobal("fetch", fetchMock);

        const { getUpcomingAlmanax } = await importAction();
        const fr = await getUpcomingAlmanax("fr");
        expect(fr).toEqual([ALMANAX_ITEM]);
        const en = await getUpcomingAlmanax("en");
        expect(en[0].date).toBe("2026-12-31T00:00:00.000Z");
        const frAgain = await getUpcomingAlmanax("fr");
        expect(frAgain).toEqual([ALMANAX_ITEM]);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("/fr/almanax") && !String(url).includes("allorigins"))).toHaveLength(1);
        // Le repli n'est appelé que pour la langue dont le direct a échoué.
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("allorigins"))).toHaveLength(1);
    });

    it("ne lance le proxy qu'après le délai de grâce si le direct ne répond pas", async () => {
        vi.useFakeTimers();
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("allorigins")) {
                return Promise.resolve(jsonResponse({ contents: JSON.stringify([ALMANAX_ITEM]) }));
            }
            return new Promise<Response>(() => {});
        });
        vi.stubGlobal("fetch", fetchMock);

        const { getUpcomingAlmanax } = await importAction();
        const pending = getUpcomingAlmanax("fr");
        await vi.advanceTimersByTimeAsync(699);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("allorigins"))).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        expect(await pending).toEqual([ALMANAX_ITEM]);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("allorigins"))).toHaveLength(1);
    });

    it("conserve le comportement historique : réponse directe non-tableau ⇒ liste vide", async () => {
        const fetchMock = vi.fn((url: string) => {
            if (url.includes("allorigins")) {
                return Promise.resolve(jsonResponse({ contents: JSON.stringify([ALMANAX_ITEM]) }));
            }
            return Promise.resolve(jsonResponse({ unexpected: true }));
        });
        vi.stubGlobal("fetch", fetchMock);

        const { getUpcomingAlmanax } = await importAction();
        expect(await getUpcomingAlmanax("fr")).toEqual([]);
        expect(fetchMock.mock.calls.filter(([url]) => String(url).includes("allorigins"))).toHaveLength(0);
    });

    it("borne le pire cas avec des timeouts courts et un repli différé", () => {
        const source = read("src/server/actions/resources-actions.ts");
        expect(source).toContain("const ALMANAX_TIMEOUT_MS = 2_000;");
        expect(source).toContain("const ALMANAX_FALLBACK_DELAY_MS = 700;");
        expect(source).not.toContain("AbortSignal.timeout(4_000)");
        expect(source).toContain("const early = await Promise.race([directPromise, fallbackDelay]);");
        expect(source).toContain("const proxyPromise = fetchAlmanaxProxy(url);");
        expect(source).toContain("ALMANAX_NEGATIVE_TTL_MS");
        expect(source).toContain("almanaxInFlight");
    });
});

describe("déduplication metadata/page par React.cache", () => {
    it("/almanax lit la liste une seule fois (metadata + page)", () => {
        const page = read("src/app/almanax/page.tsx");
        expect(page).toContain('import { cache } from "react";');
        expect(page).toContain("cache((locale: string) => getUpcomingAlmanax(locale))");
        expect((page.match(/getUpcomingAlmanax\(/g) ?? []).length).toBe(1);
        expect((page.match(/loadUpcomingAlmanax\(/g) ?? []).length).toBe(2);
    });

    it("/almanax/[date] lit la liste une seule fois (metadata + page)", () => {
        const page = read("src/app/almanax/[date]/page.tsx");
        expect(page).toContain('import { cache } from "react";');
        expect(page).toContain("cache((locale: string) => getUpcomingAlmanax(locale))");
        expect((page.match(/getUpcomingAlmanax\(/g) ?? []).length).toBe(1);
        expect((page.match(/loadUpcomingAlmanax\(/g) ?? []).length).toBe(2);
    });

    it("/bestiaire/[slug] résout la fiche une seule fois", () => {
        const page = read("src/app/bestiaire/[slug]/page.tsx");
        expect(page).toContain('import { cache } from "react";');
        expect(page).toContain("const loadFiche = cache(async (slug: string)");
        expect((page.match(/getMonsterFicheBySegment\(/g) ?? []).length).toBe(1);
        expect((page.match(/loadFiche\(slug\)/g) ?? []).length).toBe(2);
    });

    it("/boss/[dungeonId] partage la résolution donjon/titan/avis", () => {
        const page = read("src/app/boss/[dungeonId]/page.tsx");
        expect(page).toContain('import { cache } from "react";');
        expect(page).toContain("const resolveBossEntity = cache(async (key: string)");
        expect((page.match(/db\.dungeon\.findFirst\(/g) ?? []).length).toBe(1);
        expect((page.match(/db\.titan\.findFirst\(/g) ?? []).length).toBe(1);
        expect((page.match(/getBountyFiche\(key\)/g) ?? []).length).toBe(1);
        // Metadata garde ses champs exacts via la ligne légère ; la page consomme la fiche partagée.
        expect(page).toContain("bountyRow: bounty");
        expect((page.match(/resolveBossEntity\(key\)/g) ?? []).length).toBe(2);
    });

    it("/guides/rush-sylvestre/q/[slug] reste dédupliqué par getPublicRushQuest", () => {
        const page = read("src/app/guides/rush-sylvestre/q/[slug]/page.tsx");
        const reader = read("src/server/public-rush-quest.ts");
        expect((page.match(/getPublicRushQuest\(/g) ?? []).length).toBe(2);
        expect(reader).toContain("export const getPublicRushQuest = cache(async");
    });
});
