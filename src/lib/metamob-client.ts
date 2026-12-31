// =============================================================================
// METAMOB API CLIENT V2 - SigilOS Unified Module
// =============================================================================
// Migration from api.metamob.fr to www.metamob.fr/api/v1
// Auth: Bearer token instead of HTTP-X-APIKEY
// New features: Native matching, zones, quest templates, Kralamoure events

import { z } from "zod";
import { redis } from "./redis";
import { CircuitBreaker } from "./circuit-breaker";
import { logger } from "./logger";
import { isSafeMetamobQuestSlug } from "./outbound-url-guards";

// -----------------------------------------------------------------------------
// CONFIGURATION
// -----------------------------------------------------------------------------

const METAMOB_API_BASE = "https://www.metamob.fr/api";
const CACHE_TTL = 86400; // 24 hours fallback cache

// I-15: disjoncteur dédié à l'API Metamob (incrément sur échec, reset sur succès,
// états closed/open/half-open). Instance partagée sur tout le process.
const metamobBreaker = new CircuitBreaker({
    name: "metamob",
    failureThreshold: 5,
    recoveryTimeoutMs: 30_000,
});

// -----------------------------------------------------------------------------
// ZOD SCHEMAS - API V2 Response Formats
// -----------------------------------------------------------------------------

const LocalizedNameSchema = z.object({
    fr: z.string(),
    en: z.string(),
    es: z.string(),
});

const PaginationSchema = z.object({
    total: z.number(),
    limit: z.number(),
    offset: z.number(),
});

const GameVersionSchema = z.object({
    id: z.number(),
    name: z.string(),
});

const ServerSchema = z.object({
    id: z.number(),
    name: z.string(),
    community: z.string(),
    game_version: GameVersionSchema,
});

const AvatarSchema = z.object({
    id: z.number(),
    official_id: z.number().nullable().optional(),
    name: LocalizedNameSchema,
    image: z.string(),
});

const MonsterTypeSchema = z.object({
    id: z.number(),
    name: LocalizedNameSchema,
});

const MonsterSchema = z.object({
    id: z.number(),
    official_id: z.number().nullable().optional(),
    name: LocalizedNameSchema,
    image: z.string(),
    level_min: z.number(),
    level_max: z.number(),
    type: MonsterTypeSchema,
    reference: z.object({
        id: z.number(),
        name: LocalizedNameSchema,
    }).optional(),
    zones: z.array(z.object({
        id: z.number(),
        name: LocalizedNameSchema,
        subzones: z.array(z.object({
            id: z.number(),
            name: LocalizedNameSchema,
        })),
    })).optional(),
});

const QuestMonsterSchema = z.object({
    id: z.coerce.number(),
    official_id: z.coerce.number().nullable().optional(),
    monster_id: z.coerce.number().optional(),
    name: LocalizedNameSchema,
    image: z.string().optional().nullable(),
    level_min: z.coerce.number().optional().nullable(),
    level_max: z.coerce.number().optional().nullable(),
    type: MonsterTypeSchema.optional().nullable(),
    step: z.coerce.number().optional().nullable(),
    owned: z.coerce.number().optional().nullable(),
    amount: z.coerce.number().optional().nullable(),
    quantity: z.coerce.number().optional().nullable(),
    quantite: z.coerce.number().optional().nullable(),
    status: z.coerce.number().optional().nullable(),
    want: z.coerce.number().optional().nullable(),
    offer: z.coerce.number().optional().nullable(),
    reference: z.object({
        id: z.number(),
        name: LocalizedNameSchema,
    }).optional(),
    monster: z.object({
        id: z.coerce.number(),
        owned: z.coerce.number().optional().nullable(),
        quantity: z.coerce.number().optional().nullable(),
        quantite: z.coerce.number().optional().nullable(),
        amount: z.coerce.number().optional().nullable(),
    }).optional(),
    // Zone data — present on quest template monsters, stripped without this field
    zones: z.array(z.object({
        id: z.number(),
        name: LocalizedNameSchema,
        subzones: z.array(z.object({
            id: z.number(),
            name: LocalizedNameSchema,
        })).optional(),
    })).optional(),
});

const QuestTemplateSchema = z.object({
    id: z.number(),
    monster_count: z.number().optional(),
    step_count: z.number().optional(),
    game_version: GameVersionSchema.optional(),
    /**
     * Type de quête (`ocre`, `eternelle-moisson`…). La doc API du 11/11/2026 le renvoie
     * dans le template : c'est l'identifiant le plus fiable de la quête d'échange.
     */
    quest_type: z
        .object({
            id: z.number(),
            slug: z.string(),
            name: LocalizedNameSchema,
        })
        .optional(),
});

const UserQuestSchema = z.object({
    slug: z.string(),
    character_name: z.string(),
    current_step: z.number(),
    parallel_quests: z.number(),
    wanted_count: z.number().optional(),
    offered_count: z.number().optional(),
    /** « Afficher sur mon profil public » — `false` = quête masquée aux autres joueurs. */
    show_trades: z.boolean().optional(),
    server: ServerSchema,
    quest_template: QuestTemplateSchema,
});

const QuestTemplateDetailsSchema = QuestTemplateSchema.extend({
    monsters: z.array(QuestMonsterSchema),
    pagination: PaginationSchema,
});

const UserProfileSchema = z.object({
    username: z.string(),
    bio: z.string().nullable().optional(),
    avatar: AvatarSchema.nullable().optional(),
    created_at: z.string().optional(),
    last_active: z.string().optional(),
    quests: z.array(UserQuestSchema).optional(),
});

const QuestDetailsSchema = z.object({
    slug: z.string(),
    character_name: z.string(),
    current_step: z.number(),
    parallel_quests: z.number(),
    server: ServerSchema,
    quest_template: QuestTemplateSchema,
    monsters: z.array(QuestMonsterSchema),
    pagination: PaginationSchema,
    // Expert Settings
    trade_mode: z.number().optional(),
    trade_offer_threshold: z.number().nullable().optional(),
    trade_want_threshold: z.number().nullable().optional(),
    show_trades: z.boolean().optional(),
});

const MatchMonsterSchema = z.object({
    id: z.number(),
    official_id: z.number().nullable().optional(),
    name: LocalizedNameSchema,
    available: z.number(),
    needed: z.number(),
    covers_need: z.boolean(),
});

const MatchPartnerSchema = z.object({
    user: z.object({
        username: z.string(),
        avatar: AvatarSchema.nullable().optional(),
        last_active: z.string().optional(),
    }),
    quest: z.object({
        slug: z.string(),
        character_name: z.string(),
        parallel_quests: z.number(),
    }),
    matches: z.object({
        they_have_you_want: z.array(MatchMonsterSchema),
        you_have_they_want: z.array(MatchMonsterSchema),
    }),
    match_score: z.number(),
});

const ZoneSchema = z.object({
    id: z.number(),
    name: LocalizedNameSchema,
    subzones: z.array(z.object({
        id: z.number(),
        name: LocalizedNameSchema,
        monsters: z.array(z.any()).optional(),
    })).optional(),
});

// GET /v1/me — compte propriétaire de la clé (privé, jamais de cache partagé)
const MeSchema = z.object({
    username: z.string(),
    bio: z.string().nullable().optional(),
    avatar: AvatarSchema.nullable().optional(),
    last_active: z.string().optional(),
    features: z
        .object({
            messages_send: z.boolean().optional(),
            trade_proposals_create: z.boolean().optional(),
        })
        .optional(),
});

// GET /v1/conversations — un fil par interlocuteur (pseudo nullable : compte supprimé)
const ConversationSchema = z.object({
    username: z.string().nullable(),
    message_count: z.number(),
    last_message_at: z.string(),
});

// Items de GET /v1/conversations/{username} : messages + proposals fusionnés.
// Pagination par curseur (before_id / next_before_id), PAS limit/offset.
const ConversationMessageSchema = z.object({
    kind: z.literal("message"),
    id: z.number(),
    content: z.string(),
    sender: z.string().nullable(),
    created_at: z.string(),
    read_at: z.string().nullable().optional(),
    is_priority: z.boolean().optional(),
});

