"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  Loader2,
  Radar,
  Search,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SuccesCharacter } from "@/lib/succes-characters";
import type { BestiaireEntry } from "@/server/actions/game-data-actions";
import { getBestiaireCatalog } from "@/server/actions/game-data-actions";
import {
  getMySuccesCharacters,
  getUserBountyCompletions,
  toggleUserBounty,
} from "@/server/actions/dungeon-achievement-actions";
import {
  getBountyGuildSummary,
  getBountyMembers,
  toggleBountySeek,
} from "@/server/actions/succes-social-actions";
import { BountyFicheView, MonsterImage } from "@/components/succes/BountyFicheView";
import { getBountyFiche, type BountyFichePayload } from "@/server/actions/bounty-actions";
import { SuccesMemberDrawer } from "@/components/succes/SuccesMemberDrawer";
import { SuccesCharacterSelect } from "@/components/succes/succes-character-select";

type BountySummary = Awaited<ReturnType<typeof getBountyGuildSummary>> extends {
  data?: infer T;
}
  ? T
  : never;

export function SuccesAvisTracker({
  guildId,
  canEdit,
  canViewGuild,
  canViewEncyclopedie,
  characters: controlledCharacters,
  characterSlot: controlledCharacterSlot,
  onCharacterSlotChange,
}: {
  guildId: string;
  canEdit: boolean;
  canViewGuild: boolean;
  canViewEncyclopedie: boolean;
  /** Sélecteur de personnage partagé avec le parent (même perso entre Donjons/Raids/Avis). */
  characters?: SuccesCharacter[];
  characterSlot?: string;
  onCharacterSlotChange?: (slot: string) => void;
}) {
  const [catalog, setCatalog] = useState<BestiaireEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [characters, setCharacters] = useState<SuccesCharacter[]>([]);
  const [characterSlot, setCharacterSlot] = useState("PRINCIPAL");
  const isCharacterControlled = controlledCharacters !== undefined;
  const activeCharacters = isCharacterControlled ? controlledCharacters : characters;
  const activeSlot = controlledCharacterSlot ?? characterSlot;
  const setActiveSlot = onCharacterSlotChange ?? setCharacterSlot;
  const [checkedBounties, setCheckedBounties] = useState<Set<string>>(new Set());
  const [pendingBounty, setPendingBounty] = useState(false);
  const [summary, setSummary] = useState<BountySummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [seeking, setSeeking] = useState(false);
  const [seekPending, setSeekPending] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fiche, setFiche] = useState<BountyFichePayload | null>(null);
  const [loadingFiche, setLoadingFiche] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getBestiaireCatalog()
      .then((res) => {
        if (cancelled) return;
        if (res.success && Array.isArray(res.data)) {
          setCatalog(res.data.filter((entry) => entry.type === "bounty"));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (controlledCharacters !== undefined) return;
    let cancelled = false;
    getMySuccesCharacters(guildId)
      .then((res) => {
        if (cancelled || !res.success || !res.characters || res.characters.length === 0) return;
        setCharacters(res.characters);
        setCharacterSlot((current) =>
          res.characters!.some((character) => character.slot === current)
            ? current
            : res.characters![0].slot
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [guildId, controlledCharacters]);

  useEffect(() => {
    let cancelled = false;
    getUserBountyCompletions(guildId, activeSlot)
      .then((res) => {
        if (!cancelled && res.success && res.bountyIds) {
          setCheckedBounties(new Set(res.bountyIds));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [guildId, activeSlot]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const list = term
      ? catalog.filter(
          (entry) =>
            entry.bossName.toLowerCase().includes(term) ||
            entry.name.toLowerCase().includes(term)
        )
      : catalog;
    return [...list].sort(
      (a, b) => (a.level ?? 0) - (b.level ?? 0) || a.bossName.localeCompare(b.bossName, "fr")
    );
  }, [catalog, search]);

  useEffect(() => {
    if (!selectedId && filtered.length > 0) setSelectedId(filtered[0].id);
  }, [filtered, selectedId]);

  const selected = catalog.find((entry) => entry.id === selectedId) ?? null;

  const refreshSummary = useCallback(
    async (bountyId: string) => {
      if (!canViewGuild) return;
      setSummaryLoading(true);
      try {
        const res = await getBountyGuildSummary(guildId, bountyId);
        if (res.success && res.data) {
          setSummary(res.data);
          setSeeking(res.data.mySeeking);
        }
      } finally {
        setSummaryLoading(false);
      }
    },
    [guildId, canViewGuild]
  );

  useEffect(() => {
    if (!selectedId) {
      setSummary(null);
      setSeeking(false);
      setFiche(null);
      return;
    }
    refreshSummary(selectedId);
  }, [selectedId, refreshSummary]);

  // Fiche locale complète de l'avis sélectionné (sorts, butin, prime, simulation).
  useEffect(() => {
    if (!selectedId) {
      setFiche(null);
      return;
    }
    let cancelled = false;
    setFiche(null);
    setLoadingFiche(true);
    getBountyFiche(selectedId)
      .then((res) => {
        if (!cancelled) setFiche(res.success && res.data ? res.data : null);
      })
      .catch(() => {
        if (!cancelled) setFiche(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingFiche(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function toggleBounty() {
    if (!selectedId || !canEdit || pendingBounty) return;
    const wasChecked = checkedBounties.has(selectedId);
    setPendingBounty(true);
    setCheckedBounties((current) => {
      const next = new Set(current);
      if (wasChecked) next.delete(selectedId);
      else next.add(selectedId);
      return next;
    });
    const res = await toggleUserBounty({ guildId, bountyId: selectedId, characterSlot: activeSlot });
    setPendingBounty(false);
    if (!res.success) {
      setCheckedBounties((current) => {
        const next = new Set(current);
        if (wasChecked) next.add(selectedId);
        else next.delete(selectedId);
        return next;
      });
      toast.error(res.error ?? "Impossible d'enregistrer cet avis.");
      return;
    }
    toast.success(res.done ? "Avis marqué comme fait." : "Avis décoché.");
    if (res.done && seeking) setSeeking(false);
    refreshSummary(selectedId);
  }

  async function toggleSeek() {
    if (!selectedId || !canEdit || seekPending) return;
    setSeekPending(true);
    const res = await toggleBountySeek(guildId, selectedId, activeSlot);
    setSeekPending(false);
    if (!res.success) {
      toast.error(res.error || "Impossible d'enregistrer la recherche.");
      return;
    }
    setSeeking(Boolean(res.data?.seeking));
    toast.success(
      res.data?.seeking
        ? "Recherche active enregistrée (sans expiration)."
        : "Recherche retirée."
    );
    refreshSummary(selectedId);
  }

  const ficheHref = selected
    ? canViewEncyclopedie
      ? `/dashboard/${guildId}/encyclopedie?onglet=avis&dungeon=${encodeURIComponent(selected.slug ?? selected.id)}`
      : `/boss/${encodeURIComponent(selected.slug ?? selected.id)}`
    : null;

  const completed = selectedId ? checkedBounties.has(selectedId) : false;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
      <aside className="da-succes-panel space-y-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-muted-foreground">Avis de recherche</p>
          <span className="font-mono text-xs text-muted-foreground">{filtered.length}</span>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher un avis…"
            aria-label="Rechercher un avis de recherche"
            className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
        {/* Le sélecteur global (au-dessus des onglets) pilote déjà le personnage quand le parent
            le contrôle : on n'en affiche pas un second ici. */}
        {!isCharacterControlled && (
          <SuccesCharacterSelect
            characters={activeCharacters}
            value={activeSlot}
            onValueChange={setActiveSlot}
            ariaLabel="Changer de personnage"
          />
        )}
        <div className="max-h-[60vh] space-y-1.5 overflow-y-auto pr-1">
          {loading ? (
            <p className="flex justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </p>
          ) : filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">
              Aucun avis de recherche en base.
            </p>
          ) : (
            filtered.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedId(entry.id)}
                aria-pressed={selectedId === entry.id}
                className={cn(
                  "flex min-h-14 w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
                  selectedId === entry.id
                    ? "border-warning/60 bg-warning/10"
                    : "border-border bg-background/50 hover:bg-elevated"
                )}
              >
                <MonsterImage
                  src={entry.imageUrl}
                  monsterId={entry.dofusdbId ?? undefined}
                  className="h-9 w-9 shrink-0 rounded-md object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">
                    {entry.bossName}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">{entry.name}</span>
                </span>
                {entry.level > 0 && (
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    niv. {entry.level}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="da-succes-panel min-w-0 p-4 sm:p-5">
        {!selected ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            Sélectionne un avis de recherche.
          </p>
        ) : (
          <div className="space-y-4">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex min-w-0 items-center gap-3">
                <MonsterImage
                  src={selected.imageUrl}
                  monsterId={selected.dofusdbId ?? undefined}
                  className="h-14 w-14 shrink-0 rounded-lg border border-border bg-background object-contain p-1"
                />
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-bold text-foreground">{selected.bossName}</h2>
                  <p className="text-xs text-muted-foreground">
                    Avis de recherche · Niv. {selected.level}
                  </p>
                </div>
              </div>
              {ficheHref && (
                <Link
                  href={ficheHref}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-semibold text-foreground hover:bg-surface"
                >
                  Voir la fiche
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              )}
            </header>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleBounty}
                disabled={!canEdit || pendingBounty}
                aria-pressed={completed}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60",
                  completed
                    ? "border-[var(--da-ok)] bg-[color-mix(in_srgb,var(--da-ok)_14%,transparent)] text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                )}
              >
                {completed ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Circle className="h-4 w-4" aria-hidden="true" />
                )}
                {completed ? "Avis fait" : "Marquer fait"}
              </button>

              {canEdit && !completed && (
                <button
                  type="button"
                  onClick={toggleSeek}
                  disabled={seekPending}
                  aria-pressed={seeking}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60",
                    seeking
                      ? "border-warning/60 bg-warning/10 text-foreground"
                      : "border-dashed border-border-strong bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                  )}
                >
                  <Radar className="h-4 w-4" aria-hidden="true" />
                  {seeking ? "Je cherche (actif)" : "Je cherche"}
                </button>
              )}

              {canViewGuild && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  {summary
                    ? `${summary.completedCount} validés · ${summary.activeSeekerCount} en recherche`
                    : "Voir les membres"}
                </button>
              )}
            </div>

            {canViewGuild && (
              <div className="da-succes-statbar flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {summaryLoading && !summary ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Chargement du résumé…
                  </span>
                ) : summary ? (
                  <>
                    <span>
                      <strong className="text-foreground">{summary.completedCount}</strong> validé
                      {summary.completedCount > 1 ? "s" : ""}
                    </span>
                    <span>
                      <strong className="text-foreground">{summary.missingCount}</strong> non coché
                      {summary.missingCount > 1 ? "s" : ""}
                    </span>
                    <span>
                      <strong className="text-foreground">{summary.activeSeekerCount}</strong> en
                      recherche active
                    </span>
                  </>
                ) : null}
              </div>
            )}

            <p className="text-sm text-muted-foreground">
              Coche l&apos;avis pour ton personnage, active « Je cherche » pour te faire remonter
              auprès des membres motivés sans limite de durée, ou consulte la fiche ci-dessous pour
              les sorts, le butin et la zone de traque.
            </p>

            <div className="pt-1">
              <BountyFicheView
                fiche={fiche}
                guildId={guildId}
                loading={loadingFiche}
                fallbackImageUrl={selected.imageUrl}
                showOverlayAction
              />
            </div>
          </div>
        )}
      </section>

      {selected && canViewGuild && (
        <SuccesMemberDrawer
          open={drawerOpen}
          onOpenChange={setDrawerOpen}
          title={`${selected.bossName} — membres`}
          subtitle="Recherche active par défaut, puis non cochés et validés."
          loadPage={(filter, query, page, classe) =>
            getBountyMembers({ guildId, bountyId: selected.id, filter, query, classe, page })
          }
        />
      )}
    </div>
  );
}
