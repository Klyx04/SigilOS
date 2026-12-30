"use server";

/**
 * Sigil-Guesser public — actions serveur du mode solo sans compte.
 *
 * Anti-triche :
 *  - le serveur tire la carte (WorldMapService) et renvoie un jeton scellé
 *    AES-256-GCM (`token`) + le monde de la carte cible (`worldId`, révélé
 *    volontairement pour que le joueur cible la tuile sans chercher le monde,
 *    surtout en mode Spécial), jamais le mapId, les coordonnées ni la zone ;
 *  - la tuile HD est servie par `/api/games/geoguesser/round/[token]` ;
 *  - le score et la distance sont recalculés côté serveur après la réponse ;
 *  - aucune écriture en base, aucune authentification requise ;
 *  - limitation par IP (x-real-ip posé par Caddy), l'IP n'est jamais journalisée.
 */

import { headers } from "next/headers";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { normalizeClientIp, UNTRUSTED_CLIENT_IP } from "@/lib/client-ip";
import { rateLimit } from "@/lib/ratelimit";
import { openRoundMapId, sealRoundMapId } from "@/lib/geoguesser-round-token";
import { WorldMapService } from "@/server/games/SigilGuesser/WorldMapService";

export type PublicGuesserMode = "NORMAL" | "SPECIAL";

const modeSchema = z.enum(["NORMAL", "SPECIAL"]);
const ROUND_TOKEN_TTL_MS = 5 * 60 * 1000;
/** Marge après la fin du round — même règle que `GeoguesserRoom` (durée + 60 s). */
const ROUND_GRACE_MS = 60 * 1000;
const ROUND_DURATION_MS: Record<PublicGuesserMode, number> = {
    NORMAL: 30_000,
    SPECIAL: 10_000,
};
const START_RATE_LIMIT = 30;
const START_RATE_WINDOW_MS = 60_000;
const GUESS_RATE_LIMIT = 120;
const GUESS_RATE_WINDOW_MS = 60_000;
const MAX_TOKEN_LENGTH = 512;
const MAX_COORD = 10_000;
const MAX_WORLD_ID = 10_000;

const coordSchema = z.number().refine(
    (value) => Number.isFinite(value) && value >= -MAX_COORD && value <= MAX_COORD,
    { message: "Coordonnée invalide" },
);

const guessInputSchema = z.object({
    token: z.string().trim().min(1).max(MAX_TOKEN_LENGTH),
    x: coordSchema,
    y: coordSchema,
    worldId: z.number().int().min(1).max(MAX_WORLD_ID),
});

export interface PublicGuesserGuessInput {
    token: string;
    x: number;
    y: number;
    worldId: number;
}

export interface PublicGuesserTarget {
    x: number;
    y: number;
    worldId: number;
    mapId: number;
    subAreaName?: string;
}

export type PublicGuesserStartResponse =
    | { token: string; expiresAt: number; worldId: number }
    | { error: string };

export type PublicGuesserGuessResponse =
    | { distance: number; score: number; target: PublicGuesserTarget }
    | { error: string };

async function resolveClientIp(): Promise<string> {
    try {
        const headerList = await headers();
        return normalizeClientIp(headerList.get("x-real-ip"));
    } catch {
        return UNTRUSTED_CLIENT_IP;
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

export async function startPublicGuesserRound(
    mode: PublicGuesserMode = "NORMAL",
): Promise<PublicGuesserStartResponse> {
    try {
        const ip = await resolveClientIp();
        const limiter = await rateLimit(
            `public-guesser:start:ip:${ip}`,
            START_RATE_LIMIT,
            START_RATE_WINDOW_MS,
        );
        if (!limiter.success) {
            return { error: "Trop de parties lancées. Réessaie dans quelques instants." };
        }

        const parsedMode = modeSchema.safeParse(mode);
        if (!parsedMode.success) {
            return { error: "Mode de jeu invalide." };
        }

        const service = WorldMapService.getInstance();
        service.loadData();
        const mapIds = service.getRandomMaps(1, parsedMode.data);
        const mapId = Array.isArray(mapIds) ? mapIds[0] : undefined;
        if (typeof mapId !== "number" || !Number.isSafeInteger(mapId) || mapId <= 0) {
            return { error: "Aucune carte disponible pour le moment." };
        }

        // Fail-closed : sans monde cible valide, pas de round (pas de repli silencieux).
        const targetMap = service.getMap(mapId);
        const worldId = targetMap?.worldMap;
        if (typeof worldId !== "number" || !Number.isSafeInteger(worldId) || worldId <= 0) {
            return { error: "Carte introuvable." };
        }

        const now = Date.now();
        const ttlMs = Math.min(ROUND_TOKEN_TTL_MS, ROUND_DURATION_MS[parsedMode.data] + ROUND_GRACE_MS);
        const token = sealRoundMapId(mapId, ttlMs, now);
        return { token, expiresAt: now + ttlMs, worldId };
    } catch (error) {
        logger.error("[SigilGuesser] démarrage d'un round public impossible", {
            error: errorMessage(error),
        });
        return { error: "Le jeu est momentanément indisponible." };
    }
}

export async function submitPublicGuesserGuess(
    input: PublicGuesserGuessInput,
): Promise<PublicGuesserGuessResponse> {
    try {
        const ip = await resolveClientIp();
        const limiter = await rateLimit(
            `public-guesser:guess:ip:${ip}`,
            GUESS_RATE_LIMIT,
            GUESS_RATE_WINDOW_MS,
        );
        if (!limiter.success) {
            return { error: "Trop de tentatives. Réessaie dans quelques instants." };
        }

        const parsed = guessInputSchema.safeParse(input);
        if (!parsed.success) {
            return { error: "Requête invalide." };
        }

        const mapId = openRoundMapId(parsed.data.token);
        if (!mapId) {
            return { error: "Round expiré ou invalide. Relance une partie." };
        }

        const service = WorldMapService.getInstance();
        service.loadData();
        const targetMap = service.getMap(mapId);
        if (!targetMap) {
            return { error: "Carte introuvable." };
        }

        const { distance, score } = service.calculateScore(
            mapId,
            parsed.data.x,
            parsed.data.y,
            parsed.data.worldId,
        );

        return {
            distance,
            score,
            target: {
                x: targetMap.x,
                y: targetMap.y,
                worldId: targetMap.worldMap,
                mapId: targetMap.id,
            },
        };
    } catch (error) {
        logger.error("[SigilGuesser] soumission d'une réponse publique impossible", {
            error: errorMessage(error),
        });
        return { error: "Erreur serveur. Réessaie dans un instant." };
    }
}
