import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const HUB = "src/components/dofus-quests/DofusQuestHub.tsx";
const PAGE = "src/app/dashboard/[guildId]/quetes-dofus/page.tsx";
const CARD = "src/components/dofus-quests/DofusGemCard.tsx";
const BANNER = "src/components/dofus-quests/DofusQuestBanner.tsx";
const CSS = "src/app/da-wakfu.css";
const GLOBALS = "src/app/globals.css";

describe("Objectif Dofus L2 — hub sans Ganymède", () => {
    it("l'onglet guide, OptimizedGuideTab et la carte Ganymède ont disparu du hub", () => {
        const hub = codeOf(HUB);
        const page = codeOf(PAGE);
        expect(existsSync("src/components/dofus-quests/OptimizedGuideTab.tsx")).toBe(false);
        expect(hub).not.toMatch(/ganym/i);
        expect(hub).not.toContain("OptimizedGuideTab");
        expect(hub).not.toContain("selectedGuide");
        expect(hub).not.toContain("tab=guide");
        expect(page).not.toContain("OptimizedGuideTab");
        expect(page).not.toContain("getOptimizedGuides");
        expect(page).not.toContain("selectedGuide");
        expect(page).not.toContain("userProfile");
        expect(page).not.toMatch(/ganym/i);
    });

    it("?tab=guide redirige proprement vers le hub, sans écrire tab=guide en dur", () => {
        const page = codeOf(PAGE);
        expect(page).toMatch(/resolvedSearchParams\?\.tab === "guide"/);
        expect(page).toMatch(/redirect\(`\/dashboard\/\$\{guildId\}\/quetes-dofus\$\{characterQuery\}`\)/);
        expect(page).not.toContain("tab=guide");
    });

    it("le hub affiche le bandeau Rush et exactement les deux cartes de la maquette 1", () => {
        const hub = codeOf(HUB);
        expect(hub).toContain("Rush Sylvestre");
        expect(hub).toContain("Suivi des Dofus");
        expect(hub).toContain("Avancement de la guilde");
        expect(hub).toContain("Reprendre le Rush");
        expect(hub).toMatch(/Ouvrir l(?:&apos;|')Overlay PiP/);
        expect(hub).toContain("OpenRushOverlayButton");
        expect(hub).not.toContain("/overlay/guide/");
        expect(hub).toContain("da-hub-rush");
        expect(hub).toContain("da-hub-grid");
        expect(hub).toContain('data-variant="main"');
        expect(hub).toContain("da-plank");
        expect(hub).not.toContain("Guides optimisés");
        expect(hub).not.toContain("Démarrer le rush");
    });

    it("les 5 icônes Dofus codées en dur sont remplacées par les images DofusItem", () => {
        const hub = codeOf(HUB);
        for (const oldIcon of [
            "/assets/icons/ocre.png",
            "/module-dofus/Dofus_Turquoise.png",
            "/module-dofus/Dofus_Emeraude.png",
            "/module-dofus/Dofus_Pourpre.png",
            "/module-dofus/Dofus_Ebene.png",
        ]) {
            expect(hub, oldIcon).not.toContain(oldIcon);
        }
        expect(hub).toContain("previewDofus");
        expect(hub).toContain("dofusImageSrc");
    });

    it("le feedback reste dans le flux et la DA ne porte ni flou ni halo", () => {
        const hub = codeOf(HUB);
        expect(hub).toContain("QuestFeedbackButton");
        expect(hub).toContain("da-hub-feedback");
        expect(hub).not.toMatch(/backdrop-blur/);
        expect(hub).not.toMatch(/font-black/);
        expect(hub).not.toMatch(/shadow-2xl/);
        expect(hub).not.toMatch(/fixed right-/);
        expect(hub).toContain('data-da="wakfu"');
    });

    it("un seul sélecteur de personnage : la page garde CharacterQuestSelector, le bandeau ne duplique plus", () => {
        const page = codeOf(PAGE);
        const hub = codeOf(HUB);
        const banner = codeOf(BANNER);
        expect(page.match(/CharacterQuestSelector/g)?.length ?? 0).toBeGreaterThan(0);
        expect(hub).not.toContain("CharacterQuestSelector");
        expect(banner).not.toContain("function CharDropdown");
        expect(banner).toContain("CharacterQuestSelector");
    });

    it("les cartes Dofus suivent la DA (pas de couleur Tailwind générique ni de boîte imbriquée)", () => {
        const card = codeOf(CARD);
        expect(card).toContain("da-dofus-card");
        expect(card).not.toContain("#10b981");
        expect(card).not.toContain("#f59e0b");
        expect(card).not.toContain("#6366f1");
        expect(card).not.toMatch(/backdrop-blur/);
        expect(card).not.toMatch(/linear-gradient/);
        // Les tags sont textuels : plus de pictos génériques (Crown/Sparkles/Gem) dans les tags.
        expect(card).not.toMatch(/<Crown\b|<Sparkles\b|<Gem\b/);
        // Plus de <Link> qui enveloppe un <button> (HTML invalide / hydratation).
        expect(card).toContain("<div className=\"da-dofus-card\"");
    });

    it("le pont de jetons et les styles du hub vivent dans la DA, sans rayon hors plafond", () => {
        const css = read(CSS);
        const globals = read(GLOBALS);
        expect(globals).toMatch(/\[data-da="wakfu"\]\.da-hub/);
        expect(globals).toMatch(/html\.light \[data-da="wakfu"\]\.da-hub/);
        expect(css).toMatch(/\.da-hub\s*\{/);
        expect(css).toMatch(/\.da-hub-rush\s*\{/);
        expect(css).toMatch(/\.da-hub-grid\s*\{/);
        expect(css).toMatch(/\.da-dofus-card\s*\{/);
        // Mobile-first : la grille hub ne passe à 2 colonnes qu'en min-width.
        expect(css).toMatch(/@media \(min-width: 820px\)\s*\{\s*\.da-hub-grid/);
    });

    it("le hub calcule le bloc actif et les membres en cours côté serveur, sans requête morte", () => {
        const page = codeOf(PAGE);
        expect(page).toContain("buildRushHubSummary");
        expect(page).toContain("getOptimizedGuideDetail(\"rush-sylvestre\"");
        expect(page).toContain("getGuildOptimizedGuideProgress(\"rush-sylvestre\"");
        expect(page).toContain("getActivePresence");
        expect(page).toContain("rushActiveMembers");
        expect(page).toContain("onlineMembers");
        expect(page).not.toContain("serializedGuides");
        expect(page).not.toContain("guideUserProgress");
        expect(page).not.toContain("ActivitiesNav");
    });
});
