import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Refonte Succès & Avis (27/12/2026) — 3 modules :
 *  · Succès & Avis : onglets Donjons / Avis, bascule Moi | Guilde, liste unique ;
 *  · Encyclopédie : fiches Boss / Avis / Anomalies / Titans / Raids / Monstres ;
 *  · Défis de Guilde : officiels/perpétuels + custom, palmarès, barre compacte.
 * Les anciens liens `?view=…` restent redirigés côté serveur.
 */

const REPO_ROOT = path.resolve(__dirname, "../..");
const readSource = (relativePath: string) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
const exists = (relativePath: string) => fs.existsSync(path.join(REPO_ROOT, relativePath));

describe("Succès & Avis — fusion en un écran à onglets", () => {
  const CLIENT = readSource("src/components/succes/SuccesAvisClient.tsx");
  const PAGE = readSource("src/app/dashboard/[guildId]/succes/page.tsx");

  it("la page /succes rend Succès & Avis et redirige les anciens ?view=", () => {
    expect(PAGE).toContain("<SuccesAvisClient");
    expect(PAGE).toContain("Succès & Avis");
    expect(PAGE).toContain('rawView === "defi"');
    expect(PAGE).toContain("/defis");
    expect(PAGE).toContain("FICHE_VIEW_TO_TAB");
    expect(PAGE).toContain("/encyclopedie");
    expect(PAGE).toContain('rawView === "avis"');
    expect(PAGE).toContain('rawView === "guilde"');
  });

  it("une seule liste maître, onglets Donjons/Avis et bascule Moi | Guilde", () => {
    expect(CLIENT).toContain("filteredDungeons.map((dungeon) =>");
    expect(CLIENT).toContain("SuccesAvisTracker");
    expect(CLIENT).toContain("CompareGroupModal");
    expect(CLIENT).toContain('mode === item');
    expect(CLIENT).toContain("Comparer un groupe");
    expect(CLIENT).toContain("SuccesMemberDrawer");
    expect(CLIENT).toContain("Je cherche");
    expect(CLIENT).toContain("toggleAchievementSeek");
    expect(CLIENT).toContain("Voir la fiche du boss");
    // L'onglet Anomalies vit à côté de Donjons / Avis de recherche (pas dans la barre de filtres).
    expect(CLIENT).toContain("Anomalies");
    expect(CLIENT).not.toContain('data-tour="succes-filter-anomaly"');
    expect(CLIENT).toContain("updateParams({ onglet: null, anomaly: \"1\" })");
  });

  it("les écrans jumeaux supprimés ne reviennent pas (pas de doublon)", () => {
    expect(exists("src/components/succes/SuccesClient.tsx")).toBe(false);
    expect(exists("src/components/succes/SuccesTracker.tsx")).toBe(false);
    expect(exists("src/components/succes/SuccesDirectory.tsx")).toBe(false);
    expect(exists("src/components/succes/SuccesAvisDirectory.tsx")).toBe(false);
  });

  it("les avis sont cochables et « Je cherche » dans le même écran", () => {
    const avis = readSource("src/components/succes/SuccesAvisTracker.tsx");
    expect(avis).toContain("toggleUserBounty");
    expect(avis).toContain("toggleBountySeek");
    expect(avis).toContain("Marquer fait");
    expect(avis).toContain("Je cherche");
    expect(avis).toContain("SuccesMemberDrawer");
    expect(avis).toContain("getBountyGuildSummary");
  });
});

