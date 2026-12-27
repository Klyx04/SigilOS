"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  CheckCheck,
  CheckCircle2,
  ChevronDown,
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
import { DOFUS_CLASSES, resolveDofusClassId } from "@/lib/dofus-assets";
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
  getDungeonDirectory,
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
import { getRaidAchievements } from "@/server/actions/raid-achievement-actions";

import { GameIcon } from "@/components/shared/game-icon";
import { SuccesCharacterSelect, SuccesClassIcon } from "@/components/succes/succes-character-select";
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
  /** Sprite réel du monstre objectif (objectif granulaire d'un raid, lot 27/12). */
  mobImageUrl?: string | null;
  /** Groupe d'appartenance d'un objectif de raid (succès de la catégorie 208). */
  raidGroup?: {
    key: string;
    name: string;
    iconUrl: string | null;
    hasMobs: boolean;
    index: number;
    total: number;
  } | null;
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
  isRaidBoss?: boolean | null;
  raidId?: string | null;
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

interface DirectoryMember {
  id: string;
  name: string;
  imageUrl: string | null;
  classe: string | null;
}

interface DirectoryAchievement {
  achievementId: string;
  achievementName: string;
  description?: string | null;
  iconUrl?: string | null;
  points: number;
  hasCompleted: DirectoryMember[];
  missing: DirectoryMember[];
}

const MEMBER_PAGE_SIZE = 24;

function normalizeMemberSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function DirectoryMemberRow({ member }: { member: DirectoryMember }) {
  return (
    <div className="flex min-w-0 items-center gap-2 py-1">
      <span className="flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
        {member.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={member.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
        ) : (
          <Users className="h-3 w-3 text-muted-foreground/60" aria-hidden="true" />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
        {member.name}
      </span>
      <SuccesClassIcon classe={member.classe} className="h-4 w-4" />
    </div>
  );
}

function DirectoryMemberColumn({
  title,
  members,
  page,
  onPage,
  emptyLabel,
}: {
  title: string;
  members: DirectoryMember[];
  page: number;
  onPage: (page: number) => void;
  emptyLabel: string;
}) {
  const pageCount = Math.max(1, Math.ceil(members.length / MEMBER_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const start = (safePage - 1) * MEMBER_PAGE_SIZE;
  const visible = members.slice(start, start + MEMBER_PAGE_SIZE);
  return (
    <div className="min-w-0">
      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
        {title} · {members.length}
      </p>
      {members.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">{emptyLabel}</p>
      ) : (
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          {visible.map((member) => (
            <DirectoryMemberRow key={member.id} member={member} />
          ))}
        </div>
      )}
      {pageCount > 1 && (
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPage(safePage - 1)}
            aria-label="Page précédente"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            ‹
          </button>
          <span className="text-[11px] font-bold tabular-nums text-muted-foreground">
            {start + 1}–{start + visible.length} sur {members.length}
          </span>
          <button
            type="button"
            disabled={safePage >= pageCount}
            onClick={() => onPage(safePage + 1)}
            aria-label="Page suivante"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            ›
          </button>
        </div>
      )}
    </div>
  );
}

type StatusFilter = "all" | "todo" | "done";
type Mode = "moi" | "guilde";
type MainTab = "donjons" | "raids" | "avis";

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
  const tab: MainTab = rawTab === "avis" ? "avis" : rawTab === "raids" ? "raids" : "donjons";
  const rawMode = searchParams.get("mode");
  const mode: Mode = rawMode === "guilde" && canViewGuildSucces ? "guilde" : "moi";
  const selectedDungeonId = searchParams.get("dungeon");

  const [dungeons, setDungeons] = useState<Dungeon[]>([]);
  const [raids, setRaids] = useState<Dungeon[]>([]);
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
  const [directory, setDirectory] = useState<DirectoryAchievement[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [expandedAchievementId, setExpandedAchievementId] = useState<string | null>(null);
  const [memberQuery, setMemberQuery] = useState("");
  const [classFilter, setClassFilter] = useState("all");
  const [memberStatus, setMemberStatus] = useState<"all" | "missing" | "completed">("all");
  const [missingPage, setMissingPage] = useState(1);
  const [completedPage, setCompletedPage] = useState(1);
  const toastFired = useRef(false);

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

  // Catalogues donjons + raids : chargés une seule fois (ne dépendent pas du personnage).
  useEffect(() => {
    let cancelled = false;
    Promise.all([getDungeonsWithAchievements(), getRaidAchievements(guildId)])
      .then(([res, raidRes]) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setDungeons((res.data as Dungeon[]).slice().sort((a, b) => a.level - b.level));
        }
        if (raidRes.success && raidRes.data) {
          setRaids(raidRes.data as Dungeon[]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [guildId]);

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

  const activeDungeons = useMemo(
    () => (tab === "raids" ? raids : dungeons),
    [tab, raids, dungeons]
  );
  const selectedDungeon = activeDungeons.find((d) => d.id === selectedDungeonId) ?? null;

  useEffect(() => {
    if (loading || activeDungeons.length === 0) return;
    if (selectedDungeonId && activeDungeons.some((d) => d.id === selectedDungeonId)) return;
    const firstTodo =
      activeDungeons.find((d) => d.achievements.some((a) => !completedIds.has(a.id))) ||
      activeDungeons[0];
    if (firstTodo) updateParam("dungeon", firstTodo.id);
  }, [loading, activeDungeons, selectedDungeonId, completedIds, updateParam]);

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

  // Annuaire de guilde : qui a / qui n'a pas, par succès (vue « Guilde »).
  useEffect(() => {
    if (mode !== "guilde" || !selectedDungeon || !canViewGuildSucces) {
      setDirectory([]);
      setDirectoryError(null);
      return;
    }
    let cancelled = false;
    setDirectoryLoading(true);
    setDirectoryError(null);
    getDungeonDirectory(guildId, selectedDungeon.id)
      .then((res) => {
        if (cancelled) return;
        if (res.success && Array.isArray(res.data)) {
          setDirectory(res.data as DirectoryAchievement[]);
          setExpandedAchievementId((current) => {
            if (current && res.data!.some((entry: DirectoryAchievement) => entry.achievementId === current)) {
              return current;
            }
            return (
              res.data!.find((entry: DirectoryAchievement) => entry.missing.length > 0)?.achievementId ??
              res.data![0]?.achievementId ??
              null
            );
          });
        } else {
          setDirectory([]);
          setDirectoryError(res.error || "Impossible de charger l'annuaire de guilde.");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDirectory([]);
          setDirectoryError("Impossible de charger l'annuaire de guilde.");
        }
      })
      .finally(() => {
        if (!cancelled) setDirectoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [guildId, mode, selectedDungeon?.id, canViewGuildSucces]);

  useEffect(() => {
    setMissingPage(1);
    setCompletedPage(1);
  }, [expandedAchievementId, memberQuery, classFilter, memberStatus]);

  const expandedDirectoryEntry = useMemo(
    () => directory.find((entry) => entry.achievementId === expandedAchievementId) ?? null,
    [directory, expandedAchievementId]
  );

  const filteredDirectoryMembers = useMemo(() => {
    if (!expandedDirectoryEntry) {
      return { missing: [] as DirectoryMember[], hasCompleted: [] as DirectoryMember[] };
    }
    const term = normalizeMemberSearch(memberQuery.trim());
    const matches = (member: DirectoryMember) => {
      if (classFilter !== "all" && resolveDofusClassId(member.classe) !== classFilter) return false;
      if (!term) return true;
      return (
        normalizeMemberSearch(member.name).includes(term) ||
        normalizeMemberSearch(member.classe ?? "").includes(term)
      );
    };
    return {
      missing: expandedDirectoryEntry.missing.filter(matches),
      hasCompleted: expandedDirectoryEntry.hasCompleted.filter(matches),
    };
  }, [expandedDirectoryEntry, memberQuery, classFilter]);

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
    const res = await toggleAchievementSeek(guildId, selectedDungeon.id, achievementId, characterSlot);
    setSeekPendingId(null);
    if (!res.success) {
      toast.error(res.error || "Impossible d'enregistrer la recherche.");
      return;
    }
    toast.success(
      res.data?.seeking
        ? "Recherche active enregistrée (sans expiration)."
        : "Recherche retirée."
    );
    loadSummary(selectedDungeon.id);
  }

  const bracketDungeons = useMemo(
    () => activeDungeons.filter((d) => matchesSuccesLevelBracket(d.level, levelBracket)),
    [activeDungeons, levelBracket]
  );
  const bracketAllDone = useMemo(
    () =>
      bracketDungeons.some((d) => d.achievements.length > 0) &&
      bracketDungeons.every((d) => d.achievements.every((a) => completedIds.has(a.id))),
    [bracketDungeons, completedIds]
  );

  const progressDungeons = useMemo(() => [...dungeons, ...raids], [dungeons, raids]);
  const doneCount = useMemo(
    () =>
      progressDungeons.reduce(
        (acc, d) => acc + d.achievements.filter((a) => completedIds.has(a.id)).length,
        0
      ),
    [progressDungeons, completedIds]
  );
  const totalCount = useMemo(
    () => progressDungeons.reduce((acc, d) => acc + d.achievements.length, 0),
    [progressDungeons]
  );
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const filteredDungeons = useMemo(() => {
    const term = search.toLowerCase();
    return activeDungeons.filter((d) => {
      const matchSearch =
        d.name.toLowerCase().includes(term) || d.bossName.toLowerCase().includes(term);
      const matchLevel = matchesSuccesLevelBracket(d.level, levelBracket);
      // Onglet Donjons = donjons classiques uniquement (ni anomalies, ni raids) ;
      // Anomalies = `isAnomalyBoss` ; Raids = `isRaidBoss` (données, aucun nom en dur).
      const matchKind =
        tab === "raids"
          ? !!d.isRaidBoss
          : anomalyOnly
            ? !!d.isAnomalyBoss
            : !d.isAnomalyBoss && !d.isRaidBoss;
      if (!matchSearch || !matchLevel || !matchKind) return false;
      const done = d.achievements.filter((a) => completedIds.has(a.id)).length;
      if (d.achievements.length === 0) return true;
      if (status === "done") return done === d.achievements.length;
      if (status === "todo") return done < d.achievements.length;
      return true;
    });
  }, [activeDungeons, search, status, levelBracket, anomalyOnly, tab, completedIds]);

  const selectedAllDone = useMemo(
    () =>
      !!selectedDungeon &&
      selectedDungeon.achievements.length > 0 &&
      selectedDungeon.achievements.every((a) => completedIds.has(a.id)),
    [selectedDungeon, completedIds]
  );

  const ficheHref = selectedDungeon
    ? selectedDungeon.isRaidBoss
      ? `/dashboard/${guildId}/encyclopedie?onglet=raids`
      : canViewEncyclopedie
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
            aria-selected={tab === "raids"}
            onClick={() => {
              setAnomalyOnly(false);
              updateParams({ onglet: "raids", anomaly: null });
            }}
            title="Succès des raids (Sanctuaire, Gigalodon) et monstres associés"
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-md px-3 text-xs font-bold transition-colors",
              tab === "raids"
                ? "bg-elevated text-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/dofus/icons/crossedSwords.png"
              alt=""
              aria-hidden="true"
              className="h-4 w-4 object-contain"
            />
            Raids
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

        {tab !== "avis" && (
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
              <SuccesCharacterSelect
                characters={characters}
                value={characterSlot}
                onValueChange={setCharacterSlot}
                triggerClassName="w-[10.5rem] shrink-0 font-bold"
              />
              <div className="rounded-lg border border-border bg-background/60 px-3 py-1.5 text-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {tab === "raids" ? "Raids" : anomalyOnly ? "Anomalies" : "Donjons"}
                </p>
                <p className="text-sm font-bold tabular-nums text-foreground">
                  {tab === "raids"
                    ? raids.length
                    : anomalyOnly
                      ? dungeons.filter((d) => d.isAnomalyBoss).length
                      : dungeons.filter((d) => !d.isAnomalyBoss && !d.isRaidBoss).length}
                </p>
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
                          {selectedDungeon.isRaidBoss
                            ? `Raids · Niv. ${selectedDungeon.level}`
                            : `Boss : ${selectedDungeon.bossName} · Niv. ${selectedDungeon.level}`}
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
                        {!selectedDungeon.isRaidBoss && (
                          <Link
                            href={`/dashboard/${guildId}/donjons-et-quetes?dungeonId=${encodeURIComponent(selectedDungeon.id)}`}
                            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface"
                          >
                            <GameIcon src="crossed-swords.png" className="h-4 w-4" /> Chercher un groupe
                          </Link>
                        )}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                          Succès —{" "}
                          {selectedDungeon.achievements.filter((a) => completedIds.has(a.id)).length}/
                          {selectedDungeon.achievements.length}
                        </p>
                        {mode === "moi" && canEditOwnSucces && selectedDungeon.achievements.length > 0 && (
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
                    {mode === "guilde" && canViewGuildSucces ? (
                      directoryLoading && directory.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          Chargement de l&apos;annuaire de guilde…
                        </div>
                      ) : directoryError ? (
                        <p className="py-10 text-center text-sm text-danger">{directoryError}</p>
                      ) : directory.length === 0 ? (
                        <p className="py-10 text-center text-sm text-muted-foreground">
                          Aucun succès à répartir pour ce donjon.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                              Annuaire de guilde · qui a / qui n&apos;a pas
                            </p>
                            <span className="text-xs text-muted-foreground">
                              {directory.length} succès
                            </span>
                          </div>
                          {directory.map((entry) => {
                            const total = entry.missing.length + entry.hasCompleted.length;
                            const doneCount = entry.hasCompleted.length;
                            const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0;
                            const open = expandedAchievementId === entry.achievementId;
                            const guildStats = summaryByAchievement.get(entry.achievementId);
                            return (
                              <div
                                key={entry.achievementId}
                                className="rounded-lg border border-border bg-background/30"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedAchievementId(open ? null : entry.achievementId)
                                  }
                                  aria-expanded={open}
                                  className={cn(
                                    "flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left transition-colors",
                                    open ? "bg-surface/70" : "hover:bg-surface/40"
                                  )}
                                >
                                  <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-1">
                                    {entry.iconUrl ? (
                                      // eslint-disable-next-line @next/next/no-img-element
                                      <img
                                        src={entry.iconUrl}
                                        alt=""
                                        className="h-full w-full object-contain"
                                        loading="lazy"
                                        onError={(event) => {
                                          event.currentTarget.style.display = "none";
                                        }}
                                      />
                                    ) : (
                                      <Trophy className="h-4 w-4 text-muted-foreground/50" aria-hidden="true" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="text-sm font-bold text-foreground">
                                        {entry.achievementName}
                                      </p>
                                      {guildStats && guildStats.activeSeekerCount > 0 && (
                                        <span className="rounded-md border border-border bg-background/60 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                          {guildStats.activeSeekerCount} en recherche
                                        </span>
                                      )}
                                    </div>
                                    {entry.description && (
                                      <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                                        {entry.description}
                                      </p>
                                    )}
                                    <div className="mt-1 flex flex-wrap items-center gap-2">
                                      <div className="h-1.5 w-20 overflow-hidden rounded-full border border-border bg-background">
                                        <div
                                          className="h-full rounded-full bg-warning transition-all"
                                          style={{ width: `${pct}%` }}
                                        />
                                      </div>
                                      <span className="text-[11px] font-semibold text-muted-foreground">
                                        {doneCount} validés · {entry.missing.length} manquent · {pct} %
                                      </span>
                                    </div>
                                  </div>
                                  <ChevronDown
                                    className={cn(
                                      "h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform",
                                      open && "rotate-180"
                                    )}
                                    aria-hidden="true"
                                  />
                                </button>
                                {open && (
                                  <div className="space-y-3 border-t border-border p-3">
                                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_13rem]">
                                      <div className="relative">
                                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground/60" />
                                        <input
                                          value={memberQuery}
                                          onChange={(event) => setMemberQuery(event.target.value)}
                                          placeholder="Rechercher un pseudo ou une classe…"
                                          aria-label="Rechercher un membre"
                                          className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        />
                                      </div>
                                      <Select value={classFilter} onValueChange={setClassFilter}>
                                        <SelectTrigger
                                          aria-label="Filtrer par classe"
                                          className="h-11 w-full rounded-lg border-border bg-background text-xs font-semibold text-foreground"
                                        >
                                          <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent className="border-border bg-surface">
                                          <SelectItem value="all" className="text-xs">
                                            Toutes classes
                                          </SelectItem>
                                          {DOFUS_CLASSES.map((classe) => (
                                            <SelectItem key={classe.id} value={classe.id} className="text-xs">
                                              <span className="flex items-center gap-2">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img
                                                  src={classe.icon}
                                                  alt=""
                                                  className="h-4 w-4 object-contain"
                                                />
                                                {classe.name}
                                              </span>
                                            </SelectItem>
                                          ))}
                                        </SelectContent>
                                      </Select>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {(
                                        [
                                          { id: "all", label: "Tous" },
                                          { id: "missing", label: "Cherchent encore" },
                                          { id: "completed", label: "Déjà validé" },
                                        ] as const
                                      ).map((item) => (
                                        <button
                                          key={item.id}
                                          type="button"
                                          aria-pressed={memberStatus === item.id}
                                          onClick={() => setMemberStatus(item.id)}
                                          className={cn(
                                            "min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                            memberStatus === item.id
                                              ? "border-border-strong bg-elevated text-foreground"
                                              : "border-border bg-surface/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                                          )}
                                        >
                                          {item.label}
                                        </button>
                                      ))}
                                      <span className="text-[11px] font-semibold text-muted-foreground sm:ml-auto">
                                        {filteredDirectoryMembers.missing.length} cherchent encore ·{" "}
                                        {filteredDirectoryMembers.hasCompleted.length} déjà validé
                                      </span>
                                    </div>
                                    {memberStatus === "missing" ? (
                                      <DirectoryMemberColumn
                                        title="Cherchent encore"
                                        members={filteredDirectoryMembers.missing}
                                        page={missingPage}
                                        onPage={setMissingPage}
                                        emptyLabel="Toute la guilde a validé ce succès !"
                                      />
                                    ) : memberStatus === "completed" ? (
                                      <DirectoryMemberColumn
                                        title="Déjà validé"
                                        members={filteredDirectoryMembers.hasCompleted}
                                        page={completedPage}
                                        onPage={setCompletedPage}
                                        emptyLabel="Personne ne l'a encore validé."
                                      />
                                    ) : (
                                      <div className="grid gap-4 sm:grid-cols-2">
                                        <DirectoryMemberColumn
                                          title="Cherchent encore"
                                          members={filteredDirectoryMembers.missing}
                                          page={missingPage}
                                          onPage={setMissingPage}
                                          emptyLabel="Toute la guilde a validé ce succès !"
                                        />
                                        <DirectoryMemberColumn
                                          title="Déjà validé"
                                          members={filteredDirectoryMembers.hasCompleted}
                                          page={completedPage}
                                          onPage={setCompletedPage}
                                          emptyLabel="Personne ne l'a encore validé."
                                        />
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : selectedDungeon.achievements.length === 0 ? (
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
                                  {achievement.mobImageUrl ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={achievement.mobImageUrl}
                                      alt=""
                                      aria-hidden="true"
                                      className="h-full w-full shrink-0 object-contain"
                                      loading="lazy"
                                      onError={(event) => {
                                        event.currentTarget.style.display = "none";
                                      }}
                                    />
                                  ) : (
                                    <DungeonAchievementIcon
                                      achievement={achievement}
                                      className="h-full w-full"
                                      fallbackClassName="h-4 w-4"
                                    />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  {achievement.raidGroup?.hasMobs && (
                                    <p className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                      {achievement.raidGroup.iconUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                          src={achievement.raidGroup.iconUrl}
                                          alt=""
                                          aria-hidden="true"
                                          className="h-3.5 w-3.5 shrink-0 object-contain"
                                          loading="lazy"
                                          onError={(event) => {
                                            event.currentTarget.style.display = "none";
                                          }}
                                        />
                                      ) : null}
                                      <span className="truncate">{achievement.raidGroup.name}</span>
                                    </p>
                                  )}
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
                                    title="Signaler que tu cherches activement ce succès (sans expiration)"
                                  >
                                    <Radar className="h-3.5 w-3.5" aria-hidden="true" />
                                    {isSeeking ? "Je cherche (actif)" : "Je cherche"}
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
          subtitle="Recherche active par défaut, puis non cochés et validés."
          loadPage={(filter, query, page, classe) =>
            getAchievementMembers({
              guildId,
              dungeonId: selectedDungeon.id,
              achievementId: drawerAchievement.id,
              filter,
              query,
              classe,
              page,
            })
          }
        />
      )}

      <CompareGroupModal guildId={guildId} open={compareOpen} onOpenChange={setCompareOpen} />
    </div>
  );
}
