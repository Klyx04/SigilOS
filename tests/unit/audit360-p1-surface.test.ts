import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
    toPublicPlatformConfig,
    toPublicLayoutConfig,
} from "@/lib/platform-config-public";
import { isPublicApiRoute } from "@/lib/public-api-routes";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

function hasUseServerDirective(source: string): boolean {
    return source
        .split("\n")
        .slice(0, 5)
        .some((line) => /^\s*["']use server["']\s*;?\s*$/.test(line));
}

function exportedFunctionBody(source: string, name: string): string | null {
    const startMatch = new RegExp(`export\\s+async\\s+function\\s+${name}\\s*\\(`).exec(source);
    if (!startMatch) return null;
    const start = startMatch.index;
    const rest = source.slice(start);
    // Fin approximative : prochaine déclaration export (ou fin de fichier).
    const nextExport = /\nexport\s+/.exec(rest.slice(1));
    return nextExport ? rest.slice(0, nextExport.index + 1) : rest;
}

describe("audit360-p1 — configuration plateforme exposée (CYB-01)", () => {
    it("le DTO public du DofusDex/NSFW ne garde que les champs utilitaires", () => {
        const dto = toPublicPlatformConfig({
            nsfwFilterEnabled: false,
            maintenanceMessage: "Retour à 18 h",
        } as any);
        expect(dto).toEqual({
            nsfwFilterEnabled: false,
            maintenanceMessage: "Retour à 18 h",
        });
        expect(Object.keys(dto).sort()).toEqual(["maintenanceMessage", "nsfwFilterEnabled"]);
    });

    it("le DTO public tolère une ligne absente avec les valeurs par défaut", () => {
        expect(toPublicPlatformConfig(null)).toEqual({
            nsfwFilterEnabled: true,
            maintenanceMessage: null,
        });
    });

    it("le layout public ne reçoit que les drapeaux d'affichage allowlistés", () => {
        const dto = toPublicLayoutConfig({
            donationsEnabled: false,
            forceDarkMode: true,
            maintenanceMode: true,
            autoOnboardingEnabled: false,
        } as any);
        expect(dto).toEqual({
            donationsEnabled: false,
            forceDarkMode: true,
            maintenanceMode: true,
            autoOnboardingEnabled: false,
            seasonalTheme: {
                enabled: false,
                preset: "none",
                scope: "both",
                intensity: "subtle",
                startDate: null,
                endDate: null,
            },
        });
        expect(Object.keys(dto).sort()).toEqual([
            "autoOnboardingEnabled",
            "donationsEnabled",
            "forceDarkMode",
            "maintenanceMode",
            "seasonalTheme",
        ]);
    });

    it("platform-config-actions sélectionne explicitement les champs publics", () => {
        const src = read("src/server/actions/platform-config-actions.ts");
        expect(src).toContain("select: PUBLIC_LAYOUT_CONFIG_SELECT");
        expect(src).not.toMatch(/findUnique\(\{\s*where:\s*\{\s*id:\s*["']singleton["']\s*\}\s*\}\)/);
    });

    it("l'action publique de config ne renvoie que le DTO allowlisté", () => {
        const src = read("src/server/actions/changelog-actions.ts");
        const body = exportedFunctionBody(src, "getPublicPlatformConfig");
        expect(body, "getPublicPlatformConfig absente").not.toBeNull();
        expect(body!).toContain("PUBLIC_PLATFORM_CONFIG_SELECT");
        expect(body!).toContain("toPublicPlatformConfig");
    });

    it("la config complète de changelog-actions reste réservée au God", () => {
        const src = read("src/server/actions/changelog-actions.ts");
        const body = exportedFunctionBody(src, "getPlatformConfig");
        expect(body, "getPlatformConfig absente").not.toBeNull();
        expect(body!).toContain("isSuperAdmin()");
    });

    it("les hooks client et la page maintenance consomment l'action publique", () => {
        for (const file of [
            "src/hooks/use-nsfw-detector.ts",
            "src/lib/safety-client.ts",
            "src/app/maintenance/page.tsx",
        ]) {
            const src = read(file);
            expect(src, file).toContain("getPublicPlatformConfig");
            expect(src, file).not.toContain("import { getPlatformConfig }");
        }
    });
});

describe("audit360-p1 — surface Server Actions assainie (CYB-03)", () => {
    it("les modules internes ne portent plus la directive use server", () => {
        for (const file of [
            "src/server/actions/loan-reminder-actions.ts",
            "src/server/actions/service-request-cleanup-actions.ts",
            "src/server/actions/badge-actions.ts",
            "src/server/guild-admins.ts",
        ]) {
            const src = read(file);
            expect(hasUseServerDirective(src), `${file} ne doit pas être une Server Action`).toBe(false);
        }
    });

    it("getGuildAdminsWithPermission vit dans un module serveur interne", () => {
        const helper = read("src/server/guild-admins.ts");
        expect(helper).toContain("export async function getGuildAdminsWithPermission");
        const adminActions = read("src/server/actions/admin-actions.ts");
        expect(adminActions).not.toMatch(/export\s+async\s+function\s+getGuildAdminsWithPermission/);
        expect(read("src/server/actions/mission-actions.ts")).toContain("@/server/guild-admins");
        expect(read("src/server/actions/storage-actions.ts")).toContain("@/server/guild-admins");
    });
});

describe("audit360-p1 — /api/dj/minimap accessible à Discord (CYB-06)", () => {
    it("la route est dans la liste publique exacte utilisée par le proxy", () => {
        expect(isPublicApiRoute("GET", "/api/dj/minimap")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/dj/minimap")).toBe(false);
        const proxy = read("src/proxy.ts");
        expect(proxy).toContain("isPublicApiRoute(req.method, nextUrl.pathname)");
    });
});

describe("audit360-p1 — exec remplacé par execFile (CYB-10)", () => {
    it("dofus-v3-actions utilise execFile avec des arguments séparés", () => {
        const src = read("src/server/actions/dofus-v3-actions.ts");
        expect(src).toContain("execFile");
        expect(src).not.toMatch(/\bexec\s*\(/);
        expect(src).not.toContain("`node ${scriptPath}");
    });

    it("dofus-quest-admin-actions utilise execFile avec des arguments séparés", () => {
        const src = read("src/server/actions/dofus-quest-admin-actions.ts");
        expect(src).toContain("execFile");
        expect(src).not.toMatch(/\bexec\s*\(/);
        expect(src).not.toContain("`npx tsx");
    });
});
