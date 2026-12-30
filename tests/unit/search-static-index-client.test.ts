import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadStaticIndex, resetStaticIndexCacheForTests, staticFlagsFromContext } from "@/lib/search/static-index-client";

function jsonResponse(body: unknown, ok = true): Response {
    return {
        ok,
        status: ok ? 200 : 500,
        json: async () => body,
        clone() {
            return jsonResponse(body, ok);
        },
    } as unknown as Response;
}

const MANIFEST = {
    version: "abc123def456",
    shards: {
        commands: "abc123def456/commands.json",
        game: "abc123def456/game.json",
        quests: "abc123def456/quests.json",
        docs: "abc123def456/docs.json",
    },
};

const validEntry = (id: string) => ({
    id,
    title: `Titre ${id}`,
    category: "Donjon",
    href: "/dashboard/{guildId}/donjons-et-quetes",
    requires: "canViewQuests",
});

describe("chargement navigateur de l'index statique", () => {
    const fetchMock = vi.fn();

    beforeEach(() => {
        resetStaticIndexCacheForTests();
        fetchMock.mockReset();
        vi.stubGlobal("fetch", fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        resetStaticIndexCacheForTests();
    });

    it("charge le manifeste puis les shards, filtre les entrées invalides et mémoïse", async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (url === "/search-index/manifest.json") return jsonResponse(MANIFEST);
            if (url === "/search-index/abc123def456/game.json") {
                return jsonResponse({
                    entries: [
                        validEntry("dungeon:krala"),
                        { id: "bad", title: "X", category: "Donjon", href: "https://evil.example" },
                        { id: "bad2", title: "Y", category: "Donjon", href: "/dashboard/{guildId}/x", requires: "hack" },
                    ],
                });
            }
            return jsonResponse({ entries: [] });
        });

        const first = await loadStaticIndex();
        const second = await loadStaticIndex();

        expect(first).not.toBeNull();
        expect(second).toBe(first);
        expect(first?.version).toBe("abc123def456");
        expect(first?.entries).toHaveLength(1);
        expect(first?.entries[0]).toMatchObject({ id: "dungeon:krala", requires: "canViewQuests" });
        // 1 manifeste + 4 shards, une seule fois malgré deux appels.
        expect(fetchMock).toHaveBeenCalledTimes(5);
        expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "omit" });
    });

    it("rejette un manifeste invalide ou une version incohérente sans lever d'erreur", async () => {
        fetchMock.mockResolvedValueOnce(jsonResponse({ version: "../../etc", shards: {} }));
        expect(await loadStaticIndex()).toBeNull();

        resetStaticIndexCacheForTests();
        fetchMock.mockImplementation(async (url: string) => {
            if (url === "/search-index/manifest.json") {
                return jsonResponse({
                    version: "abc123def456",
                    shards: { commands: "ffffffffffff/commands.json" },
                });
            }
            return jsonResponse({ entries: [{ ...validEntry("x"), href: "/dashboard/{guildId}/ok" }] });
        });
        // Un shard qui ne pointe pas sur la version du manifeste est ignoré.
        const result = await loadStaticIndex();
        expect(result).toBeNull();
    });

    it("échoue en silence quand le réseau est indisponible et permet un nouvel essai", async () => {
        fetchMock.mockRejectedValueOnce(new Error("offline"));
        expect(await loadStaticIndex()).toBeNull();

        fetchMock.mockImplementation(async (url: string) => {
            if (url === "/search-index/manifest.json") return jsonResponse(MANIFEST);
            if (url === "/search-index/abc123def456/commands.json") {
                return jsonResponse({ entries: [validEntry("cmd")] });
            }
            return jsonResponse({ entries: [] });
        });
        const retried = await loadStaticIndex();
        expect(retried?.entries.map((entry) => entry.id)).toEqual(["cmd"]);
    });

    it("si un shard échoue, les autres restent chargés", async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (url === "/search-index/manifest.json") return jsonResponse(MANIFEST);
            if (url === "/search-index/abc123def456/game.json") return jsonResponse({}, false);
            if (url === "/search-index/abc123def456/docs.json") {
                return jsonResponse({ entries: [validEntry("doc")] });
            }
            return jsonResponse({ entries: [] });
        });
        const result = await loadStaticIndex();
        expect(result?.entries.map((entry) => entry.id)).toEqual(["doc"]);
    });

    it("convertit les flags de contexte en flags d'index sans rien inventer", () => {
        const flags = staticFlagsFromContext({ canViewQuests: true, canViewCommands: "oui", isAdmin: true });
        expect(flags.canViewQuests).toBe(true);
        expect(flags.canViewCommands).toBe(false);
        expect(flags.canViewDocs).toBe(false);
        expect(flags.canViewEncyclopedie).toBe(false);
    });
});
