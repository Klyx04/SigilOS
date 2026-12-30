import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotScope } from "@/server/search/tool";

const mockDb = vi.hoisted(() => ({
    docPage: { findMany: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { docsTool } from "@/server/search/tools/docs";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewDocs: true,
        canViewAdminDocs: false,
        roles: [],
        roleNames: [],
        ...overrides,
    } as unknown as UserContext;
}

function makeScope(ctx: UserContext): CopilotScope {
    return { userId: "user-1", guildId: "discord-1", ctx };
}

function makeIntent(target: string): SearchIntent {
    return {
        rawQuery: `documentation ${target}`,
        normalizedQuery: target,
        domains: ["docs"],
        filters: { target },
        confidence: 1,
    };
}

function mockDocs(visibleRows: unknown[], allSlugs: string[]) {
    const rows = visibleRows as Array<Record<string, unknown>>;
    const metaRows = rows.map(({ content: _content, ...meta }) => meta);
    const contentRows = rows
        .filter((row) => typeof row.content === "string" && row.slug)
        .map((row) => ({ slug: row.slug as string, content: row.content as string }));
    mockDb.docPage.findMany
        .mockResolvedValueOnce(metaRows)
        .mockResolvedValueOnce(contentRows)
        .mockResolvedValueOnce(allSlugs.map((slug) => ({ slug })));
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.docPage.findMany.mockReset();
});

describe("outil copilote docs", () => {
    it("est bloqué sans canViewDocs", () => {
        expect(docsTool.id).toBe("docs");
        expect(docsTool.canRun(makeCtx({ canViewDocs: false }))).toBe(false);
        expect(docsTool.canRun(makeCtx({ canViewDocs: true }))).toBe(true);
        expect(docsTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
    });

    it("ne charge et ne retourne jamais les fiches ADMIN sans canViewAdminDocs", async () => {
        mockDocs(
            [
                {
                    slug: "admin-secret",
                    title: "Guide secret administrateur",
                    category: "Staff",
                    accessLevel: "ADMIN",
                    content: "<p>secret interdit</p>",
                    isPublished: true,
                    order: 0,
                },
                {
                    slug: "marche",
                    title: "Marché DB",
                    category: "Outils & Services",
                    accessLevel: "MEMBER",
                    content: "<h2>Annonces</h2><p>Texte <strong>important</strong></p>",
                    isPublished: true,
                    order: 1,
                },
            ],
            ["admin-secret", "marche"],
        );

        const result = await docsTool.run({
            intent: makeIntent("important"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });

        const firstArgs = mockDb.docPage.findMany.mock.calls[0][0];
        expect(firstArgs.where.isPublished).toBe(true);
        expect(firstArgs.where.accessLevel.in).toEqual(["PUBLIC", "MEMBER"]);
        expect(firstArgs.where.OR).toEqual([{ guildId: null }, { guildId: "discord-1" }]);
        // Métadonnées seulement : le contenu n'est jamais chargé pour 500 fiches.
        expect(firstArgs.select.content).toBeUndefined();
        const contentArgs = mockDb.docPage.findMany.mock.calls[1][0];
        expect(contentArgs.where.isPublished).toBe(true);
        expect(contentArgs.where.accessLevel.in).toEqual(["PUBLIC", "MEMBER"]);
        expect(contentArgs.take).toBeLessThanOrEqual(5);
        expect(contentArgs.select).toEqual({ slug: true, content: true });

        expect(result.cards).toHaveLength(1);
        const card = result.cards[0];
        expect(card.title).toBe("Marché DB");
        expect(card.kind).toBe("doc");
        expect(card.domain).toBe("docs");
        expect(card.href).toBe("/docs/marche");
        expect(card.subtitle).toBe("Outils & Services");
        expect(JSON.stringify(card)).not.toContain("admin-secret");
        expect(JSON.stringify(card)).not.toContain("secret interdit");
        expect(JSON.stringify(card)).not.toContain("<strong>");
        expect(card.facts).toEqual(
            expect.arrayContaining([
                { label: "Catégorie", value: "Outils & Services" },
                { label: "Accès", value: "Membre" },
                expect.objectContaining({ label: "Extrait", value: expect.stringContaining("important") }),
            ]),
        );
        expect(card.href.startsWith("/")).toBe(true);
    });

    it("charge et affiche les fiches ADMIN quand canViewAdminDocs est vrai", async () => {
        mockDocs(
            [
                {
                    slug: "admin-secret",
                    title: "Guide xyzadmintoken",
                    category: "Staff",
                    accessLevel: "ADMIN",
                    content: "<p>xyzadmintoken prive</p>",
                    isPublished: true,
                    order: 0,
                },
            ],
            ["admin-secret"],
        );

        const result = await docsTool.run({
            intent: makeIntent("xyzadmintoken"),
            scope: makeScope(makeCtx({ canViewAdminDocs: true })),
            limit: 8,
        });

        const firstArgs = mockDb.docPage.findMany.mock.calls[0][0];
        expect(firstArgs.where.accessLevel.in).toEqual(["PUBLIC", "MEMBER", "ADMIN"]);
        expect(result.cards).toHaveLength(1);
        expect(result.cards[0].title).toBe("Guide xyzadmintoken");
        expect(result.cards[0].facts).toEqual(
            expect.arrayContaining([{ label: "Accès", value: "Administrateur" }]),
        );
    });

    it("déduplique par slug avec la base prioritaire et masque le secours catalogue", async () => {
        mockDocs([], ["marche"]);

        const result = await docsTool.run({
            intent: makeIntent("marché de guilde"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });

        expect(result.cards.some((card) => card.href === "/docs/marche")).toBe(false);
    });

    it("trouve un guide du catalogue officiel par son contenu sans HTML et plafonne les cartes", async () => {
        mockDocs([], []);
        const result = await docsTool.run({
            intent: makeIntent("dofus"),
            scope: makeScope(makeCtx()),
            limit: 5,
        });

        expect(result.cards.length).toBeGreaterThan(0);
        expect(result.cards.length).toBeLessThanOrEqual(5);
        for (const card of result.cards) {
            expect(card.kind).toBe("doc");
            expect(card.domain).toBe("docs");
            expect(card.href.startsWith("/docs/")).toBe(true);
            expect(JSON.stringify(card)).not.toMatch(/<(script|p|h2|strong)>/i);
        }
    });

    it("retourne un résultat vide quand rien ne correspond", async () => {
        mockDocs([], []);
        const result = await docsTool.run({
            intent: makeIntent("zzzz-inexistant"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
    });
});
