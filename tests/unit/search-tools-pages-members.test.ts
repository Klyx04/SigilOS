import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserContext } from "@/server/actions/user-actions";
import { buildProfileHref } from "@/lib/profile-slug";
import { parseSearchIntent } from "@/lib/search/intent";
import { pagesTool } from "@/server/search/tools/pages";
import { MEMBERS_SCAN_TAKE, membersTool } from "@/server/search/tools/members";
import type { CopilotScope } from "@/server/search/tool";

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        userProfile: { findMany: vi.fn() },
        guildConfig: { findUnique: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

const GUILD_ID = "guild-1";

function makeCtx(overrides: Partial<UserContext> = {}): UserContext {
    return {
        isAuthenticated: true,
        isMember: true,
        canViewRoster: false,
        canViewDashboard: false,
        canViewMissions: false,
        canViewDocs: false,
        canViewStuffGallery: false,
        canViewWorldmap: false,
        canManageRBAC: false,
        ...overrides,
    } as UserContext;
}

function makeScope(ctx: UserContext, guildId = GUILD_ID): CopilotScope {
    return { userId: "user-1", guildId, ctx };
}

type TestMemberRow = {
    id: string;
    userId: string;
    pseudoDofus: string | null;
    discordNickname: string | null;
    classe: string | null;
    guildJoinedAt: Date | null;
    discordJoinedAt: Date | null;
    createdAt: Date;
    roleGrants: Array<{ role: { label: string; permissions: string[] } }>;
};

function makeRow(overrides: Partial<TestMemberRow> & { id: string }): TestMemberRow {
    return {
        userId: `user-${overrides.id}`,
        pseudoDofus: `Pseudo-${overrides.id}`,
        discordNickname: null,
        classe: null,
        guildJoinedAt: null,
        discordJoinedAt: null,
        createdAt: new Date("2025-01-01T12:00:00Z"),
        roleGrants: [],
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockDb.userProfile.findMany.mockResolvedValue([]);
    mockDb.guildConfig.findUnique.mockResolvedValue(null);
});

describe("outil pages", () => {
    it("canRun exige un membre authentifié et run renvoie [] sinon", async () => {
        expect(pagesTool.canRun(makeCtx())).toBe(true);
        expect(pagesTool.canRun(makeCtx({ isAuthenticated: false }))).toBe(false);
        expect(pagesTool.canRun(makeCtx({ isMember: false }))).toBe(false);

        const output = await pagesTool.run({
            intent: parseSearchIntent("tableau de bord"),
            scope: makeScope(makeCtx({ isMember: false, canViewDashboard: true })),
            limit: 8,
        });
        expect(output.cards).toEqual([]);
    });

    it("filtre les pages avec visible(ctx) et construit des href internes", async () => {
        const ctx = makeCtx({ canViewDashboard: true, canViewMissions: false, canViewDocs: true });
        const output = await pagesTool.run({
            intent: parseSearchIntent("tableau de bord"),
            scope: makeScope(ctx),
            limit: 8,
        });

        expect(output.cards).toHaveLength(1);
        const card = output.cards[0];
        expect(card).toMatchObject({
            id: "page:dashboard",
            kind: "page",
            domain: "pages",
            title: "Tableau de bord",
            href: `/dashboard/${GUILD_ID}`,
        });
        expect(card.href.startsWith(`/dashboard/${GUILD_ID}`)).toBe(true);
        expect(card.facts?.length ?? 0).toBeLessThanOrEqual(2);
        expect(output.answer).toContain("1 page");

        const hidden = await pagesTool.run({
            intent: parseSearchIntent("missions hebdomadaires"),
            scope: makeScope(ctx),
            limit: 8,
        });
        expect(hidden.cards.some((entry) => entry.href.endsWith("/missions"))).toBe(false);

        const visible = await pagesTool.run({
            intent: parseSearchIntent("missions hebdomadaires"),
            scope: makeScope(makeCtx({ canViewMissions: true })),
            limit: 8,
        });
        expect(visible.cards.some((entry) => entry.href === `/dashboard/${GUILD_ID}/missions`)).toBe(true);
    });

    it("applique la permission des pages d'administration et de la documentation", async () => {
        const denied = await pagesTool.run({
            intent: parseSearchIntent("rôles et permissions"),
            scope: makeScope(makeCtx({ canManageRBAC: false })),
            limit: 8,
        });
        expect(denied.cards).toEqual([]);

        const allowed = await pagesTool.run({
            intent: parseSearchIntent("rôles et permissions"),
            scope: makeScope(makeCtx({ canManageRBAC: true })),
            limit: 8,
        });
        expect(allowed.cards.map((card) => card.href)).toContain(`/dashboard/${GUILD_ID}/admin/permissions`);

        const docs = await pagesTool.run({
            intent: parseSearchIntent("documentation"),
            scope: makeScope(makeCtx({ canViewDocs: true })),
            limit: 8,
        });
        expect(docs.cards.map((card) => card.href)).toContain("/docs");
    });

    it("trouve les pages par mots-clés et respecte la limite", async () => {
        const ctx = makeCtx({ canViewStuffGallery: true, canViewWorldmap: true, canViewCalendar: true });
        const galerie = await pagesTool.run({
            intent: parseSearchIntent("galerie de stuff"),
            scope: makeScope(ctx),
            limit: 8,
        });
        expect(galerie.cards.map((card) => card.href)).toContain(`/dashboard/${GUILD_ID}/galerie-stuff`);

        const carte = await pagesTool.run({
            intent: parseSearchIntent("carte du monde"),
            scope: makeScope(ctx),
            limit: 8,
        });
        expect(carte.cards[0]?.href).toBe(`/dashboard/${GUILD_ID}/worldmap`);

        const limited = await pagesTool.run({
            intent: parseSearchIntent("stuff stuff stuff"),
            scope: makeScope(makeCtx({ canViewDashboard: true, canViewStuffGallery: true, canViewMissions: true })),
            limit: 1,
        });
        expect(limited.cards.length).toBeLessThanOrEqual(1);
    });
});

describe("outil members — garde et isolation", () => {
    it("canRun exige isMember + canViewRoster et run fail-closed sans requête", async () => {
        expect(membersTool.canRun(makeCtx({ canViewRoster: true }))).toBe(true);
        expect(membersTool.canRun(makeCtx({ canViewRoster: false }))).toBe(false);
        expect(membersTool.canRun(makeCtx({ canViewRoster: true, isMember: false }))).toBe(false);

        const output = await membersTool.run({
            intent: parseSearchIntent("les membres du staff"),
            scope: makeScope(makeCtx({ canViewRoster: false })),
            limit: 8,
        });
        expect(output.cards).toEqual([]);
        expect(mockDb.userProfile.findMany).not.toHaveBeenCalled();
    });

    it("scope par le guildId du scope, jamais par le texte, avec un select minimal et take borné", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({ id: "p1", pseudoDofus: "Wylan", discordNickname: "Wylan", classe: "Iop" }),
        ]);
        const output = await membersTool.run({
            intent: parseSearchIntent("membre Wylan"),
            scope: makeScope(makeCtx({ canViewRoster: true }), "guild-A"),
            limit: 8,
        });

        expect(mockDb.userProfile.findMany).toHaveBeenCalledTimes(1);
        const args = mockDb.userProfile.findMany.mock.calls[0][0];
        expect(args.where.guild).toEqual({ discordGuildId: "guild-A" });
        expect(args.where.status).toBe("ACTIVE");
        expect(args.take).toBeLessThanOrEqual(8);
        expect(args.where.OR).toEqual(
            expect.arrayContaining([
                { discordNickname: { contains: "Wylan", mode: "insensitive" } },
                { pseudoDofus: { contains: "Wylan", mode: "insensitive" } },
                { ankamaId: { contains: "Wylan", mode: "insensitive" } },
            ]),
        );

        const selectKeys = Object.keys(args.select);
        for (const forbidden of ["email", "ankamaId", "discordId", "metamobApiKey", "user", "discordRoleName"]) {
            expect(selectKeys).not.toContain(forbidden);
        }
        expect(JSON.stringify(args.select)).not.toContain("email");
        // Un membre sans droit staff : aucun rôle/permission n'est même lu.
        expect(args.select.roleGrants).toBeUndefined();

        expect(output.cards).toHaveLength(1);
        expect(output.cards[0].href).toBe(
            buildProfileHref("guild-A", { id: "p1", pseudoDofus: "Wylan", discordNickname: "Wylan" }),
        );
        expect(output.cards[0].href.startsWith("/dashboard/guild-A/")).toBe(true);
        expect(output.cards[0].href).not.toContain("guild-1");
    });

    it("ne change jamais de guilde quand un guildId ou un pseudo d'ailleurs est tapé dans la requête", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([]);
        const output = await membersTool.run({
            intent: parseSearchIntent("membre 999999999999999999 autre-guilde"),
            scope: makeScope(makeCtx({ canViewRoster: true }), "guild-A"),
            limit: 8,
        });
        const args = mockDb.userProfile.findMany.mock.calls[0][0];
        // La guilde vient uniquement du scope serveur, jamais des nombres du texte.
        expect(args.where.guild).toEqual({ discordGuildId: "guild-A" });
        expect(args.where.guild).not.toEqual({ discordGuildId: "999999999999999999" });
        for (const clause of args.where.OR ?? []) {
            expect(JSON.stringify(clause)).not.toContain("discordGuildId");
        }
        // Réponse vide uniforme : rien ne distingue un pseudo inconnu d'un membre d'ailleurs.
        expect(output).toEqual({ cards: [] });
    });

    it("renvoie exactement la même réponse vide pour un membre d'une autre guilde et un pseudo inexistant", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([]);
        const autreGuilde = await membersTool.run({
            intent: parseSearchIntent("membre Ailleurs"),
            scope: makeScope(makeCtx({ canViewRoster: true }), "guild-A"),
            limit: 8,
        });
        const inexistant = await membersTool.run({
            intent: parseSearchIntent("membre ZzzzIntrouvable"),
            scope: makeScope(makeCtx({ canViewRoster: true }), "guild-A"),
            limit: 8,
        });
        expect(autreGuilde).toEqual(inexistant);
        expect(autreGuilde).toEqual({ cards: [] });
    });
});

