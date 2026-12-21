import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Actions serveur du rush multi-compte — comportement réel (mocks Prisma/session).
 * Gardes attendues : session + appartenance (`isMember`), `guildId` sûr, Zod borné
 * (2–8), sélection filtrée sur les personnages déclarés avec classe, rate limit,
 * écriture ciblée sur le profil issu de la session (aucun id client).
 */

vi.mock("@/lib/prisma", () => ({
  db: {
    userProfile: { findUnique: vi.fn(), update: vi.fn() },
    publicProfile: { update: vi.fn() },
  },
}));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: vi.fn() }));
vi.mock("@/server/public-account", () => ({ getPublicAccount: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: vi.fn() }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { db } from "@/lib/prisma";
import { rateLimit } from "@/lib/ratelimit";
import { getUserContext } from "@/server/actions/user-actions";
import { getPublicAccount } from "@/server/public-account";
import { revalidatePath } from "next/cache";
import {
  clearMyRushMulti,
  saveMyRushMulti,
  switchMyRushMultiActive,
} from "@/server/actions/rush-multi-actions";
import {
  clearPublicRushMulti,
  savePublicRushMulti,
  switchPublicRushMultiActive,
} from "@/server/public-rush-multi";

const DECLARED = {
  pseudoDofus: "Main",
  classe: "iop",
  altPseudos: [
    { pseudo: "MuleA", classe: "cra" },
    { pseudo: "SansClasse", classe: null },
  ],
};

const MULTI_STATE = {
  guideSlug: "rush-sylvestre",
  characterSlots: ["PRINCIPAL", "MuleA"],
  activeSlot: "PRINCIPAL",
  launchedAt: "2026-12-21T10:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getUserContext).mockResolvedValue({
    isAuthenticated: true,
    isMember: true,
    profileId: "profile-1",
  } as never);
  vi.mocked(rateLimit).mockResolvedValue({ success: true } as never);
  vi.mocked(db.userProfile.findUnique).mockImplementation((async (args: any) => {
    if (args?.select?.rushMulti) return { rushMulti: MULTI_STATE };
    return DECLARED;
  }) as never);
  vi.mocked(db.userProfile.update).mockResolvedValue({} as never);
  vi.mocked(db.publicProfile.update).mockResolvedValue({} as never);
});

describe("actions internes — saveMyRushMulti", () => {
  it("refuse un membre non rattaché à la guilde (isMember false), sans écriture", async () => {
    vi.mocked(getUserContext).mockResolvedValue({
      isAuthenticated: true,
      isMember: false,
      profileId: "profile-1",
    } as never);
    const res = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "MuleA"],
    });
    expect(res.success).toBe(false);
    expect(db.userProfile.update).not.toHaveBeenCalled();
  });

  it("rejette un guildId non sûr avant toute lecture", async () => {
    const res = await saveMyRushMulti({
      guildId: "../evil",
      characterSlots: ["PRINCIPAL", "MuleA"],
    });
    expect(res.success).toBe(false);
    expect(getUserContext).not.toHaveBeenCalled();
    expect(db.userProfile.update).not.toHaveBeenCalled();
  });

  it("rejette plus de 8 personnages (Zod)", async () => {
    const res = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8"],
    });
    expect(res.success).toBe(false);
    expect(db.userProfile.update).not.toHaveBeenCalled();
  });

  it("filtre les personnages non déclarés / sans classe et recale l'actif", async () => {
    const res = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "MuleA", "SansClasse", "Inconnu"],
      activeSlot: "SansClasse",
    });
    expect(res.success).toBe(true);
    expect(db.userProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "profile-1" },
        data: expect.objectContaining({
          rushMulti: expect.objectContaining({
            characterSlots: ["PRINCIPAL", "MuleA"],
            activeSlot: "PRINCIPAL",
          }),
        }),
      })
    );
    expect(revalidatePath).toHaveBeenCalledWith(
      "/dashboard/guild-1/quetes-dofus/guide/rush-sylvestre"
    );
  });

  it("refuse sous 2 personnages éligibles et sous rate limit", async () => {
    const tooFew = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "SansClasse"],
    });
    expect(tooFew.success).toBe(false);
    expect(db.userProfile.update).not.toHaveBeenCalled();

    vi.mocked(rateLimit).mockResolvedValue({ success: false } as never);
    const limited = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "MuleA"],
    });
    expect(limited.success).toBe(false);
    expect(db.userProfile.update).not.toHaveBeenCalled();
  });

  it("refuse sans session", async () => {
    vi.mocked(getUserContext).mockResolvedValue({ isAuthenticated: false } as never);
    const res = await saveMyRushMulti({
      guildId: "guild-1",
      characterSlots: ["PRINCIPAL", "MuleA"],
    });
    expect(res.success).toBe(false);
    expect(db.userProfile.findUnique).not.toHaveBeenCalled();
  });
});

