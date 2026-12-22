"use client";

import { Eye, EyeOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * **Masquer / afficher les étapes faites** — un seul contrôle, une seule grammaire
 * sur les trois surfaces.
 *
 * Demande user du 25/11/2026 : le bouton du dashboard était un « Masquer » discret
 * dans la barre du haut, et la PiP n'en montrait qu'une icône dans un menu. Ici le
 * libellé est explicite, le compteur dit ce qui est masqué, et le bouton vit à côté
 * de la recherche (là où l'on agit sur la liste).
 */
export function RushHideDoneToggle({
  hidden,
  onToggle,
  count = 0,
  locale = "fr",
  compact = false,
  className,
}: {
  hidden: boolean;
  onToggle: () => void;
  /** Nombre d'étapes réellement masquées (badge discret, jamais un compteur faux). */
  count?: number;
  locale?: "fr" | "en";
  compact?: boolean;
  className?: string;
}) {
  // Libellé explicite : le filtre retire AUSSI les blocs entièrement terminés, pas
  // seulement les quêtes (retour user du 23/12/2026 : « ça masque quoi ? »).
  const label = hidden
    ? locale === "en"
      ? "Show completed blocks & steps"
      : "Afficher les blocs et étapes terminés"
    : locale === "en"
      ? "Hide completed blocks & steps"
      : "Masquer les blocs et étapes terminés";
  const hint = hidden
    ? locale === "en"
      ? "Show completed blocks and validated quests again."
      : "Réaffiche les blocs terminés et les quêtes validées."
    : locale === "en"
      ? "Hides fully completed blocks and already validated quests. Search still shows everything."
      : "Masque les blocs entièrement terminés et les quêtes déjà validées. La recherche montre tout.";

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={hidden}
      aria-label={label}
      title={hint}
      data-tour="rush-hide-done"
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[4px] border text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-accent/60",
        compact ? "px-2.5 py-1.5" : "px-3 py-2",
        hidden
          ? "border-accent bg-accent/20 text-foreground shadow-[inset_0_0_0_1px] shadow-accent/30"
          : "border-border bg-surface text-muted-foreground hover:border-foreground/20 hover:text-foreground",
        className,
      )}
    >
      {hidden ? (
        <EyeOff className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
      ) : (
        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{label}</span>
      {count > 0 ? (
        <span
          title={`${count} étape${count > 1 ? "s" : ""} validée${count > 1 ? "s" : ""}`}
          className={cn(
            "ml-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
            hidden ? "bg-accent/30 text-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </button>
  );
}
