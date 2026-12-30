import type { TutorialGameId } from "./types";

/**
 * Mémorisation locale par joueur du tutoriel vu.
 * Clé versionnée : `sigilos:mg-tutorial:v1:<gameId>:<userId|guest|local>`.
 * Aucune PII en clair hors clé locale, aucun crash si localStorage est indisponible.
 */

export const TUTORIAL_STORAGE_PREFIX = "sigilos:mg-tutorial:v1";

export type TutorialOutcome = "completed" | "skipped";

export type TutorialProgress = {
    seenVersion: number;
    completedAt?: string;
    skippedAt?: string;
};

export type TutorialStorageLike = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
};

export function normalizeTutorialViewerKey(viewerKey?: string | null): string {
    const trimmed = typeof viewerKey === "string" ? viewerKey.trim() : "";
    return trimmed ? trimmed.slice(0, 64) : "local";
}

export function tutorialStorageKey(
    gameId: TutorialGameId,
    viewerKey?: string | null,
): string {
    return `${TUTORIAL_STORAGE_PREFIX}:${gameId}:${normalizeTutorialViewerKey(viewerKey)}`;
}

function defaultStorage(): TutorialStorageLike | null {
    try {
        if (typeof window === "undefined") return null;
        return window.localStorage;
    } catch {
        return null;
    }
}

export function readTutorialProgress(
    gameId: TutorialGameId,
    viewerKey?: string | null,
    storage: TutorialStorageLike | null = defaultStorage(),
): TutorialProgress | null {
    if (!storage) return null;
    try {
        const raw = storage.getItem(tutorialStorageKey(gameId, viewerKey));
        if (!raw) return null;
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        const record = parsed as Record<string, unknown>;
        const seenVersion =
            typeof record.seenVersion === "number" &&
            Number.isFinite(record.seenVersion) &&
            record.seenVersion >= 0
                ? Math.trunc(record.seenVersion)
                : 0;
        return {
            seenVersion,
            completedAt:
                typeof record.completedAt === "string" ? record.completedAt : undefined,
            skippedAt:
                typeof record.skippedAt === "string" ? record.skippedAt : undefined,
        };
    } catch {
        return null;
    }
}

export function shouldAutoOpenTutorial(
    deckVersion: number,
    progress: TutorialProgress | null,
): boolean {
    return (progress?.seenVersion ?? 0) < deckVersion;
}

export function writeTutorialProgress(
    gameId: TutorialGameId,
    viewerKey: string | null | undefined,
    deckVersion: number,
    outcome: TutorialOutcome,
    storage: TutorialStorageLike | null = defaultStorage(),
): TutorialProgress {
    const now = new Date().toISOString();
    const previous = readTutorialProgress(gameId, viewerKey, storage);
    const next: TutorialProgress = {
        seenVersion: Math.max(previous?.seenVersion ?? 0, Math.max(0, Math.trunc(deckVersion))),
        completedAt: outcome === "completed" ? now : previous?.completedAt,
        skippedAt: outcome === "skipped" ? now : previous?.skippedAt,
    };
    if (!storage) return next;
    try {
        storage.setItem(tutorialStorageKey(gameId, viewerKey), JSON.stringify(next));
    } catch {
        // Quota / mode privé / storage désactivé : le tutoriel reste utilisable.
    }
    return next;
}

export function markTutorialSeen(
    gameId: TutorialGameId,
    viewerKey: string | null | undefined,
    deckVersion: number,
    outcome: TutorialOutcome,
    storage: TutorialStorageLike | null = defaultStorage(),
): TutorialProgress {
    return writeTutorialProgress(gameId, viewerKey, deckVersion, outcome, storage);
}
