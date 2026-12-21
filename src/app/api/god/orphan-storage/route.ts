import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isSuperAdmin } from "@/server/actions/super-admin-actions";
import { logger } from "@/lib/logger";
import {
    isKnownGuildIdentifier,
    isOrphanStorageScope,
    readOrphanGuildStorageFile,
} from "@/server/guild-orphan-cleanup";

export const dynamic = "force-dynamic";

const querySchema = z.object({
    scope: z.string().min(1).max(32).refine(isOrphanStorageScope),
    name: z.string().min(1).max(64),
    file: z.string().min(1).max(512),
});

/**
 * Aperçu God d'un fichier d'un dossier orphelin de guilde supprimée.
 * Garde super-admin (fail-closed), guilde vivante refusée, allowlist de scope + résolution
 * sous racine (portée par `readOrphanGuildStorageFile`). Réponse privée, jamais mise en cache.
 */
export async function GET(req: NextRequest) {
    try {
        if (!(await isSuperAdmin())) {
            return new NextResponse("Forbidden", { status: 403 });
        }

        const parsed = querySchema.safeParse({
            scope: req.nextUrl.searchParams.get("scope") ?? "",
            name: req.nextUrl.searchParams.get("name") ?? "",
            file: req.nextUrl.searchParams.get("file") ?? "",
        });
        if (!parsed.success) {
            return new NextResponse("Bad Request", { status: 400 });
        }
        const { scope, name, file } = parsed.data;

        // Un dossier de guilde vivante n'est jamais servi par la route « orphelins ».
        if (await isKnownGuildIdentifier(name)) {
            return new NextResponse("Not Found", { status: 404 });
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
    } catch (error: any) {
        logger.error("[GodOrphanStorage] lecture impossible", { errCode: error?.code ?? "unknown" });
        return new NextResponse("Internal Server Error", { status: 500 });
    }
}
