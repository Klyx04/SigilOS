/**
 * Lot 2 — session live de raid : constantes + règles PURES (testées sans base).
 *
 * Le chrono est SERVEUR (`startedAt`/`endsAt` en base) : l'overlay ne fait
 * qu'afficher le restant. Les objectifs portent les points théoriques du
 * siphon guides (Mureine 1 000, Exécrabe 5 000, Willorque 10 000, paliers
 * 5k/7k/10k) : cocher = compteur de score, sans lire le coffre en jeu.
 */

import { z } from "zod";
import { sanitizeJardinsEnigmaState, type JardinsEnigmaState } from "@/lib/raid-overlay-ui";

/** Fenêtre de lancement du combat final (chrono jeu : 60 min Gigalodon, 120 min Jardin). */
export const RAID_LIVE_DURATION_MS = 60 * 60 * 1000;
export const RAID_LIVE_JARDIN_DURATION_MS = 120 * 60 * 1000;

/** TTL du state coopératif éphémère en Redis (6h, zéro migration Prisma). */
export const RAID_COOP_TTL_SECONDS = 6 * 60 * 60;

/** Durée officielle de l'instance selon le type de raid. */
export function raidLiveDurationMs(raidType: string): number {
    if (raidType === "jardin-eternel" || raidType === "jardin") {
        return RAID_LIVE_JARDIN_DURATION_MS;
    }
    return RAID_LIVE_DURATION_MS;
}

/** Clé Redis du state coopératif (isolée par guildConfigId et eventId). */
export function raidCoopKey(guildConfigId: string, eventId: string): string {
    return `raid-live:coop:${guildConfigId}:${eventId}`;
}

function boundedRecord<T extends z.ZodTypeAny>(valueSchema: T, maxKeys: number) {
    return z
        .record(z.string().max(24), valueSchema)
        .refine((obj) => Object.keys(obj).length <= maxKeys, { message: "Trop de clés" });
}

/** Patch borné d'un ou plusieurs solveurs d'énigmes du Jardin Éternel (fusion champ par champ). */
export const jardinsEnigmaPatchSchema = z
    .object({
        piecesPos: boundedRecord(z.string().max(8), 8).optional(),
        objetsSlots: boundedRecord(
            z.tuple([z.string().max(16).nullable(), z.string().max(16).nullable()]),
            8
        ).optional(),
        fleursPerRomain: boundedRecord(z.number().int().min(0).max(1).nullable(), 8).optional(),
        selectedColor: z.string().max(12).nullable().optional(),
        boatsMap1: boundedRecord(z.boolean(), 64).optional(),
        boatsMap2: boundedRecord(z.boolean(), 64).optional(),
        statueSelected: z.string().max(16).nullable().optional(),
        activeDirection: z.enum(["haut", "bas", "gauche", "droite"]).optional(),
    })
    .strict();

export type JardinsEnigmaPatch = z.infer<typeof jardinsEnigmaPatchSchema>;

export interface RaidCoopState {
    jardinHp: number;
    execrabeShapes: [string, string, string, string];
    pinceHolder: string;
    lightStartedAtMs: number | null;
    squads: Array<{ name: string; note: string }>;
    /** État partagé des 4 solveurs d'énigmes du Jardin Éternel (session live). */
    jardinEnigma: JardinsEnigmaState;
    updatedAtMs: number;
}

export const raidCoopPatchSchema = z.object({
    eventId: z.string().min(6).max(40),
    jardinHp: z.number().int().min(0).max(20).optional(),
    execrabeShapes: z.array(z.string().max(24)).length(4).optional(),
    pinceHolder: z.string().max(40).optional(),
    lightStartedAtMs: z.number().int().min(0).nullable().optional(),
    squads: z
        .array(z.object({ name: z.string().max(40), note: z.string().max(120) }))
        .max(4)
        .optional(),
    jardinEnigma: jardinsEnigmaPatchSchema.optional(),
});

