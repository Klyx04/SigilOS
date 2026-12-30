/**
 * Registre des outils du copilote de recherche (22 domaines du dashboard).
 *
 * Chaque domaine du contrat `COPILOT_DOMAINS` a exactement un outil ici.
 * Les surfaces d'administration plateforme, secrets et autres guildes restent
 * structurellement absentes de ce registre (cf. `tests/unit/search-boundary.test.ts`).
 */
import type { CopilotTool } from "@/server/search/tool";
import { pagesTool } from "@/server/search/tools/pages";
import { membersTool } from "@/server/search/tools/members";
import { guildRulesTool } from "@/server/search/tools/guild-rules";
import { servicesTool } from "@/server/search/tools/services";
import { craftsTool } from "@/server/search/tools/crafts";
import { loansTool } from "@/server/search/tools/loans";
import { buildsTool } from "@/server/search/tools/builds";
import { eventsTool } from "@/server/search/tools/events";
import { missionsTool } from "@/server/search/tools/missions";
import { pollsTool } from "@/server/search/tools/polls";
import { minigamesTool } from "@/server/search/tools/minigames";
import { dofusProgressTool } from "@/server/search/tools/dofus-progress";
import { rushProgressTool } from "@/server/search/tools/rush-progress";
import { dungeonsTool } from "@/server/search/tools/dungeons";
import { achievementsTool } from "@/server/search/tools/achievements";
import { docsTool } from "@/server/search/tools/docs";
import { gameDataTool } from "@/server/search/tools/game-data";
import { almanaxTool } from "@/server/search/tools/almanax";
import { resourcesTool } from "@/server/search/tools/resources";
import { commandsTool } from "@/server/search/tools/commands";
import { changelogTool } from "@/server/search/tools/changelog";
import { trackerTool } from "@/server/search/tools/tracker";

export const SEARCH_TOOLS: CopilotTool[] = [
    pagesTool,
    membersTool,
    guildRulesTool,
    servicesTool,
    craftsTool,
    loansTool,
    buildsTool,
    eventsTool,
    missionsTool,
    pollsTool,
    minigamesTool,
    dofusProgressTool,
    rushProgressTool,
    dungeonsTool,
    achievementsTool,
    docsTool,
    gameDataTool,
    almanaxTool,
    resourcesTool,
    commandsTool,
    changelogTool,
    trackerTool,
];

/** Copie défensive du registre (un appelant ne peut pas muter `SEARCH_TOOLS`). */
export function getCopilotTools(): CopilotTool[] {
    return [...SEARCH_TOOLS];
}
