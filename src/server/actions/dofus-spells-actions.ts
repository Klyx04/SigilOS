"use server";

/**
 * Onglet « Sorts » d'une fiche stuff — récupération des sorts d'une classe depuis
 * DofusDB (`api.dofusdb.fr/spells`) + niveaux (`spell-levels`), cache Redis 24 h.
 *
 * La couche de transport (garde SSRF) vit dans `@/lib/dofusdb-fetch` ; ce module
 * est la couche métier : normalisation → `SpellBaseDamage`.
 */

import { logger } from "@/lib/logger";
import { getClassName } from "@/lib/dofusbook-utils";
import { getDofusClassByDofusbookId } from "@/lib/dofus-assets";
import { applyCharLevelToSpells } from "@/lib/dofus-spells";
import { resolveGameDataSourceOwner } from "@/lib/game-data-source-mode";
import { COMMON_SPELLS } from "@/lib/common-spells";
import { parseCommonSpellsFile } from "@/lib/common-spells-siphon";
import { COMMON_SPELLBOOK_CLASS_ID } from "@/lib/common-spells-snapshot";
import {
    CLASS_SPELLS_TTL_MS,
    fetchClassSpellsFull,
    readSpellbook,
    upsertClassSpellbookWithJournal,
    type ClassSpellDamage,
    type ClassSpellGrade,
} from "@/lib/class-spells-siphon";

// 🧙 Le CŒUR (fetch DofusDB, normalisation, écriture + journal) vit dans
// `src/lib/class-spells-siphon.ts` depuis le 24/09/2026 : le worker BullMQ peut ainsi remplir les
// 19 grimoires **sans session Next**. Ici : garde d'accès + forme d'affichage (`applyCharLevelToSpells`).
export type { ClassSpellDamage, ClassSpellGrade };

type ActionResponse<T = void> = {
    success: boolean;
    error?: string;
    data?: T;
};

export type ClassSpellsResponse = {
    classId: number;
    className: string;
    spells: ClassSpellDamage[];
    /** Sorts communs (base + variantes) : `ClassSpellbook` #0 (snapshot client) sinon repli statique. */
    commonSpells: ClassSpellDamage[];
    fromCache?: boolean;
};

/**
 * Sorts communs du niveau demandé : ligne réservée `ClassSpellbook` #0 écrite par la Passe F
 * (snapshot client), sinon le JSON statique embarqué (repli hors snapshot). Fail-closed sur une
 * ligne corrompue : on journalise et on retombe sur le repli plutôt que d'afficher des sorts faux.
 */
async function readCommonSpellsForLevel(level: number): Promise<ClassSpellDamage[]> {
    let common: ClassSpellDamage[] = COMMON_SPELLS;
    try {
        const stored = await readSpellbook(COMMON_SPELLBOOK_CLASS_ID);
        if (stored && Array.isArray(stored.spells) && stored.spells.length > 0) {
            common = parseCommonSpellsFile({ source: "ClassSpellbook#0", spells: stored.spells });
        }
    } catch (err) {
        logger.warn("[getClassSpells] Sorts communs illisibles en base — repli statique", {
            error: String(err),
        });
    }
    return applyCharLevelToSpells(common, level);
}


/** Tri stable du grimoire : paires de variantes puis sorts de base d'abord. */
function sortSpells(spells: ClassSpellDamage[]): ClassSpellDamage[] {
    return [...spells].sort((a, b) => {
        if ((a.variantPairId || 0) !== (b.variantPairId || 0)) {
            return (a.variantPairId || 0) - (b.variantPairId || 0);
        }
        if (a.isVariant !== b.isVariant) {
            return a.isVariant ? 1 : -1;
        }
        return a.id - b.id;
    });
}

/**
 * Récupère tous les sorts d'une classe (sorts de base + variantes) pour un
 * niveau de personnage, en appliquant le grade par défaut adapté.
 *
 * Lecture :
 *   · `spells=client` (bêta) : `ClassSpellbook` seul (grimoire écrit par la Passe F depuis le
 *     snapshot client, fraîcheur gérée par snapshot — **aucun appel DofusDB** ; absent ⇒ échec
 *     explicite invitant à jouer la Passe F).
 *   · `spells=secours` : DB fraîche 24 h → réseau DofusDB (persisté) → repli stale.
 * Le grade par défaut est re-dérivé à la lecture (`applyCharLevelToSpells`) : une ligne par classe.
 */
export async function getClassSpells(classId: number, charLevel: number = 200): Promise<ActionResponse<ClassSpellsResponse>> {
    if (!Number.isInteger(classId) || !getDofusClassByDofusbookId(classId)) {
        return { success: false, error: "Classe invalide" };
    }

    const className = getClassName(classId) || "";
    const level = Number.isFinite(charLevel) && charLevel > 0 ? Math.floor(charLevel) : 200;
    const commonSpells = await readCommonSpellsForLevel(level);
    const clientOwned = resolveGameDataSourceOwner("spells") === "client";

    const stored = await readSpellbook(classId);
    // Un grimoire siphonné AVANT le 23/10/2026 ne porte aucun `effectDetails` (poussée) :
    // il est traité comme périmé en secours, sinon la simulation resterait sans flèches.
    // En mode client, la ligne DB fait foi (écrite par la Passe F) sans contrôle de fraîcheur.
    const storedHasEffectDetails = !!stored?.spells?.some(
        (sp) => Array.isArray(sp.effectDetails) && sp.effectDetails.length > 0
    );
    if (stored && stored.spells.length > 0) {
        const age = Date.now() - new Date(stored.updatedAt).getTime();
        if (clientOwned || (storedHasEffectDetails && age <= CLASS_SPELLS_TTL_MS)) {
            return {
                success: true,
                data: {
                    classId,
                    className,
                    spells: sortSpells(applyCharLevelToSpells(stored.spells, level)),
                    commonSpells,
                    fromCache: true,
                },
            };
        }
    }
    if (clientOwned) {
        logger.warn("[getClassSpells] Grimoire absent en base — source client (Passe F requise)", { classId });
        return {
            success: false,
            error: "Grimoire de classe indisponible — source client (Passe F à jouer).",
        };
    }

    try {
        const full = await fetchClassSpellsFull(classId);
        if (full.length > 0) {
            try {
                // 🔁 Écriture + **journal des changements** par une seule porte (aucune règle dupliquée).
                await upsertClassSpellbookWithJournal(classId, className, full);
            } catch {
                // Persistance optionnelle : la réponse reste servie même sans DB.
            }
        }
        return {
            success: true,
            data: {
                classId,
                className,
                spells: sortSpells(applyCharLevelToSpells(full, level)),
                commonSpells,
                fromCache: false,
            },
        };
    } catch (err) {
        logger.error("[getClassSpells] Erreur:", { error: String(err) });
        if (stored && stored.spells.length > 0) {
            logger.warn(`[getClassSpells] Repli stale pour la classe ${classId}`);
            return {
                success: true,
                data: {
                    classId,
                    className,
                    spells: sortSpells(applyCharLevelToSpells(stored.spells, level)),
                    commonSpells,
                    fromCache: true,
                },
            };
        }
        return { success: false, error: "Impossible de charger les sorts de cette classe" };
    }
}
