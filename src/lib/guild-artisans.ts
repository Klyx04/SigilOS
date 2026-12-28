/**
 * Artisans de guilde par métier — règles pures partagées (annuaire, services,
 * encyclopédie, demandes). Aucun accès base ici.
 */

import { resolveMetierJob } from "@/lib/metiers";

export interface GuildArtisanRow {
    profileId: string;
    name: string;
    avatar: string | null;
    classe: string | null;
    level: number;
}

export interface GuildArtisanProfileInput {
    id: string;
    pseudoDofus: string | null;
    classe: string | null;
    metiers: unknown;
    user?: { name?: string | null; image?: string | null } | null;
}

function normalizeKey(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toLowerCase();
}

/** Niveau du membre pour ce métier (0 s'il ne le pratique pas). */
export function metierLevelForArtisan(
    metiersRaw: unknown,
    jobName: string,
    jobId?: string | null,
): number {
    const job = resolveMetierJob(jobName);
    const wantedName = normalizeKey(job?.name || jobName);
    const wantedId = normalizeKey(job?.id || jobId || "");
    const raw = Array.isArray(metiersRaw) ? metiersRaw : [];
    for (const entry of raw) {
        let id = "";
        let name = "";
        let level = 200;
        if (typeof entry === "string") {
            name = entry;
        } else if (entry && typeof entry === "object") {
            const record = entry as Record<string, unknown>;
            name = typeof record.name === "string" ? record.name : "";
            id = typeof record.id === "string" ? record.id : "";
            const rawLevel = record.level;
            const numericLevel =
                typeof rawLevel === "number"
                    ? rawLevel
                    : typeof rawLevel === "string" && rawLevel.trim() !== ""
                      ? Number(rawLevel)
                      : NaN;
            if (Number.isFinite(numericLevel)) {
                if (numericLevel <= 0) return 0;
                level = numericLevel;
            }
        }
        if (!name && !id) continue;
        const resolved = resolveMetierJob(name || id);
        const entryId = normalizeKey(resolved?.id || id || "");
        const entryName = normalizeKey(resolved?.name || name || "");
        if (
            (wantedId && entryId === wantedId) ||
            (wantedName && entryName === wantedName)
        ) {
            return Math.max(1, Math.min(200, Math.round(level)));
        }
    }
    return 0;
}

/** Filtre et trie les profils de guilde qui pratiquent ce métier (niveau décroissant). */
export function collectGuildArtisans(
    profiles: readonly GuildArtisanProfileInput[],
    jobName: string,
    options: { requiredLevel?: number | null; limit?: number } = {},
): GuildArtisanRow[] {
    const job = resolveMetierJob(jobName);
    const jobLabel = job?.name || jobName;
    const requiredLevel = options.requiredLevel ?? null;
    const limit = options.limit ?? 40;
    const out: GuildArtisanRow[] = [];
    for (const profile of profiles) {
        const level = metierLevelForArtisan(profile.metiers, jobLabel, job?.id);
        if (level <= 0) continue;
        if (requiredLevel != null && level < requiredLevel) continue;
        out.push({
            profileId: profile.id,
            name: profile.pseudoDofus || profile.user?.name || "Membre",
            avatar: profile.user?.image ?? null,
            classe: profile.classe ?? null,
            level,
        });
        if (out.length >= 500) break;
    }
    out.sort((a, b) => b.level - a.level || a.name.localeCompare(b.name, "fr"));
    return out.slice(0, limit);
}
