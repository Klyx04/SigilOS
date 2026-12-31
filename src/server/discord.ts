import { getAppBaseUrl } from "@/lib/utils";
import { logger } from "@/lib/logger";
import { DiscordApiError, describeDiscordFailure, discordFailureLevel, getDiscordApiCode, getDiscordApiStatus, isPermanentDiscordWriteFailure } from "@/lib/discord-api-errors";
import { isRedisUnavailableError } from "@/lib/redis-errors";
import {
    isDiscordChannelBlocked,
    isDiscordChannelBlockedError,
    markDiscordChannelBlocked,
} from "@/lib/discord-channel-health";

const MAX_RETRIES = 3;
const RETRY_DELAY = 1000;

// #223 P1 — Anti-replay des signatures Ed25519 (webhook/interactions) : fenêtre de ±5 min.
const MAX_SIGNATURE_TIMESTAMP_SKEW_SECONDS = 300;

// #223 P2 — User-Agent conforme aux recommandations Discord (DiscordBot (url, version)).
export const DISCORD_USER_AGENT = "DiscordBot (https://github.com/Klyx04/SigilOS, 1.0.0)";

// #223 P3.1 — Mode dégradé (outbox BullMQ/Redis) pour les écritures Discord.
// Opt-in via l'env `DISCORD_OUTBOX_ENABLED=true` : les écritures sont déposées dans
// une file Redis (retry persistant 429/5xx) au lieu d'un HTTP synchrone. Défaut = OFF
// (comportement actuel conservé, aucune régression en prod tant que la variable n'est pas posée).
export function isDiscordOutboxEnabled(): boolean {
    return process.env.DISCORD_OUTBOX_ENABLED === "true";
}

/**
 * #223 P1 — Clé publique Ed25519 valide : exactement 64 caractères hex (32 octets).
 * Fail-closed si absente, vide ou mal formée.
 */
export function isValidEd25519PublicKey(publicKey: string | null | undefined): boolean {
    return !!publicKey && /^[0-9a-fA-F]{64}$/.test(publicKey);
}

// =============================================================================
// In-Memory Cache (TTL-based) for Discord API hot paths
// Prevents hammering Discord API on every page load / server action
// =============================================================================
type CacheEntry<T> = { data: T; expiresAt: number };
const discordCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
    const entry = discordCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        discordCache.delete(key);
        return null;
    }
    return entry.data as T;
}

function setCached<T>(key: string, data: T, ttlMs: number): void {
    discordCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function invalidateDiscordCache(pattern?: string): void {
    if (!pattern) {
        discordCache.clear();
        return;
    }
    for (const key of discordCache.keys()) {
        if (key.includes(pattern)) discordCache.delete(key);
    }
}

/**
 * SECURITY: Sanitize user input to prevent unwanted @everyone or @here pings
 * Inserts a zero-width space (U+200B) between the '@' and the word.
 */
export function sanitizeMentions(text: string | null | undefined): string {
    if (!text) return "";
    return text
        .replace(/@everyone/gi, "@\u200beveryone")
        .replace(/@here/gi, "@\u200bhere");
}


/**
 * #223 P1 — Fetch Discord centralisé, fail-closed (CodeQL js/request-forgery / SSRF) :
 *  - allow-list STRICTE du chemin : regex ancrée `^/api/v10/...` + caractères sûrs, pas de `..` ;
 *  - URL construite depuis un hôte LITTÉRAL allow-listé (`https://discord.com`) ;
 *  - gardes défensives : hostname === "discord.com" + protocole https ;
 *  - l'objet URL validé est passé à `fetch` (jamais la chaîne brute).
 */
export async function fetchWithRetry(path: string, options: RequestInit): Promise<Response> {
    let lastError: Error | null = null;

    // Sanitisation fail-closed : la barrière regex couvre l'ENTIER du chemin (ancres ^...$),
    // reconnue par CodeQL (js/request-forgery) comme nettoyage AVANT construction de l'URL.
    // Caractères autorisés : "/api/v10/" + [\w % : @ . _ ~ - / ? & =]. Bloque ".." (path traversal).
    if (
        typeof path !== "string" ||
        path.length > 500 ||
        !/^\/api\/v10\/[\w%:@._~\-/?&=]*$/.test(path) ||
        path.includes("..")
    ) {
        logger.warn("[Discord] fetchWithRetry: chemin Discord non autorisé");
        throw new Error("Chemin Discord non autorisé");
    }

    const url = new URL(path, "https://discord.com");

    // Garde défensive : hôte allow-listé + https (jamais dérivés de l'utilisateur).
    if (url.hostname !== "discord.com" || url.protocol !== "https:") {
        logger.warn(`[Discord] fetchWithRetry: hôte non autorisé (${url.hostname})`);
        throw new Error("Hôte Discord non autorisé");
    }

    // Barrière finale sur la valeur EXACTE passée au sink (URL complète allow-listée) :
    // même motif que le bornage regex reconnu par CodeQL (F-16, editInteractionMessage).
    const finalUrl = url.toString();
    if (
        !/^https:\/\/discord\.com\/api\/v10\/[\w%:@._~\-/?&=]*$/.test(finalUrl) ||
        finalUrl.includes("..")
    ) {
        logger.warn("[Discord] fetchWithRetry: URL finale non autorisée");
        throw new Error("Chemin Discord non autorisé");
    }

    // #223 P2 — User-Agent Discord exigé (DiscordBot (url, version)) sur chaque requête bot.
    const uaHeaders = new Headers(options.headers);
    uaHeaders.set("User-Agent", DISCORD_USER_AGENT);
    const safeOptions: RequestInit = { ...options, headers: uaHeaders };

    for (let i = 0; i < MAX_RETRIES; i++) {
        try {
            const res = await fetch(finalUrl, safeOptions);

            // If success or client error (4xx) that is not 429, return immediately.
            // We only retry on server errors (5xx) or rate limits (429).
            if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
                return res;
            }

            // 429 Rate Limit: Wait for retry-after if available, else default delay
            if (res.status === 429) {
                const retryAfter = res.headers.get("Retry-After");
                const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : RETRY_DELAY * Math.pow(2, i);
                logger.warn(`[Discord API] Rate limited. Retrying after ${waitTime}ms...`);
                await new Promise(resolve => setTimeout(resolve, waitTime));
                continue;
            }

            // 5xx Server Error: Standard backoff
            if (res.status >= 500) {
                logger.warn(`[Discord API] Server error ${res.status}. Retrying (${i + 1}/${MAX_RETRIES})...`);
                await new Promise(resolve => setTimeout(resolve, RETRY_DELAY * Math.pow(2, i)));
                continue;
            }

        } catch (error) {
            lastError = error as Error;
            logger.warn(`[Discord API] Network error: ${error}. Retrying (${i + 1}/${MAX_RETRIES})...`);
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAY * Math.pow(2, i)));
        }
    }

    throw lastError || new Error(`Failed to fetch ${url} after ${MAX_RETRIES} retries`);
}

/**
 * Journalise un échec d'appel Discord au **bon niveau** (mesure du 18/10/2026).
 *
 * Pourquoi pas `logger.error` partout : `captureConsoleIntegration({ levels: ["error"] })`
 * transforme chaque `console.error` en **Issue Sentry**. Un 403 « permissions manquantes »,
 * un 404 « salon supprimé » ou un 429 ne sont pas des défauts du produit — les laisser en
 * `error` noie les vrais bugs. La classification vit dans `discordFailureLevel` (pure,
 * testée) : 401 et erreurs inconnues restent en `error`, le reste passe en `warn` avec le
 * statut et le code Discord en contexte (jamais le corps brut de la réponse — F-15).
 */
function logDiscordFailure(
    message: string,
    error: unknown,
    context: Record<string, unknown> = {},
): void {
    const failure = { ...context, ...describeDiscordFailure(error) };
    if (discordFailureLevel(error) === "error") {
        logger.error(message, { ...failure, error });
        return;
    }
    logger.warn(message, failure);
}

/** Message d'un échec sans exposer un objet `Error` entier (ni le corps brut Discord). */
function errorText(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

// #223 — Alias lisible de la primitive Discord centralisée (SSRF guard + v10 + UA + retry 429/5xx).
// Exporté pour que les modules hors couche centrale puissent appeler Discord SANS jamais
// écrire `discord.com` en dur (unique point d'entrée HTTP vers l'API Discord).
export const discordFetch = fetchWithRetry;

export async function fetchGuildRoles(guildId: string, options: { excludeManaged?: boolean } = { excludeManaged: true }) {
    // In-memory cache — next: { revalidate } is ignored in Server Actions context
    const cacheKey = `roles:${guildId}`;
    const cached = getCached<Array<{ id: string; name: string; color: number; position: number; managed: boolean; permissions: string }>>(cacheKey);
    if (cached !== null) {
        const result = options.excludeManaged ? cached.filter(r => !r.managed) : cached;
        return result;
    }

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/roles`, {
        headers: {
            Authorization: `Bot ${token}`,
        },
        cache: "no-store"
    });

    if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
            throw new Error("Bot lacks permissions or invalid token.");
        }
        throw new Error(`Failed to fetch roles: ${res.statusText}`);
    }

    const roles = (await res.json()) as Array<{
        id: string;
        name: string;
        color: number;
        position: number;
        managed: boolean;
        permissions: string;
    }>;

    // Cache the raw (unfiltered) list so both managed/unmanaged callers benefit
    // TTL: 15 seconds (court pour que l'octroi d'un rôle soit vu rapidement)
    setCached(cacheKey, roles, 15 * 1000);

    const result = options.excludeManaged ? roles.filter(r => !r.managed) : roles;
    return result.sort((a, b) => b.position - a.position);
}

/**
 * Crée un rôle sur la guilde (MANAGE_ROLES) — sert au rôle d'accès au dashboard
 * quand le serveur n'a AUCUN rôle utilisable : sans ça, l'admin doit QUITTER
 * SigilOS, créer un rôle à la main sur Discord, revenir (cul-de-sac mesuré).
 *
 * `permissions: "0"` : le rôle ne donne AUCUN droit Discord (least privilege) — il
 * ne porte que `dashboard:login` côté application.
 * Fail-open assumé : `null` si Discord refuse (le chemin manuel reste), jamais de throw.
 */
export async function createGuildRole(
    guildId: string,
    options: { name: string; reason?: string }
): Promise<{ id: string; name: string } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token || !guildId || !options?.name) return null;

    try {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/roles`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                // Raison d'audit Discord (header officiel, jamais dans le corps).
                ...(options.reason
                    ? { "X-Audit-Log-Reason": encodeURIComponent(options.reason).slice(0, 500) }
                    : {}),
            },
            body: JSON.stringify({
                name: options.name,
                permissions: "0",
                mentionable: false,
            }),
            cache: "no-store",
        });

        if (!res.ok) {
            logger.warn(`[Discord] createGuildRole refusé (${res.status}) sur ${guildId}`);
            return null;
        }

        const created = (await res.json()) as { id?: string; name?: string };
        if (!created?.id) return null;
        // Le cache des rôles (TTL 15 s) ne doit pas masquer le rôle tout juste créé.
        invalidateDiscordCache(`roles:${guildId}`);
        return { id: created.id, name: created.name ?? options.name };
    } catch (e) {
        logger.warn(`[Discord] createGuildRole a échoué sur ${guildId}`, e);
        return null;
    }
}

export async function fetchGuild(guildId: string) {
    // In-memory cache — next: { revalidate } is ignored in Server Actions context
    const cacheKey = `guild:${guildId}`;
    const cached = getCached<{ id: string; name: string; icon: string | null; owner_id?: string }>(cacheKey);
    if (cached !== null) return cached;

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store"
    });

    if (!res.ok) {
        throw new Error(`Failed to fetch guild: ${res.statusText}`);
    }

    const data = (await res.json()) as {
        id: string;
        name: string;
        icon: string | null;
        owner_id?: string;
        system_channel_id?: string | null;
    };

    // TTL: 120 seconds (reduced from 10min)
    setCached(cacheKey, data, 120 * 1000);
    return data;
}

