import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RushDofusTimeline } from "@/components/dofus-quests/rush/RushDofusTimeline";

const read = (path: string) => readFileSync(path, "utf8");
const PUBLIC_CLIENT = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
const DOFUS_PANEL = "src/app/guides/rush-sylvestre/_components/PublicDofusProgressPanel.tsx";
const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
const DUNGEONS_MODAL = "src/components/dofus-quests/rush/RushDungeonsOverviewModal.tsx";
const TIMELINE = "src/components/dofus-quests/rush/RushDofusTimeline.tsx";

describe("navigation publique — les sauts ciblés atterrissent", () => {
  it("met à jour le hash quand le guide public change de chapitre (sinon hashchange annule le saut)", () => {
    const pub = read(PUBLIC_CLIENT);
    expect(pub).toContain("setPageChapterId(targetMsId)");
    expect(pub).toContain('const nextHash = `#bloc-${targetMsId}`');
    expect(pub).toContain('window.history.replaceState(null, "", nextHash)');
    // Les filtres qui masqueraient la cible sont levés avant le scroll.
    expect(pub).toContain("setSearchQuery(\"\");");
    expect(pub).toContain("setHideDone(false);");
  });

  it("branche le clic quête de la fiche Dofus publique vers la quête réelle", () => {
    const panel = read(DOFUS_PANEL);
    expect(panel).toContain("onGoToSequence?: (sequenceId: string) => void");
    expect(panel).toContain("...(ref.sequenceId ? { sequenceId: ref.sequenceId } : {})");
    expect(panel).toContain("onOpenQuest={");
    expect(panel).toContain("onGoToSequence(quest.sequenceId)");
    expect(read(PUBLIC_CLIENT)).toContain("onGoToSequence={scrollToStep}");
  });

  it("guide interne : Progression Donjons et fiche Dofus passent par revealSequence (filtres levés)", () => {
    const dashboard = read(DASHBOARD);
    expect(dashboard).toContain("const revealSequence = useCallback");
    expect(dashboard).toContain("setSearchQuery(\"\");");
    expect(dashboard).toContain("setHideDone(false);");
    expect(dashboard).toContain("setDofusFilter(null);");
    expect(dashboard).toContain("onOpenQuest={revealSequence}");
    expect(dashboard).toContain("revealSequence(sequenceId)");
  });

  it("Progression Donjons : la quête associée porte l'icône de quête et un clic clairement visible", () => {
    const modal = read(DUNGEONS_MODAL);
    expect(modal).toContain('src="/assets/icons/icone-quete.png"');
    expect(modal).toContain("hover:bg-success/10");
    expect(modal).toContain("cursor-pointer");
    expect(modal).toContain("group-hover:opacity-100");
  });
});

describe("chronologie des Dofus — déclencheur succinct + modale arbre", () => {
  it("le bandeau inline ne rend plus les cartes : il résume et ouvre la modale", () => {
    const html = renderToStaticMarkup(
      React.createElement(RushDofusTimeline, {
        items: [
          {
            id: "emeraude",
            optional: false,
            node: React.createElement("span", null, "NODE-EMERAUDE"),
            meta: { label: "Émeraude", obtained: true, done: 8, total: 8 },
          },
          {
            id: "pourpre",
            optional: false,
            node: React.createElement("span", null, "NODE-POURPRE"),
            meta: { label: "Pourpre", obtained: false, done: 2, total: 10 },
          },
          {
            id: "des_glaces",
            optional: true,
            node: React.createElement("span", null, "NODE-GLACES"),
            meta: { label: "Des Glaces", obtained: false, done: 1, total: 29 },
          },
        ],
        gridClassName: "grid grid-cols-1 gap-1.5",
      })
    );
    expect(html).toContain("Voir la chronologie des Dofus");
    expect(html).toContain("1/2 obtenus");
    expect(html).toContain("1 traversés");
    expect(html).not.toContain("NODE-EMERAUDE");
    expect(html).not.toContain("NODE-POURPRE");
    expect(html).not.toContain("NODE-GLACES");
    // Tous les Dofus du rush sont visibles inline (obtenus, requis, traversés),
    // différenciés par leur état : « je ne vois qu'un Dofus » (22/12/2026).
    expect(html).toContain('aria-label="Ouvrir Émeraude"');
    expect(html).toContain('aria-label="Ouvrir Pourpre"');
    expect(html).toContain('aria-label="Ouvrir Des Glaces"');
    expect(html).toContain('data-state="obtained"');
    expect(html).toContain('data-state="required"');
    expect(html).toContain('data-state="traversed"');
  });

  it("la modale porte l'arbre par paliers, garde les Dofus traversés visibles et distingue requis / traversé", () => {
    const src = read(TIMELINE);
    expect(src).toContain("RUSH_DOFUS_CHRONOLOGY_BANDS");
    expect(src).toContain("<Dialog");
    expect(src).toContain("bandItems");
    expect(src).toContain("Traversé (optionnel)");
    expect(src).toContain("Requis = Dofus à obtenir pour le rush");
    expect(src).toContain("stateLabel(state)");
    expect(src).toContain("onSelect?.(item.id)");
    // La fiche Dofus s'ouvre par-dessus l'arbre : cliquer un Dofus ne ferme plus le graphe.
    expect(src).not.toContain("closeAfterSelect");
    expect(src).toContain("detailOpen");
    expect(src).not.toContain("showOptional");
    // Un Dofus traversé a une barre neutre, jamais verte comme un obtenu.
    expect(read("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/GuildStatusPanel.tsx")).toContain(
      "traversé · couvert"
    );
    expect(read(DOFUS_PANEL)).toContain('"traversed" : "traversé"} ·');
  });
});
