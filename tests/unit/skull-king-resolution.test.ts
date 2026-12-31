import { describe, expect, it } from "vitest";
import type { Suit } from "@/lib/games/skull-king/catalog";
import { resolveTrick } from "@/lib/games/skull-king/resolve-trick";
import { SkullKingError, type TrickPlay } from "@/lib/games/skull-king/types";

function play(seat: number, cardId: string, extra: Partial<TrickPlay> = {}): TrickPlay {
    return { seat, cardId, isExtraVolley: false, ...extra };
}

function resolve(plays: TrickPlay[], demandedSuit: Suit | null = null, plankTargetCardId?: string) {
    return resolveTrick({ plays, demandedSuit, plankTargetCardId });
}

describe("Skull King — hiérarchie des cartes numérotées et égalités", () => {
    it("respecte couleur demandée > autres couleurs et atout noir > tout", () => {
        expect(resolve([play(0, "G12"), play(1, "G05"), play(2, "Y14")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "G12"), play(1, "Y14")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "G12"), play(1, "K02")], "G").winnerSeat).toBe(1);
        expect(resolve([play(0, "G14"), play(1, "K01"), play(2, "K05")], "G").winnerSeat).toBe(2);
        expect(resolve([play(0, "K14"), play(1, "G14")], "K").winnerSeat).toBe(0);
    });

    it("sans couleur demandée (pli libre), l'atout reste au-dessus et la valeur tranche entre couleurs", () => {
        expect(resolve([play(0, "Y14"), play(1, "G12")], null).winnerSeat).toBe(0);
        expect(resolve([play(0, "Y14"), play(1, "K01")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "X_MERMAID_1"), play(1, "G08"), play(2, "Y10")], null).winnerSeat).toBe(0);
        expect(resolve([play(0, "Y10"), play(1, "G12"), play(2, "K01")], null).winnerSeat).toBe(2);
        expect(resolve([play(0, "Y10"), play(1, "G12")], null).winnerSeat).toBe(1);
    });

    it("départage les égalités de rang par la première carte jouée, l'atout tranche entre couleurs", () => {
        expect(resolve([play(0, "G07"), play(1, "G07X")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "G07X"), play(1, "G07")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "G14"), play(1, "G00_14", { zeroFourteen: 14 })], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "G00_14", { zeroFourteen: 14 }), play(1, "G14")], "G").winnerSeat).toBe(0);
        // Même valeur 14, couleur noire (atout) l'emporte sur une autre couleur.
        expect(resolve([play(0, "G00_14", { zeroFourteen: 14 }), play(1, "K14")], "G").winnerSeat).toBe(1);
    });

    it("0/14 déclaré 0 reste une carte haute non-Fuite : perd contre 1, gagne contre Fuites", () => {
        expect(resolve([play(0, "G00_14", { zeroFourteen: 0 }), play(1, "G01")], "G").winnerSeat).toBe(1);
        expect(resolve([play(0, "X_ESCAPE_1"), play(1, "G00_14", { zeroFourteen: 0 })], "G").winnerSeat).toBe(1);
        expect(resolve([play(0, "G00_14", { zeroFourteen: 0 }), play(1, "G00_14", { zeroFourteen: 0 })].slice(0, 1)).winnerSeat).toBe(0);
    });
});

