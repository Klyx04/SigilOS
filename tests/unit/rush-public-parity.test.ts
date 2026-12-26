/**
 * Garde — PARITÉ guide public ↔ guide interne.
 *
 * 🎯 Demande user (21/09/2026) : « les guides public et interne sont totalement les
 * mêmes ; ce qui diffère, c'est la non-présence de tout ce qui touche à des
 * interactions internes connectées au dashboard ».
 *
 * Défauts mesurés le même jour :
 *   · les prérequis entre quêtes ne bloquaient RIEN côté public (l'interne refuse) ;
 *   · le panneau de droite (chapitres, progression, donjons & métiers à prévoir,
 *     objets requis) n'existait pas côté public ;
 *   · le pense-bête manquait côté public ;
 *   · le bloc « À faire maintenant » restait affiché côté public.
 *
 * 🛡️ On verrouille le câblage des DEUX surfaces sur les MÊMES composants partagés.
 * Lecture seule : aucune base, aucun rendu navigateur.
 */

import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const PUBLIC = "src/app/guides/rush-sylvestre/_components/PublicRushGuideClient.tsx";
const DASHBOARD = "src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushTimelineClient.tsx";
const SIDEBAR = "src/components/dofus-quests/rush/RushChapterSidebar.tsx";
const RESOURCES_MODAL = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayResourcesModal.tsx";
const QUEST_ITEM_GRID = "src/components/dofus-quests/rush/QuestItemResourceGrid.tsx";

