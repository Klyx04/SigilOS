"use client";

import React, { useState, useEffect } from "react";
import { ExternalLink, Eye, EyeOff, HelpCircle, RotateCcw, Crown, Users, Check, X, MoreVertical, Bug, Search } from "lucide-react";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";

interface RushOverlayHeaderProps {
  guideName: string;
  guideSlug: string;
  guildId?: string;
  dofusImageUrl: string;
  totalSteps: number;
  completedSteps: number;
  overallPct: number;
  hideCompleted: boolean;
  onToggleHideCompleted: () => void;
  onOpenTutorial: () => void;
  /**
   * Ouvre le panneau de retour (F11). Le panneau est monté par l'**hôte**, en fin
   * de racine : dans l'en-tête il était enfermé par `.da-hero`
   * (`position: relative; overflow: hidden`) et passait sous le contenu.
   */
  onOpenFeedback?: () => void;
  /** Personnage courant affiché (pseudo + classe + main/mule) */
  character?: { pseudo: string; classe: string | null; isMain: boolean };
  /** Réinitialise toute la progression du guide */
  onResetGuide?: () => void;
  /** Ouvre / replie la recherche (loupe de l'en-tête micro). */
  onOpenSearch?: () => void;
  /** État de la recherche, pour `aria-expanded`. */
  searchOpen?: boolean;
  /** Réinitialise le bloc courant (menu ⋮ en mode tight, confirmation en 2 temps). */
  onResetChapter?: () => void;
  /** Titre du bloc courant, pour nommer l'action destructive dans le menu. */
  activeChapterTitle?: string;
  className?: string;
  /** Overlay réduit (largeur/hauteur) : masque le contenu secondaire et groupe les actions. */
  isNarrow?: boolean;
  /**
   * Palier de densité calculé par l'hôte (`ResizeObserver` de la racine) :
   * `wide` ≥ 820 px de haut (hero 276 px + pips), `tight` = fenêtre de jeu.
   */
  density?: "wide" | "normal" | "tight";
  /** Mode invité sans guilde ni compte */
  isGuest?: boolean;
  /**
   * Quête Ocre : résumé affiché en pastille sur le bouton (membre dont le compte
   * Metamob est lié, overlay INTERNE uniquement). `null`/absent ⇒ aucun bouton.
   */
  ocre?: { missing: number; percent: number } | null;
  /** Ouvre le panneau Quête Ocre. Sans ce callback, le bouton n'est jamais rendu. */
  onOpenOcre?: () => void;
  /**
   * Metamob sur la surface **publique connectée** (demande du 08/11/2026 : « ajouter en
   * public connecté dans l'overlay le bouton Metamob et sa gestion, iso interne »).
   *
   * Même emplacement et même habillage que le bouton Ocre de l'interne, mais il n'ouvre pas
   * la Quête Ocre (aucune progression Ocre sans guilde) : il ouvre la liaison Metamob.
   */
  onOpenMetamob?: () => void;
  /** Compte Metamob déjà vérifié (pastille verte) — sinon la pastille dit « à lier ». */
  metamobVerified?: boolean;
  /** Ouvre la modale d'alignement de la guilde (overlay interne uniquement). */
  onOpenAlignment?: () => void;
  /**
   * Bloc J — vue « Progression Donjons » : ouvre le panneau transversal. Sans ce
   * callback, le bouton n'est pas rendu. `dungeonsPending` = exigences restantes
   * (badge discret, jamais affiché à 0).
   */
  onOpenDungeons?: () => void;
  dungeonsPending?: number;
  /** Exigences faites / total - libellé « Donjons X / X » du menu. */
  dungeonsDone?: number;
  dungeonsTotal?: number;
  /** Avis de recherche ≤ 120 (mêmes coches que le module Succès). */
  onOpenAvis?: () => void;
  /**
   * Bloc actif de la DA « Gouache Wakfu » : donne l'image d'ambiance de l'en-tête
   * et la teinte de l'accent (`data-block`). Absent ⇒ Émeraude.
   */
  block?: "emeraude" | "cauchemar" | "ocre" | "custom";
}

/**
 * Header fixe de l'overlay.
 * - Nom du guide + progression explicite (N / M quêtes · X%)
 * - Icône Dofus (œuf)
 * - Lien dashboard
 */
