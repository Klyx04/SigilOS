"use server";
// Force reload after schema update


import { db } from "@/lib/prisma";
import { countQuestsInBlock, syncQuestCountInDescription } from "@/lib/rush-block-description";
import fs from "node:fs";
import path from "node:path";
import { getUserContext } from "./user-actions";
import { auth } from "@/auth";
import { isSuperAdmin, canAccessBrick } from "./super-admin-actions";
import { createGodAuditLog, type AuditAction, type AuditTargetType } from "./audit-actions";
import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { rateLimit } from "@/lib/ratelimit";
import { normalizeOrderCode, orderCodesForCamp } from "@/lib/rush-order-codes";
import { importKey, isRushImportNoop, planRushImport, safeRushGuideLink } from "@/lib/rush-import";
import {
  MAX_RUSH_DUNGEONS_PER_SEQUENCE,
  normalizeRushDungeonName,
  resolveRushDungeonByName,
} from "@/lib/rush-dungeon-names";
import {
  applyChoiceExclusivity,
  choiceGroupMetaTags,
  choiceGroupTag,
  choiceRepresentatives,
  stepCounts,
  stripChoiceGroupTags,
} from "@/lib/rush-choice-groups";
import { normalizeAlignmentCamp, parseRouteVariants } from "@/lib/rush-route";
import { parseRushQuestConstraints } from "@/lib/rush-constraints-schema";
import { alignmentCountForCamp, alignmentTagCamp, isSequenceBlockedByPrereqs } from "@/lib/rush-guide-utils";
import { DOFUS_CLASSES } from "@/lib/dofus-assets";
import { findNearestZaap, type ZaapEntry } from "@/lib/nearest-zaap";
import { publishGuideEvent, parseStepKey, getCachedGuideProgress, invalidateGuideProgressCache } from "@/lib/guide-realtime";
import { buildGuildProgressRows, buildPresenceMap, buildUniqueGuildMembers, buildMilestoneStepKeys, type GuideProgressRow, type GuideProgressMember, type GuidePresenceMap } from "@/lib/guide-progress-helpers";
import { z } from "zod";
import { resourceKeysForTags } from "@/lib/rush-resource-checks";
import { boundOptionalDungeonIds, doneDungeonKeysForSequence, dungeonOccurrenceKey, missingRequiredDungeons, sequenceDungeonProgress, type RushDungeonStateMap } from "@/lib/rush-dungeons";
import { boundQuestDbIds } from "@/lib/rush-quest-identity";
import RUSH_QUEST_POSITIONS from "@/data/rush-quest-positions.json";
import {
  planRushPositionSync,
  summarizeRushPositionSyncPlan,
  type RushQuestPositionMap,
} from "@/lib/rush-quest-positions";
import { planRushContentSync, summarizeRushContentSyncPlan } from "@/lib/rush-content-sync";
import { hasUnresolvedQuestRef } from "@/lib/rush-quest-refs";
import { nextSequenceOrder } from "@/lib/rush-move";
import {
  planRushProgressMove,
  rushContentSequenceIds,
  type RushProgressMove,
} from "@/lib/rush-progress-move";
import { slugifyRushQuestName, uniqueRushPublicSlug } from "@/lib/rush-public-slug";
import { normalizeRushBlockLinks } from "@/lib/rush-block-links";
import { RUSH_CHILD_POSITION_END, RUSH_CHILD_TYPES, normalizeRushChildPosition } from "@/lib/rush-block-children";
import { buildRushSplitPlan, type RushSplitBlock } from "@/lib/rush-split";
import { rushSplitMetaOf } from "@/server/rush-split-data";
import { isRushNonQuestBlock, isRushSequenceBannerMarker } from "@/lib/rush-block-types";
import { safeImageUrl } from "@/lib/security";
import type { RushMilestone, RushSequence } from "@/types/rush-guide-types";
import {
  planPrerequisiteCascade,
  planPrerequisiteRemoval,
  type RushCascadeMilestone,
} from "@/lib/rush-prereq-cascade";
import {
  planRequiredDungeonChecks,
  type RushBlockDungeonSequence,
} from "@/lib/rush-block-dungeons";

/** Refus anti-spam **retourné**, jamais jeté : un rate limit n'est pas un crash. */
const RATE_LIMIT_ERROR = "Trop de requêtes, réessaie dans un instant.";
const RATE_LIMIT_RESULT = {
  success: false as const,
  code: "RATE_LIMITED" as const,
  error: RATE_LIMIT_ERROR,
};

/** La carte DPLN a des clés connues ; l'accès par `questId` est un index dynamique. */
const RUSH_POSITION_MAP = RUSH_QUEST_POSITIONS as RushQuestPositionMap;

/**
 * 🛡️ Trace une écriture God UNIQUEMENT si l'acteur est un sous-god (pas super-admin).
 * Évite le double-log pour l'admin (qui passe déjà par d'autres traces).
 * Fail-closed côté log : n'interrompt jamais l'action applicative si le log échoue.
 */
async function logGodWrite({
    action,
    targetType,
    targetId,
    metadata,
}: {
    action: AuditAction;
    targetType: AuditTargetType;
    targetId?: string;
    metadata?: Record<string, any>;
}) {
    try {
        const isGod = await isSuperAdmin();
        if (isGod) return; // l'admin est déjà tracé par d'autres canaux
        await createGodAuditLog({ action, targetType, targetId, metadata });
    } catch (error) {
        logger.error("[logGodWrite] Échec du traçage (non bloquant)", { error });
    }
}

/**
 * 🛡️ Guard fail-closed local : autorise super-admin OU grant/scope sur la brique.
 * Permet à un sous-god de gérer les guides optimisés (brique game-data-guides).
 */
async function requireGuideAccess() {
  const isGod = await isSuperAdmin();
  if (isGod) return true;
  const ok = await canAccessBrick("game-data-guides");
  if (!ok) throw new Error("Accès non autorisé à ce module");
  return true;
}

/**
 * Guard admin God + RATE LIMIT (P1-4) : protège les écritures lourdes
 * (import JSON, upsert, delete bulk) contre le spam. Fail-closed via Redis.
 */
async function requireGuideWriteAccess(scope: string, limit = 20, windowMs = 60_000) {
  await requireGuideAccess();
  const session = await auth();
  const uid = session?.user?.id || "anon";
  const { success } = await rateLimit(`guide-admin-${scope}:${uid}`, limit, windowMs);
  if (!success) throw new Error("Trop de requêtes, veuillez patienter.");
}

/**
 * 🛡️ Guard fail-closed local : autorise super-admin OU grant/scope sur la brique Rush.
 */
async function requireRushAccess() {
  const isGod = await isSuperAdmin();
  if (isGod) return true;
  const ok = await canAccessBrick("game-data-rush");
  if (!ok) throw new Error("Accès non autorisé à ce module");
  return true;
}

/**
 * Revalide les trois surfaces qui affichent le contenu du guide Rush.
 *
 * La page publique est en **ISR 1 h** (`revalidate = 3600`) : sans cet appel,
 * une modification faite dans God reste invisible pour le public jusqu'à une
 * heure. **Non exporté** : un fichier `"use server"` ne peut exporter que des
 * fonctions async, et ce helper est volontairement synchrone.
 */
function revalidateRushContent() {
  revalidatePath("/guides/rush-sylvestre");
  // Les fiches publiques /q/[slug] sont en ISR 3600 : sans cette ligne, une
  // synchro de positions ou un backfill conditions reste invisible une heure
  // (mesure bêta du 25/11/2026 : « les racines du mal » servie sans mapId).
  revalidatePath("/guides/rush-sylvestre/q/[slug]", "page");
  revalidatePath("/dashboard");
  revalidatePath("/god/rush-sylvestre");
}

/**
 * Guard des **écritures de masse** du Rush : accès brique + rate limit Redis.
 *
 * Même patron que `requireGuideWriteAccess` : une action qui touche 100 quêtes d'un
 * coup ne peut pas être déclenchée en boucle par un client. Fail-closed (Redis en
 * échec ⇒ refus), jamais une variable en mémoire.
 */
async function requireRushWriteAccess(scope: string, limit = 12, windowMs = 60_000) {
  await requireRushAccess();
  const session = await auth();
  const uid = session?.user?.id || "anon";
  const { success } = await rateLimit(`rush-admin-${scope}:${uid}`, limit, windowMs);
  if (!success) throw new Error("Trop de requêtes, veuillez patienter.");
}

/**
 * Résout le profileId et characterSlot à utiliser pour les actions de progression.
 * Lorsqu'un altPseudo est fourni, on utilise un characterSlot pour distinguer
 * la progression du personnage principal (characterSlot = null) 
 * de celle d'un personnage alternatif (characterSlot = altPseudo),
 * tout en gardant l'intégrité de la clé étrangère profileId -> UserProfile.
 */
function resolvePlayerProgressKey(profileId: string, altPseudo?: string): { profileId: string; characterSlot: string } {
  if (altPseudo && altPseudo !== "PRINCIPAL") {
    return { profileId, characterSlot: altPseudo };
  }
  return { profileId, characterSlot: "PRINCIPAL" };
}

/**
 * Récupère tous les guides disponibles.
 */
export async function getOptimizedGuides(guildId?: string) {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non authentifié");

  const isGod = await isSuperAdmin();
  let isAdmin = isGod;

  if (!isGod && guildId) {
    const ctx = await getUserContext(guildId);
    isAdmin = ctx.isAdmin;
  }

  // Si admin, on fetch tout. Sinon, seulement les actifs
  const whereCl = isAdmin ? {} : { isActive: true };

  const guides = await db.optimizedGuide.findMany({
    where: whereCl,
    orderBy: { createdAt: "asc" },
  });

  return { success: true, guides };
}

/**
 * (HUD guide) Liste LÉGÈRE des guides pour le sélecteur de guide.
 * Même auth que getOptimizedGuides (admin = tous, membre = actifs), mais
 * ne sélectionne que les champs nécessaires (pas les steps — payload léger).
 */
export async function getOptimizedGuidesLite(guildId?: string) {
  const session = await auth();
  if (!session?.user?.id) throw new Error("Non authentifié");

  const isGod = await isSuperAdmin();
  let isAdmin = isGod;
  if (!isGod && guildId) {
    const ctx = await getUserContext(guildId);
    isAdmin = ctx.isAdmin;
  }

  const guides = await db.optimizedGuide.findMany({
    where: isAdmin ? {} : { isActive: true },
    select: { id: true, slug: true, name: true, displayMode: true, isActive: true },
    orderBy: { createdAt: "asc" },
  });

  return { success: true, guides };
}

/**
 * Projette les `constraints` lues en **v2** (v1 `combat` → `combats[]`).
 *
 * Pourquoi ici : les `get*GuideDetail` sont la porte d'entrée des 3 surfaces. Sans
 * cette projection, une ligne v1 sauvegardée avant le lot resterait invisible (le
 * rendu ne lit que `combats`) et l'éditeur God la renverrait telle quelle au schéma
 * strict, qui la refuserait. La validation est fail-closed : une forme invalide
 * devient `null` (aucune condition affichée), jamais une écriture silencieuse.
 */
function normalizeGuideConstraints<
  T extends { milestones: Array<{ sequences: Array<{ constraints?: unknown }> }> },
>(guide: T): T {
  for (const milestone of guide.milestones) {
    for (const sequence of milestone.sequences) {
      (sequence as { constraints?: unknown }).constraints = parseRushQuestConstraints(
        sequence.constraints,
      );
    }
  }
  return guide;
}

/**
 * 🌐 Version publique de lecture d'un guide optimisé (0-login, sans guildId ni profil).
 * Lit le catalogue maître sans toucher aux données membres ni écrire en base.
 */
export async function getPublicGuideDetail(slug: string) {
  if (!slug || typeof slug !== "string") {
    return { success: false, error: "Slug invalide" };
  }

  const guide = await db.optimizedGuide.findUnique({
    where: { slug },
    include: {
      milestones: {
        orderBy: { order: "asc" },
        include: {
          sequences: {
            orderBy: { order: "asc" },
            include: { dungeon: true },
          },
          children: { orderBy: [{ position: "asc" }, { order: "asc" }] },
        },
      },
    },
  });

  if (!guide) return { success: false, error: "Guide introuvable" };

  // Resolve all dungeons from dungeonIds for each sequence
  const allDungeonIds = new Set<string>();
  for (const ms of guide.milestones) {
    for (const seq of ms.sequences) {
      if (Array.isArray((seq as any).dungeonIds)) {
        for (const did of (seq as any).dungeonIds) {
          if (did) allDungeonIds.add(did);
        }
      }
    }
  }
  if (allDungeonIds.size > 0) {
    const dungeons = await db.dungeon.findMany({
      where: { id: { in: Array.from(allDungeonIds) } },
      select: { id: true, name: true, bossName: true, imageUrl: true, level: true, isOcreQuest: true },
    });
    const dungeonMap = new Map(dungeons.map((d) => [d.id, d]));
    for (const ms of guide.milestones) {
      for (const seq of ms.sequences) {
        const ids = (seq as any).dungeonIds as string[] | undefined;
        // Un donjon peut être OPTIONNEL (`dungeonOptionalIds`) : la surface doit le
        // savoir, sinon elle verrouille une quête avec un donjon facultatif.
        const optionalIds = new Set(((seq as any).dungeonOptionalIds as string[] | undefined) ?? []);
        if (ids && ids.length > 0) {
          (seq as any).dungeons = ids
            .map((id) => dungeonMap.get(id))
            .filter(Boolean)
            .map((d) => ({ ...d, isOptional: optionalIds.has(d!.id) }));
        }
      }
    }
  }

  return { success: true, guide: normalizeGuideConstraints(guide) };
}

export async function getOptimizedGuideDetail(slug: string, guildId: string, altPseudo?: string) {

  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");

  if (!ctx.profileId) return { success: false, error: "Profile non trouvé" };

  // Use characterSlot to distinguish main vs. alt character progress
  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  const guide = await db.optimizedGuide.findUnique({
    where: { slug },
    include: {
      milestones: {
        orderBy: { order: "asc" },
        include: {
          sequences: {
            orderBy: { order: "asc" },
            include: { dungeon: true }
          },
          children: { orderBy: [{ position: "asc" }, { order: "asc" }] },
          playerProgress: profileId
            ? { where: { profileId, characterSlot } }
            : { where: { profileId: "__NONE__" } },
        }
      }
    },
  });

  if (!guide) return { success: false, error: "Guide introuvable" };

  // Resolve all dungeons from dungeonIds for each sequence
  const allDungeonIds = new Set<string>();
  for (const ms of guide.milestones) {
    for (const seq of ms.sequences) {
      if (Array.isArray((seq as any).dungeonIds)) {
        for (const did of (seq as any).dungeonIds) {
          if (did) allDungeonIds.add(did);
        }
      }
    }
  }
  if (allDungeonIds.size > 0) {
    const dungeons = await db.dungeon.findMany({
      where: { id: { in: Array.from(allDungeonIds) } },
      select: { id: true, name: true, bossName: true, imageUrl: true, level: true, isOcreQuest: true }
    });
    const dungeonMap = new Map(dungeons.map(d => [d.id, d]));
    for (const ms of guide.milestones) {
      for (const seq of ms.sequences) {
        const ids = (seq as any).dungeonIds as string[] | undefined;
        // Idem côté dashboard : le drapeau « optionnel » voyage avec le donjon.
        const optionalIds = new Set(((seq as any).dungeonOptionalIds as string[] | undefined) ?? []);
        if (ids && ids.length > 0) {
          (seq as any).dungeons = ids
            .map(id => dungeonMap.get(id))
            .filter(Boolean)
            .map(d => ({ ...d, isOptional: optionalIds.has(d!.id) }));
        }
      }
    }
  }

  // ── Normalisation Rush : exposer `completedStepIds` & `bookmarkedSeqId` (seq-id) ──
  // Le module Rush raisonne par `seq.id` ; la base stocke `completedSteps` / `currentStep`
  // (seq-ids pour Rush ; step-keys Ganymède `GPx-N` pour le legacy/Duffus). On projette
  // une vue seq-id sur `playerProgress[0]` pour que l'overlay et le dashboard lisent
  // correctement l'état coché / repère (sinon `completedStepIds` était `undefined`).
  // Règle PARTAGÉE : `info_sequence` (conseil) et `sequence_banner` (combat) ne sont pas
  // des étapes — jamais comptées dans l'achèvement d'un bloc (22/11/2026).
  const isInfoSeqLocal = (seq: any) =>
    Array.isArray(seq?.activityTags) && (seq.activityTags as any[]).some((t: any) => isRushSequenceBannerMarker(t));

  for (const ms of guide.milestones) {
    const stepKeyToSeq = new Map<string, string>();
    const seqIdSet = new Set<string>();
    for (const seq of ms.sequences || []) {
      seqIdSet.add(seq.id);
      for (const key of buildMilestoneStepKeys([seq])) {
        if (!stepKeyToSeq.has(key)) stepKeyToSeq.set(key, seq.id);
      }
    }
    const resolveSeqId = (raw: unknown): string | null => {
      if (raw == null) return null;
      const key = String(raw);
      const id = key.startsWith("seq:") ? key.slice(4) : (stepKeyToSeq.get(key) ?? key);
      return seqIdSet.has(id) ? id : null;
    };
    for (const pp of (ms as any).playerProgress || []) {
      const resolvedSteps: string[] = [];
      const completed = Array.isArray((pp as any).completedSteps) ? (pp as any).completedSteps : [];
      for (const c of completed) {
        const id = resolveSeqId(c);
        if (!id) continue;
        const seq = (ms.sequences || []).find((s: any) => s.id === id);
        if (seq && !isInfoSeqLocal(seq)) resolvedSteps.push(id);
      }
      (pp as any).completedStepIds = [...new Set(resolvedSteps)];
      (pp as any).bookmarkedSeqId = resolveSeqId((pp as any).currentStep);
    }
  }

  return { success: true, guide: normalizeGuideConstraints(guide), resolvedProfileId: profileId };
}

/**
 * (Admin) Créer ou mettre à jour un guide.
 */
