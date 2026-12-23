"use server";

import { isSuperAdmin, canAccessBrick } from "@/server/actions/super-admin-actions";

/** Réponse générique du module (même forme que `game-data-actions`). */
type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

/**
 * Orchestration des siphons game-data — **un seul point d'entrée pour l'état**.
 *
 * 🎯 Audit 22/09/2026 : le dashboard God exposait ~50 boutons sans état lisible. Ici :
 *   · `getGameDataSyncStates()` : ce que le tableau affiche AVANT de cliquer
 *     (dernière exécution, dernière erreur, progression vraie) ;
 *   · `startGameDataSyncInBackground()` : met un siphon lourd en file (worker) — donc
 *     il survit à la fermeture de l'onglet ; **fail-closed** si aucun worker n'écoute
 *     (mieux vaut le dire que d'enfiler un job qui ne tournera jamais) ;
 *   · `reportGameDataSync()` / `finishGameDataSync()` : progression des siphons qui
 *     restent pilotés par l'interface (les autres datasets).
 */

import {
    GAME_DATA_DATASETS,
    isWatchedDataset,
    staleRunVerdict,
    type GameDataDataset,
    type GameDataRunState,
} from "@/lib/game-data-sync-state";
import {
    beginGameDataRun,
    finishGameDataRun,
    getGameDataRunStates,
    getGameDataWatchState,
    getItemConditionsWatchState,
    markGameDataRunStale,
    reportGameDataProgress,
} from "@/server/game-data-sync-state-store";
import type { ItemConditionsWatchSummary } from "@/lib/item-conditions-watch";
import {
    enqueueGameDataSync,
    isBackgroundDataset,
    isJobInFlight,
    gameDataQueue,
} from "@/lib/queue/game-data-queue";
import { logger } from "@/lib/logger";
import { sanitizeGameDataErrorMessages } from "@/lib/game-data-error-causes";
import {
    getGameDataChangeCounts,
    readGameDataChangeLogPage,
    type GameDataChangeLogPage,
    type GameDataChangeType,
    type GameDataJournalDataset,
} from "@/lib/game-data-changelog";
import { isGameDataClientDatasetName } from "@/lib/game-data-client-snapshots";
import { collectGameDataChangeReferential, type GameDataChangeReferential } from "@/lib/game-data-change-format";
import { loadMarketReferential } from "@/lib/market/referential";

/** Même garde que le module game-data (super-admin OU brique `game-data`). */
async function canAccessGameData(): Promise<boolean> {
    if (await isSuperAdmin()) return true;
    return canAccessBrick("game-data");
}

function isDataset(value: unknown): value is GameDataDataset {
    return typeof value === "string" && (GAME_DATA_DATASETS as readonly string[]).includes(value);
}

/**
 * État de tous les datasets (jamais `null` : un dataset jamais lancé est `IDLE`).
 *
 * 🔭 **Auto-réparation** (incident du 24/09/2026 : « En cours · il y a 1 h » alors que rien
 * ne tournait) : un état `RUNNING` **périmé** est confronté à ce qu'il implique — un dataset
 * d'arrière-plan est confronté à la **file** (un job peut vivre), un dataset « dans l'onglet »
 * est **tranché sans file** (il n'en a pas : c'est la fermeture de l'onglet qui a tué la passe —
 * incident du 10/10/2026, la ligne restait « En cours » pour toujours). Dans les deux cas on le
 * **dit** (et on l'écrit, pour que le mensonge ne réapparaisse pas au rafraîchissement suivant).
 * Le verdict vient de `staleRunVerdict` (module pur, une seule règle) ; le patch écrit, du store.
 */
export async function getGameDataSyncStates(): Promise<ActionResponse<GameDataRunState[]>> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    try {
        const states = await getGameDataRunStates();
        const reconciled = await Promise.all(
            states.map(async (state) => {
                const verdict = staleRunVerdict(state);
                if (verdict === "NONE") return state;
                if (verdict === "QUEUE") {
                    const job = await gameDataQueue.getJob(`game-data-${state.dataset}`).catch(() => null);
                    const inFlight = job ? isJobInFlight(await job.getState().catch(() => null)) : false;
                    if (inFlight) return state;
                }
                // Le store écrit le patch complet (message adapté au mode : onglet vs file) et le
                // renvoie : une seule vérité, aucun libellé recopié ici.
                return await markGameDataRunStale(state.dataset);
            }),
        );
        return { success: true, data: reconciled };
    } catch (error) {
        logger.error("[game-data-sync] getGameDataSyncStates:", error);
        return { success: false, error: "État indisponible" };
    }
}

