"use server";

import { cache } from "react";
import { db } from "@/lib/prisma";
import { withSpan } from "@/lib/perf-span";
import {
    PUBLIC_LAYOUT_CONFIG_SELECT,
    toPublicLayoutConfig,
} from "@/lib/platform-config-public";

/**
 * 📖 Lecture **publique** du singleton `PlatformConfig`.
 *
 * Appelée par les coques hors God (dashboard de guilde, docs, landing) pour lire
 * des drapeaux **non sensibles** (`donationsEnabled`, `maintenanceMode`,
 * `autoOnboardingEnabled`…). Aucune garde d'accès : la config ne contient que des
 * drapeaux d'affichage publics, et un échec BDD est **géré par l'appelant**
 * (`success: false` ⇒ valeur par défaut côté appelant).
 *
 * ⚠️ Ne pas confondre avec `getPlatformConfig()` de `god-mini-games-actions.ts`,
 * qui est **God-only** (jette « Unauthorized » pour tout autre appelant) et sert
 * les onglets God.
 *
 * Historique : ce lecteur vivait dans `god-roadmap-actions.ts`, supprimé avec la
 * Roadmap Pro (chantier « purge des onglets morts du God », 28/09/2026).
 */
/**
 * Cache **par requête** uniquement (React `cache`) : le layout racine et celui du
 * dashboard lisent la même ligne ; on la lit une fois. Pas de TTL/Redis :
 * `maintenanceMode` doit couper immédiatement une session déjà ouverte.
 */
export const getPlatformConfig = cache(async () => {
    try {
        const config = await withSpan("platformConfig.read", "db", () =>
            db.platformConfig.findUnique({
                where: { id: "singleton" },
                select: PUBLIC_LAYOUT_CONFIG_SELECT,
            })
        );
        return { success: true, data: config ? toPublicLayoutConfig(config) : null };
    } catch (e: any) {
        return { success: false, error: e.message };
    }
});