const TradeProposalQuestRefSchema = z.object({
    slug: z.string(),
    character_name: z.string().nullable().optional(),
});
const TradeProposalSchema = z.object({
    kind: z.literal("proposal"),
    id: z.number(),
    sender: z.string().nullable(),
    recipient: z.string().nullable(),
    status: z.enum(["pending", "half_applied", "completed", "cancelled"]),
    /** Champs dépréciés (conservés le temps de la transition officielle). */
    server_id: z.number().nullable().optional(),
    quest_type: z.object({ id: z.number(), slug: z.string() }).nullable().optional(),
    /** Forme actuelle (doc 21/12/2026). */
    server: ServerSchema.nullable().optional(),
    quest_template: QuestTemplateSchema.nullable().optional(),
    sender_quest: TradeProposalQuestRefSchema.nullable().optional(),
    recipient_quest: TradeProposalQuestRefSchema.nullable().optional(),
    monsters_given: z.array(z.object({ monster_id: z.number(), quantity: z.number() })),
    monsters_received: z.array(z.object({ monster_id: z.number(), quantity: z.number() })),
    applications: z.array(z.object({ username: z.string(), created_at: z.string() })).optional(),
    cancelled_at: z.string().nullable().optional(),
    cancelled_by: z.string().nullable().optional(),
    updated_at: z.string().optional(),
    expires_at: z.string().nullable().optional(),
    read_at: z.string().nullable().optional(),
    created_at: z.string(),
});

const ConversationItemSchema = z.discriminatedUnion("kind", [
    ConversationMessageSchema,
    TradeProposalSchema,
]);

const ConversationCursorSchema = z.object({
    has_more: z.boolean(),
    next_before_id: z.number().nullable().optional(),
});

// Doc officielle (30/12/2026) : `creator` et les `username` (participants/messages)
// peuvent être `null` (compte banni, bloqué ou supprimé définitivement). On accepte
// `null` et on normalise en chaîne vide pour ne pas casser les consommateurs existants.
const NullableUsernameSchema = z.string().nullable().transform((v) => v ?? "");

const KralamoureEventSchema = z.object({
    id: z.number(),
    event_datetime: z.string(),
    description: z.string().nullable().optional(),
    creator: NullableUsernameSchema,
    participants_count: z.number().optional(),
    character_count: z.number().optional(),
    messages_count: z.number().optional(),
    server: ServerSchema,
});

const KralamoureParticipantSchema = z.object({
    username: NullableUsernameSchema,
    character_count: z.number(),
});

const KralamoureEventDetailsSchema = KralamoureEventSchema.extend({
    participants: z.array(KralamoureParticipantSchema).optional(),
    messages: z.array(z.object({
        username: NullableUsernameSchema,
        content: z.string(),
        created_at: z.string(),
    })).optional(),
});

const TypeFilterValueSchema = z.object({
    never_offer: z.boolean().optional(),
    never_want: z.boolean().optional(),
});

const TypeFiltersRecordSchema = z
    .record(z.string().max(20), TypeFilterValueSchema)
    .refine((filters) => Object.keys(filters).length <= 20, "Trop de filtres de type");

/**
 * Forme documentée = objet indexé par id de type (`"1"`/`"2"`/`"3"`).
 *
 * ⚠️ Mesure du 30/12/2026 (Sentry `JAVASCRIPT-NEXTJS-42` sur
 * `POST /dashboard/.../profile`) : `GET /v1/quests/{slug}` a renvoyé
 * `type_filters: []` — un tableau — et le parseur refusait toute la réponse
 * (expected record, received array), cassant les réglages de la quête. Un
 * objet PHP vide sérialisé en JSON donne `[]` ; on accepte aussi un tableau
 * borné d'entrées `{ id|type_id|key, never_offer?, never_want? }` et on le
 * normalise vers la forme objet attendue par les consommateurs.
 */
const TypeFilterEntrySchema = z
    .object({
        id: z.union([z.number().int().min(1).max(99), z.string().min(1).max(20)]).optional(),
        type_id: z.union([z.number().int().min(1).max(99), z.string().min(1).max(20)]).optional(),
        type: z.union([z.number().int().min(1).max(99), z.string().min(1).max(20)]).optional(),
        key: z.string().min(1).max(20).optional(),
        never_offer: z.boolean().optional(),
        never_want: z.boolean().optional(),
    });

const TypeFiltersArraySchema = z
    .array(TypeFilterEntrySchema)
    .max(20, "Trop de filtres de type")
    .transform((entries, ctx) => {
        const out: Record<string, z.infer<typeof TypeFilterValueSchema>> = {};
        for (let index = 0; index < entries.length; index++) {
            const entry = entries[index];
            const rawKey = entry.key ?? entry.type_id ?? entry.id ?? entry.type;
            const key = rawKey === undefined ? "" : String(rawKey);
            if (!/^[a-zA-Z0-9_-]{1,20}$/.test(key)) {
                ctx.addIssue({
                    code: "custom",
                    message: "Clé de filtre de type invalide",
                    path: [index],
                });
                continue;
            }
            out[key] = {
                ...(entry.never_offer !== undefined ? { never_offer: entry.never_offer } : {}),
                ...(entry.never_want !== undefined ? { never_want: entry.never_want } : {}),
            };
        }
        return out;
    });

const TypeFiltersSchema = z.union([TypeFiltersRecordSchema, TypeFiltersArraySchema]);

const QuestSettingsSchema = z.object({
    slug: z.string().optional(),
    is_favorite: z.boolean().optional(),
    type_filters: TypeFiltersSchema.optional(),
    character_name: z.string().max(50).optional(),
    // Le maximum réel de `parallel_quests` est fixé par la configuration du site Metamob.
    parallel_quests: z.number().int().min(1).max(50).optional(),
    current_step: z.number().min(1).max(40).optional(),
    show_trades: z.boolean().optional(),
    trade_mode: z.number().min(0).max(1).optional(),
    trade_offer_threshold: z.number().min(0).max(99).nullable().optional(),
    trade_want_threshold: z.number().min(0).max(99).nullable().optional(),
    never_offer_normal: z.boolean().optional(),
    never_want_normal: z.boolean().optional(),
    never_offer_boss: z.boolean().optional(),
    never_want_boss: z.boolean().optional(),
    never_offer_arch: z.boolean().optional(),
    never_want_arch: z.boolean().optional(),
});

// -----------------------------------------------------------------------------
// EXPORTED TYPES
// -----------------------------------------------------------------------------

export type LocalizedName = z.infer<typeof LocalizedNameSchema>;
export type GameVersion = z.infer<typeof GameVersionSchema>;
export type Server = z.infer<typeof ServerSchema>;
export type Monster = z.infer<typeof MonsterSchema>;
export type MonsterType = z.infer<typeof MonsterTypeSchema>;
export type UserProfile = z.infer<typeof UserProfileSchema>;
export type UserQuest = z.infer<typeof UserQuestSchema>;
export type QuestTemplate = z.infer<typeof QuestTemplateSchema>;
export type QuestDetails = z.infer<typeof QuestDetailsSchema>;
export type QuestMonster = z.infer<typeof QuestMonsterSchema>;
export type MatchPartner = z.infer<typeof MatchPartnerSchema>;
export type MatchMonster = z.infer<typeof MatchMonsterSchema>;
export type Zone = z.infer<typeof ZoneSchema>;
export type MetamobMe = z.infer<typeof MeSchema>;
export type Conversation = z.infer<typeof ConversationSchema>;
export type ConversationItem = z.infer<typeof ConversationItemSchema>;
export type TradeProposal = z.infer<typeof TradeProposalSchema>;
export type KralamoureEvent = z.infer<typeof KralamoureEventSchema>;
export type KralamoureEventDetails = z.infer<typeof KralamoureEventDetailsSchema>;
export type QuestSettings = z.infer<typeof QuestSettingsSchema>;
export type MonsterState = "MANQUANT" | "POSSEDE" | "DOUBLON";

/** Legacy Compatibility Types */
export interface MetamobMonster extends OcreMonster {
    nom: string;
    slug: string;
    etat: MonsterState;
    quantite: number;
    imageUrl: string;
    souszone: string;
    recherche: boolean;
    propose: boolean;
}

export interface MonsterOwner {
    metamobPseudo: string;
    profileId: string;
    displayName: string;
    quantite: number;
}

