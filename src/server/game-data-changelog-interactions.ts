/**
 * Interactions Discord du changelog jeu (Lot 2 ter) — préfixe `gd:`.
 *
 * Lecture seule, sans compte SigilOS requis (comme les rôles-réactions) : le clic édite le
 * message pour tout le monde (`type 7 UPDATE_MESSAGE`) avec une page **pré-rendue** déjà
 * stockée dans l'édition (`private_uploads/game-data/changelogs/<snapshotId>.json`).
 * Réponse < 3 s garantie (aucun recalcul, aucune lecture de snapshot).
 */

import { readChangelogEdition } from "@/server/game-data-changelog-store";
import { isChangelogCategoryId, parseChangelogCustomId } from "@/lib/game-data-changelog-discord";

const EPHEMERAL_FLAG = 64;

function ephemeral(content: string): { type: number; data: Record<string, unknown> } {
    return { type: 4, data: { content, flags: EPHEMERAL_FLAG } };
}

export async function handleGameDataChangelogComponentInteraction(
    rawCustomId: string,
    values?: unknown,
): Promise<{ type: number; data: Record<string, unknown> }> {
    const parsed = parseChangelogCustomId(rawCustomId);
    if (!parsed) return ephemeral("Interaction changelog invalide.");

    const edition = await readChangelogEdition(parsed.snapshotId);
    if (!edition) return ephemeral("Ce changelog n'est plus disponible.");

    let category = parsed.category;
    if (parsed.kind === "select") {
        const selected = Array.isArray(values) && typeof values[0] === "string" ? values[0] : "";
        if (!isChangelogCategoryId(selected) || !edition.pages[selected]) {
            return ephemeral("Catégorie inconnue.");
        }
        category = selected;
    }
    const pages = edition.pages[category];
    if (!pages || pages.length === 0) return ephemeral("Aucune page pour cette catégorie.");
    const pageIndex =
        parsed.kind === "select" ? 0 : Math.min(Math.max(0, parsed.pageIndex), pages.length - 1);
    const payload = pages[pageIndex];
    if (!payload) return ephemeral("Page introuvable.");
    return { type: 7, data: payload as unknown as Record<string, unknown> };
}
