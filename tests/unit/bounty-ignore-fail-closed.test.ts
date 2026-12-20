/**
 * `bounty-ignore.ts` — persistance **fail-closed** des exclusions d'avis (20/12/2026).
 *
 * Constat : sur le serveur, une écriture du fichier d'exclusions pouvait échouer en silence
 * (`writeFileSync` dans un `catch` qui ne levait pas) : God affichait « supprimé », la ligne
 * `Bounty` était retirée, puis le siphon suivant / le déploiement recréait l'avis.
 * Une lecture impossible rendait `[]` — même conséquence : tous les avis supprimés revenaient.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockExistsSync = vi.fn();
const mockReadFileSync = vi.fn();
const mockWriteFileSync = vi.fn();
vi.mock("node:fs", () => ({
    existsSync: (...args: any[]) => mockExistsSync(...args),
    readFileSync: (...args: any[]) => mockReadFileSync(...args),
    writeFileSync: (...args: any[]) => mockWriteFileSync(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { addIgnoredBounty, getIgnoredBounties, removeIgnoredBounty } from "@/lib/bounty-ignore";

beforeEach(() => {
    vi.clearAllMocks();
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(JSON.stringify({ entries: [] }));
    mockWriteFileSync.mockReturnValue(undefined);
});

describe("bounty-ignore — fail-closed", () => {
    it("fichier absent : liste vide (aucun avis exclu)", () => {
        mockExistsSync.mockReturnValue(false);
        expect(getIgnoredBounties()).toEqual([]);
    });

    it("fichier présent mais illisible : lève (jamais une liste vide qui ressusciterait tout)", () => {
        mockReadFileSync.mockImplementation(() => {
            throw new Error("EACCES");
        });
        expect(() => getIgnoredBounties()).toThrow(/illisible/i);
    });

    it("fichier présent mais JSON corrompu : lève", () => {
        mockReadFileSync.mockReturnValue("{ pas du json");
        expect(() => getIgnoredBounties()).toThrow(/illisible/i);
    });

    it("JSON valide mais forme inattendue (`{}`, `{\"entries\":null}`) : lève (jamais liste vide silencieuse)", () => {
        mockReadFileSync.mockReturnValue("{}");
        expect(() => getIgnoredBounties()).toThrow(/illisible/i);
        mockReadFileSync.mockReturnValue(JSON.stringify({ entries: null }));
        expect(() => getIgnoredBounties()).toThrow(/illisible/i);
        mockReadFileSync.mockReturnValue(JSON.stringify({ foo: 1 }));
        expect(() => getIgnoredBounties()).toThrow(/illisible/i);
    });

    it("anciens formats (`[1,2]`, `{ dofusdbIds: [3] }`) restent acceptés", () => {
        mockReadFileSync.mockReturnValue(JSON.stringify([1, 2]));
        expect(getIgnoredBounties().map((entry) => entry.dofusdbId)).toEqual([1, 2]);
        mockReadFileSync.mockReturnValue(JSON.stringify({ dofusdbIds: [3] }));
        expect(getIgnoredBounties().map((entry) => entry.dofusdbId)).toEqual([3]);
    });

    it("écriture impossible : addIgnoredBounty lève (l'action God doit refuser la suppression)", () => {
        mockWriteFileSync.mockImplementation(() => {
            throw new Error("EACCES");
        });
        expect(() => addIgnoredBounty(3530, "Ronce")).toThrow(/exclusion/i);
    });

    it("écriture impossible : removeIgnoredBounty lève aussi (pas de faux « restauré »)", () => {
        mockReadFileSync.mockReturnValue(JSON.stringify({ entries: [{ dofusdbId: 3530, name: "Ronce", deletedAt: null }] }));
        mockWriteFileSync.mockImplementation(() => {
            throw new Error("EROFS");
        });
        expect(() => removeIgnoredBounty(3530, "Ronce")).toThrow(/exclusion/i);
    });

    it("nominal : écrit la nouvelle exclusion normalisée", () => {
        const entries = addIgnoredBounty(4834, "Predagob");
        expect(entries).toEqual([
            { dofusdbId: 4834, name: "Predagob", deletedAt: expect.any(String) },
        ]);
        const written = mockWriteFileSync.mock.calls[0][1] as string;
        expect(JSON.parse(written).entries).toEqual(entries);
    });
});
