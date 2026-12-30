/**
 * Retours bêta 27/12/2026 (finaux) :
 *  · images des nouveaux boss (gfx 2664, 2669, 2673, 2678, 2689, 2694, 2647, 2513) servies
 *    par les vrais visuels client, jamais par un mauvais id de donjon ;
 *  · ancre des quêtes depuis une fiche boss : résolution par `dofusdbId` + focus robuste ;
 *  · badge « iso dernière version du jeu » public + interne ;
 *  · bestiaire public : filtres alignés interne + familles allégées ;
 *  · écrans Succès : moins de boutons, personnage partagé entre onglets ;
 *  · tooling : siphon des icônes de succès/challenges dans le même cron que les monstres.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import {
    formatGameDataVersionLabel,
    formatGameDataVersionTitle,
} from "@/lib/game-data-version";
import { assetIconRefFromInternalUrl } from "@/lib/dofus-monster-assets";

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const NEW_BOSS_GFX = ["2513", "2647", "2664", "2669", "2673", "2678", "2689", "2694"];

describe("Nouveaux boss — vrais visuels client, plus de cartes cassées", () => {
    it("les 8 apparences 3.8 sont au dépôt en 2x client (dont Déni de la Juge 2669 et Mélancolie 2689)", () => {
        for (const gfx of NEW_BOSS_GFX) {
            expect(existsSync(`public/assets/dofus/monsters/${gfx}.webp`), gfx).toBe(true);
        }
    });

    it("le proxy sprite=1 sert l'asset 2x du dépôt avant le placeholder (zéro réseau)", () => {
        const route = read("src/app/api/assets-dofus/[type]/[id]/route.ts");
        expect(route).toContain("repoCandidates");
        expect(route).toContain("assets', 'dofus', 'monsters'");
        expect(route.indexOf("repoCandidates")).toBeLessThan(route.indexOf("if (!isRemoteSpriteFetchEnabled())"));
    });

    it("le catalogue public résout l'image par l'URL stockée (gfx), pas par `Dungeon.dofusdbId` (id de donjon)", () => {
        const catalog = codeOf("src/app/boss/_components/PublicBossCatalogClient.tsx");
        expect(catalog).toContain("resolveMonsterDisplayImageUrl(boss.imageUrl, null)");
        expect(catalog).toContain('boss.type === "titan" || boss.type === "bounty"');
        expect(catalog).not.toContain('"monstre"');
        // Un donjon/raid porte un id de DONJON dans `dofusdbId` : jamais passé comme id de monstre.
        expect(catalog).not.toContain('`/api/assets-dofus/monsters/${boss.dofusdbId}`');
        expect(catalog).not.toContain("`/api/assets-dofus/monsters/${monsterId}");
    });

    it("les cartes de donjons du module Succès passent aussi par le résolveur d'apparence", () => {
        const client = read("src/components/succes/SuccesAvisClient.tsx");
        expect(client).toContain("resolveMonsterDisplayImageUrl(dungeon.imageUrl, null)");
        expect(client).toContain("resolveMonsterDisplayImageUrl(selectedDungeon.imageUrl, null)");
    });
});

describe("Fiche boss → ancre de quête : résolution fiable de l'entrée", () => {
    it("le lien transmet l'id local ET l'id client (qid) de la quête", () => {
        expect(read("src/components/succes/SuccesBossQuests.tsx")).toContain("q.dofusdbId ?? null");
        const page = read("src/app/dashboard/[guildId]/quetes-dofus/[dofusSlug]/page.tsx");
        expect(page).toContain("questDbIdFromParam");
        expect(page).toContain("entry.questDbId === questDbIdFromParam");
        expect(page).toContain("focusEntryId={focusEntryId}");
    });

    it("le focus de la trame ne s'annule plus au premier re-rendu (refs + retries)", () => {
        const trame = codeOf("src/components/dofus-quests/DofusFicheTrame.tsx");
        expect(trame).toContain("focusEntryByIdRef");
        expect(trame).toContain("openAncestorsRef");
        expect(trame).toContain("focusEntryRef");
        expect(trame).toContain("tryDomFocus");
        expect(trame).toContain("attempts++ < 50");
        expect(trame).toContain("}, [focusEntryId]);");
    });
});

describe("Badge « iso dernière version du jeu » — public et interne", () => {
    it("formate le libellé FR/EN et la ligne d'infobulle", () => {
        expect(formatGameDataVersionLabel({ clientVersion: "3.8.4.9" }, "fr")).toBe("Iso client Dofus 3.8.4.9");
        expect(formatGameDataVersionLabel({ clientVersion: "3.8.4.9" }, "en")).toBe("In sync · Dofus client 3.8.4.9");
        expect(formatGameDataVersionLabel({ clientVersion: "  " }, "fr")).toBe("");
        const title = formatGameDataVersionTitle(
            { clientVersion: "3.8.4.9", unityVersion: "6000.3.16f1", environment: "stable", completedAt: "2026-12-27T12:00:00.000Z" },
            "fr"
        );
        expect(title).toContain("Client Dofus 3.8.4.9");
        expect(title).toContain("Unity 6000.3.16f1");
        expect(title).toContain("canal stable");
        expect(title).toContain("2026-12-27");
    });

    it("lit le dernier snapshot COMPLETE stable en base (cache fail-soft)", () => {
        const server = read("src/server/game-data-version.ts");
        expect(server).toContain('status: "COMPLETE", environment: { not: "beta" }');
        expect(server).toContain("TTL_MS");
        expect(server).toContain("resetGameDataVersionCache");
    });

    it("est monté sur les surfaces publiques ET internes", () => {
        for (const file of [
            "src/app/boss/page.tsx",
            "src/app/bestiaire/page.tsx",
            "src/app/boss/[dungeonId]/page.tsx",
            "src/app/bestiaire/[slug]/page.tsx",
            "src/app/dashboard/[guildId]/succes/page.tsx",
            "src/app/dashboard/[guildId]/encyclopedie/page.tsx",
            "src/app/dashboard/[guildId]/defis/page.tsx",
        ]) {
            expect(read(file), file).toContain("GameDataVersionBadge");
        }
        const badge = read("src/components/shared/game-data-version-badge.tsx");
        expect(badge).toContain("getGameDataVersionInfo");
        expect(badge).toContain("rounded-full");
    });
});

describe("Bestiaire public — filtres alignés et liste allégée", () => {
    const filters = read("src/app/bestiaire/_components/bestiary-filters.tsx");
    const page = read("src/app/bestiaire/page.tsx");
    const card = read("src/app/bestiaire/_components/bestiary-monster-card.tsx");

    it("remplace la rangée de pastilles super-race par le filtre famille partagé", () => {
        expect(filters).toContain("<MonsterFamilyFilter");
        expect(filters).toContain("value={params.famille}");
        expect(filters).not.toContain("superRaces");
        expect(filters).not.toContain("selectedSuperRace");
    });

    it("ne déverse plus 2 821 cartes d'un coup : pagination serveur 60/page, fiches indexables liées", () => {
        expect(page).toContain("paginateBestiary");
        expect(page).toContain("BESTIARY_PAGE_SIZE");
        expect(page).not.toContain("FAMILY_MONSTERS_PREVIEW");
        expect(page).not.toContain("Afficher plus de familles");
        // Les fiches indexables (SEO) restent rendues et liées ; noindex en bouton JS.
        expect(card).toContain("monster.indexable === false");
        expect(card).toContain("href={`/bestiaire/${monster.slug}`}");
    });
});

describe("Succès & Avis — encore moins de boutons, personnage partagé", () => {
    const client = read("src/components/succes/SuccesAvisClient.tsx");
    const tracker = read("src/components/succes/SuccesAvisTracker.tsx");
    const header = read("src/components/succes/SuccesHeaderActions.tsx");

    it("le filtre de statut passe en Select (1 contrôle au lieu de 3 boutons)", () => {
        expect(client).toContain('aria-label="Filtrer par statut"');
        expect(client).toContain('<SelectItem value="todo"');
        expect(client).not.toContain('aria-pressed={status === item}');
    });

    it("les actions d'en-tête sont compactes (icônes uniquement, titres accessibles)", () => {
        expect(header).not.toContain("Documentation</span>");
        expect(header).not.toContain("Tutoriel</span>");
        expect(header).not.toContain("Overlay</span>");
        expect(header).toContain('aria-label="Ouvrir la documentation du module"');
        expect(header).toContain('title="Overlay"');
    });

    it("le personnage choisi est partagé entre Donjons/Raids et l'onglet Avis", () => {
        expect(client).toContain("characters={characters}");
        expect(client).toContain("characterSlot={characterSlot}");
        expect(client).toContain("onCharacterSlotChange={setCharacterSlot}");
        expect(tracker).toContain("controlledCharacters");
        expect(tracker).toContain("const activeSlot = controlledCharacterSlot ?? characterSlot;");
        expect(tracker).toContain("characterSlot: activeSlot");
        // Un seul sélecteur visible, au-dessus des onglets (Donjons / Raids / Avis) ; le tracker
        // n'en réaffiche pas un second quand le parent le contrôle.
        expect(client).toContain('ariaLabel="Personnage actif"');
        expect(tracker).toContain("!isCharacterControlled &&");
    });
});

describe("Tooling — les icônes de succès/challenges entrent dans le siphon automatique", () => {
    it("le parseur reconnaît les URLs internes achievements/challenges", () => {
        expect(assetIconRefFromInternalUrl("/api/assets-dofus/achievements/176")).toEqual({
            type: "achievements",
            id: "176",
        });
        expect(assetIconRefFromInternalUrl("/api/assets-dofus/challenges/40")).toEqual({
            type: "challenges",
            id: "40",
        });
        expect(assetIconRefFromInternalUrl("/api/assets-dofus/monsters/2647")).toBeNull();
        expect(assetIconRefFromInternalUrl("https://api.dofusdb.fr/img/challenges/40.png")).toBeNull();
        expect(assetIconRefFromInternalUrl(null)).toBeNull();
    });

    it("le cron siphon-monster-assets remplit aussi le cache achievements/challenges", () => {
        const route = read("src/app/api/cron/siphon-monster-assets/route.ts");
        expect(route).toContain("assetIconRefFromInternalUrl");
        expect(route).toContain("db.challenge.findMany");
        expect(route).toContain("db.dungeonAchievement.findMany");
        expect(route).toContain("img/${ref.type}/${ref.id}.png");
        expect(route).toContain("report.remaining = plan.remaining + report.icons.remaining");
        expect(route).toContain("report.icons.failed === 0");
    });
});
