import { describe, expect, it } from "vitest";
import {
    COPILOT_CARD_KINDS,
    COPILOT_DOMAINS,
    COPILOT_ENDPOINT,
    COPILOT_ERROR_CODES,
    COPILOT_LIMITS,
    copilotRequestSchema,
    isCopilotErrorResponse,
    type CopilotResponse,
} from "@/lib/search/contract";

describe("contrat du copilote de recherche", () => {
    it("expose des bornes saines et cohérentes", () => {
        expect(COPILOT_LIMITS.maxQueryLength).toBeLessThanOrEqual(200);
        expect(COPILOT_LIMITS.maxDomainsPerQuery).toBeLessThanOrEqual(5);
        expect(COPILOT_LIMITS.perDomainCards).toBeLessThanOrEqual(COPILOT_LIMITS.maxCards);
        expect(COPILOT_LIMITS.toolTimeoutMs).toBeLessThanOrEqual(500);
        expect(COPILOT_LIMITS.factsMax).toBeLessThanOrEqual(5);
        expect(COPILOT_ENDPOINT.startsWith("/api/")).toBe(true);
    });

    it("ne contient aucun domaine hors dashboard (God, VPS, secrets, guildes)", () => {
        const forbidden = ["god", "vps", "infra", "secrets", "platform", "guilds", "otherGuilds"];
        for (const domain of COPILOT_DOMAINS) {
            for (const bad of forbidden) {
                expect(domain.toLowerCase()).not.toContain(bad);
            }
        }
    });

    it("a des domaines et types de cartes uniques", () => {
        expect(new Set(COPILOT_DOMAINS).size).toBe(COPILOT_DOMAINS.length);
        expect(new Set(COPILOT_CARD_KINDS).size).toBe(COPILOT_CARD_KINDS.length);
        expect(new Set(COPILOT_ERROR_CODES).size).toBe(COPILOT_ERROR_CODES.length);
    });

    it("accepte une requête valide et applique trim", () => {
        const parsed = copilotRequestSchema.safeParse({ query: "  stuff eau 200 Iop  ", guildId: "123456789012345678" });
        expect(parsed.success).toBe(true);
        if (parsed.success) {
            expect(parsed.data.query).toBe("stuff eau 200 Iop");
        }
    });

    it("refuse les requêtes vides, trop longues, avec caractères de contrôle ou guildId invalide", () => {
        expect(copilotRequestSchema.safeParse({ query: "   ", guildId: "123456789012345678" }).success).toBe(false);
        expect(
            copilotRequestSchema.safeParse({
                query: "a".repeat(COPILOT_LIMITS.maxQueryLength + 1),
                guildId: "123456789012345678",
            }).success,
        ).toBe(false);
        expect(copilotRequestSchema.safeParse({ query: "hello\u0007", guildId: "123456789012345678" }).success).toBe(false);
        expect(copilotRequestSchema.safeParse({ query: "stuff", guildId: "abc" }).success).toBe(false);
        expect(copilotRequestSchema.safeParse({ query: "stuff", guildId: "1".repeat(21) }).success).toBe(false);
    });

    it("distingue une réponse valide d'une erreur typée", () => {
        const ok: CopilotResponse = {
            query: "stuff",
            answer: "",
            cards: [],
            sources: [],
            suggestions: [],
            degraded: false,
        };
        expect(isCopilotErrorResponse(ok)).toBe(false);
        expect(isCopilotErrorResponse({ error: "RATE_LIMITED" })).toBe(true);
    });
});
