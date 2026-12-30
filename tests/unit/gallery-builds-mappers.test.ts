/**
 * Galerie Stuff — table dédiée `GalleryBuild` (6b) : règles pures + verrous de source.
 *
 * La lecture paginée/triée passe par `db.galleryBuild` (index SQL) au lieu de charger
 * tous les profils + JSON en mémoire ; le JSON `UserProfile.dofusBookLinks` reste
 * écrit (double écriture) et sert de secours. Migration additive + backfill idempotent.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
    computeNextRefreshAt,
    galleryBuildExternalId,
    galleryBuildThumbnail,
    isGalleryLink,
    nextRefreshDelayDays,
    normalizeGalleryTags,
    parseDofusbookIdFromUrl,
    resolveGalleryClassId,
} from "@/lib/gallery-build-mappers";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("règles pures — liens de la galerie", () => {
    it("parse les identifiants Dofusbook (équipement et d-bk) et ignore le reste", () => {
        expect(parseDofusbookIdFromUrl("https://dofusbook.net/equipement/12345")).toBe("12345");
        expect(parseDofusbookIdFromUrl("https://dofusbook.net/equipement/forgelance/987")).toBe("987");
        expect(parseDofusbookIdFromUrl("https://d-bk.net/fr/d/AbC123")).toBe("AbC123");
        expect(parseDofusbookIdFromUrl("https://example.com/x")).toBeNull();
        expect(parseDofusbookIdFromUrl(null)).toBeNull();
    });

    it("identifiant externe stable : id du lien sinon profil-index (aligné BuildVote)", () => {
        expect(galleryBuildExternalId("prof1", 0, { id: "build-abc" })).toBe("build-abc");
        expect(galleryBuildExternalId("prof1", 2, {})).toBe("prof1-2");
        expect(galleryBuildExternalId("prof1", 0, { id: "" })).toBe("prof1-0");
    });

    it("refuse les liens sans url/nom et DofusRoom", () => {
        expect(isGalleryLink({ url: "https://dofusbook.net/equipement/1", name: "Build" })).toBe(true);
        expect(isGalleryLink({ url: "", name: "Build" })).toBe(false);
        expect(isGalleryLink({ url: "https://dofusbook.net/equipement/1", name: "" })).toBe(false);
        expect(isGalleryLink({ url: "https://dofusroom.com/x", name: "Build" })).toBe(false);
    });

    it("normalise les tags (trim, dédoublonnage, bornes)", () => {
        expect(normalizeGalleryTags([" feu ", "feu", "pvp", 42, ""])).toEqual(["feu", "pvp"]);
        expect(normalizeGalleryTags(null)).toEqual([]);
    });

    it("canonise la classe (ordre Dofusbook) et garde un repli brut", () => {
        expect(resolveGalleryClassId({ classId: "forgelance" })).toBe("19");
        expect(resolveGalleryClassId({ previewData: { classId: 9 } })).toBe("9");
        expect(resolveGalleryClassId({}, "cra")).toBe("9");
        expect(resolveGalleryClassId({ classId: "inconnue" })).toBe("inconnue");
    });

    it("repli de vignette : preview d'abord, sinon render Dofusbook numérique", () => {
        expect(galleryBuildThumbnail("https://dofusbook.net/equipement/123", { thumbnail: "https://x/y.png" })).toBe("https://x/y.png");
        expect(galleryBuildThumbnail("https://dofusbook.net/equipement/123", null)).toBe("https://static.dofusbook.net/equipement/render/123.png");
        expect(galleryBuildThumbnail("https://d-bk.net/fr/d/AbC", null)).toBeNull();
    });

    it("TTL de rafraîchissement : 7 / 14 / 30 jours selon les votes", () => {
        expect(nextRefreshDelayDays(0)).toBe(30);
        expect(nextRefreshDelayDays(3)).toBe(14);
        expect(nextRefreshDelayDays(10)).toBe(7);
        const base = new Date("2026-12-28T12:00:00.000Z");
        expect(computeNextRefreshAt(base, 3).getTime() - base.getTime()).toBe(14 * 24 * 60 * 60 * 1000);
    });
});

describe("table GalleryBuild — migration et lecture SQL", () => {
    it("le schéma Prisma porte le modèle et ses index", () => {
        const schema = read("prisma/schema.prisma");
        expect(schema).toContain("model GalleryBuild {");
        expect(schema).toContain("@@unique([guildId, buildId])");
        expect(schema).toContain("@@index([guildId, updatedAt])");
        expect(schema).toContain("@@index([guildId, classId])");
        expect(schema).toContain("@@index([guildId, nextRefreshAt])");
        expect(schema).toContain("galleryBuilds              GalleryBuild[]");
    });

    it("la migration additive existe avec l'index GIN sur les tags", () => {
        const migration = "prisma/migrations/20271228150000_add_gallery_build/migration.sql";
        expect(existsSync(path.join(ROOT, migration))).toBe(true);
        const sql = read(migration);
        expect(sql).toContain('CREATE TABLE "GalleryBuild"');
        expect(sql).toContain('CREATE UNIQUE INDEX "GalleryBuild_guildId_buildId_key"');
        expect(sql).toContain("USING GIN (\"tags\")");
        expect(sql).toContain('FOREIGN KEY ("profileId") REFERENCES "UserProfile"("id") ON DELETE CASCADE');
    });

    it("la lecture paginée utilise la table (plus de chargement de tous les profils)", () => {
        const actions = read("src/server/actions/gallery-actions.ts");
        const start = actions.indexOf("export async function getStuffGalleryPage");
        const end = actions.indexOf("export async function refreshBuildMetadata");
        const fn = actions.slice(start, end);
        expect(fn).toContain("ensureGuildGalleryBuilds");
        expect(fn).toContain("db.galleryBuild.findMany");
        expect(fn).toContain("db.galleryBuild.count");
        expect(fn).toContain("skip: offset");
        expect(fn).toContain("take: PAGE_SIZE");
        expect(fn).not.toContain("db.userProfile.findMany");
        expect(fn).not.toContain("allVotes");
    });

    it("les écritures double-écrivent la table (profil, vote, variante, partage, suppression)", () => {
        expect(read("src/server/actions/gallery-actions.ts")).toContain("upsertGalleryBuildFromLink");
        expect(read("src/server/actions/gallery-actions.ts")).toContain("setGalleryBuildDiscordMessageId");
        expect(read("src/server/actions/gallery-actions.ts")).toContain("deleteGalleryBuildByDiscordMessage");
        expect(read("src/server/actions/profile-actions.ts")).toContain("syncProfileGalleryBuilds");
        const votes = read("src/server/actions/vote-actions.ts");
        expect(votes).toContain("galleryBuild.updateMany");
        expect(votes).toContain("votesCount: { increment: 1 }");
        expect(votes).toContain("votesCount: { decrement: 1 }");
        expect(read("src/server/actions/lifecycle-actions.ts")).toContain("db.galleryBuild.deleteMany");
    });

    it("le backfill idempotent est marqué en Redis et l'upsert prévoit le suivi de refresh", () => {
        const helper = read("src/server/gallery-builds.ts");
        expect(helper).toContain("ensureGuildGalleryBuilds");
        expect(helper).toContain("GALLERY_BACKFILL_MARKER_PREFIX");
        expect(helper).toContain("nextRefreshAt");
        expect(helper).toContain("lastSyncedAt");
        expect(helper).toContain("syncStatus");
    });
});
