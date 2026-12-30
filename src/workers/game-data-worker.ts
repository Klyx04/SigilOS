import "dotenv/config";
import { UnrecoverableError, Worker } from "bullmq";
import {
    GAME_DATA_QUEUE_NAME,
    gameDataQueueOptions,
} from "../lib/queue/game-data-queue";
import {
    isBackgroundDataset,
    type GameDataBackgroundDataset,
} from "../lib/game-data-sync-state";
import {
    beginGameDataRun,
    finishGameDataRun,
    getGameDataWatchState,
    reportGameDataProgress,
    setGameDataWatchState,
} from "../server/game-data-sync-state-store";
import { logger } from "../lib/logger";
import { formatGameDataErrorLines } from "../lib/game-data-error-causes";
import { isLegacyWriterDormant } from "../lib/game-data-source-mode";

/**
 * 🔢 **Lot d'erreurs → cause** (chantier A3, 28/09/2026) : les passes qui produisent des erreurs
 * par item (BOUNTIES : 96 mesurées) publiaient `errors.slice(0, 3).join(" · ")` ⇒ le Tableau
 * montrait trois lignes brutes **sans un seul compteur**, et l'opérateur ne pouvait pas distinguer
 * « notre limite locale » de « DofusDB ne référence pas ce butin » (deux actions opposées).
 *
 * Ici : le **lot complet** part vers l'état (qui le regroupe : `lastError` chiffré +
 * `errorGroups`), et le détail regroupé part dans le journal du worker — la même vérité des deux
 * côtés, sans recalcul.
 */
function reportErrorBatch(dataset: GameDataBackgroundDataset, errors: readonly string[]): void {
    if (errors.length === 0) return;
    for (const line of formatGameDataErrorLines(errors)) {
        logger.warn(`[GameData][${dataset}] ${line}`);
    }
}

/**
 * Worker game-data — les siphons LOURDS tournent ici, côté serveur.
 *
 * 🎯 Audit 22/09/2026 : les siphons étaient pilotés par le NAVIGATEUR (boucles
 * d'appels dans le panneau) ⇒ fermer l'onglet perdait tout, aucun état, 429 en
 * boucle. Ici le travail vit dans la file : il **survit à la fermeture de l'onglet**,
 * BullMQ rejoue en exponentiell (attempts/backoff) et l'état est persisté dans Redis
 * (`beginGameDataRun` / `finishGameDataRun`) pour que le dashboard God affiche une
 * progression **vraie**.
 *
 * ⚠️ Seuls les datasets dont le cœur vit dans `src/lib` sont éligibles (pas de
 * session Next ici). **Huit le sont** (23/09/2026) : CATALOGUE
 * (`siphonDungeonMonstersDataset`), ANOMALY_BOSSES (`syncAnomalyBosses`),
 * ZONES (`syncZonesFromDofusDbCore`), FAMILIES (`syncMonsterFamiliesCore`),
 * ITEMS (`siphonAllGameItemsCore` / `siphonGameItemsIncrementalCore`),
 * REFERENTIALS (`syncMarketReferentialsCore`), QUESTS (`syncQuestDeltasCore`) et
 * BOUNTIES (`syncBounties`). Les autres gardent leurs boutons directs tant que
 * leur cœur n'a pas été descendu.
 */
type DofusDbSource = "prod" | "beta";

