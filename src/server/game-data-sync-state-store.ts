/**
 * Persistance de l'état des siphons game-data (Redis).
 *
 * ⚠️ **Serveur uniquement** (importe `@/lib/redis` → `ioredis` → `dns`) : ne JAMAIS
 * l'importer depuis un composant client. Les règles pures et les types vivent dans
 * `@/lib/game-data-sync-state` (client-safe) — c'est ce module-là que consomment
 * les composants.
 *
 * 🐛 Incident du 22/09/2026 : ces fonctions vivaient dans `game-data-sync-state.ts`,
 * importé par `GameDataSyncStatePanel` (composant client) ⇒ le bundler suivait
 * `await import("@/lib/redis")` et échouait sur `Can't resolve 'dns'`. Séparation
 * pure/serveur actée + garde de test.
 *
 * Fail-open : Redis indisponible ⇒ lecture vide / écriture ignorée, jamais d'exception
 * (un siphon ne doit JAMAIS casser parce que l'état est indisponible).
 */

import {
    computePercent,
    emptyGameDataRunState,
    GAME_DATA_DATASETS,
    hydrateGameDataRunState,
    INTERRUPTED_RUN_ERROR,
    INTERRUPTED_RUN_MESSAGE,
    isInlineDataset,
    STALE_RUN_MESSAGE,
    type GameDataDataset,
    type GameDataRunCounts,
    type GameDataRunState,
} from "@/lib/game-data-sync-state";
import {
    capGameDataErrorGroups,
    combineGameDataRunError,
    groupGameDataErrors,
    summarizeGameDataErrors,
} from "@/lib/game-data-error-causes";
import type { ConditionUnknownBucket, ItemConditionsWatchSummary } from "@/lib/item-conditions-watch";

const KEY = (dataset: GameDataDataset) => `game-data:sync:${dataset}`;
const TTL_SECONDS = 7 * 24 * 3600;
const REDIS_TIMEOUT_MS = 500;

interface RedisLite {
    get(k: string): Promise<string | null>;
    set(k: string, v: string, mode?: string, ttl?: number): Promise<unknown>;
    mget(...keys: string[]): Promise<(string | null)[]>;
}

/** Redis borné + fail-open (même politique que `dofusdb-limiter`). */
async function withRedis<T>(work: (client: RedisLite) => Promise<T>): Promise<T | null> {
    try {
        const { redis } = await import("@/lib/redis");
        return await Promise.race([
            work(redis as unknown as RedisLite),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), REDIS_TIMEOUT_MS)),
        ]);
    } catch {
        return null;
    }
}

async function readState(dataset: GameDataDataset): Promise<GameDataRunState> {
    const raw = await withRedis((c) => c.get(KEY(dataset)));
    if (!raw) return emptyGameDataRunState(dataset);
    try {
        return hydrateGameDataRunState(dataset, JSON.parse(raw));
    } catch {
        return emptyGameDataRunState(dataset);
    }
}

async function writeState(state: GameDataRunState): Promise<void> {
    await withRedis((c) => c.set(KEY(state.dataset), JSON.stringify(state), "EX", TTL_SECONDS));
}

/** Démarre un run (bouton cliqué en direct, ou job pris par le worker). */
export async function beginGameDataRun(
    dataset: GameDataDataset,
    opts: { total?: number | null; message?: string } = {},
): Promise<void> {
    await writeState({
        ...emptyGameDataRunState(dataset),
        status: "RUNNING",
        total: opts.total ?? null,
        percent: computePercent(0, opts.total ?? null),
        message: opts.message ?? null,
        startedAt: new Date().toISOString(),
    });
}

/** Progression intermédiaire (appelée à chaque lot / race / classe). */
export async function reportGameDataProgress(
    dataset: GameDataDataset,
    patch: { done?: number; total?: number | null; message?: string },
): Promise<void> {
    const current = await readState(dataset);
    const total = patch.total !== undefined ? patch.total : current.total;
    const done = patch.done !== undefined ? patch.done : current.done;
    await writeState({
        ...current,
        status: "RUNNING",
        startedAt: current.startedAt ?? new Date().toISOString(),
        done,
        total: total ?? null,
        percent: computePercent(done, total),
        message: patch.message ?? current.message,
    });
}

