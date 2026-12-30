/**
 * Outil copilote `commands` — catalogue réel des commandes Discord
 * (`SLASH_COMMANDS_CATALOG`, source unique de `CommandsVisualGuide`) filtré par
 * les permissions de guilde (`GuildSlashCommandPermission`).
 *
 * Fail-closed : `canRun` exige `canViewCommands`. Les commandes `staffOnly`
 * restent hors du copilote (comme sur la page membre `/commandes`), et les
 * commandes désactivées ou réservées à un rôle que le membre ne possède pas
 * sont masquées. Aucun contournement « super admin » n'est câblé ici : seuls
 * les flags serveur du contexte guilde décident.
 */
import type { CopilotCard, CopilotFact } from "@/lib/search/contract";
import { SLASH_COMMANDS_CATALOG, type SlashCommandDefinition } from "@/lib/slash-commands-catalog";
import { db } from "@/lib/prisma";
import type { CopilotTool, CopilotToolInput, CopilotToolOutput } from "@/server/search/tool";
import type { UserContext } from "@/server/actions/user-actions";
import {
    clampLimit,
    isInternalHref,
    normalizeSearchText,
    resolveGuildConfigId,
    resolveSearchTerm,
    sanitizeText,
    scoreSearch,
    truncateText,
} from "./_helpers";

const CATEGORY_LABELS: Record<SlashCommandDefinition["category"], string> = {
    UTILITAIRE: "Utilitaires",
    DONJONS_QUETES: "Donjons & Quêtes",
    PROFIL: "Profil & Badges",
    COMMUNAUTE: "Communauté",
    STAFF: "Staff",
};

function cleanCommandTerm(raw: string): string {
    let term = raw.trim().replace(/^\/+/, "").trim();
    if (/^(?:la\s+)?commande\s+/i.test(term)) {
        term = term.replace(/^(?:la\s+)?commande\s+/i, "").trim();
    }
    term = term.replace(/^\/+/, "").trim();
    return term;
}

export const commandsTool: CopilotTool = {
    id: "commands",
    label: "Commandes Discord",
    canRun(ctx: UserContext): boolean {
        return Boolean(ctx?.isAuthenticated && ctx.canViewCommands);
    },
    async run(input: CopilotToolInput): Promise<CopilotToolOutput> {
        const { intent, scope, limit } = input;
        const ctx = scope?.ctx;
        if (!ctx || ctx.canViewCommands !== true || !scope?.guildId) return { cards: [] };

        const internalGuildId = await resolveGuildConfigId(scope.guildId);
        if (!internalGuildId) return { cards: [] };

        const rawTerm = resolveSearchTerm(intent);
        const term = cleanCommandTerm(rawTerm);
        const normalizedTerm = normalizeSearchText(term);
        const wantsAll =
            normalizedTerm === "" ||
            normalizedTerm === "commande" ||
            normalizedTerm === "commandes" ||
            normalizedTerm === "commandes discord";

        const permissions = await db.guildSlashCommandPermission.findMany({
            where: { guildId: internalGuildId },
            select: { commandName: true, roleIds: true, isEnabled: true },
            take: 200,
        });
        const permissionByCommand = new Map(permissions.map((row) => [row.commandName, row]));
        const isAdmin = ctx.isAdmin === true;
        const userRoles = new Set(ctx.roles ?? []);

        const maxCards = clampLimit(limit);
        const href = `/dashboard/${scope.guildId}/commandes`;
        const scored: Array<{ card: CopilotCard; score: number }> = [];

        for (const command of SLASH_COMMANDS_CATALOG) {
            // Même périmètre que la page membre : les commandes staffOnly ne sont jamais exposées ici.
            if (command.staffOnly === true) continue;

            const permission = permissionByCommand.get(command.name);
            if (permission) {
                if (permission.isEnabled === false) continue;
                if (!isAdmin && permission.roleIds.length > 0 && !permission.roleIds.some((roleId) => userRoles.has(roleId))) {
                    continue;
                }
            }

            const categoryLabel = CATEGORY_LABELS[command.category] ?? command.category;
            let score: number;
            if (wantsAll) {
                score = 1;
            } else {
                score = Math.max(
                    scoreSearch(command.name, term),
                    scoreSearch(command.description, term) * 0.95,
                    scoreSearch(command.usage, term) * 0.9,
                );
            }
            if (score <= 0) continue;

            const description = sanitizeText(command.description, 120);
            const usage = sanitizeText(command.usage, 90);
            const facts: CopilotFact[] = [
                { label: "Commande", value: `/${command.name}` },
                { label: "Catégorie", value: categoryLabel },
                { label: "Description", value: description },
            ];
            if (usage) facts.push({ label: "Syntaxe", value: usage });

            const card: CopilotCard = {
                id: `command:${truncateText(sanitizeText(command.name, 60), 60)}`,
                kind: "command",
                domain: "commands",
                title: `/${command.name}`,
                subtitle: categoryLabel,
                facts: facts.slice(0, 4),
                href: isInternalHref(href) ? href : `/dashboard/${scope.guildId}/commandes`,
            };
            scored.push({ card, score });
        }

        scored.sort((a, b) => b.score - a.score || a.card.title.localeCompare(b.card.title, "fr"));
        const cards = scored.slice(0, maxCards).map((entry) => entry.card);
        if (cards.length === 0) return { cards: [] };

        return {
            answer:
                cards.length === 1
                    ? `Commande ${cards[0].title} — ${cards[0].subtitle}.`
                    : `${cards.length} commandes trouvées — ${cards[0].title}, ${cards[0].subtitle}.`,
            cards,
        };
    },
};
