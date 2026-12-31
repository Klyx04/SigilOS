import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

/**
 * Garde DA et outillage du générateur de cartes Skull King (v1).
 *
 * Vérifie sans build complet :
 *   · la validité du mapping (93 ids, familles, palettes, variantes, emblèmes, sources) ;
 *   · l'étalonnage luminance + les codes de forme distincts des 4 familles couleur ;
 *   · les marqueurs visuels saison 7/8, Almanax 0/14, carte 14 et extension légendaire ;
 *   · la couverture des 93 cartes par famille / type visuel ;
 *   · la sélection --only, --validate, --dry-run, la planche HTML et un --only réel isolé.
 */

const ROOT = process.cwd();
const SCRIPT_PATH = path.join(ROOT, "scripts/build-skull-king-cards.mjs");
const MAP_PATH = path.join(ROOT, "scripts/skull-king-art-map.json");
const CARDS_DIR = path.join(ROOT, "public/assets/games/skull-king/cards/v1");

type MapCard = {
    id: string;
    family: string;
    rank: number | string | null;
    value: number | string;
    nameFr: string;
    sources: string[];
    palette: string;
    variant: string;
    emblem: string;
    isExtension: boolean;
    variantIndex?: number;
};

type ArtMap = {
    version: string;
    generator: string;
    palettes: Record<string, Record<string, string>>;
    board: Record<string, { file: string; width: number; height: number }>;
    cards: MapCard[];
};

type Manifest = {
    shortHash: string;
    cardBack: { files: Record<string, string>; bytes: Record<string, number> };
    board: Record<string, { file: string; width: number; height: number; bytes: number }>;
    cards: Record<
        string,
        {
            files: Record<string, string>;
            dimensions: Record<string, { width: number; height: number }>;
            bytes: Record<string, number>;
        }
    >;
    totals: { cards: number; cardFiles: number; backFiles: number; boardFiles: number; webpFiles: number; totalBytes: number };
};

const artMap = JSON.parse(readFileSync(MAP_PATH, "utf8")) as ArtMap;
const originalManifest = JSON.parse(readFileSync(path.join(CARDS_DIR, "manifest.json"), "utf8")) as Manifest;

type ScriptModule = {
    validateArtMap: (map: unknown, opts?: { root?: string }) => {
        cards: number;
        palettes: number;
        families: Record<string, number>;
        variants: Record<string, number>;
    };
    selectCards: (map: ArtMap, selectors: string[]) => MapCard[];
    parseCliArgs: (argv: string[]) => {
        only: string[];
        preview: string | null;
        previewSize: number;
        validate: boolean;
        dryRun: boolean;
        outCards: string | null;
        help: boolean;
    };
    buildPreviewHtml: (opts: {
        cards: MapCard[];
        map: ArtMap;
        outCardsDir: string;
        previewPath: string;
        previewSize?: number;
    }) => string;
    describeCardArt: (card: MapCard) => {
        id: string;
        family: string;
        variant: string;
        palette: string;
        emblem: string;
        shapeCode: string;
        framePattern: string;
        markerKind: string;
        markerLabel: string;
        tier: string;
        isExtension: boolean;
        isColorCard: boolean;
        isFourteen: boolean;
        isLegendary: boolean;
    };
    renderColorCard: (card: MapCard, pal: Record<string, string>, rng: () => number, assets?: unknown[]) => string;
    renderLegendaryOverlay: (card: MapCard, pal: Record<string, string>, rng?: () => number) => string;
    rngFor: (seed: string) => () => number;
    relativeLuminance: (hex: string) => number;
    contrastRatio: (a: string, b: string) => number;
    hexToHsl: (hex: string) => { h: number; s: number; l: number };
    FAMILY_STYLES: Record<string, { label: string; emblem: string; shape: string; framePattern: string; code: string }>;
    COLOR_CARD_METRICS: { cornerNumberHeight: number; emblemRadius: number };
    KNOWN_FAMILIES: string[];
    KNOWN_VARIANTS: string[];
    KNOWN_EMBLEMS: string[];
};

