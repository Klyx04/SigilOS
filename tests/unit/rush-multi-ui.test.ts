import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RushMultiControl } from "@/components/dofus-quests/rush/RushMultiControl";
import { RushOptionsModal } from "@/components/dofus-quests/rush/RushOptionsModal";
import { buildRushMultiDeclared, normalizeRushMulti } from "@/lib/rush-multi";

/**
 * Gardes — Rush multi-compte (2 à 8 personnages déclarés avec classe).
 *
 * 🛡️ Rendu réel des surfaces sans portail + lecture des sources pour l'étanchéité
 * des actions serveur (session → profil, jamais un id client) et la migration additive.
 */

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const codeOf = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
const PUBLIC = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
const HOST = "src/app/dashboard/[guildId]/_components/rush-overlay-host.tsx";

describe("RushMultiControl — barre de personnages et lancement", () => {
  const declared = buildRushMultiDeclared({
    main: { pseudo: "Wylan", classe: "iop" },
    mules: [
      { pseudo: "MuleA", classe: "cra" },
      { pseudo: "SansClasse", classe: null },
    ],
  });

  it("sans multi actif, propose le bouton « Rush multi-compte »", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushMultiControl, {
        declared,
        state: null,
        onSave: async () => ({ success: true }),
        onSwitch: async () => ({ success: true }),
      })
    );
    expect(html).toContain("Rush multi-compte");
    expect(html).toContain("Lancer un rush multi-compte (2 à 8 personnages)");
  });

  it("avec un multi actif, affiche une barre par personnage + le personnage actif", () => {
    const state = normalizeRushMulti({
      guideSlug: "rush-sylvestre",
      characterSlots: ["PRINCIPAL", "MuleA"],
      activeSlot: "MuleA",
    })!;
    const html = renderToStaticMarkup(
      React.createElement(RushMultiControl, {
        declared,
        state,
        activeSlot: "MuleA",
        onSave: async () => ({ success: true }),
        onSwitch: async () => ({ success: true }),
        onClear: async () => ({ success: true }),
      })
    );
    expect(html).toContain("Multi 2/8");
    expect(html).toContain("Wylan");
    expect(html).toContain("MuleA");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("Modifier");
    expect(html).not.toContain("SansClasse");
  });

  it("la modale de sélection impose 2 à 8 personnages et une classe déclarée", () => {
    const src = codeOf("src/components/dofus-quests/rush/RushMultiControl.tsx");
    expect(src).toContain("Choisis 2 à ${RUSH_MULTI_MAX} personnages déclarés (classe obligatoire)");
    expect(src).toContain("selectedCount < RUSH_MULTI_MIN || selectedCount > RUSH_MULTI_MAX");
    expect(src).toContain("selectedCount >= RUSH_MULTI_MAX");
    expect(src).toContain("aria-pressed={isSelected}");
    expect(src).toContain("Arrêter le multi");
    expect(src).toContain("da-modal da-portal");
  });
});

