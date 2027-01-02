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
import sharp from "sharp";

import { readPreviewSources } from "./preview-sources";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const RENDERS = "public/assets/dofus/classes/renders";

/** Dimensions d'un WebP (VP8X animé, VP8 lossy ou VP8L lossless) sans dépendance. */
function webpDimensions(bytes: Buffer): { width: number; height: number } {
    const fourcc = bytes.toString("ascii", 12, 16);
    if (fourcc === "VP8X") {
        return {
            width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
            height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
        };
    }
    if (fourcc === "VP8 ") {
        return {
            width: (bytes[26] | (bytes[27] << 8)) & 0x3fff,
            height: (bytes[28] | (bytes[29] << 8)) & 0x3fff,
        };
    }
    if (fourcc === "VP8L") {
        const [b0, b1, b2, b3] = [bytes[21], bytes[22], bytes[23], bytes[24]];
        return {
            width: 1 + (b0 | ((b1 & 0x3f) << 8)),
            height: 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10)),
        };
    }
    throw new Error(`Format WebP inconnu (${fourcc})`);
}

const CLASS_SLUGS = [
    "feca", "osamodas", "enutrof", "sram", "xelor", "ecaflip", "eniripsa", "iop",
    "cra", "sadida", "sacrieur", "pandawa", "roublard", "zobal", "steamer",
    "eliotrope", "huppermage", "ouginak", "forgelance", "bellaphone",
];