/**
 * Vérifie FRAÎCHEMENT (hors cache) que le bot voit encore la guilde.
 * Retourne false UNIQUEMENT sur 404 Discord (serveur supprimé ou bot expulsé).
 * Throw sur toute autre erreur (rate-limit, 5xx, réseau, token manquant) :
 * l'appelant ne doit JAMAIS conclure à une suppression sur une erreur
 * technique (fail-safe — voir getUserContext, détection serveur supprimé).
 * Volontairement SANS cache : n'est appelée que sur le chemin rare
 * « membre introuvable », coût nul en trafic normal.
 */
export async function fetchGuildExists(guildId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store"
    });

    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`Guild existence check failed: ${res.status}`);
    return true;
}

export async function fetchBotGuilds() {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/users/@me/guilds`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store"
    });

    if (!res.ok) throw new Error(`Failed to fetch bot guilds: ${res.statusText}`);

    return (await res.json()) as Array<{ id: string; name: string; icon: string | null }>;
}

/**
 * #223 — Identité du bot (GET /users/@me), centralisée pour les diagnostics God.
 * Fail-closed : 401 → erreur explicite (token reset / IDENTIFY flood), jamais de throw silencieux.
 */
export async function fetchBotIdentity(): Promise<{ id: string; username: string; global_name?: string | null }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/users/@me`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store",
    });

    if (!res.ok) {
        if (res.status === 401) throw new Error("Invalid Discord bot token (401)");
        throw new Error(`Failed to fetch bot identity: ${res.statusText}`);
    }

    return (await res.json()) as { id: string; username: string; global_name?: string | null };
}

/**
 * #223 — Fait quitter une guilde au bot (DELETE /users/@me/guilds/{id}).
 * Retourne { success } + { error? } pour l'UI God (ne throw pas).
 */
export async function leaveGuild(guildId: string): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "DISCORD_BOT_TOKEN manquant" };

    try {
        const res = await fetchWithRetry(`/api/v10/users/@me/guilds/${guildId}`, {
            method: "DELETE",
            headers: { Authorization: `Bot ${token}` },
        });

        if (res.status === 204 || res.ok) return { success: true };

        const err = await res.json().catch(() => ({}));
        return { success: false, error: (err as { message?: string }).message || `Discord API returned ${res.status}` };
    } catch (error: any) {
        logDiscordFailure("[Discord] leaveGuild échoué", error);
        return { success: false, error: error.message };
    }
}

export async function fetchGuildMember(guildId: string, userId: string) {
    const cacheKey = `member:${guildId}:${userId}`;
    const cached = getCached<{ 
        user?: { id: string; username: string; global_name?: string; avatar?: string | null }; 
        nick?: string | null; 
        avatar?: string | null;
        roles: string[]; 
        joined_at?: string;
        communication_disabled_until?: string | null;
    } | null>(cacheKey);
    if (cached !== null) return cached;

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members/${userId}`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store"
    });

    if (!res.ok) {
        if (res.status === 404) {
            setCached(cacheKey, null, 5 * 1000); // Short TTL for 404 (membre juste arrivé → revérif vite)
            return null;
        }
        throw new Error(`Failed to fetch member: ${res.statusText}`);
    }

    const data = await res.json() as {
        user?: { id: string; username: string; global_name?: string; avatar?: string | null };
        nick?: string | null;
        avatar?: string | null;
        roles: string[];
        joined_at?: string;
        communication_disabled_until?: string | null;
    };

    // TTL: 15 seconds (court pour que l'ajout d'un rôle soit vu rapidement)
    setCached(cacheKey, data, 15 * 1000);
    return data;
}

export async function listGuildMembers(
    guildId: string,
    limit = 1000,
    options?: { fresh?: boolean }
) {
    const cacheKey = `members:${guildId}:${limit}`;
    const cached = options?.fresh
        ? null
        : getCached<Array<{ user: { id: string; username: string; global_name?: string; bot?: boolean; avatar?: string | null }; nick?: string | null; avatar?: string | null; roles: string[]; joined_at?: string }>>(cacheKey);
    if (cached !== null) return cached;

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members?limit=${limit}`, {
        headers: { Authorization: `Bot ${token}` },
    });

    if (!res.ok) {
        throw new Error(`Failed to list members: ${res.statusText}`);
    }

    const data = await res.json() as Array<{
        user: { id: string; username: string; global_name?: string; bot?: boolean; avatar?: string | null };
        nick?: string | null;
        // #134 — avatar de guilde (Guild Avatar), prioritaire sur user.avatar pour la resync des hashs.
        avatar?: string | null;
        roles: string[];
        joined_at?: string;
    }>;

    if (!options?.fresh) {
        setCached(cacheKey, data, 10 * 60 * 1000); // TTL: 10 minutes
    }
    return data;
}

/**
 * #223 P1 — Liste PAGINÉE (limit=1000) de tous les membres d'une guilde (IDs uniquement),
 * centralisée dans la couche anti-corruption Discord (fetchWithRetry = v10 + SSRF guard + UA).
 * Remplace le fetch direct paginé de `sync-actions.ts`.
 */
export async function fetchAllGuildMembers(guildId: string): Promise<Set<string>> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("DISCORD_BOT_TOKEN not configured");

    const memberIds = new Set<string>();
    let after = "0";
    let hasMore = true;

    while (hasMore) {
        const res = await fetchWithRetry(
            `/api/v10/guilds/${guildId}/members?limit=1000&after=${after}`,
            { headers: { Authorization: `Bot ${token}` } }
        );

        if (!res.ok) {
            if (res.status === 403) {
                throw new Error("Discord API Forbidden (403): Le bot n'a probablement pas l'intent 'Server Members' activé dans le portail développeur Discord.");
            }
            throw new Error(`Discord API error: ${res.status} (${res.statusText})`);
        }

        const members = (await res.json()) as Array<{ user: { id: string } }>;
        for (const member of members) memberIds.add(member.user.id);

        hasMore = members.length >= 1000;
        if (hasMore) after = members[members.length - 1].user.id;
    }

    return memberIds;
}

/**
 * Membres d'une guilde **avec leurs rôles et leur date d'arrivée** — la source de vérité du
 * module « Rôles par ancienneté » (demande user du 18/10/2026 : les membres **hors
 * dashboard** reçoivent aussi leur rôle et leur carte).
 *
 * Pourquoi une variante de `listGuildMembers` / `fetchAllGuildMembers` :
 *  · `listGuildMembers` ne pagine pas (`?limit=1000` sec : une guilde de 1 400 membres serait
 *    tronquée **sans le dire**) ;
 *  · `fetchAllGuildMembers` pagine mais ne rend que des ids — or le diff des paliers a besoin
 *    des `roles` **réellement portés** et de `joined_at` (la seule date d'arrivée fiable pour
 *    un membre qui n'a jamais créé de profil).
 *
 * ⚠️ Pas de cache : la passe compare l'état Discord **frais** (un cache de 10 min ferait
 * recalculer un diff déjà appliqué). Le plafond protège le cron d'une guilde géante.
 * 403 ⇒ intent « Server Members » absent du portail Discord : le message le dit.
 */
export interface DiscordGuildMemberDetailed {
    user: {
        id: string;
        username: string;
        global_name?: string | null;
        bot?: boolean;
        avatar?: string | null;
    };
    nick?: string | null;
    avatar?: string | null;
    roles: string[];
    joined_at?: string;
}

export async function fetchAllGuildMembersDetailed(
    guildId: string,
    maxMembers = 5_000,
): Promise<{ members: DiscordGuildMemberDetailed[]; truncated: boolean }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const members: DiscordGuildMemberDetailed[] = [];
    let after = "0";

    while (members.length < maxMembers) {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members?limit=1000&after=${after}`, {
            headers: { Authorization: `Bot ${token}` },
        });

        if (!res.ok) {
            if (res.status === 403) {
                throw new Error(
                    "Discord API Forbidden (403): Le bot n'a probablement pas l'intent 'Server Members' activé dans le portail développeur Discord.",
                );
            }
            throw new Error(`Discord API error: ${res.status} (${res.statusText})`);
        }

        const page = (await res.json()) as DiscordGuildMemberDetailed[];
        members.push(...page);

        // Dernière page (Discord rend moins de 1000) : on s'arrête là.
        if (page.length < 1000) return { members, truncated: false };
        after = page[page.length - 1].user.id;
    }

    // On a atteint le plafond : on le dit, l'appelant le journalise et le comptabilise.
    return { members: members.slice(0, maxMembers), truncated: true };
}

export async function fetchGuildBans(guildId: string) {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/bans`, {
        headers: { Authorization: `Bot ${token}` },
        next: { revalidate: 0 }
    });

    if (!res.ok) {
        throw new Error(`Failed to fetch bans: ${res.statusText}`);
    }

    return (await res.json()) as Array<{
        user: { id: string; username: string };
        reason?: string | null;
    }>;
}

/**
 * Exécutant réel d'une action Discord (qui a banni/exclu/renommé : staff, membre
 * lui-même ou bot tiers). Lit le journal d'audit du serveur — best-effort :
 * `null` si permission manquante, aucune entrée, ou entrée trop ancienne.
 * Jamais exposé tel quel : l'UI des guildes traduit/masque (pas de tech).
 */
export type DiscordAuditExecutor = { userId: string; username: string; isBot: boolean };

/** action_type du journal d'audit Discord : 20 exclusion, 22 ban, 23 déban, 24 pseudo, 25 rôles. */
export const DISCORD_AUDIT_ACTIONS = { KICK: 20, BAN_ADD: 22, BAN_REMOVE: 23, MEMBER_UPDATE: 24, ROLE_UPDATE: 25 } as const;

function snowflakeAgeMs(id: string): number | null {
    try {
        const ts = Number((BigInt(id) >> 22n) + 1420070400000n);
        if (!Number.isFinite(ts)) return null;
        return Date.now() - ts;
    } catch {
        return null;
    }
}

export async function fetchAuditExecutor(
    guildId: string,
    actionType: number,
    targetId: string,
    maxAgeMs = 7 * 24 * 60 * 60 * 1000
): Promise<DiscordAuditExecutor | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;
    if (!/^\d{15,21}$/.test(guildId) || !/^\d{15,21}$/.test(targetId)) return null;
    if (!Number.isInteger(actionType) || actionType < 1 || actionType > 200) return null;
    // Erreur technique (réseau, 403 sans la permission « Voir le journal d'audit ») :
    // on THROW pour que l'appelant distingue « vérifié, personne » (null) de
    // « vérification impossible » (throw) — jamais de fausse attribution.
    const res = await fetchWithRetry(
        `/api/v10/guilds/${guildId}/audit-logs?action_type=${actionType}&limit=10`,
        { headers: { Authorization: `Bot ${token}` } }
    );
    if (!res.ok) throw new Error(`Journal d'audit indisponible (${res.status})`);
    const data = (await res.json()) as {
        audit_log_entries?: Array<{ id: string; target_id: string | null; user_id: string | null }>;
        users?: Array<{ id: string; username: string; bot?: boolean }>;
    };
    const entries = (data.audit_log_entries ?? []).filter((e) => e.target_id === targetId);
    if (entries.length === 0) return null;
    entries.sort((a, b) => (a.id < b.id ? 1 : -1));
    const entry = entries[0];
    const age = snowflakeAgeMs(entry.id);
    if (age === null || age < 0 || age > maxAgeMs) return null;
    if (!entry.user_id) return null;
    const user = (data.users ?? []).find((u) => u.id === entry.user_id);
    if (!user) return null;
    return { userId: user.id, username: user.username, isBot: !!user.bot };
}

