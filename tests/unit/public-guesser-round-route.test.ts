import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { readFileMock } = vi.hoisted(() => ({ readFileMock: vi.fn() }));

vi.mock("node:fs/promises", () => ({ readFile: readFileMock }));

process.env.AUTH_SECRET =
    process.env.AUTH_SECRET || "test-secret-public-guesser-route-0123456789";

import { GET } from "@/app/api/games/geoguesser/round/[token]/route";
import { sealRoundMapId } from "@/lib/geoguesser-round-token";

const MAP_ID = 241970192;

function request(token: string) {
    return GET(new NextRequest(`http://localhost/api/games/geoguesser/round/${token}`), {
        params: Promise.resolve({ token }),
    });
}

describe("GET /api/games/geoguesser/round/[token] — tuile HD opaque", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("sert la tuile WebP correspondant au jeton scellé, sans cache et sans exposer le mapId", async () => {
        const tile = Buffer.from("RIFF....WEBP");
        readFileMock.mockResolvedValue(tile);
        const token = sealRoundMapId(MAP_ID, 60_000);

        const response = await request(token);

        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toBe("image/webp");
        expect(response.headers.get("content-length")).toBe(String(tile.byteLength));
        expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
        expect(response.headers.get("content-disposition")).toBeNull();

        const calledPath = String(readFileMock.mock.calls[0]?.[0] ?? "");
        expect(calledPath.replace(/\\/g, "/")).toMatch(
            new RegExp(`/public/game-data/hd_maps/${MAP_ID}\\.webp$`),
        );
        expect(JSON.stringify([...response.headers.entries()])).not.toContain(String(MAP_ID));
    });

    it("refuse sans lire le disque un jeton invalide, falsifié ou expiré", async () => {
        const expired = sealRoundMapId(MAP_ID, 1_000, Date.now() - 5_000);
        const forged = sealRoundMapId(MAP_ID, 60_000).split(".");
        forged[3] = `${forged[3].slice(0, -1)}${forged[3].endsWith("A") ? "B" : "A"}`;

        for (const token of ["v1.a.b.c", "jeton-inconnu", expired, forged.join(".")]) {
            const response = await request(token);
            expect(response.status, token).toBe(404);
            expect(response.headers.get("cache-control")).toBe("private, no-store, max-age=0");
        }
        expect(readFileMock).not.toHaveBeenCalled();
    });

    it("renvoie 404 si le fichier de tuile manque sur disque", async () => {
        readFileMock.mockRejectedValueOnce(new Error("ENOENT"));
        const response = await request(sealRoundMapId(MAP_ID, 60_000));
        expect(response.status).toBe(404);
        expect(await response.text()).toBe("Not found");
    });
});
