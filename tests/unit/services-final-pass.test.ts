/**
 * Garde du lot « Services — passe finale » : vraies icônes Dofus (catégories,
 * packs Ocre, embeds Discord), formulaire uniforme et corrections du module.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
    OCRE_PACK_ICONS,
    SERVICE_CATEGORY_ICONS,
    serviceCategoryIconPath,
    serviceOcrePackIconPaths,
} from "@/lib/services/service-icons";
import {
    buildServiceListingFields,
    cleanServiceListingTitle,
    formatServiceTierLabel,
    serviceCategoryEmoji,
} from "@/lib/services/service-embeds";
import { DISCORD_EMOJIS } from "@/lib/discord-emoji-catalog";
import { getListingContactOptions } from "@/lib/services/contact-options";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const emoji = (name: string) => `[${name}]`;

describe("Services — icônes officielles Dofus (jeu, cartes, formulaire)", () => {
    it("chaque catégorie pointe vers un vrai asset du jeu présent au dépôt", () => {
        for (const [category, file] of Object.entries(SERVICE_CATEGORY_ICONS)) {
            expect(file.startsWith("/assets/"), `${category} → ${file}`).toBe(true);
            expect(existsSync(path.join(ROOT, "public", file)), file).toBe(true);
        }
        expect(serviceCategoryIconPath("OCRE")).toBe("/assets/icons/ocre.png");
        expect(serviceCategoryIconPath("inconnue")).toBe(SERVICE_CATEGORY_ICONS.PASSAGE_DONJON);
    });

    it("les packs Ocre portent les icônes officielles Boss et Archimonstre", () => {
        expect(serviceOcrePackIconPaths("Pack Boss")).toEqual([OCRE_PACK_ICONS.boss]);
        expect(serviceOcrePackIconPaths("Pack Archi")).toEqual([OCRE_PACK_ICONS.archi]);
        expect(serviceOcrePackIconPaths("Pack Boss + Archi")).toEqual([OCRE_PACK_ICONS.boss, OCRE_PACK_ICONS.archi]);
        expect(serviceOcrePackIconPaths("Pack inconnu")).toEqual([]);
        for (const file of Object.values(OCRE_PACK_ICONS)) {
            expect(existsSync(path.join(ROOT, "public", file)), file).toBe(true);
        }
    });

    it("le catalogue Discord expose les pictos Ocre / Métier / Tutorat sur des fichiers réels", () => {
        for (const name of ["dofus_ocre", "dofus_metier", "dofus_tutorat", "dofus_boss", "dofus_archimonster"]) {
            const entry = DISCORD_EMOJIS[name];
            expect(entry, name).toBeDefined();
            expect(existsSync(path.join(ROOT, "public", entry.file)), entry.file).toBe(true);
        }
    });

    it("l'embed Ocre affiche l'icône officielle et le combo Boss/Archi", () => {
        expect(serviceCategoryEmoji(emoji, "OCRE")).toBe("[dofus_ocre]");
        expect(serviceCategoryEmoji(emoji, "METIER")).toBe("[dofus_metier]");
        expect(serviceCategoryEmoji(emoji, "TUTORAT")).toBe("[dofus_tutorat]");

        const fields = buildServiceListingFields({
            category: "OCRE",
            categoryLabel: "Quête Ocre",
            status: "ACTIVE",
            title: "Quête Ocre - Pack Boss + Archi",
            price: "Pack Boss + Archi",
            availability: null,
            contactMethod: null,
            dungeonName: null,
            questName: null,
            dofusItemName: null,
            priceTiers: [{ label: "Pack Boss + Archi", price: "50M" }],
            professions: null,
            selectedAchievementNames: null,
            craftMeta: null,
            providerName: "Wylan",
            providerMention: "<@42>",
            providerClass: "Iop",
            emoji,
        });
        const byName = new Map(fields.map((field) => [field.name, field.value]));
        expect(byName.get("Catégorie")).toBe("[dofus_ocre] Quête Ocre");
        expect(byName.get("Pack Ocre")).toContain("[dofus_ocre]");
        expect(byName.get("Pack Ocre")).toContain("[dofus_boss]");
        expect(byName.get("Pack Ocre")).toContain("[dofus_archimonster]");
        expect(byName.get("Tarifs / combos")).toContain("[dofus_boss] [dofus_archimonster] Pack Boss + Archi");
    });

    it("le contact d'une Quête Ocre propose le pack annoncé même sans tarif", () => {
        expect(getListingContactOptions({ category: "OCRE", price: "Pack Boss + Archi", priceTiers: [] }))
            .toEqual(["Pack Boss + Archi"]);
        expect(getListingContactOptions({ category: "OCRE", price: null })).toEqual([]);
    });

    it("le titre Ocre est normalisé et le palier porte les pictos du pack", () => {
        expect(cleanServiceListingTitle({
            category: "OCRE",
            title: "Quête Ocre - Pack Boss + Archi",
            price: "Pack Boss + Archi",
        })).toBe("Quête Ocre — Pack Boss + Archi");
        expect(formatServiceTierLabel(emoji, "OCRE", "Pack Archi"))
            .toBe("[dofus_archimonster] Pack Archi");
    });

    it("le formulaire et la carte utilisent les assets Dofus, plus de glyphes pour les catégories", () => {
        const form = read("src/app/dashboard/[guildId]/services/_components/service-form.tsx");
        expect(form).toContain("serviceCategoryIconPath");
        expect(form).toContain("serviceOcrePackIconPaths");
        expect(form).not.toContain("<Sword className");
        expect(form).not.toContain("<Crown className");

        const card = read("src/app/dashboard/[guildId]/services/_components/service-card.tsx");
        expect(card).toContain("serviceCategoryIconPath");
        expect(card).toContain("serviceOcrePackIconPaths");
        expect(card).not.toContain("function CategoryGlyph");
        expect(card).not.toContain("<Crown className");
    });
});

describe("Services — passe complète (formulaire, sécurité, club des erreurs)", () => {
    it("plus de select natif dans le formulaire, publication Discord réglable", () => {
        const form = read("src/app/dashboard/[guildId]/services/_components/service-form.tsx");
        expect(form).not.toContain("<select");
        expect(form).toContain("<SelectTrigger");
        expect(form).toContain("publishToDiscord");
        expect(form).toContain("setPublishToDiscord");
        expect(form).toContain("Sélectionnez un donjon");
        expect(form).toContain("Sélectionnez un métier");
        expect(form).toContain("Sélectionnez une quête");
    });

    it("les demandes ne sont plus exposées à toute la guilde (client/prestataire/admin)", () => {
        const actions = read("src/server/actions/service-actions.ts");
        expect(actions).toContain("clientUserId: user.id }, { providerUserId: user.id }");
        expect(actions).toContain("service:create:");
        expect(actions).toMatch(/serviceMarketplaceEnabled/);
        expect(actions).toContain("La marketplace est actuellement en maintenance.");
    });

    it("plus de mention du fournisseur ni de double bascule dans les pickers", () => {
        const itemSearch = read("src/app/dashboard/[guildId]/services/_components/dofus-item-search.tsx");
        expect(itemSearch).not.toContain("dofusdu.de");
        expect(itemSearch).not.toContain("Dofusdude");
        const quest = read("src/app/dashboard/[guildId]/services/_components/quest-picker.tsx");
        expect(quest).toContain("relative space-y-3");
        expect(quest).not.toContain("Voir sur DofusDB");
        const dungeon = read("src/app/dashboard/[guildId]/services/_components/dungeon-picker.tsx");
        expect(dungeon).not.toContain("onClick={() => handleToggleAchievement");
    });

    it("les rappels de prêts n'utilisent plus d'emojis-icônes", () => {
        const src = read("src/server/actions/loan-reminder-actions.ts");
        expect(src).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    });

    it("le formulaire de prêt transmet la quantité et se réinitialise complètement", () => {
        const src = read("src/app/dashboard/[guildId]/services/_components/loan-form.tsx");
        expect(src).toContain("resourceQty");
        expect(src).toContain("Qté");
        expect(src).toContain("setResourceQty(\"\");");
        expect(src).toContain("setNoDueDate(false);");
    });
});
