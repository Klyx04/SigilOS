/**
 * Textes d'objectifs de quête — règles **pures** de résolution des jetons bruts
 * (`{npc,4199}`, `{item,19396}`, `{monster,4444}`, `{map,id::Nom}`, `{subarea,id}`,
 * `{alteration,id}`) en libellés lisibles, sans jamais laisser un jeton technique à l'écran.
 */

export type QuestObjectiveTokenKind =
    | "npc"
    | "item"
    | "monster"
    | "map"
    | "subarea"
    | "alteration";

export type QuestObjectiveTokenNames = Partial<
    Record<QuestObjectiveTokenKind, ReadonlyMap<number, string>>
>;

export interface QuestObjectiveTokenIds {
    npc: number[];
    item: number[];
    monster: number[];
    map: number[];
    subarea: number[];
    alteration: number[];
}

const TOKEN_PATTERN = /\{\{?(npc|item|monster|map|subarea|alteration)\s*,\s*(\d+)(?:\s*::\s*([^{}]*))?\}\}?/gi;

const FALLBACK_LABELS: Record<QuestObjectiveTokenKind, string> = {
    npc: "un PNJ",
    item: "un objet",
    monster: "un monstre",
    map: "une carte",
    subarea: "une zone",
    alteration: "une altération",
};

function isTokenKind(value: string): value is QuestObjectiveTokenKind {
    return Object.prototype.hasOwnProperty.call(FALLBACK_LABELS, value);
}

/** Ids référencés par les jetons d'un ou plusieurs textes (pour résoudre en lot). */
export function extractQuestObjectiveTokenIds(text: string): QuestObjectiveTokenIds {
    const ids: QuestObjectiveTokenIds = {
        npc: [],
        item: [],
        monster: [],
        map: [],
        subarea: [],
        alteration: [],
    };
    const seen: Record<QuestObjectiveTokenKind, Set<number>> = {
        npc: new Set(),
        item: new Set(),
        monster: new Set(),
        map: new Set(),
        subarea: new Set(),
        alteration: new Set(),
    };
    for (const match of String(text ?? "").matchAll(TOKEN_PATTERN)) {
        const kind = match[1].toLowerCase();
        const id = Number(match[2]);
        if (!isTokenKind(kind) || !Number.isSafeInteger(id) || id <= 0) continue;
        if (seen[kind].has(id)) continue;
        seen[kind].add(id);
        ids[kind].push(id);
    }
    return ids;
}

function lookup(names: QuestObjectiveTokenNames, kind: QuestObjectiveTokenKind, id: number): string | null {
    const label = names[kind]?.get(id);
    return typeof label === "string" && label.trim() ? label.trim() : null;
}

/**
 * Remplace les jetons connus par leur nom résolu (ou un libellé générique lisible),
 * puis retire tout jeton résiduel pour ne jamais afficher `{...}` à l'utilisateur.
 */
export function formatQuestObjectiveText(text: string, names: QuestObjectiveTokenNames = {}): string {
    let output = String(text ?? "").replace(
        TOKEN_PATTERN,
        (_match, rawKind: string, rawId: string, rawLabel: string | undefined) => {
            const kind = rawKind.toLowerCase();
            const id = Number(rawId);
            const explicitLabel = typeof rawLabel === "string" ? rawLabel.trim() : "";
            if (!isTokenKind(kind)) return explicitLabel || "";
            // Pour une carte, le libellé explicite porté par le jeton prime (nom du lieu).
            if (kind === "map" && explicitLabel) return explicitLabel;
            return lookup(names, kind, id) || explicitLabel || FALLBACK_LABELS[kind];
        },
    );
    // Filet de sécurité : aucun jeton inconnu ou mal formé ne doit fuiter à l'écran.
    output = output
        .replace(/\{\{[^{}]*\}\}|\{[^{}]*\}/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    return output;
}
