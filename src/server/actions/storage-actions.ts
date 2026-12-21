"use server";

import { logger } from "@/lib/logger";

import { isSuperAdmin } from "./super-admin-actions";
import { db } from "@/lib/prisma";
import { PrismaClient } from "@prisma/client";
import { readdir, stat, unlink } from "fs/promises";
import { join, normalize } from "path";
import { existsSync } from "fs";
import { rateLimit } from "@/lib/ratelimit";
import { redis } from "@/lib/redis";
import { LOG_RETENTION_DAYS } from "@/lib/telemetry-retention-policy";
import {
    scanGuildOrphans,
    cleanupGuildOrphans as cleanupGuildOrphansCore,
    listOrphanGuildStorageFiles,
    deleteOrphanGuildStorageFile as deleteOrphanGuildStorageFileCore,
    isOrphanStorageScope,
    isKnownGuildIdentifier,
    type GuildOrphansReport,
    type GuildOrphansCleanupResult,
    type OrphanGuildStorageFile,
} from "@/server/guild-orphan-cleanup";

const kamaDb = db as unknown as PrismaClient;

// ─── Cache court (60s) du scan disque ──────────────────────────────────────────
// Le scan fait des `stat` récursifs sur le disque : on évite de le refaire à
// chaque ouverture de l'onglet God (perf/stabilité). Invalidation : 60s.
let storageScanCache: { at: number; data: StorageOverview } | null = null;
const STORAGE_SCAN_CACHE_TTL_MS = 60_000;
// Rapport orphelins de guildes (18 comptages + lecture de dossiers) : même cache court.
let orphanReportCache: { at: number; data: GuildOrphansReport } | null = null;
const ORPHAN_REPORT_CACHE_TTL_MS = 60_000;

// ─── Seuil de stockage par guilde ─────────────────────────────────────────────
const DEFAULT_GUILD_STORAGE_LIMIT = 512 * 1024 * 1024; // 512 Mo par défaut
const STORAGE_ALERT_KEY = (guildId: string) => `storage:alert:${guildId}`;
const STORAGE_ALERT_TTL_S = 24 * 60 * 60; // 1 alerte max / 24h par guilde
const STORAGE_CRITICAL_THRESHOLD = 85; // % — seuil « critique » (approche de la limite)
const STORAGE_CRITICAL_KEY = (guildId: string) => `storage:critical:${guildId}`;

export type PendingFile = {
    filename: string;
    url: string;
    sizeBytes: number;
    createdAt: Date;
    expiresAt: Date;
    submissionId: string;
    type: "MISSION" | "KAMA" | "ACHIEVEMENT";
    memberName: string;
};

export type GuildAsset = {
    type: "ICON" | "BANNER" | "PHOTO";
    url: string;
    label: string;
    isLocal: boolean;
    dbField?: AssetDbField; // used to clear the DB field after VPS deletion
};

export interface DiskFile {
    filename: string;
    url: string;
    sizeBytes: number;
    modifiedAt: Date;
    isPending?: boolean;
    expiresAt?: Date | string;
}

export type StorageGuildEntry = {
    guildId: string;
    discordGuildId: string;
    name: string;
    // disk stats
    missionsDir: string;
    missionsCount: number;
    missionsBytes: number;
    missionsFiles: DiskFile[];
    kamaDir: string;
    kamaCount: number;
    kamaBytes: number;
    kamaFiles: DiskFile[];
    // preuves prêts & coffre
    loansProofsDir: string;
    loansProofsCount: number;
    loansProofsBytes: number;
    loansProofsFiles: DiskFile[];
    presentationDir: string;
    presentationCount: number;
    presentationBytes: number;
    presentationFiles: DiskFile[];
    activeLoanProofs: number; // nb de prêts/coffre actifs avec proofUrl en DB
    // pending
    pendingMissions: number;
    pendingKamas: number;
    pendingFiles: PendingFile[];
    // guild assets
    assets: GuildAsset[];
    // achievement stats
    achievementDir: string;
    achievementCount: number;
    achievementBytes: number;
    achievementFiles: DiskFile[];
    // transcripts tickets
    transcriptsCount: number;
    transcriptsBytes: number;
    transcriptsFiles: DiskFile[];
    // seuil & utilisation
    totalBytes: number;
    limitBytes: number;
    usagePercent: number;
    overLimit: boolean;
};

export type StorageOverview = {
    guilds: StorageGuildEntry[];
    totalBytes: number;
    totalFiles: number;
    orphanFiles: DiskFile[];
    totalTranscriptsCount: number;
    totalTranscriptsBytes: number;
};

export type { GuildOrphansReport, GuildOrphansCleanupResult, OrphanGuildStorageFile };

