/**
 * Badge « iso dernière version du jeu » — lecture serveur du dernier snapshot client
 * `COMPLETE` stable (sinon dernier `COMPLETE`), cache mémoire et cache négatif court.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
    db: { gameDataSnapshot: { findMany } },
}));

import {
    getGameDataVersionInfo,
    resetGameDataVersionCache,
} from "@/server/game-data-version";

beforeEach(() => {
    resetGameDataVersionCache();
    findMany.mockReset();
});

describe("getGameDataVersionInfo", () => {
    it("lit le dernier snapshot COMPLETE stable et met le résultat en cache", async () => {
        findMany.mockResolvedValueOnce([
            {
                clientVersion: "3.8.4.9",
                unityVersion: "6000.3.16f1",
                environment: "stable",
                completedAt: new Date("2026-12-27T10:00:00.000Z"),
            },
        ]);

        const first = await getGameDataVersionInfo();
        expect(first).toEqual({
            clientVersion: "3.8.4.9",
            unityVersion: "6000.3.16f1",
            environment: "stable",
            completedAt: "2026-12-27T10:00:00.000Z",
        });
        expect(findMany).toHaveBeenCalledTimes(1);
        expect(findMany.mock.calls[0][0]).toMatchObject({
            where: { status: "COMPLETE", environment: { not: "beta" } },
            take: 1,
        });

        const second = await getGameDataVersionInfo();
        expect(second).toEqual(first);
        expect(findMany).toHaveBeenCalledTimes(1);
    });

    it("retombe sur le dernier COMPLETE tout court s'il n'y a aucun snapshot stable", async () => {
        findMany
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([
                {
                    clientVersion: "3.8.4.8",
                    unityVersion: null,
                    environment: "beta",
                    completedAt: null,
                },
            ]);

        const info = await getGameDataVersionInfo();
        expect(info).toEqual({
            clientVersion: "3.8.4.8",
            unityVersion: null,
            environment: "beta",
            completedAt: null,
        });
        expect(findMany).toHaveBeenCalledTimes(2);
        expect(findMany.mock.calls[1][0]).toMatchObject({
            where: { status: "COMPLETE" },
        });
    });

    it("fail-soft : erreur DB ⇒ null, sans rejouer la requête à chaque rendu (cache négatif)", async () => {
        findMany.mockRejectedValue(new Error("db down"));

        expect(await getGameDataVersionInfo()).toBeNull();
        expect(findMany).toHaveBeenCalledTimes(1);
        expect(await getGameDataVersionInfo()).toBeNull();
        expect(findMany).toHaveBeenCalledTimes(1);

        resetGameDataVersionCache();
        findMany.mockResolvedValueOnce([
            {
                clientVersion: "3.8.4.9",
                unityVersion: null,
                environment: "stable",
                completedAt: new Date("2026-12-27T10:00:00.000Z"),
            },
        ]);
        expect((await getGameDataVersionInfo())?.clientVersion).toBe("3.8.4.9");
        expect(findMany).toHaveBeenCalledTimes(2);
    });

    it("aucun snapshot ⇒ null mis en cache", async () => {
        findMany.mockResolvedValue([]);

        expect(await getGameDataVersionInfo()).toBeNull();
        expect(findMany).toHaveBeenCalledTimes(2); // stable vide puis dernier COMPLETE vide
        expect(await getGameDataVersionInfo()).toBeNull();
        expect(findMany).toHaveBeenCalledTimes(2);
    });
});
