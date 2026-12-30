import { NextRequest, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { getClientNpcEntry } from "@/server/game/npc-catalog";

export const runtime = "nodejs";

const MAX_NPC_ID = 2_000_000_000;

/**
 * `GET /api/npcs/[id]` — nom + look d'un PNJ, lus dans l'annuaire local
 * (snapshot client, repli référentiel statique). Aucun appel DofusDB.
 *
 * Route privée par défaut (proxy) : utilisée par les composants de quêtes du dashboard.
 */
export async function GET(
    _request: NextRequest,
    context: { params: Promise<{ id: string }> },
) {
    const { id: rawId } = await context.params;
    if (!/^\d{1,10}$/.test(rawId)) {
        return NextResponse.json({ error: "PNJ invalide" }, { status: 400 });
    }
    const id = Number(rawId);
    if (!Number.isSafeInteger(id) || id <= 0 || id > MAX_NPC_ID) {
        return NextResponse.json({ error: "PNJ invalide" }, { status: 400 });
    }
    try {
        const npc = await getClientNpcEntry(id);
        if (!npc) {
            return NextResponse.json(
                { error: "PNJ introuvable" },
                { status: 404, headers: { "Cache-Control": "private, max-age=300" } },
            );
        }
        return NextResponse.json(
            { id: npc.id, name: npc.name, look: npc.look, gender: npc.gender },
            { headers: { "Cache-Control": "private, max-age=3600" } },
        );
    } catch (error) {
        logger.warn("[npcs] résolution locale indisponible", { error: String(error) });
        return NextResponse.json({ error: "PNJ indisponible" }, { status: 500 });
    }
}
