import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
    DEFAULT_SEASONAL_THEME,
    SEASONAL_PRESETS,
    parseSeasonalTheme,
    resolveActiveSeasonalTheme,
    resolveSeasonalSurface,
} from "@/lib/seasonal-theme";

describe("Décors saisonniers God — règle pure", () => {
    it("est désactivé par défaut et fail-closed sur une entrée invalide", () => {
        expect(parseSeasonalTheme(null)).toEqual(DEFAULT_SEASONAL_THEME);
        expect(parseSeasonalTheme(undefined)).toEqual(DEFAULT_SEASONAL_THEME);
        expect(parseSeasonalTheme({ preset: "invalide", enabled: true })).toEqual(DEFAULT_SEASONAL_THEME);
        expect(parseSeasonalTheme({ enabled: true, preset: "nowel", startDate: "28-12-2026" })).toEqual(
            DEFAULT_SEASONAL_THEME
        );
    });

    it("liste les 6 presets attendus (none + 5 saisons)", () => {
        expect(SEASONAL_PRESETS.map((p) => p.id)).toEqual([
            "none",
            "nowel",
            "halouine",
            "printemps",
            "ete",
            "anniversaire",
        ]);
    });

    it("désactive le décor quand enabled=false ou preset=none", () => {
        expect(resolveActiveSeasonalTheme({ enabled: false, preset: "nowel" }, "landing")).toBeNull();
        expect(resolveActiveSeasonalTheme({ enabled: true, preset: "none" }, "landing")).toBeNull();
    });

    it("respecte la portée landing / dashboard / both et exclut god/overlay", () => {
        const nowelLanding = { enabled: true, preset: "nowel", scope: "landing", intensity: "subtle" };
        expect(resolveActiveSeasonalTheme(nowelLanding, "landing")?.preset).toBe("nowel");
        expect(resolveActiveSeasonalTheme(nowelLanding, "dashboard")).toBeNull();

        const nowelDash = { enabled: true, preset: "nowel", scope: "dashboard", intensity: "ambient" };
        expect(resolveActiveSeasonalTheme(nowelDash, "landing")).toBeNull();
        expect(resolveActiveSeasonalTheme(nowelDash, "dashboard")?.intensity).toBe("ambient");

        expect(resolveSeasonalSurface("/")).toBe("landing");
        expect(resolveSeasonalSurface("/guides")).toBe("landing");
        expect(resolveSeasonalSurface("/dashboard/123456")).toBe("dashboard");
        expect(resolveSeasonalSurface("/god")).toBeNull();
        expect(resolveSeasonalSurface("/overlay/guide/1/slug")).toBeNull();
        expect(resolveSeasonalSurface("/api/health")).toBeNull();
    });

    it("respecte les dates optionnelles de début et de fin (inclusives UTC)", () => {
        const cfg = {
            enabled: true,
            preset: "nowel",
            scope: "both",
            intensity: "subtle",
            startDate: "2026-12-15",
            endDate: "2027-01-05",
        };
        expect(resolveActiveSeasonalTheme(cfg, "landing", new Date("2026-12-14T23:59:59Z"))).toBeNull();
        expect(resolveActiveSeasonalTheme(cfg, "landing", new Date("2026-12-15T00:00:00Z"))?.preset).toBe("nowel");
        expect(resolveActiveSeasonalTheme(cfg, "dashboard", new Date("2027-01-05T23:59:59Z"))?.preset).toBe("nowel");
        expect(resolveActiveSeasonalTheme(cfg, "landing", new Date("2027-01-06T00:00:00Z"))).toBeNull();
    });

    it("rejette une plage inversée (startDate > endDate) en fail-closed", () => {
        const cfg = {
            enabled: true,
            preset: "printemps",
            scope: "both",
            intensity: "subtle",
            startDate: "2026-06-01",
            endDate: "2026-05-01",
        };
        expect(parseSeasonalTheme(cfg)).toEqual(DEFAULT_SEASONAL_THEME);
    });
});

describe("Décors saisonniers God — câblage", () => {
    it("le panneau God, le DTO public et le layout racine exposent seasonalTheme", () => {
        const dto = readFileSync("src/lib/platform-config-public.ts", "utf8");
        expect(dto).toContain("seasonalTheme");
        const layout = readFileSync("src/app/layout.tsx", "utf8");
        expect(layout).toContain("SeasonalDecor");
        const panel = readFileSync("src/app/god/components/platform-config-panel.tsx", "utf8");
        expect(panel).toContain("seasonalTheme");
        expect(panel).toContain("Décors saisonniers");
        expect(panel).toContain("Enregistrer le décor");
        const decorCss = readFileSync("src/components/shared/seasonal-decor.css", "utf8");
        expect(decorCss).toContain("prefers-reduced-motion");
        expect(decorCss).toContain("pointer-events: none");
        expect(decorCss).toContain("z-index: 60");
    });

    it("le rendu Nowel affiche la neige et le bonnet discret sans bloquer les clics", () => {
        const decor = readFileSync("src/components/shared/seasonal-decor.tsx", "utf8");
        expect(decor).toContain("sigil-seasonal-cap");
        expect(decor).toContain("sigil-seasonal-ledge");
    });
});