/**
 * Fin de run : succès (OK, 100 %), succès **partiel** (PARTIAL) ou échec (ERROR + message lisible).
 *
 * `partial` (constat du 26/10/2026) : passe exécutée jusqu'au bout, mais des ressources
 * secondaires ont échoué sans invalider le travail (icônes de sorts, par exemple). Le run reste
 * « ok » (100 %, aucune erreur bloquante) mais son statut cesse de mentir : `PARTIAL`.
 *
 * 🔢 **Erreurs regroupées par cause** (chantier A3, 28/09/2026) : l'appelant peut désormais passer
 * le **lot complet** (`errors`, messages bruts) au lieu d'en choisir trois. Le regroupement et la
 * synthèse se font **ici, une fois** :
 *   · `lastError` = ligne courte chiffrée (« 96 erreur(s) : aucun butin référencé (92×) · … ») ;
 *   · `errorGroups` = compteurs par cause, bornés (`GAME_DATA_ERROR_GROUPS_MAX`).
 * `opts.error` (phrase de l'appelant, ex. « 2 race(s) en échec ») est **concaténé** au résumé par
 * cause — jamais substitué (mesure A5 : il écrasait le chiffre, cf. plus bas).
 */
export async function finishGameDataRun(
    dataset: GameDataDataset,
    opts: {
        ok: boolean;
        /** Passe exécutée mais **partielle** (ressources secondaires en échec) ⇒ statut `PARTIAL`. */
        partial?: boolean;
        message?: string;
        error?: string;
        /** Messages bruts du lot (jamais tronqués à 3 par l'appelant : le compteur vient d'ici). */
        errors?: readonly string[];
        counts?: GameDataRunCounts | null;
    } = { ok: true },
): Promise<void> {
    const current = await readState(dataset);
    const failures = opts.ok ? [] : (opts.errors ?? []);
    const groups = failures.length > 0 ? capGameDataErrorGroups(groupGameDataErrors(failures)) : null;
    await writeState({
        ...current,
        status: opts.ok ? (opts.partial ? "PARTIAL" : "OK") : "ERROR",
        percent: opts.ok ? 100 : current.percent,
        done: opts.ok && current.total ? current.total : current.done,
        message: opts.message ?? current.message,
        finishedAt: new Date().toISOString(),
        /**
         * 🧭 Le **chiffre** ne disparaît plus derrière la phrase (chantier A5, 28/09/2026) :
         * `opts.error` (« 2 race(s) en échec ») écrasait le résumé par cause ⇒ le God disait qu'il y
         * avait un échec **sans dire pourquoi ni combien**. Les deux se lisent maintenant ensemble :
         * « 2 race(s) en échec — 2 erreur(s) : race DofusDB indisponible (2×) ».
         */
        lastError: opts.ok
            ? null
            : combineGameDataRunError(opts.error, summarizeGameDataErrors(failures)) ?? current.lastError,
        // Une passe réussie efface les causes : garder un compteur d'erreurs d'hier à côté d'un
        // « OK » ferait douter du statut (même règle que `lastError`).
        errorGroups: opts.ok ? null : groups,
        // Bilan chiffré : écrit seulement quand la passe en fournit un (sinon on conserve le
        // précédent — un échec ne doit pas effacer « 46 modifiés » de la veille réussie).
        counts: opts.ok && opts.counts !== undefined ? opts.counts : current.counts,
    });
}

/**
 * Marque une passe **morte** (état `RUNNING` périmé — verdict tranché par `staleRunVerdict`) : le
 * Tableau ne doit jamais afficher « En cours » pour un travail qui n'existe pas. Deux incidents
 * mesurés : un job déjà en file (24/09/2026) et une passe `INLINE` interrompue par la fermeture de
 * l'onglet, qui n'était **jamais** réconciliée (10/10/2026).
 * Auto-réparation : la correction est **écrite**, donc le mensonge ne réapparaît pas au
 * prochain rafraîchissement.
 */
