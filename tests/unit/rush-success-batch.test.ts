import { readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  db: {
    optimizedGuide: { findUnique: vi.fn() },
    guideMilestone: { findMany: vi.fn() },
    dungeon: { findMany: vi.fn() },
    playerGuideProgress: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    playerGuideDungeonState: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },
    playerGuideResourceCheck: {
      createMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/server/actions/super-admin-actions", () => ({
  isSuperAdmin: vi.fn(),
  canAccessBrick: vi.fn(),
}));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: vi.fn() }));
vi.mock("@/server/actions/audit-actions", () => ({ createGodAuditLog: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn(async () => ({ success: true })) }));
vi.mock("@/lib/guide-realtime", () => ({
  publishGuideEvent: vi.fn(),
  parseStepKey: vi.fn(() => null),
  getCachedGuideProgress: vi.fn(async () => null),
  invalidateGuideProgressCache: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import {
  planSuccessMilestoneBatch,
  type RushBatchGuide,
} from "@/lib/rush-success-batch";
import { db } from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { invalidateGuideProgressCache, publishGuideEvent } from "@/lib/guide-realtime";
import { revalidatePath } from "next/cache";
import { validateSuccessMilestones } from "@/server/actions/optimized-guide-actions";

const NOW = new Date("2026-12-16T12:00:00.000Z");

function sequence(
  id: string,
  overrides: Partial<RushBatchGuide["milestones"][number]["sequences"][number]> = {}
) {
  return {
    id,
    subGuideName: `Quête ${id}`,
    subGuideRef: id,
    order: 0,
    activityTags: [] as unknown,
    questDbIds: [] as number[],
    alignReq: null,
    alignOrderCode: null,
    alignLevelReq: null,
    dungeonId: null,
    dungeonIds: [] as string[],
    dungeonOptionalIds: [] as string[],
    dungeon: null,
    ...overrides,
  };
}

const GUIDE: RushBatchGuide = {
  id: "guide-1",
  slug: "rush-sylvestre",
  milestones: [
    {
      id: "ms-a",
      title: "Bloc A",
      type: "QUETE_SERIE",
      sequences: [sequence("s-a", { questDbIds: [1] })],
    },
    {
      id: "ms-b",
      title: "Bloc B",
      type: "QUETE_SERIE",
      sequences: [
        sequence("s-b", {
          questDbIds: [2],
          activityTags: [
            { type: "prereq_text", id: "s-a", name: "Quête s-a" },
            { type: "item", id: "100", name: "Chanvre" },
          ],
          dungeonIds: ["d1"],
          dungeon: { id: "d1", name: "Donjon 1", slug: "donjon-1", bossName: null },
        }),
      ],
    },
  ],
};

const DUNGEON_SEQUENCES = new Map([
  [
    "s-a",
    {
      id: "s-a",
      sequence: {
        dungeons: [],
        activityTags: [],
      } as never,
    },
  ],
  [
    "s-b",
    {
      id: "s-b",
      sequence: {
        dungeons: [
          { id: "d1", name: "Donjon 1", slug: "donjon-1", bossName: null, isOptional: false },
        ],
        activityTags: [],
      } as never,
    },
  ],
]);

describe("planSuccessMilestoneBatch — règle pure", () => {
  it("valide plusieurs blocs en une passe : cascade, donjons, ressources et événements", () => {
    const plan = planSuccessMilestoneBatch({
      guide: GUIDE,
      progress: { byMilestone: new Map(), doneDungeonKeys: new Set() },
      writes: [
        { milestoneId: "ms-a", scopeSequenceIds: ["s-a"] },
        { milestoneId: "ms-b", scopeSequenceIds: ["s-b"] },
      ],
      dungeonSequences: DUNGEON_SEQUENCES,
      now: NOW,
    });

    // Un seul état final par bloc touché (pas de doublon d'upsert).
    expect(plan.progressUpserts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          milestoneId: "ms-a",
          completedSteps: ["s-a"],
          isCompleted: true,
          completedAt: NOW,
        }),
        expect.objectContaining({
          milestoneId: "ms-b",
          completedSteps: ["s-b"],
          isCompleted: true,
          completedAt: NOW,
        }),
      ])
    );
    expect(plan.progressUpserts).toHaveLength(2);
    // Les séquences réellement validées sont rangées sous leur bloc propriétaire.
    expect(plan.updates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ milestoneId: "ms-a", sequenceIds: ["s-a"] }),
        expect.objectContaining({ milestoneId: "ms-b", sequenceIds: ["s-b"] }),
      ])
    );
    // Le donjon requis de s-b est coché, la ressource de la quête aussi.
    expect(plan.dungeonChecks).toEqual([{ sequenceId: "s-b", dungeonKey: "d1" }]);
    expect(plan.resourceKeys).toEqual(["id:100|chanvre"]);
    // Un événement par bloc cible nouvellement complété.
    expect(plan.completedMilestones.map((entry) => entry.milestoneId)).toEqual([
      "ms-a",
      "ms-b",
    ]);
  });

  it("la cascade inter-blocs d'une écriture est visible par l'écriture suivante", () => {
    const guide: RushBatchGuide = {
      id: "guide-1",
      slug: "rush-sylvestre",
      milestones: [
        {
          id: "ms-a",
          title: "Bloc A",
          type: "QUETE_SERIE",
          sequences: [sequence("s-a", { questDbIds: [1] })],
        },
        {
          id: "ms-b",
          title: "Bloc B",
          type: "QUETE_SERIE",
          sequences: [sequence("s-b", { questDbIds: [2] })],
        },
        {
          id: "ms-c",
          title: "Bloc C",
          type: "QUETE_SERIE",
          sequences: [
            sequence("s-c", {
              questDbIds: [3],
              activityTags: [{ type: "prereq_text", id: "s-a", name: "Quête s-a" }],
            }),
          ],
        },
      ],
    };
    const dungeons = new Map([
      ["s-a", { id: "s-a", sequence: { dungeons: [], activityTags: [] } as never }],
      ["s-b", { id: "s-b", sequence: { dungeons: [], activityTags: [] } as never }],
      ["s-c", { id: "s-c", sequence: { dungeons: [], activityTags: [] } as never }],
    ]);

    const plan = planSuccessMilestoneBatch({
      guide,
      progress: { byMilestone: new Map(), doneDungeonKeys: new Set() },
      writes: [
        // Valider ms-c coche s-a par cascade dans ms-a.
        { milestoneId: "ms-c", scopeSequenceIds: ["s-c"] },
        // Puis valider ms-b (indépendant) : il ne doit pas écraser l'état de ms-a.
        { milestoneId: "ms-b", scopeSequenceIds: ["s-b"] },
      ],
      dungeonSequences: dungeons,
      now: NOW,
    });

    const upserts = new Map(plan.progressUpserts.map((row) => [row.milestoneId, row]));
    expect(upserts.get("ms-a")?.completedSteps).toEqual(["s-a"]);
    expect(upserts.get("ms-a")?.isCompleted).toBe(true);
    expect(upserts.get("ms-b")?.completedSteps).toEqual(["s-b"]);
    expect(upserts.get("ms-c")?.completedSteps).toEqual(["s-c"]);
    const updateA = plan.updates.find((entry) => entry.milestoneId === "ms-a");
    expect(updateA?.sequenceIds).toEqual(["s-a"]);
    // L'écriture ms-b ne republie pas l'événement de ms-a.
    expect(plan.completedMilestones.map((entry) => entry.milestoneId)).toEqual([
      "ms-c",
      "ms-b",
    ]);
  });

  it("ne republie pas un bloc déjà complété et respecte les choix exclusifs", () => {
    const guide: RushBatchGuide = {
      id: "guide-1",
      slug: "rush-sylvestre",
      milestones: [
        {
          id: "ms-choice",
          title: "Choix",
          type: "QUETE_SERIE",
          sequences: [
            sequence("v1", { activityTags: [{ type: "choice_group", name: "g1" }] }),
            sequence("v2", { activityTags: [{ type: "choice_group", name: "g1" }] }),
          ],
        },
      ],
    };
    const dungeons = new Map([
      ["v1", { id: "v1", sequence: { dungeons: [], activityTags: [] } as never }],
      ["v2", { id: "v2", sequence: { dungeons: [], activityTags: [] } as never }],
    ]);
    const plan = planSuccessMilestoneBatch({
      guide,
      progress: {
        byMilestone: new Map([
          [
            "ms-choice",
            {
              completedSteps: ["v1"],
              isCompleted: true,
              completedAt: NOW,
            },
          ],
        ]),
        doneDungeonKeys: new Set(),
      },
      writes: [{ milestoneId: "ms-choice", scopeSequenceIds: ["v1", "v2"] }],
      dungeonSequences: dungeons,
      now: NOW,
    });
    expect(plan.progressUpserts[0]?.completedSteps).toEqual(["v1"]);
    expect(plan.progressUpserts[0]?.completedAt).toEqual(NOW);
    expect(plan.completedMilestones).toEqual([]);
  });
});