/** Champs `metadata` d'audit pour tracer l'exécutant (famille bot + syncs, même forme). */
export function executorMetadata(
    exec: DiscordAuditExecutor | { userId: string; username: string; isBot: boolean } | null,
    targetDiscordId?: string
): { executorId?: string; executorTag?: string; executorIsBot?: boolean; executorIsSelf?: boolean } {
    if (!exec) return {};
    const meta: { executorId?: string; executorTag?: string; executorIsBot?: boolean; executorIsSelf?: boolean } = {
        executorId: exec.userId,
        executorTag: exec.username,
    };
    if (exec.isBot) meta.executorIsBot = true;
    if (targetDiscordId && exec.userId === targetDiscordId) meta.executorIsSelf = true;
    return meta;
}

export async function verifyGuildAccessibility(guildId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}`, {
            headers: { Authorization: `Bot ${token}` },
            next: { revalidate: 0 }
        });
        return res.ok;
    } catch {
        return false;
    }
}

/**
 * #223 — Résilience Discord long terme (obfuscation des salons, HTTP le 16/11/2026).
 * Détecte un salon obfusqué : nom `"___hidden___"` OU flag `CHANNEL_OBFUSCATED` (1 << 17 = 131072).
 * Un salon obfusqué n'a pas de nom affichable et ne doit jamais être utilisé en écriture.
 */
export function isObfuscatedChannel(channel: { name?: string | null; flags?: number }): boolean {
    return channel.name === "___hidden___" || ((channel.flags ?? 0) & (1 << 17)) !== 0;
}

/**
 * #223 — Nom de salon SÛR pour l'affichage : ne renvoie JAMAIS `"___hidden___"`.
 * Retourne `null` si le salon est obfusqué ou sans nom (l'UI affiche « Salon masqué » / l'ID).
 */
export function safeChannelName(channel: { name?: string | null; flags?: number }): string | null {
    if (!channel.name) return null;
    if (isObfuscatedChannel(channel)) return null;
    return channel.name;
}

/**
 * #223 — Vérifie qu'un salon est utilisable pour une écriture (non obfusqué).
 * Fail-closed : un salon obfusqué est refusé (le bot n'y a pas réellement accès).
 */
export function assertUsableChannel(channel: { name?: string | null; flags?: number }): boolean {
    return !isObfuscatedChannel(channel);
}

/**
 * Fetch channel info from Discord API
 */
export async function fetchChannel(channelId: string) {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/channels/${channelId}`, {
        headers: { Authorization: `Bot ${token}` },
        // No cache — we need fresh data for security checks
        cache: "no-store",
    });

    if (!res.ok) {
        if (res.status === 404) return null;
        throw new Error(`Failed to fetch channel: ${res.statusText}`);
    }

    return (await res.json()) as {
        id: string;
        guild_id?: string | null;
        name: string | null;
        type: number;
        /** Salon parent : `parent_id` d'un **fil** (post de forum) = son salon forum. */
        parent_id?: string | null;
        flags?: number;
        application_id?: string | null;
        // #223 — tags de forum (utilisés pour le post DJ / services) : lire via la couche centrale,
        // jamais un fetch `/channels/{id}` en dur dans un module métier.
        available_tags?: { id: string; name: string; moderated?: boolean }[];
    };
}

export type DiscordGuildChannelRaw = {
    id: string;
    name: string | null;
    type: number;
    position: number;
    flags?: number;
    parent_id?: string | null;
    permission_overwrites?: Array<{ id: string; type: number; allow: string; deny: string }>;
};

/**
 * Fetch all channels for a guild (text, voice, categories, etc.)
 */
export async function fetchGuildChannels(guildId: string): Promise<DiscordGuildChannelRaw[]> {
    const cacheKey = `guild_channels:${guildId}`;
    const cached = getCached<DiscordGuildChannelRaw[]>(cacheKey);
    if (cached) return cached;

    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/channels`, {
        headers: { Authorization: `Bot ${token}` },
        cache: "no-store"
    });

    if (!res.ok) throw new Error(`Failed to fetch guild channels: ${res.statusText}`);

    const channels = (await res.json()) as DiscordGuildChannelRaw[];
    // #223 — obfuscation des salons (16/11/2026) : un salon sans VIEW_CHANNEL est soit omis
    // par l'API HTTP, soit renvoyé obfusqué (`name: "___hidden___"` + flag 1<<17). On nullifie
    // le nom pour ne JAMAIS exposer `___hidden___` à l'UI/base, et on le journalise.
    const sanitized = channels.map(ch => ({ ...ch, name: isObfuscatedChannel(ch) ? null : ch.name }));
    if (sanitized.some(ch => ch.name === null)) {
        logger.warn("[Discord] fetchGuildChannels: un ou plusieurs salons obfusqués masqués", { guildId });
    }
    // Sort by position
    const sorted = [...sanitized].sort((a, b) => a.position - b.position);
    setCached(cacheKey, sorted, 60_000); // 1 min cache
    return sorted;
}


/**
 * SECURITY: Validate that a channel belongs to the specified guild
 * Prevents cross-guild message injection attacks
 */
export async function validateChannelBelongsToGuild(channelId: string, guildId: string): Promise<boolean> {
    try {
        const channel = await fetchChannel(channelId);
        if (!channel) {
            logger.warn(`[Discord Security] Channel ${channelId} not found`);
            return false;
        }

        if (channel.guild_id !== guildId) {
            logger.error(`[Discord Security] BLOCKED: Channel ${channelId} belongs to guild ${channel.guild_id}, not ${guildId}`);
            return false;
        }

        return true;
    } catch (error) {
        logger.warn("[Discord Security] Channel validation failed:", error);
        return false;
    }
}

/**
 * Mention de rôle **fail-safe** : renvoie `<@&id>` **uniquement** si le rôle existe
 * réellement dans le serveur du salon cible — sinon `""`.
 *
 * Cause racine du « **@rôle inconnu** » observé dans les alertes God (01/10/2026) :
 * `PlatformConfig.godNotifyRoleId` est une **valeur unique de plateforme**, alors que
 * les bêta et prod sont **deux serveurs Discord distincts** — un ID de rôle valide côté
 * prod est inconnu côté bêta, et Discord affiche « @rôle inconnu » **sans notifier
 * personne** (l'alerte tombe dans le vide). Ici, on vérifie l'appartenance du rôle au
 * serveur du salon : s'il est absent (ou si l'API échoue), on **omet la mention** au
 * lieu d'écrire un ping cassé. Ne jette **jamais**.
 */
export async function buildSafeRoleMention(channelId: string | null | undefined, roleId: string | null | undefined): Promise<string> {
    if (!channelId || !roleId || !/^\d{17,20}$/.test(roleId)) return "";
    try {
        const channel = await fetchChannel(channelId);
        const guildId = channel?.guild_id;
        if (!guildId) return "";
        const roles = await fetchGuildRoles(guildId);
        if (Array.isArray(roles) && roles.some((r) => r.id === roleId)) {
            return `<@&${roleId}>`;
        }
        logger.warn("[Discord] Rôle à pinger absent du serveur du salon — mention omise", { channelId, roleId });
        return "";
    } catch (error) {
        logger.warn("[Discord] Vérification du rôle impossible — mention omise (fail-safe)", { channelId, error: String(error) });
        return "";
    }
}


// =============================================================================
// #223 — ÉCRITURES GÉNÉRIQUES CENTRALISÉES (toutes via discordFetch)
// =============================================================================

/**
 * #223 — POST /channels/{id}/messages générique (écriture brute centralisée).
 * Retourne l'ID du message créé. Fail-closed : non-2xx → throw avec un message SÛR
 * (F-15 : le corps brut de Discord n'est jamais exposé au client).
 */
export async function postChannelMessage(channelId: string, body: Record<string, unknown>): Promise<string | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) throw new Error("Missing DISCORD_BOT_TOKEN");

    const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages`, {
        method: "POST",
        headers: {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });

    if (!res.ok) {
        const errBody = await res.text();

        // F-15: ne PAS exposer le corps brut de Discord au client (fuite de détails internes).
        // Le STATUT et le `code` numérique sont en revanche portés par l'erreur :
        // sans eux, une alerte d'outbox (« Discord a refusé la demande ») était
        // indiagnostiquable (voir src/lib/discord-api-errors.ts).
        let message = "Échec de l'envoi du message Discord";
        let discordCode: number | undefined;
        try {
            const parsed = JSON.parse(errBody);
            if (res.status === 403) message = "Le bot n'a pas accès à ce salon (Permission bloquée)";
            else if (res.status === 404) message = "Salon introuvable (ID incorrect)";
            else if (parsed?.message) message = "Discord a refusé la demande";
            if (typeof parsed?.code === "number") discordCode = parsed.code;
        } catch { /* use default */ }

        throw new DiscordApiError(message, res.status, discordCode);
    }

    const json = (await res.json()) as { id: string };
    return json.id;
}

/**
 * #223 — POST /channels/{id}/threads générique (threads publics / posts Forum).
 * Retourne l'objet thread (contient `id` + `message.id`) ou null en cas d'échec (jamais de throw).
 */
export async function createForumThread(
    channelId: string,
    body: Record<string, unknown>
): Promise<{ id: string; message?: { id?: string } } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/threads`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            await res.text(); // corps jamais journalisé (F-15)
            logger.warn(`[Discord] Forum thread failed: ${res.status}`);
            return null;
        }

        return (await res.json()) as { id: string; message?: { id?: string } };
    } catch (error) {
        logger.warn("[Discord] Error creating forum thread:", error);
        return null;
    }
}

/**
 * Crée un **fil public sur un message** (salon textuel) — endpoint Discord
 * `POST /channels/{channel.id}/messages/{message.id}/threads`.
 * Retourne `{ id }` ou `null` (jamais de throw). IDs validés en snowflakes.
 */
export async function createThreadFromMessage(
    channelId: string,
    messageId: string,
    name: string
): Promise<{ id: string } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;
    if (!/^\d{5,25}$/.test(channelId) || !/^\d{5,25}$/.test(messageId)) return null;
    const cleanName = name.trim().slice(0, 100) || "Sondage de dates";
    try {
        const res = await fetchWithRetry(
            `/api/v10/channels/${channelId}/messages/${messageId}/threads`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bot ${token}`,
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({ name: cleanName, auto_archive_duration: 1440 }),
            }
        );
        if (!res.ok) {
            await res.text();
            logger.warn(`[Discord] Thread from message failed: ${res.status}`);
            return null;
        }
        return (await res.json()) as { id: string };
    } catch (error) {
        logger.warn("[Discord] Error creating thread from message:", error);
        return null;
    }
}

/**
 * PATCH /channels/{id} - **renomme un salon** (jamais d'exception : `false` = à retenter).
 *
 * Utilisé pour aligner le nom d'un salon de ticket sur le pseudo Discord du demandeur.
 * `reason` part dans l'audit Discord (`X-Audit-Log-Reason`, borné et encodé).
 */
export async function renameChannel(channelId: string, name: string, reason?: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    const trimmed = name.trim().slice(0, 100);
    if (!trimmed) return false;

    try {
        const headers: Record<string, string> = {
            Authorization: `Bot ${token}`,
            "Content-Type": "application/json",
        };
        if (reason) headers["X-Audit-Log-Reason"] = encodeURIComponent(reason.slice(0, 512));

        const res = await fetchWithRetry(`/api/v10/channels/${channelId}`, {
            method: "PATCH",
            headers,
            body: JSON.stringify({ name: trimmed }),
        });

        if (!res.ok) {
            await res.text(); // corps jamais journalisé (F-15)
            logger.warn(`[Discord] renameChannel failed: ${res.status}`);
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[Discord] Error renaming channel:", error);
        return false;
    }
}

/**
 * #223 — PATCH /channels/{id}/messages/{mid} générique (mise à jour d'un embed Discord).
 */
export async function patchChannelMessage(
    channelId: string,
    messageId: string,
    body: Record<string, unknown>
): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${messageId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            const errBody = await res.text();
            logger.warn(`[Discord] patchChannelMessage failed: ${res.status}`);
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[Discord] Error patching message:", error);
        return false;
    }
}

