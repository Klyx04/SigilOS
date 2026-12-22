import { describe, expect, it } from "vitest";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { guideThemeFor } from "@/lib/guide-theme";

const ROOT = path.resolve(__dirname, "../..");

function expectOriginalWebp(relPath: string) {
    const full = path.join(ROOT, "public", relPath.replace(/^\/+/, ""));
    const buf = readFileSync(full);
    expect(buf.toString("latin1", 0, 4), `${relPath} RIFF`).toBe("RIFF");
    expect(buf.toString("latin1", 8, 12), `${relPath} WEBP`).toBe("WEBP");
    expect(statSync(full).size, `${relPath} taille`).toBeGreaterThan(10_000);
    expect(statSync(full).size, `${relPath} poids`).toBeLessThan(120_000);
}

describe("Lot 6 — bannière gouache dédiée par guide de raid", () => {
    it("associe une illustration originale distincte à chacun des deux guides de raid", () => {
        const gigalodon = guideThemeFor("raid-gigalodon-dofus-guide");
        const jardins = guideThemeFor("raid-sanctuaire-jardins-eternels-dofus-guide");

        expect(gigalodon.banner).toBe("/assets/landing/guide-raid-gigalodon.webp");
        expect(jardins.banner).toBe("/assets/landing/guide-raid-jardins-eternels.webp");
        expect(gigalodon.banner).not.toBe(jardins.banner);
        expect(gigalodon.banner).not.toContain("overlays-donjon");
        expect(jardins.banner).not.toContain("dofusdex-sanctuaire");
        expect(gigalodon.bannerAlt.fr).toMatch(/gouache/i);
        expect(jardins.bannerAlt.en).toMatch(/gouache/i);

        expectOriginalWebp(gigalodon.banner);
        expectOriginalWebp(jardins.banner);
    });
});