export type GodTranscriptEntry = {
    id: string;
    ticketId: string;
    ticketNumber: number;
    creatorDiscordName: string;
    categoryName: string;
    guildId: string;
    discordGuildId: string;
    guildName: string;
    kind: "SHAREABLE" | "INTERNAL";
    sizeBytes: number;
    messageCount: number;
    secretToken: string;
    createdAt: Date;
    expiresAt: Date | null;
    partial: boolean;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function dirList(dirPath: string, urlBase: string): Promise<{ count: number; bytes: number; files: DiskFile[] }> {
    if (!existsSync(dirPath)) return { count: 0, bytes: 0, files: [] };
    try {
        const entries = await readdir(dirPath, { withFileTypes: true });
        const files: DiskFile[] = [];
        let bytes = 0;
        for (const f of entries) {
            if (!f.isFile()) continue;
            const s = await stat(join(dirPath, f.name));
            bytes += s.size;
            files.push({
                filename: f.name,
                url: `${urlBase}/${f.name}`,
                sizeBytes: s.size,
                modifiedAt: s.mtime,
            });
        }
        // Sort newest first
        files.sort((a, b) => b.modifiedAt.getTime() - a.modifiedAt.getTime());
        return { count: files.length, bytes, files };
    } catch (err) { 
        logger.error(`[StorageScan] Error readdir ${dirPath}`, { error: String(err) });
        return { count: 0, bytes: 0, files: [] }; 
    }
}

async function getPendingFilesForGuild(
    guildId: string,
    discordGuildId: string,
    cwd: string
): Promise<PendingFile[]> {
    const EXPIRY_MS = 24 * 60 * 60 * 1000;
    const pendingFiles: PendingFile[] = [];

    try {
        const missionSubs = await db.submission.findMany({
            where: { mission: { guildId }, status: "PENDING", proofUrl: { not: "" } },
            select: {
                id: true, proofUrl: true, createdAt: true,
                profile: { select: { discordNickname: true, pseudoDofus: true } },
            },
            orderBy: { createdAt: "asc" },
        });
        for (const sub of missionSubs) {
            if (!sub.proofUrl) continue;
            try {
                // Preuves de missions : essaye d'abord l'ancien chemin public (post-migration),
                // puis private_uploads (F-17) — robuste quel que soit l'historique. (Les preuves
                // de succès vivent désormais dans `guilds/{id}/achievements`, hors de ce dossier.)
                const fileName = sub.proofUrl.split("/").pop();
                if (!fileName) continue;
                let physicalPath = join(cwd, "public", "uploads", "proofs", discordGuildId, fileName);
                let s = await stat(physicalPath).catch(() => null);
                if (!s) {
                    physicalPath = join(cwd, "private_uploads", "proofs", discordGuildId, fileName);
                    s = await stat(physicalPath).catch(() => null);
                }
                if (!s) continue;
                pendingFiles.push({
                    filename: fileName || sub.id,
                    url: sub.proofUrl, sizeBytes: s.size,
                    createdAt: sub.createdAt,
                    expiresAt: new Date(sub.createdAt.getTime() + EXPIRY_MS),
                    submissionId: sub.id, type: "MISSION",
                    memberName: sub.profile?.discordNickname || sub.profile?.pseudoDofus || "Membre",
                });
            } catch (err) { }
        }
    } catch { }

    try {
        const kamaSubs = await (kamaDb as any).kamaDonation.findMany({
            where: { guildId, status: "PENDING", proofUrl: { not: "" } },
            select: {
                id: true, proofUrl: true, createdAt: true,
                profile: { select: { discordNickname: true, pseudoDofus: true } },
            },
            orderBy: { createdAt: "asc" },
        });
        for (const donation of kamaSubs) {
            if (!donation.proofUrl) continue;
            try {
                // Kamas are in /private_uploads/guilds/{id}/proofs/
                const fileName = donation.proofUrl.split("/").pop();
                const physicalPath = join(cwd, "private_uploads", "guilds", guildId, "proofs", fileName || "");
                const s = await stat(physicalPath);
                pendingFiles.push({
                    filename: fileName || donation.id,
                    url: donation.proofUrl, sizeBytes: s.size,
                    createdAt: donation.createdAt,
                    expiresAt: new Date(donation.createdAt.getTime() + EXPIRY_MS),
                    submissionId: donation.id, type: "KAMA",
                    memberName: donation.profile?.discordNickname || donation.profile?.pseudoDofus || "Membre",
                });
            } catch (err) { }
        }
    } catch { }


    return pendingFiles;
}

// ─── Main action ──────────────────────────────────────────────────────────────

export async function getStorageOverview(force = false): Promise<{ success: boolean; data?: StorageOverview; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    // `force=true` → invalide le cache court (60s) pour un re-scan immédiat.
    if (force) storageScanCache = null;

    // Cache court (60s) — évite le re-scan récursif du disque à chaque ouverture.
    if (storageScanCache && Date.now() - storageScanCache.at < STORAGE_SCAN_CACHE_TTL_MS) {
        return { success: true, data: storageScanCache.data };
    }

    try {
        const guilds = await db.guildConfig.findMany({
            select: {
                id: true, discordGuildId: true, name: true,
                iconUrl: true,
                presentationBannerUrl: true,
                presentationBannerType: true,
                presentationPhotoUrl: true,
                storageLimitBytes: true,
            } as any,
            orderBy: { name: "asc" },
        });

        const cwd = process.cwd();

        const entries: StorageGuildEntry[] = await Promise.all(
            guilds.map(async (g: any) => {
                const missionsDir = join(cwd, "private_uploads", "proofs", g.discordGuildId);
                const kamaDir = join(cwd, "private_uploads", "guilds", g.id, "proofs");
                // Les bannières/photos de présentation sont écrites par uploadGuildImage à la RACINE
                // du dossier guilde (pas dans un sous-dossier presentation/) → on scanne la racine.
                const presentationDir = join(cwd, "private_uploads", "guilds", g.id);

                const achievementDir = join(cwd, "private_uploads", "guilds", g.id, "achievements");

                const missionsUrlBase = `/api/storage/proofs/${g.discordGuildId}`;
                const kamaUrlBase = `/api/storage/guilds/${g.id}/proofs`;
                const presentationUrlBase = `/api/storage/guilds/${g.id}`;
                const achievementUrlBase = `/api/storage/guilds/${g.id}/achievements`;

                const [missionsList, kamaList, presentationList, achievementList, pendingFiles, transcriptsRows] = await Promise.all([
                    dirList(missionsDir, missionsUrlBase),
                    dirList(kamaDir, kamaUrlBase),
                    dirList(presentationDir, presentationUrlBase),
                    dirList(achievementDir, achievementUrlBase),
                    getPendingFilesForGuild(g.id, g.discordGuildId, cwd),
                    db.ticketTranscript.findMany({
                        where: { guildId: g.id },
                        include: { ticket: { select: { ticketNumber: true } } },
                        orderBy: { createdAt: "desc" },
                    }),
                ]);

                // Transcripts stats
                let transcriptsBytes = 0;
                const transcriptsFiles: DiskFile[] = transcriptsRows.map((t) => {
                    const bytes = t.sizeBytes || 0;
                    transcriptsBytes += bytes;
                    return {
                        filename: `Transcript #${t.ticket?.ticketNumber ?? "N/A"} (${t.kind})`,
                        url: `/api/tickets/transcript/${t.secretToken}`,
                        sizeBytes: bytes,
                        modifiedAt: t.createdAt,
                        expiresAt: t.expiresAt || undefined,
                    };
                });
                const transcriptsCount = transcriptsRows.length;

                // Enrich disk files with pending status and expiry info
                const enrich = (files: DiskFile[]) => {
                    return files.map(df => {
                        const pending = (pendingFiles || []).find(pf => pf.filename === df.filename);
                        if (pending) {
                            return { ...df, isPending: true, expiresAt: pending.expiresAt };
                        }
                        return df;
                    });
                };

                // Les fichiers du dossier /proofs/ sont partagés entre Kama Donations et Prêts/Coffre
                const activeLoanProofs = await Promise.all([
                    db.guildLoan.count({ where: { guildId: g.id, proofUrl: { not: null } } }),
                    db.vaultEntry.count({ where: { guildId: g.id, proofUrl: { not: null } } }),
                ]).then(([loans, vault]) => loans + vault);

                const [pendingMissions, pendingKamas] = await Promise.all([
                    db.submission.count({ where: { mission: { guildId: g.id }, status: "PENDING" } }),
                    (kamaDb as any).kamaDonation
                        ? (kamaDb as any).kamaDonation.count({ where: { guildId: g.id, status: "PENDING" } }).catch(() => 0)
                        : Promise.resolve(0),
                ]);

                // Seuil & utilisation (défaut global si non surchargé par guilde, inclut les transcripts)
                const totalBytes =
                    missionsList.bytes +
                    kamaList.bytes +
                    achievementList.bytes +
                    presentationList.bytes +
                    transcriptsBytes;
                const limitBytes = g.storageLimitBytes != null ? Number(g.storageLimitBytes) : DEFAULT_GUILD_STORAGE_LIMIT;
                const usagePercent = limitBytes > 0 ? Math.round((totalBytes / limitBytes) * 100) : 0;
                const overLimit = totalBytes > limitBytes;

                // Collect guild assets (icon, banner, photo)
                const assets: GuildAsset[] = [];
                if (g.iconUrl) assets.push({
                    type: "ICON", url: g.iconUrl, label: "Icône",
                    isLocal: g.iconUrl.startsWith("/"),
                    dbField: "iconUrl",
                });
                if (g.presentationBannerUrl) assets.push({
                    type: "BANNER", url: g.presentationBannerUrl,
                    label: "Bannière de guilde",
                    isLocal: g.presentationBannerUrl.startsWith("/") || g.presentationBannerType === "local",
                    dbField: "presentationBannerUrl",
                });
                if (g.presentationPhotoUrl) assets.push({
                    type: "PHOTO", url: g.presentationPhotoUrl,
                    label: "Photo de guilde",
                    isLocal: g.presentationPhotoUrl.startsWith("/"),
                    dbField: "presentationPhotoUrl",
                });

                return {
                    guildId: g.id,
                    discordGuildId: g.discordGuildId,
                    name: g.name || g.discordGuildId,
                    missionsDir: `${missionsUrlBase}/`,
                    missionsCount: missionsList.count,
                    missionsBytes: missionsList.bytes,
                    missionsFiles: enrich(missionsList.files),
                    kamaDir: normalize(kamaDir).replace(cwd, "").replace(/\\/g, "/"),
                    kamaCount: kamaList.count,
                    kamaBytes: kamaList.bytes,
                    kamaFiles: enrich(kamaList.files),
                    achievementDir: normalize(achievementDir).replace(cwd, "").replace(/\\/g, "/"),
                    achievementCount: achievementList.count,
                    achievementBytes: achievementList.bytes,
                    achievementFiles: enrich(achievementList.files),
                    presentationDir: normalize(presentationDir).replace(cwd, "").replace(/\\/g, "/"),
                    presentationCount: presentationList.count,
                    presentationBytes: presentationList.bytes,
                    presentationFiles: enrich(presentationList.files),
                    loansProofsDir: normalize(kamaDir).replace(cwd, "").replace(/\\/g, "/"),
                    loansProofsCount: kamaList.count,
                    loansProofsBytes: kamaList.bytes,
                    loansProofsFiles: enrich(kamaList.files),
                    activeLoanProofs,
                    pendingMissions,
                    pendingKamas,
                    pendingFiles: pendingFiles || [],
                    assets,
                    transcriptsCount,
                    transcriptsBytes,
                    transcriptsFiles,
                    totalBytes,
                    limitBytes,
                    usagePercent,
                    overLimit,
                };
            })
        );

        // ─── Alertes seuil de stockage (God, dedup 24h par guilde) ──────────────
        for (const e of entries) {
            if (!e.overLimit) continue;
            try {
                const alerted = await redis.get(STORAGE_ALERT_KEY(e.guildId));
                if (alerted) continue;
                const { notifyGod } = await import("@/server/god-notifications");
                await notifyGod({
                    title: `⚠️ Stockage dépassé : ${e.name}`,
                    message: `${e.name} consomme ${(e.totalBytes / 1024 / 1024).toFixed(1)} Mo pour un seuil de ${(e.limitBytes / 1024 / 1024).toFixed(0)} Mo (${e.usagePercent}%). Nettoyage automatique des captures après 7 jours — pensez à ajuster la limite si nécessaire.`,
                    type: "SYSTEM",
                    success: false,
                    metadata: { guildId: e.guildId, totalMo: Math.round(e.totalBytes / 1024 / 1024), limitMo: Math.round(e.limitBytes / 1024 / 1024), usage: `${e.usagePercent}%` },
                });
                await redis.set(STORAGE_ALERT_KEY(e.guildId), "1", "EX", STORAGE_ALERT_TTL_S);
            } catch (err) {
                logger.warn("[StorageAlert] failed", { error: String(err), guildId: e.guildId });
            }
        }


        // Calculate true orphan files
        // First get all valid DB references
        const dbProofsArray = await Promise.all([
            db.submission.findMany({ where: { proofUrl: { not: "" } }, select: { proofUrl: true } }),
            (kamaDb as any).kamaDonation ? (kamaDb as any).kamaDonation.findMany({ where: { proofUrl: { not: "" } }, select: { proofUrl: true } }).catch(() => []) : Promise.resolve([]),
            db.guildLoan.findMany({ where: { proofUrl: { not: null } }, select: { proofUrl: true } }),
            db.vaultEntry.findMany({ where: { proofUrl: { not: null } }, select: { proofUrl: true } })
        ]);

        const allValidUrls = new Set<string>();
        dbProofsArray.flat().forEach((entry: any) => {
            if (entry.proofUrl) {
                // Keep only the filename for easy cross-referencing to avoid path discrepancies
                const filename = entry.proofUrl.split(/[/\\]/).pop();
                if (filename) allValidUrls.add(filename);
            }
        });

        // Totaux globaux : inclure aussi présentation + succès + transcripts (pas seulement missions/kamas).
        const totalBytes = entries.reduce((s, e) => s + e.missionsBytes + e.kamaBytes + e.presentationBytes + e.achievementBytes + e.transcriptsBytes, 0);
        const totalFiles = entries.reduce((s, e) => s + e.missionsCount + e.kamaCount + e.presentationCount + e.achievementCount + e.transcriptsCount, 0);
        const totalTranscriptsCount = entries.reduce((s, e) => s + e.transcriptsCount, 0);
        const totalTranscriptsBytes = entries.reduce((s, e) => s + e.transcriptsBytes, 0);
        
        const orphanFiles: DiskFile[] = [];
        const now = Date.now();
        const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

        entries.forEach(e => {
            const diskFiles = [...e.missionsFiles, ...e.kamaFiles];
            diskFiles.forEach(df => {
                const isPending = e.pendingFiles.some(pf => pf.filename === df.filename);
                // ONLY count as orphans if no DB reference, not pending, AND older than 4 hours (safety margin)
                if (!allValidUrls.has(df.filename) && !isPending) {
                    if (now - df.modifiedAt.getTime() > FOUR_HOURS_MS) {
                        orphanFiles.push(df);
                    }
                }
            });
        });

        // ─── Alertes seuil CRITIQUE (≥85%, avant dépassement) : God + admins guilde ──
        // Dedup 24h par guilde. Notifie le God ET les admins de la guilde (notif dashboard).
        for (const e of entries) {
            if (e.usagePercent < STORAGE_CRITICAL_THRESHOLD || e.overLimit) continue;
            try {
                const cKey = STORAGE_CRITICAL_KEY(e.guildId);
                const alerted = await redis.get(cKey);
                if (alerted) continue;

                const { notifyGod } = await import("@/server/god-notifications");
                await notifyGod({
                    title: `⚠️ Stockage critique : ${e.name}`,
                    message: `${e.name} a atteint ${e.usagePercent}% de son seuil (${(e.totalBytes / 1024 / 1024).toFixed(1)} Mo / ${(e.limitBytes / 1024 / 1024).toFixed(0)} Mo). Prévoir un nettoyage ou un relèvement du seuil.`,
                    type: "SYSTEM",
                    success: false,
                    metadata: { guildId: e.guildId, usage: `${e.usagePercent}%`, totalMo: Math.round(e.totalBytes / 1024 / 1024), limitMo: Math.round(e.limitBytes / 1024 / 1024) },
                });

                const { getGuildAdminsWithPermission } = await import("@/server/guild-admins");
                const { PERMISSIONS } = await import("@/lib/permissions");
                const admins = await getGuildAdminsWithPermission(e.discordGuildId, PERMISSIONS.SYSTEM_CONFIG);
                const { createNotification } = await import("./notification-actions");
                for (const a of admins) {
                    await createNotification(
                        a.userId,
                        "SYSTEM_INFO",
                        "⚠️ Stockage de la guilde critique",
                        `${e.name} a atteint ${e.usagePercent}% de sa limite. Vérifiez les captures (nettoyage auto 24h–7j) ou prévenez un super-admin.`,
                        `/dashboard/${e.discordGuildId}/admin/settings`,
                        e.discordGuildId,
                        "SYSTEM" as any,
                    );
                }

                await redis.set(cKey, "1", "EX", STORAGE_ALERT_TTL_S);
            } catch (err) {
                logger.warn("[StorageCriticalAlert] failed", { error: String(err), guildId: e.guildId });
            }
        }

        const result = {
            success: true as const,
            data: {
                guilds: entries,
                totalBytes,
                totalFiles,
                orphanFiles,
                totalTranscriptsCount,
                totalTranscriptsBytes,
            },
        };
        storageScanCache = { at: Date.now(), data: result.data };
        return result;
    } catch (error) {
        logger.error("[getStorageOverview]", { error });
        return { success: false, error: "Erreur serveur" };
    }
}

// ─── Auto-Deletion / Garbage Collection ──────────────────────────────────────

/**
 * Triggers a global garbage collection of all uploaded files.
 * Scans the physical disk and safely removes any files older than 4 hours 
 * that have no corresponding record in the database.
 */
export async function cleanOrphanStorage(): Promise<{ success: boolean; deletedCount?: number; freedBytes?: number; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    // #55 — rate-limit action destructive (purge globale).
    const rl = await rateLimit("god:storage:clean-orphans", 5, 60_000);
    if (!rl.success) return { success: false, error: "Trop de purges. Réessayez dans une minute." };

    try {
        const overviewRes = await getStorageOverview();
        if (!overviewRes.success || !overviewRes.data) throw new Error("Could not fetch storage overview");

        const data = overviewRes.data;

        // Fetch valid DB references again to be 100% sure before deletion
        const dbProofsArray = await Promise.all([
            db.submission.findMany({ where: { proofUrl: { not: "" } }, select: { proofUrl: true } }),
            (kamaDb as any).kamaDonation ? (kamaDb as any).kamaDonation.findMany({ where: { proofUrl: { not: "" } }, select: { proofUrl: true } }).catch(() => []) : Promise.resolve([]),
            db.guildLoan.findMany({ where: { proofUrl: { not: null } }, select: { proofUrl: true } }),
            db.vaultEntry.findMany({ where: { proofUrl: { not: null } }, select: { proofUrl: true } })
        ]);

        const validFilenames = new Set<string>();
        dbProofsArray.flat().forEach((entry: any) => {
            if (entry.proofUrl) validFilenames.add(entry.proofUrl.split(/[/\\]/).pop());
        });

        let deletedCount = 0;
        let freedBytes = 0;
        const now = Date.now();
        const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

        for (const guild of data.guilds) {
            const allDiskFiles = [...guild.missionsFiles, ...guild.kamaFiles];
            const pendingFilenames = new Set(guild.pendingFiles.map(f => f.filename));

            for (const file of allDiskFiles) {
                // Ensure the file is not actively attached to a DB record and not pending
                if (!validFilenames.has(file.filename) && !pendingFilenames.has(file.filename)) {
                    // Safety check: Only delete if older than 4 hours (grace period for uploads in progress)
                    if (now - file.modifiedAt.getTime() > FOUR_HOURS_MS) {
                        // Normalize path join to avoid any leading slash issues
                        const relativeFileUrl = file.url.replace(/^\/uploads\//, "").replace(/^\/api\/storage\//, "");
                        const physicalPath = normalize(join(process.cwd(), "private_uploads", relativeFileUrl));
                        
                        try {
                            if (existsSync(physicalPath)) {
                                await unlink(physicalPath);
                                deletedCount++;
                                freedBytes += file.sizeBytes;
                            }
                        } catch (err) {
                            logger.error(`[StorageCleanup] Failed to unlink ${physicalPath}`, { error: String(err) });
                        }
                    }
                }
            }
        }

        if (deletedCount > 0) {
            logger.info(`[StorageCleanup] Cleaned ${deletedCount} orphan files (${(freedBytes/1024/1024).toFixed(2)} MB freed).`);
        }

        // Invalide le cache court du scan → la liste God reflète la purge immédiatement.
        storageScanCache = null;

        return { success: true, deletedCount, freedBytes };
    } catch (error) {
        logger.error("[cleanOrphanStorage]", { error: String(error) });
        return { success: false, error: "Erreur lors du nettoyage" };
    }
}

// ─── God-only : orphelins de guildes supprimées (dossiers VPS + lignes en base) ──────────────

/**
 * Rapport en lecture seule : dossiers de stockage d'anciennes guildes supprimées (taille réelle)
 * + lignes orphelines par table cloisonnée. Super-admin uniquement.
 */
export async function getGuildOrphansReport(force = false): Promise<{
    success: boolean;
    data?: GuildOrphansReport;
    error?: string;
}> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };
    const shouldForce = force === true;
    if (!shouldForce && orphanReportCache && Date.now() - orphanReportCache.at < ORPHAN_REPORT_CACHE_TTL_MS) {
        return { success: true, data: orphanReportCache.data };
    }
    try {
        const data = await scanGuildOrphans();
        orphanReportCache = { at: Date.now(), data };
        return { success: true, data };
    } catch (error) {
        logger.error("[getGuildOrphansReport]", { error: String(error) });
        return { success: false, error: "Erreur lors de l'analyse des orphelins" };
    }
}