/**
 * 🧩 **Veille des conditions d'équipement** — instantané lu par le Tableau God.
 *
 * Pourquoi cet écran : `evaluateDofusConditions` refuse une condition qu'il ne sait pas évaluer
 * (fail-closed), mais ce refus n'était **agrégé nulle part**. L'instantané (Redis,
 * `game-data:watch:item-conditions`, écrit par le cron `data-watch`) dit combien d'objets sont
 * conditionnés, combien d'atomes sont **non évaluables** (par élément + opérateur) et quels types
 * d'objet sortent de `VARIANT_SLOTS` — donc **avant** que les variantes se mettent à refuser.
 *
 * Lecture seule, fail-open (Redis indisponible ⇒ `data: null`, pas d'erreur bloquante).
 */
export async function getItemConditionsWatch(): Promise<ActionResponse<ItemConditionsWatchSummary | null>> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    try {
        return { success: true, data: await getItemConditionsWatchState() };
    } catch (error) {
        logger.error("[game-data-sync] getItemConditionsWatch:", error);
        return { success: false, error: "Veille indisponible" };
    }
}

/**
 * 🔍 **Journal des changements** d'un dataset — « quoi a changé, sur quelle fiche, avant → après »,
 * **sur combien** (« 300 derniers sur 471 ») et **en clair** (libellés d'effets résolus).
 *
 * C'est la réponse à « si une quête/fiche a été modifiée, je veux savoir **quoi** » : les cœurs
 * écrivent une entrée par fiche créée/modifiée (`recordGameDataChanges`), et cette action ne
 * fait que **lire** (rétention bornée : 30 j / 500 entrées par dataset).
 *
 * A3 (28/09/2026) : la réponse porte les **compteurs réels** (`counts`/`total`/`shown`/`limit`/`max`)
 * et le **référentiel** d'humanisation (`labels`/`effectLabels`) ⇒ la modale n'appelle jamais la base
 * elle-même et n'affiche plus d'identifiants bruts. `limit` est borné dans
 * `readGameDataChangeLogPage` (une seule source de borne : `GAME_DATA_CHANGELOG_PAGE_MAX`).
 */
export interface GameDataChangeLogPayload extends GameDataChangeLogPage {
    /** `characteristicId`/`effectId` → libellé FR (jamais deviné côté client). */
    referential: GameDataChangeReferential;
}

export async function getGameDataChangeLogAction(
    dataset: string,
    opts: { limit?: number; changeType?: GameDataChangeType | "ALL" } = {},
): Promise<ActionResponse<GameDataChangeLogPayload>> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    const journalDataset: GameDataJournalDataset | null = isDataset(dataset)
        ? dataset
        : isGameDataClientDatasetName(dataset)
          ? dataset
          : null;
    if (!journalDataset) return { success: false, error: "Dataset inconnu" };
    const changeType = opts.changeType ?? "ALL";
    if (!["ALL", "NEW", "MODIFIED", "REMOVED"].includes(changeType)) {
        return { success: false, error: "Filtre inconnu" };
    }
    try {
        const [page, referential] = await Promise.all([
            readGameDataChangeLogPage(journalDataset, { limit: opts.limit, changeType }),
            loadMarketReferential(),
        ]);
        // On ne renvoie **que** les libellés des ids réellement présents dans la page (jamais les
        // ~3 000 effets du référentiel complet) : la charge suit ce qui est affiché.
        const pruned = collectGameDataChangeReferential(page.rows, {
            labels: referential.labels,
            effectLabels: referential.effectLabels,
        });
        // La rétention vient du **serveur** : une seule source de vérité, jamais recopiée dans l'UI.
        return { success: true, data: { ...page, referential: pruned } };
    } catch (error) {
        logger.error("[game-data-changelog] lecture:", error);
        return { success: false, error: "Journal indisponible" };
    }
}

/** Compteurs par dataset (badge du bouton « Journal ») — une seule requête groupée. */
export async function getGameDataChangeSummary(): Promise<ActionResponse<Record<string, number>>> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    try {
        return { success: true, data: await getGameDataChangeCounts() };
    } catch (error) {
        logger.error("[game-data-changelog] compteurs:", error);
        return { success: false, error: "Journal indisponible" };
    }
}