export interface OcreMonster {
    id: number;
    name: string;
    nameFr: string;
    nameEn: string;
    image: string;
    levelMin: number;
    levelMax: number;
    type: "monstre" | "boss" | "archimonstre";
    typeId: number;
    step: number;
    owned: number;
    status: number;
    state: MonsterState;
    zone?: string;
    subzone?: string;
    trade_offer?: number | null;
    trade_want?: number | null;
}

// -----------------------------------------------------------------------------
// CACHE SYSTEM (Delegated to Next.js Data Cache)
// -----------------------------------------------------------------------------

export function clearCache(pattern?: string): void {
    // No-op: handled via revalidateTag in server actions
}

export function clearMonsterCache(pseudo: string): void {
    clearCache(pseudo);
}

// -----------------------------------------------------------------------------
// API FETCH HELPERS
// -----------------------------------------------------------------------------

export interface FetchOptions {
    guildApiKey?: string | null;
    skipCache?: boolean;
    tags?: string[];
    revalidate?: number;
    offset?: number;
    cacheFirst?: boolean; // If true, return from Redis immediately if available
}

export class MetamobApiError extends Error {
    public readonly code: string;
    constructor(code: string, message: string) {
        super(message);
        this.code = code;
    }
}

/**
 * Rejet 4xx d'une écriture Metamob (demande utilisateur invalide / refusée côté
 * client) : cas attendu à tracer en `warn`, pas une panne à lever en Issue Sentry.
 * Les 5xx / erreurs réseau restent des `API_ERROR` à logguer en `error`.
 */
export function isMetamobClientRejection(error: unknown): boolean {
    return (
        error instanceof MetamobApiError &&
        error.code === "API_ERROR" &&
        /^Erreur 4\d\d\b/.test(error.message)
    );
}

// I-08: Retry with exponential backoff on transient errors (429/5xx).
// The original 3s timeout was too short under load and there was no retry,
// causing intermittent failures and empty dashboards when Metamob is slow.
// Note: timeout is per-attempt, so a 2-retry flow can take up to ~15s worst case.
const METAMOB_TIMEOUT_MS = 5000;
const METAMOB_MAX_RETRIES = 2;
const METAMOB_BACKOFF_MS = 800;

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
        const res = await fetch(url, { ...init, signal: AbortSignal.timeout(METAMOB_TIMEOUT_MS) });
        // Success or a definitive client error we don't retry (4xx except 429)
        if (res.status < 500 && res.status !== 429) return res;
        if (attempt >= METAMOB_MAX_RETRIES) return res;
        // Transient → backoff with jitter
        const backoff = METAMOB_BACKOFF_MS * Math.pow(2, attempt) + Math.floor(Math.random() * 400);
        await new Promise(r => setTimeout(r, backoff));
        attempt++;
    }
}

/** I-15 : détecte une ressource utilisateur (privée) depuis l'URL complète.
 *  Outre /quests/ et /users/, couvre les endpoints privés sans ces segments :
 *  /v1/me et /v1/conversations (sinon cache Redis PARTAGÉ entre clés = fuite). */
export function isUserResourceFromUrl(url: string): boolean {
    // `/v1/quests` (la LISTE de ses propres quêtes) n'a pas de slash final : sans le préfixe
    // ci-dessous, elle était classée « publique », écrite dans le cache partagé puis relue
    // pour une autre clé quand le disjoncteur s'ouvrait. Mesuré le 11/11/2026.
    return (
        url.includes("/quests/") ||
        url.startsWith("/v1/quests") ||
        url.includes("/users/") ||
        url.includes("/v1/me") ||
        url.includes("/v1/kralove") ||
        url.includes("/conversations")
    );
}

/**
 * I-15 : fetch avec disjoncteur.
 *  - Circuit OUVERT → fail fast : renvoie "OPEN" (le caller gère cache/fail-closed)
 *    au lieu de marteler une API en panne.
 *  - Échec réseau ou 5xx/429 → onFailure() (incrémente le compteur).
 *  - 2xx → onSuccess() (reset du compteur, referme le circuit).
 *  - 4xx = réponse LÉGITIME du client (404/401/403…) → ne compte PAS comme échec
 *    de disponibilité (ne doit pas ouvrir le circuit pour une vraie réponse).
 */
async function fetchWithBreaker(
    url: string,
    fetchOptions: RequestInit
): Promise<Response | "OPEN"> {
    if (!metamobBreaker.allowCall()) {
        logger.warn(`[Metamob] Circuit breaker OPEN — fail fast sur ${url}`);
        return "OPEN";
    }
    let res: Response;
    try {
        res = await fetchWithRetry(url, fetchOptions);
    } catch (err) {
        metamobBreaker.onFailure();
        throw err;
    }
    if (res.ok) {
        metamobBreaker.onSuccess();
    } else if (res.status >= 500 || res.status === 429) {
        metamobBreaker.onFailure();
    }
    return res;
}

/** Helpers partagés du fail-fast "circuit ouvert" (cache public ou fail-closed). */
async function circuitOpenFallback<T>(
    url: string,
    cacheKey: string,
    publicFallback: T
): Promise<T> {
    const isUserResource = isUserResourceFromUrl(url);
    if (!isUserResource) {
        try {
            const cached = await redis.get(cacheKey);
            if (cached) return JSON.parse(cached) as T;
        } catch {
            /* ignore — on retombe sur le fallback public */
        }
        return publicFallback;
    }
    throw new MetamobApiError("CIRCUIT_OPEN", "Metamob.fr est temporairement indisponible.");
}