/**
 * Nettoyage God des orphelins déjà présents : dossiers de guildes supprimées + lignes
 * cloisonnées dont le `guildId` n'existe plus. Super-admin + rate-limit ; la confirmation
 * est portée par l'écran God Stockage.
 */
export async function cleanupGuildOrphans(): Promise<{
    success: boolean;
    data?: GuildOrphansCleanupResult;
    error?: string;
}> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    try {
        const rl = await rateLimit("god:storage:clean-guild-orphans", 5, 60_000);
        if (!rl.success) return { success: false, error: "Trop de nettoyages. Réessayez dans une minute." };

        const data = await cleanupGuildOrphansCore();
        storageScanCache = null;
        orphanReportCache = null;
        return { success: true, data };
    } catch (error) {
        logger.error("[cleanupGuildOrphans]", { error: String(error) });
        return { success: false, error: "Erreur lors du nettoyage des orphelins" };
    }
}

/**
 * Aperçu God d'un dossier orphelin : liste récursive des fichiers avec URL d'aperçu
 * (`/api/god/orphan-storage`, gardée super-admin). Lecture seule.
 */
export async function getOrphanGuildStorageFiles(
    scope: string,
    name: string,
): Promise<{ success: boolean; data?: OrphanGuildStorageFile[]; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };
    if (!isOrphanStorageScope(scope) || typeof name !== "string" || !name || name.length > 64) {
        return { success: false, error: "Dossier invalide" };
    }
    try {
        if (await isKnownGuildIdentifier(name)) {
            return { success: false, error: "Ce dossier appartient à une guilde active." };
        }
        return { success: true, data: await listOrphanGuildStorageFiles(scope, name) };
    } catch (error: any) {
        logger.error("[getOrphanGuildStorageFiles]", { errCode: error?.code ?? "unknown" });
        return { success: false, error: "Erreur lors de la lecture du dossier" };
    }
}

