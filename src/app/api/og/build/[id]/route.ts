import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import { withCache } from "@/lib/cache";
import { rateLimit } from "@/lib/ratelimit";
import { getClientIp } from "@/lib/client-ip";
import { logger } from "@/lib/logger";
import sharp, { type OverlayOptions } from "sharp";
import path from "node:path";
import fs from "node:fs";
import { ASSET_DIRS, siphonAndCompressImage } from "@/lib/dofus-asset-siphon";
import { canonicalClassId, dofusbookItemIconId, type DofusbookPreviewData } from "@/lib/dofusbook-utils";
import { dofusClassHead, getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { resolveVariantPreview } from "@/server/build-item-sets";

/**
 * Visuel de partage Discord d'un build — **façon Duffus** (1200 × 675).
 *
 * Disposition : la tête + l'emblème de classe trônent sur un socle au centre,
 * les 16 slots d'objets (4 à gauche, 4 à droite, arme/familier, 6 Dofus en bas)
 * les entourent, et seules les stats clés figurent en pied. Le nom du build est
 * coloré par classe. Le tag VARIANTE n'est posé que si la variante a été calculée.
 */
const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 675;
const SLOT_SIZE = 84;
const SLOT_COL_X = [313, 411, 509, 607, 705, 803];
const SLOT_ROW_Y = [140, 238, 336, 434, 532];

const SLOT_COORDINATES: Record<string, { x: number; y: number }> = {
    ch: { x: SLOT_COL_X[0], y: SLOT_ROW_Y[0] },
    ca: { x: SLOT_COL_X[0], y: SLOT_ROW_Y[1] },
    ce: { x: SLOT_COL_X[0], y: SLOT_ROW_Y[2] },
    bo: { x: SLOT_COL_X[0], y: SLOT_ROW_Y[3] },
    am: { x: SLOT_COL_X[5], y: SLOT_ROW_Y[0] },
    a1: { x: SLOT_COL_X[5], y: SLOT_ROW_Y[1] },
    a2: { x: SLOT_COL_X[5], y: SLOT_ROW_Y[2] },
    br: { x: SLOT_COL_X[5], y: SLOT_ROW_Y[3] },
    ar: { x: SLOT_COL_X[2], y: SLOT_ROW_Y[3] },
    fa: { x: SLOT_COL_X[3], y: SLOT_ROW_Y[3] },
    d1: { x: SLOT_COL_X[0], y: SLOT_ROW_Y[4] },
    d2: { x: SLOT_COL_X[1], y: SLOT_ROW_Y[4] },
    d3: { x: SLOT_COL_X[2], y: SLOT_ROW_Y[4] },
    d4: { x: SLOT_COL_X[3], y: SLOT_ROW_Y[4] },
    d5: { x: SLOT_COL_X[4], y: SLOT_ROW_Y[4] },
    d6: { x: SLOT_COL_X[5], y: SLOT_ROW_Y[4] },
};

const STAT_ICON_SIZE = 76;

function escapeXml(value: unknown): string {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

function truncateLabel(value: string, max = 42): string {
    return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatNumber(value: number): string {
    return new Intl.NumberFormat("fr-FR").format(value);
}

function buildStatsSummary(pd: DofusbookPreviewData | null | undefined): string {
    if (!pd) return "";
    const parts: string[] = [];
    if (pd.stats) {
        parts.push(`${pd.stats.pa ?? 0} PA`, `${pd.stats.pm ?? 0} PM`, `${pd.stats.po ?? 0} PO`);
    }
    if (pd.elements) {
        const mains: Array<[keyof typeof pd.elements, string]> = [
            ["fo", "FOR"], ["in", "INT"], ["ch", "CHA"], ["ag", "AGI"],
        ];
        let bestLabel = "";
        let bestValue = 0;
        for (const [key, label] of mains) {
            const value = Number(pd.elements[key]) || 0;
            if (value > bestValue) { bestValue = value; bestLabel = label; }
        }
        if (bestLabel && bestValue > 0) parts.push(`${formatNumber(bestValue)} ${bestLabel}`);
    }
    if ((pd.stats?.cc ?? 0) > 0) parts.push(`${formatNumber(pd.stats.cc)} % Crit`);
    return parts.join("   ·   ");
}

function resolveClassArt(rawClassId: unknown) {
    const dofusbookId = canonicalClassId(rawClassId) || canonicalClassId(Number(rawClassId));
    const cls = dofusbookId ? getDofusClassByDofusbookId(dofusbookId) : undefined;
    if (!cls) return null;
    return { cls, headPath: dofusClassHead(cls.breed) };
}

export async function GET(
    req: NextRequest,
    context: { params: Promise<{ id: string }> }
) {
    try {
        // AUD-03 (audit 13/11/2026) : route publique et coûteuse (scan des profils
        // + rendu Sharp). Rate-limit IP fail-closed.
        const ip = getClientIp(req);
        const rl = await rateLimit(`og-build:${ip}`, 60, 60_000);
        if (!rl.success) {
            return new NextResponse("Too many requests", {
                status: 429,
                headers: { "Retry-After": "60" },
            });
        }

        const { id: itemId } = await context.params;
        if (!itemId) {
            return new NextResponse("Build ID required", { status: 400 });
        }

        // 1. Fetch Build previewData from UserProfile in DB
        // AUD-03 : cache court (60 s) de l'index des profils. Sans lui, chaque
        // requête (même un ID inexistant) scanne toute la table et charge les
        // JSON en mémoire Node.
        const profiles = await withCache("og:build:profiles:v1", 60, () =>
            db.userProfile.findMany({
                where: { status: "ACTIVE" },
                select: { dofusBookLinks: true, pseudoDofus: true, discordNickname: true },
            })
        );

        type OgBuild = {
            id?: string;
            name?: string;
            url?: string;
            classId?: unknown;
            previewData?: DofusbookPreviewData | null;
            variants?: unknown;
            updatedAt?: string | null;
        };
        let build: OgBuild | null = null;
        let authorName = "Un membre";
        for (const p of profiles) {
            const links = (p.dofusBookLinks as OgBuild[] | null) ?? [];
            const found = links.find((x) => x?.id === itemId);
            if (found) {
                build = found;
                const profile = p as { pseudoDofus?: string | null; discordNickname?: string | null };
                authorName = profile.pseudoDofus || profile.discordNickname || authorName;
                break;
            }
        }

        if (!build) {
            return new NextResponse("Build not found", { status: 404 });
        }

        const pd = build.previewData ?? null;
        /**
         * 🟡 **Variante** (arbitrage du 23/10/2026) : l'image d'aperçu montre le stuff **tel qu'il
         * est proposé**. Si la variante n'est pas calculable (panoplies indisponibles), on garde le
         * stuff d'origine **sans** tag — on n'annonce jamais une variante qu'on n'a pas appliquée.
         */
        const variantView = await resolveVariantPreview(pd, build.variants);
        const items = variantView.preview?.items || {};
        const effective = variantView.preview;
        const classArt = resolveClassArt(effective?.classId ?? pd?.classId ?? build.classId);
        const classColor = classArt?.cls.color || "#f0c06b";
        const className = effective?.className || classArt?.cls.name || "Classe inconnue";
        const level = Number(effective?.level ?? pd?.level) || 200;
        const title = truncateLabel(String(build.name || effective?.name || "Build Dofusbook"));
        const subtitle = truncateLabel(`${className} · Niveau ${level} · par ${authorName}`, 58);

        // 2. Composite operations
        const compositeOperations: OverlayOptions[] = [];

        // Sprite de classe **entier** (idle) au centre, sinon repli tête/emblème.
        if (classArt) {
            const spriteFile = path.join(process.cwd(), "public", "assets", "dofus", "classes", "renders", `${classArt.cls.id}-static.webp`);
            const headFile = path.join(process.cwd(), "public", classArt.headPath.replace(/^\//, ""));
            if (fs.existsSync(spriteFile)) {
                try {
                    const spriteBuffer = await sharp(spriteFile)
                        .resize(260, 280, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
                        .toBuffer();
                    compositeOperations.push({ input: spriteBuffer, top: 138, left: 470 });
                } catch {
                    // Ignore sprite error
                }
            } else if (fs.existsSync(headFile)) {
                try {
                    const headBuffer = await sharp(headFile)
                        .resize(240, 240, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
                        .toBuffer();
                    compositeOperations.push({ input: headBuffer, top: 148, left: 480 });
                } catch {
                    // Ignore class head error
                }
            }
            const emblemFile = path.join(process.cwd(), "public", classArt.cls.icon.replace(/^\//, ""));
            if (fs.existsSync(emblemFile)) {
                try {
                    const emblemBuffer = await sharp(emblemFile)
                        .resize(56, 56, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
                        .toBuffer();
                    compositeOperations.push({ input: emblemBuffer, top: 46, left: 52 });
                } catch {
                    // Ignore emblem error
                }
            }
        }

        // Icônes d'objets dans les 16 slots
        const slotKeys = Object.keys(SLOT_COORDINATES);
        const fetchPromises = slotKeys.map(async (slot) => {
            const coord = SLOT_COORDINATES[slot];
            const item = slot === "fa" ? (items["fa"] || items["mo"]) : items[slot];
            if (!item) return null;
            try {
                const iconId = dofusbookItemIconId(item);
                if (!iconId) return null;

                const localFile = path.join(ASSET_DIRS.items, `${iconId}.webp`);
                if (!fs.existsSync(localFile)) {
                    await siphonAndCompressImage(null, "items", iconId);
                }
                if (!fs.existsSync(localFile)) return null;

                const resized = await sharp(localFile)
                    .resize(STAT_ICON_SIZE, STAT_ICON_SIZE, {
                        fit: "contain",
                        background: { r: 0, g: 0, b: 0, alpha: 0 },
                    })
                    .toBuffer();

                return {
                    input: resized,
                    top: coord.y + 4,
                    left: coord.x + 4,
                } as OverlayOptions;
            } catch {
                return null;
            }
        });

        const loadedItems = await Promise.all(fetchPromises);
        for (const itemOp of loadedItems) {
            if (itemOp) compositeOperations.push(itemOp);
        }

        const statsSummary = buildStatsSummary(effective ?? pd);

        // 3. Fond SVG (Gouache sombre, socle, slots, textes)
        const svgBackground = `
        <svg width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stop-color="#17332c" />
                    <stop offset="55%" stop-color="#11261f" />
                    <stop offset="100%" stop-color="#0a1613" />
                </linearGradient>
                <radialGradient id="stageGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="${escapeXml(classColor)}" stop-opacity="0.20" />
                    <stop offset="100%" stop-color="${escapeXml(classColor)}" stop-opacity="0" />
                </radialGradient>
                <filter id="slotShadow" x="-10%" y="-10%" width="120%" height="140%">
                    <feDropShadow dx="0" dy="3" stdDeviation="0" flood-color="#07100d" flood-opacity="0.85" />
                </filter>
            </defs>

            <rect width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" rx="28" fill="url(#bgGrad)" />
            <rect x="14" y="14" width="${CANVAS_WIDTH - 28}" height="${CANVAS_HEIGHT - 28}" rx="22" fill="none" stroke="#3f6a5c" stroke-width="4" />

            <!-- Halo du socle -->
            <ellipse cx="600" cy="300" rx="290" ry="220" fill="url(#stageGlow)" />

            <!-- En-tête -->
            <text x="124" y="82" font-family="Georgia, 'Times New Roman', serif" font-size="38" font-weight="700" fill="${escapeXml(classColor)}">${escapeXml(title)}</text>
            <rect x="124" y="96" width="72" height="4" rx="2" fill="${escapeXml(classColor)}" />
            <text x="124" y="124" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="#a9c0b5">${escapeXml(subtitle)}</text>

            ${variantView.variantApplied ? `
                <g>
                    <rect x="1040" y="40" width="112" height="34" rx="17" fill="#f0c06b" fill-opacity="0.16" stroke="#f0c06b" stroke-opacity="0.7" stroke-width="2" />
                    <text x="1096" y="63" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="800" fill="#f0c06b" letter-spacing="1.6">VARIANTE</text>
                </g>
            ` : ""}

            <!-- Slots : uniquement les emplacements équipés (aucun cadre vide) -->
            ${slotKeys.map((slot) => {
                const c = SLOT_COORDINATES[slot];
                const hasItem = Boolean(slot === "fa" ? (items["fa"] || items["mo"]) : items[slot]);
                if (!hasItem) return "";
                return `
                    <g filter="url(#slotShadow)">
                        <rect x="${c.x}" y="${c.y}" width="${SLOT_SIZE}" height="${SLOT_SIZE}" rx="14" fill="#12241f" stroke="#2f5046" stroke-width="2" />
                    </g>
                `;
            }).join("")}

            <!-- Pied : stats clés -->
            <rect x="240" y="632" width="720" height="30" rx="15" fill="#0e1d18" stroke="#2f5046" stroke-width="1.5" />
            <text x="600" y="653" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="18" font-weight="700" fill="#efe4c8">${escapeXml(statsSummary)}</text>
            <text x="48" y="653" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" fill="#6f8d81" letter-spacing="2">SIGILOS</text>
        </svg>
        `;

        // 4. Rendu + composition
        const pngBuffer = await sharp(Buffer.from(svgBackground))
            .composite(compositeOperations)
            .png({ quality: 90 })
            .toBuffer();

        return new NextResponse(pngBuffer as unknown as BodyInit, {
            headers: {
                "Content-Type": "image/png",
                "Cache-Control": "public, max-age=86400, stale-while-revalidate=43200",
            },
        });
    } catch (err: unknown) {
        // AUD-03 : jamais de détail interne dans la réponse publique.
        const message = err instanceof Error ? err.message : String(err);
        logger.error("[OG Build] render failed", { error: message });
        return new NextResponse("Erreur de génération de l'image", { status: 500 });
    }
}
