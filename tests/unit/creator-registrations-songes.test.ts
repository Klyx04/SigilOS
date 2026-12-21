import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb, mockRateLimit, mockGetUserContext, mockCreateNotification, mockSyncMirror, mockUpdateEmbed } =
  vi.hoisted(() => ({
    mockDb: {
      guildConfig: { findUnique: vi.fn() },
      dreamRun: { findFirst: vi.fn(), create: vi.fn() },
      userProfile: { findFirst: vi.fn(), findMany: vi.fn() },
      dreamRunMember: { create: vi.fn() },
      dreamWaitlist: { create: vi.fn() },
      dreamJoinRequest: { deleteMany: vi.fn(), create: vi.fn(), upsert: vi.fn() },
    },
    mockRateLimit: vi.fn(),
    mockGetUserContext: vi.fn(),
    mockCreateNotification: vi.fn(),
    mockSyncMirror: vi.fn(),
    mockUpdateEmbed: vi.fn(),
  }));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mockRateLimit }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mockGetUserContext }));
vi.mock("@/server/actions/notification-actions", () => ({ createNotification: mockCreateNotification }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/songes-service", () => ({ updateDiscordRunEmbed: mockUpdateEmbed }));
vi.mock("@/server/agenda-mirror-sync", () => ({ syncSongesMirror: mockSyncMirror }));

import { addDreamRunMemberByLeader, createDreamRun } from "@/server/actions/songes/dream-run-actions";

const LEADER_CTX = {
  id: "user-leader",
  isAuthenticated: true,
  isMember: true,
  isAdmin: false,
  canViewSonges: true,
  canJoinSonges: true,
};

function run(overrides: Record<string, unknown> = {}) {
  return {
    id: "run-1",
    guildId: "discord-g1",
    leaderId: "user-leader",
    status: "RECRUITING",
    difficulty: "REVE_I",
    members: [{ id: "m1", runId: "run-1", userId: "user-leader", slot: 1 }],
    waitlist: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetUserContext.mockResolvedValue(LEADER_CTX);
  mockRateLimit.mockResolvedValue({ success: true });
  mockDb.guildConfig.findUnique.mockResolvedValue({ id: "guild-internal" });
  mockDb.dreamRun.findFirst.mockResolvedValue(run());
  mockDb.dreamRun.create.mockResolvedValue({ id: "run-new" });
  mockDb.userProfile.findFirst.mockResolvedValue({ id: "profile-target", userId: "user-target", discordNickname: "Pseudo" });
  mockDb.userProfile.findMany.mockResolvedValue([]);
  mockDb.dreamRunMember.create.mockResolvedValue({});
  mockDb.dreamWaitlist.create.mockResolvedValue({});
  mockDb.dreamJoinRequest.deleteMany.mockResolvedValue({ count: 0 });
  mockDb.dreamJoinRequest.create.mockResolvedValue({});
  mockDb.dreamJoinRequest.upsert.mockResolvedValue({});
  mockCreateNotification.mockResolvedValue({});
  mockSyncMirror.mockResolvedValue(undefined);
  mockUpdateEmbed.mockResolvedValue(undefined);
});

describe("addDreamRunMemberByLeader — inscription par le leader/admin", () => {
  it("le leader ajoute un membre dans le premier slot libre", async () => {
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(true);
    expect(mockDb.dreamRunMember.create).toHaveBeenCalledWith({
      data: { runId: "run-1", userId: "user-target", slot: 2 },
    });
    expect(mockDb.dreamWaitlist.create).not.toHaveBeenCalled();
    expect(mockDb.dreamJoinRequest.deleteMany).toHaveBeenCalledWith({
      where: { runId: "run-1", userId: "user-target", status: "PENDING" },
    });
    expect(mockSyncMirror).toHaveBeenCalledWith("discord-g1", "run-1");
    expect(mockUpdateEmbed).toHaveBeenCalledWith("discord-g1", "run-1");
  });

  it("une run pleine (4 slots) place le membre en file d'attente", async () => {
    mockDb.dreamRun.findFirst.mockResolvedValue(
      run({
        members: [
          { id: "m1", userId: "user-leader", slot: 1 },
          { id: "m2", userId: "u2", slot: 2 },
          { id: "m3", userId: "u3", slot: 3 },
          { id: "m4", userId: "u4", slot: 4 },
        ],
        waitlist: [{ id: "w1", userId: "u5", position: 1 }],
      })
    );
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(true);
    expect((res as { waitlisted?: boolean }).waitlisted).toBe(true);
    expect(mockDb.dreamWaitlist.create).toHaveBeenCalledWith({
      data: { runId: "run-1", userId: "user-target", position: 2 },
    });
  });

  it("refuse un membre sans rôle leader ni admin", async () => {
    mockGetUserContext.mockResolvedValue({ ...LEADER_CTX, id: "user-other" });
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/leader|administrateur/i);
    expect(mockDb.dreamRunMember.create).not.toHaveBeenCalled();
  });

  it("un administrateur peut ajouter un membre", async () => {
    mockGetUserContext.mockResolvedValue({ ...LEADER_CTX, id: "user-admin", isAdmin: true });
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(true);
    expect(mockDb.dreamRunMember.create).toHaveBeenCalledTimes(1);
  });

  it("refuse une run non ouverte au recrutement", async () => {
    mockDb.dreamRun.findFirst.mockResolvedValue(run({ status: "COMPLETED" }));
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(false);
    expect(mockDb.dreamRunMember.create).not.toHaveBeenCalled();
  });

  it("refuse une cible absente de la guilde", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue(null);
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-autre");
    expect(res.success).toBe(false);
    expect(String(res.error)).toMatch(/introuvable/i);
    expect(mockDb.dreamRunMember.create).not.toHaveBeenCalled();
  });

  it("refuse une cible déjà membre ou déjà en file", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue({ id: "profile-target", userId: "u2", discordNickname: "Pseudo" });
    mockDb.dreamRun.findFirst.mockResolvedValue(
      run({ members: [{ id: "m1", userId: "user-leader", slot: 1 }, { id: "m2", userId: "u2", slot: 2 }] })
    );
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res.success).toBe(false);
    expect(mockDb.dreamRunMember.create).not.toHaveBeenCalled();
  });

  it("retourne un refus propre quand le quota est dépassé", async () => {
    mockRateLimit.mockResolvedValue({ success: false });
    const res = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target");
    expect(res).toEqual(expect.objectContaining({ success: false, code: "RATE_LIMITED" }));
    expect(mockDb.dreamRun.findFirst).not.toHaveBeenCalled();
  });

  it("enregistre la classe choisie dans une demande ACCEPTED et refuse une classe non possédée", async () => {
    mockDb.userProfile.findFirst.mockResolvedValue({
      id: "profile-target", userId: "user-target", pseudoDofus: "Cible",
      classe: "Cra", altPseudos: [{ pseudo: "Mule", classe: "Iop" }], notificationPrefs: {},
    });
    const ok = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target", "Iop");
    expect(ok.success).toBe(true);
    expect(mockDb.dreamJoinRequest.upsert).toHaveBeenCalledWith({
      where: { runId_userId: { runId: "run-1", userId: "user-target" } },
      create: expect.objectContaining({ runId: "run-1", userId: "user-target", classe: "Iop", status: "ACCEPTED" }),
      update: expect.objectContaining({ classe: "Iop", status: "ACCEPTED" }),
    });

    mockDb.dreamRunMember.create.mockClear();
    const bad = await addDreamRunMemberByLeader("discord-g1", "run-1", "profile-target", "Enutrof");
    expect(bad.success).toBe(false);
    expect(String(bad.error)).toMatch(/possèdes pas la classe/i);
    expect(mockDb.dreamRunMember.create).not.toHaveBeenCalled();
  });
});

