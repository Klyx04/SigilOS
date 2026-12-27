/**
 * Illustrations réelles des événements du calendrier (donjon / titan / Kralamoure).
 *
 * Le titre saisi à la main reste une source de secours fiable (patron
 * `resolveEventDungeonImage`), mais les événements miroirs DJ/Songes portent
 * déjà `metadata.source` + `metadata.mirror.names` : on les résout par ce chemin
 * d'abord, puis par le préfixe de titre (`[DJ]` / `[Titan]`). Les visuels réels
 * sont injectés côté serveur (`illustrationUrl`) pour que le dashboard et le
 * calendrier n'aient aucun appel réseau à faire au rendu.
 *
 * Fail-closed : aucune fiche trouvée ⇒ `null`, et les composants retombent sur
 * l'illustration du type d'événement (`resolveEventImagePath`).
 */

import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { KRALAMOURE_IMAGE_PATH } from "@/lib/calendar-event-images";
import { resolveEventIllustrationRef } from "@/lib/calendar-event-visual";

/** Longueur minimale/maximale d'un nom de donjon exploitable (borne d'entrée). */
const MIN_DUNGEON_NAME_LENGTH = 3;
const MAX_DUNGEON_NAME_LENGTH = 120;

function cleanedTitle(title: string | null | undefined): string {
    return (title ?? "").replace(/^\s*\[[^\]]*\]\s*/, "").trim();
}

export async function resolveEventDungeonImage(title: string | null | undefined): Promise<string | null> {
    const cleaned = cleanedTitle(title);
    if (cleaned.length < MIN_DUNGEON_NAME_LENGTH || cleaned.length > MAX_DUNGEON_NAME_LENGTH) return null;

    try {
        const dungeon = await db.dungeon.findFirst({
            where: { name: { equals: cleaned, mode: "insensitive" } },
            select: { imageUrl: true },
        });
        return dungeon?.imageUrl ?? null;
    } catch (error) {
        logger.warn("Illustration de donjon indisponible pour un événement", { error: String(error) });
        return null;
    }
}

export type EventWithOptionalIllustration = {
    type?: string | null;
    title?: string | null;
    metadata?: unknown;
    illustrationUrl?: string | null;
};

/**
 * Résout en lot les illustrations réelles de plusieurs événements (deux requêtes
 * indexées au maximum). Une erreur DB laisse `illustrationUrl: null` partout :
 * le rendu garde l'illustration du type, jamais une image inventée.
 */
export async function enrichEventsWithIllustrations<T extends EventWithOptionalIllustration>(
    events: readonly T[],
): Promise<(T & { illustrationUrl: string | null })[]> {
    if (events.length === 0) return [];

    const refs = events.map((event) => resolveEventIllustrationRef(event));
    const dungeonCandidates = new Set<string>();
    const titanCandidates = new Set<string>();
    const titleCandidates = new Set<string>();

    for (let i = 0; i < events.length; i += 1) {
        const event = events[i];
        const ref = refs[i];
        if (ref && ref.kind !== "kralamoure") {
            const target = ref.kind === "dungeon" ? dungeonCandidates : titanCandidates;
            target.add(ref.name);
            continue;
        }
        if (ref?.kind === "kralamoure") continue;
        const cleaned = cleanedTitle(event.title);
        if (cleaned.length >= MIN_DUNGEON_NAME_LENGTH && cleaned.length <= MAX_DUNGEON_NAME_LENGTH) {
            titleCandidates.add(cleaned);
        }
    }

    // Un titre libre peut nommer un donjon comme un titan : on l'ajoute aux deux.
    for (const name of titleCandidates) {
        dungeonCandidates.add(name);
        titanCandidates.add(name);
    }

    const dungeonMap = new Map<string, string | null>();
    const titanMap = new Map<string, string | null>();

    try {
        const [dungeons, titans] = await Promise.all([
            dungeonCandidates.size > 0
                ? db.dungeon.findMany({
                      where: { name: { in: [...dungeonCandidates], mode: "insensitive" } },
                      select: { name: true, imageUrl: true },
                  })
                : Promise.resolve([]),
            titanCandidates.size > 0
                ? db.titan.findMany({
                      where: { name: { in: [...titanCandidates], mode: "insensitive" } },
                      select: { name: true, imageUrl: true },
                  })
                : Promise.resolve([]),
        ]);
        for (const dungeon of dungeons) dungeonMap.set(dungeon.name.toLowerCase(), dungeon.imageUrl ?? null);
        for (const titan of titans) titanMap.set(titan.name.toLowerCase(), titan.imageUrl ?? null);
    } catch (error) {
        logger.warn("Illustrations d'événements indisponibles", { error: String(error) });
    }

    return events.map((event, index) => {
        const ref = refs[index];
        let illustrationUrl: string | null = null;
        if (ref?.kind === "kralamoure") {
            illustrationUrl = KRALAMOURE_IMAGE_PATH;
        } else if (ref) {
            const map = ref.kind === "dungeon" ? dungeonMap : titanMap;
            illustrationUrl = map.get(ref.name.toLowerCase()) ?? null;
        } else {
            const cleaned = cleanedTitle(event.title).toLowerCase();
            illustrationUrl = dungeonMap.get(cleaned) ?? titanMap.get(cleaned) ?? null;
        }
        return { ...event, illustrationUrl };
    });
}
