import { describe, expect, it } from "vitest";
import type { SearchDomainId } from "@/lib/search/contract";
import { parseSearchIntent } from "@/lib/search/intent";
import { normalizeSearchText, tokenizeSearchText } from "@/lib/search/normalize";

const NOW = new Date("2026-12-30T12:00:00Z"); // mercredi 30 décembre 2026, 13 h à Paris.

const GOLDEN_CASES: Array<[string, SearchDomainId]> = [
    ["les membres du staff", "members"],
    ["le règlement de guilde", "guildRules"],
    ["qui peut me craft cet objet légendaire", "crafts"],
    ["les events en cours ou prévus", "events"],
    ["les events ce week-end", "events"],
    ["l'almanax du 3 janvier", "almanax"],
    ["c'est quoi cet item", "gameData"],
    ["les ressources utiles", "resources"],
    ["le guide des commandes", "commands"],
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
    ["la carte du monde", "pages"],
    ["qui a quel succès sur ce mob anomalie", "achievements"],
    ["stuff eau 200 Iop", "builds"],
    ["stuff air de Wylan", "builds"],
    ["cherche un build terre pas cher", "builds"],
    ["qui est le doyen", "members"],
    ["le dernier succès de Wylan", "achievements"],
];

describe("normalisation et tokenisation FR", () => {
    it("retire accents, ponctuation, élisions et pluriels simples", () => {
        expect(normalizeSearchText("L'Encyclopédie des Éléments !")).toBe("encyclopedie des element");
        expect(tokenizeSearchText("Qu'est-ce que l'Almanax ?")).toEqual(["est", "ce", "que", "almanax"]);
        expect(normalizeSearchText("les mini-jeux et les règlements")).toBe("les mini jeu et les reglement");
        expect(normalizeSearchText("Stuff eau 200 Iop")).toBe("stuff eau 200 iop");
    });

    it("conserve les invariants (dofus, succès, kamas, cours)", () => {
        expect(normalizeSearchText("les dofus et les succès")).toBe("les dofus et les succes");
        expect(normalizeSearchText("les kamas en cours")).toBe("les kamas en cours");
    });

    it("gère les ligatures et les accents exotiques", () => {
        expect(normalizeSearchText("cœur d'œuvre")).toBe("coeur oeuvre");
        expect(tokenizeSearchText("l’almanax")).toEqual(["almanax"]);
    });
});

describe("routeur d'intention — corpus golden", () => {
    it.each(GOLDEN_CASES)("« %s » route vers %s", (query, expectedDomain) => {
        const intent = parseSearchIntent(query, NOW);
        expect(intent.domains).toEqual([expectedDomain]);
        expect(intent.rawQuery).toBe(query);
        expect(intent.confidence).toBeGreaterThan(0.5);
        expect(intent.confidence).toBeLessThanOrEqual(0.95);
    });

    it("extrait les filtres de build (élément, niveau, classe, auteur)", () => {
        const stuff = parseSearchIntent("stuff eau 200 Iop", NOW);
        expect(stuff.filters.elements).toEqual(["eau"]);
        expect(stuff.filters.level).toBe(200);
        expect(stuff.filters.className).toBe("Iop");

        const air = parseSearchIntent("stuff air de Wylan", NOW);
        expect(air.filters.elements).toEqual(["air"]);
        expect(air.filters.author).toBe("Wylan");

        const terre = parseSearchIntent("cherche un build terre pas cher", NOW);
        expect(terre.filters.elements).toEqual(["terre"]);
        expect(terre.filters.author).toBeUndefined();
    });

    it("extrait cible et auteur des phrases ciblées", () => {
        expect(parseSearchIntent("la commande /travel", NOW).filters.target).toBe("travel");
        expect(parseSearchIntent("est-ce que le ciré momoré est proposé", NOW).filters.target?.toLowerCase()).toBe(
            "ciré momoré",
        );
        expect(parseSearchIntent("qui propose quel service", NOW).filters.target).toBeUndefined();
        const rush = parseSearchIntent("où en est Wylan sur le sylvestre", NOW);
        expect(rush.filters.author).toBe("Wylan");
        expect(rush.filters.target?.toLowerCase()).toBe("sylvestre");
        expect(rush.filters.period).toBeUndefined();
    });

    it("distingue les synonymes Dofus sans confusion guide/commandes", () => {
        expect(parseSearchIntent("le guide des commandes", NOW).domains).toEqual(["commands"]);
        expect(parseSearchIntent("la documentation", NOW).domains).toEqual(["docs"]);
        expect(parseSearchIntent("un haut fait", NOW).domains).toEqual(["achievements"]);
        expect(parseSearchIntent("le règlement", NOW).domains).toEqual(["guildRules"]);
    });

    it("extrait les filtres de niveau avancés", () => {
        expect(parseSearchIntent("build entre 100 et 150", NOW).filters).toMatchObject({
            minLevel: 100,
            maxLevel: 150,
        });
        expect(parseSearchIntent("niveau max 180", NOW).filters.maxLevel).toBe(180);
        expect(parseSearchIntent("niveau min 60", NOW).filters.minLevel).toBe(60);
    });
});

