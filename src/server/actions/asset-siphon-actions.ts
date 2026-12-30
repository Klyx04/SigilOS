'use server';

import { db } from '@/lib/prisma';
import { isSuperAdmin, canAccessBrick } from '@/server/actions/super-admin-actions';
import { logger } from '@/lib/logger';
import fs from 'fs';
import path from 'path';
import {
    ASSET_DIRS,
    PUBLIC_ASSET_PATHS,
    getAssetStorageStats,
    siphonAndCompressImage,
    getLocalAssetUrl,
    getValidatedAssetUrl,
} from '@/lib/dofus-asset-siphon';
import { getDofensiveDungeonForBoss } from '@/server/actions/dofensive-actions';
import { getMonsterStats } from '@/server/actions/game-data-actions';
import { persistMonsterStat } from '@/lib/dofensive-sync';
import { bossMatchKey } from '@/lib/data-health';
import { deriveDofensiveMonsterName, resolveMonsterKey } from '@/lib/dofensive-boss';
import { getClassName } from '@/lib/dofusbook-utils';
import { getDofusClassByDofusbookId } from '@/lib/dofus-assets';
import { upsertClassSpellbookWithJournal, fetchClassSpellsFull } from '@/lib/class-spells-siphon';
import { isLegacyWriterDormant } from '@/lib/game-data-source-mode';
import { extractSpellIconId } from '@/lib/dofus-spell-normalize';
import { isLocalThrottleDeferredMessage } from '@/lib/dofusdb-throttle';
import {
    GUIDE_ICON_CHUNK_SIZE,
    RUSH_GUIDE_SLUG,
    guideResourceNumericIds,
    splitMissingGuideIcons,
} from '@/lib/rush-resources-preheat';
// Le CŒUR (téléchargement + WebP) vit dans le module d'assets : jamais importé par un composant
// client (il tire `sharp`). Le lanceur n'importe que la cadence pure.
import { siphonItemIconsBatchCore, type ItemIconSiphonResult } from '@/lib/dofus-asset-siphon';
// 🔥 Pré-chauffage du guide : les ressources viennent de **la même** agrégation que l'affichage.
import { aggregateRushResources } from '@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils';
import type { RushMilestone } from '@/types/rush-guide-types';

type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

// ─── Garde d'autorisation SuperAdmin / PIM ───────────────────────────────────
async function canManageSiphon(): Promise<boolean> {
    if (await isSuperAdmin()) return true;
    return canAccessBrick('game-data');
}

export interface SiphonDashboardStats {
    totalDungeons: number;
    totalMonsterStatsInDb: number;
    /** Donjons avec fiche < 24 h (vrai numérateur de couverture, cf. dry-run). */
    freshDungeons: number;
    totalDofensiveMapsInDb: number;
    /** Grimoires de classes persistés (`ClassSpellbook`, 19 max). */
    classSpellbooksWarmed: number;
    classSpellsStored: number;
    storage: {
        monstersCount: number;
        monstersSizeBytes: number;
        itemsCount: number;
        spellsCount: number;
        totalCount: number;
        totalSizeBytes: number;
        totalSizeFormatted: string;
    };
}

export interface SiphonInventoryItem {
    /**
     * Id **Ankama/DofusDB** du monstre — `null` quand le donjon n'expose aucun id numérique
     * (`dofusdbId` absent, aucune ligne `MonsterStat`).
     *
     * 🧨 Correction du 26/10/2026 : l'ancien code faisait `numericMonsterId || dj.id`, c'est-à-dire
     * qu'il **retombait sur le cuid Prisma du donjon** — affiché tel quel à l'opérateur
     * (`ID: #cmtb8m88…`) et transmis au proxy d'images (`/api/assets-dofus/monsters/<cuid>`),
     * qui ne peut rien résoudre. Mesure : **131 donjons sur 145** n'ont pas de `dofusdbId` ⇒ 90 %
     * de l'inventaire affichait un identifiant interne et une vignette sans source.
     */
    id: number | null;
    name: string;
    type: 'boss' | 'monster' | 'map';
    dungeonName?: string;
    level?: number;
    hasDbStat: boolean;
    hasLocalImage: boolean;
    hasDofensiveMap: boolean;
    remoteImageUrl?: string | null;
    localImageUrl?: string | null;
    lastSyncedAt?: string | null;
    /** Nom du monstre réellement siphonné pour les doubles boss (« Comte et Klime » → « Klime »). */
    resolvedMonsterName?: string | null;
}