/** Supprime un fichier précis d'un dossier orphelin (God, rate-limité). */
export async function deleteOrphanGuildStorageFileAction(
    scope: string,
    name: string,
    file: string,
): Promise<{ success: boolean; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };
    if (
        !isOrphanStorageScope(scope) ||
        typeof name !== "string" ||
        typeof file !== "string" ||
        !name ||
        !file ||
        name.length > 64 ||
        file.length > 512
    ) {
        return { success: false, error: "Chemin invalide" };
    }
    try {
        const rl = await rateLimit("god:storage:delete-orphan-file", 30, 60_000);
        if (!rl.success) return { success: false, error: "Trop de suppressions. Réessayez dans une minute." };
        if (await isKnownGuildIdentifier(name)) {
            return { success: false, error: "Ce dossier appartient à une guilde active." };
        }
        const result = await deleteOrphanGuildStorageFileCore(scope, name, file);
        if (result.success) {
            orphanReportCache = null;
            storageScanCache = null;
        }
        return result;
    } catch (error: any) {
        logger.error("[deleteOrphanGuildStorageFileAction]", { errCode: error?.code ?? "unknown" });
        return { success: false, error: "Erreur lors de la suppression" };
    }
}

// ─── God-only: delete a file directly from VPS + clear DB field ──────────────

