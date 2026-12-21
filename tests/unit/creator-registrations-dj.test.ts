import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockRateLimit, mockGetUserContext, mockCreateNotification, mockSyncMirror, mockUpdateEmbed } =
  vi.hoisted(() => ({
    mockDb: {
      guildConfig: { findUnique: vi.fn() },
      userProfile: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
      djSearchPost: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn() },
      djSearchParticipant: { create: vi.fn() },
      dungeon: { findMany: vi.fn() },
      $transaction: vi.fn(),
    },
    mockRateLimit: vi.fn(),
    mockGetUserContext: vi.fn(),
    mockCreateNotification: vi.fn(),
    mockSyncMirror: vi.fn(),
    mockUpdateEmbed: vi.fn(),
  }));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mockRateLimit }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/lib/redis", () => ({ redis: { publish: vi.fn() } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/discord", () => ({
  deleteChannelMessage: vi.fn(),
  fetchChannel: vi.fn(),
  postChannelMessage: vi.fn(),
  createForumThread: vi.fn(),
  patchChannelMessage: vi.fn(),
  updateForumThreadName: vi.fn(),
}));
vi.mock("@/server/agenda-mirror-sync", () => ({ syncDjMirror: mockSyncMirror }));
vi.mock("@/server/actions/notification-actions", () => ({ createNotification: mockCreateNotification }));

import { addDjParticipantByCreator, createDjPost, createDjPosts } from "@/server/actions/dungeon-finder-actions";

const OWNER_CTX = {
  id: "user-owner",
  name: "Chef",
  profileId: "profile-owner",
  isAdmin: false,
  canViewFinder: true,
  isAuthenticated: true,
};

function simplePost(overrides: Record<string, unknown> = {}) {
  return {
    id: "post-1",
    guildId: "guild-internal",
    profileId: "profile-owner",
    status: "OPEN",
    maxMembers: 4,
    dungeonsJson: null,
    mode: "DONJON",
    questName: "Donjon X",
    dungeon: null,
    profile: { userId: "user-owner" },
    participants: [],
    ...overrides,
  };
}

function multiPost(participants: unknown[] = []) {
  return simplePost({
    dungeonsJson: [
      { dungeonId: "a", name: "Donjon A", bossName: "Boss A", level: 1, imageUrl: null, maxMembers: 2 },
      { dungeonId: "b", name: "Donjon B", bossName: "Boss B", level: 1, imageUrl: null, maxMembers: 4 },
    ],
    participants,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUserContext.mockResolvedValue(OWNER_CTX);
  mockRateLimit.mockResolvedValue({ success: true });
  mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal" });
  mockDb.userProfile.findFirst.mockResolvedValue({
    id: "profile-target",
    userId: "user-target",
    notificationPrefs: {},
  });
  mockDb.djSearchPost.findUnique.mockResolvedValue(simplePost());
  mockDb.djSearchPost.update.mockResolvedValue({});
  mockDb.djSearchPost.count.mockResolvedValue(0);
  mockDb.djSearchPost.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    id: "post-new",
    ...data,
    profile: { userId: "user-owner" },
    dungeon: null,
    defi: null,
    titan: null,
  }));
  mockDb.userProfile.findUnique.mockResolvedValue(null);
  mockDb.userProfile.findMany.mockResolvedValue([]);
  mockDb.djSearchParticipant.create.mockResolvedValue({});
  mockDb.dungeon.findMany.mockResolvedValue([]);
  mockDb.$transaction.mockImplementation(async (callback: (tx: typeof mockDb) => unknown) => callback(mockDb));
  mockCreateNotification.mockResolvedValue({});
  mockSyncMirror.mockResolvedValue(undefined);
  mockUpdateEmbed.mockResolvedValue(undefined);
});

