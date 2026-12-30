/**
 * Dashboard — focus « Songes » sans charger les runs complets.
 *
 * `getDashboardFocus` appelait `getDreamRuns`, qui charge membres, liste
 * d'attente, demandes et étages sur 50 runs, uniquement pour compter les places
 * libres. Le verrou protège la requête légère et le calcul des manquants.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockGetDreamRuns, mockGetMyOcreProgress } = vi.hoisted(() => ({
    mockDb: {
        dreamRun: { findMany: vi.fn() },
        guildEvent: { findMany: vi.fn() },
    },
    mockGetDreamRuns: vi.fn(),
    mockGetMyOcreProgress: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/server/actions/ocre-actions", () => ({ getMyOcreProgress: mockGetMyOcreProgress }));
vi.mock("@/server/actions/songes/dream-run-actions", () => ({ getDreamRuns: mockGetDreamRuns }));

import { getDashboardFocus } from "@/server/actions/intelligence-actions";

const USER = {
    canViewProfile: false,
    canViewSonges: true,
    canViewCalendar: false,
    canViewMissions: false,
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe("getDashboardFocus — recrutements Songes", () => {
    it("compte les places libres avec une requête légère, sans getDreamRuns", async () => {
        mockDb.dreamRun.findMany.mockResolvedValue([
            { id: "run-1", difficulty: "REVE_I", _count: { members: 2 } },
        ]);

        const focus = await getDashboardFocus("discord-g1", USER as never, undefined, null);

        expect(focus?.type).toBe("SONGES_RECRUIT");
        expect(focus?.description).toContain("2 joueurs");
        expect(mockGetDreamRuns).not.toHaveBeenCalled();
        const args = mockDb.dreamRun.findMany.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(args).toMatchObject({ where: { guildId: "discord-g1", status: "RECRUITING" } });
        expect(args).not.toHaveProperty("include");
        expect(args).toMatchObject({
            select: { id: true, difficulty: true, _count: { select: { members: true } } },
        });
    });

    it("additionne les manquants quand plusieurs runs recrutent", async () => {
        mockDb.dreamRun.findMany.mockResolvedValue([
            { id: "run-1", difficulty: "REVE_I", _count: { members: 3 } },
            { id: "run-2", difficulty: "REVE_II", _count: { members: 2 } },
        ]);

        const focus = await getDashboardFocus("discord-g1", USER as never, undefined, null);

        expect(focus?.type).toBe("SONGES_RECRUIT");
        expect(focus?.description).toContain("2 groupes");
        expect(focus?.description).toContain("3 joueurs");
    });

    it("un préchargement Ocre en échec (null) ne relance pas l'action", async () => {
        mockDb.dreamRun.findMany.mockResolvedValue([]);

        const focus = await getDashboardFocus(
            "discord-g1",
            { ...USER, canViewProfile: true } as never,
            null,
            null,
        );

        expect(mockGetMyOcreProgress).not.toHaveBeenCalled();
        expect(focus?.type).toBe("WELCOME");
    });
});