/**
 * Variante de `patchChannelMessage` qui distingue un message **introuvable** (404 : supprimé
 * manuellement → on peut reposter) d'un échec **transitoire** (5xx/réseau/403 : on garde le
 * message existant, on marque en échec et on retentera le patch — jamais de doublon).
 */
export type PatchChannelMessageOutcome = { ok: true } | { ok: false; notFound: boolean; status?: number };

export async function patchChannelMessageOutcome(
    channelId: string,
    messageId: string,
    body: Record<string, unknown>,
): Promise<PatchChannelMessageOutcome> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { ok: false, notFound: false };
    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${messageId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });
        if (!res.ok) {
            await res.text();
            logger.warn(`[Discord] patchChannelMessageOutcome failed: ${res.status}`);
            return { ok: false, notFound: res.status === 404, status: res.status };
        }
        return { ok: true };
    } catch (error) {
        logger.warn("[Discord] Error patching message (outcome):", error);
        return { ok: false, notFound: false };
    }
}

/**
 * D20 / S3.13 — met à jour les **tags appliqués** d'un sujet de forum
 * (`PATCH /channels/{threadId}` avec `applied_tags`).
 *
 * Discord remplace **l'intégralité** du tableau : on envoie donc l'ensemble
 * souhaité (famille + statut), pas un delta. Un tableau vide retire tous les
 * tags. Jamais d'exception : `false` = à retenter (le module reste fonctionnel
 * sans tags, §9.4).
 */
export async function updateForumThreadTags(threadId: string, tagIds: string[]): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    const bounded = Array.isArray(tagIds) ? tagIds.slice(0, 5) : [];

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${threadId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ applied_tags: bounded }),
        });

        if (!res.ok) {
            const errBody = await res.text();
            logger.warn(`[Discord] updateForumThreadTags failed ${res.status}`, { body: "masqué (F-15)", length: errBody.length });
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[Discord] Error updating forum thread tags", { error: String(error) });
        return false;
    }
}

/**
 * Renomme un sujet de forum / thread (`PATCH /channels/{threadId}` avec `name`).
 *
 * Différence avec `renameChannelDiscord` : un salon textuel N'ACCEPTE que
 * `[a-z0-9-_]` (d'où la slugification), alors qu'un sujet de forum accepte les
 * emoji et les accents. On envoie donc le nom TEL QUEL, borné à 100 caractères
 * (limite Discord du nom de salon/sujet).
 *
 * Jamais d'exception : `false` = à retenter (le module reste fonctionnel sans).
 */
export async function updateForumThreadName(threadId: string, name: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    const clean = String(name || "").trim().slice(0, 100);
    if (!clean) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${threadId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ name: clean }),
        });

        if (!res.ok) {
            const errBody = await res.text();
            logger.warn(`[Discord] updateForumThreadName failed ${res.status}`, { body: "masqué (F-15)", length: errBody.length });
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[Discord] Error renaming forum thread", { error: String(error) });
        return false;
    }
}

/**
 * Discord embed field
 */
interface EmbedField {
    name: string;
    value: string;
    inline?: boolean;
}

/**
 * Enhanced options for Discord embed messages
 */
interface SendChannelMessageOptions {
    embedTitle?: string;
    embedColor?: number;
    embedFooter?: string;
    /** Surcharge l'icône logo par défaut du footer (ex: vignette du serveur Dofus). URL absolue. */
    embedFooterIconUrl?: string;
    embedUrl?: string;           // Makes the title clickable
    embedThumbnail?: string;     // Small image on the right
    embedImage?: string;         // Large image at bottom
    embedDescription?: string;   // Explicit description (prevents auto-placement logic)
    embedAuthor?: {              // Author section at top
        name: string;
        iconUrl?: string;
    };
    fields?: EmbedField[];       // Structured data fields
    mentionContent?: string;     // Text with @mentions (sent as content, triggers ping)
    components?: any[];          // Discord Components (Buttons, Select Menus)
    suppressEmbeds?: boolean;    // flags: 4 — prevent URL unfurl preview
    /**
     * D20 / S3.13 — tags de **forum** appliqués à la création du sujet (ids de
     * `available_tags`, max 5). Ignoré hors salon forum : Discord refuse des
     * tags sur un message de salon textuel.
     */
    appliedTags?: string[];
    /**
     * Outbox (mode dégrade) : quand l'envoi passe par la file, le worker stocke
     * le VRAI ID du message posté sous cette clé Redis (TTL ci-dessous) au lieu
     * de perdre l'ID (`outbox:<jobId>`). Indispensable au living status :
     * sans ça, chaque tick recrée un message, jamais d'édition.
     */
    storeMessageIdKey?: string;
    storeMessageIdTTL?: number;  // secondes (défaut 30 j)
}

/**
 * Send a rich embed message to a Discord channel via the bot
 */
export async function sendChannelMessage(
    channelId: string,
    content: string,
    options?: SendChannelMessageOptions
): Promise<string | null> {
    const sanitizedContent = sanitizeMentions(content);
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) {
        logger.error("[Discord] Missing DISCORD_BOT_TOKEN");
        return null;
    }

    // 🛑 Disjoncteur (cf. `@/lib/discord-channel-health`) : un salon en pause
    // d'écriture n'est même pas sollicité. On renvoie `null` — et non un ID — pour
    // qu'aucun appelant n'ancre un message inexistant : c'est aussi ce qui empêche
    // le status-ping d'horodater un « envoi » qui n'a pas eu lieu (il réessaiera au
    // tick suivant, gratuitement, jusqu'à la réparation du salon).
    if (await isDiscordChannelBlocked(channelId)) {
        logger.info("[Discord] Salon en pause d'écriture — envoi ignoré", { channelId });
        return null;
    }

    const body: Record<string, unknown> = {};

    // Extract all mentions from BOTH content and mentionContent to force notifications.
    // Dédoublonnage obligatoire : le même mention peut être présent dans les deux textes.
    const fullTextForMentions = `${sanitizedContent || ""} ${options?.mentionContent || ""}`;
    const roleMentions = [...new Set([...fullTextForMentions.matchAll(/<@&(\d+)>/g)].map(m => m[1]))];
    const userMentions = [...new Set([...fullTextForMentions.matchAll(/<@!?(\d+)>/g)].map(m => m[1]))];
    const hasEveryone = /(@everyone|@here)/.test(fullTextForMentions); // This will now only match if in mentionContent

    // Build the allowed_mentions object.
    // Discord rule (HTTP 400 code 50035) : `parse` et une liste explicite du même type
    // (`roles`/`users`) sont mutuellement exclusifs. Dès qu'on a des IDs explicites,
    // on retire les wildcards `roles`/`users` et on ne garde que les listes d'IDs.
    const parseModes: string[] = [];
    if (roleMentions.length === 0 && userMentions.length === 0) {
        parseModes.push("roles", "users");
    }
    if (hasEveryone) parseModes.push("everyone");

    const allowedMentions: Record<string, unknown> = {
        parse: parseModes,
        ...(roleMentions.length > 0 ? { roles: roleMentions } : {}),
        ...(userMentions.length > 0 ? { users: userMentions } : {}),
    };

    // Use embed if title is provided, otherwise plain content
    if (options?.embedTitle) {
        const embed: Record<string, unknown> = {
            title: options.embedTitle,
            color: options.embedColor ?? 0x9333ea, // Purple by default
            timestamp: new Date().toISOString(),
        };

        // Add description: only if no explicit description AND content doesn't contain a ping
        if (options.embedDescription) {
            embed.description = sanitizeMentions(options.embedDescription);
        } else if (sanitizedContent && !hasEveryone && roleMentions.length === 0 && userMentions.length === 0) {
            embed.description = sanitizedContent;
        }

        // Add mention content to trigger pings (must be in body.content)
        // If content has mentions, or mentionContent is provided, it goes to body.content
        if (sanitizedContent && (hasEveryone || roleMentions.length > 0 || userMentions.length > 0)) {
            body.content = sanitizedContent;
        }

        // Clickable title URL
        if (options.embedUrl) {
            embed.url = options.embedUrl;
        }

        // Footer — default universal CTA if none provided
        const appUrl = getAppBaseUrl();
        const displayUrl = appUrl.replace(/^https?:\/\//, "");
        const footerText = options.embedFooter ?? `SigilOS · Pas encore sur le Dashboard ? → ${displayUrl}`;
        embed.footer = { text: footerText, icon_url: options.embedFooterIconUrl ?? `${appUrl}/assets/ui/logo-v2.png` };

        // Author section
        if (options.embedAuthor) {
            embed.author = {
                name: options.embedAuthor.name,
                icon_url: options.embedAuthor.iconUrl,
            };
        }

        // Thumbnail (small image on right)
        if (options.embedThumbnail) {
            embed.thumbnail = { url: options.embedThumbnail };
        }

        // Large image at bottom
        if (options.embedImage) {
            embed.image = { url: options.embedImage };
        }

        // Structured fields
        if (options.fields && options.fields.length > 0) {
            embed.fields = options.fields.map(f => ({
                name: f.name,
                value: f.value,
                inline: f.inline ?? true,
            }));
        }

        body.embeds = [embed];

        // Add mentionContent option if provided (highest priority)
        if (options.mentionContent) {
            body.content = options.mentionContent;
        }

        // Allow mentions to actually ping users/roles
        body.allowed_mentions = allowedMentions;
    } else {
        body.content = sanitizedContent;
        // Allow mentions in plain messages too
        body.allowed_mentions = allowedMentions;
    }

    // Add components (buttons)
    if (options?.components) {
        body.components = options.components;
    }

    // Suppress URL unfurl previews (flags: 4 = SUPPRESS_EMBEDS)
    if (options?.suppressEmbeds && !options?.embedTitle) {
        body.flags = 4;
    }

    // #223 P3.1 — Mode dégradé (outbox BullMQ/Redis) : on dépose l'écriture dans la file
    // (retry persistant 429/5xx par le worker) au lieu d'un HTTP synchrone. L'ID du job
    // est retourné sous forme `outbox:${jobId}` pour indiquer le succès de mise en file.
    // `storeMessageIdKey` : le worker ré-ancre le VRAI ID posté (living status).
    if (isDiscordOutboxEnabled()) {
        try {
            const { enqueueDiscordWrite } = await import("@/server/discord-outbox");
            const jobId = await enqueueDiscordWrite({
                kind: "postMessage",
                channelId,
                body,
                ...(options?.storeMessageIdKey ? { storeMessageIdKey: options.storeMessageIdKey } : {}),
                ...(options?.storeMessageIdTTL ? { storeMessageIdTTL: options.storeMessageIdTTL } : {}),
            });
            return `outbox:${jobId}`;
        } catch (error) {
            // Salon tombé en pause entre la vérification et la mise en file : le job
            // est refusé AVANT la file (aucune alerte, aucun retry) — cf. disjoncteur.
            if (isDiscordChannelBlockedError(error)) {
                logger.warn("[Discord] Salon en pause d'écriture — job refusé avant la file", { channelId });
                return null;
            }
            // File Redis indisponible (connexion fermée au redémarrage) : l'outbox est
            // un mode dégradé, l'écriture Discord reste possible en direct. On ne fait
            // pas échouer la requête (et le status-ping) pour une panne de file.
            if (isRedisUnavailableError(error)) {
                logger.warn("[Discord] Outbox Redis indisponible — repli envoi direct", { channelId });
            } else {
                logger.warn("[Discord] Outbox indisponible — repli envoi direct", { channelId });
            }
        }
    }

    try {
        return await postChannelMessage(channelId, body);
    } catch (error: any) {
        // Refus PERMANENT en HTTP synchrone (mode par défaut en prod, outbox OFF) :
        // on arme le MÊME disjoncteur que l'outbox. Sans ça, la prod continuerait de
        // solliciter un salon mort à chaque tick (403/50001 en boucle de cron).
        if (isPermanentDiscordWriteFailure(error)) {
            void markDiscordChannelBlocked(channelId, {
                status: getDiscordApiStatus(error),
                code: getDiscordApiCode(error),
                source: "sendChannelMessage",
            });
        }
        logDiscordFailure("[Discord] Envoi du message impossible", error, { channelId });
        throw error;
    }
}

