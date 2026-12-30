/**
 * Outil `builds` du copilote — garde canViewStuffGallery, isolation guilde,
 * plafonds, cartes internes et robustesse de `previewData`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DofusbookPreviewData } from "@/lib/dofusbook-utils";
import type { SearchFilters, SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";

const { findMany, findGuildConfig } = vi.hoisted(() => ({ findMany: vi.fn(), findGuildConfig: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
    db: {
        galleryBuild: { findMany },
        guildConfig: { findFirst: findGuildConfig, findUnique: findGuildConfig },
    },
}));

import { BUILD_SCAN_LIMIT, buildsTool } from "@/server/search/tools/builds";

const ALLOWED_CTX = {
    isAuthenticated: true,
    canViewStuffGallery: true,
} as UserContext;

const DENIED_CTX = {
    isAuthenticated: true,
    canViewStuffGallery: false,
} as UserContext;

const GUILD_ID = "111111111111111111";
const OTHER_GUILD_ID = "222222222222222222";
const INTERNAL_GUILD_ID = "guild-interne-1";
const OTHER_INTERNAL_GUILD_ID = "guild-interne-2";

type PreviewOverrides = {
    level?: number;
    classId?: number;
    className?: string;
    pa?: number;
    pm?: number;
    fo?: number;
    in?: number;
    ch?: number;
    ag?: number;
    doEau?: number;
};

function makePreview(overrides: PreviewOverrides = {}): DofusbookPreviewData {
    return {
        v: 2,
        id: 22329554,
        name: "Build test",
        level: overrides.level ?? 200,
        className: overrides.className ?? "Iop",
        classId: overrides.classId ?? 8,
        stats: {
            pa: overrides.pa ?? 8,
            pm: overrides.pm ?? 4,
            po: 2,
            vit: 4050,
            ini: 1883,
            pp: 100,
            cc: 0,
            invo: 1,
            so: 0,
        },
        elements: {
            fo: overrides.fo ?? 0,
            in: overrides.in ?? 0,
            ch: overrides.ch ?? 0,
            ag: overrides.ag ?? 0,
            sa: 405,
            pu: 100,
        },
        resists: { neutre: 0, terre: 0, feu: 0, eau: 0, air: 0 },
        damages: {
            neutre: 0,
            terre: 0,
            feu: 0,
            eau: overrides.doEau ?? 0,
            air: 0,
            general: 0,
            critique: 0,
            poussee: 0,
            armes: 0,
            sorts: 0,
            melee: 0,
            distance: 0,
        },
    };
}

type Row = {
    id: string;
    guildId: string;
    discordGuildId: string;
    name: string;
    tags: string[];
    classId: string | null;
    previewData: unknown;
    votesCount: number;
    profile: {
        pseudoDofus: string | null;
        discordNickname: string | null;
    };
};

function makeRow(
    id: string,
    options: {
        guildId?: string;
        discordGuildId?: string;
        name?: string;
        tags?: string[];
        classId?: string | null;
        preview?: PreviewOverrides | null;
        previewData?: unknown;
        votes?: number;
        pseudoDofus?: string | null;
        discordNickname?: string | null;
    } = {},
): Row {
    const previewData = "previewData" in options
        ? options.previewData
        : options.preview === null
            ? null
            : makePreview(options.preview ?? {});
    return {
        id,
        guildId: options.guildId ?? INTERNAL_GUILD_ID,
        discordGuildId: options.discordGuildId ?? GUILD_ID,
        name: options.name ?? `Build ${id}`,
        tags: options.tags ?? [],
        classId: options.classId === undefined ? "8" : options.classId,
        previewData,
        votesCount: options.votes ?? 0,
        profile: {
            pseudoDofus: options.pseudoDofus ?? "Wylan",
            discordNickname: options.discordNickname ?? null,
        },
    };
}

function makeIntent(rawQuery: string, filters: SearchFilters = {}): SearchIntent {
    return {
        rawQuery,
        normalizedQuery: rawQuery.toLowerCase(),
        domains: ["builds"],
        filters,
        confidence: 1,
    };
}

function makeInput(
    intent: SearchIntent,
    options: { guildId?: string; limit?: number; signal?: AbortSignal } = {},
) {
    return {
        intent,
        scope: {
            userId: "user-1",
            guildId: options.guildId ?? GUILD_ID,
            ctx: ALLOWED_CTX,
        },
        limit: options.limit ?? 8,
        ...(options.signal ? { signal: options.signal } : {}),
    };
}

/** Simule le filtrage SQL minimal (GuildConfig.id + guilde du profil) pour prouver l'isolation. */
function mockRows(rows: Row[]): void {
    findMany.mockImplementation(async (args: {
        where?: { guildId?: string; profile?: { is?: { guild?: { discordGuildId?: string } } } };
    }) => {
        const internalGuildId = args?.where?.guildId;
        const discordGuildId = args?.where?.profile?.is?.guild?.discordGuildId;
        return rows
            .filter((row) => row.guildId === internalGuildId && row.discordGuildId === discordGuildId)
            .map((row) => ({
                id: row.id,
                name: row.name,
                tags: row.tags,
                classId: row.classId,
                previewData: row.previewData,
                votesCount: row.votesCount,
                profile: row.profile,
            }));
    });
}

