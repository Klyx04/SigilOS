/**
 * Changelog — lecture publique par défaut, brouillons internes réservés au super-admin.
 *
 * Le trou P0 : `getChangelogEntries()` renvoyait les brouillons `isInternal` à
 * n'importe qui (la page God appelait l'action sans paramètre), et
 * `getChangelogEntry`/`markChangelogAsSeen` n'étaient pas bornés.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/logger", () => ({
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("@/server/actions/super-admin-actions", () => ({ isSuperAdmin: vi.fn() }));
vi.mock("@/server/changelog-notifications", () => ({
    notifyChangelogPublished: vi.fn(),
    purgeChangelogNotifications: vi.fn(),
}));

const { mockDb } = vi.hoisted(() => ({
    mockDb: {
        changelogEntry: { findMany: vi.fn(), findUnique: vi.fn() },
        user: { update: vi.fn() },
    },
}));

vi.mock("@/lib/prisma", () => ({ db: mockDb }));

import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { isSuperAdmin } from "@/server/actions/super-admin-actions";
import {
    getChangelogEntries,
    getChangelogEntry,
    markChangelogAsSeen,
} from "@/server/actions/changelog-actions";

const mockedAuth = auth as unknown as ReturnType<typeof vi.fn>;
const mockedIsSuperAdmin = isSuperAdmin as unknown as ReturnType<typeof vi.fn>;
const mockedWarn = logger.warn as unknown as ReturnType<typeof vi.fn>;

function entry(overrides: Record<string, unknown> = {}) {
    return {
        id: "entry-1",
        version: "1.2.0",
        title: "Titre",
        summary: "Résumé",
        content: "<p>Contenu</p>",
        category: "FEATURE",
        isInternal: false,
        publishedAt: new Date("2026-01-01T00:00:00.000Z"),
        titleEn: null,
        summaryEn: null,
        contentEn: null,
        ...overrides,
    };
}

beforeEach(() => {
    vi.clearAllMocks();
    mockedAuth.mockResolvedValue({ user: { id: "user-1" } });
    mockedIsSuperAdmin.mockResolvedValue(false);
    mockDb.changelogEntry.findMany.mockResolvedValue([entry()]);
    mockDb.changelogEntry.findUnique.mockResolvedValue(entry());
    mockDb.user.update.mockResolvedValue({});
});

describe("getChangelogEntries — public par défaut, admin explicite", () => {
    it("sans paramètre, ne lit que les entrées publiques (même sans session)", async () => {
        mockedAuth.mockResolvedValue(null);

        await getChangelogEntries();

        expect(mockDb.changelogEntry.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { isInternal: false } }),
        );
        expect(mockedIsSuperAdmin).not.toHaveBeenCalled();
    });

    it("un non-super-admin qui demande onlyPublic:false est refusé (aucune requête)", async () => {
        mockedIsSuperAdmin.mockResolvedValue(false);

        const result = await getChangelogEntries(undefined, false);

        expect(result).toEqual([]);
        expect(mockDb.changelogEntry.findMany).not.toHaveBeenCalled();
        expect(mockedWarn).toHaveBeenCalled();
    });

    it("un super-admin peut demander tous les brouillons explicitement", async () => {
        mockedIsSuperAdmin.mockResolvedValue(true);
        mockDb.changelogEntry.findMany.mockResolvedValue([entry({ isInternal: true })]);

        const result = await getChangelogEntries(undefined, false);

        expect(mockedIsSuperAdmin).toHaveBeenCalled();
        expect(mockDb.changelogEntry.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: undefined }),
        );
        expect(result).toHaveLength(1);
        expect(result[0]?.isInternal).toBe(true);
    });

    it("filtre par catégorie uniquement si elle est valide", async () => {
        await getChangelogEntries("FEATURE" as never);

        expect(mockDb.changelogEntry.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { category: "FEATURE", isInternal: false } }),
        );
    });

    it("refuse une catégorie inconnue sans requête", async () => {
        const result = await getChangelogEntries("INCONNUE" as never);

        expect(result).toEqual([]);
        expect(mockDb.changelogEntry.findMany).not.toHaveBeenCalled();
    });

    it("la page God demande explicitement le mode admin", () => {
        const page = readFileSync(
            resolve(process.cwd(), "src/app/god/changelog/page.tsx"),
            "utf8",
        );
        expect(page).toContain("getChangelogEntries(undefined, false)");
    });
});

describe("getChangelogEntry — id borné et brouillon protégé", () => {
    it("refuse un id trop long sans requête", async () => {
        const result = await getChangelogEntry("x".repeat(65));

        expect(result).toBeNull();
        expect(mockDb.changelogEntry.findUnique).not.toHaveBeenCalled();
    });

    it("refuse un id vide sans requête", async () => {
        const result = await getChangelogEntry("   ");

        expect(result).toBeNull();
        expect(mockDb.changelogEntry.findUnique).not.toHaveBeenCalled();
    });

    it("ne renvoie pas une entrée interne à un non-super-admin", async () => {
        mockedIsSuperAdmin.mockResolvedValue(false);
        mockDb.changelogEntry.findUnique.mockResolvedValue(entry({ isInternal: true }));

        const result = await getChangelogEntry("entry-1");

        expect(result).toBeNull();
    });

    it("renvoie une entrée interne à un super-admin", async () => {
        mockedIsSuperAdmin.mockResolvedValue(true);
        mockDb.changelogEntry.findUnique.mockResolvedValue(entry({ isInternal: true }));

        const result = await getChangelogEntry("entry-1");

        expect(result?.id).toBe("entry-1");
    });
});

describe("markChangelogAsSeen — id borné", () => {
    it("refuse un id invalide sans écrire", async () => {
        const result = await markChangelogAsSeen("x".repeat(65));

        expect(result.success).toBe(false);
        expect(mockDb.user.update).not.toHaveBeenCalled();
    });

    it("refuse un id vide sans écrire", async () => {
        const result = await markChangelogAsSeen("");

        expect(result.success).toBe(false);
        expect(mockDb.user.update).not.toHaveBeenCalled();
    });

    it("enregistre un id valide pour la session courante", async () => {
        const result = await markChangelogAsSeen("entry-1");

        expect(result.success).toBe(true);
        expect(mockDb.user.update).toHaveBeenCalledWith({
            where: { id: "user-1" },
            data: { lastSeenChangelogId: "entry-1" },
        });
    });
});
