"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  Circle,
  ExternalLink,
  Filter,
  Loader2,
  Radar,
  RotateCcw,
  Search,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SuccesCharacter } from "@/lib/succes-characters";
import {
  ALL_SUCCES_LEVELS_ID,
  SUCCES_LEVEL_BRACKETS,
  findSuccesLevelBracket,
  matchesSuccesLevelBracket,
  succesLevelBracketLabel,
  succesLevelBracketScopeLabel,
} from "@/lib/succes-level-brackets";
import {
  getDungeonsWithAchievements,
} from "@/server/actions/game-data-actions";
import {
  getUserDungeonProgress,
  toggleAchievementCompleted,
  toggleDungeonAchievements,
  toggleLevelBracketAchievements,
} from "@/server/actions/dungeon-finder-actions";
import { getMySuccesCharacters } from "@/server/actions/dungeon-achievement-actions";
import {
  getAchievementMembers,
  getDungeonGuildSummary,
  toggleAchievementSeek,
  type DungeonGuildSummary,
} from "@/server/actions/succes-social-actions";
import { DungeonAchievementIcon } from "@/components/succes/achievement-icon";
import { SuccesMemberDrawer } from "@/components/succes/SuccesMemberDrawer";
import { SuccesAvisTracker } from "@/components/succes/SuccesAvisTracker";
import { CompareGroupModal } from "@/components/succes/CompareGroupModal";
import { GameIcon } from "@/components/shared/game-icon";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Achievement {
  id: string;
  points: number;
  description?: string | null;
  imageUrl?: string | null;
  challenge: { id: string; name: string; iconUrl?: string | null };
}

interface Dungeon {
  id: string;
  name: string;
  bossName: string;
  level: number;
  slug?: string | null;
  imageUrl?: string | null;
  isOcreQuest?: boolean;
  isAnomalyBoss?: boolean | null;
  anomalyFamily?: string | null;
  dpnlUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  dofensiveUrl?: string | null;
  achievements: Achievement[];
}

interface ProgressEntry {
  achievementId: string;
  dungeonId: string;
  source: string;
  characterSlot?: string;
  completedAt: string | null;
}

type StatusFilter = "all" | "todo" | "done";
type Mode = "moi" | "guilde";
type MainTab = "donjons" | "avis";

