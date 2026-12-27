/**
 * Chargeurs serveur du dashboard — **mémoïsés par requête** (`React.cache`).
 *
 * Pourquoi ce fichier : la page appelle désormais plusieurs sections serveur
 * indépendantes (Agenda, Aujourd'hui, Priorité…). Sans ce cache, chaque section
 * relirait `GuildEvent` pour le même rendu. `cache()` garantit **une seule**
 * lecture par requête, partagée entre les frontières `<Suspense>`.
 *
 * - Aucune directive `"use server"` : module serveur utilisé par les composants
 *   RSC uniquement, jamais exposé au navigateur.
 * - Les actions sous-jacentes gardent leurs propres gardes d'authentification
 *   et d'isolation de guilde (aucune règle de sécurité déplacée ici).
 * - Noms de spans **constants** (jamais de `guildId`) pour borner la cardinalité
 *   Sentry (`tests/unit/perf-span.test.ts`).
 */
import { cache } from "react";
import { withSpan } from "@/lib/perf-span";
import { getDashboardCalendar } from "@/server/actions/calendar-actions";
import { getGuildStats } from "@/server/actions/guild-stats-actions";
import { getActivePresence } from "@/server/actions/presence-actions";
import { getUnifiedActiveGroups } from "@/server/actions/unified-groups-actions";
import { getUnifiedGuildActivity } from "@/server/actions/unified-activity-actions";
import { getMyOcreProgress } from "@/server/actions/ocre-actions";
import { getDashboardKpis } from "@/server/actions/dashboard-kpi-actions";

type DashboardCalendar = Awaited<ReturnType<typeof getDashboardCalendar>>;

const EMPTY_CALENDAR = {
    success: false as const,
    events: [],
    activeRaid: null,
    focusEvent: null,
} as unknown as DashboardCalendar;

export const loadDashboardCalendar = cache((guildId: string): Promise<DashboardCalendar> =>
    withSpan("dashboard.page.getDashboardCalendar", "function", () => getDashboardCalendar(guildId)).catch(
        () => EMPTY_CALENDAR,
    ),
);

export const loadDashboardStats = cache((guildId: string) =>
    withSpan("dashboard.page.getGuildStats", "function", () => getGuildStats(guildId)).catch(
        () => ({ success: false as const, error: "Statistiques indisponibles" }),
    ),
);

export const loadDashboardPresence = cache((guildId: string) =>
    withSpan("dashboard.page.getActivePresence", "function", () => getActivePresence(guildId, 50)),
);

export const loadDashboardGroups = cache((guildId: string) =>
    withSpan("dashboard.page.getUnifiedActiveGroups", "function", () => getUnifiedActiveGroups(guildId)).catch(
        () => ({ success: false as const, groups: [] }),
    ),
);

export const loadDashboardActivity = cache((guildId: string) =>
    withSpan("dashboard.page.getUnifiedGuildActivity", "function", () =>
        getUnifiedGuildActivity(guildId, 12),
    ).catch(() => []),
);

export const loadDashboardOcreProgress = cache((guildId: string) =>
    withSpan("dashboard.page.getMyOcreProgress", "function", () => getMyOcreProgress(guildId)).catch(
        () => ({ success: false as const, data: undefined }),
    ),
);

export const loadDashboardKpis = cache((guildId: string) =>
    withSpan("dashboard.page.getDashboardKpis", "function", () => getDashboardKpis(guildId)).catch(
        () => ({ success: false as const, error: "Statistiques indisponibles" }),
    ),
);