describe("Skull King — Pirates, Sirènes, Skull King, Second (cycle et égalités)", () => {
    it("premier Pirate gagne entre Pirates et bat les numérotées/atout", () => {
        expect(resolve([play(0, "P_ROSIE"), play(1, "P_BENDT")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "P_BENDT"), play(1, "P_ROSIE")], "G").winnerSeat).toBe(0);
        expect(resolve([play(0, "K14"), play(1, "P_JUANITA")], "K").winnerSeat).toBe(1);
        expect(resolve([play(0, "P_MARY"), play(1, "X_MERMAID_1")], null).winnerSeat).toBe(0);
    });

    it("première Sirène gagne entre Sirènes, bat Skull King et perd contre Pirate", () => {
        expect(resolve([play(0, "X_MERMAID_1"), play(1, "X_MERMAID_2")], null).winnerSeat).toBe(0);
        expect(resolve([play(0, "X_MERMAID_2"), play(1, "X_MERMAID_1")], null).winnerSeat).toBe(0);
        expect(resolve([play(0, "X_SKULL_KING"), play(1, "X_MERMAID_1")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "P_ROSIE"), play(1, "X_MERMAID_1")], null).winnerSeat).toBe(0);
    });

    it("Skull King bat Pirates/numérotées et perd contre Sirène", () => {
        expect(resolve([play(0, "P_ROSIE"), play(1, "X_SKULL_KING")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "K14"), play(1, "X_SKULL_KING")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "X_SKULL_KING"), play(1, "X_MERMAID_2")], null).winnerSeat).toBe(1);
    });

    it("cycle Pirate > Sirène > Skull King > Pirate : avec les 3, la Sirène gagne toujours", () => {
        const order1 = resolve(
            [play(0, "P_ROSIE"), play(1, "X_MERMAID_1"), play(2, "X_SKULL_KING")],
            null,
        );
        expect(order1.winnerSeat).toBe(1);
        const order2 = resolve(
            [play(0, "X_SKULL_KING"), play(1, "P_ROSIE"), play(2, "X_MERMAID_2")],
            null,
        );
        expect(order2.winnerSeat).toBe(2);
        const order3 = resolve(
            [play(0, "X_MERMAID_2"), play(1, "X_SKULL_KING"), play(2, "P_ROSIE")],
            null,
        );
        expect(order3.winnerSeat).toBe(0);
    });

    it("Second : bat tous les Pirates, perd contre Sirènes/Skull King ; cycle à 3 => Sirène", () => {
        expect(resolve([play(0, "P_ROSIE"), play(1, "X_FIRST_MATE")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "X_FIRST_MATE"), play(1, "P_MARY")], null).winnerSeat).toBe(0);
        expect(resolve([play(0, "K14"), play(1, "X_FIRST_MATE")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "X_FIRST_MATE"), play(1, "X_MERMAID_1")], null).winnerSeat).toBe(1);
        expect(resolve([play(0, "X_FIRST_MATE"), play(1, "X_SKULL_KING")], null).winnerSeat).toBe(1);
        expect(
            resolve([play(0, "X_MERMAID_1"), play(1, "P_ROSIE"), play(2, "X_FIRST_MATE")], null)
                .winnerSeat,
        ).toBe(0);
    });
});

