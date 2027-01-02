#!/usr/bin/env node
/**
 * Normalise la luminance des 80 rendus de classe (sprites entiers H/F, animés + statiques).
 *
 * Entrée / sortie : `public/assets/dofus/classes/renders/*.webp` (20 classes × 2 genres ×
 * (animé + statique)). Les fichiers sont réétalonnés sur place (`--apply`), sans aucun
 * nouvel artwork : alpha strictement inchangé, dimensions, frames, délais et boucle des
 * WebP animés préservés, budgets de `tests/unit/galerie-sprites.test.ts` respectés
 * (statique < 30 000 o, animé < 600 000 o, 0 métadonnée).
 *
 * Règle tonale : voir `scripts/lib/class-render-tone.mjs` (source unique).
 *
 * Usage :
 *   node scripts/normalize-class-renders.mjs --dry-run
 *   node scripts/normalize-class-renders.mjs --apply
 *   node scripts/normalize-class-renders.mjs --sheet [src/temp/planche.png]
 *   node scripts/normalize-class-renders.mjs --apply --out src/temp/test-out --classes roublard,eniripsa-f
 *
 * La planche avant/après compare l'état COURANT du dépôt (avant) à la normalisation
 * calculée en mémoire (après) : la générer AVANT `--apply` pour garder le vrai avant.
 */
import sharp from "sharp";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    RENDER_NORMALIZATION,
    applyToneNormalization,
    measureOpaqueStats,
    solveGamma,
} from "./lib/class-render-tone.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RENDERS_DIR = path.join(ROOT, "public/assets/dofus/classes/renders");
const DEFAULT_SHEET = path.join(ROOT, "src/temp/planche-normalisation-sprites.png");
const DEFAULT_SHEET_CLASSES = ["roublard", "xelor", "eniripsa", "eniripsa-f", "zobal", "iop"];
const MAX_ALPHA_ERRORS = 0;

const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join("/");

function discoverBases() {
    const files = readdirSync(RENDERS_DIR).filter((f) => f.endsWith("-static.webp")).sort();
    return files.map((f) => f.replace(/-static\.webp$/, ""));
}

function filterBases(bases, classes) {
    if (!classes || classes.length === 0) return bases;
    const wanted = new Set(classes.map((c) => c.trim()).filter(Boolean));
    return bases.filter((base) => {
        if (wanted.has(base)) return true;
        const root = base.replace(/-f$/, "");
        return wanted.has(root);
    });
}

async function readStatic(file) {
    // Lecture en mémoire : Sharp ne garde ainsi aucun descripteur ouvert sur le fichier
    // cible (indispensable pour le remplacement atomique sous Windows).
    const bytes = await readFile(file);
    const meta = await sharp(bytes).metadata();
    const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { meta, data, info };
}