/**
 * Send a direct message to a Discord user
 */
export async function sendDirectMessage(
    userId: string,
    content: string,
    options?: SendChannelMessageOptions
): Promise<string | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;

    try {
        // 1. Create DM channel
        const dmRes = await fetchWithRetry(`/api/v10/users/@me/channels`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ recipient_id: userId }),
        });

        if (!dmRes.ok) {
            logger.warn(`[Discord] Failed to create DM channel: ${dmRes.status}`);
            return null;
        }

        const dmChannel = await dmRes.json() as { id: string };

        // 2. Send message to that channel
        return sendChannelMessage(dmChannel.id, content, options);
    } catch (error) {
        logger.warn("[Discord] Error sending DM:", error);
        return null;
    }
}

/**
 * Update an existing Discord message
 */
export async function updateChannelMessage(
    channelId: string,
    messageId: string,
    content: string,
    options?: SendChannelMessageOptions
): Promise<boolean> {
    const sanitizedContent = sanitizeMentions(content);
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    // 🛑 Disjoncteur : salon en pause ⇒ aucun appel HTTP. C'est le chemin MESURÉ du
    // 25/09/2026 (le living status ré-éditait son message dans un salon inaccessible
    // toutes les heures) : sans cette garde, la tentative restait faite pour rien.
    if (await isDiscordChannelBlocked(channelId)) {
        return false;
    }

    const body: Record<string, unknown> = {};

    // Reconstruct body similar to sendChannelMessage...
    // Use embed if title is provided
    if (options?.embedTitle) {
        const embed: Record<string, unknown> = {
            title: options.embedTitle,
            color: options.embedColor ?? 0x9333ea,
            timestamp: new Date().toISOString(),
        };

        const isMention = content.startsWith("@") || content.startsWith("<@");

        if (options.embedDescription) {
            embed.description = sanitizeMentions(options.embedDescription);
        } else if (sanitizedContent && !isMention) {
            embed.description = sanitizedContent;
        }

        if (options.embedUrl) embed.url = options.embedUrl;
        const appUrl = getAppBaseUrl();
        const displayUrl = appUrl.replace(/^https?:\/\//, "");
        const updateFooterText = options.embedFooter ?? `SigilOS · Pas encore sur le Dashboard ? → ${displayUrl}`;
        embed.footer = { text: updateFooterText, icon_url: options.embedFooterIconUrl ?? `${appUrl}/assets/ui/logo-v2.png` };

        if (options.embedAuthor) embed.author = { name: options.embedAuthor.name, icon_url: options.embedAuthor.iconUrl };
        if (options.embedThumbnail) embed.thumbnail = { url: options.embedThumbnail };
        if (options.embedImage) embed.image = { url: options.embedImage };

        if (options.fields && options.fields.length > 0) {
            embed.fields = options.fields.map(f => ({
                name: f.name,
                value: f.value,
                inline: f.inline ?? true,
            }));
        }

        body.embeds = [embed];

        if (content && isMention) body.content = content;
        if (options.mentionContent) body.content = options.mentionContent;
    } else {
        body.content = sanitizedContent;
    }

    if (options?.components) {
        body.components = options.components;
    }

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${messageId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            const errBody = await res.text();
            logger.warn(`[Discord] Update failed: ${res.status}`);

            // Même contrat que `postChannelMessage` : le STATUT et le `code` numérique
            // sont portés par l'erreur (jamais le corps brut — F-15). Sans eux, un refus
            // de PATCH n'était ni classable (« définitif ? ») ni diagnosticable, donc ni
            // les alertes ni le disjoncteur ne pouvaient le traiter.
            let message = "Échec de la mise à jour du message Discord";
            let discordCode: number | undefined;
            try {
                const parsed = JSON.parse(errBody);
                if (res.status === 403) message = "Le bot n'a pas accès à ce salon (Permission bloquée)";
                else if (res.status === 404) message = "Salon ou message introuvable";
                else if (parsed?.message) message = "Discord a refusé la demande";
                if (typeof parsed?.code === "number") discordCode = parsed.code;
            } catch { /* use default */ }

            throw new DiscordApiError(message, res.status, discordCode);
        }

        return true;
    } catch (error: any) {
        // Refus PERMANENT (salon inaccessible) : on arme le disjoncteur pour couper
        // la source du bruit (le cron qui réédite dans un salon mort).
        if (isPermanentDiscordWriteFailure(error)) {
            void markDiscordChannelBlocked(channelId, {
                status: getDiscordApiStatus(error),
                code: getDiscordApiCode(error),
                source: "updateChannelMessage",
            });
        }
        logger.warn("[Discord] Error updating message:", error);
        throw error;
    }
}

/**
 * Edit the original interaction response (follow-up après un ACK deferred `type:6`).
 * Utilisé pour donner un retour visible (succès / erreur) sur les boutons Discord,
 * notamment `ticket:close`. Le message est éphemère (visible uniquement par le cliqueur).
 */
export type InteractionEditPayload =
    | string
    | {
          content?: string;
          embeds?: Record<string, unknown>[];
          components?: Record<string, unknown>[];
          flags?: number;
      };

export async function editInteractionMessage(
    applicationId: string,
    interactionToken: string,
    payload: InteractionEditPayload
): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    // F-16 CodeQL js/request-forgery : validation fail-closed des valeurs AVANT interpolation.
    // Le sanitizer RECONNU par la query est `encodeURIComponent` (UriEncodingSanitizer — escape
    // "/" → "%2F"), appliqué sur chaque segment dans l'URL ci-dessous. Fail-closed si un
    // caractère hors-whitelist est présent.
    const cleanAppId = applicationId.replace(/[^\d]/g, "").slice(0, 21);
    // Les tokens d'interaction dépassent 200 caractères (250-300 en pratique) : la borne
    // à 200 rejetait tout token valide SANS appeler Discord (mesuré le 29/10/2026).
    const cleanToken = interactionToken.replace(/[^A-Za-z0-9._~-]/g, "").slice(0, 1024);

    if (cleanAppId !== applicationId || cleanToken !== interactionToken) {
        logger.warn("[Discord] editInteractionMessage: caractère non autorisé (applicationId/interactionToken)");
        return false;
    }
    if (!/^\d{15,21}$/.test(cleanAppId) || !/^[A-Za-z0-9._~-]{10,1024}$/.test(cleanToken)) {
        logger.warn("[Discord] editInteractionMessage: format invalide (applicationId/interactionToken)");
        return false;
    }

    try {
        const res = await fetchWithRetry(
            `/api/v10/webhooks/${encodeURIComponent(cleanAppId)}/${encodeURIComponent(cleanToken)}/messages/@original`,
            {
                method: "PATCH",
                headers: {
                    Authorization: `Bot ${token}`,
                    "Content-Type": "application/json",
                },
                // ⚠️ Pas de `flags: 64` ici : la réponse différée (type 5) est DÉJÀ éphémère,
                // et Discord refuse qu'une édition re-spécifie le flag EPHEMERAL — le PATCH
                // répond 400 et « SigilOS réfléchit… » restait à l'écran indéfiniment
                // (mesuré le 29/10/2026 sur /valider-recrue). Seul SUPPRESS_EMBEDS (4) est
                // modifiable à l'édition.
                body: JSON.stringify(typeof payload === "string" ? { content: payload } : payload),
            }
        );

        if (!res.ok) {
            const errBody = await res.text();
            logger.warn(`[Discord] editInteractionMessage failed: ${res.status}`);
            return false;
        }
        return true;
    } catch (error) {
        logger.warn("[Discord] Error editing interaction message:", error);
        return false;
    }
}

/**
 * Delete a Discord message (e.g. run embed when run is closed).
 *
 * Robuste aux IDs outbox (`outbox:<jobId>`) : quand `DISCORD_OUTBOX_ENABLED=true`,
 * `sendChannelMessage` renvoie un ID de file et non un snowflake Discord. Si cet ID
 * est passé ici, on résout d'abord le vrai snowflake dans Redis via `messageKey`
 * (la clé `storeMessageIdKey` posée à l'envoi, stockée à côté de l'entrée
 * `reminderMessages`). Sans résolution possible, on ignore (le message n'existe
 * pas encore côté Discord — rien à supprimer).
 */
export async function resolveReminderMessageId(
    messageId: string,
    messageKey?: string | null
): Promise<string | null> {
    const { isDiscordSnowflake, isOutboxMessageId } = await import("@/lib/discord-ids");
    if (isDiscordSnowflake(messageId)) return messageId;
    if (!isOutboxMessageId(messageId)) return null;
    if (!messageKey) return null;
    try {
        const { redis } = await import("@/lib/redis");
        const resolved = await redis.get(messageKey);
        if (isDiscordSnowflake(resolved)) return resolved;
    } catch {
        // Redis indisponible → fail-closed sur la suppression (on réessaiera).
    }
    return null;
}

export async function deleteChannelMessage(channelId: string, messageId: string, messageKey?: string | null): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    const { isDiscordSnowflake, isOutboxMessageId } = await import("@/lib/discord-ids");

    // Si l'ID stocké est un ID de file d'attente outbox, résoudre le vrai
    // snowflake via la clé Redis posée à l'envoi (`storeMessageIdKey`, stockée
    // à côté de l'entrée `reminderMessages`). Sans clé ou sans résolution
    // (worker pas encore passé), on ignore : le message n'existe pas encore
    // côté Discord, il n'y a donc rien à supprimer.
    let effectiveMessageId = messageId;
    if (isOutboxMessageId(messageId)) {
        const resolved = await resolveReminderMessageId(messageId, messageKey);
        if (!resolved) {
            logger.warn("[Discord] deleteChannelMessage : messageId outbox non résolu — suppression ignorée", {
                channelId,
                messageId,
            });
            return false;
        }
        effectiveMessageId = resolved;
    }

    if (!isDiscordSnowflake(effectiveMessageId)) {
        logger.warn("[Discord] deleteChannelMessage : messageId invalide (ni snowflake ni outbox)", {
            channelId,
            messageId,
        });
        return false;
    }

    try {
        // Automatically handle Forum Posts/Threads where channelId === messageId
        if (channelId === effectiveMessageId) {
            return await deleteChannel(channelId);
        }

        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${effectiveMessageId}`, {
            method: "DELETE",
            headers: {
                Authorization: `Bot ${token}`,
            },
        });

        if (res.status === 204 || res.ok) {
            // Si le salon cible était un fil/thread (forum post), supprimer le message ne suffit pas :
            // on supprime également le fil pour ne pas laisser un post forum fantôme.
            try {
                const ch = await fetchChannel(channelId).catch(() => null);
                if (ch && (ch.type === 10 || ch.type === 11 || ch.type === 12)) {
                    await deleteChannel(channelId);
                }
            } catch { /* best effort */ }
            return true;
        }

        // Si la suppression du message échoue (400 Bad Request sur starter message de forum post)
        if (res.status === 400 || res.status === 404) {
            try {
                const ch = await fetchChannel(channelId).catch(() => null);
                if (ch && (ch.type === 10 || ch.type === 11 || ch.type === 12)) {
                    return await deleteChannel(channelId);
                }
            } catch { /* best effort */ }
        }

        return false;
    } catch (error) {
        logger.warn("[Discord] Error deleting message:", error);
        return false;
    }
}

/**
 * Delete a Discord channel or thread
 */
export async function deleteChannel(channelId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}`, {
            method: "DELETE",
            headers: {
                Authorization: `Bot ${token}`,
            },
        });

        // 200 OK or 204 No Content = success
        return res.ok || res.status === 204;
    } catch (error) {
        logger.warn("[Discord] Error deleting channel:", error);
        return false;
    }
}