async function fetchApi<T>(
    endpoint: string,
    schema: z.ZodSchema<T>,
    options: FetchOptions & { withPagination?: boolean } = {}
): Promise<T> {
    // STRATEGY: No dynamic fallback to process.env.METAMOB_API_KEY for user-specific calls.
    // This fixed the persistent 401 errors when the global key was invalid.
    const apiKey = options.guildApiKey;

    const headers: Record<string, string> = { "Accept": "application/json" };
    if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
    }

    const isUserResource = isUserResourceFromUrl(endpoint);
    const cacheKey = `metamob:cache:${endpoint}`;

    // 1. [PERF] Cache-First Strategy
    // For non-user resources (public), we prioritize speed.
    if (!isUserResource && options.cacheFirst !== false && options.revalidate !== 0) {
        try {
            const cached = await redis.get(cacheKey);
            if (cached) {
                return JSON.parse(cached);
            }
        } catch (e) {
            logger.warn("[Metamob] Cache-First indisponible — lecture réseau", e);
        }
    }

    const fetchOptions: RequestInit = {
        headers,
        next: {
            revalidate: options.skipCache ? 0 : (options.revalidate ?? 3600),
            tags: options.tags
        }
    };

    try {
        const breakerUrl = `${METAMOB_API_BASE}${endpoint}`;
        const response = await fetchWithBreaker(breakerUrl, fetchOptions);
        if (response === "OPEN") {
            return await circuitOpenFallback<T>(breakerUrl, cacheKey, null as any);
        }

        // [Robustness] Handle 401/403 gracefully
        if (response.status === 401 || response.status === 403) {
            // ... (keep logic same)
            const isUserResource = isUserResourceFromUrl(endpoint);

            if (apiKey) {
                if (isUserResource) {
                    throw new MetamobApiError("UNAUTHORIZED", "Accès refusé : Ce compte Metamob est privé ou la clé API est invalide.");
                }

                console.warn(`[Metamob] ${response.status} with key on global resource. Retrying without Authorization...`);
                const pHeaders = { ...headers };
                delete pHeaders["Authorization"];
                const publicOptions = { ...fetchOptions, headers: pHeaders, next: { ...fetchOptions.next, revalidate: 0 } };
                const retryResponse = await fetch(`${METAMOB_API_BASE}${endpoint}`, publicOptions);

                if (retryResponse.ok) {
                    const json = await retryResponse.json();
                    const data = json.data !== undefined ? json.data : json;
                    const parsed = schema.parse(data);
                    // Cache successful public result
                    if (!isUserResource) {
                        await redis.set(`metamob:cache:${endpoint}`, JSON.stringify(parsed), "EX", CACHE_TTL).catch(() => {});
                    }
                    return parsed;
                }

                if (retryResponse.status === 401 || retryResponse.status === 403) {
                    throw new MetamobApiError("UNAUTHORIZED", "Accès refusé : Une clé API valide est requise pour cette ressource.");
                }

                throw new MetamobApiError("INVALID_API_KEY", "Clé API Metamob invalide ou expirée.");
            } else {
                throw new MetamobApiError("UNAUTHORIZED", "Accès refusé : Authentification requise.");
            }
        }

        if (response.status === 404) throw new MetamobApiError("NOT_FOUND", "Ressource introuvable");
        if (!response.ok) throw new MetamobApiError("API_ERROR", `Erreur ${response.status} de l'API`);

        const json = await response.json();
        const data = json.data !== undefined ? json.data : json;
        const result = schema.parse(data);

        // Endpoints à curseur (ex: conversations) : remonte aussi la pagination
        // brute (les ressources privées ne passent jamais par le cache partagé).
        if (options.withPagination) {
            return { data: result, pagination: json.pagination ?? null } as T;
        }

        // Cache successful public result
        const isUserResource = isUserResourceFromUrl(endpoint);
        if (!isUserResource) {
            await redis.set(`metamob:cache:${endpoint}`, JSON.stringify(result), "EX", CACHE_TTL).catch(() => {});
        }

        return result;
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;
        
        // --- FALLBACK CACHE LOGIC ---
        const isUserResource = isUserResourceFromUrl(endpoint);
        if (!isUserResource && options.revalidate !== 0) {
            try {
                const cached = await redis.get(`metamob:cache:${endpoint}`);
                if (cached) {
                    console.warn(`[Metamob] API Timeout/Error. Using Redis cache for ${endpoint}`);
                    return JSON.parse(cached);
                }
            } catch (cacheErr) {
                // Redis indisponible = cas d'INFRA géré (on continue sans cache) — `warn`, sinon
                // chaque hoquet Redis créait une Issue Sentry (le serveur capture `console.error`).
                logger.warn("[Metamob] Cache Redis indisponible — repli réseau", cacheErr);
            }
        }

        if (error instanceof z.ZodError) {
            // Là, c'est un VRAI signal : le format de l'API a changé (drift) → reste en `error`.
            logger.error("[Metamob] Format de réponse API inattendu", error.issues);
            throw new MetamobApiError("API_ERROR", "Format de réponse API invalide");
        }

        // Amont MetaMob injoignable (DNS/TLS/timeout, 2 reprises épuisées) : cas
        // d'EXPLOITATION, pas un défaut du produit. Ressource publique → repli (cache ou
        // `null`) ; ressource utilisateur → erreur typée renvoyée à l'écran. Un seul log par
        // branche, en `warn` (visible dans `docker logs`, hors Sentry) — mesure du 18/10/2026 :
        // `JAVASCRIPT-NEXTJS-1S` (`ETIMEDOUT`/`ENETUNREACH` vers Cloudflare, 1 événement).
        if (!isUserResource) {
            logger.warn(`[Metamob] Amont indisponible — repli silencieux sur ${endpoint}`, error);
            return null as any;
        }

        logger.warn(`[Metamob] Amont indisponible — erreur typée renvoyée pour ${endpoint}`, error);
        throw new MetamobApiError("API_UNAVAILABLE", "Metamob.fr est temporairement indisponible.");
    }
}

async function fetchPaginatedApi<T>(
    endpoint: string,
    itemSchema: z.ZodSchema<T>,
    options: FetchOptions & { limit?: number; offset?: number; maxLimit?: number } = {}
): Promise<{ data: T[]; pagination: z.infer<typeof PaginationSchema> }> {
    const apiKey = options.guildApiKey;
    const params = new URLSearchParams();

    // Doc officielle : limite max 200 selon la route (50 pour matches/conversations).
    const maxLimit = Math.min(Math.max(1, options.maxLimit ?? 200), 200);
    const finalLimit = Math.min(Math.max(1, options.limit || 50), maxLimit);
    params.set("limit", finalLimit.toString());
    if (options.offset) params.set("offset", options.offset.toString());
    const fullEndpoint = `${endpoint}${endpoint.includes("?") ? "&" : "?"}${params}`;

    const headers: Record<string, string> = { "Accept": "application/json" };
    if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
    }

    const isUserResource = isUserResourceFromUrl(endpoint);
    const cacheKey = `metamob:cache:${fullEndpoint}`;

    // 1. [PERF] Cache-First Strategy
    if (!isUserResource && options.cacheFirst !== false && options.revalidate !== 0) {
        try {
            const cached = await redis.get(cacheKey);
            if (cached) return JSON.parse(cached);
        } catch (e) {
            logger.warn("[Metamob] Cache-First indisponible (paginé) — lecture réseau", e);
        }
    }

    const fetchOptions: RequestInit = {
        headers,
        next: {
            revalidate: options.skipCache ? 0 : (options.revalidate ?? 3600),
            tags: options.tags
        }
    };

    try {
        const breakerUrl = `${METAMOB_API_BASE}${fullEndpoint}`;
        const response = await fetchWithBreaker(breakerUrl, fetchOptions);
        if (response === "OPEN") {
            return await circuitOpenFallback(
                breakerUrl,
                cacheKey,
                { data: [], pagination: { total: 0, limit: 50, offset: 0 } }
            );
        }

        // [Robustness] 401/403 handling for paginated
        if ((response.status === 401 || response.status === 403) && apiKey) {
            const isUserResource = isUserResourceFromUrl(endpoint);

            // If it's a user resource, DO NOT fallback to anonymous.
            if (!isUserResource) {
                console.warn(`[Metamob] ${response.status} with key on global resource. Retrying without Authorization...`);
                const pHeaders = { ...headers };
                delete pHeaders["Authorization"];
                const publicOptions = { ...fetchOptions, headers: pHeaders, next: { ...fetchOptions.next, revalidate: 0 } };
                const retryResponse = await fetch(`${METAMOB_API_BASE}${fullEndpoint}`, publicOptions);

                if (retryResponse.ok) {
                    const json = await retryResponse.json();
                    const items = z.array(itemSchema).parse(json.data || []);
                    const pagination = PaginationSchema.parse(json.pagination || { total: items.length, limit: 50, offset: 0 });
                    const result = { data: items, pagination };
                    await redis.set(`metamob:cache:${fullEndpoint}`, JSON.stringify(result), "EX", CACHE_TTL).catch(() => {});
                    return result;
                }
            }

            const message = isUserResource
                ? "Accès refusé : Ce compte Metamob est privé."
                : "Accès refusé : Clé API invalide ou accès restreint.";
            throw new MetamobApiError("UNAUTHORIZED", message);
        }

        if (!response.ok) {
            if (response.status === 404) throw new MetamobApiError("NOT_FOUND", "Ressource introuvable");
            if (response.status === 401 || response.status === 403) {
                const message = apiKey
                    ? "Accès refusé : Clé API invalide ou compte privé."
                    : "Accès refusé : Ce compte Metamob est privé.";
                throw new MetamobApiError("UNAUTHORIZED", message);
            }
            throw new MetamobApiError("API_ERROR", `Erreur ${response.status} de l'API`);
        }

        const json = await response.json();
        const items = z.array(itemSchema).parse(json.data || []);
        const pagination = PaginationSchema.parse(json.pagination || { total: items.length, limit: 50, offset: 0 });
        const result = { data: items, pagination };

        // Cache successful public result
        const isUserResource = isUserResourceFromUrl(endpoint);
        if (!isUserResource) {
            await redis.set(`metamob:cache:${fullEndpoint}`, JSON.stringify(result), "EX", CACHE_TTL).catch(() => {});
        }

        return result;
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;

        // --- FALLBACK CACHE LOGIC ---
        const isUserResource = isUserResourceFromUrl(endpoint);
        if (!isUserResource && options.revalidate !== 0) {
            try {
                const cached = await redis.get(`metamob:cache:${fullEndpoint}`);
                if (cached) {
                    console.warn(`[Metamob] API Timeout/Error (paginated). Using Redis cache for ${fullEndpoint}`);
                    return JSON.parse(cached);
                }
            } catch (cacheErr) {
                logger.warn("[Metamob] Cache Redis indisponible (paginé) — repli réseau", cacheErr);
            }
        }

        // Même règle que la voie non paginée : amont indisponible = `warn`, une seule ligne.
        if (!isUserResource) {
            logger.warn(`[Metamob] Amont indisponible — liste vide pour ${fullEndpoint}`, error);
            return { 
                data: [], 
                pagination: { total: 0, limit: 50, offset: 0 } 
            };
        }

        logger.warn(`[Metamob] Amont indisponible — erreur typée renvoyée pour ${fullEndpoint}`, error);
        throw new MetamobApiError("API_UNAVAILABLE", "Metamob.fr est temporairement indisponible.");
    }
}