export function RushOverlayHeader({
  guideName,
  guideSlug,
  guildId = "public",
  dofusImageUrl,
  totalSteps,
  completedSteps,
  overallPct,
  hideCompleted,
  onToggleHideCompleted,
  onOpenTutorial,
  onOpenFeedback,
  character,
  onResetGuide,
  onOpenSearch,
  searchOpen = false,
  onResetChapter,
  activeChapterTitle,
  className,
  isNarrow: isNarrowProp,
  density,
  isGuest = false,
  ocre,
  onOpenOcre,
  onOpenMetamob,
  metamobVerified = false,
  onOpenAlignment,
  onOpenDungeons,
  dungeonsPending,
  dungeonsDone = 0,
  dungeonsTotal = 0,
  onOpenAvis,
  block = "emeraude",
}: RushOverlayHeaderProps) {
  // Confirmation en 2 temps du reset (évite le reset accidentel).
  const [confirmReset, setConfirmReset] = useState(false);
  // Même confirmation pour le reset DU BLOC, déplacé dans le menu ⋮ en tight.
  const [chapterResetArmed, setChapterResetArmed] = useState(false);
  // Menu « plus » : regroupe les actions secondaires quand l'overlay est étroit.
  const [moreOpen, setMoreOpen] = useState(false);
  // Détection de largeur étroite → on groupe les actions secondaires dans un menu ⋯.
  const [domNarrow, setDomNarrow] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 580px), (max-height: 640px)");
    const update = () => setDomNarrow(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  // La prop `isNarrow` (ResizeObserver du conteneur) prime sur la détection window.
  const narrow = typeof isNarrowProp === "boolean" ? isNarrowProp : domNarrow;
  // Palier de densité : étroit (PiP) prioritaire ; sinon `wide` dès 820 px de haut (hero 276 px).
  const level = narrow ? "tight" : density ?? "normal";
  const compact = level === "tight";
  const roomy = level !== "tight";
  const blockLabel =
    block === "emeraude"
      ? "Dofus Émeraude"
      : block === "cauchemar"
      ? "Dofus Cauchemar"
      : block === "ocre"
      ? "Dofus Ocre"
      : "Bloc";

  // Retour / bug : le bouton vit dans le menu « ⋯ » (place libérée pour l'archimonstre),
  // et reste un bouton direct quand l'overlay est large. Le panneau lui-même est monté
  // par l'hôte (F11) — il s'ouvre pour **tout le monde**, invité compris : c'est là que
  // vivent les catégories, le lien du Discord et la consigne « captures d'écran ».
  const openFeedback = () => {
    onOpenFeedback?.();
  };

  // Style commun des entrées du menu « plus » (dropdown) — DA « Grimoire ».
  const menuItemCls = cn(
    "flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-surface hover:text-foreground motion-reduce:transition-none"
  );

  // Une seule anatomie de bouton d'action, dans les deux thèmes.
  const actionBtn =
    "p-1.5 rounded-[4px] border border-border bg-elevated text-muted-foreground transition-colors hover:border-border-strong hover:bg-surface hover:text-foreground motion-reduce:transition-none";
  const actionBtnGold =
    "p-1.5 rounded-[4px] border border-border bg-elevated text-gold transition-colors hover:border-border-strong hover:bg-surface motion-reduce:transition-none";

  /**
   * En-tête **micro** (PiP tight) : 34 px, jauge 2 px collée en bas, œuf + % +
   * compteur à gauche, loupe + ⋮ à droite. Le reset du bloc et les actions rares
   * vivent dans le ⋮ ; le titre du chapitre et ses 10/12 restent dans le dock.
   * La structure wide/normal ci-dessous est inchangée.
   */
  if (compact) {
    return (
      <header className={cn("da-hero shrink-0", className)} data-density="micro">
        <div className="da-hero-img" data-block={block ?? "emeraude"} aria-hidden="true" />
        <h1 className="sr-only">{guideName}</h1>

        <div className="da-micro-row">
          <div className="da-micro-left">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={dofusImageUrl}
              alt="Dofus"
              width={22}
              height={22}
              className="da-micro-egg"
            />
            <span className="da-micro-pct">{overallPct} %</span>
            <span className="da-micro-count">{completedSteps}/{totalSteps}</span>
          </div>

          <div className="da-micro-actions relative">
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Rechercher"
                aria-expanded={searchOpen}
                title="Rechercher (raccourci /)"
                className="da-micro-btn"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setChapterResetArmed(false);
                setMoreOpen((o) => !o);
              }}
              aria-label="Plus d'options"
              aria-expanded={moreOpen}
              title="Plus d'options"
              className="da-micro-btn"
            >
              <MoreVertical className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {moreOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => {
                    setMoreOpen(false);
                    setChapterResetArmed(false);
                  }}
                />
                <div className="absolute top-full right-0 mt-1 z-50 max-h-[70vh] w-56 overflow-y-auto rounded-[6px] border border-border-strong bg-elevated py-1">
                  <button type="button" onClick={() => { setMoreOpen(false); onOpenTutorial(); }} className={menuItemCls}>
                    <HelpCircle className="w-3.5 h-3.5" /> Aide / tutoriel
                  </button>
                  <button type="button" onClick={() => { setMoreOpen(false); openFeedback(); }} className={menuItemCls}>
                    <Bug className="w-3.5 h-3.5" /> Signaler un bug
                  </button>
                  <a
                    href={isGuest ? `/guides/${guideSlug}` : `/dashboard/${guildId}/quetes-dofus/guide/${guideSlug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setMoreOpen(false)}
                    className={menuItemCls}
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Guide complet
                  </a>
                  {onOpenAlignment && (
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenAlignment(); }} className={menuItemCls}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/ordres/neutre.png" alt="" className="w-3.5 h-3.5 object-contain" /> Alignement
                    </button>
                  )}
                  {onOpenOcre && (
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenOcre(); }} className={menuItemCls}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/assets/dofus/icons/archimonster.png" alt="" className="w-3.5 h-3.5 object-contain" /> Quête Ocre
                    </button>
                  )}
                  {onOpenMetamob && (
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenMetamob(); }} className={menuItemCls}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/assets/dofus/icons/archimonster.png" alt="" className="w-3.5 h-3.5 object-contain" /> Metamob
                    </button>
                  )}
                  {onOpenDungeons && (
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenDungeons(); }} className={menuItemCls}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/assets/dofus-ui/pictos/donjon.png" alt="" className="w-3.5 h-3.5 object-contain" /> Donjons{dungeonsTotal > 0 ? ` ${dungeonsDone} / ${dungeonsTotal}` : ""}
                    </button>
                  )}
                  {onOpenAvis && (
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenAvis(); }} className={menuItemCls}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src="/assets/avis/avitons.png" alt="" className="w-3.5 h-3.5 object-contain" /> Avis ≤ 120
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setMoreOpen(false); onToggleHideCompleted(); }}
                    className={menuItemCls}
                  >
                    {hideCompleted ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {hideCompleted ? "Afficher les étapes faites" : "Masquer les étapes faites"}
                  </button>

                  {onResetChapter && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!chapterResetArmed) {
                          setChapterResetArmed(true);
                          return;
                        }
                        setChapterResetArmed(false);
                        setMoreOpen(false);
                        onResetChapter();
                      }}
                      className={cn(
                        menuItemCls,
                        chapterResetArmed ? "text-danger" : "hover:text-danger",
                      )}
                      title={activeChapterTitle ? `Réinitialiser « ${activeChapterTitle} »` : "Réinitialiser le bloc courant"}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {chapterResetArmed ? "Confirmer le reset du bloc" : "Réinitialiser ce bloc"}
                    </button>
                  )}

                  {confirmReset ? (
                    <div className="flex items-center gap-2 px-3 py-2 text-[11px] font-semibold text-danger">
                      <span className="min-w-0 flex-1">Reset du guide ?</span>
                      <button
                        type="button"
                        onClick={() => {
                          onResetGuide?.();
                          setConfirmReset(false);
                          setMoreOpen(false);
                        }}
                        aria-label="Confirmer la réinitialisation du guide"
                        className="rounded p-0.5 hover:bg-danger/20"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        aria-label="Annuler la réinitialisation"
                        className="rounded p-0.5 hover:bg-danger/20"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className={cn(menuItemCls, "hover:text-danger")}
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser le guide
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        <div
          className="da-track da-micro-track"
          role="progressbar"
          aria-valuenow={overallPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progression du guide"
        >
          <i style={{ width: `${Math.max(overallPct, 2)}%` }} />
        </div>
      </header>
    );
  }

  return (
    <header
      className={cn(
        // DA « Gouache Wakfu » : en-tête illustré — image du bloc actif, voile de
        // lisibilité, surtitre. La structure et les 12 actions restent EXACTEMENT
        // où elles étaient (habillage seul).
        "da-hero shrink-0",
        compact ? "px-3 pt-2 pb-2" : "px-4 pt-3 pb-2.5",
        className
      )}
      data-density={level}
    >
      <div className="da-hero-img" data-block={block ?? "emeraude"} aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        {/* Gauche : branding + titre + compteur */}
        <div className="flex-1 min-w-0">
          {/* Surtitre de la DA (masqué en overlay réduit pour gagner de la hauteur) */}
          {roomy && (
            <span className="da-kicker">
              Guide de progression <b>· {blockLabel}</b>
            </span>
          )}

          {/* F8 : plus de titre visible. « Rush Sylvestre » répétait le nom du guide
              déjà porté par le dock, et le surtitre dit le bloc. Le titre reste dans
              l'arbre pour les lecteurs d'écran — un en-tête sans `h1` n'en est plus un. */}
          <h1 className="sr-only">{guideName}</h1>

          {/* Progression explicite */}
          <p className={cn("da-meta mt-1", compact && "flex-nowrap whitespace-nowrap")}>
            <span>
              <strong>{completedSteps}</strong>/{totalSteps}
              {compact ? "" : " quêtes"}
            </span>
            <span>{overallPct} %</span>
          </p>
          <div
            className="da-track"
            role="progressbar"
            aria-valuenow={overallPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progression du guide"
          >
            <i style={{ width: `${Math.max(overallPct, 2)}%` }} />
          </div>

          {/* F8 : la frise de stades (5 losanges + nom du palier, « Graine » à 0 %)
              est retirée — le pourcentage et la jauge disent la même chose, en plus
              court. Un `wide` gagne la hauteur utile qu'elle occupait. */}

          {/* Personnage courant (masqué en overlay réduit) */}
          {character && roomy && (
            <div className="flex items-center gap-1.5 mt-1">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-border bg-elevated">
                {character.classe ? (
                  (() => {
                    const d = getClass(character.classe);
                    return d ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={d.icon} alt={d.name} className="w-3.5 h-3.5 object-contain" />
                    ) : (
                      <Users className="w-3 h-3 text-muted-foreground" />
                    );
                  })()
                ) : character.isMain ? (
                  <Crown className="w-3 h-3 text-gold" />
                ) : (
                  <Users className="w-3 h-3 text-muted-foreground" />
                )}
              </span>
              <span className="truncate text-[10px] font-semibold text-foreground/90">
                {character.pseudo}
              </span>
              <span className={cn("font-mono text-[9px] font-semibold uppercase", isGuest ? "text-success" : character.isMain ? "text-gold" : "text-muted-foreground")}>
                {isGuest ? "Invité" : character.isMain ? "Main" : "Mule"}
              </span>
            </div>
          )}
        </div>

        {/* Droite : actions + œuf Dofus */}
        <div className="relative flex items-center gap-1.5 shrink-0">
          {/* Alignement de la guilde (camps + Ordres) — overlay interne uniquement */}
          {!narrow && onOpenAlignment && (
            <button
              type="button"
              onClick={onOpenAlignment}
              aria-label="Alignement de la guilde"
              title="Qui est bontarien ou brâkmarien, par Ordre"
              className={actionBtn}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/ordres/neutre.png" alt="" className="w-3.5 h-3.5 object-contain" />
            </button>
          )}

          {/* Quête Ocre (Metamob) — overlay interne uniquement : pastille du reste à capturer */}
          {!narrow && onOpenOcre && (
            <button
              type="button"
              onClick={onOpenOcre}
              aria-label={ocre ? `Quête Ocre : ${ocre.missing} cibles restantes` : "Ouvrir la Quête Ocre (compte Metamob non lié)"}
              title={ocre ? `Quête Ocre · ${ocre.missing} archis / gardiens restants · ${ocre.percent}%` : "Quête Ocre — lier mon compte Metamob"}
              className={cn(actionBtnGold, "relative")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/dofus/icons/archimonster.png"
                alt=""
                className="w-3.5 h-3.5 object-contain"
              />
              {ocre && (ocre.missing > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-danger text-background text-[9px] font-semibold tabular-nums leading-[15px] text-center">
                  {ocre.missing > 99 ? "99+" : ocre.missing}
                </span>
              ) : (
                <span className="absolute -top-1 -right-1 w-[15px] h-[15px] rounded-full bg-success text-background grid place-items-center">
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              ))}
            </button>
          )}

          {/* Metamob — surface PUBLIQUE connectée (demande du 08/11/2026). Même place et même
              habillage que le bouton Ocre de l'interne ; il ouvre la liaison Metamob, pas la
              Quête Ocre (sans guilde, il n'y a aucune progression Ocre à montrer). */}
          {!narrow && onOpenMetamob && (
            <button
              type="button"
              onClick={onOpenMetamob}
              aria-label={metamobVerified ? "Mon compte Metamob (vérifié)" : "Lier mon compte Metamob"}
              title={metamobVerified ? "Compte Metamob lié et vérifié" : "Lier mon compte Metamob"}
              className={cn(actionBtnGold, "relative")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/dofus/icons/archimonster.png"
                alt=""
                className="w-3.5 h-3.5 object-contain"
              />
              <span
                className={cn(
                  "absolute -top-1 -right-1 w-[15px] h-[15px] rounded-full grid place-items-center",
                  metamobVerified ? "bg-success text-background" : "bg-warning text-background"
                )}
              >
                {metamobVerified ? (
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                ) : (
                  <span className="text-[9px] font-bold leading-none">!</span>
                )}
              </span>
            </button>
          )}

          {/* Bloc J — « Progression Donjons » : entre le compte (Ocre/Metamob) et les
              réglages d'affichage. Badge = exigences restantes, jamais à 0. */}
          {!narrow && onOpenDungeons && (
            <button
              type="button"
              onClick={onOpenDungeons}
              aria-label={
                dungeonsTotal > 0
                  ? `Progression Donjons : ${dungeonsDone} / ${dungeonsTotal} exigences faites`
                  : "Progression Donjons"
              }
              title={
                dungeonsTotal > 0
                  ? `Progression Donjons — ${dungeonsDone} / ${dungeonsTotal} exigences faites`
                  : "Progression Donjons — ce qui est fait, ce qui reste, par étape et par membre"
              }
              className={cn(actionBtn, "relative")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/assets/dofus-ui/pictos/donjon.png"
                alt=""
                className="w-3.5 h-3.5 object-contain"
              />
              {dungeonsPending && dungeonsPending > 0 ? (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-0.5 rounded-full bg-danger text-background text-[9px] font-semibold tabular-nums leading-[15px] text-center">
                  {dungeonsPending > 99 ? "99+" : dungeonsPending}
                </span>
              ) : null}
            </button>
          )}

          {/* Avis de recherche ≤ 120 : mêmes coches que le module Succès. */}
          {!narrow && onOpenAvis && (
            <button
              type="button"
              onClick={onOpenAvis}
              aria-label="Avis de recherche niveau 120 ou moins"
              title="Avis de recherche ≤ 120 — à cocher et voir qui les a faits"
              className={actionBtn}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/assets/avis/avitons.png" alt="" className="w-3.5 h-3.5 object-contain" />
            </button>
          )}

          {/* Masquer les étapes faites */}
          {!narrow && (
            <button
              type="button"
              onClick={onToggleHideCompleted}
              aria-label={hideCompleted ? "Afficher les étapes faites" : "Masquer les étapes faites"}
              title={hideCompleted ? "Afficher les étapes faites" : "Masquer les étapes faites"}
              className={cn(actionBtn, hideCompleted && "border-success/40 bg-success/10 text-success")}
            >
              {hideCompleted ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Signaler un bug / retour : le panneau est monté par l'hôte, en fin de
              racine (F11) — dans ce header, `.da-hero` l'enfermait sous le contenu. */}

          {narrow ? (
            <>
              <button
                type="button"
                onClick={() => setMoreOpen((o) => !o)}
                aria-label="Plus d'options"
                title="Plus d'options"
                className={actionBtn}
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>
              {moreOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMoreOpen(false)} />
                  <div
                    className="absolute top-full right-0 mt-1 z-50 max-h-[70vh] w-48 overflow-y-auto rounded-[6px] border border-border-strong bg-elevated py-1"
                  >
                    <button type="button" onClick={() => { setMoreOpen(false); onOpenTutorial(); }} className={menuItemCls}>
                      <HelpCircle className="w-3.5 h-3.5" /> Aide / tutoriel
                    </button>
                    <button type="button" onClick={() => { setMoreOpen(false); openFeedback(); }} className={menuItemCls}>
                      <Bug className="w-3.5 h-3.5" /> Signaler un bug
                    </button>
                    <a
                      href={isGuest ? `/guides/${guideSlug}` : `/dashboard/${guildId}/quetes-dofus/guide/${guideSlug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setMoreOpen(false)}
                      className={menuItemCls}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Guide complet
                    </a>
                    {onOpenAlignment && (
                      <button type="button" onClick={() => { setMoreOpen(false); onOpenAlignment(); }} className={menuItemCls}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/ordres/neutre.png" alt="" className="w-3.5 h-3.5 object-contain" /> Alignement
                      </button>
                    )}
                    {onOpenOcre && (
                      <button type="button" onClick={() => { setMoreOpen(false); onOpenOcre(); }} className={menuItemCls}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/assets/dofus/icons/archimonster.png" alt="" className="w-3.5 h-3.5 object-contain" /> Quête Ocre
                      </button>
                    )}
                    {onOpenMetamob && (
                      <button type="button" onClick={() => { setMoreOpen(false); onOpenMetamob(); }} className={menuItemCls}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/assets/dofus/icons/archimonster.png" alt="" className="w-3.5 h-3.5 object-contain" /> Metamob
                      </button>
                    )}
                    {onOpenDungeons && (
                      <button type="button" onClick={() => { setMoreOpen(false); onOpenDungeons(); }} className={menuItemCls}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/assets/dofus-ui/pictos/donjon.png" alt="" className="w-3.5 h-3.5 object-contain" /> Donjons{dungeonsTotal > 0 ? ` ${dungeonsDone} / ${dungeonsTotal}` : ""}
                      </button>
                    )}
                    {onOpenAvis && (
                      <button type="button" onClick={() => { setMoreOpen(false); onOpenAvis(); }} className={menuItemCls}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/assets/avis/avitons.png" alt="" className="w-3.5 h-3.5 object-contain" /> Avis ≤ 120
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { setMoreOpen(false); onToggleHideCompleted(); }}
                      className={menuItemCls}
                    >
                      {hideCompleted ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {hideCompleted ? "Afficher les étapes faites" : "Masquer les étapes faites"}
                    </button>
                    <button type="button" onClick={() => { setMoreOpen(false); setConfirmReset(true); }} className={cn(menuItemCls, "hover:text-danger")}>
                      <RotateCcw className="w-3.5 h-3.5" /> Réinitialiser
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <>
          {/* Tutoriel */}
          <button
            type="button"
            onClick={onOpenTutorial}
            aria-label="Aide / tutoriel de l'overlay"
            title="Comment utiliser l'overlay"
            className={actionBtn}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>

          {/* Signaler un bug / retour (variante large : bouton direct) */}
          <button
            type="button"
            onClick={openFeedback}
            aria-label="Signaler un bug ou faire un retour"
            title="Signaler un bug, proposer une amélioration ou un ajout"
            className={actionBtn}
          >
            <Bug className="w-3.5 h-3.5" />
          </button>

          {/* Dashboard / Guide web */}
          <a
            href={isGuest ? `/guides/${guideSlug}` : `/dashboard/${guildId}/quetes-dofus/guide/${guideSlug}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Ouvrir le guide complet"
            title="Ouvrir le guide complet"
            className={actionBtn}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          {/* Réinitialiser le guide (confirmation en 2 temps) */}
          {confirmReset ? (
            <span className="inline-flex items-center gap-1 rounded-[4px] border border-danger/50 bg-danger/10 px-2 py-1.5 text-danger">
              <span className="text-[10px] font-bold">Reset ?</span>
              <button
                type="button"
                onClick={() => {
                  onResetGuide?.();
                  setConfirmReset(false);
                }}
                aria-label="Confirmer la réinitialisation du guide"
              className="p-0.5 rounded hover:bg-danger/20 transition-colors motion-reduce:transition-none"
              >
                <Check className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                aria-label="Annuler la réinitialisation"
                className="p-0.5 rounded hover:bg-danger/20 transition-colors motion-reduce:transition-none"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              aria-label="Réinitialiser le guide"
              title="Réinitialiser toute la progression du guide"
              className={cn(actionBtn, "hover:text-danger")}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
            </>
          )}

          {/* Œuf Dofus */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={dofusImageUrl}
            alt="Dofus"
            className="h-9 w-9 object-contain transition-transform duration-150 ease-out hover:scale-[1.03] motion-reduce:transition-none"
          />

        </div>
      </div>

      {/* F8 — l'ancienne jauge « Grimoire » (trait pleine largeur + losange en bout)
          faisait DOUBLON avec `.da-track`, la jauge de la DA Gouache Wakfu juste
          au-dessus : deux barres identiques empilées. Une seule jauge désormais. */}
    </header>
  );
}
