"use server";

import fs from "fs";
import path from "path";
import { db } from "@/lib/prisma";
import { auth } from "@/auth";
import { z } from "zod";
import { isSuperAdmin } from "./super-admin-actions";
import { getUserContext } from "./user-actions";
import { revalidatePath } from "next/cache";
import { WorldMapService } from "../games/SigilGuesser/WorldMapService";
import {
    fetchMiniGamesStatuses,
    invalidateMiniGamesStatusCache,
} from "../games/mini-games-status";
import { logger } from "@/lib/logger";

const mapIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const guildIdSchema = z.string().trim().min(1).max(80);
const updateMiniGameStatusSchema = z.object({
    gameId: z.enum(["guesser", "bomb", "atelier", "skullking"]),
    isEnabled: z.boolean(),
    maintenanceMsg: z.string().trim().min(1).max(300).optional(),
});
const geoguesserConfigSchema = z.object({
    blacklist: z.array(mapIdSchema).max(5000).optional(),
    reportedMaps: z
        .array(
            z.union([
                mapIdSchema,
                z.object({ id: mapIdSchema }).passthrough(),
            ]),
        )
        .max(5000)
        .optional(),
});

export async function deleteMapFileAndBlacklist(id: number) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) throw new Error("Unauthorized");
    if (!mapIdSchema.safeParse(id).success) throw new Error("Identifiant de carte invalide");

    // 1. Suppression physique de l'image HD si existante sur le disque
    const sanitizedId = String(id).replace(/[^0-9]/g, "");
    const hdDir = path.resolve(process.cwd(), "public", "game-data", "hd_maps");
    const hdFilePath = path.resolve(hdDir, `${sanitizedId}.webp`);
    try {
        if (fs.existsSync(hdFilePath)) {
            fs.unlinkSync(hdFilePath);
            logger.info(`[GodActions] 🗑️ Image HD physique supprimée du disque : ${hdFilePath}`);
        }
    } catch (err) {
        logger.error(`[GodActions] Erreur suppression fichier image HD : ${hdFilePath}`, { error: err });
    }

    // 2. Récupération et mise à jour de la configuration Singleton (Blacklist + Nettoyage Signalements)
    const config = await getPlatformConfig();
    const currentBlacklist: number[] = Array.isArray(config.geoguesserBlacklist) ? (config.geoguesserBlacklist as number[]) : [];
    const currentReports: any[] = Array.isArray(config.geoguesserReportedMaps) ? (config.geoguesserReportedMaps as any[]) : [];

    const updatedBlacklist = currentBlacklist.includes(id) ? currentBlacklist : [...currentBlacklist, id];
    const updatedReports = currentReports.filter((r: any) => (typeof r === 'number' ? r !== id : r?.id !== id));

    const updated = await db.platformConfig.update({
        where: { id: "singleton" },
        data: {
            geoguesserBlacklist: updatedBlacklist,
            geoguesserReportedMaps: updatedReports as any
        }
    });

    // 3. Synchronisation immédiate de l'instance serveur
    WorldMapService.getInstance().setBlacklist(updatedBlacklist);

    revalidatePath("/god/mini-games");
    revalidatePath("/dashboard/[guildId]/mini-jeux", "layout");
    return { success: true, blacklist: updatedBlacklist, reportedMaps: updatedReports };
}

export async function getMiniGamesStatus(guildId?: string) {
    // Action publique exposée aux clients Next : jamais sans authentification.
    // - avec guildId : membre ayant accès aux mini-jeux (ou super-admin) ;
    // - sans guildId : super-admin uniquement (page God).
    const session = await auth();
    if (!session?.user?.id) return [];

    if (guildId === undefined) {
        if (!(await isSuperAdmin())) return [];
    } else {
        const parsedGuild = guildIdSchema.safeParse(guildId);
        if (!parsedGuild.success) return [];
        const ctx = await getUserContext(parsedGuild.data);
        if (!(ctx.isAuthenticated && ctx.isMember && (ctx.canViewMiniGames || ctx.isSuperAdmin))) {
            return [];
        }
    }

    return fetchMiniGamesStatuses();
}

export async function updateMiniGameStatus(gameId: string, isEnabled: boolean, maintenanceMsg?: string) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) throw new Error("Unauthorized");

    const parsed = updateMiniGameStatusSchema.safeParse({ gameId, isEnabled, maintenanceMsg });
    if (!parsed.success) throw new Error("Paramètres de statut invalides");

    const message =
        parsed.data.maintenanceMsg || "🔧 Ce jeu est temporairement indisponible pour maintenance.";

    const updated = await db.miniGameStatus.upsert({
        where: { gameId: parsed.data.gameId },
        update: { isEnabled: parsed.data.isEnabled, maintenanceMsg: message },
        create: { gameId: parsed.data.gameId, isEnabled: parsed.data.isEnabled, maintenanceMsg: message },
    });

    invalidateMiniGamesStatusCache(parsed.data.gameId);
    revalidatePath("/god");
    revalidatePath("/dashboard/[guildId]/mini-jeux", "layout");
    return updated;
}

export async function getPlatformConfig() {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) throw new Error("Unauthorized");

    let config = await db.platformConfig.findUnique({ where: { id: "singleton" } });
    if (!config) {
        config = await db.platformConfig.create({ data: { id: "singleton" } });
    }
    logger.debug(`[PlatformConfig] Fetching singleton: ${(config.geoguesserReportedMaps as any[])?.length || 0} reported maps, ${config.geoguesserBlacklist?.length || 0} blacklisted.`);
    return config;
}

export async function updateGeoguesserConfig(data: { blacklist?: number[], reportedMaps?: any[] }) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) throw new Error("Unauthorized");

    const parsed = geoguesserConfigSchema.safeParse(data ?? {});
    if (!parsed.success) throw new Error("Configuration Geoguesser invalide");

    const updated = await db.platformConfig.update({
        where: { id: "singleton" },
        data: {
            geoguesserBlacklist: parsed.data.blacklist,
            geoguesserReportedMaps: parsed.data.reportedMaps ? (parsed.data.reportedMaps as any) : undefined
        }
    });

    // Immediate sync for the current server instance
    if (parsed.data.blacklist) {
        WorldMapService.getInstance().setBlacklist(parsed.data.blacklist);
    }

    revalidatePath("/god/mini-games");
    revalidatePath("/dashboard/[guildId]/mini-jeux", "layout");
    return updated;
}

export async function getMapsInfo(ids: number[]) {
    const isAdmin = await isSuperAdmin();
    if (!isAdmin) throw new Error("Unauthorized");

    const svc = WorldMapService.getInstance();
    svc.loadData();
    
    return ids.map(id => {
        const m = svc.getMap(id);
        return m || { id, x: 0, y: 0, worldMap: 0, outdoor: true, unknown: true };
    });
}