export async function upsertOptimizedGuide(
  guildId: string | undefined,
  data: {
    id?: string;
    slug: string;
    name: string;
    description?: string;
    imageUrl?: string;
    isActive: boolean;
    steps: {
      id?: string;
      order: number;
      title: string;
      description?: string;
      questIds: string[];
      objectives?: any[];
      customTasks?: any;
    }[];
  }
) {
  const isGod = await isSuperAdmin();
  if (!isGod) {
    if (!guildId) throw new Error("Guild ID requis");
    const ctx = await getUserContext(guildId);
    if (!ctx.isAdmin) throw new Error("Droits administrateur requis");
  }

  const { id, steps, ...guideData } = data;

  if (id) {
    // Update
    const guide = await db.optimizedGuide.update({
      where: { id },
      data: guideData,
    });

    // Delete existing steps completely (it's simpler to rebuild)
    await db.optimizedGuideStep.deleteMany({
      where: { guideId: id },
    });

    // Create steps
    if (steps && steps.length > 0) {
      await db.optimizedGuideStep.createMany({
        data: steps.map((s) => ({
          ...s,
          id: undefined, 
          guideId: id,
          // Migration logic: if objectives is missing but questIds exists, convert it
          objectives: s.objectives || (s.questIds ? s.questIds.map(qid => ({ type: 'QUEST', id: qid })) : []),
          customTasks: s.customTasks || []
        })),
      });
    }

    revalidatePath(`/god/dofus-guides`);
    if (guildId) revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${guideData.slug}`);
    return { success: true, guide };
  } else {
    // Create
    const guide = await db.optimizedGuide.create({
      data: {
        ...guideData,
        steps: {
          create: steps.map((s) => ({ 
            ...s, 
            id: undefined,
            objectives: s.objectives || (s.questIds ? s.questIds.map(qid => ({ type: 'QUEST', id: qid })) : []),
            customTasks: s.customTasks || []
          })),
        },
      },
    });

    revalidatePath(`/god/dofus-guides`);
    return { success: true, guide };
  }
}

/**
 * (Admin) Supprimer un guide.
 */
export async function deleteOptimizedGuide(guildId: string | undefined, guideId: string) {
  const isGod = await isSuperAdmin();
  if (!isGod) {
      if (!guildId) throw new Error("Guild ID requis");
      const ctx = await getUserContext(guildId);
      if (!ctx.isAdmin) throw new Error("Droits administrateur requis");
  }

  await db.optimizedGuide.delete({
    where: { id: guideId },
  });

  revalidatePath(`/god/dofus-guides`);
  return { success: true };
}

/**
 * Résultat agrégé de la progression d'une guilde sur un guide (Phase I + cache Redis P0).
 * `allProgress`/`uniqueGuildMembers`/`presenceMap` absents quand `success=false`.
 */
export type GuildGuideProgressResult = {
  success: boolean;
  allProgress?: GuideProgressRow[];
  uniqueGuildMembers?: GuideProgressMember[];
  presenceMap?: GuidePresenceMap;
  error?: string;
};

/**
 * Calcule à quelle étape de la route se trouve chaque membre de la guilde.
 * Basé sur les PlayerGuideProgress.
 */
export async function getGuildOptimizedGuideProgress(slug: string, guildId: string): Promise<GuildGuideProgressResult> {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");

  const guide = await db.optimizedGuide.findUnique({
    where: { slug },
    select: {
      id: true,
      milestones: { select: { id: true, order: true }, orderBy: { order: "asc" } },
    },
  });

  if (!guide) return { success: false, error: "Guide introuvable" };

  // Phase I — Agrégation serveur (AUDIT-MILITAIRE §2.1) : select chirurgical au lieu
  // du `include profile { include user }` qui sérialisait profil + user complets
  // (5 000 à 15 000 lignes) vers le client. On renvoie uniquement :
  //   - allProgress        : lignes allégées (shape client inchangée) ;
  //   - uniqueGuildMembers : membres agrégés par profileId ;
  //   - presenceMap        : carte milestoneId → membres présents.
  // Cache Redis court (multi-guilde × centaines d'utilisateurs) : l'agrégat complet
  // n'est recalculé qu'une fois toutes les ~3s par (guildId, slug), au lieu d'un
  // findMany de TOUTES les progressions de la guilde à chaque page view (P0).
  return getCachedGuideProgress(guildId, slug, async () => {
    const rawRows = await db.playerGuideProgress.findMany({
      where: {
        milestone: { guideId: guide.id },
        profile: { guild: { discordGuildId: guildId } }
      },
      select: {
        profileId: true,
        milestoneId: true,
        characterSlot: true,
        isCompleted: true,
        completedSteps: true,
        currentStep: true,
        profile: {
          select: {
            pseudoDofus: true,
            classe: true,
            alignment: true,
            alignmentOrder: true,
            alignmentLevel: true,
            altPseudos: true,
            userId: true,
            user: { select: { name: true, image: true } },
          },
        },
      },
    });

    const allProgress = buildGuildProgressRows(rawRows);
    const uniqueGuildMembers = buildUniqueGuildMembers(allProgress, guide.milestones);
    const presenceMap = buildPresenceMap(uniqueGuildMembers);

    return { success: true, allProgress, uniqueGuildMembers, presenceMap };
  });
}

/**
 * Récupère la progression d'UN membre sur TOUS les guides actifs de la guilde.
 * Utilisé pour le modal de détail membre dans la Progression Commune.
 */
export async function getMemberAllGuidesProgress(profileId: string, guildId: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");

  const guides = await db.optimizedGuide.findMany({
    where: { isActive: true },
    select: {
      id: true,
      slug: true,
      name: true,
      milestones: {
        select: {
          id: true,
          title: true,
          order: true,
          accentColor: true,
          playerProgress: {
            where: { profileId },
            select: { isCompleted: true, milestoneId: true },
          },
        },
        orderBy: { order: "asc" },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const guideProgress = guides.map((guide) => {
    const total = guide.milestones.length;
    const completedIds = new Set(
      guide.milestones
        .filter((m) => m.playerProgress.some((p) => p.isCompleted))
        .map((m) => m.id)
    );
    const completed = completedIds.size;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    const activeMilestone = guide.milestones.find((m) => !completedIds.has(m.id));

    return {
      guideId: guide.id,
      guideSlug: guide.slug,
      guideName: guide.name,
      total,
      completed,
      percent,
      activeMilestone: activeMilestone
        ? { id: activeMilestone.id, title: activeMilestone.title, order: activeMilestone.order }
        : null,
    };
  });

  return { success: true, guideProgress };
}

/**
 * **Cohérence de progression (23/11/2026)** — chargement et écriture du plan de
 * cascade de prérequis + coche des donjons. Les règles pures vivent dans
 * `src/lib/rush-prereq-cascade.ts` et `src/lib/rush-block-dungeons.ts` ; ce bloc ne
 * fait que lire la base et appliquer le plan, dans l'ordre auth → plan → transaction.
 */
type CompletionSequence = {
  id: string;
  subGuideName: string;
  subGuideRef: string;
  order: number;
  activityTags: unknown;
  questDbIds: number[];
  alignReq: string | null;
  alignOrderCode: string | null;
  alignLevelReq: number | null;
  dungeonId: string | null;
  dungeonIds: string[];
  dungeonOptionalIds: string[];
  dungeon: { id: string; name: string; slug: string | null; bossName: string | null } | null;
};

type CompletionMilestone = {
  id: string;
  type: string;
  sequences: CompletionSequence[];
};

type CompletionGuide = {
  id: string;
  slug: string;
  milestones: CompletionMilestone[];
};

type ProgressSnapshot = {
  completed: Set<string>;
  completedMilestoneIds: Set<string>;
  byMilestone: Map<
    string,
    { isCompleted: boolean; completedAt: Date | null; completedSteps: string[] }
  >;
  doneDungeonKeys: Set<string>;
};

async function loadCompletionGuide(guideId: string): Promise<CompletionGuide> {
  const guide = await db.optimizedGuide.findUnique({
    where: { id: guideId },
    select: {
      id: true,
      slug: true,
      milestones: {
        select: {
          id: true,
          type: true,
          sequences: {
            select: {
              id: true,
              subGuideName: true,
              subGuideRef: true,
              order: true,
              activityTags: true,
              questDbIds: true,
              alignReq: true,
              alignOrderCode: true,
              alignLevelReq: true,
              dungeonId: true,
              dungeonIds: true,
              dungeonOptionalIds: true,
              dungeon: { select: { id: true, name: true, slug: true, bossName: true } },
            },
          },
        },
      },
    },
  });
  if (!guide) throw new Error("Guide introuvable");
  return guide as CompletionGuide;
}

async function loadProgressSnapshot(
  profileId: string,
  characterSlot: string,
  guideId: string
): Promise<ProgressSnapshot> {
  const [rows, dungeonRows] = await Promise.all([
    db.playerGuideProgress.findMany({
      where: { profileId, characterSlot, milestone: { guideId } },
      select: { milestoneId: true, isCompleted: true, completedAt: true, completedSteps: true },
    }),
    db.playerGuideDungeonState.findMany({
      where: { profileId, guideId, characterSlot },
      select: { dungeonKey: true, state: true },
    }),
  ]);

  const completed = new Set<string>();
  const completedMilestoneIds = new Set<string>();
  const byMilestone: ProgressSnapshot["byMilestone"] = new Map();
  for (const row of rows) {
    const steps = Array.isArray(row.completedSteps) ? (row.completedSteps as string[]) : [];
    for (const id of steps) completed.add(id);
    if (row.isCompleted) completedMilestoneIds.add(row.milestoneId);
    byMilestone.set(row.milestoneId, {
      isCompleted: row.isCompleted,
      completedAt: row.completedAt,
      completedSteps: steps,
    });
  }

  return {
    completed,
    completedMilestoneIds,
    byMilestone,
    doneDungeonKeys: new Set(
      dungeonRows.filter((row) => row.state === "DONE").map((row) => row.dungeonKey)
    ),
  };
}

function isInfoSequenceRow(sequence: { activityTags: unknown }): boolean {
  return (
    Array.isArray(sequence.activityTags) &&
    sequence.activityTags.some((tag) => isRushSequenceBannerMarker(tag))
  );
}

function contentSequenceIds(milestone: CompletionMilestone): string[] {
  return milestone.sequences.filter((sequence) => !isInfoSequenceRow(sequence)).map((sequence) => sequence.id);
}

function cascadeMilestones(guide: CompletionGuide): RushCascadeMilestone[] {
  return guide.milestones.map((milestone) => ({
    id: milestone.id,
    type: milestone.type,
    sequences: milestone.sequences.map((sequence) => ({
      id: sequence.id,
      subGuideName: sequence.subGuideName,
      subGuideRef: sequence.subGuideRef,
      activityTags: sequence.activityTags as never,
      questDbIds: sequence.questDbIds,
      alignReq: sequence.alignReq,
      alignOrderCode: sequence.alignOrderCode,
      alignLevelReq: sequence.alignLevelReq,
    })),
  }));
}

async function loadDungeonSequences(
  guide: CompletionGuide
): Promise<Map<string, RushBlockDungeonSequence>> {
  const allIds = new Set<string>();
  for (const milestone of guide.milestones) {
    for (const sequence of milestone.sequences) {
      if (sequence.dungeonId) allIds.add(sequence.dungeonId);
      for (const id of sequence.dungeonIds) allIds.add(id);
    }
  }
  const dungeons = allIds.size
    ? await db.dungeon.findMany({
        where: { id: { in: [...allIds] } },
        select: { id: true, name: true, slug: true, bossName: true },
      })
    : [];
  const byId = new Map(dungeons.map((dungeon) => [dungeon.id, dungeon]));
  const out = new Map<string, RushBlockDungeonSequence>();

  for (const milestone of guide.milestones) {
    for (const sequence of milestone.sequences) {
      const optional = new Set(sequence.dungeonOptionalIds);
      const refs: Array<{
        id: string;
        name: string;
        slug: string | null;
        bossName: string | null;
        isOptional: boolean;
      }> = [];
      for (const id of sequence.dungeonIds) {
        const dungeon = byId.get(id);
        if (dungeon) refs.push({ ...dungeon, isOptional: optional.has(id) });
      }
      if (sequence.dungeon && !refs.some((ref) => ref.id === sequence.dungeon?.id)) {
        refs.unshift({ ...sequence.dungeon, isOptional: optional.has(sequence.dungeon.id) });
      }
      out.set(sequence.id, {
        id: sequence.id,
        sequence: {
          dungeons: refs,
          activityTags: Array.isArray(sequence.activityTags) ? sequence.activityTags : [],
        } as unknown as RushSequence,
      });
    }
  }
  return out;
}

/** Écrit les prérequis ajoutés, bloc par bloc, et recalcule leur complétude. */
async function applyCascadeProgress(input: {
  guide: CompletionGuide;
  snapshot: ProgressSnapshot;
  added: readonly string[];
  targetMilestoneId: string;
  profileId: string;
  characterSlot: string;
}): Promise<void> {
  const byMilestone = new Map<string, string[]>();
  for (const sequenceId of input.added) {
    const owner = input.guide.milestones.find((milestone) =>
      milestone.sequences.some((sequence) => sequence.id === sequenceId)
    );
    if (!owner || owner.id === input.targetMilestoneId) continue;
    const list = byMilestone.get(owner.id) ?? [];
    list.push(sequenceId);
    byMilestone.set(owner.id, list);
  }

  for (const [milestoneId, added] of byMilestone) {
    const milestone = input.guide.milestones.find((entry) => entry.id === milestoneId);
    if (!milestone) continue;
    const previous = input.snapshot.byMilestone.get(milestoneId);
    const steps = [...new Set([...(previous?.completedSteps ?? []), ...added])];
    const contentIds = contentSequenceIds(milestone);
    const allDone = contentIds.length > 0 && contentIds.every((id) => steps.includes(id));
    const isCompleted = (previous?.isCompleted ?? false) || allDone;
    const completedAt = isCompleted ? (previous?.completedAt ?? new Date()) : null;

    await db.playerGuideProgress.upsert({
      where: {
        profileId_milestoneId_characterSlot: {
          profileId: input.profileId,
          milestoneId,
          characterSlot: input.characterSlot,
        },
      },
      update: { completedSteps: steps, isCompleted, completedAt },
      create: {
        profileId: input.profileId,
        milestoneId,
        characterSlot: input.characterSlot,
        completedSteps: steps,
        isCompleted,
        completedAt,
      },
    });
  }
}

/** Coche les donjons requis du bloc (une alternative par groupe « au choix »). */
async function applyDungeonChecks(input: {
  checks: ReadonlyArray<{ sequenceId: string; dungeonKey: string }>;
  guideId: string;
  profileId: string;
  characterSlot: string;
}): Promise<void> {
  if (input.checks.length === 0) return;
  // Un bloc = quelques donjons ; « tout valider » peut en cocher ~173. On découpe en
  // lots de 50 pour rester sous le délai d'une transaction (même règle que la synchro
  // des positions). **Lot par createMany + updateMany** (mesure 26/11/2026) : l'ancien
  // `upsert` par donjon faisait 12 à 173 requêtes (Sentry 37, transaction 668 ms).
  for (let index = 0; index < input.checks.length; index += 50) {
    const chunk = input.checks.slice(index, index + 50);
    await db.$transaction([
      db.playerGuideDungeonState.createMany({
        data: chunk.map((check) => ({
          profileId: input.profileId,
          guideId: input.guideId,
          sequenceId: check.sequenceId,
          dungeonKey: check.dungeonKey,
          characterSlot: input.characterSlot,
          state: "DONE",
        })),
        skipDuplicates: true,
      }),
      db.playerGuideDungeonState.updateMany({
        where: {
          profileId: input.profileId,
          guideId: input.guideId,
          characterSlot: input.characterSlot,
          OR: chunk.map((check) => ({
            sequenceId: check.sequenceId,
            dungeonKey: check.dungeonKey,
          })),
        },
        data: { state: "DONE" },
      }),
    ]);
  }
}

/** Retire les prérequis qui n'étaient impliqués que par le bloc dévalidé/reset. */
async function removeCascadeProgress(input: {
  guide: CompletionGuide;
  snapshot: ProgressSnapshot;
  removedMilestoneId: string;
  profileId: string;
  characterSlot: string;
}): Promise<string[]> {
  const plan = planPrerequisiteRemoval({
    milestones: cascadeMilestones(input.guide),
    completed: input.snapshot.completed,
    completedMilestoneIds: input.snapshot.completedMilestoneIds,
    removedMilestoneId: input.removedMilestoneId,
  });
  if (plan.remove.length === 0) return [];

  // Les donjons cochés par la cascade pour ces prérequis ne restent pas derrière eux.
  await db.playerGuideDungeonState.deleteMany({
    where: {
      profileId: input.profileId,
      guideId: input.guide.id,
      characterSlot: input.characterSlot,
      sequenceId: { in: plan.remove },
    },
  });

  const removed = new Set(plan.remove);
  const byMilestone = new Map<string, string[]>();
  for (const sequenceId of plan.remove) {
    const owner = input.guide.milestones.find((milestone) =>
      milestone.sequences.some((sequence) => sequence.id === sequenceId)
    );
    if (!owner) continue;
    const list = byMilestone.get(owner.id) ?? [];
    list.push(sequenceId);
    byMilestone.set(owner.id, list);
  }

  for (const [milestoneId, ids] of byMilestone) {
    const previous = input.snapshot.byMilestone.get(milestoneId);
    if (!previous) continue;
    const steps = previous.completedSteps.filter((id) => !removed.has(id));
    if (steps.length === 0) {
      await db.playerGuideProgress.deleteMany({
        where: {
          profileId: input.profileId,
          milestoneId,
          characterSlot: input.characterSlot,
        },
      });
      continue;
    }
    const milestone = input.guide.milestones.find((entry) => entry.id === milestoneId);
    const contentIds = milestone ? contentSequenceIds(milestone) : [];
    const isCompleted = contentIds.length > 0 && contentIds.every((id) => steps.includes(id));
    await db.playerGuideProgress.update({
      where: {
        profileId_milestoneId_characterSlot: {
          profileId: input.profileId,
          milestoneId,
          characterSlot: input.characterSlot,
        },
      },
      data: {
        completedSteps: steps,
        isCompleted,
        completedAt: isCompleted ? previous.completedAt : null,
      },
    });
  }

  return plan.remove;
}

/**
 * Marquer un milestone comme terminé/non terminé pour l'utilisateur courant.
 */
export async function toggleMilestoneProgress(
  guildId: string,
  milestoneId: string,
  isCompleted: boolean,
  altPseudo?: string,
  scopeSeqIds?: string[]
) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 30 toggle/min par membre.
  const { success: rateOk } = await rateLimit(`guide-toggle:${ctx.profileId}`, 30, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const target = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: { id: true, title: true, guide: { select: { id: true } } },
  });
  if (!target) throw new Error("Jalon introuvable");

  const guide = await loadCompletionGuide(target.guide.id);
  const targetMilestone = guide.milestones.find((milestone) => milestone.id === milestoneId);
  if (!targetMilestone) throw new Error("Jalon introuvable");

  const snapshot = await loadProgressSnapshot(profileId, characterSlot, guide.id);
  const dungeonSequences = await loadDungeonSequences(guide);
  const targetContentIds = targetMilestone.sequences
    .filter((sequence) => !isInfoSequenceRow(sequence))
    .map((sequence) => sequence.id);
  // Périmètre : la route visible (camp / Ordre) ou tout le bloc. Le serveur ne fait
  // jamais confiance au client pour sortir du bloc : les ids sont filtrés ci-dessous.
  const requestedScope = Array.isArray(scopeSeqIds)
    ? new Set(scopeSeqIds.filter((id): id is string => typeof id === "string").slice(0, 500))
    : null;
  const targetIds = requestedScope
    ? targetContentIds.filter((id) => requestedScope.has(id))
    : targetContentIds;
  const targetIdSet = new Set(targetIds);
  const previous = snapshot.byMilestone.get(milestoneId);
  const previousSteps = previous?.completedSteps ?? [];
  const wasFullCompleted = previous?.isCompleted ?? false;
  // Une étape à variantes exclusives ne valide qu'UNE variante : cocher le bloc ne
  // doit pas inscrire les trois ids (elles apparaîtraient toutes validées, et
  // l'exclusivité ne voudrait plus rien dire). Le choix déjà posé est conservé.
  const targetContentSeqs = targetMilestone.sequences.filter((sequence) => !isInfoSequenceRow(sequence));
  const checkIds = isCompleted
    ? choiceRepresentatives(targetContentSeqs, targetIds, previousSteps)
    : targetIds;
  const checkIdSet = new Set(checkIds);

  // ── Validation d'un BLOC : AUCUN verrou de donjon ni de prérequis ───────────
  // Décision user du 20/11/2026 : un membre déjà en cours sur Sylvestre ne doit pas
  // recocher 500+ quêtes à la main parce qu'un donjon n'est pas coché. Le bloc est un
  // geste de **confort** : il valide tout, et la dévalidation reste toujours possible.
  // Décision du 23/11/2026 : il reste **cohérent** — cascade montante des prérequis
  // et coche des donjons requis, sans jamais refuser le geste.
  // Décision du 24/11/2026 : le périmètre est la **route** (camp / Ordre) ; les
  // séquences des autres Ordres ne sont ni cochées ni cascadées.
  // Les gardes restent **fail-closed** sur la validation quête par quête
  // (`setRushSequenceProgress`) — c'est là que le verrou de donjon et de prérequis
  // protège réellement la progression.

  const cascade = isCompleted
    ? planPrerequisiteCascade({
        milestones: cascadeMilestones(guide),
        completed: snapshot.completed,
        targetMilestoneId: milestoneId,
        targetSequenceIds: checkIds,
      })
    : null;

  // La coche de donjons couvre le périmètre **et** les prérequis que la cascade vient
  // de valider : sans eux, un prérequis coché resterait « fait » avec un donjon manquant.
  const scopeSequences = targetMilestone.sequences.filter((sequence) =>
    (isCompleted ? checkIdSet : targetIdSet).has(sequence.id)
  );
  const dungeonSequenceIds = new Set([...checkIds, ...(cascade?.added ?? [])]);
  const dungeonSequenceList = [...dungeonSequenceIds]
    .map((sequenceId) => dungeonSequences.get(sequenceId))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  const dungeonChecks = isCompleted
    ? planRequiredDungeonChecks(dungeonSequenceList, snapshot.doneDungeonKeys)
    : [];

  const nextSteps = isCompleted
    ? [...new Set([...previousSteps, ...checkIds])]
    : previousSteps.filter((id) => !targetIdSet.has(id));
  const nextStepSet = new Set(nextSteps);
  // `isCompleted` stocké = **tout le bloc** (toutes les branches), une étape à
  // variantes exclusives comptant pour une. La route se déduit côté client à partir
  // de `completedSteps` et de ses séquences visibles.
  const fullCounts = stepCounts(targetContentSeqs, nextStepSet);
  const fullCompleted = fullCounts.total > 0 && fullCounts.done === fullCounts.total;

  const progress = await db.playerGuideProgress.upsert({
    where: {
      profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot }
    },
    update: {
      isCompleted: fullCompleted,
      completedAt: fullCompleted ? (previous?.completedAt ?? new Date()) : null,
      completedSteps: nextSteps,
    },
    create: {
      profileId,
      milestoneId,
      characterSlot,
      isCompleted: fullCompleted,
      completedAt: fullCompleted ? new Date() : null,
      completedSteps: nextSteps,
    }
  });

  let removedPrerequisites: string[] = [];
  if (cascade) {
    await applyCascadeProgress({
      guide,
      snapshot,
      added: cascade.added,
      targetMilestoneId: milestoneId,
      profileId,
      characterSlot,
    });
    await applyDungeonChecks({
      checks: dungeonChecks,
      guideId: guide.id,
      profileId,
      characterSlot,
    });
  } else if (!requestedScope) {
    // Dévalidation **du bloc entier** : on retire les prérequis que la cascade avait
    // ajoutés et qui ne sont plus impliqués. Une dévalidation **de périmètre** ne
    // touche pas aux prérequis des autres branches (le reset du bloc s'en charge).
    removedPrerequisites = await removeCascadeProgress({
      guide,
      snapshot,
      removedMilestoneId: milestoneId,
      profileId,
      characterSlot,
    });
  }

  // ── Ressources : valider/dévalider un BLOC coche/décoche toutes ses ressources ──
  // Même règle que `setRushSequenceProgress` : valider override les coches,
  // invalider les remet à zéro. Échec non bloquant : la progression prime.
  // Les prérequis cochés par la cascade sont traités comme des quêtes validées :
  // leurs ressources sont donc cochées aussi.
  try {
    const resourceKeys = new Set<string>();
    const resourceSequences = isCompleted
      ? [
          ...scopeSequences,
          ...guide.milestones
            .flatMap((milestone) => milestone.sequences)
            .filter((sequence) => cascade?.added.includes(sequence.id)),
        ]
      : scopeSequences;
    for (const sequence of resourceSequences) {
      for (const key of resourceKeysForTags(sequence.activityTags as never)) resourceKeys.add(key);
    }
    if (resourceKeys.size > 0) {
      if (isCompleted) {
        await db.playerGuideResourceCheck.createMany({
          data: [...resourceKeys].map((resourceKey) => ({
            profileId,
            guideId: guide.id,
            characterSlot,
            resourceKey,
          })),
          skipDuplicates: true,
        });
      } else {
        await db.playerGuideResourceCheck.deleteMany({
          where: { profileId, characterSlot, resourceKey: { in: [...resourceKeys] } },
        });
      }
    }
  } catch (e) {
    logger.error("[toggleMilestoneProgress] coches de ressources échouées (non bloquant)", { error: e });
  }

  // Temps réel (Phase E) : broadcast « jalon complété » — fail-closed, non bloquant.
  // Seul un bloc **entier** est annoncé à la guilde ; une validation de route partielle
  // reste un geste personnel (le client affiche son toast).
  if (isCompleted && fullCompleted && !wasFullCompleted) {
    await publishGuideEvent(guildId, guide.slug, {
      type: "milestone:completed",
      profileId,
      userName: ctx.name || "Membre",
      milestoneId,
      milestoneTitle: target.title || "Jalon",
    });
  }

  revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${guide.slug}`);
  await invalidateGuideProgressCache(guildId, guide.slug);
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true, progress, dungeonChecks, removedPrerequisites };
}

/**
 * Réinitialise la progression d'un milestone (étapes + validation + marque-page).
 */
export async function resetMilestoneProgress(guildId: string, milestoneId: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 15 reset jalon/min par membre.
  const { success: rateOk } = await rateLimit(`guide-reset-ms:${ctx.profileId}`, 15, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const milestone = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: {
      id: true,
      guide: { select: { id: true, slug: true } },
      sequences: { select: { id: true, activityTags: true } },
    },
  });
  if (!milestone) throw new Error("Jalon introuvable");

  const guide = await loadCompletionGuide(milestone.guide.id);
  const snapshot = await loadProgressSnapshot(profileId, characterSlot, guide.id);

  // Le reset est un retrait : les prérequis que la cascade avait cochés pour ce bloc
  // et qui ne sont plus impliqués par aucun autre bloc validé sont retirés.
  await removeCascadeProgress({
    guide,
    snapshot,
    removedMilestoneId: milestoneId,
    profileId,
    characterSlot,
  });

  // Delete the progress record entirely (cleaner than zeroing out)
  await db.playerGuideProgress.deleteMany({
    where: { profileId, milestoneId, characterSlot }
  });

  // Un reset de bloc efface aussi les coches de donjons de ses quêtes.
  const sequenceIds = milestone.sequences.map((sequence) => sequence.id);
  if (sequenceIds.length > 0) {
    await db.playerGuideDungeonState.deleteMany({
      where: {
        profileId,
        guideId: guide.id,
        characterSlot,
        sequenceId: { in: sequenceIds },
      },
    });
  }

  // Réinitialiser un bloc décoche aussi les ressources de ses quêtes (même règle
  // qu'une invalidation de quête).
  try {
    const resourceKeys = new Set<string>();
    for (const seq of milestone.sequences) {
      for (const key of resourceKeysForTags(seq.activityTags as never)) resourceKeys.add(key);
    }
    if (resourceKeys.size > 0) {
      await db.playerGuideResourceCheck.deleteMany({
        where: { profileId, characterSlot, resourceKey: { in: [...resourceKeys] } },
      });
    }
  } catch (e) {
    logger.error("[resetMilestoneProgress] reset des coches de ressources échoué (non bloquant)", { error: e });
  }

  revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide.slug}`);
  await invalidateGuideProgressCache(guildId, milestone.guide.slug);
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true };
}

/**
 * Réinitialise toute la progression d'un guide pour l'utilisateur courant.
 */
export async function resetGuideProgress(guildId: string, guideId: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  /**
   * Profils **hérités** du même compte (mesure bêta du 25/11/2026) : une ancienne ligne
   * `UserProfile` peut garder la progression du guide. Le reset doit laver **tous** les
   * profils du compte dans cette guilde, sinon les cartes Dofus restent à 100 % alors que
   * le profil courant est à 0. Aucun autre membre n'est touché : le filtre est `userId`.
   */
  const accountProfileIds = ctx.id
    ? (
        await db.userProfile.findMany({
          where: { userId: ctx.id, guild: { discordGuildId: guildId } },
          select: { id: true },
        })
      ).map((profile) => profile.id)
    : [];
  const scopedProfileIds = [...new Set([profileId, ...accountProfileIds])];

  // 🛡️ RATE LIMIT (P0) : 5 reset guide/min par membre.
  const { success: rateOk } = await rateLimit(`guide-reset-guide:${ctx.profileId}`, 5, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  // Fetch all milestone IDs for this guide
  const milestones = await db.guideMilestone.findMany({
    where: { guideId },
    select: { id: true }
  });
  const milestoneIds = milestones.map(m => m.id);

  if (milestoneIds.length > 0) {
    await db.playerGuideProgress.deleteMany({
      where: { profileId: { in: scopedProfileIds }, characterSlot, milestoneId: { in: milestoneIds } }
    });
  }
  // Une remise à zéro du guide efface aussi les coches de ressources du personnage.
  await db.playerGuideResourceCheck.deleteMany({
    where: { profileId: { in: scopedProfileIds }, guideId, characterSlot }
  });
  // … et ses coches de donjons (décision du 23/11/2026 : le reset est complet).
  await db.playerGuideDungeonState.deleteMany({
    where: { profileId: { in: scopedProfileIds }, guideId, characterSlot }
  });

  // Also look up guide slug for cache invalidation
  const guide = await db.optimizedGuide.findUnique({
    where: { id: guideId },
    select: { slug: true }
  });
  if (guide?.slug) {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${guide.slug}`);
    await invalidateGuideProgressCache(guildId, guide.slug);
  }
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true };
}

/**
 * Valide TOUT le guide d'un coup pour l'utilisateur courant :
 * marque chaque milestone comme complété (isCompleted + completedSteps = toutes ses séquences).
 * Miroir de `resetGuideProgress` — même auth/guild isolation, aucun autre comportement modifié.
 */
export async function completeGuideProgress(guildId: string, guideId: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 5 completions guide/min par membre.
  const { success: rateOk } = await rateLimit(`guide-complete:${ctx.profileId}`, 5, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  // Fetch all milestones with their sequences (et les champs donjon) pour ce guide.
  const guide = await loadCompletionGuide(guideId);
  const milestones = guide.milestones;

  // Upsert each milestone as completed (batched in a single transaction)
  await db.$transaction(
    milestones.map((m) =>
      db.playerGuideProgress.upsert({
        where: {
          profileId_milestoneId_characterSlot: { profileId, milestoneId: m.id, characterSlot }
        },
        update: {
          isCompleted: true,
          completedAt: new Date(),
          completedSteps: m.sequences.map((s) => s.id)
        },
        create: {
          profileId,
          milestoneId: m.id,
          characterSlot,
          isCompleted: true,
          completedAt: new Date(),
          completedSteps: m.sequences.map((s) => s.id)
        }
      })
    )
  );

  // « Tout valider » coche aussi toutes les ressources du guide (même règle qu'une
  // quête validée : la préparation est acquise).
  try {
    const resourceKeys = new Set<string>();
    for (const m of milestones) {
      for (const seq of m.sequences) {
        for (const key of resourceKeysForTags((seq as any).activityTags)) resourceKeys.add(key);
      }
    }
    if (resourceKeys.size > 0) {
      await db.playerGuideResourceCheck.createMany({
        data: [...resourceKeys].map((resourceKey) => ({ profileId, guideId, characterSlot, resourceKey })),
        skipDuplicates: true,
      });
    }
  } catch (e) {
    logger.error("[completeGuideProgress] coches de ressources échouées (non bloquant)", { error: e });
  }

  // « Tout valider » coche aussi les donjons requis de chaque quête (décision 23/11).
  try {
    const dungeonSequences = await loadDungeonSequences(guide);
    const sequences: RushBlockDungeonSequence[] = [];
    for (const milestone of milestones) {
      for (const sequence of milestone.sequences) {
        const entry = dungeonSequences.get(sequence.id);
        if (entry) sequences.push(entry);
      }
    }
    await applyDungeonChecks({
      checks: planRequiredDungeonChecks(sequences),
      guideId: guide.id,
      profileId,
      characterSlot,
    });
  } catch (e) {
    logger.error("[completeGuideProgress] coches de donjons échouées (non bloquant)", { error: e });
  }

  revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${guide.slug}`);
  await invalidateGuideProgressCache(guildId, guide.slug);
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true };
}

/**
 * Met à jour les étapes individuelles cochées pour un milestone.
 */
export async function updateStepProgress(guildId: string, milestoneId: string, completedSteps: string[], altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 120 validations d'étapes/min par membre.
  const { success: rateOk } = await rateLimit(`guide-step-write:${ctx.profileId}`, 120, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  // Validation + borne des clés d'étapes (anti-payload géant / clés arbitraires).
  // Format attendu `GPx-N` (subGuideRef-numéro). Max 500 clés par appel.
  const STEP_KEY_RE = /^[A-Za-z0-9_]+-\d+$/;
  const validSteps = Array.isArray(completedSteps)
    ? completedSteps
        .filter((k): k is string => typeof k === "string" && k.length <= 64 && STEP_KEY_RE.test(k))
        .slice(0, 500)
    : [];

  const milestone = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: {
      guide: { select: { slug: true } },
      sequences: { select: { id: true, subGuideRef: true, stepFrom: true, stepTo: true, activityTags: true } }
    }
  });

  // Temps réel (Phase E) : on a besoin de l'état précédent pour diffuser
  // uniquement les étapes NOUVELLEMENT cochées (jamais un snapshot complet).
  const existingProgress = await db.playerGuideProgress.findUnique({
    where: { profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot } },
    select: { completedSteps: true }
  });
  const previousKeys = new Set((existingProgress?.completedSteps as string[] | undefined) ?? []);

  // Exclude info_sequence / sequence_banner from completion count (decorative banners)
  const isInfoSeq = (seq: { id: string; activityTags?: any }) =>
    Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => isRushSequenceBannerMarker(t));
  const regularSeqs = milestone?.sequences.filter(s => !isInfoSeq(s)) || [];
  const totalSeqCount = regularSeqs.length;

  // Étapes réelles des sous-guides SANS bornes (stepFrom/stepTo) — nécessaires pour
  // décider si toutes leurs étapes sont cochées (le jalon se complète alors automatiquement).
  const unboundedRefs = [...new Set(regularSeqs.filter(s => !s.stepFrom || !s.stepTo).map(s => s.subGuideRef))];
  const stepsByRef: Record<string, number[]> = {};
  if (unboundedRefs.length > 0) {
    const subGuides = await db.subGuideData.findMany({ where: { guideRef: { in: unboundedRefs } } });
    for (const sg of subGuides) {
      const arr = Array.isArray(sg.steps) ? (sg.steps as unknown[]) : [];
      stepsByRef[sg.guideRef] = arr
        .map((s: any) => s?.stepNumber)
        .filter((n: unknown): n is number => typeof n === "number");
    }
  }

  // Un jalon est COMPLÉTÉ quand toutes les étapes de tous ses sous-guides sont cochées
  // (fix : on comparait des IDs de séquences aux clés des étapes → toujours faux → 0/N).
  const checkedSet = new Set(validSteps);
  const isSeqFullyChecked = (seq: { subGuideRef: string; stepFrom?: number | null; stepTo?: number | null }): boolean => {
    if (seq.stepFrom && seq.stepTo) {
      for (let n = seq.stepFrom; n <= seq.stepTo; n++) {
        if (!checkedSet.has(`${seq.subGuideRef}-${n}`)) return false;
      }
      return true;
    }
    const stepNumbers = stepsByRef[seq.subGuideRef];
    if (!stepNumbers || stepNumbers.length === 0) return false;
    return stepNumbers.every(n => checkedSet.has(`${seq.subGuideRef}-${n}`));
  };
  const isAllCompleted = totalSeqCount > 0 && regularSeqs.every(isSeqFullyChecked);

  const progress = await db.playerGuideProgress.upsert({
    where: {
      profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot }
    },
    update: {
      completedSteps: validSteps,
      isCompleted: isAllCompleted,
      completedAt: isAllCompleted ? new Date() : null
    },
    create: {
      profileId,
      milestoneId,
      characterSlot,
      completedSteps: validSteps,
      isCompleted: isAllCompleted,
      completedAt: isAllCompleted ? new Date() : null
    }
  });

  // Temps réel (Phase E) : diff sur les étapes nouvellement cochées.
  if (milestone?.guide?.slug) {
    const addedByRef = new Map<string, string[]>();
    validSteps.forEach(k => {
      if (previousKeys.has(k)) return;
      const parsed = parseStepKey(k);
      if (!parsed) return;
      const list = addedByRef.get(parsed.subGuideRef) ?? [];
      list.push(k);
      addedByRef.set(parsed.subGuideRef, list);
    });
    for (const [subGuideRef, keys] of addedByRef) {
      if (keys.length === 1) {
        const parsed = parseStepKey(keys[0])!;
        await publishGuideEvent(guildId, milestone.guide.slug, {
          type: "step:validated",
          profileId,
          userName: ctx.name || "Membre",
          userAvatar: ctx.image,
          subGuideRef,
          stepNumber: parsed.stepNumber,
        });
      } else {
        await publishGuideEvent(guildId, milestone.guide.slug, {
          type: "step:validated:batch",
          profileId,
          userName: ctx.name || "Membre",
          subGuideRef,
          count: keys.length,
        });
      }
    }
  }

  if (milestone?.guide?.slug) {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide.slug}`);
    await invalidateGuideProgressCache(guildId, milestone.guide.slug);
  }

  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true, progress, isCompleted: isAllCompleted };
}

/**
 * Met à jour l'étape active/marque-page pour un milestone (J'en suis là).
 */
