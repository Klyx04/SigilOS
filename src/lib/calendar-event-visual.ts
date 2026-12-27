/**
 * Calendrier — visuel réel d'un événement (boss/donjon/titan/raid/Kralamoure).
 *
 * Règle unique partagée entre le dashboard et le module Calendrier : quand le
 * serveur a résolu l'illustration réelle de la fiche liée (`illustrationUrl`),
 * les composants l'utilisent ; sinon ils retombent sur l'illustration du type
 * (`resolveEventImagePath`), jamais sur une icône générique.
 */

import {
    eventIllustrationRef,
    isKralamoureEvent,
    resolveEventImagePath,
} from "@/lib/calendar-event-images";

export type ResolvedEventIllustration =
    | { kind: "kralamoure" }
    | { kind: "dungeon" | "titan"; name: string };

export function resolveEventIllustrationRef(event: {
    type?: string | null;
    metadata?: unknown;
    title?: string | null;
}): ResolvedEventIllustration | null {
    if (isKralamoureEvent(event.type ?? "", event.metadata)) return { kind: "kralamoure" };
    const ref = eventIllustrationRef(event.metadata, event.title);
    return ref ? { kind: ref.kind, name: ref.name } : null;
}

export function eventThumbnailUrl(event: {
    illustrationUrl?: string | null;
    type?: string | null;
    metadata?: unknown;
}): string {
    const resolved = typeof event.illustrationUrl === "string" ? event.illustrationUrl.trim() : "";
    if (resolved) return resolved;
    return resolveEventImagePath(event.type ?? "OTHERS", event.metadata);
}
