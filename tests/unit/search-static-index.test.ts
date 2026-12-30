import { describe, expect, it } from "vitest";
import {
    STATIC_INDEX_FLAGS,
    buildStaticSearchIndex,
    isSafeStaticHref,
    isStaticEntryAllowed,
    resolveStaticHref,
    sanitizeStaticEntry,
    searchStaticIndex,
    type StaticIndexEntry,
    type StaticIndexSource,
} from "@/lib/search/static-index";

const SOURCE: StaticIndexSource = {
    commands: [
        { name: "almanax", description: "Donne l'almanax du jour", usage: "/almanax", category: "UTILITAIRE" },
        { name: "boss", description: "Cherche un boss", usage: "/boss", category: "DONJONS_QUETES" },
        { name: "valider-recrue", description: "Commande staff", usage: "/valider-recrue", category: "STAFF", staffOnly: true },
    ],
    gameData: {
        dungeons: [
            { id: "d1", name: "Chambre des Kralamoure", bossName: "Kralamoure Géant", level: 60 },
            { id: "d2", name: "Donjon du Bouftou", bossName: "Bouftou Royal", level: 20 },
        ],
        zones: [{ id: "z1", name: "Île de Moon", level: 60 }],
        families: [{ id: "f1", name: "Kralamoures" }],
        challenges: [{ id: "c1", name: "Explorateur", description: "Découvrir tous les donjons" }],
        monsters: [{ name: "Kralamoure", level: 60, familyName: "Kralamoures" }],
    },
    dofus: [{ slug: "sylvestre", name: "Dofus Sylvestre", element: "Terre", rarity: "MAJEUR" }],
    quests: { "18": "L'île des Kralamoure", "26": "Manuscrit de Terra Cogita" },
    docs: [
        { slug: "guide-public", title: "Guide public", category: "Général", accessLevel: "PUBLIC" },
        { slug: "guide-membre", title: "Guide membre secret", category: "Général", accessLevel: "MEMBER" },
        { slug: "guide-admin", title: "Guide admin secret", category: "Staff", accessLevel: "ADMIN" },
    ],
};

const allFlags = Object.fromEntries(STATIC_INDEX_FLAGS.map((flag) => [flag, true])) as Record<
    (typeof STATIC_INDEX_FLAGS)[number],
    boolean
>;

