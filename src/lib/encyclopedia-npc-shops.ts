/**
 * Encyclopédie — échanges / achats auprès des PNJ (dataset optionnel `npc_shops`).
 *
 * Les stocks PNJ sont définis côté serveur dans Dofus et ne figurent pas dans les
 * bundles du client : ce module pur normalise un dataset complémentaire éventuel
 * (`npc_id`, `npc_name`, `map_id`, `x`, `y`, `price`, `token_id`, `token_quantity`,
 * `buy_criterion`, `items[]` ou `item_id`) sans jamais inventer de données.
 */

export interface NpcShopSummary {
    npcId: number;
    npcName: string;
    mapId: number | null;
    x: number | null;
    y: number | null;
    price: number;
    tokenItemId: number | null;
    tokenQuantity: number | null;
    buyCriterion: string | null;
    items: { ankamaId: number; quantity: number }[];
}

function toRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;
}

function toPositiveInt(value: unknown): number | null {
    if (typeof value === "number") {
        return Number.isInteger(value) && value > 0 ? value : null;
    }
    if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value);
        return Number.isInteger(number) && number > 0 ? number : null;
    }
    return null;
}

function toCoordinate(value: unknown): number | null {
    if (typeof value === "number") {
        if (!Number.isFinite(value) || value < -100000 || value > 100000) return null;
        return Math.trunc(value);
    }
    if (typeof value === "string" && value.trim() !== "") {
        const number = Number(value);
        if (!Number.isFinite(number) || number < -100000 || number > 100000) return null;
        return Math.trunc(number);
    }
    return null;
}

/**
 * Traduit le critère d'achat PNJ en texte lisible ; retourne `null` pour les critères
 * techniques du client (`(Sc=703&0f=626)`, etc.) qui ne doivent pas être affichés bruts.
 */
export function formatNpcShopBuyCriterion(raw: string | null): string | null {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (!/[=<>|&]/.test(trimmed)) return trimmed.slice(0, 200);
    const tokens = trimmed
        .replace(/^\(+|\)+$/g, "")
        .split("&")
        .map((token) => token.trim())
        .filter(Boolean);
    if (tokens.length === 0) return null;
    const labels: string[] = [];
    for (const token of tokens) {
        const match = /^([A-Za-z0-9]+)=(.+)$/.exec(token);
        if (!match) return null;
        const [, code, value] = match;
        if (code === "Ps") {
            if (value === "1") labels.push("Alignement : Bontarien");
            else if (value === "2") labels.push("Alignement : Brâkmarien");
            else if (value === "0") labels.push("Alignement : Neutre");
            else return null;
        } else {
            return null;
        }
    }
    return labels.length > 0 ? labels.join(" · ") : null;
}

/** Normalise les lignes du dataset complémentaire `npc_shops` en résumés exploitables. */
export function parseNpcShopRows(rows: readonly unknown[]): NpcShopSummary[] {
    const summaries: NpcShopSummary[] = [];
    for (const raw of rows) {
        const row = toRecord(raw);
        if (!row) continue;
        const npcId = toPositiveInt(row.npc_id ?? row.npcId);
        if (!npcId) continue;
        const rawName = row.npc_name ?? row.npcName;
        const npcName = typeof rawName === "string" && rawName.trim() ? rawName.trim().slice(0, 120) : `PNJ #${npcId}`;
        const mapId = toPositiveInt(row.map_id ?? row.mapId);
        const x = toCoordinate(row.x);
        const y = toCoordinate(row.y);
        const price = Math.max(0, Math.trunc(Number(row.price) || 0));
        const tokenItemId = toPositiveInt(row.token_id ?? row.tokenId);
        const tokenQuantity = toPositiveInt(row.token_quantity ?? row.tokenQuantity);
        const rawCriterion = row.buy_criterion ?? row.buyCriterion;
        const buyCriterion =
            typeof rawCriterion === "string" && rawCriterion.trim()
                ? rawCriterion.trim().slice(0, 200)
                : null;
        const items: { ankamaId: number; quantity: number }[] = [];
        if (Array.isArray(row.items)) {
            for (const rawItem of row.items) {
                const item = toRecord(rawItem);
                if (!item) continue;
                const id = toPositiveInt(item.id ?? item.ankama_id);
                if (!id) continue;
                items.push({ ankamaId: id, quantity: Math.max(1, Math.trunc(Number(item.quantity) || 1)) });
            }
        }
        if (items.length === 0) {
            const single = toPositiveInt(row.item_id ?? row.itemId);
            if (single) items.push({ ankamaId: single, quantity: 1 });
        }
        summaries.push({
            npcId,
            npcName,
            mapId,
            x,
            y,
            price,
            tokenItemId,
            tokenQuantity,
            buyCriterion,
            items,
        });
    }
    return summaries;
}

/** Index inverse `itemId → échanges PNJ` (borné à 60 entrées par objet). */
export function buildNpcShopIndex(rows: readonly unknown[]): Map<number, NpcShopSummary[]> {
    const byItem = new Map<number, NpcShopSummary[]>();
    for (const summary of parseNpcShopRows(rows)) {
        for (const item of summary.items) {
            const list = byItem.get(item.ankamaId) ?? [];
            if (list.length < 60) list.push(summary);
            byItem.set(item.ankamaId, list);
        }
    }
    return byItem;
}
