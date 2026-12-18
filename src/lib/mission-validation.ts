import type { MissionCategoryType } from "@/lib/mission-config";

/**
 * Règle pure de validation d'un brouillon de mission (éditeur admin).
 *
 * Extrait de `mission-editor.tsx` pour être testable et pour garantir qu'une
 * mission officielle du catalogue (notamment une **expédition**, qui n'a pas de
 * `dungeonId` côté client mais un `officialMissionId` / `monsterId`) reste
 * toujours enregistrable.
 */
export interface MissionDraftLike {
    category: MissionCategoryType;
    title?: string | null;
    payload?: Record<string, any> | null;
}

/** Retourne un message d'erreur si la mission est incomplète, `null` si valide. */
export function validateMissionDraft(m: MissionDraftLike): string | null {
    const payload = m.payload ?? {};
    if (!m.title?.trim()) {
        switch (m.category) {
            case "DONJON": return "Sélectionnez un donjon.";
            case "EXPEDITION": return "Sélectionnez un donjon pour l’expédition.";
            case "REGULATION": return "Sélectionnez une zone ou une famille de monstres.";
            case "ANOMALIE": return "Configurez l’anomalie (zone requise).";
            case "SONGES": return "Configurez les songes.";
            case "EVENT": return "Renseignez le titre et le type de mission événement.";
            default: return "Champs requis manquants.";
        }
    }

    // Champs supplémentaires par catégorie.
    if (m.category === "DONJON" && !payload.dungeonId) {
        return "Sélectionnez un donjon dans la liste.";
    }
    if (
        m.category === "EXPEDITION" &&
        !payload.dungeonId &&
        !payload.officialMissionId &&
        !payload.monsterId
    ) {
        return "Sélectionnez un donjon pour l’expédition.";
    }
    if (m.category === "REGULATION" && !payload.familyId && !payload.zoneId) {
        return "Sélectionnez au moins une zone ou une famille.";
    }
    if (m.category === "EVENT" && payload.eventType === "OBJECTIF" && !payload.description?.trim()) {
        return "Rédigez l'objectif de la mission.";
    }
    return null;
}
