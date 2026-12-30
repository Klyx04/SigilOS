/**
 * Contrat d'un outil de recherche du copilote (côté serveur uniquement).
 *
 * Un outil déclare son domaine, sa garde d'accès (`canRun`, fail-closed) et
 * sa requête bornée. Il reçoit un `scope` déjà résolu côté serveur
 * (`getUserContext(guildId)`) — jamais un `guildId` venu du texte de recherche.
 */
import type { CopilotCard, SearchDomainId, SearchIntent } from "@/lib/search/contract";
import type { UserContext } from "@/server/actions/user-actions";

export type CopilotScope = {
    userId: string;
    guildId: string;
    ctx: UserContext;
};

export type CopilotToolInput = {
    intent: SearchIntent;
    scope: CopilotScope;
    /** Plafond de cartes de CET outil (`COPILOT_LIMITS.perDomainCards`). */
    limit: number;
    signal?: AbortSignal;
};

export type CopilotToolOutput = {
    /** Contribution à la phrase de réponse (templatée, courte). */
    answer?: string;
    cards: CopilotCard[];
    suggestions?: string[];
};

export interface CopilotTool {
    id: SearchDomainId;
    /** Libellé français affiché dans la ligne « Sources ». */
    label: string;
    /** Permission ET module : si faux, l'outil n'est pas exécuté. */
    canRun(ctx: UserContext): boolean;
    run(input: CopilotToolInput): Promise<CopilotToolOutput>;
}

/**
 * Filtre de choix d'outils : seuls les outils autorisés pour ce contexte
 * peuvent être exécutés. Le routeur ne fait jamais sauter cette garde.
 */
export function filterAuthorizedTools<T extends { canRun(ctx: UserContext): boolean }>(
    tools: readonly T[],
    ctx: UserContext,
): T[] {
    return tools.filter((tool) => {
        try {
            return tool.canRun(ctx) === true;
        } catch {
            return false;
        }
    });
}
