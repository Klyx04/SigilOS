import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockRateLimit, mockGetUserContext, mockProcessRegistration, mockCreateNotification, mockEmitGuildActivity } = vi.hoisted(() => ({
  mockDb: {
    guildConfig: { findUnique: vi.fn() },
    guildEvent: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    eventParticipant: { create: vi.fn() },
    userProfile: { findFirst: vi.fn(), findMany: vi.fn() },
  },
  mockRateLimit: vi.fn(),
  mockGetUserContext: vi.fn(),
  mockProcessRegistration: vi.fn(),
  mockCreateNotification: vi.fn(),
  mockEmitGuildActivity: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mockRateLimit }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/discord", () => ({
  deleteChannelMessage: vi.fn(),
  updateChannelMessage: vi.fn(),
  sendChannelMessage: vi.fn(),
  fetchChannel: vi.fn(),
  createForumPost: vi.fn(),
}));
vi.mock("@/server/calendar-service", () => ({ processRegistration: mockProcessRegistration }));
vi.mock("@/server/notifications/create", () => ({ createNotification: mockCreateNotification }));
vi.mock("@/server/guild-activity-emit", () => ({ emitGuildActivity: mockEmitGuildActivity }));

import { auth } from "@/auth";
import {
  createCalendarEvent,
  registerMemberByOrganizer,
  getCalendarGuildMembersForRegistration,
} from "@/server/actions/calendar-actions";

const mockAuth = auth as unknown as ReturnType<typeof vi.fn>;

const CREATOR_CTX = {
  id: "u-creator",
  isAuthenticated: true,
  isMember: true,
  canViewCalendar: true,
  canManageCalendar: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: "u-creator" } });
  mockGetUserContext.mockResolvedValue(CREATOR_CTX);
  mockRateLimit.mockResolvedValue({ success: true });
  mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal" });
  mockDb.guildEvent.findUnique.mockResolvedValue({
    id: "event-1",
    guildId: "guild-internal",
    creatorId: "u-creator",
    type: "EVENT_GUILD",
    metadata: null,
  });
  mockDb.userProfile.findFirst.mockResolvedValue({ userId: "user-target" });
  mockDb.userProfile.findMany.mockResolvedValue([
    {
      id: "profile-1", userId: "user-1", discordNickname: "Pseudo", pseudoDofus: "Dofus",
      classe: "Cra", altPseudos: [{ pseudo: "Mule", classe: "Iop" }], user: { image: null },
    },
  ]);
  mockProcessRegistration.mockResolvedValue({ success: true, isReserve: false });
  mockDb.guildEvent.findFirst.mockResolvedValue(null);
  mockDb.guildEvent.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "event-new",
    ...data,
  }));
  mockDb.eventParticipant.create.mockResolvedValue({});
  mockCreateNotification.mockResolvedValue({});
  mockEmitGuildActivity.mockResolvedValue(undefined);
});

describe("registerMemberByOrganizer — inscription par le créateur/admin", () => {
  it("le créateur inscrit un membre avec la même règle d'inscription (capacité/file)", async () => {
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-1");
    expect(res.success).toBe(true);
    expect(mockProcessRegistration).toHaveBeenCalledWith("discord-g1", "event-1", "user-target", undefined);
    expect(mockRateLimit).toHaveBeenCalledTimes(1);
  });

  it("refuse un membre sans permission de gestion ni rôle créateur", async () => {
    mockGetUserContext.mockResolvedValue({ ...CREATOR_CTX, id: "u-other" });
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-1");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/créateur|administrateur/i);
    expect(mockProcessRegistration).not.toHaveBeenCalled();
  });

  it("un gestionnaire calendrier peut inscrire un membre", async () => {
    mockGetUserContext.mockResolvedValue({ ...CREATOR_CTX, id: "u-admin", canManageCalendar: true });
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-1");
    expect(res.success).toBe(true);
    expect(mockProcessRegistration).toHaveBeenCalledTimes(1);
  });

  it("raid officiel : un administrateur peut aussi inscrire un participant", async () => {
    mockDb.guildEvent.findUnique.mockResolvedValue({
      id: "event-raid",
      guildId: "guild-internal",
      creatorId: "u-captain",
      type: "RAID_OFFICIAL",
      metadata: null,
    });
    mockGetUserContext.mockResolvedValue({ ...CREATOR_CTX, id: "u-admin", canManageCalendar: true });
    const res = await registerMemberByOrganizer("discord-g1", "event-raid", "profile-1");
    expect(res.success).toBe(true);
    expect(mockProcessRegistration).toHaveBeenCalledTimes(1);
  });

  it("refuse un miroir agenda (lecture seule)", async () => {
    mockDb.guildEvent.findUnique.mockResolvedValue({
      id: "event-mirror",
      guildId: "guild-internal",
      creatorId: "u-creator",
      type: "DUNGEON_FARM",
      metadata: { source: { kind: "DJ", djPostId: "post-1" } },
    });
    const res = await registerMemberByOrganizer("discord-g1", "event-mirror", "profile-1");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/miroir/i);
    expect(mockProcessRegistration).not.toHaveBeenCalled();
  });

  it("refuse une cible absente de la guilde", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue(null);
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-autre");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/introuvable/i);
    expect(mockProcessRegistration).not.toHaveBeenCalled();
  });

  it("retourne un refus propre quand le quota est dépassé", async () => {
    mockRateLimit.mockResolvedValue({ success: false });
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-1");
    expect(res).toEqual(expect.objectContaining({ success: false, code: "RATE_LIMITED" }));
    expect(mockProcessRegistration).not.toHaveBeenCalled();
  });

  it("transmet la classe choisie à processRegistration (qui la revalide contre le roster)", async () => {
    const res = await registerMemberByOrganizer("discord-g1", "event-1", "profile-1", { classe: "Iop" });
    expect(res.success).toBe(true);
    expect(mockProcessRegistration).toHaveBeenCalledWith("discord-g1", "event-1", "user-target", { classe: "Iop" });
  });
});

