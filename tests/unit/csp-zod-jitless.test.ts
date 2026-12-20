/**
 * 🛡️ CSP stricte + Zod v4 : le sondage `Function("")` de Zod déclenchait des
 * rapports `securitypolicyviolation` (`blockedUri: "eval"`) sur toutes les pages
 * embarquant Zod côté client. Le bootstrap `jitless` en tête de `<body>` (nonce
 * CSP) coupe le sondage avant l'évaluation des chunks.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { ZOD_JITLESS_BOOTSTRAP } from "@/lib/zod-jitless";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

describe("Zod v4 jitless — plus de rapport CSP `eval`", () => {
    it("le bootstrap pose `__zod_globalConfig.jitless = true` sur le global", () => {
        const context: Record<string, unknown> = {};
        vm.runInNewContext(ZOD_JITLESS_BOOTSTRAP, context);
        const g = context as { __zod_globalConfig?: { jitless?: boolean } };
        expect(g.__zod_globalConfig?.jitless).toBe(true);
    });

    it("le bootstrap préserve une config existante et ne jette jamais", () => {
        const context: Record<string, unknown> = { __zod_globalConfig: { custom: 42 } };
        vm.runInNewContext(ZOD_JITLESS_BOOTSTRAP, context);
        const g = context as { __zod_globalConfig?: { jitless?: boolean; custom?: number } };
        expect(g.__zod_globalConfig).toMatchObject({ jitless: true, custom: 42 });
    });

    it("le layout racine injecte le script avec le nonce, avant ThemeProvider", () => {
        const layout = read("src/app/layout.tsx");
        expect(layout).toContain('import("@/lib/zod-jitless")');
        expect(layout).toContain("<script nonce={nonce} dangerouslySetInnerHTML={{ __html: ZOD_JITLESS_BOOTSTRAP }} />");
        const scriptIdx = layout.indexOf("ZOD_JITLESS_BOOTSTRAP");
        const themeIdx = layout.indexOf("<ThemeProvider");
        expect(scriptIdx).toBeGreaterThan(-1);
        expect(themeIdx).toBeGreaterThan(scriptIdx);
    });

    it("la CSP de production reste sans 'unsafe-eval'", () => {
        const csp = read("src/lib/csp.ts");
        expect(csp).toContain("isProd ? [] : [\"'unsafe-eval'\"]");
        expect(csp).not.toContain('"\'unsafe-eval\'",');
    });
});
