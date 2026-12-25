import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const m = vi.hoisted(() => ({
    findMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    db: { gameQuest: { findMany: (...args: unknown[]) => m.findMany(...args) } },
}));

import { GET } from "@/app/api/dofusdb/quests/route";

function req(query: string) {
    return new NextRequest(`http://localhost/api/dofusdb/quests?${query}`);
}

describe("GET /api/dofusdb/quests — bornes anti-dump", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        m.findMany.mockResolvedValue([]);
        // Aucune requête réseau réelle dans le repli DofusDB (test isolé/hors ligne).
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("refuse une recherche de plus de 100 caractères sans toucher la base", async () => {
        const res = await GET(req("q=" + encodeURIComponent("a".repeat(101))));
        expect(res.status).toBe(400);
        expect(m.findMany).not.toHaveBeenCalled();
    });

    it("borne limit à 50 même si on demande 100000", async () => {
        m.findMany.mockResolvedValue([
            { dofusDbId: 1, name: "Quête", levelMin: 1, levelMax: 10, category: null, imageUrl: null },
        ]);
        const res = await GET(req("q=qu&limit=100000"));

        expect(res.status).toBe(200);
        expect(m.findMany).toHaveBeenCalledTimes(1);
        const args = m.findMany.mock.calls[0][0] as { take: number };
        expect(args.take).toBe(50);
    });

    it("limit invalide ou négatif retombe sur une valeur bornée (jamais 0 ni NaN)", async () => {
        await GET(req("q=qu&limit=abc"));
        expect((m.findMany.mock.calls[0][0] as { take: number }).take).toBe(8);

        await GET(req("q=qu&limit=-4"));
        expect((m.findMany.mock.calls[1][0] as { take: number }).take).toBe(1);
    });

    it("moins de 2 caractères : réponse vide sans requête", async () => {
        const res = await GET(req("q=a&limit=100000"));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ total: 0, data: [] });
        expect(m.findMany).not.toHaveBeenCalled();
    });
});