describe("index statique du copilote — construction", () => {
    const shards = buildStaticSearchIndex(SOURCE);

    it("n'inclut jamais les commandes staffOnly ni les guides non PUBLIC", () => {
        expect(shards.commands.map((entry) => entry.title)).toEqual(["/almanax", "/boss"]);
        expect(shards.docs.map((entry) => entry.href)).toEqual(["/docs/guide-public"]);
        expect(JSON.stringify(shards)).not.toContain("valider-recrue");
        expect(JSON.stringify(shards)).not.toContain("guide-membre");
        expect(JSON.stringify(shards)).not.toContain("guide-admin");
    });

    it("produit des entrées déterministes, uniques et avec href interne", () => {
        const again = buildStaticSearchIndex(SOURCE);
        expect(again).toEqual(shards);
        const all: StaticIndexEntry[] = Object.values(shards).flat();
        const ids = all.map((entry) => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const entry of all) {
            expect(isSafeStaticHref(entry.href), entry.href).toBe(true);
            expect(resolveStaticHref(entry, "guild-1")).toMatch(/^\/(dashboard\/guild-1|docs)\//);
            expect(JSON.stringify(entry)).not.toMatch(/https?:\/\//);
        }
    });

    it("décrit les faits utiles (niveau, boss, famille, catégorie) sans HTML", () => {
        const krala = shards.game.find((entry) => entry.title === "Chambre des Kralamoure");
        expect(krala?.subtitle).toContain("Nv. 60");
        expect(krala?.subtitle).toContain("Kralamoure Géant");
        expect(krala?.category).toBe("Donjon");
        const dofus = shards.game.find((entry) => entry.id === "dofus:sylvestre");
        expect(dofus?.href).toBe("/dashboard/{guildId}/quetes-dofus/sylvestre");
        expect(shards.quests.find((entry) => entry.title === "L'île des Kralamoure")?.category).toBe("Quête");
    });

    it("reste tolérant aux sources vides", () => {
        const empty = buildStaticSearchIndex({});
        expect(empty.commands).toEqual([]);
        expect(empty.game).toEqual([]);
        expect(empty.quests).toEqual([]);
        expect(empty.docs).toEqual([]);
    });
});

describe("index statique du copilote — recherche locale et permissions", () => {
    const shards = buildStaticSearchIndex(SOURCE);
    const entries = Object.values(shards).flat();
    const memberFlags = {
        canViewCommands: true,
        canViewQuests: true,
        canViewEncyclopedie: true,
        canViewWorldmap: true,
        canViewSucces: true,
        canViewDocs: true,
    };

    it("trouve par préfixe, accents et faute simple (« krala » → Kralamoure)", () => {
        const results = searchStaticIndex(entries, "krala", { guildId: "guild-1", flags: memberFlags, limit: 8 });
        expect(results.length).toBeGreaterThan(0);
        expect(results.some((item) => item.title === "Chambre des Kralamoure")).toBe(true);
        expect(results.some((item) => item.title === "Kralamoure")).toBe(true);
        const feca = searchStaticIndex(entries, "ile de moon", { guildId: "guild-1", flags: memberFlags });
        expect(feca.some((item) => item.title === "Île de Moon" && item.href === "/dashboard/guild-1/worldmap")).toBe(true);
    });

    it("résout le guildId dans les href et ne renvoie que des chemins internes", () => {
        const results = searchStaticIndex(entries, "almanax", { guildId: "123456789012345678", flags: memberFlags });
        expect(results[0]).toMatchObject({
            title: "/almanax",
            category: "Commande Discord",
            href: "/dashboard/123456789012345678/commandes",
        });
    });

    it("filtre chaque catégorie selon les droits (fail-closed)", () => {
        const noQuests = searchStaticIndex(entries, "krala", {
            guildId: "guild-1",
            flags: { ...memberFlags, canViewQuests: false, canViewWorldmap: false },
        });
        expect(noQuests.some((item) => item.category === "Donjon" || item.category === "Quête")).toBe(false);
        expect(noQuests.some((item) => item.category === "Monstre")).toBe(true);

        const noCommands = searchStaticIndex(entries, "almanax", {
            guildId: "guild-1",
            flags: { ...memberFlags, canViewCommands: false },
        });
        expect(noCommands).toEqual([]);
        for (const flag of STATIC_INDEX_FLAGS) {
            const allowed = Object.fromEntries(STATIC_INDEX_FLAGS.map((name) => [name, name === flag]));
            for (const entry of entries) {
                expect(isStaticEntryAllowed(entry, allowed), `${entry.id} → ${flag}`).toBe(entry.requires === flag || !entry.requires);
            }
        }
    });

    it("refuse les hrefs externes, les entrées malformées et les permissions inconnues", () => {
        expect(isSafeStaticHref("https://example.com")).toBe(false);
        expect(isSafeStaticHref("//evil.example/x")).toBe(false);
        expect(isSafeStaticHref("/dashboard/guild/../../god")).toBe(false);
        expect(resolveStaticHref({ href: "https://example.com" }, "g")).toBeNull();
        expect(sanitizeStaticEntry(null)).toBeNull();
        expect(sanitizeStaticEntry({ id: "x", title: "T", category: "C", href: "javascript:alert(1)" })).toBeNull();
        // Permission inconnue = rejet fail-closed (jamais une entrée libre).
        expect(
            sanitizeStaticEntry({
                id: "x",
                title: "Titre",
                category: "Donjon",
                href: "/dashboard/{guildId}/donjons-et-quetes",
                requires: "godMode",
            }),
        ).toBeNull();
        expect(
            sanitizeStaticEntry({
                id: "x",
                title: "Titre",
                category: "Donjon",
                href: "/dashboard/{guildId}/donjons-et-quetes",
                requires: "canViewQuests",
            })?.requires,
        ).toBe("canViewQuests");

        const sanitized = sanitizeStaticEntry({
            id: "x",
            title: "  Titre   propre ",
            category: "Donjon",
            href: "/dashboard/{guildId}/donjons-et-quetes",
            keywords: "x".repeat(500),
        });
        expect(sanitized?.requires).toBeUndefined();
        expect(sanitized?.title).toBe("Titre propre");
        expect((sanitized?.keywords ?? "").length).toBeLessThanOrEqual(240);
    });

    it("respecte la limite de suggestions et déduplique", () => {
        const duplicated = [...entries, ...entries];
        const results = searchStaticIndex(duplicated, "krala", { guildId: "guild-2", flags: allFlags, limit: 2 });
        expect(results.length).toBeLessThanOrEqual(2);
        const keys = results.map((item) => `${item.href}|${item.title}`);
        expect(new Set(keys).size).toBe(keys.length);
    });
});