export type RaidCoopPatch = Omit<z.infer<typeof raidCoopPatchSchema>, "eventId">;

export function defaultRaidCoopState(): RaidCoopState {
    return {
        jardinHp: 20,
        execrabeShapes: ["", "", "", ""],
        pinceHolder: "",
        lightStartedAtMs: null,
        squads: [],
        jardinEnigma: sanitizeJardinsEnigmaState(null),
        updatedAtMs: 0,
    };
}

export function mergeRaidCoopState(current: RaidCoopState, patch: RaidCoopPatch, nowMs: number = Date.now()): RaidCoopState {
    const currentEnigma = sanitizeJardinsEnigmaState(current.jardinEnigma);
    return {
        jardinHp: patch.jardinHp ?? current.jardinHp,
        execrabeShapes: patch.execrabeShapes
            ? [patch.execrabeShapes[0], patch.execrabeShapes[1], patch.execrabeShapes[2], patch.execrabeShapes[3]]
            : current.execrabeShapes,
        pinceHolder: patch.pinceHolder !== undefined ? patch.pinceHolder : current.pinceHolder,
        lightStartedAtMs: patch.lightStartedAtMs !== undefined ? patch.lightStartedAtMs : current.lightStartedAtMs,
        squads: patch.squads ?? current.squads,
        jardinEnigma: sanitizeJardinsEnigmaState(
            patch.jardinEnigma ? { ...currentEnigma, ...patch.jardinEnigma } : currentEnigma
        ),
        updatedAtMs: nowMs,
    };
}

/**
 * Canal Redis d'une session live : `raid-live:<eventId>`.
 *
 * ⚠️ Règle **pure** et **non exportable depuis un module `"use server"`** : Next
 * refuse catégoriquement tout export synchrone d'un fichier `"use server"`
 * (« Server Actions must be async functions » — build cassé). Elle vit donc ici,
 * à côté des autres règles du lot : les server actions **publient** dessus et le
 * pont WebSocket s'y **abonne** (`src/server/websocket/raid-live.ts`,
 * `psubscribe "raid-live:*"`) — une seule définition du préfixe.
 */
export function raidLiveChannel(eventId: string): string {
    return `raid-live:${eventId}`;
}

export interface RaidLiveObjective {
    id: string;
    label: string;
    /** Points théoriques au coffre (0 = jalon sans points). */
    points: number;
    done: boolean;
}

/** Objectifs fermés du Gigalodon (siphon guides corrélé, lot 1). */
export function defaultGigalodonObjectives(): RaidLiveObjective[] {
    const items: Array<[string, string, number]> = [
        ["farm-moins-1", "Étage -1 : 18 groupes nettoyés", 0],
        ["mureine", "Mureine vaincue (relique +1 000)", 1000],
        ["luminarium", "Luminarium résolu (-3)", 0],
        ["execrabe", "Exécrabe vaincu (relique +5 000)", 5000],
        ["statues", "Statues sous le lac (ordre exact)", 0],
        ["raccourci", "Raccourci pince ouvert [6,10]", 0],
        ["depot-10k", "Dépôt coffre ≥ 10 000 pts (jalon drop 20 %)", 0],
        ["fragment-4", "Fragment 4 (Krak'Haine -5)", 0],
        ["willorque", "Willorque vaincu (relique +10 000)", 10000],
        ["depot-final", "Dépôt final avant Gigalodon", 0],
        ["gigalodon", "Gigalodon lancé (burst 3 tours)", 15000],
    ];
    return items.map(([id, label, points]) => ({ id, label, points, done: false }));
}

