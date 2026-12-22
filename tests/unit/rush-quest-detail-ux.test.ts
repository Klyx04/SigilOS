import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Retours user du 26/11/2026 sur la fiche de quête et la fiche Dofus :
 *  · les monstres « à combattre » doivent ouvrir leur fiche, pas rester des chips mortes ;
 *  · les favicons DofusNoobs / DofusDB doivent être à côté de la position, pas seulement
 *    dans une section « Liens » en bas ;
 *  · les personnages d'un même compte ne s'empilent plus dans la fiche Dofus.
 *
 * Le câblage est verrouillé par lecture de source (même convention que les autres
 * gardes d'UI du module Rush) ; les règles pures sont testées à part.
 */

const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

describe("fiche de quête — monstres et sources", () => {
    it("les espèces à combattre ouvrent la fiche interne", () => {
        const source = read("src/components/dofus-quests/rush/RushQuestConstraints.tsx");
        expect(source).toContain("RushMonsterFicheModal");
        expect(source).toContain("monsterIdFromImageUrl(mob.imageUrl)");
        expect(source).toContain("setFiche({ slug: String(monsterId), name: mob.name })");
        expect(source).toContain('viewer === "member"');
        expect(source).toContain('viewer === "visitor"');
    });

    it("les favicons DofusNoobs / DofusDB vivent à côté de la position", () => {
        const source = read(
            "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestDetailModal.tsx"
        );
        expect(source).toContain("const sourceLinks");
        expect(source).toContain("noobsIcon");
        expect(source).toContain("dbIcon");
        expect(source).toContain("{sourceLinks ?");
        // Le bas de fiche ne doit plus répéter les mêmes liens.
        expect(source).not.toContain("<p className={sectionLabel}>Liens</p>");
    });
});

describe("fiche Dofus — un compte, ses personnages avec classe", () => {
    it("groupe par compte et affiche chaque personnage via la liste partagée (classe + état)", () => {
        const source = read("src/components/dofus-quests/rush/RushDofusDetailModal.tsx");
        expect(source).toContain("groupDofusMembersByOwner");
        expect(source).toContain("RushAccountCharacters");
        expect(source).toContain("classe: member.dofusClass ?? null");
        // Les mules ne sont plus cachées derrière un « +N » : chacune a sa ligne.
        expect(source).not.toContain("+{extra}");
        expect(source).not.toContain("primaryDofusMember");
    });
});

describe("fiche Dofus — libellés de progression", () => {
    it("ne superpose pas un en-tête « Quêtes » aux trois groupes", () => {
        const source = read("src/components/dofus-quests/rush/RushDofusDetailModal.tsx");
        expect(source).toContain("{!hasRoles ? (");
        expect(source).toContain('core: en ? "Main quests" : "Quêtes principales"');
        expect(source).toContain("succès du Dofus · barre de progression");
        expect(source).toContain("Obtenu = toutes les lignes listées cochées");
    });

    it("la fiche nomme le bloc porteur et n'utilise plus le sprite « ! » en repli", () => {
        const source = read("src/components/dofus-quests/rush/RushDofusDetailModal.tsx");
        expect(source).toContain("quest.blockTitle ?? quest.category");
        expect(source).toContain('const QUEST_ICON = "/assets/icons/icone-quete.png"');
        expect(source).not.toContain('questTypeIconPath("secondaire")');
    });

    it("les cartes Dofus ne tronquent plus le nom et s'adaptent sans défilement horizontal", () => {
        const sources = [
            read("src/app/guides/rush-sylvestre/_components/PublicDofusProgressPanel.tsx"),
            read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/GuildStatusPanel.tsx"),
        ];
        for (const source of sources) {
            expect(source).not.toContain("w-[78px]");
            expect(source).not.toContain("truncate text-[11px]");
            expect(source).toContain("grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))]");
            expect(source).toContain("min-h-[2.5em]");
            expect(source).toContain("whitespace-nowrap");
        }
    });

    it("les cartes nomment l'étape liée et les prérequis au lieu de +1 / !", () => {
        const sources = [
            read("src/app/guides/rush-sylvestre/_components/PublicDofusProgressPanel.tsx"),
            read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/GuildStatusPanel.tsx"),
        ];
        for (const source of sources) {
            expect(source).toContain("Étape liée");
            expect(source).toContain("Prérequis");
            expect(source).not.toContain("+{linkedRemaining}");
            expect(source).not.toContain('{" "}!');
        }
        // La barre et l'obtenu sont expliqués à côté du titre, sur les deux bandeaux.
        expect(sources[0]).toContain("comptent pour l'obtenu");
        expect(sources[1]).toContain("barre = quêtes principales");
    });

    it("Dofus traversés : progression sur les quêtes du guide, couverture affichée à part", () => {
        const sources = [
            read("src/app/guides/rush-sylvestre/_components/PublicDofusProgressPanel.tsx"),
            read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/GuildStatusPanel.tsx"),
        ];
        for (const source of sources) {
            expect(source).toContain("couverture partielle — barre = quêtes faites");
            expect(source).toContain("quêtes du guide (couverture)");
            expect(source).not.toContain("Math.round((present / total) * 100)");
        }
        expect(sources[0]).toContain("const total = partial ? present : officialTotal");
        expect(sources[0]).toContain("Math.round((done / total) * 100)");
        expect(sources[1]).toContain("Math.round((d.done / present) * 100)");
    });

    it("la fiche succès distingue quêtes du succès, succès prérequis et objets à obtenir", () => {
        const chip = read("src/components/dofus-quests/rush/SuccessChip.tsx");
        expect(chip).toContain("Quêtes du succès");
        expect(chip).toContain("Succès du jeu à débloquer avant celui-ci");
        expect(chip).toContain("Succès imbriqués");
        expect(chip).toContain("Quêtes de ce succès");
        expect(chip).toContain("Aucun objet à posséder en plus des quêtes");
    });
});