export async function updateBookmarkedStep(guildId: string, milestoneId: string, stepKey: string | null, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 30 marque-pages/min par membre.
  const { success: rateOk } = await rateLimit(`guide-bookmark:${ctx.profileId}`, 30, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const progress = await db.playerGuideProgress.upsert({
    where: {
      profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot }
    },
    update: {
      currentStep: stepKey 
    },
    create: {
      profileId,
      milestoneId,
      characterSlot,
      currentStep: stepKey,
      isCompleted: false
    }
  });

  const milestone = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: { guide: { select: { slug: true } } }
  });
  // Temps réel (Phase E) : « J'en suis là » positionne le membre sur le jalon
  // (presence:join) ; retirer le marque-page le retire (presence:leave).
  if (milestone?.guide?.slug) {
    if (stepKey) {
      await publishGuideEvent(guildId, milestone.guide.slug, {
        type: "presence:join",
        profileId,
        userName: ctx.name || "Membre",
        userAvatar: ctx.image,
        milestoneId,
      });
    } else {
      await publishGuideEvent(guildId, milestone.guide.slug, {
        type: "presence:leave",
        profileId,
        milestoneId,
      });
    }
  }

  if (milestone?.guide?.slug) {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide.slug}`);
    await invalidateGuideProgressCache(guildId, milestone.guide.slug);
  }

  return { success: true, progress };
}

/**
 * Verrou de PRÉREQUIS (fail-closed) — même règle que les trois surfaces
 * (`isSequenceBlockedByPrereqs`) : une quête dont un prérequis `prereq_text` n'est pas
 * validé ne se coche pas, **même par un appel direct à l'action**.
 *
 * Mesure du 18/11/2026 : « Réponses à tout » se cochait sans « Sous le regard des dieux ».
 * Le client grisait la ligne, mais le serveur écrivait sans vérifier — la règle n'existait
 * qu'à l'écran. Une cible introuvable ne bloque pas (règle historique : pas de verrou à vie).
 */
async function findSequenceBlockedByPrereq(
  guideId: string,
  profileId: string,
  characterSlot: string,
  sequenceIds: string[],
  assumeCompleted: string[] = []
): Promise<{ id: string; name: string } | null> {
  if (!guideId || sequenceIds.length === 0) return null;

  const milestones = await db.guideMilestone.findMany({
    where: { guideId },
    select: {
      id: true,
      type: true,
      chapter: true,
      chapterLabel: true,
      sequences: { select: { id: true, subGuideName: true, subGuideRef: true, activityTags: true } },
    },
  });
  if (milestones.length === 0) return null;

  const progress = await db.playerGuideProgress.findMany({
    where: { profileId, characterSlot, milestone: { guideId } },
    select: { completedSteps: true },
  });
  const completed = new Set<string>(assumeCompleted);
  for (const row of progress) {
    if (Array.isArray(row.completedSteps)) {
      for (const id of row.completedSteps as string[]) completed.add(id);
    }
  }

  const byId = new Map(milestones.flatMap((m) => m.sequences.map((s) => [s.id, s] as const)));
  for (const id of sequenceIds.slice(0, 500)) {
    const sequence = byId.get(id);
    if (!sequence) continue;
    if (isSequenceBlockedByPrereqs(sequence as never, completed, milestones as never)) {
      return { id, name: sequence.subGuideName ?? id };
    }
  }
  return null;
}

/**
 * Verrou de DONJONS (S0-4) — première séquence **nouvellement cochée** dont un donjon
 * **requis** n'est pas marqué « fait » par ce personnage.
 *
 * Les donjons sont une entité globale du guide (`dungeonKey` = id > slug > nom), la coche
 * vit dans `PlayerGuideDungeonState`. Un donjon **optionnel** (`dungeonOptionalIds`),
 * même non coché, ne bloque jamais. La validation **par bloc** bypass ce verrou
 * (décision 20/11) ; la validation **unitaire** le conserve (décision 24/11).
 */
async function findSequenceBlockedByMissingDungeon(
  guideId: string,
  sequenceIds: string[],
  states: RushDungeonStateMap
): Promise<{ id: string; name: string; missing: string[] } | null> {
  if (!guideId || sequenceIds.length === 0) return null;

  const rows = await db.guideSequence.findMany({
    where: { id: { in: sequenceIds.slice(0, 500) }, milestone: { guideId } },
    select: {
      id: true,
      subGuideName: true,
      dungeonId: true,
      dungeonIds: true,
      dungeonOptionalIds: true,
      activityTags: true,
      dungeon: { select: { id: true, name: true, slug: true, bossName: true } },
    },
  });
  if (rows.length === 0) return null;

  const allIds = new Set<string>();
  for (const row of rows) {
    if (row.dungeonId) allIds.add(row.dungeonId);
    for (const id of row.dungeonIds ?? []) allIds.add(id);
  }
  if (allIds.size === 0) return null;

  const dungeons = await db.dungeon.findMany({
    where: { id: { in: [...allIds] } },
    select: { id: true, name: true, slug: true, bossName: true },
  });
  const byId = new Map(dungeons.map((d) => [d.id, d]));

  for (const row of rows) {
    const optional = new Set(row.dungeonOptionalIds ?? []);
    const refs: Array<{ id: string; name: string; slug: string; bossName: string; isOptional: boolean }> = [];
    for (const id of row.dungeonIds ?? []) {
      const dungeon = byId.get(id);
      if (dungeon) refs.push({ ...dungeon, isOptional: optional.has(id) });
    }
    if (row.dungeon && !refs.some((r) => r.id === row.dungeon?.id)) {
      refs.unshift({ ...row.dungeon, isOptional: optional.has(row.dungeon.id) });
    }

    // ⚠️ La séquence telle que la voit le VERROU doit porter les `activityTags` :
    // `getDungeons` y lit les groupes « au choix » (un seul donjon du tag suffit).
    const seqLike = {
      dungeons: refs,
      activityTags: Array.isArray(row.activityTags) ? row.activityTags : [],
    } as unknown as RushSequence;
    const doneKeys = doneDungeonKeysForSequence(states, row.id);
    const progress = sequenceDungeonProgress(seqLike, doneKeys);
    if (progress.blocked) {
      return {
        id: row.id,
        name: row.subGuideName,
        missing: missingRequiredDungeons(seqLike, doneKeys).map((d) => d.key),
      };
    }
  }

  return null;
}

/**
 * Action Rush dédiée : valide des séquences par leur ID (pas par step-keys Ganymède).
 * Le module Rush stocke les séquences par `seq.id` ; `updateStepProgress` (partagé avec
 * Duffus) filtre en `GPx-N` et casserait la persistance. Ici on écrit les seq-ids bruts
 * et on calcule la complétion du jalon contre ses séquences de contenu (hors info).
 */
export async function setRushSequenceProgress(guildId: string, milestoneId: string, seqIds: string[], altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 120 validations d'étapes/min par membre.
  const { success: rateOk } = await rateLimit(`guide-step-write:${ctx.profileId}`, 120, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const milestone = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: {
      title: true,
      type: true,
      guide: { select: { id: true, slug: true } },
      sequences: { select: { id: true, activityTags: true } },
    },
  });
  if (!milestone) throw new Error("Jalon introuvable");
  if (isRushNonQuestBlock(milestone.type)) {
    throw new Error("Ce jalon n'est pas cochable");
  }

  const isInfoSeq = (seq: { id: string; activityTags?: any }) =>
    Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => isRushSequenceBannerMarker(t));

  const contentSeqs = (milestone.sequences || []).filter((s) => !isInfoSeq(s));
  const contentIds = contentSeqs.map((s) => s.id);
  const contentSet = new Set(contentIds);
  const requested = Array.isArray(seqIds)
    ? [...new Set(seqIds.filter((id): id is string => typeof id === "string" && contentSet.has(id)))].slice(0, 500)
    : [];

  // État AVANT écriture : les séquences cochées qui ne le sont plus = INVALIDÉES.
  // (Une quête invalidée fait repartir à zéro les coches manuelles de ses ressources.)
  const before = await db.playerGuideProgress.findUnique({
    where: { profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot } },
    select: { completedSteps: true },
  });
  const previouslyChecked = Array.isArray(before?.completedSteps)
    ? (before!.completedSteps as string[])
    : [];
  const newlyChecked = requested.filter((id) => !previouslyChecked.includes(id));

  // ── Variantes EXCLUSIVES (étape à choix) ────────────────────────────────────
  // Cocher une variante retire ses sœurs de l'étape ; la première du lot gagne. Une étape
  // à choix compte pour **une** étape : `stepCounts` porte la règle (aucune copie ici).
  const incoming = applyChoiceExclusivity(contentSeqs, requested, newlyChecked);
  const checkedSet = new Set(incoming);
  // Seules les quêtes RÉELLEMENT validées (après exclusivité des variantes) cochent
  // leurs ressources — une variante écartée ne doit pas préparer ses objets.
  const newlyValidated = incoming.filter((id) => !previouslyChecked.includes(id));
  const counts = stepCounts(contentSeqs, checkedSet);
  const isCompleted = counts.total > 0 && counts.done === counts.total;
  const unvalidatedSeqIds = previouslyChecked.filter((id) => !checkedSet.has(id));

  // ── Verrou de DONJONS de la QUÊTE SEULE (fail-closed) ───────────────────────
  // Décision 24/11/2026 : la validation **unitaire** ne passe pas sans ses donjons
  // requis ; seule la validation **par bloc** bypass ce verrou (décision 20/11).
  if (newlyValidated.length > 0) {
    const stateRows = await db.playerGuideDungeonState.findMany({
      where: { profileId, guideId: milestone.guide.id, characterSlot },
      select: { sequenceId: true, dungeonKey: true, state: true },
    });
    const dungeonStates: Record<string, "done" | "todo"> = {};
    for (const row of stateRows) {
      dungeonStates[dungeonOccurrenceKey(row.sequenceId, row.dungeonKey)] =
        row.state === "DONE" ? "done" : "todo";
    }
    const blocked = await findSequenceBlockedByMissingDungeon(
      milestone.guide.id,
      newlyValidated,
      dungeonStates
    );
    if (blocked) {
      const n = blocked.missing.length;
      return {
        success: false as const,
        error: `« ${blocked.name} » : ${n} donjon${n > 1 ? "s" : ""} requis non fait${n > 1 ? "s" : ""}`,
        blockedSequenceId: blocked.id,
        missingDungeons: blocked.missing,
      };
    }
  }

  // ── Verrou de PRÉREQUIS (fail-closed) ───────────────────────────────────────
  // Le client grise la ligne, mais l'action peut être appelée directement : sans cette
  // garde, une quête verrouillée s'écrivait quand même (mesure du 18/11/2026).
  if (newlyValidated.length > 0) {
    const blockedPrereq = await findSequenceBlockedByPrereq(
      milestone.guide.id,
      profileId,
      characterSlot,
      newlyValidated
    );
    if (blockedPrereq) {
      return {
        success: false as const,
        error: `« ${blockedPrereq.name} » : prérequis non validé(s)`,
        blockedSequenceId: blockedPrereq.id,
      };
    }
  }

  const progress = await db.playerGuideProgress.upsert({
    where: { profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot } },
    update: { completedSteps: incoming, isCompleted, completedAt: isCompleted ? new Date() : null },
    create: { profileId, milestoneId, characterSlot, completedSteps: incoming, isCompleted, completedAt: isCompleted ? new Date() : null },
  });

  // ── Donjons : une quête DÉVALIDÉE remet ses donjons à « À faire » ────────────
  // (La validation unitaire est verrouillée ci-dessus ; le bloc, lui, coche ses donjons.)
  try {
    if (unvalidatedSeqIds.length > 0) {
      await db.playerGuideDungeonState.deleteMany({
        where: {
          profileId,
          guideId: milestone.guide.id,
          characterSlot,
          sequenceId: { in: unvalidatedSeqIds },
        },
      });
    }
  } catch (error) {
    logger.error(
      "[setRushSequenceProgress] reset des donjons de la quête échoué (non bloquant)",
      { error },
    );
  }

  // ── Ressources : une quête VALIDÉE coche toutes ses ressources ──────────────
  // « Une fois la quête validée, ça override et valide tout. » Une ressource
  // partagée par plusieurs quêtes reste cochée dès qu'une de ses quêtes est validée.
  // Échec non bloquant : la validation de l'étape prime.
  try {
    if (newlyValidated.length > 0) {
      const resourceKeys = new Set<string>();
      for (const seq of milestone.sequences || []) {
        if (!newlyValidated.includes(seq.id)) continue;
        for (const key of resourceKeysForTags((seq as any).activityTags)) resourceKeys.add(key);
      }
      if (resourceKeys.size > 0) {
        await db.playerGuideResourceCheck.createMany({
          data: [...resourceKeys].map((resourceKey) => ({
            profileId,
            guideId: milestone.guide.id,
            characterSlot,
            resourceKey,
          })),
          skipDuplicates: true,
        });
        revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide?.slug ?? ""}`);
      }
    }
  } catch (e) {
    logger.error("[setRushSequenceProgress] coche des ressources échouée (non bloquant)", { error: e });
  }

  // ── Ressources : une quête INVALIDÉE remet à zéro ses coches manuelles ───────
  // « Si la quête est invalidée, la coche manuelle repart à zéro » : les ressources
  // de cette quête ne sont plus « préparées », on supprime donc les coches du
  // personnage courant. Échec non bloquant : la validation de l'étape prime.
  try {
    if (unvalidatedSeqIds.length > 0) {
      const resourceKeys = new Set<string>();
      for (const seq of milestone.sequences || []) {
        if (!unvalidatedSeqIds.includes(seq.id)) continue;
        for (const key of resourceKeysForTags((seq as any).activityTags)) resourceKeys.add(key);
      }
      if (resourceKeys.size > 0) {
        await db.playerGuideResourceCheck.deleteMany({
          where: { profileId, characterSlot, resourceKey: { in: [...resourceKeys] } },
        });
        revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide?.slug ?? ""}`);
      }
    }
  } catch (e) {
    logger.error("[setRushSequenceProgress] reset des coches de ressources échoué (non bloquant)", { error: e });
  }

  // Temps réel + cache (fail-closed, non bloquant).
  try {
    if (milestone.guide?.slug) {
      if (isCompleted) {
        await publishGuideEvent(guildId, milestone.guide.slug, {
          type: "milestone:completed",
          profileId,
          userName: ctx.name || "Membre",
          milestoneId,
          milestoneTitle: milestone.title || "Jalon",
        });
      }
      revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide.slug}`);
      await invalidateGuideProgressCache(guildId, milestone.guide.slug);
    }
    revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  } catch (e) {
    logger.error("[setRushSequenceProgress] post-write failed (non blocking)", { error: e });
  }

  return { success: true, isCompleted, completedStepIds: incoming, completedCount: incoming.length, totalContent: contentIds.length };
}

/**
 * Action Rush dédiée : pose/retire le repère « je suis ici » sur une séquence par son ID.
 * Stocke le seq-id brut (cohérent entre dashboard et overlay), contrairement aux formats
 * `seq:<id>` / step-key qui ne se synchronisaient pas.
 */
export async function setRushBookmark(guildId: string, milestoneId: string, seqId: string | null, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 30 marque-pages/min par membre.
  const { success: rateOk } = await rateLimit(`guide-bookmark:${ctx.profileId}`, 30, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const milestone = await db.guideMilestone.findUnique({
    where: { id: milestoneId },
    select: {
      guide: { select: { slug: true } },
      sequences: { select: { id: true, activityTags: true } },
    },
  });

  const isInfoSeq = (seq: { id: string; activityTags?: any }) =>
    Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => isRushSequenceBannerMarker(t));

  let resolved: string | null = null;
  if (seqId) {
    const seq = (milestone?.sequences || []).find((s) => s.id === seqId);
    if (seq && !isInfoSeq(seq)) resolved = seq.id;
  }

  const progress = await db.playerGuideProgress.upsert({
    where: { profileId_milestoneId_characterSlot: { profileId, milestoneId, characterSlot } },
    update: { currentStep: resolved },
    create: { profileId, milestoneId, characterSlot, currentStep: resolved, isCompleted: false },
  });

  // Temps réel + cache (fail-closed, non bloquant).
  try {
    if (milestone?.guide?.slug) {
      if (resolved) {
        await publishGuideEvent(guildId, milestone.guide.slug, {
          type: "presence:join",
          profileId,
          userName: ctx.name || "Membre",
          userAvatar: ctx.image,
          milestoneId,
        });
      } else {
        await publishGuideEvent(guildId, milestone.guide.slug, {
          type: "presence:leave",
          profileId,
          milestoneId,
        });
      }
      revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${milestone.guide.slug}`);
      await invalidateGuideProgressCache(guildId, milestone.guide.slug);
    }
  } catch (e) {
    logger.error("[setRushBookmark] post-write failed (non blocking)", { error: e });
  }

  return { success: true, bookmarkedSeqId: resolved };
}

/**
 * Coches MANUELLES de ressources du Rush — lecture, par membre ET par personnage.
 * Une coche veut dire « j'ai déjà préparé cet objet » ; la clé est celle de
 * `aggregateRushResources` (`rushResourceKey`), donc la même que côté navigateur.
 */
export async function getRushResourceChecks(guildId: string, slug: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  const guide = await db.optimizedGuide.findUnique({ where: { slug }, select: { id: true } });
  if (!guide) return { success: false as const, error: "Guide introuvable", keys: [] as string[] };

  const rows = await db.playerGuideResourceCheck.findMany({
    where: { profileId, guideId: guide.id, characterSlot },
    select: { resourceKey: true },
    orderBy: { checkedAt: "asc" },
  });

  return { success: true as const, keys: rows.map((r) => r.resourceKey) };
}

/** Entrée bornée : clés de ressources (jamais de payload libre). */
const rushResourceKeysSchema = z.array(z.string().min(1).max(200)).max(500);

/**
 * Coches MANUELLES de ressources du Rush — écriture par REMPLACEMENT.
 *
 * La surface envoie l'ENSEMBLE des clés cochées (l'écran est la source de vérité de
 * son propre geste) : on aligne la base dessus. Un remplacement — plutôt qu'un
 * toggle — reste idempotent si deux onglets cliquent en même temps.
 */
export async function setRushResourceChecks(
  guildId: string,
  slug: string,
  keys: string[],
  altPseudo?: string
) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 60 écritures de préparation/min par membre.
  const { success: rateOk } = await rateLimit(`guide-resource-check:${ctx.profileId}`, 60, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const parsed = rushResourceKeysSchema.safeParse(keys);
  if (!parsed.success) throw new Error("Données invalides");
  const wanted = [...new Set(parsed.data)];

  const guide = await db.optimizedGuide.findUnique({ where: { slug }, select: { id: true } });
  if (!guide) return { success: false as const, error: "Guide introuvable", keys: [] as string[] };

  const existing = await db.playerGuideResourceCheck.findMany({
    where: { profileId, guideId: guide.id, characterSlot },
    select: { resourceKey: true },
  });
  const existingKeys = new Set(existing.map((r) => r.resourceKey));
  const wantedSet = new Set(wanted);

  const toAdd = wanted.filter((k) => !existingKeys.has(k));
  const toRemove = existing.filter((r) => !wantedSet.has(r.resourceKey)).map((r) => r.resourceKey);

  if (toAdd.length > 0) {
    await db.playerGuideResourceCheck.createMany({
      data: toAdd.map((resourceKey) => ({ profileId, guideId: guide.id, characterSlot, resourceKey })),
      skipDuplicates: true,
    });
  }
  if (toRemove.length > 0) {
    await db.playerGuideResourceCheck.deleteMany({
      where: { profileId, guideId: guide.id, characterSlot, resourceKey: { in: toRemove } },
    });
  }

  try {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${slug}`);
  } catch { /* revalidation best-effort */ }

  return { success: true as const, keys: wanted };
}

/** Entrée bornée : état manuel d'un donjon **dans une quête** (`null` = effacer). */
const rushDungeonStateSchema = z.object({
  sequenceId: z.string().min(1).max(64),
  dungeonKey: z.string().min(1).max(120),
  state: z.enum(["DONE", "TODO"]).nullable(),
});

/**
 * États MANUELS des donjons du Rush — **lecture** (moi + les autres membres de la guilde).
 *
 * Le donjon est une entité **globale au guide** : la clé est `dungeonKey`, jamais la
 * séquence. `others` sert à voir **qui** a marqué « à faire » (entraide), et ne sort
 * jamais du périmètre de la guilde.
 */
export async function getRushDungeonStates(guildId: string, slug: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  const guide = await db.optimizedGuide.findUnique({ where: { slug }, select: { id: true } });
  if (!guide) return { success: false as const, error: "Guide introuvable", mine: {}, others: [] };

  const [mineRows, otherRows] = await Promise.all([
    db.playerGuideDungeonState.findMany({
      where: { profileId, guideId: guide.id, characterSlot },
      select: { sequenceId: true, dungeonKey: true, state: true },
      take: 2000,
    }),
    db.playerGuideDungeonState.findMany({
      where: {
        guideId: guide.id,
        profileId: { not: profileId },
        profile: { guild: { discordGuildId: guildId } },
      },
      select: {
        sequenceId: true,
        dungeonKey: true,
        state: true,
        profileId: true,
        profile: { select: { pseudoDofus: true, user: { select: { name: true } } } },
      },
      take: 3000,
    }),
  ]);

  // La clé est **par occurrence** : `sequenceId::dungeonKey`.
  const mine: Record<string, "done" | "todo"> = {};
  for (const row of mineRows) {
    mine[dungeonOccurrenceKey(row.sequenceId, row.dungeonKey)] =
      row.state === "DONE" ? "done" : "todo";
  }

  const others = otherRows.map((row) => ({
    sequenceId: row.sequenceId,
    dungeonKey: row.dungeonKey,
    state: row.state === "DONE" ? ("done" as const) : ("todo" as const),
    profileId: row.profileId,
    userName: row.profile?.user?.name ?? "Membre",
    pseudoDofus: row.profile?.pseudoDofus ?? null,
  }));

  return { success: true as const, mine, others };
}

/**
 * **S0-7 — décocher un donjon DÉVALIDE la quête.**
 *
 * Un donjon qui n'est plus « fait » (passé à « à faire », ou retiré) doit sortir la quête
 * des étapes cochées du bloc : sinon une quête reste validée alors qu'une de ses
 * conditions ne l'est plus (mesuré le 21/10 : 1 quête validée avec 3 donjons faits sur 4).
 *
 * Même effet de bord que `setRushSequenceProgress` sur une étape invalidée : les coches
 * manuelles de ressources de la quête repartent à zéro.
 *
 * 🛡️ Garde d'état : on n'écrit que si la ligne de progression n'a pas bougé depuis la
 * lecture (`updatedAt` dans le WHERE) — une écriture concurrente gagne, on ne l'écrase pas.
 * Idempotent : une quête déjà décochée n'est pas réécrite (`null`).
 */
async function invalidateSequenceProgress(params: {
  profileId: string;
  characterSlot: string;
  guideId: string;
  sequenceId: string;
}): Promise<{ milestoneId: string } | null> {
  const { profileId, characterSlot, guideId, sequenceId } = params;

  const sequence = await db.guideSequence.findFirst({
    where: { id: sequenceId, milestone: { guideId } },
    select: {
      milestoneId: true,
      activityTags: true,
      milestone: { select: { sequences: { select: { id: true, activityTags: true } } } },
    },
  });
  if (!sequence) return null;

  const isInfo = (s: { activityTags?: unknown }) =>
    Array.isArray(s.activityTags) &&
    (s.activityTags as Array<{ type?: string; kind?: string }>).some((t) => isRushSequenceBannerMarker(t));
  const contentIds = (sequence.milestone?.sequences ?? [])
    .filter((s) => !isInfo(s))
    .map((s) => s.id);

  const before = await db.playerGuideProgress.findUnique({
    where: {
      profileId_milestoneId_characterSlot: {
        profileId,
        milestoneId: sequence.milestoneId,
        characterSlot,
      },
    },
    select: { id: true, completedSteps: true, updatedAt: true },
  });
  const checked = Array.isArray(before?.completedSteps) ? (before!.completedSteps as string[]) : [];
  if (!before || !checked.includes(sequenceId)) return null;

  const next = checked.filter((id) => id !== sequenceId);
  const isCompleted = contentIds.length > 0 && contentIds.every((id) => next.includes(id));

  const updated = await db.playerGuideProgress.updateMany({
    where: { id: before.id, updatedAt: before.updatedAt },
    data: { completedSteps: next, isCompleted, completedAt: isCompleted ? undefined : null },
  });
  if (updated.count === 0) return null; // écriture concurrente : on ne force pas

  // Ressources : la quête n'est plus préparée (même règle que la dévalidation d'étape).
  const resourceKeys = new Set(resourceKeysForTags(sequence.activityTags as any));
  if (resourceKeys.size > 0) {
    await db.playerGuideResourceCheck.deleteMany({
      where: { profileId, characterSlot, resourceKey: { in: [...resourceKeys] } },
    });
  }

  return { milestoneId: sequence.milestoneId };
}

/**
 * États MANUELS des donjons du Rush — **écriture** d'UNE clé.
 *
 * `state` vaut `DONE`, `TODO`, ou `null` (retire la ligne). Idempotent : deux clics
 * simultanés convergent. Une clé de donjon n'est pas validée contre le guide (coût
 * d'un parcours complet) : c'est une donnée **personnelle**, bornée, sans effet si le
 * donjon n'existe pas dans le guide.
 */