describe("createDreamRun — inscrire des membres pendant la création", () => {
  beforeEach(() => {
    mockDb.dreamRun.findFirst.mockResolvedValue(null);
    mockDb.userProfile.findFirst.mockResolvedValue({ pseudoDofus: "Chef", classe: null, altPseudos: [] });
    mockDb.userProfile.findMany.mockResolvedValue([
      { id: "p1", userId: "u1", discordNickname: "Un", pseudoDofus: "D1", notificationPrefs: {} },
      { id: "p2", userId: "u2", discordNickname: "Deux", pseudoDofus: "D2", notificationPrefs: {} },
      { id: "p3", userId: "u3", discordNickname: "Trois", pseudoDofus: "D3", notificationPrefs: {} },
      { id: "p4", userId: "u4", discordNickname: "Quatre", pseudoDofus: "D4", notificationPrefs: {} },
      { id: "p5", userId: "u5", discordNickname: "Cinq", pseudoDofus: "D5", notificationPrefs: {} },
    ]);
  });

  it("remplit les slots 2..4 puis place les suivants en file d'attente et notifie", async () => {
    const res = await createDreamRun("discord-g1", {
      difficulty: "REVE_III",
      objectives: ["FUN"],
      publishToDiscord: false,
      memberProfileIds: ["p1", "p2", "p3", "p4", "p5"],
    } as any);
    expect(res.success).toBe(true);
    expect(mockDb.dreamRunMember.create.mock.calls.map((call) => call[0].data)).toEqual([
      { runId: "run-new", userId: "u1", slot: 2 },
      { runId: "run-new", userId: "u2", slot: 3 },
      { runId: "run-new", userId: "u3", slot: 4 },
    ]);
    expect(mockDb.dreamWaitlist.create.mock.calls.map((call) => call[0].data)).toEqual([
      { runId: "run-new", userId: "u4", position: 1 },
      { runId: "run-new", userId: "u5", position: 2 },
    ]);
    expect(mockCreateNotification).toHaveBeenCalledTimes(5);
  });

  it("refuse avant création si un membre sélectionné n'est pas actif dans la guilde", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([]);
    const res = await createDreamRun("discord-g1", {
      difficulty: "REVE_III",
      objectives: ["FUN"],
      publishToDiscord: false,
      memberProfileIds: ["p-inconnu"],
    } as any);
    expect(res.success).toBe(false);
    expect(mockDb.dreamRun.create).not.toHaveBeenCalled();
  });

  it("enregistre la classe choisie des pré-inscrits dans leur demande ACCEPTED (et refuse une classe non possédée)", async () => {
    mockDb.userProfile.findMany.mockResolvedValue([
      {
        id: "p1", userId: "u1", discordNickname: "Un", pseudoDofus: "D1",
        classe: "Cra", altPseudos: [{ pseudo: "Mule", classe: "Iop" }], notificationPrefs: {},
      },
    ]);
    const ok = await createDreamRun("discord-g1", {
      difficulty: "REVE_III",
      objectives: ["FUN"],
      publishToDiscord: false,
      memberProfileIds: ["p1"],
      memberClasses: { p1: "Iop" },
    } as any);
    expect(ok.success).toBe(true);
    expect(mockDb.dreamJoinRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ runId: "run-new", userId: "u1", classe: "Iop", status: "ACCEPTED" }),
    });

    mockDb.dreamJoinRequest.create.mockClear();
    mockDb.dreamRun.create.mockClear();
    const bad = await createDreamRun("discord-g1", {
      difficulty: "REVE_III",
      objectives: ["FUN"],
      publishToDiscord: false,
      memberProfileIds: ["p1"],
      memberClasses: { p1: "Enutrof" },
    } as any);
    expect(bad.success).toBe(false);
    expect(mockDb.dreamRun.create).not.toHaveBeenCalled();
  });
});