/**
 * Récupère les métriques globales pour le tableau de bord d'autonomie.
 */

const FRESH_MS = 24 * 60 * 60 * 1000;

export async function getSiphonDashboardStats(): Promise<ActionResponse<SiphonDashboardStats>> {
    try {
        const [dungeons, statsRows, totalDofensiveMapsInDb, spellbooks] = await Promise.all([
            db.dungeon.findMany({ select: { bossName: true, name: true } }),
            db.monsterStat.findMany({ select: { monsterName: true, lastSyncedAt: true } }),
            db.dofensiveMap.count(),
            (async () => {
                try {
                    // `classId = 0` est le catalogue des sorts communs (Passe F) : hors grimoires de classes.
                    return await db.classSpellbook.findMany({
                        where: { classId: { gt: 0 } },
                        select: { classId: true, spellCount: true },
                    });
                } catch {
                    return []; // table absente (migration non jouée) → couverture 0, pas d'erreur.
                }
            })(),
        ]);

        const storageStats = getAssetStorageStats();

        const freshByKey = new Map<string, number>();
        for (const r of statsRows) {
            const k = bossMatchKey(r.monsterName);
            if (!k) continue;
            const t = r.lastSyncedAt ? new Date(r.lastSyncedAt).getTime() : NaN;
            if (Number.isFinite(t)) freshByKey.set(k, t);
        }
        const now = Date.now();
        let freshDungeons = 0;
        for (const d of dungeons) {
            const t = freshByKey.get(bossMatchKey(d.bossName || d.name));
            if (t !== undefined && now - t <= FRESH_MS) freshDungeons++;
        }

        return {
            success: true,
            data: {
                totalDungeons: dungeons.length,
                totalMonsterStatsInDb: statsRows.length,
                freshDungeons,
                totalDofensiveMapsInDb,
                classSpellbooksWarmed: spellbooks.length,
                classSpellsStored: spellbooks.reduce((n, r) => n + (r.spellCount || 0), 0),
                storage: {
                    monstersCount: storageStats.monsters.count,
                    monstersSizeBytes: storageStats.monsters.sizeBytes,
                    itemsCount: storageStats.items.count,
                    spellsCount: storageStats.spells.count,
                    totalCount: storageStats.totalCount,
                    totalSizeBytes: storageStats.totalSizeBytes,
                    totalSizeFormatted: storageStats.totalSizeFormatted,
                },
            },
        };
    } catch (error) {
        logger.error('[getSiphonDashboardStats] Erreur:', { error });
        return { success: false, error: 'Impossible de calculer les statistiques de siphon' };
    }
}

/**
 * Récupère l'inventaire filtrable des entités de donjon et monstres avec leur état de cache local.
 */
