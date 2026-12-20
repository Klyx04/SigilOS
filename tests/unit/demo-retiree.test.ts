/**
 * Démo publique retirée (décision user du 20/12/2026).
 *
 * La landing ne montre plus de démonstration de modules : les routes `/demo*`, la source
 * statique `src/lib/demo`, ses composants, son entrée de télémétrie et ses clés i18n
 * sont supprimés en même temps que le verrou `demo-publique.test.ts` qui les décrivait.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { isPublicRoute } from "@/lib/public-routes";
import { PUBLIC_SCREEN_RULES, publicScreenKey } from "@/lib/telemetry/public";

const read = (path: string) => readFileSync(path, "utf8");

describe("démo publique retirée", () => {
    it("les routes et la source de démonstration n'existent plus", () => {
        expect(existsSync("src/app/demo")).toBe(false);
        expect(existsSync("src/lib/demo")).toBe(false);
        expect(existsSync("src/components/demo")).toBe(false);
    });

    it("`/demo` n'est plus une route publique ni un écran de télémétrie", () => {
        expect(isPublicRoute("/demo")).toBe(false);
        expect(isPublicRoute("/demo/annuaire")).toBe(false);
        expect(read("src/lib/public-routes.ts")).not.toContain('"/demo"');
        expect(publicScreenKey("/demo")).toBeNull();
        expect(PUBLIC_SCREEN_RULES.some((rule) => rule.key === "demo" || rule.prefixes.includes("/demo"))).toBe(false);
    });

    it("les locutions i18n de la démo sont retirées des deux langues", () => {
        for (const locale of ["fr", "en"] as const) {
            const code = read(`src/lib/i18n/locales/${locale}.ts`);
            expect(code, `${locale} porte encore demoPage`).not.toContain("demoPage:");
        }
    });
});