describe("addDjParticipantByCreator — inscription par le créateur/admin", () => {
  it("le créateur inscrit un membre d'office (statut ACCEPTED, capacité respectée)", async () => {
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res.success).toBe(true);
    expect(mockDb.djSearchParticipant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        postId: "post-1",
        profileId: "profile-target",
        userId: "user-target",
        status: "ACCEPTED",
        dungeonIndex: null,
      }),
    });
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(mockCreateNotification).toHaveBeenCalledWith(
      "user-target",
      "SYSTEM_INFO",
      expect.stringContaining("DJ"),
      expect.stringContaining("groupe"),
      "/dashboard/guild-1/donjons-et-quetes",
      "guild-1",
      undefined,
      null,
      "DUNGEON"
    );
    expect(mockSyncMirror).toHaveBeenCalledWith("guild-1", "post-1");
  });

  it("un groupe plein envoie le membre ajouté en file d'attente (PENDING)", async () => {
    mockDb.djSearchPost.findUnique.mockResolvedValue(
      simplePost({
        participants: [
          { id: "p1", profileId: "a", status: "ACCEPTED", dungeonIndex: null },
          { id: "p2", profileId: "b", status: "ACCEPTED", dungeonIndex: null },
          { id: "p3", profileId: "c", status: "ACCEPTED", dungeonIndex: null },
        ],
      })
    );
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res.success).toBe(true);
    expect((res as any).data?.waitlisted).toBe(true);
    expect(mockDb.djSearchParticipant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ status: "PENDING" }),
    });
  });

  it("refuse un appelant qui n'est ni le créateur ni administrateur", async () => {
    mockGetUserContext.mockResolvedValue({ ...OWNER_CTX, id: "user-other", profileId: "profile-other" });
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/créateur|administrateur/i);
    expect(mockDb.djSearchParticipant.create).not.toHaveBeenCalled();
  });

  it("un administrateur peut inscrire un membre", async () => {
    mockGetUserContext.mockResolvedValue({ ...OWNER_CTX, id: "user-admin", profileId: "profile-admin", isAdmin: true });
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res.success).toBe(true);
    expect(mockDb.djSearchParticipant.create).toHaveBeenCalledTimes(1);
  });

  it("refuse une cible hors de la guilde du post (isolation)", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue(null);
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-autre-guilde");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/introuvable/i);
    expect(mockDb.djSearchParticipant.create).not.toHaveBeenCalled();
  });

  it("refuse un post d'une autre guilde (isolation tenant)", async () => {
    mockDb.djSearchPost.findUnique.mockResolvedValue(simplePost({ guildId: "guild-other" }));
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res.success).toBe(false);
    expect(mockDb.djSearchParticipant.create).not.toHaveBeenCalled();
  });

  it("multi-donjons : exige au moins un donjon puis inscrit sur l'index choisi", async () => {
    mockDb.djSearchPost.findUnique.mockResolvedValue(multiPost());
    const missing = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(missing.success).toBe(false);
    expect(String(missing.error)).toMatch(/donjon/i);
    expect(mockDb.djSearchParticipant.create).not.toHaveBeenCalled();

    const ok = await addDjParticipantByCreator("guild-1", "post-1", "profile-target", { dungeonIndexes: [1] });
    expect(ok.success).toBe(true);
    expect(mockDb.djSearchParticipant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ dungeonIndex: 1, status: "ACCEPTED" }),
    });
  });

  it("retourne un refus propre quand le quota est dépassé", async () => {
    mockRateLimit.mockResolvedValue({ success: false });
    const res = await addDjParticipantByCreator("guild-1", "post-1", "profile-target");
    expect(res).toEqual(expect.objectContaining({ success: false, code: "RATE_LIMITED" }));
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it("enregistre la classe choisie parmi le roster de la cible et refuse une classe non possédée", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue({
      id: "profile-target",
      userId: "user-target",
      pseudoDofus: "Cible",
      classe: "Cra",
      altPseudos: [{ pseudo: "Mule", classe: "Iop" }],
      notificationPrefs: {},
    });
    const ok = await addDjParticipantByCreator("guild-1", "post-1", "profile-target", { classe: "Iop" });
    expect(ok.success).toBe(true);
    expect(mockDb.djSearchParticipant.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ profileId: "profile-target", classe: "Iop" }),
    });

    mockDb.djSearchParticipant.create.mockClear();
    const bad = await addDjParticipantByCreator("guild-1", "post-1", "profile-target", { classe: "Enutrof" });
    expect(bad.success).toBe(false);
    expect(String(bad.error)).toMatch(/possèdes pas la classe/i);
    expect(mockDb.djSearchParticipant.create).not.toHaveBeenCalled();
  });
});