export type AssetDbField = "iconUrl" | "presentationBannerUrl" | "presentationPhotoUrl";

/**
 * Après une suppression God, purge les références DB pointant vers ce fichier
 * (preuves de prêts/coffre/kamas/missions/succès) pour éviter les images cassées
 * et les références mortes. Best-effort : chaque table est traitée en try/catch.
 *
 * Match par NOM DE FICHIER (UUID unique) plutôt que par URL exacte → couvre les
 * préfixes legacy `/uploads/...` ET actuels `/api/storage/...`.
 * Les validations PENDING dont la preuve a été supprimée par le God sont rejetées
 * automatiquement (elles sortent de la file de validation côté admin).
 */
async function clearProofDbReferences(fileUrl: string): Promise<void> {
    if (!fileUrl) return;
    const filename = fileUrl.split(/[/\\]/).pop();
    if (!filename) return;

    const byName = { contains: filename };
    const tasks: Promise<unknown>[] = [];

    // Prêts & coffre : pas de file de validation en attente → on vide juste la preuve.
    try {
        // #201 — supprimer d'abord les embeds Discord associés (sinon image noire)
        try {
            const loans = await db.guildLoan.findMany({
                where: { OR: [{ proofUrl: byName }, { returnProofUrl: byName }] },
                select: { id: true, discordChannelId: true, discordMessageId: true },
            });
            for (const l of loans) {
                if (l.discordChannelId && l.discordMessageId) {
                    const { deleteChannelMessage } = await import("@/server/discord");
                    await deleteChannelMessage(l.discordChannelId, l.discordMessageId).catch(() => {});
                }
            }
        } catch { /* best-effort */ }
        try {
            const vaults = await db.vaultEntry.findMany({
                where: { proofUrl: byName },
                select: { id: true, discordChannelId: true, discordMessageId: true },
            });
            for (const v of vaults) {
                if (v.discordChannelId && v.discordMessageId) {
                    const { deleteChannelMessage } = await import("@/server/discord");
                    await deleteChannelMessage(v.discordChannelId, v.discordMessageId).catch(() => {});
                }
            }
        } catch { /* best-effort */ }

        tasks.push(db.guildLoan.updateMany({ where: { proofUrl: byName }, data: { proofUrl: null } }));
        tasks.push(db.guildLoan.updateMany({ where: { returnProofUrl: byName }, data: { returnProofUrl: null } }));
        tasks.push(db.vaultEntry.updateMany({ where: { proofUrl: byName }, data: { proofUrl: null } }));
    } catch { /* best-effort */ }

    // Missions / succès / kamas : rejette les validations PENDING (disparaissent de la file)
    // + vide la référence sur les lignes non-PENDING pour ne laisser aucune image cassée.
    try {
        tasks.push(db.submission.updateMany({
            where: { proofUrl: byName, status: "PENDING" },
            data: { status: "REJECTED", proofUrl: "" },
        }));
        tasks.push(db.submission.updateMany({
            where: { proofUrl: byName, status: { not: "PENDING" } },
            data: { proofUrl: "" },
        }));
    } catch { /* best-effort */ }
    try {
        tasks.push((db as any).achievementSubmission.updateMany({
            where: { proofUrl: byName, status: "PENDING" },
            data: { status: "REJECTED", proofUrl: "" },
        }).catch(() => {}));
        tasks.push((db as any).achievementSubmission.updateMany({
            where: { proofUrl: byName, status: { not: "PENDING" } },
            data: { proofUrl: "" },
        }).catch(() => {}));
    } catch { /* best-effort */ }
    try {
        tasks.push((kamaDb as any).kamaDonation.updateMany({
            where: { proofUrl: byName, status: "PENDING" },
            data: { status: "REJECTED", proofUrl: "" },
        }).catch(() => {}));
        tasks.push((kamaDb as any).kamaDonation.updateMany({
            where: { proofUrl: byName, status: { not: "PENDING" } },
            data: { proofUrl: "" },
        }).catch(() => {}));
    } catch { /* best-effort */ }

    await Promise.all(tasks.map((t) => t.catch(() => {})));
}