// -----------------------------------------------------------------------------
// UNIFIED PUBLIC API
// -----------------------------------------------------------------------------

export async function getUserProfile(username: string, options?: FetchOptions): Promise<UserProfile> {
    return fetchApi(`/v1/users/${encodeURIComponent(username)}`, UserProfileSchema, {
        ...options,
        tags: [`metamob-user-${username.toLowerCase()}`]
    });
}

export async function getUserQuests(username: string, options?: FetchOptions): Promise<UserQuest[]> {
    const result = await fetchPaginatedApi(`/v1/users/${encodeURIComponent(username)}/quests`, UserQuestSchema, {
        ...options,
        tags: [`metamob-user-${username.toLowerCase()}`]
    });
    return result.data;
}

export async function getQuestDetails(username: string, slug: string, options?: FetchOptions & { status?: string; offset?: number; limit?: number; skipCache?: boolean }): Promise<QuestDetails> {
    const params = new URLSearchParams();
    // Doc officielle : `status` accepte `wanted` / `offered` (défaut = tout).
    // « all » n'est pas une valeur documentée : on l'omet pour garder le défaut.
    if (options?.status && options.status !== "all") params.set("status", options.status);
    if (options?.limit) params.set("limit", options.limit.toString());
    if (options?.offset) params.set("offset", options.offset.toString());
    const query = params.toString() ? `?${params}` : '';

    return fetchApi(`/v1/users/${encodeURIComponent(username)}/quests/${encodeURIComponent(slug)}${query}`, QuestDetailsSchema, {
        ...options,
        // Tag the request so that revalidateTag(`metamob-user-${username}`) properly busts
        // the Next.js Data Cache when forceRefreshOcre() is called.
        tags: [...(options?.tags || []), `metamob-user-${username.toLowerCase()}`]
    });
}

export async function getQuestZones(slug: string, options?: FetchOptions): Promise<z.infer<typeof ZoneSchema>[]> {
    const response = await fetchApi(`/v1/quests/${encodeURIComponent(slug)}/zones`, z.array(ZoneSchema), options);
    return response as any;
}

export async function getQuestTemplateMonsters(templateId: number, options?: FetchOptions & { step?: number; offset?: number; limit?: number; skipCache?: boolean }): Promise<QuestMonster[]> {
    const params = new URLSearchParams();
    params.set("limit", "200");
    if (options?.offset) params.set("offset", options.offset.toString());
    if (options?.step) params.set("step", options.step.toString());
    const endpoint = `/v1/quest-templates/${templateId}?${params}`;

    const result = await fetchApi(endpoint, QuestTemplateDetailsSchema, options);

    // I-12: Use a mutable accumulator instead of re-spreading the array on each
    // page (avoids O(n²) copies as the list grows).
    const allMonsters: QuestMonster[] = [];
    let offset = 0;

    // First page is already fetched via fetchApi(endpoint) above
    allMonsters.push(...result.monsters);
    offset = allMonsters.length;

    while (allMonsters.length < result.pagination.total) {
        params.set("offset", offset.toString());
        const more = await fetchApi(`/v1/quest-templates/${templateId}?${params}`, QuestTemplateDetailsSchema, options);
        if (more.monsters.length === 0) break;
        allMonsters.push(...more.monsters);
        offset += more.monsters.length;
    }

    return allMonsters;
}

export async function getPrivateQuestDetails(username: string, slug: string, options?: FetchOptions & { limit?: number; offset?: number; status?: string; step?: number }): Promise<QuestDetails> {
    try {
        return await getQuestDetails(username, slug, options);
    } catch (error) {
        // If getting user-specific quest fails with INVALID_API_KEY, it might actually be a private profile
        // because we don't know if the key is valid yet.
        if (error instanceof MetamobApiError && error.code === "INVALID_API_KEY") {
            // Rethrow as UNAUTHORIZED if it's a user quest, as we assume the key worked for templates before this.
            // But better: let the caller handle it.
            throw error;
        }
        throw error;
    }
}

/**
 * GET /v1/quests/{slug}/matches — partenaires d'échange de **ses propres quêtes**.
 *
 * Doc mesurée le 11/11/2026 : `limit` **max 50** (défaut 20), `min_parallel_quests`,
 * `only_possible_trades`. Les anciens `direction` / `active_within_days` sont **acceptés
 * mais ignorés** par l'API : on ne les envoie plus (ils donnaient une fausse impression
 * de filtre). Le tri est fait par Metamob (équilibre donner/recevoir) — on le conserve.
 */
export async function getQuestMatches(
    slug: string,
    options?: FetchOptions & {
        minParallelQuests?: number;
        onlyPossibleTrades?: boolean;
        limit?: number;
        offset?: number;
    }
): Promise<{ matches: MatchPartner[]; pagination: z.infer<typeof PaginationSchema> }> {
    const params = new URLSearchParams();
    if (options?.minParallelQuests && options.minParallelQuests > 1) {
        params.set("min_parallel_quests", String(Math.floor(options.minParallelQuests)));
    }
    if (options?.onlyPossibleTrades) params.set("only_possible_trades", "1");
    const qs = params.toString();
    const result = await fetchPaginatedApi(
        `/v1/quests/${encodeURIComponent(slug)}/matches${qs ? `?${qs}` : ""}`,
        MatchPartnerSchema,
        {
            ...options,
            // Doc officielle : `limit` max **50** sur cette route (défaut 20).
            maxLimit: 50,
            // `limit` / `offset` sont ajoutés par `fetchPaginatedApi` : ne pas les remettre ici.
            tags: [`metamob-quest-matches-${slug}`],
        }
    );
    return { matches: result.data, pagination: result.pagination };
}

export async function getQuestTemplates(options?: FetchOptions): Promise<QuestTemplate[]> {
    const result = await fetchPaginatedApi(`/v1/quest-templates`, QuestTemplateSchema, options);
    return result.data;
}

export async function getMonsters(options?: FetchOptions & { q?: string; type?: number; limit?: number; offset?: number }): Promise<{ monsters: Monster[]; pagination: z.infer<typeof PaginationSchema> }> {
    const params = new URLSearchParams();
    if (options?.q) params.set("q", options.q);
    if (options?.type) params.set("type", options.type.toString());
    if (options?.limit) params.set("limit", options.limit.toString());
    if (options?.offset) params.set("offset", options.offset.toString());
    const qs = params.toString();
    const result = await fetchPaginatedApi(`/v1/monsters${qs ? `?${qs}` : ""}`, MonsterSchema, options);
    return { monsters: result.data, pagination: result.pagination };
}

export async function getMonster(monsterId: number, options?: FetchOptions): Promise<Monster> {
    return fetchApi(`/v1/monsters/${monsterId}`, MonsterSchema, options);
}

export async function getZones(options?: FetchOptions & { q?: string }): Promise<Zone[]> {
    const params = new URLSearchParams();
    if (options?.q) params.set("q", options.q);
    const qs = params.toString();
    const result = await fetchPaginatedApi(`/v1/zones${qs ? `?${qs}` : ""}`, ZoneSchema, options);
    return result.data;
}

export async function getZone(zoneId: number, options?: FetchOptions): Promise<Zone> {
    return fetchApi(`/v1/zones/${zoneId}`, ZoneSchema, options);
}

/** GET /v1/me — résout le username canonique depuis la clé seule (liaison sans pseudo). */
export async function getMetamobMe(apiKey: string): Promise<MetamobMe> {
    return fetchApi(`/v1/me`, MeSchema, {
        guildApiKey: apiKey,
        revalidate: 0,
        tags: [`metamob-me`],
    });
}

/** GET /v1/quests — TOUTES ses quêtes, y compris masquées (point d'entrée privé). */
export async function getOwnQuests(apiKey: string): Promise<UserQuest[]> {
    const result = await fetchApi(`/v1/quests`, z.array(UserQuestSchema), {
        guildApiKey: apiKey,
        revalidate: 0,
        tags: [`metamob-own-quests`],
    });
    return result;
}