describe("outil members — filtres staff, doyen, classe", () => {
    it("filtre le staff via les droits persistés (rôle staff ou propriétaire), sans champ sensible", async () => {
        mockDb.guildConfig.findUnique.mockResolvedValue({ ownerId: "u-owner" });
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({ id: "p-owner", userId: "u-owner", pseudoDofus: "Wylan", discordNickname: "Wylan" }),
            makeRow({
                id: "p-staff",
                pseudoDofus: "Aria",
                discordNickname: "Aria",
                classe: "Eliotrope",
                roleGrants: [{ role: { label: "Officier", permissions: ["staff:member_mgmt"] } }],
            }),
            makeRow({
                id: "p-member",
                pseudoDofus: "Bob",
                roleGrants: [{ role: { label: "Membre", permissions: ["community:access"] } }],
            }),
        ]);

        const output = await membersTool.run({
            intent: parseSearchIntent("les membres du staff"),
            scope: makeScope(makeCtx({ canViewRoster: true, canManageMembers: true })),
            limit: 8,
        });

        expect(mockDb.guildConfig.findUnique).toHaveBeenCalledWith({
            where: { discordGuildId: GUILD_ID },
            select: { ownerId: true },
        });
        const args = mockDb.userProfile.findMany.mock.calls[0][0];
        expect(args.take).toBeLessThanOrEqual(MEMBERS_SCAN_TAKE);
        expect(args.where.guild).toEqual({ discordGuildId: GUILD_ID });
        expect(args.select.roleGrants.select.role.select).toEqual({ label: true, permissions: true });

        expect(output.cards.map((card) => card.id)).toEqual(["member:p-owner", "member:p-staff"]);
        expect(output.cards[0].facts).toEqual(
            expect.arrayContaining([{ label: "Rôle", value: "Propriétaire" }]),
        );
        expect(output.cards[1].facts).toEqual(expect.arrayContaining([{ label: "Rôle", value: "Officier" }]));
        for (const card of output.cards) {
            expect(card.href.startsWith(`/dashboard/${GUILD_ID}/members/`)).toBe(true);
            expect(card.kind).toBe("member");
            expect(card.domain).toBe("members");
            expect(card.facts?.length ?? 0).toBeGreaterThanOrEqual(2);
            expect(card.facts?.length ?? 0).toBeLessThanOrEqual(4);
            expect(JSON.stringify(card)).not.toMatch(/email|@/i);
        }
        expect(output.answer).toContain("staff");
    });

    it("refuse la recherche staff à un simple membre (aucune requête, aucun rôle lu)", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({
                id: "p-staff",
                roleGrants: [{ role: { label: "Officier", permissions: ["staff:member_mgmt"] } }],
            }),
        ]);
        const output = await membersTool.run({
            intent: parseSearchIntent("les membres du staff"),
            scope: makeScope(makeCtx({ canViewRoster: true })),
            limit: 8,
        });
        expect(output.cards).toEqual([]);
        expect(mockDb.userProfile.findMany).not.toHaveBeenCalled();
        expect(mockDb.guildConfig.findUnique).not.toHaveBeenCalled();
    });

    it("trie par date d'entrée réelle pour « qui est le doyen » (guildJoinedAt → discordJoinedAt → createdAt)", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({
                id: "p-recent",
                pseudoDofus: "Rookie",
                guildJoinedAt: new Date("2024-06-01T12:00:00Z"),
            }),
            makeRow({
                id: "p-old",
                pseudoDofus: "Doyen",
                guildJoinedAt: null,
                discordJoinedAt: new Date("2019-03-15T12:00:00Z"),
            }),
            makeRow({
                id: "p-mid",
                pseudoDofus: "Ancien",
                guildJoinedAt: new Date("2021-01-01T12:00:00Z"),
            }),
        ]);

        const output = await membersTool.run({
            intent: parseSearchIntent("qui est le doyen"),
            scope: makeScope(makeCtx({ canViewRoster: true })),
            limit: 8,
        });

        expect(output.cards.map((card) => card.id)).toEqual(["member:p-old", "member:p-mid", "member:p-recent"]);
        expect(output.cards[0].title).toBe("Doyen");
        expect(output.cards[0].facts).toEqual(
            expect.arrayContaining([{ label: "Arrivée", value: "2019-03-15" }]),
        );
        expect(output.answer).toBe("Le doyen de la guilde est Doyen.");
    });

    it("filtre la classe sans tenir compte de la casse ni des accents", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({ id: "p-iop", pseudoDofus: "Iop1", classe: "IOP" }),
            makeRow({ id: "p-feca", pseudoDofus: "Feca1", classe: "Féca" }),
            makeRow({ id: "p-iop2", pseudoDofus: "Iop2", classe: "iop" }),
            makeRow({ id: "p-none", pseudoDofus: "SansClasse", classe: null }),
        ]);

        const output = await membersTool.run({
            intent: parseSearchIntent("membre Iop"),
            scope: makeScope(makeCtx({ canViewRoster: true })),
            limit: 8,
        });

        expect(output.cards.map((card) => card.id)).toEqual(["member:p-iop", "member:p-iop2"]);
        expect(mockDb.userProfile.findMany.mock.calls[0][0].take).toBeLessThanOrEqual(MEMBERS_SCAN_TAKE);

        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({ id: "p-feca", pseudoDofus: "Feca1", classe: "Féca" }),
            makeRow({ id: "p-xelor", pseudoDofus: "Xelor1", classe: "Xélor" }),
        ]);
        const feca = await membersTool.run({
            intent: parseSearchIntent("membre Feca"),
            scope: makeScope(makeCtx({ canViewRoster: true })),
            limit: 8,
        });
        expect(feca.cards.map((card) => card.id)).toEqual(["member:p-feca"]);
    });

    it("respecte la limite de cartes demandée", async () => {
        mockDb.userProfile.findMany.mockResolvedValue([
            makeRow({ id: "p1", pseudoDofus: "Un" }),
            makeRow({ id: "p2", pseudoDofus: "Deux" }),
            makeRow({ id: "p3", pseudoDofus: "Trois" }),
        ]);

        const output = await membersTool.run({
            intent: parseSearchIntent("membres"),
            scope: makeScope(makeCtx({ canViewRoster: true })),
            limit: 1,
        });
        expect(output.cards).toHaveLength(1);
    });
});
