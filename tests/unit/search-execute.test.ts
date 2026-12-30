import { describe, expect, it, vi } from "vitest";
import {
    COPILOT_LIMITS,
    type CopilotCard,
    type SearchDomainId,
    type SearchIntent,
} from "@/lib/search/contract";
import { executeCopilotSearch } from "@/server/search/execute";
import type { CopilotScope, CopilotTool, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";

function makeIntent(domains: SearchDomainId[], overrides: Partial<SearchIntent> = {}): SearchIntent {
    const query = overrides.rawQuery ?? "test";
    return {
        rawQuery: query,
        normalizedQuery: query.toLowerCase(),
        domains,
        filters: {},
        confidence: 0.8,
        ...overrides,
    };
}

const SCOPE: CopilotScope = {
    userId: "user-1",
    guildId: "guild-1",
    ctx: { isAuthenticated: true, isMember: true } as UserContext,
};

function makeCard(id: string, domain: SearchDomainId, overrides: Partial<CopilotCard> = {}): CopilotCard {
    return {
        id,
        kind: domain === "pages" ? "page" : "member",
        domain,
        title: `Titre ${id}`,
        href: `/dashboard/guild-1/${domain}`,
        ...overrides,
    };
}

function makeTool(
    id: SearchDomainId,
    run: CopilotTool["run"],
    canRun: CopilotTool["canRun"] = () => true,
): CopilotTool {
    return { id, label: id, canRun, run };
}

describe("executeCopilotSearch — exécution nominale et sources", () => {
    it("exécute les outils autorisés en parallèle, plafonne et construit les sources", async () => {
        const pagesRun = vi.fn(async (): Promise<CopilotToolOutput> => ({
            cards: [makeCard("page:1", "pages"), makeCard("page:2", "pages")],
            suggestions: ["Voir la documentation", "Voir la documentation", "Tableau de bord", "Missions", "Sondages"],
        }));
        const membersRun = vi.fn(async (): Promise<CopilotToolOutput> => ({
            answer: "2 membres trouvés.",
            cards: [makeCard("member:1", "members")],
        }));
        const tools = [makeTool("pages", pagesRun), makeTool("members", membersRun)];

        const response = await executeCopilotSearch({
            intent: makeIntent(["pages", "members"]),
            scope: SCOPE,
            tools,
        });

        expect(pagesRun).toHaveBeenCalledTimes(1);
        expect(membersRun).toHaveBeenCalledTimes(1);
        expect(response.query).toBe("test");
        expect(response.cards.map((card) => card.id)).toEqual(["page:1", "page:2", "member:1"]);
        expect(response.sources).toEqual([
            { domain: "pages", status: "ok", count: 2 },
            { domain: "members", status: "ok", count: 1 },
        ]);
        expect(response.suggestions).toEqual(["Voir la documentation", "Tableau de bord", "Missions"]);
        expect(response.answer).toBe("2 membres trouvés.");
        expect(response.degraded).toBe(false);
    });

    it("n'appelle jamais un outil non autorisé et ne le met pas dans les sources", async () => {
        const unauthorizedRun = vi.fn(async (): Promise<CopilotToolOutput> => ({
            cards: [makeCard("secret:1", "members")],
        }));
        const allowedRun = vi.fn(async (): Promise<CopilotToolOutput> => ({
            cards: [makeCard("page:1", "pages")],
        }));
        const throwingCanRun = vi.fn(() => {
            throw new Error("boom");
        });

        const response = await executeCopilotSearch({
            intent: makeIntent(["members", "pages", "events"]),
            scope: SCOPE,
            tools: [
                makeTool("members", unauthorizedRun, () => false),
                makeTool("pages", allowedRun),
                makeTool("events", unauthorizedRun, throwingCanRun),
            ],
        });

        expect(unauthorizedRun).not.toHaveBeenCalled();
        expect(allowedRun).toHaveBeenCalledTimes(1);
        expect(throwingCanRun).toHaveBeenCalled();
        expect(response.cards.map((card) => card.id)).toEqual(["page:1"]);
        expect(response.sources).toEqual([{ domain: "pages", status: "ok", count: 1 }]);
        expect(response.degraded).toBe(false);
    });

    it("marque une source vide et répond avec la phrase de repli", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages"], { rawQuery: "introuvable" }),
            scope: SCOPE,
            tools: [makeTool("pages", async () => ({ cards: [] }))],
        });

        expect(response.cards).toEqual([]);
        expect(response.sources).toEqual([{ domain: "pages", status: "empty", count: 0 }]);
        expect(response.answer).toBe(
            "Aucun résultat pour “introuvable”. Essaie un mot-clé plus simple ou une autre formulation.",
        );
        expect(response.degraded).toBe(false);
    });

    it("n'affiche pas la phrase « aucun résultat » d'un outil vide devant les cartes d'un autre domaine", async () => {
        const tools = [
            makeTool("dungeons", async () => ({
                cards: [],
                answer: "Aucune recherche de donjon ni progression de quête en cours.",
            })),
            makeTool("events", async () => ({
                cards: [makeCard("events:1", "events", { kind: "event", title: "Ouverture Kralamoure (Draconiros)" })],
                answer: "1 événement à venir.",
            })),
        ];
        const response = await executeCopilotSearch({
            intent: makeIntent(["dungeons", "events"], {
                rawQuery: "des dj planifié cette semaine ? des krala?",
                filters: { period: "week", target: "krala" },
            }),
            scope: SCOPE,
            tools,
        });
        expect(response.answer).toBe("1 événement à venir.");
        expect(response.answer).not.toContain("Aucune recherche");
        expect(response.cards.map((card) => card.id)).toEqual(["events:1"]);
        expect(response.sources).toEqual([
            { domain: "dungeons", status: "empty", count: 0 },
            { domain: "events", status: "ok", count: 1 },
        ]);
    });
});

