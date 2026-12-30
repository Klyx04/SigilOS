import {
    dofusbookItemIconUrl,
    dofusbookItemIconId,
    DOFUSBOOK_STAT_LABELS as statLabelMapping,
    type DofusbookPreviewData,
    type DofusbookItem,
} from "@/lib/dofusbook-utils";
import { dofusClassIconForDofusbookId } from "@/lib/dofus-assets";
import { applyVariantsToBuild, explainVariantRefusal, type VariantItemSets, type VariantRefusal } from "@/lib/dofus-variant-utils";
import type { BuildStatsForSpells } from "@/lib/dofus-spells";

export const parseDofusbookSmithmagic = (smithmagic: any, items: any) => {
    if (!smithmagic || typeof smithmagic !== "object") return [];

    const entries: Array<{
        stat: string;
        value: number;
        slotKey: string;
        itemName: string;
        itemImage: string;
    }> = [];

    const slotMapping: Record<string, string> = {
        "1": "coiffe", "2": "cape", "3": "amulette", "4": "anneau1",
        "5": "anneau2", "6": "ceinture", "7": "bottes", "8": "corps-a-corps",
        "9": "bouclier", "15": "familier"
    };

    for (const [slotKey, fmStats] of Object.entries(smithmagic)) {
        if (!fmStats || typeof fmStats !== "object") continue;

        const resolvedSlot = slotMapping[slotKey] || slotKey;
        const item = items?.[slotKey];
        if (!item) continue;

        // ⚠️ IconId DofusDB (`picture`) — l'id interne Dofusbook affichait une autre icône.
        const iconId = dofusbookItemIconId(item);

        for (const [statKey, val] of Object.entries(fmStats as Record<string, any>)) {
            const numVal = Number(val);
            if (!numVal || numVal === 0) continue;

            entries.push({
                stat: statLabelMapping[statKey] || statKey,
                value: numVal,
                slotKey: resolvedSlot,
                itemName: item.name || "Équipement",
                itemImage: iconId ? dofusbookItemIconUrl(iconId) : ""
            });
        }
    }

    return entries;
};

// Dofusbook 19 = Forgelance (icône 20), 20 = Bellaphone (icône 21).
export const getIconId = (id: number) => {
    const icon = dofusClassIconForDofusbookId(id);
    return icon ? Number(icon.match(/classes\/(\d+)\.png/)?.[1] ?? id) : id;
};

/**
 * Recouvre le build (déjà draconisé) par les variantes locales — même règle
 * unique `applyVariantsToBuild`, refus motivé conservé si le recalcul est
 * impossible (panoplies absentes/incohérentes).
 */
export function applyVariantOverlay(
    data: DofusbookPreviewData | null,
    variants: Record<string, DofusbookItem>,
    resolvedItemSets: VariantItemSets | null,
): { data: DofusbookPreviewData | null; refusal: VariantRefusal | null } {
    if (!data || Object.keys(variants).length === 0) return { data, refusal: null };
    const computed = applyVariantsToBuild(data, variants, resolvedItemSets);
    return {
        data: computed ?? data,
        refusal: computed === null ? explainVariantRefusal(data, variants, resolvedItemSets) : null,
    };
}

/** Convertit un `DofusbookPreviewData` en stats exploitables par `computeSpellDamage`. */
export function spellsBuild(data: DofusbookPreviewData): BuildStatsForSpells {
    return {
        elements: {
            fo: data.elements?.fo ?? 0,
            in: data.elements?.in ?? 0,
            ch: data.elements?.ch ?? 0,
            ag: data.elements?.ag ?? 0,
            sa: data.elements?.sa ?? 0,
            pu: data.elements?.pu ?? 0,
        },
        damages: {
            neutre: data.damages?.neutre ?? 0,
            terre: data.damages?.terre ?? 0,
            feu: data.damages?.feu ?? 0,
            eau: data.damages?.eau ?? 0,
            air: data.damages?.air ?? 0,
            general: data.damages?.general ?? 0,
            critique: data.damages?.critique ?? 0,
            poussee: data.damages?.poussee ?? 0,
            armes: data.damages?.armes ?? 0,
            sorts: data.damages?.sorts ?? 0,
            melee: data.damages?.melee ?? 0,
            distance: data.damages?.distance ?? 0,
            finaux: data.damages?.finaux ?? 0,
        },
    };
}
