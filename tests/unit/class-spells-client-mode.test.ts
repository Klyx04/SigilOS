import { afterEach, describe, expect, it, vi } from "vitest";
import * as dofusdbFetchModule from "@/lib/dofusdb-fetch";
import { siphonClassSpellbooksCore } from "@/lib/class-spells-siphon";

vi.mock("@/lib/dofusdb-fetch", () => ({
    dofusdbFetch: vi.fn(),
}));

const mockedFetch = dofusdbFetchModule.dofusdbFetch as unknown as ReturnType<typeof vi.fn>;

afterEach(() => {
    vi.unstubAllEnvs();
    mockedFetch.mockReset();
});

describe("grimoires de classe — mode source spells=client", () => {
    it("siphonClassSpellbooksCore est dormant : zéro réseau, zéro écriture, résultat vide", async () => {
        vi.stubEnv("GAME_DATA_SOURCE_SPELLS", "client");
        const result = await siphonClassSpellbooksCore(undefined, [9], "prod");
        expect(result).toMatchObject({
            classes: 0,
            spells: 0,
            grades: 0,
            icons: 0,
            failedIcons: 0,
            deferred: false,
            errors: [],
        });
        expect(mockedFetch).not.toHaveBeenCalled();
    });
});