// =============================================================================
// THREAD MANAGEMENT (for Ticket System)
// =============================================================================

/**
 * Create a private thread in a channel.
 * Type 12 = GUILD_PRIVATE_THREAD
 */
export async function createPrivateThread(
    channelId: string,
    name: string,
    options?: { autoArchiveDuration?: 60 | 1440 | 4320 | 10080 }
): Promise<{ id: string; name: string } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) {
        logger.error("[Discord] Missing DISCORD_BOT_TOKEN");
        return null;
    }

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/threads`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                name: name.substring(0, 100), // Discord thread name limit
                type: 12, // GUILD_PRIVATE_THREAD
                auto_archive_duration: options?.autoArchiveDuration ?? 10080, // 7 days default
            }),
        });

        if (!res.ok) {
            await res.text(); // corps jamais journalisé (F-15)
            logger.warn(`[Discord] Failed to create private thread: ${res.status}`);
            return null;
        }

        return (await res.json()) as { id: string; name: string };
    } catch (error) {
        logger.warn("[Discord] Error creating private thread:", error);
        return null;
    }
}

/**
 * Create a public thread (post) in a Forum channel (type 15)
 */
export async function createForumPost(
    channelId: string,
    name: string,
    content: string,
    options?: SendChannelMessageOptions
): Promise<{ id: string; messageId: string } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;

    // Use common embed building logic but wrapped for Forum creation
    const sanitizedName = name.substring(0, 100);
    const sanitizedContent = sanitizeMentions(content);
    
    const body: Record<string, any> = {
        name: sanitizedName,
        message: {
            content: sanitizedContent
        }
    };

    if (options?.embedTitle) {
        const embed: any = {
            title: options.embedTitle,
            color: options.embedColor ?? 0x9333ea,
            timestamp: new Date().toISOString(),
            footer: options.embedFooterIconUrl
                ? { text: options.embedFooter ?? "SigilOS · sigilos.fr", icon_url: options.embedFooterIconUrl }
                : { text: options.embedFooter ?? "SigilOS · sigilos.fr" }
        };

        if (options.embedDescription) embed.description = sanitizeMentions(options.embedDescription);
        if (options.embedUrl) embed.url = options.embedUrl;
        if (options.embedAuthor) {
            embed.author = { name: options.embedAuthor.name, icon_url: options.embedAuthor.iconUrl };
        }
        if (options.embedThumbnail) embed.thumbnail = { url: options.embedThumbnail };
        if (options.embedImage) embed.image = { url: options.embedImage };
        if (options.fields) embed.fields = options.fields;

        body.message.embeds = [embed];
    }

    // IMPORTANT: For Forum Posts, components (buttons) must go in body.message.components
    // Unlike regular channels where they go in the top-level body.components
    if (options?.components) {
        body.message.components = options.components;
    }

    // D20 / S3.13 — tags du forum (ids **existants**, 5 maximum). Absents ⇒
    // aucun `applied_tags` : le sujet est publié normalement (jamais bloquant).
    if (Array.isArray(options?.appliedTags) && options.appliedTags.length > 0) {
        body.applied_tags = options.appliedTags.slice(0, 5);
    }

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/threads`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(body),
        });

        if (!res.ok) {
            await res.text(); // corps jamais journalisé (F-15)
            logger.warn(`[Discord] Forum creation failed: ${res.status}`);
            return null;
        }

        const data = await res.json();
        return {
            id: data.id, // Thread ID
            messageId: data.message.id // First message ID
        };
    } catch (error) {
        logger.warn("[Discord] Error creating forum post:", error);
        return null;
    }
}

/**
 * Add a user to a thread (makes it visible to them)
 */
export async function addUserToThread(threadId: string, userId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${threadId}/thread-members/${userId}`, {
            method: "PUT",
            headers: { Authorization: `Bot ${token}` },
        });
        return res.ok || res.status === 204;
    } catch (error) {
        logger.warn("[Discord] Error adding user to thread:", error);
        return false;
    }
}

/**
 * Add a role to a member in a guild
 */
export async function addRoleToMember(guildId: string, userId: string, roleId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
            method: "PUT",
            headers: { Authorization: `Bot ${token}` },
        });
        return res.ok || res.status === 204;
    } catch (error) {
        logger.warn("[Discord] Error adding role to member:", error);
        return false;
    }
}

/**
 * Remove a role from a member in a guild
 */
export async function removeRoleFromMember(guildId: string, userId: string, roleId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
            method: "DELETE",
            headers: { Authorization: `Bot ${token}` },
        });
        return res.ok || res.status === 204;
    } catch (error) {
        logger.warn("[Discord] Error removing role from member:", error);
        return false;
    }
}

/**
 * Archive and lock a thread (used when closing a ticket)
 */
export async function archiveThread(threadId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${threadId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ archived: true, locked: true }),
        });
        return res.ok;
    } catch (error) {
        logger.warn("[Discord] Error archiving thread:", error);
        return false;
    }
}

/**
 * Verrouille un fil (les membres ne peuvent plus y répondre) sans l'archiver :
 * utilisé pour les sujets d'annonces du forum Services (« passage seulement »).
 */
export async function lockThread(threadId: string): Promise<boolean> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return false;
    try {
        const res = await fetchWithRetry(`/api/v10/channels/${threadId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ locked: true }),
        });
        return res.ok;
    } catch (error) {
        logger.warn("[Discord] Error locking thread:", error);
        return false;
    }
}

export async function verifyDiscordSignature(
    request: Request,
    body: string
): Promise<boolean> {
    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const publicKey = process.env.DISCORD_APPLICATION_PUBLIC_KEY || process.env.DISCORD_PUBLIC_KEY;

    // Fail-closed : clé publique absente.
    if (!publicKey) {
        logger.error("[Discord] Missing DISCORD_APPLICATION_PUBLIC_KEY");
        return false;
    }

    // #223 P1 — Clé publique Ed25519 : 64 hex = 32 octets obligatoires.
    if (!isValidEd25519PublicKey(publicKey)) {
        logger.error("[Discord] Clé publique Ed25519 invalide (attendu : 64 hex = 32 octets)");
        return false;
    }

    if (!signature || !timestamp) {
        logger.warn("[Discord] Signature verification aborted: missing signature/timestamp headers");
        return false;
    }

    // #223 P1 — Anti-replay : rejeter les timestamps hors de la fenêtre de fraîcheur (±5 min).
    const ts = parseInt(timestamp, 10);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SIGNATURE_TIMESTAMP_SKEW_SECONDS) {
        logger.warn("[Discord] Signature verification failed: timestamp hors fenêtre (anti-replay)");
        return false;
    }

    // Signature Ed25519 : 64 octets = 128 hex.
    if (!/^[0-9a-fA-F]{128}$/.test(signature)) {
        logger.warn("[Discord] Signature verification failed: format signature invalide");
        return false;
    }

    try {
        const hexToUint8Array = (hex: string) => {
            const matches = hex.match(/.{1,2}/g);
            return new Uint8Array(matches ? matches.map(byte => parseInt(byte, 16)) : []);
        };

        const keyData = hexToUint8Array(publicKey);
        const key = await crypto.subtle.importKey(
            "raw",
            keyData,
            { name: "Ed25519" },
            false,
            ["verify"]
        );

        const message = new TextEncoder().encode(timestamp + body);
        const sig = hexToUint8Array(signature);

        return await crypto.subtle.verify("Ed25519", key, sig, message);
    } catch (error) {
        logger.error("Signature verification failed:", { error });
        return false;
    }
}

/**
 * Send a high-priority security alert to the platform's security channel
 */
export async function sendSecurityAlert(data: {
    type: string;
    description: string;
    severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    guildName?: string;
    userName?: string;
    metadata?: Record<string, any>;
}) {
    const channelId = process.env.DISCORD_SECURITY_ALERTS_CHANNEL_ID;
    if (!channelId) return;

    const colors = {
        LOW: 0x3b82f6,      // Blue
        MEDIUM: 0xeab308,   // Yellow
        HIGH: 0xef4444,     // Red
        CRITICAL: 0x7f1d1d  // Dark Red
    };

    const fields = [
        { name: "Type", value: `\`${data.type}\``, inline: true },
        { name: "Sévérité", value: `**${data.severity}**`, inline: true },
    ];

    if (data.guildName) fields.push({ name: "Guilde", value: data.guildName, inline: true });
    if (data.userName) fields.push({ name: "Auteur", value: data.userName, inline: true });

    // Sanitize metadata for fields
    if (data.metadata) {
        Object.entries(data.metadata).slice(0, 5).forEach(([key, value]) => {
            const strValue = typeof value === 'object' ? JSON.stringify(value).substring(0, 100) : String(value);
            fields.push({ name: key, value: `\`${strValue}\``, inline: true });
        });
    }

    return sendChannelMessage(channelId, data.severity === "CRITICAL" ? "@everyone ALERTE SÉCURITÉ" : "", {
        embedTitle: `🛡️ INCIDENT DE SÉCURITÉ - ${data.type}`,
        embedDescription: data.description,
        embedColor: colors[data.severity],
        fields
    });
}

/**
 * Send a welcome embed to a guild with instructions
 */
export async function sendGuildWelcomeEmbed(channelId: string, guildName: string) {
    const baseUrl = getAppBaseUrl();
    
    return sendChannelMessage(channelId, "", {
        embedTitle: `🏰 SigilOS rejoint **${guildName}** !`,
        embedDescription: `Merci d'avoir invité le bot **SigilOS**. Je suis là pour automatiser votre guilde Dofus et booster l'engagement de vos membres.\n\n**Comment commencer ?**`,
        embedColor: 0x5865F2, // Discord Blurple
        fields: [
            {
                name: "1. Accédez au Dashboard",
                value: `Rendez-vous sur [sigilos.fr/dashboard](${baseUrl}/dashboard) pour lier votre compte.`,
                inline: false
            },
            {
                name: "2. Configurez votre Guilde",
                value: "Une fois connecté, cliquez sur votre serveur pour activer les modules (Missions, Songes, Ladder, etc.).",
                inline: false
            },
            {
                name: "3. Créez des Missions",
                value: "Publiez des objectifs hebdomadaires pour permettre à vos membres de gagner de l'XP de guilde et des Guildatons.",
                inline: false
            }
        ],
        embedFooter: "SigilOS · L'outil ultime pour guilde Dofus",
        embedThumbnail: `${baseUrl}/assets/ui/logo-v2.png`,
        components: [
            {
                type: 1, // Action Row
                components: [
                    {
                        type: 2, // Button
                        style: 5, // URL
                        label: "Ouvrir le Dashboard",
                        url: `${baseUrl}/dashboard`
                    },
                    {
                        type: 2, // Button
                        style: 5,
                        label: "Documentation",
                        url: `${baseUrl}/docs`
                    }
                ]
            }
        ]
    });
}

/**
 * Send a raw Discord embed object to a channel
 */