describe("Skull King — Tigresse, Fuites, Butin, jamais-gagnantes", () => {
    it("Tigresse déclarée Pirate ou Fuite", () => {
        expect(resolve([play(0, "K14"), play(1, "X_TIGER", { tigress: "pirate" })], "K").winnerSeat).toBe(1);
        expect(resolve([play(0, "G05"), play(1, "X_TIGER", { tigress: "escape" })], "G").winnerSeat).toBe(0);
        expect(
            resolve([play(0, "X_TIGER", { tigress: "pirate" }), play(1, "X_SKULL_KING")], null).winnerSeat,
        ).toBe(1);
        expect(
            resolve([play(0, "X_TIGER", { tigress: "pirate" }), play(1, "X_MERMAID_1")], null).winnerSeat,
        ).toBe(0);
    });

    it("toutes les Fuites/Tigresse-Fuite/Butin : la première jouée gagne", () => {
        const result = resolve(
            [
                play(0, "X_ESCAPE_1"),
                play(1, "X_TIGER", { tigress: "escape" }),
                play(2, "X_LOOT_1"),
            ],
            null,
        );
        expect(result.winnerSeat).toBe(0);
        expect(resolve([play(0, "X_ESCAPE_1"), play(1, "G01")], "G").winnerSeat).toBe(1);
    });

    it("Butin : Fuite qui forme une alliance avec le gagnant, pas quand il gagne son propre pli", () => {
        const captured = resolve([play(0, "G05"), play(1, "X_LOOT_1")], "G");
        expect(captured.winnerSeat).toBe(0);
        expect(captured.lootAlliances).toEqual([{ lootSeat: 1, winnerSeat: 0 }]);

        const selfWin = resolve([play(0, "X_LOOT_1"), play(1, "X_ESCAPE_1")], null);
        expect(selfWin.winnerSeat).toBe(0);
        expect(selfWin.lootAlliances).toEqual([]);

        const killed = resolve(
            [play(0, "X_LOOT_1"), play(1, "G05"), play(2, "X_KRAKEN")],
            "G",
        );
        expect(killed.winnerSeat).toBeNull();
        expect(killed.lootAlliances).toEqual([]);
    });

    it("Supplice de la planche, Casier de Davy Jones et Dernière salve ne gagnent jamais", () => {
        expect(
            resolve([play(0, "X_LAST_VOLLEY"), play(1, "G05"), play(2, "G08")], "G").winnerSeat,
        ).toBe(2);
        // Seules des cartes qui ne peuvent jamais gagner : pli écarté, entameur = premier joueur.
        const weird = resolve([play(0, "X_LAST_VOLLEY"), play(1, "X_WALK_PLANK")], null);
        expect(weird.winnerSeat).toBeNull();
        expect(weird.discarded).toBe(true);
        expect(weird.nextLeaderSeat).toBe(0);
        // Une Fuite reste gagnante face à une carte qui ne gagne jamais.
        expect(resolve([play(0, "X_ESCAPE_1"), play(1, "X_LAST_VOLLEY")], null).winnerSeat).toBe(0);
    });
});