export async function getSiphonInventory(filters: {
    type?: 'all' | 'boss' | 'monster' | 'map';
    status?: 'all' | 'cached' | 'missing';
    search?: string;
    limit?: number;
    offset?: number;
} = {}): Promise<ActionResponse<{ items: SiphonInventoryItem[]; total: number }>> {
    try {
        const dungeons = await db.dungeon.findMany({
            orderBy: { level: 'asc' },
        });

        const monsterStatsRows = await db.monsterStat.findMany({
            select: { monsterId: true, monsterName: true, dungeonName: true, lastSyncedAt: true, stats: true },
        });
        const monsterStatsMap = new Map(monsterStatsRows.map((r) => [r.monsterName.toLowerCase(), r]));

        const dofensiveMaps = await db.dofensiveMap.findMany({
            select: { mapId: true, name: true, dungeonId: true },
        });
        const dofensiveMapSet = new Set(dofensiveMaps.map((m) => m.mapId));

        const items: SiphonInventoryItem[] = [];

        for (const dj of dungeons) {
            let bossKey = dj.bossName.toLowerCase().trim();
            if (bossKey.includes('reine nyee')) bossKey = 'reine nyee';
            if (bossKey.includes('dernier espoir') || bossKey.includes('eliocalypse')) bossKey = 'servitude';

            // Doubles boss (« Comte et Klime ») : le monstre réel est la queue du nom
            // (ou dofensiveMonsterName explicite). Sans ça, la fiche « Klime » en BDD
            // ne matche jamais la ligne « Comte et Klime » → hétérogénéité permanente.
            const explicitMonster = dj.dofensiveMonsterName?.trim() || null;
            const derivedTail = deriveDofensiveMonsterName(dj.bossName);
            const resolvedDisplay = explicitMonster
                || (derivedTail ? derivedTail.charAt(0).toUpperCase() + derivedTail.slice(1) : null);
            const resolvedKey = resolveMonsterKey(dj.dofensiveMonsterName, dj.bossName);

            const statRow = monsterStatsMap.get(resolvedKey)
                || monsterStatsMap.get(bossKey)
                || monsterStatsMap.get(dj.bossName.toLowerCase().trim());
            const statsData = (statRow?.stats as any) || null;

            let numericMonsterId: number | null = null;
            if (statRow?.monsterId && typeof statRow.monsterId === 'number') {
                numericMonsterId = statRow.monsterId;
            } else if (statsData?.id && typeof statsData.id === 'number') {
                numericMonsterId = statsData.id;
            } else if (dj.dofusdbId && typeof dj.dofusdbId === 'number') {
                numericMonsterId = dj.dofusdbId;
            }

            // ⚠️ Jamais de repli sur `dj.id` (cuid Prisma) : un identifiant interne n'est ni
            // affichable ni siphonnable (cf. `SiphonInventoryItem.id`). `null` = « id non résolu »,
            // que l'UI dit explicitement au lieu d'inventer une cible.
            const itemIdentifier = numericMonsterId ?? null;
            const remoteImg = statsData?.img || null;

            // Vérification de l'image locale sur disque
            const localImg = numericMonsterId ? getLocalAssetUrl('monsters', numericMonsterId, null) : null;
            const hasLocalImage = !!localImg;

            const hasDbStat = !!statRow;
            const hasDofensiveMap = dofensiveMaps.some(
                (m) => m.name.toLowerCase().includes(dj.name.toLowerCase()) || dj.name.toLowerCase().includes(m.name.toLowerCase())
            );

            items.push({
                id: itemIdentifier,
                name: dj.bossName,
                type: 'boss',
                dungeonName: dj.name,
                level: dj.level,
                hasDbStat,
                hasLocalImage,
                hasDofensiveMap,
                remoteImageUrl: remoteImg,
                localImageUrl: localImg,
                lastSyncedAt: statRow?.lastSyncedAt?.toISOString() || null,
                resolvedMonsterName: resolvedDisplay,
            });
        }

        // Application des filtres
        let filtered = items;
        if (filters.search && filters.search.trim()) {
            const q = filters.search.toLowerCase().trim();
            filtered = filtered.filter(
                (i) => i.name.toLowerCase().includes(q) || (i.dungeonName && i.dungeonName.toLowerCase().includes(q))
            );
        }

        if (filters.status === 'cached') {
            filtered = filtered.filter((i) => i.hasDbStat && i.hasLocalImage);
        } else if (filters.status === 'missing') {
            filtered = filtered.filter((i) => !i.hasDbStat || !i.hasLocalImage);
        }

        const total = filtered.length;
        const offset = filters.offset || 0;
        const limit = filters.limit || 50;
        const paginated = filtered.slice(offset, offset + limit);

        return { success: true, data: { items: paginated, total } };
    } catch (error) {
        logger.error('[getSiphonInventory] Erreur:', { error });
        return { success: false, error: 'Erreur lors du chargement de l\'inventaire de siphon' };
    }
}

/**
 * Lance le siphonnage et la compression WebP d'un lot d'images de monstres.
 * Anti-flag / stealth : concurrency 2 max avec jitter poli.
 */