describe("Encyclopédie — module dédié (sidebar Outils)", () => {
  const PAGE = readSource("src/app/dashboard/[guildId]/encyclopedie/page.tsx");
  const CLIENT = readSource("src/components/encyclopedie/EncyclopedieClient.tsx");

  it("la page est gardée par le module encyclopedie + canViewEncyclopedie", () => {
    expect(PAGE).toContain('isModuleEnabled(guildId, "encyclopedie")');
    expect(PAGE).toContain("user.canViewEncyclopedie");
    expect(PAGE).toContain("<EncyclopedieClient");
    expect(PAGE).toContain("gouache");
  });

  it("six onglets de fiches, chacun branché sur sa source", () => {
    // Source unique des onglets (partagée avec l'overlay Encyclopédie).
    const TABS = readSource("src/lib/encyclopedie-tabs.ts");
    for (const id of ["boss", "avis", "anomalies", "titans", "raids", "monstres"]) {
      expect(TABS).toContain(`id: "${id}"`);
    }
    expect(CLIENT).toContain("EncyclopedieTabBar");
    expect(CLIENT).toContain("SuccesBossGuide");
    expect(CLIENT).toContain("SuccesTitanTab");
    expect(CLIENT).toContain("SuccesMonstresTab");
    expect(CLIENT).toContain("SuccesAvisTab");
    expect(CLIENT).toContain('scope="anomalie"');
    expect(CLIENT).toContain('scope="raid"');
  });

  it("la sidebar expose Encyclopédie dans Outils et Défis dans Progression", () => {
    const sidebar = readSource("src/components/layout/app-sidebar.tsx");
    expect(sidebar).toContain('name: "Encyclopédie"');
    expect(sidebar).toContain("/encyclopedie");
    expect(sidebar).toContain("user.canViewEncyclopedie && modules.encyclopedie");
    expect(sidebar).toContain('name: "Défis de Guilde"');
    expect(sidebar).toContain("user.canViewDefis && modules.defis");
    expect(sidebar).not.toContain("Succès/Fiches BOSS");
    expect(sidebar).toContain('name: "Succès"');
  });

  it("les fiches gardent l'onglet Quêtes, la mécanique et la source partagée", () => {
    const guide = readSource("src/components/succes/SuccesBossGuide.tsx");
    expect(guide).toContain("SuccesBossQuests");
    expect(guide).toContain("buildBossFicheTabs");
    expect(guide).toContain("questTabRequested");
    expect(guide).toContain("ongletDetail");
    const titan = readSource("src/components/succes/SuccesTitanTab.tsx");
    expect(titan).toContain("SuccesBossQuests");
    const quests = readSource("src/components/succes/SuccesBossQuests.tsx");
    expect(quests).toContain("Quêtes liées");
    expect(quests).not.toContain("SUCCÈS DU DONJON");
  });
});

describe("Défis de Guilde — page dédiée, origine et palmarès", () => {
  const PAGE = readSource("src/app/dashboard/[guildId]/defis/page.tsx");
  const TAB = readSource("src/components/succes/SuccesDefiTab.tsx");
  const ACTIONS = readSource("src/server/actions/defi-actions.ts");
  const MIGRATION = readSource(
    "prisma/migrations/20270216000000_add_encyclopedie_defis_modules/migration.sql"
  );

  it("la page est gardée par le module defis + canViewDefis", () => {
    expect(PAGE).toContain('isModuleEnabled(guildId, "defis")');
    expect(PAGE).toContain("user.canViewDefis");
    expect(PAGE).toContain("canManage={user.canManageChallenges}");
    expect(PAGE).toContain("gouache");
  });

  it("officiels/perpétuels vs custom + palmarès + barre d'action compacte", () => {
    expect(ACTIONS).toContain("isOfficial: boolean;");
    expect(ACTIONS).toContain("isOfficial: false");
    expect(TAB).toContain("Officiels & perpétuels");
    expect(TAB).toContain("Défis de la guilde");
    expect(TAB).toContain("Palmarès des défis");
    expect(TAB).toContain("da-defis-actionbar");
    expect(TAB).toContain("da-defis-visual");
    expect(TAB).toContain("Organiser une sortie");
    expect(TAB).toContain("defiId=");
    expect(TAB).toContain("object-contain");
    expect(TAB).not.toContain("w-full rounded-xl py-3 text-sm font-semibold");
  });

  it("la migration ajoute les modules et marque les copies legacy comme officielles", () => {
    expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "encyclopedie"');
    expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "defis"');
    expect(MIGRATION).toContain('ADD COLUMN IF NOT EXISTS "isOfficial"');
    expect(MIGRATION).toContain("WHERE \"succes\" = true");
    expect(MIGRATION).toContain("LIKE 'legacy");
    expect(MIGRATION).not.toMatch(/DROP\s+(TABLE|COLUMN)\b/i);
  });

  it("le deep link defiId ouvre la création de post préremplie", () => {
    const finder = readSource("src/components/dungeon-finder/DungeonFinderClient.tsx");
    const modal = readSource("src/components/dungeon-finder/DjPostCreateModal.tsx");
    expect(finder).toContain('searchParams.get("defiId")');
    expect(finder).toContain("initialDefiId");
    expect(modal).toContain("initialDefiId");
    expect(modal).toContain('setMode("DEFI")');
  });
});