let mod: ScriptModule;
beforeAll(async () => {
    mod = (await import(pathToFileURL(SCRIPT_PATH).href)) as ScriptModule;
});

const definitions = () => {
    const byId = new Map(artMap.cards.map((c) => [c.id, c]));
    const def = (id: string) => {
        const card = byId.get(id);
        if (!card) throw new Error(`carte absente du mapping : ${id}`);
        return card;
    };
    return { byId, def };
};

const renderColorSvg = (id: string) => {
    const { def } = definitions();
    const card = def(id);
    return mod.renderColorCard(card, artMap.palettes[card.palette], mod.rngFor(`test:${id}`), []);
};

const runCli = (args: string[]) =>
    spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
        cwd: ROOT,
        encoding: "utf8",
        timeout: 120_000,
    });

describe("Skull King — DA des cartes et outillage de rebranding", () => {
    it("mapping valide : 93 ids uniques, familles/palettes/variantes/emblèmes/sources et 19 légendaires", () => {
        const report = mod.validateArtMap(artMap, { root: ROOT });
        expect(report.cards).toBe(93);
        expect(report.families).toEqual({ G: 17, Y: 17, B: 17, K: 17, P: 6, X: 19 });
        expect(artMap.cards).toHaveLength(93);
        expect(new Set(artMap.cards.map((c) => c.id)).size).toBe(93);
        for (const card of artMap.cards) {
            expect(mod.KNOWN_FAMILIES, card.id).toContain(card.family);
            expect(mod.KNOWN_VARIANTS, card.id).toContain(card.variant);
            expect(mod.KNOWN_EMBLEMS, card.id).toContain(card.emblem);
            expect(artMap.palettes[card.palette], card.id).toBeTruthy();
            expect(typeof card.isExtension, card.id).toBe("boolean");
            for (const src of card.sources) {
                expect(src.startsWith("public/"), `${card.id} → ${src}`).toBe(true);
                expect(existsSync(path.join(ROOT, src)), `source absente ${src} (${card.id})`).toBe(true);
            }
        }
        const extensions = artMap.cards.filter((c) => c.isExtension).map((c) => c.id).sort();
        const expectedExtensions = [
            ...["G", "Y", "B", "K"].flatMap((s) => [`${s}07X`, `${s}08X`, `${s}00_14`]),
            "X_WILD15",
            "P_MARY",
            "X_FIRST_MATE",
            "X_STINGRAY",
            "X_WALK_PLANK",
            "X_DAVY_JONES",
            "X_LAST_VOLLEY",
        ].sort();
        expect(extensions).toEqual(expectedExtensions);
        expect(extensions).toHaveLength(19);
        for (const card of artMap.cards.filter((c) => c.isExtension)) {
            expect(mod.describeCardArt(card).isLegendary, card.id).toBe(true);
            expect(mod.describeCardArt(card).tier, card.id).toBe("legendary-extension");
        }
    });

    it("validation : erreurs explicites avec l'id de la carte (id dupliqué, palette, variante, emblème, source, effectif)", () => {
        const clone = () => JSON.parse(JSON.stringify(artMap)) as ArtMap;
        const expectFailure = (mutate: (map: ArtMap) => void, pattern: RegExp) => {
            const bad = clone();
            mutate(bad);
            expect(() => mod.validateArtMap(bad, { root: ROOT })).toThrow(pattern);
        };
        expectFailure((m) => {
            m.cards[1].id = m.cards[0].id;
        }, /G01.*id dupliqué/i);
        expectFailure((m) => {
            m.cards[0].palette = "palette-inconnue";
        }, /G01.*palette inconnue/i);
        expectFailure((m) => {
            m.cards[0].variant = "variante-inconnue";
        }, /G01.*variante inconnue/i);
        expectFailure((m) => {
            m.cards[0].emblem = "embleme-inconnu";
        }, /G01.*emblème inconnu/i);
        expectFailure((m) => {
            m.cards[0].sources = ["public/asset-absent-xyz.png"];
        }, /G01.*source absente/i);
        expectFailure((m) => {
            m.cards[0].sources = ["/tmp/hors-public.png"];
        }, /G01.*source hors public/i);
        expectFailure((m) => {
            m.cards.pop();
        }, /93 cartes attendues, reçu 92/i);
        expectFailure((m) => {
            m.palettes.emeraude.accent = "#ff00ff";
        }, /Palette emeraude\.accent.*teinte interdite/i);
    });

    it("4 familles couleur : luminance étalonnée, teintes séparées et codes de forme distincts", () => {
        const fams: Record<string, Record<string, string>> = {
            G: artMap.palettes.emeraude,
            B: artMap.palettes.cauchemar,
            Y: artMap.palettes.ocre,
            K: artMap.palettes.encre,
        };
        const lum = Object.fromEntries(
            Object.entries(fams).map(([f, pal]) => [f, mod.relativeLuminance(pal.accent)]),
        ) as Record<string, number>;
        // Ordre de luminance : encre < émeraude < cyan < or ; écart total net.
        expect(lum.K).toBeLessThan(lum.G);
        expect(lum.G).toBeLessThan(lum.B);
        expect(lum.B).toBeLessThan(lum.Y);
        expect(lum.Y - lum.K).toBeGreaterThan(0.25);
        expect(mod.contrastRatio(fams.K.accent, fams.G.accent)).toBeGreaterThanOrEqual(1.3);
        expect(mod.contrastRatio(fams.G.accent, fams.B.accent)).toBeGreaterThanOrEqual(1.3);
        expect(mod.contrastRatio(fams.B.accent, fams.Y.accent)).toBeGreaterThanOrEqual(1.3);
        // Contraste encre sur papier et blanc sur cadre des familles sombres.
        for (const [f, pal] of Object.entries(fams)) {
            expect(mod.contrastRatio(pal.ink, pal.paper), `${f} encre/papier`).toBeGreaterThanOrEqual(7);
        }
        expect(mod.contrastRatio(fams.G.paper, fams.G.accent)).toBeGreaterThanOrEqual(3);
        expect(mod.contrastRatio(fams.B.paper, fams.B.accent)).toBeGreaterThanOrEqual(3);

        // Teintes : vert, cyan/bleu, or, encre sombre.
        const hue = Object.fromEntries(Object.entries(fams).map(([f, pal]) => [f, mod.hexToHsl(pal.accent)]));
        expect(hue.G.h).toBeGreaterThanOrEqual(90);
        expect(hue.G.h).toBeLessThanOrEqual(170);
        expect(hue.B.h).toBeGreaterThanOrEqual(175);
        expect(hue.B.h).toBeLessThanOrEqual(235);
        expect(hue.Y.h).toBeGreaterThanOrEqual(25);
        expect(hue.Y.h).toBeLessThanOrEqual(65);
        expect(hue.K.l).toBeLessThan(0.25);

        // Codes visuels : emblème + forme + motif de cadre uniques par famille.
        const styles = ["G", "Y", "B", "K"].map((f) => mod.FAMILY_STYLES[f]);
        expect(new Set(styles.map((s) => s.emblem)).size).toBe(4);
        expect(new Set(styles.map((s) => s.shape)).size).toBe(4);
        expect(new Set(styles.map((s) => s.framePattern)).size).toBe(4);
        expect(new Set(styles.map((s) => s.code)).size).toBe(4);

        const { def } = definitions();
        for (const f of ["G", "Y", "B", "K"]) {
            const card = def(`${f}05`);
            const art = mod.describeCardArt(card);
            expect(art.isColorCard, f).toBe(true);
            expect(art.shapeCode, f).toBe(mod.FAMILY_STYLES[f].shape);
            expect(art.framePattern, f).toBe(mod.FAMILY_STYLES[f].framePattern);
            const svg = renderColorSvg(card.id);
            expect(svg).toContain(`data-art-family="${f}"`);
            expect(svg).toContain(`data-art-shape="${mod.FAMILY_STYLES[f].shape}"`);
            expect(svg).toContain(`data-family-pips="${f}"`);
            expect(svg).toContain("data-art-frame=\"family-frame\"");
        }
        const svgs = ["G05", "Y05", "B05", "K05"].map(renderColorSvg);
        expect(new Set(svgs).size).toBe(4);
        // Grands chiffres + grands emblèmes (lisibilité à 64 px).
        expect(mod.COLOR_CARD_METRICS.cornerNumberHeight).toBeGreaterThanOrEqual(140);
        expect(mod.COLOR_CARD_METRICS.emblemRadius).toBeGreaterThanOrEqual(56);
        expect(svgs[0]).toContain('stroke-width="14"');
    });

    it("variantes saison 7/8, Almanax 0/14 et carte 14 : marqueurs visuels évidents et distincts", () => {
        const { def } = definitions();
        const std = def("G07");
        const s7 = def("G07X");
        const s8 = def("G08X");
        const almanax = def("G00_14");
        const fourteen = def("G14");
        expect(mod.describeCardArt(std).markerKind).toBe("family-frame");
        expect(mod.describeCardArt(s7).markerKind).toBe("single-star-ink-frame");
        expect(mod.describeCardArt(s8).markerKind).toBe("double-star-gold-frame");
        expect(mod.describeCardArt(almanax).markerKind).toBe("sun-moon-split");
        expect(mod.describeCardArt(fourteen).isFourteen).toBe(true);
        expect(mod.describeCardArt(std).isFourteen).toBe(false);

        const svgStd = renderColorSvg("G07");
        const svgS7 = renderColorSvg("G07X");
        const svgS8 = renderColorSvg("G08X");
        const svgAlmanax = renderColorSvg("G00_14");
        const svg14 = renderColorSvg("G14");
        const svg13 = renderColorSvg("G13");
        expect(new Set([svgStd, svgS7, svgS8, svgAlmanax, svg14]).size).toBe(5);
        expect(svgStd).not.toContain("data-season-badge");
        expect(svgStd).not.toContain("data-season-sash");
        expect(svgStd).not.toContain("data-almanax-badge");
        expect(svgStd).not.toContain("data-fourteen");
        expect(svgStd).not.toContain("data-legendary");
        expect(svgS7).toContain('data-season-badge="season7"');
        expect(svgS7).toContain('data-season-sash="season7"');
        expect(svgS7).toContain("data-legendary=\"true\"");
        expect(svgS8).toContain('data-season-badge="season8"');
        expect(svgS8).toContain('data-season-sash="season8"');
        expect(svgS8).toContain("data-legendary=\"true\"");
        expect(svgAlmanax).toContain('data-almanax-badge="true"');
        expect(svgAlmanax).toContain('data-almanax-value="0/14"');
        expect(svgAlmanax).toContain('data-sun="true"');
        expect(svgAlmanax).toContain('data-moon="true"');
        expect(svgAlmanax).toContain("data-legendary=\"true\"");
        expect(svg14).toContain('data-fourteen="true"');
        expect(svg13).not.toContain("data-fourteen");
        // Le 14 diffère aussi par sa bordure/insigne ; 14 et 13 restent distincts.
        expect(svg14).not.toBe(svg13);
        // Wrapper d'identité typé et extension légendaire.
        expect(svgS7).toContain('data-art-variant="season7"');
        expect(svgS7).toContain('data-art-frame="single-star-ink-frame"');
        expect(svgS8).toContain('data-art-frame="double-star-gold-frame"');
        expect(svgAlmanax).toContain('data-art-frame="sun-moon-split"');
        expect(svg14).toContain('data-art-frame="family-frame-14"');
        for (const card of artMap.cards.filter((c) => c.isExtension)) {
            if (["standard", "season7", "season8", "almanax"].includes(card.variant)) {
                const html = mod.renderLegendaryOverlay(card, artMap.palettes[card.palette]);
                expect(html, card.id).toContain('data-legendary="true"');
                expect(html, card.id).toContain("#f2b83e");
            }
        }
        // Une carte de base (pirate, Kraken, etc.) n'est pas marquée légendaire.
        for (const id of ["P_ROSIE", "X_TIGER", "X_SKULL_KING", "X_KRAKEN"]) {
            expect(mod.describeCardArt(def(id)).isLegendary, id).toBe(false);
            expect(mod.describeCardArt(def(id)).tier, id).toBe("base");
        }
        const legendary = mod.renderLegendaryOverlay(def("P_MARY"), artMap.palettes.pirate);
        expect(legendary).toContain('data-legendary="true"');
        expect(def("P_MARY").isExtension).toBe(true);
    });

    it("couverture des 93 cartes par famille et par type visuel", () => {
        const byFamily: Record<string, MapCard[]> = {};
        const byVariant: Record<string, number> = {};
        for (const card of artMap.cards) {
            byFamily[card.family] = [...(byFamily[card.family] || []), card];
            byVariant[card.variant] = (byVariant[card.variant] || 0) + 1;
            const art = mod.describeCardArt(card);
            expect(art.id, card.id).toBe(card.id);
            expect(art.family, card.id).toBe(card.family);
            expect(art.emblem, card.id).toBe(card.emblem);
            expect(art.markerKind, card.id).toBeTruthy();
            expect(["base", "legendary-extension"], card.id).toContain(art.tier);
        }
        for (const f of ["G", "Y", "B", "K"]) {
            const list = byFamily[f] || [];
            expect(list, f).toHaveLength(17);
            expect(list.filter((c) => c.variant === "standard"), `${f} standard`).toHaveLength(14);
            expect(list.filter((c) => c.variant === "season7"), `${f} saison7`).toHaveLength(1);
            expect(list.filter((c) => c.variant === "season8"), `${f} saison8`).toHaveLength(1);
            expect(list.filter((c) => c.variant === "almanax"), `${f} almanax`).toHaveLength(1);
            const ranks = list.filter((c) => c.variant === "standard").map((c) => Number(c.value)).sort((a, b) => a - b);
            expect(ranks, f).toEqual(Array.from({ length: 14 }, (_, i) => i + 1));
        }
        expect(byFamily.P).toHaveLength(6);
        expect(byFamily.X).toHaveLength(19);
        expect(byVariant.standard).toBe(56);
        expect(byVariant.season7).toBe(4);
        expect(byVariant.season8).toBe(4);
        expect(byVariant.almanax).toBe(4);
        expect(byVariant.pirate).toBe(5);
        expect(byVariant.mary).toBe(1);
        expect(byVariant.tiger).toBe(1);
        expect(byVariant["skull-king"]).toBe(1);
        expect(byVariant.mermaid).toBe(2);
        expect(byVariant.escape).toBe(5);
        expect(byVariant.kraken).toBe(1);
        expect(byVariant.whale).toBe(1);
        expect(byVariant.loot).toBe(2);
        expect(byVariant.wild15).toBe(1);
        expect(byVariant["first-mate"]).toBe(1);
        expect(byVariant.stingray).toBe(1);
        expect(byVariant["walk-plank"]).toBe(1);
        expect(byVariant["davy-jones"]).toBe(1);
        expect(byVariant["last-volley"]).toBe(1);
        const totalVariants = Object.values(byVariant).reduce((a, b) => a + b, 0);
        expect(totalVariants).toBe(93);
        expect(Object.keys(byVariant).sort()).toEqual([...mod.KNOWN_VARIANTS].sort());
    });

    it("sélection --only : ids, famille, variante, palette, virgules, erreurs et parsing CLI", () => {
        const ids = (list: MapCard[]) => list.map((c) => c.id);
        expect(ids(mod.selectCards(artMap, ["B07", "P_ROSIE"]))).toEqual(["B07", "P_ROSIE"]);
        expect(ids(mod.selectCards(artMap, ["b07", "p_rosie"]))).toEqual(["B07", "P_ROSIE"]);
        const y = mod.selectCards(artMap, ["family:Y"]);
        expect(y).toHaveLength(17);
        expect(y.every((c) => c.family === "Y")).toBe(true);
        const season = mod.selectCards(artMap, ["variant:season7"]);
        expect(ids(season)).toEqual(["G07X", "Y07X", "B07X", "K07X"]);
        const emer = mod.selectCards(artMap, ["palette:emeraude"]);
        expect(emer).toHaveLength(17);
        expect(emer.every((c) => c.palette === "emeraude")).toBe(true);
        const union = mod.selectCards(artMap, ["family:P", "P_ROSIE", "B07"]);
        expect(union).toHaveLength(7);
        expect(ids(union).filter((id) => id === "P_ROSIE")).toHaveLength(1);
        expect(mod.selectCards(artMap, [])).toHaveLength(93);
        expect(() => mod.selectCards(artMap, ["NOPE"])).toThrow(/Sélecteur sans carte: NOPE/);
        expect(() => mod.selectCards(artMap, ["variant:inconnue"])).toThrow(/Sélecteur sans carte: variant:inconnue/);
        expect(() => mod.selectCards(artMap, ["family:Z"])).toThrow(/Famille inconnue: Z/);
        expect(() => mod.selectCards(artMap, ["tag:x"])).toThrow(/Sélecteur inconnu/);

        const cli = mod.parseCliArgs(["--only", "B07, P_ROSIE", "--only", "family:Y", "--preview", "src/temp/p.html", "--preview-size", "560", "--dry-run"]);
        expect(cli.only).toEqual(["B07", "P_ROSIE", "family:Y"]);
        expect(cli.preview).toBe("src/temp/p.html");
        expect(cli.previewSize).toBe(560);
        expect(cli.dryRun).toBe(true);
        expect(mod.parseCliArgs(["--sheet=out.html"]).preview).toBe("out.html");
        expect(mod.parseCliArgs(["--only=G01"]).only).toEqual(["G01"]);
        expect(() => mod.parseCliArgs(["--only"])).toThrow(/valeur manquante/);
        expect(() => mod.parseCliArgs(["--only="])).toThrow(/sélecteur vide/);
        expect(() => mod.parseCliArgs(["--preview-size", "999"])).toThrow(/280 ou 560/);
        expect(() => mod.parseCliArgs(["--inconnue"])).toThrow(/Option inconnue/);
    });

    it("planche HTML : groupée par famille, badges et miniatures 64 px, sans écriture dans le dépôt", () => {
        const previewPath = path.join(os.tmpdir(), "skull-king-preview-test.html");
        const html = mod.buildPreviewHtml({
            cards: artMap.cards,
            map: artMap,
            outCardsDir: CARDS_DIR,
            previewPath,
            previewSize: 280,
        });
        for (const f of ["G", "Y", "B", "K", "P", "X"]) {
            expect(html).toContain(`<section class="family" data-family="${f}">`);
        }
        for (const id of ["G01", "B07X", "G00_14", "G14", "P_ROSIE", "P_MARY", "X_SKULL_KING", "X_WILD15"]) {
            expect(html, id).toContain(`data-id="${id}"`);
            expect(html, id).toContain(`${id}-280.webp`);
        }
        expect(html).toContain('width="64" height="99"');
        expect(html).toContain("Saison 7");
        expect(html).toContain("Saison 8");
        expect(html).toContain("Almanax 0/14");
        expect(html).toContain("Légendaire");
        expect(html).toContain("93 carte(s) affichée(s) sur 93");
        expect(html.match(/<article class="tile"/g)).toHaveLength(93);
        const html560 = mod.buildPreviewHtml({
            cards: mod.selectCards(artMap, ["B07X"]),
            map: artMap,
            outCardsDir: CARDS_DIR,
            previewPath,
            previewSize: 560,
        });
        expect(html560).toContain("B07X-560.webp");
        expect(html560.match(/<article class="tile"/g)).toHaveLength(1);
        expect(html560).toContain("1 carte(s) affichée(s) sur 93");
    });

    it("CLI : --validate, --dry-run et erreurs explicites sans écrire", () => {
        const manifestPath = path.join(CARDS_DIR, "manifest.json");
        const before = readFileSync(manifestPath);
        const beforeStat = statSync(manifestPath);
        const validate = runCli(["--validate"]);
        expect(validate.status, validate.stderr).toBe(0);
        expect(validate.stdout).toMatch(/Mapping valide : 93 cartes/);
        expect(validate.stdout).toContain("G:17");

        const dry = runCli(["--only", "B07X", "--dry-run", "--preview", path.join(os.tmpdir(), "never-written.html")]);
        expect(dry.status, dry.stderr).toBe(0);
        expect(dry.stdout).toContain("[dry-run]");
        expect(dry.stdout).toContain("B07X");
        expect(dry.stdout).toContain("B07X-{560,420,280}.webp");
        expect(existsSync(path.join(os.tmpdir(), "never-written.html"))).toBe(false);
        expect(readFileSync(manifestPath).equals(before)).toBe(true);
        expect(statSync(manifestPath).mtimeMs).toBe(beforeStat.mtimeMs);

        const bad = runCli(["--only", "CARTE_INCONNUE", "--dry-run"]);
        expect(bad.status).toBe(1);
        expect(bad.stderr).toContain("Sélecteur sans carte: CARTE_INCONNUE");
    });

    it("CLI --only réel dans un dossier temporaire : seules les cartes ciblées sont régénérées, manifest et hash restent complets", () => {
        const tmp = mkdtempSync(path.join(os.tmpdir(), "skull-king-art-"));
        const tmpCards = path.join(tmp, "cards");
        const previewPath = path.join(tmp, "planche.html");
        try {
            cpSync(CARDS_DIR, tmpCards, { recursive: true });
            const untargeted = path.join(tmpCards, "G02-280.webp");
            const untargetedBefore = readFileSync(untargeted);
            const untargetedStat = statSync(untargeted);
            const targeted = ["560", "420", "280"].map((k) => path.join(tmpCards, `G01-${k}.webp`));
            const oldTime = new Date("2000-01-01T00:00:00.000Z");
            for (const file of targeted) utimesSync(file, oldTime, oldTime);

            const res = runCli(["--only", "G01", "--out", tmpCards, "--preview", previewPath]);
            expect(res.status, res.stderr).toBe(0);
            expect(res.stdout).toContain("G01");
            expect(res.stdout).toContain("1 carte(s) régénérée(s)");

            for (const file of targeted) {
                expect(existsSync(file), file).toBe(true);
                expect(statSync(file).mtimeMs).toBeGreaterThan(oldTime.getTime());
            }
            expect(readFileSync(untargeted).equals(untargetedBefore)).toBe(true);
            expect(statSync(untargeted).mtimeMs).toBe(untargetedStat.mtimeMs);

            const manifest = JSON.parse(readFileSync(path.join(tmpCards, "manifest.json"), "utf8")) as Manifest;
            expect(manifest.totals.cards).toBe(93);
            expect(manifest.totals.cardFiles).toBe(279);
            expect(manifest.totals.backFiles).toBe(3);
            expect(manifest.totals.boardFiles).toBe(2);
            expect(manifest.totals.webpFiles).toBe(284);
            expect(Object.keys(manifest.cards)).toHaveLength(93);
            expect(manifest.shortHash).toMatch(/^[a-f0-9]{12}$/);
            for (const k of ["560", "420", "280"] as const) {
                const file = manifest.cards.G01.files[k];
                expect(file).toBe(`G01-${k}.webp`);
                expect(manifest.cards.G01.bytes[k]).toBe(statSync(path.join(tmpCards, file)).size);
                expect(manifest.cards.G02.bytes[k]).toBe(statSync(path.join(tmpCards, manifest.cards.G02.files[k])).size);
            }
            // Le manifest partiel reste cohérent : hash recalculé sur les 284 fichiers présents (cartes + dos + plateau).
            const hash = createHash("sha256");
            const files = new Map<string, string>();
            for (const card of artMap.cards) {
                for (const k of ["560", "420", "280"]) {
                    const file = manifest.cards[card.id].files[k];
                    files.set(file, path.join(tmpCards, file));
                }
            }
            for (const k of ["560", "420", "280"] as const) {
                const file = manifest.cardBack.files[k];
                files.set(file, path.join(tmpCards, file));
            }
            for (const cfg of Object.values(artMap.board)) {
                files.set(cfg.file, path.join(ROOT, "public/assets/games/skull-king/board", cfg.file));
            }
            let totalBytes = 0;
            for (const name of [...files.keys()].sort()) {
                const buf = readFileSync(files.get(name)!);
                totalBytes += buf.length;
                hash.update(name);
                hash.update("\0");
                hash.update(createHash("sha256").update(buf).digest("hex"));
                hash.update("\n");
            }
            expect(hash.digest("hex").slice(0, 12)).toBe(manifest.shortHash);
            expect(manifest.totals.totalBytes).toBe(totalBytes);
            expect(existsSync(previewPath)).toBe(true);
            const preview = readFileSync(previewPath, "utf8");
            expect(preview).toContain('data-id="G01"');
            expect(preview).toContain("G01-280.webp");
            expect(preview).not.toContain('data-id="G02"');
            expect(preview).toContain("1 carte(s) affichée(s) sur 93");

            // Le manifest read-only d'origine n'a pas été modifié par ce run isolé.
            const realManifest = JSON.parse(readFileSync(path.join(CARDS_DIR, "manifest.json"), "utf8")) as Manifest;
            expect(realManifest.shortHash).toBe(originalManifest.shortHash);
        } finally {
            rmSync(tmp, { recursive: true, force: true });
        }
    });

    it("assets générés : aucun fichier suivi de prévisualisation, hash manifest cohérent avec les 284 WebP", () => {
        const manifest = originalManifest;
        expect(manifest.totals.webpFiles).toBe(284);
        const hash = createHash("sha256");
        const all: string[] = [];
        for (const card of artMap.cards) {
            for (const k of ["560", "420", "280"]) all.push(path.join(CARDS_DIR, `${card.id}-${k}.webp`));
        }
        for (const k of ["560", "420", "280"]) all.push(path.join(CARDS_DIR, `card-back-${k}.webp`));
        for (const cfg of Object.values(artMap.board)) all.push(path.join(ROOT, "public/assets/games/skull-king/board", cfg.file));
        const byName = new Map(all.map((abs) => [path.basename(abs), abs]));
        for (const name of [...byName.keys()].sort()) {
            const buf = readFileSync(byName.get(name)!);
            hash.update(name);
            hash.update("\0");
            hash.update(createHash("sha256").update(buf).digest("hex"));
            hash.update("\n");
        }
        expect(hash.digest("hex").slice(0, 12)).toBe(manifest.shortHash);
        expect(manifest.totals.totalBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
    });
});