describe("Rush multi — intégration dashboard, public et overlay", () => {
  it("dashboard : sélecteur, actions serveur et navigation par personnage", () => {
    const src = read(DASHBOARD);
    expect(src).toContain("<RushMultiControl");
    expect(src).toContain("saveMyRushMulti({");
    expect(src).toContain("switchMyRushMultiActive({ guildId, slot })");
    expect(src).toContain("clearMyRushMulti({ guildId })");
    expect(src).toContain("?character=${encodeURIComponent(slot)}");
    expect(src).toContain("multiResourcesRemaining");
    expect(src).toContain("aggregateRushMultiResources");
  });

  it("public connecté : mêmes actions via la couture client (aucun import @/server)", () => {
    const src = read(PUBLIC);
    expect(src).toContain('from "../_actions/public-rush-multi"');
    expect(src).toContain("<RushMultiControl");
    expect(src).toContain("publicMultiActiveSlot");
    expect(src).toContain("aggregateRushMultiResources");
    expect(codeOf(PUBLIC)).not.toMatch(/from "@\/server\//);
    // Le personnage actif persisté côté serveur est repris (reprise sur un autre appareil).
    expect(src).toContain("storedMulti.activeSlot");
    expect(src).toContain("publicMultiState?.activeSlot ?? localCharacterSlot");
    // Route d'alignement résolue par personnage (déclarée ou déduite de sa progression).
    expect(src).toContain("resolveAlignmentRouteForProgress(publicAlignmentIndex");
    expect(read(DASHBOARD)).toContain("resolveAlignmentRouteForProgress(rushAlignmentIndex");
  });

  it("public non connecté : message de verrouillage sans multi", () => {
    const src = read(PUBLIC);
    expect(src).toContain("Compte requis pour synchroniser ta progression et jouer en multi-compte");
    expect(src).toContain("2 à 8 personnages déclarés avec une classe");
  });

  it("overlay PiP : le sélecteur multi bascule sans fermer la fenêtre", () => {
    const overlay = read(OVERLAY);
    expect(overlay).toContain("multiCharacters");
    expect(overlay).toContain("onSwitchMultiCharacter");
    expect(overlay).toContain("multiActiveSlot");
    const host = read(HOST);
    expect(host).toContain("multiCharacters={payload.multi?.characters}");
    expect(host).toContain("multiActiveSlot={payload.multi?.activeSlot}");
    expect(host).toContain("buildRushOverlayPayload");
    expect(host).toContain("useRushOverlayStore.getState().sync");
  });

  it("options : panneau DA partagé sans reset dans le menu", () => {
    const opts = codeOf("src/components/dofus-quests/rush/RushOptionsModal.tsx");
    expect(opts).toContain("Options du guide");
    expect(opts).toContain("da-modal da-portal");
    expect(opts).toContain("HELP_ITEMS");
    expect(opts).not.toMatch(/resetRush|Réinitialiser la progression|Réinitialiser mon alignement/);
    const html = renderToStaticMarkup(
      React.createElement(RushOptionsModal, {
        open: false,
        onOpenChange: () => {},
      })
    );
    expect(html).toBe("");
    for (const target of [DASHBOARD, PUBLIC]) {
      const src = read(target);
      expect(src, target).toContain("<RushOptionsModal");
    }
  });
});

describe("actions serveur rush multi — isolation et validation", () => {
  it("action interne : profil issu de la session, rate limit, zod borné, écriture ciblée", () => {
    const src = codeOf("src/server/actions/rush-multi-actions.ts");
    expect(src).toContain("getUserContext(parsed.data.guildId)");
    expect(src).toContain("!ctx.isAuthenticated || !ctx.isMember || !ctx.profileId");
    expect(src).toContain("regex(/^[A-Za-z0-9_-]+$/");
    expect(src).toContain("rateLimit(`rush-multi:${ctx.profileId}`");
    expect(src).toContain(".max(RUSH_MULTI_MAX)");
    expect(src).toContain("sanitizeRushMultiSlots(declared, parsed.data.characterSlots)");
    expect(src).toContain("where: { id: ctx.profileId }");
    expect(src).toContain("logger.error");
    expect(src).not.toContain("profileId: parsed.data");
  });

  it("action publique : compte visiteur issu de la session, jamais d'id client", () => {
    const src = codeOf("src/server/public-rush-multi.ts");
    expect(src).toContain("getPublicAccount()");
    expect(src).toContain("rateLimit(`visitor:rush-multi:${account.userId}`");
    expect(src).toContain("where: { userId: account.userId }");
    expect(src).toContain(".max(RUSH_MULTI_MAX)");
    expect(src).toContain("sanitizeRushMultiSlots(declared, parsed.data.characterSlots)");
    expect(src).toContain("logger.error");
    const seam = read("src/app/guides/rush-sylvestre/_actions/public-rush-multi.ts");
    expect(seam).toContain('"use server"');
    expect(seam).toContain("savePublicRushMulti");
    expect(seam).toContain("switchPublicRushMultiActive");
    expect(seam).toContain("clearPublicRushMulti");
  });

  it("migration additive : colonne JSON nullable sur UserProfile et PublicProfile", () => {
    const migration = "prisma/migrations/20270211000000_add_rush_multi_json/migration.sql";
    expect(existsSync(path.join(ROOT, migration))).toBe(true);
    const sql = read(migration);
    expect(sql).toMatch(/ALTER TABLE "UserProfile" ADD COLUMN IF NOT EXISTS "rushMulti" JSONB;/);
    expect(sql).toMatch(/ALTER TABLE "PublicProfile" ADD COLUMN IF NOT EXISTS "rushMulti" JSONB;/);
    expect(sql).not.toMatch(/DROP\s|DELETE\s|TRUNCATE\s/i);
    const schema = read("prisma/schema.prisma");
    expect(schema.match(/rushMulti\s+Json\?/g)?.length).toBe(2);
  });
});
