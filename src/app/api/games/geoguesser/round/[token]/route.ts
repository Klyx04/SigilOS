import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { openRoundMapId } from "@/lib/geoguesser-round-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/**
 * Sert la tuile HD d'un round Sigil-Guesser à partir d'un jeton opaque.
 * Le numéro de carte n'apparaît ni dans l'URL ni dans un en-tête.
 */
export async function GET(_req: NextRequest, context: { params: Promise<{ token: string }> }) {
    const { token } = await context.params;
    const mapId = openRoundMapId(token);
    if (!mapId) {
        return new NextResponse("Not found", { status: 404, headers: NO_STORE });
    }

    try {
        const filePath = path.join(process.cwd(), "public", "game-data", "hd_maps", `${mapId}.webp`);
        const body = await readFile(filePath);
        return new NextResponse(new Uint8Array(body), {
            status: 200,
            headers: {
                "Content-Type": "image/webp",
                "Content-Length": String(body.byteLength),
                "X-Content-Type-Options": "nosniff",
                ...NO_STORE,
            },
        });
    } catch {
        return new NextResponse("Not found", { status: 404, headers: NO_STORE });
    }
}
