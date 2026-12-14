/**
 * Déplacement d'une quête Rush — **progression conservée** (L1).
 *
 * Règle pure, sans I/O : quand une ou plusieurs séquences changent de bloc, la coche
 * et le repère « je suis ici » suivent la séquence. On calcule ici les lignes
 * `PlayerGuideProgress` (internes) et `PublicRushProgress` (visiteurs) à mettre à jour,
 * puis l'action serveur les écrit dans la même transaction que le déplacement.
 *
 * Le bloc complété est recalculé à partir de ses **séquences de contenu** (les encarts
 * info/combat ne comptent pas, même règle que le reste du Rush). Aucune ligne de
 * progression n'est supprimée : on vide la coche de la source et on l'ajoute à la cible.
 */

import { isRushSequenceBannerMarker } from "@/lib/rush-block-types";

export type RushProgressMove = {
    sequenceId: string;
    sourceMilestoneId: string;
};

export type RushPlayerProgressRow = {
    id: string;
    profileId: string;
    milestoneId: string;
    characterSlot: string;
    completedSteps: readonly string[];
    currentStep: string | null;
    isCompleted: boolean;
    completedAt: Date | null;
};

export type RushPublicProgressRow = {
    id: string;
    completedMilestones: readonly string[];
    completedSteps: Readonly<Record<string, readonly string[]>>;
    bookmarks: Readonly<Record<string, string>>;
    currentStep: string | null;
};

export type RushProgressMoveInput = {
    moves: readonly RushProgressMove[];
    targetMilestoneId: string;
    /** Séquences de contenu restantes de chaque bloc source après le déplacement. */
    sourceContentIdsAfter: Readonly<Record<string, readonly string[]>>;
    /** Séquences de contenu du bloc cible après le déplacement. */
    targetContentIdsAfter: readonly string[];
    playerRows: readonly RushPlayerProgressRow[];
    publicRows: readonly RushPublicProgressRow[];
    now?: Date;
};

export type RushPlayerProgressChange = {
    action: "update" | "create";
    id?: string;
    profileId: string;
    milestoneId: string;
    characterSlot: string;
    completedSteps: string[];
    currentStep: string | null;
    isCompleted: boolean;
    completedAt: Date | null;
};

export type RushPublicProgressChange = {
    id: string;
    completedMilestones: string[];
    completedSteps: Record<string, string[]>;
    bookmarks: Record<string, string>;
    currentStep: string | null;
};

export type RushProgressMovePlan = {
    playerChanges: RushPlayerProgressChange[];
    publicChanges: RushPublicProgressChange[];
};

/** Séquences qui comptent pour la complétion d'un bloc (hors info/combat). */
export function rushContentSequenceIds(
    sequences: ReadonlyArray<{ id: string; activityTags?: unknown }>
): string[] {
    return sequences
        .filter((sequence) => {
            const tags = sequence.activityTags;
            return !(
                Array.isArray(tags) &&
                tags.some((tag) =>
                    isRushSequenceBannerMarker(tag as { type?: string | null; kind?: string | null })
                )
            );
        })
        .map((sequence) => sequence.id);
}

function isBlockComplete(contentIds: readonly string[], steps: readonly string[]): boolean {
    return contentIds.length > 0 && contentIds.every((id) => steps.includes(id));
}

function playerKey(profileId: string, milestoneId: string, characterSlot: string): string {
    return `${profileId}\u0000${milestoneId}\u0000${characterSlot}`;
}

function normalizeStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normalizeStepMap(value: unknown): Record<string, string[]> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: Record<string, string[]> = {};
    for (const [key, items] of Object.entries(value as Record<string, unknown>)) {
        out[key] = normalizeStringArray(items);
    }
    return out;
}

function normalizeBookmarkMap(value: unknown): Record<string, string> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out: Record<string, string> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (typeof item === "string" && item.length > 0) out[key] = item;
    }
    return out;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((value, index) => value === b[index]);
}

