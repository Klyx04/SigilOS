/**
 * Mode source des données de jeu — **qui a le droit d'écrire** une famille ?
 *
 * Objectif : client Dofus = source primaire souveraine (iso-jeu) ; DofusDB / Dofensive
 * restent en **secours dormant** (crons, scripts et données conservés, jamais supprimés).
 * Un seul écrivain par famille à la fois :
 *   · `client`  → le tooling client (réconciliation snapshot) est seul à écrire ; les
 *                 écrivains DofusDB/Dofensive de la famille font un no-op (zéro réseau,
 *                 zéro écriture) ;
 *   · `secours` → le ou les écrivains DofusDB/Dofensive reprennent la main (bascule
 *                 explicite, tracée côté God) tant que le client ne suit plus.
 *
 * Défaut : **bêta** → `client` (le tooling y tourne) ; partout ailleurs (local, prod
 * standby) → `secours` (les crons legacy continuent comme avant). Surcharge par famille :
 * `GAME_DATA_SOURCE_<FAMILLE>=client|secours` (valeur invalide = échec explicite,
 * jamais de repli silencieux).
 *
 * Module **PUR** (aucun import serveur/Prisma) : réutilisé par les crons, les cœurs de
 * siphon, la réconciliation auto et les tests.
 */

export type GameDataSourceOwner = "client" | "secours";

/**
 * Familles dont la propriété est pilotée par ce module.
 *  - `items` / `monsters` : écrivains DofusDB/Dofensive + lectures de secours (Passe D/E) ;
 *  - `maps` : cartes & salles tactiques — en `client`, base locale + registre statique +
 *    snapshot client `dungeon_maps`/`dungeons` seulement (échec explicite sinon) ; en `secours`,
 *    Dofensive redevient prioritaire pour le réseau ;
 *  - `images` : téléchargement à la volée des visuels par `/api/assets-dofus` (en `client`,
 *    le proxy sert le cache disque et renvoie le placeholder neutre sur cache-miss) ;
 *  - `spells` : catalogue des sorts (Passe F — snapshot client → `ClassSpellbook` #0 communs
 *    et grimoires 1-20 via `spell_variants`). En `client`, les écrivains DofusDB des sorts
 *    (`class-watch`/`CLASS_SPELLS`, `warmClassSpellbook`) sont dormants et `getClassSpells`
 *    lit la base seule.
 */
export type GameDataSourceFamily = "items" | "monsters" | "maps" | "images" | "spells";

export type GameDataSourceEnv = Record<string, string | undefined>;

export const GAME_DATA_SOURCE_ENV: Record<GameDataSourceFamily, string> = {
    items: "GAME_DATA_SOURCE_ITEMS",
    monsters: "GAME_DATA_SOURCE_MONSTERS",
    maps: "GAME_DATA_SOURCE_MAPS",
    images: "GAME_DATA_SOURCE_IMAGES",
    spells: "GAME_DATA_SOURCE_SPELLS",
};

const SOURCE_OWNERS: Readonly<Record<string, GameDataSourceOwner>> = {
    client: "client",
    secours: "secours",
};

/** Détection d'environnement bêta (miroir de `isBetaRuntime`, sans dépendance serveur). */
export function isBetaRuntimeEnv(env: GameDataSourceEnv = process.env as GameDataSourceEnv): boolean {
    const isBetaAppUrl = String(env.NEXT_PUBLIC_APP_URL ?? "").toLowerCase();
    const domain = String(env.DOMAIN_NAME ?? "").toLowerCase();
    const sentry = String(env.SENTRY_ENVIRONMENT ?? "").toLowerCase();
    return isBetaAppUrl.includes("beta.sigilos.fr") || domain.includes("beta") || sentry === "beta";
}

/**
 * Propriétaire de l'écriture pour une famille.
 * @throws si `GAME_DATA_SOURCE_<FAMILLE>` porte une valeur hors `client|secours`.
 */
export function resolveGameDataSourceOwner(
    family: GameDataSourceFamily,
    env: GameDataSourceEnv = process.env as GameDataSourceEnv,
): GameDataSourceOwner {
    const envVar = GAME_DATA_SOURCE_ENV[family];
    const raw = env[envVar];
    if (typeof raw === "string" && raw.trim() !== "") {
        const normalized = raw.trim().toLowerCase();
        const owner = SOURCE_OWNERS[normalized];
        if (!owner) {
            throw new Error(
                `Valeur invalide pour ${envVar} : « ${raw.trim().slice(0, 24)} » (attendu client|secours).`,
            );
        }
        return owner;
    }
    return isBetaRuntimeEnv(env) ? "client" : "secours";
}

/** L'écrivain legacy (DofusDB/Dofensive) de cette famille est-il dormant ? */
export function isLegacyWriterDormant(
    family: GameDataSourceFamily,
    env: GameDataSourceEnv = process.env as GameDataSourceEnv,
): boolean {
    return resolveGameDataSourceOwner(family, env) === "client";
}