export async function setRushDungeonState(
  guildId: string,
  slug: string,
  sequenceId: string,
  dungeonKey: string,
  state: "DONE" | "TODO" | null,
  altPseudo?: string
) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);

  // 🛡️ RATE LIMIT (P0) : 120 changements d'état de donjon/min par membre.
  const { success: rateOk } = await rateLimit(`guide-dungeon-state:${ctx.profileId}`, 120, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const parsed = rushDungeonStateSchema.safeParse({ sequenceId, dungeonKey, state });
  if (!parsed.success) return { success: false as const, error: "Données invalides" };

  const guide = await db.optimizedGuide.findUnique({ where: { slug }, select: { id: true } });
  if (!guide) return { success: false as const, error: "Guide introuvable" };

  // 🛡️ Isolation : la quête doit appartenir à CE guide (jamais une clé arbitraire).
  const sequence = await db.guideSequence.findFirst({
    where: { id: parsed.data.sequenceId, milestone: { guideId: guide.id } },
    select: { id: true },
  });
  if (!sequence) return { success: false as const, error: "Quête introuvable dans ce guide" };

  // État AVANT écriture : seule une coche encore « faite » peut déclencher S0-7.
  const previous = await db.playerGuideDungeonState.findUnique({
    where: {
      profileId_guideId_sequenceId_dungeonKey_characterSlot: {
        profileId,
        guideId: guide.id,
        sequenceId: parsed.data.sequenceId,
        characterSlot,
        dungeonKey: parsed.data.dungeonKey,
      },
    },
    select: { state: true },
  });

  if (parsed.data.state === null) {
    await db.playerGuideDungeonState.deleteMany({
      where: {
        profileId,
        guideId: guide.id,
        sequenceId: parsed.data.sequenceId,
        characterSlot,
        dungeonKey: parsed.data.dungeonKey,
      },
    });
  } else {
    await db.playerGuideDungeonState.upsert({
      where: {
        profileId_guideId_sequenceId_dungeonKey_characterSlot: {
          profileId,
          guideId: guide.id,
          sequenceId: parsed.data.sequenceId,
          characterSlot,
          dungeonKey: parsed.data.dungeonKey,
        },
      },
      update: { state: parsed.data.state },
      create: {
        profileId,
        guideId: guide.id,
        sequenceId: parsed.data.sequenceId,
        characterSlot,
        dungeonKey: parsed.data.dungeonKey,
        state: parsed.data.state,
      },
    });
  }

  // ── S0-7 : un donjon qui n'est plus « fait » DÉVALIDE la quête ───────────────
  // (passage à « à faire » ou retrait de la coche). Le client ne fait pas foi : la
  // quête sort des étapes cochées ici, et ses ressources repartent à zéro.
  let invalidatedSequenceId: string | null = null;
  if (previous?.state === "DONE" && parsed.data.state !== "DONE") {
    const invalidated = await invalidateSequenceProgress({
      profileId,
      characterSlot,
      guideId: guide.id,
      sequenceId: parsed.data.sequenceId,
    });
    if (invalidated) invalidatedSequenceId = parsed.data.sequenceId;
  }

  try {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${slug}`);
  } catch { /* revalidation best-effort */ }

  return {
    success: true as const,
    sequenceId: parsed.data.sequenceId,
    dungeonKey: parsed.data.dungeonKey,
    state: parsed.data.state,
    /** Quête dévalidée par cette décoche (S0-7), sinon `null`. */
    invalidatedSequenceId,
  };
}

/**
 * ── S4 « quête d'alignement » — applique / restaure l'alignement du perso ──
 * Quand un membre COCHE une quête marquée `alignment_set`, son alignement de
 * rush (perso principal ou mule) est écrasé par le camp + niveau du tag.
 * Quand il DÉCOCHE, on restaure l'alignement « manuel » mémorisé
 * (`alignmentBefore`) — ou 0/neutre s'il n'y en avait pas.
 * Écriture 100 % côté serveur : garde guilde + Zod + rate-limit (fail-closed).
 */
/**
 * Trouve la dernière quête d'alignement ENCORE cochée pour un perso (chaîne
 * linéaire 1..N). Retourne le camp+niveau à appliquer, ou null si aucune
 * quête d'alignement ne reste cochée (on retombe alors sur la base).
 * Position = milestone.order * 10000 + seq.order (ordre de progression guide).
 */
/**
 * État d'alignement d'un personnage pour un guide : les jalons utiles aux règles et les
 * ids de quêtes validées. Un jalon `isCompleted` vaut **toutes** ses quêtes ; sinon
 * `completedSteps` fait foi (même lecture que le guide, aucune seconde vérité).
 */
async function loadAlignmentProgress(
  profileId: string,
  characterSlot: string,
  guideSlug: string | undefined
): Promise<{ milestones: RushMilestone[]; completed: Set<string> }> {
  if (!guideSlug) return { milestones: [], completed: new Set() };

  const rows = await db.playerGuideProgress.findMany({
    where: { profileId, characterSlot, milestone: { guide: { slug: guideSlug } } },
    select: {
      isCompleted: true,
      completedSteps: true,
      milestone: {
        select: {
          id: true,
          type: true,
          chapter: true,
          chapterLabel: true,
          title: true,
          order: true,
          isOptional: true,
          sequences: {
            select: { id: true, order: true, alignReq: true, alignOrderCode: true, activityTags: true },
          },
        },
      },
    },
  });

  const milestones = rows.map((row) => row.milestone) as unknown as RushMilestone[];
  const completed = new Set<string>();
  for (const row of rows) {
    if (row.isCompleted) {
      for (const seq of row.milestone.sequences) completed.add(seq.id);
    } else if (Array.isArray(row.completedSteps)) {
      for (const id of row.completedSteps as string[]) completed.add(id);
    }
  }
  return { milestones, completed };
}

/**
 * Palier RÉEL d'un camp : nombre de quêtes **de cité** validées (`alignmentCountForCamp`
 * exclut les quêtes d'Ordre). Le `level` du tag importé valait toujours 1 : il n'est plus
 * la vérité (défaut mesuré le 02/11/2026).
 */
async function alignmentLevelFor(
  profileId: string,
  characterSlot: string,
  guideSlug: string | undefined,
  camp: string | null
): Promise<number> {
  const { milestones, completed } = await loadAlignmentProgress(profileId, characterSlot, guideSlug);
  return alignmentCountForCamp(milestones, completed, camp);
}

/**
 * Dernière quête d'alignement validée (hors quête en cours de décochage), dans l'ordre du
 * guide. Sert à restaurer le camp quand on décoche la dernière quête d'un camp.
 */
async function findLastCheckedAlignmentQuest(
  profileId: string,
  characterSlot: string,
  guideSlug: string | undefined,
  excludeSequenceId: string
): Promise<{ camp: string } | null> {
  if (!guideSlug) return null;
  const { milestones, completed } = await loadAlignmentProgress(profileId, characterSlot, guideSlug);

  let best: { pos: number; camp: string } | null = null;
  for (const ms of milestones) {
    for (const seq of ms.sequences) {
      if (seq.id === excludeSequenceId || !completed.has(seq.id)) continue;
      const camp = alignmentTagCamp(seq.activityTags?.find((t) => t.type === "alignment_set"));
      if (!camp) continue;
      const pos = (ms.order ?? 0) * 10000 + (seq.order ?? 0);
      if (!best || pos > best.pos) best = { pos, camp };
    }
  }
  return best ? { camp: best.camp } : null;
}

export async function applyRushAlignmentFromSequence(
  guildId: string,
  sequenceId: string,
  isChecked: boolean,
  altPseudo?: string
) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { success: rateOk } = await rateLimit(`guide-alignment:${ctx.profileId}`, 30, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const sequence = await db.guideSequence.findUnique({
    where: { id: sequenceId },
    select: { id: true, activityTags: true, milestone: { select: { guide: { select: { slug: true } } } } },
  });
  if (!sequence) return { success: false, error: "Quête introuvable" };

  const alignmentTag = ((Array.isArray(sequence.activityTags) ? sequence.activityTags : []) as any[]).find(
    (t: any) => t.type === "alignment_set"
  );
  // Deux vocabulaires : `camp` (canonique) puis `name` (legacy). Pas de camp → no-op.
  const rawCamp = alignmentTagCamp(alignmentTag as any);
  if (!rawCamp) return { success: true, noop: true };

  const camp = normalizeAlignmentCamp(rawCamp) ?? rawCamp;
  const guideSlug = sequence.milestone?.guide?.slug;

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);
  let appliedLevel = 0;
  const isMule = characterSlot !== "PRINCIPAL";

  const profile = await db.userProfile.findUnique({
    where: { id: profileId },
    select: {
      id: true,
      guildId: true,
      alignment: true,
      alignmentOrder: true,
      alignmentLevel: true,
      alignmentBefore: true,
      altPseudos: true,
    },
  });
  if (!profile) return { success: false, error: "Profil introuvable" };

  try {
    if (isMule) {
      const alts = Array.isArray(profile.altPseudos) ? [...(profile.altPseudos as any[])] : [];
      const idx = alts.findIndex((m: any) => m.pseudo === characterSlot);
      if (idx === -1) return { success: false, error: "Mule introuvable" };
      const mule = { ...alts[idx] };
      if (isChecked) {
        if (!mule.alignmentBefore) {
          mule.alignmentBefore = {
            alignment: mule.alignment ?? null,
            alignmentOrder: mule.alignmentOrder ?? null,
            alignmentLevel: mule.alignmentLevel ?? 0,
          };
        }
        mule.alignment = camp;
        appliedLevel = await alignmentLevelFor(profileId, characterSlot, guideSlug, camp);
        mule.alignmentLevel = appliedLevel;
      } else {
        const last = await findLastCheckedAlignmentQuest(
          profileId,
          characterSlot,
          guideSlug,
          sequenceId
        );
        if (last) {
          mule.alignment = normalizeAlignmentCamp(last.camp) ?? last.camp;
          appliedLevel = await alignmentLevelFor(profileId, characterSlot, guideSlug, mule.alignment);
          mule.alignmentLevel = appliedLevel;
        } else {
          const base = mule.alignmentBefore as any;
          mule.alignment = base?.alignment ?? "neutre";
          mule.alignmentOrder = base?.alignmentOrder ?? null;
          mule.alignmentLevel = base?.alignmentLevel ?? 0;
          appliedLevel = mule.alignmentLevel;
          delete mule.alignmentBefore;
        }
      }
      alts[idx] = mule;
      await db.userProfile.update({ where: { id: profile.id }, data: { altPseudos: alts as any, userUpdatedAt: new Date() } });
    } else {
      const data: any = { userUpdatedAt: new Date() };
      if (isChecked) {
        if (!profile.alignmentBefore) {
          data.alignmentBefore = {
            alignment: profile.alignment ?? null,
            alignmentOrder: profile.alignmentOrder ?? null,
            alignmentLevel: profile.alignmentLevel ?? 0,
          };
        }
        data.alignment = camp;
        appliedLevel = await alignmentLevelFor(profileId, characterSlot, guideSlug, camp);
        data.alignmentLevel = appliedLevel;
      } else {
        const last = await findLastCheckedAlignmentQuest(
          profileId,
          characterSlot,
          guideSlug,
          sequenceId
        );
        if (last) {
          data.alignment = normalizeAlignmentCamp(last.camp) ?? last.camp;
          appliedLevel = await alignmentLevelFor(profileId, characterSlot, guideSlug, data.alignment);
          data.alignmentLevel = appliedLevel;
        } else {
          const base = profile.alignmentBefore as any;
          data.alignment = base?.alignment ?? "neutre";
          data.alignmentOrder = base?.alignmentOrder ?? null;
          data.alignmentLevel = base?.alignmentLevel ?? 0;
          appliedLevel = data.alignmentLevel;
          data.alignmentBefore = null;
        }
      }
      await db.userProfile.update({ where: { id: profile.id }, data });
    }
  } catch (err) {
    logger.error("[applyRushAlignmentFromSequence] write failed", { error: err });
    return { success: false, error: "Erreur lors de la mise à jour d'alignement" };
  }

  const { invalidateUserContextCache } = await import("./user-actions");
  await invalidateUserContextCache(ctx.id!, profile.guildId, guildId).catch(() => {});
  revalidatePath(`/dashboard/${guildId}/profile`);
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  if (sequence.milestone?.guide?.slug) {
    revalidatePath(`/dashboard/${guildId}/quetes-dofus/guide/${sequence.milestone.guide.slug}`);
  }

  return { success: true, applied: isChecked, camp, level: appliedLevel };
}

/**
 * ── S4 — « Démarrage du rush » : reset l'alignement du perso à 0/neutre,
 *    en mémorisant l'alignement manuel courant comme base (`alignmentBefore`).
 */
export async function resetRushAlignment(guildId: string, altPseudo?: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");
  if (!ctx.profileId) throw new Error("Profile ID manquant");

  const { success: rateOk } = await rateLimit(`guide-alignment:${ctx.profileId}`, 10, 60_000);
  if (!rateOk) return RATE_LIMIT_RESULT;

  const { profileId, characterSlot } = resolvePlayerProgressKey(ctx.profileId, altPseudo);
  const isMule = characterSlot !== "PRINCIPAL";

  const profile = await db.userProfile.findUnique({
    where: { id: profileId },
    select: { id: true, guildId: true, alignment: true, alignmentOrder: true, alignmentLevel: true, alignmentBefore: true, altPseudos: true },
  });
  if (!profile) return { success: false, error: "Profil introuvable" };

  try {
    if (isMule) {
      const alts = Array.isArray(profile.altPseudos) ? [...(profile.altPseudos as any[])] : [];
      const idx = alts.findIndex((m: any) => m.pseudo === characterSlot);
      if (idx === -1) return { success: false, error: "Mule introuvable" };
      const mule = { ...alts[idx] };
      mule.alignmentBefore = mule.alignmentBefore ?? {
        alignment: mule.alignment ?? null,
        alignmentOrder: mule.alignmentOrder ?? null,
        alignmentLevel: mule.alignmentLevel ?? 0,
      };
      mule.alignment = "neutre";
      mule.alignmentOrder = null;
      mule.alignmentLevel = 0;
      alts[idx] = mule;
      await db.userProfile.update({ where: { id: profile.id }, data: { altPseudos: alts as any, userUpdatedAt: new Date() } });
    } else {
      const data: any = { userUpdatedAt: new Date() };
      data.alignmentBefore = profile.alignmentBefore ?? {
        alignment: profile.alignment ?? null,
        alignmentOrder: profile.alignmentOrder ?? null,
        alignmentLevel: profile.alignmentLevel ?? 0,
      };
      data.alignment = "neutre";
      data.alignmentOrder = null;
      data.alignmentLevel = 0;
      await db.userProfile.update({ where: { id: profile.id }, data });
    }
  } catch (err) {
    logger.error("[resetRushAlignment] write failed", { error: err });
    return { success: false, error: "Erreur lors de la réinitialisation" };
  }

  const { invalidateUserContextCache } = await import("./user-actions");
  await invalidateUserContextCache(ctx.id!, profile.guildId, guildId).catch(() => {});
  revalidatePath(`/dashboard/${guildId}/profile`);
  revalidatePath(`/dashboard/${guildId}/quetes-dofus`);
  return { success: true };
}

// S4 « qui peut aider » retiré le 22/10/2026 (demande user : feature incomprise et
// jugée inutile). Le badge n'existait que côté interne, affichait « 0 peut aider »
// quand personne ne correspondait, et coûtait **un appel serveur par quête** au
// chargement du guide. Le suivi entre membres reviendra comme un onglet dédié
// (tracé dans `docs/ROADMAP.md`), pas comme une pastille par quête.

// ===========================================================================
// GOD-SIDE ADMIN ACTIONS
// ===========================================================================

/**
 * Récupère le guide complet avec ses milestones et séquences pour l'admin.
 */
export async function getGuideAdminFull(guideId: string) {
  await requireGuideAccess();

  const guide = await db.optimizedGuide.findUnique({
    where: { id: guideId },
    include: {
      milestones: {
        orderBy: { order: "asc" },
        include: {
          sequences: { orderBy: { order: "asc" } },
          playerProgress: {
            include: { profile: { include: { user: true } } }
          }
        }
      }
    }
  });

  if (!guide) return { success: false, error: "Guide introuvable" };
  return { success: true, guide };
}

/**
 * Récupère la progression de tous les membres pour un guide (côté God).
 */
export async function getGuildProgressSummary(guideId: string) {
  await requireGuideAccess();

  const allProgress = await db.playerGuideProgress.findMany({
    where: { milestone: { guideId } },
    include: {
      profile: { include: { user: true } },
      milestone: { select: { id: true, title: true, order: true, accentColor: true } }
    },
    orderBy: { completedAt: "desc" }
  });

  return { success: true, allProgress };
}

/**
 * Crée ou met à jour un milestone.
 */
export async function upsertMilestone(data: {
  id?: string;
  guideId: string;
  title: string;
  subtitle?: string;
  description?: string;
  chapter?: number;
  chapterLabel?: string;
  type?: string;
  accentColor?: string;
  imageUrl?: string;
  order: number;
  posX?: number;
  posY?: number;
  isOptional?: boolean;
}) {
  await requireGuideWriteAccess("upsert-milestone", 30);

  // Destructure explicitly to avoid passing unknown fields (sequences, playerProgress, etc.)
  // to Prisma which would throw on unrecognized fields
  const { id, guideId, sequences: _seq, playerProgress: _pp, ...rest } = data as any;

  // Ensure required fields have defaults — only valid Prisma fields
  const milestoneData = {
    title: rest.title,
    subtitle: rest.subtitle ?? null,
    description: rest.description ?? null,
    chapter: rest.chapter ?? 1,
    chapterLabel: rest.chapterLabel ?? `Chapitre ${rest.chapter ?? 1}`,
    type: (rest.type as any) ?? "DOFUS",
    accentColor: rest.accentColor ?? "#10b981",
    imageUrl: rest.imageUrl ?? null,
    order: rest.order,
    posX: rest.posX ?? 0,
    posY: rest.posY ?? 0,
    isOptional: rest.isOptional ?? false,
  };

  const milestone = id
    ? await db.guideMilestone.update({ where: { id }, data: milestoneData })
    : await db.guideMilestone.create({ data: { guideId, ...milestoneData } });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: id ?? guideId,
    metadata: { op: id ? "update-milestone" : "create-milestone", title: milestoneData.title, guideId },
  });

  revalidatePath("/god/dofus-guides");
  return { success: true, milestone };
}

/**
 * Supprime un milestone (et ses séquences en cascade).
 */
export async function deleteMilestone(milestoneId: string) {
  await requireGuideAccess();

  await db.guideMilestone.delete({ where: { id: milestoneId } });
  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: milestoneId,
    metadata: { op: "delete-milestone" },
  });
  revalidatePath("/god/dofus-guides");
  return { success: true };
}

/**
 * Crée ou met à jour une séquence.
 */
export async function upsertSequence(data: {
  id?: string;
  milestoneId: string;
  subGuideRef: string;
  subGuideName: string;
  stepFrom?: number;
  stepTo?: number;
  note?: string;
  isOptional?: boolean;
  order: number;
}) {
  await requireGuideAccess();

  const { id, milestoneId, ...seqData } = data;

  const sequence = id
    ? await db.guideSequence.update({ where: { id }, data: seqData })
    : await db.guideSequence.create({ data: { milestoneId, ...seqData } });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: id ?? milestoneId,
    metadata: { op: id ? "update-sequence" : "create-sequence", subGuideRef: seqData.subGuideRef, milestoneId },
  });

  revalidatePath("/god/dofus-guides");
  return { success: true, sequence };
}

/**
 * Supprime une séquence.
 */
export async function deleteSequence(sequenceId: string) {
  await requireGuideAccess();

  await db.guideSequence.delete({ where: { id: sequenceId } });
  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: sequenceId,
    metadata: { op: "delete-sequence" },
  });
  revalidatePath("/god/dofus-guides");
  return { success: true };
}

/**
 * Supprime TOUS les milestones d'un guide (reset avant import).
 */
export async function deleteAllMilestones(guideId: string) {
  await requireGuideWriteAccess("delete-all-milestones", 5);

  await db.guideMilestone.deleteMany({ where: { guideId } });
  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideId,
    metadata: { op: "delete-all-milestones" },
  });
  revalidatePath("/god/dofus-guides");
  return { success: true };
}

/**
 * ── Réparation des refs Alignement Bonta/Brâkmar ────────────────────────────
 * Garantit que GP9 = BONTARIEN et GP9B = BRÂKMARIEN quel que soit l'ordre
 * d'import initial. Idempotent — safe à relancer plusieurs fois.
 * Corrige aussi toutes les GuideSequence qui pointent vers le mauvais ref.
 */
export async function repairAlignmentRefs() {
  await requireGuideWriteAccess("repair-alignment", 5);

  // 1. Trouver tous les variants GP9x
  const gp9Variants = await db.subGuideData.findMany({
    where: { guideRef: { startsWith: "GP9" } },
    select: { id: true, guideRef: true, guideName: true, ganymadeId: true },
  });

  const bontarien = gp9Variants.find(g =>
    g.guideName.toUpperCase().includes("BONTARIEN")
  );
  const brakmarien = gp9Variants.find(g =>
    g.guideName.toUpperCase().includes("BRAKMARIEN") ||
    g.guideName.toUpperCase().includes("BRÂKMARIEN")
  );

  if (!bontarien || !brakmarien) {
    return {
      success: false,
      error: "Les deux guides d'alignement ne sont pas encore importés. Importez Bontarien ET Brâkmarien depuis l'onglet Import Ganymède avant de lancer la réparation.",
      bontarienFound: !!bontarien,
      brakmarienFound: !!brakmarien,
    };
  }

  let fixedSubGuides = 0;

  // 2. Corriger SubGuideData si nécessaire (swap ou rename simple)
  if (bontarien.guideRef !== "GP9" || brakmarien.guideRef !== "GP9B") {
    const tempRef = "__GP9_REPAIR_TEMP__";
    // Phase 1 : libérer GP9 si occupé par Brâkmarien
    if (brakmarien.guideRef === "GP9") {
      await db.subGuideData.update({ where: { id: brakmarien.id }, data: { guideRef: tempRef } });
    }
    // Phase 2 : affecter GP9 à Bontarien
    if (bontarien.guideRef !== "GP9") {
      await db.subGuideData.update({ where: { id: bontarien.id }, data: { guideRef: "GP9" } });
      fixedSubGuides++;
    }
    // Phase 3 : affecter GP9B à Brâkmarien (depuis tempRef ou autre ref)
    if (brakmarien.guideRef !== "GP9B") {
      await db.subGuideData.update({ where: { id: brakmarien.id }, data: { guideRef: "GP9B" } });
      fixedSubGuides++;
    }
  }

  // 3. Corriger les séquences (basé sur le nom, pas le ref stocké)
  const [seqBontResult, seqBrakResult, seqBrakAltResult] = await Promise.all([
    db.guideSequence.updateMany({
      where: {
        subGuideName: { contains: "BONTARIEN", mode: "insensitive" },
        NOT: { subGuideRef: "GP9" },
      },
      data: { subGuideRef: "GP9" },
    }),
    db.guideSequence.updateMany({
      where: {
        subGuideName: { contains: "BRÂKMARIEN", mode: "insensitive" },
        NOT: { subGuideRef: "GP9B" },
      },
      data: { subGuideRef: "GP9B" },
    }),
    // Variante sans accent
    db.guideSequence.updateMany({
      where: {
        subGuideName: { contains: "BRAKMARIEN", mode: "insensitive" },
        NOT: { subGuideRef: "GP9B" },
      },
      data: { subGuideRef: "GP9B" },
    }),
  ]);

  const fixedSequences =
    seqBontResult.count + seqBrakResult.count + seqBrakAltResult.count;

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: "GP9/GP9B",
    metadata: { op: "repair-alignment-refs", fixedSubGuides, fixedSequences },
  });

  revalidatePath("/god/dofus-guides");

  return {
    success: true,
    fixedSubGuides,
    fixedSequences,
    bontarienRef: "GP9",
    brakmarienRef: "GP9B",
  };
}

/**
 * Importe et stocke un sous-guide Ganymède (GP1, GP2...) en base.
 * Le JSON contient { id, name, steps: [{ id, web_text, pos_x, pos_y }] }
 */
export async function importSubGuide(jsonData: any) {
  await requireGuideWriteAccess("import-sub-guide", 10);

  const { parseSubGuideSteps } = await import("@/lib/ganymede-parser");

  const ganymadeId: number = jsonData.id;
  const guideName: string = jsonData.name ?? `Guide #${ganymadeId}`;
  const rawSteps: any[] = jsonData.steps ?? [];

  const refMatch = guideName.match(/\[(GP\d+)\]/i);
  let guideRef = refMatch ? refMatch[1].toUpperCase() : `GP${ganymadeId}`;

  // ── Détection de conflit de guideRef ─────────────────────────────────────
  // Deux guides Ganymède peuvent partager le même préfixe [GPx] (ex: GP9 Bontarien
  // et GP9 Brâkmarien). Si le guideRef existe déjà avec un ganymadeId différent,
  // on génère un variant : GP9 → GP9B → GP9C … pour les stocker séparément.
  if (refMatch) {
    const existing = await db.subGuideData.findUnique({
      where: { guideRef },
      select: { ganymadeId: true },
    });
    if (existing && existing.ganymadeId !== ganymadeId) {
      const SUFFIXES = "BCDEFGHIJKLMNOPQRSTUVWXYZ";
      let resolved = false;
      for (const letter of SUFFIXES) {
        const candidate = guideRef + letter;
        const candidateExisting = await db.subGuideData.findUnique({
          where: { guideRef: candidate },
          select: { ganymadeId: true },
        });
        // Slot libre OU déjà occupé par le même guide (re-import) → on prend ce slot
        if (!candidateExisting || candidateExisting.ganymadeId === ganymadeId) {
          guideRef = candidate;
          resolved = true;
          break;
        }
      }
      if (!resolved) {
        // Fallback ultime : utilise l'ID Ganymède brut (jamais en conflit)
        guideRef = `GP_ID${ganymadeId}`;
      }
    }
  }

  // Parse enrichi : chaque step contient maintenant pos_x/y, map, dungeons, guideRefs, plainText
  const enrichedSteps = parseSubGuideSteps(rawSteps);

  const subGuide = await db.subGuideData.upsert({
    where: { guideRef },
    update: { ganymadeId, guideName, totalSteps: rawSteps.length, steps: enrichedSteps },
    create: { ganymadeId, guideName, guideRef, totalSteps: rawSteps.length, steps: enrichedSteps },
  });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideRef,
    metadata: { op: "import-sub-guide", guideName, totalSteps: rawSteps.length },
  });

  revalidatePath("/god/dofus-guides");
  return { success: true, guideRef, guideName, totalSteps: rawSteps.length, subGuide };
}


/**
 * Récupère les étapes d'un sous-guide pour une plage donnée.
 */
export async function getSubGuideSteps(guideRef: string, stepFrom?: number, stepTo?: number) {
  const subGuide = await db.subGuideData.findUnique({ where: { guideRef } });
  if (!subGuide) return { success: false, error: `Sous-guide ${guideRef} non importé` };

  const allSteps = (subGuide.steps as any[]);
  let from = stepFrom ?? 1;
  let to = stepTo ?? allSteps.length;
  
  // Sécurité : si les numéros d'étape demandés dépassent la taille actuelle du guide, on les capte
  if (from > allSteps.length) from = allSteps.length;
  if (to > allSteps.length) to = allSteps.length;
  if (from > to) from = to;

  const filtered = allSteps.filter((s: any) => s.stepNumber >= from && s.stepNumber <= to);

  return { success: true, guideRef, guideName: subGuide.guideName, steps: filtered, totalSteps: subGuide.totalSteps };
}

/**
 * Liste tous les sous-guides importés.
 */
export async function listSubGuides() {
  await requireGuideAccess();

  const subs = await db.subGuideData.findMany({
    select: { id: true, guideRef: true, guideName: true, ganymadeId: true, totalSteps: true, createdAt: true },
    orderBy: { guideRef: "asc" },
  });

  return { success: true, subs };
}

/**
 * Supprime un sous-guide importé et ses références dans les séquences.
 */
export async function deleteSubGuide(guideRef: string) {
  await requireGuideAccess();

  // Supprimer le sous-guide de la bibliothèque
  await db.subGuideData.delete({ where: { guideRef } });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideRef,
    metadata: { op: "delete-sub-guide" },
  });

  revalidatePath("/god/dofus-guides");
  return { success: true, message: `Sous-guide ${guideRef} supprimé.` };
}

/**
 * Trouve le guide (slug) qui contient un sous-guide donné (ref = "GP24" etc.)
 * Utilisé pour la navigation cross-guide depuis les liens guide-step.
 */
export async function findGuideBySubRef(subGuideRef: string): Promise<{ success: boolean; slug?: string; guideName?: string }> {
  const seq = await db.guideSequence.findFirst({
    where: { subGuideRef },
    include: {
      milestone: {
        include: {
          guide: { select: { slug: true, name: true } },
        },
      },
    },
  });
  if (!seq) return { success: false };
  const guide = (seq as any).milestone?.guide;
  return guide ? { success: true, slug: guide.slug, guideName: guide.name } : { success: false };
}



/**
 * Met à jour une étape spécifique dans un sous-guide.
 */
export async function updateSubGuideStep(guideRef: string, stepNumber: number, newData: any) {
  await requireGuideAccess();

  const subGuide = await db.subGuideData.findUnique({ where: { guideRef } });
  if (!subGuide) return { success: false, error: "Sous-guide introuvable" };

  const steps = [...(subGuide.steps as any[])];
  const idx = steps.findIndex((s: any) => s.stepNumber === stepNumber);
  if (idx === -1) return { success: false, error: "Étape introuvable" };

  steps[idx] = { ...steps[idx], ...newData };

  await db.subGuideData.update({
    where: { guideRef },
    data: { steps }
  });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideRef,
    metadata: { op: "update-sub-guide-step", stepNumber },
  });

  return { success: true };
}

/**
 * Met à jour les positions X/Y des nœuds après un drag-and-drop.
 */
export async function updateMilestonePositions(
  positions: { id: string; posX: number; posY: number }[]
) {
  await requireGuideWriteAccess("milestone-positions", 20);

  await Promise.all(
    positions.map((p) =>
      db.guideMilestone.update({
        where: { id: p.id },
        data: { posX: p.posX, posY: p.posY }
      })
    )
  );

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: positions.map((p) => p.id).join(","),
    metadata: { op: "update-milestone-positions", count: positions.length },
  });

  return { success: true };
}

// ---------------------------------------------------------------------------
// PARSER GANYMÈDE JSON
// ---------------------------------------------------------------------------

/**
 * Parse un JSON Ganymède (GP0) et crée/remplace les milestones.
 * FIXES:
 * - Titre : utilise step.name (champ natif Ganymède) au lieu du regex fragile
 * - subGuideRef : extrait [GPX] depuis guideName au lieu de l'ID interne Ganymède
 * - Type : détection DOFUS / DONJON / QUETE_SERIE / PREREQUIS
 * - Chapitre : groupé par numéro GP de la première séquence
 */
