"use client";

/**
 * Modale « Avis de recherche ≤ 120 » — partagée par le dashboard, le guide public
 * et les deux overlays (interne / public).
 *
 * Les coches sont celles du module Succès : ici on ne fait qu'afficher le catalogue
 * ≤ 120, le résumé Primatons / fragments de la carte de Cania et — pour un membre ou
 * un visiteur connecté — qui a déjà coché chaque avis. Un invité non connecté ne voit
 * jamais les membres : ses coches restent dans son navigateur.
 */

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Loader2,
  MapPin,
  Search,
} from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { cn } from "@/lib/utils";
import type { DaScopeProps } from "@/lib/da-scope";
import {
  RUSH_AVIS_CANIA_QUEST_URL,
  RUSH_AVIS_PRIMATON_CAP,
  rushAvisFicheHref,
  summarizeRushAvis,
  type RushAvisBounty,
  type RushAvisDoneBy,
} from "@/lib/rush-avis";

export type RushAvisModalMode = "member" | "visitor" | "guest";

const LABELS = {
  fr: {
    title: "Avis de recherche ≤ 120",
    explain:
      "Chaque avis ≤ 120 remis au Chasseur de primes (milice d'Amakna) rapporte 1 Primaton, plafonné à 9. 9 Primatons = les 3 fragments de la carte de Cania.",
    questLink: "Voir la quête « Les bandits de Cania »",
    doneCount: "Avis faits",
    primatons: "Primatons",
    fragments: "Fragments Cania",
    all: "Tous",
    todo: "À faire",
    done: "Fait",
    search: "Rechercher un avis ou une zone.",
    fiche: "Fiche",
    doneBy: "Fait par :",
    emptyGuild: "Personne dans la guilde ne l'a encore coché.",
    emptyVisitors: "Aucun visiteur du serveur ne l'a coché publiquement.",
    empty: "Aucun avis ne correspond à ces filtres.",
    reset: "Réinitialiser les filtres",
    retry: "Réessayer",
    character: "Personnage",
    guestNote:
      "Mode non connecté : tes coches restent dans ce navigateur, personne d'autre ne les voit.",
    visitorNote:
      "Visibilité : toi et les visiteurs de ton serveur qui partagent leur profil dans l'annuaire.",
    memberNote: "Visible par les membres de ta guilde dans le module Succès.",
    loading: "Chargement des avis de recherche…",
  },
  en: {
    title: "Wanted bounties ≤ 120",
    explain:
      "Each bounty ≤ 120 handed to the bounty hunter (Amakna militia) gives 1 Primaton, capped at 9. 9 Primatons = the 3 Cania map fragments.",
    questLink: "View the quest “The Cania bandits”",
    doneCount: "Bounties done",
    primatons: "Primatons",
    fragments: "Cania fragments",
    all: "All",
    todo: "To do",
    done: "Done",
    search: "Search a bounty or zone.",
    fiche: "Sheet",
    doneBy: "Done by:",
    emptyGuild: "Nobody in the guild has checked it yet.",
    emptyVisitors: "No visitor on your server has shared it yet.",
    empty: "No bounty matches these filters.",
    reset: "Reset filters",
    retry: "Retry",
    character: "Character",
    guestNote: "Signed out: your checks stay in this browser, nobody else can see them.",
    visitorNote:
      "Visibility: you and visitors on your server who share their profile in the directory.",
    memberNote: "Visible to your guild members in the Achievements module.",
    loading: "Loading wanted bounties…",
  },
} as const;

function AvisImage({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  const target = !broken && src ? src : "/assets/avis/avitons.png";
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={target}
      alt=""
      aria-hidden="true"
      loading="lazy"
      onError={() => setBroken(true)}
      className="h-10 w-10 shrink-0 rounded-[4px] border border-border bg-background/60 object-contain p-0.5"
    />
  );
}