const codeOf = (p: string) =>
  readFileSync(p, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

const PUB = codeOf(PUBLIC);
const DASH = codeOf(DASHBOARD);

describe("Prérequis — le public refuse EXACTEMENT ce que l'interne refuse", () => {
  it("le public applique la règle partagée `isSequenceBlockedByPrereqs`", () => {
    expect(PUB).toMatch(/isSequenceBlockedByPrereqs/);
    expect(PUB).toMatch(/const isStepLocked = useCallback/);
  });

  it("l'étape seule reste fail-closed ; la validation de bloc cascade les prérequis (parité interne)", () => {
    // Étape seule : la garde fail-closed reste dans les écritures.
    expect(PUB).toMatch(/if \(!was && isStepLocked\(seqId\)\)/);
    expect(PUB).toMatch(/isSequenceBlockedByPrereqs\(s, completedSeqIds, milestones\)/);
    // Bloc / lot de quêtes : même règle que l'interne (décision 23/11) — la validation
    // cascade les prérequis récursivement et coche les donjons requis via la règle pure
    // partagée (plus de filtre « verrouillé » qui laissait BLOC VALIDÉ à 0/N).
    expect(PUB).toMatch(/import \{\s*planPublicBlockToggle,/);
    expect(PUB).toMatch(/const plan = planPublicBlockToggle\(\{/);
    const helper = codeOf("src/lib/rush-public-block-toggle.ts");
    expect(helper).toMatch(/planPrerequisiteCascade\(/);
    expect(helper).toMatch(/planPrerequisiteRemoval\(/);
    expect(helper).toMatch(/choiceRepresentatives\(content, scopeIds, previousTargetSteps\)/);
    expect(helper).toMatch(/planRequiredDungeonChecks\(/);
    // Overlay public (PiP) : même règle pure, mêmes donjons, même stockage réparé.
    const overlay = codeOf("src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx");
    expect(overlay).toMatch(/const plan = planPublicBlockToggle\(\{/);
    expect(overlay).toMatch(/writeGuestProgressState\(storagePrefix,/);
    expect(overlay).toMatch(/writeDungeonStates\(storagePrefix, updates\)/);
    expect(overlay).toMatch(/clearDungeonStatesForSequence\(storagePrefix, sequenceId\)/);
    // Les blocs fantômes sont réparés ET persistés, y compris au changement de personnage,
    // et les autres personnages ne comptent que leurs étapes réellement cochées.
    expect(PUB).toMatch(/writeGuestCompletedIds\(storedPrefix, reconciledCompletedIds\)/);
    expect(PUB).toMatch(/writeGuestCompletedIds\(targetPrefix, reconciledCompletedIds\)/);
    expect(PUB).not.toMatch(/for \(const msId of snapshot\.completedIds\)/);
  });

  it("la quête verrouillée se dit : carte danger, case inerte, prérequis nommés", () => {
    // E2 (05/11/2026) : l'état n'est plus une classe Tailwind posée à la main, c'est
    // un ATTRIBUT peint par la DA (`da-row[data-state="locked"]` : filet pointillé,
    // carte à 78 %) — même information, une seule source de vérité visuelle.
    expect(PUB).toMatch(/data-state=\{daState\}/);
    expect(PUB).toMatch(/className="da-row"/);
    expect(codeOf("src/app/da-wakfu.css")).toMatch(
      /\.da-row\[data-state="locked"\] \.da-card\s*\{\s*opacity:\s*\.92/
    );
    expect(PUB).toMatch(/disabled=\{stepLocked\}/);
    expect(PUB).toMatch(/getPrereqRefs\(seq, milestones\)/);
    expect(PUB).toMatch(/À terminer avant :/);
  });
});

describe("Succès — la MÊME pastille que le guide interne", () => {
  it("les deux surfaces rendent `SuccessChip` sur la ligne de quête", () => {
    for (const [name, code] of [["public", PUB], ["interne", DASH]] as const) {
      expect(code, `${name} n'importe pas la pastille Succès`).toMatch(
        /import \{ SuccessChip \} from "@\/components\/dofus-quests\/rush\/SuccessChip"/
      );
      expect(code, `${name} ne la rend pas sur la quête`).toMatch(
        /<SuccessChip[\s\S]{0,220}?successes=\{getSequenceSuccesses\(seq\)\}[\s\S]{0,220}?quests=\{guideQuests\}/
      );
    }
  });

  it("la fiche d'un succès nomme les quêtes par leurs ids DofusDB, avec leur état", () => {
    // Même source dans les deux surfaces : `questDbIds` → `RushGuideQuestRef`.
    for (const [name, code] of [["public", PUB], ["interne", DASH]] as const) {
      expect(code, `${name} ne lit pas les ids DofusDB`).toMatch(/questDbIds/);
      expect(code, `${name} ne porte pas l'état de la quête`).toMatch(/done: /);
    }
  });
});

describe("Panneau de droite — le MÊME composant dans les deux guides", () => {
  it("la sidebar est partagée (hors du dossier dashboard) et existe", () => {
    expect(existsSync(SIDEBAR)).toBe(true);
    expect(existsSync("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/RushChapterSidebar.tsx")).toBe(false);
  });

  it("les deux surfaces l'importent depuis le registre partagé", () => {
    for (const [name, code] of [["public", PUB], ["interne", DASH]] as const) {
      expect(code, `${name} n'importe pas la sidebar partagée`).toMatch(
        /import \{ RushChapterSidebar \} from "@\/components\/dofus-quests\/rush\/RushChapterSidebar"/
      );
      expect(code, `${name} ne la rend pas`).toMatch(/<RushChapterSidebar/);
    }
  });

  it("le public y branche la navigation de chapitre (mêmes gestes)", () => {
    expect(PUB).toMatch(/selectedChapter=\{currentPage\?\.ms\.chapter \?\? "ALL"\}/);
    expect(PUB).toMatch(/onSelectChapter=\{\(chapter\) => \{/);
    expect(PUB).toMatch(/goToChapterPage\(idx\)/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Rail de droite — UNE seule zone de défilement, aucune brique écrasée.
// 🎯 Mesure Playwright du 08/10/2026 (guide public, 1440×900 puis 1280×720) : le rail
// borné (`xl:max-h-[calc(100vh-6rem)]`) ne défilait PAS (`scrollHeight === clientHeight`)
// parce que ses blocs gardaient `flex-shrink: 1` → « Chapitres » tombait à 201 px pour
// 242 px de contenu, « Objets requis » à 302 px (63 objets), et 2 barres de défilement
// s'imbriquaient. Correctif : blocs `shrink-0`, listes à hauteur NATURELLE, une seule
// zone de défilement (le rail) — après, 0 scroller imbriqué et 3311 px de contenu.
// ─────────────────────────────────────────────────────────────────────────────
const SIDE = codeOf(SIDEBAR);

describe("Rail de droite — une seule zone de défilement (jamais de brique écrasée)", () => {
  it("aucune liste à défilement interne (les `max-h` fantômes ont disparu)", () => {
    expect(SIDE).not.toMatch(/max-h-\[340px\]/);
    expect(SIDE).not.toMatch(/max-h-\[380px\]/);
    // Le rail ne porte AUCUN `overflow` propre : c'est la surface qui le borne.
    expect(SIDE).not.toMatch(/overflow-y-auto/);
  });

  it("chaque bloc est insécable (`shrink-0`) — aucun ne se comprime", () => {
    expect(SIDE).toMatch(/flex shrink-0 items-center justify-between border-b border-border pb-2\.5/);
    expect(SIDE).toMatch(/flex shrink-0 flex-col gap-1"/); // sommaire des chapitres
    expect(SIDE).toMatch(/flex shrink-0 items-center gap-4 bg-elevated/); // progression
    expect(SIDE).toMatch(/flex shrink-0 flex-col gap-2\.5 bg-elevated/); // donjons + métiers
    expect(SIDE).toMatch(/hidden shrink-0 flex-col gap-2 bg-elevated/); // objets requis (xl+)
  });

  it("le rail accepte de descendre sous son contenu (`min-h-0`) et les lignes restent tapables", () => {
    expect(SIDE).toMatch(/"flex min-h-0 flex-col gap-3\.5 bg-surface/);
    expect(SIDE).toMatch(/w-full min-h-9 flex items-center gap-2\.5/);
  });

  it("« Objets requis » est masqué sous `xl` (la modale « Ressources à prévoir » le porte)", () => {
    // Mesure 390 px : ce bloc faisait ~2 900 px en flux naturel sous le contenu.
    expect(SIDE).toMatch(
      /className="hidden shrink-0 flex-col gap-2 bg-elevated p-3 rounded-\[6px\] border border-border xl:flex"/
    );
    // Les autres blocs du rail restent visibles au doigt : ils n'ont pas d'équivalent.
    expect(SIDE).toMatch(/flex shrink-0 flex-col gap-1"/); // sommaire des chapitres
    expect(SIDE).toMatch(/flex shrink-0 flex-col gap-2\.5 bg-elevated/); // donjons + métiers
  });

  it("les DEUX surfaces le bornent par la COLONNE de la grille (une seule règle)", () => {
    // ⚠️ Mesure Playwright du 08/10/2026 : dans le guide interne le défilement se fait
    // dans `<main data-scroll-container>` (le TopNav `h-14` = 3,5 rem est HORS du
    // scrollport, le footer est dedans) ; le guide public, lui, défile par la FENÊTRE.
    // Chaque surface bornait donc le rail pour son compte, avec deux valeurs
    // (`100dvh − 5,5 rem` ici, `100dvh − 6rem` là-bas).
    // E2 puis E3 (05/11/2026) : la borne est portée par la COLONNE de la grille
    // (`.da-guide-aside`), la même pour les deux guides — le rail reste le MÊME
    // composant partagé, et plus aucun `sticky` local ne peut la contredire
    // (deux sticky imbriqués se contredisaient : 1 rem contre 5 rem).
    expect(DASH).toMatch(/<RushChapterSidebar/);
    expect(PUB).toMatch(/<RushChapterSidebar/);
    expect(DASH).not.toMatch(/sticky top-4 max-h-\[calc\(100dvh-5\.5rem\)\]/);
    const css = readFileSync("src/app/da-wakfu.css", "utf8");
    const asideRules = [...css.matchAll(/\.da-guide-aside\s*\{([^}]*)\}/g)]
      .map((m) => m[1])
      .join(";");
    expect(asideRules).toMatch(/position:\s*sticky/);
    expect(asideRules).toMatch(/top:\s*5rem/);
    expect(asideRules).toMatch(/max-height:\s*calc\(100dvh - 6rem\)/);
    expect(asideRules).toMatch(/overflow-y:\s*auto/);
  });
});


describe("Pense-bête — monté côté public, avec la config GOD", () => {
  it("le public rend la même modale que l'interne", () => {
    expect(PUB).toMatch(/import \{ RushPenseBeteModal \}/);
    expect(PUB).toMatch(/<RushPenseBeteModal/);
    expect(PUB).toMatch(/resolveRushUIConfig\(guide\.rushUIConfig\)\?\.penseBete/);
  });
});

describe("« À faire maintenant » — supprimé avec tout l'en-tête redondant de la vue", () => {
  it("le composant de vue partagée n'existe plus (et la feuille `rgv-*` non plus)", () => {
    expect(existsSync("src/components/dofus-quests/rush/RushGuideView.tsx")).toBe(false);
    expect(existsSync("src/components/dofus-quests/rush/rush-guide-view.css")).toBe(false);
    // …ni son import dans la feuille globale (sinon le build casse).
    expect(readFileSync("src/app/globals.css", "utf8")).not.toContain("rush-guide-view.css");
  });

  it("le guide public ne rend plus ni la vue, ni le bloc « À faire maintenant »", () => {
    expect(PUB).not.toMatch(/<RushGuideView/);
    expect(PUB).not.toMatch(/RushGuideView\b.*from "@\/components/);
    expect(PUB).not.toMatch(/À faire maintenant/);
    expect(PUB).not.toMatch(/Votre fil conducteur/);
  });

  it("ce que l'en-tête portait vit maintenant dans le panneau de progression", () => {
    // Alignement recalculé à chaque coche + remise à zéro en deux temps.
    expect(PUB).toMatch(/rushView\.alignment/);
    expect(PUB).toMatch(/function ResetProgressButton\(/);
    expect(PUB).toMatch(/onReset=\{handleResetProgress\}/);
    // Une barre de progression lisible dans le panneau (le seul endroit).
    expect(PUB).toMatch(/Progression locale[\s\S]{0,600}role="progressbar"/);
    // Le doublon `reg-progress` a disparu : mesuré le 05/11/2026, le panneau
    // peignait DEUX barres pour la même donnée (160 px dans la rangée d'actions
    // + une pleine largeur plus bas). Il n'en reste qu'une.
    expect(PUB).not.toMatch(/className="reg-progress"/);
  });
});

describe("Ressources — plus aucun nom tronqué dans les listes", () => {
  it("la modale partagée affiche le nom complet", () => {
    const modal = codeOf(RESOURCES_MODAL);
    expect(modal).not.toMatch(/font-semibold truncate min-w-0 flex-1/);
    expect(modal).toMatch(/break-words/);
  });

  it("la sidebar et la grille d'objets aussi", () => {
    expect(codeOf(SIDEBAR)).not.toMatch(/font-medium truncate text-xs/);
    expect(codeOf(SIDEBAR)).toMatch(/break-words/);
    expect(codeOf(QUEST_ITEM_GRID)).not.toMatch(/font-semibold block truncate/);
    expect(codeOf(QUEST_ITEM_GRID)).toMatch(/break-words/);
  });

  it("les grilles gardent une largeur de colonne MINIMALE (jamais un mot cassé lettre par lettre)", () => {
    // Défaut vu par le user : colonnes écrasées → « E a u   P o t a b l e ».
    const minCol = /grid-cols-\[repeat\(auto-fill,minmax\(15rem,1fr\)\)\]/;
    expect(codeOf(QUEST_ITEM_GRID)).toMatch(minCol);
    expect(codeOf(RESOURCES_MODAL)).toMatch(minCol);
    // Le message « aucune ressource » occupe toute la largeur de la grille.
    expect(codeOf(RESOURCES_MODAL)).toContain("col-span-full");
  });
});

describe("Panneau public — la MÊME anatomie que le guide interne", () => {
  it("la barre du haut ne porte QUE les outils de contenu (V2a-5)", () => {
    // Demande user du 07/11 : « le bandeau avec les trois alignements bonta brak neutre
    // doit disparaître, le conseil aussi ». Les deux ont quitté la barre : « Ma cité »
    // est descendue dans « Options » (le choix pilote toujours la route), le conseil
    // n'est plus rendu du tout.
    expect(PUB).not.toMatch(/<PublicRouteChoice/);
    expect(PUB).not.toMatch(/xl:grid-cols-4/);
    for (const label of ["Ressources", "Pense-bête"]) {
      expect(PUB, label).toContain(label);
    }
    // Le libellé « Masquer les étapes faites » vit désormais dans le contrôle PARTAGÉ
    // (une seule grammaire dashboard / public / overlay), monté à côté de la recherche.
    expect(PUB).toContain("<RushHideDoneToggle");
    expect(codeOf("src/components/dofus-quests/rush/RushHideDoneToggle.tsx")).toContain(
      "Masquer les blocs et étapes terminés"
    );
    // « Ma cité » : trois cités dans le sous-menu radio de « Options ».
    expect(PUB).toContain("Options du guide");
    expect(PUB).toContain("<RushOptionsModal");
    expect(PUB).toContain("onOpenAlignment={() => setAlignmentOpen(true)}");
    for (const camp of ["Bontarien", "Neutre", "Brâkmarien"]) {
      expect(PUB, camp).toContain(camp);
    }
  });

  it("le conseil « Conseillé dès le Niv. 200 » n'est plus affiché sur AUCUNE surface", () => {
    expect(PUB).not.toMatch(/Conseillé dès le/);
    expect(DASH).not.toMatch(/Conseillé dès le/);
  });

  it("le bandeau du titre porte le Dofus, le titre complet et la porte visiteur (V2a-5)", () => {
    // Demande user : « virer l'image floue », « renommer en Aventure Rush Sylvestre »,
    // « l'icône du dofus sylvestre à côté », « mon espace visiteur dans le gros bandeau ».
    expect(PUB).not.toMatch(/da-guide-hero-art/);
    expect(PUB).toContain('src="/module-dofus/Dofus_Sylvestre.png"');
    expect(PUB).toMatch(/Aventure Rush Sylvestre/);
    expect(PUB).toMatch(/da-guide-hero-cta[\s\S]{0,200}Mon espace visiteur/);
  });

  it("les CINQ tuiles de l'interne, dans l'ordre, chacune avec sa VRAIE source (V2a-3)", () => {
    // Anatomie du guide interne : Personnage actif · Alignement · Metamob · Rush Live ·
    // Ouvrir Overlay. L'ordre compte — c'est lui qui rend le panneau lisible d'un coup.
    //
    // 08/11/2026 — l'ancre de « Metamob » est le **libellé rendu** (`>Metamob</p>`), pas le mot
    // seul : la tuile a reçu un état et un composant voisin, et `indexOf("Metamob")` tombait
    // désormais sur l'import, donc avant « Alignement ». L'ancre est plus précise qu'avant, pas
    // plus permissive : elle ne peut matcher que la tuile.
    const order: Array<[string, RegExp]> = [
      ["Personnage actif", /Personnage actif/],
      ["Alignement", /Alignement/],
      ["Metamob", />Metamob<\/p>/],
      ["Rush Live", /Rush Live/],
      ["Ouvrir Overlay", /Ouvrir Overlay/],
    ];
    const positions = order.map(([, pattern]) => PUB.search(pattern));
    order.forEach(([title], i) => {
      expect(positions[i], `${title} absent du panneau`).toBeGreaterThan(-1);
      if (i > 0) {
        expect(positions[i], `${title} n'est pas rendu après ${order[i - 1][0]}`).toBeGreaterThan(
          positions[i - 1]
        );
      }
    });
  });

  it("Metamob n'affiche que le lien DÉCLARÉ : ni clé, ni appel réseau", () => {
    // La tuile est nouvelle en V2a-3 : elle existe parce que `PublicProfileView` porte
    // déjà `metamobPseudo` + `metamobVerified` (la clé, elle, est réduite à un booléen).
    expect(PUB).not.toMatch(/Lier Metamob/); // le geste de liaison reste dans l'espace visiteur
    expect(PUB).toMatch(/metamobState\(visitor\)/); // règle pure, aucun calcul local
    expect(PUB).toContain('"/assets/icons/ocre.png"');
    expect(PUB).not.toMatch(/metamobApiKey/i);
  });

  it("Rush Live dit son état RÉEL — un compte mesuré, ou « présence indisponible »", () => {
    // V2c (11/11/2026) : la room par serveur existe. La tuile lit le flux SSE
    // (`usePublicRushLive`) et n'annonce un nombre que lorsque le serveur a répondu `live`.
    // Aucune copie locale de l'ancienne présence de guilde (`liveMembers`), aucun compteur
    // fabriqué : `unavailable` et `connecting` ne passent jamais par un chiffre.
    expect(PUB).toMatch(/usePublicRushLive\(/);
    expect(PUB).toMatch(/rushLive\.status === "live"/);
    expect(PUB).toMatch(/présence indisponible/);
    expect(PUB).toMatch(/personne en ligne/);
    expect(PUB).not.toMatch(/liveMembers/);
    expect(PUB).not.toMatch(/connectionStatus/);
    // Le nombre vient de `members.length`, jamais d'un « 0 » écrit en dur.
    expect(PUB).not.toMatch(/"0 en ligne"|>0 en ligne</);
  });

  it("l'anonyme ne voit NI Metamob NI Rush Live — les deux tuiles sont gardées (V2a-5)", () => {
    // Demande user : « le mode non connecté n'aura juste pas le rush live ni metamob ».
    // Chaque tuile est introduite par `{visitor ? (` : sans compte, il n'y a pas de
    // source, donc pas de tuile — et surtout pas une tuile vide à la place.
    // Depuis V2c, la tuile Rush Live est un BOUTON (elle ouvre la modale des présents) :
    // le garde précède ce bouton, pas un `<div>` mort.

    expect(PUB).toMatch(/\{visitor \? \(\s*<Link\s+href="\/espace-visiteur\/general"/);
    expect(PUB).toMatch(/\{visitor \? \(\s*<button[\s\S]{0,600}modules\/guild\.png/);
  });

  it("la recherche et « Options » vivent ENTRE les tuiles et la progression (V2a-3)", () => {
    // Anatomie du guide interne, dans cet ordre : le haut (contexte + outils), les tuiles,
    // la rangée recherche/réglages, puis la barre de progression.
    const tiles = PUB.indexOf("Personnage actif");
    const search = PUB.indexOf("Rechercher dans le guide");
    const options = PUB.indexOf("Options du guide");
    const progress = PUB.indexOf('"Progression locale"}');
    expect(tiles, "tuiles absentes").toBeGreaterThan(-1);
    expect(search, "recherche absente").toBeGreaterThan(tiles);
    expect(options, "Options absent").toBeGreaterThan(search);
    expect(progress, "progression absente").toBeGreaterThan(options);
    // UN seul champ de recherche : le doublon de la colonne du détail a disparu.
    expect(PUB.match(/placeholder=\{t\.rushGuide\.searchPlaceholder\}/g)?.length).toBe(1);
  });

  it("l'overlay est une action mise en avant, pas un 4e bouton de grille", () => {
    // Retour user 22/12 : bouton trop discret / peu intuitif à trouver → CTA à deux
    // lignes (action + « En jeu, par-dessus Dofus »), bordure et icône dans une tuile.
    expect(PUB).toContain("border-success/60 bg-success px-3 py-1.5 text-left text-success-foreground");
    expect(PUB).toContain("En jeu, par-dessus Dofus");
    expect(PUB).toContain("min-h-11");
    expect(PUB).toMatch(/onClick=\{handleLaunchOverlay\}/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Ressources — UN SEUL état : le toggle « Masquer les étapes faites » du guide
// les pilote sur les TROIS surfaces, au lieu de trois bascules indépendantes
// (rail « Restantes/Toutes », modale « Restantes/Toutes », filtre de la grille).
// 🎯 Demande user (08/10/2026) : « les ressources doivent aussi être masquées si
// on coche afficher tout / masquer côté overlay et dans les guides ».
// ─────────────────────────────────────────────────────────────────────────────
const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
const DETAIL_MODAL = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestDetailModal.tsx";

describe("Ressources — le toggle du guide les masque partout (un seul état)", () => {
  it("les trois surfaces passent LEUR toggle aux ressources", () => {
    expect(PUB).toMatch(/hideProvidedResources=\{hideDone\}/);
    expect(DASH).toMatch(/hideProvidedResources=\{hideDone\}/);
    expect(codeOf(OVERLAY)).toMatch(/hideProvidedResources=\{hideCompleted\}/);
  });

  it("rail, modale et grille escamotent leur filtre local quand le guide impose l'état", () => {
    // Rail « Objets requis » : un seul état dérivé (le guide prime) + bascule non rendue.
    const side = codeOf(SIDEBAR);
    expect(side).toMatch(/const hideProvided = hideProvidedResources \|\| hideCompletedItems;/);
    expect(side).toMatch(/if \(hideProvided\) return rushResources\.filter/);
    expect(side).toMatch(/\{visibleItems\.length\}<\/span>/);
    expect(side).toMatch(/rushResources\.length > 0 && !hideProvidedResources &&/);
    // V-A : le rail n'a PLUS d'agrégation locale — il appelle LA source unique du module.
    expect(side).toMatch(
      /import \{ [^}]*aggregateRushResources[^}]*\} from "@\/app\/overlay\/guide\/\[guildId\]\/\[slug\]\/components\/overlay-utils"/
    );
    expect(side).toMatch(/const totals = aggregateRushResources\(milestones\);/);
    expect(side).toMatch(/aggregateRushResources\(milestones, completedSeqIds\)/);
    // Aucune seconde clé possible : plus de regroupement « nom seul » dans le rail.
    expect(side).not.toMatch(/tag\.name\.toLowerCase\(\)\.trim\(\)/);
    // Modale globale : mode forcé « restantes » + bascule non rendue.
    const modal = codeOf(RESOURCES_MODAL);
    expect(modal).toMatch(/const effectiveMode = hideProvidedResources \? "restantes" : mode;/);
    expect(modal).toMatch(/!hideProvidedResources &&\s*\(\[\["restantes", "Restantes"\], \["toutes", "Toutes"\]\]/);
    // Grille d'objets : les fournis ET les cochés manuellement sortent, et son filtre
    // local disparaît (une coche manuelle compte comme « préparée », règle du 02/11).
    const grid = codeOf(QUEST_ITEM_GRID);
    expect(grid).toMatch(/if \(hideProvided\) return parsedItems\.filter\(\(it\) => !it\.isPrepared\)/);
    expect(grid).toMatch(/isPrepared: item\.isProvided \|\| item\.isChecked/);
    expect(grid).toMatch(/showHeaderMeta && !hideProvided &&/);
  });

  it("la fiche détail ne montre plus les ressources d'une quête validée", () => {
    const detail = codeOf(DETAIL_MODAL);
    expect(detail).toMatch(/resources\.length > 0 && !\(hideProvidedResources && isDone\)/);
  });

  it("les grilles par quête du public reçoivent la clé fournie et l'état", () => {
    // Grille de parcours ET panneau déroulant d'étape : même filtre.
    expect(PUB.match(/hideProvided=\{hideDone\}/g)?.length).toBe(2);
    expect(PUB.match(/completedIds=\{completedItemKeys\}/g)?.length).toBe(2);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Guide interne — l'interrupteur de densité est DANS la barre d'actions.
// 🎯 Demande user (08/10/2026) : « ce bouton doit être dispo en dehors du menu
// d'option dans le guide interne, c'est pas assez intuitif ».
// ─────────────────────────────────────────────────────────────────────────────
describe("Guide interne — le masquage des étapes faites n'est plus enterré dans « Options »", () => {
  it("le menu Options ne le porte plus", () => {
    expect(DASH).not.toMatch(/<DropdownMenuItem onClick=\{\(\) => setHideDone/);
    expect(DASH).not.toMatch(/"Masquer les terminées"/);
  });

  it("il est monté à côté de la recherche, avec un libellé complet et un compteur", () => {
    // Demande user du 25/11/2026 : le « Masquer » discret de la barre du haut était
    // invisible. Le contrôle partagé vit dans la rangée d'actions, à côté de la recherche.
    expect(DASH).toContain("<RushHideDoneToggle");
    expect(DASH).toMatch(/hidden=\{hideDone\}[\s\S]{0,120}count=\{doneStepCount\}/);
    const toggle = codeOf("src/components/dofus-quests/rush/RushHideDoneToggle.tsx");
    expect(toggle).toContain("aria-pressed={hidden}");
    expect(toggle).toContain("Masquer les blocs et étapes terminés");
    expect(toggle).toContain("Afficher les blocs et étapes terminés");
    expect(toggle).toContain("count > 0");
  });
});


// ─────────────────────────────────────────────────────────────────────────────
// Donjons — UNE fenêtre, UNE règle, un verrou dans les ÉCRITURES.
// 🎯 Demande user (21/10/2026) : « pour une quête qui comporte au moins 1 donjon,
// pouvoir cocher tel donjon est fait ; tant que ce donjon n'est pas fait, la quête ne
// peut pas être validée ». Le dashboard et le guide public doivent s'aligner sur
// l'overlay — sans copie, et sans serveur côté public.
// ─────────────────────────────────────────────────────────────────────────────
describe("Donjons cochables — même coquille, même règle, verrou dans les écritures", () => {
  const PANEL = "src/components/dofus-quests/rush/RushQuestDungeonsPanel.tsx";
  const CARD = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonCard.tsx";
  const STORAGE = "src/lib/rush-dungeon-storage.ts";
  const ACTIONS = "src/server/actions/optimized-guide-actions.ts";
  const OVERLAY = "src/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient.tsx";
  const OVERLAY_HEADER = "src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayHeader.tsx";
  const ACTIONS_CODE = codeOf(ACTIONS);

  it("les surfaces ouvrent le MÊME panneau depuis la pastille de la quête", () => {
    expect(existsSync(PANEL)).toBe(true);
    expect(existsSync(CARD)).toBe(true);

    for (const [name, code] of [["public", PUB], ["interne", DASH]] as const) {
      expect(code, `${name} n'importe pas le panneau partagé`).toMatch(
        /import \{ RushQuestDungeonsPanel \} from "@\/components\/dofus-quests\/rush\/RushQuestDungeonsPanel"/
      );
      expect(code, `${name} ne le rend pas`).toMatch(/<RushQuestDungeonsPanel/);
      // La pastille porte le compteur, avec le même libellé partout.
      expect(code, `${name} n'a pas la pastille donjon`).toMatch(/Donjon ×\{/);
      // Aucune seconde liste : les coches vivent dans la carte donjon, une seule fois.
      expect(code, `${name} duplique les coches`).not.toMatch(/comme fait dans cette quête/);
    }

    // Overlay : pastille → popover → panneau (une seule coquille).
    expect(codeOf(OVERLAY)).toMatch(/dungeonActions=\{dungeonActions\}/);
    expect(
      codeOf("src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayDungeonPopover.tsx")
    ).toMatch(/<RushQuestDungeonsPanel/);
    expect(codeOf(CARD)).toMatch(/comme fait dans cette quête/);
  });

  it("aucun onglet ni fenêtre globale : la coche est DANS la quête", () => {
    // Bloc J (19/11/2026) — la barre d'actions de l'overlay porte une vue d'ENSEMBLE
    // **en lecture** (« Progression Donjons ») : la question « qui a fait quoi » n'a
    // pas de sens enfermée dans une quête. La COCHE, elle, reste dans la quête :
    // l'overview n'écrit jamais (aucun setter de donjon dans l'en-tête).
    expect(codeOf(OVERLAY_HEADER)).toMatch(/onOpenDungeons/);
    expect(codeOf(OVERLAY_HEADER)).not.toMatch(/onSetDungeon|setRushDungeonState/);
    // Ni le dashboard ni le public n'ont de bouton / modale « Donjons du guide » legacy.
    expect(DASH).not.toMatch(/dungeonsModalOpen|RushDungeonsModalShell/);
    expect(PUB).not.toMatch(/setShowDungeons|RushDungeonsModalShell/);
    // L'ancienne liste globale a disparu (aucun code mort).
    expect(existsSync("src/components/dofus-quests/rush/RushDungeonList.tsx")).toBe(false);
    expect(existsSync("src/components/dofus-quests/rush/RushDungeonsModal.tsx")).toBe(false);
    // La barre d'actions du public porte QUATRE actions (3 outils + l'overlay), désormais
    // réparties entre la barre du haut, la rangée de tuiles et — V2a-3 — le menu
    // « Options » (la densité a quitté la barre pour les réglages, comme dans l'interne).
    expect(PUB).toMatch(/onClick=\{handleLaunchOverlay\}/);
    expect(PUB).toMatch(/onClick=\{\(\) => setShowResources\(true\)\}/);
    expect(PUB).toMatch(/onClick=\{\(\) => setPenseBeteOpen\(true\)\}/);
    expect(PUB).toContain("<RushHideDoneToggle");
    expect(PUB).toMatch(/onToggle=\{\(\) => setHideDone\(\(value\) => !value\)\}/);
  });

  it("le public n'importe AUCUN code serveur et persiste dans le navigateur", () => {
    expect(PUB).not.toMatch(/@\/server\//);
    expect(PUB).toMatch(/readDungeonStates\(storagePrefix\)/);
    expect(PUB).toMatch(
      /writeDungeonState\(\s*storagePrefix,\s*dungeonOccurrenceKey\(sequenceId, dungeonKey\),\s*state\s*\)/
    );
    expect(PUB).toMatch(/clearDungeonStates\(storagePrefix\)/);
    // Un visiteur (ou son personnage déclaré) = un emplacement de progression.
    expect(PUB).toMatch(/const storagePrefix = guestProgressPrefix\(guide\.slug, character\)/);
  });

  it("la coche est PAR OCCURRENCE des deux côtés (jamais mutualisée par donjon)", () => {
    for (const [name, code] of [["public", PUB], ["interne", DASH]] as const) {
      // Le verrou ne voit QUE les donjons faits de la quête concernée.
      expect(code, `${name} ne lit pas les donjons faits de la quête`).toMatch(
        /doneDungeonKeysForSequence/
      );
    }
    // Le public construit lui-même la clé de stockage (`sequenceId::dungeonKey`) ;
    // le dashboard la reçoit déjà formée par le hook partagé.
    expect(PUB).toMatch(/dungeonOccurrenceKey\(sequenceId, dungeonKey\)/);
    expect(codeOf("src/hooks/use-rush-dungeon-states.ts")).toMatch(/dungeonOccurrenceKey/);
  });

  it("le verrou donjon ne vise que la quête UNITAIRE ; le bloc bypass", () => {
    // Étape seule : le verrou est appliqué.
    expect(PUB).toMatch(/if \(!was && isSeqBlockedByDungeon\(seqId(?:, doneKeysOverride)?\)\)/);
    // Chapitre entier et lot de quêtes : la validation par bloc bypass le verrou.
    expect(PUB).not.toMatch(
      /if \(completeAll && !current\.has\(s\.id\) && isSeqBlockedByDungeon\(s\.id\)\) return;/
    );
    expect(PUB).not.toMatch(/!isSeqBlockedByDungeon\(id\)/);
  });

  it("le public ouvre le panneau du donjon de CETTE quête (pastille compacte, comme l'interne)", () => {
    expect(PUB).toMatch(/Donjon requis non fait — coche-le sur la pastille Donjon de cette quête\./);
    expect(PUB).toContain("À terminer avant :");
    // Plus de gros bloc « Donjon requis à faire » : la pastille compacte Donjon ×N
    // de la barre d'actions porte le geste, exactement comme le guide interne.
    expect(PUB).toContain("Donjon ×{seqDungeonCount}");
    // Le refus n'est pas muet : il mène au panneau de la quête concernée.
    expect(PUB).toContain("setOpenDungeonPanel");
    expect(PUB).toContain("cur === seq.id ? null : seq.id");
    expect(PUB).toMatch(/openDungeonPanel === seq\.id/);
  });

  it("le verrou de DONJONS reste SERVEUR sur la quête seule (le bloc est un confort)", () => {
    // Quête par quête (`setRushSequenceProgress`) : la garde est appelée.
    expect(ACTIONS_CODE).toMatch(/findSequenceBlockedByMissingDungeon/);
    expect(ACTIONS_CODE).toMatch(/blockedSequenceId: blocked\.id/);
    // Le bloc entier (`toggleMilestoneProgress`) ne consulte AUCUN verrou :
    // décision user du 20/11/2026 (500+ coches sinon).
    const start = ACTIONS_CODE.indexOf("export async function toggleMilestoneProgress");
    const end = ACTIONS_CODE.indexOf("\n/**", start + 10);
    const blockBody = ACTIONS_CODE.slice(start, end > start ? end : start + 6000);
    expect(blockBody).not.toContain("findSequenceBlockedByMissingDungeon");
    const calls = ACTIONS_CODE.match(/findSequenceBlockedByMissingDungeon\(/g)?.length ?? 0;
    expect(calls).toBeGreaterThanOrEqual(2); // définition + appel quête
  });

  it("le verrou de PRÉREQUIS reste SERVEUR sur la quête seule", () => {
    const calls = ACTIONS_CODE.match(/findSequenceBlockedByPrereq\(/g)?.length ?? 0;
    expect(calls).toBeGreaterThanOrEqual(2); // définition + appel quête
    expect(ACTIONS_CODE).toMatch(/prérequis non validé\(s\)/);
    // Le bloc entier ne refuse plus pour un prérequis externe (même décision).
    const start = ACTIONS_CODE.indexOf("export async function toggleMilestoneProgress");
    const end = ACTIONS_CODE.indexOf("\n/**", start + 10);
    const blockBody = ACTIONS_CODE.slice(start, end > start ? end : start + 6000);
    expect(blockBody).not.toContain("findSequenceBlockedByPrereq");
  });

  it("le dashboard bloque AVANT l'aller-retour et charge l'état au montage", () => {
    expect(DASH).toMatch(
      /useRushDungeonStates\(\{guildId,slug:guide\.slug,altPseudo:effectiveAltPseudo\}\)/
    );
    expect(DASH).toMatch(/if\(sequenceDungeonProgress\(seqObj as any,doneKeys\)\.blocked\)/);
    // Un refus serveur ne doit pas laisser un bloc marqué « terminé ».
    expect(DASH).not.toMatch(/allChecked\?n\.delete\(ms\.id\):n\.add\(ms\.id\)/);
    expect(DASH).toMatch(/wasMilestoneCompleted\?n\.add\(ms\.id\):n\.delete\(ms\.id\)/);
  });

  it("le reset du public efface aussi les coches de donjons", () => {
    expect(codeOf(STORAGE)).toMatch(/removeItem\(dungeonStatesStorageKey\(progressPrefix\)\)/);
    expect(codeOf("src/lib/guest-progress.ts")).toMatch(/"dungeons"/);
  });
});

/**
 * Position d'une quête — **le même résolveur** des deux côtés.
 *
 * Mesure du 22/10/2026 : l'interne lisait la position avec une regex locale sur
 * `pos_tags` seulement, alors que le public passe par `getSequenceCoord` (qui lit aussi
 * le titre, les tips et la note). Résultat : une quête dont la position est écrite dans
 * son nom (`La font de glaces [-60, -57]`) affichait son chip côté public et **rien** côté
 * interne. Une seule règle, deux surfaces.
 */
describe("Parité — la position d'une quête (une seule règle)", () => {
  it("le guide interne résout la position par `getSequenceCoord`", () => {
    expect(DASH).toContain("getSequenceCoord(seq)");
  });

  it("le guide interne ne re-parse plus `pos_tags` à la main", () => {
    expect(DASH).not.toMatch(/posStr\.match\(/);
  });

  it("le guide public et l'overlay utilisent la même règle", () => {
    expect(codeOf("src/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestListItem.tsx")).toMatch(
      /getSequenceCoord\(seq\)/
    );
  });
});


describe("Route d'alignement — le guide public filtre les TROIS étages, comme l'interne", () => {
  it("la cité, l'Ordre et la classe sont passés à resolveRushRoute", () => {
    expect(PUB).toMatch(/resolveRushRoute\(rawMilestones, \{/);
    expect(PUB).toContain("camp: routeCamp ?? visitor?.alignment ?? null");
    expect(PUB).toContain("order: routeOrder ?? visitor?.alignmentOrder ?? null");
    expect(PUB).toContain("playerClass: character?.classId ?? visitor?.classe ?? null");
  });

  it("le useMemo dépend des trois choix (changer d'Ordre ou de personnage refiltre)", () => {
    for (const dep of ["routeOrder", "visitor?.alignmentOrder", "character?.classId", "visitor?.classe"]) {
      expect(PUB).toContain(dep);
    }
  });

  it("l'interne garde les trois étages (aucune régression de parité)", () => {
    const dash = codeOf("src/app/dashboard/[guildId]/quetes-dofus/guide/[slug]/page.tsx");
    expect(dash).toMatch(/order: routeOrder/);
    expect(dash).toMatch(/playerClass: routeClass/);
  });
});

