import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { guideThemeFor } from "@/lib/guide-theme";
import { raidImagePath } from "@/lib/calendar-event-images";

const ROOT = path.resolve(__dirname, "../..");

function expectRealRaidJpeg(relPath: string) {
    const full = path.join(ROOT, "public", relPath.replace(/^\/+/, ""));
    expect(existsSync(full), `${relPath} existe`).toBe(true);
    const buf = readFileSync(full);
    expect(buf[0], `${relPath} JPEG SOI`).toBe(0xff);
    expect(buf[1], `${relPath} JPEG SOI`).toBe(0xd8);
    expect(statSync(full).size, `${relPath} taille`).toBeGreaterThan(50_000);
    expect(statSync(full).size, `${relPath} poids`).toBeLessThan(400_000);
}

describe("Guides de raid — visuel réel du raid (source unique calendrier)", () => {
    it("sert l'illustration réelle de chaque raid à la place de la gouache", () => {
        const gigalodon = guideThemeFor("raid-gigalodon-dofus-guide");
        const jardins = guideThemeFor("raid-sanctuaire-jardins-eternels-dofus-guide");

        expect(gigalodon.banner).toBe(raidImagePath("gigalodon"));
        expect(jardins.banner).toBe(raidImagePath("jardin"));
        expect(gigalodon.banner).toBe("/assets/calendar/calendar_raid_gigalodon.jpg");
        expect(jardins.banner).toBe("/assets/calendar/calendar_raid_sanctuaire.jpg");
        expect(gigalodon.banner).not.toBe(jardins.banner);
        expect(gigalodon.banner).not.toContain("/assets/landing/");
        expect(jardins.banner).not.toContain("/assets/landing/");
        expect(gigalodon.bannerAlt.fr).not.toMatch(/gouache/i);
        expect(jardins.bannerAlt.en).not.toMatch(/gouache/i);
        expect(gigalodon.bannerAlt.fr).toMatch(/Gigalodon/);
        expect(jardins.bannerAlt.en).toMatch(/Eternal Gardens|Sanctuary/i);

        expectRealRaidJpeg(gigalodon.banner);
        expectRealRaidJpeg(jardins.banner);
    });

    it("réutilise le visuel du calendrier sans dupliquer l'asset dans public/assets/landing", () => {
        const source = readFileSync(path.join(ROOT, "src/lib/guide-theme.ts"), "utf8");
        expect(source).toContain("raidImagePath");
        expect(source).not.toContain("guide-raid-gigalodon.webp");
        expect(source).not.toContain("guide-raid-jardins-eternels.webp");
    });
});