describe("Skull King — cartes avancées : Kraken, Baleine blanche, Davy préalable", () => {
    it("Kraken détruit le pli ; l'entameur suivant est le gagnant hypothétique sans le Kraken", () => {
        // Exemple FAQ : jaune 12, noir 3, Baleine, Kraken -> le noir 3 entame.
        const result = resolve(
            [play(0, "Y12"), play(1, "K03"), play(2, "X_WHALE"), play(3, "X_KRAKEN")],
            "Y",
        );
        expect(result.winnerSeat).toBeNull();
        expect(result.destroyed).toBe(true);
        expect(result.nextLeaderSeat).toBe(1);
        expect(result.activeCreature).toBe("kraken");
    });

    it("Kraken + Baleine : la seconde jouée gagne le duel (Baleine seconde applique la Baleine)", () => {
        const result = resolve([play(0, "G12"), play(1, "K03"), play(2, "X_KRAKEN"), play(3, "X_WHALE")], "G");
        expect(result.winnerSeat).toBe(0); // Baleine : plus haute valeur numérique (12 > 3)
        expect(result.destroyed).toBe(false);
        expect(result.activeCreature).toBe("whale");
        expect(result.plays[2].removed).toBe("whale");
        expect(result.plays[3].removed).toBe("whale");
        expect(result.plays[1].removed).toBeNull(); // numérotée conservée
    });

    it("Kraken seul avec Fuites : gagnant hypothétique = première Fuite", () => {
        const result = resolve([play(0, "X_ESCAPE_1"), play(1, "X_ESCAPE_2"), play(2, "X_KRAKEN")], null);
        expect(result.winnerSeat).toBeNull();
        expect(result.destroyed).toBe(true);
        expect(result.nextLeaderSeat).toBe(0);
    });

    it("Baleine blanche : spéciales détruites, plus haute numérotée gagne (sans couleur), égalité = première", () => {
        const result = resolve(
            [play(0, "X_SKULL_KING"), play(1, "G08"), play(2, "K09"), play(3, "X_WHALE")],
            "G",
        );
        expect(result.winnerSeat).toBe(2);
        expect(result.plays[0].removed).toBe("whale");
        expect(result.plays[3].removed).toBe("whale");
        expect(result.activeCreature).toBe("whale");

        const tie = resolve([play(0, "G09"), play(1, "K09"), play(2, "X_WHALE")], "G");
        expect(tie.winnerSeat).toBe(0);

        const onlySpecials = resolve(
            [play(0, "P_ROSIE"), play(1, "X_ESCAPE_1"), play(2, "X_WHALE")],
            null,
        );
        expect(onlySpecials.winnerSeat).toBeNull();
        expect(onlySpecials.discarded).toBe(true);
        // Règle officielle : sans numérotée, le gagnant hypothétique sans la Baleine entame.
        expect(onlySpecials.nextLeaderSeat).toBe(0);
    });

    it("Davy Jones retire toutes les Créatures quel que soit l'ordre et neutralise leurs effets", () => {
        const result = resolve(
            [
                play(0, "X_DAVY_JONES"),
                play(1, "X_KRAKEN"),
                play(2, "X_WHALE"),
                play(3, "X_STINGRAY"),
                play(4, "G10"),
            ],
            null,
        );
        expect(result.davySeat).toBe(0);
        expect(result.davyDestroyedCardIds).toEqual(["X_KRAKEN", "X_WHALE", "X_STINGRAY"]);
        expect(result.destroyed).toBe(false);
        expect(result.winnerSeat).toBe(4);
        expect(result.activeCreature).toBeNull();
        expect(result.plays[0].removed).toBe("davy");
        expect(result.plays[1].removed).toBe("davy");

        const onlyCreatures = resolve([play(0, "X_DAVY_JONES"), play(1, "X_KRAKEN")], null);
        expect(onlyCreatures.winnerSeat).toBeNull();
        expect(onlyCreatures.discarded).toBe(true);
        expect(onlyCreatures.nextLeaderSeat).toBe(0);
        expect(onlyCreatures.davyDestroyedCardIds).toEqual(["X_KRAKEN"]);
    });

    it("Davy Jones puis classement normal des cartes restantes (un Pirate gagne, une Fuite aussi)", () => {
        const pirate = resolve(
            [play(0, "X_DAVY_JONES"), play(1, "X_KRAKEN"), play(2, "P_ROSIE"), play(3, "K14")],
            null,
        );
        expect(pirate.winnerSeat).toBe(2);
        const escape = resolve(
            [play(0, "X_DAVY_JONES"), play(1, "X_WHALE"), play(2, "X_ESCAPE_1"), play(3, "X_ESCAPE_2")],
            null,
        );
        expect(escape.winnerSeat).toBe(2);
    });
});

