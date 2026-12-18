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
import { dofusbookItemIconId } from "@/lib/dofusbook-utils";
import { resolveVariantPreview } from "@/server/build-item-sets";

// Layout grid matching the Dofusbook / SigilOS web preview
const SLOT_COORDINATES: Record<string, { x: number; y: number }> = {
    ch: { x: 40,  y: 40 },   // Coiffe
    ca: { x: 40,  y: 130 },  // Cape
    ce: { x: 40,  y: 220 },  // Ceinture
    bo: { x: 40,  y: 310 },  // Bottes

    am: { x: 480, y: 40 },   // Amulette
    a1: { x: 480, y: 130 },  // Anneau 1
    a2: { x: 480, y: 220 },  // Anneau 2
    br: { x: 480, y: 310 },  // Bouclier

    ar: { x: 215, y: 310 },  // Corps à corps
    fa: { x: 305, y: 310 },  // Familier / Monture

    d1: { x: 40,  y: 400 },  // Dofus 1
    d2: { x: 128, y: 400 },  // Dofus 2
    d3: { x: 216, y: 400 },  // Dofus 3
    d4: { x: 304, y: 400 },  // Dofus 4
    d5: { x: 392, y: 400 },  // Dofus 5
    d6: { x: 480, y: 400 },  // Dofus 6
};