export async function godDeleteFile(
    fileUrl: string,
    dbClear?: { guildId: string; field: AssetDbField }
): Promise<{ success: boolean; error?: string; message?: string; deletedPath?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    // #55 — rate-limit suppression de fichier (action destructive).
    const rl = await rateLimit("god:storage:delete-file", 20, 60_000);
    if (!rl.success) return { success: false, error: "Trop de suppressions. Réessayez dans une minute." };

    if (!fileUrl.startsWith("/uploads/") && !fileUrl.startsWith("/api/storage/")) {
        return { success: false, error: "Chemin non autorisé (doit commencer par /uploads/ ou /api/storage/)" };
    }

    const physicalPath = fileUrl.replace(/^\/uploads\//, "").replace(/^\/api\/storage\//, "");
    const absolutePath = normalize(join(process.cwd(), "private_uploads", physicalPath));
    const storageRoot = normalize(join(process.cwd(), "private_uploads"));

    if (!absolutePath.startsWith(storageRoot)) {
        return { success: false, error: "Path traversal détecté — opération refusée." };
    }

    try {
        await unlink(absolutePath);
        logger.info(`[God] Superadmin deleted file: ${fileUrl} (target: ${absolutePath})`);
    } catch (error: any) {
        if (error.code !== "ENOENT") {
            logger.error(`[God] Failed to delete file: ${absolutePath}`, { error });
            return { success: false, error: `Erreur suppression physique (${error.code}) sur : ${absolutePath}` };
        }
        // ENOENT = already gone
        logger.warn(`[God] File already missing on disk: ${absolutePath}`);
    }

    // Clear the DB field so the asset disappears from the panel immediately
    const allowedFields: AssetDbField[] = ["iconUrl", "presentationBannerUrl", "presentationPhotoUrl"];
    if (dbClear?.guildId && dbClear?.field && allowedFields.includes(dbClear.field)) {
        try {
            await (db as any).guildConfig.update({
                where: { id: dbClear.guildId },
                data: { [dbClear.field]: null },
            });
            logger.info(`[God] Cleared DB field ${dbClear.field} for guild ${dbClear.guildId}`);
        } catch (dbErr) {
            logger.error("[God] Failed to clear DB field:", { error: dbErr });
        }
    }

    // 🔗 Purge des références de preuves (prêts/coffre/kamas/missions/succès) pour
    // ne jamais laisser d'image cassée ni de référence morte après suppression.
    await clearProofDbReferences(fileUrl);

    // Invalide le cache court du scan → le fichier disparaît immédiatement de la liste God
    // (un simple refresh de page ne doit plus renvoyer une liste périmée pendant 60s).
    storageScanCache = null;

    return { 
        success: true, 
        message: "Opération terminée", 
        deletedPath: absolutePath 
    };
}

/**
 * Seuil de stockage personnalisé par guilde (octets).
 * NULL → seuil global par défaut (512 Mo). Réservé super-admin.
 */
export async function setGuildStorageLimit(
    guildId: string,
    limitBytes: number | null
): Promise<{ success: boolean; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };
    if (limitBytes !== null && (!Number.isFinite(limitBytes) || limitBytes < 0)) {
        return { success: false, error: "Limite invalide (doit être un entier ≥ 0)" };
    }
    const rl = await rateLimit("god:storage:set-limit", 30, 60_000);
    if (!rl.success) return { success: false, error: "Trop de modifications. Réessayez dans une minute." };

    try {
        await (db as any).guildConfig.update({
            where: { id: guildId },
            data: { storageLimitBytes: limitBytes === null ? null : BigInt(limitBytes) },
        });
        // Invalide le cache du scan pour refléter la nouvelle limite immédiatement.
        storageScanCache = null;
        return { success: true };
    } catch (error) {
        logger.error("[setGuildStorageLimit]", { error: String(error), guildId });
        return { success: false, error: "Erreur serveur" };
    }
}

