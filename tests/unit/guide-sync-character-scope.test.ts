/**
 * Isolation de la synchro de progression entre fenêtres (BroadcastChannel).
 *
 * Incident bêta du 23/12/2026 : un personnage (mule) affichait la progression d'un
 * autre personnage du même navigateur (98 % au lieu d'Incarnam). Cause : le canal
 * interne était scopé par guilde + guide seulement, sans le compte ni le
 * personnage. Le guide public était déjà scopé par personnage (`storagePrefix`).
 *
 * On verrouille ici :
 *   1. deux personnages / deux comptes ne partagent jamais le même canal ;
 *   2. le dashboard et l'overlay du MÊME personnage partagent le même canal ;
 *   3. le canal public existant (préfixe de personnage déjà porté) reste inchangé ;
 *   4. les surfaces internes passent bien ce scope, et l'overlay est remonté
 *      quand le personnage change (multi-compte) ;
 *   5. le dashboard n'écrase pas le personnage choisi dans l'overlay.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  guideCharacterScope,
  guideSyncChannel,
} from "@/lib/guide-sync";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const DASHBOARD =
  "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
const OVERLAY =
  "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
const HOST = "src/app/dashboard/[guildId]/_components/rush-overlay-host.tsx";
const STORE = "src/store/rush-overlay-store.ts";
const ACTIONS = "src/server/actions/rush-overlay-actions.ts";
const HOOK = "src/hooks/use-guide-sync.ts";

describe("guideSyncChannel — scope compte + personnage", () => {
  it("sépare deux personnages du même compte et deux comptes différents", () => {
    const main = guideSyncChannel(
      "guild-1",
      "rush-sylvestre",
      guideCharacterScope("profile-a", "PRINCIPAL")
    );
    const mule = guideSyncChannel(
      "guild-1",
      "rush-sylvestre",
      guideCharacterScope("profile-a", "Ikheliwa")
    );
    const otherAccount = guideSyncChannel(
      "guild-1",
      "rush-sylvestre",
      guideCharacterScope("profile-b", "PRINCIPAL")
    );
    expect(main).not.toBe(mule);
    expect(main).not.toBe(otherAccount);
    expect(mule).not.toBe(otherAccount);
  });

  it("donne le même canal au dashboard et à l'overlay du même personnage", () => {
    const dashboard = guideSyncChannel(
      "guild-1",
      "rush-sylvestre",
      guideCharacterScope("profile-a", "Ikheliwa")
    );
    const overlay = guideSyncChannel(
      "guild-1",
      "rush-sylvestre",
      guideCharacterScope("profile-a", "Ikheliwa")
    );
    expect(dashboard).toBe(overlay);
  });

  it("normalise un emplacement vide en PRINCIPAL et un profil absent", () => {
    expect(guideCharacterScope(null, null)).toBe(guideCharacterScope(undefined, ""));
    expect(guideCharacterScope("p1", "  ")).toBe(guideCharacterScope("p1", "PRINCIPAL"));
    expect(guideCharacterScope("p1", " Ikheliwa ")).toBe(guideCharacterScope("p1", "Ikheliwa"));
  });

  it("laisse le canal public (préfixe personnage) inchangé sans scope", () => {
    expect(guideSyncChannel("sigil_guest_rush-sylvestre_Ikheliwa_", "rush-sylvestre")).toBe(
      "sigil-guide-sync:sigil_guest_rush-sylvestre_Ikheliwa_:rush-sylvestre"
    );
    expect(guideSyncChannel("prefix", "rush-sylvestre", null)).toBe(
      guideSyncChannel("prefix", "rush-sylvestre")
    );
  });
});

describe("câblage — l'interne isole la progression par personnage", () => {
  it("le hook transmet le scope aux deux BroadcastChannel (publication + écoute)", () => {
    const hook = read(HOOK);
    expect(hook).toContain("scope?: string | null");
    expect(hook.match(/guideSyncChannel\([^)]*scope/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("le dashboard et l'overlay interne passent le scope compte::personnage", () => {
    const dashboard = read(DASHBOARD);
    const overlay = read(OVERLAY);
    expect(dashboard).toContain("guideCharacterScope(");
    expect(overlay).toContain("guideCharacterScope(");
    expect(dashboard).toMatch(/useGuideProgressSync\([\s\S]{0,220}guideCharacterScope/);
    expect(overlay).toMatch(/useGuideProgressSync\([\s\S]{0,700}guideCharacterScope/);
  });

  it("l'overlay reçoit l'identité du compte pour isoler le canal", () => {
    expect(read(STORE)).toContain("profileId?: string | null");
    expect(read(ACTIONS)).toMatch(/profileId:\s*ctx\.profileId\s*\?\?\s*null/);
    expect(read(DASHBOARD)).toMatch(/profileId:\s*currentProfileId/);
    expect(read(HOST)).toContain("profileId={payload.profileId ?? null}");
    const overlay = read(OVERLAY);
    expect(overlay).toContain("profileId?: string | null");
    expect(overlay).toContain("profileId = null");
  });

  it("l'hôte remonte l'overlay quand le personnage change (multi-compte)", () => {
    const host = read(HOST);
    expect(host).toMatch(/const overlayKey = `\$\{payload\.guildId\}.*payload\.altPseudo/);
    expect(host).toContain("key={overlayKey}");
    expect(host).toContain("profileId={payload.profileId ?? null}");
  });

  it("le dashboard ne réinjecte pas son personnage dans un overlay resté sur un autre", () => {
    const dashboard = read(DASHBOARD);
    const start = dashboard.indexOf("useRushOverlayStore.getState().sync(");
    const block = dashboard.slice(Math.max(0, start - 900), start + 400);
    expect(block).toContain("guideCharacterScope(");
    expect(block).toMatch(/overlay.*scope|scope.*overlay/i);
    // Un changement de personnage côté dashboard fait suivre l'overlay ; un simple
    // refresh ne l'écrase pas s'il est resté sur un autre personnage.
    expect(block).toContain("lastDashboardScopeRef");
    expect(block).toContain("dashboardCharacterChanged || overlayScope === dashboardScope");
  });
});
