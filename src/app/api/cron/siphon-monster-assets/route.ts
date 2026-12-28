import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { verifyCronSecret } from "@/lib/cron-auth";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { recordCronExecution } from "@/lib/cron-telemetry";
import { ASSET_DIRS, ensureAssetDirsExist } from "@/lib/dofus-asset-siphon";
import {
    MIN_SPRITE_BYTES,
    assetIconRefFromInternalUrl,
    gfxIdFromDofusDbImageUrl,
    monsterEntityIdFromProxyImageUrl,
    planMissingSpriteWork,
    spriteAssetFileName,
} from "@/lib/dofus-monster-assets";
import { getUnityMonster } from "@/lib/unity-bestiary";
import { isLegacyWriterDormant } from "@/lib/game-data-source-mode";
import { readGameDataIconPackStatus } from "@/server/game-data-icon-pack";

export const dynamic = "force-dynamic";
/** Une passe peut durer : on borne le travail par `limit`, jamais par le temps. */
export const maxDuration = 300;

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const CONCURRENCY = 4;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 200;

/**
 * 🖼️ **Siphon hors ligne des visuels de monstres** (chantier `souverainete-images`, lot S1).
 *
 * Mesure du 09/11/2026 : le proxy `/api/assets-dofus` télécharge encore chez l'amont **au moment
 * de la requête**. Tant que ce cache n'est pas rempli, chaque vignette dépend d'un service qu'on
 * ne maîtrise pas — et une panne de téléchargement se traduit par un picto générique.
 *
 * Cette route **remplit le frigo** : pour chaque `Archimonstre` qui porte une image (`archimonstre`,
 * `boss` **et** `monstre`), elle écrit le WebP dans l'**espace apparence** (`<gfx>.sprite.webp`),
 * la clé que le proxy sert déjà. Ensuite, plus aucun appel réseau n'est nécessaire pour l'afficher.
 *
 * Rejouable après chaque mise à jour de contenu : seules les **nouvelles** apparences sont
 * téléchargées (les fichiers présents sont sautés).
 *
 * Idempotente : un fichier de plus de `MIN_SPRITE_BYTES` est sauté (aucune requête réseau).
 * Dry-run par défaut ; écrire exige `?apply=1`.
 *
 * Paramètres : `apply=1` · `limit` (1–200, défaut 100) · `offset` (pagination).
 */
