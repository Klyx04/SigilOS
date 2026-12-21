/**
 * Rush Sylvestre — **rush multi-compte** (2 à 8 personnages déclarés) : règles pures.
 *
 * Un rush multi est une sélection de 2 à 8 personnages du **même profil**
 * (principal + mules déclarées), chacun avec une **classe déclarée**. Chaque personnage
 * garde sa progression, sa route (cité / Ordre / classe) et ses coches ; le multi ne
 * fait qu'agréger les besoins et fournir un sélecteur de personnage actif.
 *
 * Aucune I/O ici : le stockage vit dans `UserProfile.rushMulti` / `PublicProfile.rushMulti`.
 */

import { z } from "zod";
import {
  aggregateRushResources,
  type RushResourceAgg,
} from "@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils";
import { resolveDofusClassId } from "@/lib/dofus-assets";
import { stepCounts } from "@/lib/rush-choice-groups";
import { isInfoSequence } from "@/lib/rush-guide-utils";
import { resolveRushRoute } from "@/lib/rush-route";
import type { RushMilestone } from "@/types/rush-guide-types";

export const RUSH_MULTI_GUIDE_SLUG = "rush-sylvestre";
export const RUSH_MULTI_MIN = 2;
export const RUSH_MULTI_MAX = 8;
export const RUSH_MULTI_SLOT_MAX = 60;
export const RUSH_MULTI_DATE_MAX = 40;

export type RushMultiDeclaredCharacter = {
  /** `"PRINCIPAL"` ou le pseudo de la mule. */
  slot: string;
  name: string;
  classe: string;
  isMain: boolean;
};

export type RushMultiState = {
  guideSlug: string;
  characterSlots: string[];
  activeSlot: string;
  launchedAt: string;
};

const rushMultiSlotSchema = z
  .string()
  .trim()
  .min(1)
  .max(RUSH_MULTI_SLOT_MAX)
  .regex(/^[^\\/:*?"<>|]+$/);

const rushMultiSchema = z.object({
  guideSlug: z.string().trim().min(1).max(RUSH_MULTI_GUIDE_SLUG.length),
  characterSlots: z
    .array(rushMultiSlotSchema)
    .min(RUSH_MULTI_MIN)
    .max(RUSH_MULTI_MAX)
    .refine((slots) => new Set(slots).size === slots.length, "Personnages en double."),
  activeSlot: rushMultiSlotSchema,
  launchedAt: z.string().trim().max(RUSH_MULTI_DATE_MAX).optional(),
});

function normalizeSlot(value: string): string {
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === "principal") return "PRINCIPAL";
  return trimmed;
}

/**
 * Valide et normalise un état `rushMulti` (2–8 personnages, actif inclus).
 * `null` si la forme est invalide (fail-closed).
 */
export function normalizeRushMulti(raw: unknown): RushMultiState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const parsed = rushMultiSchema.safeParse(raw);
  if (!parsed.success) return null;
  if (parsed.data.guideSlug !== RUSH_MULTI_GUIDE_SLUG) return null;
  const slots = parsed.data.characterSlots.map(normalizeSlot);
  const activeSlot = normalizeSlot(parsed.data.activeSlot);
  if (new Set(slots).size !== slots.length) return null;
  if (!slots.includes(activeSlot)) return null;
  const launchedAt =
    parsed.data.launchedAt && !Number.isNaN(Date.parse(parsed.data.launchedAt))
      ? parsed.data.launchedAt
      : new Date().toISOString();
  return {
    guideSlug: RUSH_MULTI_GUIDE_SLUG,
    characterSlots: slots,
    activeSlot,
    launchedAt,
  };
}

/** Lecture brute d'une colonne JSON Prisma (retourne `null` si vide/abîmée). */
export function readRushMulti(raw: unknown): RushMultiState | null {
  return normalizeRushMulti(raw);
}

/**
 * Inventaire des personnages **éligibles** au multi à partir du profil déclaré :
 * principal + mules, filtrés sur la présence d'une **classe** (obligatoire pour la route
 * des quêtes de classe) et dédupliqués.
 */
export function buildRushMultiDeclared(input: {
  main: { pseudo?: string | null; classe?: string | null } | null | undefined;
  mules?: ReadonlyArray<{ pseudo?: string | null; classe?: string | null }> | null;
}): RushMultiDeclaredCharacter[] {
  const out: RushMultiDeclaredCharacter[] = [];
  const seen = new Set<string>();
  const mainPseudo = (input.main?.pseudo ?? "").trim();
  const mainClasse = (input.main?.classe ?? "").trim();
  if (mainPseudo && mainClasse) {
    out.push({ slot: "PRINCIPAL", name: mainPseudo.slice(0, 40), classe: mainClasse, isMain: true });
    seen.add("principal");
  }
  for (const mule of input.mules ?? []) {
    const pseudo = normalizeSlot(String(mule?.pseudo ?? ""));
    const classe = (mule?.classe ?? "").trim();
    if (!pseudo || pseudo === "PRINCIPAL" || !classe) continue;
    const key = pseudo.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ slot: pseudo, name: pseudo.slice(0, 40), classe, isMain: false });
  }
  return out;
}

/**
 * Nettoie une sélection conservée en base quand le profil a changé : retire les
 * personnages qui ne sont plus déclarés/éligibles, recale l'actif, et désactive le
 * multi s'il reste moins de 2 personnages.
 */