export async function importGanymedeGuide(guideId: string, jsonData: any) {
  await requireGuideWriteAccess("import-guide", 10);

  const guide = await db.optimizedGuide.findUnique({ where: { id: guideId } });
  if (!guide) return { success: false, error: "Guide introuvable" };

  const steps: any[] = jsonData.steps ?? [];

  // load existing milestones to do smart upsert and avoid deleting player progress cascades
  const existingMilestones = await db.guideMilestone.findMany({
    where: { guideId },
    include: { sequences: true }
  });

  // Pré-charger les sous-guides importés pour résoudre ganymadeId → "GP1", "GP2"...
  const importedSubs = await db.subGuideData.findMany({
    select: { ganymadeId: true, guideRef: true }
  });
  const idToRefMap = new Map<number, string>();
  importedSubs.forEach(s => idToRefMap.set(s.ganymadeId, s.guideRef));

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let noProperTitle = 0;
  let order = 1;

  // Helper: extract [GPX] prefix from any string
  const extractGpRef = (...sources: string[]): string | null => {
    for (const src of sources) {
      const m = src.match(/\[GP(\d+)\]/i);
      if (m) return `GP${m[1]}`;
    }
    return null;
  };

  // Helper: is this a garbage auto-generated Ganymède title?
  const isGarbageTitle = (t: string): boolean => {
    // "Étape 522097", "Step 1234", purely numeric, or < 3 chars
    if (/^[ÉEé]tape\s+\d+$/i.test(t.trim())) return true;
    if (/^Step\s+\d+$/i.test(t.trim())) return true;
    if (/^\d+$/.test(t.trim())) return true;
    if (t.trim().length < 3) return true;
    if (t.includes("Vous trouverez ici")) return true;
    if (t.includes("placeholder")) return true;
    return false;
  };

  const activeMilestoneIds = new Set<string>();

  // ── HTML entity decoder (server-side, no DOMParser) ─────────────────────
  const decodeHtmlEntities = (str: string): string =>
    str
      .replace(/&amp;/g, "&")
      .replace(/&nbsp;/g, " ")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&rsquo;/g, "'")
      .replace(/&lsquo;/g, "'")
      .replace(/&mdash;/g, "—")
      .replace(/&ndash;/g, "–")
      .replace(/&oelig;/g, "œ")
      .replace(/&Oelig;/g, "Œ")
      .replace(/&eacute;/g, "é")
      .replace(/&Eacute;/g, "É")
      .replace(/&agrave;/g, "à")
      .replace(/&Agrave;/g, "À")
      .replace(/&egrave;/g, "è")
      .replace(/&Egrave;/g, "È")
      .replace(/&ugrave;/g, "ù")
      .replace(/&acirc;/g, "â")
      .replace(/&ecirc;/g, "ê")
      .replace(/&icirc;/g, "î")
      .replace(/&ocirc;/g, "ô")
      .replace(/&ucirc;/g, "û")
      .replace(/&ccedil;/g, "ç")
      .replace(/&#\d+;/g, "") // strip remaining numeric entities
      .replace(/\s+/g, " ")
      .trim();

  for (const step of steps) {
    const html: string = step.web_text ?? "";

    // ── SKIP: Étapes tutoriel Ganymède ─────────────────────────────────────
    // La première étape de GP0 is always the internal tutorial "Guide utilisateur Ganymède"
    const isGanymedeTuto = html.includes("Guide utilisateur Ganymède") ||
      html.includes("guide-utilisateur-ganymede") ||
      (step.name ?? "").includes("Guide utilisateur");
    if (isGanymedeTuto) { skipped++; continue; }

    // ── 1. TITRE ─────────────────────────────────────────────────────────────
    let rawTitle: string | null = null;

    // P1: step.name si non-garbage
    const stepName = (step.name as string | undefined)?.trim() ?? "";
    if (stepName && !isGarbageTitle(stepName)) rawTitle = stepName;

    // P2: Zone "Objectifs :" dans le HTML — extrait le texte complet en strippant les tags
    if (!rawTitle) {
      // Match everything after "Objectifs :" up to the next block-level closing tag
      const objMatch = html.match(/Objectifs?\s*:([\s\S]{3,400}?)(?:<\/p>|<\/div>|<br|\n\n)/i);
      if (objMatch) {
        let objHtml = objMatch[1];
        // Preserve image alt/title
        objHtml = objHtml.replace(/<img[^>]+alt=["']([^"']+)["'][^>]*>/gi, " $1 ");
        objHtml = objHtml.replace(/<img[^>]+title=["']([^"']+)["'][^>]*>/gi, " $1 ");
        const plain = objHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        const decoded = decodeHtmlEntities(plain).substring(0, 150);
        if (decoded.length >= 3 && !isGarbageTitle(decoded)) rawTitle = decoded;
      }
    }

    // P3: Premier texte en <strong> (souvent le titre réel de la phase)
    if (!rawTitle) {
      const m = html.match(/<strong[^>]*>\s*([^<]{4,100})\s*<\/strong>/i);
      if (m) {
        const candidate = decodeHtmlEntities(m[1]);
        if (!isGarbageTitle(candidate)) rawTitle = candidate;
      }
    }

    // P4: Premier <h1>/<h2>/<h3> dans le HTML
    if (!rawTitle) {
      const m = html.match(/<h[123][^>]*>\s*([^<]{4,100})\s*<\/h[123]>/i);
      if (m) rawTitle = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ""));
    }

    // Fallback séquentiel propre (PAS l'ID Ganymède)
    if (!rawTitle || isGarbageTitle(rawTitle)) {
      noProperTitle++;
      rawTitle = null; // On va chercher depuis la séquence plus bas
    }

    // ── 2. PARSE DES SOUS-GUIDES RÉFÉRENCÉS ─────────────────────────────────
    const guideStepPattern = /data-type="guide-step"[^>]*>/gi;
    const attrExtract = (tag: string, attr: string): string => {
      const m = tag.match(new RegExp(`${attr}="([^"]*)"`));
      return m?.[1] ?? "";
    };

    const sequences: {
      ref: string; name: string; stepFrom?: number; stepTo?: number;
      note?: string; isResume?: boolean
    }[] = [];
    const seenRefs = new Set<string>();

    let tagMatch: RegExpExecArray | null;
    guideStepPattern.lastIndex = 0;
    while ((tagMatch = guideStepPattern.exec(html)) !== null) {
      const fullTag = tagMatch[0];
      const ganymadeId = attrExtract(fullTag, "guideid");
      const guideName  = attrExtract(fullTag, "guidename");
      const label      = attrExtract(fullTag, "label");

      let ref = ganymadeId ? idToRefMap.get(parseInt(ganymadeId)) ?? null : null;
      if (!ref) ref = extractGpRef(guideName, label);
      if (!ref && ganymadeId) {
        const tagIdx = tagMatch.index;
        const ctx = html.substring(Math.max(0, tagIdx - 100), tagIdx + 600);
        ref = extractGpRef(ctx);
      }
      if (!ref && ganymadeId) ref = `GP_ID${ganymadeId}`;

      if (!ref || seenRefs.has(ref)) continue;
      seenRefs.add(ref);

      const cleanName = (guideName || label)
        .replace(/^\[GP\d+\]\s*/i, "")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .trim() || ref;

      const tagIdx = tagMatch.index;
      const surrounding = html
        .substring(Math.max(0, tagIdx - 300), tagIdx + 600)
        .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      const fullCtx = label + " " + surrounding;

      const rangeM = fullCtx.match(/de l['']?[eé]tape\s+(\d+)\s+(?:[àa]|jusqu['']?[àa])\s+(?:l['']?[eé]tape\s+)?(\d+)/i);
      const toOnlyM = fullCtx.match(/jusqu['']?[àa]\s+l['']?[eé]tape\s+(\d+)/i);

      const stepFrom = rangeM ? parseInt(rangeM[1]) : undefined;
      const stepTo   = rangeM ? parseInt(rangeM[2]) : (toOnlyM ? parseInt(toOnlyM[1]) : undefined);
      const isResume = /reprenez|reprendre/i.test(fullCtx);

      const noteM = surrounding.match(/SANS\s+([^<.]{5,60})/i);
      const note = noteM ? `⚠️ SANS ${noteM[1].trim()}` : undefined;

      sequences.push({ ref, name: cleanName, stepFrom, stepTo, note, isResume });
    }

    if (!rawTitle && sequences.length > 0) {
      const s = sequences[0];
      rawTitle = s.stepTo
        ? `${s.name} (étapes ${s.stepFrom ?? 1}→${s.stepTo})`
        : s.name;
    }

    let description = html
      .replace(/<input[^>]*type="checkbox"[^>]*>/g, "")
      .replace(/<p[^>]*>\s*<\/p>/g, "")
      .trim();

    if (description.includes("Vous trouverez ici") || description.length < 10) {
      description = "";
    }

    if (!rawTitle && !description && sequences.length === 0) {
      skipped++;
      continue;
    }

    if (!rawTitle) rawTitle = `Étape ${order}`;

    const isBonus   = /[ée]tape\s+bonus|partie\s+bonus/i.test(html + " " + (step.name ?? ""));
    const isDofus   = /\bdofus\b/i.test(rawTitle + " " + html.substring(0, 500));
    const isDonjon  = /\bdonjon\b/i.test(rawTitle) || html.includes("tag-dungeon");

    const type        = isDofus ? "DOFUS" : isDonjon ? "DONJON" : isBonus ? "PREREQUIS" : "QUETE_SERIE";
    const accentColor = isDofus ? "#f59e0b" : isDonjon ? "#8b5cf6" : isBonus ? "#a855f7" : "#10b981";

    const firstSeq   = sequences[0];
    const gpNumMatch  = firstSeq?.ref.match(/\d+/);
    const chapterNum  = gpNumMatch ? parseInt(gpNumMatch[0]) : 0;
    const chapterLabel = firstSeq ? `[${firstSeq.ref}] ${firstSeq.name}` : "Introduction";

    // SMART MATCHING: Find if a milestone already exists at this order, or with a similar title
    const existing = existingMilestones.find(
      m => m.order === order || m.title.toLowerCase() === rawTitle?.toLowerCase()
    );

    let milestoneId: string;
    if (existing) {
      milestoneId = existing.id;
      await db.guideMilestone.update({
        where: { id: milestoneId },
        data: {
          title: rawTitle,
          description: description || null,
          type,
          chapter: chapterNum,
          chapterLabel,
          accentColor,
          order,
          isOptional: isBonus,
        }
      });
      // Delete old sequences to refresh them
      await db.guideSequence.deleteMany({ where: { milestoneId } });
      updated++;
    } else {
      const newMilestone = await db.guideMilestone.create({
        data: {
          guideId,
          title: rawTitle,
          description: description || null,
          type,
          chapter: chapterNum,
          chapterLabel,
          accentColor,
          order,
          posX: (order % 4) * 220,
          posY: Math.floor((order - 1) / 4) * 160,
          isOptional: isBonus,
        },
      });
      milestoneId = newMilestone.id;
      created++;
    }

    activeMilestoneIds.add(milestoneId);

    for (let i = 0; i < sequences.length; i++) {
      const seq = sequences[i];
      await db.guideSequence.create({
        data: {
          milestoneId,
          subGuideRef: seq.ref,
          subGuideName: seq.name,
          stepFrom: seq.stepFrom,
          stepTo: seq.stepTo,
          note: seq.note,
          isResume: seq.isResume,
          isOptional: isBonus,
          order: i + 1,
        },
      });
    }

    order++;
  }

  // Delete milestones that are no longer part of this guide
  const toDelete = existingMilestones.filter(m => !activeMilestoneIds.has(m.id));
  if (toDelete.length > 0) {
    await db.guideMilestone.deleteMany({
      where: {
        id: { in: toDelete.map(m => m.id) }
      }
    });
  }

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideId,
    metadata: { op: "import-ganymede-guide", created, updated, deleted: toDelete.length },
  });

  revalidatePath("/god/dofus-guides");
  return {
    success: true,
    created,
    updated,
    deleted: toDelete.length,
    skipped,
    noProperTitle,
    message: `✅ Import intelligent terminé. Créés : ${created}, Mis à jour : ${updated}, Supprimés : ${toDelete.length}. ${skipped} ignorés.`,
  };
}

// ---------------------------------------------------------------------------
// PIXEL-PERFECT WORLD MAP RESOLVER
// ---------------------------------------------------------------------------

let cachedWorldMap: any = null;
let cachedWorlds: any[] = [];

function loadMapData() {
  if (cachedWorldMap && cachedWorlds && cachedWorlds.length > 0) {
    return { worldMap: cachedWorldMap, worlds: cachedWorlds };
  }

  try {
    const fs = require("fs");
    const path = require("path");

    const worldMapPath = path.join(process.cwd(), "public", "game-data", "worldmap.json");
    const worldsPath = path.join(process.cwd(), "public", "game-data", "worlds.json");

    if (fs.existsSync(worldMapPath) && fs.existsSync(worldsPath)) {
      cachedWorldMap = JSON.parse(fs.readFileSync(worldMapPath, "utf8"));
      cachedWorlds = JSON.parse(fs.readFileSync(worldsPath, "utf8"));
    }
  } catch (e) {
    logger.error("Failed to load map data on server side:", e);
  }

  return { worldMap: cachedWorldMap, worlds: cachedWorlds };
}

/**
 * Resolves the precise world map ID for a given coordinate [x, y] using context matching to avoid false positives.
 */
async function resolveMapWorldId(x: number, y: number, textContext?: string): Promise<{ success: boolean; worldId: number }> {
  try {
    const { worldMap, worlds } = loadMapData();
    if (!worldMap || !worldMap.maps) {
      return { success: true, worldId: 1 }; // Default fallback
    }

    // Find all candidate maps matching coordinates
    const candidateMaps = worldMap.maps.filter((m: any) => m.x === x && m.y === y);

    if (candidateMaps.length === 0) {
      return { success: true, worldId: 1 };
    }

    if (candidateMaps.length === 1) {
      return { success: true, worldId: candidateMaps[0].worldMap };
    }

    // Multiple maps exist at [x, y]! Resolve ambiguity via semantic context
    const txt = (textContext || "").toLowerCase();

    // If all maps are from the same world, no ambiguity
    const candidateWorldIds = Array.from(new Set(candidateMaps.map((m: any) => m.worldMap))) as number[];
    if (candidateWorldIds.length === 1) {
      return { success: true, worldId: candidateWorldIds[0] };
    }

    let bestWorldId = candidateWorldIds[0];
    let bestScore = -1;

    for (const map of candidateMaps) {
      let score = 0;

      // 1. Subarea name matching
      const subarea = worldMap.subareas?.find((s: any) => s.id === map.subAreaId);
      if (subarea) {
        const subareaNameFr = (typeof subarea.name === "string" ? subarea.name : subarea.name?.fr || "").toLowerCase();
        const subareaNameEn = (subarea.name?.en || "").toLowerCase();

        if (subareaNameFr && txt.includes(subareaNameFr)) {
          score += 150; // Exact subarea name is a highly confident match
        } else if (subareaNameFr) {
          const words = subareaNameFr.split(/\s+/).filter((w: string) => w.length > 3);
          for (const w of words) {
            if (txt.includes(w)) {
              score += 30; // Partial word matching
            }
          }
        }

        if (subareaNameEn && txt.includes(subareaNameEn)) {
          score += 80;
        }
      }

      // 2. World name matching
      const worldObj = worlds?.find((w: any) => w.id === map.worldMap);
      if (worldObj) {
        const worldNameFr = (worldObj.name?.fr || "").toLowerCase();
        const worldNameEn = (worldObj.name?.en || "").toLowerCase();

        if (worldNameFr && txt.includes(worldNameFr)) {
          score += 200; // Perfect world name match
        }
        if (worldNameEn && txt.includes(worldNameEn)) {
          score += 100;
        }
      }

      // 3. Coordinate world ID mapping helper keywords
      if (map.worldMap === 2 && (txt.includes("incarnam") || txt.includes("débutant") || txt.includes("ganymède"))) {
        score += 180;
      }
      if (map.worldMap === 4 && (txt.includes("minotoror") || txt.includes("labyrinthe"))) {
        score += 180;
      }
      if (map.worldMap === 5 && (txt.includes("dragon cochon") || txt.includes("dragon-cochon") || txt.includes("porcos"))) {
        score += 180;
      }
      if (map.worldMap === 6 && (txt.includes("corbac") || txt.includes("bibliothèque"))) {
        score += 180;
      }
      if (map.worldMap === 7 && (txt.includes("givrefoux") || txt.includes("frigost") || txt.includes("caverne"))) {
        score += 180;
      }
      if (map.worldMap === 8 && (txt.includes("méphitique") || txt.includes("canal") || txt.includes("canaux"))) {
        score += 180;
      }
      if (map.worldMap === 9 && (txt.includes("brâkmar") || txt.includes("brakmar") || txt.includes("entrailles"))) {
        score += 180;
      }
      if (map.worldMap === 10 && (txt.includes("canopée") || txt.includes("canopee") || txt.includes("arbre klip"))) {
        score += 180;
      }

      // Default slight bias to World of Twelve if no clear match exists
      if (map.worldMap === 1) {
        score += 2;
      }

      if (score > bestScore) {
        bestScore = score;
        bestWorldId = map.worldMap;
      }
    }

    return { success: true, worldId: bestWorldId };
  } catch (err) {
    logger.error("Failed to resolve map world:", err);
    return { success: false, worldId: 1 };
  }
}

/**
 * Zaaps connus (`public/game-data/zaaps.json`) — chargés une fois par process :
 * le guide appelle cette action à chaque survol de coordonnée.
 */
let cachedZaaps: ZaapEntry[] | null = null;

function loadZaaps(): ZaapEntry[] {
  if (cachedZaaps) return cachedZaaps;
  try {
    const zaapsPath = path.join(process.cwd(), "public", "game-data", "zaaps.json");
    if (fs.existsSync(zaapsPath)) {
      const parsed = JSON.parse(fs.readFileSync(zaapsPath, "utf8"));
      if (Array.isArray(parsed)) cachedZaaps = parsed as ZaapEntry[];
    }
  } catch (e) {
    logger.error("Failed to load zaaps on server side:", e);
  }
  return cachedZaaps ?? [];
}

export type NearestZaapInfo = {
  name: string;
  x: number;
  y: number;
  /** Distance de Manhattan en maps. */
  dist: number;
  /** Faux = repli hors monde : le monde de la position n'a aucun zaap. */
  sameWorld: boolean;
};

export type ResolvedMapPosition = {
  success: boolean;
  worldId: number;
  /** Zaap le plus proche, ou `null` si aucun zaap n'est exploitable. */
  nearestZaap: NearestZaapInfo | null;
};

/**
 * Résout le monde d'une coordonnée ET le zaap le plus proche (GPS).
 *
 * Le calcul du « zaap le plus proche » existait uniquement côté worldmap, sans
 * tenir compte du monde : dans un monde sans zaap (dimensions, sous-sols) il
 * proposait un zaap du Monde des Douze à des centaines de maps. On expose donc la
 * version durcie (`findNearestZaap`, `src/lib/nearest-zaap.ts`) au guide
 * Sylvestre, à son overlay et à la page publique — une seule source de vérité.
 */
export async function resolveMapWorldAction(
  x: number,
  y: number,
  textContext?: string,
  worldId?: number | null
): Promise<ResolvedMapPosition> {
  // Monde explicite (`pos_tags.worldId`) : il prime sur la résolution par texte,
  // qui ne lit que `[x,y]` et peut tomber sur une case présente dans plusieurs mondes.
  const requestedWorld =
    typeof worldId === "number" && Number.isSafeInteger(worldId) && worldId > 0
      ? worldId
      : null;
  const base =
    requestedWorld !== null
      ? { success: true, worldId: requestedWorld }
      : await resolveMapWorldId(x, y, textContext);

  // Position non numérique : aucune invention de GPS.
  const nearest = base.success && Number.isFinite(x) && Number.isFinite(y)
    ? findNearestZaap(loadZaaps(), { x, y, worldId: base.worldId })
    : null;

  return {
    success: base.success,
    worldId: base.worldId,
    nearestZaap: nearest
      ? { name: nearest.zaap.name, x: nearest.zaap.x, y: nearest.zaap.y, dist: nearest.distance, sameWorld: nearest.sameWorld }
      : null,
  };
}

// ─── Rush Timeline Actions ──────────────────────────────────────────────────

/**
 * (God) Toggle isUnderConstruction / displayMode sur un guide.
 */
export async function updateGuideSettings(
  guideId: string,
  data: { isUnderConstruction?: boolean; displayMode?: "TREE" | "TIMELINE"; isActive?: boolean }
) {
  await requireGuideAccess();

  const guide = await db.optimizedGuide.update({
    where: { id: guideId },
    data,
  });

  await logGodWrite({
    action: "GOD_GUIDE_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guideId,
    metadata: { op: "update-guide-settings", data },
  });

  revalidatePath("/god/dofus-guides");
  return { success: true, guide };
}

/**
 * Retourne tous les guides avec displayMode=TIMELINE qui sont actifs.
 */