export async function markGameDataRunStale(dataset: GameDataDataset): Promise<GameDataRunState> {
    const current = await readState(dataset);
    // 🧩 Un dataset « dans l'onglet » n'a **pas** de file BullMQ : la seule cause d'un `RUNNING`
    // périmé est l'onglet fermé avant la fin. Le dire avec ces mots — « aucun job en file »
    // serait faux ici (même décision que `staleRunVerdict`, appliquée une seconde fois dans le
    // store pour que le message écrit soit le bon, quel que soit l'appelant).
    const inline = isInlineDataset(dataset);
    const next: GameDataRunState = {
        ...current,
        status: "ERROR",
        percent: current.percent,
        message: inline ? INTERRUPTED_RUN_MESSAGE : STALE_RUN_MESSAGE,
        finishedAt: new Date().toISOString(),
        lastError: inline
            ? INTERRUPTED_RUN_ERROR
            : "État périmé : aucun job en file (passe interrompue).",
        // Les causes de la passe **précédente** ne décrivent pas cet échec-là : on ne les montre pas.
        errorGroups: null,
    };
    await writeState(next);
    return next;
}

/**
 * 🔭 **Filigrane de veille** — ce que DofusDB a déjà servi à ce dataset.
 *
 * Persistant (⚠️ **sans TTL**, contrairement à l'état de run) : s'il disparaissait, la
 * veille ciblée retomberait sur une passe complète (correct mais lent). `skip` permet de
 * **reprendre** une passe ciblée interrompue par le plafond, sans jamais sauter d'item.
 */
const WATCH_KEY = (dataset: GameDataDataset) => `game-data:watch:${dataset}`;

export interface GameDataWatchState {
    /** Dernier `updatedAt` distant traité (ISO). */
    since: string | null;
    /** Pagination de reprise (`0` en régime normal). */
    skip: number;
}

export async function getGameDataWatchState(dataset: GameDataDataset): Promise<GameDataWatchState | null> {
    const raw = await withRedis((c) => c.get(WATCH_KEY(dataset)));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<GameDataWatchState>;
        return { since: typeof parsed.since === "string" ? parsed.since : null, skip: Number(parsed.skip) || 0 };
    } catch {
        return null;
    }
}

export async function setGameDataWatchState(dataset: GameDataDataset, state: GameDataWatchState): Promise<void> {
    await withRedis((c) => c.set(WATCH_KEY(dataset), JSON.stringify(state)));
}

// ─── Filigrane du référentiel des panoplies (26/10/2026) ─────────────────────
// Les panoplies ne sont pas un `GameDataDataset` (pas de worker : le cœur vit dans
// `src/lib/item-sets-siphon.ts` et tourne dans le cron `data-watch`). Elles ont donc leur
// propre filigrane, **sans TTL** comme celui de la veille ciblée : un filigrane perdu provoque
// une relecture complète (correct, seulement plus lourd).

const ITEM_SETS_WATERMARK_KEY = "game-data:watch:item-sets";

/** Dernier `updatedAt` distant traité pour les panoplies (`null` = jamais de passe ciblée). */
export async function getItemSetsWatermark(): Promise<string | null> {
    const raw = await withRedis((c) => c.get(ITEM_SETS_WATERMARK_KEY));
    if (!raw) return null;
    const trimmed = raw.trim();
    return trimmed === "" || !Number.isFinite(Date.parse(trimmed)) ? null : trimmed;
}

/** Pose le filigrane des panoplies (fail-open : Redis indisponible ⇒ ignoré). */
export async function setItemSetsWatermark(value: string): Promise<void> {
    if (!Number.isFinite(Date.parse(value))) return;
    await withRedis((c) => c.set(ITEM_SETS_WATERMARK_KEY, value));
}

// ─── Filigrane des veilles delta (« rail » du 27/09/2026) ─────────────────────
//
// Les états ci-dessus (`since`/`skip`) décrivent une **passe ciblée** reprenable à l'intérieur
// d'une exécution. Le rail de veille (`src/lib/dofusdb-veille.ts`) a besoin de plus : un
// **filigrane monotone** (jamais de recul), le **restant mesuré** et la **date de la dernière
// passe réussie** — pour que la couverture d'un dataset soit chiffrée dans God au lieu d'être
// supposée. ⚠️ **Sans TTL**, comme le filigrane de veille ciblée : un filigrane perdu = un
// backfill complet à refaire (correct, mais lent).

export interface GameDataVeilleState {
    /** Dernière valeur acquise (`"31"` pour un id, ISO pour une date) — jamais réécrite à la baisse. */
    cursor: string | null;
    /** Restant estimé après la dernière passe (`null` si la source n'a pas donné de total). */
    remaining: number | null;
    /** Date de la dernière passe réussie (ISO). */
    lastPassAt: string | null;
}

const VEILLE_KEY = (datasetId: string) => `game-data:veille:${datasetId}`;

