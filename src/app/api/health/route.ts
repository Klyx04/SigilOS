import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/prisma";
import { redis } from "@/lib/redis";
import { logger } from "@/lib/logger";
import { checkOcrHealth } from "@/lib/llm-ocr";
import { createBoundedIpRateLimit } from "@/lib/bounded-ip-rate-limit";
import { getClientIp } from "@/lib/client-ip";

interface HealthStatus {
    status: "healthy" | "degraded" | "unhealthy";
    timestamp: string;
    services: {
        database: { status: "up" | "down"; latency?: number };
        redis: { status: "up" | "down" | "not_configured"; latency?: number };
    };
    version?: string;
    /** Environnement d'exécution (beta/production) — distingue les deux apps dans les dashboards. */
    environment?: string;
    /** Observabilité active ou non (booléens, aucun secret exposé). */
    observability?: {
        sentry: boolean;
    };
    checks?: {
        discordBot: ExternalCheck;
        metamob: ExternalCheck;
        /**
         * OCR des captures (profil perso). `degraded` = clé absente : l'upload
         * fonctionne toujours, il bascule en validation manuelle.
         */
        ocr: ExternalCheck;
    };
    /**
     * Configuration d'authentification **présente** (fail-closed) : une app dont
     * l'auth est mal configurée est inutilisable pour les membres, même si DB/Redis
     * répondent. Aucun secret n'est exposé — seul l'état l'est.
     */
    auth?: { status: "up" | "down" };
}

interface ExternalCheck {
    status: "up" | "degraded" | "down";
    latencyMs?: number;
}

// La page /status + le healthcheck Docker appellent cette route en boucle :
// les contrôles externes sont coûteux (rate-limits) → cache serveur court.
const CACHE_TTL_MS = 90_000;
const FETCH_TIMEOUT_MS = 4000;
const SLOW_MS = 2000;
let cache: { at: number; body: HealthStatus } | null = null;

// `/api/health` est exclu du matcher du proxy (sonde Docker + page /status) : sans ce
// limiteur borné, chaque rafale au-delà du cache 90 s relançait les contrôles externes.
const healthIpLimiter = createBoundedIpRateLimit(10_000);

async function checkHttp(
    url: string,
    options?: { headers?: Record<string, string>; requireOk?: boolean }
): Promise<ExternalCheck> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
    const start = Date.now();
    try {
        const res = await fetch(url, {
            headers: options?.headers,
            signal: ctrl.signal,
            cache: "no-store",
        });
        const latencyMs = Date.now() - start;
        const ok = options?.requireOk ? res.ok : res.status < 500;
        if (!ok) return { status: "down", latencyMs };
        return { status: latencyMs > SLOW_MS ? "degraded" : "up", latencyMs };
    } catch {
        return { status: "down" };
    } finally {
        clearTimeout(timer);
    }
}

async function checkDiscordBot(): Promise<ExternalCheck> {
    // 1. Joignabilité de Discord (sans auth).
    const gateway = await checkHttp("https://discord.com/api/v10/gateway");
    if (gateway.status === "down") return gateway;
    // 2. Validité du token (le token ne sort jamais du serveur).
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { status: "down", latencyMs: gateway.latencyMs };
    const me = await checkHttp("https://discord.com/api/v10/users/@me", {
        headers: { Authorization: `Bot ${token}` },
        requireOk: true,
    });
    if (me.status === "down") return me;
    return {
        status: gateway.status === "degraded" || me.status === "degraded" ? "degraded" : "up",
        latencyMs: (gateway.latencyMs ?? 0) + (me.latencyMs ?? 0),
    };
}