describe("sprites de classe — 20 classes entières animées", () => {
    it("chaque classe a un WebP animé et un WebP statique (léger, sans métadonnée)", () => {
        for (const slug of CLASS_SLUGS) {
            for (const suffix of ["", "-f", "-static", "-f-static"]) {
                const file = `${RENDERS}/${slug}${suffix}.webp`;
                expect(existsSync(path.join(ROOT, file)), file).toBe(true);
                const bytes = readFileSync(path.join(ROOT, file));
                expect(bytes.subarray(0, 4).toString("ascii"), file).toBe("RIFF");
                expect(bytes.subarray(8, 12).toString("ascii"), file).toBe("WEBP");
                // Rendus HQ (190–340 × 410–540 px, SSAA 2×) : les WebP animés montent jusqu'à
                // ~580 Ko pour les classes les plus larges (Eniripsa F). Budget relevé de 300 à
                // 600 Ko en connaissance de cause : 40 fichiers animés uniques seulement
                // (20 classes × H/F, partagés par les cartes et mis en cache), chargés en lazy ;
                // les statiques (miniature profil / OG) restent sous 30 Ko.
                expect(bytes.length, `${file} trop lourd`).toBeLessThan(file.endsWith("-static.webp") ? 30_000 : 600_000);
            }
        }
    });

    it("les sprites sont rendus en haute définition (hauteur ≥ 380 px, antialiasés 2×)", () => {
        // Constat user 29/12 : « les sprites sont pas qualité, c'est flou » — les anciens rendus
        // faisaient ~130×280 px (upscalés dans la modale). Les nouveaux font ~200×430 px minimum.
        for (const slug of CLASS_SLUGS) {
            for (const suffix of ["", "-f", "-static", "-f-static"]) {
                const file = `${RENDERS}/${slug}${suffix}.webp`;
                const dims = webpDimensions(readFileSync(path.join(ROOT, file)));
                expect(dims.height, file).toBeGreaterThanOrEqual(380);
                expect(dims.width, file).toBeGreaterThanOrEqual(150);
            }
        }
    });

    it("la carte de galerie : paperdoll Duffus avec sprite HD sur sol et tuiles d'objets lisibles", () => {
        const card = read("src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx");
        // Constat user 29/12 : sprite flou + items écrasés (≈ 25 px) ; puis « mais où est le sprite ? ».
        // Disposition retenue : 4+4 slots latéraux, sprite HD au centre sur sol, 6 Dofus en bas.
        expect(card).toContain("/assets/dofus/classes/renders/${cls.id}.webp");
        expect(card).toContain("da-galerie-paperdoll-sprite");
        expect(card).toContain("da-galerie-paperdoll");
        expect(card).toContain("da-galerie-dofus");
        expect(card).toContain("<SpriteGround");
        expect(card).not.toContain("dofusClassHead(");
        expect(card).toContain("da-galerie-gear-item");
        expect(card).toContain("dofusbookItemIconUrl");
        const css = read("src/app/da-wakfu.css");
        expect(css).not.toContain(".da-galerie-slots");
        expect(css).not.toContain(".da-galerie-stage");
        // Retour user 29/12 : « le bloc du bas des Dofus est plus gros » — toutes les tuiles
        // (4+4 latérales, 2 main, 6 Dofus) partagent la même variable `--da-slot`.
        expect(css).toContain("[data-da=\"wakfu\"] .da-gearzone {");
        expect(css).toContain("--da-slot: clamp(30px, calc((100cqi - 53px) / 6), 44px);");
        expect(css).toContain("[data-da=\"wakfu\"].da-galerie-page .da-galerie-paperdoll {");
        expect(css).toContain("grid-template-columns: var(--da-slot) minmax(0, 1fr) var(--da-slot);");
        expect(css).toContain("grid-template-rows: repeat(4, var(--da-slot));");
        expect(css).toContain("grid-template-columns: repeat(2, var(--da-slot));");
        expect(css).toContain("grid-template-columns: repeat(6, var(--da-slot));");
        expect(card).toContain("da-gearzone da-galerie-gearzone");
    });

    it("la carte annonce explicitement qu'un clic ouvre la modale détaillée (build et skin)", () => {
        const buildCard = read("src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx");
        const skinCard = read("src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-card.tsx");
        const css = read("src/app/da-wakfu.css");
        expect(buildCard).toContain("da-galerie-detail-btn");
        expect(buildCard).toContain("Voir le détail");
        expect(skinCard).toContain("da-galerie-detail-btn");
        expect(skinCard).toContain("Voir le détail");
        expect(css).toContain("[data-da=\"wakfu\"].da-galerie-page .da-galerie-detail-btn {");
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

    it("la modale build ET la miniature profil utilisent le sprite HD + le sol, sans slots 33 px", () => {
        const preview = readPreviewSources();
        const occurrences = preview.match(/\/assets\/dofus\/classes\/renders\/\$\{classSpriteSlug\}\.webp/g) ?? [];
        expect(occurrences.length).toBe(1); // sprite animé de la modale build
        expect(preview).toContain("${classSpriteSlug}-static.webp"); // sprite statique de la miniature profil
        expect(preview).toContain("resolveDofusClassId(resolvedClassName)");
        expect(preview).not.toContain("rounded-full bg-elevated/40 border border-border/50");
        // Miniature profil : paperdoll Duffus compacte avec sprite + sol, plus de slots fixes 33 px.
        expect(preview).toContain("CARD_LEFT_SLOTS");
        expect(preview).toContain("CARD_HAND_SLOTS");
        expect(preview).toContain("CARD_DOFUS_SLOTS");
        expect(preview).toContain("renderMiniGearSlot");
        expect(preview).toContain("da-gearzone");
        expect(preview).toContain("da-sprite-figure-sm");
        expect(preview).toContain("da-sprite-figure-lg");
        expect(preview.match(/<SpriteGround \/>/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
        expect(preview).not.toContain("w-[33px] h-[33px]");
        expect(preview).not.toContain("max-h-[170px]");
        // Même trame de tuiles que la carte : les Dofus de la miniature ont la taille des slots.
        expect(preview).toContain("gridTemplateColumns: \"repeat(6, var(--da-slot))\"");
        expect(preview).not.toContain("38px minmax(0, 1fr) 38px");
    });

    it("un sol isométrique peint (jetons --da-* uniquement) ancré aux pieds du sprite, façon Dofusbook/DofusDB", () => {
        const ground = read("src/components/dofus/sprite-ground.tsx");
        expect(ground).toContain("da-sprite-ground");
        expect(ground).toContain("da-sprite-ground-top");
        expect(ground).toContain("da-sprite-ground-edge");
        expect(ground).toContain("da-sprite-ground-grain");
        expect(read("src/app/dashboard/[guildId]/galerie-stuff/gallery-build-card.tsx")).toContain("<SpriteGround />");
        expect(read("src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-modal.tsx")).toContain("<SpriteGround />");
        expect(read("src/app/dashboard/[guildId]/galerie-stuff/gallery-skin-modal.tsx")).toContain("da-skin-figure");
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("/* ── Figure sprite + sol isométrique peint");
        const end = css.indexOf("[data-da=\"wakfu\"].da-galerie-page .da-galerie-stat");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = css.slice(start, end);
        expect(block).toContain("[data-da=\"wakfu\"] .da-sprite-figure {");
        expect(block).toContain("[data-da=\"wakfu\"] .da-sprite-figure > .da-sprite-ground {");
        // Retour user 29/12 : « parfois des sprites sortent de leur dalle » — le sol est
        // ancré aux pieds (85 %) et au moins aussi large que 120 % du sprite.
        expect(block).toContain("top: 85%;");
        expect(block).toContain("width: max(120%, var(--da-ground-w, 120px));");
        expect(block).toContain("[data-da=\"wakfu\"] .da-sprite-ground {");
        expect(block).toContain("color-mix(in srgb, var(--da-");
        expect(block).toContain('url("/images/da/lavis.webp")');
        expect(block).toContain('url("/images/da/aplat.png")');
        // Couleur gérée par la DA : aucune valeur hexadécimale en dur dans le sol.
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    });

    it("les 80 rendus sont réétalonnés : luminance opaque lisible et contraste conservé", async () => {
        // Garde de non-régression sur la normalisation (`scripts/normalize-class-renders.mjs`,
        // cible 108/255 sur les pixels opaques). Sharp sans `animated` lit la 1re frame des
        // WebP animés : les 80 fichiers sont vérifiés sans décoder 40 animations complètes.
        for (const slug of CLASS_SLUGS) {
            for (const suffix of ["", "-f", "-static", "-f-static"]) {
                const file = `${RENDERS}/${slug}${suffix}.webp`;
                const { data, info } = await sharp(path.join(ROOT, file))
                    .ensureAlpha()
                    .raw()
                    .toBuffer({ resolveWithObject: true });
                expect(info.channels, file).toBe(4);
                let count = 0;
                let sum = 0;
                let sumSq = 0;
                for (let i = 0; i < data.length; i += 4) {
                    if (data[i + 3] < 250) continue;
                    const y = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
                    sum += y;
                    sumSq += y * y;
                    count++;
                }
                expect(count, `${file} sans pixel opaque`).toBeGreaterThan(1000);
                const mean = sum / count;
                const std = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
                // Cible 108/255 (plage 100–130) : marges larges pour rester déterministe.
                expect(mean, `${file} trop sombre`).toBeGreaterThanOrEqual(95);
                expect(mean, `${file} trop clair / délavé`).toBeLessThanOrEqual(145);
                expect(std, `${file} contraste écrasé`).toBeGreaterThanOrEqual(20);
            }
        }
    }, 30_000);

    it("la galerie peint un portrait clair derrière les sprites (jetons --da-*, clair et sombre)", () => {
        const css = read("src/app/da-wakfu.css");
        const start = css.indexOf("/* ── Figure sprite + sol isométrique peint");
        const end = css.indexOf("[data-da=\"wakfu\"].da-galerie-page .da-galerie-stat");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const block = css.slice(start, end);
        expect(block).toContain("[data-da=\"wakfu\"] .da-sprite-figure::before");
        expect(block).toContain("var(--da-plank)");
        expect(block).toContain("url(\"/images/da/lavis.webp\")");
        // Sprite légèrement agrandi dans la carte build (carte + sol, règle hors du bloc sol).
        const stageRule = css.slice(css.indexOf("[data-da=\"wakfu\"].da-galerie-page .da-galerie-paperdoll-stage .da-sprite-figure"), end);
        expect(stageRule).toContain("height: 92%;");
        expect(stageRule).toContain("max-height: 136px;");
        expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        // Repli sprite de la carte skin : même portrait peint derrière l'image.
        expect(css).toContain(".da-galerie-skin-frame:has(> img[src*=\"/classes/renders/\"])::before");
    });
});