describe("création d'un post DJ avec membres pré-inscrits", () => {
  const baseInput = {
    mode: "DONJON" as const,
    dungeonId: "d1",
    questId: null,
    questName: null,
    questUrl: null,
    wantedAchievementIds: [],
    maxMembers: 2,
    message: null,
    targetDate: null,
    requiredClasses: [],
    isDiscordPublished: false,
    mentionRoleIds: [],
  };

  beforeEach(() => {
    mockDb.djSearchPost.count.mockResolvedValue(0);
    mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal", djPingRoleIds: [] });
    mockDb.userProfile.findMany.mockResolvedValue([
      { id: "p1", userId: "u1", discordNickname: "Un", pseudoDofus: "Dofus 1", dofusPseudo: null, classe: null, notificationPrefs: {} },
      { id: "p2", userId: "u2", discordNickname: "Deux", pseudoDofus: "Dofus 2", dofusPseudo: null, classe: null, notificationPrefs: {} },
    ]);
  });

  it("inscrit les membres choisis : ACCEPTED puis PENDING et post simple FULL", async () => {
    const res = await createDjPost("guild-1", {
      ...baseInput,
      memberProfileIds: ["p1", "p2"],
    } as any);
    expect(res.success).toBe(true);
    const created = mockDb.djSearchParticipant.create.mock.calls.map((call) => call[0].data);
    expect(created).toEqual([
      expect.objectContaining({ profileId: "p1", userId: "u1", status: "ACCEPTED", dungeonIndex: null }),
      expect.objectContaining({ profileId: "p2", userId: "u2", status: "PENDING", dungeonIndex: null }),
    ]);
    expect(mockDb.djSearchPost.update).toHaveBeenCalledWith({
      where: { id: "post-new" },
      data: { status: "FULL" },
    });
    expect(mockCreateNotification).toHaveBeenCalledTimes(2);
  });

  it("refuse avant création si un membre sélectionné n'est pas actif dans la guilde", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([]);
    const res = await createDjPost("guild-1", {
      ...baseInput,
      memberProfileIds: ["p-inconnu"],
    } as any);
    expect(res.success).toBe(false);
    expect(mockDb.djSearchPost.create).not.toHaveBeenCalled();
  });

  it("inscrit les membres pré-inscrits avec la classe choisie (et refuse une classe non possédée)", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([
      {
        id: "p1", userId: "u1", discordNickname: "Un", pseudoDofus: "Dofus 1", dofusPseudo: null,
        classe: "Cra", altPseudos: [{ pseudo: "Mule", classe: "Iop" }], notificationPrefs: {},
      },
      { id: "p2", userId: "u2", discordNickname: "Deux", pseudoDofus: "Dofus 2", dofusPseudo: null, classe: null, altPseudos: [], notificationPrefs: {} },
    ]);
    const ok = await createDjPost("guild-1", {
      ...baseInput,
      memberProfileIds: ["p1", "p2"],
      memberClasses: { p1: "Iop" },
    } as any);
    expect(ok.success).toBe(true);
    const created = mockDb.djSearchParticipant.create.mock.calls.map((call) => call[0].data);
    expect(created).toEqual([
      expect.objectContaining({ profileId: "p1", classe: "Iop" }),
      expect.objectContaining({ profileId: "p2", classe: null }),
    ]);

    mockDb.djSearchParticipant.create.mockClear();
    mockDb.djSearchPost.create.mockClear();
    const bad = await createDjPost("guild-1", {
      ...baseInput,
      memberProfileIds: ["p1"],
      memberClasses: { p1: "Enutrof" },
    } as any);
    expect(bad.success).toBe(false);
    expect(mockDb.djSearchPost.create).not.toHaveBeenCalled();
  });

  it("post multi : inscrit les membres sélectionnés par donjon", async () => {
    mockDb.dungeon.findMany.mockResolvedValue([
      { id: "d1", name: "Donjon 1", bossName: "B1", level: 10, imageUrl: null, achievements: [] },
      { id: "d2", name: "Donjon 2", bossName: "B2", level: 20, imageUrl: null, achievements: [] },
    ]);
    const res = await createDjPosts("guild-1", {
      posts: [
        { dungeonId: "d1", wantedAchievementIds: [], message: null, targetDate: null, maxMembers: 2, requiredClasses: [], memberProfileIds: ["p1"] },
        { dungeonId: "d2", wantedAchievementIds: [], message: null, targetDate: null, maxMembers: 4, requiredClasses: [], memberProfileIds: ["p1", "p2"] },
      ],
      maxMembers: 4,
      requiredClasses: [],
      isDiscordPublished: false,
      mentionRoleIds: [],
    } as any);
    expect(res.success).toBe(true);
    const created = mockDb.djSearchParticipant.create.mock.calls.map((call) => call[0].data);
    expect(created).toEqual([
      expect.objectContaining({ profileId: "p1", status: "ACCEPTED", dungeonIndex: 0 }),
      expect.objectContaining({ profileId: "p1", status: "ACCEPTED", dungeonIndex: 1 }),
      expect.objectContaining({ profileId: "p2", status: "ACCEPTED", dungeonIndex: 1 }),
    ]);
  });
});