export async function GET(req: NextRequest) {
    if (!healthIpLimiter.allow(`health:${getClientIp(req)}`, 60, 60_000)) {
        return NextResponse.json(
            { error: "Too Many Requests" },
            { status: 429, headers: { "Retry-After": "60" } },
        );
    }

    if (cache && Date.now() - cache.at < CACHE_TTL_MS) {
        return NextResponse.json(cache.body);
    }

    const health: HealthStatus = {
        status: "healthy",
        timestamp: new Date().toISOString(),
        services: {
            database: { status: "down" },
            redis: { status: "down" },
        },
        version: process.env.npm_package_version || "unknown",
        environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "unknown",
        observability: {
            sentry: !!process.env.SENTRY_DSN,
        },
    };

    // Check Database
    const dbStart = Date.now();
    try {
        await db.$queryRaw`SELECT 1`;
        health.services.database = {
            status: "up",
            latency: Date.now() - dbStart
        };
    } catch (error) {
        console.error("[HealthCheck] Database unreachable:", error);
        health.services.database = { status: "down" };
        health.status = "unhealthy";
    }

    // Check Redis
    const redisStart = Date.now();
    try {
        if (redis && redis.status === "ready") {
            await redis.ping();
            health.services.redis = {
                status: "up",
                latency: Date.now() - redisStart
            };
        } else if (redis && redis.status === "connecting") {
            health.services.redis = { status: "down" };
            health.status = health.status === "healthy" ? "degraded" : health.status;
        } else {
            health.services.redis = { status: "not_configured" };
        }
    } catch (error) {
        console.error("[HealthCheck] Redis unreachable:", error);
        health.services.redis = { status: "down" };
        // Redis down = degraded, not unhealthy (fail-open design)
        health.status = health.status === "healthy" ? "degraded" : health.status;
    }

    // Configuration d'authentification (fail-closed) : sans ces variables, AUCUNE
    // connexion n'est possible (cas le plus fréquent de panne d'auth). Ce contrôle
    // n'exerce pas le callback OAuth (impossible sans compte) — il détecte l'absence
    // de configuration, pas une rupture côté fournisseur (ex. incident `iss` du
    // 06/10/2026) : pour ce dernier, seule l'alerte applicative (Sentry) fonctionne.
    const missingAuth = [
        !process.env.AUTH_SECRET && "AUTH_SECRET",
        !(process.env.AUTH_DISCORD_ID || process.env.DISCORD_CLIENT_ID) && "AUTH_DISCORD_ID",
        !(process.env.AUTH_DISCORD_SECRET || process.env.DISCORD_CLIENT_SECRET) && "AUTH_DISCORD_SECRET",
    ].filter((v): v is string => Boolean(v));
    health.auth = { status: missingAuth.length === 0 ? "up" : "down" };
    if (missingAuth.length > 0) {
        // Liste des variables manquantes **au log seulement** (jamais dans la réponse
        // publique) ; `logger.error` → console.error → Sentry.
        logger.error("[HealthCheck] Configuration d'authentification incomplète", { missing: missingAuth });
        health.status = "unhealthy";
    }

    // Contrôles externes (parallèle, best-effort, jamais bloquant).
    // NOTE (OWASP, page publique) : volontairement AUCUNE donnée interne ici
    // (pas de tâches auto, pas de versions, pas de messages d'erreur) —
    // uniquement des états + latences, déjà visibles par ailleurs.
    // Souveraineté : seuls nos services + Metamob (partenaire Ocre) sont sondés.
    // DofusDB et Dofensive ne sont PLUS consultés à l'exécution (retirés le 16/10/2026).
    const [discordBot, metamob, ocrHealth] = await Promise.all([
        checkDiscordBot(),
        checkHttp("https://www.metamob.fr/api/v1/quest-types"),
        checkOcrHealth(),
    ]);
    // L'OCR n'est pas un service externe sondé ici : `checkOcrHealth` vérifie seulement
    // que la clé est configurée (aucun appel réseau, aucun secret exposé). Clé absente
    // ⇒ `degraded`, jamais `down` : la capture reste envoyable, elle passe en revue.
    const ocr: ExternalCheck = { status: ocrHealth.available ? "up" : "degraded" };
    health.checks = { discordBot, metamob, ocr };

    // Un service externe HS ne rend pas la plateforme "en panne" (elle reste
    // utilisable en mode dégradé), mais il doit se voir.
    if (health.status === "healthy") {
        const anyDown = discordBot.status === "down" || metamob.status === "down" || ocr.status !== "up";
        if (anyDown) health.status = "degraded";
    }

    cache = { at: Date.now(), body: health };

    const statusCode = health.status === "unhealthy" ? 503 : 200;
    return NextResponse.json(health, { status: statusCode });
}
