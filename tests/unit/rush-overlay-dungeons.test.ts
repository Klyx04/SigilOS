/**
 * Gardes — donjons d'une quête dans l'overlay, et retrait de l'encart « À FAIRE MAINTENANT ».
 *
 * 🎯 Demandes user (21/09/2026, verbatim) : « supprime dans les overlay la partie à faire
 * maintenant c'est inutile · les dj dans les quêtes : le survol doit afficher le / les dj,
 * comme le concurrent tougli, cliquable vers sa page (si overlay du guide public, page
 * publique du dj ; si overlay du guide interne, page dj du module fiche boss) · pas de
 * preview des dj ça marche pas · si ya un seul dj dans une quête tu affiches x1 ou x2 etc ·
 * icone à importer : donjon.png ».
 *
 * 🔍 Mesure : le badge « Donjon » n'avait qu'un `title` natif (aucun contenu), et l'encart doré
 * « À FAIRE MAINTENANT » répétait la première quête de la liste juste en dessous.
 *
 * 🛡️ Ce que ce test verrouille : la destination du lien (publique ↔ module), le compteur du
 * badge, le picto du jeu, la popover branchée sur ce badge, et l'absence de l'encart doré.
 */

import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RushOverlayDungeonCard } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonCard";
import { isPublicOverlay } from "@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils";

const dj = (name: string, over: Record<string, unknown> = {}) => ({
  id: name.toLowerCase().replace(/\s+/g, "-"),
  slug: name.toLowerCase().replace(/\s+/g, "-"),
  name: `Donjon ${name}`,
  bossName: name,
  imageUrl: `/game-data/dungeons/${name}.webp`,
  isOcre: false,
  ...over,
});

const html = (dungeons: ReturnType<typeof dj>[], guildId?: string) =>
  renderToStaticMarkup(
    React.createElement(RushOverlayDungeonCard, { dungeons, guildId } as never)
  );

describe("isPublicOverlay — d'où vient l'overlay", () => {
  it("public quand il n'y a pas de guilde (ou la sentinelle « public »)", () => {
    expect(isPublicOverlay(undefined)).toBe(true);
    expect(isPublicOverlay(null)).toBe(true);
    expect(isPublicOverlay("")).toBe(true);
    expect(isPublicOverlay("public")).toBe(true);
  });

  it("interne dès qu'une guilde est connue", () => {
    expect(isPublicOverlay("1234567890")).toBe(false);
  });
});

describe("RushOverlayDungeonCard — la bonne page selon la surface", () => {
  it("overlay du guide PUBLIC ⇒ fiche publique du donjon", () => {
    const out = html([dj("Kankreblath")], "public");
    expect(out).toContain('href="/boss/kankreblath"');
    expect(out).not.toContain("/dashboard/");
    expect(out).toContain("Voir la fiche publique de Kankreblath");
  });

  it("overlay du guide INTERNE ⇒ fiche boss du module (deep-link succès)", () => {
    const out = html([dj("Kankreblath")], "guild-1");
    expect(out).toContain('href="/dashboard/guild-1/encyclopedie?onglet=boss&amp;dungeon=kankreblath"');
    expect(out).not.toContain('href="/boss/');
    expect(out).toContain("Ouvrir la fiche boss de Kankreblath");
  });

  it("plusieurs donjons : pluriel et une ligne par donjon", () => {
    const out = html([dj("Kankreblath"), dj("Glourdorak")], "public");
    expect(out).toContain("Donjons requis");
    expect(out.split('href="/boss/').length - 1).toBe(2);
  });

  it("un donjon sans image garde sa ligne (picto du donjon, jamais de trou)", () => {
    const out = html([dj("Sans", { imageUrl: undefined })], "public");
    expect(out).toContain("Sans");
    expect(out).not.toContain("<img");
  });
});

/** Retire les commentaires : on verrouille le code, pas la prose. */
const codeOf = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const ITEM = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestListItem.tsx";
const POPOVER = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonPopover.tsx";
const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";