beforeEach(() => {
    findMany.mockReset();
    findGuildConfig.mockReset();
    findGuildConfig.mockResolvedValue({ id: INTERNAL_GUILD_ID });
});

describe("garde et métadonnées de l'outil builds", () => {
    it("expose l'id, le libellé et refuse sans canViewStuffGallery (fail-closed)", () => {
        expect(buildsTool.id).toBe("builds");
        expect(buildsTool.label.length).toBeGreaterThan(0);
        expect(buildsTool.canRun(DENIED_CTX)).toBe(false);
        expect(buildsTool.canRun({} as UserContext)).toBe(false);
        expect(buildsTool.canRun(ALLOWED_CTX)).toBe(true);
    });
});

describe("requête Prisma et isolation de guilde", () => {
    it("filtre par GuildConfig.id ET guilde du profil, profil ACTIF, select minimal et take borné", async () => {
        mockRows([makeRow("b1", { preview: { ch: 800 } })]);
        const result = await buildsTool.run(makeInput(makeIntent("stuff eau", { elements: ["eau"] })));

        expect(findGuildConfig).toHaveBeenCalledTimes(1);
        expect(findMany).toHaveBeenCalledTimes(1);
        const args = findMany.mock.calls[0][0];
        expect(args.where.guildId).toBe(INTERNAL_GUILD_ID);
        expect(args.where.profile.is.guild.discordGuildId).toBe(GUILD_ID);
        expect(args.where.profile.is.status).toBe("ACTIVE");
        expect(args.take).toBe(BUILD_SCAN_LIMIT);
        expect(BUILD_SCAN_LIMIT).toBeLessThanOrEqual(200);
        expect(args.select.id).toBe(true);
        expect(args.select.name).toBe(true);
        expect(args.select.previewData).toBe(true);
        expect(args.select.profile.select.pseudoDofus).toBe(true);
        expect(args.select.profile.select.discordNickname).toBe(true);
        expect(args.select.url).toBeUndefined();
        expect(args.select.dofusbookId).toBeUndefined();
        expect(result.cards).toHaveLength(1);
    });

    it("un build d'une autre guilde n'apparaît jamais dans les résultats", async () => {
        mockRows([
            makeRow("b-own", { preview: { ch: 800 } }),
            makeRow("b-other", {
                guildId: OTHER_INTERNAL_GUILD_ID,
                discordGuildId: OTHER_GUILD_ID,
                preview: { ch: 900 },
            }),
        ]);
        const result = await buildsTool.run(makeInput(
            makeIntent("stuff eau", { elements: ["eau"] }),
            { guildId: GUILD_ID },
        ));
        expect(result.cards.map((card) => card.id)).toEqual(["builds:b-own"]);
        expect(findMany.mock.calls[0][0].where.profile.is.guild.discordGuildId).toBe(GUILD_ID);
        expect(findMany.mock.calls[0][0].where.guildId).toBe(INTERNAL_GUILD_ID);
    });

    it("exclut un build incohérent dont le GuildConfig.id ne correspond pas à la guilde du profil", async () => {
        mockRows([
            makeRow("b-own", { preview: { ch: 800 } }),
            makeRow("b-incoherent", { guildId: OTHER_INTERNAL_GUILD_ID, preview: { ch: 900 } }),
        ]);
        const result = await buildsTool.run(makeInput(makeIntent("stuff eau", { elements: ["eau"] })));
        expect(result.cards.map((card) => card.id)).toEqual(["builds:b-own"]);
        expect(findMany.mock.calls[0][0].where.guildId).toBe(INTERNAL_GUILD_ID);
    });

    it("renvoie vide sans requête de builds si la guilde n'a pas de GuildConfig", async () => {
        findGuildConfig.mockResolvedValueOnce(null);
        mockRows([makeRow("b-own", { preview: { ch: 800 } })]);
        const result = await buildsTool.run(makeInput(makeIntent("stuff eau", { elements: ["eau"] })));
        expect(result.cards).toEqual([]);
        expect(findMany).not.toHaveBeenCalled();
    });

    it("pousse la classe et l'auteur dans le where Prisma quand ils sont résolus", async () => {
        mockRows([makeRow("b1", { preview: { ag: 800 } })]);
        await buildsTool.run(makeInput(makeIntent(
            "stuff air de Wylan",
            { elements: ["air"], className: "yop", author: "Wylan" },
        )));

        const where = findMany.mock.calls[0][0].where;
        expect(where.classId).toBe("8");
        expect(where.guildId).toBe(INTERNAL_GUILD_ID);
        expect(where.profile.is.guild.discordGuildId).toBe(GUILD_ID);
        expect(where.profile.is.OR).toEqual([
            { pseudoDofus: { contains: "Wylan", mode: "insensitive" } },
            { discordNickname: { contains: "Wylan", mode: "insensitive" } },
        ]);
    });
});

