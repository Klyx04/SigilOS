import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";

vi.mock("@/lib/logger", () => ({
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { signStorageUrl, verifyStorageToken } from "@/lib/storage-utils";

/**
 * AUD-04 (audit 13/11/2026) — la branche « legacy » (HMAC nu, sans expiration,
 * signé avec AUTH_SECRET) est retirée depuis le 16/12/2026 : l'ancien format est
 * toujours refusé, même avec AUTH_SECRET et une date de coupure encore future.
 * Seul le format `<expiry>.<hmac>` signé avec `STORAGE_SIGNING_SECRET` est accepté.
 */
const PATH = "proofs/guilde-interne/preuve.webp";
const AUTH_SECRET = "a".repeat(32);
const SIGNING_SECRET = "b".repeat(32);

function legacyToken(path: string): string {
    return createHmac("sha256", AUTH_SECRET).update(path).digest("hex");
}

const ORIGINAL_AUTH = process.env.AUTH_SECRET;
const ORIGINAL_SIGN = process.env.STORAGE_SIGNING_SECRET;
const ORIGINAL_CUTOFF = process.env.STORAGE_LEGACY_TOKENS_UNTIL;

beforeEach(() => {
    process.env.AUTH_SECRET = AUTH_SECRET;
    process.env.STORAGE_SIGNING_SECRET = SIGNING_SECRET;
    delete process.env.STORAGE_LEGACY_TOKENS_UNTIL;
});

afterEach(() => {
    if (ORIGINAL_AUTH === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = ORIGINAL_AUTH;
    if (ORIGINAL_SIGN === undefined) delete process.env.STORAGE_SIGNING_SECRET;
    else process.env.STORAGE_SIGNING_SECRET = ORIGINAL_SIGN;
    if (ORIGINAL_CUTOFF === undefined) delete process.env.STORAGE_LEGACY_TOKENS_UNTIL;
    else process.env.STORAGE_LEGACY_TOKENS_UNTIL = ORIGINAL_CUTOFF;
});

describe("jetons de stockage — ancien format refusé, expiration du format signé", () => {
    it("refuse un jeton legacy même si AUTH_SECRET est configuré", () => {
        expect(verifyStorageToken(PATH, legacyToken(PATH))).toBe(false);
    });

    it("refuse un jeton legacy même si STORAGE_LEGACY_TOKENS_UNTIL est encore dans le futur", () => {
        process.env.STORAGE_LEGACY_TOKENS_UNTIL = new Date(Date.now() + 86_400_000).toISOString();
        expect(verifyStorageToken(PATH, legacyToken(PATH))).toBe(false);
    });

    it("refuse un HMAC nu dont la forme n'a pas de point (aucun repli)", () => {
        expect(verifyStorageToken(PATH, createHmac("sha256", SIGNING_SECRET).update(PATH).digest("hex"))).toBe(false);
    });

    it("accepte un jeton neuf valide et refuse un jeton expiré", () => {
        expect(verifyStorageToken(PATH, signStorageUrl(PATH, 3_600))).toBe(true);
        expect(verifyStorageToken(PATH, signStorageUrl(PATH, -1))).toBe(false);
    });

    it("refuse un jeton neuf émis pour un autre chemin", () => {
        expect(verifyStorageToken("proofs/autre/preuve.webp", signStorageUrl(PATH, 3_600))).toBe(false);
    });

    it("refuse un jeton vide ou mal formé", () => {
        expect(verifyStorageToken(PATH, "")).toBe(false);
        expect(verifyStorageToken(PATH, "pasunjeton")).toBe(false);
        expect(verifyStorageToken(PATH, ".abc")).toBe(false);
    });
});
