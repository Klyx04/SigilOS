import { describe, expect, it } from "vitest";
import {
    buildServiceListingFields,
    cleanServiceListingTitle,
    formatServiceTierLabel,
} from "@/lib/services/service-embeds";

const emoji = (name: string) => `[${name}]`;

describe("Services — embeds Discord riches", () => {
    it("un passage donjon n'expose plus les succès dans le titre", () => {
        expect(cleanServiceListingTitle({
            category: "PASSAGE_DONJON",
            title: "Belvédère d'Hyrzaelle - Liberté + Duo + Spécial",
            dungeonName: "Belvédère d'Hyrzaelle",
        })).toBe("Belvédère d'Hyrzaelle — Passage donjon");
    });

    it("mentionne le passeur et affiche chaque succès/combo avec son picto", () => {
        const fields = buildServiceListingFields({
            category: "PASSAGE_DONJON",
            categoryLabel: "Donjon",
            status: "ACTIVE",
            title: "Belvédère d'Hyrzaelle — Passage donjon",
            price: null,
            availability: "Soir",
            contactMethod: "Discord",
            dungeonName: "Belvédère d'Hyrzaelle",
            questName: null,
            dofusItemName: null,
            priceTiers: [
                { label: "Liberté + Duo + Spécial", price: "350k" },
                { label: "Simple (sans succès)", price: "100k" },
            ],
            professions: null,
            selectedAchievementNames: ["Liberté", "Duo", "Spécial"],
            craftMeta: null,
            providerName: "Wylan",
            providerMention: "<@123456789>",
            providerClass: "Cra",
            emoji,
        });
        const byName = new Map(fields.map((field) => [field.name, field.value]));
        expect(byName.get("Passeur")).toContain("<@123456789>");
        expect(byName.get("Passeur")).toContain("[dofus_class_cra]");
        expect(byName.get("Catégorie")).toContain("[dofus_dungeon]");
        expect(byName.get("Succès proposés")).toContain("[dofus_success_liberte] Liberté");
        expect(byName.get("Succès proposés")).toContain("[dofus_success_duo] Duo");
        expect(byName.get("Succès proposés")).toContain("[dofus_success_special] Spécial");
        const tarifs = byName.get("Tarifs / combos") || "";
        expect(tarifs).toContain("[dofus_success_liberte] Liberté + [dofus_success_duo] Duo + [dofus_success_special] Spécial — [dofus_kamas] 350k");
        expect(tarifs).toContain("Simple (sans succès) — [dofus_kamas] 100k");
    });

    it("décline les champs par type : forgemagie, quête, ocre, tutorat", () => {
        const base = {
            status: "ACTIVE",
            availability: null,
            contactMethod: null,
            dungeonName: null,
            questName: null,
            dofusItemName: null,
            professions: null,
            selectedAchievementNames: null,
            craftMeta: null,
            providerName: "Wylan",
            providerMention: "<@42>",
            providerClass: "Iop",
            emoji,
        };

        const fm = buildServiceListingFields({
            ...base,
            category: "FORGEMAGIE",
            categoryLabel: "Forgemagie",
            title: "Forgemagie - Bijoutier",
            price: "500k",
            priceTiers: null,
            professions: ["Bijoutier"],
            dofusItemName: "Anneau",
            craftMeta: { fmItems: "Anneau", passTrans: "2", commandeExo: "oui" },
        });
        expect(fm.map((f) => f.name)).toEqual(expect.arrayContaining([
            "Métiers FM", "Objet lié", "Items FM", "Pass Trans", "Commandes Exo / Over", "Tarif",
        ]));
        expect(fm.find((f) => f.name === "Commandes Exo / Over")?.value).toBe("Oui");

        const quest = buildServiceListingFields({
            ...base,
            category: "QUETE",
            categoryLabel: "Combat de quête / Dofus",
            title: "Quête - Dofus Émeraude",
            price: null,
            priceTiers: null,
            questName: "Dofus Émeraude",
        });
        expect(quest.find((f) => f.name === "Quête / Dofus")?.value).toBe("[dofus_quest] **Dofus Émeraude**");

        const ocre = buildServiceListingFields({
            ...base,
            category: "OCRE",
            categoryLabel: "Quête Ocre",
            title: "Quête Ocre - Pack Boss",
            price: "Pack Boss",
            priceTiers: [{ label: "Pack Boss", price: "50M" }],
        });
        expect(ocre.find((f) => f.name === "Pack Ocre")?.value).toBe("[dofus_ocre] **Pack Boss** [dofus_boss]");
        expect(ocre.find((f) => f.name === "Tarifs / combos")?.value).toContain("[dofus_boss] Pack Boss — [dofus_kamas] 50M");
        expect(ocre.find((f) => f.name === "Catégorie")?.value).toBe("[dofus_ocre] Quête Ocre");

        const tutorat = buildServiceListingFields({
            ...base,
            category: "TUTORAT",
            categoryLabel: "Tutorat",
            title: "Tutorat Cra",
            price: "Prestations Tutorat",
            priceTiers: [{ label: "Les bases", price: "Gratuit" }],
            professions: ["cra"],
        });
        expect(tutorat.find((f) => f.name === "Classes proposées")?.value).toContain("[dofus_class_cra] Cra");
        expect(tutorat.find((f) => f.name === "Tarifs / combos")?.value).toBe("Les bases — Gratuit");
    });

    it("formatServiceTierLabel laisse un libellé libre intact et décore un combo de succès", () => {
        expect(formatServiceTierLabel(emoji, "FORGEMAGIE", "Simple")).toBe("Simple");
        expect(formatServiceTierLabel(emoji, "PASSAGE_DONJON", "Duo + Spécial"))
            .toBe("[dofus_success_duo] Duo + [dofus_success_special] Spécial");
    });
});