/**
 * Volume de logs par guilde (30 derniers jours) + totaux globaux.
 * - ServiceActivityLog (logs d'activité services/modules par guilde)
 * - AuditLog (logs d'audit sécurité par guilde, isGodLog=false)
 * Réservé super-admin.
 */
export type LogRetentionStats = {
    telemetry: { rows: number; oldest: string | null };
    serviceActivity: { rows: number; oldest: string | null };
    policy: { telemetryDays: number; serviceActivityDays: number };
};

export async function getGuildLogsStats(): Promise<{
    success: boolean;
    data?: {
        rows: { guildId: string; name: string; serviceLogs: number; auditLogs: number; total: number }[];
        totals: { serviceLogs: number; auditLogs: number; total: number };
        retention: LogRetentionStats;
    };
    error?: string;
}> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const guilds = await db.guildConfig.findMany({
        where: { isActive: true },
        select: { id: true, name: true },
    });

    const rows = await Promise.all(
        guilds.map(async (g) => {
            const [serviceLogs, auditLogs] = await Promise.all([
                db.serviceActivityLog.count({ where: { guildId: g.id, createdAt: { gte: since } } }),
                db.auditLog.count({ where: { guildId: g.id, isGodLog: false, createdAt: { gte: since } } }).catch(() => 0),
            ]);
            return { guildId: g.id, name: g.name, serviceLogs, auditLogs, total: serviceLogs + auditLogs };
        })
    );

    rows.sort((a, b) => b.total - a.total);
    const totals = rows.reduce(
        (acc, r) => ({ serviceLogs: acc.serviceLogs + r.serviceLogs, auditLogs: acc.auditLogs + r.auditLogs, total: acc.total + r.total }),
        { serviceLogs: 0, auditLogs: 0, total: 0 }
    );

    // Rétention globale (hors fenêtre 30 j) : compteurs mesurés, pas d'estimation.
    // `count()` + `aggregate _min.createdAt` uniquement — aucun SQL brut.
    const [telemetryRows, telemetryOldest, serviceActivityRows, serviceActivityOldest] = await Promise.all([
        db.telemetryEvent.count(),
        db.telemetryEvent.aggregate({ _min: { createdAt: true } }),
        db.serviceActivityLog.count(),
        db.serviceActivityLog.aggregate({ _min: { createdAt: true } }),
    ]);
    const retention: LogRetentionStats = {
        telemetry: {
            rows: telemetryRows,
            oldest: telemetryOldest._min.createdAt?.toISOString() ?? null,
        },
        serviceActivity: {
            rows: serviceActivityRows,
            oldest: serviceActivityOldest._min.createdAt?.toISOString() ?? null,
        },
        policy: {
            telemetryDays: LOG_RETENTION_DAYS.TELEMETRY,
            serviceActivityDays: LOG_RETENTION_DAYS.SERVICE_ACTIVITY,
        },
    };

    return { success: true, data: { rows, totals, retention } };
}

