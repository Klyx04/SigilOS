import { describe, expect, it } from "vitest";
import {
    extractQuestObjectiveTokenIds,
    formatQuestObjectiveText,
} from "@/lib/quest-objective-text";

describe("quest-objective-text — résolution des jetons bruts", () => {
    it("extrait les ids des jetons par type sans doublon", () => {
        expect(
            extractQuestObjectiveTokenIds(
                "Vaincre {monster,4444} puis {monster,4444} et parler à {npc,4199} sur {map,123::Maison}",
            ),
        ).toEqual({
            npc: [4199],
            item: [],
            monster: [4444],
            map: [123],
            subarea: [],
            alteration: [],
        });
    });

    it("remplace chaque jeton par son nom résolu", () => {
        const names = {
            npc: new Map([[4199, "Gobo le forgeron"]]),
            item: new Map([[19396, "Nécronyx brut"]]),
            monster: new Map([[4444, "Bouftou"]]),
            subarea: new Map([[10, "Village d'Amakna"]]),
        };
        expect(
            formatQuestObjectiveText(
                "Ramener à {npc,4199} : x1 {item,19396}, vaincre {monster,4444} sur {map,169083906::Installations des Steamers} ({subarea,10})",
                names,
            ),
        ).toBe("Ramener à Gobo le forgeron : x1 Nécronyx brut, vaincre Bouftou sur Installations des Steamers (Village d'Amakna)");
    });

    it("utilise un libellé générique lisible quand le nom manque et ne laisse jamais de jeton", () => {
        expect(
            formatQuestObjectiveText("Parler à {npc,999} puis {item,888} et {inconnu,42} et {monster,777}"),
        ).toBe("Parler à un PNJ puis un objet et et un monstre");
        expect(formatQuestObjectiveText("Texte sans jeton")).toBe("Texte sans jeton");
    });
});
