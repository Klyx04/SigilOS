import { describe, expect, it } from "vitest";
import {
    PROXY_IMAGE_URL_MAX_LENGTH,
    QUEST_SEARCH_DEFAULT_LIMIT,
    QUEST_SEARCH_MAX_LIMIT,
    SEARCH_QUERY_MAX_LENGTH,
    clampQuestSearchLimit,
    isProxyImageUrlTooLong,
    isSearchQueryTooLong,
} from "@/lib/public-api-bounds";

describe("public-api-bounds — bornes des entrées publiques", () => {
    it("borne limit des quêtes entre 1 et 50 (défaut 8)", () => {
        expect(QUEST_SEARCH_DEFAULT_LIMIT).toBe(8);
        expect(QUEST_SEARCH_MAX_LIMIT).toBe(50);
        expect(clampQuestSearchLimit(null)).toBe(8);
        expect(clampQuestSearchLimit("")).toBe(8);
        expect(clampQuestSearchLimit("abc")).toBe(8);
        expect(clampQuestSearchLimit("NaN")).toBe(8);
        expect(clampQuestSearchLimit("0")).toBe(1);
        expect(clampQuestSearchLimit("-5")).toBe(1);
        expect(clampQuestSearchLimit("12")).toBe(12);
        expect(clampQuestSearchLimit("12.9")).toBe(12);
        expect(clampQuestSearchLimit("100000")).toBe(50);
        expect(clampQuestSearchLimit("Infinity")).toBe(8);
    });

    it("borne la longueur des recherches (100 caractères)", () => {
        expect(SEARCH_QUERY_MAX_LENGTH).toBe(100);
        expect(isSearchQueryTooLong("a".repeat(100))).toBe(false);
        expect(isSearchQueryTooLong("a".repeat(101))).toBe(true);
    });

    it("borne la longueur d'URL du proxy-image (2048 caractères)", () => {
        expect(PROXY_IMAGE_URL_MAX_LENGTH).toBe(2048);
        const prefix = "https://example.test/";
        expect(isProxyImageUrlTooLong(prefix + "a".repeat(2048 - prefix.length))).toBe(false);
        expect(isProxyImageUrlTooLong(prefix + "a".repeat(2049 - prefix.length))).toBe(true);
    });
});
