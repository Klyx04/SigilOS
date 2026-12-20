/**
 * 🧭 Socle **providers** des données de jeu (lot 0) — contrat unique, pur et client-safe.
 *
 * Objectif : ne plus coupler le reste du code à DofusDB ou Dofensive. Chaque source déclare
 * ses **capacités** et son **rôle** ; une chaîne de résolution ordonnée indique dans quel
 * ordre les lire :
 *
 *   · `god-curation` — curation God : **toujours en tête, jamais écrasée** (non désactivable) ;
 *   · `client`        — source **primaire** (données de jeu à la version exacte du client) ;
 *   · `dofusdb`       — enrichissement / secours ;
 *   · `dofensive`     — enrichissement / secours.
 *
 * Bascule par provider (kill-switch) : `GAME_DATA_PROVIDER_<ID>=off` (ou `false`, `0`,
 * `disabled`). Un provider désactivé sort de la chaîne ; un siphon qui en dépend appelle
 * `assertGameDataProviderEnabled()` et **échoue explicitement** (fail-closed, jamais de repli muet).
 */

export type GameDataProviderId = "god-curation" | "client" | "dofusdb" | "dofensive";

export type GameDataProviderRole = "curation" | "primary" | "enrichment-fallback";

export type GameDataCapability =
    | "items"
    | "item_sets"
    | "recipes"
    | "effects"
    | "characteristics"
    | "monsters"
    | "spells"
    | "dungeons"
    | "quests"
    | "achievements"
    | "images";

export interface GameDataProviderDefinition {
    id: GameDataProviderId;
    label: string;
    role: GameDataProviderRole;
    /** Variable d'environnement de bascule (`null` = non désactivable, ex. curation God). */
    envVar: string | null;
    capabilities: readonly GameDataCapability[];
}

const ALL_CONTENT_CAPABILITIES: readonly GameDataCapability[] = [
    "items",
    "item_sets",
    "recipes",
    "effects",
    "characteristics",
    "monsters",
    "spells",
    "dungeons",
    "quests",
    "achievements",
    "images",
];

export const GAME_DATA_PROVIDERS: readonly GameDataProviderDefinition[] = [
    {
        id: "god-curation",
        label: "Curation God",
        role: "curation",
        envVar: null,
        capabilities: ALL_CONTENT_CAPABILITIES,
    },
    {
        id: "client",
        label: "Client Dofus local",
        role: "primary",
        envVar: "GAME_DATA_PROVIDER_CLIENT",
        capabilities: ALL_CONTENT_CAPABILITIES,
    },
    {
        id: "dofusdb",
        label: "DofusDB",
        role: "enrichment-fallback",
        envVar: "GAME_DATA_PROVIDER_DOFUSDB",
        capabilities: ALL_CONTENT_CAPABILITIES,
    },
    {
        id: "dofensive",
        label: "Dofensive",
        role: "enrichment-fallback",
        envVar: "GAME_DATA_PROVIDER_DOFENSIVE",
        capabilities: ["monsters", "spells", "dungeons", "images"],
    },
];

export type GameDataProviderEnv = Record<string, string | undefined>;

const DISABLED_VALUES = new Set(["off", "false", "0", "disabled", "non", "no"]);

/** Un provider est-il actif ? (défaut : oui ; seule une valeur explicite de désactivation le coupe.) */
export function isGameDataProviderEnabled(
    providerId: GameDataProviderId,
    env: GameDataProviderEnv = process.env as GameDataProviderEnv,
): boolean {
    const provider = GAME_DATA_PROVIDERS.find((p) => p.id === providerId);
    if (!provider || provider.envVar === null) return true;
    const raw = env[provider.envVar];
    if (typeof raw !== "string") return true;
    return !DISABLED_VALUES.has(raw.trim().toLowerCase());
}

/**
 * Chaîne ordonnée des providers pour une capacité : curation God d'abord, puis primary,
 * puis enrichment/fallback actifs déclarant la capacité.
 */
export function resolveGameDataProviderChain(
    capability: GameDataCapability,
    opts: { env?: GameDataProviderEnv; disabled?: readonly GameDataProviderId[] } = {},
): GameDataProviderId[] {
    const env = opts.env ?? (process.env as GameDataProviderEnv);
    const manuallyDisabled = new Set(opts.disabled ?? []);
    const ordered = [...GAME_DATA_PROVIDERS].sort((a, b) => {
        const rank: Record<GameDataProviderRole, number> = {
            curation: 0,
            primary: 1,
            "enrichment-fallback": 2,
        };
        return rank[a.role] - rank[b.role];
    });
    const chain: GameDataProviderId[] = [];
    for (const provider of ordered) {
        if (!provider.capabilities.includes(capability)) continue;
        if (provider.role === "curation") {
            chain.push(provider.id);
            continue;
        }
        if (manuallyDisabled.has(provider.id)) continue;
        if (!isGameDataProviderEnabled(provider.id, env)) continue;
        chain.push(provider.id);
    }
    return chain;
}

/** Fail-closed : lève si le provider requis est désactivé (message explicite, jamais muet). */
export function assertGameDataProviderEnabled(
    providerId: GameDataProviderId,
    env: GameDataProviderEnv = process.env as GameDataProviderEnv,
): void {
    if (isGameDataProviderEnabled(providerId, env)) return;
    const provider = GAME_DATA_PROVIDERS.find((p) => p.id === providerId);
    const varName = provider?.envVar ?? `GAME_DATA_PROVIDER_${providerId.toUpperCase()}`;
    throw new Error(
        `Provider game-data « ${provider?.label ?? providerId} » (${providerId.toUpperCase()}) désactivé par ${varName}.`,
    );
}