export async function getTimelineGuides(guildId: string) {
  const ctx = await getUserContext(guildId);
  if (!ctx.isAuthenticated) throw new Error("Non autorisé");

  const guides = await db.optimizedGuide.findMany({
    where: { displayMode: "TIMELINE", isActive: true },
    include: {
      milestones: {
        orderBy: [{ chapter: "asc" }, { order: "asc" }],
        include: {
          sequences: { orderBy: { order: "asc" } },
          playerProgress: ctx.profileId
            ? { where: { profileId: ctx.profileId } }
            : { where: { profileId: "__NONE__" } },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return { success: true, guides };
}

// ─── Rush Sylvestre God Actions ────────────────────────────────────────────────

/**
 * (God) Récupère ou crée le guide Rush Sylvestre.
 * Le guide est automatiquement créé avec displayMode=TIMELINE si absent.
 */
export async function getOrCreateRushSylvestreGuide() {
  await requireRushAccess();

  let guide = await db.optimizedGuide.findUnique({
    where: { slug: "rush-sylvestre" },
    include: {
      milestones: {
        orderBy: [{ chapter: "asc" }, { order: "asc" }],
        include: {
          sequences: {
            orderBy: { order: "asc" },
            include: { dungeon: true }
          },
          children: { orderBy: [{ position: "asc" }, { order: "asc" }] },
        },
      },
    },
  });

  if (!guide) {
    guide = await db.optimizedGuide.create({
      data: {
        slug: "rush-sylvestre",
        name: "Rush Sylvestre",
        description: "Guide communautaire de rush Dofus Sylvestre — suis ta progression étape par étape et coordonne-toi avec la guilde.",
        displayMode: "TIMELINE",
        isActive: true,
        isUnderConstruction: true,
      },
      include: {
        milestones: {
          orderBy: [{ chapter: "asc" }, { order: "asc" }],
          include: {
            sequences: {
              orderBy: { order: "asc" },
              include: { dungeon: true }
            },
            children: { orderBy: [{ position: "asc" }, { order: "asc" }] },
          },
        },
      },
    });
  }

  // Resolve all dungeons from dungeonIds for each sequence
  if (guide) {
    const allDungeonIds = new Set<string>();
    for (const ms of guide.milestones) {
      for (const seq of ms.sequences) {
        if (Array.isArray((seq as any).dungeonIds)) {
          for (const did of (seq as any).dungeonIds) {
            if (did) allDungeonIds.add(did);
          }
        }
      }
    }
    if (allDungeonIds.size > 0) {
      const dungeons = await db.dungeon.findMany({
        where: { id: { in: Array.from(allDungeonIds) } },
        select: { id: true, name: true, bossName: true, imageUrl: true }
      });
      const dungeonMap = new Map(dungeons.map(d => [d.id, d]));
      for (const ms of guide.milestones) {
        for (const seq of ms.sequences) {
          const ids = (seq as any).dungeonIds as string[] | undefined;
          // Un donjon peut être OPTIONNEL (sous-ensemble de `dungeonIds`) : la surface a
          // besoin du drapeau pour ne pas verrouiller la quête avec un donjon facultatif.
          const optionalIds = new Set(((seq as any).dungeonOptionalIds as string[] | undefined) ?? []);
          if (ids && ids.length > 0) {
            (seq as any).dungeons = ids
              .map(id => dungeonMap.get(id))
              .filter(Boolean)
              .map(d => ({ ...d, isOptional: optionalIds.has(d!.id) }));
          }
        }
      }
    }
  }

  return guide;
}

/**
 * (God) Seed le guide Rush Sylvestre depuis le dataset Laniyelle curé.
 * - DRY-RUN par défaut (`apply:false`) : renvoie un aperçu sans rien écrire.
 * - Idempotent & NON destructif : ne crée que les milestones/séquences absents
 *   (clé = titre du milestone / nom de séquence). Aucun écrasement des retouches GOD.
 */
// ─────────────────────────────────────────────────────────────────────────────
// Enrichissement NON destructif — réutilisé par le bouton « Importer » (seed).
// Logique identique à scripts/seed-rush-sylvestre-enriched-cli.mjs : lit
// `rush-sylvestre-guide.enriched.json`, retrouve chaque GuideSequence par
// subGuideRef normalisé et remplit UNIQUEMENT les champs vides (jamais d'écrasement).
// ─────────────────────────────────────────────────────────────────────────────
function enrNorm(s = "") {
  return (s || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019']/g, " ").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function enrNormK(s = "") {
  return enrNorm((s || "").replace(/œ/gi, "oe").replace(/æ/gi, "ae"));
}
const enrClean = (s = "") => (s || "").replace(/[.!?\u00a0]+$/g, "");
function enrTagKey(t: any = {}) {
  return `${t.type || ""}|${t.name || ""}|${t.level ?? ""}|${t.count ?? ""}`;
}
function enrMergeTags(existing: any[], incoming: any[]) {
  const out = Array.isArray(existing) ? [...existing] : [];
  const seen = new Set(out.map(enrTagKey));
  for (const t of incoming) { const k = enrTagKey(t); if (!seen.has(k)) { out.push(t); seen.add(k); } }
  return out;
}
function enrBuildUpdate(seq: any, q: any) {
  const data: any = {};
  if (q.dofusdbUrl && !seq.dofusdbUrl) data.dofusdbUrl = q.dofusdbUrl;
  if (q.dofuspourlesnoobsUrl && !seq.dofuspourlesnoobsUrl) data.dofuspourlesnoobsUrl = q.dofuspourlesnoobsUrl;
  if (q.questDbIds && Array.isArray(q.questDbIds) && q.questDbIds.length && (!Array.isArray(seq.questDbIds) || !seq.questDbIds.length)) data.questDbIds = q.questDbIds;
  if (q.mapPositions && Array.isArray(q.mapPositions) && q.mapPositions.length && (!Array.isArray(seq.mapPositions) || !seq.mapPositions.length)) data.mapPositions = q.mapPositions;
  // Cité : on n'écrit qu'un CAMP reconnu, jamais un rang.
  //
  // Le payload enrichi porte un **rang** dans `alignReq` (1…99 : la position de la quête
  // dans la série) et le camp dans `alignment.camp` — mesuré le 27/10/2026 : **104**
  // entrées numériques. Écrire ce rang dans `alignReq` **masquait** la quête pour tout le
  // monde : la route est fail-closed sur une cité inconnue (`isSequenceOnRoute`). Le champ
  // legacy `alignOrderReq` (seuil de niveau) n'est plus écrit du tout (S5-1).
  if (seq.alignReq == null) {
    const camp = normalizeAlignmentCamp(q.alignment?.camp);
    if (camp) data.alignReq = camp;
  }
  if (q.dungeonIds && Array.isArray(q.dungeonIds) && q.dungeonIds.length && (!Array.isArray(seq.dungeonIds) || !seq.dungeonIds.length)) data.dungeonIds = q.dungeonIds;
  // Positions GPS : mapPositions (structuré x,y) -> tag « pos_tags » (lu par GOD/Dashboard/Overlay).
  // L'UI ne consomme que activityTags[pos_tags], jamais mapPositions directement.
  const incomingTags = Array.isArray(q.activityTags) ? [...q.activityTags] : [];
  const hasPosTag = Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => t.type === "pos_tags");
  if (!hasPosTag && Array.isArray(q.mapPositions) && q.mapPositions.length) {
    incomingTags.push({ type: "pos_tags", name: q.mapPositions.map((p: any) => `${p.x}, ${p.y}`).join(" ; "), worldId: 1 });
  }
  if (incomingTags.length) {
    const merged = enrMergeTags(seq.activityTags || [], incomingTags);
    if (merged.length !== (Array.isArray(seq.activityTags) ? seq.activityTags.length : 0)) data.activityTags = merged;
  }
  return data;
}

async function enrichRushSylvestreSequences(opts: { apply?: boolean } = {}) {
  const apply = !!opts.apply;
  let enriched: { quests?: any[] };
  try {
    enriched = JSON.parse(fs.readFileSync(path.join(process.cwd(), "src/data/rush-sylvestre-guide.enriched.json"), "utf8"));
  } catch {
    return { dryRun: !apply, matched: 0, unmatched: 0, updates: 0, error: "fichier enrichi introuvable" };
  }
  const quests = Array.isArray(enriched.quests) ? enriched.quests : [];
  if (!quests.length) return { dryRun: !apply, matched: 0, unmatched: 0, updates: 0 };

  const guide = await db.optimizedGuide.findUnique({
    where: { slug: "rush-sylvestre" },
    include: { milestones: { include: { sequences: true } } },
  });
  if (!guide) return { dryRun: !apply, matched: 0, unmatched: 0, updates: 0 };

  const byRef = new Map<string, any[]>();
  let totalSeqs = 0;
  for (const ms of guide.milestones) {
    for (const s of ms.sequences) {
      totalSeqs++;
      const k = enrNormK(enrClean(s.subGuideRef));
      if (!byRef.has(k)) byRef.set(k, []);
      byRef.get(k)!.push(s);
    }
  }

  let matched = 0, unmatched = 0, updates = 0;
  const toWrite: { id: string; data: any }[] = [];
  const fieldsCount: Record<string, number> = {};
  for (const q of quests) {
    const matches = byRef.get(enrNormK(enrClean(q.name))) || [];
    if (!matches.length) { unmatched++; continue; }
    matched++;
    for (const seq of matches) {
      const data = enrBuildUpdate(seq, q);
      const keys = Object.keys(data);
      if (keys.length) {
        toWrite.push({ id: seq.id, data });
        updates++;
        for (const f of keys) fieldsCount[f] = (fieldsCount[f] || 0) + 1;
      }
    }
  }

  if (apply) {
    for (const w of toWrite) await db.guideSequence.update({ where: { id: w.id }, data: w.data });
  }
  return { dryRun: !apply, matched, unmatched, updates, totalSeqs, fieldsCount };
}


export async function seedRushSylvestreFromGuide(opts: { apply?: boolean } = {}) {
  await requireRushAccess();
  const apply = !!opts.apply;

  const raw = fs.readFileSync(path.join(process.cwd(), "src/data/rush-sylvestre-guide.json"), "utf8");
  const data = JSON.parse(raw) as {
    meta?: any;
    preparation: { metiers: { name: string; level: number }[]; items: { name: string; quantity: number; imageUrl?: string | null }[] };
    milestones: {
      order?: number;
      chapter?: number;
      chapterLabel?: string;
      title: string;
      type?: string;
      description?: string | null;
      dofusId?: string | null;
      accentColor?: string | null;
      imageUrl?: string | null;
      tips?: string | null;
      sequences: {
        order?: number;
        subGuideName?: string;
        subGuideRef?: string;
        name?: string;
        dofuspourlesnoobsUrl?: string | null;
        dofusdbUrl?: string | null;
        alignReq?: string | null;
        dungeonNames?: string[];
        dungeonDbIds?: number[];
        mapPositions?: any;
        activityTags?: any[];
        tips?: string | null;
        note?: string | null;
      }[];
    }[];
  };

  const guide = await getOrCreateRushSylvestreGuide();
  const seedSource = (guide.rushUIConfig as { seedSource?: string } | null)?.seedSource;
  if (seedSource) {
    return {
      success: false as const,
      error: "Ce guide est issu du seed Trame : l'import legacy est désactivé.",
    };
  }
  const existingMs = await db.guideMilestone.findMany({
    where: { guideId: guide.id },
    include: {
      sequences: {
        select: { id: true, subGuideName: true, subGuideRef: true, order: true },
      },
    },
  });

  const normKey = (s?: string | null) =>
    (s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "");

  const existingMsMap = new Map(existingMs.map((m) => [normKey(m.title), m]));

  // ── Résolution / Cache des donjons internes ──
  const allDbDungeons = await db.dungeon.findMany({
    select: { id: true, name: true, bossName: true, slug: true, dofusdbId: true, imageUrl: true },
  });
  const dungeonByName = new Map<string, typeof allDbDungeons[0]>();
  const dungeonByBoss = new Map<string, typeof allDbDungeons[0]>();
  const dungeonByDbId = new Map<number, typeof allDbDungeons[0]>();
  allDbDungeons.forEach((d) => {
    dungeonByName.set(normKey(d.name), d);
    dungeonByBoss.set(normKey(d.bossName), d);
    if (d.dofusdbId) dungeonByDbId.set(d.dofusdbId, d);
  });

  const resolveOrCreateDungeon = async (djTag: any): Promise<string | null> => {
    const nName = normKey(djTag.name);
    const nBoss = normKey(djTag.bossName);
    let found = dungeonByName.get(nName) || dungeonByBoss.get(nBoss);
    if (!found && djTag.id && !isNaN(Number(djTag.id))) {
      found = dungeonByDbId.get(Number(djTag.id));
    }
    if (found) return found.id;

    if (!apply) return "dry-run-dungeon-id";

    // Si le donjon n'existe pas encore en DB, le créer avec un slug unique
    try {
      const boss = djTag.bossName || djTag.name || "Boss";
      const baseSlug = boss
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      let slug = baseSlug;
      let counter = 1;
      while (await db.dungeon.findUnique({ where: { slug } })) {
        slug = `${baseSlug}-${counter++}`;
      }

      const createdDj = await db.dungeon.create({
        data: {
          name: djTag.name || "Donjon",
          bossName: boss,
          slug,
          level: Number(djTag.level) || 100,
          imageUrl: djTag.imageUrl || null,
          dofusdbId: djTag.id && !isNaN(Number(djTag.id)) ? Number(djTag.id) : null,
        },
      });
      dungeonByName.set(normKey(createdDj.name), createdDj);
      dungeonByBoss.set(normKey(createdDj.bossName), createdDj);
      return createdDj.id;
    } catch {
      return null;
    }
  };

  const plan = {
    milestones: data.meta?.milestonesCount ?? data.milestones.length,
    sequences: data.meta?.sequencesCount ?? 0,
    items: data.meta?.itemsTaggedCount ?? 0,
    dungeons: data.meta?.dungeonMatchesCount ?? 0,
    coords: data.meta?.coordsCount ?? 0,
    prereqs: data.meta?.prereqLinksCount ?? 0,
  };

  if (!apply) {
    return {
      success: true,
      dryRun: true,
      plan,
      guideId: guide.id,
      existingMilestones: existingMs.length,
      created: { milestones: 0, sequences: 0 },
    };
  }

  // ── Phase 0 : Nettoyage des milestones orphelins et doublons de séquences ──
  const jsonTitleKeys = new Set(data.milestones.map((ms) => normKey(ms.title)));

  // Supprimer les milestones en DB dont le titre ne correspond plus à aucun entrée du JSON
  const orphanMilestones = existingMs.filter((m) => !jsonTitleKeys.has(normKey(m.title)));
  if (orphanMilestones.length > 0) {
    await db.guideSequence.deleteMany({
      where: { milestoneId: { in: orphanMilestones.map((m) => m.id) } },
    });
    await db.guideMilestone.deleteMany({
      where: { id: { in: orphanMilestones.map((m) => m.id) } },
    });
    orphanMilestones.forEach((m) => existingMsMap.delete(normKey(m.title)));
  }

  // Dédupliquer les séquences dans chaque milestone existant (par subGuideName)
  let totalDuplicateSequencesDeleted = 0;
  for (const m of existingMs) {
    if (!jsonTitleKeys.has(normKey(m.title))) continue; // sera supprimé ci-dessus
    const seenNames = new Map<string, string>(); // normKey -> id à garder (premier trouvé)
    const toDelete: string[] = [];
    for (const s of (m.sequences || [])) {
      const k = normKey(s.subGuideName);
      if (!k) continue;
      if (seenNames.has(k)) {
        toDelete.push(s.id); // doublon — on supprime les suivants
      } else {
        seenNames.set(k, s.id);
      }
    }
    if (toDelete.length > 0) {
      await db.guideSequence.deleteMany({ where: { id: { in: toDelete } } });
      totalDuplicateSequencesDeleted += toDelete.length;
      // Mettre à jour le cache local pour éviter de re-résoudre des IDs supprimés
      m.sequences = m.sequences.filter((s) => !toDelete.includes(s.id));
    }
  }

  // ── Synchronisation réelle (milestones & séquences) ──
  const stats = {
    milestonesCreated: 0,
    milestonesUpdated: 0,
    sequencesCreated: 0,
    sequencesUpdated: 0,
    orphanMilestonesDeleted: orphanMilestones.length,
    duplicateSequencesDeleted: totalDuplicateSequencesDeleted,
  };

  // Traiter tous les milestones du JSON
  for (let mIdx = 0; mIdx < data.milestones.length; mIdx++) {
    const ms = data.milestones[mIdx];
    const msKey = normKey(ms.title);
    let milestoneRecord = existingMsMap.get(msKey);

    if (!milestoneRecord) {
      milestoneRecord = (await db.guideMilestone.create({
        data: {
          guideId: guide.id,
          type: (ms.type as any) || "QUETE_SERIE",
          chapter: ms.chapter ?? (mIdx + 1),
          chapterLabel: ms.chapterLabel || ms.title.slice(0, 48),
          title: ms.title,
          description: syncQuestCountInDescription(ms.description, countQuestsInBlock(ms.sequences)),
          tips: ms.tips || null,
          order: ms.order ?? mIdx,
          dofusId: ms.dofusId || null,
          accentColor: ms.accentColor || "#64748b",
          imageUrl: ms.imageUrl || null,
        },
        include: {
          sequences: {
            select: { id: true, subGuideName: true, subGuideRef: true, order: true },
          },
        },
      })) as any;
      stats.milestonesCreated++;
      existingMsMap.set(msKey, milestoneRecord!);
    } else {
      await db.guideMilestone.update({
        where: { id: milestoneRecord.id },
        data: {
          type: (ms.type as any) || milestoneRecord.type,
          chapter: ms.chapter !== undefined ? ms.chapter : milestoneRecord.chapter,
          chapterLabel: ms.chapterLabel || milestoneRecord.chapterLabel,
          description: ms.description !== undefined ? syncQuestCountInDescription(ms.description, countQuestsInBlock(ms.sequences)) : milestoneRecord.description,
          tips: ms.tips !== undefined ? ms.tips : milestoneRecord.tips,
          order: ms.order !== undefined ? ms.order : milestoneRecord.order,
          dofusId: ms.dofusId || milestoneRecord.dofusId,
          accentColor: ms.accentColor || milestoneRecord.accentColor,
          imageUrl: ms.imageUrl || milestoneRecord.imageUrl,
        },
      });
      stats.milestonesUpdated++;
    }

    // Index des séquences existantes dans ce milestone
    const existingSeqMap = new Map<string, { id: string; subGuideName: string; subGuideRef: string }>();
    (milestoneRecord!.sequences || []).forEach((s) => {
      existingSeqMap.set(normKey(s.subGuideName), s);
      existingSeqMap.set(normKey(s.subGuideRef), s);
    });

    for (let sIdx = 0; sIdx < (ms.sequences || []).length; sIdx++) {
      const s = ms.sequences[sIdx];
      const seqName = s.subGuideName || s.subGuideRef || s.name || "Quête";
      const sKey = normKey(seqName);

      // Résoudre les donjons et remplacer l'id dans les tags par le CUID Prisma
      const resolvedDungeonIds: string[] = [];
      const updatedActivityTags = await Promise.all(
        (s.activityTags || []).map(async (tag: any) => {
          if (tag.type === "donjon") {
            const cuid = await resolveOrCreateDungeon(tag);
            if (cuid) {
              resolvedDungeonIds.push(cuid);
              return { ...tag, id: cuid };
            }
          }
          return tag;
        })
      );

      const seqData = {
        subGuideRef: seqName,
        subGuideName: seqName,
        dofuspourlesnoobsUrl: s.dofuspourlesnoobsUrl || null,
        dofusdbUrl: s.dofusdbUrl || null,
        // Camp normalisé : un rang (`alignReq: 50`) devient `null` — on n'invente jamais
        // une cité, et on ne masque jamais la quête (fail-closed de la route).
        alignReq: normalizeAlignmentCamp(s.alignReq) ?? null,
        dungeonId: resolvedDungeonIds[0] ?? null,
        dungeonIds: resolvedDungeonIds,
        mapPositions: s.mapPositions || undefined,
        activityTags: updatedActivityTags,
        tips: s.tips || null,
        note: s.note || null,
        order: s.order ?? sIdx,
      };

      const existingSeq = existingSeqMap.get(sKey);
      if (existingSeq) {
        // Mise à jour de la séquence sans casser son ID (progression membre préservée)
        await db.guideSequence.update({
          where: { id: existingSeq.id },
          data: seqData,
        });
        stats.sequencesUpdated++;
      } else {
        // Création de la séquence
        await db.guideSequence.create({
          data: {
            ...seqData,
            milestoneId: milestoneRecord!.id,
          },
        });
        stats.sequencesCreated++;
      }
    }
  }

  await logGodWrite({
    action: "GOD_DATABASE_SYNC",
    targetType: "DATA_SYNC",
    targetId: "rush-sylvestre",
    metadata: { op: "seed-unified-rush-sylvestre", dryRun: false, plan, stats },
  });

  revalidateRushContent();
  const created = {
    milestones: stats.milestonesCreated + stats.milestonesUpdated,
    sequences: stats.sequencesCreated + stats.sequencesUpdated,
  };
  return { success: true, dryRun: false, plan, stats, created, guideId: guide.id };
}

/**
 * (God) Met à jour les métadonnées du guide Rush Sylvestre.
 */
export async function updateRushSylvestreSettings(data: {
  name?: string;
  description?: string;
  isActive?: boolean;
  isUnderConstruction?: boolean;
  /** « En construction » de la PAGE PUBLIQUE (distinct de l'avis membres). */
  isPublicUnderConstruction?: boolean;
}) {
  await requireRushAccess();

  const guide = await db.optimizedGuide.update({
    where: { slug: "rush-sylvestre" },
    data,
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: "rush-sylvestre",
    metadata: { op: "update-rush-settings", data },
  });

  revalidateRushContent();
  // Le helper couvre la page **publique** `/guides/rush-sylvestre` (qui lit
  // `isPublicUnderConstruction` et est en ISR 1 h) : sans lui, le toggle God
  // mettrait jusqu'à une heure à s'y voir.
  return { success: true, guide };
}

/**
 * (God) Met à jour la config UI/UX du Rush (pense-bête + options modale de lancement).
 * Champ `OptimizedGuide.rushUIConfig` (JsonB). Si vide, les membres retombent sur les défauts.
 */
export async function updateRushUIConfig(data: { rushUIConfig: unknown }) {
  await requireRushAccess();

  const guide = await db.optimizedGuide.update({
    where: { slug: "rush-sylvestre" },
    data: { rushUIConfig: data.rushUIConfig as any },
  });

  await logGodWrite({
    action: "GOD_RUSH_UI_UPDATE",
    targetType: "DATA_SYNC",
    targetId: "rush-sylvestre",
    metadata: { op: "update-rush-ui-config", data: data.rushUIConfig },
  });

  revalidateRushContent();
  return { success: true, guide };
}

/**
 * (God) Upsert un chapitre (milestone) du Rush Sylvestre.
 */
export async function upsertRushMilestone(data: {
  id?: string;
  chapter: string;
  chapterLabel: string;
  label: string;
  description?: string;
  /** Image du bloc — disponible pour TOUS les types (immersion : elle se loge à
   *  droite du bloc côté membre, servie nue, sans cadre). */
  imageUrl?: string | null;
  accentColor?: string;
  isOptional?: boolean;
  order?: number;
  type?: any; // GuideMilestoneType enum
  tips?: string;
  /** Liens externes nommés des blocs Combat / Conseils (bornés par `rush-block-links`). */
  links?: unknown;
  dofusId?: string | null;
}) {
  await requireRushAccess();

  const guide = await db.optimizedGuide.findUniqueOrThrow({ where: { slug: "rush-sylvestre" } });

  const isSeparator = data.type === "SEPARATEUR";

  let parsedChapter = parseInt(data.chapter, 10);
  if (isNaN(parsedChapter)) {
    parsedChapter = isSeparator ? 0 : 1;
  }
  if (isSeparator) {
    parsedChapter = 0;
  }

  const chapterLabel = isSeparator ? "" : data.chapterLabel;
  const dofusId = isSeparator ? null : data.dofusId;
  const accentColor = data.accentColor ?? (isSeparator ? "#d4a853" : "#10b981");

  let milestone;
  if (data.id) {
    milestone = await db.guideMilestone.update({
      where: { id: data.id },
      data: {
        chapter: parsedChapter,
        chapterLabel,
        title: data.label,
        description: data.description,
        imageUrl: data.imageUrl ?? null,
        accentColor,
        isOptional: data.isOptional ?? false,
        order: data.order ?? 0,
        type: data.type ?? undefined,
        tips: data.tips,
        // Un update qui n'envoie pas `links` ne doit pas effacer les liens existants.
        ...(data.links !== undefined ? { links: normalizeRushBlockLinks(data.links) } : {}),
        dofusId,
      },
      include: {
        sequences: {
          orderBy: { order: "asc" },
          include: { dungeon: true }
        }
      },
    });
  } else {
    // Créneau d'insertion (`E3`) : quand le studio connaît la place du nouveau bloc — l'`order`
    // calculé par `findMilestoneInsertIndex` —, on **ouvre un créneau** au lieu d'empiler en fin
    // de guide puis de renuméroter tout le guide par un second appel (`reorderRushMilestones`).
    //
    // ⚠️ `order` est un `Int` (aucune position fractionnaire possible) : écrire `insertAt` sans
    // décaler les suivants créerait des **doublons d'`order`** (deux blocs à la même place, tri
    // instable). Le décalage et la création sont donc dans la **même transaction** : un seul
    // aller-retour, un état cohérent à tout instant (mesuré le 08/10/2026).
    const insertAt =
      typeof data.order === "number" && Number.isInteger(data.order) && data.order >= 0
        ? data.order
        : null;
    const targetOrder = insertAt ?? (await db.guideMilestone.count({ where: { guideId: guide.id } }));

    milestone = await db.$transaction(async (tx) => {
      if (insertAt !== null) {
        await tx.guideMilestone.updateMany({
          where: { guideId: guide.id, order: { gte: insertAt } },
          data: { order: { increment: 1 } },
        });
      }
      return tx.guideMilestone.create({
        data: {
          guideId: guide.id,
          type: data.type ?? "QUETE_SERIE",
          chapter: parsedChapter,
          chapterLabel,
          title: data.label,
          description: data.description,
          imageUrl: data.imageUrl ?? null,
          accentColor,
          isOptional: data.isOptional ?? false,
          order: targetOrder,
          tips: data.tips,
          links: normalizeRushBlockLinks(data.links),
          dofusId,
        },
        include: {
          sequences: {
            orderBy: { order: "asc" },
            include: { dungeon: true }
          }
        },
      });
    });
  }

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: data.id ?? `rush-chapter-${data.chapter}`,
    metadata: { op: data.id ? "update-rush-milestone" : "create-rush-milestone", label: data.label },
  });

  revalidateRushContent();
  return { success: true, milestone };
}

// ─── Sous-blocs d'un bloc (Tips / Obtention Dofus / Séparateur / Combat) ──────
const rushChildInputSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  milestoneId: z.string().min(1).max(64),
  type: z.enum(RUSH_CHILD_TYPES),
  title: z.string().trim().min(1).max(120),
  description: z.string().max(4000).optional().nullable(),
  tips: z.string().max(8000).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  dofusId: z.string().max(40).optional().nullable(),
  position: z.number().min(0).max(10000).optional(),
  links: z.unknown().optional(),
});

/**
 * (God) Crée un sous-bloc **dans** un bloc existant.
 *
 * Le sous-bloc ne participe ni à la progression ni à la route : il s'affiche à
 * `position` (intercalée avec l'ordre des quêtes, `9999` = fin du bloc). L'action
 * vérifie le bloc cible, borne chaque champ et trace l'écriture.
 */
export async function createRushMilestoneChild(input: unknown) {
  await requireRushWriteAccess("rush-block-child", 30, 60_000);
  const parsed = rushChildInputSchema.safeParse(input);
  if (!parsed.success) throw new Error("Sous-bloc invalide");
  const data = parsed.data;

  const milestone = await db.guideMilestone.findUnique({
    where: { id: data.milestoneId },
    select: { id: true },
  });
  if (!milestone) throw new Error("Bloc introuvable");

  const position = normalizeRushChildPosition(data.position ?? RUSH_CHILD_POSITION_END);
  const last = await db.guideMilestoneChild.aggregate({
    where: { milestoneId: milestone.id, position },
    _max: { order: true },
  });
  const child = await db.guideMilestoneChild.create({
    data: {
      milestoneId: milestone.id,
      type: data.type,
      title: data.title,
      description: data.description ?? null,
      tips: data.tips ?? null,
      links: data.links !== undefined ? normalizeRushBlockLinks(data.links) : undefined,
      imageUrl: data.imageUrl ?? null,
      accentColor: data.accentColor ?? null,
      dofusId: data.dofusId ?? null,
      position,
      order: (last._max.order ?? -1) + 1,
    },
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: child.id,
    metadata: { op: "create-rush-block-child", milestoneId: milestone.id, type: data.type },
  });
  revalidateRushContent();
  return { success: true, child };
}

/** (God) Met à jour un sous-bloc existant — le bloc cible ne change jamais. */
export async function updateRushMilestoneChild(input: unknown) {
  await requireRushWriteAccess("rush-block-child", 30, 60_000);
  const parsed = rushChildInputSchema.safeParse(input);
  if (!parsed.success || !parsed.data.id) throw new Error("Sous-bloc invalide");
  const data = parsed.data;

  const existing = await db.guideMilestoneChild.findUnique({
    where: { id: data.id },
    select: { id: true, milestoneId: true },
  });
  if (!existing) throw new Error("Sous-bloc introuvable");
  if (existing.milestoneId !== data.milestoneId) throw new Error("Sous-bloc hors du bloc");

  const child = await db.guideMilestoneChild.update({
    where: { id: existing.id },
    data: {
      type: data.type,
      title: data.title,
      description: data.description ?? null,
      tips: data.tips ?? null,
      ...(data.links !== undefined ? { links: normalizeRushBlockLinks(data.links) } : {}),
      imageUrl: data.imageUrl ?? null,
      accentColor: data.accentColor ?? null,
      dofusId: data.dofusId ?? null,
      ...(data.position !== undefined ? { position: normalizeRushChildPosition(data.position) } : {}),
    },
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: child.id,
    metadata: { op: "update-rush-block-child", milestoneId: existing.milestoneId, type: data.type },
  });
  revalidateRushContent();
  return { success: true, child };
}

/** (God) Supprime un sous-bloc — **idempotent** (déjà absent = succès). */
export async function deleteRushMilestoneChild(childId: string) {
  await requireRushWriteAccess("rush-block-child", 30, 60_000);
  const id = z.string().min(1).max(64).safeParse(childId);
  if (!id.success) throw new Error("Sous-bloc invalide");

  const { count } = await db.guideMilestoneChild.deleteMany({ where: { id: id.data } });
  if (count === 0) return { success: true, alreadyDeleted: true };

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: id.data,
    metadata: { op: "delete-rush-block-child" },
  });
  revalidateRushContent();
  return { success: true, alreadyDeleted: false };
}

/**
 * (God) Supprime un milestone du Rush Sylvestre — **IDEMPOTENT**.
 *
 * `db.guideMilestone.delete()` jetait un **P2025** quand la ligne n'existait déjà plus
 * (double clic sur une liste pas encore rafraîchie, suppression depuis un autre onglet) :
 * l'erreur Prisma remontait brute dans le studio. On COMPTE donc les lignes supprimées et
 * « déjà absente » devient un succès — l'état visé par la demande est atteint (même
 * sémantique qu'un `DELETE` HTTP). Le `guideId` reste dans le `WHERE` : garde d'état en
 * course, aucune écriture hors du guide rush (`AGENTS.md` §5.9).
 */
export async function deleteRushMilestone(milestoneId: string) {
  await requireRushAccess();

  const guide = await db.optimizedGuide.findUnique({
    where: { slug: "rush-sylvestre" },
    select: { id: true },
  });
  const { count } = guide
    ? await db.guideMilestone.deleteMany({ where: { id: milestoneId, guideId: guide.id } })
    : { count: 0 };

  if (count === 0) return { success: true, alreadyDeleted: true };

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: milestoneId,
    metadata: { op: "delete-rush-milestone" },
  });
  revalidateRushContent();
  return { success: true, alreadyDeleted: false };
}

/**
 * (God) Reordonne une liste de milestones (Drag & Drop)
 */
export async function reorderRushMilestones(orderedIds: string[]) {
  await requireRushAccess();

  await db.$transaction(
    orderedIds.map((id, index) =>
      db.guideMilestone.update({
        where: { id },
        data: { order: index }
      })
    )
  );

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: orderedIds.join(","),
    metadata: { op: "reorder-rush-milestones", count: orderedIds.length },
  });

  revalidateRushContent();
  return { success: true };
}

/** Convertit un JSON Prisma en tableau de chaînes (défensif, sans jeter). */
function jsonStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

type RushMoveTx = Omit<
  typeof db,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

/**
 * Applique un déplacement de séquences à la progression, **dans la transaction** qui
 * déplace les `GuideSequence` (L1) : coches et repères suivent la séquence pour tous les
 * membres (tous profils / tous emplacements) et tous les visiteurs connectés.
 */
async function applyRushSequenceMove(
  tx: RushMoveTx,
  input: {
    moves: RushProgressMove[];
    targetMilestoneId: string;
    sourceContentIdsAfter: Record<string, string[]>;
    targetContentIdsAfter: string[];
  }
): Promise<{ playerChanges: number; publicChanges: number }> {
  if (input.moves.length === 0) return { playerChanges: 0, publicChanges: 0 };
  const milestoneIds = [
    ...new Set([
      ...input.moves.map((move) => move.sourceMilestoneId),
      input.targetMilestoneId,
    ]),
  ];

  const playerRows = await tx.playerGuideProgress.findMany({
    where: { milestoneId: { in: milestoneIds } },
    select: {
      id: true,
      profileId: true,
      milestoneId: true,
      characterSlot: true,
      completedSteps: true,
      currentStep: true,
      isCompleted: true,
      completedAt: true,
    },
  });

  const publicRows = await tx.publicRushProgress.findMany({
    where: { guideId: "rush-sylvestre" },
    select: {
      id: true,
      completedMilestones: true,
      completedSteps: true,
      bookmarks: true,
      currentStep: true,
    },
  });

  const plan = planRushProgressMove({
    moves: input.moves,
    targetMilestoneId: input.targetMilestoneId,
    sourceContentIdsAfter: input.sourceContentIdsAfter,
    targetContentIdsAfter: input.targetContentIdsAfter,
    playerRows: playerRows.map((row) => ({
      id: row.id,
      profileId: row.profileId,
      milestoneId: row.milestoneId,
      characterSlot: row.characterSlot,
      completedSteps: jsonStringArray(row.completedSteps),
      currentStep: row.currentStep,
      isCompleted: row.isCompleted,
      completedAt: row.completedAt,
    })),
    publicRows: publicRows.map((row) => {
      const stepsRaw = jsonRecord(row.completedSteps);
      const bookmarksRaw = jsonRecord(row.bookmarks);
      const completedSteps: Record<string, string[]> = {};
      for (const [key, value] of Object.entries(stepsRaw)) {
        completedSteps[key] = jsonStringArray(value);
      }
      const bookmarks: Record<string, string> = {};
      for (const [key, value] of Object.entries(bookmarksRaw)) {
        if (typeof value === "string" && value.length > 0) bookmarks[key] = value;
      }
      return {
        id: row.id,
        completedMilestones: jsonStringArray(row.completedMilestones),
        completedSteps,
        bookmarks,
        currentStep: row.currentStep,
      };
    }),
  });

  for (const change of plan.playerChanges) {
    if (change.action === "create") {
      await tx.playerGuideProgress.create({
        data: {
          profileId: change.profileId,
          milestoneId: change.milestoneId,
          characterSlot: change.characterSlot,
          completedSteps: change.completedSteps,
          currentStep: change.currentStep,
          isCompleted: change.isCompleted,
          completedAt: change.completedAt,
        },
      });
    } else if (change.id) {
      await tx.playerGuideProgress.update({
        where: { id: change.id },
        data: {
          completedSteps: change.completedSteps,
          currentStep: change.currentStep,
          isCompleted: change.isCompleted,
          completedAt: change.completedAt,
        },
      });
    }
  }

  for (const change of plan.publicChanges) {
    await tx.publicRushProgress.update({
      where: { id: change.id },
      data: {
        completedMilestones: change.completedMilestones,
        completedSteps: change.completedSteps,
        bookmarks: change.bookmarks,
        currentStep: change.currentStep,
      },
    });
  }

  return {
    playerChanges: plan.playerChanges.length,
    publicChanges: plan.publicChanges.length,
  };
}

/**
 * (God) Reordonne les séquences d'un milestone (Drag & Drop)
 */
export async function reorderRushSequences(milestoneId: string, orderedIds: string[]) {
  await requireRushAccess();

  const parsed = z
    .object({
      milestoneId: z.string().min(1).max(64),
      orderedIds: z
        .array(z.string().min(1).max(64))
        .min(1)
        .max(1000)
        .refine((ids) => new Set(ids).size === ids.length, "Liste avec doublons"),
    })
    .safeParse({ milestoneId, orderedIds });
  if (!parsed.success) throw new Error("Réordonnancement invalide");

  const moved = await db.$transaction(async (tx) => {
    const target = await tx.guideMilestone.findFirst({
      where: { id: parsed.data.milestoneId, guide: { slug: "rush-sylvestre" } },
      select: { id: true, type: true },
    });
    if (!target) throw new Error("Bloc introuvable dans le guide Rush");
    if (target.type === "SEPARATEUR") throw new Error("Un séparateur ne porte pas de quêtes.");
    if (target.type === "INFO") throw new Error("Un bloc Conseil / Tips ne porte pas de quêtes.");

    const sequences = await tx.guideSequence.findMany({
      where: {
        id: { in: parsed.data.orderedIds },
        milestone: { guide: { slug: "rush-sylvestre" } },
      },
      select: { id: true, milestoneId: true },
    });
    if (sequences.length !== parsed.data.orderedIds.length) {
      throw new Error("Une ou plusieurs quêtes n'appartiennent pas au guide Rush");
    }

    const byId = new Map(sequences.map((sequence) => [sequence.id, sequence]));
    const moves: RushProgressMove[] = sequences
      .filter((sequence) => sequence.milestoneId !== target.id)
      .map((sequence) => ({
        sequenceId: sequence.id,
        sourceMilestoneId: sequence.milestoneId,
      }));

    const sourceContentIdsAfter: Record<string, string[]> = {};
    let targetContentIdsAfter: string[] = [];
    if (moves.length > 0) {
      const milestoneIds = [...new Set([...moves.map((move) => move.sourceMilestoneId), target.id])];
      const rows = await tx.guideSequence.findMany({
        where: { milestoneId: { in: milestoneIds } },
        select: { id: true, milestoneId: true, activityTags: true },
      });
      const movedIds = new Set(moves.map((move) => move.sequenceId));
      for (const sourceId of milestoneIds) {
        if (sourceId === target.id) continue;
        sourceContentIdsAfter[sourceId] = rushContentSequenceIds(
          rows.filter((row) => row.milestoneId === sourceId && !movedIds.has(row.id))
        );
      }
      targetContentIdsAfter = rushContentSequenceIds(
        rows.filter((row) => row.milestoneId === target.id || movedIds.has(row.id))
      );
    }

    for (let index = 0; index < parsed.data.orderedIds.length; index++) {
      const id = parsed.data.orderedIds[index];
      const sequence = byId.get(id);
      if (!sequence) throw new Error("Quête introuvable dans le guide Rush");
      const res = await tx.guideSequence.updateMany({
        where: { id, milestoneId: sequence.milestoneId },
        data: { order: index, milestoneId: target.id },
      });
      if (res.count !== 1) {
        throw new Error("La liste a changé pendant le réordonnancement — rien n'a été appliqué");
      }
    }

    if (moves.length > 0) {
      await applyRushSequenceMove(tx, {
        moves,
        targetMilestoneId: target.id,
        sourceContentIdsAfter,
        targetContentIdsAfter,
      });
    }
    return moves.length;
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: milestoneId,
    metadata: { op: "reorder-rush-sequences", count: orderedIds.length, moved },
  });

  revalidateRushContent();
  return { success: true };
}

/**
 * (God) Upsert une séquence (quête) dans un milestone Rush.
 */