export function SuccesAvisClient({
  guildId,
  canEditOwnSucces,
  canViewGuildSucces,
  canViewEncyclopedie,
}: {
  guildId: string;
  canEditOwnSucces: boolean;
  canViewGuildSucces: boolean;
  canViewEncyclopedie: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawTab = searchParams.get("onglet");
  const tab: MainTab = rawTab === "avis" ? "avis" : "donjons";
  const rawMode = searchParams.get("mode");
  const mode: Mode = rawMode === "guilde" && canViewGuildSucces ? "guilde" : "moi";
  const selectedDungeonId = searchParams.get("dungeon");

  const [dungeons, setDungeons] = useState<Dungeon[]>([]);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
  const [progressEntries, setProgressEntries] = useState<ProgressEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [status, setStatus] = useState<StatusFilter>(
    searchParams.get("status") === "done" || searchParams.get("status") === "todo"
      ? (searchParams.get("status") as StatusFilter)
      : "all"
  );
  const [levelBracketId, setLevelBracketId] = useState<string>(ALL_SUCCES_LEVELS_ID);
  const levelBracket = findSuccesLevelBracket(levelBracketId);
  const [anomalyOnly, setAnomalyOnly] = useState(searchParams.get("anomaly") === "1");
  const [characters, setCharacters] = useState<SuccesCharacter[]>([]);
  const [characterSlot, setCharacterSlot] = useState("PRINCIPAL");
  const [bracketLoading, setBracketLoading] = useState(false);
  const [summary, setSummary] = useState<DungeonGuildSummary | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [drawerAchievement, setDrawerAchievement] = useState<Achievement | null>(null);
  const [seekPendingId, setSeekPendingId] = useState<string | null>(null);
  const toastFired = useRef(false);
  const autoSelectedRef = useRef(false);

  const updateParams = useCallback(
    (patch: Record<string, string | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === "") params.delete(key);
        else params.set(key, value);
      }
      const qs = params.toString();
      router.replace(`${window.location.pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
    },
    [router, searchParams]
  );

  const updateParam = useCallback(
    (key: string, value: string | null) => updateParams({ [key]: value }),
    [updateParams]
  );

  useEffect(() => {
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
  }, [guildId]);

  // Catalogue des donjons : chargé une seule fois (ne dépend pas du personnage).
  useEffect(() => {
    let cancelled = false;
    getDungeonsWithAchievements()
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setDungeons((res.data as Dungeon[]).slice().sort((a, b) => a.level - b.level));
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

  // Progression personnelle : rechargée seulement au changement de personnage.
  useEffect(() => {
    let cancelled = false;
    getUserDungeonProgress(guildId, characterSlot)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setCompletedIds(new Set(res.data.map((p) => p.achievementId)));
          setProgressEntries(res.data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [guildId, characterSlot]);

  useEffect(() => {
    if (toastFired.current || progressEntries.length === 0) return;
    try {
      const key = "sigil:succes:group-last-seen";
      const lastSeen = Number(localStorage.getItem(key) || 0);
      const fresh = progressEntries.filter(
        (p) => p.source === "GROUP" && p.completedAt && new Date(p.completedAt).getTime() > lastSeen
      );
      if (fresh.length > 0) {
        toast.success(
          `${fresh.length} succès validé${fresh.length > 1 ? "s" : ""} par un groupe de donjon — ta checklist a été mise à jour.`
        );
      }
      localStorage.setItem(key, String(Date.now()));
    } catch {
      /* localStorage indisponible — non bloquant */
    }
    toastFired.current = true;
  }, [progressEntries]);

  const selectedDungeon = dungeons.find((d) => d.id === selectedDungeonId) ?? null;

  useEffect(() => {
    if (autoSelectedRef.current || loading || dungeons.length === 0 || selectedDungeonId) return;
    const firstTodo =
      dungeons.find((d) => d.achievements.some((a) => !completedIds.has(a.id))) || dungeons[0];
    if (firstTodo) {
      autoSelectedRef.current = true;
      updateParam("dungeon", firstTodo.id);
    }
  }, [loading, dungeons, selectedDungeonId, completedIds, updateParam]);

  const loadSummary = useCallback(
    async (dungeonId: string) => {
      if (!canViewGuildSucces) {
        setSummary(null);
        return;
      }
      setSummaryLoading(true);
      try {
        const res = await getDungeonGuildSummary(guildId, dungeonId);
        if (res.success && res.data) setSummary(res.data);
        else setSummary(null);
      } finally {
        setSummaryLoading(false);
      }
    },
    [guildId, canViewGuildSucces]
  );

  useEffect(() => {
    if (!selectedDungeon) {
      setSummary(null);
      return;
    }
    loadSummary(selectedDungeon.id);
  }, [selectedDungeon, loadSummary]);

  const summaryByAchievement = useMemo(() => {
    const map = new Map<string, DungeonGuildSummary["achievements"][number]>();
    for (const entry of summary?.achievements ?? []) map.set(entry.achievementId, entry);
    return map;
  }, [summary]);

  const mySeekingIds = useMemo(() => new Set(summary?.mySeekingIds ?? []), [summary]);

  const toggleOne = useCallback(
    (achievementId: string) => {
      if (!canEditOwnSucces || !selectedDungeon) return;
      const prev = completedIds;
      const next = new Set(prev);
      const target = !prev.has(achievementId);
      if (target) next.add(achievementId);
      else next.delete(achievementId);
      setCompletedIds(next);
      toggleAchievementCompleted(guildId, selectedDungeon.id, achievementId, characterSlot)
        .then((res) => {
          if (!res.success) {
            setCompletedIds(prev);
            toast.error(res.error || "Impossible d'enregistrer la coche.");
            return;
          }
          loadSummary(selectedDungeon.id);
        })
        .catch(() => setCompletedIds(prev));
    },
    [canEditOwnSucces, selectedDungeon, completedIds, guildId, characterSlot, loadSummary]
  );

  const toggleAll = useCallback(
    (checkAll: boolean) => {
      if (!canEditOwnSucces || !selectedDungeon) return;
      const prev = completedIds;
      const next = new Set(prev);
      for (const achievement of selectedDungeon.achievements) {
        if (checkAll) next.add(achievement.id);
        else next.delete(achievement.id);
      }
      setCompletedIds(next);
      toggleDungeonAchievements(
        guildId,
        selectedDungeon.id,
        { mode: checkAll ? "all" : "none" },
        characterSlot
      )
        .then((res) => {
          if (!res.success) {
            setCompletedIds(prev);
            toast.error(res.error || "Impossible d'enregistrer les coches.");
            return;
          }
          loadSummary(selectedDungeon.id);
        })
        .catch(() => setCompletedIds(prev));
    },
    [canEditOwnSucces, selectedDungeon, completedIds, guildId, characterSlot, loadSummary]
  );

  const handleToggleLevelBracket = useCallback(
    async (action: "validate" | "unvalidate") => {
      if (!canEditOwnSucces || bracketLoading) return;
      setBracketLoading(true);
      try {
        const res = await toggleLevelBracketAchievements(
          guildId,
          levelBracket.min,
          levelBracket.max,
          action,
          characterSlot
        );
        if (res.success && res.data) {
          const affected = new Set(res.data.achievementIds);
          setCompletedIds((prev) => {
            const next = new Set(prev);
            if (action === "validate") affected.forEach((id) => next.add(id));
            else affected.forEach((id) => next.delete(id));
            return next;
          });
          toast.success(
            action === "validate"
              ? `Tous les succès ${succesLevelBracketScopeLabel(levelBracket)} ont été validés !`
              : "Tous les succès de la tranche ont été décochés."
          );
          if (selectedDungeon) loadSummary(selectedDungeon.id);
        } else {
          toast.error(res.error || "Erreur lors de la mise à jour");
        }
      } catch {
        toast.error("Erreur de communication avec le serveur");
      } finally {
        setBracketLoading(false);
      }
    },
    [canEditOwnSucces, bracketLoading, guildId, levelBracket, characterSlot, selectedDungeon, loadSummary]
  );

  async function handleToggleSeek(achievementId: string) {
    if (!selectedDungeon || seekPendingId) return;
    setSeekPendingId(achievementId);
    const res = await toggleAchievementSeek(guildId, selectedDungeon.id, achievementId);
    setSeekPendingId(null);
    if (!res.success) {
      toast.error(res.error || "Impossible d'enregistrer la recherche.");
      return;
    }
    toast.success(
      res.data?.seeking
        ? "Recherche active enregistrée pour 30 jours."
        : "Recherche retirée."
    );
    loadSummary(selectedDungeon.id);
  }

  const bracketDungeons = useMemo(
    () => dungeons.filter((d) => matchesSuccesLevelBracket(d.level, levelBracket)),
    [dungeons, levelBracket]
  );
  const bracketAllDone = useMemo(
    () =>
      bracketDungeons.some((d) => d.achievements.length > 0) &&
      bracketDungeons.every((d) => d.achievements.every((a) => completedIds.has(a.id))),
    [bracketDungeons, completedIds]
  );

  const doneCount = useMemo(
    () => dungeons.reduce((acc, d) => acc + d.achievements.filter((a) => completedIds.has(a.id)).length, 0),
    [dungeons, completedIds]
  );
  const totalCount = useMemo(
    () => dungeons.reduce((acc, d) => acc + d.achievements.length, 0),
    [dungeons]
  );
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const filteredDungeons = useMemo(() => {
    const term = search.toLowerCase();
    return dungeons.filter((d) => {
      const matchSearch =
        d.name.toLowerCase().includes(term) || d.bossName.toLowerCase().includes(term);
      const matchLevel = matchesSuccesLevelBracket(d.level, levelBracket);
      const matchKind = !anomalyOnly || !!d.isAnomalyBoss;
      if (!matchSearch || !matchLevel || !matchKind) return false;
      const done = d.achievements.filter((a) => completedIds.has(a.id)).length;
      if (d.achievements.length === 0) return true;
      if (status === "done") return done === d.achievements.length;
      if (status === "todo") return done < d.achievements.length;
      return true;
    });
  }, [dungeons, search, status, levelBracket, anomalyOnly, completedIds]);

  const selectedAllDone = useMemo(
    () =>
      !!selectedDungeon &&
      selectedDungeon.achievements.length > 0 &&
      selectedDungeon.achievements.every((a) => completedIds.has(a.id)),
    [selectedDungeon, completedIds]
  );

  const ficheHref = selectedDungeon
    ? canViewEncyclopedie
      ? `/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(
          selectedDungeon.slug ?? selectedDungeon.id
        )}`
      : `/boss/${encodeURIComponent(selectedDungeon.slug ?? selectedDungeon.id)}`
    : null;

  return (
    <div className="da-succes-client space-y-5">
      {/* Onglets principaux + bascule Moi / Guilde */}
      <div className="da-succes-tabsbar flex flex-wrap items-center justify-between gap-2" data-tour="succes-tabs">
        <div className="da-succes-tabs inline-flex rounded-lg border border-border bg-background/60 p-1" role="tablist" aria-label="Vue Succès">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "donjons" && !anomalyOnly}
            onClick={() => {
              setAnomalyOnly(false);
              updateParams({ onglet: null, anomaly: null });
            }}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-bold transition-colors",
              tab === "donjons" && !anomalyOnly
                ? "bg-elevated text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Trophy className="h-4 w-4" aria-hidden="true" />
            Donjons
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "donjons" && anomalyOnly}
            onClick={() => {
              setAnomalyOnly(true);
              updateParams({ onglet: null, anomaly: "1" });
            }}
            title="Afficher uniquement les boss d'anomalie"
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-bold transition-colors",
              tab === "donjons" && anomalyOnly
                ? "bg-elevated text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/missions/ano1.png" alt="" aria-hidden className="h-4 w-4 object-contain" />
            Anomalies
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "avis"}
            onClick={() => updateParams({ onglet: "avis", anomaly: null })}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-bold transition-colors",
              tab === "avis"
                ? "bg-elevated text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Radar className="h-4 w-4" aria-hidden="true" />
            Avis de recherche
          </button>
        </div>

        {tab === "donjons" && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              disabled={!canViewGuildSucces}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface disabled:opacity-50"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Comparer un groupe
            </button>
            {canViewGuildSucces && (
              <div className="da-succes-mode inline-flex rounded-lg border border-border bg-background/60 p-1" role="group" aria-label="Mode d'affichage">
                {(["moi", "guilde"] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={mode === item}
                    onClick={() => updateParam("mode", item === "moi" ? null : "guilde")}
                    className={cn(
                      "min-h-11 rounded-md px-3 text-xs font-bold transition-colors",
                      mode === item
                        ? "bg-warning/15 text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {item === "moi" ? "Moi" : "Guilde"}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {tab === "avis" ? (
        <SuccesAvisTracker
          guildId={guildId}
          canEdit={canEditOwnSucces}
          canViewGuild={canViewGuildSucces}
          canViewEncyclopedie={canViewEncyclopedie}
        />
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
          <Loader2 className="mb-4 h-8 w-8 animate-spin text-warning" />
          <p className="font-medium">Chargement de tes succès…</p>
        </div>
      ) : (
        <>
          {/* Progression + personnage */}
          <div className="da-succes-toolbar flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <Trophy className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-foreground">
                    Progression globale des succès
                  </span>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-foreground">
                    {progressPct}% ({doneCount}/{totalCount})
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full border border-border/80 bg-background">
                  <div
                    className="h-full bg-warning transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:border-l sm:border-border sm:pl-3">
              {characters.length > 1 ? (
                <Select value={characterSlot} onValueChange={setCharacterSlot}>
                  <SelectTrigger
                    aria-label="Choisir le personnage"
                    className="h-11 w-[10.5rem] shrink-0 rounded-lg border-border bg-background text-xs font-bold text-foreground"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-border bg-surface">
                    {characters.map((character) => (
                      <SelectItem key={character.slot} value={character.slot} className="text-xs font-bold">
                        {character.name}
                        {character.isMain ? " (principal)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
              <div className="rounded-lg border border-border bg-background/60 px-3 py-1.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Donjons
                </p>
                <p className="text-sm font-bold tabular-nums text-foreground">{dungeons.length}</p>
              </div>
            </div>
          </div>

          {/* Filtres */}
          <div className="da-succes-filters flex flex-col gap-2.5 md:flex-row md:items-center" data-tour="succes-filters">
            <div className="relative flex-1" data-tour="succes-search">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Rechercher un donjon ou un boss…"
                aria-label="Rechercher un donjon ou un boss"
                className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-9 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Effacer la recherche"
                  className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex rounded-lg border border-border bg-background/60 p-0.5">
                {(["all", "todo", "done"] as StatusFilter[]).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={status === item}
                    onClick={() => {
                      setStatus(item);
                      updateParam("status", item === "all" ? null : item);
                    }}
                    className={cn(
                      "min-h-11 rounded-md px-3 text-xs font-bold transition-colors",
                      status === item
                        ? "bg-elevated text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {item === "all" ? "Tous" : item === "todo" ? "À faire" : "Finis"}
                  </button>
                ))}
              </div>
              <Select value={levelBracketId} onValueChange={setLevelBracketId}>
                <SelectTrigger
                  aria-label="Filtrer par tranche de niveau"
                  className="h-11 w-[10.5rem] rounded-lg border-border bg-background text-xs font-bold text-foreground"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface">
                  {SUCCES_LEVEL_BRACKETS.map((bracket) => (
                    <SelectItem key={bracket.id} value={bracket.id} className="text-xs font-bold">
                      {succesLevelBracketLabel(bracket)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canEditOwnSucces && (
                <button
                  type="button"
                  disabled={bracketLoading}
                  onClick={() => handleToggleLevelBracket(bracketAllDone ? "unvalidate" : "validate")}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface disabled:opacity-50",
                    bracketAllDone && "text-muted-foreground hover:text-danger"
                  )}
                  title={
                    bracketAllDone
                      ? `Décocher tous les succès ${succesLevelBracketScopeLabel(levelBracket)}`
                      : `Valider tous les succès ${succesLevelBracketScopeLabel(levelBracket)}`
                  }
                >
                  {bracketLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : bracketAllDone ? (
                    <RotateCcw className="h-3.5 w-3.5" />
                  ) : (
                    <CheckCheck className="h-3.5 w-3.5" />
                  )}
                  <span>{bracketAllDone ? "Décocher la tranche" : "Valider la tranche"}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-[340px_1fr]">
            {/* Liste des donjons (une seule, partagée Moi / Guilde) */}
            <div
              data-tour="succes-tracker-list"
              className={cn(
                "space-y-2 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-1",
                selectedDungeon && "hidden lg:block"
              )}
            >
              {filteredDungeons.length === 0 ? (
                <div className="py-16 text-center text-muted-foreground">
                  <Filter className="mx-auto mb-3 h-10 w-10 opacity-20" aria-hidden="true" />
                  <p className="font-medium">Aucun donjon trouvé.</p>
                </div>
              ) : (
                filteredDungeons.map((dungeon) => {
                  const done = dungeon.achievements.filter((a) => completedIds.has(a.id)).length;
                  const pct = dungeon.achievements.length
                    ? Math.round((done / dungeon.achievements.length) * 100)
                    : 0;
                  const complete =
                    dungeon.achievements.length > 0 && done === dungeon.achievements.length;
                  const active = dungeon.id === selectedDungeonId;
                  return (
                    <button
                      key={dungeon.id}
                      type="button"
                      onClick={() => updateParam("dungeon", dungeon.id)}
                      aria-current={active ? "true" : undefined}
                      className={cn(
                        "da-succes-dungeon-row flex min-h-16 w-full items-center gap-3 rounded-lg border p-3 text-left transition-colors",
                        active
                          ? "border-warning/60 bg-warning/10"
                          : "border-border bg-background/50 hover:bg-elevated"
                      )}
                    >
                      <div className="relative shrink-0">
                        <div className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
                          {dungeon.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={dungeon.imageUrl}
                              alt=""
                              className="h-full w-full object-cover"
                              loading="lazy"
                              onError={(event) => {
                                event.currentTarget.style.display = "none";
                              }}
                            />
                          ) : null}
                          <Trophy className="absolute h-5 w-5 text-muted-foreground/30" aria-hidden="true" />
                        </div>
                        {dungeon.isAnomalyBoss && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src="/assets/missions/ano1.png"
                            alt="Boss Anomalie"
                            title="Boss d'anomalie"
                            className="absolute -bottom-1 -right-1 h-5 w-5 rounded-full border border-border bg-background object-contain p-0.5"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-foreground">{dungeon.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Niv. {dungeon.level} · {done}/{dungeon.achievements.length}
                        </p>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full border border-border bg-background">
                          <div
                            className="h-full bg-warning transition-all duration-300"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                      {complete ? (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-foreground" aria-hidden="true" />
                      ) : (
                        <Circle className="h-5 w-5 shrink-0 text-muted-foreground/40" aria-hidden="true" />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Détail du donjon sélectionné */}
            <div data-tour="succes-tracker-detail" className={cn(!selectedDungeon && "hidden lg:block")}>
              {selectedDungeon ? (
                <div className="da-succes-panel overflow-hidden">
                  <div className="space-y-4 border-b border-border p-5">
                    <button
                      type="button"
                      onClick={() => updateParam("dungeon", null)}
                      className="inline-flex min-h-11 items-center gap-1.5 px-1 text-sm font-bold text-muted-foreground hover:text-foreground lg:hidden"
                    >
                      <ChevronLeft className="h-4 w-4" /> Retour à la liste
                    </button>
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
                        {selectedDungeon.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={selectedDungeon.imageUrl}
                            alt={selectedDungeon.name}
                            className="h-full w-full object-cover"
                            onError={(event) => {
                              event.currentTarget.style.display = "none";
                            }}
                          />
                        ) : (
                          <Trophy className="h-7 w-7 text-muted-foreground/30" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-lg font-bold leading-tight text-foreground">
                          {selectedDungeon.name}
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Boss : {selectedDungeon.bossName} · Niv. {selectedDungeon.level}
                          {summary ? ` · ${summary.totalMembers} membres actifs` : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {ficheHref && (
                          <Link
                            href={ficheHref}
                            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            Voir la fiche du boss
                          </Link>
                        )}
                        <Link
                          href={`/dashboard/${guildId}/donjons-et-quetes?dungeonId=${encodeURIComponent(selectedDungeon.id)}`}
                          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface"
                        >
                          <GameIcon src="crossed-swords.png" className="h-4 w-4" /> Chercher un groupe
                        </Link>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Succès —{" "}
                          {selectedDungeon.achievements.filter((a) => completedIds.has(a.id)).length}/
                          {selectedDungeon.achievements.length}
                        </p>
                        {canEditOwnSucces && selectedDungeon.achievements.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleAll(!selectedAllDone)}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface",
                              selectedAllDone && "text-muted-foreground hover:text-danger"
                            )}
                          >
                            {selectedAllDone ? (
                              <RotateCcw className="h-3.5 w-3.5" />
                            ) : (
                              <CheckCheck className="h-3.5 w-3.5" />
                            )}
                            {selectedAllDone ? "Tout décocher" : "Tout cocher"}
                          </button>
                        )}
                      </div>
                      <div className="h-2 overflow-hidden rounded-full border border-border bg-background">
                        <div
                          className="h-full bg-warning transition-all duration-300"
                          style={{
                            width: `${
                              selectedDungeon.achievements.length
                                ? (selectedDungeon.achievements.filter((a) => completedIds.has(a.id))
                                    .length /
                                    selectedDungeon.achievements.length) *
                                  100
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 p-4 sm:p-5">
                    {selectedDungeon.achievements.length === 0 ? (
                      <p className="py-8 text-center text-sm text-muted-foreground">
                        Ce donjon n&apos;a pas de succès rattaché.
                      </p>
                    ) : (
                      selectedDungeon.achievements.map((achievement) => {
                        const isDone = completedIds.has(achievement.id);
                        const guildStats = summaryByAchievement.get(achievement.id);
                        const isSeeking = mySeekingIds.has(achievement.id);
                        const pending = seekPendingId === achievement.id;
                        return (
                          <article
                            key={achievement.id}
                            className={cn(
                              "da-succes-ach-row rounded-lg border p-3 transition-colors",
                              isDone
                                ? "border-[color-mix(in_srgb,var(--da-ok)_45%,var(--border))] bg-background/50"
                                : "border-border bg-background/40"
                            )}
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => toggleOne(achievement.id)}
                                  disabled={!canEditOwnSucces}
                                  aria-pressed={isDone}
                                  aria-label={
                                    isDone
                                      ? `Décocher ${achievement.challenge.name}`
                                      : `Cocher ${achievement.challenge.name}`
                                  }
                                  className={cn(
                                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border transition-colors disabled:opacity-60",
                                    isDone
                                      ? "border-[var(--da-ok)] bg-[color-mix(in_srgb,var(--da-ok)_18%,transparent)] text-[var(--da-ok)]"
                                      : "border-border-strong bg-background text-muted-foreground hover:border-foreground/50"
                                  )}
                                >
                                  {isDone ? (
                                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                                  ) : (
                                    <Circle className="h-5 w-5" aria-hidden="true" />
                                  )}
                                </button>
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/80 bg-background p-1">
                                  <DungeonAchievementIcon
                                    achievement={achievement}
                                    className="h-full w-full"
                                    fallbackClassName="h-4 w-4"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={cn(
                                      "text-sm font-semibold",
                                      isDone ? "text-muted-foreground" : "text-foreground"
                                    )}
                                  >
                                    {achievement.challenge.name}
                                  </p>
                                  {(achievement.description ?? achievement.challenge.name) && (
                                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                                      {achievement.description || "Mécanique du succès dans la fiche."}
                                    </p>
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                {canViewGuildSucces && (
                                  <span className="da-succes-chip inline-flex min-h-8 items-center rounded-md border border-border bg-background/60 px-2.5 text-[11px] font-medium text-muted-foreground">
                                    {summaryLoading && !guildStats ? (
                                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                    ) : guildStats ? (
                                      <>
                                        <strong className="font-semibold text-foreground">
                                          {guildStats.completedCount}
                                        </strong>
                                        &nbsp;validés ·&nbsp;
                                        <strong className="font-semibold text-foreground">
                                          {guildStats.missingCount}
                                        </strong>
                                        &nbsp;restants
                                      </>
                                    ) : (
                                      "—"
                                    )}
                                  </span>
                                )}
                                {canEditOwnSucces && !isDone && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSeek(achievement.id)}
                                    disabled={pending}
                                    aria-pressed={isSeeking}
                                    className={cn(
                                      "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60",
                                      isSeeking
                                        ? "border-warning/60 bg-warning/10 text-foreground"
                                        : "border-dashed border-border-strong bg-background/50 text-muted-foreground hover:bg-elevated hover:text-foreground"
                                    )}
                                    title="Signaler que tu cherches activement ce succès (30 jours)"
                                  >
                                    <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                                    {isSeeking ? "Je cherche (30 j)" : "Je cherche"}
                                  </button>
                                )}
                                {canViewGuildSucces && (
                                  <button
                                    type="button"
                                    onClick={() => setDrawerAchievement(achievement)}
                                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-2.5 text-xs font-semibold text-foreground hover:bg-elevated"
                                  >
                                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                    {guildStats
                                      ? `${guildStats.activeSeekerCount} en recherche`
                                      : "Voir les membres"}
                                  </button>
                                )}
                              </div>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="hidden flex-col items-center justify-center rounded-lg border border-dashed border-border bg-background/40 py-24 text-muted-foreground lg:flex">
                  <Trophy className="mb-4 h-12 w-12 opacity-20" aria-hidden="true" />
                  <p className="font-medium">Sélectionne un donjon pour voir ses succès.</p>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {selectedDungeon && drawerAchievement && canViewGuildSucces && (
        <SuccesMemberDrawer
          open={Boolean(drawerAchievement)}
          onOpenChange={(open) => {
            if (!open) setDrawerAchievement(null);
          }}
          title={`${drawerAchievement.challenge.name} — ${selectedDungeon.name}`}
          subtitle="Recherche active (30 jours) par défaut, puis non cochés et validés."
          loadPage={(filter, query, page) =>
            getAchievementMembers({
              guildId,
              dungeonId: selectedDungeon.id,
              achievementId: drawerAchievement.id,
              filter,
              query,
              page,
            })
          }
        />
      )}

      <CompareGroupModal guildId={guildId} open={compareOpen} onOpenChange={setCompareOpen} />
    </div>
  );
}