/** Démarre un run suivi (siphon piloté par l'interface). */
export async function beginGameDataSync(
    dataset: string,
    total?: number | null,
    message?: string,
): Promise<ActionResponse> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    if (!isDataset(dataset)) return { success: false, error: "Dataset inconnu" };
    await beginGameDataRun(dataset, { total: total ?? null, message });
    return { success: true };
}

/** Progression (lot / race / classe) — appelée par les panneaux. */
export async function reportGameDataSync(
    dataset: string,
    patch: { done?: number; total?: number | null; message?: string },
): Promise<ActionResponse> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    if (!isDataset(dataset)) return { success: false, error: "Dataset inconnu" };
    await reportGameDataProgress(dataset, patch ?? {});
    return { success: true };
}

/**
 * Fin de run (succès ou échec lisible).
 *
 * 🔢 `errors` = **lot brut** des messages (facultatif). Il est **borné ici** (`sanitizeGameData
 * ErrorMessages` : types inconnus/aplatis, chaque message tronqué, liste plafonnée) avant d'entrer
 * dans le store, qui en tire `lastError` chiffré + `errorGroups` par cause. Aucune confiance dans
 * ce qu'envoie le client, y compris sur la taille.
 */
export async function finishGameDataSync(
    dataset: string,
    ok: boolean,
    message?: string,
    error?: string,
    errors?: unknown,
): Promise<ActionResponse> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    if (!isDataset(dataset)) return { success: false, error: "Dataset inconnu" };
    await finishGameDataRun(dataset, {
        ok,
        message,
        error,
        errors: sanitizeGameDataErrorMessages(errors),
    });
    return { success: true };
}

/**
 * Met un siphon lourd en file (worker) : il continue même si l'onglet est fermé.
 * Fail-closed : sans worker actif, on refuse et on renvoie l'utilisateur au bouton direct.
 *
 * 🔭 `options.incremental` = **veille ciblée** : le worker ne relira que ce que DofusDB a
 * modifié depuis le filigrane (`updatedAt[$gt]`). Refusée sans filigrane — une passe
 * complète doit d'abord l'amorcer (sinon DofusDB renverrait tout le catalogue en croyant
 * faire du ciblé).
 */
export async function startGameDataSyncInBackground(
    dataset: string,
    options: { incremental?: boolean } = {},
): Promise<ActionResponse<{ jobId: string | null }>> {
    if (!(await canAccessGameData())) return { success: false, error: "Non autorisé" };
    if (!isDataset(dataset) || !isBackgroundDataset(dataset)) {
        return { success: false, error: "Ce dataset ne se lance pas en arrière-plan (utilisez « ▶ Lancer ici »)." };
    }
    if (options.incremental && !isWatchedDataset(dataset)) {
        return { success: false, error: "Pas de veille par date pour ce dataset — lancez la passe complète." };
    }
    if (options.incremental) {
        const watch = await getGameDataWatchState(dataset);
        if (!watch?.since) {
            return {
                success: false,
                error: "Aucun filigrane de veille : lancez d'abord une passe complète (elle l'amorce).",
            };
        }
    }

    try {
        const workers = await gameDataQueue.getWorkers();
        if (!Array.isArray(workers) || workers.length === 0) {
            return {
                success: false,
                error: "Aucun worker en arrière-plan n'écoute la file — utilisez « ▶ Ici » (dans cet onglet) ou démarrez le worker.",
            };
        }
        const { jobId, outcome } = await enqueueGameDataSync(dataset, { incremental: options.incremental });
        if (outcome === "already-running") {
            // ⚠️ Ne PAS écrire « En cours » ici : ce serait mentir (incident du 24/09/2026 —
            // un `jobId` déjà présent faisait afficher « En cours » sans qu'aucun job ne tourne).
            return {
                success: false,
                error: "Un siphon tourne déjà pour ce dataset (ou attend en file) — patientez.",
            };
        }
        if (outcome === "unavailable" || !jobId) {
            return { success: false, error: "File indisponible (Redis) — utilisez « ▶ Ici »." };
        }
        await beginGameDataRun(dataset, {
            message: options.incremental ? "Veille ciblée en file d'attente (worker)" : "En file d'attente (worker)",
        });
        logger.info(`[game-data-sync] Job ${dataset} mis en file (${jobId})${options.incremental ? " [veille ciblée]" : ""}`);
        return { success: true, data: { jobId } };
    } catch (error) {
        logger.error("[game-data-sync] startGameDataSyncInBackground:", error);
        return { success: false, error: "Mise en file impossible — utilisez « ▶ Ici »." };
    }
}