export async function upsertRushSequence(data: {
  id?: string;
  milestoneId: string;
  subGuideRef: string;
  dungeonId?: string | null;
  dungeonIds?: string[];
  /** Sous-ensemble de `dungeonIds` : ces donjons ne bloquent pas la validation. */
  dungeonOptionalIds?: string[];
  /**
   * Ids **DofusDB** des quêtes que cette séquence incarne (`GameQuest.dofusDbId`).
   * Absent ⇒ la colonne n'est pas touchée ; fourni ⇒ borné ici (voir `boundQuestDbIds`).
   */
  questDbIds?: number[];
  dofusdbUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  tips?: string | null;
  alignReq?: string | null;
  alignOrderCode?: string | null;
  alignLevelReq?: number | null;
  classReq?: string | null;
  /** Lot 4 — variantes de texte par camp (`null` efface, absent ne touche pas). */
  routeVariants?: unknown;
  /** Conditions structurées (`null` efface, absent ne touche pas) — Zod borné plus bas. */
  constraints?: unknown;
  note?: string;
  order?: number;
  isSuccess?: boolean;
  icon?: string | null;
  metamobMonsterId?: number | null;
  activityTags?: Array<{ type: string; name?: string; level?: number }>;
  /**
   * Étape à variantes exclusives (Brak 55/66) : fournis, ces trois champs sont
   * **autoritaires** — les tags `choice_group*` existants sont remplacés, jamais
   * empilés. Absents, `activityTags` est écrit tel quel (compatibilité studio).
   */
  choiceGroup?: string | null;
  choiceGroupLabel?: string | null;
  choiceGroupNote?: string | null;
}) {
  await requireRushAccess();

  /**
   * Conditions structurées — Zod borné, `null` efface, absent ne touche pas. Une forme
   * invalide est refusée avant l'écriture : jamais de JSON arbitraire dans la fiche.
   */
  const constraints =
    data.constraints === undefined
      ? undefined
      : data.constraints === null
        ? null
        : parseRushQuestConstraints(data.constraints);
  if (data.constraints !== undefined && data.constraints !== null && constraints === null) {
    throw new Error("Conditions de quête invalides (horaire, joueurs, métiers, sorts, notes).");
  }

  /**
   * Garde des références de quête — mesure du 03/11/2026 : 37 séquences affichaient « &1 » au
   * lieu du nom (la source porte la correspondance, cf. `resolveQuestRefs`). Une référence
   * saisie ou importée est refusée **avant** l'écriture : le joueur ne doit jamais lire un
   * placeholder, et le studio doit dire pourquoi.
   */
  for (const [field, value] of [
    ["tips", data.tips],
    ["note", data.note],
    ["conditions", constraints ? JSON.stringify(constraints) : undefined],
  ] as const) {
    if (hasUnresolvedQuestRef(value)) {
      throw new Error(
        `Le champ « ${field} » contient une référence de quête non résolue (&n) : remplacez-la par le nom de la quête.`,
      );
    }
  }

  /**
   * Bornage du drapeau « optionnel » — fait **ici**, jamais dans l'éditeur : un id qui
   * ne fait pas partie des donjons de la séquence est une donnée morte (et un moyen de
   * gonfler la colonne depuis le client). La règle pure `boundOptionalDungeonIds` borne
   * l'intersection, en nombre comme en longueur ; le studio consomme la même règle.
   */
  const dungeonOptionalIds =
    data.dungeonOptionalIds === undefined
      ? undefined
      : boundOptionalDungeonIds({
          dungeonIds: data.dungeonIds,
          dungeonId: data.dungeonId,
          optionalIds: data.dungeonOptionalIds,
        });

  /**
   * Lot 4 — variantes de texte par camp : Zod borné (2 camps × 2 champs). `null` **efface**
   * la colonne ; une forme invalide est **refusée** avant l'écriture (le studio dit
   * pourquoi), jamais écrite « au cas où ».
   */
  const routeVariants =
    data.routeVariants === undefined
      ? undefined
      : data.routeVariants === null
        ? null
        : parseRouteVariants(data.routeVariants);
  if (data.routeVariants !== undefined && data.routeVariants !== null && routeVariants === null) {
    throw new Error("Variantes de texte invalides (2 camps, nom ≤ 200, conseils ≤ 4000).");
  }

  /**
   * Variantes exclusives : trois champs bornés, formés par la règle pure. Fournis,
   * ils remplacent les tags `choice_group*` (édition God autoritaire) ; absents, les
   * tags reçus sont conservés — aucun client existant ne perd ses données.
   */
  const choiceProvided =
    data.choiceGroup !== undefined ||
    data.choiceGroupLabel !== undefined ||
    data.choiceGroupNote !== undefined;
  const activityTags = choiceProvided
    ? [
        ...(choiceGroupTag(data.choiceGroup) ?? []),
        ...choiceGroupMetaTags({
          label: (data.choiceGroupLabel ?? "").slice(0, 160),
          note: (data.choiceGroupNote ?? "").slice(0, 320),
        }),
        ...stripChoiceGroupTags(data.activityTags ?? []),
      ]
    : (data.activityTags ?? []);

  let seq;
  // Champs communs (sans dungeonId — géré différemment selon create/update)
  const commonFields = {
    subGuideRef: data.subGuideRef,
    subGuideName: data.subGuideRef,
    dofusdbUrl: data.dofusdbUrl,
    dofuspourlesnoobsUrl: data.dofuspourlesnoobsUrl,
    tips: data.tips,
    alignReq: data.alignReq,
    alignOrderCode: data.alignOrderCode ?? null,
    alignLevelReq: data.alignLevelReq ?? null,
    classReq: data.classReq ?? null,
    ...(routeVariants !== undefined ? { routeVariants: routeVariants as never } : {}),
    ...(constraints !== undefined ? { constraints: constraints as never } : {}),
    note: data.note,
    order: data.order ?? undefined,
    isSuccess: data.isSuccess ?? false,
    icon: data.icon ?? null,
    metamobMonsterId: data.metamobMonsterId ?? null,
    activityTags,
    dungeonIds: data.dungeonIds ?? undefined,
    // Absent ⇒ la colonne n'est pas touchée (on ne « dé-optionnalise » pas par oubli).
    ...(dungeonOptionalIds !== undefined ? { dungeonOptionalIds } : {}),
    // Idem pour la liaison de quête : fournie, elle est **bornée côté serveur**
    // (ids DofusDB > 0, dédoublonnés, 10 au plus) — le client n'est jamais cru.
    ...(data.questDbIds !== undefined ? { questDbIds: boundQuestDbIds(data.questDbIds) } : {}),
  };

  if (data.id) {
    // UPDATE : Prisma v7 exige l'API relation pour les FK (connect/disconnect).
    // Le BLOC ne change pas ici : un déplacement passe par `moveRushSequence`
    // (action dédiée qui n'écrit que `milestoneId` + `order`, jamais les autres champs).
    seq = await db.guideSequence.update({
      where: { id: data.id },
      data: {
        ...commonFields,
        dungeonIds: data.dungeonIds ?? [],
        ...(data.dungeonId !== undefined
          ? { dungeon: data.dungeonId ? { connect: { id: data.dungeonId } } : { disconnect: true } }
          : {}),
      },
    });
  } else {
    // CREATE : on peut passer le scalaire dungeonId directement
    const maxOrder = await db.guideSequence.count({ where: { milestoneId: data.milestoneId } });
    seq = await db.guideSequence.create({
      data: {
        ...commonFields,
        milestoneId: data.milestoneId,
        isPartial: false,
        dungeonId: data.dungeonId ?? null,
        dungeonIds: data.dungeonIds ?? [],
        order: data.order ?? maxOrder,
      },
    });
  }

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: data.id ?? data.milestoneId,
    metadata: { op: data.id ? "update-rush-sequence" : "create-rush-sequence", subGuideRef: data.subGuideRef },
  });

  revalidateRushContent();
  return { success: true, sequence: seq };
}

/**
 * Schéma **borné** du déplacement d'une quête : deux ids, rien d'autre.
 * Le bloc cible ne vient jamais du client tel quel : il est relu dans le guide
 * avant l'écriture (isolation + fail-closed).
 */
const MoveRushSequenceSchema = z.object({
  sequenceId: z.string().min(1).max(64),
  targetMilestoneId: z.string().min(1).max(64),
});

/**
 * (God) Déplace **une quête** vers un autre bloc du guide Rush.
 *
 * Correctif mesuré le 05/11/2026 : le studio réutilisait `upsertRushSequence` avec
 * des champs partiels pour « déplacer » une quête. Cette action ne modifiait pas
 * `milestoneId` et remettait `alignOrderCode`, `alignLevelReq`, `classReq`,
 * `isSuccess`, `icon` et `metamobMonsterId` à null/false (perte de route).
 * Ici, l'écriture est **exclusivement** `milestoneId` + `order` : la route, les
 * tips, les tags et les donjons restent attachés à la quête.
 *
 * Fail-closed :
 *  · la quête et le bloc cible doivent appartenir au guide `rush-sylvestre` ;
 *  · un séparateur ne porte pas de quêtes ;
 *  · le bloc cible est relu dans la même transaction que l'écriture ;
 *  · un déplacement vers le bloc courant est un no-op explicite (`moved: false`).
 */
export async function moveRushSequence(sequenceId: string, targetMilestoneId: string) {
  const parsed = MoveRushSequenceSchema.safeParse({ sequenceId, targetMilestoneId });
  if (!parsed.success) {
    throw new Error("Déplacement invalide");
  }

  // Une réorganisation peut déplacer plusieurs quêtes d'affilée : la limite est plus
  // large que les écritures de masse, mais reste bornée (jamais une boucle client).
  await requireRushWriteAccess("rush-move-sequence", 60, 60_000);

  const result = await db.$transaction(async (tx) => {
    const source = await tx.guideSequence.findUnique({
      where: { id: parsed.data.sequenceId },
      select: {
        id: true,
        milestoneId: true,
        milestone: {
          select: {
            guideId: true,
            guide: { select: { slug: true } },
          },
        },
      },
    });

    if (!source || source.milestone.guide.slug !== "rush-sylvestre") {
      throw new Error("Quête introuvable dans le guide Rush");
    }

    const target = await tx.guideMilestone.findFirst({
      where: { id: parsed.data.targetMilestoneId, guideId: source.milestone.guideId },
      select: { id: true, type: true },
    });

    if (!target) {
      throw new Error("Bloc cible introuvable dans ce guide");
    }
    if (target.type === "SEPARATEUR") {
      throw new Error("Un séparateur ne porte pas de quêtes.");
    }
    if (target.type === "INFO") {
      throw new Error("Un bloc Conseil / Tips ne porte pas de quêtes.");
    }
    if (target.id === source.milestoneId) {
      return { moved: false, sequence: source };
    }

    const orders = await tx.guideSequence.findMany({
      where: { milestoneId: target.id },
      select: { order: true },
    });

    // Contenu des deux blocs APRÈS le déplacement : sert à recalculer « bloc terminé »
    // dans la même transaction (L1 — la progression suit la quête).
    const [sourceBlock, targetBlock] = await Promise.all([
      tx.guideMilestone.findUnique({
        where: { id: source.milestoneId },
        select: { sequences: { select: { id: true, activityTags: true } } },
      }),
      tx.guideMilestone.findUnique({
        where: { id: target.id },
        select: { sequences: { select: { id: true, activityTags: true } } },
      }),
    ]);
    const sourceContentIdsAfter = rushContentSequenceIds(sourceBlock?.sequences ?? []).filter(
      (id) => id !== source.id
    );
    const targetContentIdsAfter = [
      ...new Set([...rushContentSequenceIds(targetBlock?.sequences ?? []), source.id]),
    ];

    const updated = await tx.guideSequence.update({
      where: { id: source.id },
      data: {
        milestoneId: target.id,
        order: nextSequenceOrder(orders.map((sequence) => sequence.order)),
      },
    });

    await applyRushSequenceMove(tx, {
      moves: [{ sequenceId: source.id, sourceMilestoneId: source.milestoneId }],
      targetMilestoneId: target.id,
      sourceContentIdsAfter: { [source.milestoneId]: sourceContentIdsAfter },
      targetContentIdsAfter,
    });

    return { moved: true, sequence: updated };
  });

  if (result.moved) {
    await logGodWrite({
      action: "GOD_RUSH_UPDATE",
      targetType: "DATA_SYNC",
      targetId: parsed.data.sequenceId,
      metadata: { op: "move-rush-sequence", toMilestoneId: parsed.data.targetMilestoneId },
    });

    revalidateRushContent();
  }

  return { success: true, moved: result.moved, sequence: result.sequence };
}

/**
 * Schéma borné du split : un seul id de séquence.
 */
const SplitRushSequenceSchema = z.object({
  sequenceId: z.string().min(1).max(64),
});

/**
 * (God) Éclate **une séquence multi-quêtes** en N séquences de 1 quête.
 *
 * Mesure du 05/11/2026 : sur la bêta, chaque palier d'alignement (20/22 quêtes), chaque
 * Ordre (5) et le bloc des 19 classes sont **une seule `GuideSequence`** qui porte N
 * `questDbIds`. La route ne sait pas filtrer une quête à l'intérieur d'une séquence, et
 * « Déplacer vers » déplace le bloc entier. Le split crée N séquences à la **même
 * position**, avec la route du bloc, les tags/donjons **par quête** du dataset enrichi,
 * la classe des 19 quêtes via `RUSH_CLASS_QUESTS`, et la progression reportée (une étape
 * cochée = ses N quêtes cochées).
 *
 * Fail-closed : bloc `rush-sylvestre`, au moins 2 quêtes, et un bloc d'alignement sans
 * cité est refusé (sinon les quêtes deviendraient communes aux deux camps).
 */
export async function splitRushSequence(sequenceId: string) {
  const parsed = SplitRushSequenceSchema.safeParse({ sequenceId });
  if (!parsed.success) {
    throw new Error("Scission invalide");
  }
  await requireRushWriteAccess("rush-split-sequence", 60, 60_000);

  const block = await db.guideSequence.findUnique({
    where: { id: parsed.data.sequenceId },
    select: {
      id: true,
      milestoneId: true,
      order: true,
      subGuideName: true,
      subGuideRef: true,
      questDbIds: true,
      alignReq: true,
      alignOrderCode: true,
      alignLevelReq: true,
      classReq: true,
      tips: true,
      note: true,
      constraints: true,
      isSuccess: true,
      icon: true,
      metamobMonsterId: true,
      activityTags: true,
      dungeonIds: true,
      dungeonOptionalIds: true,
      dofusdbUrl: true,
      dofuspourlesnoobsUrl: true,
      milestone: { select: { guideId: true, guide: { select: { slug: true } } } },
    },
  });

  if (!block || block.milestone.guide.slug !== "rush-sylvestre") {
    throw new Error("Quête introuvable dans le guide Rush");
  }
  if (!Array.isArray(block.questDbIds) || block.questDbIds.length <= 1) {
    throw new Error("Cette étape ne contient qu'une seule quête.");
  }

  const gameQuests = await db.gameQuest.findMany({
    where: { dofusDbId: { in: block.questDbIds } },
    select: { dofusDbId: true, name: true },
  });
  const gameNames = new Map(gameQuests.map((quest) => [quest.dofusDbId as number, quest.name]));

  const drafts = buildRushSplitPlan(
    block as unknown as RushSplitBlock,
    (qid) => rushSplitMetaOf(qid, gameNames.get(qid) ?? null),
  );
  if (drafts.length <= 1) {
    throw new Error("Aucune quête à scinder.");
  }

  const isAlignment =
    !!(block.alignOrderCode ?? "").trim() || /alignement/i.test(block.subGuideName);
  if (isAlignment && !drafts[0].alignReq) {
    throw new Error("Renseigne la cité du bloc (Route du bloc) avant de le scinder.");
  }

  // Les `dungeonIds` du dataset enrichi sont des cuids **de l'environnement local** : on ne
  // les écrit que s'ils existent dans la table `Dungeon` de CETTE base. Sinon on les écarte
  // (jamais une FK morte dans un tableau String[]) et on remonte le nombre ignoré.
  const candidateDungeonIds = Array.from(new Set(drafts.flatMap((draft) => draft.dungeonIds)));
  const knownDungeons = candidateDungeonIds.length > 0
    ? new Set((await db.dungeon.findMany({
        where: { id: { in: candidateDungeonIds } },
        select: { id: true },
      })).map((dungeon) => dungeon.id))
    : new Set<string>();
  let droppedDungeons = 0;
  for (const draft of drafts) {
    const kept = draft.dungeonIds.filter((id) => knownDungeons.has(id));
    droppedDungeons += draft.dungeonIds.length - kept.length;
    draft.dungeonIds = kept;
  }

  const createdIds = await db.$transaction(async (tx) => {
    // Ouvre N-1 créneaux à partir de la position du bloc (les autres blocs ne bougent pas
    // de chapitre, seuls les ordres suivants du MÊME milestone sont décalés).
    await tx.guideSequence.updateMany({
      where: {
        milestoneId: block.milestoneId,
        id: { not: block.id },
        order: { gte: block.order },
      },
      data: { order: { increment: drafts.length - 1 } },
    });

    const ids: string[] = [];
    for (const draft of drafts) {
      const created = await tx.guideSequence.create({
        data: {
          milestoneId: block.milestoneId,
          subGuideRef: draft.subGuideRef,
          subGuideName: draft.subGuideName,
          order: draft.order,
          isPartial: false,
          dungeonId: null,
          questDbIds: draft.questDbIds,
          alignReq: draft.alignReq,
          alignOrderCode: draft.alignOrderCode,
          alignLevelReq: draft.alignLevelReq,
          classReq: draft.classReq,
          tips: draft.tips,
          note: draft.note,
          isSuccess: draft.isSuccess,
          icon: draft.icon,
          metamobMonsterId: draft.metamobMonsterId,
          activityTags: draft.activityTags as any,
          dungeonIds: draft.dungeonIds,
          dungeonOptionalIds: draft.dungeonOptionalIds,
          mapPositions: draft.mapPositions as any,
          dofusdbUrl: draft.dofusdbUrl,
          dofuspourlesnoobsUrl: draft.dofuspourlesnoobsUrl,
        },
        select: { id: true },
      });
      ids.push(created.id);
    }

    // Progression : une étape cochée = ses N quêtes cochées (règle conservatrice).
    const progressRows = await tx.playerGuideProgress.findMany({
      where: { milestoneId: block.milestoneId },
      select: { id: true, completedSteps: true, currentStep: true },
    });
    for (const row of progressRows) {
      const steps = Array.isArray(row.completedSteps) ? (row.completedSteps as string[]) : null;
      if (!steps || !steps.includes(block.id)) continue;
      const next = steps.flatMap((step) => (step === block.id ? ids : [step]));
      await tx.playerGuideProgress.update({
        where: { id: row.id },
        data: {
          completedSteps: next,
          ...(row.currentStep === block.id ? { currentStep: ids[0] } : {}),
        },
      });
    }

    await tx.guideSequence.delete({ where: { id: block.id } });
    return ids;
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: block.id,
    metadata: { op: "split-rush-sequence", created: createdIds.length },
  });

  revalidateRushContent();

  return { success: true, created: createdIds.length, ids: createdIds, droppedDungeons };
}

// ---------------------------------------------------------------------------
// G1 — route appliquée à un BLOC entier (02/11/2026)
// ---------------------------------------------------------------------------

/**
 * Schéma **borné** de la route d'un bloc. Tout ce qui n'est pas explicitement autorisé
 * est refusé : une faute de frappe sur la classe masquerait toutes ses quêtes (la route
 * est fail-closed), et un Ordre d'une autre cité serait invisible pour les deux camps.
 */
const RushBlockRouteSchema = z.object({
  milestoneId: z.string().min(1).max(64),
  alignReq: z.enum(["bontarien", "brakmarien"]).nullable(),
  alignOrderCode: z.string().max(64).nullable(),
  alignLevelReq: z
    .union([z.literal(20), z.literal(40), z.literal(60), z.literal(80), z.literal(100)])
    .nullable(),
  classReq: z.string().max(64).nullable(),
});

/**
 * Normalise et valide une route de quête. **Une seule** règle pour la route d'un bloc
 * (G1) et la route d'une sélection (E3c) : un Ordre inconnu, un Ordre d'une autre
 * cité ou une classe hors des 19 ids sont refusés avant toute écriture.
 */
function normalizeRushRouteInput(input: {
  alignReq: string | null;
  alignOrderCode: string | null;
  alignLevelReq: number | null;
  classReq: string | null;
}) {
  const rawOrder = input.alignOrderCode?.trim() || null;
  const order = rawOrder ? normalizeOrderCode(rawOrder) : null;
  if (rawOrder && !order) throw new Error("Ordre inconnu");
  if (order && !input.alignReq) throw new Error("Un Ordre exige une cité");
  if (order && input.alignReq && !orderCodesForCamp(input.alignReq).some((o) => o.code === order)) {
    throw new Error("Cet Ordre n'appartient pas à la cité choisie");
  }

  const rawClass = input.classReq?.trim().toLowerCase() || null;
  if (rawClass && !DOFUS_CLASSES.some((c) => c.id === rawClass)) {
    throw new Error("Classe inconnue");
  }

  return {
    alignReq: input.alignReq,
    alignOrderCode: order,
    alignLevelReq: input.alignLevelReq,
    classReq: rawClass,
  };
}

/**
 * (God) Applique une route à **toutes les quêtes d'un bloc** — le geste qui remplace
 * 236 éditions quête par quête.
 *
 * Règles fail-closed :
 *  · un `alignOrderCode` inconnu, ou d'une autre cité que `alignReq`, est **refusé** ;
 *  · une `classReq` hors des 19 ids est **refusée** (jamais écrite « au cas où ») ;
 *  · le bloc doit appartenir au guide `rush-sylvestre` — vérifié **avant** l'écriture,
 *    dans la requête, jamais depuis le client ;
 *  · les champs vides **effacent** la valeur du bloc (geste explicite du studio).
 */
export async function updateRushBlockRoute(data: {
  milestoneId: string;
  alignReq: string | null;
  alignOrderCode: string | null;
  alignLevelReq: number | null;
  classReq: string | null;
}) {
  const parsed = RushBlockRouteSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error("Route de bloc invalide");
  }
  const input = parsed.data;
  await requireRushWriteAccess("rush-block-route");

  const route = normalizeRushRouteInput(input);

  // Isolation : le bloc doit être celui du guide Rush, sinon on n'écrit rien.
  const milestone = await db.guideMilestone.findFirst({
    where: { id: input.milestoneId, guide: { slug: "rush-sylvestre" } },
    select: { id: true },
  });
  if (!milestone) throw new Error("Bloc introuvable");

  const { count } = await db.guideSequence.updateMany({
    where: { milestoneId: milestone.id },
    data: route,
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: milestone.id,
    metadata: {
      op: "route-rush-block",
      count,
      camp: route.alignReq,
      order: route.alignOrderCode,
      level: route.alignLevelReq,
      classReq: route.classReq,
    },
  });

  revalidateRushContent();
  return { success: true, count };
}
// ---------------------------------------------------------------------------
// E3c — actions de masse sur une SÉLECTION de quêtes (12/11/2026)
// ---------------------------------------------------------------------------

/**
 * Une sélection est **bornée** : 1 à 200 ids, sans doublon. Le plafond est une garde
 * de charge (200 écritures au plus dans une transaction), jamais une confiance dans
 * le client : le studio ne sélectionne que les quêtes d'un bloc.
 */
const RushSequenceSelectionSchema = z
  .array(z.string().min(1).max(64))
  .min(1)
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, "Sélection avec doublons");

const BulkRushRouteSchema = z.object({
  sequenceIds: RushSequenceSelectionSchema,
  alignReq: z.enum(["bontarien", "brakmarien"]).nullable(),
  alignOrderCode: z.string().max(64).nullable(),
  alignLevelReq: z
    .union([z.literal(20), z.literal(40), z.literal(60), z.literal(80), z.literal(100)])
    .nullable(),
  classReq: z.string().max(64).nullable(),
});

const BulkMoveRushSequencesSchema = z.object({
  sequenceIds: RushSequenceSelectionSchema,
  targetMilestoneId: z.string().min(1).max(64),
});

const BulkDeleteRushSequencesSchema = z.object({
  sequenceIds: RushSequenceSelectionSchema,
});

/**
 * (God) Applique une route à une **sélection** de quêtes.
 *
 * Même règle que la route d'un bloc (`normalizeRushRouteInput`), mais la portée est
 * une liste d'ids. Fail-closed : **toutes** les ids doivent appartenir au guide
 * `rush-sylvestre` ; si une seule manque, la transaction est annulée.
 */
export async function bulkUpdateRushSequencesRoute(data: {
  sequenceIds: string[];
  alignReq: string | null;
  alignOrderCode: string | null;
  alignLevelReq: number | null;
  classReq: string | null;
}) {
  const parsed = BulkRushRouteSchema.safeParse(data);
  if (!parsed.success) throw new Error("Route de sélection invalide");
  const input = parsed.data;
  await requireRushWriteAccess("rush-bulk-route", 6, 60_000);
  const route = normalizeRushRouteInput(input);

  const count = await db.$transaction(async (tx) => {
    const found = await tx.guideSequence.findMany({
      where: { id: { in: input.sequenceIds }, milestone: { guide: { slug: "rush-sylvestre" } } },
      select: { id: true },
    });
    if (found.length !== input.sequenceIds.length) {
      throw new Error("Une ou plusieurs quêtes n'appartiennent pas au guide Rush");
    }
    const res = await tx.guideSequence.updateMany({
      where: { id: { in: input.sequenceIds }, milestone: { guide: { slug: "rush-sylvestre" } } },
      data: route,
    });
    if (res.count !== input.sequenceIds.length) {
      throw new Error("La sélection a changé pendant l'écriture — rien n'a été appliqué");
    }
    return res.count;
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: input.sequenceIds[0],
    metadata: {
      op: "bulk-route-rush-sequences",
      count,
      sample: input.sequenceIds.slice(0, 10),
      camp: route.alignReq,
      order: route.alignOrderCode,
      level: route.alignLevelReq,
      classReq: route.classReq,
    },
  });

  revalidateRushContent();
  return { success: true, count };
}
/**
 * (God) Déplace une **sélection** vers un autre bloc. Seuls `milestoneId` et `order`
 * changent : route, tips, tags et donjons restent attachés à chaque quête.
 */
export async function bulkMoveRushSequences(data: {
  sequenceIds: string[];
  targetMilestoneId: string;
}) {
  const parsed = BulkMoveRushSequencesSchema.safeParse(data);
  if (!parsed.success) throw new Error("Déplacement de sélection invalide");
  const input = parsed.data;
  await requireRushWriteAccess("rush-bulk-move", 6, 60_000);

  const moved = await db.$transaction(async (tx) => {
    const target = await tx.guideMilestone.findFirst({
      where: { id: input.targetMilestoneId, guide: { slug: "rush-sylvestre" } },
      select: { id: true, type: true },
    });
    if (!target) throw new Error("Bloc cible introuvable dans ce guide");
    if (target.type === "SEPARATEUR") throw new Error("Un séparateur ne porte pas de quêtes.");
    if (target.type === "INFO") throw new Error("Un bloc Conseil / Tips ne porte pas de quêtes.");

    const sources = await tx.guideSequence.findMany({
      where: { id: { in: input.sequenceIds }, milestone: { guide: { slug: "rush-sylvestre" } } },
      select: { id: true, milestoneId: true, order: true },
    });
    if (sources.length !== input.sequenceIds.length) {
      throw new Error("Une ou plusieurs quêtes n'appartiennent pas au guide Rush");
    }

    const toMove = sources.filter((source) => source.milestoneId !== target.id);
    if (toMove.length === 0) return 0;

    const orders = await tx.guideSequence.findMany({
      where: { milestoneId: target.id },
      select: { order: true },
    });
    let order = nextSequenceOrder(orders.map((row) => row.order));

    // Contenu des blocs touchés APRÈS le déplacement (L1).
    const milestoneIds = [...new Set([...toMove.map((row) => row.milestoneId), target.id])];
    const contentRows = await tx.guideSequence.findMany({
      where: { milestoneId: { in: milestoneIds } },
      select: { id: true, milestoneId: true, activityTags: true },
    });
    const movedIds = new Set(toMove.map((row) => row.id));
    const sourceContentIdsAfter: Record<string, string[]> = {};
    for (const milestoneId of milestoneIds) {
      if (milestoneId === target.id) continue;
      sourceContentIdsAfter[milestoneId] = rushContentSequenceIds(
        contentRows.filter((row) => row.milestoneId === milestoneId && !movedIds.has(row.id))
      );
    }
    const targetContentIdsAfter = rushContentSequenceIds(
      contentRows.filter((row) => row.milestoneId === target.id || movedIds.has(row.id))
    );

    for (const source of toMove) {
      const res = await tx.guideSequence.updateMany({
        where: { id: source.id, milestoneId: source.milestoneId },
        data: { milestoneId: target.id, order: order++ },
      });
      if (res.count !== 1) {
        throw new Error("La sélection a changé pendant le déplacement — rien n'a été déplacé");
      }
    }

    await applyRushSequenceMove(tx, {
      moves: toMove.map((row) => ({
        sequenceId: row.id,
        sourceMilestoneId: row.milestoneId,
      })),
      targetMilestoneId: target.id,
      sourceContentIdsAfter,
      targetContentIdsAfter,
    });
    return toMove.length;
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: input.targetMilestoneId,
    metadata: {
      op: "bulk-move-rush-sequences",
      count: moved,
      sample: input.sequenceIds.slice(0, 10),
      toMilestoneId: input.targetMilestoneId,
    },
  });

  revalidateRushContent();
  return { success: true, moved };
}

/**
 * (God) Supprime une **sélection** de quêtes. Même garde que la route : toutes les
 * ids doivent appartenir au guide Rush, sinon la transaction est annulée.
 */
export async function bulkDeleteRushSequences(data: { sequenceIds: string[] }) {
  const parsed = BulkDeleteRushSequencesSchema.safeParse(data);
  if (!parsed.success) throw new Error("Sélection de suppression invalide");
  const input = parsed.data;
  await requireRushWriteAccess("rush-bulk-delete", 4, 60_000);

  const count = await db.$transaction(async (tx) => {
    const found = await tx.guideSequence.findMany({
      where: { id: { in: input.sequenceIds }, milestone: { guide: { slug: "rush-sylvestre" } } },
      select: { id: true },
    });
    if (found.length !== input.sequenceIds.length) {
      throw new Error("Une ou plusieurs quêtes n'appartiennent pas au guide Rush");
    }
    const res = await tx.guideSequence.deleteMany({
      where: { id: { in: input.sequenceIds }, milestone: { guide: { slug: "rush-sylvestre" } } },
    });
    if (res.count !== input.sequenceIds.length) {
      throw new Error("La sélection a changé pendant la suppression — rien n'a été supprimé");
    }
    return res.count;
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: input.sequenceIds[0],
    metadata: {
      op: "bulk-delete-rush-sequences",
      count,
      sample: input.sequenceIds.slice(0, 10),
    },
  });

  revalidateRushContent();
  return { success: true, count };
}





// ---------------------------------------------------------------------------
// Bloc B — page publique d'une quête (12/11/2026)
// ---------------------------------------------------------------------------

const PublishRushSequenceSchema = z.object({
  sequenceId: z.string().min(1).max(64),
  publish: z.boolean(),
});

/**
 * (God) Publie ou dépublie **une quête** sur le guide public.
 *
 * 🔒 Le slug est **figé à la première publication** : on ne le recalcule jamais
 * depuis le nom, sinon un renommage casserait une URL déjà indexée. Une
 * dépubliaison **conserve** le slug (la page repasse en 404, l'URL reste réservée).
 *
 * Fail-closed : la quête doit appartenir au guide `rush-sylvestre`, l'action est
 * rate-limitée et journalisée. Une collision de slug est suffixée `-2`, `-3`…
 */