describe("cartes, réponse et plafonds", () => {
    it("produit une carte build interne avec faits clés et sans URL externe", async () => {
        mockRows([makeRow("b-eau", {
            name: "Stuff Eau Iop 200",
            tags: ["eau", "iop"],
            classId: "8",
            preview: { level: 200, pa: 12, pm: 6, ch: 1323, fo: 185, in: 185, ag: 132, doEau: 25 },
            votes: 12,
            pseudoDofus: "Wylan",
        })]);

        const result = await buildsTool.run(makeInput(makeIntent("stuff eau 200 Iop", {
            elements: ["eau"],
            className: "Iop",
            level: 200,
        })));

        expect(result.answer).toContain("1 build eau niveau 200 Iop trouvé");
        expect(result.answer).toContain("Stuff Eau Iop 200");
        expect(result.answer).toContain("12 votes");
        expect(result.cards).toHaveLength(1);

        const card = result.cards[0];
        expect(card.id).toBe("builds:b-eau");
        expect(card.kind).toBe("build");
        expect(card.domain).toBe("builds");
        expect(card.title).toBe("Stuff Eau Iop 200");
        expect(card.subtitle).toBe("Iop · Niveau 200");
        expect(card.href).toBe(`/dashboard/${GUILD_ID}/galerie-stuff`);
        expect(card.href.startsWith("/dashboard/")).toBe(true);
        expect(card.icon).toBe("/assets/dofus/classes/8.png");
        expect(card.facts?.length).toBeLessThanOrEqual(4);
        expect(card.facts).toEqual(expect.arrayContaining([
            expect.objectContaining({ label: "PA / PM", value: "12 PA · 6 PM" }),
            expect.objectContaining({ label: "Auteur", value: "Wylan" }),
            expect.objectContaining({ label: "Votes", value: "12 votes" }),
        ]));
        expect(card.facts?.some((fact) => fact.label === "Élément" && fact.value.includes("Eau 1 323"))).toBe(true);
        expect(JSON.stringify(card)).not.toMatch(/https?:\/\//i);
        expect(JSON.stringify(card)).not.toContain("dofusbook");
        expect(JSON.stringify(result)).not.toContain("dofusbook.net");
    });

    it("répond vide avec une phrase et des suggestions bornées à 3", async () => {
        mockRows([]);
        const result = await buildsTool.run(makeInput(makeIntent("stuff eau 200 Iop", {
            elements: ["eau"],
            className: "Iop",
            level: 200,
        })));

        expect(result.cards).toEqual([]);
        expect(result.answer).toBe("Aucun build eau niveau 200 Iop dans la galerie.");
        expect(result.suggestions?.length).toBeLessThanOrEqual(3);
        expect(result.suggestions).toContain("Voir tous les builds");
        expect(result.suggestions?.some((suggestion) => suggestion.startsWith("Élargir au niveau"))).toBe(true);
    });

    it("plafonne les cartes à limit mais annonce le total trouvé et le mieux voté", async () => {
        mockRows([
            makeRow("b1", { name: "Stuff Eau A", preview: { ch: 700 }, votes: 2 }),
            makeRow("b2", { name: "Stuff Eau B", preview: { ch: 800 }, votes: 25 }),
            makeRow("b3", { name: "Stuff Eau C", preview: { ch: 900 }, votes: 8 }),
        ]);
        const result = await buildsTool.run(makeInput(
            makeIntent("stuff eau", { elements: ["eau"] }),
            { limit: 2 },
        ));

        expect(result.cards).toHaveLength(2);
        expect(result.answer).toContain("3 builds eau trouvés");
        expect(result.answer).toContain("le mieux voté : Stuff Eau B (25 votes)");
    });

    it("ne plante pas sur previewData null ou invalide et omet les faits absents", async () => {
        mockRows([
            makeRow("b-null", { name: "Build sans preview", classId: null, preview: null, votes: 1 }),
        ]);
        const resultNull = await buildsTool.run(makeInput(makeIntent("tous les builds")));
        expect(resultNull.cards).toHaveLength(1);
        expect(resultNull.cards[0].title).toBe("Build sans preview");
        expect(resultNull.cards[0].facts?.some((fact) => fact.label === "PA / PM")).toBe(false);
        expect(resultNull.cards[0].subtitle).toBeUndefined();

        findMany.mockReset();
        mockRows([
            makeRow("b-invalid", {
                name: "Build preview invalide",
                classId: null,
                previewData: { level: "abc", stats: "oops", elements: [] },
            }),
        ]);
        const resultInvalid = await buildsTool.run(makeInput(makeIntent("tous les builds")));
        expect(resultInvalid.cards).toHaveLength(1);
        expect(resultInvalid.cards[0].id).toBe("builds:b-invalid");
    });

    it("respecte AbortSignal avant toute requête Prisma", async () => {
        const controller = new AbortController();
        controller.abort();
        const result = await buildsTool.run(makeInput(
            makeIntent("stuff eau", { elements: ["eau"] }),
            { signal: controller.signal },
        ));
        expect(findMany).not.toHaveBeenCalled();
        expect(result.cards).toEqual([]);
    });
});
