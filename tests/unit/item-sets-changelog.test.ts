/**
 * Lot 0 — les modifications de panoplies sont journalisées dans `GameDataChangeLog`
 * (dataset ITEMS, entité `item_set`) avec un diff lisible des paliers/pièces.
 */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/prisma", () => ({ db: {} }));

import { itemSetChangeEntry } from "@/lib/item-sets-siphon";

const SET = {
    id: 1107,
    name: "Panoplie des Charbosaures",
    itemCount: 3,
    itemsIds: [1, 2, 3],
    tiers: [{ count: 2, effects: [{ code: "fo", value: 10, effectId: 1 }] }],
    dataHash: "hash-new",
};

describe("journal des panoplies — itemSetChangeEntry", () => {
    it("panoplie absente avant ⇒ entrée NEW avec id + nom", () => {
        expect(itemSetChangeEntry(null, SET)).toEqual({
            entityType: "item_set",
            entityId: "1107",
            entityName: "Panoplie des Charbosaures",
            changeType: "NEW",
        });
    });

    it("palier modifié ⇒ MODIFIED avec avant → après", () => {
        const entry = itemSetChangeEntry(
            { name: SET.name, itemCount: 3, itemsIds: [1, 2, 3], tiers: [{ count: 2, effects: [{ code: "fo", value: 5, effectId: 1 }] }] },
            SET,
        );
        expect(entry).toMatchObject({
            entityType: "item_set",
            entityId: "1107",
            changeType: "MODIFIED",
        });
        expect(entry?.fields).toHaveProperty("tiers");
    });

    it("panoplie identique ⇒ aucune entrée", () => {
        expect(itemSetChangeEntry({ name: SET.name, itemCount: 3, itemsIds: [1, 2, 3], tiers: SET.tiers }, SET)).toBeNull();
    });

    it("le siphon écrit le journal quand apply=true (garde de câblage)", () => {
        const src = readFileSync("src/lib/item-sets-siphon.ts", "utf8");
        expect(src).toContain("recordGameDataChanges(\"ITEMS\", changes)");
    });
});