async function runBackgroundDataset(
    dataset: GameDataBackgroundDataset,
    opts: { incremental?: boolean; classIds?: readonly number[]; source?: DofusDbSource } = {},
) {
    if (dataset === "CATALOGUE") {
        const { siphonDungeonMonstersDataset } = await import("../lib/dungeon-monsters-siphon");
        await beginGameDataRun("CATALOGUE", { message: "Catalogue local (donjons & monstres)" });
        const result = (await siphonDungeonMonstersDataset()) as {
            totalDungeons?: number;
            totalMonsters?: number;
            success?: boolean;
        };
        await finishGameDataRun("CATALOGUE", {
            ok: result?.success !== false,
            message: result?.totalDungeons
                ? `${result.totalDungeons} donjons · ${result.totalMonsters ?? 0} monstres`
                : "Catalogue régénéré",
        });
        return result;
    }

    if (dataset === "CLASS_SPELLS") {
        const { siphonClassSpellbooksCore, CLASS_SPELLBOOK_CLASS_IDS } = await import("../lib/class-spells-siphon");
        const classIds = opts.classIds?.length ? opts.classIds : CLASS_SPELLBOOK_CLASS_IDS;
        await beginGameDataRun("CLASS_SPELLS", {
            message: `Grimoires de classes (DofusDB ${opts.source ?? "auto"}, ${classIds.length} classe(s))`,
        });
        if (isLegacyWriterDormant("spells")) {
            await finishGameDataRun("CLASS_SPELLS", {
                ok: true,
                message:
                    "source client propriétaire des sorts — écrivain DofusDB dormant " +
                    "(GAME_DATA_SOURCE_SPELLS=secours pour reprendre)",
                counts: { inserted: 0, updated: 0, unchanged: 0 },
            });
            return {
                classes: 0,
                spells: 0,
                grades: 0,
                icons: 0,
                failedIcons: 0,
                deferred: false,
                errors: [],
            };
        }
        const result = await siphonClassSpellbooksCore(
            async ({ done, total, message }) => {
                await reportGameDataProgress("CLASS_SPELLS", {
                    done,
                    total,
                    message: message ?? `${done}/${total}`,
                });
            },
            classIds,
            opts.source,
        );
        reportErrorBatch("CLASS_SPELLS", result.errors);
        await finishGameDataRun("CLASS_SPELLS", {
            ok: result.errors.length === 0,
            /**
             * 🧨 Constat du 26/10/2026 : le Tableau affichait « ✓ OK » à côté de
             * « 622 icône(s) (214 en échec) » — le verdict ne regardait que `errors`, jamais
             * `failedIcons`. Une passe qui rate 214 icônes n'est pas « OK » : elle est `PARTIAL`.
             */
            partial: result.failedIcons > 0,
            message:
                `${result.classes}/${classIds.length} grimoire(s) · ${result.spells} sort(s) · ` +
                `${result.icons} icône(s)${result.failedIcons > 0 ? ` (${result.failedIcons} en échec)` : ""}` +
                `${result.deferred ? " · limite locale atteinte, reprise au prochain passage" : ""}`,
            errors: result.errors,
        });
        return result;
    }

    // CLASSES : veille prod/bêta, manifeste persistant, assets des nouvelles classes.
    // Ne supprime jamais rien ; le code jouable reste une décision humaine.
    if (dataset === "CLASSES") {
        const { syncClassCatalogCore } = await import("../lib/class-catalog-siphon");
        await beginGameDataRun("CLASSES", { message: "Veille des classes (prod / bêta)" });
        const result = await syncClassCatalogCore({ apply: true, downloadIcons: true });
        await finishGameDataRun("CLASSES", {
            ok: result.success && result.iconErrors.length === 0,
            partial: result.iconErrors.length > 0,
            message: result.summary,
            errors: [...result.errors, ...result.iconErrors],
        });
        return result;
    }

    // ANOMALY_BOSSES : le cœur vit DÉJÀ dans `src/lib` (`syncAnomalyBosses`) — même
    // passe que le cron `sync-monster-stats`, déclenchable ici sans session Next.
    if (dataset === "ANOMALY_BOSSES") {
        const { syncAnomalyBosses } = await import("../lib/anomaly-boss-siphon");
        await beginGameDataRun("ANOMALY_BOSSES", {
            message: "Gardiens d'anomalie (DofusDB race 191 + Dofensive)",
        });
        const result = (await syncAnomalyBosses()) as {
            synced?: number;
            errors?: string[];
            guardians?: unknown[];
        };
        const batch = result?.errors ?? [];
        reportErrorBatch("ANOMALY_BOSSES", batch);
        await finishGameDataRun("ANOMALY_BOSSES", {
            ok: batch.length === 0,
            message: result?.guardians?.length
                ? `${result.guardians.length} gardiens (${result.synced ?? 0} écrits)`
                : "Gardiens d'anomalie synchronisés",
            errors: batch,
        });
        return result;
    }

    // ZONES / FAMILIES : cœurs descendus dans `src/lib` le 22/09/2026 — la boucle
    // était dans le navigateur (fermer l'onglet perdait la passe), elle est ici.
    if (dataset === "ZONES") {
        const { syncZonesFromDofusDbCore } = await import("../lib/zones-siphon");
        await beginGameDataRun("ZONES", { message: "Zones & sous-zones (DofusDB)" });
        const result = await syncZonesFromDofusDbCore(async ({ done, total }) => {
            await reportGameDataProgress("ZONES", { done, total, message: `${done} zone(s) / ${total}` });
        });
        await finishGameDataRun("ZONES", { ok: true, message: `${result.synced} zone(s) synchronisée(s)` });
        return result;
    }

    if (dataset === "FAMILIES") {
        const { syncMonsterFamiliesCore } = await import("../lib/monster-families-siphon");
        await beginGameDataRun("FAMILIES", { message: "Familles de monstres (DofusDB)" });
        const result = await syncMonsterFamiliesCore(async ({ done, total }) => {
            await reportGameDataProgress("FAMILIES", { done, total, message: `${done} / ${total}` });
        });
        await finishGameDataRun("FAMILIES", {
            ok: true,
            message: `${result.synced} famille(s) · ${result.monstersSynced} monstre(s)`,
        });
        return result;
    }

    // QUESTS : cœur descendu dans `src/lib` le 23/09/2026 (`quest-siphon`) — le cron
    // `data-watch` l'appelait déjà sans session : il suffisait de le remonter d'un étage.
    if (dataset === "QUESTS") {
        const { computeQuestDeltasCore, syncQuestDeltasCore, backfillQuestVisualsCore } = await import("../lib/quest-siphon");
        await beginGameDataRun("QUESTS", { message: "Quêtes (écarts DofusDB)" });
        const { deltas, totalLocal, totalRemote, backfillIds } = await computeQuestDeltasCore();
        // 📜 Le rattrapage du contenu (quêtes sans résumé stocké) voyage avec les écarts : il est
        // **borné par passe** (≈10 min à 30 req/min) et reprend à la suivante.
        //
        // 🖼️ Les visuels manquants (`GameQuest.imageUrl`) partent **en premier** : rattrapage local
        // par lots de 50 ids (24 requêtes max, sous le quota) ⇒ la vraie carte de chaque quête
        // apparaît dans la liste. Constat user du 27/09/2026 : 1 976/1 976 quêtes sans image.
        const visualsApplied = await backfillQuestVisualsCore();
        const deltaIds = new Set(deltas.map((d) => d.dofusDbId));
        const idsToSync = [...deltas.map((d) => d.dofusDbId), ...backfillIds.filter((id) => !deltaIds.has(id))];
        if (idsToSync.length === 0) {
            await finishGameDataRun("QUESTS", {
                ok: true,
                message:
                    `Aucune modification (nom/niveaux/contenu) — ${totalLocal} en base / ${totalRemote} chez DofusDB` +
                    (visualsApplied > 0 ? ` · ${visualsApplied} visuel(s) complété(s)` : ""),
            });
            return { totalLocal, totalRemote, synced: 0 };
        }
        await reportGameDataProgress("QUESTS", {
            done: 0,
            total: idsToSync.length,
            message: backfillIds.length > 0
                ? `${deltas.length} écart(s) + ${backfillIds.length} contenu(s) à rattraper`
                : `${deltas.length} quête(s) à synchroniser`,
        });
        const synced = await syncQuestDeltasCore(idsToSync);
        await finishGameDataRun("QUESTS", {
            ok: true,
            message:
                `${synced} quête(s) synchronisée(s) sur ${deltas.length} écart(s) détecté(s)` +
                (backfillIds.length > 0 ? ` · ${backfillIds.length} contenu(s) rattrapé(s)` : "") +
                (visualsApplied > 0 ? ` · ${visualsApplied} visuel(s) complété(s)` : ""),
        });
        return { totalLocal, totalRemote, synced };
    }

    // REFERENTIALS : cœur descendu dans `src/lib` le 23/09/2026 (il ne dépendait
    // que de DofusDB + Prisma : aucune session Next n'était nécessaire).
    if (dataset === "REFERENTIALS") {
        const { syncMarketReferentialsCore } = await import("../lib/market/referential-siphon");
        await beginGameDataRun("REFERENTIALS", { message: "Référentiels (effets & caractéristiques)" });
        const result = await syncMarketReferentialsCore();
        // 🚦 Message HONNÊTE (chantier A2, renforcé en A5 le 28/09/2026) : une page abandonnée sur
        // NOTRE limite locale (30 req/min partagées) ne doit pas s'annoncer « page DofusDB en
        // échec », et n'est **pas** un échec de passe — seule une page non rendue par DofusDB l'est.
        const failedNote = result.failedPages.length > 0
            ? `${result.failedPages.length} page(s) non rendues par DofusDB`
            : "";
        const throttleNote = result.throttledPages.length > 0
            ? `${result.throttledPages.length} page(s) en attente sur notre limite locale (30 req/min partagées)`
            : "";
        const note = [failedNote, throttleNote].filter(Boolean).join(" · ");
        await finishGameDataRun("REFERENTIALS", {
            ok: result.failedPages.length === 0,
            message:
                `${result.effects} effet(s) · ${result.characteristics} caractéristique(s) lus` +
                (note ? ` ⚠️ ${note}` : ""),
            error: failedNote ? `Référentiel incomplet — ${failedNote}` : undefined,
        });
        return result;
    }

    // ITEMS : cœur descendu dans `src/lib` le 23/09/2026 (21 776 items ≈ 436 lots de 50) — la
    // boucle vivait dans le NAVIGATEUR (un aller-retour d'action par lot, 429 en boucle,
    // fermer l'onglet perdait la passe). Ici elle vit dans la file, avec la progression
    // RÉELLE remontée depuis le `total` exposé par DofusDB.
    //
    // 🔭 23/09/2026 — **veille ciblée** : quand le job le demande (`incremental: true`) ET
    // qu'un filigrane existe, on ne demande à DofusDB que `updatedAt[$gt]=<filigrane>`
    // (mesuré : 46 items sur 30 jours au lieu de 21 776). Le filigrane est amorcé par la
    // première passe complète et n'avance **que** sur une passe non tronquée.
    if (dataset === "ITEMS") {
        if (isLegacyWriterDormant("items")) {
            // Secours dormant : aucun appel réseau, aucune écriture et **filigrane inchangé**
            // (sinon les changements DofusDB survenus pendant la veille seraient sautés au retour).
            await beginGameDataRun("ITEMS", { message: "Source client — DofusDB dormant" });
            await finishGameDataRun("ITEMS", {
                ok: true,
                message:
                    "source client propriétaire des items — écrivain DofusDB dormant " +
                    "(GAME_DATA_SOURCE_ITEMS=secours pour reprendre)",
                counts: { inserted: 0, updated: 0, unchanged: 0 },
            });
            return { inserted: 0, updated: 0, processed: 0, batches: 0, recipesFilled: 0, deferred: false, nextSkip: 0 };
        }
        const { siphonAllGameItemsCore, siphonGameItemsIncrementalCore } = await import("../lib/game-items-siphon");
        const watch = await getGameDataWatchState("ITEMS");

        if (opts.incremental && watch?.since) {
            await beginGameDataRun("ITEMS", { message: `Veille ciblée depuis ${watch.since}` });
            const result = await siphonGameItemsIncrementalCore(watch.skip, watch.since, async ({ done, total }) => {
                await reportGameDataProgress("ITEMS", {
                    done,
                    total,
                    message: `${done} / ${total ?? "?"} item(s) modifié(s)`,
                });
            });
            // Passe complète ⇒ filigrane = le plus récent vu ; passe tronquée OU différée
            // (limite locale) ⇒ on garde le filigrane et on mémorise le lot de reprise
            // (aucun item sauté, aucune boucle).
            const partial = result.truncated || result.deferred;
            await setGameDataWatchState("ITEMS", {
                since: partial ? watch.since : result.nextWatermark ?? watch.since,
                skip: partial ? result.nextSkip : 0,
            });
            const unchanged = Math.max(0, result.processed - result.inserted - result.updated);
            /**
             * 🧭 « 0 · 0 · 0 » n'est PAS une panne (chantier A5, 28/09/2026 — capture user :
             * « Veille : 0 créé(s) · 0 modifié(s) · 0 inchangé(s) », lu comme un échec) : quand
             * DofusDB ne renvoie **aucun** item modifié depuis le filigrane, il n'y avait rien à
             * faire — on le dit avec ces mots au lieu d'aligner trois zéros muets.
             */
            const detail = result.processed === 0 && !result.deferred
                ? "aucun item modifié chez DofusDB depuis le filigrane (rien à faire)"
                : `${result.inserted} créé(s) · ${result.updated} modifié(s) · ${unchanged} inchangé(s)`;
            await finishGameDataRun("ITEMS", {
                ok: true,
                message:
                    `Veille ciblée depuis ${watch.since} : ${detail}` +
                    (result.truncated ? " · plafond atteint, reprise au prochain passage" : "") +
                    // 🔶 Limite LOCALE (notre budget partagé, pas DofusDB) : la page est mise
                    // en attente et reprise au prochain passage — ce n'est pas un échec
                    // (même sémantique que `throttledPages` des référentiels).
                    (result.deferred ? " · limite locale atteinte, page mise en attente, reprise au prochain passage" : ""),
                counts: { inserted: result.inserted, updated: result.updated, unchanged },
            });
            return result;
        }

        const startedAt = new Date().toISOString();
        await beginGameDataRun("ITEMS", { message: "Items & ressources (DofusDB)" });
        // 🩹 Reprise : si une passe complète précédente s'est arrêtée sur limite locale, le
        // filigrane est vide (`since: null`) et `skip` mémorise le lot atteint ⇒ on reprend
        // LÀ au lieu de repartir de zéro.
        let startSkip = !watch?.since && watch?.skip && watch.skip > 0 ? watch.skip : 0;
        let inserted = 0;
        let updated = 0;
        let processed = 0;
        let batches = 0;
        let recipesFilled = 0;
        let deferred = false;
        let nextSkip = startSkip;
        let throttleRetries = 0;
        const MAX_AUTO_THROTTLE_RETRIES = 60;

        for (;;) {
            const result = await siphonAllGameItemsCore(
                async ({ done, total }) => {
                    await reportGameDataProgress("ITEMS", {
                        done,
                        total,
                        message: `${done} / ${total ?? "?"} item(s)`,
                    });
                },
                { startSkip },
            );
            inserted += result.inserted;
            updated += result.updated;
            processed += result.processed;
            batches += result.batches;
            recipesFilled += result.recipesFilled ?? 0;

            if (!result.deferred) {
                deferred = false;
                break;
            }

            // Limite locale : ce n'est PAS une panne (ni DofusDB, ni la passe). On mémorise le
            // point de reprise puis on attend la fin de fenêtre et on continue tout seul.
            deferred = true;
            nextSkip = result.nextSkip;
            await setGameDataWatchState("ITEMS", { since: null, skip: nextSkip });
            throttleRetries += 1;
            const waitMs = Math.max(500, result.retryAfterMs ?? 20_000);
            if (throttleRetries > MAX_AUTO_THROTTLE_RETRIES) break;
            await reportGameDataProgress("ITEMS", {
                done: nextSkip,
                total: null,
                message: `limite locale atteinte — reprise automatique dans ${Math.ceil(waitMs / 1000)} s (lot ${nextSkip})`,
            });
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            startSkip = nextSkip;
        }

        const unchanged = Math.max(0, processed - inserted - updated);
        if (deferred) {
            // Point de reprise déjà sauvé ci-dessus : le bouton « En arrière-plan » reprendra
            // au même lot. Statut OK (pas Échec rouge) : rien n'est perdu.
            await finishGameDataRun("ITEMS", {
                ok: true,
                message: `limite locale atteinte — passe en attente au lot ${nextSkip} (relancer « En arrière-plan » reprendra là, rien n'est perdu)`,
                counts: { inserted, updated, unchanged },
            });
            return { inserted, updated, processed, batches, recipesFilled, deferred: true, nextSkip };
        }

        // Passe complète : tout le catalogue a été vu ⇒ filigrane = le **début** de la passe
        // (conservateur : ce qui a bougé pendant la passe sera revu au tour suivant).
        await setGameDataWatchState("ITEMS", { since: startedAt, skip: 0 });
        await finishGameDataRun("ITEMS", {
            ok: true,
            message: processed === 0
                ? "aucun item renvoyé par DofusDB (rien à faire)"
                : `${processed} analysé(s) · ${inserted} créé(s) · ${updated} mis à jour` +
                  (recipesFilled > 0 ? ` · ${recipesFilled} recette(s)` : ""),
            counts: { inserted, updated, unchanged },
        });
        return { inserted, updated, processed, batches, recipesFilled, deferred: false, nextSkip };
    }

    const { syncBounties } = await import("../lib/bounty-siphon");
    await beginGameDataRun("BOUNTIES", { total: 5, message: "Avis de recherche (5 races)" });
    const result = (await syncBounties()) as {
        total?: number;
        synced?: number;
        errors?: string[];
        orphaned?: { id: string; dofusdbId: number | null; name: string; slug: string }[];
        orphanedTotal?: number;
        orphansComputed?: boolean;
    };
    const batch = result?.errors ?? [];
    reportErrorBatch("BOUNTIES", batch);
    // 🔶 Instantané « orphelins » pour la revue God (passe complète : seule source fiable).
    if (result?.orphansComputed) {
        const { setBountyOrphansSnapshot } = await import("../server/game-data-sync-state-store");
        await setBountyOrphansSnapshot(result.orphaned ?? [], result.orphanedTotal ?? 0);
    }
    await finishGameDataRun("BOUNTIES", {
        ok: batch.length === 0,
        message:
            (result?.total ? `${result.total} avis (${result.synced ?? 0} écrits)` : "Avis synchronisés") +
            (result?.orphansComputed ? ` · ${result.orphanedTotal ?? 0} orphelin(s) hors races (revue God)` : ""),
        errors: batch,
    });
    return result;
}

