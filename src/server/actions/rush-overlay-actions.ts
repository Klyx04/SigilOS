"use server";

/**
 * Payload de l'overlay Rush pour le hub Objectif Dofus.
 *
 * L'overlay PiP est hébergé par `RushOverlayHost` (layout dashboard) et ne lit que
 * son payload figé. Le hub ne charge pas tout le guide au rendu : le clic demande
 * ce payload au serveur, puis ouvre la fenêtre Document PiP / popup de secours.
 */
import { auth } from "@/auth";
import { db } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { resolveDofusClassId } from "@/lib/dofus-assets";
import { buildRushOverlayCommunity } from "@/lib/guide-progress-helpers";
import { resolveRushRoute } from "@/lib/rush-route";
import { buildRushMultiDeclared, pruneRushMulti } from "@/lib/rush-multi";
import type { RushOverlayPayload } from "@/store/rush-overlay-store";
import { getUserContext } from "./user-actions";
import { getGuildOptimizedGuideProgress, getOptimizedGuideDetail } from "./optimized-guide-actions";

export async function buildRushOverlayPayload(
    guildId: string,
    character: string = "PRINCIPAL",
): Promise<{ success: boolean; error?: string; payload?: Omit<RushOverlayPayload, "pinned"> }> {
    const session = await auth();
    if (!session?.user?.id) return { success: false, error: "Non authentifié" };

    const ctx = await getUserContext(guildId);
    if (!ctx.isAuthenticated || !ctx.isMember) {
        return { success: false, error: "Accès refusé" };
    }

    const altPseudo = character && character !== "PRINCIPAL" ? character : undefined;

    try {
        const detail = await getOptimizedGuideDetail("rush-sylvestre", guildId, altPseudo);
        if (!detail.success || !detail.guide) {
            return { success: false, error: detail.error || "Guide introuvable" };
        }

        const progressRes = await getGuildOptimizedGuideProgress("rush-sylvestre", guildId).catch(() => null);
        const guide = detail.guide as any;

        const profile = ctx.profileId
            ? await db.userProfile.findUnique({
                  where: { id: ctx.profileId },
                  select: { alignment: true, alignmentOrder: true, classe: true, altPseudos: true, rushMulti: true, pseudoDofus: true },
              })
            : null;
        const mules = Array.isArray(profile?.altPseudos) ? (profile!.altPseudos as any[]) : [];
        const declaredMulti = buildRushMultiDeclared({
            main: { pseudo: profile?.pseudoDofus ?? ctx.pseudoDofus, classe: profile?.classe ?? ctx.classe },
            mules,
        });
        const multiState = pruneRushMulti(profile?.rushMulti, declaredMulti);
        const selectedMule = altPseudo ? mules.find((m: any) => m?.pseudo === altPseudo) ?? null : null;

        const routeCamp = selectedMule ? selectedMule.alignment ?? null : profile?.alignment ?? null;
        const routeOrder = selectedMule ? selectedMule.alignmentOrder ?? null : profile?.alignmentOrder ?? null;
        const routeClass = resolveDofusClassId(selectedMule ? selectedMule.classe : profile?.classe);
        const milestones = resolveRushRoute((guide.milestones as any[]) ?? [], {
            camp: routeCamp,
            order: routeOrder,
            playerClass: routeClass,
        });
        const validSeqIds = new Set<string>();
        for (const ms of milestones) {
            for (const seq of ms.sequences ?? []) validSeqIds.add(seq.id);
        }
        const validMilestoneIds = new Set(milestones.map((ms) => ms.id));
        const community = buildRushOverlayCommunity(
            progressRes?.success ? progressRes.allProgress ?? [] : [],
            { validSeqIds, validMilestoneIds, milestones }
        );

        const payload: Omit<RushOverlayPayload, "pinned"> = {
            guildId,
            profileId: ctx.profileId ?? null,
            canViewSucces: !!ctx.canViewSucces,
            guide: {
                id: guide.id,
                name: guide.name,
                slug: guide.slug,
                description: guide.description ?? undefined,
                imageUrl: guide.imageUrl ?? undefined,
            },
            milestones: milestones as any,
            community,
            altPseudo: altPseudo ?? null,
            selfAlignment: routeCamp,
            selfOrder: routeOrder,
            character: altPseudo
                ? { pseudo: altPseudo, classe: selectedMule?.classe ?? null, isMain: false }
                : {
                      pseudo: ctx.pseudoDofus || ctx.name || "Principal",
                      classe: profile?.classe ?? ctx.classe ?? null,
                      isMain: true,
                  },
            multi: multiState
                ? {
                      characters: multiState.characterSlots.map((slot) => {
                          const declared = declaredMulti.find((entry) => entry.slot === slot);
                          return {
                              slot,
                              name: declared?.name ?? slot,
                              classe: declared?.classe ?? null,
                              isMain: slot === "PRINCIPAL",
                          };
                      }),
                      activeSlot:
                          multiState.characterSlots.includes(
                              altPseudo ?? "PRINCIPAL"
                          )
                              ? altPseudo ?? "PRINCIPAL"
                              : multiState.activeSlot,
                  }
                : null,
            ocre: null,
        };

        return { success: true, payload: JSON.parse(JSON.stringify(payload)) };
    } catch (error) {
        logger.error("[buildRushOverlayPayload] error:", { error });
        return { success: false, error: "Overlay indisponible" };
    }
}
