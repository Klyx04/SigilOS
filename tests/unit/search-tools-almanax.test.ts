import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";
import type { CopilotScope } from "@/server/search/tool";
import { parisCivilDate } from "@/lib/slash-command-helpers";

const mocks = vi.hoisted(() => ({
    fetchAlmanaxForDate: vi.fn(),
    logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

vi.mock("@/lib/logger", () => ({ logger: mocks.logger }));
vi.mock("@/lib/almanax", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@/lib/almanax")>();
    return { ...actual, fetchAlmanaxForDate: mocks.fetchAlmanaxForDate };
});

import { almanaxTool } from "@/server/search/tools/almanax";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewResources: true,
        roles: [],
        roleNames: [],
        ...overrides,
    } as unknown as UserContext;
}

function makeScope(ctx: UserContext): CopilotScope {
    return { userId: "user-1", guildId: "discord-1", ctx };
}

function makeIntent(dateFrom?: string): SearchIntent {
    return {
        rawQuery: "l'almanax du jour",
        normalizedQuery: "almanax",
        domains: ["almanax"],
        filters: dateFrom !== undefined ? { dateFrom } : {},
        confidence: 1,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mocks.fetchAlmanaxForDate.mockReset();
});

describe("outil copilote almanax", () => {
    it("est bloqué sans canViewResources", () => {
        expect(almanaxTool.id).toBe("almanax");
        expect(almanaxTool.canRun(makeCtx({ canViewResources: false }))).toBe(false);
        expect(almanaxTool.canRun(makeCtx({ canViewResources: true }))).toBe(true);
        expect(almanaxTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
    });

    it("refuse une date invalide ou une URL sans aucun fetch", async () => {
        for (const dateFrom of ["2026-02-31", "3 janvier", "https://evil.example/almanax"]) {
            const result = await almanaxTool.run({
                intent: makeIntent(dateFrom),
                scope: makeScope(makeCtx()),
                limit: 8,
            });
            expect(result.cards).toEqual([]);
            expect(result.answer).toContain("invalide");
        }
        expect(mocks.fetchAlmanaxForDate).not.toHaveBeenCalled();
    });

    it("refuse une date hors bornes (± un an) sans fetch", async () => {
        const result = await almanaxTool.run({
            intent: makeIntent("1999-01-01"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
        expect(result.answer).toContain("hors bornes");
        expect(mocks.fetchAlmanaxForDate).not.toHaveBeenCalled();
    });

    it("mappe l'Almanax du jour avec date, bonus, offrande et lien interne", async () => {
        const today = parisCivilDate();
        mocks.fetchAlmanaxForDate.mockResolvedValue({
            success: true,
            data: {
                bonus: {
                    description: "<p>+50 % d'XP</p>",
                    type: { name: "Expérience", id: "xp" },
                },
                tribute: {
                    item: {
                        name: "Plume de Piou",
                        image_urls: { icon: "https://external.example/icon.png" },
                    },
                    quantity: 3,
                },
                date: today,
            },
        });

        const result = await almanaxTool.run({
            intent: makeIntent(today),
            scope: makeScope(makeCtx()),
            limit: 8,
        });

        expect(mocks.fetchAlmanaxForDate).toHaveBeenCalledWith(today, { signal: undefined });
        expect(result.cards).toHaveLength(1);
        const card = result.cards[0];
        expect(card).toMatchObject({
            kind: "almanax",
            domain: "almanax",
            href: "/dashboard/discord-1/ressources?tab=almanax",
        });
        expect(card.title).toContain("Almanax du");
        expect(card.facts).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ label: "Date", value: expect.stringContaining(today) }),
                { label: "Bonus", value: "+50 % d'XP" },
                { label: "Offrande", value: "Plume de Piou ×3" },
            ]),
        );
        expect(result.answer).toMatch(/^Almanax du .+ : \+50 % d'XP — offrande : Plume de Piou ×3\.$/);
        expect(JSON.stringify(result)).not.toContain("<p>");
        expect(JSON.stringify(result)).not.toContain("https://external.example");
    });

    it("retourne une carte vide sans exception en cas d'échec réseau", async () => {
        mocks.fetchAlmanaxForDate.mockResolvedValue({
            success: false,
            error: "Impossible de charger l'Almanax",
        });
        const result = await almanaxTool.run({
            intent: makeIntent("demain"),
            scope: makeScope(makeCtx()),
            limit: 8,
        });
        expect(result.cards).toEqual([]);
    });
});
