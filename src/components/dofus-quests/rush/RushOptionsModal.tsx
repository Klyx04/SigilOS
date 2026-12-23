"use client";

import React from "react";
import {
  Compass,
  Download,
  HelpCircle,
  Settings2,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { cn } from "@/lib/utils";

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChange}
      aria-pressed={checked}
      className="flex w-full items-start justify-between gap-3 rounded-[5px] border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-foreground/20 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
    >
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-foreground">{label}</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-muted-foreground">{hint}</span>
      </span>
      <span
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
          checked ? "border-success/60 bg-success/25" : "border-border bg-elevated"
        )}
        aria-hidden="true"
      >
        <span
          className={cn(
            "absolute h-3.5 w-3.5 rounded-full bg-foreground transition-transform",
            checked ? "translate-x-[1.15rem]" : "translate-x-[0.15rem]"
          )}
        />
      </span>
    </button>
  );
}

const HELP_ITEMS: Array<{ title: string; titleEn: string; text: string; textEn: string }> = [
  {
    title: "Cocher une quête",
    titleEn: "Tick a quest",
    text: "Coche le cercle à gauche une fois la quête faite. Un bloc se valide d'un coup avec « Valider » ; un donjon requis non coché bloque la validation unitaire.",
    textEn: "Tick the circle on the left once the quest is done. A block can be validated at once with “Validate”; an unchecked required dungeon blocks single quest validation.",
  },
  {
    title: "« Je suis ici »",
    titleEn: "“I am here”",
    text: "Pose un repère sur la quête en cours : il sert à reprendre plus tard et indique aux autres membres où tu en es.",
    textEn: "Place a marker on your current quest: it lets you resume later and shows other members where you are.",
  },
  {
    title: "Route d'alignement",
    titleEn: "Alignment route",
    text: "Choisis ta cité (Bonta / Brâkmar) puis ton Ordre : le guide filtre les quêtes de ta route. La position exacte (Ali N, prochaine quête) est déduite des quêtes validées.",
    textEn: "Pick your city (Bonta / Brakmar) then your Order: the guide filters your route’s quests. The exact position (Ali N, next quest) is deduced from validated quests.",
  },
  {
    title: "Ressources à prévoir",
    titleEn: "Resources to prepare",
    text: "La liste se recalcule à partir des quêtes restantes. En rush multi-compte, les besoins de chaque personnage sélectionné sont additionnés.",
    textEn: "The list is recalculated from remaining quests. In a multi-account rush, the remaining needs of each selected character are summed.",
  },
  {
    title: "Donjons & succès",
    titleEn: "Dungeons & achievements",
    text: "Chaque donjon se coche par occurrence de quête. La modale « Progression Donjons » montre qui a fait quoi, personnage par personnage.",
    textEn: "Each dungeon is ticked per quest occurrence. The “Dungeons Progress” modal shows who did what, character by character.",
  },
  {
    title: "Overlay & Rush Live",
    titleEn: "Overlay & Rush Live",
    text: "L'overlay s'ouvre par-dessus le jeu et suit la même progression. Rush Live montre les membres connectés ; en multi-compte, le sélecteur de personnage reste dans l'overlay.",
    textEn: "The overlay opens above the game and follows the same progress. Rush Live shows online members; in a multi-account rush, the character selector stays in the overlay.",
  },
];

/**
 * Panneau « Options » de la DA Gouache Wakfu — partagé dashboard / public.
 * Il ne contient QUE des réglages et l'aide : les réinitialisations restent dans leur
 * contexte (sélecteur de personnage, panneau d'alignement, barre de progression).
 */
