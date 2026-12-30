import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

/**
 * Garde des assets « Le Roi des Crânes — Skull King × SigilOS » (v1).
 *
 * Vérifie le contrat de build sans snapshot pixel :
 *   · 93 IDs exacts du moteur × 3 tailles + dos + plateau + manifeste ;
 *   · en-têtes WebP RIFF/VP8 valides, dimensions exactes, poids bornés ;
 *   · zéro métadonnée EXIF/XMP, aucun PNG résiduel ;
 *   · mapping complet (sources locales existantes, palettes DA sans teinte interdite) ;
 *   · script de build déterministe (pas de Math.random, pas de withMetadata).
 */

const ROOT = process.cwd();
const MAP_PATH = path.join(ROOT, "scripts/skull-king-art-map.json");
const SCRIPT_PATH = path.join(ROOT, "scripts/build-skull-king-cards.mjs");
const BASE = path.join(ROOT, "public/assets/games/skull-king");
const CARDS_DIR = path.join(BASE, "cards/v1");
const BOARD_DIR = path.join(BASE, "board");

const SIZES = {
    "560": { width: 560, height: 870, min: 10_000, max: 60 * 1024 },
    "420": { width: 420, height: 653, min: 6_000, max: 35 * 1024 },
    "280": { width: 280, height: 435, min: 3_500, max: 20 * 1024 },
} as const;

const BASE_COLORS = ["G", "Y", "B", "K"] as const;
const SPECIAL_IDS = [
    "P_ROSIE",
    "P_BENDT",
    "P_RASCAL",
    "P_JUANITA",
    "P_HARRY",
    "X_TIGER",
    "X_SKULL_KING",
    "X_MERMAID_1",
    "X_MERMAID_2",
    "X_ESCAPE_1",
    "X_ESCAPE_2",
    "X_ESCAPE_3",
    "X_ESCAPE_4",
    "X_ESCAPE_5",
    "X_KRAKEN",
    "X_WHALE",
    "X_LOOT_1",
    "X_LOOT_2",
    "G07X",
    "Y07X",
    "B07X",
    "K07X",
    "G08X",
    "Y08X",
    "B08X",
    "K08X",
    "G00_14",
    "Y00_14",
    "B00_14",
    "K00_14",
    "X_WILD15",
    "P_MARY",
    "X_FIRST_MATE",
    "X_STINGRAY",
    "X_WALK_PLANK",
    "X_DAVY_JONES",
    "X_LAST_VOLLEY",
];

const EXPECTED_IDS = [
    ...BASE_COLORS.flatMap((c) => Array.from({ length: 14 }, (_, i) => `${c}${String(i + 1).padStart(2, "0")}`)),
    ...SPECIAL_IDS,
];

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
};

type ArtMap = {
    version: string;
    generator: string;
    palettes: Record<string, Record<string, string>>;
    dimensions: Record<string, { width: number; height: number }>;
    board: Record<string, { file: string; width: number; height: number }>;
    cards: MapCard[];
};

type Manifest = {
    version: string;
    shortHash: string;
    dimensions: Record<string, { width: number; height: number }>;
    cardBack: { files: Record<string, string>; bytes: Record<string, number> };
    board: Record<string, { file: string; width: number; height: number; bytes: number }>;
    cards: Record<
        string,
        {
            family: string;
            variant: string;
            palette: string;
            sources: string[];
            files: Record<string, string>;
            dimensions: Record<string, { width: number; height: number }>;
            bytes: Record<string, number>;
        }
    >;
    totals: {
        cards: number;
        cardFiles: number;
        backFiles: number;
        boardFiles: number;
        webpFiles: number;
        totalBytes: number;
    };
};

const artMap = JSON.parse(readFileSync(MAP_PATH, "utf8")) as ArtMap;
const manifest = JSON.parse(readFileSync(path.join(CARDS_DIR, "manifest.json"), "utf8")) as Manifest;

type WebpInfo = { width: number; height: number; chunks: string[] };

function parseWebp(buf: Buffer): WebpInfo {
    expect(buf.toString("latin1", 0, 4)).toBe("RIFF");
    expect(buf.toString("latin1", 8, 12)).toBe("WEBP");
    expect(buf.readUInt32LE(4)).toBe(buf.length - 8);
    let pos = 12;
    let width = 0;
    let height = 0;
    const chunks: string[] = [];
    while (pos + 8 <= buf.length) {
        const id = buf.toString("latin1", pos, pos + 4);
        const size = buf.readUInt32LE(pos + 4);
        chunks.push(id);
        if (id === "VP8X") {
            width = 1 + buf.readUIntLE(pos + 8, 3);
            height = 1 + buf.readUIntLE(pos + 11, 3);
        } else if (id === "VP8L") {
            const b = buf.readUInt32LE(pos + 8);
            width = (b & 0x3fff) + 1;
            height = ((b >> 14) & 0x3fff) + 1;
        } else if (id === "VP8 ") {
            expect(buf[pos + 11]).toBe(0x9d);
            expect(buf[pos + 12]).toBe(0x01);
            expect(buf[pos + 13]).toBe(0x2a);
            width = buf.readUInt16LE(pos + 14) & 0x3fff;
            height = buf.readUInt16LE(pos + 16) & 0x3fff;
        }
        expect(pos + 8 + size).toBeLessThanOrEqual(buf.length);
        pos += 8 + size + (size % 2);
    }
    return { width, height, chunks };
}