const OwnQuestMonstersSchema = z.object({
    slug: z.string(),
    monsters: z.array(QuestMonsterSchema),
    pagination: PaginationSchema,
});
export type OwnQuestMonsters = z.infer<typeof OwnQuestMonstersSchema>;

/**
 * GET /v1/quests/{slug}/monsters — monstres de SA quête (privée incluse).
 * NOTE : on ne transmet ni `status` ni filtres métier — seuls limit/offset
 * sont prouvés sur cet endpoint (sondés le 07/09/2026).
 */
export async function getOwnQuestMonsters(
    apiKey: string,
    slug: string,
    options?: { limit?: number; offset?: number } & FetchOptions
): Promise<OwnQuestMonsters> {
    const params = new URLSearchParams();
    if (options?.limit) params.set("limit", options.limit.toString());
    if (options?.offset) params.set("offset", options.offset.toString());
    const qs = params.toString() ? `?${params}` : "";
    return fetchApi(`/v1/quests/${encodeURIComponent(slug)}/monsters${qs}`, OwnQuestMonstersSchema, {
        guildApiKey: apiKey,
        revalidate: 0,
        tags: [`metamob-own-monsters-${slug}`],
    });
}

/**
 * GET /v1/quests/{slug} — réglages complets de SA quête (privé, clé perso).
 * Doc 21/12/2026 : expose `show_trades`, `trade_mode`, seuils et `type_filters`.
 */
export async function getOwnQuestSettings(apiKey: string, slug: string): Promise<QuestSettings> {
    if (!apiKey) throw new MetamobApiError("UNAUTHORIZED", "Une clé API personnelle est requise.");
    if (!isSafeMetamobQuestSlug(slug)) throw new MetamobApiError("API_ERROR", "Identifiant de quête invalide.");
    return fetchApi(`/v1/quests/${encodeURIComponent(slug)}`, QuestSettingsSchema, {
        guildApiKey: apiKey,
        revalidate: 0,
        tags: [`metamob-own-quest-${slug}`],
    });
}

/**
 * Détecte une quête Ocre parmi une liste (slug OU modèle).
 * Le slug seul ne suffit pas : Metamob slugifie le NOM PERSONNALISÉ
 * (ex. « Draconiros ») — d'où le repli sur le template (ids 1/2 ou >200 monstres,
 * même règle que verifyMetamobUser). Pur → testé unitairement.
 */
export function matchesOcreQuest(q: {
    slug?: string | null;
    quest_template?: {
        id?: number;
        monster_count?: number;
        quest_type?: { slug?: string | null } | null;
    } | null;
}): boolean {
    // Le type renvoyé par l'API est la source la plus fiable (doc 11/11/2026).
    const typeSlug = (q.quest_template?.quest_type?.slug || "").toLowerCase();
    if (typeSlug === "ocre" || typeSlug.includes("eternelle-moisson")) return true;
    const slug = (q.slug || "").toLowerCase();
    if (slug.includes("ocre") || slug.includes("eternelle-moisson")) return true;
    if (q.quest_template?.id === 1 || q.quest_template?.id === 2) return true;
    if ((q.quest_template?.monster_count ?? 0) > 200) return true;
    return false;
}

/**
 * Liste SES quêtes (privées incluses) via la clé du propriétaire,
 * repli public si la route privée échoue. Même contrat que getUserQuests.
 */
export async function listSelfQuests(
    pseudo: string,
    apiKey?: string | null,
    options?: FetchOptions
): Promise<UserQuest[]> {
    if (apiKey) {
        try {
            return await getOwnQuests(apiKey);
        } catch {
            // Repli : liste publique (quête publique ou API partiellement joignable).
        }
    }
    return getUserQuests(pseudo, { ...options, guildApiKey: apiKey ?? undefined });
}

/**
 * GET public `/v1/users/{username}/quests/{slug}` paginé sur **toutes** les pages
 * (limit max 200 côté API). Ne fait AUCUN repli privé : réservé à la lecture d'un
 * autre membre (la clé fournie sert d'authentification, pas de clé propriétaire).
 */
export async function getPublicQuestDetailsAll(
    pseudo: string,
    slug: string,
    options?: { limit?: number; status?: string } & FetchOptions
): Promise<QuestDetails> {
    const limit = Math.min(200, Math.max(1, options?.limit ?? 200));
    const first = await getQuestDetails(pseudo, slug, {
        ...options,
        guildApiKey: options?.guildApiKey ?? undefined,
        limit,
        offset: 0,
    });
    const monsters = [...first.monsters];
    let total = first.pagination?.total ?? monsters.length;
    let offset = monsters.length;
    while (monsters.length < total && first.monsters.length > 0 && offset < 5000) {
        const page = await getQuestDetails(pseudo, slug, {
            ...options,
            guildApiKey: options?.guildApiKey ?? undefined,
            limit,
            offset,
        });
        if (page.monsters.length === 0) break;
        monsters.push(...page.monsters);
        offset += page.monsters.length;
        total = Math.max(total, page.pagination?.total ?? total);
    }
    return {
        ...first,
        monsters,
        pagination: { total: Math.max(total, monsters.length), limit, offset: 0 },
    };
}

/**
 * Détails de SA quête : chemin historique (public) d'abord — rapide, éprouvé —
 * puis repli privé (liste own + monstres own) si 404.
 * Reconstruit un QuestDetails standard (mêmes consommateurs en aval).
 */
export async function getSelfQuestDetails(
    pseudo: string,
    slug: string,
    apiKey?: string | null,
    options?: { limit?: number; status?: string } & FetchOptions
): Promise<QuestDetails> {
    // Doc officielle : `limit` max 200 sur /users/{username}/quests/{slug}.
    // Une quête Ocre dépasse 200 cibles : on pagine TOUTES les pages (sinon les
    // monstres au-delà de la première page étaient comptés « possédés » à tort).
    const limit = Math.min(200, Math.max(1, options?.limit ?? 200));
    try {
        return await getPublicQuestDetailsAll(pseudo, slug, {
            ...options,
            guildApiKey: apiKey ?? undefined,
            limit,
        });
    } catch (e) {
        if (!(e instanceof MetamobApiError) || e.code !== "NOT_FOUND") throw e;
    }

    // Repli privé : retrouver la quête (slug exact, sinon heuristique Ocre),
    // puis paginer ses monstres via la route privée et relire ses réglages.
    if (!apiKey) throw new MetamobApiError("NOT_FOUND", "Ressource introuvable");
    const own = await getOwnQuests(apiKey);
    const quest = own.find((q) => q.slug === slug) ?? own.find(matchesOcreQuest) ?? own[0];
    if (!quest) throw new MetamobApiError("NOT_FOUND", "Ressource introuvable");

    const first = await getOwnQuestMonsters(apiKey, quest.slug, { limit });
    let monsters = [...first.monsters];
    const total = first.pagination.total;
    while (monsters.length < total) {
        const page = await getOwnQuestMonsters(apiKey, quest.slug, { limit, offset: monsters.length });
        if (page.monsters.length === 0) break;
        monsters = [...monsters, ...page.monsters];
    }

    let settings: QuestSettings | undefined;
    try {
        settings = await getOwnQuestSettings(apiKey, quest.slug);
    } catch {
        // Réglages best-effort : la progression reste servie même si l'endpoint échoue.
    }

    return {
        slug: quest.slug,
        character_name: settings?.character_name ?? quest.character_name,
        current_step: settings?.current_step ?? quest.current_step,
        parallel_quests: settings?.parallel_quests ?? quest.parallel_quests,
        show_trades: settings?.show_trades ?? quest.show_trades,
        trade_mode: settings?.trade_mode,
        trade_offer_threshold: settings?.trade_offer_threshold,
        trade_want_threshold: settings?.trade_want_threshold,
        server: quest.server,
        quest_template: quest.quest_template,
        monsters,
        pagination: { total, limit, offset: 0 },
    };
}

/** GET /v1/quest-types — Ocre / Dokille… (sélecteurs, garde anti-mix). */
export async function getQuestTypes(options?: FetchOptions): Promise<{ id: number; slug: string; name: LocalizedName; image?: string }[]> {
    const QuestTypeSchema = z.object({
        id: z.number(),
        slug: z.string(),
        name: LocalizedNameSchema,
        image: z.string().optional(),
    });
    return fetchApi(`/v1/quest-types`, z.array(QuestTypeSchema), {
        ...options,
        tags: [`metamob-quest-types`],
    });
}

