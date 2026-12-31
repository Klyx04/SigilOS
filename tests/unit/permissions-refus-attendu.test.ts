import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const PAGE = readFileSync("src/app/dashboard/[guildId]/admin/permissions/page.tsx", "utf8");
const CODE = PAGE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

describe("Permissions — refus d'accès attendu (Sentry JAVASCRIPT-NEXTJS-3P)", () => {
    it("« Forbidden: Admin access required » est traité en warn + AccessDenied, pas en error Sentry", () => {
        expect(CODE).toContain('message === "Forbidden: Admin access required"');
        expect(CODE).toMatch(/logger\.warn\("\[Permissions\] Accès refusé/);
        const refusal = CODE.indexOf('message === "Forbidden: Admin access required"');
        const errorLog = CODE.indexOf('logger.error("[Permissions] Récupération Discord impossible"');
        expect(refusal).toBeGreaterThan(-1);
        expect(errorLog).toBeGreaterThan(refusal);
        const between = CODE.slice(refusal, errorLog);
        expect(between).toContain("return <AccessDenied />");
    });

    it("une vraie panne Discord reste en error et ne loggue pas le snowflake de guilde", () => {
        expect(CODE).toContain('logger.error("[Permissions] Récupération Discord impossible", { error: message })');
        const start = CODE.indexOf('logger.error("[Permissions] Récupération Discord impossible"');
        const call = CODE.slice(start, CODE.indexOf(");", start) + 2);
        expect(call).not.toContain("guildId");
    });
});