export async function publishRushSequence(data: { sequenceId: string; publish: boolean }) {
  const parsed = PublishRushSequenceSchema.safeParse(data);
  if (!parsed.success) throw new Error("Publication invalide");
  const input = parsed.data;
  await requireRushWriteAccess("rush-publish", 12, 60_000);

  const sequence = await db.guideSequence.findFirst({
    where: { id: input.sequenceId, milestone: { guide: { slug: "rush-sylvestre" } } },
    select: { id: true, subGuideName: true, publicSlug: true },
  });
  if (!sequence) throw new Error("Quête introuvable dans le guide Rush");

  let slug = sequence.publicSlug;
  if (input.publish && !slug) {
    const rows = await db.guideSequence.findMany({
      where: { publicSlug: { not: null } },
      select: { publicSlug: true },
    });
    const taken = new Set(rows.map((row) => row.publicSlug as string));
    slug = uniqueRushPublicSlug(slugifyRushQuestName(sequence.subGuideName), taken);
  }

  await db.guideSequence.update({
    where: { id: sequence.id },
    data: { publicSlug: slug, isPublished: input.publish },
  });

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: sequence.id,
    metadata: {
      op: input.publish ? "publish-rush-sequence" : "unpublish-rush-sequence",
      slug,
    },
  });

  revalidatePath("/god/rush-sylvestre");
  revalidatePath("/guides/rush-sylvestre");
  if (slug) revalidatePath(`/guides/rush-sylvestre/q/${slug}`);
  return { success: true, slug, isPublished: input.publish };
}

/**
 * (God) Supprime une séquence Rush — **IDEMPOTENT**.
 * Même correctif que `deleteRushMilestone` : `delete()` jetait P2025 sur une ligne déjà
 * supprimée (cascade d'un bloc supprimé juste avant, double clic). Périmètre inchangé
 * (l'accès à la brique rush est déjà vérifié par `requireRushAccess`).
 */
export async function deleteRushSequence(sequenceId: string) {
  await requireRushAccess();

  const { count } = await db.guideSequence.deleteMany({ where: { id: sequenceId } });
  if (count === 0) return { success: true, alreadyDeleted: true };

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: sequenceId,
    metadata: { op: "delete-rush-sequence" },
  });
  revalidateRushContent();
  return { success: true, alreadyDeleted: false };
}

// ---------------------------------------------------------------------------
// S4-4 — Import consolidé du guide (dry-run par défaut, jamais destructif)
// ---------------------------------------------------------------------------

/**
 * Schéma **borné** du payload d'import (l'`export-god.json` de l'outil local, ou
 * un JSON écrit à la main). Toute valeur hors bornes est refusée : l'import écrit
 * des centaines de lignes, il ne peut pas dépendre de la bonne foi du client.
 */
const RushImportActivityTagSchema = z.object({
  type: z.string().trim().min(1).max(32),
  name: z.string().trim().max(200).optional(),
  level: z.number().int().min(0).max(200).optional(),
  count: z.number().int().min(0).max(100_000).optional(),
  id: z.string().trim().max(64).optional(),
  quantity: z.number().int().min(0).max(1_000_000).optional(),
  iconId: z.number().int().min(0).max(100_000).optional(),
  // Prérequis « au choix » (`prereq_expr`) : ids DofusDB, bornés (8 max par groupe).
  alternatives: z
    .array(
      z.object({
        questId: z.number().int().positive().max(9_999_999),
        name: z.string().trim().max(200).optional(),
      })
    )
    .max(8)
    .optional(),
  // Monstres d'un tag de combat : groupes découpés au seed, résolus par nom
  // contre le bestiaire local. Un nom inconnu reste nommé (pas de slug inventé).
  monsters: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        slug: z.string().trim().min(1).max(150).optional(),
        monsterId: z.number().int().positive().max(9_999_999).optional(),
        gfxId: z.number().int().positive().max(9_999_999).optional(),
      })
    )
    .max(20)
    .optional(),
  // Tag `pos_tags` : position de lancement + détour zaap (les champs du studio God).
  worldId: z.number().int().min(1).max(999).optional(),
  allowZaap: z.boolean().optional(),
  zaapX: z.number().int().min(-1000).max(1000).optional(),
  zaapY: z.number().int().min(-1000).max(1000).optional(),
});

const RushImportSequenceSchema = z.object({
  subGuideName: z.string().trim().min(1).max(200),
  questDbIds: z.array(z.number().int().positive()).max(10).optional(),
  alignReq: z.string().trim().max(32).nullish(),
  alignOrderCode: z.string().trim().max(48).nullish(),
  alignLevelReq: z.number().int().min(1).max(200).nullish(),
  classReq: z.string().trim().max(32).nullish(),
  // Étape à variantes exclusives : les valeurs sont bornées ici, les tags sont construits
  // par la règle pure `choiceGroupTag` / `choiceGroupMetaTags` (une seule convention).
  choiceGroup: z.string().trim().max(48).nullish(),
  choiceGroupLabel: z.string().trim().max(160).nullish(),
  choiceGroupNote: z.string().trim().max(320).nullish(),
  // Liens de fiche : bornés ici, **validés** (hôte + https) par `safeRushGuideLink`.
  dofusdbUrl: z.string().trim().max(500).nullish(),
  dofuspourlesnoobsUrl: z.string().trim().max(500).nullish(),
  dungeonIds: z.array(z.string().trim().min(1).max(64)).max(MAX_RUSH_DUNGEONS_PER_SEQUENCE).optional(),
  // Ids DofusDB **portables** : le serveur les résout vers `Dungeon.id` par `dofusdbId`.
  dungeonDbIds: z.array(z.number().int().positive()).max(MAX_RUSH_DUNGEONS_PER_SEQUENCE).optional(),
  // Repli portable par **nom** : 29 alternatives mesurées sur « Les totems de
  // Maïmane » (19/11/2026) — l'ancien plafond de 12 en perdait 17.
  dungeonNames: z
    .array(z.string().trim().min(1).max(200))
    .max(MAX_RUSH_DUNGEONS_PER_SEQUENCE)
    .optional(),
  dungeonOptionalIds: z
    .array(z.string().trim().min(1).max(64))
    .max(MAX_RUSH_DUNGEONS_PER_SEQUENCE)
    .optional(),
  takeEarly: z.boolean().optional(),
  isOptional: z.boolean().optional(),
  /** Étape de succès (icône trophée) — jamais une règle de blocage. */
  isSuccess: z.boolean().optional(),
  /** Tags d'activité : bornés, purement informatifs. */
  activityTags: z.array(RushImportActivityTagSchema).max(30).optional(),
  tips: z.string().max(4000).nullish(),
  note: z.string().max(4000).nullish(),
});

/**
 * Types de bloc acceptés par l'import — **la liste fermée** du schéma Prisma.
 * Un type inconnu est refusé (fail-closed) : le seed ne peut pas inventer une valeur.
 */
const RUSH_IMPORT_BLOCK_TYPES = [
  "DOFUS",
  "DOFUS_OBTAINED",
  "ZONE",
  "DONJON",
  "QUETE_SERIE",
  "ALIGNEMENT",
  "PREREQUIS",
  "SUCCES",
  "INFO",
  "SEPARATEUR",
  "COMBAT_TACTIQUE",
  "COMBAT_SEMI_TACTIQUE",
] as const;

const RushImportBlockSchema = z.object({
  title: z.string().trim().min(1).max(200),
  order: z.number().int().min(0).max(1000).optional(),
  // Métadonnées du bloc : bornées ici, validées à l'écriture (image, liens, hex).
  type: z.enum(RUSH_IMPORT_BLOCK_TYPES).optional(),
  chapter: z.number().int().min(0).max(1000).optional(),
  chapterLabel: z.string().trim().max(200).nullish(),
  description: z.string().max(8000).nullish(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullish(),
  imageUrl: z.string().trim().max(1000).nullish(),
  tips: z.string().max(4000).nullish(),
  links: z
    .array(z.object({ label: z.string().trim().min(1).max(120), url: z.string().trim().max(500) }))
    .max(10)
    .optional(),
  dofusId: z.string().trim().max(64).nullish(),
  isOptional: z.boolean().optional(),
  sequences: z.array(RushImportSequenceSchema).max(120),
});

const RushImportPayloadSchema = z.object({
  blocks: z.array(RushImportBlockSchema).min(1).max(80),
});

/**
 * (God) Importe un guide au format consolidé — **dry-run par défaut**.
 *
 * - `apply = false` : renvoie le **plan** (ce qui serait créé, ce qui existe déjà,
 *   ce qui est douteux) sans la moindre écriture ;
 * - `apply = true` : **ajoute** les blocs et les quêtes manquants. Aucune
 *   suppression, aucune réécriture : un bloc ou une quête déjà présents (même
 *   titre / même nom, à la casse et aux accents près) sont laissés **tels quels**.
 *
 * Un second passage sur le même fichier est donc un no-op (`isRushImportNoop`).
 */
export async function importRushGuide(raw: unknown, apply = false) {
  await requireRushAccess();

  const parsed = RushImportPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "Payload invalide",
      issues: parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "(racine)"} : ${issue.message}`),
    };
  }

  const guide = await getOrCreateRushSylvestreGuide();
  if (!guide) return { success: false as const, error: "Guide Rush introuvable" };

  const allDungeons = await db.dungeon.findMany({
    select: { id: true, dofusdbId: true, name: true, bossName: true, slug: true },
  });
  const knownDungeonIds = new Set(allDungeons.map((d) => d.id));
  const dungeonByDofusDbId = new Map(
    allDungeons.flatMap((d) => (d.dofusdbId != null ? [[d.dofusdbId, d.id] as const] : []))
  );
  const knownDungeonDbIds = new Set(dungeonByDofusDbId.keys());
  // Repli **portable** : les ids DofusDB ne sont remplis que sur une petite partie des
  // donjons locaux ; le nom / le boss, lui, existe toujours. On résout dans cet ordre :
  // nom → boss → **alias mesuré** (slug), règle pure `rush-dungeon-names`.
  const dungeonByName = new Map(allDungeons.map((d) => [normalizeRushDungeonName(d.name), d.id]));
  const dungeonByBoss = new Map(allDungeons.map((d) => [normalizeRushDungeonName(d.bossName), d.id]));
  const dungeonBySlug = new Map(allDungeons.map((d) => [normalizeRushDungeonName(d.slug), d.id]));
  const dungeonLookup = { byName: dungeonByName, byBoss: dungeonByBoss, bySlug: dungeonBySlug };
  const knownDungeonNames = new Set([...dungeonByName.keys(), ...dungeonByBoss.keys()]);
  const knownClassIds = new Set(DOFUS_CLASSES.map((c) => c.id));

  const plan = planRushImport(
    parsed.data,
    {
      milestones: guide.milestones.map((m) => ({
        id: m.id,
        title: m.title,
        sequences: m.sequences.map((s) => ({ id: s.id, subGuideName: s.subGuideName })),
      })),
    },
    { knownDungeonIds, knownDungeonDbIds, knownDungeonNames, knownClassIds }
  );

  if (!apply) return { success: true as const, data: { dryRun: true as const, plan } };

  const session = await auth();
  const { success: rateOk } = await rateLimit(`guide-import-rush:${session?.user?.id ?? "anon"}`, 3, 60_000);
  if (!rateOk) return { success: false as const, error: "Trop d'imports d'affilée, veuillez patienter." };

  if (isRushImportNoop(plan)) {
    return { success: true as const, data: { dryRun: false as const, applied: { blocks: 0, sequences: 0 }, plan } };
  }

  const tail = guide.milestones[guide.milestones.length - 1] ?? null;
  let nextOrder = guide.milestones.reduce((max, m) => Math.max(max, m.order), -1) + 1;
  const chapter = tail && tail.chapter > 0 ? tail.chapter : 1;
  const chapterLabel = tail?.chapterLabel ?? "Import";

  let createdBlocks = 0;
  let createdSequences = 0;
  // Deux blocs du fichier peuvent porter le même titre : on consomme chaque bloc du
  // payload **une seule fois** (sinon les quêtes du second seraient perdues).
  const payloadQueue = [...parsed.data.blocks];

  for (const blockPlan of plan.blocks) {
    const queueIndex = payloadQueue.findIndex((b) => importKey(b.title) === importKey(blockPlan.title));
    if (queueIndex < 0) continue;
    const payloadBlock = payloadQueue.splice(queueIndex, 1)[0];

    const newNames = new Set(blockPlan.sequences.filter((s) => s.status === "new").map((s) => importKey(s.name)));
    // Un bloc d'information (INFO, SEPARATEUR, DOFUS_OBTAINED, COMBAT_*) n'a pas de
    // quête : `newNames` est vide, mais le bloc doit quand même être créé. Un bloc de
    // quêtes vide reste écarté (aucun contenu à importer).
    const isNewNonQuestBlock =
      blockPlan.status === "new" &&
      typeof payloadBlock.type === "string" &&
      isRushNonQuestBlock(payloadBlock.type);
    if (newNames.size === 0 && !isNewNonQuestBlock) continue;

    let milestoneId = blockPlan.existingMilestoneId;
    if (!milestoneId) {
      const created = await db.guideMilestone.create({
        data: {
          guideId: guide.id,
          type: payloadBlock.type ?? "QUETE_SERIE",
          chapter: payloadBlock.chapter ?? chapter,
          chapterLabel: payloadBlock.chapterLabel?.trim() || chapterLabel,
          title: blockPlan.title,
          description: syncQuestCountInDescription(payloadBlock.description, countQuestsInBlock(payloadBlock.sequences)),
          accentColor: payloadBlock.accentColor ?? null,
          imageUrl: safeImageUrl(payloadBlock.imageUrl) || null,
          tips: payloadBlock.tips ?? null,
          // Forme bornée + allowlist d'URL, comme le studio (`rush-block-links`).
          links: normalizeRushBlockLinks(payloadBlock.links),
          dofusId: payloadBlock.dofusId ?? null,
          order: nextOrder,
          isOptional: payloadBlock.isOptional ?? false,
        },
        select: { id: true },
      });
      milestoneId = created.id;
      nextOrder += 1;
      createdBlocks += 1;
    }

    const existing = guide.milestones.find((m) => m.id === milestoneId);
    let sequenceOrder = (existing?.sequences ?? []).reduce((max, s) => Math.max(max, s.order), -1) + 1;
    const seen = new Set<string>();
    const rows = [];

    for (const sequence of payloadBlock.sequences) {
      const key = importKey(sequence.subGuideName);
      if (!newNames.has(key) || seen.has(key)) continue;
      seen.add(key);

      rows.push({
        milestoneId,
        order: sequenceOrder,
        subGuideRef: sequence.subGuideName.trim(),
        subGuideName: sequence.subGuideName.trim(),
        isPartial: false,
        isOptional: sequence.isOptional ?? false,
        alignReq: normalizeAlignmentCamp(sequence.alignReq) ?? null,
        // Code **canonique** seulement : une valeur inconnue n'est pas écrite.
        alignOrderCode: normalizeOrderCode(sequence.alignOrderCode),
        alignLevelReq: sequence.alignLevelReq ?? null,
        classReq: (sequence.classReq ?? "").trim().toLowerCase() || null,
        // Variante exclusive : le tag `choice_group` (même convention que le studio).
        // Les tags du seed (ressources, combats, donjons, métiers) sont bornés par Zod.
        activityTags: [
          ...(choiceGroupTag(sequence.choiceGroup) ?? []),
          ...choiceGroupMetaTags({
            label: sequence.choiceGroupLabel,
            note: sequence.choiceGroupNote,
          }),
          ...(sequence.activityTags ?? []),
        ],
        // Liens : allowlist d'hôte (`https` seulement) — même règle que le dry-run.
        dofusdbUrl: safeRushGuideLink("dofusdb", sequence.dofusdbUrl),
        dofuspourlesnoobsUrl: safeRushGuideLink("noobs", sequence.dofuspourlesnoobsUrl),
        questDbIds: boundQuestDbIds(sequence.questDbIds),
        // Les ids DofusDB sont **portables** ; on résout le `Dungeon.id` de la base cible.
        // Les ids locaux du payload restent acceptés pour les exports historique.
        ...(() => {
          const dungeonDbIds = (sequence.dungeonDbIds ?? []).filter((id) =>
            dungeonByDofusDbId.has(id)
          );
          const resolvedDungeonIds = dungeonDbIds
            .map((id) => dungeonByDofusDbId.get(id))
            .filter((id): id is string => Boolean(id));
          const resolvedByName = (sequence.dungeonNames ?? [])
            .map((name) => resolveRushDungeonByName(name, dungeonLookup))
            .filter((id): id is string => Boolean(id));
          const uniqueDungeonIds = [
            ...new Set([
              ...(sequence.dungeonIds ?? []).filter((id) => knownDungeonIds.has(id)),
              ...resolvedDungeonIds,
              ...resolvedByName,
            ]),
          ];
          return {
            dungeonIds: uniqueDungeonIds,
            dungeonDbIds,
            dungeonOptionalIds: (sequence.dungeonOptionalIds ?? []).filter(
              (id) => knownDungeonIds.has(id) && uniqueDungeonIds.includes(id)
            ),
          };
        })(),
        tips: sequence.tips ?? null,
        note: sequence.note ?? null,
        isSuccess: sequence.isSuccess ?? false,
      });
      sequenceOrder += 1;
    }

    if (!rows.length) continue;
    await db.guideSequence.createMany({ data: rows });
    createdSequences += rows.length;
  }

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guide.id,
    metadata: {
      op: "import-rush-guide",
      blocks: createdBlocks,
      sequences: createdSequences,
      plannedNew: plan.totals.sequencesNew,
    },
  });

  revalidateRushContent();
  return {
    success: true as const,
    data: { dryRun: false as const, applied: { blocks: createdBlocks, sequences: createdSequences }, plan },
  };
}

// ---------------------------------------------------------------------------
// Positions DPLN — synchro des séquences existantes (l'import est additif)
// ---------------------------------------------------------------------------

/**
 * **Synchro des positions DPLN** — l'import consolidé ajoute les blocs et quêtes
 * manquants, mais ne réécrit **jamais** une séquence existante : les tags
 * `pos_tags` du seed ne peuvent donc pas atteindre un guide déjà en base.
 *
 * Cette action comble ce trou pour le seul tag technique `pos_tags` :
 * - résolution par `questDbIds` (fait mesuré : 533/536 en local) ;
 * - textes, ressources, succès et contraintes ne sont **pas** touchés ;
 * - un zaap manuel (`zaapX`/`zaapY`) reste prioritaire ;
 * - dry-run par défaut ; un second passage est un no-op (0 mise à jour).
 */
export async function syncRushPositions(apply = false) {
  await requireRushAccess();

  const guide = await getOrCreateRushSylvestreGuide();
  if (!guide) return { success: false as const, error: "Guide Rush introuvable" };

  const plan = planRushPositionSync(
    guide.milestones.flatMap((milestone) =>
      milestone.sequences.map((sequence) => ({
        id: sequence.id,
        name: sequence.subGuideName,
        questDbIds: sequence.questDbIds,
        activityTags: sequence.activityTags,
        // Un succès hors trame n'a pas de position : le plan le compte à part.
        isSuccess: sequence.isSuccess,
      }))
    ),
    RUSH_POSITION_MAP
  );
  const summary = summarizeRushPositionSyncPlan(plan);

  if (!apply) return { success: true as const, data: { dryRun: true as const, plan: summary } };

  const session = await auth();
  const { success: rateOk } = await rateLimit(
    `guide-sync-rush-positions:${session?.user?.id ?? "anon"}`,
    3,
    60_000
  );
  if (!rateOk) {
    return { success: false as const, error: "Trop de synchronisations d'affilée, veuillez patienter." };
  }

  if (plan.updates.length === 0) {
    return {
      success: true as const,
      data: { dryRun: false as const, applied: { updated: 0 }, plan: summary },
    };
  }

  // Plus de 500 lignes d'un coup dépasseraient le délai d'une transaction ; chaque
  // lot de 100 est atomique et l'action reste idempotente si un lot échoue.
  let updated = 0;
  for (let index = 0; index < plan.updates.length; index += 100) {
    const chunk = plan.updates.slice(index, index + 100);
    await db.$transaction(
      chunk.map((update) =>
        db.guideSequence.update({
          where: { id: update.sequenceId },
          data: { activityTags: update.activityTags },
        })
      )
    );
    updated += chunk.length;
  }

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guide.id,
    metadata: {
      op: "sync-rush-positions",
      updated,
      unchanged: plan.unchanged,
      withoutPosition: plan.withoutPosition,
    },
  });

  revalidateRushContent();
  return {
    success: true as const,
    data: { dryRun: false as const, applied: { updated }, plan: summary },
  };
}

// ---------------------------------------------------------------------------
// Contenu (conseils + monstres) — enrichissement des séquences existantes
// ---------------------------------------------------------------------------

/**
 * **Enrichissement du contenu déjà en base** — l'import consolidé ajoute les blocs
 * et les quêtes manquants, mais ne réécrit **jamais** une séquence existante : les
 * conseils (2b) et les monstres des combats (2a) du seed ne peuvent donc pas
 * l'atteindre. Mesure locale du 20/11/2026 : **530 conseils vides / 536**,
 * **742 tags de combat sans monstres / 742**.
 *
 * Deux garde-fous, dans cet ordre :
 * - un conseil déjà écrit dans God n'est **jamais** écrasé — seul un `tips` vide
 *   reçoit le texte du seed (un texte différent est compté « protégé ») ;
 * - un tag de combat qui porte déjà ses monstres n'est **jamais** remplacé ; aucun
 *   tag n'est ajouté ni supprimé, et un tag que le payload ne sait pas résoudre
 *   reste signalé dans le plan.
 *
 * Dry-run par défaut ; un second passage est un no-op (0 mise à jour).
 */
export async function syncRushGuideContent(raw: unknown, apply = false) {
  await requireRushAccess();

  const parsed = RushImportPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "Payload invalide",
      issues: parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "(racine)"} : ${issue.message}`),
    };
  }

  const guide = await getOrCreateRushSylvestreGuide();
  if (!guide) return { success: false as const, error: "Guide Rush introuvable" };

  const plan = planRushContentSync(
    parsed.data,
    guide.milestones.flatMap((milestone) =>
      milestone.sequences.map((sequence) => ({
        id: sequence.id,
        blockTitle: milestone.title,
        name: sequence.subGuideName,
        tips: sequence.tips,
        activityTags: sequence.activityTags,
      }))
    )
  );
  const summary = summarizeRushContentSyncPlan(plan);

  if (!apply) return { success: true as const, data: { dryRun: true as const, plan: summary } };

  const session = await auth();
  const { success: rateOk } = await rateLimit(
    `guide-sync-rush-content:${session?.user?.id ?? "anon"}`,
    3,
    60_000
  );
  if (!rateOk) {
    return { success: false as const, error: "Trop de synchronisations d'affilée, veuillez patienter." };
  }

  if (plan.updates.length === 0) {
    return {
      success: true as const,
      data: { dryRun: false as const, applied: { updated: 0, tips: 0, monsters: 0 }, plan: summary },
    };
  }

  // Même découpage que les positions : un lot de 100 est atomique et l'action reste
  // idempotente si un lot échoue (le passage suivant repart d'un plan recalculé).
  let updated = 0;
  let tipsFilled = 0;
  let monsters = 0;
  for (let index = 0; index < plan.updates.length; index += 100) {
    const chunk = plan.updates.slice(index, index + 100);
    await db.$transaction(
      chunk.map((update) =>
        db.guideSequence.update({
          where: { id: update.sequenceId },
          data: {
            ...(update.tipsFilled && update.tips !== null ? { tips: update.tips } : {}),
            ...(update.activityTags ? { activityTags: update.activityTags as never } : {}),
          },
        })
      )
    );
    updated += chunk.length;
    tipsFilled += chunk.filter((update) => update.tipsFilled).length;
    monsters += chunk.reduce((sum, update) => sum + update.monstersAdded, 0);
  }

  await logGodWrite({
    action: "GOD_RUSH_UPDATE",
    targetType: "DATA_SYNC",
    targetId: guide.id,
    metadata: {
      op: "sync-rush-content",
      updated,
      tips: tipsFilled,
      monsters,
      tipsProtected: plan.tipsProtected,
      tagsWithoutSource: plan.tagsWithoutSource,
    },
  });

  revalidateRushContent();
  return {
    success: true as const,
    data: {
      dryRun: false as const,
      applied: { updated, tips: tipsFilled, monsters },
      plan: summary,
    },
  };
}

/**
 * **Lot 4 — God : route d'alignement.** Crée la **jumelle** d'une séquence : même jalon,
 * même `order`, camp OPPOSÉ. C'est ce qui rend la saisie rapide : les deux branches se
 * lisent ensuite en deux colonnes parallèles (slot miroir), sans dupliquer le guide.
 *
 * Fail-closed : une séquence sans `alignReq` exploitable est refusée (on ne devine pas
 * un camp). Le code d'Ordre (`alignOrderCode`) et son palier (`alignLevelReq`) sont
 * recopiés : la jumelle est une quête d'Ordre **du camp opposé**. Le seuil legacy
 * `alignOrderReq` n'est plus recopié (retiré le 27/10/2026, S5-1).
 */
export async function duplicateRushSequenceAsTwin(sequenceId: string) {
  await requireRushAccess();

  const source = await db.guideSequence.findUnique({ where: { id: sequenceId } });
  if (!source) return { success: false as const, error: "Séquence introuvable" };

  const camp = (source.alignReq ?? "").trim().toLowerCase();
  if (camp !== "bontarien" && camp !== "brakmarien") {
    return {
      success: false as const,
      error: "Cette séquence n'a pas de camp : renseigne d'abord Bontarien ou Brâkmarien",
    };
  }
  const twinCamp = camp === "bontarien" ? "brakmarien" : "bontarien";

  const twin = await db.guideSequence.create({
    data: {
      milestoneId: source.milestoneId,
      order: source.order,
      subGuideRef: `${source.subGuideRef} [${twinCamp}]`,
      subGuideName: `${source.subGuideName} [${twinCamp}]`,
      stepFrom: source.stepFrom,
      stepTo: source.stepTo,
      isPartial: source.isPartial,
      isOptional: source.isOptional,
      note: source.note,
      isResume: source.isResume,
      dofusdbUrl: source.dofusdbUrl,
      dofuspourlesnoobsUrl: source.dofuspourlesnoobsUrl,
      tips: source.tips,
      alignReq: twinCamp,
      // Le PALIER se recopie (il est symétrique entre les deux camps) ; le code d'Ordre,
      // lui, appartient au camp d'origine : c'est la jumelle d'Ordre qui l'attribue
      // (`duplicateRushSequenceOrderTwin`). L'ancien seuil `alignOrderReq` n'existe plus.
      alignLevelReq: source.alignLevelReq,
      isSuccess: source.isSuccess,
      icon: source.icon,
      metamobMonsterId: source.metamobMonsterId,
      activityTags: (source.activityTags ?? []) as never,
      dungeonId: source.dungeonId,
      dungeonIds: source.dungeonIds ?? [],
    },
    select: { id: true },
  });

  revalidateRushContent();
  return { success: true as const, data: { id: twin.id, alignReq: twinCamp } };
}


/**
 * **Lot 4 bis — jumelle d'ORDRE.** Crée les **2 autres Ordres** de la même cité, au
 * même jalon et au même `order`. Les 5 quêtes d'apprentissage ont un nom propre par
 * Ordre : sans cette action, il faudrait les saisir 3 fois.
 *
 * Idempotent : une branche d'Ordre déjà présente est laissée telle quelle.
 * Fail-closed : sans cité ou sans Ordre sur la source, on refuse.
 */
export async function duplicateRushSequenceAsOrderTwins(sequenceId: string) {
  await requireRushAccess();

  const source = await db.guideSequence.findUnique({ where: { id: sequenceId } });
  if (!source) return { success: false as const, error: "Séquence introuvable" };

  const camp = (source.alignReq ?? "").trim().toLowerCase();
  const campaignOrders = orderCodesForCamp(camp);
  if (!campaignOrders.length) return { success: false as const, error: "Cette séquence n'a pas de cité (Bontarien / Brâkmarien)" };

  // ⚠️ `alignOrderCode` a reçu deux vocabulaires : l'id court de `ORDERS` (`vaillant`,
  // écrit par l'ancien studio et par cette action) et le code canonique
  // (`coeur_vaillant`, attendu par la règle de route). On **normalise** avant de comparer,
  // sinon une jumelle déjà présente serait recréée en double.
  const sourceCode = normalizeOrderCode(source.alignOrderCode);
  if (!sourceCode) {
    return { success: false as const, error: "Cette séquence n'a pas d'Ordre : renseigne-le d'abord" };
  }

  const existing = await db.guideSequence.findMany({
    where: { milestoneId: source.milestoneId, order: source.order, alignOrderCode: { not: null } },
    select: { alignOrderCode: true },
  });
  const existingCodes = new Set(
    existing.map((s) => normalizeOrderCode(s.alignOrderCode) ?? (s.alignOrderCode ?? "").trim())
  );

  let created = 0;
  for (const other of campaignOrders) {
    if (other.code === sourceCode) continue;
    if (existingCodes.has(other.code)) continue;

    await db.guideSequence.create({
      data: {
        milestoneId: source.milestoneId,
        order: source.order,
        subGuideRef: `${source.subGuideRef} [${other.label}]`,
        subGuideName: `${source.subGuideName} [${other.label}]`,
        stepFrom: source.stepFrom,
        stepTo: source.stepTo,
        isPartial: source.isPartial,
        isOptional: source.isOptional,
        note: source.note,
        isResume: source.isResume,
        dofusdbUrl: source.dofusdbUrl,
        dofuspourlesnoobsUrl: source.dofuspourlesnoobsUrl,
        tips: source.tips,
        alignReq: source.alignReq,
        alignOrderCode: other.code,
        alignLevelReq: source.alignLevelReq,
        classReq: source.classReq,
        isSuccess: source.isSuccess,
        icon: source.icon,
        metamobMonsterId: source.metamobMonsterId,
        activityTags: (source.activityTags ?? []) as never,
        dungeonId: source.dungeonId,
        dungeonIds: source.dungeonIds ?? [],
      },
      select: { id: true },
    });
    existingCodes.add(other.code);
    created += 1;
  }

  revalidateRushContent();
  return { success: true as const, data: { created } };
}