describe("Badge donjon — compteur, picto du jeu, popover branchée", () => {
  const code = codeOf(ITEM);

  it("affiche le NOMBRE d'EXIGENCES de donjons (×1, ×2… ; un groupe au choix = 1)", () => {
    // Mesure du 19/11/2026 : « ×29 » sur Maïmane alors qu'il n'y a que 6 totems à faire.
    expect(code).toContain("×{requiredDungeonBlocks}");
    expect(code).toMatch(/const requiredDungeonBlocks = React\.useMemo\(/);
    expect(code).toContain("getDungeons(seq)");
  });

  it("porte le picto du donjon du jeu, pas un glyphe d'interface", () => {
    expect(code).toMatch(/src="\/assets\/dofus-ui\/pictos\/donjon\.png"/);
    expect(code).not.toMatch(/<DoorOpen/);
  });

  it("la popover est branchée sur ce badge : AU CLIC, et elle RESTE ouverte", () => {
    expect(code).toMatch(/<RushOverlayDungeonPopover\s+seq=\{seq\}/);
    expect(code).toMatch(/states=\{dungeonActions\?\.states\}/);
    expect(code).toMatch(/onSet=\{dungeonActions\?\.onSet\}/);
    const pop = codeOf(POPOVER);
    // Correction user (21/10/2026) : le survol n'ouvre plus rien — une fenêtre qui se
    // referme au moindre mouvement ne permet pas de cocher.
    expect(pop).toMatch(/onClick=\{toggle\}/);
    expect(pop).not.toMatch(/onMouseEnter|setTimeout\(\(\) => setIsOpen\(false\)/);
    // Le panneau a SA croix de fermeture (il ne se ferme pas tout seul).
    expect(pop).toMatch(/<RushQuestDungeonsPanel/);
    expect(
      codeOf("src/components/dofus-quests/rush/RushQuestDungeonsPanel.tsx")
    ).toMatch(/aria-label="Fermer les donjons de cette quête"/);
    // Une animation d'entrée peut rester bloquée en fenêtre PiP : on n'en met pas.
    expect(pop).not.toMatch(/framer-motion/);
    expect(pop).toMatch(/createPortal/);
  });

  it("la phrase « Donjons requis non validés » ouvre le panneau, sans vignette dans la ligne", () => {
    // Retour user du 26/11/2026 : pas d'icônes de donjons requis dans la ligne,
    // la phrase elle-même ouvre le détail ; elle s'aligne sur « Terminer : <quête> »
    // avec une couleur distincte (donjon = verrou de jeu, quête = étape du guide).
    expect(code).not.toContain("MissingDungeonThumb");
    expect(code).not.toMatch(/dungeonKeyOf/);
    expect(code).toMatch(
      /className="group inline-flex max-w-full items-center gap-1 rounded-\[3px\] px-1\.5 py-0\.5 text-left text-\[11px\][\s\S]{0,260}Donjons requis non validés/
    );
    expect(code).toMatch(/text-danger group-hover:underline/);
    expect(code).toMatch(/setDungeonTarget\(missingDungeons\[0\]\?\.key \?\? null\)/);
    expect(code).toMatch(/setDungeonPanelOpen\(true\)/);
    expect(code).toMatch(/aria-haspopup="dialog"/);
  });

  it("se ferme dès qu'un « Fait » complète les donjons requis de la quête", () => {
    // Retour user du 26/11/2026 : la petite modale restait ouverte après la coche.
    // On attend que la progression retombe à 0 requis manquant (un seul donjon,
    // le dernier d'une liste, ou le membre choisi d'un groupe « au choix »).
    const pop = codeOf(POPOVER);
    expect(pop).toContain("setPendingClose(true)");
    expect(pop).toMatch(/progress\.missingBlocks === 0/);
    expect(pop).toMatch(/setOpen\(false\)/);
    expect(pop).toContain("onSet={onSet ? handleSet : undefined}");
  });

  it("la ligne referme le panneau quand le dernier requis est coché (même après déverrouillage)", () => {
    // La popover est remontée quand la quête passe de « verrouillée » à « à faire » :
    // son état local serait perdu. Le drapeau vit donc dans la ligne et se ferme dès
    // que `missingDungeons` tombe à zéro.
    const src = codeOf(ITEM);
    expect(src).toContain("dungeonCloseOnComplete");
    expect(src).toMatch(/if \(missingDungeons\.length > 0\) return;/);
    expect(src).toContain("setDungeonPanelOpen(false)");
  });

  it("la popover plafonne sa hauteur et défile (Maïmane : ~30 donjons)", () => {
    // Mesure du 24/11/2026 : « détail des dj dans Totem de Maïmane côté overlay,
    // 0 scroll ». Le panneau calculait sa hauteur (92 + N × 56) sans la borner au
    // viewport : il sortait de la PiP, aucune barre de défilement n'existait.
    const pop = codeOf(POPOVER);
    expect(pop).toMatch(/max-h-\[calc\(100dvh-1\.5rem\)\]/);
    expect(pop).toMatch(/100dvh/);
    expect(pop).toMatch(/overflow-y-auto/);
    expect(pop).toMatch(/overscroll-contain/);
    // Scrollbar visible dans la PiP (le défaut peut être invisible au survol).
    expect(pop).toMatch(/overlay-scroll/);
  });

  it("la popover se monte dans le document DU NŒUD (fenêtre PiP), jamais dans la page principale", () => {
    const pop = codeOf(POPOVER);
    // Dans un bundle JS, `document` reste celui de la page principale même quand le nœud vit
    // dans la PiP : c'est ce qui faisait apparaître l'aperçu « n'importe où sur l'écran ».
    expect(pop).toMatch(/ownerDocument/);
    expect(pop).toMatch(/portalDoc\.body/);
    expect(pop).not.toMatch(/document\.body/);
    // La modale est centrée en unités du document porteur, jamais mesurée sur `window`.
    expect(pop).toMatch(/100dvh/);
    expect(pop).not.toMatch(/window\.innerWidth/);
    expect(pop).not.toMatch(/window\.innerHeight/);
  });

  it("l'overlay transmet sa guilde aux lignes de quête (destinations correctes)", () => {
    expect(codeOf(OVERLAY).split("guildId={guildId}").length - 1).toBeGreaterThanOrEqual(2);
  });

  it("un seul contour d'alerte : le panneau interne n'ajoute pas son halo", () => {
    // Mesure du 25/11/2026 : popover `da-alert` + panneau `da-alert` = double contour
    // autour de la modale donjon d'un boss non validé.
    const pop = codeOf(POPOVER);
    const panel = codeOf("src/components/dofus-quests/rush/RushQuestDungeonsPanel.tsx");
    expect(pop).toContain("alert={false}");
    expect(panel).toContain('progress.missingBlocks > 0 && alert && "da-alert"');
  });

  it("le nom du boss n'est pas tronqué par les actions dans la modale étroite", () => {
    const pop = codeOf(POPOVER);
    const card = codeOf(
      "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonCard.tsx"
    );
    expect(pop).toContain('layout="stacked"');
    expect(card).toContain('layout === "stacked" ? "line-clamp-2" : "truncate"');
    expect(card).toContain("pl-[3.25rem]");
  });

  it("le picto du donjon existe dans les assets", () => {
    expect(existsSync("public/assets/dofus-ui/pictos/donjon.png")).toBe(true);
  });
});

describe("Encart « À FAIRE MAINTENANT » — retiré de l'overlay", () => {
  it("le composant n'existe plus (aucun code mort)", () => {
    expect(existsSync("src/components/dofus-quests/rush/RushCurrentObjective.tsx")).toBe(false);
    expect(codeOf(OVERLAY)).not.toMatch(/RushCurrentObjective/);
    expect(codeOf(OVERLAY)).not.toContain("À FAIRE MAINTENANT");
  });
});