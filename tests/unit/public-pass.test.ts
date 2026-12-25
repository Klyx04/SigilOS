import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
    PUBLIC_PASS_TTL_SECONDS,
    getPublicPassRemainingSeconds,
    mintPublicPass,
    verifyPublicPass,
} from "@/lib/public-pass";

const SECRET = "0123456789abcdef0123456789abcdef";
const NOW = 1_800_000_000_000;

describe("public-pass — jeton éphémère signé (cookie de passage public)", () => {
    it("un jeton fraîchement émis est valide et donne son temps restant", () => {
        const token = mintPublicPass(NOW, SECRET);
        expect(token).toMatch(/^v1\.\d+\.[0-9a-f]{64}$/);
        expect(verifyPublicPass(token, NOW, SECRET)).toBe(true);
        expect(verifyPublicPass(token, NOW + 29 * 60_000, SECRET)).toBe(true);
        const remaining = getPublicPassRemainingSeconds(token, NOW, SECRET);
        expect(remaining).toBe(PUBLIC_PASS_TTL_SECONDS);
    });

    it("expire après le TTL", () => {
        const token = mintPublicPass(NOW, SECRET);
        const afterExpiry = NOW + (PUBLIC_PASS_TTL_SECONDS + 1) * 1000;
        expect(verifyPublicPass(token, afterExpiry, SECRET)).toBe(false);
        expect(getPublicPassRemainingSeconds(token, afterExpiry, SECRET)).toBeNull();
    });

    it("refuse un jeton falsifié, tronqué ou signé avec un autre secret", () => {
        const token = mintPublicPass(NOW, SECRET)!;
        expect(verifyPublicPass(token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"), NOW, SECRET)).toBe(false);
        expect(verifyPublicPass(token, NOW, "another-secret-0123456789abcdef")).toBe(false);
        expect(verifyPublicPass("v1.123", NOW, SECRET)).toBe(false);
        expect(verifyPublicPass("v2.9999999999." + "a".repeat(64), NOW, SECRET)).toBe(false);
        expect(verifyPublicPass(null, NOW, SECRET)).toBe(false);
        expect(verifyPublicPass(token, NOW, "")).toBe(false);
    });

    it("refuse une expiration anormalement lointaine (jeton forgé dans le futur)", () => {
        const far = Math.floor(NOW / 1000) + PUBLIC_PASS_TTL_SECONDS + 3600;
        // Même avec le bon HMAC, une expiration hors fenêtre TTL est refusée.
        const mac = createHmac("sha256", SECRET).update(`sigilos-public-pass:v1:${far}`).digest("hex");
        expect(verifyPublicPass(`v1.${far}.${mac}`, NOW, SECRET)).toBe(false);
    });

    it("sans secret, aucun jeton n'est émis et rien n'est valide", () => {
        expect(mintPublicPass(NOW, "")).toBeNull();
        const token = mintPublicPass(NOW, SECRET);
        expect(verifyPublicPass(token, NOW, "")).toBe(false);
    });
});
