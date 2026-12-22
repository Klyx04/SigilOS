import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot 1 — sitemap : priorités alignées sur la valeur GSC", () => {
    it("donne aux guides publiés une priorité forte (0.9 / weekly)", () => {
        const sitemap = read("src/app/sitemap.ts");
        const block = sitemap.slice(
            sitemap.indexOf("for (const guide of publishedGuides)"),
            sitemap.indexOf("const rushGuide"),
        );
        expect(block).toContain('changeFrequency: "weekly"');
        expect(block).toContain("priority: 0.9");
    });

    it("abaisse les fiches bestiaire à une priorité secondaire (0.3 / yearly)", () => {
        const sitemap = read("src/app/sitemap.ts");
        const block = sitemap.slice(sitemap.indexOf("for (const monster of monsters)"));
        expect(block).toContain('changeFrequency: "yearly"');
        expect(block).toContain("priority: 0.3");
    });
});

describe("Lot 1 — /llms.txt : liste dynamique des guides et du Studio Élevage", () => {
    it("importe publishedGuides et mentionne /elevage", () => {
        const src = read("src/app/llms.txt/route.ts");
        expect(src).toContain('import { publishedGuides } from "@/content/guides"');
        expect(src).toContain("/elevage");
        expect(src).toContain("/guides/${guide.slug}");
    });
});

describe("Lot 1 — fiche bestiaire : plus de double marque « — SigilOS | SigilOS »", () => {
    it("protège ses titres en absolute et borne avec composeSerpTitle / clampSerpDescription", () => {
        const src = read("src/app/bestiaire/[slug]/page.tsx");
        expect(src).toContain("composeSerpTitle(");
        expect(src).toContain("clampSerpDescription(");
        expect(src).not.toMatch(/title:\s*`[^`]*— SigilOS`/);
        expect(src).toMatch(/absolute:/);
        expect(src).not.toContain("bestiaire local du client de jeu Dofus");
    });
});

describe("Lot 1 — nettoyage de la clé morte RAID_OVERLAY_CONFIG", () => {
    it("ne garde pas le slug inexistant guide-sanctuaire-jardins-eternels", () => {
        const src = read("src/app/guides/[slug]/page.tsx");
        expect(src).not.toContain('"guide-sanctuaire-jardins-eternels"');
    });
});

describe("Lot 1 — faux positifs 404 : journalisation au montage réel côté client", () => {
    it("expose un beacon client et une route API rate-limitée et validée Zod", () => {
        expect(existsSync(path.join(ROOT, "src/components/shared/not-found-log-beacon.tsx"))).toBe(true);
        expect(existsSync(path.join(ROOT, "src/app/api/not-found-log/route.ts"))).toBe(true);

        const beacon = read("src/components/shared/not-found-log-beacon.tsx");
        expect(beacon).toMatch(/^"use client";/m);
        expect(beacon).toContain("/api/not-found-log");

        const route = read("src/app/api/not-found-log/route.ts");
        expect(route).toContain("rateLimit(");
        expect(route).toContain("z.object(");
        expect(route).toContain("sanitizeNotFoundPath(");
        expect(route).toContain("shouldLogNotFound(");
        expect(route).toContain('[404] page introuvable');
    });
});
