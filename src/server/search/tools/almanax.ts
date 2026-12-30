/**
 * Outil copilote `almanax` — offre et bonus d'un jour précis.
 *
 * Fail-closed : `canRun` exige `canViewResources`. La date provient uniquement
 * de `intent.filters.dateFrom` (ou du jour courant Europe/Paris), est validée
 * strictement (`AAAA-MM-JJ`, ± un an) et seule une date valide déclenche la
 * lecture sur l'hôte fixe de la source. Un échec réseau retourne une carte vide.
 */
import type { CopilotCard, CopilotFact } from "@/lib/search/contract";
import { fetchAlmanaxForDate, resolveAlmanaxDateInput } from "@/lib/almanax";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";
import { isInternalHref, sanitizeText, truncateText } from "./_helpers";

function formatFrenchDate(isoDate: string): string {
    const [year, month, day] = isoDate.split("-").map(Number);
    if (!year || !month || !day) return isoDate;
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("fr-FR", {
        timeZone: "UTC",
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
    });
}

export const almanaxTool: CopilotTool = {
    id: "almanax",
    label: "Almanax",
    canRun(ctx: UserContext): boolean {
        return Boolean(ctx?.isAuthenticated && ctx.canViewResources);
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        const { intent, scope, signal } = input;
        if (!scope?.guildId || scope.ctx?.canViewResources !== true) return { cards: [] };

        const resolution = resolveAlmanaxDateInput(intent?.filters?.dateFrom);
        if (!resolution.ok) {
            return {
                answer:
                    resolution.error === "out_of_range"
                        ? "Date Almanax hors bornes (un an maximum autour d'aujourd'hui)."
                        : "Date Almanax invalide (format attendu : AAAA-MM-JJ).",
                cards: [],
                suggestions: ["L'Almanax d'aujourd'hui", "L'Almanax de demain"],
            };
        }

        const date = resolution.date;
        const result = await fetchAlmanaxForDate(date, { signal });
        if (!result.success || !result.data) {
            return { cards: [] };
        }

        const data = result.data;
        const bonusDescription = sanitizeText(data.bonus?.description, 160);
        const bonusType = sanitizeText(data.bonus?.type?.name, 60);
        const itemName = sanitizeText(data.tribute?.item?.name, 100);
        const rawQuantity = data.tribute?.quantity;
        const quantity =
            typeof rawQuantity === "number" && Number.isFinite(rawQuantity)
                ? Math.max(0, Math.trunc(rawQuantity))
                : null;
        if (!bonusDescription && !itemName) return { cards: [] };

        const dateLabel = formatFrenchDate(date);
        const offering = itemName
            ? `${itemName} ×${quantity ?? 1}`
            : "Offrande inconnue";
        const facts: CopilotFact[] = [
            { label: "Date", value: `${dateLabel} (${date})` },
            ...(bonusDescription ? [{ label: "Bonus", value: bonusDescription }] : []),
            { label: "Offrande", value: offering },
            ...(bonusType ? [{ label: "Type de bonus", value: bonusType }] : []),
        ];

        const href = `/dashboard/${scope.guildId}/ressources?tab=almanax`;
        const card: CopilotCard = {
            id: `almanax:${date}`,
            kind: "almanax",
            domain: "almanax",
            title: `Almanax du ${dateLabel}`,
            subtitle: bonusType ? `Bonus · ${bonusType}` : "Bonus du jour",
            facts: facts.slice(0, 4),
            href: isInternalHref(href) ? href : `/dashboard/${scope.guildId}/ressources`,
        };

        const answer = truncateText(
            `Almanax du ${dateLabel} : ${bonusDescription || "bonus non communiqué"} — offrande : ${offering}.`,
            240,
        );

        return { answer, cards: [card] };
    },
};
