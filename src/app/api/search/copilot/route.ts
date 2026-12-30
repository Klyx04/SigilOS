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
import type { SearchIntent } from "@/lib/search/contract";
import { parseSearchIntent } from "@/lib/search/intent";
import { getUserContext, type UserContext } from "@/server/actions/user-actions";
import { copilotCoalescer } from "@/server/search/coalesce";
import { executeCopilotSearch } from "@/server/search/execute";
import { copilotMetrics } from "@/server/search/metrics";
import { buildPublicCacheKey, publicResponseCache } from "@/server/search/public-cache";
import { SEARCH_TOOLS } from "@/server/search/registry";
import type { CopilotScope } from "@/server/search/tool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COPILOT_RATE_LIMIT = 40;
const COPILOT_RATE_WINDOW_MS = 60_000;
const MAX_BODY_BYTES = 4_096;

function privateCoalesceKey(userId: string, guildId: string, intent: SearchIntent, ctx: UserContext): string {
    const flags = [
        ctx.isAdmin,
        ctx.canViewRoster,
        ctx.canViewServices,
        ctx.canViewQuests,
        ctx.canViewSucces,
        ctx.canViewCalendar,
        ctx.canViewPolls,
        ctx.canViewMiniGames,
        ctx.canViewStuffGallery,
        ctx.canViewDocs,
        ctx.canViewAdminDocs,
        ctx.canViewEncyclopedie,
        ctx.canViewWorldmap,
        ctx.canManageMembers,
        ctx.canManageCalendar,
        ctx.canManageMissions,
        ctx.canManageRelance,
    ]
        .map((enabled) => (enabled === true ? "1" : "0"))
        .join("");
    return `p:${userId}:${guildId}:${intent.normalizedQuery}:${flags}`;
}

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

        const now = new Date();
        const intent = parseSearchIntent(query, now);
        const scope: CopilotScope = {
            userId: session.user.id,
            guildId,
            ctx,
        };

        // Cache court réservé aux domaines publics (gameData / almanax).
        const cacheKey = buildPublicCacheKey(intent, guildId, ctx, now);
        if (cacheKey) {
            const cached = publicResponseCache.get(cacheKey, now.getTime());
            if (cached) return NextResponse.json(cached, { status: 200 });
        }

        // Mutualisation : requêtes identiques simultanées = un seul calcul.
        const coalesceKey =
            cacheKey !== null
                ? `pub:${cacheKey}`
                : privateCoalesceKey(session.user.id, guildId, intent, ctx);
        const response = await copilotCoalescer.run(coalesceKey, async () => {
            const startedAt = Date.now();
            const result = await executeCopilotSearch({
                intent,
                scope,
                tools: SEARCH_TOOLS,
                now,
            });
            copilotMetrics.record({ response: result, durationMs: Date.now() - startedAt });
            if (cacheKey !== null) publicResponseCache.set(cacheKey, result, now.getTime());
            return result;
        });
        return NextResponse.json(response, { status: 200 });
    } catch (error) {
        logger.error("[api/search/copilot] erreur interne", {
            errorName: error instanceof Error ? error.name : "unknown",
        });
        return errorResponse("INTERNAL", 500);
    }
}