/**
 * 🎫 Liste complète des transcripts tickets pour la gestion God du stockage.
 * Inclut métadonnées du ticket, guilde, taille, messageCount, et date d'expiration pour compte à rebours.
 * Réservé super-admin.
 */
export async function getGodTranscriptsList(): Promise<{
    success: boolean;
    data?: {
        transcripts: GodTranscriptEntry[];
        totalBytes: number;
        totalCount: number;
    };
    error?: string;
}> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    try {
        const rows = await db.ticketTranscript.findMany({
            include: {
                ticket: {
                    select: {
                        ticketNumber: true,
                        creatorDiscordName: true,
                        category: { select: { name: true } },
                        journey: { select: { name: true } },
                    },
                },
                guild: {
                    select: {
                        id: true,
                        discordGuildId: true,
                        name: true,
                    },
                },
            },
            orderBy: { createdAt: "desc" },
        });

        let totalBytes = 0;
        const transcripts: GodTranscriptEntry[] = rows.map((r) => {
            const size = r.sizeBytes || 0;
            totalBytes += size;
            return {
                id: r.id,
                ticketId: r.ticketId,
                ticketNumber: r.ticket?.ticketNumber ?? 0,
                creatorDiscordName: r.ticket?.creatorDiscordName || "Membre",
                categoryName: r.ticket?.journey?.name || r.ticket?.category?.name || "Support",
                guildId: r.guild.id,
                discordGuildId: r.guild.discordGuildId,
                guildName: r.guild.name,
                kind: r.kind as "SHAREABLE" | "INTERNAL",
                sizeBytes: size,
                messageCount: r.messageCount,
                secretToken: r.secretToken,
                createdAt: r.createdAt,
                expiresAt: r.expiresAt,
                partial: r.partial,
            };
        });

        return {
            success: true,
            data: {
                transcripts,
                totalBytes,
                totalCount: transcripts.length,
            },
        };
    } catch (error) {
        logger.error("[getGodTranscriptsList]", { error: String(error) });
        return { success: false, error: "Erreur serveur lors de la récupération des transcripts" };
    }
}

/**
 * 🗑 Suppression manuelle et définitive d'un transcript ticket par le God.
 * Réservé super-admin.
 */
export async function godDeleteTicketTranscript(
    transcriptId: string
): Promise<{ success: boolean; error?: string }> {
    if (!(await isSuperAdmin())) return { success: false, error: "Super admin requis" };

    const rl = await rateLimit("god:storage:delete-transcript", 30, 60_000);
    if (!rl.success) return { success: false, error: "Trop de suppressions. Réessayez dans une minute." };

    try {
        const transcript = await db.ticketTranscript.findUnique({
            where: { id: transcriptId },
            select: { id: true, ticketId: true, kind: true, guild: { select: { name: true } } },
        });

        if (!transcript) {
            return { success: false, error: "Transcript introuvable ou déjà supprimé" };
        }

        await db.ticketTranscript.delete({
            where: { id: transcriptId },
        });

        logger.info(`[God] Superadmin a supprimé le transcript ${transcriptId} (${transcript.kind}) pour la guilde ${transcript.guild?.name}`);

        // Invalide le cache de stockage pour rafraîchir les jauges instantanément
        storageScanCache = null;

        return { success: true };
    } catch (error) {
        logger.error("[godDeleteTicketTranscript]", { error: String(error), transcriptId });
        return { success: false, error: "Erreur lors de la suppression du transcript" };
    }
}