export async function sendDiscordRawEmbed(
    guildId: string,
    channelId: string,
    content: string,
    embed: any
): Promise<string | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;

    const roleMentions = [...content.matchAll(/<@&(\d+)>/g)].map(m => m[1]);
    const userMentions = [...content.matchAll(/<@!?(\d+)>/g)].map(m => m[1]);

    const body = {
        content: sanitizeMentions(content),
        embeds: [embed],
        allowed_mentions: {
            parse: ["everyone"],
            roles: roleMentions,
            users: userMentions
        }
    };

    // #223 P3.1 — Mode dégradé (outbox) : même file que sendChannelMessage (kind: postMessage).
    if (isDiscordOutboxEnabled()) {
        const { enqueueDiscordWrite } = await import("@/server/discord-outbox");
        try {
            const jobId = await enqueueDiscordWrite({ kind: "postMessage", channelId, body });
            return `outbox:${jobId}`;
        } catch (error) {
            if (isDiscordChannelBlockedError(error)) {
                logger.warn("[Discord] Salon en pause d'écriture — embed brut non mis en file", { channelId });
                return null;
            }
            throw error;
        }
    }

    try {
        return await postChannelMessage(channelId, body);
    } catch (error) {
        logger.warn("[Discord] Error sending raw embed:", error);
        return null;
    }
}

/**
 * Envoie un message Discord brut (embed + composants éventuels) sans jamais lever —
 * utilisé pour les notifications best-effort (ex. invitation de lobby Skull King).
 * Fail-open : token absent, salon invalide, outbox en échec ou API Discord en erreur
 * renvoient `null` (jamais de throw, jamais de token/PII dans les logs).
 */
export async function sendDiscordRawMessage(
    channelId: string,
    body: Record<string, unknown>
): Promise<string | null> {
    if (!/^\d{17,20}$/.test(channelId)) return null;
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;

    if (isDiscordOutboxEnabled()) {
        try {
            const { enqueueDiscordWrite } = await import("@/server/discord-outbox");
            const jobId = await enqueueDiscordWrite({ kind: "postMessage", channelId, body });
            return `outbox:${jobId}`;
        } catch (error) {
            logger.warn("[Discord] Message brut non mis en file (outbox)", {
                blocked: isDiscordChannelBlockedError(error),
                status: getDiscordApiStatus(error),
            });
            return null;
        }
    }

    try {
        return await postChannelMessage(channelId, body);
    } catch (error) {
        logger.warn("[Discord] Envoi du message brut impossible", {
            status: getDiscordApiStatus(error),
        });
        return null;
    }
}

/**
 * Add a Discord role to a guild member
 */
export async function addGuildMemberRole(
    guildId: string,
    userId: string,
    roleId: string,
    reason?: string
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        const headers: Record<string, string> = {
            Authorization: `Bot ${token}`,
            "User-Agent": DISCORD_USER_AGENT,
        };
        if (reason) {
            headers["X-Audit-Log-Reason"] = encodeURIComponent(reason);
        }

        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
            method: "PUT",
            headers,
        });

        if (res.status === 204) {
            invalidateDiscordCache(`member:${guildId}:${userId}`);
            return { success: true };
        }

        if (res.status === 403) {
            return { success: false, error: "Permissions insuffisantes (le rôle du bot doit être supérieur au rôle à attribuer)" };
        }
        if (res.status === 404) {
            return { success: false, error: "Membre ou rôle introuvable sur Discord" };
        }

        const errorData = await res.json().catch(() => ({}));
        return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
    } catch (error: any) {
        logDiscordFailure(`[Discord] Error adding role ${roleId} to user ${userId}`, error);
        return { success: false, error: error?.message || "Erreur réseau Discord" };
    }
}

/**
 * Remove a Discord role from a guild member
 */
export async function removeGuildMemberRole(
    guildId: string,
    userId: string,
    roleId: string,
    reason?: string
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        const headers: Record<string, string> = {
            Authorization: `Bot ${token}`,
            "User-Agent": DISCORD_USER_AGENT,
        };
        if (reason) {
            headers["X-Audit-Log-Reason"] = encodeURIComponent(reason);
        }

        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/members/${userId}/roles/${roleId}`, {
            method: "DELETE",
            headers,
        });

        if (res.status === 204) {
            invalidateDiscordCache(`member:${guildId}:${userId}`);
            return { success: true };
        }

        if (res.status === 403) {
            return { success: false, error: "Permissions insuffisantes (le rôle du bot doit être supérieur au rôle à retirer)" };
        }

        const errorData = await res.json().catch(() => ({}));
        return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
    } catch (error: any) {
        logDiscordFailure(`[Discord] Error removing role ${roleId} from user ${userId}`, error);
        return { success: false, error: error?.message || "Erreur réseau Discord" };
    }
}

/**
 * Fetch current bot user (@me)
 */
export async function fetchCurrentBotUser(): Promise<{ id: string; username: string } | null> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return null;
    const cacheKey = "bot:current_user";
    const cached = getCached<{ id: string; username: string }>(cacheKey);
    if (cached) return cached;

    try {
        const res = await fetchWithRetry("/api/v10/users/@me", {
            headers: { Authorization: `Bot ${token}` }
        });
        if (!res.ok) return null;
        const data = await res.json();
        setCached(cacheKey, { id: data.id, username: data.username }, 3600 * 1000);
        return { id: data.id, username: data.username };
    } catch {
        return null;
    }
}

/**
 * Check if the bot can manage a specific role (hierarchy check)
 */
export async function verifyBotRoleHierarchy(
    guildId: string,
    targetRoleId: string
): Promise<{ canManage: boolean; reason?: string; botHighestPosition?: number; targetRolePosition?: number }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { canManage: false, reason: "Bot token non configuré" };

    try {
        const roles = await fetchGuildRoles(guildId, { excludeManaged: false });
        const targetRole = roles.find(r => r.id === targetRoleId);
        if (!targetRole) {
            return { canManage: false, reason: "Rôle cible introuvable" };
        }

        // Get bot application id / current bot user
        const botUser = await fetchCurrentBotUser();
        if (!botUser) return { canManage: false, reason: "Impossible de déterminer l'identité du bot" };

        const botMember = await fetchGuildMember(guildId, botUser.id);
        if (!botMember) return { canManage: false, reason: "Le bot n'est pas présent dans ce serveur" };

        const botRoles = roles.filter(r => botMember.roles.includes(r.id));
        const botHighestPosition = botRoles.reduce((max, r) => Math.max(max, r.position || 0), 0);
        const targetRolePosition = targetRole.position || 0;

        if (botHighestPosition <= targetRolePosition) {
            return {
                canManage: false,
                botHighestPosition,
                targetRolePosition,
                reason: `Le rôle du bot (position ${botHighestPosition}) est inférieur ou égal au rôle ${targetRole.name} (position ${targetRolePosition}). Placez le rôle du bot plus haut dans les paramètres Discord du serveur.`
            };
        }

        return {
            canManage: true,
            botHighestPosition,
            targetRolePosition
        };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error in verifyBotRoleHierarchy", error);
        return { canManage: false, reason: error?.message || "Erreur vérification hiérarchie" };
    }
}

/**
 * Send or update a Reaction Role message with full components
 */
export async function deployReactionRoleMessage(
    guildId: string,
    channelId: string,
    payload: {
        messageId?: string | null;
        content?: string;
        embed: any;
        components: any[];
    }
): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    const body = {
        content: payload.content ? sanitizeMentions(payload.content) : undefined,
        embeds: payload.embed ? [payload.embed] : [],
        components: payload.components || [],
    };

    try {
        if (payload.messageId) {
            // Edit existing message
            const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${payload.messageId}`, {
                method: "PATCH",
                headers: {
                    Authorization: `Bot ${token}`,
                    "Content-Type": "application/json",
                    "User-Agent": DISCORD_USER_AGENT,
                },
                body: JSON.stringify(body),
            });

            if (res.ok) {
                const data = await res.json();
                return { success: true, messageId: data.id };
            }
            // If message was deleted (404), create a new one below
            if (res.status !== 404) {
                const errorData = await res.json().catch(() => ({}));
                return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
            }
        }

        // Create new message
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify(body),
        });

        if (res.ok) {
            const data = await res.json();
            return { success: true, messageId: data.id };
        }

        const errorData = await res.json().catch(() => ({}));
        return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error deploying reaction role message", error);
        return { success: false, error: error?.message || "Erreur déploiement Discord" };
    }
}

// =============================================================================
// TICKET BOT DISCORD HELPERS
// =============================================================================

/**
 * Deploy or update a Ticket Panel message on Discord
 */
export async function deployTicketPanelMessage(
    guildId: string,
    channelId: string,
    payload: {
        messageId?: string | null;
        embed: any;
        components: any[];
    }
): Promise<{ success: boolean; messageId?: string; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    const body = {
        embeds: payload.embed ? [payload.embed] : [],
        components: payload.components || [],
    };

    try {
        if (payload.messageId) {
            // Edit existing panel message
            const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages/${payload.messageId}`, {
                method: "PATCH",
                headers: {
                    Authorization: `Bot ${token}`,
                    "Content-Type": "application/json",
                    "User-Agent": DISCORD_USER_AGENT,
                },
                body: JSON.stringify(body),
            });

            if (res.ok) {
                const data = await res.json();
                return { success: true, messageId: data.id };
            }
            if (res.status !== 404) {
                const errorData = await res.json().catch(() => ({}));
                return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
            }
        }

        // Post new panel message
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify(body),
        });

        if (res.ok) {
            const data = await res.json();
            return { success: true, messageId: data.id };
        }

        const errorData = await res.json().catch(() => ({}));
        return { success: false, error: errorData?.message || `Erreur Discord ${res.status}` };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error deploying ticket panel message", error);
        return { success: false, error: error?.message || "Erreur déploiement Discord" };
    }
}

/**
 * 🎫 Réordonne des salons dans leur catégorie (PATCH batch officiel Discord).
 * Un seul appel pour toute la guilde ; vérifie `res.ok` (l'ancien PATCH inline de
 * création ne le faisait pas et un refus passait inaperçu).
 */
export async function setGuildChannelPositions(
    guildId: string,
    positions: Array<{ id: string; position: number }>
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };
    if (positions.length === 0) return { success: true };

    try {
        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/channels`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify(
                positions.map((entry) => ({
                    id: entry.id,
                    position: Math.max(0, Math.round(entry.position)),
                }))
            ),
        });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            return {
                success: false,
                error: data?.message || `Erreur réordonnancement Discord (${res.status})`,
            };
        }
        return { success: true };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error reordering channels", error);
        return { success: false, error: error?.message || "Erreur réordonnancement salons" };
    }
}

/**
 * Create a private text channel for a ticket with locked permissions
 */
