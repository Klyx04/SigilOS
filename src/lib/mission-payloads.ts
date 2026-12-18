/**
 * Mission Payload Types
 * Typed payloads for each mission category stored in the JSONB field.
 */

// === DONJON ===
export type DungeonPayload = {
    dungeonId: string;
    dungeonName: string;
    bossName: string;
    level: number;
    dpnlUrl?: string;
    imageUrl?: string;
}

// === REGULATION ===
export type RegulationPayload = {
    zoneId: string;
    zoneName: string;
    familyId?: string;
    familyName?: string;
    monsterId?: string;
    monsterName?: string;
    targetCount: 50; // Always 50
    imageUrl?: string;
}

// === ANOMALIE ===
export type AnomaliePayload = {
    type: 'ZONE' | 'BOSS' | 'DONJON' | 'GARDIENS' | 'COLLECTE' | 'FRAGMENTS' | 'STABILISATION';
    levelRange: AnomalieLevelRange;
    fragmentLevel?: 1 | 2 | 3; // Only for COLLECTE type (maj 3.5)
    /** Quantité cible des fragments d'anomalie (5/10/15/20 dans le client 3.8). */
    targetCount?: number;
    // 'uchronique' = Élixir uchronique sans niveau (ajout chantier #145)
    elixir?: 'aucun' | 'uchronique' | 'mineur' | 'ameliore' | 'majeur';
}

// === SONGES ===
export type SongesPayload = {
    difficulty: 'Rêve' | 'Paradoxe' | 'Cauchemar';
    level: 'I' | 'II' | 'III' | 'IV';
    tier: 1 | 2 | 3 | 4 | 5;
}

// === ÉPREUVE SONGE (4 épreuves spéciales : Fonsocac, Nilezaff, Reversed, Sinjsonj) ===
export type SongesEpreuvePayload = {
    epreuve: 'Fonsocac' | 'Nilezaff' | 'Reversed' | 'Sinjsonj';
    imageUrl?: string;
}

// === EXPEDITION ===
export type ExpeditionMode = 'bravoure' | 'audace' | 'aucun';

export type ExpeditionPayload = {
    dungeonId?: string;
    dungeonName: string;
    bossName: string;
    mode: ExpeditionMode;
    level: number;
    monsterId?: string;
    dpnlUrl?: string;
    imageUrl?: string;
}

// === EVENT ===
export type EventPayload = {
    eventType?: 'REGULATION' | 'DONJON' | 'MONSTRE_SPECIAL' | 'OBJECTIF' | 'FRAGMENTS_ANOMALIE';
    contextPreset?: 'VULKANIA' | 'NOWEL' | 'PWAK' | 'HALOUINE' | 'AUTRE';
    contextManual?: string;
    description?: string;
    dungeonId?: string;
    dungeonName?: string;
    bossName?: string;
    level?: number;
    imageUrl?: string;
    zoneId?: string;
    zoneName?: string;
    familyId?: string;
    familyName?: string;
    targetCount?: number;
    monsterName?: string;
    title?: string;
    customObjective?: string;
    // Notes / instructions libres (maj 2026-08) — missions spéciales
    notes?: string;
}

// Union type for all payloads
export type MissionPayload =
    | DungeonPayload
    | RegulationPayload
    | AnomaliePayload
    | SongesPayload
    | SongesEpreuvePayload
    | ExpeditionPayload
    | EventPayload;

// Songes configuration (fixed values)
export const SONGES_CONFIG = {
    difficulties: ['Rêve', 'Paradoxe', 'Cauchemar'] as const,
    levels: {
        'Rêve': ['I', 'II', 'III'] as const,
        'Paradoxe': ['I', 'II', 'III', 'IV'] as const,
        'Cauchemar': ['I', 'II', 'III'] as const,
    },
    tiers: [1, 2, 3, 4, 5] as const,
    epreuves: ['Fonsocac', 'Nilezaff', 'Reversed', 'Sinjsonj'] as const,
};

// Anomalie level ranges (30/80/130 = paliers officiels R1/R2/R3 du client 3.8)
export type AnomalieLevelRange =
    | '30' | '50+' | '80' | '100+' | '130' | '150' | '160' | '170' | '180' | '190' | '200';
export const ANOMALIE_LEVEL_RANGES: AnomalieLevelRange[] = [
    '30', '50+', '80', '100+', '130', '150', '160', '170', '180', '190', '200',
];

// Expedition modes
export const EXPEDITION_MODES = [
    { value: 'bravoure', label: 'Bravoure' },
    { value: 'audace', label: 'Audace' },
    { value: 'aucun', label: 'Aucun modificateur' },
] as const;

/** Normalise une valeur de mode d'expédition (données anciennes ou saisie libre). */
export function normalizeExpeditionMode(value: unknown): ExpeditionMode {
    return value === 'bravoure' || value === 'audace' ? value : 'aucun';
}

/**
 * Détecte la variante d'expédition dans les textes officiels du client.
 * Les titres sont identiques (« Expédition de Solar ») : seul l'objectif porte
 * « de l'audace » ou « de bravoure ».
 */
export function detectExpeditionMode(...texts: Array<string | null | undefined>): ExpeditionMode {
    const blob = texts.filter(Boolean).join(' ').toLowerCase();
    if (/\bbravoure\b/.test(blob)) return 'bravoure';
    if (/\baudace\b/.test(blob)) return 'audace';
    return 'aucun';
}

/** Libellé humain d'un mode actif, ou `null` quand il n'y a pas de modificateur. */
export function expeditionModeLabel(value: unknown): string | null {
    const mode = normalizeExpeditionMode(value);
    if (mode === 'aucun') return null;
    return EXPEDITION_MODES.find((entry) => entry.value === mode)?.label ?? null;
}