export async function triggerBatchAssetSiphonAction(
    targets: Array<{ id: number | string; name: string; dungeonName?: string; remoteUrl?: string }>,
    options: { forceRefresh?: boolean } = {}
): Promise<ActionResponse<{ siphoned: number; skipped: number; errors: number; details: string[] }>> {
    // 🛡️ Garde DANS le try (même règle que `warmClassSpellbook` ci-dessous : une
    // exception du guard hors try = « An unexpected response… » opaque côté client).
    try {
        if (!(await canManageSiphon())) {
            return { success: false, error: 'Accès non autorisé' };
        }

        if (!Array.isArray(targets) || targets.length === 0) {
            return { success: false, error: 'Aucune cible sélectionnée' };
        }

    let siphoned = 0;
    let skipped = 0;
    let errors = 0;
    const details: string[] = [];

    // Traitement par lot avec concurrence limitée à 2 requêtes
    const queue = [...targets];
    const CONCURRENCY = 2;

    const worker = async () => {
        while (queue.length > 0) {
            const target = queue.shift();
            if (!target) break;

            const cleanName = typeof target.name === 'string' ? target.name.trim() : '';
            const cleanDungeon = typeof target.dungeonName === 'string' ? target.dungeonName.trim() : undefined;
            const isPureNumeric = typeof target.id === 'number' || (/^\d+$/.test(String(target.id).trim()));
            let monsterId = isPureNumeric ? parseInt(String(target.id).trim(), 10) : 0;
            // URL d'image réelle connue (prioritaire sur le pattern deviné :
            // l'ID logique ≠ toujours l'ID image, ex. Cadob 3220 → img 499).
            let knownImg: string | null = typeof target.remoteUrl === 'string' ? target.remoteUrl : null;

            try {
                // 1. Si on a un ID numérique, on interroge l'API DofusDB pour les stats
                if (monsterId > 0) {
                    try {
                        const directUrl = new URL('https://api.dofusdb.fr');
                        directUrl.pathname = `/monsters/${monsterId}`;
                        const directRes = await fetch(directUrl.toString(), {
                            headers: { 'User-Agent': 'SigilOS/1.0 (+https://sigilos.fr; Game Asset Cache)' },
                            signal: AbortSignal.timeout(8_000),
                        });
                        if (directRes.ok) {
                            const data = await directRes.json();
                            await persistMonsterStat({ ...data, dungeonName: cleanDungeon });
                            if (!knownImg && typeof data?.img === 'string') knownImg = data.img;
                        }
                    } catch {}
                }

                // 2. Si ID non présent ou introuvable, résolution par nom via getMonsterStats
                if (monsterId === 0 && cleanName) {
                    const statsRes = await getMonsterStats(cleanName, cleanDungeon, options.forceRefresh);
                    if (statsRes.success && statsRes.data) {
                        const parsedFromStats = parseInt(String(statsRes.data.id).replace(/[^0-9]/g, ''), 10);
                        if (Number.isInteger(parsedFromStats) && parsedFromStats > 0) {
                            monsterId = parsedFromStats;
                        }
                        if (!knownImg) {
                            const sImg = (statsRes.data as { img?: unknown; imageUrl?: unknown }).img
                                ?? (statsRes.data as { imageUrl?: unknown }).imageUrl;
                            if (typeof sImg === 'string') knownImg = sImg;
                        }
                    }
                }

                if (monsterId === 0) {
                    skipped++;
                    details.push(`⊘ [${cleanName}] -> Ignoré (ID monstre introuvable)`);
                    continue;
                }

                // 3. Télécharger et compresser en WebP local
                const result = await siphonAndCompressImage(knownImg, 'monsters', monsterId, options.forceRefresh);

                if (result.success) {
                    siphoned++;
                    details.push(`✓ [${cleanName}] -> ${result.localUrl} (${Math.round((result.sizeBytes || 0) / 1024)} Ko)`);
                } else {
                    errors++;
                    details.push(`✗ [${cleanName}] -> Échec: ${result.error}`);
                }

                // 4. Siphoner également la map Dofensive associée
                if (cleanDungeon) {
                    await getDofensiveDungeonForBoss(cleanName, cleanDungeon);
                }
            } catch (err) {
                errors++;
                details.push(`✗ [${cleanName}] -> Exception: ${String(err)}`);
            }
        }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker());
    await Promise.all(workers);

    logger.info(`[asset-siphon] Siphon par lot terminé : ${siphoned} réussis, ${errors} erreurs.`);

    return {
        success: true,
        data: { siphoned, skipped, errors, details },
    };
    } catch (error: any) {
        logger.error('[triggerBatchAssetSiphonAction] Error:', { error: error?.message });
        const detail = error?.message ? ` : ${error.message}` : "";
        return { success: false, error: `Siphon d'images impossible${detail}` };
    }
}

