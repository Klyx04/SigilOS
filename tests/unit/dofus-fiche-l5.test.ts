import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buildDofusFicheChains, dofusNoobsKey, resolveNoobsDirectUrl, resolveNoobsUrl } from "@/lib/dofus-fiche";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const PAGE = "src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx";
const TRAME = "src/components/dofus-quests/DofusFicheTrame.tsx";
const CSS = "src/app/da-wakfu.css";

describe("Objectif Dofus L5 — fiche Dofus refondue (trame DofusDex)", () => {
    it("ne garde que les chaînes officielles DofusDex et résout DofusDB + DofusNoobs", () => {
        const chains = buildDofusFicheChains([
            {
                id: "legacy",
                sectionType: "PREREQUISITE",
                sectionName: "Ancien",
                chainOrder: 0,
                entries: [{ id: "old", name: "Quête héritée", dofusdbId: 111, externalRef: "https://www.dofuspourlesnoobs.com/quete-heritee.html" }],
            },
            {
                id: "main",
                sectionType: "DOFUSDEX_MAIN",
                sectionName: "Trame officielle (DofusDex)",
                chainOrder: 1,
                entries: [
                    { id: "q1", name: "Quête héritée", dofusdbId: 111, entryKind: "QUEST", status: "COMPLETED", stepOrder: 0 },
                    { id: "ach", name: "En route pour l'aventure", dofusdbId: 1378, entryKind: "ACHIEVEMENT", stepOrder: 1 },
                ],
            },
            {
                id: "pre",
                sectionType: "DOFUSDEX_PREREQUISITE",
                sectionName: "Prérequis officiels (DofusDex)",
                chainOrder: 0,
                entries: [{ id: "q0", name: "Prérequis", dofusdbId: 333, entryKind: "QUEST", status: "IN_PROGRESS", stepOrder: 0 }],
            },
        ]);

        expect(chains.map((c) => c.id)).toEqual(["pre", "main"]);
        const q1 = chains[1].entries.find((e) => e.id === "q1")!;
        expect(q1.status).toBe("COMPLETED");
        expect(q1.dofusdbUrl).toBe("https://dofusdb.fr/fr/database/quest/111");
        expect(q1.noobsUrl).toBe("https://www.dofuspourlesnoobs.com/quete-heritee.html");
        expect(q1.iconUrl).toContain("/assets/dofus/quests/");
        const ach = chains[1].entries.find((e) => e.id === "ach")!;
        expect(ach.dofusdbUrl).toBe("https://dofusdb.fr/fr/database/achievement/1378");
        expect(ach.noobsUrl).toBeNull();
        expect(ach.iconUrl).toMatch(/^\/api\/assets-dofus\/achievements\/\d+$/);
        expect(chains[0].entries[0].dofusdbUrl).toBe("https://dofusdb.fr/fr/database/quest/333");
        // Pas de fiche directe trouvée : repli vers la recherche Noobs (jamais de lien inventé).
    });

    it("la table Noobs locale couvre les quêtes du client et reste tolérante aux accents/ponctuation", () => {
        const table = JSON.parse(read("src/data/dofus-noobs-links.json")) as Record<string, string>;
        expect(Object.keys(table).length).toBeGreaterThan(550);
        const [name, url] = Object.entries(table)[0];
        expect(resolveNoobsUrl(name)).toBe(url);
        expect(resolveNoobsUrl(`  ${name.toUpperCase()}  `)).toBe(url);
        expect(dofusNoobsKey("L'Œuf ou la cawotte ?")).toBe("loeufoulacawotte");
    });

    it("résout les ligatures/singuliers et ne renvoie aucun lien de recherche pour une quête sans fiche", () => {
        expect(resolveNoobsDirectUrl("L'essentiel est dans Lac Gelé")).toBe(
            "https://www.dofuspourlesnoobs.com/lessentiel-est-dans-le-lac-geleacute.html"
        );
        expect(resolveNoobsDirectUrl("On marche sur des œufs")).toBe(
            "https://www.dofuspourlesnoobs.com/on-marche-sur-des-oeufs.html"
        );
        expect(resolveNoobsDirectUrl("Réponses à tout")).toBe(
            "https://www.dofuspourlesnoobs.com/reacuteponses-agrave-tout.html"
        );
        const chains = buildDofusFicheChains([
            {
                id: "main",
                sectionType: "DOFUSDEX_MAIN",
                sectionName: "Trame",
                chainOrder: 0,
                entries: [
                    { id: "x", name: "Quête sans fiche Noobs XYZ", dofusdbId: 999, entryKind: "QUEST" },
                ],
            },
        ]);
        expect(chains[0].entries[0].dofusdbUrl).toBe("https://dofusdb.fr/fr/database/quest/999");
        expect(chains[0].entries[0].noobsUrl).toBeNull();
    });

    it("refuse un lien Noobs hors allowlist https et retombe sur la recherche du site", () => {
        expect(resolveNoobsUrl("X", "http://www.dofuspourlesnoobs.com/a.html")).toMatch(
            /^https:\/\/www\.dofuspourlesnoobs\.com\/apps\/search\?q=X$/
        );
        expect(resolveNoobsUrl("X", "https://evil.example/dofuspourlesnoobs.com")).not.toContain("evil.example");
    });

    it("la page ne monte plus l'ancien bandeau ni l'ancien gestionnaire de quêtes", () => {
        const page = codeOf(PAGE);
        expect(page).not.toContain("DofusQuestBanner");
        expect(page).not.toContain("DofusQuestManagerV3");
        expect(page).not.toContain("DofusTimelineQuest");
        expect(page).not.toContain("getGuildHeatmapForDofus");
        expect(page).not.toContain("getUserCompletedQuestIds");
        expect(page).not.toContain("heatmapData");
        expect(page).toContain("DofusFicheTrame");
        expect(page).toContain("buildDofusFichePayload");
        // DofusDex ISO + communautaire : l'Ocre garde ses quêtes et pointe vers le profil Metamob.
        expect(page).toContain("metamobProfileUrl");
        expect(page).toContain("profile?tab=ocre");
        expect(page).not.toContain("redirect(`/dashboard/${guildId}/quete-ocre`)");
        expect(page).toContain("obtainedDofusSlugs");
        expect(page.match(/CharacterQuestSelector/g)?.length ?? 0).toBeGreaterThan(0);
        expect(page).toContain('data-da="wakfu"');
        // Trackers spéciaux conservés.
        expect(page).toContain("DofusDolmanaxTracker");
        expect(page).toContain("DofusDokilleTracker");
    });

    it("la trame est en DA Gouache Wakfu (rail, nœud, carte) et garde les liens par quête", () => {
        const trame = codeOf(TRAME);
        expect(trame).toContain("da-rail");
        expect(trame).toContain("da-row");
        expect(trame).toContain("da-node");
        expect(trame).toContain("da-card");
        expect(trame).toContain("entry.dofusdbUrl");
        expect(trame).toContain("entry.noobsUrl");
        expect(trame).toContain("toggleQuestStatus");
        expect(trame).not.toMatch(/backdrop-blur/);
        expect(trame).not.toMatch(/font-black/);
        expect(trame).not.toContain("Metamob");
        expect(trame).not.toContain("Ordre");
        expect(trame).not.toContain("Progression");
        const css = read(CSS);
        expect(css).toMatch(/\.da-fiche-head\s*\{/);
        expect(css).toMatch(/\.da-fiche-link\s*\{/);
    });

    it("le générateur de liens Noobs reste un script reproductible hors exécution", () => {
        const script = read("scripts/build-dofus-noobs-links.mjs");
        expect(script).toContain("dofuspourlesnoobs.com/sitemap.xml");
        expect(script).toContain("dofus-noobs-links.json");
    });
});