describe("Skull King — Extension Pack 2025 : Raie, Planche, 0/14, 15 joker", () => {
    it("Raie tachetée : la plus petite numérotée gagne, spéciales inertes, pas de numérotée = écarté", () => {
        const result = resolve(
            [play(0, "X_SKULL_KING"), play(1, "G08"), play(2, "K03"), play(3, "X_STINGRAY")],
            "G",
        );
        expect(result.winnerSeat).toBe(2); // 3 < 8, la couleur ne compte plus
        expect(result.plays[0].removed).toBe("stingray");
        expect(result.plays[3].removed).toBe("stingray");

        const tie = resolve([play(0, "G04"), play(1, "Y04"), play(2, "X_STINGRAY")], null);
        expect(tie.winnerSeat).toBe(0);

        const onlySpecials = resolve([play(0, "P_ROSIE"), play(1, "X_STINGRAY")], null);
        expect(onlySpecials.winnerSeat).toBeNull();
        expect(onlySpecials.discarded).toBe(true);
        // Comme la Baleine : le gagnant hypothétique sans la Raie (le Pirate) entame.
        expect(onlySpecials.nextLeaderSeat).toBe(0);

        const zero14 = resolve(
            [play(0, "G00_14", { zeroFourteen: 0 }), play(1, "G01"), play(2, "X_STINGRAY")],
            "G",
        );
        expect(zero14.winnerSeat).toBe(0);
    });

    it("Supplice de la planche retire le Pirate standard choisi avant de désigner le gagnant", () => {
        const result = resolve(
            [play(0, "P_ROSIE"), play(1, "X_WALK_PLANK"), play(2, "G14")],
            null,
            "P_ROSIE",
        );
        expect(result.winnerSeat).toBe(2);
        expect(result.removedPirateCardIds).toEqual(["P_ROSIE"]);
        expect(result.plays[0].removed).toBe("plank");

        // Sans Pirate présent, la Planche est légale et ne retire rien.
        const noPirate = resolve([play(0, "G05"), play(1, "X_WALK_PLANK")], "G");
        expect(noPirate.winnerSeat).toBe(0);
        expect(noPirate.removedPirateCardIds).toEqual([]);
        expect(noPirate.destroyed).toBe(false);
    });

    it("Supplice de la planche : cible requise si un Pirate standard est présent, sinon refus", () => {
        expect(() => resolve([play(0, "P_ROSIE"), play(1, "X_WALK_PLANK")], null)).toThrow(SkullKingError);
        expect(() =>
            resolve([play(0, "P_ROSIE"), play(1, "X_WALK_PLANK")], null, "X_WALK_PLANK"),
        ).toThrow(SkullKingError);
        expect(() => resolve([play(0, "X_WALK_PLANK"), play(1, "G05")], "G", "G05")).toThrow(SkullKingError);
    });

    it("Baleine + Planche : la Créature retire d'abord les spéciales, la Planche ne retire rien de plus", () => {
        const result = resolve(
            [play(0, "P_ROSIE"), play(1, "X_WALK_PLANK"), play(2, "G09"), play(3, "X_WHALE")],
            null,
            "P_ROSIE",
        );
        expect(result.activeCreature).toBe("whale");
        expect(result.winnerSeat).toBe(2);
        expect(result.plays[0].removed).toBe("whale");
        expect(result.plays[1].removed).toBe("whale");
        expect(result.removedPirateCardIds).toEqual([]);
    });

    it("15 joker : valeur 15, couleur choisie si aucune couleur demandée, jamais noir, perd contre l'atout noir", () => {
        expect(
            resolve(
                [play(0, "G14"), play(1, "X_WILD15", { wildSuit: "G" })],
                "G",
            ).winnerSeat,
        ).toBe(1);
        expect(
            resolve(
                [play(0, "X_WILD15", { wildSuit: "B" }), play(1, "G14")],
                null,
            ).winnerSeat,
        ).toBe(0);
        // Couleur noire demandée : le 15 joker perd contre l'atout.
        expect(resolve([play(0, "K05"), play(1, "X_WILD15")], "K").winnerSeat).toBe(0);
        // Avec la Baleine blanche, le 15 reste la plus haute valeur numérique (15).
        expect(resolve([play(0, "G14"), play(1, "X_WILD15"), play(2, "X_WHALE")], "G").winnerSeat).toBe(1);
        // Avec la Raie, la plus petite numérotée gagne : 15 perd contre 14.
        expect(resolve([play(0, "G14"), play(1, "X_WILD15"), play(2, "X_STINGRAY")], "G").winnerSeat).toBe(0);
        expect(() => resolve([play(0, "X_WILD15")], null)).toThrow(SkullKingError);
    });

    it("0/14 et 15 joker : déclarations manquantes ou invalides refusées", () => {
        expect(() => resolve([play(0, "G00_14")], "G")).toThrow(SkullKingError);
        expect(() => resolve([play(0, "X_TIGER")], null)).toThrow(SkullKingError);
    });

    it("Déclarations et positions invalides refusées", () => {
        expect(() => resolve([], "G")).toThrow(SkullKingError);
        expect(() => resolve([play(0, "G01"), play(1, "G01")], "G")).toThrow(SkullKingError);
        expect(() => resolve([{ ...play(0, "G01"), seat: -1 }], "G")).toThrow(SkullKingError);
    });
});