export interface ClassSpellbookWarmResult {
    classId: number;
    className: string;
    spells: number;
    grades: number;
    iconsSiphoned: number;
    iconsSkipped: number;
    iconsFailed: number;
    /** Budget local épuisé : les icônes restantes seront rejouées, aucun faux échec. */
    iconsDeferred: boolean;
}

/**
 * 🔥 Pré-chauffe le grimoire d'UNE classe (lots 1+2 : persistance DB + icônes disque).
 *
 * Un appel = une classe (~44 sorts) : le panneau God boucle 1→19 avec progression
 * (même pattern que les avis race par race — un appel de 19 classes d'un coup
 * dépasserait les timeouts). Idempotent : sorts re-fetchés + upsertés, icônes
 * déjà sur disque sautées sans appel réseau (`siphonAndCompressImage`).
 */
export async function warmClassSpellbook(classId: number): Promise<ActionResponse<ClassSpellbookWarmResult>> {
    const fallbackName = `Classe ${classId}`;
    // 🛡️ Garde DANS le try : une exception du guard (session, DB) hors try remonte
    // en "An unexpected response was received from the server" côté client (mesuré sur
    // la bêta le 08/10/2026 : 19/19 classes en échec opaque). Même règle que
    // `siphonDungeonMonstersDatasetAction` (`game-data-admin-actions.ts`).
    try {
        if (!(await canManageSiphon())) {
            return { success: false, error: 'Non autorisé' };
        }
        if (!Number.isInteger(classId) || !getDofusClassByDofusbookId(classId)) {
            return { success: false, error: 'Classe invalide' };
        }
        if (isLegacyWriterDormant("spells")) {
            return {
                success: false,
                error: 'Source client propriétaire des sorts — écrivain DofusDB dormant (GAME_DATA_SOURCE_SPELLS=secours pour reprendre).',
            };
        }

        const className = getClassName(classId) || fallbackName;
        const full = await fetchClassSpellsFull(classId);
        if (full.length === 0) {
            return { success: false, error: `Aucun sort récupéré pour ${className} (DofusDB injoignable ?)` };
        }

        // 🔁 Écriture + **journal des changements** par une seule porte (règle non dupliquée).
        await upsertClassSpellbookWithJournal(classId, className, full);

        let iconsSiphoned = 0;
        let iconsSkipped = 0;
        let iconsFailed = 0;
        let iconsDeferred = false;
        for (const sp of full) {
            const iconId = extractSpellIconId(sp);
            if (!sp.imageUrl || !iconId) {
                iconsSkipped++;
                continue;
            }
            try {
                // `success` = présent sur disque (déjà siphonné → 0 réseau, ou téléchargé).
                // Espace d'ICÔNE : `spells/sort_<iconId>.webp` (jamais l'id du sort).
                const res = await siphonAndCompressImage(sp.imageUrl, 'spells', iconId, false, {
                    fileName: `sort_${iconId}.webp`,
                });
                if (res.success) {
                    iconsSiphoned++;
                } else if (isLocalThrottleDeferredMessage(res.error)) {
                    iconsDeferred = true;
                    break;
                } else {
                    iconsFailed++;
                }
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (isLocalThrottleDeferredMessage(message)) {
                    iconsDeferred = true;
                    break;
                }
                iconsFailed++;
            }
        }

        logger.info(
            `[warmClassSpellbook] ${className}: ${full.length} sorts persistés, icônes OK=${iconsSiphoned} KO=${iconsFailed}` +
                `${iconsDeferred ? ' (limite locale atteinte, reprise au prochain passage)' : ''}.`,
        );
        return {
            success: true,
            data: {
                classId,
                className,
                spells: full.length,
                grades: full.reduce((n, s) => n + (s.grades?.length ?? 0), 0),
                iconsSiphoned,
                iconsSkipped,
                iconsFailed,
                iconsDeferred,
            },
        };
    } catch (error: any) {
        logger.error('[warmClassSpellbook] Error:', { error: error?.message, classId });
        // Le message interne est remonté (jamais d'échec muet) : c'est lui que le
        // Journal God affiche au lieu d'un « An unexpected response… » opaque.
        const detail = error?.message ? ` : ${error.message}` : "";
        return { success: false, error: `Warm impossible pour ${fallbackName}${detail}` };
    }
}

// ─── 🔥 Pré-chauffage des icônes du guide Rush Sylvestre ──────────────────────────────────────