/** GET /v1/conversations — fils par interlocuteur (limit max 50). */
export async function getConversations(
    apiKey: string,
    options?: { status?: "active" | "archived"; limit?: number; offset?: number }
): Promise<{ conversations: Conversation[]; pagination: z.infer<typeof PaginationSchema> }> {
    const params = new URLSearchParams();
    if (options?.status) params.set("status", options.status);
    const qs = params.toString() ? `?${params}` : "";
    const result = await fetchPaginatedApi(`/v1/conversations${qs}`, ConversationSchema, {
        guildApiKey: apiKey,
        revalidate: 0,
        tags: [`metamob-conversations`],
        // Doc officielle : limit max 50 sur les conversations ; `limit`/`offset`
        // sont ajoutés par `fetchPaginatedApi` (jamais de doublon dans la query).
        maxLimit: 50,
        limit: options?.limit,
        offset: options?.offset,
    });
    return { conversations: result.data, pagination: result.pagination };
}

/**
 * GET /v1/conversations/{username} — messages + proposals fusionnés.
 * Pagination par CURSEUR (before_id ← next_before_id), pas limit/offset.
 */
export async function getConversationDetails(
    apiKey: string,
    username: string,
    options?: { limit?: number; beforeId?: number }
): Promise<{ items: ConversationItem[]; hasMore: boolean; nextBeforeId: number | null }> {
    const params = new URLSearchParams();
    if (options?.limit) params.set("limit", Math.min(options.limit, 50).toString());
    if (options?.beforeId !== undefined) params.set("before_id", options.beforeId.toString());
    const qs = params.toString() ? `?${params}` : "";
    const res = await fetchApi(
        `/v1/conversations/${encodeURIComponent(username)}${qs}`,
        z.array(ConversationItemSchema),
        { guildApiKey: apiKey, revalidate: 0, tags: [`metamob-conversation`], withPagination: true }
    ) as unknown as { data: ConversationItem[]; pagination: z.infer<typeof ConversationCursorSchema> | null };
    return {
        items: res.data,
        hasMore: res.pagination?.has_more ?? false,
        nextBeforeId: res.pagination?.next_before_id ?? null,
    };
}

export async function getSubzoneMonsters(zoneId: number, subzoneId: number, options?: FetchOptions): Promise<Monster[]> {
    const result = await fetchPaginatedApi(`/v1/zones/${zoneId}/subzones/${subzoneId}/monsters`, MonsterSchema, options);
    return result.data;
}

/**
 * Normalise une date pour `GET /v1/kralove?from=` : l'API n'accepte que
 * `YYYY-MM-DD` (doc officielle `help/api` ; tout autre format = `400`).
 * Renvoie `undefined` si la date est illisible (le client omet alors `from`,
 * l'API prend « aujourd'hui » par défaut).
 */
export function toKralamoureDateOnly(value: string | Date | null | undefined): string | undefined {
    if (value === null || value === undefined) return undefined;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return undefined;
    return date.toISOString().slice(0, 10);
}

export async function getKralamoureEvents(options?: FetchOptions & { serverId?: number; from?: string }): Promise<KralamoureEvent[]> {
    const params = new URLSearchParams();
    if (options?.serverId) params.set("server", options.serverId.toString());
    const fromDate = toKralamoureDateOnly(options?.from);
    if (fromDate) params.set("from", fromDate);
    const qs = params.toString();
    // Données time-sensitive (compteur de participants) : jamais le cache partagé
    // 24 h — les appelants gèrent leur propre cache court (60 s).
    const result = await fetchPaginatedApi(`/v1/kralove${qs ? `?${qs}` : ""}`, KralamoureEventSchema, {
        ...options,
        cacheFirst: false,
        revalidate: 0,
    });
    // Provide defaults for optional fields
    return result.data.map(event => ({
        ...event,
        participants_count: event.participants_count ?? 0,
        character_count: event.character_count ?? 0,
        messages_count: event.messages_count ?? 0,
    }));
}

export async function getKralamoureEventDetails(eventId: number, options?: FetchOptions): Promise<KralamoureEventDetails> {
    // Détail (participants) toujours frais : même règle que la liste Kralove.
    const result = await fetchApi(`/v1/kralove/${eventId}`, KralamoureEventDetailsSchema, {
        ...options,
        cacheFirst: false,
        revalidate: 0,
    });
    // Provide defaults for optional fields
    return {
        ...result,
        participants_count: result.participants_count ?? 0,
        character_count: result.character_count ?? 0,
        messages_count: result.messages_count ?? 0,
    };
}

export async function updateQuestSettings(
    slug: string,
    settings: QuestSettings,
    options: FetchOptions & { guildApiKey: string }
): Promise<QuestSettings> {
    if (!options.guildApiKey) {
        throw new MetamobApiError("UNAUTHORIZED", "Une clé API personnelle est requise pour modifier les paramètres.");
    }

    const headers: Record<string, string> = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Authorization": `Bearer ${options.guildApiKey}`
    };

    try {
        const response = await fetch(`${METAMOB_API_BASE}/v1/quests/${encodeURIComponent(slug)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(settings)
        });

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new MetamobApiError("UNAUTHORIZED", "Accès refusé. Vérifiez votre clé API personnelle.");
            }
            throw new MetamobApiError("API_ERROR", `Erreur ${response.status} lors de la mise à jour des paramètres`);
        }

        const json = await response.json();
        return QuestSettingsSchema.parse(json.data || json);
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;
        throw new MetamobApiError("API_ERROR", "Erreur réseau lors de la mise à jour des paramètres");
    }
}

export async function updateMonsterTradeParams(
    slug: string,
    monsterId: number,
    params: { trade_offer?: number | null; trade_want?: number | null },
    options: FetchOptions & { guildApiKey: string }
): Promise<void> {
    if (!options.guildApiKey) {
        throw new MetamobApiError("UNAUTHORIZED", "Une clé API personnelle est requise.");
    }

    const headers: Record<string, string> = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Authorization": `Bearer ${options.guildApiKey}`
    };

    // Doc officielle 21/12/2026 : `trade_offer` 0..owned, `trade_want` 0..99 ;
    // `null` = calcul automatique (NE PAS envoyer 0, qui verrouille un override manuel).
    const clamp = (v: number | null | undefined, max: number): number | null => {
        if (v === null || v === undefined) return null;
        if (Number.isNaN(v)) return null;
        return Math.min(max, Math.max(0, Math.trunc(v)));
    };
    // `trade_offer` est borné par `owned` côté API ; `owned` vaut au plus 99 (quantité max).
    const trade_offer = clamp(params.trade_offer, 99);
    const trade_want = clamp(params.trade_want, 99);
    // CodeQL js/request-forgery (#134) : le slug vient d'une action. On n'accepte qu'un
    // identifiant ASCII borné, et l'URL est construite sur l'origine fixe de l'API.
    if (!isSafeMetamobQuestSlug(slug)) {
        throw new MetamobApiError("API_ERROR", "Identifiant de quête invalide.");
    }
    if (!Number.isSafeInteger(monsterId) || monsterId <= 0) {
        throw new MetamobApiError("API_ERROR", "Identifiant de monstre invalide.");
    }
    const body = { trade_offer, trade_want };

    // Assainissement **inline** (CodeQL TaintedPath) : ne garde que [a-z0-9-], borné.
    const pathSlug = slug.replace(/[^a-z0-9-]/g, "").slice(0, 100);

    try {
        const base = new URL(METAMOB_API_BASE.endsWith("/") ? METAMOB_API_BASE : `${METAMOB_API_BASE}/`);
        const url = new URL(`v1/quests/${pathSlug}/monsters/${monsterId}/trade`, base);
        if (url.origin !== base.origin) {
            throw new MetamobApiError("API_ERROR", "Identifiant de quête invalide.");
        }
        const response = await fetch(url, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(body)
        });

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new MetamobApiError("UNAUTHORIZED", "Accès refusé.");
            }
            throw new MetamobApiError("API_ERROR", `Erreur ${response.status} lors de la mise à jour du trade`);
        }
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;
        throw new MetamobApiError("API_ERROR", "Erreur réseau");
    }
}

export async function updateMonsterQuantity(
    username: string,
    questSlug: string,
    monsterId: number,
    quantity: number,
    options: FetchOptions & { guildApiKey: string }
): Promise<void> {
    return bulkUpdateMonsters(questSlug, [{ monster_id: monsterId, quantity }], options);
}

export async function bulkUpdateMonsters(
    questSlug: string,
    monsters: { monster_id: number; quantity: number }[],
    options: FetchOptions & { guildApiKey: string }
): Promise<void> {
    if (!options.guildApiKey) {
        throw new MetamobApiError("UNAUTHORIZED", "Une clé API personnelle est requise pour modifier les quantités.");
    }
    
    // Doc officielle 21/12/2026 : quantité 0..99, 200 monstres max par lot.
    const payload = {
        monsters: monsters.slice(0, 200).map((monster) => ({
            monster_id: monster.monster_id,
            quantity: Math.min(99, Math.max(0, Math.trunc(monster.quantity))),
        })),
    };

    const headers: Record<string, string> = {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Authorization": `Bearer ${options.guildApiKey}`
    };

    const endpoint = `/v1/quests/${encodeURIComponent(questSlug)}/monsters`;

    try {
        const response = await fetch(`${METAMOB_API_BASE}${endpoint}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new MetamobApiError("UNAUTHORIZED", "Accès refusé. Vérifiez votre clé API personnelle.");
            }
            if (response.status === 404) {
                throw new MetamobApiError("NOT_FOUND", "Quête introuvable.");
            }
            if (response.status === 429) {
                throw new MetamobApiError("RATE_LIMIT", "Trop de requêtes. Veuillez patienter.");
            }
            throw new MetamobApiError("API_ERROR", `Erreur ${response.status} lors de la mise à jour bulk`);
        }
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;
        throw new MetamobApiError("API_ERROR", "Erreur réseau lors de la mise à jour bulk");
    }
}

