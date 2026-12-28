import { z } from "zod";

export const SEASONAL_PRESET_IDS = [
    "none",
    "nowel",
    "halouine",
    "printemps",
    "ete",
    "anniversaire",
] as const;

export type SeasonalPresetId = (typeof SEASONAL_PRESET_IDS)[number];

export const SEASONAL_SCOPES = ["landing", "dashboard", "both"] as const;
export type SeasonalScope = (typeof SEASONAL_SCOPES)[number];

export const SEASONAL_INTENSITIES = ["subtle", "ambient"] as const;
export type SeasonalIntensity = (typeof SEASONAL_INTENSITIES)[number];

export type SeasonalSurface = "landing" | "dashboard";

export interface SeasonalPresetMeta {
    id: SeasonalPresetId;
    label: string;
    description: string;
    symbol: string;
}

export const SEASONAL_PRESETS: readonly SeasonalPresetMeta[] = [
    {
        id: "none",
        label: "Aucun",
        description: "Interface habituelle sans habillage saisonnier.",
        symbol: "—",
    },
    {
        id: "nowel",
        label: "Nowel",
        description: "Fin liseré givré et quelques flocons très discrets.",
        symbol: "❄",
    },
    {
        id: "halouine",
        label: "Halouine",
        description: "Lueur ambrée douce d'automne et brume chaude en haut d'écran.",
        symbol: "✦",
    },
    {
        id: "printemps",
        label: "Printemps",
        description: "Pétales clairs et bourgeons discrets en dérive lente.",
        symbol: "❀",
    },
    {
        id: "ete",
        label: "Été",
        description: "Poussières dorées légères et reflet solaire discret.",
        symbol: "☀",
    },
    {
        id: "anniversaire",
        label: "Anniversaire",
        description: "Confettis dorés et émeraude subtils pour célébrer la guilde.",
        symbol: "◆",
    },
] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDateSchema = z
    .union([z.string().regex(ISO_DATE_RE), z.null(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : null));

export const seasonalThemeSchema = z
    .object({
        enabled: z.boolean().default(false),
        preset: z.enum(SEASONAL_PRESET_IDS).default("none"),
        scope: z.enum(SEASONAL_SCOPES).default("both"),
        intensity: z.enum(SEASONAL_INTENSITIES).default("subtle"),
        startDate: optionalIsoDateSchema,
        endDate: optionalIsoDateSchema,
    })
    .refine(
        (v) => {
            if (v.startDate && v.endDate) {
                return v.startDate <= v.endDate;
            }
            return true;
        },
        { message: "La date de début doit précéder ou égaler la date de fin." }
    );

export type SeasonalThemeConfig = {
    enabled: boolean;
    preset: SeasonalPresetId;
    scope: SeasonalScope;
    intensity: SeasonalIntensity;
    startDate: string | null;
    endDate: string | null;
};

export const DEFAULT_SEASONAL_THEME: SeasonalThemeConfig = {
    enabled: false,
    preset: "none",
    scope: "both",
    intensity: "subtle",
    startDate: null,
    endDate: null,
};

/**
 * Parse strict et fail-closed d'un JSON `PlatformConfig.seasonalTheme`.
 * Toute donnée absente, inconnue ou incohérente retombe sur `DEFAULT_SEASONAL_THEME`.
 */
export function parseSeasonalTheme(raw: unknown): SeasonalThemeConfig {
    if (!raw || typeof raw !== "object") return { ...DEFAULT_SEASONAL_THEME };
    const parsed = seasonalThemeSchema.safeParse(raw);
    if (!parsed.success) return { ...DEFAULT_SEASONAL_THEME };
    return {
        enabled: parsed.data.enabled,
        preset: parsed.data.preset,
        scope: parsed.data.scope,
        intensity: parsed.data.intensity,
        startDate: parsed.data.startDate ?? null,
        endDate: parsed.data.endDate ?? null,
    };
}

/**
 * Détermine la surface éligible à partir du chemin URL.
 * Exclut strictement `/god`, `/overlay` (PiP en jeu) et `/api`.
 */
export function resolveSeasonalSurface(pathname: string | null | undefined): SeasonalSurface | null {
    if (!pathname) return null;
    if (pathname.startsWith("/god") || pathname.startsWith("/overlay") || pathname.startsWith("/api")) {
        return null;
    }
    if (pathname.startsWith("/dashboard")) {
        return "dashboard";
    }
    return "landing";
}

function toUtcDateKey(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/**
 * Retourne la configuration active pour une surface et un instant donnés,
 * ou `null` si le décor est désactivé, hors portée ou hors plage de dates.
 */
export function resolveActiveSeasonalTheme(
    raw: unknown,
    surface: SeasonalSurface | null,
    now: Date = new Date()
): SeasonalThemeConfig | null {
    if (!surface) return null;
    const cfg = parseSeasonalTheme(raw);
    if (!cfg.enabled || cfg.preset === "none") return null;
    if (cfg.scope !== "both" && cfg.scope !== surface) return null;

    const today = toUtcDateKey(now);
    if (cfg.startDate && today < cfg.startDate) return null;
    if (cfg.endDate && today > cfg.endDate) return null;

    return cfg;
}
