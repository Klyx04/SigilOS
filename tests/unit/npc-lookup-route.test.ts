import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockGetClientNpcEntry = vi.fn();
vi.mock("@/server/game/npc-catalog", () => ({
    getClientNpcEntry: (...args: unknown[]) => mockGetClientNpcEntry(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { GET } from "@/app/api/npcs/[id]/route";

function ctx(id: string) {
    return { params: Promise.resolve({ id }) };
}
function req() {
    return new NextRequest("http://localhost/api/npcs/2205");
}

beforeEach(() => {
    vi.clearAllMocks();
    mockGetClientNpcEntry.mockResolvedValue({
        id: 2205,
        name: "Mériana",
        look: "{2501|||80}",
        gender: 1,
    });
});

describe("GET /api/npcs/[id] — résolution locale", () => {
    it("renvoie nom + look depuis l'annuaire local, sans réseau", async () => {
        const res = await GET(req(), ctx("2205"));
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            id: 2205,
            name: "Mériana",
            look: "{2501|||80}",
            gender: 1,
        });
        expect(res.headers.get("cache-control")).toContain("private");
        expect(mockGetClientNpcEntry).toHaveBeenCalledWith(2205);
    });

    it("refuse les ids non numériques ou hors bornes → 400 sans lecture", async () => {
        for (const id of ["abc", "0", "-5", "2205.5", "99999999999", " 2205", "0x10", "1e3"]) {
            const res = await GET(req(), ctx(id));
            expect(res.status, id).toBe(400);
        }
        expect(mockGetClientNpcEntry).not.toHaveBeenCalled();
    });

    it("PNJ inconnu → 404", async () => {
        mockGetClientNpcEntry.mockResolvedValue(null);
        const res = await GET(req(), ctx("7123"));
        expect(res.status).toBe(404);
    });

    it("erreur de catalogue → 500 borné", async () => {
        mockGetClientNpcEntry.mockRejectedValue(new Error("boom"));
        const res = await GET(req(), ctx("2205"));
        expect(res.status).toBe(500);
    });

    it("NpcName ne lit plus DofusDB pour les PNJ (garde anti-retour)", () => {
        const source = readFileSync(
            path.join(process.cwd(), "src/components/dofus-quests/dofus-resolvers.tsx"),
            "utf8",
        );
        expect(source).not.toMatch(/fetchDofusDB\(`\/npcs\//);
        expect(source).toContain("/api/npcs/");
    });
});
