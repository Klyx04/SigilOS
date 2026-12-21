/**
 * Flux d'activité du dashboard — règles pures (libellés, regroupement, actifs du jour).
 *
 * Une seule source de vérité pour les libellés : les dix modules d'activité de
 * guilde viennent de `guild-activity.ts` (`GUILD_ACTIVITY_MODULE_BY_KIND`), les
 * types historiques du flux gardent leur libellé dédié. Aucun composant ne
 * redéfinit un dictionnaire partiel.
 */
import {
    GUILD_ACTIVITY_KINDS,
    GUILD_ACTIVITY_MODULE_BY_KIND,
    type GuildActivityKind,
} from "@/lib/guild-activity";

const LEGACY_ACTIVITY_TYPE_LABELS: Record<string, string> = {
    SERVICE: "Service",
    LOAN: "Prêt",
    VAULT: "Coffre",
    MISSION_VALIDATED: "Mission",
    ACHIEVEMENT_VALIDATED: "Succès",
    OCRE_TRADE: "Metamob",
    DONATION_VALIDATED: "Don",
    DJ_POST: "Donjon",
    STUFF_UPLOAD: "Stuff",
    CONNECTION: "Connexion",
};

const GUILD_ACTIVITY_SHORT_LABELS: Record<GuildActivityKind, string> = {
    missions: "Mission",
    donjons: "Donjon",
    songes: "Songes",
    ocre: "Ocre",
    events: "Agenda",
    succes: "Succès",
    dofus: "Dofus",
    paliers: "Palier",
    ladder: "Ladder",
    objectifs: "Objectifs",
};

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
    ...LEGACY_ACTIVITY_TYPE_LABELS,
    ...Object.fromEntries(
        GUILD_ACTIVITY_KINDS.map((kind) => [
            GUILD_ACTIVITY_MODULE_BY_KIND[kind],
            GUILD_ACTIVITY_SHORT_LABELS[kind],
        ]),
    ),
};

/** Libellé sobre d'un type d'activité ; jamais une clé brute connue. */
export function resolveActivityTypeLabel(type: unknown): string {
    if (typeof type !== "string" || !type.trim()) return "Activité";
    return ACTIVITY_TYPE_LABELS[type] ?? type;
}

export interface ActivityFeedLogLike {
    id?: string;
    type?: string | null;
    createdAt?: Date | string | null;
    summary?: string | null;
    imageUrl?: string | null;
    actor?: {
        pseudoDofus?: string | null;
        discordNickname?: string | null;
        user?: { name?: string | null } | null;
        image?: string | null;
    } | null;
}

function explicitActorName(log: ActivityFeedLogLike): string | null {
    const raw =
        log.actor?.pseudoDofus ||
        log.actor?.discordNickname ||
        log.actor?.user?.name;
    return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

/** Nom affiché de l'acteur (repli « Membre »). */
export function getActivityActorName(log: ActivityFeedLogLike): string {
    return explicitActorName(log) ?? "Membre";
}

export interface GroupedActivityEntry<T extends ActivityFeedLogLike> {
    log: T;
    count: number;
}

/**
 * Regroupe les **entrées consécutives identiques** (même acteur + même résumé).
 * On garde la première ligne (la plus récente, le flux étant trié desc) et un
 * compteur discret ; deux actions identiques séparées par autre chose ne sont
 * jamais fusionnées.
 */
export function groupConsecutiveActivity<T extends ActivityFeedLogLike>(
    logs: readonly T[],
): GroupedActivityEntry<T>[] {
    const groups: GroupedActivityEntry<T>[] = [];
    let previousKey: string | null = null;

    for (const log of logs) {
        const key = `${getActivityActorName(log)}\u0000${log.type ?? ""}\u0000${log.summary ?? ""}`;
        if (previousKey === key && groups.length > 0) {
            groups[groups.length - 1].count += 1;
        } else {
            groups.push({ log, count: 1 });
            previousKey = key;
        }
    }

    return groups;
}

/**
 * Nombre d'acteurs distincts ayant une activité aujourd'hui. Un acteur absent
 * n'est jamais compté (l'ancien `Set.add(undefined)` fabriquait un « 1 actif »).
 */
export function countActiveActorsToday(
    logs: readonly ActivityFeedLogLike[],
    now: Date = new Date(),
): number {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const actors = new Set<string>();

    for (const log of logs) {
        if (!log.createdAt) continue;
        const date = new Date(log.createdAt);
        if (Number.isNaN(date.getTime()) || date < todayStart) continue;
        const name = explicitActorName(log);
        if (name) actors.add(name);
    }

    return actors.size;
}
