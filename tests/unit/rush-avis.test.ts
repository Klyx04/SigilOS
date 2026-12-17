/**
 * Avis de recherche ≤ niveau 120 dans le Rush.
 *
 * Le besoin : lister les avis ≤ 120 (ceux qui rapportent les Primatons du Chasseur
 * de primes pour la quête « Les bandits de Cania »), permettre de cocher fait /
 * pas fait, et voir qui les a faits — sans jamais montrer les membres à un visiteur
 * non connecté. Les coches sont les MÊMES que le module Succès (User/PublicBountyCompletion).
 *
 * Ce fichier verrouille :
 *  1. les règles pures (filtre ≤ 120, résumé Primatons/fragments, stockage local invité) ;
 *  2. les gardes serveur (guilde active, serveur + consentement annuaire pour les visiteurs) ;
 *  3. le câblage des quatre surfaces (dashboard, guide public, overlay interne/externe).
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  RUSH_AVIS_CANIA_QUEST_URL,
  RUSH_AVIS_MAX_LEVEL,
  RUSH_AVIS_PRIMATON_CAP,
  filterRushAvisBounties,
  isRushAvisLevel,
  parseRushAvisLocalChecks,
  resolveRushAvisVisitorSlot,
  rushAvisFicheHref,
  rushAvisLocalKey,
  summarizeRushAvis,
  toggleRushAvisLocalId,
} from "@/lib/rush-avis";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOf = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const MODAL = "src/components/dofus-quests/rush/RushAvisModal.tsx";
const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
const PUBLIC = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
const HEADER = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayHeader.tsx";

describe("avis ≤ 120 — règles pures", () => {
  it("borne le niveau à 120 et garde le plafond de 9 Primatons", () => {
    expect(RUSH_AVIS_MAX_LEVEL).toBe(120);
    expect(RUSH_AVIS_PRIMATON_CAP).toBe(9);
    expect(RUSH_AVIS_CANIA_QUEST_URL).toContain("les-bandits-de-cania.html");
    expect(isRushAvisLevel(120)).toBe(true);
    expect(isRushAvisLevel(5)).toBe(true);
    expect(isRushAvisLevel(121)).toBe(false);
    expect(isRushAvisLevel(0)).toBe(false);
    expect(isRushAvisLevel(Number.NaN)).toBe(false);
  });

  it("filtre au niveau 120 et trie par niveau puis nom", () => {
    const rows = [
      { id: "b", name: "Zorro", level: 80, zoneName: null, slug: null, imageUrl: null },
      { id: "x", name: "Trop haut", level: 121, zoneName: null, slug: null, imageUrl: null },
      { id: "a", name: "Alpha", level: 20, zoneName: null, slug: null, imageUrl: null },
      { id: "c", name: "Beta", level: 80, zoneName: null, slug: null, imageUrl: null },
      { id: "z", name: "Zéro", level: 0, zoneName: null, slug: null, imageUrl: null },
    ];
    expect(filterRushAvisBounties(rows).map((row) => row.id)).toEqual(["a", "c", "b"]);
  });

  it("résume les Primatons (max 9) et les fragments de la carte de Cania (3 Primatons chacun)", () => {
    const bounties = Array.from({ length: 12 }, (_, index) => ({ id: `b${index}` }));
    expect(summarizeRushAvis(bounties, ["b0", "b1", "b2", "b3"])).toEqual({
      total: 12,
      done: 4,
      primatons: 4,
      fragments: 1,
      remainingForNine: 5,
    });
    expect(summarizeRushAvis(bounties, bounties.map((b) => b.id))).toEqual({
      total: 12,
      done: 12,
      primatons: 9,
      fragments: 3,
      remainingForNine: 0,
    });
    // Une coche inconnue n'est jamais comptée.
    const unknown = summarizeRushAvis(bounties, ["b0", "inconnu"]);
    expect(unknown.done).toBe(1);
    expect(unknown.total).toBe(12);
  });

  it("construit le lien de fiche : slug sinon id", () => {
    expect(rushAvisFicheHref({ id: "abc", slug: "sam-sagaz" })).toBe("/boss/sam-sagaz");
    expect(rushAvisFicheHref({ id: "abc", slug: null })).toBe("/boss/abc");
    expect(rushAvisFicheHref({ id: "abc", slug: "  " })).toBe("/boss/abc");
  });

  it("mappe le personnage local du visiteur vers le slot Succès (mule sinon principal)", () => {
    const mules = [{ pseudo: "MaMule" }, { pseudo: "AutreMule" }];
    expect(resolveRushAvisVisitorSlot(mules, "mamule")).toBe("MaMule");
    expect(resolveRushAvisVisitorSlot(mules, "Inconnu")).toBe("PRINCIPAL");
    expect(resolveRushAvisVisitorSlot(mules, null)).toBe("PRINCIPAL");
    expect(resolveRushAvisVisitorSlot([], "MaMule")).toBe("PRINCIPAL");
  });

  it("persiste les coches invitées par personnage dans le navigateur, sans compte", () => {
    expect(rushAvisLocalKey("sigil_guest_rush-sylvestre_")).toBe("sigil_guest_rush-sylvestre_bounties");
    expect(rushAvisLocalKey("sigil_guest_rush-sylvestre_c_moniop-295_")).toBe(
      "sigil_guest_rush-sylvestre_c_moniop-295_bounties"
    );
    expect(parseRushAvisLocalChecks("{pas du json")).toEqual([]);
    expect(parseRushAvisLocalChecks(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parseRushAvisLocalChecks(JSON.stringify([" b1 ", "b1", 42, "", "b2"]))).toEqual(["b1", "b2"]);
    expect(toggleRushAvisLocalId(["b1"], "b2")).toEqual(["b1", "b2"]);
    expect(toggleRushAvisLocalId(["b1", "b2"], "b1")).toEqual(["b2"]);
  });
});

describe("avis ≤ 120 — gardes serveur", () => {
  it("le catalogue ne lit que les avis siphonnés ≤ 120, borné et trié", () => {
    const code = codeOf("src/server/rush-avis.ts");
    expect(code).toContain("isBountyMonster: true");
    expect(code).toContain("gt: 0, lte: RUSH_AVIS_MAX_LEVEL");
    expect(code).toContain("take: 200");
    expect(code).toContain("filterRushAvisBounties");
    expect(code).not.toContain("console.log");
  });

  it("la vue visiteur lit le serveur du profil et le consentement annuaire (jamais un paramètre client)", () => {
    const code = codeOf("src/server/rush-avis.ts");
    expect(code).toContain("getPublicAccount()");
    expect(code).toContain("account.profile.dofusServerId");
    expect(code).toContain("showOnDirectory: true");
    expect(code).toContain("publicBountyCompletion.findMany");
    expect(code).not.toContain("searchParams");
    expect(code).not.toContain("console.log");
    // La réponse ne transporte que pseudo + classe : aucun identifiant de profil.
    const start = code.indexOf("loadPublicRushAvisOverview");
    const body = code.slice(start, start + 4200);
    expect(body).toContain("pseudoDofus");
    expect(body).toContain("classe");
    expect(body).not.toMatch(/doneBy\[[^\]]+\]\s*=\s*.*publicProfileId/);
  });

  it("la vue membre exige l'appartenance à la guilde et ne lit que les membres ACTIFS", () => {
    const code = codeOf("src/server/actions/rush-avis-actions.ts");
    expect(code).toContain("getUserContext");
    expect(code).toContain("canViewSucces");
    expect(code).toContain("resolveSuccesCharacterSlotOrNull");
    expect(code).toContain("discordGuildId");
    expect(code).toContain('status: "ACTIVE"');
    expect(code).toContain("userBountyCompletion.findMany");
    expect(code).toContain("guildConfig");
    expect(code).not.toContain("console.log");
    expect(code).not.toContain("metamobApiKey");
  });

  it("la couture publique ne réexporte que des actions gardées existantes", () => {
    const seam = codeOf("src/app/guides/rush-sylvestre/_actions/public-avis.ts");
    expect(seam).toContain('"use server"');
    expect(seam).toContain("loadRushAvisCatalog");
    expect(seam).toContain("loadPublicRushAvisOverview");
    expect(seam).toContain("togglePublicBounty");
  });
});

describe("avis ≤ 120 — la modale partagée", () => {
  it("existe, explique les Primatons / Cania et rend les coches", () => {
    expect(existsSync(path.join(ROOT, MODAL))).toBe(true);
    const modal = codeOf(MODAL);
    expect(modal).toContain("Avis de recherche");
    expect(modal).toContain("≤ 120");
    expect(modal).toContain("RUSH_AVIS_CANIA_QUEST_URL");
    expect(modal).toContain("Primaton");
    expect(modal).toContain("Fragments");
    expect(modal).toContain("aria-pressed");
    expect(modal).toContain("doneBy");
    // Non connecté : aucune visibilité des membres.
    expect(modal).toContain('mode !== "guest"');
    expect(modal).toContain("non connecté");
  });

  it("est responsive et scrolle à l'intérieur (même coque que Progression Donjons)", () => {
    const modal = codeOf(MODAL);
    expect(modal).toContain("h-[100dvh] max-h-[100dvh]");
    expect(modal).toContain("sm:w-[min(860px,calc(100vw-2rem))]");
    expect(modal).toContain("sm:w-[min(520px,calc(100vw-2rem))]");
    expect(modal).toContain("min-h-0 flex-1 overflow-y-auto");
    expect(modal).toContain("data-quality={quality}");
  });
});

describe("avis ≤ 120 — câblage des quatre surfaces", () => {
  it("dashboard : bouton, chargement guilde et modale mode membre", () => {
    const code = codeOf(DASHBOARD);
    expect(code).toContain("RushAvisModal");
    expect(code).toContain("useRushAvisState");
    expect(code).toContain("getRushAvisOverview");
    expect(code).toContain("toggleUserBounty");
    expect(code).toContain("/assets/avis/avitons.png");
    expect(code).toContain("<RushAvisModal");
    expect(code).toContain('mode="member"');
  });

  it("public : bouton disponible connecté et non connecté, stockage local sans visibilité", () => {
    expect(existsSync(path.join(ROOT, "src/app/guides/rush-sylvestre/_actions/public-avis.ts"))).toBe(true);
    const code = codeOf(PUBLIC);
    expect(code).toContain("RushAvisModal");
    expect(code).toContain("useRushAvisState");
    expect(code).toContain('@/app/guides/rush-sylvestre/_actions/public-avis');
    expect(code).toContain('mode={visitor ? "visitor" : "guest"}');
    expect(code).toContain("readRushAvisLocalChecks(storagePrefix)");
    expect(code).toContain("writeRushAvisLocalChecks(storagePrefix");
    expect(code).toContain("resolveRushAvisVisitorSlot(visitor.mules");
    expect(code).toContain("bountyCharacterSlot={rushAvisSlot");
    expect(code).toContain("/assets/avis/avitons.png");
    expect(code).not.toMatch(/@\/server\//);
  });

  it("overlay : modale partagée dans la PiP, membre / visiteur / invité", () => {
    const code = codeOf(OVERLAY);
    expect(code).toContain("RushAvisModal");
    expect(code).toContain("useRushAvisState");
    expect(code).toContain("getRushAvisOverview");
    expect(code).toContain("getPublicRushAvisOverview");
    expect(code).toContain("togglePublicBounty");
    expect(code).toContain("readRushAvisLocalChecks(storagePrefix)");
    expect(code).toContain("writeRushAvisLocalChecks(storagePrefix");
    expect(code).toContain("portalContainer={rootRef.current?.ownerDocument.body ?? null}");
    expect(code).toContain('variant="overlay"');
    expect(code).toContain("onOpenAvis=");
  });

  it("l'en-tête de l'overlay porte le bouton Avis ≤ 120", () => {
    const code = codeOf(HEADER);
    expect(code).toContain("onOpenAvis?: () => void");
    expect(code).toContain("onOpenAvis &&");
    expect(code).toContain("/assets/avis/avitons.png");
    expect(code).toContain("Avis");
  });
});
