/**
 * Registre des outils du copilote de recherche (vague 1 : pages + membres).
 *
 * Les autres outils du catalogue (règles de guilde, services, crafts, prêts,
 * builds, événements, missions, sondages, mini-jeux, progression Dofus/Rush,
 * donjons, succès, docs, données de jeu, almanax, ressources, commandes,
 * changelog, tracker) seront câblés ici à l'intégration des vagues suivantes.
 * Toute route ou donnée hors dashboard de la guilde reste structurellement
 * absente de ce registre.
 */
import type { CopilotTool } from "@/server/search/tool";
import { pagesTool } from "@/server/search/tools/pages";
import { membersTool } from "@/server/search/tools/members";

export const SEARCH_TOOLS: CopilotTool[] = [pagesTool, membersTool];

/** Copie défensive du registre (un appelant ne peut pas muter `SEARCH_TOOLS`). */
export function getCopilotTools(): CopilotTool[] {
    return [...SEARCH_TOOLS];
}
