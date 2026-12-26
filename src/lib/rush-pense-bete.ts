/**
 * 📋 Pense-bête du Rush — règles pures d'affichage des métiers / objets.
 *
 * Les listes du pense-bête viennent de la feuille (« Paysan 200 », « Alchimiste
 * 40 »…) ou de GOD (chaînes libres). On les résout vers le référentiel des
 * métiers (nom officiel + icône locale `/assets/rush-sylvestre/<slug>.png` +
 * niveau) sans jamais dépendre d'un asset distant.
 */

import { resolveMetierJob } from "@/lib/metiers";
import { getMetierIconPath } from "@/lib/rush-guide-utils";

export type ParsedPenseBeteMetier = {
  raw: string;
  name: string;
  level: number | null;
  icon: string;
  jobId: string | null;
};

/**
 * « Paysan 200 » / « Alchimiste niv. 40 » / « Mineur » → métier résolu + niveau.
 * Un libellé sans niveau reste valide (`level: null`, jamais 200 inventé).
 */
export function parsePenseBeteMetier(raw: string): ParsedPenseBeteMetier {
  const original = String(raw ?? "").trim();
  const match = original.match(/^(.*?)(?:\s+(?:niv(?:eau)?\.?\s*)?(\d{1,3}))?$/i);
  const baseName = (match?.[1] ?? original).trim() || original;
  const parsedLevel = match?.[2] ? Number(match[2]) : NaN;
  const level = Number.isFinite(parsedLevel)
    ? Math.max(1, Math.min(200, Math.round(parsedLevel)))
    : null;
  const job = resolveMetierJob(original) ?? resolveMetierJob(baseName);
  const name = job?.name ?? baseName;
  return {
    raw: original,
    name,
    level,
    icon: getMetierIconPath(name),
    jobId: job?.id ?? null,
  };
}

/** Résout toute liste de chaînes du pense-bête (dédupliquée par métier + niveau). */
export function parsePenseBeteMetiers(list: readonly string[] | null | undefined): ParsedPenseBeteMetier[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: ParsedPenseBeteMetier[] = [];
  for (const entry of list) {
    if (typeof entry !== "string" || !entry.trim()) continue;
    const parsed = parsePenseBeteMetier(entry);
    const key = `${parsed.name.toLowerCase()}::${parsed.level ?? "?"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}