function inspectWebp(relPathFromBase: string, expectedWidth: number, expectedHeight: number, min: number, max: number) {
    const file = path.join(BASE, relPathFromBase);
    expect(existsSync(file), `absent: ${relPathFromBase}`).toBe(true);
    const buf = readFileSync(file);
    expect(buf.length).toBeGreaterThanOrEqual(min);
    expect(buf.length).toBeLessThanOrEqual(max);
    const info = parseWebp(buf);
    expect(info.width, `${relPathFromBase} largeur`).toBe(expectedWidth);
    expect(info.height, `${relPathFromBase} hauteur`).toBe(expectedHeight);
    expect(info.chunks).toContain("VP8 ");
    expect(info.chunks).not.toContain("EXIF");
    expect(info.chunks).not.toContain("XMP ");
    return buf;
}

function hueSatLight(hex: string) {
    const v = hex.replace("#", "");
    const full = v.length === 3 ? v.split("").map((c) => c + c).join("") : v;
    const r = parseInt(full.slice(0, 2), 16) / 255;
    const g = parseInt(full.slice(2, 4), 16) / 255;
    const b = parseInt(full.slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    let h = 0;
    if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    return { h, s, l };
}

describe("Skull King — mapping et garde des assets v1", () => {
    it("mapping complet des 93 IDs exacts, champs et sources locales", () => {
        expect(EXPECTED_IDS).toHaveLength(93);
        expect(new Set(EXPECTED_IDS).size).toBe(93);
        const ids = artMap.cards.map((c) => c.id);
        expect(ids).toHaveLength(93);
        expect(new Set(ids).size).toBe(93);
        expect([...ids].sort()).toEqual([...EXPECTED_IDS].sort());
        for (const card of artMap.cards) {
            expect(card.family, card.id).toBeTruthy();
            expect(card.nameFr.trim().length, card.id).toBeGreaterThan(2);
            expect(card.variant, card.id).toBeTruthy();
            expect(card.emblem, card.id).toBeTruthy();
            expect(card.palette in artMap.palettes, `palette ${card.palette} de ${card.id}`).toBe(true);
            expect(Array.isArray(card.sources), card.id).toBe(true);
            for (const src of card.sources) {
                expect(src.startsWith("public/"), `${card.id} → ${src}`).toBe(true);
                expect(existsSync(path.join(ROOT, src)), `source absente ${src} (${card.id})`).toBe(true);
                expect(/\.(png|webp)$/i.test(src), card.id).toBe(true);
            }
            if (/^[GYBK]\d\d$/.test(card.id)) {
                expect(card.sources.length, card.id).toBe(1);
            }
        }
        expect(artMap.version).toBe("v1");
        expect(artMap.generator).toBe("scripts/build-skull-king-cards.mjs");
    });

    it("93 cartes × 3 tailles WebP valides, dimensions exactes et poids bornés", () => {
        for (const id of EXPECTED_IDS) {
            for (const [key, spec] of Object.entries(SIZES)) {
                inspectWebp(`cards/v1/${id}-${key}.webp`, spec.width, spec.height, spec.min, spec.max);
            }
        }
    });

    it("dos de carte × 3 tailles et plateau desktop/mobile valides", () => {
        for (const [key, spec] of Object.entries(SIZES)) {
            inspectWebp(`cards/v1/card-back-${key}.webp`, spec.width, spec.height, 6_000, 70 * 1024);
        }
        expect(artMap.board.desktop.width).toBe(1600);
        expect(artMap.board.desktop.height).toBe(1000);
        expect(artMap.board.mobile.width).toBe(900);
        expect(artMap.board.mobile.height).toBe(1200);
        for (const cfg of Object.values(artMap.board)) {
            inspectWebp(`board/${cfg.file}`, cfg.width, cfg.height, 8_000, 500 * 1024);
        }
    });

    it("manifeste cohérent (mapping, poids, dimensions, hash court recalculé)", () => {
        expect(manifest.version).toBe("v1");
        expect(manifest.shortHash).toMatch(/^[a-f0-9]{12}$/);
        expect(Object.keys(manifest.cards).sort()).toEqual([...EXPECTED_IDS].sort());
        const allBytes: Record<string, number> = {};
        for (const key of Object.keys(SIZES)) {
            expect(manifest.dimensions[key]).toEqual({ width: SIZES[key as keyof typeof SIZES].width, height: SIZES[key as keyof typeof SIZES].height });
        }
        for (const id of EXPECTED_IDS) {
            const entry = manifest.cards[id];
            const source = artMap.cards.find((c) => c.id === id)!;
            expect(entry.family).toBe(source.family);
            expect(entry.variant).toBe(source.variant);
            expect(entry.palette).toBe(source.palette);
            expect(entry.sources).toEqual(source.sources);
            for (const [key, spec] of Object.entries(SIZES)) {
                const file = `${id}-${key}.webp`;
                expect(entry.files[key]).toBe(file);
                expect(entry.dimensions[key]).toEqual({ width: spec.width, height: spec.height });
                const actual = statSync(path.join(CARDS_DIR, file)).size;
                expect(entry.bytes[key]).toBe(actual);
                allBytes[file] = actual;
            }
        }
        for (const key of Object.keys(SIZES)) {
            const file = `card-back-${key}.webp`;
            expect(manifest.cardBack.files[key]).toBe(file);
            const actual = statSync(path.join(CARDS_DIR, file)).size;
            expect(manifest.cardBack.bytes[key]).toBe(actual);
            allBytes[file] = actual;
        }
        for (const [key, cfg] of Object.entries(artMap.board)) {
            const entry = manifest.board[key];
            expect(entry.file).toBe(cfg.file);
            expect(entry.width).toBe(cfg.width);
            expect(entry.height).toBe(cfg.height);
            const actual = statSync(path.join(BOARD_DIR, cfg.file)).size;
            expect(entry.bytes).toBe(actual);
            allBytes[cfg.file] = actual;
        }

        const hash = createHash("sha256");
        const ordered = Object.keys(allBytes).sort();
        for (const file of ordered) {
            const dir = file.startsWith("table-") ? BOARD_DIR : CARDS_DIR;
            const buf = readFileSync(path.join(dir, file));
            hash.update(file);
            hash.update("\0");
            hash.update(createHash("sha256").update(buf).digest("hex"));
            hash.update("\n");
        }
        expect(hash.digest("hex").slice(0, 12)).toBe(manifest.shortHash);

        expect(manifest.totals.cards).toBe(93);
        expect(manifest.totals.cardFiles).toBe(279);
        expect(manifest.totals.backFiles).toBe(3);
        expect(manifest.totals.boardFiles).toBe(2);
        expect(manifest.totals.webpFiles).toBe(284);
        expect(manifest.totals.totalBytes).toBe(Object.values(allBytes).reduce((a, b) => a + b, 0));
        expect(manifest.totals.totalBytes).toBeLessThanOrEqual(10 * 1024 * 1024);
    });

    it("aucun fichier temporaire ni PNG, et périmètre de sortie exact", () => {
        const cardFiles = readdirSync(CARDS_DIR).sort();
        const expectedCards = [
            ...EXPECTED_IDS.flatMap((id) => Object.keys(SIZES).map((k) => `${id}-${k}.webp`)),
            ...Object.keys(SIZES).map((k) => `card-back-${k}.webp`),
            "manifest.json",
        ].sort();
        expect(cardFiles).toEqual(expectedCards);
        const boardFiles = readdirSync(BOARD_DIR).sort();
        expect(boardFiles).toEqual(Object.values(artMap.board).map((b) => b.file).sort());
        const walk = (dir: string): string[] =>
            readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
                entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
            );
        const all = walk(BASE);
        expect(all.filter((f) => /\.(png|jpe?g|tmp|bak)$/i.test(f))).toEqual([]);
    });

    it("palette et script : aucune couleur interdite, aucun néon, déterminisme", () => {
        const script = readFileSync(SCRIPT_PATH, "utf8");
        const mapRaw = readFileSync(MAP_PATH, "utf8");
        // Pas de génération aléatoire non seedée, pas de métadonnée WebP, pas de rendu navigateur/IA.
        expect(script).not.toMatch(/Math\.random\s*\(/);
        expect(script).not.toMatch(/\.withMetadata\s*\(/);
        expect(script).not.toMatch(/playwright|puppeteer|chromium/i);
        expect(script).not.toMatch(/\b(violet|purple|magenta|glassmorphism|backdrop-filter|neon)\b/i);
        expect(mapRaw).not.toMatch(/\b(violet|purple|magenta|neon)\b/i);
        expect(script).toMatch(/from\s+["']sharp["']/);
        expect(script).toContain("skull-king-art-map.json");
        const allHexes = new Set<string>([...(script + "\n" + mapRaw).matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase()));
        expect(allHexes.size).toBeGreaterThan(20);
        for (const hex of allHexes) {
            const { h, s, l } = hueSatLight(hex);
            // Teintes 255–325° (violet/magenta) interdites dès qu'elles sont saturées.
            const forbiddenHue = h >= 255 && h <= 325 && s > 0.25 && l > 0.12 && l < 0.9;
            expect(forbiddenHue, `teinte interdite ${hex} (h=${Math.round(h)}, s=${s.toFixed(2)})`).toBe(false);
            // Pas de néon saturé très clair.
            const neon = s > 0.9 && l > 0.55;
            expect(neon, `couleur néon ${hex}`).toBe(false);
        }
        // Chaque palette expose les tokens attendus (papier, lavis, accents, encre).
        for (const [name, palette] of Object.entries(artMap.palettes)) {
            for (const token of ["paper", "wash", "accent", "bright", "dark", "ink", "rim"]) {
                expect(palette[token], `${name}.${token}`).toMatch(/^#[0-9a-f]{6}$/i);
            }
        }
    });
});