describe("DA Gouache et anti-slop des nouveaux écrans", () => {
  const files = [
    "src/components/succes/SuccesAvisClient.tsx",
    "src/components/succes/SuccesAvisTracker.tsx",
    "src/components/succes/SuccesMemberDrawer.tsx",
    "src/components/succes/CompareGroupModal.tsx",
    "src/components/encyclopedie/EncyclopedieClient.tsx",
    "src/components/succes/SuccesDefiTab.tsx",
  ];

  it("aucun gradient, blur, shadow-xl/2xl ni emoji dans le code neuf", () => {
    for (const file of files) {
      const src = readSource(file);
      expect(src, `${file} gradient`).not.toContain("bg-gradient");
      expect(src, `${file} blur`).not.toContain("blur-");
      expect(src, `${file} shadow-xl`).not.toContain("shadow-xl");
      expect(src, `${file} shadow-2xl`).not.toContain("shadow-2xl");
      for (const emoji of ["🏆", "🎉", "👑", "✨"]) {
        expect(src, `${file} emoji ${emoji}`).not.toContain(emoji);
      }
    }
  });

  it("les racines des 3 pages portent la portée DA + da-portal + en-tête gouache", () => {
    for (const page of [
      "src/app/dashboard/[guildId]/succes/page.tsx",
      "src/app/dashboard/[guildId]/encyclopedie/page.tsx",
      "src/app/dashboard/[guildId]/defis/page.tsx",
    ]) {
      const src = readSource(page);
      expect(src, page).toContain("DA_DASHBOARD_SCOPE");
      expect(src, page).toContain("da-portal");
      expect(src, page).toContain("gouache");
      expect(src, page).toContain("sceneSrc=");
    }
  });

  it("le CSS Gouache style les 3 modules avec des tokens --da-*", () => {
    const css = readSource("src/app/da-wakfu.css");
    for (const cls of [".da-succes-panel", ".da-encyclo-tabs", ".da-defis-actionbar", ".da-succes-utils"]) {
      expect(css, cls).toContain(cls);
    }
    const start = css.indexOf("Refonte Succès & Avis");
    const block = css.slice(start);
    expect(block).toContain("var(--da-card)");
    expect(block).toContain("var(--da-acc)");
    expect(block).not.toMatch(/#[0-9a-f]{3,8}/i);
  });
});

describe("Tutoriel + documentation à jour", () => {
  it("le tour parle des onglets, de Je cherche et du comparateur (plus du menu 4 blocs)", () => {
    const tour = readSource("src/components/tour/tour-provider.tsx");
    expect(tour).toContain("Succès & Avis");
    expect(tour).toContain("Comparer un groupe");
    expect(tour).toContain("Je cherche");
    expect(tour).not.toContain("Menu du Module Succès");
    expect(tour).not.toContain("Onglet Défis & Événements");
  });

  it("la doc du module décrit les 2 onglets et les modules séparés", () => {
    const doc = readSource("src/lib/docs-catalog.ts");
    expect(doc).toContain("Un module, deux onglets");
    expect(doc).toContain("Comparer un groupe");
    expect(doc).toContain("slug: 'encyclopedie'");
    expect(doc).toContain("slug: 'defis'");
    expect(doc).not.toContain("quatre blocs");
  });
});
