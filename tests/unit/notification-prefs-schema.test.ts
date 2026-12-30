/**
 * Préférences de notification — les clés exposées par le profil sont persistées.
 *
 * Le trou P1 : `objectifs`, `paliers`, `dofus` (et `succes`, utilisé par les
 * annonces d'activité de guilde) étaient absents de `UpdateNotificationPrefsSchema`,
 * donc silencieusement supprimés par Zod à l'enregistrement.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/actions/user-actions", () => ({
    getUserContext: vi.fn(),
    checkGuildPermission: vi.fn(),
    invalidateUserContextCache: vi.fn(),
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findUnique: vi.fn(), update: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { getUserContext } from "@/server/actions/user-actions";
import { updateNotificationPrefs } from "@/server/actions/profile-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockedCtx.mockResolvedValue({ isAuthenticated: true, isMember: true, isSuperAdmin: false });
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: "internal-guild-1" });
    mockDb.userProfile.findUnique.mockResolvedValue({ notificationPrefs: { missions: true } });
    mockDb.userProfile.update.mockResolvedValue({});
});

describe("updateNotificationPrefs — nouvelles clés acceptées et fusionnées", () => {
    it("accepte et persiste objectifs, paliers, dofus et succes", async () => {
        const result = await updateNotificationPrefs({
            guildId: "discord-guild-1",
            prefs: {
                objectifs: false,
                paliers: false,
                dofus: true,
                succes: false,
            },
        } as never);

        expect(result.success).toBe(true);
        const updated = mockDb.userProfile.update.mock.calls[0][0].data.notificationPrefs;
        expect(updated).toMatchObject({
            missions: true,
            objectifs: false,
            paliers: false,
            dofus: true,
            succes: false,
        });
    });

    it("refuse une valeur non booléenne sans écrire", async () => {
        const result = await updateNotificationPrefs({
            guildId: "discord-guild-1",
            prefs: { objectifs: "non" },
        } as never);

        expect(result.success).toBe(false);
        expect(mockDb.userProfile.update).not.toHaveBeenCalled();
    });
});