/** Lit le filigrane d'un dataset veillé (`null` si jamais passé, ou Redis indisponible). */
export async function getGameDataVeilleState(datasetId: string): Promise<GameDataVeilleState | null> {
    const raw = await withRedis((c) => c.get(VEILLE_KEY(datasetId)));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<GameDataVeilleState>;
        const remaining = Number(parsed.remaining);
        return {
            cursor: typeof parsed.cursor === "string" && parsed.cursor.trim() !== "" ? parsed.cursor : null,
            remaining: Number.isFinite(remaining) ? Math.max(0, Math.floor(remaining)) : null,
            lastPassAt: typeof parsed.lastPassAt === "string" ? parsed.lastPassAt : null,
        };
    } catch {
        return null;
    }
}

/** Écrit le filigrane d'un dataset veillé (fail-open : Redis indisponible ⇒ ignoré). */
export async function setGameDataVeilleState(datasetId: string, state: GameDataVeilleState): Promise<void> {
    await withRedis((c) => c.set(VEILLE_KEY(datasetId), JSON.stringify(state)));
}

/** Tous les états (un par dataset, jamais `null`) — lu par le tableau du dashboard God. */
export async function getGameDataRunStates(): Promise<GameDataRunState[]> {
    const raw = await withRedis((c) => c.mget(...GAME_DATA_DATASETS.map(KEY)));
    return GAME_DATA_DATASETS.map((dataset, i) => {
        const value = raw?.[i];
        if (!value) return emptyGameDataRunState(dataset);
        try {
            return hydrateGameDataRunState(dataset, JSON.parse(value));
        } catch {
            return emptyGameDataRunState(dataset);
        }
    });
}

// ─── Instantané « avis orphelins » (08/10/2026) ─────────────────────────────
// Écrit par les passes COMPLETES d'avis (cron `sync-monster-stats` phase 4, worker
// `BOUNTIES`), lu par God pour la revue + exclusion en masse. Fail-open comme le
// reste du store : Redis indisponible ⇒ snapshot absent, jamais d'exception.

const BOUNTY_ORPHANS_KEY = "game-data:bounties:orphans";

export interface BountyOrphansSnapshot {
    orphans: { id: string; dofusdbId: number | null; name: string; slug: string }[];
    total: number;
    updatedAt: string | null;
}

/** Lit le dernier instantané d'orphelins (`null` si jamais calculé). */
export async function getBountyOrphansSnapshot(): Promise<BountyOrphansSnapshot | null> {
    const raw = await withRedis((c) => c.get(BOUNTY_ORPHANS_KEY));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<BountyOrphansSnapshot>;
        const orphans = Array.isArray(parsed.orphans)
            ? parsed.orphans
                .filter((o) => o && typeof (o as { id?: unknown }).id === "string")
                .map((o) => {
                    // ⚠️ `Number(null)` vaut 0 : un `dofusdbId` absent doit rester `null`
                    // (0 est la sentinelle « exclusion par nom », jamais un id réel).
                    const rawId = (o as { dofusdbId?: unknown }).dofusdbId;
                    const numId = rawId == null || rawId === "" ? NaN : Number(rawId);
                    return {
                        id: String((o as { id?: unknown }).id ?? "").trim(),
                        dofusdbId: Number.isFinite(numId) ? Math.floor(numId) : null,
                        name: String((o as { name?: unknown }).name ?? "").trim(),
                        slug: String((o as { slug?: unknown }).slug ?? "").trim(),
                    };
                })
                .filter((o) => o.id !== "" && o.name !== "")
            : [];
        const total = Number.isFinite(Number(parsed.total)) ? Math.max(0, Math.floor(Number(parsed.total))) : orphans.length;
        return {
            orphans,
            total,
            updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        };
    } catch {
        return null;
    }
}

/** Écrit l'instantané d'orphelins (passe complète uniquement — voir `bounty-siphon`). */
export async function setBountyOrphansSnapshot(
    orphans: { id: string; dofusdbId: number | null; name: string; slug: string }[],
    total: number,
): Promise<void> {
    const payload: BountyOrphansSnapshot = {
        orphans: Array.isArray(orphans) ? orphans : [],
        total: Number.isFinite(Number(total)) ? Math.max(0, Math.floor(Number(total))) : 0,
        updatedAt: new Date().toISOString(),
    };
    await withRedis((c) => c.set(BOUNTY_ORPHANS_KEY, JSON.stringify(payload), "EX", TTL_SECONDS));
}