describe("actions internes — switchMyRushMultiActive / clearMyRushMulti", () => {
  it("bascule uniquement vers un personnage de la sélection persistée", async () => {
    const ok = await switchMyRushMultiActive({ guildId: "guild-1", slot: "MuleA" });
    expect(ok.success).toBe(true);
    expect(db.userProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "profile-1" },
        data: expect.objectContaining({
          rushMulti: expect.objectContaining({ activeSlot: "MuleA" }),
        }),
      })
    );

    vi.mocked(db.userProfile.update).mockClear();
    const refused = await switchMyRushMultiActive({ guildId: "guild-1", slot: "Inconnu" });
    expect(refused.success).toBe(false);
    expect(db.userProfile.update).not.toHaveBeenCalled();
  });

  it("désactive le multi (rushMulti null) après contrôle session + rate limit", async () => {
    const res = await clearMyRushMulti({ guildId: "guild-1" });
    expect(res.success).toBe(true);
    expect(db.userProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "profile-1" },
        data: expect.objectContaining({ rushMulti: null }),
      })
    );
    expect(revalidatePath).toHaveBeenCalled();
  });
});

describe("actions publiques — compte visiteur issu de la session", () => {
  beforeEach(() => {
    vi.mocked(getPublicAccount).mockResolvedValue({
      userId: "user-1",
      profile: { ...DECLARED, rushMulti: MULTI_STATE },
    } as never);
  });

  it("enregistre la sélection filtrée sur le PublicProfile de la session", async () => {
    const res = await savePublicRushMulti({
      characterSlots: ["PRINCIPAL", "MuleA", "SansClasse", "Inconnu"],
      activeSlot: "MuleA",
    });
    expect(res.success).toBe(true);
    expect(db.publicProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        data: expect.objectContaining({
          rushMulti: expect.objectContaining({
            characterSlots: ["PRINCIPAL", "MuleA"],
            activeSlot: "MuleA",
          }),
        }),
      })
    );
  });

  it("refuse sans compte, sous rate limit ou au-delà de 8 personnages", async () => {
    vi.mocked(getPublicAccount).mockResolvedValue(null as never);
    expect(
      (await savePublicRushMulti({ characterSlots: ["PRINCIPAL", "MuleA"] })).success
    ).toBe(false);
    expect(db.publicProfile.update).not.toHaveBeenCalled();

    vi.mocked(getPublicAccount).mockResolvedValue({
      userId: "user-1",
      profile: { ...DECLARED, rushMulti: MULTI_STATE },
    } as never);
    vi.mocked(rateLimit).mockResolvedValue({ success: false } as never);
    expect(
      (await savePublicRushMulti({ characterSlots: ["PRINCIPAL", "MuleA"] })).success
    ).toBe(false);
    expect(db.publicProfile.update).not.toHaveBeenCalled();

    vi.mocked(rateLimit).mockResolvedValue({ success: true } as never);
    const tooMany = await savePublicRushMulti({
      characterSlots: ["PRINCIPAL", "M1", "M2", "M3", "M4", "M5", "M6", "M7", "M8"],
    });
    expect(tooMany.success).toBe(false);
    expect(db.publicProfile.update).not.toHaveBeenCalled();
  });

  it("bascule et désactive le multi public sur le bon compte", async () => {
    const switched = await switchPublicRushMultiActive({ slot: "MuleA" });
    expect(switched.success).toBe(true);
    expect(db.publicProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        data: expect.objectContaining({
          rushMulti: expect.objectContaining({ activeSlot: "MuleA" }),
        }),
      })
    );

    vi.mocked(db.publicProfile.update).mockClear();
    expect((await switchPublicRushMultiActive({ slot: "Inconnu" })).success).toBe(false);
    expect(db.publicProfile.update).not.toHaveBeenCalled();

    const cleared = await clearPublicRushMulti();
    expect(cleared.success).toBe(true);
    expect(db.publicProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: "user-1" },
        data: expect.objectContaining({ rushMulti: null }),
      })
    );
  });
});
