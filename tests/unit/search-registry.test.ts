import { describe, expect, it } from "vitest";
import { COPILOT_DOMAINS, type SearchDomainId } from "@/lib/search/contract";
import { parseSearchIntent } from "@/lib/search/intent";
import { SEARCH_TOOLS, getCopilotTools } from "@/server/search/registry";

const NOW = new Date("2026-12-30T12:00:00Z");

const GOLDEN_TOOL_CASES: Array<[string, SearchDomainId]> = [
    ["les membres du staff", "members"],
    ["le règlement de guilde", "guildRules"],
    ["qui peut me craft cet objet légendaire", "crafts"],
    ["les events en cours ou prévus", "events"],
    ["l'almanax du 3 janvier", "almanax"],
    ["c'est quoi cet item", "gameData"],
    ["les ressources utiles", "resources"],
    ["la commande /travel", "commands"],
    ["la mission de la semaine", "missions"],
    ["qui a fait quel Dofus", "dofusProgress"],
    ["où en est Wylan sur le sylvestre", "rushProgress"],
    ["encyclopédie monstre", "gameData"],
    ["les donjons et quêtes en cours", "dungeons"],
    ["qui propose quel service", "services"],
    ["est-ce que le ciré momoré est proposé", "services"],
    ["les mini-jeux", "minigames"],
    ["les sondages en cours", "polls"],
    ["qui a quel succès sur ce mob anomalie", "achievements"],
    ["stuff eau 200 Iop", "builds"],
    ["stuff air de Wylan", "builds"],
    ["qui est le doyen", "members"],
];

describe("registre complet du copilote", () => {
    it("couvre les 22 domaines du contrat exactement une fois", () => {
        const ids = SEARCH_TOOLS.map((tool) => tool.id);
        expect(ids.length).toBe(SEARCH_TOOLS.length);
        expect(new Set(ids).size).toBe(SEARCH_TOOLS.length);
        expect([...ids].sort()).toEqual([...COPILOT_DOMAINS].sort());
    });

    it("chaque outil expose un libellé, une garde et une exécution", () => {
        for (const tool of SEARCH_TOOLS) {
            expect(tool.label.trim().length, tool.id).toBeGreaterThan(0);
            expect(typeof tool.canRun, tool.id).toBe("function");
            expect(typeof tool.run, tool.id).toBe("function");
        }
    });

    it("chaque phrase golden route vers un outil réellement enregistré", () => {
        const registered = new Set(SEARCH_TOOLS.map((tool) => tool.id));
        for (const [query, expectedDomain] of GOLDEN_TOOL_CASES) {
            const intent = parseSearchIntent(query, NOW);
            expect(intent.domains.length, query).toBeGreaterThan(0);
            expect(intent.domains.length, query).toBeLessThanOrEqual(4);
            expect(intent.domains, query).toContain(expectedDomain);
            for (const domain of intent.domains) {
                expect(registered.has(domain), `${query} → ${domain}`).toBe(true);
            }
        }
    });

    it("getCopilotTools renvoie une copie défensive", () => {
        const copy = getCopilotTools();
        expect(copy).toEqual(SEARCH_TOOLS);
        copy.pop();
        expect(SEARCH_TOOLS.length).toBe(COPILOT_DOMAINS.length);
    });
});