// ─── Veille des conditions d'équipement (26/10/2026) ─────────────────────────
// Instantané agrégé des conditions **non évaluables** (par élément + opérateur) et des types
// d'objet hors `VARIANT_SLOTS`. Écrit par `src/server/item-conditions-watch.ts`, lu par le cron
// `data-watch` (alerte God) et repassable à la demande. Fail-open comme le reste du store.

const ITEM_CONDITIONS_WATCH_KEY = "game-data:watch:item-conditions";

function hydrateUnknownBuckets(raw: unknown): ConditionUnknownBucket[] {
    if (!Array.isArray(raw)) return [];
    const buckets: ConditionUnknownBucket[] = [];
    for (const entry of raw.slice(0, 100)) {
        if (!entry || typeof entry !== "object") continue;
        const element = String((entry as { element?: unknown }).element ?? "").trim().slice(0, 60);
        const operator = String((entry as { operator?: unknown }).operator ?? "").trim().slice(0, 8);
        const count = Number((entry as { count?: unknown }).count);
        if (!Number.isFinite(count) || count <= 0) continue;
        buckets.push({ element, operator, count: Math.floor(count) });
    }
    return buckets;
}

/** Dernier instantané de veille des conditions (`null` si jamais calculé / Redis indisponible). */
export async function getItemConditionsWatchState(): Promise<ItemConditionsWatchSummary | null> {
    const raw = await withRedis((c) => c.get(ITEM_CONDITIONS_WATCH_KEY));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<ItemConditionsWatchSummary>;
        const num = (value: unknown) => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);
        return {
            items: num(parsed.items),
            atoms: num(parsed.atoms),
            unknownAtoms: num(parsed.unknownAtoms),
            unknown: hydrateUnknownBuckets(parsed.unknown),
            unknownTypes: Array.isArray(parsed.unknownTypes)
                ? parsed.unknownTypes.filter((t): t is string => typeof t === "string").slice(0, 100)
                : [],
            computedAt: typeof parsed.computedAt === "string" ? parsed.computedAt : "",
        };
    } catch {
        return null;
    }
}

/** Écrit l'instantané de veille (fail-open : Redis indisponible ⇒ ignoré). */
export async function setItemConditionsWatchState(state: ItemConditionsWatchSummary): Promise<void> {
    await withRedis((c) => c.set(ITEM_CONDITIONS_WATCH_KEY, JSON.stringify(state)));
}

// ─── Totaux distants du guetteur DofusDB (20/12/2026) ───────────────────────
// La nouveauté se mesure par écart avec le passage précédent (pas par comparaison au
// stock local, dont le périmètre diffère : items retirés/dépréciés, donjons curés…).
// **Sans TTL** : une référence perdue = un passage silencieux, pas une fausse alerte.

const DATA_WATCH_TOTALS_KEY = "game-data:watch:remote-totals";

export interface DataWatchRemoteTotals {
    items: number | null;
    dungeons: number | null;
    updatedAt: string | null;
}

export async function getDataWatchRemoteTotals(): Promise<DataWatchRemoteTotals | null> {
    const raw = await withRedis((c) => c.get(DATA_WATCH_TOTALS_KEY));
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<DataWatchRemoteTotals>;
        // ⚠️ `Number(null) === 0` : un total explicitement `null` (source injoignable ce
        // jour-là) doit rester `null`, sinon le passage suivant calculerait « 21881 nouveaux ».
        const num = (value: unknown) => {
            if (value === null || value === undefined || value === "") return null;
            const n = Number(value);
            return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
        };
        return {
            items: num(parsed.items),
            dungeons: num(parsed.dungeons),
            updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
        };
    } catch {
        return null;
    }
}

export async function setDataWatchRemoteTotals(totals: {
    items: number | null;
    dungeons: number | null;
}): Promise<void> {
    const count = (value: unknown) => {
        if (value === null || value === undefined) return null;
        const n = Number(value);
        return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
    };
    const payload: DataWatchRemoteTotals = {
        items: count(totals.items),
        dungeons: count(totals.dungeons),
        updatedAt: new Date().toISOString(),
    };
    await withRedis((c) => c.set(DATA_WATCH_TOTALS_KEY, JSON.stringify(payload)));
}