describe("createCalendarEvent — inscrire des membres pendant la création", () => {
  beforeEach(() => {
    mockGetUserContext.mockResolvedValue({ ...CREATOR_CTX, canManageCalendar: true });
  });

  it("ajoute les membres sélectionnés (REGISTERED puis RESERVE selon la capacité) et notifie", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([
      { id: "profile-a", userId: "u-a", discordNickname: "Alpha", pseudoDofus: "Alpha", user: { image: null } },
      { id: "profile-b", userId: "u-b", discordNickname: "Beta", pseudoDofus: "Beta", user: { image: null } },
      { id: "profile-c", userId: "u-c", discordNickname: "Gamma", pseudoDofus: "Gamma", user: { image: null } },
    ]);
    const res = await createCalendarEvent("discord-g1", {
      title: "Sortie test",
      type: "EVENT_GUILD",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      maxParticipants: 2,
      publishOnDiscord: false,
      memberProfileIds: ["profile-c", "profile-a", "profile-b"],
    } as any);
    expect(res.success, (res as { error?: string }).error).toBe(true);
    const events = mockDb.eventParticipant.create.mock.calls.map((call) => call[0].data);
    expect(events).toEqual([
      expect.objectContaining({ userId: "u-creator", status: "REGISTERED", position: 1 }),
      expect.objectContaining({ userId: "u-c", status: "REGISTERED", position: 2 }),
      expect.objectContaining({ userId: "u-a", status: "RESERVE", position: 3 }),
      expect.objectContaining({ userId: "u-b", status: "RESERVE", position: 4 }),
    ]);
    expect(mockCreateNotification).toHaveBeenCalledTimes(3);
    expect(mockCreateNotification).toHaveBeenCalledWith(
      "u-c",
      "SYSTEM_INFO",
      expect.stringContaining("événement"),
      expect.stringContaining("Sortie test"),
      "/dashboard/discord-g1/calendar",
      "discord-g1",
      "EVENT"
    );
  });

  it("refuse un profil cible absent de la guilde avant de créer l'événement", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([]);
    const res = await createCalendarEvent("discord-g1", {
      title: "Sortie test",
      type: "EVENT_GUILD",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      publishOnDiscord: false,
      memberProfileIds: ["profile-inconnu"],
    } as any);
    expect(res.success).toBe(false);
    expect(mockDb.guildEvent.create).not.toHaveBeenCalled();
  });

  it("inscrit les membres pré-inscrits avec la classe choisie (et refuse une classe non possédée)", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([
      {
        id: "profile-a", userId: "u-a", discordNickname: "Alpha", pseudoDofus: "Alpha",
        classe: "Cra", altPseudos: [{ pseudo: "Mule", classe: "Iop" }], notificationPrefs: {},
      },
    ]);
    const ok = await createCalendarEvent("discord-g1", {
      title: "Sortie classe",
      type: "EVENT_GUILD",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      publishOnDiscord: false,
      memberProfileIds: ["profile-a"],
      memberClasses: { "profile-a": "Iop" },
    } as any);
    expect(ok.success, (ok as { error?: string }).error).toBe(true);
    const participants = mockDb.eventParticipant.create.mock.calls.map((call) => call[0].data);
    expect(participants).toEqual([
      expect.objectContaining({ userId: "u-creator", position: 1 }),
      expect.objectContaining({ userId: "u-a", status: "REGISTERED", position: 2, classe: "Iop" }),
    ]);

    mockDb.eventParticipant.create.mockClear();
    mockDb.guildEvent.create.mockClear();
    const bad = await createCalendarEvent("discord-g1", {
      title: "Sortie classe refusée",
      type: "EVENT_GUILD",
      startDate: new Date(Date.now() + 86_400_000),
      endDate: new Date(Date.now() + 90_000_000),
      publishOnDiscord: false,
      memberProfileIds: ["profile-a"],
      memberClasses: { "profile-a": "Enutrof" },
    } as any);
    expect(bad.success).toBe(false);
    expect(mockDb.guildEvent.create).not.toHaveBeenCalled();
  });
});

describe("getCalendarGuildMembersForRegistration", () => {
  it("liste les membres actifs de la guilde pour le sélecteur", async () => {
    const res = await getCalendarGuildMembersForRegistration("discord-g1");
    expect(res.success).toBe(true);
    expect(res.data).toEqual([
      expect.objectContaining({ id: "profile-1", userId: "user-1", name: "Pseudo", classes: ["Cra", "Iop"] }),
    ]);
  });

  it("refuse sans accès calendrier", async () => {
    mockGetUserContext.mockResolvedValue({ ...CREATOR_CTX, canViewCalendar: false });
    const res = await getCalendarGuildMembersForRegistration("discord-g1");
    expect(res.success).toBe(false);
    expect(mockDb.userProfile.findMany).not.toHaveBeenCalled();
  });
});
