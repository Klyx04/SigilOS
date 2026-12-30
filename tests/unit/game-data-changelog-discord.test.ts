/**
 * Lot 2 ter — changelog Discord riche : formatage des effets client, cartes avant/après,
 * filtrage des champs techniques (name_id/description_id…), pagination et payloads
 * Discord Components V2 (limites 40 composants / 4 000 caractères / 25 options).
 */

import { describe, expect, it } from "vitest";
import {
    CHANGELOG_CATEGORIES,
    DISCORD_COMPONENTS_V2_FLAG,
    buildChangelogCard,
    buildChangelogMessagePayload,
    buildRemovedGroupCard,
    cardMarkdown,
    emptyChangelogLookups,
    escapeDiscordText,
    formatEffectLine,
    formatEffectList,
    navCustomId,
    paginateChangelogCards,
    parseChangelogCustomId,
    selectCustomId,
    validateChangelogPayload,
    type ChangelogCard,
    type ChangelogMessagePayload,
} from "@/lib/game-data-changelog-discord";

function buildLookups() {
    const lookups = emptyChangelogLookups();
    lookups.effects.set(125, {
        id: 125,
        description: "#1{{~1~2 à }}#2 Vitalité",
        characteristic: 11,
        isInPercent: false,
        operator: "+",
    });
    lookups.effects.set(216, {
        id: 216,
        description: "-#1{{~1~2 à -}}#2% Résistance Eau",
        characteristic: 35,
        isInPercent: true,
        operator: "-",
    });
    lookups.effects.set(213, {
        id: 213,
        description: "#1{{~1~2 à }}#2% Résistance Feu",
        characteristic: 34,
        isInPercent: true,
        operator: "+",
    });
    lookups.characteristics.set(11, "Vitalité");
    lookups.itemTypes.set(9, { name: "Anneau", superTypeId: 3 });
    lookups.itemTypes.set(1, { name: "Ressource diverse", superTypeId: 9 });
    lookups.itemTypes.set(6, { name: "Potion", superTypeId: 6 });
    lookups.equipmentSuperTypes.add(3);
    lookups.itemSets.set(1107, "Panoplie des Charbosaures");
    lookups.items.set(34719, "Amulette des Charbosaures");
    lookups.items.set(34720, "Sceau des Charbosaures");
    lookups.items.set(34721, "Bague des Charbosaures");
    lookups.spells.set(201, "Croquette");
    return lookups;
}

const ITEM_BEFORE = {
    id: 34720,
    name: "Sceau des Charbosaures",
    level: 13,
    type_id: 9,
    item_set_id: 1107,
    price: 1,
    description: "Une simple étincelle suffit à embraser ce sceau.",
    effects: [
        { effect_id: 125, dice_num: 6, dice_side: 10, value: 0 },
        { effect_id: 216, dice_num: 3, dice_side: 0, value: 0 },
    ],
    drop_monster_ids: [1, 2],
};

const ITEM_AFTER = {
    ...ITEM_BEFORE,
    price: 130,
    effects: [
        { effect_id: 125, dice_num: 8, dice_side: 12, value: 0 },
        { effect_id: 216, dice_num: 5, dice_side: 0, value: 0 },
    ],
    drop_monster_ids: [2, 1],
};