/**
 * Planifie la migration de progression pour un déplacement de séquences.
 * `moves` vide ⇒ aucun changement (no-op explicite).
 */
export function planRushProgressMove(input: RushProgressMoveInput): RushProgressMovePlan {
    if (input.moves.length === 0) return { playerChanges: [], publicChanges: [] };
    const now = input.now ?? new Date();
    const targetId = input.targetMilestoneId;
    const targetContentIds = input.targetContentIdsAfter;

    // ── Interne : une ligne par (profil, bloc, personnage) ────────────────────
    type MutablePlayer = {
        action: "update" | "create";
        id?: string;
        profileId: string;
        milestoneId: string;
        characterSlot: string;
        completedSteps: string[];
        currentStep: string | null;
        isCompleted: boolean;
        completedAt: Date | null;
        dirty: boolean;
    };
    const players = new Map<string, MutablePlayer>();
    const originalPlayer = new Map<string, MutablePlayer>();
    for (const row of input.playerRows) {
        const key = playerKey(row.profileId, row.milestoneId, row.characterSlot);
        const mutable: MutablePlayer = {
            action: "update",
            id: row.id,
            profileId: row.profileId,
            milestoneId: row.milestoneId,
            characterSlot: row.characterSlot,
            completedSteps: [...row.completedSteps],
            currentStep: row.currentStep,
            isCompleted: row.isCompleted,
            completedAt: row.completedAt,
            dirty: false,
        };
        players.set(key, mutable);
        originalPlayer.set(key, {
            ...mutable,
            completedSteps: [...mutable.completedSteps],
        });
    }

    const touchedPlayerKeys = new Set<string>();

    for (const move of input.moves) {
        const { sequenceId, sourceMilestoneId } = move;
        // On parcourt les lignes source existantes (une par profil/personnage).
        for (const [key, row] of [...players.entries()]) {
            if (row.milestoneId !== sourceMilestoneId) continue;
            const hasStep = row.completedSteps.includes(sequenceId);
            const hasBookmark = row.currentStep === sequenceId;
            if (!hasStep && !hasBookmark) continue;

            row.dirty = true;
            touchedPlayerKeys.add(key);

            if (hasStep) {
                row.completedSteps = row.completedSteps.filter((id) => id !== sequenceId);
            }
            if (hasBookmark) row.currentStep = null;

            const targetKey = playerKey(row.profileId, targetId, row.characterSlot);
            let target = players.get(targetKey);
            if (!target) {
                target = {
                    action: "create",
                    profileId: row.profileId,
                    milestoneId: targetId,
                    characterSlot: row.characterSlot,
                    completedSteps: [],
                    currentStep: null,
                    isCompleted: false,
                    completedAt: null,
                    dirty: true,
                };
                players.set(targetKey, target);
            }
            target.dirty = true;
            touchedPlayerKeys.add(targetKey);

            if (hasStep && !target.completedSteps.includes(sequenceId)) {
                target.completedSteps.push(sequenceId);
            }
            if (hasBookmark) target.currentStep = sequenceId;
        }
    }

    for (const key of touchedPlayerKeys) {
        const row = players.get(key);
        if (!row || !row.dirty) continue;
        const previous = originalPlayer.get(key);
        if (row.milestoneId === targetId) {
            row.isCompleted = isBlockComplete(targetContentIds, row.completedSteps);
            row.completedAt = row.isCompleted
                ? previous?.completedAt ?? now
                : null;
        } else {
            const contentIds = input.sourceContentIdsAfter[row.milestoneId] ?? [];
            row.isCompleted = isBlockComplete(contentIds, row.completedSteps);
            row.completedAt = row.isCompleted ? previous?.completedAt ?? row.completedAt ?? now : null;
        }
    }

    const playerChanges: RushPlayerProgressChange[] = [];
    for (const [key, row] of players) {
        if (!row.dirty) continue;
        const previous = originalPlayer.get(key);
        if (row.action === "update" && previous) {
            const unchanged =
                arraysEqual(row.completedSteps, previous.completedSteps) &&
                row.currentStep === previous.currentStep &&
                row.isCompleted === previous.isCompleted &&
                (row.completedAt?.getTime() ?? null) === (previous.completedAt?.getTime() ?? null);
            if (unchanged) continue;
        }
        playerChanges.push({
            action: row.action,
            ...(row.id ? { id: row.id } : {}),
            profileId: row.profileId,
            milestoneId: row.milestoneId,
            characterSlot: row.characterSlot,
            completedSteps: row.completedSteps,
            currentStep: row.currentStep,
            isCompleted: row.isCompleted,
            completedAt: row.completedAt,
        });
    }

    // ── Visiteurs : clés par bloc dans completedSteps / bookmarks ──────────────
    type MutablePublic = {
        id: string;
        completedMilestones: string[];
        completedSteps: Record<string, string[]>;
        bookmarks: Record<string, string>;
        currentStep: string | null;
        originalCompletedMilestones: string[];
        originalCompletedSteps: string;
        originalBookmarks: string;
        dirty: boolean;
    };
    const publics: MutablePublic[] = input.publicRows.map((row) => {
        const completedSteps = normalizeStepMap(row.completedSteps);
        const bookmarks = normalizeBookmarkMap(row.bookmarks);
        return {
            id: row.id,
            completedMilestones: normalizeStringArray(row.completedMilestones),
            completedSteps,
            bookmarks,
            currentStep: row.currentStep,
            originalCompletedMilestones: normalizeStringArray(row.completedMilestones),
            originalCompletedSteps: JSON.stringify(completedSteps),
            originalBookmarks: JSON.stringify(bookmarks),
            dirty: false,
        };
    });

    for (const row of publics) {
        const touched = new Set<string>();
        for (const move of input.moves) {
            const { sequenceId, sourceMilestoneId } = move;
            const sourceSteps = row.completedSteps[sourceMilestoneId] ?? [];
            if (sourceSteps.includes(sequenceId)) {
                row.completedSteps[sourceMilestoneId] = sourceSteps.filter((id) => id !== sequenceId);
                const targetSteps = row.completedSteps[targetId] ?? [];
                if (!targetSteps.includes(sequenceId)) {
                    row.completedSteps[targetId] = [...targetSteps, sequenceId];
                }
                touched.add(sourceMilestoneId);
                touched.add(targetId);
                row.dirty = true;
            }
            if (row.bookmarks[sourceMilestoneId] === sequenceId) {
                delete row.bookmarks[sourceMilestoneId];
                row.bookmarks[targetId] = sequenceId;
                touched.add(sourceMilestoneId);
                touched.add(targetId);
                row.dirty = true;
            }
            // `currentStep` porte l'id de séquence : il reste valide après le déplacement.
        }
        if (!row.dirty) continue;
        const milestones = new Set(row.completedMilestones);
        for (const milestoneId of touched) {
            const contentIds =
                milestoneId === targetId
                    ? targetContentIds
                    : input.sourceContentIdsAfter[milestoneId] ?? [];
            const steps = row.completedSteps[milestoneId] ?? [];
            if (isBlockComplete(contentIds, steps)) milestones.add(milestoneId);
            else milestones.delete(milestoneId);
        }
        row.completedMilestones = [...milestones];
        if (
            arraysEqual(row.completedMilestones, row.originalCompletedMilestones) &&
            JSON.stringify(row.completedSteps) === row.originalCompletedSteps &&
            JSON.stringify(row.bookmarks) === row.originalBookmarks
        ) {
            row.dirty = false;
        }
    }

    const publicChanges: RushPublicProgressChange[] = publics
        .filter((row) => row.dirty)
        .map((row) => ({
            id: row.id,
            completedMilestones: row.completedMilestones,
            completedSteps: row.completedSteps,
            bookmarks: row.bookmarks,
            currentStep: row.currentStep,
        }));

    return { playerChanges, publicChanges };
}
