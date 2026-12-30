/**
 * POST /api/search/copilot — endpoint du copilote de recherche (Ctrl+K).
 *
 * Session obligatoire, corps JSON borné validé par `copilotRequestSchema`,
 * contexte résolu côté serveur pour le `guildId` demandé (jamais depuis le
 * texte), quota par utilisateur + guilde, réponse `CopilotResponse`. Les
 * erreurs sont génériques et aucune requête n'est journalisée.
 */
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { logger } from "@/lib/logger";
import { isForeignBrowserRequest } from "@/lib/public-api-guard";
import { rateLimit } from "@/lib/ratelimit";
import {
    copilotRequestSchema,
    type CopilotErrorCode,
    type CopilotErrorResponse,
} from "@/lib/search/contract";
import { parseSearchIntent } from "@/lib/search/intent";
import { getUserContext } from "@/server/actions/user-actions";
import { executeCopilotSearch } from "@/server/search/execute";
import { SEARCH_TOOLS } from "@/server/search/registry";
import type { CopilotScope } from "@/server/search/tool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COPILOT_RATE_LIMIT = 40;
const COPILOT_RATE_WINDOW_MS = 60_000;
const MAX_BODY_BYTES = 4_096;

function errorResponse(error: CopilotErrorCode, status: number, headers?: HeadersInit): NextResponse {
    const body: CopilotErrorResponse = { error };
    return NextResponse.json(body, { status, headers });
}

export async function POST(request: NextRequest): Promise<NextResponse> {
    try {
        const session = await auth();
        if (!session?.user?.id) {
            return errorResponse("UNAUTHENTICATED", 401);
        }

        if (isForeignBrowserRequest(request.headers, request.headers.get("host"))) {
            return errorResponse("FORBIDDEN", 403);
        }

        const declaredLength = request.headers.get("content-length");
        if (declaredLength !== null) {
            const length = Number(declaredLength);
            if (!Number.isFinite(length) || length < 0 || length > MAX_BODY_BYTES) {
                return errorResponse("INVALID_QUERY", 400);
            }
        }

        let rawText: string;
        try {
            rawText = await request.text();
        } catch {
            return errorResponse("INVALID_QUERY", 400);
        }
        if (rawText.length === 0 || rawText.length > MAX_BODY_BYTES) {
            return errorResponse("INVALID_QUERY", 400);
        }

        let rawBody: unknown;
        try {
            rawBody = JSON.parse(rawText);
        } catch {
            return errorResponse("INVALID_QUERY", 400);
        }

        const parsed = copilotRequestSchema.safeParse(rawBody);
        if (!parsed.success) {
            return errorResponse("INVALID_QUERY", 400);
        }

        const { query, guildId } = parsed.data;

        // Quota consommé AVANT `getUserContext` (qui interroge Discord/DB) : un
        // utilisateur authentifié ne peut pas marteler des guildId dont il n'est
        // pas membre pour épuiser le serveur sans jamais être limité.
        const limited = await rateLimit(
            `copilot:${session.user.id}:${guildId}`,
            COPILOT_RATE_LIMIT,
            COPILOT_RATE_WINDOW_MS,
            1,
        );
        if (!limited.success) {
            const headers: Record<string, string> = {};
            if (Number.isFinite(limited.reset)) {
                const retryAfter = Math.max(1, Math.ceil((limited.reset - Date.now()) / 1000));
                headers["Retry-After"] = String(retryAfter);
            }
            return errorResponse("RATE_LIMITED", 429, headers);
        }

        const ctx = await getUserContext(guildId);
        if (!ctx.isAuthenticated) {
            return errorResponse("UNAUTHENTICATED", 401);
        }
        if (!ctx.isMember || ctx.isTimedOut === true) {
            return errorResponse("FORBIDDEN", 403);
        }

        const intent = parseSearchIntent(query);
        const scope: CopilotScope = {
            userId: session.user.id,
            guildId,
            ctx,
        };
        const response = await executeCopilotSearch({
            intent,
            scope,
            tools: SEARCH_TOOLS,
        });
        return NextResponse.json(response, { status: 200 });
    } catch (error) {
        logger.error("[api/search/copilot] erreur interne", {
            errorName: error instanceof Error ? error.name : "unknown",
        });
        return errorResponse("INTERNAL", 500);
    }
}