describe("executeCopilotSearch — pannes, timeouts et plafonds", () => {
    it("borne un outil qui ne répond pas avec AbortController et marque timeout + degraded", async () => {
        let aborted = false;
        const slowRun = vi.fn(
            ({ signal }: { signal?: AbortSignal }) =>
                new Promise<CopilotToolOutput>((_resolve, reject) => {
                    signal?.addEventListener("abort", () => {
                        aborted = true;
                        reject(new Error("aborted"));
                    });
                }),
        );
        const fastRun = vi.fn(async (): Promise<CopilotToolOutput> => ({
            cards: [makeCard("page:1", "pages")],
        }));

        const started = Date.now();
        const response = await executeCopilotSearch({
            intent: makeIntent(["members", "pages"]),
            scope: SCOPE,
            tools: [makeTool("members", slowRun), makeTool("pages", fastRun)],
            timeoutMs: 30,
        });

        expect(Date.now() - started).toBeLessThan(500);
        expect(aborted).toBe(true);
        expect(response.sources).toEqual([
            { domain: "members", status: "timeout", count: 0 },
            { domain: "pages", status: "ok", count: 1 },
        ]);
        expect(response.degraded).toBe(true);
        expect(response.cards.map((card) => card.id)).toEqual(["page:1"]);
    });

    it("ne laisse jamais fuiter une exception d'outil (source error)", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages", "members"]),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => {
                    throw new Error("panne interne");
                }),
                makeTool("members", async () => ({
                    cards: [makeCard("member:1", "members")],
                })),
            ],
        });

        expect(response.sources).toEqual([
            { domain: "pages", status: "error", count: 0 },
            { domain: "members", status: "ok", count: 1 },
        ]);
        expect(response.degraded).toBe(true);
        expect(response.cards).toHaveLength(1);
    });

    it("plafonne par domaine (perDomainCards) et au total (maxCards)", async () => {
        const manyCards = (domain: SearchDomainId, prefix: string): CopilotCard[] =>
            Array.from({ length: COPILOT_LIMITS.perDomainCards + 4 }, (_, index) =>
                makeCard(`${prefix}:${index}`, domain),
            );
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages", "members", "events", "polls"]),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({ cards: manyCards("pages", "page") })),
                makeTool("members", async () => ({ cards: manyCards("members", "member") })),
                makeTool("events", async () => ({ cards: manyCards("events", "event") })),
                makeTool("polls", async () => ({ cards: manyCards("polls", "poll") })),
            ],
        });

        expect(response.cards).toHaveLength(COPILOT_LIMITS.maxCards);
        expect(response.cards.every((card) => card.id.length > 0)).toBe(true);
        expect(response.sources).toEqual([
            { domain: "pages", status: "ok", count: COPILOT_LIMITS.perDomainCards },
            { domain: "members", status: "ok", count: COPILOT_LIMITS.perDomainCards },
            { domain: "events", status: "ok", count: COPILOT_LIMITS.perDomainCards },
            { domain: "polls", status: "ok", count: COPILOT_LIMITS.perDomainCards },
        ]);
        expect(response.degraded).toBe(true);
    });

    it("déduplique par card.id et fusionne par rang (RRF pondéré par ordre de domaine)", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages", "members"], { confidence: 0.9 }),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({
                    cards: [
                        makeCard("page:a", "pages"),
                        makeCard("dup:1", "pages", { title: "Doublon pages" }),
                        makeCard("page:b", "pages"),
                    ],
                })),
                makeTool("members", async () => ({
                    cards: [
                        makeCard("member:c", "members"),
                        makeCard("dup:1", "members", { title: "Doublon membres" }),
                    ],
                })),
            ],
        });

        const ids = response.cards.map((card) => card.id);
        expect(ids.filter((id) => id === "dup:1")).toHaveLength(1);
        // Le doublon cumule deux contributions RRF ; pages (poids fort) précède members à rang égal.
        expect(ids).toEqual(["dup:1", "page:a", "member:c", "page:b"]);
    });
});