async function readAnimated(file) {
    const bytes = await readFile(file);
    const meta = await sharp(bytes, { animated: true }).metadata();
    const { data, info } = await sharp(bytes, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { meta, data, info };
}

function qualityLadder() {
    const ladder = [];
    for (let q = RENDER_NORMALIZATION.qualityStart; q >= RENDER_NORMALIZATION.qualityMin; q -= 2) {
        ladder.push(q);
    }
    return ladder;
}

async function encodeWebp(rawData, rawInfo, { animated, sourceMeta, limitBytes, label }) {
    for (const quality of qualityLadder()) {
        const pipeline = animated
            ? sharp(rawData, {
                raw: {
                    width: rawInfo.width,
                    height: rawInfo.height,
                    channels: 4,
                    pageHeight: sourceMeta.pageHeight,
                },
            }).webp({
                quality,
                alphaQuality: RENDER_NORMALIZATION.alphaQuality,
                effort: 4,
                loop: sourceMeta.loop ?? 0,
                delay: sourceMeta.delay,
            })
            : sharp(rawData, {
                raw: { width: rawInfo.width, height: rawInfo.height, channels: 4 },
            }).webp({
                quality,
                alphaQuality: RENDER_NORMALIZATION.alphaQuality,
            });
        const buffer = await pipeline.toBuffer();
        if (buffer.length <= limitBytes) return { buffer, quality };
    }
    throw new Error(`${label} : impossible de tenir sous ${limitBytes} o (qualité minimale ${RENDER_NORMALIZATION.qualityMin})`);
}

/**
 * Vérifie le WebP ré-encodé : alpha identique octet pour octet, dimensions / frames /
 * délais / boucle conservés, aucune métadonnée EXIF/XMP, budget respecté.
 */
async function verifyEncoded(buffer, sourceData, sourceInfo, { animated, sourceMeta, limitBytes, label }) {
    if (buffer.length > limitBytes) {
        throw new Error(`${label} : ${buffer.length} o > limite ${limitBytes} o`);
    }
    const outMeta = await sharp(buffer, { animated }).metadata();
    if (outMeta.width !== sourceInfo.width || outMeta.height !== sourceInfo.height) {
        throw new Error(`${label} : dimensions ${outMeta.width}×${outMeta.height} ≠ ${sourceInfo.width}×${sourceInfo.height}`);
    }
    if (animated) {
        if (outMeta.pageHeight !== sourceMeta.pageHeight || outMeta.pages !== sourceMeta.pages) {
            throw new Error(`${label} : frames ${outMeta.pages}×${outMeta.pageHeight} ≠ ${sourceMeta.pages}×${sourceMeta.pageHeight}`);
        }
        if (JSON.stringify(outMeta.delay ?? []) !== JSON.stringify(sourceMeta.delay ?? [])) {
            throw new Error(`${label} : délais des frames modifiés`);
        }
        if ((outMeta.loop ?? 0) !== (sourceMeta.loop ?? 0)) {
            throw new Error(`${label} : boucle modifiée`);
        }
    }
    if (outMeta.exif || outMeta.xmp || outMeta.iptc) {
        throw new Error(`${label} : métadonnées résiduelles (EXIF/XMP/IPTC)`);
    }
    const { data: decoded } = await sharp(buffer, { animated }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (decoded.length !== sourceData.length) {
        throw new Error(`${label} : taille de frame décodée ${decoded.length} ≠ ${sourceData.length}`);
    }
    let alphaErrors = 0;
    for (let i = 3; i < decoded.length; i += 4) {
        if (decoded[i] !== sourceData[i]) alphaErrors++;
    }
    if (alphaErrors > MAX_ALPHA_ERRORS) {
        throw new Error(`${label} : ${alphaErrors} pixels dont l'alpha a changé`);
    }
    return { stats: measureOpaqueStats(decoded), outMeta };
}

async function writeAtomic(file, buffer) {
    const tmp = `${file}.tmp-${process.pid}`;
    await writeFile(tmp, buffer);
    try {
        await rename(tmp, file);
    } catch (error) {
        // Windows : un descripteur résiduel peut refuser MOVEFILE_REPLACE_EXISTING.
        // Repli : écriture directe du buffer déjà vérifié, puis retrait du temporaire.
        const code = error && typeof error === "object" ? error.code : undefined;
        if (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES") throw error;
        await writeFile(file, buffer);
        await unlink(tmp).catch(() => {});
    }
}

async function processBases(bases, { apply, outDir }) {
    const rows = [];
    let failures = 0;

    for (const base of bases) {
        const staticFile = path.join(RENDERS_DIR, `${base}-static.webp`);
        const animatedFile = path.join(RENDERS_DIR, `${base}.webp`);
        if (!existsSync(staticFile) || !existsSync(animatedFile)) {
            throw new Error(`Paire incomplète pour ${base} : ${existsSync(staticFile)} / ${existsSync(animatedFile)}`);
        }

        const staticSrc = await readStatic(staticFile);
        const animatedSrc = await readAnimated(animatedFile);

        const beforeStatic = measureOpaqueStats(staticSrc.data);
        const beforeAnimated = measureOpaqueStats(animatedSrc.data);

        const gamma = solveGamma(staticSrc.data);
        const staticRaw = Buffer.from(staticSrc.data);
        const animatedRaw = Buffer.from(animatedSrc.data);
        applyToneNormalization(staticRaw, gamma);
        applyToneNormalization(animatedRaw, gamma);

        const projectedStatic = measureOpaqueStats(staticRaw);
        const projectedAnimated = measureOpaqueStats(animatedRaw);

        const entry = {
            base,
            gamma,
            static: { before: beforeStatic, projected: projectedStatic, encoded: null, quality: null, bytes: null },
            animated: { before: beforeAnimated, projected: projectedAnimated, encoded: null, quality: null, bytes: null },
        };

        try {
            if (apply) {
                const staticEncoded = await encodeWebp(staticRaw, staticSrc.info, {
                    animated: false,
                    sourceMeta: staticSrc.meta,
                    limitBytes: RENDER_NORMALIZATION.staticLimit,
                    label: `${base}-static.webp`,
                });
                const staticVerified = await verifyEncoded(staticEncoded.buffer, staticRaw, staticSrc.info, {
                    animated: false,
                    sourceMeta: staticSrc.meta,
                    limitBytes: RENDER_NORMALIZATION.staticLimit,
                    label: `${base}-static.webp`,
                });

                const animatedEncoded = await encodeWebp(animatedRaw, animatedSrc.info, {
                    animated: true,
                    sourceMeta: animatedSrc.meta,
                    limitBytes: RENDER_NORMALIZATION.animatedLimit,
                    label: `${base}.webp`,
                });
                const animatedVerified = await verifyEncoded(animatedEncoded.buffer, animatedRaw, animatedSrc.info, {
                    animated: true,
                    sourceMeta: animatedSrc.meta,
                    limitBytes: RENDER_NORMALIZATION.animatedLimit,
                    label: `${base}.webp`,
                });

                const targetDir = outDir ?? RENDERS_DIR;
                await mkdir(targetDir, { recursive: true });
                await writeAtomic(path.join(targetDir, `${base}-static.webp`), staticEncoded.buffer);
                await writeAtomic(path.join(targetDir, `${base}.webp`), animatedEncoded.buffer);

                entry.static.encoded = staticVerified.stats;
                entry.static.quality = staticEncoded.quality;
                entry.static.bytes = staticEncoded.buffer.length;
                entry.animated.encoded = animatedVerified.stats;
                entry.animated.quality = animatedEncoded.quality;
                entry.animated.bytes = animatedEncoded.buffer.length;
            }
        } catch (error) {
            failures++;
            console.error(`ÉCHEC ${base} : ${error instanceof Error ? error.message : String(error)}`);
        }

        rows.push(entry);
        printPair(entry, { apply });
    }

    return { rows, failures };
}

function fmt(value, digits = 1) {
    return Number(value).toFixed(digits);
}

function printPair(entry, { apply }) {
    const lines = [
        ["static", `${entry.base}-static.webp`, entry.static],
        ["animé", `${entry.base}.webp`, entry.animated],
    ];
    for (const [kind, name, data] of lines) {
        const after = apply && data.encoded ? data.encoded : data.projected;
        const source = data.before;
        const parts = [
            name.padEnd(30),
            kind.padEnd(6),
            `luma ${fmt(source.mean).padStart(5)} → ${fmt(after.mean).padStart(5)}`,
            `σ ${fmt(source.std).padStart(4)} → ${fmt(after.std).padStart(4)}`,
            `sombres ${fmt(source.darkShare * 100, 0).padStart(2)}% → ${fmt(after.darkShare * 100, 0).padStart(2)}%`,
            `γ ${fmt(entry.gamma, 3)}`,
        ];
        if (apply && data.encoded) {
            parts.push(
                `q${data.quality}`,
                `${fmt(data.bytes / 1000)} Ko`,
                data.encoded.mean >= 95 && data.encoded.mean <= 140 ? "OK" : "HORS CIBLE",
            );
        }
        console.log(parts.join("  "));
    }
}

/** Planche avant/après : [classes] sur fond galerie sombre + thème clair, avant / après en mémoire. */
async function generateSheet({ classes, outputPath }) {
    const selected = classes.length ? classes : DEFAULT_SHEET_CLASSES;
    const CELL_W = 236;
    const CELL_H = 590;
    const PAD = 10;
    const HEADER_H = 46;
    const bgs = [
        { key: "dark", label: "Fond galerie sombre — --da-field #0e120f", color: "#0e120f", ink: "#eceedf", sub: "#a3afa1" },
        { key: "light", label: "Thème clair — --da-field #fbf9ee", color: "#fbf9ee", ink: "#2a3123", sub: "#54634f" },
    ];
    const cols = selected.length;
    const sheetW = CELL_W * cols;
    const sheetH = HEADER_H + bgs.length * 2 * CELL_H;
    const composites = [];
    const measurements = [];

    for (let bi = 0; bi < bgs.length; bi++) {
        const bg = bgs[bi];
        for (let vi = 0; vi < 2; vi++) {
            const row = bi * 2 + vi;
            const rowTop = HEADER_H + row * CELL_H;
            for (let c = 0; c < cols; c++) {
                const token = selected[c];
                const base = token;
                const staticFile = path.join(RENDERS_DIR, `${base}-static.webp`);
                if (!existsSync(staticFile)) throw new Error(`Fichier introuvable pour la planche : ${rel(staticFile)}`);
                const src = await readStatic(staticFile);
                const before = measureOpaqueStats(src.data);
                const gamma = solveGamma(src.data);
                const normalized = Buffer.from(src.data);
                applyToneNormalization(normalized, gamma);
                const after = measureOpaqueStats(normalized);

                if (bi === 0 && vi === 0) {
                    measurements.push({
                        token,
                        file: `${base}-static.webp`,
                        gamma,
                        before,
                        after,
                    });
                }

                const raw = vi === 0 ? src.data : normalized;
                const imgBuf = await sharp(raw, {
                    raw: { width: src.info.width, height: src.info.height, channels: 4 },
                })
                    .resize({ width: CELL_W - 16, height: CELL_H - 66, fit: "inside" })
                    .png()
                    .toBuffer();
                const imgMeta = await sharp(imgBuf).metadata();
                composites.push({
                    input: imgBuf,
                    left: c * CELL_W + Math.round((CELL_W - imgMeta.width) / 2),
                    top: rowTop + 58 + Math.round((CELL_H - 66 - imgMeta.height) / 2),
                });

                const label = Buffer.from(
                    `<svg width="${CELL_W}" height="58" xmlns="http://www.w3.org/2000/svg">` +
                        `<text x="${PAD}" y="19" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="${bg.ink}">` +
                        `${escapeXml(token)} — ${vi === 0 ? "avant" : "après"}</text>` +
                        `<text x="${PAD}" y="36" font-family="Arial, Helvetica, sans-serif" font-size="11.5" fill="${bg.sub}">` +
                        `luma ${fmt(before.mean)} → ${fmt(after.mean)} · σ ${fmt(after.std)} · γ ${fmt(gamma, 2)}</text>` +
                        `<text x="${PAD}" y="51" font-family="Arial, Helvetica, sans-serif" font-size="10.5" fill="${bg.sub}">` +
                        `sombres (&lt;32) ${fmt(before.darkShare * 100, 0)}% → ${fmt(after.darkShare * 100, 0)}%</text>` +
                        `</svg>`,
                );
                composites.push({ input: label, left: c * CELL_W, top: rowTop });
            }
        }
    }

    const layers = [];
    for (let row = 0; row < bgs.length * 2; row++) {
        const bg = bgs[Math.floor(row / 2)];
        layers.push({
            input: { create: { width: sheetW, height: CELL_H, channels: 4, background: bg.color } },
            left: 0,
            top: HEADER_H + row * CELL_H,
        });
        layers.push({
            input: Buffer.from(
                `<svg width="${sheetW}" height="22" xmlns="http://www.w3.org/2000/svg">` +
                    `<text x="${PAD}" y="15" font-family="Arial, Helvetica, sans-serif" font-size="11.5" font-weight="700" fill="${bg.sub}">` +
                    `${escapeXml(bg.label)}</text></svg>`,
            ),
            left: 0,
            top: HEADER_H + row * CELL_H + CELL_H - 24,
        });
    }
    const header = Buffer.from(
        `<svg width="${sheetW}" height="${HEADER_H}" xmlns="http://www.w3.org/2000/svg">` +
            `<rect width="${sheetW}" height="${HEADER_H}" fill="#1f2822"/>` +
            `<text x="${PAD}" y="19" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="#eceedf">` +
            `Sprites de classe — normalisation tonale (cible luma opaque ${RENDER_NORMALIZATION.targetLuma}, point noir ${RENDER_NORMALIZATION.blackPoint})</text>` +
            `<text x="${PAD}" y="36" font-family="Arial, Helvetica, sans-serif" font-size="11" fill="#a3afa1">` +
            `alpha inchangé · teinte/saturation préservées · avant = état courant du dépôt, après = normalisation en mémoire</text>` +
            `</svg>`,
    );

    await mkdir(path.dirname(outputPath), { recursive: true });
    await sharp({ create: { width: sheetW, height: sheetH, channels: 4, background: bgs[0].color } })
        .composite([{ input: header, left: 0, top: 0 }, ...layers, ...composites])
        .png()
        .toFile(outputPath);

    const txtPath = outputPath.replace(/\.png$/i, "") + ".txt";
    const lines = [
        `Planche avant/après — ${rel(outputPath)}`,
        `Cible luma moyenne opaque : ${RENDER_NORMALIZATION.targetLuma}/255 ; point noir ${RENDER_NORMALIZATION.blackPoint} ; pondération alpha a/250.`,
        "",
        `${"fichier".padEnd(28)} ${"avant".padStart(7)} ${"après".padStart(7)} ${"σ avant".padStart(8)} ${"σ après".padStart(8)} ${"sombres av.".padStart(11)} ${"sombres ap.".padStart(11)}  γ`,
    ];
    for (const m of measurements) {
        lines.push(
            `${m.file.padEnd(28)} ${fmt(m.before.mean).padStart(7)} ${fmt(m.after.mean).padStart(7)} ` +
                `${fmt(m.before.std).padStart(8)} ${fmt(m.after.std).padStart(8)} ` +
                `${fmt(m.before.darkShare * 100, 0).padStart(10)}% ${fmt(m.after.darkShare * 100, 0).padStart(10)}%  ${fmt(m.gamma, 3)}`,
        );
    }
    await writeFile(txtPath, lines.join("\n") + "\n", "utf8");
    console.log(`Planche écrite : ${rel(outputPath)} (${sheetW}×${sheetH}) + ${rel(txtPath)}`);
}

function escapeXml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

function parseArgs(argv) {
    const options = {
        apply: false,
        dryRun: false,
        outDir: null,
        sheet: null,
        classes: [],
        help: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--apply") options.apply = true;
        else if (arg === "--dry-run") options.dryRun = true;
        else if (arg === "--help" || arg === "-h") options.help = true;
        else if (arg === "--out") options.outDir = path.resolve(ROOT, argv[++i] ?? "");
        else if (arg === "--classes") options.classes = String(argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
        else if (arg === "--sheet") {
            const next = argv[i + 1];
            if (next && !next.startsWith("--")) {
                options.sheet = path.resolve(ROOT, next);
                i++;
            } else {
                options.sheet = DEFAULT_SHEET;
            }
        } else {
            throw new Error(`Option inconnue : ${arg}`);
        }
    }
    if (options.apply && options.dryRun) throw new Error("--apply et --dry-run sont exclusifs");
    if (options.outDir && !options.apply) throw new Error("--out exige --apply");
    return options;
}

async function main() {
    const options = parseArgs(process.argv.slice(2));
    if (options.help) {
        console.log(
            [
                "Usage : node scripts/normalize-class-renders.mjs [--dry-run] [--apply] [--sheet [chemin]] [--classes a,b] [--out dossier]",
                "  --dry-run   mesure avant / après projetée sans écrire (défaut).",
                "  --apply     ré-encode et écrit les 80 WebP (ou seulement --classes), vérifie alpha/frames/budgets.",
                "  --sheet     planche avant/après (6 classes, fond sombre + thème clair) dans src/temp/ ; à lancer AVANT --apply.",
                "  --classes   filtre par classe (ex. roublard,eniripsa-f).",
                "  --out       dossier de sortie alternatif (avec --apply), le dépôt reste intact.",
            ].join("\n"),
        );
        return;
    }

    const runAssets = options.apply || options.dryRun || !options.sheet;
    const classes = filterBases(discoverBases(), options.classes);

    if (runAssets) {
        console.log(
            `Normalisation sprites : ${classes.length} paire(s) (statique + animé), cible luma ${RENDER_NORMALIZATION.targetLuma}, ` +
                `point noir ${RENDER_NORMALIZATION.blackPoint}, mode ${options.apply ? "APPLY" : "DRY-RUN"}${options.outDir ? ` → ${rel(options.outDir)}` : ""}`,
        );
        const { rows, failures } = await processBases(classes, { apply: options.apply, outDir: options.outDir });
        if (failures > 0) {
            console.error(`${failures} paire(s) en échec — aucun fichier en échec n'a été écrit.`);
            process.exitCode = 1;
            return;
        }
        if (options.apply) {
            const staticBytes = rows.reduce((s, r) => s + (r.static.bytes ?? 0), 0);
            const animBytes = rows.reduce((s, r) => s + (r.animated.bytes ?? 0), 0);
            console.log(
                `OK ${rows.length} paire(s) — ${rows.length * 2} fichiers — ` +
                    `statiques ${fmt(staticBytes / 1000)} Ko, animés ${fmt(animBytes / 1000)} Ko.`,
            );
        }
    }

    if (options.sheet) {
        const sheetClasses = options.classes.length ? options.classes : DEFAULT_SHEET_CLASSES;
        await generateSheet({ classes: sheetClasses, outputPath: options.sheet });
    }
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
});
