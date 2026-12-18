/**
 * Missions — **texte d'objectif partagé** (règle pure, client + serveur).
 *
 * Source unique pour les cartes, l'aperçu en direct et l'éditeur :
 *  • une mission issue du catalogue officiel lit son objectif **frais** dans le
 *    catalogue (`officialMissionId`) — un ancien payload enregistré avec un texte
 *    cassé ou un mauvais type reste donc rendu correctement, sans migration ;
 *  • une mission personnalisée est décrite depuis son payload, y compris les
 *    cinq familles d'anomalies du client 3.8 (zone, gardien, donjon, fragments,
 *    stabilisation des gardiens).
 */
import type { MissionCategoryType } from "@/lib/mission-config";
import { expeditionModeLabel } from "@/lib/mission-payloads";

const ELIXIR_LABELS: Record<string, string> = {
    uchronique: "Élixir uchronique",
    mineur: "Élixir uchronique mineur",
    ameliore: "Élixir uchronique amélioré",
    majeur: "Élixir uchronique majeur",
};

const SONGES_PALIERS: Record<number, string> = {
    1: "Pensées oniriques",
    2: "Balades fantastiques",
    3: "Espaces imaginaires",
    4: "Concepts brumeux",
    5: "Abstractions chimériques",
};

function lowerFirst(value: string): string {
    return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

function elixirLabel(value: unknown, fallback = "majeur"): string {
    const key = typeof value === "string" && Object.hasOwn(ELIXIR_LABELS, value) ? value : fallback;
    return ELIXIR_LABELS[key] ?? ELIXIR_LABELS.majeur;
}

/**
 * Texte officiel porté par le payload (rafraîchi depuis le catalogue par
 * `refreshOfficialMissionPayload` côté serveur / éditeur, sans embarquer le JSON
 * du catalogue dans le bundle membre).
 */
export function resolveOfficialObjectiveText(fallback?: unknown): string | null {
    if (typeof fallback === "string" && fallback.trim()) return fallback.trim();
    return null;
}

/** Description d'une anomalie (officielle ou personnalisée) depuis son payload. */
export function describeAnomalyObjective(payload: Record<string, any> | null | undefined): string {
    const p = payload ?? {};
    const type = typeof p.type === "string" ? p.type : "ZONE";
    const range = p.levelRange ? String(p.levelRange) : "200";
    const elixirKey = typeof p.elixir === "string" ? p.elixir : "majeur";
    const elixir = elixirLabel(elixirKey);
    const hasElixir = elixirKey !== "aucun";

    switch (type) {
        case "DONJON":
            return hasElixir
                ? `Vaincre un gardien de donjon sous anomalie de niveau ${range} ou + avec un ${lowerFirst(elixir)} activé`
                : `Vaincre un gardien de donjon sous anomalie de niveau ${range} ou +`;
        case "BOSS":
            return hasElixir
                ? `Vaincre un gardien d'anomalie de niveau ${range} sous l'effet d'un ${elixir}`
                : `Vaincre un gardien d'anomalie de niveau ${range}`;
        case "FRAGMENTS":
        case "COLLECTE": {
            const count = Number(p.targetCount) > 0 ? Number(p.targetCount) : 20;
            return `Obtenir ${count} Fragments d'anomalie dans une anomalie`;
        }
        case "STABILISATION":
        case "GARDIENS":
            return hasElixir
                ? `Vaincre 3 Gardiens des anomalies sous l'effet d'un ${elixir}`
                : "Vaincre 3 Gardiens des anomalies";
        case "ZONE":
        default:
            return `Vaincre 50 monstres dans un territoire de niveau ${range} ou + sous anomalie avec un élixir uchronique`;
    }
}

/**
 * Texte d'objectif affiché pour une mission, quelle que soit sa provenance.
 * Retourne une chaîne (les composants se chargent de la mise en forme).
 */
export function describeMissionObjective(
    category: MissionCategoryType | string,
    payload: Record<string, any> | null | undefined,
): string {
    const p = payload ?? {};
    const official = resolveOfficialObjectiveText(p.officialObjectiveText);
    if (official) return official;

    switch (category) {
        case "DONJON":
            return `Vaincre ${p.bossName || "le Boss"} dans son donjon`;
        case "REGULATION": {
            const targetName = p.monsterName || p.familyName || "monstres";
            const count = p.targetCount || 50;
            const zoneContext = p.zoneName ? ` en ${p.zoneName}` : " sur leur territoire";
            return `Vaincre ${count} ${targetName}${zoneContext}`;
        }
        case "ANOMALIE":
            return describeAnomalyObjective(p);
        case "SONGES": {
            if (p.epreuve) return `Terminer l'épreuve de Songe ${p.epreuve}`;
            const tier = Number(p.tier) || 2;
            const palierName = SONGES_PALIERS[tier] || SONGES_PALIERS[2];
            return `Démarrer un songe en ${p.difficulty || "Paradoxe"} ${p.level || "I"} et terminer le Palier ${tier} : les ${palierName}`;
        }
        case "EXPEDITION": {
            const modeLabel = expeditionModeLabel(p.mode);
            return `Vaincre ${p.bossName || "le Boss"} dans son expédition${modeLabel ? ` — ${modeLabel}` : ""}`;
        }
        case "EVENT": {
            if (p.eventType === "FRAGMENTS_ANOMALIE") {
                return "Obtenir 20 Fragments d'anomalie dans une anomalie";
            }
            if (p.eventType === "OBJECTIF" || p.description) {
                return p.description || "Participer à l'événement.";
            }
            if (p.eventType === "MONSTRE_SPECIAL" && p.monsterName) {
                return `Vaincre ${p.monsterName}${p.zoneName ? ` en ${p.zoneName}` : ""}`;
            }
            return "Participer à l'événement spécial.";
        }
        default:
            return "Objectif de mission hebdomadaire.";
    }
}