describe("executeCopilotSearch — answer, HTML, liens et suggestions", () => {
    it("concatène au plus 2 contributions answer des outils les plus pertinents", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages", "members", "events"]),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({ answer: "Réponse pages.", cards: [] })),
                makeTool("members", async () => ({ answer: "Réponse membres.", cards: [] })),
                makeTool("events", async () => ({ answer: "Réponse events.", cards: [] })),
            ],
        });

        expect(response.answer).toBe("Réponse pages. Réponse membres.");
    });

    it("template la réponse quand aucun outil n'en fournit", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages"], { rawQuery: "stuff" }),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({
                    cards: [makeCard("page:1", "pages"), makeCard("page:2", "pages")],
                })),
            ],
        });
        expect(response.answer).toBe("2 résultats pour “stuff”");
    });

    it("retire le HTML de tous les textes et rejette les liens externes", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages"]),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({
                    answer: "<b>Bonjour</b> <script>alert(1)</script>",
                    cards: [
                        makeCard("page:1", "pages", {
                            title: "<script>x</script>Titre",
                            subtitle: "<i>Sous</i> titre",
                            facts: [{ label: "<b>Clé</b>", value: "<a href='x'>Valeur</a>" }],
                        }),
                        makeCard("page:external", "pages", { href: "https://example.invalid/page" }),
                        makeCard("page:protocol", "pages", { href: "//example.invalid/page" }),
                    ],
                    suggestions: ["<b>Astuce</b>"],
                })),
            ],
        });

        expect(response.answer).toBe("Bonjour");
        expect(response.cards).toHaveLength(1);
        expect(response.cards[0].title).toBe("Titre");
        expect(response.cards[0].subtitle).toBe("Sous titre");
        expect(response.cards[0].facts?.[0]).toEqual({ label: "Clé", value: "Valeur" });
        expect(response.suggestions).toEqual(["Astuce"]);
        expect(response.degraded).toBe(true);
        expect(JSON.stringify(response)).not.toMatch(/<[^>]+>/);
        expect(JSON.stringify(response)).not.toContain("https://");
    });

    it("plafonne les faits à factsMax et les suggestions à suggestionsMax", async () => {
        const response = await executeCopilotSearch({
            intent: makeIntent(["pages"]),
            scope: SCOPE,
            tools: [
                makeTool("pages", async () => ({
                    cards: [
                        makeCard("page:1", "pages", {
                            facts: Array.from({ length: 8 }, (_, index) => ({
                                label: `L${index}`,
                                value: `V${index}`,
                            })),
                        }),
                    ],
                    suggestions: ["Un", "Deux", "Trois", "Quatre"],
                })),
            ],
        });

        expect(response.cards[0].facts).toHaveLength(COPILOT_LIMITS.factsMax);
        expect(response.suggestions).toHaveLength(COPILOT_LIMITS.suggestionsMax);
    });
});