/** Objectifs chiffrés du Sanctuaire des Jardins Éternels (cap 50 000 pts). */
export function defaultJardinObjectives(): RaidLiveObjective[] {
    const items: Array<[string, string, number]> = [
        ["aile-1", "Aile 1 : 6 Bateaux (+2 000)", 2000],
        ["aile-2", "Aile 2 : Échiquier (+2 000)", 2000],
        ["aile-3", "Aile 3 : Fleurs & Piédestaux (+2 000)", 2000],
        ["aile-4", "Aile 4 : Statues du Clos (+2 000)", 2000],
        ["gardien-ouvrage", "Veilleur de l'Ouvrage (+5 000)", 5000],
        ["gardien-clos", "Gardien du Clos (+5 000)", 5000],
        ["gardien-reserve", "Défenseur de la Réserve (+5 000)", 5000],
        ["gardien-cour", "Sentinelle de la Cour (+5 000)", 5000],
        ["corridor-60", "Corridor : 60 combats solo (+2 000)", 2000],
        ["reine-ecarlate", "Reine Écarlate vaincue (+10 000)", 10000],
        ["princesse-maudite", "Princesse Maudite vaincue (+10 000)", 10000],
    ];
    return items.map(([id, label, points]) => ({ id, label, points, done: false }));
}

/**
 * Objectifs par type de raid.
 * Si `stepTitles` est fourni, conserve la dérivation par titres (tests historiques).
 * Sinon, retourne la grille chiffrée officielle (Gigalodon ou Jardin Éternel).
 */
export function defaultObjectivesForRaid(raidType: string, stepTitles: string[] = []): RaidLiveObjective[] {
    if (raidType === "gigalodon") return defaultGigalodonObjectives();
    if (stepTitles.length > 0) {
        return stepTitles.slice(0, 16).map((title, i) => ({
            id: `etape-${i + 1}`,
            label: String(title).slice(0, 120),
            points: 0,
            done: false,
        }));
    }
    if (raidType === "jardin-eternel" || raidType === "jardin") return defaultJardinObjectives();
    return [];
}

/** Score théorique = somme des points des objectifs cochés. */
export function liveScoreOf(objectives: RaidLiveObjective[]): number {
    return objectives.reduce((sum, o) => sum + (o.done ? Math.max(0, Math.floor(Number(o.points) || 0)) : 0), 0);
}

export type RaidLiveAlertLevel = "ok" | "warn15" | "warn30" | "alert45" | "ended";

/**
 * Palier d'alerte du chrono (temps ÉCOULÉ) : 15/30 ambre, 45 rouge, 60 fin.
 * `nowMs` injectable (tests).
 */
export function liveAlertLevel(startedAtMs: number, nowMs: number = Date.now()): RaidLiveAlertLevel {
    return liveAlertLevelForRaid(startedAtMs, "gigalodon", nowMs);
}

/** Palier d'alerte proportionnel à la durée officielle du raid (60 min / 120 min). */
export function liveAlertLevelForRaid(
    startedAtMs: number,
    raidType: string,
    nowMs: number = Date.now()
): RaidLiveAlertLevel {
    const duration = raidLiveDurationMs(raidType);
    const ratio = (nowMs - startedAtMs) / duration;
    if (ratio >= 1) return "ended";
    if (ratio >= 0.75) return "alert45";
    if (ratio >= 0.5) return "warn30";
    if (ratio >= 0.25) return "warn15";
    return "ok";
}

/** `mm:ss` restants (jamais négatif). */
export function formatLiveRemaining(endsAtMs: number, nowMs: number = Date.now()): string {
    const ms = Math.max(0, endsAtMs - nowMs);
    const totalS = Math.floor(ms / 1000);
    const mm = String(Math.floor(totalS / 60)).padStart(2, "0");
    const ss = String(totalS % 60).padStart(2, "0");
    return `${mm}:${ss}`;
}

/** Garde d'objectif : forme valide venue de base (fail-closed). */
export function isValidObjective(o: unknown): o is RaidLiveObjective {
    if (typeof o !== "object" || o === null) return false;
    const r = o as Record<string, unknown>;
    return (
        typeof r.id === "string" && r.id.length > 0 && r.id.length <= 64 &&
        typeof r.label === "string" && r.label.length > 0 && r.label.length <= 160 &&
        Number.isFinite(Number(r.points)) &&
        typeof r.done === "boolean"
    );
}