const ITEM_SIZE = 64;
const CANVAS_WIDTH = 584;
const CANVAS_HEIGHT = 490;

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
                select: { dofusBookLinks: true }
            })
        );

        let build: any = null;
        for (const p of profiles) {
            const b = (p.dofusBookLinks as any[])?.find(x => x.id === itemId);
            if (b) {
                build = b;
                break;
            }
        }

        if (!build) {
            return new NextResponse("Build not found", { status: 404 });
        }

        const pd = build.previewData;
        /**
         * 🟡 **Variante** (arbitrage du 23/10/2026) : l'image d'aperçu montre le stuff **tel qu'il
         * est proposé**. Si la variante n'est pas calculable (panoplies indisponibles), on garde le
         * stuff d'origine **sans** tag — on n'annonce jamais une variante qu'on n'a pas appliquée.
         */
        const variantView = await resolveVariantPreview(pd, build.variants);
        const items = variantView.preview?.items || {};
        const classNum = Number(variantView.preview?.classId || pd?.classId || build.classId || 0);

        // 2. Fetch or load item pictures
        const compositeOperations: OverlayOptions[] = [];

        // Center class icon
        if (classNum > 0) {
            // Dofusbook 19 = Forgelance (fichier 20), 20 = Bellaphone (fichier 21).
            const classFile = classNum === 19 ? 20 : classNum === 20 ? 21 : classNum;
            const classIconPath = path.join(process.cwd(), "public", "assets", "dofus", "classes", `${classFile}.png`);
            if (fs.existsSync(classIconPath)) {
                try {
                    const classBuffer = await sharp(classIconPath)
                        .resize(110, 110, { fit: "contain" })
                        .toBuffer();
                    
                    compositeOperations.push({
                        input: classBuffer,
                        top: 135,
                        left: 237,
                    });
                } catch {
                    // Ignore class icon error
                }
            }
        }

        // Slots background frames & items
        const slotKeys = Object.keys(SLOT_COORDINATES);
        const fetchPromises = slotKeys.map(async (slot) => {
            const coord = SLOT_COORDINATES[slot];
            const item = slot === "fa" ? (items["fa"] || items["mo"]) : items[slot];

            if (item) {
                try {
                    // 🐛 L'ancien hotlink `dofusbook.net/static/dist/items/{picture}-70.webp`
                    // est bloqué par Cloudflare (403) → toutes les cases restaient vides.
                    // On sert l'icône depuis nos assets internes (WebP siphonné DofusDB),
                    // avec le même iconId que la galerie (`item.picture`).
                    const iconId = dofusbookItemIconId(item);
                    if (!iconId) return null;

                    const localFile = path.join(ASSET_DIRS.items, `${iconId}.webp`);
                    if (!fs.existsSync(localFile)) {
                        await siphonAndCompressImage(null, "items", iconId);
                    }
                    if (!fs.existsSync(localFile)) return null;

                    const resized = await sharp(localFile)
                        .resize(ITEM_SIZE - 8, ITEM_SIZE - 8, { fit: "contain" })
                        .toBuffer();

                    return {
                        input: resized,
                        top: coord.y + 4,
                        left: coord.x + 4,
                    };
                } catch {
                    // Fallback to empty slot
                }
            }
            return null;
        });

        const loadedItems = await Promise.all(fetchPromises);
        for (const itemOp of loadedItems) {
            if (itemOp) compositeOperations.push(itemOp);
        }

        // 3. SVG Base Background with luxury slot sockets and pedistal
        const svgBackground = `
        <svg width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" viewBox="0 0 ${CANVAS_WIDTH} ${CANVAS_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
            <defs>
                <radialGradient id="bgGrad" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="#181824" />
                    <stop offset="100%" stop-color="#0a0a10" />
                </radialGradient>
                <radialGradient id="pedestalGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stop-color="#10b981" stop-opacity="0.25" />
                    <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
                </radialGradient>
                <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
                    <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#000" flood-opacity="0.5" />
                </filter>
            </defs>

            <!-- Main card background -->
            <rect width="${CANVAS_WIDTH}" height="${CANVAS_HEIGHT}" rx="28" fill="url(#bgGrad)" stroke="#262837" stroke-width="2" />

            <!-- Pedestal central circle -->
            <circle cx="292" cy="190" r="85" fill="url(#pedestalGlow)" />
            <circle cx="292" cy="190" r="68" fill="#141520" stroke="#2a2c3d" stroke-width="2" />

            <!-- 🟡 Tag « Variante » : posé **seulement** quand la variante a été appliquée -->
            ${variantView.variantApplied ? `
                <g>
                    <rect x="217" y="9" width="150" height="28" rx="14" fill="#f59e0b" fill-opacity="0.14" stroke="#f59e0b" stroke-opacity="0.55" stroke-width="1.5" />
                    <text x="292" y="28" text-anchor="middle" font-family="sans-serif" font-size="12.5" font-weight="800" fill="#f59e0b" letter-spacing="1.2">VARIANTE</text>
                </g>
            ` : ""}

            <!-- Equipment slot frames -->
            ${slotKeys.map(slot => {
                const c = SLOT_COORDINATES[slot];
                return `
                    <g filter="url(#shadow)">
                        <rect x="${c.x}" y="${c.y}" width="${ITEM_SIZE}" height="${ITEM_SIZE}" rx="14" fill="#141520" stroke="#2a2c3d" stroke-width="1.5" />
                        <rect x="${c.x + 2}" y="${c.y + 2}" width="${ITEM_SIZE - 4}" height="${ITEM_SIZE - 4}" rx="12" fill="#171926" />
                    </g>
                `;
            }).join("")}

            <!-- SigilOS watermark -->
            <text x="${CANVAS_WIDTH - 20}" y="${CANVAS_HEIGHT - 12}" text-anchor="end" font-family="sans-serif" font-size="11" font-weight="800" fill="#475569" letter-spacing="1">SIGILOS · DOFUSBOOK</text>
        </svg>
        `;

        // 4. Render and Composite
        const pngBuffer = await sharp(Buffer.from(svgBackground))
            .composite(compositeOperations)
            .png({ quality: 90 })
            .toBuffer();

        return new NextResponse(pngBuffer as any, {
            headers: {
                "Content-Type": "image/png",
                "Cache-Control": "public, max-age=86400, stale-while-revalidate=43200",
            },
        });
    } catch (err: any) {
        // AUD-03 : jamais de détail interne dans la réponse publique.
        logger.error("[OG Build] render failed", { error: err?.message || String(err) });
        return new NextResponse("Erreur de génération de l'image", { status: 500 });
    }
}
