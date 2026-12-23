/**
 * Présence WebSocket — comportement réel des handlers (Redis et Prisma simulés).
 *
 * On vérifie que :
 *   1. un heartbeat qui change de personnage retire l'ancienne entrée Redis ;
 *   2. un heartbeat qui change de surface (dashboard → overlay) retire l'ancienne ;
 *   3. le départ d'un onglet ne retire pas la présence tant qu'un autre socket du même
 *      personnage et de la même surface reste ouvert.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const store = new Set<string>();
vi.mock("@/lib/redis", () => ({
  redis: {
    smembers: vi.fn(async () => [...store]),
    sadd: vi.fn(async (_key: string, ...items: string[]) => {
      for (const item of items) store.add(item);
      return items.length;
    }),
    srem: vi.fn(async (_key: string, ...items: string[]) => {
      for (const item of items) store.delete(item);
      return items.length;
    }),
    expire: vi.fn(async () => true),
  },
}));
vi.mock("@/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({
  db: {
    userProfile: {
      findFirst: vi.fn(async () => ({
        id: "profile-1",
        pseudoDofus: "Wylan",
        discordNickname: "Wylan",
        classe: "iop",
        alignment: null,
        alignmentOrder: null,
        alignmentLevel: 0,
        user: { name: "Wylan", image: null },
      })),
    },
  },
}));

import { createGuidePresence } from "@/server/websocket/guide-presence";

type FakeSocket = {
  id: string;
  data: Record<string, unknown>;
  join: ReturnType<typeof vi.fn>;
  leave: ReturnType<typeof vi.fn>;
  emit: ReturnType<typeof vi.fn>;
};

function fakeSocket(id: string): FakeSocket {
  return {
    id,
    data: { userId: "user-1" },
    join: vi.fn(),
    leave: vi.fn(),
    emit: vi.fn(),
  };
}

function entries(): Array<{ profileId: string; characterSlot: string; surface: string }> {
  return [...store].map((raw) => {
    const parsed = JSON.parse(raw) as { profileId: string; characterSlot?: string; surface?: string };
    return {
      profileId: parsed.profileId,
      characterSlot: parsed.characterSlot ?? "PRINCIPAL",
      surface: parsed.surface ?? "dashboard",
    };
  });
}

function makePresence() {
  const subClient = {
    psubscribe: vi.fn((_pattern: string, cb?: (err: Error | null) => void) => cb?.(null)),
    on: vi.fn(),
  };
  const io = { to: vi.fn(() => ({ emit: vi.fn() })) };
  const presence = createGuidePresence({
    io: io as never,
    subClient: subClient as never,
    wsAuthEnabled: true,
    isMemberOfGuild: async () => true,
  });
  return presence;
}

describe("guide-presence — handlers (comportement)", () => {
  beforeEach(() => {
    store.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("un heartbeat sur une autre mule retire l'ancien personnage et garde le nouveau", async () => {
    const presence = makePresence();
    const socket = fakeSocket("s1");
    await presence.handleJoin(socket as never, {
      guildId: "g1",
      guideSlug: "rush-sylvestre",
      milestoneId: "ms-1",
      characterSlot: "PRINCIPAL",
      surface: "dashboard",
    });
    expect(entries()).toEqual([
      { profileId: "profile-1", characterSlot: "PRINCIPAL", surface: "dashboard" },
    ]);

    await presence.handleHeartbeat(socket as never, {
      guildId: "g1",
      guideSlug: "rush-sylvestre",
      milestoneId: "ms-1",
      characterSlot: "Ikheliwa",
      surface: "dashboard",
    });
    expect(entries()).toEqual([
      { profileId: "profile-1", characterSlot: "Ikheliwa", surface: "dashboard" },
    ]);
  });

  it("un heartbeat sur une autre surface retire l'ancienne entrée (dashboard → overlay)", async () => {
    const presence = makePresence();
    const socket = fakeSocket("s1");
    await presence.handleJoin(socket as never, {
      guildId: "g1",
      guideSlug: "rush-sylvestre",
      milestoneId: "ms-1",
      characterSlot: "PRINCIPAL",
      surface: "dashboard",
    });
    await presence.handleHeartbeat(socket as never, {
      guildId: "g1",
      guideSlug: "rush-sylvestre",
      milestoneId: "ms-1",
      characterSlot: "PRINCIPAL",
      surface: "overlay",
    });
    expect(entries()).toEqual([
      { profileId: "profile-1", characterSlot: "PRINCIPAL", surface: "overlay" },
    ]);
  });

  it("deux onglets du même personnage : le premier départ ne coupe pas la présence", async () => {
    const presence = makePresence();
    const s1 = fakeSocket("s1");
    const s2 = fakeSocket("s2");
    const joinData = {
      guildId: "g1",
      guideSlug: "rush-sylvestre",
      milestoneId: "ms-1",
      characterSlot: "PRINCIPAL",
      surface: "dashboard",
    };
    await presence.handleJoin(s1 as never, joinData);
    await presence.handleJoin(s2 as never, joinData);
    await presence.handleLeave(s1 as never, joinData);
    expect(entries().length).toBeGreaterThan(0);
    await presence.handleLeave(s2 as never, joinData);
    expect(entries()).toEqual([]);
  });
});
