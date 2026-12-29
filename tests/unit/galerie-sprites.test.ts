/**
 * Galerie Stuff — sprites de classe **entiers animés** (idle) + image OG épurée.
 *
 * Constat user du 29/12/2026 : « c'est quoi tous ces carrés vides et ce cercle sous
 * le personnage ? » sur l'image Discord, et « on n'est pas au niveau de Dofusbook /
 * Duffus qui proposent plus épuré avec les vraies classes entières mouvantes ».
 * Les 20 classes disposent désormais d'un rendu local (statique + WebP animé) ;
 * la carte et l'image OG n'affichent que les slots équipés (aucun cadre vide, aucun
 * socle ellipse).
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const RENDERS = "public/assets/dofus/classes/renders";

const CLASS_SLUGS = [
    "feca", "osamodas", "enutrof", "sram", "xelor", "ecaflip", "eniripsa", "iop",
    "cra", "sadida", "sacrieur", "pandawa", "roublard", "zobal", "steamer",
    "eliotrope", "huppermage", "ouginak", "forgelance", "bellaphone",
];

describe("sprites de classe — 20 classes entières animées", () => {
    it("chaque classe a un WebP animé et un WebP statique (léger, sans métadonnée)", () => {
        for (const slug of CLASS_SLUGS) {
            for (const suffix of ["", "-static"]) {
                const file = `${RENDERS}/${slug}${suffix}.webp`;
                expect(existsSync(path.join(ROOT, file)), file).toBe(true);
                const bytes = readFileSync(path.join(ROOT, file));
                expect(bytes.subarray(0, 4).toString("ascii"), file).toBe("RIFF");
                expect(bytes.subarray(8, 12).toString("ascii"), file).toBe("WEBP");
                expect(bytes.length, `${file} trop lourd`).toBeLessThan(suffix ? 30_000 : 300_000);
            }
        }
    });

    it("la carte de galerie affiche le sprite entier animé, sans socle ellipse", () => {
        const card = read("src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx");
        expect(card).toContain("/assets/dofus/classes/renders/${cls.id}.webp");
        expect(card).toContain("da-galerie-stage-sprite");
        expect(card).not.toContain("da-galerie-stage-base");
        expect(card).not.toContain("dofusClassHead(");
        const css = read("src/app/da-wakfu.css");
        expect(css).not.toContain(".da-galerie-stage-base");
        expect(css).toContain(".da-galerie-stage-sprite");
    });

    it("l'image OG utilise le sprite entier statique et ne dessine plus de socle ni de slots vides", () => {
        const og = read("src/app/api/og/build/[id]/route.ts");
        expect(og).toContain('"renders", `${classArt.cls.id}-static.webp`');
        expect(og).toContain("if (!hasItem) return \"\";");
        expect(og).not.toContain('<ellipse cx="600" cy="408"');
        expect(og).not.toContain("Slots vides");
        expect(og).not.toContain("${c.x + 8}");
    });

    it("l'image OG est versionnée v=3 pour invalider le cache Discord", () => {
        expect(read("src/server/actions/gallery-actions.ts")).toContain("/api/og/build/${build.id}?v=3");
        expect(read("tests/unit/galerie-partage-discord.test.ts")).toContain("?v=3");
    });

    it("la modale détail ET la carte profil utilisent le même sprite animé (iso partout)", () => {
        const preview = read("src/components/dofus/dofusbook-preview.tsx");
        const occurrences = preview.match(/\/assets\/dofus\/classes\/renders\/\$\{classSpriteSlug\}\.webp/g) ?? [];
        expect(occurrences.length).toBeGreaterThanOrEqual(2);
        expect(preview).toContain("resolveDofusClassId(resolvedClassName)");
        expect(preview).not.toContain("rounded-full bg-elevated/40 border border-border/50");
    });
});