/** Inventaire du pré-chauffage : ce que le guide demande, et ce qui manque déjà sur le disque. */
export interface GuideResourceIconTargets {
    /** Ids (id de jeu) encore **absents** du disque — la cible de la passe. */
    missing: number[];
    /** Ids déjà en cache local (rien à faire). */
    present: number[];
    /** Ressources sans id numérique : servies à la volée par le proxy, jamais pré-chauffables. */
    unmapped: number;
    /** Nombre total de ressources agrégées du guide (toutes étapes confondues). */
    total: number;
}

/**
 * 🎯 Ce qu'il faut pré-chauffer pour que la modale « Ressources à prévoir » du guide n'ait plus
 * **aucun** 404 : les icônes d'objets du guide absentes du disque.
 *
 * La liste vient de `aggregateRushResources` — la **même** source que l'affichage (guide interne,
 * overlay, page publique) : on ne redérive jamais les ressources ailleurs, donc une ressource
 * ajoutée au guide devient pré-chauffable sans toucher à ce fichier.
 */
export async function getGuideResourceIconTargets(
    slug: string = RUSH_GUIDE_SLUG,
): Promise<ActionResponse<GuideResourceIconTargets>> {
    try {
        if (!(await canManageSiphon())) {
            return { success: false, error: 'Accès non autorisé' };
        }
        // 📚 Import **différé** (patron de `data-health-actions`) : le module du guide tire
        // `next-auth` et toute la chaîne des actions de guide. Un import statique alourdirait
        // chaque chargement de CE module — y compris dans les tests qui ne s'en servent pas
        // (mesuré : `tests/unit/siphon-stats.test.ts` échouait au chargement).
        const { getPublicGuideDetail } = await import('@/server/actions/optimized-guide-actions');
        const guide = await getPublicGuideDetail(slug);
        if (!guide.success) {
            return { success: false, error: guide.error || 'Guide introuvable' };
        }
        if (!guide.guide) {
            return { success: false, error: 'Guide introuvable' };
        }
        // Les blocs du guide sont stockés en base (JSON `activityTags`) : on ne valide ici que la
        // **forme attendue** par l'agrégation, la même que celle des écrans (`aggregateRushResources`).
        const rawMilestones = (guide.guide as { milestones?: unknown }).milestones;
        const milestones = (Array.isArray(rawMilestones) ? rawMilestones : []) as unknown as RushMilestone[];
        const resources = aggregateRushResources(milestones);
        const ids = guideResourceNumericIds(resources);
        const { missing, present } = splitMissingGuideIcons(ids, (id) => !!getLocalAssetUrl('items', id, null));
        return {
            success: true,
            data: { missing, present, unmapped: Math.max(0, resources.length - ids.length), total: resources.length },
        };
    } catch (error: any) {
        logger.error('[getGuideResourceIconTargets] Error:', { error: error?.message, slug });
        return { success: false, error: 'Inventaire du guide impossible' };
    }
}

/**
 * 🔥 Pré-chauffe **une tranche** d'icônes d'objets (le panneau boucle dessus, comme pour les fiches
 * boss : un appel unique de plusieurs minutes casse). Même contrat que
 * `triggerBatchAssetSiphonAction` — et jamais de chemin deviné (cf. `siphonItemIconsBatchCore`).
 */
export async function triggerBatchItemIconSiphonAction(
    ids: number[],
): Promise<ActionResponse<ItemIconSiphonResult>> {
    try {
        if (!(await canManageSiphon())) {
            return { success: false, error: 'Accès non autorisé' };
        }
        if (!Array.isArray(ids) || ids.length === 0) {
            return { success: false, error: 'Aucune cible sélectionnée' };
        }
        // 🛡️ Bornage : jamais plus qu'une tranche, même si l'appelant en envoie davantage.
        const safeIds = ids.filter((id) => Number.isInteger(id) && id > 0).slice(0, GUIDE_ICON_CHUNK_SIZE);
        if (safeIds.length === 0) {
            return { success: false, error: 'Identifiants invalides' };
        }
        return { success: true, data: await siphonItemIconsBatchCore(safeIds) };
    } catch (error: any) {
        logger.error('[triggerBatchItemIconSiphonAction] Error:', { error: error?.message });
        const detail = error?.message ? ` : ${error.message}` : "";
        return { success: false, error: `Pré-chauffage impossible${detail}` };
    }
}