export function RushOptionsModal({
  open,
  onOpenChange,
  locale = "fr",
  particles,
  contextualHelp,
  hideDone,
  onReplayOnboarding,
  onStartTour,
  onOpenAlignment,
  onExport,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locale?: "fr" | "en";
  particles?: { enabled: boolean; onToggle: () => void };
  contextualHelp?: { enabled: boolean; onToggle: () => void };
  hideDone?: { enabled: boolean; onToggle: () => void };
  onReplayOnboarding?: () => void;
  onStartTour?: () => void;
  onOpenAlignment?: () => void;
  /** Sauvegarde locale (visiteur non connecté). */
  onExport?: () => void;
  onImport?: () => void;
}) {
  const en = locale === "en";
  const daScope = daScopeProps(useDaTheme());

  const sectionTitle = (text: string) => (
    <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
      {text}
    </h3>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex max-h-[min(88svh,calc(100dvh-1.5rem))] w-[min(640px,calc(100vw-1.5rem))] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="da-modal-head shrink-0">
          <DialogTitle className="da-modal-title flex items-center gap-2">
            <Settings2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            {en ? "Guide options" : "Options du guide"}
          </DialogTitle>
          <DialogDescription className="da-modal-sub">
            {en
              ? "Display, help and alignment shortcuts. Progress resets live in their own context."
              : "Affichage, aide et raccourcis d'alignement. Les réinitialisations restent dans leur contexte."}
          </DialogDescription>
        </DialogHeader>

        <div className="da-modal-body min-h-0 flex-1 space-y-4 overflow-y-auto">
          {(particles || contextualHelp || hideDone) && (
            <section>
              {sectionTitle(en ? "Display" : "Affichage")}
              <div className="space-y-1.5">
                {hideDone ? (
                  <SwitchRow
                    label={en ? "Hide completed blocks & steps" : "Masquer les blocs et étapes terminés"}
                    hint={en
                      ? "Hides fully completed blocks and validated quests; search still shows everything."
                      : "Masque les blocs entièrement terminés et les quêtes validées ; la recherche montre tout."}
                    checked={hideDone.enabled}
                    onChange={hideDone.onToggle}
                  />
                ) : null}
                {particles ? (
                  <SwitchRow
                    label={en ? "Ambient embers" : "Ambiance (braises)"}
                    hint={en
                      ? "Decorative background particles on the guide header."
                      : "Particules décoratives d'ambiance sur le guide."}
                    checked={particles.enabled}
                    onChange={particles.onToggle}
                  />
                ) : null}
                {contextualHelp ? (
                  <SwitchRow
                    label={en ? "Contextual help" : "Aide contextuelle"}
                    hint={en
                      ? "Shows the small (?) bubbles on key quest, block and progress elements."
                      : "Affiche les bulles (?) sur les quêtes, blocs et éléments clés."}
                    checked={contextualHelp.enabled}
                    onChange={contextualHelp.onToggle}
                  />
                ) : null}
              </div>
            </section>
          )}

          <section>
            {sectionTitle(en ? "Help" : "Aide")}
            <div className="mb-2 flex flex-wrap gap-1.5">
              {onReplayOnboarding ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onReplayOnboarding();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-accent/45 bg-accent/10 px-2.5 py-1.5 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/20"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {en ? "Replay welcome" : "Revoir l'accueil"}
                </button>
              ) : null}
              {onStartTour ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onStartTour();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-elevated"
                >
                  <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                  {en ? "Guided tour" : "Visite guidée du guide"}
                </button>
              ) : null}
              {onOpenAlignment ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenAlignment();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-elevated"
                >
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {en ? "My city / Order" : "Ma cité / mon Ordre"}
                </button>
              ) : null}
            </div>
            <ul className="space-y-1.5">
              {HELP_ITEMS.map((item) => (
                <li
                  key={item.title}
                  className="rounded-[5px] border border-border bg-surface px-3 py-2"
                >
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                    <HelpCircle className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {en ? item.titleEn : item.title}
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {en ? item.textEn : item.text}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          {onExport || onImport ? (
            <section>
              {sectionTitle(en ? "Local backup" : "Sauvegarde locale")}
              <div className="flex flex-wrap gap-1.5">
                {onExport ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onExport();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:bg-elevated"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    {en ? "Export my progress" : "Exporter ma progression"}
                  </button>
                ) : null}
                {onImport ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false);
                      onImport();
                    }}
                    className="inline-flex items-start gap-1.5 rounded-[4px] border border-border bg-surface px-2.5 py-1.5 text-left text-[11px] font-semibold text-foreground transition-colors hover:bg-elevated"
                  >
                    <Upload className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="flex flex-col">
                      <span>{en ? "Import a backup" : "Importer une sauvegarde"}</span>
                      <span className="text-[9px] font-normal leading-snug text-muted-foreground">
                        {en
                          ? "replaces this character's progress"
                          : "remplace la progression de ce personnage"}
                      </span>
                    </span>
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}
        </div>

        <div className="da-modal-foot shrink-0">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-[4px] border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
          >
            {en ? "Close" : "Fermer"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