export async function createTicketChannelDiscord(
    guildId: string,
    channelName: string,
    options: {
        parentId?: string | null;
        creatorDiscordId: string;
        staffRoleIds: string[];
        topic?: string;
        /**
         * Overwrites calculés par `buildTicketOverwrites` (matrice du dashboard).
         * Absent = repli historique (équipe + demandeur, tout le monde refusé).
         */
        overwrites?: Array<{ id: string; type: 0 | 1; allow: string; deny: string }>;
        /** Position du salon dans sa catégorie ("TOP" = tout en haut, "BOTTOM" = fin de catégorie). */
        positionInCategory?: "TOP" | "BOTTOM";
    }
): Promise<{ success: boolean; channelId?: string; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        let permissionOverwrites: any[];
        if (options.overwrites && options.overwrites.length > 0) {
            permissionOverwrites = options.overwrites;
        } else {
            // VIEW_CHANNEL: 1024 (0x400), SEND_MESSAGES: 2048 (0x800), READ_MESSAGE_HISTORY: 65536 (0x10000), ATTACH_FILES: 32768 (0x8000), EMBED_LINKS: 16384 (0x4000)
            const allowBitmask = String(1024 | 2048 | 65536 | 32768 | 16384);
            const denyBitmask = String(1024); // Deny VIEW_CHANNEL for @everyone

            permissionOverwrites = [
                // Deny everyone
                {
                    id: guildId, // @everyone role ID is guild ID
                    type: 0, // role
                    allow: "0",
                    deny: denyBitmask,
                },
                // Allow ticket creator
                {
                    id: options.creatorDiscordId,
                    type: 1, // member
                    allow: allowBitmask,
                    deny: "0",
                },
            ];

            // Allow staff roles
            for (const roleId of options.staffRoleIds) {
                if (roleId) {
                    permissionOverwrites.push({
                        id: roleId,
                        type: 0, // role
                        allow: allowBitmask,
                        deny: "0",
                    });
                }
            }
        }

        const body: Record<string, any> = {
            // Le nom est déjà formaté/assaini par `formatTicketChannelName` (qui peut
            // conserver un préfixe emoji) : ne pas re-slugifier ici, seulement borner.
            name: String(channelName || "ticket").trim().slice(0, 100),
            type: 0, // GUILD_TEXT
            permission_overwrites: permissionOverwrites,
            topic: options.topic ? options.topic.slice(0, 1024) : undefined,
        };

        if (options.parentId) {
            body.parent_id = options.parentId;
        }

        if (options.positionInCategory === "TOP") {
            body.position = 0;
        }

        const res = await fetchWithRetry(`/api/v10/guilds/${guildId}/channels`, {
            method: "POST",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify(body),
        });

        if (res.ok) {
            const data = await res.json();
            // Si position "TOP", réindexe explicitement pour garantir le placement au sommet de la catégorie
            if (options.positionInCategory === "TOP" && options.parentId) {
                await fetchWithRetry(`/api/v10/guilds/${guildId}/channels`, {
                    method: "PATCH",
                    headers: {
                        Authorization: `Bot ${token}`,
                        "Content-Type": "application/json",
                        "User-Agent": DISCORD_USER_AGENT,
                    },
                    body: JSON.stringify([{ id: data.id, position: 0 }]),
                }).catch((err) => {
                    logger.warn("[Discord] Impossible de réindexer le salon au sommet de la catégorie", { err });
                });
            }
            return { success: true, channelId: data.id };
        }

        const errorData = await res.json().catch(() => ({}));
        return { success: false, error: errorData?.message || `Erreur création salon Discord (${res.status})` };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error creating ticket channel", error);
        return { success: false, error: error?.message || "Erreur création salon" };
    }
}

/**
 * Bascule Ouvert/Fermé des overwrites d'un salon de ticket (matrice du dashboard).
 * Appliqué à la clôture (état `closed`) et à la réouverture (état `open`).
 * Échec observé par l'appelant (jamais silencieux).
 */
export async function applyTicketChannelOverwrites(
    channelId: string,
    overwrites: Array<{ id: string; type: 0 | 1; allow: string; deny: string }>
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        for (const overwrite of overwrites) {
            const res = await fetchWithRetry(
                `/api/v10/channels/${channelId}/permissions/${overwrite.id}`,
                {
                    method: "PUT",
                    headers: {
                        Authorization: `Bot ${token}`,
                        "Content-Type": "application/json",
                        "User-Agent": DISCORD_USER_AGENT,
                    },
                    body: JSON.stringify({
                        type: overwrite.type,
                        allow: overwrite.allow,
                        deny: overwrite.deny,
                    }),
                }
            );
            if (!res.ok) {
                const errorData = await res.json().catch(() => ({}));
                return {
                    success: false,
                    error: errorData?.message || `Discord a refusé les permissions (${res.status})`,
                };
            }
        }
        return { success: true };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error applying ticket overwrites", error);
        return { success: false, error: error?.message || "Erreur permissions salon" };
    }
}

/**
 * Add or remove member permission on a ticket channel
 */
export async function setMemberChannelPermissionDiscord(
    channelId: string,
    memberId: string,
    allow: boolean
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        if (!allow) {
            // Delete overwrite
            const res = await fetchWithRetry(`/api/v10/channels/${channelId}/permissions/${memberId}`, {
                method: "DELETE",
                headers: {
                    Authorization: `Bot ${token}`,
                    "User-Agent": DISCORD_USER_AGENT,
                },
            });
            return { success: res.ok };
        }

        const allowBitmask = String(1024 | 2048 | 65536 | 32768 | 16384);
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/permissions/${memberId}`, {
            method: "PUT",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify({
                type: 1, // member
                allow: allowBitmask,
                deny: "0",
            }),
        });

        return { success: res.ok };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error setting member channel permission", error);
        return { success: false, error: error?.message || "Erreur mise à jour permissions" };
    }
}

/**
 * Rename a Discord channel or thread
 */
export async function renameChannelDiscord(
    channelId: string,
    name: string
): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}`, {
            method: "PATCH",
            headers: {
                Authorization: `Bot ${token}`,
                "Content-Type": "application/json",
                "User-Agent": DISCORD_USER_AGENT,
            },
            body: JSON.stringify({
                name: name.toLowerCase().replace(/[^a-z0-9-_]/g, "-").slice(0, 100),
            }),
        });

        return { success: res.ok };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error renaming channel", error);
        return { success: false, error: error?.message || "Erreur renommage" };
    }
}

/**
 * Delete a Discord channel or thread
 */
export async function deleteChannelDiscord(channelId: string): Promise<{ success: boolean; error?: string }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { success: false, error: "Bot token manquant" };

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}`, {
            method: "DELETE",
            headers: {
                Authorization: `Bot ${token}`,
                "User-Agent": DISCORD_USER_AGENT,
            },
        });

        return { success: res.ok };
    } catch (error: any) {
        logDiscordFailure("[Discord] Error deleting channel", error);
        return { success: false, error: error?.message || "Erreur suppression salon" };
    }
}

/**
 * Fetch **toutes** les pages de messages d'un salon (pagination par `before`).
 *
 * Pourquoi cette fonction existe (audit du 24/09/2026) : `fetchChannelMessagesDiscord`
 * borne à 100 messages (`Math.min(limit, 100)`) et l'ancien code de clôture appelait
 * `fetchChannelMessagesDiscord(channelId, 100)` en annonçant une archive « complète » —
 * toute conversation de plus de 100 messages était donc silencieusement tronquée.
 *
 * Contrat :
 *   · pagination jusqu'à épuisement **ou** jusqu'à `maxMessages` (plafond dur) ;
 *   · l'ordre chronologique est rétabli (l'API rend du plus récent au plus ancien) ;
 *   · `Complete` = `false` dès qu'une page n'est pas rendue en entier, sans lever
 *     d'exception : l'appelant décide de l'honnêteté du message affiché ;
 *   · une page en échec **arrête** la pagination (jamais de boucle infinie).
 */
export async function fetchChannelMessagesPagedDiscord(
    channelId: string,
    maxMessages: number = 5000
): Promise<{ messages: any[]; complete: boolean }> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return { messages: [], complete: false };

    const pageSize = 100;
    const collected: any[] = [];
    let before: string | undefined;
    let complete = true;

    try {
        for (;;) {
            const remaining = maxMessages - collected.length;
            if (remaining <= 0) {
                complete = false;
                break;
            }

            const limit = Math.min(pageSize, remaining);
            const query = `limit=${limit}${before ? `&before=${before}` : ""}`;
            const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages?${query}`, {
                headers: {
                    Authorization: `Bot ${token}`,
                    "User-Agent": DISCORD_USER_AGENT,
                },
            });

            if (!res.ok) {
                // Page en échec : on s'arrête avec ce qu'on a, en le disant.
                complete = false;
                break;
            }

            const page = await res.json();
            if (!Array.isArray(page) || page.length === 0) break;

            collected.push(...page);
            if (page.length < limit) break;

            before = page[page.length - 1]?.id;
            if (!before) {
                complete = false;
                break;
            }
        }
    } catch (error: any) {
        logDiscordFailure("[Discord] Error paging channel messages", error);
        complete = false;
    }

    // L'API rend du plus récent au plus ancien : on remet dans l'ordre de lecture.
    return { messages: collected.reverse(), complete };
}

/**
 * Fetch **une page** de messages (bornée à 100 par l'API Discord).
 * ⚠️ Pour une archive, utiliser `fetchChannelMessagesPagedDiscord` : cette fonction
 * seule tronque silencieusement une conversation longue.
 */
export async function fetchChannelMessagesDiscord(
    channelId: string,
    limit: number = 100
): Promise<any[]> {
    const token = process.env.DISCORD_BOT_TOKEN;
    if (!token) return [];

    try {
        const res = await fetchWithRetry(`/api/v10/channels/${channelId}/messages?limit=${Math.min(limit, 100)}`, {
            headers: {
                Authorization: `Bot ${token}`,
                "User-Agent": DISCORD_USER_AGENT,
            },
        });

        if (res.ok) {
            const data = await res.json();
            return Array.isArray(data) ? data.reverse() : [];
        }
        return [];
    } catch (error: any) {
        logDiscordFailure("[Discord] Error fetching channel messages", error);
        return [];
    }
}

// =============================================================================
// VOICE STATE HELPER
// Lit les membres actuellement en vocal sur un serveur Discord (API v10).
// Utilisé par les rappels manuels pour filtrer ceux déjà connectés.
// =============================================================================

/**
 * Lit l'état vocal d'un serveur Discord : map userId → channelId.
 *
 * Implémentation : endpoint `GET /guilds/:id/voice-states` (v10, paginé 100/page).
 * Fail-open : en cas d'erreur, map vide (le rappel pinge tout le monde).
 * Cache in-memory : 20 secondes.
 */
export async function getGuildVoiceStates(discordGuildId: string): Promise<Map<string, string>> {
    const token = process.env.DISCORD_BOT_TOKEN;
    const empty = new Map<string, string>();
    if (!token || !discordGuildId) return empty;

    const { isDiscordSnowflake } = await import("@/lib/discord-ids");
    if (!isDiscordSnowflake(discordGuildId)) return empty;

    const cacheKey = `voice-states:${discordGuildId}`;
    const cached = getCached<Map<string, string>>(cacheKey);
    if (cached) return cached;

    const states = new Map<string, string>();

    try {
        let after: string | undefined;
        for (let page = 0; page < 20; page++) {
            const qs = after ? `?limit=100&after=${after}` : "?limit=100";
            const res = await fetchWithRetry(`/api/v10/guilds/${discordGuildId}/voice-states${qs}`, {
                headers: {
                    Authorization: `Bot ${token}`,
                    "User-Agent": DISCORD_USER_AGENT,
                },
                cache: "no-store",
            });

            if (!res.ok) {
                if (res.status !== 403) {
                    logger.warn(`[Discord] getGuildVoiceStates: HTTP ${res.status} sur ${discordGuildId}`);
                }
                break;
            }

            const rows: { user_id?: string; channel_id?: string | null }[] = await res.json();
            if (!Array.isArray(rows) || rows.length === 0) break;

            for (const row of rows) {
                if (row.user_id && row.channel_id) states.set(row.user_id, row.channel_id);
            }

            if (rows.length < 100) break;
            after = rows[rows.length - 1].user_id;
        }
    } catch (err) {
        logger.warn("[Discord] getGuildVoiceStates: erreur réseau (fail-open)", { error: String(err) });
    }

    setCached(cacheKey, states, 20 * 1000);
    return states;
}

/**
 * Retourne l'ensemble des Discord snowflakes (user_id) actuellement connectés
 * dans un salon vocal quelconque du serveur Discord `discordGuildId`.
 *
 * Fine couche sur `getGuildVoiceStates` (même endpoint, même cache 20 s).
 * Fail-open : Set vide si erreur → le rappel pinge tout le monde.
 */
export async function getGuildVoiceMemberIds(discordGuildId: string): Promise<Set<string>> {
    const states = await getGuildVoiceStates(discordGuildId);
    return new Set(states.keys());
}