describe("formatage des effets client", () => {
    it("résout le libellé, la plage et le signe depuis la définition client", () => {
        const lookups = buildLookups();
        expect(formatEffectLine({ effect_id: 125, dice_num: 6, dice_side: 10 }, lookups)).toContain("6 à 10 Vitalité");
        expect(formatEffectLine({ effect_id: 216, dice_num: 3, dice_side: 0 }, lookups)).toContain("−3% Résistance Eau");
        expect(formatEffectLine({ effect_id: 213, dice_num: 2, dice_side: 3 }, lookups)).toContain("2 à 3% Résistance Feu");
    });

    it("effet sans valeur numérique (ex. Statut légendaire) : libellé seul, jamais « +0 »", () => {
        const lookups = buildLookups();
        lookups.effects.set(400, {
            id: 400,
            description: "Statut légendaire",
            characteristic: 0,
            isInPercent: false,
            operator: null,
        });
        const line = formatEffectLine({ effect_id: 400, dice_num: 0, dice_side: 0 }, lookups);
        expect(line).toContain("Statut légendaire");
        expect(line).not.toContain("+0");
        expect(line).not.toContain("−0");
    });

    it("effet à valeur négative : un seul signe (jamais de double « −- »)", () => {
        const lookups = buildLookups();
        lookups.effects.set(300, {
            id: 300,
            description: "-#1 Vitalité",
            characteristic: 11,
            isInPercent: false,
            operator: "-",
        });
        const line = formatEffectLine({ effect_id: 300, dice_num: -5, dice_side: 0 }, lookups);
        expect(line).toContain("−5 Vitalité");
        expect(line).not.toContain("−−");
        expect(line).not.toContain("−-");
    });

    it("borne la liste d'effets et marque le reste", () => {
        const lookups = buildLookups();
        const effects = Array.from({ length: 10 }, () => ({ effect_id: 125, dice_num: 1, dice_side: 1 }));
        const lines = formatEffectList(effects, lookups, 3);
        expect(lines).toHaveLength(4);
        expect(lines[3]).toContain("7 autre(s) effet(s)");
        expect(formatEffectList([], lookups)).toEqual([]);
    });

    it("échappe les caractères markdown Discord", () => {
        expect(escapeDiscordText("**test** _x_ `code` ~~z~~\nline")).toBe("\\*\\*test\\*\\* \\_x\\_ \\`code\\` \\~\\~z\\~\\~ line");
    });
});

