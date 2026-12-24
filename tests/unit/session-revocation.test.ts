import { describe, expect, it } from "vitest";
import { sessionRevocationKey, SESSION_REVOCATION_TTL_SECONDS } from "@/lib/session-revocation";

describe("sessionRevocationKey — clé stable et bornée", () => {
    it("préfixe par utilisateur interne", () => {
        expect(sessionRevocationKey("user-1")).toBe("auth:revoked:user:user-1");
    });

    it("borne la durée à la fenêtre max du JWT (7 jours)", () => {
        expect(SESSION_REVOCATION_TTL_SECONDS).toBe(7 * 24 * 60 * 60);
    });
});