export async function getServers(options?: FetchOptions): Promise<Server[]> {
    const result = await fetchPaginatedApi(`/v1/servers`, ServerSchema, options);
    return result.data;
}

export async function getGameVersions(options?: FetchOptions): Promise<GameVersion[]> {
    const result = await fetchPaginatedApi(`/v1/game-versions`, GameVersionSchema, options);
    return result.data;
}

/** Legacy Compatibility: getUserMonsters */
export async function getUserMonsters(username: string, options?: FetchOptions): Promise<MetamobMonster[]> {
    const profile = await getUserProfile(username, options);
    if (!profile.quests || profile.quests.length === 0) return [];

    const quest = profile.quests.find(q =>
        q.quest_template.id === 1 || // Unity (620)
        q.quest_template.id === 2 || // Retro (450)
        (q.quest_template.monster_count ?? 0) > 200 ||
        q.slug.includes("moisson")
    ) || profile.quests[0];

    if (!quest) return [];

    const details = await getQuestDetails(username, quest.slug, { ...options, limit: 500 });

    return details.monsters.map(m => {
        const normalized = normalizeQuestMonster(m, details.parallel_quests);
        return {
            ...normalized,
            nom: normalized.nameFr,
            slug: normalized.nameFr.toLowerCase().replace(/\s+/g, "-"),
            etat: normalized.state,
            quantite: normalized.owned,
            imageUrl: normalized.image,
            souszone: "",
            recherche: normalized.state === "MANQUANT",
            propose: normalized.state === "DOUBLON",
        };
    });
}

/** Legacy Compatibility: findMonsterOwners */
export async function findMonsterOwners(
    monsterId: number,
    memberPseudos: { metamobPseudo: string; profileId: string; displayName: string }[]
): Promise<MonsterOwner[]> {
    const owners: MonsterOwner[] = [];
    for (const member of memberPseudos) {
        try {
            const monsters = await getUserMonsters(member.metamobPseudo);
            const m = monsters.find(x => x.id === monsterId);
            if (m && m.quantite > 1) {
                owners.push({ ...member, quantite: m.quantite });
            }
        } catch { continue; }
    }
    return owners.sort((a, b) => b.quantite - a.quantite);
}

// -----------------------------------------------------------------------------
// HELPER FUNCTIONS
// -----------------------------------------------------------------------------

export function computeMonsterState(owned: number, parallelQuests: number = 1): MonsterState {
    const pq = Math.max(1, parallelQuests);
    if (owned <= 0) return "MANQUANT";
    if (owned > pq) return "DOUBLON";
    return "POSSEDE";
}

export function getMonsterTypeName(typeNameFr: string): "monstre" | "boss" | "archimonstre" {
    const formatted = typeNameFr.toLowerCase().trim();
    if (formatted.includes("archimonstre")) return "archimonstre";
    if (formatted.includes("gardien") || formatted.includes("boss")) return "boss";
    return "monstre";
}

export function normalizeQuestMonster(monster: QuestMonster, parallelQuests: number = 1): OcreMonster {
    const pq = Math.max(1, parallelQuests);
    const m = monster as any;

    // Use specific API fields from V2: quantity, owned, or amount
    let owned = Math.max(
        0,
        m.owned ?? 0,
        m.quantite ?? 0,
        m.quantity ?? 0,
        m.amount ?? 0,
        m.monster?.owned ?? 0,
        m.monster?.quantite ?? 0,
        m.monster?.quantity ?? 0,
        m.monster?.amount ?? 0
    );

    // [V2 FIX] If owned is 0/missing, infer from want/offer/status logic
    // status = owned - parallelQuests
    // Logic:
    // - Status defined: explicit.
    // - Offer > 0: means we have enough for quests + extras.
    // - Want > 0: means we are missing some.
    // - Want == 0 && Offer == 0: means we have exactly the count needed (Neutral/Green state).

    // Check if any explicit "owned" field was present (to distinguish from default 0)
    const hasExplicitOwned = m.owned !== undefined || m.quantite !== undefined || m.quantity !== undefined || m.amount !== undefined || m.monster?.owned !== undefined;

    if (!hasExplicitOwned) {
        if (m.status !== undefined) {
            owned = Math.max(0, m.status + pq);
        } else if ((m.offer ?? 0) > 0) {
            owned = pq + (m.offer ?? 0);
        } else if ((m.want ?? 0) > 0) {
            owned = Math.max(0, pq - (m.want ?? 0));
        } else {
            // Case: Want 0, Offer 0. 
            // In Metamob, this usually means "I have it" (Satisfied state).
            // Default to PQ.
            owned = pq;
        }
    }

    // Image URL construction
    const image = monster.image
        ? (monster.image.startsWith('http') ? monster.image : `https://www.metamob.fr/img/monsters/${monster.image}`)
        : "";

    const zones = (monster as any).zones?.map((z: any) => z.name?.fr).filter(Boolean) || [];
    const zoneName = zones.length > 0 ? zones.join(", ") : undefined;

    return {
        id: monster.monster_id ?? m.monster?.id ?? monster.reference?.id ?? monster.id,
        name: monster.name.fr,
        nameFr: monster.name.fr,
        nameEn: monster.name.en,
        image,
        levelMin: monster.level_min ?? 0,
        levelMax: monster.level_max ?? 0,
        type: monster.type ? getMonsterTypeName(monster.type.name.fr) : "monstre",
        typeId: monster.type?.id ?? 0,
        step: monster.step ?? 1,
        owned,
        status: monster.status ?? 0,
        state: computeMonsterState(owned, pq),
        zone: zoneName,
        trade_offer: monster.offer,
        trade_want: monster.want,
    };
}

export async function verifyMetamobUser(username: string, options?: FetchOptions): Promise<{ pseudo: string; serveur: string | null; serverId: number | null; questSlug: string | null; characterName: string | null } | null> {
    try {
        const profile = await getUserProfile(username, options);
        // Doc 11/11/2026 : `quest_template.quest_type.slug` est le moyen le plus
        // fiable d'identifier la quête Ocre ; les heuristiques restent en repli.
        const ocreQuest = profile.quests?.find(matchesOcreQuest);
        const targetQuest = ocreQuest || profile.quests?.[0];

        return {
            pseudo: profile.username,
            serveur: targetQuest?.server.name || null,
            serverId: targetQuest?.server.id || null,
            questSlug: targetQuest?.slug || null,
            characterName: targetQuest?.character_name || null,
        };
    } catch (error) {
        if (error instanceof MetamobApiError) throw error;
        return null;
    }
}
