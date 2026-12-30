/**
 * Planning P-2 — actions serveur des absences multiples.
 *
 * Vérifie le comportement : auth, RBAC membre/permission vacances, isolation
 * guilde (profileId + guildId dans les WHERE), validation Zod bornée, rate limit,
 * plafond d'absences, synchronisation des colonnes legacy et revalidation.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/server/actions/user-actions", () => ({
    getUserContext: vi.fn(),
    checkGuildPermission: vi.fn(),
    invalidateUserContextCache: vi.fn(),
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        guildConfig: { findUnique: vi.fn() },
        userProfile: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
        profileAbsence: {
            findFirst: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            deleteMany: vi.fn(),
        },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { revalidatePath } from "next/cache";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { updateVacationMode, deleteProfileAbsence, updateAvailability } from "@/server/actions/profile-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedCtx = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockedRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockedRevalidate = revalidatePath as unknown as ReturnType<typeof vi.fn>;

const GUILD_ID = "discord-guild-1";
const INTERNAL_GUILD = "internal-guild-1";
const SESSION_USER = "user-1";

function absenceRow(overrides: Record<string, unknown> = {}) {
    return {
        id: "abs-1",
        profileId: "profile-1",
        guildId: INTERNAL_GUILD,
        startDate: new Date(2026, 11, 28, 12),
        endDate: new Date(2026, 11, 30, 12),
        reason: "Congés",
        visibility: "GUILD",
        createdAt: new Date(),
        updatedAt: new Date(),
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: SESSION_USER } });
    mockedCtx.mockResolvedValue({
        isAuthenticated: true,
        isMember: true,
        isSuperAdmin: false,
        canEditVacation: false,
    });
    mockedRateLimit.mockResolvedValue({ success: true });
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: INTERNAL_GUILD });
    mockDb.userProfile.findUnique.mockResolvedValue({ id: "profile-1", guildId: INTERNAL_GUILD, absences: [] });
    mockDb.userProfile.update.mockResolvedValue({});
    mockDb.profileAbsence.findFirst.mockResolvedValue(null);
    mockDb.profileAbsence.findMany.mockResolvedValue([]);
    mockDb.profileAbsence.create.mockResolvedValue(absenceRow());
    mockDb.profileAbsence.update.mockResolvedValue(absenceRow());
    mockDb.profileAbsence.deleteMany.mockResolvedValue({ count: 1 });
});

describe("updateVacationMode — auth, validation, rate limit", () => {
    it("refuse sans session", async () => {
        mockedAuth.mockResolvedValue(null);
        const res = await updateVacationMode({ guildId: GUILD_ID, vacationStart: null, vacationEnd: null });
        expect(res.success).toBe(false);
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
    });

    it("refuse un non-membre", async () => {
        mockedCtx.mockResolvedValue({ isAuthenticated: true, isMember: false });
        const res = await updateVacationMode({ guildId: GUILD_ID, vacationStart: null, vacationEnd: null });
        expect(res.success).toBe(false);
        expect(mockDb.userProfile.findUnique).not.toHaveBeenCalled();
    });

    it("refuse quand le rate limit est dépassé", async () => {
        mockedRateLimit.mockResolvedValue({ success: false });
        const res = await updateVacationMode({ guildId: GUILD_ID, vacationStart: null, vacationEnd: null });
        expect(res.success).toBe(false);
        expect(res.error).toContain("Trop de requêtes");
        expect(mockDb.profileAbsence.create).not.toHaveBeenCalled();
    });

    it("refuse une fin antérieure au début, une date hors bornes ou une modification sans début", async () => {
        const inverted = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: new Date(2026, 11, 30, 12).toISOString(),
            vacationEnd: new Date(2026, 11, 28, 12).toISOString(),
        });
        expect(inverted.success).toBe(false);

        const outOfBounds = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: "2019-12-30T12:00:00.000Z",
            vacationEnd: null,
        });
        expect(outOfBounds.success).toBe(false);

        const editWithoutStart = await updateVacationMode({
            guildId: GUILD_ID,
            absenceId: "abs-1",
            vacationStart: null,
        });
        expect(editWithoutStart.success).toBe(false);
        expect(mockDb.profileAbsence.create).not.toHaveBeenCalled();
        expect(mockDb.profileAbsence.update).not.toHaveBeenCalled();
    });
});

describe("updateVacationMode — RBAC, isolation et multi-absences", () => {
    it("refuse de modifier les absences d'un autre membre sans permission", async () => {
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            targetUserId: "user-2",
            vacationStart: new Date(2026, 11, 28, 12).toISOString(),
            vacationEnd: null,
        });
        expect(res.success).toBe(false);
        expect(res.error).toContain("permission");
        expect(mockDb.userProfile.findUnique).not.toHaveBeenCalled();
        expect(mockDb.profileAbsence.create).not.toHaveBeenCalled();
    });

    it("autorise un staff canEditVacation à cibler un autre membre (lookup dans la guilde)", async () => {
        mockedCtx.mockResolvedValue({
            isAuthenticated: true,
            isMember: true,
            isSuperAdmin: false,
            canEditVacation: true,
        });
        mockDb.userProfile.findUnique.mockResolvedValue({ id: "profile-2", guildId: INTERNAL_GUILD, absences: [] });
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            targetUserId: "user-2",
            vacationStart: new Date(2026, 11, 28, 12).toISOString(),
            vacationEnd: null,
            vacationReason: "Examens",
            absenceVisibility: "PRIVATE",
        });
        expect(res.success).toBe(true);
        expect(mockDb.userProfile.findUnique).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId_guildId: { userId: "user-2", guildId: INTERNAL_GUILD } },
            }),
        );
        expect(mockDb.profileAbsence.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    profileId: "profile-2",
                    guildId: INTERNAL_GUILD,
                    reason: "Examens",
                    visibility: "PRIVATE",
                    endDate: null,
                }),
            }),
        );
        expect(mockedRevalidate).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/profile`);
        expect(mockedRevalidate).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/planning`);
    });

    it("crée une absence avec isolation guilde puis resynchronise les colonnes legacy", async () => {
        const start = new Date(2026, 11, 28, 12);
        mockDb.profileAbsence.findMany.mockResolvedValue([absenceRow({ startDate: start, endDate: null, reason: "Congé" })]);
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: start.toISOString(),
            vacationEnd: null,
            vacationReason: "Congé",
        });
        expect(res.success).toBe(true);
        expect(mockDb.profileAbsence.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ profileId: "profile-1", guildId: INTERNAL_GUILD }),
            }),
        );
        expect(mockDb.userProfile.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    vacationStart: start,
                    vacationEnd: null,
                    vacationReason: "Congé",
                }),
            }),
        );
        expect(res.data?.absences).toHaveLength(1);
        expect(res.data?.vacationStart).toBe(start.toISOString());
        expect(mockedRevalidate).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/planning`);
    });

    it("refuse une modification d'absence hors profil/guilde (isolation)", async () => {
        mockDb.profileAbsence.findFirst.mockResolvedValue(null);
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            absenceId: "abs-other",
            vacationStart: new Date(2026, 11, 28, 12).toISOString(),
            vacationEnd: null,
        });
        expect(res.success).toBe(false);
        expect(res.error).toContain("Absence introuvable");
        expect(mockDb.profileAbsence.findFirst).toHaveBeenCalledWith({
            where: { id: "abs-other", profileId: "profile-1", guildId: INTERNAL_GUILD },
            select: { id: true, visibility: true },
        });
        expect(mockDb.profileAbsence.update).not.toHaveBeenCalled();
    });

    it("met à jour l'absence ciblée quand elle appartient au profil et à la guilde", async () => {
        mockDb.profileAbsence.findFirst.mockResolvedValue({ id: "abs-1" });
        const start = new Date(2026, 11, 28, 12);
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            absenceId: "abs-1",
            vacationStart: start.toISOString(),
            vacationEnd: null,
            vacationReason: "Mis à jour",
            absenceVisibility: "PRIVATE",
        });
        expect(res.success).toBe(true);
        expect(mockDb.profileAbsence.update).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { id: "abs-1" },
                data: expect.objectContaining({
                    reason: "Mis à jour",
                    visibility: "PRIVATE",
                    endDate: null,
                }),
            }),
        );
    });

    it("ajoute une deuxième absence en mode add sans écraser la première", async () => {
        mockDb.userProfile.findUnique.mockResolvedValue({
            id: "profile-1",
            guildId: INTERNAL_GUILD,
            absences: [{ id: "abs-existing", visibility: "GUILD" }],
        });
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: new Date(2026, 11, 28, 12).toISOString(),
            vacationEnd: null,
            vacationReason: "Examens",
            mode: "add",
        });
        expect(res.success).toBe(true);
        expect(mockDb.profileAbsence.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ profileId: "profile-1", guildId: INTERNAL_GUILD, reason: "Examens" }),
            }),
        );
        expect(mockDb.profileAbsence.update).not.toHaveBeenCalled();
    });

    it("plafonne le nombre d'absences par profil", async () => {
        const many = Array.from({ length: 20 }, (_, i) => ({ id: `abs-${i}` }));
        mockDb.userProfile.findUnique.mockResolvedValue({ id: "profile-1", guildId: INTERNAL_GUILD, absences: many });
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: new Date(2026, 11, 28, 12).toISOString(),
            vacationEnd: null,
        });
        expect(res.success).toBe(false);
        expect(res.error).toContain("maximal");
        expect(mockDb.profileAbsence.create).not.toHaveBeenCalled();
    });

    it("efface toutes les absences et les colonnes legacy quand vacationStart est null", async () => {
        const res = await updateVacationMode({
            guildId: GUILD_ID,
            vacationStart: null,
            vacationEnd: null,
        });
        expect(res.success).toBe(true);
        expect(mockDb.profileAbsence.deleteMany).toHaveBeenCalledWith({
            where: { profileId: "profile-1", guildId: INTERNAL_GUILD },
        });
        expect(mockDb.userProfile.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ vacationStart: null, vacationEnd: null, vacationReason: null }),
            }),
        );
    });
});

describe("deleteProfileAbsence — auth, isolation, rate limit", () => {
    it("refuse sans session ou rate limit dépassé", async () => {
        mockedAuth.mockResolvedValue(null);
        expect((await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "abs-1" })).success).toBe(false);
        mockedAuth.mockResolvedValue({ user: { id: SESSION_USER } });
        mockedRateLimit.mockResolvedValue({ success: false });
        expect((await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "abs-1" })).success).toBe(false);
        expect(mockDb.profileAbsence.deleteMany).not.toHaveBeenCalled();
    });

    it("refuse un identifiant invalide (Zod borné)", async () => {
        const res = await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "" });
        expect(res.success).toBe(false);
        expect(mockDb.profileAbsence.deleteMany).not.toHaveBeenCalled();
    });

    it("refuse la suppression cross-membre sans permission", async () => {
        const res = await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "abs-1", targetUserId: "user-2" });
        expect(res.success).toBe(false);
        expect(mockDb.profileAbsence.deleteMany).not.toHaveBeenCalled();
    });

    it("supprime avec garde d'état profil + guilde puis resynchronise legacy", async () => {
        const remaining = absenceRow({ id: "abs-2", reason: "Autre" });
        mockDb.profileAbsence.findMany.mockResolvedValue([remaining]);
        const res = await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "abs-1" });
        expect(res.success).toBe(true);
        expect(mockDb.profileAbsence.deleteMany).toHaveBeenCalledWith({
            where: { id: "abs-1", profileId: "profile-1", guildId: INTERNAL_GUILD },
        });
        expect(mockDb.userProfile.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ vacationReason: "Autre" }),
            }),
        );
        expect(mockedRevalidate).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/planning`);
    });

    it("échoue proprement si l'absence n'appartient pas au profil/guilde", async () => {
        mockDb.profileAbsence.deleteMany.mockResolvedValue({ count: 0 });
        const res = await deleteProfileAbsence({ guildId: GUILD_ID, absenceId: "abs-other" });
        expect(res.success).toBe(false);
        expect(res.error).toContain("Absence introuvable");
        expect(mockDb.userProfile.update).not.toHaveBeenCalled();
    });
});

describe("updateAvailability — migration v2 stockée et bornée", () => {
    it("migre le format v1 plat en v2 et purge les overrides anciens", async () => {
        mockDb.userProfile.update.mockResolvedValue({});
        const res = await updateAvailability({
            guildId: GUILD_ID,
            availability: {
                template: { lundi: ["soir"] },
                weeks: { "2020-W01": { lundi: ["matin"] } },
            } as never,
        });
        expect(res.success).toBe(true);
        const stored = mockDb.userProfile.update.mock.calls[0][0].data.availability;
        expect(stored.version).toBe(2);
        expect(stored.template.lundi).toEqual([{ start: 18 * 60, end: 24 * 60 }]);
        expect(Object.keys(stored.dates)).toHaveLength(0);
        expect(mockedRevalidate).toHaveBeenCalledWith(`/dashboard/${GUILD_ID}/planning`);
    });

    it("refuse une entrée v2 hors bornes sans écrire", async () => {
        const res = await updateAvailability({
            guildId: GUILD_ID,
            availability: { version: 2, template: { lundi: [{ start: 15, end: 60 }] } } as never,
        });
        expect(res.success).toBe(false);
        expect(mockDb.userProfile.update).not.toHaveBeenCalled();
    });
});
