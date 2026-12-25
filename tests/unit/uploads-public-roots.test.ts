import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `/api/uploads` — seules les racines **publiques** (assets-dofus, proxy-cache) sont servies ;
 * la racine est évaluée sur le chemin **normalisé** (pas `segments[0]` brut).
 */
const m = vi.hoisted(() => ({
    stat: vi.fn(),
    readFile: vi.fn(),
}));

vi.mock("fs/promises", () => ({ stat: m.stat, readFile: m.readFile }));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { GET } from "@/app/api/uploads/[...path]/route";

function ctx(path: string[]) {
    return { params: Promise.resolve({ path }) } as any;
}

beforeEach(() => {
    vi.clearAllMocks();
    m.stat.mockResolvedValue({ isFile: () => true, size: 2 });
    m.readFile.mockResolvedValue(Buffer.from("ok"));
});

describe("GET /api/uploads — racines publiques uniquement, après normalisation", () => {
    it("refuse une traversée déguisée sous une racine publique (assets-dofus/../proofs)", async () => {
        for (const segments of [
            ["assets-dofus", "..", "proofs", "secret.png"],
            ["assets-dofus", "../proofs", "secret.png"],
            ["proxy-cache", "..", "guilds", "123", "secret.png"],
        ]) {
            const res = await GET({} as any, ctx(segments));
            expect(res.status, segments.join("/")).toBe(404);
        }
        expect(m.readFile).not.toHaveBeenCalled();
    });

    it("refuse les racines privées en accès direct", async () => {
        for (const root of ["proofs", "guilds", "docs", "game-data", "private_uploads"]) {
            const res = await GET({} as any, ctx([root, "secret.png"]));
            expect(res.status, root).toBe(404);
        }
        expect(m.readFile).not.toHaveBeenCalled();
    });

    it("sert les deux racines publiques", async () => {
        for (const segments of [
            ["assets-dofus", "items", "1.webp"],
            ["proxy-cache", "abc.webp"],
        ]) {
            const res = await GET({} as any, ctx(segments));
            expect(res.status, segments.join("/")).toBe(200);
        }
        expect(m.readFile).toHaveBeenCalledTimes(2);
    });
});