describe("cartes avant/après", () => {
    it("carte objet équipement : résumé (prix) + anciens/nouveaux effets + vignette", () => {
        const card = buildChangelogCard({
            dataset: "items",
            key: "34720",
            changeType: "MODIFIED",
            before: ITEM_BEFORE,
            after: ITEM_AFTER,
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card).not.toBeNull();
        expect(card?.category).toBe("equipment");
        expect(card?.title).toBe("Sceau des Charbosaures");
        expect(card?.subtitle).toBe("Niveau 13 · Anneau · Panoplie des Charbosaures");
        expect(card?.thumbnailUrl).toBe("https://beta.sigilos.fr/api/assets-dofus/items/34720");
        expect(card?.summaryLines.join("\n")).toContain("**Prix de base** : 1 → 130");
        expect(card?.beforeBlock).toMatchObject({ heading: "Anciens effets" });
        expect(card?.beforeBlock?.lines.join("\n")).toContain("6 à 10 Vitalité");
        expect(card?.afterBlock?.lines.join("\n")).toContain("8 à 12 Vitalité");
        expect(card?.afterBlock?.lines.join("\n")).toContain("−5% Résistance Eau");
        // Le réordonnancement de drop_monster_ids n'est jamais présenté comme un changement.
        expect(cardMarkdown(card as ChangelogCard)).not.toContain("drop_monster");
    });

    it("objet : une baisse de prix jusqu'à 0 (objet non achetable) est signalée", () => {
        const card = buildChangelogCard({
            dataset: "items",
            key: "34720",
            changeType: "MODIFIED",
            before: { ...ITEM_BEFORE, price: 100 },
            after: { ...ITEM_BEFORE, price: 0 },
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.summaryLines.join("\n")).toContain("**Prix de base** : 100 → 0");
    });

    it("filtre le bruit : un objet dont seuls des champs techniques changent ne produit aucune carte", () => {
        const noise = { ...ITEM_BEFORE, drop_monster_ids: [9, 8, 7], m_flags: 999, name_id: 42 };
        expect(
            buildChangelogCard({
                dataset: "items",
                key: "34720",
                changeType: "MODIFIED",
                before: ITEM_BEFORE,
                after: noise,
                lookups: buildLookups(),
                baseUrl: "https://beta.sigilos.fr",
            }),
        ).toBeNull();
    });

    it("classe les ressources dans la catégorie Ressources", () => {
        const resource = { id: 10, name: "Bois de Frêne", level: 1, type_id: 1, effects: [] };
        const card = buildChangelogCard({
            dataset: "items",
            key: "10",
            changeType: "NEW",
            before: null,
            after: resource,
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.category).toBe("resources");
        expect(card?.summaryLines.join("\n")).toContain("**Type** : Ressource diverse");
    });

    it("panoplie : pièces ajoutées/retirées + paliers avant/après", () => {
        const before = {
            id: 1107,
            name: "Panoplie des Charbosaures",
            items: [34719, 34720],
            effects: [[], [{ effect_id: 125, dice_num: 50, dice_side: 50 }]],
        };
        const after = {
            id: 1107,
            name: "Panoplie des Charbosaures",
            items: [34719, 34720, 34721],
            effects: [
                [],
                [{ effect_id: 125, dice_num: 60, dice_side: 60 }],
                [{ effect_id: 216, dice_num: 5, dice_side: 0 }],
            ],
        };
        const card = buildChangelogCard({
            dataset: "item_sets",
            key: "1107",
            changeType: "MODIFIED",
            before,
            after,
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.category).toBe("item_sets");
        expect(card?.summaryLines.join("\n")).toContain("Bague des Charbosaures");
        expect(card?.beforeBlock?.heading).toBe("Anciens paliers");
        expect(card?.afterBlock?.lines.join("\n")).toContain("Palier 3 pièces");
    });

    it("succès : un changement de name_id/description_id seul est ignoré ; un vrai champ donne une carte", () => {
        const before = { id: 3, name: "Débutant", description: "Atteindre le niveau 10.", level: 10, points: 1, name_id: 100, description_id: 200 };
        const idsOnly = { ...before, name_id: 101, description_id: 201 };
        expect(
            buildChangelogCard({
                dataset: "achievements",
                key: "3",
                changeType: "MODIFIED",
                before,
                after: idsOnly,
                lookups: buildLookups(),
                baseUrl: "https://beta.sigilos.fr",
            }),
        ).toBeNull();
        const card = buildChangelogCard({
            dataset: "achievements",
            key: "3",
            changeType: "MODIFIED",
            before,
            after: { ...before, points: 2 },
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.category).toBe("achievements");
        expect(card?.summaryLines.join("\n")).toContain("**Points** : 1 → 2");
    });

    it("suppression (retiré) : carte sans champs détaillés", () => {
        const card = buildChangelogCard({
            dataset: "achievements",
            key: "9134",
            changeType: "REMOVED",
            before: { id: 9134, name: "Charbosaures" },
            after: null,
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.changeType).toBe("REMOVED");
        expect(card?.title).toBe("Charbosaures");
        expect(cardMarkdown(card as ChangelogCard)).toContain("Retiré");
    });

    it("retraits massifs : carte regroupée (compteur + premiers noms + renvoi God)", () => {
        const removedCards = Array.from({ length: 15 }, (_, index) => ({
            key: String(index),
            dataset: "achievements" as const,
            category: "achievements" as const,
            changeType: "REMOVED" as const,
            title: `Succès ${index}`,
            subtitle: null,
            thumbnailUrl: null,
            summaryLines: [],
            beforeBlock: null,
            afterBlock: null,
        }));
        const grouped = buildRemovedGroupCard("achievements", "achievements", removedCards);
        expect(grouped.title).toBe("15 retraits — Succès");
        expect(grouped.changeType).toBe("REMOVED");
        expect(grouped.summaryLines).toHaveLength(13);
        expect(grouped.summaryLines[0]).toBe("• Succès 0");
        expect(grouped.summaryLines[12]).toBe("… +3 autres (voir God)");
        expect(grouped.summaryLines.join("\n")).not.toContain("Succès 14");
    });

    it("palier de sort (spell_levels) : titre = nom du sort + niveau", () => {
        const before = { id: 500, spellId: 201, grade: 1, minPlayerLevel: 0, apCost: 4, range: 2, effects: [{ effect_id: 125, dice_num: 1, dice_side: 2 }] };
        const card = buildChangelogCard({
            dataset: "spell_levels",
            key: "500",
            changeType: "MODIFIED",
            before,
            after: { ...before, apCost: 3, effects: [{ effect_id: 125, dice_num: 2, dice_side: 3 }] },
            lookups: buildLookups(),
            baseUrl: "https://beta.sigilos.fr",
        });
        expect(card?.category).toBe("spells");
        expect(card?.title).toContain("Croquette");
        expect(card?.thumbnailUrl).toBe("https://beta.sigilos.fr/api/assets-dofus/spells/201");
        expect(card?.summaryLines.join("\n")).toContain("**PA** : 4 → 3");
        expect(card?.afterBlock?.lines.join("\n")).toContain("2 à 3 Vitalité");
    });
});

describe("pagination et payload Components V2", () => {
    function richCards(count: number): ChangelogCard[] {
        return Array.from({ length: count }, (_, index) => ({
            key: `item-${index}`,
            dataset: "items" as const,
            category: "equipment" as const,
            changeType: "MODIFIED" as const,
            title: `Objet ${index}`,
            subtitle: `Niveau ${index + 1} · Anneau`,
            thumbnailUrl: `https://beta.sigilos.fr/api/assets-dofus/items/${index}`,
            summaryLines: [`**Prix de base** : ${index} → ${index + 10}`],
            beforeBlock: {
                heading: "Anciens effets",
                lines: Array.from({ length: 6 }, () => "❤️ +6 à 10 Vitalité"),
            },
            afterBlock: {
                heading: "Nouveaux effets",
                lines: Array.from({ length: 6 }, () => "❤️ +8 à 12 Vitalité"),
            },
        }));
    }

    it("pagine en plusieurs pages et chaque payload respecte les limites Discord", () => {
        const cards = richCards(12);
        const pages = paginateChangelogCards(cards);
        expect(pages.length).toBeGreaterThan(1);
        expect(pages.flat()).toHaveLength(12);
        const categories = [
            { id: "all" as const, count: 12 },
            { id: "equipment" as const, count: 12 },
        ];
        const payloads = pages.map((group, pageIndex) =>
            buildChangelogMessagePayload(
                {
                    snapshotId: "snap_abc123",
                    fromVersion: "3.8.4.9",
                    toVersion: "3.8.8.17",
                    dateIso: "2026-12-23T18:12:00Z",
                    baseUrl: "https://beta.sigilos.fr",
                    category: "equipment",
                    categories,
                    pageIndex,
                    pageCount: pages.length,
                    totalCount: 12,
                    overflowCount: 0,
                },
                group,
            ),
        );
        for (const payload of payloads) {
            const validation = validateChangelogPayload(payload);
            expect(validation.errors).toEqual([]);
            expect(payload.flags).toBe(DISCORD_COMPONENTS_V2_FLAG);
            expect(payload.components[0]).toMatchObject({ type: 17 });
        }
        const first = payloads[0] as ChangelogMessagePayload;
        const container = first.components[0] as unknown as { components: Record<string, unknown>[] };
        const actionRow = container.components.find((component) => component.type === 1) as
            | { components: { type: number; custom_id?: string; disabled?: boolean; label?: string }[] }
            | undefined;
        expect(actionRow?.components[0]?.disabled).toBe(true);
        expect(actionRow?.components[1]?.disabled).toBe(false);
        const lastPayload = payloads[payloads.length - 1] as ChangelogMessagePayload;
        const lastContainer = lastPayload.components[0] as unknown as { components: Record<string, unknown>[] };
        const lastRow = lastContainer.components.find((component) => component.type === 1) as {
            components: { disabled?: boolean }[];
        };
        expect(lastRow.components[1]?.disabled).toBe(true);
        // Sur chaque message : tous les custom_id sont uniques et parsables.
        const collect = (component: Record<string, unknown>, ids: string[]): void => {
            if (typeof component.custom_id === "string") ids.push(component.custom_id);
            if (Array.isArray(component.components)) {
                for (const child of component.components) collect(child as Record<string, unknown>, ids);
            }
        };
        for (const payload of payloads) {
            const ids: string[] = [];
            collect(payload.components[0] as unknown as Record<string, unknown>, ids);
            expect(ids.length).toBeGreaterThan(0);
            expect(new Set(ids).size).toBe(ids.length);
            for (const id of ids) expect(parseChangelogCustomId(id)).not.toBeNull();
        }
    });

    it("parse les custom_id de navigation et de sélection", () => {
        const nav = navCustomId("snap_1", "maps", 2, "next");
        const select = selectCustomId("snap_1", "maps", 0);
        expect(nav).toBe("gd:snap_1:p:maps:2:next");
        expect(parseChangelogCustomId(nav)).toEqual({
            snapshotId: "snap_1",
            kind: "nav",
            category: "maps",
            pageIndex: 2,
        });
        expect(parseChangelogCustomId(select)).toEqual({
            snapshotId: "snap_1",
            kind: "select",
            category: "maps",
            pageIndex: 0,
        });
        expect(parseChangelogCustomId("gd:../evil:p:maps:1")).toBeNull();
        expect(parseChangelogCustomId("gd:snap_1:p:inconnu:1:next")).toBeNull();
        expect(parseChangelogCustomId("gd:snap_1:p:maps:1:autre")).toBeNull();
        expect(parseChangelogCustomId("autre:snap_1:p:maps:1")).toBeNull();
    });

    it("les cartes gardent leurs retours à la ligne (titre, sous-titre, effets en blocs séparés)", () => {
        const card: ChangelogCard = {
            key: "10",
            dataset: "items",
            category: "resources",
            changeType: "NEW",
            title: "Reflet de Babamute",
            subtitle: "Niveau 200 · Nourriture pour familier",
            thumbnailUrl: null,
            summaryLines: ["**Niveau** : 200", "**Type** : Nourriture pour familier"],
            beforeBlock: null,
            afterBlock: { heading: "Effets", lines: ["🏆 Statut légendaire"] },
        };
        const payload = buildChangelogMessagePayload(
            {
                snapshotId: "snap_1",
                fromVersion: "3.8.4.9",
                toVersion: "3.8.8.17",
                dateIso: "2026-12-23T18:12:00Z",
                baseUrl: "https://beta.sigilos.fr",
                category: "resources",
                categories: [{ id: "resources", count: 1 }],
                pageIndex: 0,
                pageCount: 1,
                totalCount: 1,
                overflowCount: 0,
            },
            [card],
        );
        const container = payload.components[0] as unknown as {
            components: { type: number; content?: string }[];
        };
        const cardText = container.components.find(
            (component) => component.type === 10 && component.content?.includes("Reflet de Babamute"),
        )?.content;
        expect(cardText).toBeTruthy();
        expect(cardText?.split("\n")).toEqual(
            expect.arrayContaining([
                "**Reflet de Babamute** · 🆕 Nouveau",
                "-# Niveau 200 · Nourriture pour familier",
                "**Niveau** : 200",
                "**Effets**",
                "• 🏆 Statut légendaire",
            ]),
        );
    });

    it("catégorie vide : message dédié, boutons désactivés", () => {
        const payload = buildChangelogMessagePayload(
            {
                snapshotId: "snap_1",
                fromVersion: "3.8.4.9",
                toVersion: "3.8.8.17",
                dateIso: "2026-12-23T18:12:00Z",
                baseUrl: "https://beta.sigilos.fr",
                category: "all",
                categories: [{ id: "all", count: 0 }],
                pageIndex: 0,
                pageCount: 1,
                totalCount: 0,
                overflowCount: 0,
            },
            [],
        );
        expect(validateChangelogPayload(payload).ok).toBe(true);
        expect(JSON.stringify(payload)).toContain("Aucun changement");
        expect(CHANGELOG_CATEGORIES.all.label).toBe("Tous");
    });

    it("affiche le bandeau de dépassement borné (+N autres — voir God)", () => {
        const card = richCards(1)[0];
        const payload = buildChangelogMessagePayload(
            {
                snapshotId: "snap_1",
                fromVersion: "3.8.4.9",
                toVersion: "3.8.8.17",
                dateIso: "2026-12-23T18:12:00Z",
                baseUrl: "https://beta.sigilos.fr",
                category: "achievements",
                categories: [{ id: "achievements", count: 755 }],
                pageIndex: 0,
                pageCount: 1,
                totalCount: 755,
                overflowCount: 715,
            },
            [card],
        );
        const text = JSON.stringify(payload);
        expect(text).toContain("755 succès modifiés");
        expect(text).toContain("+715 autre(s) changement(s) non détaillé(s)");
        expect(validateChangelogPayload(payload).ok).toBe(true);
    });
});
