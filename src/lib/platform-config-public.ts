/**
 * DTO publics de `PlatformConfig`.
 *
 * Une Server Action publique ne doit jamais renvoyer la ligne complète
 * (`PlatformConfig` porte des identifiants Discord internes, la blacklist
 * GeoGuesser, les messages God, etc.). Ces helpers et ces `select` sont la
 * source unique des champs réellement exposés hors God.
 */

export const PUBLIC_PLATFORM_CONFIG_SELECT = {
    nsfwFilterEnabled: true,
    maintenanceMessage: true,
} as const;

export type PublicPlatformConfig = {
    nsfwFilterEnabled: boolean;
    maintenanceMessage: string | null;
};

type PublicPlatformConfigRow = {
    nsfwFilterEnabled?: boolean | null;
    maintenanceMessage?: string | null;
} | null | undefined;

export function toPublicPlatformConfig(row: PublicPlatformConfigRow): PublicPlatformConfig {
    return {
        nsfwFilterEnabled: row?.nsfwFilterEnabled ?? true,
        maintenanceMessage: row?.maintenanceMessage ?? null,
    };
}

import { parseSeasonalTheme, type SeasonalThemeConfig } from "@/lib/seasonal-theme";

export const PUBLIC_LAYOUT_CONFIG_SELECT = {
    donationsEnabled: true,
    forceDarkMode: true,
    maintenanceMode: true,
    autoOnboardingEnabled: true,
    seasonalTheme: true,
} as const;

export type PublicLayoutConfig = {
    donationsEnabled: boolean;
    forceDarkMode: boolean;
    maintenanceMode: boolean;
    autoOnboardingEnabled: boolean;
    seasonalTheme: SeasonalThemeConfig;
};

type PublicLayoutConfigRow = (Partial<Omit<PublicLayoutConfig, "seasonalTheme">> & {
    seasonalTheme?: unknown;
}) | null | undefined;

export function toPublicLayoutConfig(row: PublicLayoutConfigRow): PublicLayoutConfig {
    return {
        donationsEnabled: row?.donationsEnabled ?? true,
        forceDarkMode: row?.forceDarkMode ?? false,
        maintenanceMode: row?.maintenanceMode ?? false,
        autoOnboardingEnabled: row?.autoOnboardingEnabled ?? true,
        seasonalTheme: parseSeasonalTheme(row?.seasonalTheme),
    };
}