// ─── Action serveur ──────────────────────────────────────────────────────────

const mockDb = db as unknown as {
  optimizedGuide: { findUnique: ReturnType<typeof vi.fn> };
  guideMilestone: { findMany: ReturnType<typeof vi.fn> };
  dungeon: { findMany: ReturnType<typeof vi.fn> };
  playerGuideProgress: {
    findMany: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
  };
  playerGuideDungeonState: {
    findMany: ReturnType<typeof vi.fn>;
    createMany: ReturnType<typeof vi.fn>;
    updateMany: ReturnType<typeof vi.fn>;
  };
  playerGuideResourceCheck: { createMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};
const mockRateLimit = rateLimit as unknown as ReturnType<typeof vi.fn>;
const mockGetUserContext = getUserContext as unknown as ReturnType<typeof vi.fn>;
const mockPublish = publishGuideEvent as unknown as ReturnType<typeof vi.fn>;
const mockInvalidate = invalidateGuideProgressCache as unknown as ReturnType<typeof vi.fn>;
const mockRevalidate = revalidatePath as unknown as ReturnType<typeof vi.fn>;

function resetServerMocks() {
  vi.clearAllMocks();
  mockGetUserContext.mockResolvedValue({
    isAuthenticated: true,
    profileId: "profile-1",
    name: "Membre Test",
  });
  mockRateLimit.mockResolvedValue({ success: true });
  mockDb.guideMilestone.findMany.mockResolvedValue([
    { id: "ms-a", title: "Bloc A", guideId: "guide-1" },
    { id: "ms-b", title: "Bloc B", guideId: "guide-1" },
  ]);
  mockDb.optimizedGuide.findUnique.mockResolvedValue(GUIDE);
  mockDb.dungeon.findMany.mockResolvedValue([
    { id: "d1", name: "Donjon 1", slug: "donjon-1", bossName: null },
  ]);
  mockDb.playerGuideProgress.findMany.mockResolvedValue([]);
  mockDb.playerGuideDungeonState.findMany.mockResolvedValue([]);
  mockDb.playerGuideProgress.upsert.mockResolvedValue({});
  mockDb.playerGuideDungeonState.createMany.mockResolvedValue({});
  mockDb.playerGuideDungeonState.updateMany.mockResolvedValue({});
  mockDb.playerGuideResourceCheck.createMany.mockResolvedValue({});
  mockDb.$transaction.mockImplementation(async (callback: (tx: typeof db) => unknown) =>
    callback(db)
  );
}

describe("validateSuccessMilestones — action serveur batch", () => {
  beforeEach(() => resetServerMocks());

  it("charge le guide une seule fois et écrit tout dans une transaction", async () => {
    const result = await validateSuccessMilestones("guild-1", [
      { milestoneId: "ms-a", scopeSequenceIds: ["s-a"] },
      { milestoneId: "ms-b", scopeSequenceIds: ["s-b"] },
    ]);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.updates).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ milestoneId: "ms-a", sequenceIds: ["s-a"] }),
          expect.objectContaining({ milestoneId: "ms-b", sequenceIds: ["s-b"] }),
        ])
      );
    }
    // Un seul chargement du guide, une seule lecture de la progression, une transaction.
    expect(mockDb.optimizedGuide.findUnique).toHaveBeenCalledTimes(1);
    expect(mockDb.playerGuideProgress.findMany).toHaveBeenCalledTimes(1);
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(mockDb.playerGuideProgress.upsert).toHaveBeenCalledTimes(2);
    expect(mockDb.playerGuideDungeonState.createMany).toHaveBeenCalledTimes(1);
    expect(mockDb.playerGuideResourceCheck.createMany).toHaveBeenCalledTimes(1);
    expect(mockPublish).toHaveBeenCalledTimes(2);
    expect(mockInvalidate).toHaveBeenCalledTimes(1);
    expect(mockRevalidate).toHaveBeenCalledWith("/dashboard/guild-1/quetes-dofus/guide/rush-sylvestre");
    // Le quota est débité à hauteur du nombre de blocs validés (même règle que toggle).
    expect(mockRateLimit).toHaveBeenCalledTimes(2);
  });

  it("refuse une entrée invalide sans toucher la base", async () => {
    const result = await validateSuccessMilestones("guild-1", [
      { milestoneId: "", scopeSequenceIds: ["s-a"] },
    ]);
    expect(result.success).toBe(false);
    expect(mockDb.guideMilestone.findMany).not.toHaveBeenCalled();
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it("refuse un jalon inconnu ou hors du même guide", async () => {
    mockDb.guideMilestone.findMany.mockResolvedValue([
      { id: "ms-a", title: "Bloc A", guideId: "guide-1" },
    ]);
    const missing = await validateSuccessMilestones("guild-1", [
      { milestoneId: "ms-a", scopeSequenceIds: ["s-a"] },
      { milestoneId: "ms-inconnu", scopeSequenceIds: ["x"] },
    ]);
    expect(missing.success).toBe(false);
    expect(mockDb.$transaction).not.toHaveBeenCalled();

    mockDb.guideMilestone.findMany.mockResolvedValue([
      { id: "ms-a", title: "Bloc A", guideId: "guide-1" },
      { id: "ms-b", title: "Bloc B", guideId: "guide-2" },
    ]);
    const mixed = await validateSuccessMilestones("guild-1", [
      { milestoneId: "ms-a", scopeSequenceIds: ["s-a"] },
      { milestoneId: "ms-b", scopeSequenceIds: ["s-b"] },
    ]);
    expect(mixed.success).toBe(false);
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it("retourne un refus propre quand le quota est dépassé", async () => {
    mockRateLimit.mockResolvedValue({ success: false });
    const result = await validateSuccessMilestones("guild-1", [
      { milestoneId: "ms-a", scopeSequenceIds: ["s-a"] },
    ]);
    expect(result).toEqual(expect.objectContaining({ success: false, code: "RATE_LIMITED" }));
    expect(mockDb.guideMilestone.findMany).not.toHaveBeenCalled();
  });
});

describe("SuccessChip — branchement batch", () => {
  const CHIP = readFileSync("src/components/dofus-quests/rush/SuccessChip.tsx", "utf8");
  const ACTIONS = readFileSync("src/server/actions/optimized-guide-actions.ts", "utf8");

  it("appelle l'action batch UNE fois au lieu de boucler par bloc", () => {
    expect(CHIP).toContain("validateSuccessMilestones(");
    expect(CHIP).not.toContain("for (const write of validationWrites)");
    expect(ACTIONS).toContain("export async function validateSuccessMilestones");
  });
});