describe("routeur d'intention — tolérances et robustesse", () => {
    it("tolère les fautes de frappe simples", () => {
        expect(parseSearchIntent("les membre du staf", NOW).domains).toEqual(["members"]);
        expect(parseSearchIntent("stuf eau 200 iop", NOW).domains).toEqual(["builds"]);
        expect(parseSearchIntent("stuf eau 200 iop", NOW).filters).toMatchObject({
            elements: ["eau"],
            level: 200,
            className: "Iop",
        });
        expect(parseSearchIntent("les reglemnts de guilde", NOW).domains).toEqual(["guildRules"]);
        expect(parseSearchIntent("les donjns et quetes", NOW).domains).toEqual(["dungeons"]);
    });

    it("bascule sur les domaines larges à confiance basse sans intention précise", () => {
        const intent = parseSearchIntent("bonjour tout le monde", NOW);
        expect(intent.domains).toEqual(["pages", "members", "builds", "gameData"]);
        expect(intent.confidence).toBeLessThan(0.4);
        expect(intent.filters).toEqual({});
    });

    it("plafonne les multi-intentions à 4 domaines ordonnés par score", () => {
        const intent = parseSearchIntent("events sondages donjons succès membres staff builds", NOW);
        expect(intent.domains.length).toBeLessThanOrEqual(4);
        expect(new Set(intent.domains).size).toBe(intent.domains.length);
        expect(intent.domains).toContain("members");
    });

    it("est déterministe pour une même requête et un même instant", () => {
        const first = parseSearchIntent("les events ce week-end", NOW);
        const second = parseSearchIntent("les events ce week-end", NOW);
        expect(second).toEqual(first);
    });

    it("comprend les demandes humaines planifiées (events + donjons + cible approximative)", () => {
        const djKrala = parseSearchIntent("des dj planifié cette semaine ? des krala?", NOW);
        expect(djKrala.domains).toContain("events");
        expect(djKrala.domains).toContain("dungeons");
        expect(djKrala.filters).toMatchObject({
            period: "week",
            dateFrom: "2026-12-30",
            dateTo: "2027-01-03",
            target: "krala",
        });

        expect(parseSearchIntent("qu'est-ce qui est prévu ce soir ?", NOW).domains).toContain("events");
        expect(parseSearchIntent("qu'est-ce qui est prévu ce soir ?", NOW).filters.target).toBeUndefined();

        const djSemaine = parseSearchIntent("les dj de la semaine", NOW);
        expect(djSemaine.domains).toContain("dungeons");
        expect(djSemaine.domains).toContain("events");
        expect(djSemaine.filters.period).toBe("week");
        expect(djSemaine.filters.target).toBeUndefined();

        const eventCible = parseSearchIntent("les events kralamoure", NOW);
        expect(eventCible.domains).toContain("events");
        expect(eventCible.filters.target).toBe("kralamoure");

        const itemCible = parseSearchIntent("item kralamoure", NOW);
        expect(itemCible.domains).toContain("gameData");
        expect(itemCible.filters.target).toBe("kralamoure");

        const sondage = parseSearchIntent("sondage noel", NOW);
        expect(sondage.domains).toContain("polls");
        expect(sondage.filters.target).toBe("noel");
    });

    it("ne dégrade pas les intentions existantes sans période bornée", () => {
        expect(parseSearchIntent("les sondages en cours", NOW).domains).toEqual(["polls"]);
        expect(parseSearchIntent("les donjons et quêtes en cours", NOW).domains).toEqual(["dungeons"]);
        expect(parseSearchIntent("la mission de la semaine", NOW).domains).toEqual(["missions"]);
        expect(parseSearchIntent("qui est le doyen", NOW).filters.target).toBeUndefined();
        expect(parseSearchIntent("mes missions", NOW).filters.target).toBeUndefined();
    });
});

describe("routeur d'intention — dates françaises (Europe/Paris)", () => {
    it("calcule aujourd'hui et demain avec now injecté", () => {
        const today = parseSearchIntent("les events aujourd'hui", NOW);
        expect(today.filters).toMatchObject({
            period: "today",
            dateFrom: "2026-12-30",
            dateTo: "2026-12-30",
        });
        const tomorrow = parseSearchIntent("les events demain", NOW);
        expect(tomorrow.filters).toMatchObject({
            period: "tomorrow",
            dateFrom: "2026-12-31",
            dateTo: "2026-12-31",
        });
    });

    it("calcule ce week-end (samedi → dimanche)", () => {
        const intent = parseSearchIntent("les events ce week-end", NOW);
        expect(intent.filters).toMatchObject({
            period: "weekend",
            dateFrom: "2027-01-02",
            dateTo: "2027-01-03",
        });
    });

    it("calcule cette semaine jusqu'au dimanche", () => {
        const intent = parseSearchIntent("les events cette semaine", NOW);
        expect(intent.filters).toMatchObject({
            period: "week",
            dateFrom: "2026-12-30",
            dateTo: "2027-01-03",
        });
    });

    it("calcule une date française au format AAAA-MM-JJ (année suivante si dépassée)", () => {
        const endOfYear = parseSearchIntent("l'almanax du 3 janvier", NOW);
        expect(endOfYear.filters.dateFrom).toBe("2027-01-03");
        expect(endOfYear.filters.dateTo).toBe("2027-01-03");

        const earlyJanuary = parseSearchIntent("l'almanax du 3 janvier", new Date("2026-01-02T12:00:00Z"));
        expect(earlyJanuary.filters.dateFrom).toBe("2026-01-03");
        expect(earlyJanuary.filters.dateTo).toBe("2026-01-03");
    });

    it("distingue en cours et prévu", () => {
        const ongoing = parseSearchIntent("les sondages en cours", NOW);
        expect(ongoing.filters.period).toBe("ongoing");

        const upcoming = parseSearchIntent("les events en cours ou prévus", NOW);
        expect(upcoming.filters.period).toBe("upcoming");
        expect(upcoming.filters.dateFrom).toBe("2026-12-30");
    });
});