export function RushAvisModal({
  open,
  onClose,
  mode,
  bounties,
  checkedIds,
  doneBy,
  onToggle,
  pendingId = null,
  loading = false,
  error = null,
  onRetry,
  characterLabel = null,
  locale = "fr",
  variant = "page",
  quality = "high",
  daScope,
  portalContainer,
}: {
  open: boolean;
  onClose: () => void;
  mode: RushAvisModalMode;
  bounties: readonly RushAvisBounty[];
  checkedIds: ReadonlySet<string>;
  doneBy?: RushAvisDoneBy | null;
  onToggle: (bountyId: string) => void | Promise<void>;
  pendingId?: string | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  characterLabel?: string | null;
  locale?: "fr" | "en";
  variant?: "page" | "overlay";
  quality?: "low" | "high";
  daScope?: DaScopeProps;
  portalContainer?: HTMLElement | null;
}) {
  const labels = LABELS[locale];
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "todo" | "done">("all");

  useEffect(() => {
    if (!open) {
      setSearch("");
      setFilter("all");
    }
  }, [open]);

  const summary = useMemo(
    () => summarizeRushAvis(bounties, checkedIds),
    [bounties, checkedIds]
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return bounties.filter((bounty) => {
      if (filter === "done" && !checkedIds.has(bounty.id)) return false;
      if (filter === "todo" && checkedIds.has(bounty.id)) return false;
      if (!term) return true;
      return (
        bounty.name.toLowerCase().includes(term) ||
        (bounty.zoneName ?? "").toLowerCase().includes(term)
      );
    });
  }, [bounties, checkedIds, filter, search]);

  const hasFilters = filter !== "all" || !!search.trim();

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        {...daScope}
        portalContainer={portalContainer ?? undefined}
        data-quality={quality}
        overlayClassName="da-modal-scrim"
        className={cn(
          "da-modal da-portal flex flex-col overflow-hidden p-0",
          "h-[100dvh] max-h-[100dvh] w-full max-w-none rounded-none",
          "sm:h-[min(88svh,calc(100dvh-2rem))] sm:max-h-[min(88svh,calc(100dvh-2rem))]",
          "sm:w-[min(860px,calc(100vw-2rem))]",
          variant === "overlay" && "sm:w-[min(520px,calc(100vw-2rem))]"
        )}
      >
        <DialogHeader className="da-modal-head shrink-0 pr-12">
          <DialogTitle className="da-modal-title flex flex-wrap items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/avis/avitons.png"
              alt=""
              aria-hidden="true"
              className="h-4 w-4 object-contain"
            />
            {labels.title}
            <span className="ml-auto text-[11px] font-semibold tabular-nums text-muted-foreground">
              {summary.done} / {summary.total}
            </span>
          </DialogTitle>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            {labels.explain}{" "}
            <a
              href={RUSH_AVIS_CANIA_QUEST_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-success underline underline-offset-2 hover:text-success/80"
            >
              {labels.questLink}
            </a>
          </p>
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <span className="rounded-[4px] border border-border bg-surface/60 px-2 py-1">
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {labels.doneCount}
              </span>
              <span className="block text-xs font-semibold tabular-nums text-foreground">
                {summary.done} / {summary.total}
              </span>
            </span>
            <span className="rounded-[4px] border border-border bg-surface/60 px-2 py-1">
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {labels.primatons}
              </span>
              <span className="block text-xs font-semibold tabular-nums text-foreground">
                {summary.primatons} / {RUSH_AVIS_PRIMATON_CAP}
              </span>
            </span>
            <span className="rounded-[4px] border border-border bg-surface/60 px-2 py-1">
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
                {labels.fragments}
              </span>
              <span className="block text-xs font-semibold tabular-nums text-foreground">
                {summary.fragments} / 3
              </span>
            </span>
          </div>
          {characterLabel ? (
            <p className="mt-1 text-[10px] text-muted-foreground">
              {labels.character} : <span className="font-semibold text-foreground/90">{characterLabel}</span>
            </p>
          ) : null}
        </DialogHeader>

        <div className="shrink-0 border-b border-border px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "todo", "done"] as const).map((state) => (
              <button
                key={state}
                type="button"
                onClick={() => setFilter(state)}
                aria-pressed={filter === state}
                className={cn(
                  "inline-flex min-h-11 items-center gap-1 rounded-[4px] border px-2 py-1 text-[11px] font-medium transition-colors sm:min-h-0",
                  filter === state
                    ? "border-success/40 bg-success/10 text-success"
                    : "border-border text-muted-foreground hover:text-foreground"
                )}
              >
                {labels[state]}
                <span className="text-[10px] font-semibold tabular-nums opacity-70">
                  {state === "all"
                    ? summary.total
                    : state === "done"
                      ? summary.done
                      : Math.max(0, summary.total - summary.done)}
                </span>
              </button>
            ))}
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={labels.search}
                aria-label={labels.search}
                className="min-h-11 w-full rounded-[4px] border border-border bg-surface py-1 pl-7 pr-2 text-[11px] text-foreground placeholder:text-muted-foreground sm:min-h-0"
              />
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {error ? (
            <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-2 text-[11px] text-danger">
              <span>{error}</span>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="rounded-[4px] border border-border px-2 py-1 text-[10px] font-semibold text-foreground transition-colors hover:bg-elevated"
                >
                  {labels.retry}
                </button>
              ) : null}
            </div>
          ) : null}
          {loading && bounties.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              <p className="text-[11px]">{labels.loading}</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <p className="text-[11px] text-muted-foreground">{labels.empty}</p>
              {hasFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setSearch("");
                  }}
                  className="mt-2 rounded-[4px] border border-border px-2 py-1 text-[11px] text-foreground transition-colors hover:bg-elevated"
                >
                  {labels.reset}
                </button>
              ) : null}
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {filtered.map((bounty) => {
                const done = checkedIds.has(bounty.id);
                const pending = pendingId === bounty.id;
                const members = mode !== "guest" ? doneBy?.[bounty.id] ?? [] : [];
                return (
                  <li
                    key={bounty.id}
                    className={cn(
                      "px-3 py-2 transition-colors",
                      done ? "bg-success/[0.04]" : "hover:bg-elevated/40"
                    )}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => void onToggle(bounty.id)}
                        disabled={pending}
                        aria-pressed={done}
                        aria-label={
                          done
                            ? `${bounty.name} — ${labels.done}, cliquer pour décocher`
                            : `${bounty.name} — ${labels.todo}, cliquer pour marquer fait`
                        }
                        className={cn(
                          "mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-success/50 disabled:opacity-60",
                          done
                            ? "border-success/50 bg-success/10 text-success"
                            : "border-border text-muted-foreground hover:border-success/40 hover:text-success"
                        )}
                      >
                        {pending ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : done ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Circle className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                      <AvisImage src={bounty.imageUrl} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-[13px] font-semibold text-foreground">{bounty.name}</span>
                          <span className="rounded-[3px] border border-border bg-elevated px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                            niv. {bounty.level}
                          </span>
                          {bounty.zoneName ? (
                            <span className="inline-flex min-w-0 items-center gap-1 text-[10px] text-muted-foreground">
                              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{bounty.zoneName}</span>
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-[3px] border px-1.5 py-0.5 text-[10px] font-semibold",
                              done
                                ? "border-success/40 bg-success/10 text-success"
                                : "border-border text-muted-foreground"
                            )}
                          >
                            {done ? labels.done : labels.todo}
                          </span>
                          <a
                            href={rushAvisFicheHref(bounty)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground underline decoration-muted-foreground/40 underline-offset-2 transition-colors hover:text-foreground"
                          >
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            {labels.fiche}
                          </a>
                        </div>
                        {mode !== "guest" ? (
                          members.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                              <span>{labels.doneBy}</span>
                              {members.slice(0, 6).map((member, index) => (
                                <span
                                  key={`${member.name}-${index}`}
                                  title={member.name}
                                  className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-elevated px-1.5 py-0.5 text-[10px] text-foreground/90"
                                >
                                  <MemberAvatar
                                    src={member.imageUrl ?? undefined}
                                    name={member.name}
                                    alt=""
                                    className="h-3.5 w-3.5 shrink-0 rounded-full"
                                    fallbackClassName="text-[8px] font-semibold"
                                  />
                                  <span className="truncate">{member.name}</span>
                                </span>
                              ))}
                              {members.length > 6 ? (
                                <span
                                  className="tabular-nums"
                                  title={members.slice(6).map((member) => member.name).join(", ")}
                                >
                                  +{members.length - 6}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <p className="mt-1.5 text-[10px] text-muted-foreground">
                              {mode === "member" ? labels.emptyGuild : labels.emptyVisitors}
                            </p>
                          )
                        ) : null}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <p className="shrink-0 border-t border-border px-3 py-2 text-[10px] leading-snug text-muted-foreground">
          {mode === "guest"
            ? labels.guestNote
            : mode === "visitor"
              ? labels.visitorNote
              : labels.memberNote}
        </p>
      </DialogContent>
    </Dialog>
  );
}