export function pruneRushMulti(
  raw: unknown,
  declared: ReadonlyArray<Pick<RushMultiDeclaredCharacter, "slot">>,
  options: { min?: number } = {}
): RushMultiState | null {
  const state = readRushMulti(raw);
  if (!state) return null;
  const allowed = new Set(declared.map((entry) => entry.slot));
  const slots = state.characterSlots.filter((slot) => allowed.has(slot));
  const min = options.min ?? RUSH_MULTI_MIN;
  if (slots.length < min) return null;
  const activeSlot = slots.includes(state.activeSlot) ? state.activeSlot : slots[0];
  return normalizeRushMulti({
    guideSlug: state.guideSlug,
    characterSlots: slots,
    activeSlot,
    launchedAt: state.launchedAt,
  });
}

/** Filtre une sélection candidate sur les personnages déclarés éligibles. */
export function sanitizeRushMultiSlots(
  declared: ReadonlyArray<Pick<RushMultiDeclaredCharacter, "slot">>,
  rawSlots: readonly string[]
): string[] {
  const allowed = new Map(declared.map((entry) => [entry.slot.toLowerCase(), entry.slot]));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawSlots) {
    const normalized = normalizeSlot(String(raw ?? ""));
    const resolved = allowed.get(normalized.toLowerCase());
    if (!resolved) continue;
    const key = resolved.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
    if (out.length >= RUSH_MULTI_MAX) break;
  }
  return out;
}

/** Bascule le personnage actif si (et seulement si) il appartient à la sélection. */
export function switchRushMultiActive(
  state: RushMultiState,
  slot: string
): RushMultiState | null {
  const wanted = normalizeSlot(slot);
  if (!state.characterSlots.includes(wanted)) return null;
  return { ...state, activeSlot: wanted };
}

export type RushMultiProgressCharacter = {
  slot: string;
  name: string;
  classe: string | null;
  isMain: boolean;
  alignment?: string | null;
  alignmentOrder?: string | null;
  completedSequenceIds: Iterable<string>;
};

export type RushResourceMultiLine = Omit<RushResourceAgg, "count"> & {
  total: number;
  perCharacter: Array<{ slot: string; name: string; count: number }>;
};

function routeMilestonesForCharacter(
  guide: readonly RushMilestone[],
  character: Pick<RushMultiProgressCharacter, "classe" | "alignment" | "alignmentOrder">
): RushMilestone[] {
  return resolveRushRoute(guide as RushMilestone[], {
    camp: character.alignment ?? null,
    order: character.alignmentOrder ?? null,
    playerClass: resolveDofusClassId(character.classe),
  });
}

/**
 * Ressources nécessaires au multi = somme des besoins **restants** de chaque personnage
 * selon sa propre route (classe / cité / Ordre) et sa propre progression.
 *
 * Deux personnages au même stade donnent ×2 ; un personnage plus avancé ne compte que
 * ce qu'il lui reste réellement.
 */
export function aggregateRushMultiResources(
  guide: readonly RushMilestone[],
  characters: readonly RushMultiProgressCharacter[],
  options: { includeCompleted?: boolean } = {}
): RushResourceMultiLine[] {
  const lines = new Map<string, RushResourceMultiLine>();
  for (const character of characters) {
    const route = routeMilestonesForCharacter(guide, character);
    const completed = options.includeCompleted
      ? undefined
      : new Set(character.completedSequenceIds);
    const resources = aggregateRushResources(route, completed);
    for (const resource of resources) {
      let line = lines.get(resource.key);
      if (!line) {
        line = {
          key: resource.key,
          name: resource.name,
          id: resource.id,
          imageUrl: resource.imageUrl,
          url: resource.url,
          levels: resource.levels ? [...resource.levels] : undefined,
          chapters: resource.chapters ? [...resource.chapters] : undefined,
          total: 0,
          perCharacter: [],
        };
        lines.set(resource.key, line);
      }
      line.total += resource.count;
      line.perCharacter.push({
        slot: character.slot,
        name: character.name,
        count: resource.count,
      });
      if (resource.id) line.id = line.id || resource.id;
      if (resource.imageUrl) line.imageUrl = line.imageUrl || resource.imageUrl;
      if (resource.url) line.url = line.url || resource.url;
      if (resource.levels?.length) {
        const levels = new Set([...(line.levels ?? []), ...resource.levels]);
        line.levels = [...levels];
      }
      if (resource.chapters?.length) {
        const chapters = new Set([...(line.chapters ?? []), ...resource.chapters]);
        line.chapters = [...chapters];
      }
    }
  }
  return [...lines.values()].sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name, "fr")
  );
}

export type RushMultiProgressSummary = {
  totalSteps: number;
  doneSteps: number;
  percent: number;
  perCharacter: Array<{
    slot: string;
    name: string;
    doneSteps: number;
    totalSteps: number;
    percent: number;
  }>;
};

/** Progression agrégée du multi (somme des étapes de chaque personnage). */
export function summarizeRushMultiProgress(
  guide: readonly RushMilestone[],
  characters: readonly RushMultiProgressCharacter[]
): RushMultiProgressSummary {
  const perCharacter = characters.map((character) => {
    const route = routeMilestonesForCharacter(guide, character);
    const completed = new Set(character.completedSequenceIds);
    let totalSteps = 0;
    let doneSteps = 0;
    for (const milestone of route) {
      if (isInfoSequence(milestone as never)) continue;
      const sequences = (milestone.sequences ?? []).filter(
        (sequence) => !isInfoSequence(sequence as never)
      );
      const counts = stepCounts(sequences as never, completed);
      totalSteps += counts.total;
      doneSteps += counts.done;
    }
    return {
      slot: character.slot,
      name: character.name,
      doneSteps,
      totalSteps,
      percent: totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0,
    };
  });
  const totalSteps = perCharacter.reduce((sum, entry) => sum + entry.totalSteps, 0);
  const doneSteps = perCharacter.reduce((sum, entry) => sum + entry.doneSteps, 0);
  return {
    totalSteps,
    doneSteps,
    percent: totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0,
    perCharacter,
  };
}
