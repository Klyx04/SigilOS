/**
 * Documentation — lot D-1 : RBAC, recherche, contenu véridique et couverture.
 *
 * Verrouille :
 *  - un staff tickets n'accède plus aux fiches ADMIN (seul God ou `canViewAdminDocs`) ;
 *  - une fiche MEMBER exige un membre authentifié et résolu dans la guilde demandée ;
 *  - la recherche renvoie PUBLIC + MEMBER à un membre, filtré par guilde, et ADMIN à un admin ;
 *  - `getAllDocs` / `getSearchableDocs` fusionnent la base et le catalogue de secours
 *    (la base prime, sans doublon de slug) même quand la base est vide ;
 *  - le fallback catalogue ne prétend plus « mis à jour aujourd'hui » ;
 *  - les fiches planning / worldmap / mini-jeux disent le vrai comportement ;
 *  - les routes dev/intro, `docs-mapping.ts` et les artefacts de doc interne ont disparu ;
 *  - tous les slugs de documentation référencés par les pages et les tours existent.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const mocks = vi.hoisted(() => ({
    mockDb: {
        docPage: {
            findUnique: vi.fn(),
            findMany: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            delete: vi.fn(),
        },
    },
    mockGetUserContext: vi.fn(),
    mockIsSuperAdmin: vi.fn(),
    mockCanAccessBrick: vi.fn(),
    mockRevalidatePath: vi.fn(),
    mockRateLimit: vi.fn(),
    mockSanitizeHtml: vi.fn((html: string) => html),
    mockAuth: vi.fn(),
    mockCreateGodAuditLog: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ db: mocks.mockDb }));
vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: mocks.mockRateLimit }));
vi.mock("@/lib/security", () => ({ sanitizeHtml: mocks.mockSanitizeHtml }));
vi.mock("@/auth", () => ({ auth: mocks.mockAuth }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.mockRevalidatePath }));
vi.mock("@/server/actions/user-actions", () => ({ getUserContext: mocks.mockGetUserContext }));
vi.mock("@/server/actions/super-admin-actions", () => ({
    isSuperAdmin: mocks.mockIsSuperAdmin,
    canAccessBrick: mocks.mockCanAccessBrick,
}));
vi.mock("@/server/actions/audit-actions", () => ({
    createGodAuditLog: mocks.mockCreateGodAuditLog,
}));

import { OFFICIAL_DOCS } from "@/lib/docs-catalog";
import {
    createMissingModuleDocsAction,
    deleteDoc,
    getAllDocs,
    getDocBySlug,
    getSearchableDocs,
    saveDoc,
} from "@/server/actions/doc-actions";

const MEMBER_GUILD_1 = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: false,
    canViewAdminDocs: false,
    canManageTickets: false,
    guildId: "g1",
};

const STAFF_TICKETS_GUILD_1 = {
    isAuthenticated: true,
    isMember: true,
    isAdmin: false,
    canViewAdminDocs: false,
    canManageTickets: true,
    guildId: "g1",
};

const dbDoc = (overrides: Record<string, unknown> = {}) => ({
    id: "doc-1",
    slug: "planning",
    title: "Planning",
    content: "<h2>Planning</h2><p>Contenu en base</p>",
    category: "Outils & Services",
    order: 0,
    isPublished: true,
    accessLevel: "MEMBER",
    guildId: null,
    updatedAt: new Date("2026-12-01T10:00:00.000Z"),
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    ...overrides,
});

const allSlugs = () => new Set(OFFICIAL_DOCS.map((doc) => doc.slug));

beforeEach(() => {
    vi.clearAllMocks();
    mocks.mockGetUserContext.mockResolvedValue(MEMBER_GUILD_1);
    mocks.mockIsSuperAdmin.mockResolvedValue(false);
    mocks.mockCanAccessBrick.mockResolvedValue(false);
    mocks.mockRateLimit.mockResolvedValue({ success: true, remaining: 10, reset: 0 });
    mocks.mockSanitizeHtml.mockImplementation((html: string) => html);
    mocks.mockAuth.mockResolvedValue({ user: { id: "user-1" } });
    mocks.mockCreateGodAuditLog.mockResolvedValue(undefined);
    mocks.mockDb.docPage.findUnique.mockResolvedValue(null);
    mocks.mockDb.docPage.findMany.mockResolvedValue([]);
    mocks.mockDb.docPage.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: "doc-new", ...data, updatedAt: new Date(), createdAt: new Date() }),
    );
    mocks.mockDb.docPage.update.mockImplementation(({ where, data }: any) =>
        Promise.resolve({ id: where.id, ...data, updatedAt: new Date(), createdAt: new Date() }),
    );
    mocks.mockDb.docPage.delete.mockResolvedValue({});
});

describe("getDocBySlug — RBAC et isolation de guilde", () => {
    it("refuse une fiche ADMIN à un staff tickets sans canViewAdminDocs (même avec canManageTickets)", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(dbDoc({ slug: "admin-permissions", accessLevel: "ADMIN" }));
        mocks.mockGetUserContext.mockResolvedValue(STAFF_TICKETS_GUILD_1);

        const doc = await getDocBySlug("admin-permissions", "g1");

        expect(doc).toBeNull();
    });

    it("autorise une fiche ADMIN avec canViewAdminDocs ou en super-admin", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(dbDoc({ slug: "admin-permissions", accessLevel: "ADMIN" }));
        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, canViewAdminDocs: true });

        const viaPermission = await getDocBySlug("admin-permissions", "g1");
        expect(viaPermission?.slug).toBe("admin-permissions");

        mocks.mockGetUserContext.mockResolvedValue(MEMBER_GUILD_1);
        mocks.mockIsSuperAdmin.mockResolvedValue(true);
        const viaGod = await getDocBySlug("admin-permissions", "g1");
        expect(viaGod?.slug).toBe("admin-permissions");
    });

    it("refuse une fiche MEMBER à un visiteur, un authentifié non membre ou un membre d'une autre guilde", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(dbDoc({ accessLevel: "MEMBER" }));

        mocks.mockGetUserContext.mockResolvedValue({ isAuthenticated: false });
        expect(await getDocBySlug("planning", "g1")).toBeNull();

        mocks.mockGetUserContext.mockResolvedValue({ isAuthenticated: true, isMember: false, guildId: "g1" });
        expect(await getDocBySlug("planning", "g1")).toBeNull();

        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, guildId: "g2" });
        expect(await getDocBySlug("planning", "g1")).toBeNull();

        mocks.mockGetUserContext.mockResolvedValue(MEMBER_GUILD_1);
        expect((await getDocBySlug("planning", "g1"))?.slug).toBe("planning");
    });

    it("respecte l'isolation : une fiche de la guilde g1 n'est pas servie à la guilde g2", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(dbDoc({ guildId: "g1", accessLevel: "MEMBER" }));
        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, guildId: "g2" });

        expect(await getDocBySlug("planning", "g2")).toBeNull();

        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, guildId: "g1" });
        expect((await getDocBySlug("planning", "g1"))?.slug).toBe("planning");
    });

    it("le fallback catalogue n'invente plus de date « aujourd'hui »", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(null);
        mocks.mockGetUserContext.mockResolvedValue(MEMBER_GUILD_1);

        const doc = await getDocBySlug("introduction", "g1");

        expect(doc).not.toBeNull();
        expect(doc?.updatedAt).toBeNull();
        expect(doc?.createdAt).toBeNull();
    });

    it("refuse aussi une fiche ADMIN du catalogue à un staff sans canViewAdminDocs", async () => {
        mocks.mockDb.docPage.findUnique.mockResolvedValue(null);
        mocks.mockGetUserContext.mockResolvedValue(STAFF_TICKETS_GUILD_1);

        expect(await getDocBySlug("admin-permissions", "g1")).toBeNull();
    });
});

describe("getAllDocs / getSearchableDocs — niveaux, guilde et fallback catalogue", () => {
    it("getAllDocs inclut PUBLIC + MEMBER du catalogue quand la base est vide, jamais ADMIN pour un membre", async () => {
        const docs = await getAllDocs("g1");
        const slugs = new Set(docs.map((doc) => doc.slug));

        expect(slugs.has("introduction")).toBe(true);
        expect(slugs.has("planning")).toBe(true);
        expect(slugs.has("admin-permissions")).toBe(false);
        expect(mocks.mockDb.docPage.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { OR: [{ guildId: null }, { guildId: "g1" }] } }),
        );
    });

    it("getAllDocs renvoie PUBLIC seul à un non-membre et ADMIN en plus pour un admin", async () => {
        mocks.mockGetUserContext.mockResolvedValue({ isAuthenticated: true, isMember: false, guildId: "g1" });
        const asOutsider = await getAllDocs("g1");
        const outsiderSlugs = new Set(asOutsider.map((doc) => doc.slug));
        expect(outsiderSlugs.has("introduction")).toBe(true);
        expect(outsiderSlugs.has("planning")).toBe(false);

        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, canViewAdminDocs: true });
        const asAdmin = await getAllDocs("g1");
        expect(asAdmin.some((doc) => doc.slug === "admin-permissions")).toBe(true);
    });

    it("la base prime sur le catalogue et il n'y a jamais deux fiches du même slug", async () => {
        mocks.mockDb.docPage.findMany.mockResolvedValue([
            dbDoc({ id: "db-planning", slug: "planning", title: "Planning (base)" }),
        ]);

        const docs = await getAllDocs("g1");
        const planningDocs = docs.filter((doc) => doc.slug === "planning");

        expect(planningDocs).toHaveLength(1);
        expect(planningDocs[0].title).toBe("Planning (base)");
    });

    it("une fiche en base non publiée masque le fallback catalogue du même slug", async () => {
        mocks.mockDb.docPage.findMany.mockResolvedValue([
            dbDoc({ slug: "planning", isPublished: false }),
        ]);

        const docs = await getAllDocs("g1");

        expect(docs.some((doc) => doc.slug === "planning")).toBe(false);
    });

    it("getSearchableDocs renvoie PUBLIC + MEMBER pour un membre, filtré par guilde, et ADMIN pour un admin", async () => {
        const memberDocs = await getSearchableDocs("g1");
        const memberSlugs = new Set(memberDocs.map((doc) => doc.slug));
        expect(memberSlugs.has("introduction")).toBe(true);
        expect(memberSlugs.has("planning")).toBe(true);
        expect(memberSlugs.has("admin-permissions")).toBe(false);

        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, canViewAdminDocs: true });
        const adminDocs = await getSearchableDocs("g1");
        expect(adminDocs.some((doc) => doc.slug === "admin-permissions")).toBe(true);
    });

    it("getSearchableDocs ne donne que PUBLIC à un membre d'une autre guilde", async () => {
        mocks.mockGetUserContext.mockResolvedValue({ ...MEMBER_GUILD_1, guildId: "g2" });

        const docs = await getSearchableDocs("g1");
        const slugs = new Set(docs.map((doc) => doc.slug));

        expect(slugs.has("introduction")).toBe(true);
        expect(slugs.has("planning")).toBe(false);
    });
});

describe("catalogue — contenu véridique et hygiène des fiches", () => {
    const bySlug = new Map(OFFICIAL_DOCS.map((doc) => [doc.slug, doc]));

    it("planning décrit les vrais créneaux (matin/après-midi/soirée/nuit), la semaine type et les vacances", () => {
        const content = bySlug.get("planning")?.content ?? "";
        expect(content).toContain("06h - 12h");
        expect(content).toContain("12h - 18h");
        expect(content).toContain("18h - 00h");
        expect(content).toContain("00h - 06h");
        expect(content).toContain("semaine type");
        expect(content).toContain("vacances");
        expect(content).not.toContain("14h - 18h");
        expect(content).not.toContain("20h30");
        expect(content).not.toContain("23h30");
        expect(content).not.toContain("Nocturne");
    });

    it("worldmap décrit les tuiles HD, zaaps, donjons, archimonstres et ressources sans fausse promesse", () => {
        const content = bySlug.get("worldmap")?.content ?? "";
        expect(content).toContain("tuiles HD");
        expect(content).toContain("Zaaps");
        expect(content).toContain("Donjons");
        expect(content).toContain("Archimonstres");
        expect(content).toContain("Ressources");
        expect(content.toLowerCase()).not.toContain("vectorielle");
        expect(content.toLowerCase()).not.toContain("foreuses");
        expect(content.toLowerCase()).not.toContain("bateaux");
    });

    it("mini-jeux décrit Sigil-Guesser et Sigil-Bomb (solo/multi, classements) sans jeux inventés", () => {
        const doc = bySlug.get("mini-jeux");
        const content = doc?.content ?? "";
        expect(doc?.title).toContain("Sigil-Guesser");
        expect(content).toContain("Sigil-Guesser");
        expect(content).toContain("Sigil-Bomb");
        expect(content.toLowerCase()).toContain("solo");
        expect(content).toContain("salon");
        expect(content).toContain("classement");
        expect(content).not.toContain("Blindtest");
        expect(content).not.toContain("Quizz Lore");
        expect(content).not.toContain("Devinettes");
    });

    it("aucune figure orpheline (figcaption sans image), aucun emoji-icône dans les fiches", () => {
        for (const doc of OFFICIAL_DOCS) {
            expect(doc.content, `${doc.slug} : figcaption orpheline`).not.toMatch(/<figure[^>]*>\s*<figcaption/);
            expect(doc.content, `${doc.slug} : emoji-icône`).not.toMatch(/\p{Extended_Pictographic}/u);
        }
    });
});

describe("routes internes, mapping mort et couverture des slugs", () => {
    it("les routes dev/intro et `docs-mapping.ts` ont disparu", () => {
        expect(existsSync("src/app/docs/developer-guide/page.tsx")).toBe(false);
        expect(existsSync("src/app/docs/intro/page.tsx")).toBe(false);
        expect(existsSync("src/config/docs-mapping.ts")).toBe(false);
    });

    it("les pages docs propagent guildId à getDocBySlug/getAllDocs/getUserContext et la recherche", () => {
        const article = readFileSync("src/app/docs/[...slug]/page.tsx", "utf8");
        expect(article).toContain("getDocBySlug(docSlug, guildId)");
        expect(article).toContain("getAllDocs(guildId)");
        expect(article).toContain("getUserContext(guildId)");
        expect(readFileSync("src/app/docs/layout.tsx", "utf8")).toContain("<DocsSearch guildId={guildId} />");
        expect(readFileSync("src/components/doc/docs-search.tsx", "utf8")).toContain("getSearchableDocs(guildId)");
        expect(readFileSync("src/components/doc/doc-content.tsx", "utf8")).toContain("docs-main-scroll");
    });

    it("tous les docSlug des pages et des tours ont une fiche dans le catalogue", () => {
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const entry of readdirSync(dir)) {
                const full = join(dir, entry);
                if (statSync(full).isDirectory()) walk(full);
                else if (/\.tsx?$/.test(entry)) files.push(full.replace(/\\/g, "/"));
            }
        };
        walk("src/app/dashboard");
        walk("src/components");

        const referenced = new Set<string>();
        for (const file of files) {
            const source = readFileSync(file, "utf8");
            for (const match of source.matchAll(/docSlug="([a-z0-9-]+)"/g)) {
                referenced.add(match[1]);
            }
            if (file.endsWith("/module-tour-replay-button.tsx") || file.endsWith("/admin-tour-replay.tsx")) {
                for (const match of source.matchAll(/slug:\s*"([a-z0-9-]+)"/g)) {
                    referenced.add(match[1]);
                }
            }
        }

        const missing = [...referenced].filter((slug) => !allSlugs().has(slug));
        expect(missing, `slugs sans fiche : ${missing.join(", ")}`).toEqual([]);
        for (const slug of [
            "commandes-discord",
            "admin-pilotage",
            "admin-sondages-programmes",
            "kamas",
            "sondages",
            "signalements",
            "calendar",
            "members",
        ]) {
            expect(allSlugs().has(slug), `fiche attendue : ${slug}`).toBe(true);
        }
    });
});

describe("saveDoc / deleteDoc / couverture — Zod, rate limit et collision de slug", () => {
    it("saveDoc force MEMBER minimum quand un niveau PUBLIC est envoyé", async () => {
        mocks.mockIsSuperAdmin.mockResolvedValue(true);

        const res = await saveDoc({
            slug: "ma-fiche",
            title: "Ma fiche",
            content: "<p>Contenu</p>",
            category: "Général",
            accessLevel: "PUBLIC",
        });

        expect(res.success).toBe(true);
        const data = mocks.mockDb.docPage.create.mock.calls[0][0].data;
        expect(data.accessLevel).toBe("MEMBER");
    });

    it("saveDoc refuse une entrée hors bornes (Zod) et un appel rate-limité", async () => {
        mocks.mockIsSuperAdmin.mockResolvedValue(true);

        const invalid = await saveDoc({
            slug: "x",
            title: "",
            content: "<p>x</p>",
            category: "Général",
        });
        expect(invalid.success).toBe(false);
        expect(mocks.mockDb.docPage.create).not.toHaveBeenCalled();

        mocks.mockRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });
        const limited = await saveDoc({
            slug: "ok",
            title: "Titre",
            content: "<p>x</p>",
            category: "Général",
        });
        expect(limited.success).toBe(false);
        expect(limited.error).toContain("Trop de requêtes");
        expect(mocks.mockDb.docPage.create).not.toHaveBeenCalled();
    });

    it("saveDoc en update dédoublonne le slug contre une autre fiche", async () => {
        mocks.mockIsSuperAdmin.mockResolvedValue(true);
        mocks.mockDb.docPage.findUnique.mockImplementation(({ where }: any) => {
            if (where.slug === "titre" && !where.id) return Promise.resolve({ id: "autre-fiche" });
            return Promise.resolve(null);
        });

        const res = await saveDoc({
            id: "doc-1",
            slug: "titre",
            title: "Titre",
            content: "<p>x</p>",
            category: "Général",
            accessLevel: "ADMIN",
        });

        expect(res.success).toBe(true);
        const args = mocks.mockDb.docPage.update.mock.calls[0][0];
        expect(args.where).toEqual({ id: "doc-1" });
        expect(args.data.slug).toBe("titre-2");
        expect(args.data.accessLevel).toBe("ADMIN");
    });

    it("deleteDoc et createMissingModuleDocsAction refusent les entrées invalides et le flood", async () => {
        mocks.mockIsSuperAdmin.mockResolvedValue(true);

        expect((await deleteDoc("")).success).toBe(false);
        mocks.mockRateLimit.mockResolvedValue({ success: false, remaining: 0, reset: 0 });
        const limitedDelete = await deleteDoc("doc-1");
        expect(limitedDelete.success).toBe(false);
        expect(limitedDelete.error).toContain("Trop de requêtes");
        expect(mocks.mockDb.docPage.delete).not.toHaveBeenCalled();

        const invalidCoverage = await createMissingModuleDocsAction({ unexpected: true });
        expect(invalidCoverage.success).toBe(false);
        const limitedCoverage = await createMissingModuleDocsAction();
        expect(limitedCoverage.success).toBe(false);
        expect(limitedCoverage.error).toContain("Trop de requêtes");
    });
});