export const gameDataWorker = new Worker(
    GAME_DATA_QUEUE_NAME,
    async (job) => {
        // Lot 2 — traitement d'un snapshot client Dofus (journal + alerte God) : même file,
        // même worker, job identifié par `kind` (aucun dataset game-data classique).
        if (job.data?.kind === "client-snapshot") {
            const snapshotId = typeof job.data?.snapshotId === "string" ? job.data.snapshotId : "";
            if (!snapshotId) {
                throw new UnrecoverableError("snapshotId manquant pour le job client-snapshot");
            }
            const { processClientSnapshotCompletion } = await import(
                "../server/game-data-client-snapshot-processor"
            );
            logger.info(`[GameData] Traitement snapshot client: ${snapshotId}`);
            try {
                return await processClientSnapshotCompletion(snapshotId);
            } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                logger.error(`[GameData] Snapshot client échoué (${snapshotId}): ${message}`, {
                    stack: e instanceof Error ? e.stack : undefined,
                });
                throw e;
            }
        }
        const dataset = job.data?.dataset as GameDataBackgroundDataset;
        if (!dataset || !isBackgroundDataset(dataset)) {
            // Dataset inconnu : aucune tentative supplémentaire n'a de sens.
            throw new UnrecoverableError(`Dataset game-data inconnu: ${String(job.data?.dataset)}`);
        }
        logger.info(`[GameData] Siphon en arrière-plan démarré: ${dataset}`);
        try {
            const result = await runBackgroundDataset(dataset, {
                // 🔭 `incremental: true` = pose par le cron de veille (passe ciblée additive).
                incremental: job.data?.incremental === true,
                // `CLASS_SPELLS` : passe ciblée d'une classe (bêta pour une preview).
                ...(Array.isArray(job.data?.classIds) && job.data.classIds.length
                    ? { classIds: job.data.classIds.map(Number).filter(Number.isInteger) }
                    : null),
                ...(job.data?.source === "prod" || job.data?.source === "beta"
                    ? { source: job.data.source }
                    : null),
            });
            logger.info(`[GameData] Siphon en arrière-plan terminé: ${dataset}`);
            return result;
        } catch (e) {
            const message = e instanceof Error ? e.message : String(e);
            await finishGameDataRun(dataset, { ok: false, error: message, errors: [message] });
            // ⚠️ La PILE est indispensable : « The argument 'filename' … Received undefined »
            // ne dit pas QUI passe `undefined` (leçon du 24/09/2026 : l'échec venait d'un appel
            // interne au bundle esbuild, invisible sans pile). Logs serveur uniquement.
            logger.error(`[GameData] Siphon en arrière-plan échoué (${dataset}): ${message}`, {
                stack: e instanceof Error ? e.stack : undefined,
            });
            throw e; // BullMQ rejoue (attempts/backoff) puis alerte en échec définitif
        }
    },
    {
        ...gameDataQueueOptions,
        concurrency: 1,
    },
);
