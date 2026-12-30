import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");

describe("Staff / Admin — DA Gouache Wakfu", () => {
    it("le layout admin applique la portée DA Gouache et la classe da-admin-page à toutes les pages Staff", () => {
        const layoutPath = "src/app/dashboard/[guildId]/admin/layout.tsx";
        expect(existsSync(layoutPath)).toBe(true);
        const layout = read(layoutPath);
        expect(layout).toContain("DA_DASHBOARD_SCOPE");
        expect(layout).toContain("da-portal");
        expect(layout).toContain("da-admin-page");
    });

    it("la page d'accueil Staff monte l'en-tête peint UnifiedModuleHeader avec staff-qg.webp", () => {
        const page = read("src/app/dashboard/[guildId]/admin/page.tsx");
        expect(page).toContain("UnifiedModuleHeader");
        expect(page).toContain("gouache");
        expect(page).toContain("da-admin-header");
        expect(page).toContain("/assets/illustrations/admin/staff-qg.webp");
        expect(page).not.toContain("reg-shell");
        expect(page).not.toContain("reg-eyebrow");
    });

    it("l'illustration originale staff-qg.webp existe en WebP valide (> 10 Ko)", () => {
        const assetPath = "public/assets/illustrations/admin/staff-qg.webp";
        expect(existsSync(assetPath)).toBe(true);
        const buf = readFileSync(assetPath);
        expect(buf.slice(0, 4).toString("ascii")).toBe("RIFF");
        expect(buf.slice(8, 12).toString("ascii")).toBe("WEBP");
        expect(buf.length).toBeGreaterThan(10_000);
    });

    it("AdminCard adopte la matière Gouache sans couleur en dur", () => {
        const card = read("src/components/admin/admin-card.tsx");
        expect(card).toContain("da-admin-card");
        expect(card).not.toContain("fill-amber-400");
        expect(card).not.toContain("font-black");
    });

    it("da-wakfu.css déclare l'en-tête et le socle Staff via les tokens --da-*", () => {
        const css = read("src/app/da-wakfu.css");
        expect(css).toContain(".da-admin-header");
        expect(css).toContain(".da-admin-page");
        expect(css).toContain(".da-admin-card");
        expect(css).toContain(".da-admin-panel");
    });
});
