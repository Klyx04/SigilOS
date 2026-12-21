import { NextRequest, NextResponse } from "next/server";
import { isSuperAdmin } from "@/server/actions/super-admin-actions";
import { logger } from "@/lib/logger";
import { isOrphanStorageScope, readOrphanGuildStorageFile } from "@/server/guild-orphan-cleanup";

export const dynamic = "force-dynamic";

/**
 * Aperçu God d'un fichier d'un dossier orphelin de guilde supprimée.
 * Garde super-admin (fail-closed) + allowlist de scope + résolution sous racine
 * (portée par `readOrphanGuildStorageFile`). Réponse privée, jamais mise en cache.
 */
export async function GET(req: NextRequest) {
    try {
        if (!(await isSuperAdmin())) {
            return new NextResponse("Forbidden", { status: 403 });
        }

        const scope = req.nextUrl.searchParams.get("scope") ?? "";
        const name = req.nextUrl.searchParams.get("name") ?? "";
        const file = req.nextUrl.searchParams.get("file") ?? "";

        if (
            !isOrphanStorageScope(scope) ||
            !name ||
            !file ||
            name.length > 64 ||
            file.length > 512
        ) {
            return new NextResponse("Bad Request", { status: 400 });
        }

        const result = await readOrphanGuildStorageFile(scope, name, file);
        if (!result) {
            return new NextResponse("Not Found", { status: 404 });
        }

        return new NextResponse(new Uint8Array(result.buffer), {
            headers: {
                "Content-Type": result.mimeType,
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        });
    } catch (error) {
        logger.error("[GodOrphanStorage] lecture impossible", { error: String(error) });
        return new NextResponse("Internal Server Error", { status: 500 });
    }
}
