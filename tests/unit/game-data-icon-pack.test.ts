/**
 * Lot F7 — contrat pur du pack d'icônes client (manifeste borné, familles, noms de fichiers).
 */

import { describe, expect, it } from "vitest";
import {
    GAME_DATA_ICON_FAMILIES,
    GAME_DATA_ICON_FAMILY_LABEL,
    GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES,
    GAME_DATA_ICON_MAX_TOTAL_ENTRIES,
    gameDataIconPackEntrySchema,
    gameDataIconPackManifestSchema,
    gameDataIconTargetFileName,
    isGameDataIconFamily,
    isValidWebpIcon,
} from "@/lib/game-data-icon-pack";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

function chunk(overrides: Record<string, unknown> = {}) {
    return {
        index: 0,
        sha256: SHA_A,
        gzip_bytes: 1024,
        uncompressed_bytes: 2048,
        content_sha256: SHA_B,
        entries: 2,
        ...overrides,
    };
}

function manifest(overrides: Record<string, unknown> = {}) {
    return {
        icon_pack_schema: 1,
        client: { version: "3.8.4.9", environment: "release", unity_version: "6000.3.16f1" },
        scale: "2x",
        chunks: [chunk()],
        totals: { entries: 2, bytes: 4096, chunks: 1 },
        ...overrides,
    };
}

function webp(size = 120): Buffer {
    const buffer = Buffer.alloc(size, 7);
    buffer.write("RIFF", 0, "ascii");
    buffer.write("WEBP", 8, "ascii");
    return buffer;
}

describe("registre des familles d'icônes client", () => {
    it("expose 7 familles fermées avec un libellé FR", () => {
        expect(GAME_DATA_ICON_FAMILIES).toEqual([
            "items",
            "monsters",
            "monster_sprites",
            "spells",
            "achievements",
            "challenges",
            "npcs",
        ]);
        for (const family of GAME_DATA_ICON_FAMILIES) {
            expect(isGameDataIconFamily(family)).toBe(true);
            expect(GAME_DATA_ICON_FAMILY_LABEL[family]).toBeTruthy();
        }
        expect(isGameDataIconFamily("world_maps")).toBe(false);
        expect(isGameDataIconFamily("ITEMS")).toBe(false);
    });

    it("nomme les fichiers cibles comme le proxy et l'app les lisent", () => {
        expect(gameDataIconTargetFileName("items", 19591)).toBe("19591.webp");
        expect(gameDataIconTargetFileName("monsters", 31)).toBe("31.webp");
        expect(gameDataIconTargetFileName("monster_sprites", 3)).toBe("3.sprite.webp");
        expect(gameDataIconTargetFileName("spells", 15561)).toBe("sort_15561.webp");
        expect(gameDataIconTargetFileName("achievements", 203)).toBe("203.webp");
        expect(gameDataIconTargetFileName("challenges", 977)).toBe("977.webp");
        expect(gameDataIconTargetFileName("npcs", 2205)).toBe("2205.webp");
        expect(() => gameDataIconTargetFileName("items", 0)).toThrow();
    });
});

describe("validation WebP des icônes", () => {
    it("accepte un WebP RIFF borné et refuse le reste", () => {
        expect(isValidWebpIcon(webp())).toBe(true);
        expect(isValidWebpIcon(Buffer.alloc(120, 1))).toBe(false);
        expect(isValidWebpIcon(webp(50))).toBe(false);
        const png = Buffer.alloc(120, 1);
        png.write("\x89PNG", 0, "binary");
        expect(isValidWebpIcon(png)).toBe(false);
    });
});

describe("manifeste du pack d'icônes — Zod borné", () => {
    it("accepte un manifeste valide", () => {
        const parsed = gameDataIconPackManifestSchema.safeParse(manifest());
        expect(parsed.success).toBe(true);
    });

    it("refuse des index non consécutifs et un total incohérent", () => {
        expect(
            gameDataIconPackManifestSchema.safeParse(
                manifest({
                    chunks: [chunk({ index: 1 })],
                }),
            ).success,
        ).toBe(false);
        expect(
            gameDataIconPackManifestSchema.safeParse(
                manifest({
                    chunks: [chunk({ entries: 2 }), chunk({ index: 1, entries: 3 })],
                    totals: { entries: 4, bytes: 4096, chunks: 2 },
                }),
            ).success,
        ).toBe(false);
        expect(
            gameDataIconPackManifestSchema.safeParse(
                manifest({ totals: { entries: 2, bytes: 4096, chunks: 2 } }),
            ).success,
        ).toBe(false);
    });

    it("refuse un chunk trop gros, trop d'entrées ou une échelle inconnue", () => {
        expect(
            gameDataIconPackManifestSchema.safeParse(
                manifest({ chunks: [chunk({ gzip_bytes: GAME_DATA_ICON_MAX_CHUNK_GZIP_BYTES + 1 })] }),
            ).success,
        ).toBe(false);
        expect(
            gameDataIconPackManifestSchema.safeParse(
                manifest({
                    totals: {
                        entries: GAME_DATA_ICON_MAX_TOTAL_ENTRIES + 1,
                        bytes: 4096,
                        chunks: 1,
                    },
                }),
            ).success,
        ).toBe(false);
        expect(gameDataIconPackManifestSchema.safeParse(manifest({ scale: "4x" })).success).toBe(false);
    });
});

describe("entrée d'un chunk d'icônes", () => {
    it("accepte une entrée base64 WebP et refuse une famille ou un base64 invalide", () => {
        const valid = {
            family: "items",
            target: 19591,
            source: 17400,
            data: webp().toString("base64"),
        };
        expect(gameDataIconPackEntrySchema.safeParse(valid).success).toBe(true);
        expect(gameDataIconPackEntrySchema.safeParse({ ...valid, family: "maps" }).success).toBe(false);
        expect(gameDataIconPackEntrySchema.safeParse({ ...valid, target: 0 }).success).toBe(false);
        expect(gameDataIconPackEntrySchema.safeParse({ ...valid, data: "pas-du-base64!!" }).success).toBe(false);
    });
});