export async function GET(req: NextRequest) {
    if (!verifyCronSecret(req)) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const startedAt = Date.now();
    const apply = req.nextUrl.searchParams.get("apply") === "1";
    const rawLimit = Number(req.nextUrl.searchParams.get("limit") ?? DEFAULT_LIMIT);
    const limit = Number.isFinite(rawLimit)
        ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(rawLimit)))
        : DEFAULT_LIMIT;
    const rawOffset = Number(req.nextUrl.searchParams.get("offset") ?? 0);
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0;

    const report = {
        apply,
        total: 0,
        alreadyThere: 0,
        siphoned: 0,
        failed: 0,
        remaining: 0,
        failures: [] as string[],
        sources: { archimonstre: 0, dungeons: 0, monsters: 0, titans: 0 },
        icons: {
            total: 0,
            alreadyThere: 0,
            planned: 0,
            siphoned: 0,
            failed: 0,
            remaining: 0,
            failures: [] as string[],
        },
    };

    try {
        // 🛌 Lot F7 : quand les images appartiennent au client (`images=client`, bêta) et que le
        // pack d'icônes client est installé, le siphon DofusDB n'a plus rien à faire (zéro réseau).
        // En `secours` ou sans pack installé, il reste le filet de sécurité historique.
        if (isLegacyWriterDormant("images")) {
            const iconPack = await readGameDataIconPackStatus();
            if (iconPack) {
                const skippedReport = {
                    apply,
                    skipped: true,
                    reason: "icons-client-f7",
                    iconPackClientVersion: iconPack.clientVersion,
                    installedAt: iconPack.installedAt,
                    total: 0,
                    alreadyThere: 0,
                    siphoned: 0,
                    failed: 0,
                    remaining: 0,
                    failures: [] as string[],
                    sources: { archimonstre: 0, dungeons: 0, monsters: 0, titans: 0 },
                    icons: { total: 0, alreadyThere: 0, planned: 0, siphoned: 0, failed: 0, remaining: 0, failures: [] as string[] },
                };
                logger.info("[siphon-monster-assets] en veille — icônes client F7 installées", {
                    apply,
                    clientVersion: iconPack.clientVersion,
                });
                await recordCronExecution("siphon_monster_assets", {
                    success: true,
                    durationMs: Date.now() - startedAt,
                    summary: `En veille — pack d'icônes client ${iconPack.clientVersion} installé (zéro réseau)`,
                    details: { apply, skipped: true, reason: "icons-client-f7", iconPackClientVersion: iconPack.clientVersion },
                });
                return NextResponse.json(skippedReport);
            }
        }

        const [archis, dungeons, monsters, titans] = await Promise.all([
            db.archimonstre.findMany({
                // **Tous** les types : la table porte les archis, les boss ET les monstres du
                // bestiaire. Le lot S1 ne couvrait que `archimonstre|boss` (la quête Ocre) ; pour
                // pouvoir couper le téléchargement dans le proxy sans multiplier les pictos, il faut
                // que **tout** ce que l'app affiche soit déjà dans le cache.
                where: { imageUrl: { not: null } },
                select: { name: true, imageUrl: true },
                orderBy: { name: "asc" },
            }),
            // Nouveaux donjons 3.8 (ex. Temple de Gargandyas, Ordalie des Justes, Échos
            // Hiératiques) : leurs boss n'existent pas encore dans `Archimonstre` mais leur
            // `Dungeon.imageUrl` porte le gfxId DofusDB du boss.
            db.dungeon.findMany({
                where: { imageUrl: { not: null } },
                select: { name: true, bossName: true, imageUrl: true },
                orderBy: { name: "asc" },
            }),
            db.monster.findMany({
                where: { imageUrl: { not: null } },
                select: { name: true, imageUrl: true },
                orderBy: { name: "asc" },
            }),
            db.titan.findMany({
                where: { imageUrl: { not: null } },
                select: { name: true, imageUrl: true },
                orderBy: { name: "asc" },
            }),
        ]);
        report.sources = {
            archimonstre: archis.length,
            dungeons: dungeons.length,
            monsters: monsters.length,
            titans: titans.length,
        };
        // Nouveaux contenus d'abord (donjons 3.8, Titans, puis bestiaire), legacy Archimonstre
        // ensuite : à égalité de `gfx`, le premier libellé gagne et les manquants récents
        // passent dans les toutes premières tranches.
        const rows = [
            ...dungeons.map((row) => ({ name: row.bossName || row.name, imageUrl: row.imageUrl })),
            ...titans,
            ...monsters,
            ...archis,
        ];

        // `gfxId` dédupliqué : deux noms peuvent partager une apparence.
        // Deux sources : URL DofusDB (`img/monsters/<gfx>.png`) ou URL proxy interne d'une ligne
        // `Monster` Passe E (`/api/assets-dofus/monsters/<id>`) → `gfxId` résolu par le bestiaire.
        const byGfx = new Map<string, string>();
        for (const row of rows) {
            let gfx = gfxIdFromDofusDbImageUrl(row.imageUrl);
            if (!gfx) {
                const entityId = monsterEntityIdFromProxyImageUrl(row.imageUrl);
                const unityMonster = entityId ? getUnityMonster(entityId) : null;
                if (unityMonster && unityMonster.gfxId > 0) gfx = String(unityMonster.gfxId);
            }
            if (gfx && !byGfx.has(gfx)) byGfx.set(gfx, row.name);
        }
        const all = [...byGfx.entries()];
        report.total = all.length;

        ensureAssetDirsExist();
        const dir = ASSET_DIRS.monsters;

        /** Idempotence : un fichier suffisamment gros est déjà servi par le proxy. */
        const isCached = (file: string) => {
            try {
                return fs.existsSync(file) && fs.statSync(file).size >= MIN_SPRITE_BYTES;
            } catch {
                return false;
            }
        };

        // ── Icônes de succès / challenges : même cache disque, même règle idempotente.
        // En mode `images=client`, un succès dont l'icône n'est pas dans le cache rend un
        // placeholder (succès « grisés »). On récolte les URLs internes utilisées en base
        // (`Challenge.iconUrl`, `DungeonAchievement.imageUrl`) et on télécharge les manquantes.
        // Le plan est calculé AVANT le découpage des monstres pour PARTAGER le budget `limit`
        // (au plus `limit` fetchs réseau par passe) et avant le dry-run pour un `remaining` exact.
        type IconRef = { type: "achievements" | "challenges"; id: string };
        let iconPlan: { slice: IconRef[]; alreadyThere: number; remaining: number } = {
            slice: [],
            alreadyThere: 0,
            remaining: 0,
        };
        try {
            const [challenges, achievements] = await Promise.all([
                db.challenge.findMany({
                    where: { iconUrl: { startsWith: "/api/assets-dofus/" } },
                    select: { iconUrl: true },
                }),
                db.dungeonAchievement.findMany({
                    where: { imageUrl: { startsWith: "/api/assets-dofus/" } },
                    select: { imageUrl: true },
                }),
            ]);
            const iconRefs = new Map<string, IconRef>();
            for (const row of [...challenges, ...achievements]) {
                const ref = assetIconRefFromInternalUrl(
                    (row as { iconUrl?: string | null; imageUrl?: string | null }).iconUrl ??
                        (row as { imageUrl?: string | null }).imageUrl ??
                        null
                );
                if (ref) iconRefs.set(`${ref.type}/${ref.id}`, ref);
            }
            const allIcons = [...iconRefs.values()];
            report.icons.total = allIcons.length;
            const iconCached = (ref: IconRef) => {
                const file = path.join(ASSET_DIRS[ref.type], `${ref.id}.webp`);
                try {
                    return fs.existsSync(file) && fs.statSync(file).size >= MIN_SPRITE_BYTES;
                } catch {
                    return false;
                }
            };
            const iconBudget = Math.max(1, Math.floor(limit / 2));
            iconPlan = planMissingSpriteWork(allIcons, iconCached, offset, iconBudget);
            report.icons.alreadyThere = iconPlan.alreadyThere;
            report.icons.remaining = iconPlan.remaining;
            report.icons.planned = iconPlan.slice.length;
        } catch (error) {
            report.icons.failed++;
            if (report.icons.failures.length < 20) {
                report.icons.failures.push(`collecte : ${String(error)}`);
            }
        }

        // Les manquants passent AVANT le découpage : un nouveau donjon/Titan (ajouté après
        // ~4 900 archis) est traité dès la passe courante, jamais noyé par le cache. Le budget
        // restant après les icônes garantit un total borné par `limit` fetchs par passe.
        const monsterLimit = Math.max(1, limit - iconPlan.slice.length);
        const plan = planMissingSpriteWork(
            all,
            ([gfx]) => isCached(path.join(dir, spriteAssetFileName(gfx))),
            offset,
            monsterLimit,
        );
        report.alreadyThere = plan.alreadyThere;
        report.remaining = plan.remaining + report.icons.remaining;
        const slice = plan.slice;

        if (!apply) {
            report.siphoned = slice.length;
            logger.info("[siphon-monster-assets] dry-run", {
                total: report.total,
                toSiphon: report.siphoned,
                alreadyThere: report.alreadyThere,
                remaining: report.remaining,
                sources: report.sources,
                icons: report.icons,
            });
            return NextResponse.json(report);
        }

        let cursor = 0;
        const worker = async () => {
            while (cursor < slice.length) {
                const [gfx, name] = slice[cursor++];
                const file = path.join(dir, spriteAssetFileName(gfx));

                try {
                    const res = await fetch(`https://api.dofusdb.fr/img/monsters/${gfx}.png`, {
                        headers: { "User-Agent": "SigilOS/1.0 (+https://sigilos.fr)" },
                        redirect: "error",
                        signal: AbortSignal.timeout(15_000),
                    });
                    if (!res.ok) {
                        report.failed++;
                        if (report.failures.length < 20) report.failures.push(`${gfx} (${name}) : HTTP ${res.status}`);
                        continue;
                    }
                    const raw = Buffer.from(await res.arrayBuffer());
                    if (raw.length === 0 || raw.length > MAX_IMAGE_BYTES) {
                        report.failed++;
                        if (report.failures.length < 20) report.failures.push(`${gfx} (${name}) : taille ${raw.length}`);
                        continue;
                    }
                    const webp = await sharp(raw).webp({ quality: 80, effort: 2 }).toBuffer();
                    fs.writeFileSync(file, webp);
                    report.siphoned++;
                } catch (error) {
                    report.failed++;
                    if (report.failures.length < 20) {
                        report.failures.push(`${gfx} (${name}) : ${String(error)}`);
                    }
                }
            }
        };

        await Promise.all(Array.from({ length: CONCURRENCY }, worker));

        // Téléchargement des icônes manquantes (plan calculé plus haut, avant le dry-run).
        if (iconPlan.slice.length > 0) {
            let iconCursor = 0;
            const iconWorker = async () => {
                while (iconCursor < iconPlan.slice.length) {
                    const ref = iconPlan.slice[iconCursor++];
                    const file = path.join(ASSET_DIRS[ref.type], `${ref.id}.webp`);
                    try {
                        const res = await fetch(`https://api.dofusdb.fr/img/${ref.type}/${ref.id}.png`, {
                            headers: { "User-Agent": "SigilOS/1.0 (+https://sigilos.fr)" },
                            redirect: "error",
                            signal: AbortSignal.timeout(15_000),
                        });
                        if (!res.ok) {
                            report.icons.failed++;
                            if (report.icons.failures.length < 20) {
                                report.icons.failures.push(`${ref.type}/${ref.id} : HTTP ${res.status}`);
                            }
                            continue;
                        }
                        const raw = Buffer.from(await res.arrayBuffer());
                        if (raw.length === 0 || raw.length > MAX_IMAGE_BYTES) {
                            report.icons.failed++;
                            if (report.icons.failures.length < 20) {
                                report.icons.failures.push(`${ref.type}/${ref.id} : taille ${raw.length}`);
                            }
                            continue;
                        }
                        const webp = await sharp(raw).webp({ quality: 80, effort: 2 }).toBuffer();
                        fs.writeFileSync(file, webp);
                        report.icons.siphoned++;
                    } catch (error) {
                        report.icons.failed++;
                        if (report.icons.failures.length < 20) {
                            report.icons.failures.push(`${ref.type}/${ref.id} : ${String(error)}`);
                        }
                    }
                }
            };
            await Promise.all(Array.from({ length: CONCURRENCY }, iconWorker));
        }

        logger.info("[siphon-monster-assets] passe terminée", {
            apply,
            total: report.total,
            siphoned: report.siphoned,
            alreadyThere: report.alreadyThere,
            failed: report.failed,
            remaining: report.remaining,
            sources: report.sources,
            icons: {
                siphoned: report.icons.siphoned,
                failed: report.icons.failed,
                remaining: report.icons.remaining,
            },
        });

        const complete = report.failed === 0 && report.icons.failed === 0 && report.remaining === 0;
        await recordCronExecution("siphon_monster_assets", {
            success: complete,
            durationMs: Date.now() - startedAt,
            summary: apply
                ? `${report.siphoned} visuel(s) + ${report.icons.siphoned} icône(s) siphonné(s), ${report.alreadyThere} déjà là, ${report.failed + report.icons.failed} échec(s), ${report.remaining} restant(s)`
                : `Dry-run : ${report.siphoned} visuel(s) + ${report.icons.planned} icône(s) à siphonner, ${report.alreadyThere} déjà là, ${report.remaining} restant(s)`,
            details: {
                apply,
                total: report.total,
                siphoned: report.siphoned,
                alreadyThere: report.alreadyThere,
                failed: report.failed,
                remaining: report.remaining,
                sources: report.sources,
                icons: report.icons,
            },
        });

        return NextResponse.json(report);
    } catch (error) {
        logger.error("[siphon-monster-assets] échec", { error: String(error) });
        await recordCronExecution("siphon_monster_assets", {
            success: false,
            durationMs: Date.now() - startedAt,
            summary: `Erreur : ${error instanceof Error ? error.message : String(error)}`,
        });
        return NextResponse.json({ error: "Siphon impossible" }, { status: 500 });
    }
}
