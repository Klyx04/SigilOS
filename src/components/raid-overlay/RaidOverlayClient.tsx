"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  X,
  Copy,
  FileText,
  RotateCcw,
  Check,
  Maximize2,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  MapPin,
  Flame,
  Languages,
  HelpCircle,
  Lock,
  Target,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { cn } from "@/lib/utils";

import { useRaidOverlayStore, type RaidSlug } from "@/store/raid-overlay-store";
import {
  getLocalizedRaidData,
  RAID_BESTIARY,
  type RaidStep,
} from "@/lib/raid-overlay-data";
import { useI18n } from "@/lib/i18n/client";
import { getClass } from "@/lib/dofus-assets";
import { parseCoordinates } from "@/lib/rush-guide-utils";
import { copyToClipboard } from "@/lib/clipboard";
import {
  parseInvocationId,
  resolveInvocationLabel,
  scaleUnityDamageLine,
} from "@/lib/monster-spell-levels";
import {
  getRaidBestiaryEntry,
  getMonsterSpellLevels,
  resolveMonsterNames,
  type RaidBestiaryEntryView,
} from "@/server/actions/monster-spell-actions";
import {
  getRaidLiveSession,
  getRaidCoopState,
  updateRaidCoopState,
  setRaidLiveStep,
  setRaidLiveObjective,
  type RaidLiveSessionView,
} from "@/server/actions/raid-live-actions";
import {
  defaultRaidCoopState,
  liveAlertLevelForRaid,
  formatLiveRemaining,
  mergeRaidCoopState,
  type RaidCoopPatch,
  type RaidCoopState,
  type RaidLiveObjective,
} from "@/lib/raid-live";
import { useRaidLive } from "@/hooks/use-raid-live";
import { OverlayPinNotice } from "@/components/overlay-pin-notice";
import { JardinsEnigmaTracker } from "@/components/raid-overlay/JardinsEnigmaTracker";
import {
  chestRouteIdForStep,
  enigmaTabForJardinStep,
  matchesAutowinRule,
  normalizeDoneSteps,
  toggleStepDone,
  type JardinsEnigmaTab,
} from "@/lib/raid-overlay-ui";

interface RaidOverlayClientProps {
  initialRaidSlug?: RaidSlug;
  pinned?: boolean;
  onClose?: () => void;
}

// Les 4 véritables formes élémentaires d'Exécrabe et des statues sous le lac
function getExecrabeForms(isEn: boolean) {
  return [
    {
      id: "coquillage",
      label: isEn ? "Shell" : "Coquillage",
      element: isEn ? "Earth" : "Terre",
      color: "#f59e0b",
      icon: (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 3a9 9 0 0 0-9 9c0 4.97 4.03 9 9 9s9-4.03 9-9c0-2.48-.99-4.73-2.61-6.38" strokeLinecap="round" />
          <path d="M12 7a5 5 0 0 0-5 5c0 2.76 2.24 5 5 5s5-2.24 5-5c0-1.38-.56-2.63-1.46-3.54" strokeLinecap="round" />
          <circle cx="12" cy="12" r="1.5" fill="currentColor" />
        </svg>
      ),
    },
    {
      id: "oursin",
      label: isEn ? "Sea Urchin" : "Oursin",
      element: isEn ? "Air" : "Air",
      color: "#10b981",
      icon: (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.25" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" strokeLinecap="round" />
        </svg>
      ),
    },
    {
      id: "perle",
      label: isEn ? "Pearl" : "Perle",
      element: isEn ? "Fire" : "Feu",
      color: "#f43f5e",
      icon: (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="7" />
          <path d="M9 9a3 3 0 0 1 3-3" strokeLinecap="round" />
          <circle cx="12" cy="12" r="2" fill="currentColor" />
        </svg>
      ),
    },
    {
      id: "poulpe",
      label: isEn ? "Octopus" : "Poulpe",
      element: isEn ? "Water" : "Eau",
      color: "#06b6d4",
      icon: (
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 3a6 6 0 0 0-6 6c0 3 1.5 5 2 6" strokeLinecap="round" />
          <path d="M12 3a6 6 0 0 1 6 6c0 3-1.5 5-2 6" strokeLinecap="round" />
          <circle cx="9.5" cy="8.5" r="1" fill="currentColor" />
          <circle cx="14.5" cy="8.5" r="1" fill="currentColor" />
          <path d="M8 15c-1 2-2 3.5-3 3.5s-1.5-1-1.5-2" strokeLinecap="round" />
          <path d="M10 15c0 2-1 4-2 4s-1.5-1-1-3" strokeLinecap="round" />
          <path d="M14 15c0 2 1 4 2 4s1.5-1 1-3" strokeLinecap="round" />
          <path d="M16 15c1 2 2 3.5 3 3.5s1.5-1 1.5-2" strokeLinecap="round" />
        </svg>
      ),
    },
  ];
}

function getLightScale(isEn: boolean) {
  return [
    {
      lvl: "4",
      name: isEn ? "Full Light" : "Pleine Lumière",
      desc: isEn ? "0 monster buff · Strongly recommended for Moray & Execrabe" : "0 buff monstre · Fortement conseillé pour Mureine & Exécrabe",
      color: "#22c55e",
    },
    {
      lvl: "3",
      name: isEn ? "Medium" : "Moyenne",
      desc: isEn ? "+20% HP / +100 Power · Comfortable for corridors" : "+20% PV / +100 Pui · Confortable pour les couloirs",
      color: "#eab308",
    },
    {
      lvl: "2",
      name: isEn ? "Dim Light" : "Pénombre",
      desc: isEn ? "+50% HP / +250 Power · Add salt quickly" : "+50% PV / +250 Pui · Remettre du sel rapidement",
      color: "#f97316",
    },
    {
      lvl: "1",
      name: isEn ? "Darkness" : "Obscurité",
      desc: isEn ? "+100% HP / +500 Power / +1 MP · Critical danger" : "+100% PV / +500 Pui / +1 PM · Danger critique",
      color: "#ef4444",
    },
    {
      lvl: "0",
      name: isEn ? "Pitch Black" : "Nuit Noire",
      desc: isEn ? "Auto-aggro 10 cells (5s) · +200% HP / +1,000 Power / +2 MP" : "Aggro auto à 10 cases (5s) · +200 % PV / +1 000 Pui / +2 PM",
      color: "#dc2626",
    },
  ];
}

/**
 * Normalise toute coordonnée ou commande vers le format `/travel x,y`.
 * Exemples : "[3, 2]" -> "/travel 3,2", "/travel 4 7" -> "/travel 4,7"
 */
function formatTravelCommand(input: string): string {
  if (!input) return "";
  const match = input.match(/(-?\d+)\s*[, ]\s*(-?\d+)/);
  if (match) {
    return `/travel ${match[1]},${match[2]}`;
  }
  return input.startsWith("/travel") ? input : `/travel ${input}`;
}

/**
 * Détecte les coordonnées `[x, y]` ET les commandes `/travel x,y` / `/w x,y`
 * dans un texte et les rend cliquables pour copier la commande dans le
 * presse-papier. La normalisation (affichage canonique `[x, y]`, commande
 * copiée) passe par `parseCoordinates`, source unique du produit.
 */
function TextWithCoords({
  text,
  onCopy,
  copiedKey,
  isEn = false,
}: {
  text: string;
  onCopy: (travelCmd: string, key: string, label?: string, e?: React.MouseEvent) => void;
  copiedKey: string | null;
  isEn?: boolean;
}) {
  const coordRegex = /\/\s*(?:w|travel)\s+(-?\d+)\s*[,;]?\s*(-?\d+)(?!\d)|\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\]/gi;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = coordRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }

    const parsed = parseCoordinates(match[0]);
    if (!parsed) {
      parts.push(match[0]);
      lastIndex = coordRegex.lastIndex;
      continue;
    }
    const { x, y, travelCommand } = parsed;
    const raw = `[${x}, ${y}]`;
    const travelCmd = travelCommand;
    const key = `inline-${x}-${y}-${match.index}`;
    const isCopied = copiedKey === key;

    parts.push(
      <button
        key={key}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onCopy(travelCmd, key, isEn ? "Position copied!" : "Position copiée !", e);
        }}
        title={isEn ? `Click to copy ${travelCmd}` : `Cliquer pour copier ${travelCmd}`}
        className={cn(
          "inline-flex items-center gap-0.5 px-1.5 py-0.5 mx-0.5 rounded font-mono text-xs font-semibold transition-all cursor-pointer select-none align-baseline border",
          isCopied
            ? "bg-success text-background border-success font-bold scale-105"
            : "bg-accent/10 hover:bg-accent/25 text-[var(--da-acc-ink)] hover:text-foreground border-accent/30 hover:border-accent/60"
        )}
      >
        {isCopied ? <Check size={10} className="shrink-0" /> : <Copy size={9} className="shrink-0 opacity-70" />}
        <span>{isCopied ? (isEn ? "Copied" : "Copié") : raw}</span>
      </button>
    );

    lastIndex = coordRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <>{parts}</>;
}

/**
 * Saisie brouillon : n'envoie la valeur qu'à la validation (blur / Entrée).
 * Évite un appel server action (rate-limit 30/min) à chaque frappe en mode live.
 */
function DraftInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  maxLength = 40,
  className,
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  maxLength?: number;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    const clean = draft.slice(0, maxLength);
    if (clean !== value) onCommit(clean);
  };
  return (
    <input
      type="text"
      value={draft}
      aria-label={ariaLabel}
      placeholder={placeholder}
      maxLength={maxLength}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.stopPropagation();
          setDraft(value);
        }
      }}
      className={className}
    />
  );
}

export function RaidOverlayClient({
  initialRaidSlug = "gigalodon",
  pinned = false,
  onClose,
}: RaidOverlayClientProps) {
  const win = useRaidOverlayStore((s) => s.win);
  const payload = useRaidOverlayStore((s) => s.payload);
  const storeSetRaid = useRaidOverlayStore((s) => s.setRaid);
  const storeSetActiveStep = useRaidOverlayStore((s) => s.setActiveStep);
  // Page autonome /overlay/raid/[slug] : pas de payload store → état local pour naviguer.
  const [localRaidSlug, setLocalRaidSlug] = useState<RaidSlug | null>(null);
  const [localStepIdx, setLocalStepIdx] = useState(0);
  const activeStepIdx = payload?.activeStepIndex ?? localStepIdx;
  const setActiveStep = (idx: number) => {
    if (payload) storeSetActiveStep(idx);
    else setLocalStepIdx(Math.max(0, idx));
  };
  const storeExecrabeShapes = useRaidOverlayStore((s) => s.execrabeShapes);
  const setExecrabeShape = useRaidOverlayStore((s) => s.setExecrabeShape);
  const clearExecrabeShapes = useRaidOverlayStore((s) => s.clearExecrabeShapes);
  const storePinceHolder = useRaidOverlayStore((s) => s.pinceHolder);
  const setStorePinceHolder = useRaidOverlayStore((s) => s.setPinceHolder);
  const storeJardinHp = useRaidOverlayStore((s) => s.jardinHp);
  const setStoreJardinHp = useRaidOverlayStore((s) => s.setJardinHp);
  const storeLightStartedAtMs = useRaidOverlayStore((s) => s.lightStartedAtMs);
  const setStoreLightStartedAtMs = useRaidOverlayStore((s) => s.setLightStartedAtMs);
  const hydrateStore = useRaidOverlayStore((s) => s.hydrate);

  const currentRaidSlug = payload?.raidSlug ?? localRaidSlug ?? initialRaidSlug;
  const raidBlock = currentRaidSlug === "jardin-eternel" ? "emeraude" : "cauchemar";
  const { locale, setLocale } = useI18n();
  const isEn = locale === "en";
  const raid = getLocalizedRaidData(currentRaidSlug, locale);
  const currentStep: RaidStep | undefined = raid.steps[activeStepIdx] || raid.steps[0];
  const hasSalts = Boolean(raid.saltLocations && raid.saltLocations.length > 0);

  const [isRaidMenuOpen, setIsRaidMenuOpen] = useState(false);
  const raidDropdownRef = useRef<HTMLDivElement>(null);

  const execrabeForms = useMemo(() => getExecrabeForms(isEn), [isEn]);
  const lightScale = useMemo(() => getLightScale(isEn), [isEn]);

  // Navigation simplifiée : 3 onglets primaires (Trame / Équipe / Rappel)
  const [mainView, setMainView] = useState<"step" | "safe_travel" | "light" | "burst" | "bestiaire" | "objectifs">("step");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [zoomedImage, setZoomedImage] = useState<{ src: string; title: string } | null>(null);
  const [imageCollapsed, setImageCollapsed] = useState(true);
  // Mini-toast PiP inline (ne passe pas par Sonner du dashboard parent)
  const [pipToast, setPipToast] = useState<string | null>(null);
  const pipToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sous-onglet pour Trajets Safe
  const [activeTravelRouteId, setActiveTravelRouteId] = useState<string>(
    raid.safeRoutes?.[0]?.id || "remontee-execrabe"
  );
  const [travelSubTab, setTravelSubTab] = useState<"routes" | "salts">("routes");

  // Lot 2 — session live (chrono serveur + étape du lead + objectifs).
  const liveEventId = payload?.eventId ?? null;
  const liveGuildId = payload?.guildId ?? null;
  const [liveSession, setLiveSession] = useState<RaidLiveSessionView | null>(null);
  const [liveNow, setLiveNow] = useState(() => Date.now());

  // Lot 5/6 — état coopératif Redis TTL 6h (live) avec repli localStorage (public/solo).
  const [coopState, setCoopState] = useState<RaidCoopState | null>(null);
  const jardinHp = liveEventId && coopState ? coopState.jardinHp : storeJardinHp;
  const pinceHolder = liveEventId && coopState ? coopState.pinceHolder : storePinceHolder;
  const lightStartedAtMs = liveEventId && coopState ? coopState.lightStartedAtMs : storeLightStartedAtMs;
  const execrabeShapes = liveEventId && coopState ? coopState.execrabeShapes : storeExecrabeShapes;

  // Coche locale des étapes (persistée par raid, jamais perdue au F5).
  const [doneStepsByRaid, setDoneStepsByRaid] = useState<Record<string, number[]>>({});
  const [doneStepsHydrated, setDoneStepsHydrated] = useState(false);

  const fetchCoopState = async () => {
    if (!liveEventId || !liveGuildId) return;
    try {
      const res = await getRaidCoopState(liveGuildId, liveEventId);
      if (res.success && res.data) {
        setCoopState(res.data);
      }
    } catch {
      // Fail-soft : le state local reste utilisable.
    }
  };

  const patchCoopState = async (patch: RaidCoopPatch) => {
    if (patch.jardinHp !== undefined) setStoreJardinHp(patch.jardinHp);
    if (patch.pinceHolder !== undefined) setStorePinceHolder(patch.pinceHolder);
    if (patch.lightStartedAtMs !== undefined) setStoreLightStartedAtMs(patch.lightStartedAtMs);
    if (patch.execrabeShapes !== undefined) {
      patch.execrabeShapes.forEach((v, idx) => setExecrabeShape(idx, v));
    }
    if (!liveEventId || !liveGuildId) return;
    // Mise à jour optimiste de l'affichage live, puis confirmation serveur.
    setCoopState((prev) => mergeRaidCoopState(prev ?? defaultRaidCoopState(), patch));
    try {
      const res = await updateRaidCoopState(liveGuildId, { eventId: liveEventId, ...patch });
      if (res.success && res.data) {
        setCoopState(res.data);
      } else {
        if (res.error) showToast(`✕ ${res.error}`);
        void fetchCoopState();
      }
    } catch {
      showToast(isEn ? "✕ Cooperative update failed" : "✕ Échec de la mise à jour coopérative");
      void fetchCoopState();
    }
  };

  // Hydratation client-only du store + de la coche locale (zéro mismatch SSR).
  useEffect(() => {
    hydrateStore();
  }, [hydrateStore]);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem("sigilos:raid:done-steps:v1") : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        setDoneStepsByRaid({
          gigalodon: normalizeDoneSteps(parsed?.gigalodon),
          "jardin-eternel": normalizeDoneSteps(parsed?.["jardin-eternel"]),
        });
      }
    } catch {
      // stockage indisponible
    }
    setDoneStepsHydrated(true);
  }, []);

  useEffect(() => {
    if (!doneStepsHydrated || typeof window === "undefined") return;
    try {
      window.localStorage.setItem("sigilos:raid:done-steps:v1", JSON.stringify(doneStepsByRaid));
    } catch {
      // stockage indisponible
    }
  }, [doneStepsByRaid, doneStepsHydrated]);

  const prevObjectivesRef = useRef<RaidLiveObjective[]>([]);

  const showToast = (msg: string, durationMs = 3500) => {
    if (pipToastTimerRef.current) clearTimeout(pipToastTimerRef.current);
    setPipToast(msg);
    pipToastTimerRef.current = setTimeout(() => setPipToast(null), durationMs);
  };

  const fetchLiveSession = async () => {
    if (!liveEventId || !liveGuildId) return;
    try {
      const res = await getRaidLiveSession(liveGuildId, liveEventId);
      if (res.success && res.data) {
        // Alerte toast temps réel pour tous les membres ayant l'overlay ouvert lorsqu'un objectif est validé
        const newlyDone = ((res.data.objectives ?? []) as RaidLiveObjective[]).filter(
          (curr: RaidLiveObjective) => curr.done && !prevObjectivesRef.current.some((prev: RaidLiveObjective) => prev.id === curr.id && prev.done)
        );
        if (newlyDone.length > 0 && prevObjectivesRef.current.length > 0) {
          const last = newlyDone[newlyDone.length - 1];
          const ptsTxt = last.points > 0 ? ` (+${last.points.toLocaleString(isEn ? "en-US" : "fr-FR")} pts)` : "";
          showToast(`✓ ${isEn ? "Objective cleared: " : "Objectif validé : "}${last.label}${ptsTxt}`);
        }
        prevObjectivesRef.current = res.data.objectives ?? [];
        setLiveSession(res.data);
      } else if (res.success) {
        setLiveSession(null);
      }
    } catch {
      // Fail-soft : l'overlay statique reste affiché.
    }
  };

  const handleToggleObjective = async (objectiveId: string, currentDone: boolean) => {
    if (!liveGuildId || !liveEventId || !liveSession?.isLead) return;
    try {
      const res = await setRaidLiveObjective(liveGuildId, {
        eventId: liveEventId,
        objectiveId,
        done: !currentDone,
      });
      if (res.success && res.data) {
        setLiveSession(res.data);
      } else if (res.error) {
        showToast(`✕ ${res.error}`);
      }
    } catch {
      showToast("✕ Erreur de mise à jour");
    }
  };

  useEffect(() => {
    setLiveSession(null);
    setCoopState(null);
    if (!liveEventId || !liveGuildId) return;
    void fetchLiveSession();
    void fetchCoopState();
    const id = window.setInterval(() => {
      void fetchLiveSession();
      void fetchCoopState();
    }, 15_000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveEventId, liveGuildId]);

  const { presence: livePresence } = useRaidLive({
    guildId: liveGuildId,
    eventId: liveEventId,
    onUpdate: () => {
      void fetchLiveSession();
      void fetchCoopState();
    },
  });

  // Le lead fait avancer l'étape : tous les overlays suivent.
  useEffect(() => {
    if (!liveSession || liveSession.status !== "LIVE") return;
    const idx = liveSession.currentStepIndex;
    if (Number.isInteger(idx) && idx >= 0 && idx < raid.steps.length && idx !== activeStepIdx) {
      setActiveStep(idx);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveSession?.currentStepIndex, liveSession?.status]);

  const liveTickActive = Boolean(liveSession && liveSession.status === "LIVE");
  const lightExpiresAtMs = lightStartedAtMs ? lightStartedAtMs + 2 * 60 * 1000 : null;
  const lightActive = Boolean(lightExpiresAtMs && lightExpiresAtMs > liveNow);

  // Horloge du chrono (1 s) quand une session live OU le timer lumière tourne encore.
  useEffect(() => {
    if (!liveTickActive && !lightActive) return;
    const id = window.setInterval(() => setLiveNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [liveTickActive, lightActive]);

  // L'image de salle se replie par défaut à chaque changement d'étape ou de raid.
  useEffect(() => {
    setImageCollapsed(true);
  }, [activeStepIdx, currentRaidSlug]);

  // Si la session live se termine, on retombe sur la vue Équipe (Boss & Compo).
  useEffect(() => {
    if (!liveSession && mainView === "objectifs") setMainView("burst");
  }, [liveSession, mainView]);

  const liveAlert = liveSession
    ? liveAlertLevelForRaid(new Date(liveSession.startedAt).getTime(), liveSession.raidType || currentRaidSlug, liveNow)
    : "ok";
  const lightRemaining = lightExpiresAtMs ? formatLiveRemaining(lightExpiresAtMs, liveNow) : null;
  const inlineEnigmaTab: JardinsEnigmaTab | null =
    currentRaidSlug === "jardin-eternel" ? enigmaTabForJardinStep(currentStep?.id) : null;
  const chestRouteId = chestRouteIdForStep(currentRaidSlug, currentStep?.id);
  const stepBestiaryEntry = currentStep?.monsterSlug
    ? (RAID_BESTIARY[currentRaidSlug] ?? []).find((entry) => entry.slug === currentStep.monsterSlug)
    : undefined;
  const showAutowin = currentRaidSlug === "jardin-eternel" && currentStep?.id === "sanctuaire-step-7";
  const autowinRules = showAutowin
    ? (raid.burstOpti?.rules ?? []).filter(matchesAutowinRule)
    : [];
  const autowinClasses = showAutowin
    ? (raid.burstOpti?.classes ?? []).filter((cls) => /autowin/i.test(cls.category))
    : [];
  const liveRemaining = liveSession ? formatLiveRemaining(new Date(liveSession.endsAt).getTime(), liveNow) : "";
  const liveObjectives: RaidLiveObjective[] = useMemo(
    () => liveSession?.objectives ?? [],
    [liveSession?.objectives]
  );
  const maxLiveScore = useMemo(
    () => liveObjectives.reduce((acc, o) => acc + (o.points || 0), 0),
    [liveObjectives]
  );
  const doneObjectivesCount = useMemo(
    () => liveObjectives.filter((o) => o.done).length,
    [liveObjectives]
  );
  const doneStepSet = useMemo(
    () => new Set(doneStepsByRaid[currentRaidSlug] ?? []),
    [doneStepsByRaid, currentRaidSlug]
  );
  const followLiveLead = Boolean(liveSession && liveSession.status === "LIVE" && !liveSession.isLead);
  const progressPct = Math.min(100, Math.max(0, ((activeStepIdx + 1) / Math.max(1, raid.steps.length)) * 100));

  // Mini-guide (tour) de l'overlay : rejouable et mémorisable
  const [isTourOpen, setIsTourOpen] = useState(false);
  const [tourStep, setTourStep] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        const seen = localStorage.getItem("sigilos_raid_overlay_tour_completed");
        if (!seen) {
          setIsTourOpen(true);
        }
      } catch {
        // ignore
      }
    }
  }, []);

  const closeTour = () => {
    setIsTourOpen(false);
    try {
      localStorage.setItem("sigilos_raid_overlay_tour_completed", "true");
    } catch {
      // ignore
    }
  };

  const tourSteps = [
    {
      title: isEn ? "Welcome to Raid Overlay" : "Bienvenue sur l'Overlay de Raid",
      desc: isEn
        ? "Your real-time tactical assistant for Dofus raids. Designed to remain floating above your game (Document PiP) without interfering with your windows."
        : "Votre copilote tactique en direct pour les raids Dofus. Conçu pour flotter au-dessus de votre jeu (Document PiP) sans altérer vos fenêtres.",
      icon: "🎯",
    },
    {
      title: isEn ? "Rooms & Travel Coordinates" : "Salles & Coordonnées /travel",
      desc: isEn
        ? "Follow the raid floor by floor. Click on any coordinate to copy the /travel command straight into your Dofus game chat, with boss positioning and safe travel routes."
        : "Suivez la descente étage par étage. Cliquez sur n'importe quelle coordonnée pour copier la commande /travel directement dans votre chat de jeu Dofus, avec plans et chemins sûrs.",
      icon: "🗺️",
    },
    {
      title: isEn ? "Live Session & Objectives" : "Session Live & Objectifs",
      desc: isEn
        ? "When started by the captain, the server timer (60 min Gigalodon / 120 min Sanctuary) and step progress sync in real time. The captain checks objectives; the shared tools (HP, Claw, forms, puzzle solvers) sync for everyone."
        : "Quand le raid est lancé par le capitaine, le compte à rebours serveur (60 min Gigalodon / 120 min Sanctuaire), l'étape suivie et les outils partagés (PV, Pince, formes, solveurs d'énigmes) sont synchronisés en direct. Le capitaine valide les objectifs avec calcul du score et alertes instantanées.",
      icon: "⚡",
    },
    {
      title: isEn ? "Bestiary & Burst Tactics" : "Bestiaire & Optimisation Burst",
      desc: isEn
        ? "Browse monster sheets with official Dofus stats and spells. Open the Burst tab to see optimal class compositions and weapon setups to crush the Gigalodon."
        : "Consultez les fiches des monstres avec stats et sorts officiels. Ouvrez l'onglet Burst pour retrouver les compos optimisées et maximiser votre score sur le Gigalodon.",
      icon: "⚔️",
    },
  ];

  // Lot 5 — modale bestiaire (onglet + boss cliquables des étapes).
  const [bestiarySlug, setBestiarySlug] = useState<string | null>(null);
  const [bestiaryEntry, setBestiaryEntry] = useState<RaidBestiaryEntryView | null>(null);
  const [bestiaryLoading, setBestiaryLoading] = useState(false);
  const [bestiaryConditions, setBestiaryConditions] = useState<Record<number, string[]>>({});
  const [bestiarySummons, setBestiarySummons] = useState<Record<number, string>>({});

  useEffect(() => {
    setBestiaryEntry(null);
    setBestiaryConditions({});
    setBestiarySummons({});
    if (!bestiarySlug) {
      setBestiaryLoading(false);
      return;
    }
    let cancelled = false;
    setBestiaryLoading(true);
    getRaidBestiaryEntry(bestiarySlug)
      .then((res) => {
        if (cancelled || !res.success || !res.data) return;
        setBestiaryEntry(res.data);
        const entry = res.data;
        getMonsterSpellLevels(entry.monsterId)
          .then((lv) => {
            if (cancelled || !lv.success || !lv.data) return;
            const conds: Record<number, string[]> = {};
            for (const s of lv.data.spells) {
              if (s.conditions.length > 0) conds[s.spellId] = s.conditions;
            }
            setBestiaryConditions(conds);
          })
          .catch(() => {});
        const ids = entry.spells
          .flatMap((s) => s.effects)
          .map((label) => parseInvocationId(String(label)))
          .filter((n): n is number => n !== null);
        if (ids.length > 0) {
          resolveMonsterNames(ids)
            .then((rn) => {
              if (!cancelled && rn.success && rn.data) setBestiarySummons(rn.data);
            })
            .catch(() => {});
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setBestiaryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bestiarySlug]);

  // Synchronisation stricte de l'état selon le raid actif (aucun reliquat d'onglets ou de sous-onglets)
  useEffect(() => {
    if (raid.safeRoutes?.[0]?.id) {
      setActiveTravelRouteId(raid.safeRoutes[0].id);
    }
    setTravelSubTab("routes");
  }, [currentRaidSlug, raid]);

  useEffect(() => {
    if (currentRaidSlug === "jardin-eternel" && (mainView === "light" || mainView === "bestiaire")) {
      setMainView("step");
    }
  }, [currentRaidSlug, mainView]);

  const floorNavRef = useRef<HTMLDivElement | null>(null);

  // Défilement horizontal à la molette
  const handleHorizontalWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.deltaY !== 0) {
      e.currentTarget.scrollLeft += e.deltaY;
    }
  };

  // Centrage auto de l'étage actif
  useEffect(() => {
    if (mainView === "step" && floorNavRef.current) {
      const activeEl = floorNavRef.current.querySelector<HTMLButtonElement>(`[data-step-idx="${activeStepIdx}"]`);
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    }
  }, [activeStepIdx, mainView]);

  const handleCopy = async (
    rawText: string,
    key: string,
    _label = "Position copiée !",
    e?: React.MouseEvent | React.SyntheticEvent
  ) => {
    const travelCmd = formatTravelCommand(rawText);
    const targetDoc =
      (e?.currentTarget as HTMLElement | undefined)?.ownerDocument ||
      win?.document ||
      (typeof document !== "undefined" ? document : undefined);

    const ok = await copyToClipboard(travelCmd, targetDoc);

    // Afficher le mini-toast dans le PiP (pas Sonner du dashboard)
    if (pipToastTimerRef.current) clearTimeout(pipToastTimerRef.current);
    if (!ok) {
      setPipToast(`✕ Erreur : impossible de copier`);
    } else {
      setPipToast(`✓ ${travelCmd}`);
      setCopiedKey(key);
      pipToastTimerRef.current = setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    }
    pipToastTimerRef.current = setTimeout(() => setPipToast(null), 1800);
  };

  const handleToggleShape = (shapeId: string) => {
    const next = [...execrabeShapes];
    const existingIdx = next.indexOf(shapeId);
    if (existingIdx !== -1) {
      next[existingIdx] = "";
    } else {
      const firstEmpty = next.findIndex((s) => !s);
      if (firstEmpty === -1) return;
      next[firstEmpty] = shapeId;
    }
    void patchCoopState({ execrabeShapes: next });
  };

  const handleClearExecrabeShapes = () => {
    clearExecrabeShapes();
    void patchCoopState({ execrabeShapes: ["", "", "", ""] });
  };

  // Le lead fait avancer la session live (tous les overlays suivent) ; sinon navigation locale.
  const goToStep = async (idx: number) => {
    const clamped = Math.max(0, Math.min(raid.steps.length - 1, idx));
    if (clamped === activeStepIdx || followLiveLead) return;
    if (liveSession && liveSession.status === "LIVE" && liveEventId && liveGuildId) {
      try {
        const res = await setRaidLiveStep(liveGuildId, { eventId: liveEventId, stepIndex: clamped });
        if (res.success && res.data) setLiveSession(res.data);
        else if (res.error) showToast(`✕ ${res.error}`);
      } catch {
        showToast(isEn ? "✕ Update failed" : "✕ Erreur de mise à jour");
      }
      return;
    }
    setActiveStep(clamped);
  };

  const handleToggleStepDone = (stepIndex: number) => {
    setDoneStepsByRaid((prev) => ({
      ...prev,
      [currentRaidSlug]: toggleStepDone(prev[currentRaidSlug] ?? [], stepIndex, raid.steps.length),
    }));
  };

  const openSafeRoute = (routeId: string) => {
    setTravelSubTab("routes");
    setActiveTravelRouteId(routeId);
    setMainView("safe_travel");
  };

  const switchRaid = (slug: RaidSlug) => {
    if (liveSession?.status === "LIVE" && slug !== currentRaidSlug) {
      showToast(isEn ? "✕ Live session in progress — raid switch locked" : "✕ Session live en cours — changement de raid verrouillé");
      setIsRaidMenuOpen(false);
      return;
    }
    if (payload) {
      storeSetRaid(slug);
    } else {
      setLocalRaidSlug(slug);
      setLocalStepIdx(0);
    }
    setMainView("step");
    setIsRaidMenuOpen(false);
  };

  // Fermeture du menu de sélection de raid en cliquant en dehors
  useEffect(() => {
    if (!isRaidMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (raidDropdownRef.current && !raidDropdownRef.current.contains(e.target as Node)) {
        setIsRaidMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isRaidMenuOpen]);

  // Raccourci clavier Escape pour fermer le menu de raid, le zoom d'image ou l'overlay
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        if (isRaidMenuOpen) {
          setIsRaidMenuOpen(false);
        } else if (zoomedImage) {
          setZoomedImage(null);
        } else if (bestiarySlug) {
          setBestiarySlug(null);
        } else if (onClose) {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isRaidMenuOpen, zoomedImage, bestiarySlug, onClose]);

  return (
    <div
      data-da="wakfu"
      data-theme="dark"
      data-block={raidBlock}
      data-quality="low"
      className="rush-overlay w-full h-full min-h-dvh bg-background text-foreground flex flex-col font-sans select-none overflow-hidden isolate text-[12px]"
    >
      {/* ── 1. HEADER HUD DISCRET (Pas de double bouton fermer avec le PiP) ── */}
      <header className="h-9 shrink-0 px-3 bg-surface border-b border-border-strong flex items-center justify-between z-30 relative">
        {/* Dropdown choix de raid stylisé */}
        <div className="relative min-w-0" ref={raidDropdownRef}>
          <button
            type="button"
            onClick={() => setIsRaidMenuOpen((prev) => !prev)}
            className="flex min-w-0 items-center gap-1.5 px-2 py-1 -ml-1 rounded hover:bg-elevated text-foreground transition-colors cursor-pointer group"
            aria-expanded={isRaidMenuOpen}
            aria-label={isEn ? "Select raid" : "Sélectionner le raid"}
          >
            <span
              className={cn(
                "w-1.5 h-1.5 rounded-full shrink-0 transition-colors",
                currentRaidSlug === "jardin-eternel" ? "bg-success" : "bg-info"
              )}
            />
            <span className="min-w-0 text-xs font-semibold tracking-tight text-foreground group-hover:text-[var(--da-acc-ink)] transition-colors truncate">
              {currentRaidSlug === "gigalodon"
                ? (isEn ? "The Gigalodon Abyss" : "Gouffre Gigalodon")
                : (isEn ? "Eternal Gardens Sanctuary" : "Jardin Éternel")}
            </span>
            <ChevronDown
              size={12}
              className={cn(
                "text-muted-foreground/80 group-hover:text-foreground/70 transition-transform duration-150",
                isRaidMenuOpen && "rotate-180 text-[var(--da-acc-ink)]"
              )}
            />
          </button>

          {isRaidMenuOpen && (
            <div className="absolute top-full left-0 mt-1 w-56 rounded-md border border-border bg-elevated p-1 z-50 animate-in fade-in zoom-in-95 duration-100">
              <div className="px-2 py-1 text-[9px] uppercase tracking-wider text-muted-foreground/80 font-semibold">
                {isEn ? "Select Raid" : "Choisir un raid"}
              </div>
              {[
                {
                  id: "gigalodon" as RaidSlug,
                  title: isEn ? "The Gigalodon Abyss" : "Gouffre Gigalodon",
                  subtitle: isEn ? "12 Players · 6 Floors" : "12 Joueurs · 6 Étages",
                  color: "bg-info",
                },
                {
                  id: "jardin-eternel" as RaidSlug,
                  title: isEn ? "Eternal Gardens Sanctuary" : "Jardin Éternel",
                  subtitle: isEn ? "16 Players · 4 Wings" : "16 Joueurs · 4 Ailes",
                  color: "bg-success",
                },
              ].map((r) => {
                const isSelected = currentRaidSlug === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => switchRaid(r.id)}
                    className={cn(
                      "w-full px-2 py-1.5 rounded text-left flex items-center justify-between transition-colors cursor-pointer",
                      isSelected
                        ? "bg-elevated text-foreground font-medium"
                        : "text-foreground/70 hover:text-foreground hover:bg-elevated/60"
                    )}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", r.color)} />
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium truncate leading-tight">{r.title}</p>
                        <p className="text-xs text-muted-foreground/80 truncate leading-tight mt-0.5">{r.subtitle}</p>
                      </div>
                    </div>
                    {isSelected && <Check size={12} className="text-[var(--da-acc-ink)] shrink-0 ml-1" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Boutons actions droite : Switch langue, Tour guide & Guide */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTourStep(0);
              setIsTourOpen(true);
            }}
            title={isEn ? "Overlay guide" : "Mini-guide de l'overlay"}
            aria-label={isEn ? "Open overlay guide" : "Ouvrir le mini-guide de l'overlay"}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors cursor-pointer"
          >
            <HelpCircle size={14} />
          </button>
          <button
            type="button"
            onClick={() => setLocale(isEn ? "fr" : "en")}
            title={isEn ? "Passer en Français" : "Switch to English"}
            className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-foreground/70 hover:text-foreground hover:bg-elevated/60 border border-border transition-colors flex items-center gap-1 cursor-pointer"
          >
            <Languages size={10} className="text-muted-foreground/80" />
            <span>{isEn ? "EN" : "FR"}</span>
          </button>
          <a
            href={raid.guideUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={isEn ? "Open full guide" : "Ouvrir le guide complet"}
            className="p-1 rounded text-muted-foreground/80 hover:text-foreground hover:bg-elevated/60 transition-colors"
          >
            <FileText size={12} />
          </a>
        </div>
      </header>

      {!pinned && <OverlayPinNotice />}

      {/* ── LOT 2 : BANDEAU SESSION LIVE (chrono serveur + étape + score) ── */}
      {liveSession && (
        <div
          className={cn(
            "shrink-0 px-3 py-1.5 border-b border-border flex items-center gap-2 text-[11px]",
            liveSession.status !== "LIVE" || liveAlert === "ended"
              ? "bg-elevated/50 text-muted-foreground"
              : liveAlert === "alert45"
              ? "bg-danger/15 text-danger"
              : liveAlert === "warn30" || liveAlert === "warn15"
              ? "bg-warning/10 text-warning"
              : "bg-success/10 text-success"
          )}
        >
          <span
            className={cn(
              "w-1.5 h-1.5 rounded-full shrink-0",
              liveSession.status !== "LIVE" || liveAlert === "ended"
                ? "bg-muted-foreground/40"
                : liveAlert === "alert45"
                ? "bg-danger animate-pulse"
                : "bg-success animate-pulse"
            )}
          />
          {liveSession.status !== "LIVE" || liveAlert === "ended" ? (
            <span className="font-semibold">{isEn ? "Live session over" : "Session live terminée"}</span>
          ) : (
            <>
              <span className="font-mono font-bold tabular-nums" title={isEn ? "Time left to start the final fight" : "Temps restant pour lancer le combat final"}>
                {liveRemaining}
              </span>
              <span className="text-muted-foreground/60">·</span>
              <button
                type="button"
                onClick={() => setMainView("objectifs")}
                className="font-bold tabular-nums hover:text-foreground transition-colors cursor-pointer"
                title={isEn ? "View objectives" : "Voir les objectifs"}
              >
                {(liveSession.score ?? 0).toLocaleString(isEn ? "en-US" : "fr-FR")}
                {maxLiveScore > 0 ? ` / ${maxLiveScore.toLocaleString(isEn ? "en-US" : "fr-FR")}` : ""} pts
              </button>
              <button
                type="button"
                onClick={() => setMainView("objectifs")}
                className="px-1.5 py-0.5 rounded bg-elevated hover:bg-accent/20 text-xs font-semibold text-[var(--da-acc-ink)] transition-colors cursor-pointer"
                title={isEn ? "View objectives list" : "Afficher la liste des objectifs"}
              >
                🎯 {doneObjectivesCount}/{liveObjectives.length}
              </button>
              {livePresence.length > 0 && (
                <>
                  <span className="text-muted-foreground/60">·</span>
                  <span className="text-muted-foreground">
                    {livePresence.length} {isEn ? "here" : "ici"}
                  </span>
                </>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setMainView("step")}
            className="ml-auto text-[10px] text-muted-foreground hover:text-foreground underline underline-offset-2 decoration-dotted"
          >
            {raid.steps[liveSession.currentStepIndex]?.floor ?? ""}
          </button>
        </div>
      )}

      {/* ── 2. NAVIGATION ÉPURÉE : 3 ONGLETS (Trame · Équipe · Rappel) ── */}
      <nav
        aria-label={isEn ? "Overlay sections" : "Sections de l'overlay"}
        className="flex items-center justify-between gap-2 shrink-0 bg-surface border-b border-border-strong px-3 text-xs"
      >
        {(
          [
            { id: "step", label: isEn ? "Run" : "Trame", active: mainView === "step" },
            { id: "burst", label: isEn ? "Squad" : "Équipe", active: mainView === "burst" || mainView === "objectifs" },
            { id: "safe_travel", label: isEn ? "Ref" : "Rappel", active: mainView === "safe_travel" || mainView === "light" || mainView === "bestiaire" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMainView(tab.id)}
            className={cn(
              "flex-1 py-2 px-2 text-center transition-colors border-b-2 font-semibold cursor-pointer",
              tab.active
                ? "text-[var(--da-acc-ink)] border-[var(--da-acc2)]"
                : "text-muted-foreground border-transparent hover:text-foreground"
            )}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* ── 2b. BARRE COOPÉRATIVE COMPACTE (20 PV Jardin / Porte-pince & Lumière Gigalodon) ── */}
      <div className="shrink-0 bg-elevated border-b border-border px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] flex-wrap">
        {currentRaidSlug === "jardin-eternel" ? (
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 font-semibold text-muted-foreground">
              <img src="/assets/dofus/stats/pv.png" alt="" className="h-3 w-3 object-contain" />
              {isEn ? "Raid HP" : "PV Raid"}
            </span>
            <button
              type="button"
              onClick={() => void patchCoopState({ jardinHp: Math.max(0, jardinHp - 1) })}
              className="px-1.5 py-0.5 rounded border border-border bg-surface text-foreground font-mono font-bold hover:border-border-strong cursor-pointer"
              aria-label={isEn ? "Remove 1 HP" : "Retirer 1 PV"}
            >
              −
            </button>
            <span
              className={cn(
                "font-mono font-bold tabular-nums px-1.5 py-0.5 rounded border",
                jardinHp <= 5
                  ? "border-danger/40 bg-danger/15 text-danger"
                  : jardinHp <= 10
                  ? "border-warning/40 bg-warning/15 text-warning"
                  : "border-border bg-surface text-foreground"
              )}
            >
              {jardinHp}/20
            </span>
            <button
              type="button"
              onClick={() => void patchCoopState({ jardinHp: Math.min(20, jardinHp + 1) })}
              className="px-1.5 py-0.5 rounded border border-border bg-surface text-foreground font-mono font-bold hover:border-border-strong cursor-pointer"
              aria-label={isEn ? "Add 1 HP" : "Ajouter 1 PV"}
            >
              +
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <label className="flex items-center gap-1.5 min-w-0">
              <span className="text-muted-foreground font-semibold shrink-0">{isEn ? "Claw:" : "Pince :"}</span>
              <DraftInput
                value={pinceHolder}
                onCommit={(next) => void patchCoopState({ pinceHolder: next })}
                ariaLabel={isEn ? "Execrabe claw holder" : "Porteur de la pince d'Exécrabe"}
                placeholder={isEn ? "Holder" : "Porteur"}
                maxLength={40}
                className="w-24 px-1.5 py-0.5 rounded border border-border bg-surface text-foreground text-[11px] focus:outline-none focus:border-[var(--da-acc2)]"
              />
            </label>
            <button
              type="button"
              onClick={() => void patchCoopState({ lightStartedAtMs: lightActive ? null : Date.now() })}
              className={cn(
                "px-2 py-0.5 rounded border font-mono text-[11px] font-semibold cursor-pointer shrink-0",
                lightActive
                  ? "border-warning/40 bg-warning/15 text-warning"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground"
              )}
              title={isEn ? "2-minute light decay timer" : "Minuteur de baisse de lumière (2 min)"}
              aria-label={isEn ? "Start or stop the 2-minute light timer" : "Lancer ou arrêter le minuteur lumière de 2 minutes"}
            >
              💡 {lightActive && lightRemaining ? lightRemaining : "2:00"}
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 shrink-0">
          {liveSession && (
            <button
              type="button"
              onClick={() => setMainView("objectifs")}
              className="px-1.5 py-0.5 rounded border border-border bg-surface text-[11px] font-mono font-semibold text-[var(--da-acc-ink)] hover:border-border-strong cursor-pointer"
            >
              {doneObjectivesCount}/{liveObjectives.length}
            </button>
          )}
          <span className="px-1.5 py-0.5 rounded border border-border bg-surface font-mono text-[10px] text-muted-foreground tabular-nums">
            {isEn ? "Step" : "Étape"} {activeStepIdx + 1}/{raid.steps.length}
          </span>
        </div>
      </div>

      {/* Barre de progression linéaire de la trame */}
      <div className="h-1 shrink-0 bg-elevated" aria-hidden="true">
        <div className="h-full bg-[var(--da-acc)] transition-all" style={{ width: `${progressPct}%` }} />
      </div>

      {/* ── 3. SÉLECTEUR D'ÉTAGES COMPACT (DÉFILEMENT MOLETTE) ── */}
      {mainView === "step" && (
        <div
          ref={floorNavRef}
          onWheel={handleHorizontalWheel}
          className="shrink-0 bg-surface border-b border-border px-2 py-1 flex items-center gap-1 overflow-x-auto scrollbar-none"
        >
          {raid.steps.map((st, idx) => {
            const isActive = idx === activeStepIdx;
            const shortLabel =
              currentRaidSlug === "jardin-eternel"
                ? st.floor
                : idx === 0
                ? "-1 Base"
                : idx === 1
                ? (isEn ? "-2 Moray" : "-2 Mureine")
                : idx === 2
                ? (isEn ? "-3 Bridge" : "-3 Pont")
                : idx === 3
                ? (isEn ? "-4 Execrabe" : "-4 Exécrabe")
                : idx === 4
                ? (isEn ? "10k Chest" : "Coffre 10k")
                : idx === 5
                ? "-5 Krak"
                : idx === 6
                ? (isEn ? "-6 Willorc" : "-6 Willorque")
                : "Gigalodon";

            const isDone = doneStepSet.has(idx);

            return (
              <button
                key={st.id}
                type="button"
                data-step-idx={idx}
                onClick={() => void goToStep(idx)}
                disabled={followLiveLead}
                title={followLiveLead ? (isEn ? "Step followed by the raid leader" : "Étape suivie par le lead du raid") : undefined}
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs shrink-0 transition-colors whitespace-nowrap cursor-pointer disabled:cursor-default",
                  isActive
                    ? "bg-[var(--da-acc)] text-[var(--da-on)] font-bold border border-[var(--da-acc2)]"
                    : isDone
                    ? "text-success border border-success/40 bg-success/10 hover:bg-success/15"
                    : "text-muted-foreground hover:text-foreground hover:bg-elevated border border-transparent"
                )}
              >
                {shortLabel}
                {isDone && <Check size={10} aria-hidden="true" />}
              </button>
            );
          })}
          {/* Coussin de fin : le dernier étage ne reste jamais coupé à mi-mot. */}
          <div className="w-3 shrink-0" aria-hidden="true" />
        </div>
      )}

      {/* ── 4. CONTENU PRINCIPAL EN LISTE CONTINUE ── */}
      <main className="flex-1 overflow-y-auto min-h-0 scrollbar-thin bg-background">
        <div className="p-3 space-y-3 min-h-full flex flex-col [&>*]:shrink-0 [&>*:last-child]:flex-1">
        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE 1 : STRATÉGIE SALLE (LISTE CONTINUE, PAS DE CARTES MULTIPLES)   */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {mainView === "step" && currentStep && (
          <div className="rounded-md border border-border-strong bg-surface p-3 flex flex-col gap-3">
            {/* En-tête : Titre & /travel */}
            <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-border">
              <div className="flex min-w-0 flex-1 items-start gap-2">
                {currentStep.monsterSlug && stepBestiaryEntry?.monsterId ? (
                  <button
                    type="button"
                    onClick={() => setBestiarySlug(currentStep.monsterSlug!)}
                    title={isEn ? "Open monster sheet" : "Ouvrir la fiche du monstre"}
                    aria-label={isEn ? `Open ${currentStep.bossName || currentStep.title} sheet` : `Ouvrir la fiche ${currentStep.bossName || currentStep.title}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border-strong bg-background/60 cursor-pointer"
                  >
                    <img
                      src={`/api/assets-dofus/monsters/${stepBestiaryEntry.monsterId}`}
                      alt={currentStep.bossName || currentStep.title}
                      className="h-full w-full object-contain"
                      loading="lazy"
                    />
                  </button>
                ) : currentStep.primaryImage ? (
                  <button
                    type="button"
                    onClick={() => setZoomedImage({ src: currentStep.primaryImage!, title: currentStep.title })}
                    title={isEn ? "Enlarge visual" : "Agrandir le visuel"}
                    aria-label={isEn ? `Enlarge visual: ${currentStep.title}` : `Agrandir le visuel : ${currentStep.title}`}
                    className="h-11 w-11 shrink-0 overflow-hidden rounded-md border border-border-strong bg-background/60 cursor-zoom-in"
                  >
                    <img
                      src={currentStep.primaryImage}
                      alt={currentStep.title}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                ) : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h2 className="text-[13px] font-semibold text-foreground">
                      {currentStep.floor} ·{" "}
                      {currentStep.monsterSlug ? (
                        <button
                          type="button"
                          onClick={() => setBestiarySlug(currentStep.monsterSlug!)}
                          className="underline decoration-dotted decoration-[var(--da-acc2)] underline-offset-2 hover:text-[var(--da-acc-ink)] transition-colors cursor-pointer"
                          title={isEn ? "Open monster sheet" : "Ouvrir la fiche du monstre"}
                        >
                          {currentStep.bossName || currentStep.title}
                        </button>
                      ) : (
                        currentStep.bossName || currentStep.title
                      )}
                    </h2>
                    {currentStep.bossHp && (
                      <span
                        className="inline-flex items-center gap-1 text-xs font-mono px-1.5 py-0.2 rounded bg-elevated/60 text-danger border border-danger/30"
                        title={currentStep.bossHp}
                      >
                        <img src="/assets/dofus/stats/pv.png" alt="" className="h-3 w-3 object-contain" />
                        {currentStep.bossHp.replace(/\s*(?:PV|HP)\s*$/i, "")}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    <TextWithCoords text={currentStep.summary} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleCopy(currentStep.coords, `travel-${currentStep.id}`)}
                className={cn(
                  "flex items-center gap-1 px-2 py-1 rounded font-mono text-xs transition-colors shrink-0 border",
                  copiedKey === `travel-${currentStep.id}`
                    ? "bg-success text-background border-success font-bold"
                    : "bg-accent/10 hover:bg-accent/20 text-[var(--da-acc-ink)] border-accent/30"
                )}
                title={isEn ? `Click to copy ${formatTravelCommand(currentStep.coords)}` : `Copier ${formatTravelCommand(currentStep.coords)}`}
              >
                {copiedKey === `travel-${currentStep.id}` ? <Check size={11} /> : <Copy size={10} />}
                <span>{copiedKey === `travel-${currentStep.id}` ? (isEn ? "Copied" : "Copié") : currentStep.coords}</span>
              </button>
            </div>

            {/* Image compacte & Vignettes secondaires */}
            {currentStep.primaryImage && (
              <div className="space-y-1.5">
                {!imageCollapsed && (
                  <button
                    type="button"
                    className="relative block w-full rounded-md overflow-hidden border border-border bg-background/60 group cursor-zoom-in text-left"
                    onClick={() => setZoomedImage({ src: currentStep.primaryImage!, title: currentStep.title })}
                    aria-label={isEn ? `Enlarge visual: ${currentStep.title}` : `Agrandir le visuel : ${currentStep.title}`}
                  >
                    <img
                      src={currentStep.primaryImage}
                      alt={currentStep.title}
                      className="w-full max-h-44 object-contain bg-background"
                    />
                    <span className="pointer-events-none absolute inset-0 bg-background/30 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <span className="px-1.5 py-0.5 rounded bg-background/80 border border-border text-[10px] text-foreground/90 flex items-center gap-1">
                        <Maximize2 size={10} /> {isEn ? "Enlarge" : "Agrandir"}
                      </span>
                    </span>
                  </button>
                )}

                <div className="flex items-center justify-between gap-1 flex-wrap text-xs">
                  <div className="flex items-center gap-1 flex-wrap">
                    {currentStep.secondaryImages?.map((img, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setZoomedImage({ src: img.src, title: img.label })}
                        title={img.label}
                        className="flex max-w-full items-center gap-1.5 rounded border border-border bg-elevated/40 py-0.5 pl-0.5 pr-1.5 text-[10px] text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground cursor-zoom-in"
                      >
                        <img
                          src={img.src}
                          alt={img.label}
                          className="h-7 w-10 shrink-0 rounded object-cover"
                          loading="lazy"
                        />
                        <span className="max-w-[8.5rem] truncate">{img.label}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    aria-expanded={!imageCollapsed}
                    onClick={() => setImageCollapsed((prev) => !prev)}
                    className="text-[10px] text-muted-foreground/80 hover:text-foreground/70 flex items-center gap-0.5 ml-auto cursor-pointer"
                  >
                    {imageCollapsed ? (
                      <>
                        <ChevronDown size={11} /> {isEn ? "Show visual" : "Voir visuel"}
                      </>
                    ) : (
                      <>
                        <ChevronUp size={11} /> {isEn ? "Hide visual" : "Masquer visuel"}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Outil énigme intégré directement dans les Ailes 1 à 4 (Jardin Éternel) */}
            {currentRaidSlug === "jardin-eternel" && inlineEnigmaTab && (
              <div className="pt-2 border-t border-border">
                <JardinsEnigmaTracker
                  compact
                  defaultTab={inlineEnigmaTab}
                  syncedState={liveEventId && coopState ? coopState.jardinEnigma : null}
                  onSyncedStateChange={
                    liveEventId && coopState
                      ? (next) => {
                          void patchCoopState({ jardinEnigma: next });
                        }
                      : undefined
                  }
                  onCopyTravel={(cmd) => handleCopy(cmd, `enigma-${cmd}`)}
                />
              </div>
            )}

            {/* Détails mécaniques repliables (évite la triple répétition pendant le raid) */}
            {currentStep.bullets && currentStep.bullets.length > 0 && (
              <details className="pt-1 border-t border-border">
                <summary className="cursor-pointer text-[11px] font-semibold text-muted-foreground hover:text-foreground select-none">
                  {isEn ? "Key reminders" : "Mémento détaillé"} ({currentStep.bullets.length})
                </summary>
                <ul className="mt-2 space-y-1.5 text-xs text-foreground/85">
                  {currentStep.bullets.map((bullet, idx) => (
                    <li key={idx} className="flex items-start gap-1.5 leading-snug">
                      <span className="text-muted-foreground shrink-0 select-none mt-0.5">•</span>
                      <span>
                        <TextWithCoords text={bullet} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}

            {/* Alerte critique UNIQUE si applicable */}
            {currentStep.alert && (
              <div
                className={cn(
                  "p-2 rounded border-l-2 text-[11px] leading-snug",
                  currentStep.alert.danger
                    ? "border-l-danger bg-danger/10 text-danger"
                    : "border-l-warning bg-warning/10 text-warning"
                )}
              >
                <div className="flex items-center gap-1 font-semibold mb-0.5">
                  <AlertTriangle size={11} className="shrink-0" />
                  <span>{currentStep.alert.label}</span>
                </div>
                <p className="text-foreground/70">
                  <TextWithCoords text={currentStep.alert.desc} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                </p>
              </div>
            )}

            {/* Stratégie Autowin Ret PM compacte dans le Sommet (détail replié) */}
            {showAutowin && (autowinRules.length > 0 || autowinClasses.length > 0) && (
              <div className="p-2 rounded border border-[var(--da-acc2)] bg-[var(--da-tint)]/40 space-y-1.5 text-[11px]">
                <div className="flex items-center gap-1.5 font-semibold text-[var(--da-acc-ink)]">
                  <img src="/assets/dofus/stats/pm.png" alt="" className="h-3.5 w-3.5 shrink-0 object-contain" />
                  <span>{isEn ? "Autowin strategy — MP drain" : "Stratégie Autowin — Ret PM"}</span>
                </div>
                {autowinRules[0] && (
                  <p className="leading-snug text-foreground/85">
                    <TextWithCoords text={autowinRules[0]} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                  </p>
                )}
                {autowinClasses.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {autowinClasses.map((clsItem) => {
                      const classData = getClass(clsItem.classId);
                      return (
                        <span
                          key={clsItem.classId}
                          title={clsItem.keySpells}
                          className="inline-flex items-center gap-1 rounded border border-border bg-surface/70 px-1.5 py-0.5 text-[10px] font-semibold text-foreground"
                        >
                          {classData?.icon && (
                            <img
                              src={classData.icon}
                              alt=""
                              className="h-3.5 w-3.5 shrink-0 rounded object-contain"
                              loading="lazy"
                            />
                          )}
                          {classData?.name || clsItem.classId}
                        </span>
                      );
                    })}
                  </div>
                )}
                {(autowinRules.length > 1 || autowinClasses.length > 0) && (
                  <details className="text-[10px]">
                    <summary className="cursor-pointer font-semibold text-muted-foreground hover:text-foreground select-none">
                      {isEn ? "Spell details & turn order" : "Détails des sorts & ordre d'initiative"}
                    </summary>
                    <div className="mt-1.5 space-y-1">
                      {autowinRules.slice(1).map((rule, idx) => (
                        <p key={idx} className="flex items-start gap-1.5 leading-snug text-foreground/80">
                          <span className="shrink-0 text-muted-foreground">•</span>
                          <span>
                            <TextWithCoords text={rule} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                          </span>
                        </p>
                      ))}
                      {autowinClasses.map((clsItem) => {
                        const classData = getClass(clsItem.classId);
                        return (
                          <p key={clsItem.classId} className="flex items-start gap-1.5 leading-snug text-muted-foreground">
                            <span className="shrink-0 font-semibold text-foreground whitespace-nowrap">
                              {classData?.name || clsItem.classId} :
                            </span>
                            <span>{clsItem.keySpells}</span>
                          </p>
                        );
                      })}
                    </div>
                  </details>
                )}
              </div>
            )}

            {/* Mémo Formes interactif pour Exécrabe (si -4) */}
            {currentStep.hasExecrabePad && (
              <div className="pt-2 border-t border-border space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-foreground/90">
                    {isEn ? "Execrabe 4-form sequence :" : "Ordre des 4 formes d'Exécrabe :"}
                  </span>
                  {execrabeShapes.some(Boolean) && (
                    <button
                      onClick={handleClearExecrabeShapes}
                      className="text-[10px] text-muted-foreground/80 hover:text-foreground flex items-center gap-1"
                    >
                      <RotateCcw size={10} /> Reset
                    </button>
                  )}
                </div>

                {/* Les 4 slots */}
                <div className="grid grid-cols-4 gap-1.5">
                  {[0, 1, 2, 3].map((slotIdx) => {
                    const val = execrabeShapes[slotIdx];
                    const formObj = execrabeForms.find((s) => s.id === val);
                    return (
                      <div
                        key={slotIdx}
                        className={cn(
                          "h-12 rounded border flex flex-col items-center justify-center transition-colors",
                          formObj
                            ? "bg-elevated/60 border-[var(--da-acc2)] text-foreground"
                            : "bg-background/40 border-dashed border-border text-muted-foreground/40"
                        )}
                      >
                        <span className="text-[8px] font-mono text-muted-foreground/80">#{slotIdx + 1}</span>
                        {formObj ? (
                          <div className="flex items-center gap-1 mt-0.5" style={{ color: formObj.color }}>
                            {formObj.icon}
                            <span className="text-[8.5px] font-medium">{formObj.label}</span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground/40">—</span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Sélecteurs de formes */}
                <div className="grid grid-cols-4 gap-1">
                  {execrabeForms.map((form) => {
                    const isSelected = execrabeShapes.includes(form.id);
                    return (
                      <button
                        key={form.id}
                        onClick={() => handleToggleShape(form.id)}
                        className={cn(
                          "py-1.5 px-1 rounded border text-center flex flex-col items-center transition-colors",
                          isSelected
                            ? "bg-elevated border-[var(--da-acc2)] text-foreground"
                            : "bg-elevated/40 hover:bg-elevated border-border text-foreground/70"
                        )}
                      >
                        <span style={{ color: form.color }}>{form.icon}</span>
                        <span className="text-[9px] font-medium mt-0.5">{form.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Déroulement de salle succinct avec coordonnées cliquables */}
            <div className="pt-2 border-t border-border space-y-1">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {isEn ? "Procedure" : "Déroulement"}
              </span>
              <ol className="space-y-1 text-[11px] text-foreground/80">
                {currentStep.strategy.map((st, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="text-muted-foreground font-mono text-[10px] shrink-0 mt-0.5">{i + 1}.</span>
                    <span>
                      <TextWithCoords text={st} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                    </span>
                  </li>
                ))}
              </ol>
              {(chestRouteId || currentStep.linkedRouteId) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  {chestRouteId && (
                    <button
                      type="button"
                      onClick={() => openSafeRoute(chestRouteId)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-elevated px-2 py-1 text-xs font-semibold text-foreground transition-colors hover:border-[var(--da-acc2)]"
                    >
                      <MapPin size={11} className="shrink-0 text-[var(--da-acc-ink)]" />
                      <span>{isEn ? "Chest 10k route" : "Trajet Coffre 10k"}</span>
                    </button>
                  )}
                  {(() => {
                    const linkedRoute = currentStep.linkedRouteId
                      ? raid.safeRoutes?.find((r) => r.id === currentStep.linkedRouteId)
                      : undefined;
                    if (!linkedRoute) return null;
                    return (
                      <button
                        type="button"
                        onClick={() => openSafeRoute(linkedRoute.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-border-strong bg-elevated px-2 py-1 text-xs font-semibold text-foreground transition-colors hover:border-[var(--da-acc2)]"
                      >
                        <MapPin size={11} className="shrink-0 text-[var(--da-acc-ink)]" />
                        <span>{isEn ? `View route: ${linkedRoute.title}` : `Voir le trajet : ${linkedRoute.title}`}</span>
                      </button>
                    );
                  })()}
                </div>
              )}
            </div>
            <div className="pt-2 mt-auto border-t border-border flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                aria-pressed={doneStepSet.has(activeStepIdx)}
                onClick={() => handleToggleStepDone(activeStepIdx)}
                className={cn(
                  "inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer",
                  doneStepSet.has(activeStepIdx)
                    ? "border-success/40 bg-success/15 text-success"
                    : "border-border bg-elevated text-muted-foreground hover:text-foreground"
                )}
              >
                <Check size={11} aria-hidden="true" />
                <span>
                  {doneStepSet.has(activeStepIdx)
                    ? (isEn ? "Step done" : "Étape terminée")
                    : (isEn ? "Mark done" : "Marquer terminée")}
                </span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeStepIdx <= 0 || followLiveLead}
                  onClick={() => void goToStep(activeStepIdx - 1)}
                  title={followLiveLead ? (isEn ? "Step followed by the raid leader" : "Étape suivie par le lead du raid") : undefined}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-elevated text-xs font-semibold text-foreground hover:border-border-strong disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                >
                  <ChevronLeft size={13} />
                  <span>{isEn ? "Previous" : "Précédent"}</span>
                </button>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {activeStepIdx + 1}/{raid.steps.length}
                </span>
                <button
                  type="button"
                  disabled={activeStepIdx >= raid.steps.length - 1 || followLiveLead}
                  onClick={() => void goToStep(activeStepIdx + 1)}
                  title={followLiveLead ? (isEn ? "Step followed by the raid leader" : "Étape suivie par le lead du raid") : undefined}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--da-acc2)] bg-[var(--da-acc)] text-xs font-bold text-[var(--da-on)] disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
                >
                  <span>{isEn ? "Next" : "Suivant"}</span>
                  <ChevronRight size={13} />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── RAPPEL : sous-navigation compacte (Trajets · Lumière · Bestiaire / Énigmes) ── */}
        {(mainView === "safe_travel" || mainView === "light" || mainView === "bestiaire") && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setMainView("safe_travel")}
              className={cn(
                "px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer",
                mainView === "safe_travel"
                  ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)]"
                  : "bg-surface text-muted-foreground border-border hover:text-foreground"
              )}
            >
              {isEn ? "Routes & Salts" : hasSalts ? "Trajets & Sels" : "Trajets"}
            </button>
            {currentRaidSlug === "gigalodon" && (
              <>
                <button
                  type="button"
                  onClick={() => setMainView("light")}
                  className={cn(
                    "px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer",
                    mainView === "light"
                      ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)]"
                      : "bg-surface text-muted-foreground border-border hover:text-foreground"
                  )}
                >
                  {isEn ? "Light" : "Lumière"}
                </button>
                <button
                  type="button"
                  onClick={() => setMainView("bestiaire")}
                  className={cn(
                    "px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer",
                    mainView === "bestiaire"
                      ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)]"
                      : "bg-surface text-muted-foreground border-border hover:text-foreground"
                  )}
                >
                  {isEn ? "Bestiary" : "Bestiaire"}
                </button>
              </>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE 3 : TRAJETS SÉCURISÉS & GISEMENTS DE SEL                         */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {mainView === "safe_travel" && (
          <div className="rounded-md border border-border bg-surface p-3 space-y-3">
            {/* Sous-onglets Itinéraires vs Sels (affichés UNIQUEMENT si le raid possède des gisements de sel, ex: Gigalodon) */}
            {hasSalts && (
              <div className="flex border-b border-border text-[11px]">
                <button
                  onClick={() => setTravelSubTab("routes")}
                  className={cn(
                    "pb-1.5 px-2 transition-colors border-b-2 font-medium",
                    travelSubTab === "routes"
                      ? "text-foreground border-[var(--da-acc2)]"
                      : "text-muted-foreground/80 border-transparent hover:text-foreground/70"
                  )}
                >
                  {isEn ? "Safe Routes" : "Itinéraires Safe"}
                </button>
                <button
                  onClick={() => setTravelSubTab("salts")}
                  className={cn(
                    "pb-1.5 px-2 transition-colors border-b-2 font-medium",
                    travelSubTab === "salts"
                      ? "text-foreground border-[var(--da-acc2)]"
                      : "text-muted-foreground/80 border-transparent hover:text-foreground/70"
                  )}
                >
                  {isEn ? "Salt Deposits" : "Gisements de Sel"}
                </button>
              </div>
            )}

            {(!hasSalts || travelSubTab === "routes") && (
              <div className="space-y-2.5">
                {/* Sélecteur d'itinéraire */}
                <div className="flex gap-1 overflow-x-auto pb-0.5 scrollbar-none" onWheel={handleHorizontalWheel}>
                  {raid.safeRoutes?.map((route) => {
                    const isSelected = route.id === activeTravelRouteId;
                    return (
                      <button
                        key={route.id}
                        onClick={() => setActiveTravelRouteId(route.id)}
                        className={cn(
                          "px-2 py-1 rounded text-[10px] whitespace-nowrap transition-colors border",
                          isSelected
                            ? "bg-elevated text-foreground font-medium border-border-strong"
                            : "bg-elevated/40 text-muted-foreground/80 hover:text-foreground/70 border-transparent"
                        )}
                      >
                        {route.title}
                      </button>
                    );
                  })}
                  <div className="w-3 shrink-0" aria-hidden="true" />
                </div>

                {(() => {
                  const currentRoute =
                    raid.safeRoutes?.find((r) => r.id === activeTravelRouteId) || raid.safeRoutes?.[0];
                  if (!currentRoute) return null;

                  return (
                    <div className="space-y-2">
                      <div className="pb-1 border-b border-border">
                        <h3 className="text-[12px] font-semibold text-foreground">{currentRoute.title}</h3>
                        <p className="text-xs text-muted-foreground">{currentRoute.subtitle}</p>
                      </div>

                      {currentRoute.dangerWarning && (
                        <div className="p-2 rounded border-l-2 border-l-warning bg-warning/10 text-xs text-warning">
                          <TextWithCoords text={currentRoute.dangerWarning} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                        </div>
                      )}

                      {/* Étapes en liste */}
                      <div className="space-y-1">
                        {currentRoute.steps.map((st) => (
                          <div
                            key={st.stepNum}
                            className={cn(
                              "p-2 rounded border text-[11px] space-y-1 transition-colors",
                              st.isBlockPoint
                                ? "bg-warning/5 border-warning/30 text-warning"
                                : "bg-elevated/40 border-border text-foreground/80"
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-foreground">
                                {st.stepNum}. {st.label}
                              </span>
                              {st.coords && (
                                <button
                                  onClick={() => handleCopy(st.coords!, `route-cmd-${st.stepNum}`)}
                                  className={cn(
                                    "px-1.5 py-0.5 rounded font-mono text-xs transition-colors flex items-center gap-1 border",
                                    copiedKey === `route-cmd-${st.stepNum}`
                                      ? "bg-success text-background border-success font-bold"
                                      : "bg-elevated/60 hover:bg-elevated text-foreground/80 border-border"
                                  )}
                                  title={isEn ? `Click to copy ${formatTravelCommand(st.coords)}` : `Copier ${formatTravelCommand(st.coords)}`}
                                >
                                  {copiedKey === `route-cmd-${st.stepNum}` ? (
                                    <Check size={9} />
                                  ) : (
                                    <Copy size={9} />
                                  )}
                                  <span>{copiedKey === `route-cmd-${st.stepNum}` ? (isEn ? "Copied" : "Copié") : st.coords}</span>
                                </button>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground">
                              <TextWithCoords text={st.action} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                            </p>
                            {st.warning && (
                              <p className="text-[10px] text-warning font-mono">
                                <TextWithCoords text={st.warning} onCopy={handleCopy} copiedKey={copiedKey} isEn={isEn} />
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Sous-onglet : Gisements de Sel */}
            {hasSalts && travelSubTab === "salts" && (
              <div className="space-y-2">
                <p className="text-xs text-muted-foreground">
                  {isEn
                    ? "Click on a position to copy the /travel x,y command :"
                    : "Cliquez sur une position pour copier la commande /travel x,y :"}
                </p>

                <div className="space-y-1.5">
                  {raid.saltLocations?.map((loc) => (
                    <div
                      key={loc.floor}
                      className="p-2 rounded border border-border bg-elevated/40 space-y-1.5 text-[11px]"
                    >
                      <div className="font-semibold text-foreground">
                        {loc.floor} · {loc.zoneName}
                      </div>

                      <div className="flex items-center gap-1 flex-wrap text-[10px]">
                        <span className="text-muted-foreground/80">{isEn ? "Luminomachine:" : "Luminomachine :"}</span>
                        {loc.luminomachines.map((lum, idx) => {
                          const key = `lum-${loc.floor}-${idx}`;
                          const isCopied = copiedKey === key;
                          const cmd = formatTravelCommand(lum.coords || lum.command);
                          return (
                            <button
                              key={idx}
                              onClick={() => handleCopy(cmd, key)}
                              className={cn(
                                "px-1.5 py-0.5 rounded font-mono border transition-colors flex items-center gap-1",
                                isCopied
                                  ? "bg-success text-background border-success font-bold"
                                  : "bg-elevated/60 hover:bg-elevated text-foreground/80 border-border"
                              )}
                              title={isEn ? `Copy ${cmd}` : `Copier ${cmd}`}
                            >
                              <Flame size={9} className={isCopied ? "text-background" : "text-warning"} />
                              <span>{isCopied ? (isEn ? "Copied" : "Copié") : lum.coords}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1 flex-wrap text-[10px]">
                        <span className="text-muted-foreground/80">{isEn ? "Salts:" : "Sels :"}</span>
                        {loc.salts.map((s, idx) => {
                          const key = `salt-${loc.floor}-${idx}`;
                          const isCopied = copiedKey === key;
                          const cmd = formatTravelCommand(s.coords || s.command);
                          return (
                            <button
                              key={idx}
                              onClick={() => handleCopy(cmd, key)}
                              className={cn(
                                "px-1.5 py-0.5 rounded font-mono border transition-colors flex items-center gap-1",
                                isCopied
                                  ? "bg-success text-background border-success font-bold"
                                  : "bg-elevated/60 hover:bg-elevated text-foreground/80 border-border"
                              )}
                              title={isEn ? `Copy ${cmd}${s.note ? ` (${s.note})` : ""}` : `Copier ${cmd}${s.note ? ` (${s.note})` : ""}`}
                            >
                              <MapPin size={9} className={isCopied ? "text-background" : "text-[var(--da-acc-ink)]"} />
                              <span>{isCopied ? (isEn ? "Copied" : "Copié") : s.coords}</span>
                              {s.note && <span className="opacity-50">({s.note})</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE 4 : RÈGLES DE LA LUMIÈRE & MALUS — GIGALODON UNIQUEMENT        */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {mainView === "light" && currentRaidSlug === "gigalodon" && (
          <div className="rounded-md border border-border bg-surface p-3 space-y-3">
            <div>
              <h2 className="text-[13px] font-semibold text-foreground">
                {isEn ? "Light Scale" : "Barème de la Lumière"}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {isEn
                  ? "Level 3 recommended for corridors · Level 4 required for Moray and Execrabe."
                  : "Niveau 3 recommandé pour les couloirs · Niveau 4 obligatoire pour Mureine et Exécrabe."}
              </p>
            </div>

            <div className="space-y-1">
              {lightScale.map((item) => (
                <div
                  key={item.lvl}
                  className="p-2 rounded border border-border bg-elevated/40 flex items-center justify-between text-[11px]"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-5 h-5 rounded flex items-center justify-center font-mono font-bold text-[10px] shrink-0"
                      style={{ color: item.color, backgroundColor: `${item.color}15` }}
                    >
                      {item.lvl}
                    </span>
                    <div>
                      <p className="font-semibold text-foreground">{item.name}</p>
                      <p className="text-[10px] text-muted-foreground">{item.desc}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-2 rounded border-l-2 border-l-danger bg-danger/10 text-xs text-danger">
              {isEn
                ? "⚠️ Salt achievement = 100 salts SHOWN in the raid UI (spent salts don't count). Hoarding is not darkness — spending is. Skip it on score runs!"
                : "⚠️ Succès Sel = 100 sels AFFICHÉS dans l'interface (les dépensés ne comptent pas). Thésauriser n'éteint rien — dépenser, si. À ignorer en run de score !"}
            </div>
          </div>
        )}

        {/* ── ÉQUIPE : sous-navigation compacte (Compo/Burst · Objectifs) ── */}
        {(mainView === "burst" || mainView === "objectifs") && liveSession && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setMainView("burst")}
              className={cn(
                "px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer",
                mainView === "burst"
                  ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)]"
                  : "bg-surface text-muted-foreground border-border hover:text-foreground"
              )}
            >
              {currentRaidSlug === "jardin-eternel"
                ? (isEn ? "Boss & Setup" : "Boss & Compo")
                : "Burst"}
            </button>
            <button
              type="button"
              onClick={() => setMainView("objectifs")}
              className={cn(
                "px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer",
                mainView === "objectifs"
                  ? "bg-[var(--da-acc)] text-[var(--da-on)] border-[var(--da-acc2)]"
                  : "bg-surface text-muted-foreground border-border hover:text-foreground"
              )}
            >
              {isEn ? "Objectives" : "Objectifs"} ({doneObjectivesCount}/{liveObjectives.length})
            </button>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE 5 : BURST & COMPOSITIONS — DYNAMIQUE PAR RAID                  */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {mainView === "burst" && (
          <div className="rounded-md border border-border bg-surface p-3 space-y-3">
            <div>
              <h2 className="text-[13px] font-semibold text-foreground">
                {currentRaidSlug === "jardin-eternel"
                  ? (isEn ? "Boss & Setup · Sanctuary" : "Boss & Composition · Sanctuaire")
                  : (isEn ? "Gigalodon Burst · 3 Turns" : "Burst Gigalodon · 3 Tours")}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {currentRaidSlug === "jardin-eternel"
                  ? (isEn
                      ? "Optimal setup for the 60-fight corridor, Scarlet Queen and Cursed Princess."
                      : "Composition optimale pour le corridor 60 combats, la Reine Écarlate et la Princesse Maudite.")
                  : (isEn
                      ? "Automatic end and victory on Turn 4 (Gigalodoom). Goal: max single-target damage."
                      : "Fin automatique et victoire au Tour 4 (Gigalodoom). But : max de dégâts monocible.")}
              </p>
            </div>

            {/* Règles vitales (repliées pour éviter le pavé, dynamiques depuis burstOpti.rules) */}
            {(raid.burstOpti?.rules?.length ?? 0) > 0 && (
              <details className="group rounded border-l-2 border-l-danger bg-danger/10 text-[11px] text-danger">
                <summary className="flex cursor-pointer select-none list-none items-center gap-1.5 p-2 font-semibold marker:hidden [&::-webkit-details-marker]:hidden">
                  <AlertTriangle size={11} className="shrink-0" />
                  <span>
                    {currentRaidSlug === "jardin-eternel"
                      ? (isEn ? "Survival rules" : "Règles de survie")
                      : (isEn ? "Sacred Burst Rules" : "Règles Sacrées du Burst")}{" "}
                    ({raid.burstOpti?.rules?.length})
                  </span>
                  <ChevronDown size={11} className="ml-auto shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <ul className="space-y-0.5 border-t border-danger/20 px-2 pb-2 pt-1.5 text-foreground/80">
                  {raid.burstOpti?.rules.map((rule, i) => (
                    <li key={i}>• {rule}</li>
                  ))}
                </ul>
              </details>
            )}

            {/* Barème de conversion dégâts (replié au-delà de 6 paliers pour éviter le pavé) */}
            <div className="space-y-1">
              {(() => {
                const rows = raid.burstOpti?.scale ?? [];
                if (rows.length === 0) return null;
                const title =
                  currentRaidSlug === "jardin-eternel"
                    ? (isEn ? "Progression Milestones ➔ Score" : "Paliers de Progression ➔ Score")
                    : (isEn ? "Damage Scale ➔ Bonus Score" : "Barème Dégâts ➔ Score Bonus");
                const grid = (
                  <div className="grid grid-cols-2 gap-1 font-mono text-xs">
                    {rows.map((row) => (
                      <div
                        key={row.dmg}
                        className="p-1.5 rounded bg-elevated/40 border border-border flex flex-wrap items-center justify-between gap-x-1"
                      >
                        <span className="text-muted-foreground">{row.dmg}</span>
                        <span className="font-bold text-[var(--da-acc-ink)]">{row.pts}</span>
                      </div>
                    ))}
                  </div>
                );
                if (rows.length > 6) {
                  return (
                    <details className="group">
                      <summary className="flex cursor-pointer select-none list-none items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80 marker:hidden [&::-webkit-details-marker]:hidden">
                        <span>
                          {title} ({rows.length})
                        </span>
                        <ChevronDown
                          size={10}
                          className="ml-auto transition-transform group-open:rotate-180"
                        />
                      </summary>
                      <div className="mt-1">{grid}</div>
                    </details>
                  );
                }
                return (
                  <>
                    <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
                      {title}
                    </span>
                    {grid}
                  </>
                );
              })()}
            </div>

            {/* Compositions & Classes Recommandées (avec vraies icônes de classes) */}
            <div className="space-y-2 pt-1 border-t border-border">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
                  {isEn ? "Key Classes & Synergies" : "Classes Clés & Synergies"}
                </span>
                <span className="text-xs text-muted-foreground/80">
                  {currentRaidSlug === "jardin-eternel"
                    ? (isEn ? "MP Drain & Roles" : "Entrave & Rôles")
                    : (isEn ? "Pure Single-Target" : "Mono-cible pur")}
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground">
                {isEn
                  ? "Suggestions only — only classes \"cited by DofusNoobs\" are guide recommendations; others are viable alternatives. No composition is mandatory."
                  : "Suggestions indicatives — seules les classes « citées par DofusNoobs » sont des recommandations de guide ; les autres sont des alternatives viables. Aucune composition n'est obligatoire."}
              </p>

              {/* Groupement des classes dynamique */}
              {Array.from(
                new Set(raid.burstOpti?.classes.map((c) => c.category) || [])
              ).map((categoryName) => {
                const classList =
                  raid.burstOpti?.classes.filter((c) => c.category === categoryName) || [];
                if (classList.length === 0) return null;

                return (
                  <div key={categoryName} className="space-y-1">
                    <div className="text-[10px] text-muted-foreground/80 font-medium">{categoryName} :</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {classList.map((clsItem) => {
                        const classData = getClass(clsItem.classId);
                        return (
                          <details
                            key={clsItem.classId}
                            className="group rounded border border-border bg-elevated/40"
                          >
                            <summary className="flex cursor-pointer select-none list-none items-center gap-1.5 px-1.5 py-1 marker:hidden [&::-webkit-details-marker]:hidden">
                              {classData?.icon && (
                                <img
                                  src={classData.icon}
                                  alt={classData.name}
                                  className="h-4 w-4 shrink-0 rounded object-contain"
                                  loading="lazy"
                                />
                              )}
                              <span className="truncate text-[11px] font-semibold text-foreground">
                                {classData?.name || clsItem.classId}
                              </span>
                              <ChevronDown
                                size={10}
                                className="ml-auto shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                              />
                            </summary>
                            <p className="border-t border-border px-1.5 py-1 text-[10px] leading-snug text-muted-foreground">
                              {clsItem.keySpells}
                            </p>
                          </details>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Équipements recommandés (détail replié) */}
              <div className="space-y-1">
                <div className="text-[10px] text-muted-foreground/80 font-medium">
                  {isEn ? "Key Equipment :" : "Équipements Clés :"}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {raid.burstOpti?.keyItems.map((item) => (
                    <details
                      key={item.name}
                      className="group rounded border border-border bg-elevated/40"
                    >
                      <summary className="flex cursor-pointer select-none list-none items-center gap-1 px-1.5 py-1 text-[11px] font-semibold text-foreground marker:hidden [&::-webkit-details-marker]:hidden">
                        <span className="truncate">• {item.name}</span>
                        <ChevronDown
                          size={10}
                          className="ml-auto shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                        />
                      </summary>
                      <p className="border-t border-border px-1.5 py-1 text-[10px] leading-snug text-muted-foreground">
                        {item.desc}
                      </p>
                    </details>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE BESTIAIRE : LOT 5 — ENCYCLOPÉDIE DU RAID (GIGALODON)          */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* VUE OBJECTIFS LIVE (COTABLE PAR LE LEAD, SYNCHRO TEMPS RÉEL)       */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {mainView === "objectifs" && (
          <div className="rounded-md border border-border bg-surface p-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <Target size={16} className="text-[var(--da-acc-ink)]" />
                  <span>{isEn ? "Raid Objectives" : "Objectifs du Raid"}</span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  {liveSession?.isLead
                    ? (isEn ? "Leader controls: check completed objectives in real time" : "Contrôle Lead : cochez les objectifs validés en direct")
                    : (isEn ? "Real-time squad objectives (checked by the captain)" : "Objectifs synchronisés en direct (cochés par le capitaine)")}
                </p>
              </div>
              <span className={cn(
                "text-xs font-bold px-2 py-0.5 rounded border shrink-0",
                liveSession?.isLead
                  ? "bg-warning/15 text-warning border-warning/30"
                  : "bg-elevated/60 text-muted-foreground border-border"
              )}>
                {liveSession?.isLead ? "👑 Lead" : "👁️ Membre"}
              </span>
            </div>

            {/* Score summary card */}
            <div className="p-3 rounded-lg border border-border bg-elevated/50 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">{isEn ? "Calculated Live Score" : "Score calculé en direct"} :</span>
                <span className="font-mono font-bold text-warning text-sm">
                  {(liveSession?.score ?? 0).toLocaleString(isEn ? "en-US" : "fr-FR")} / {maxLiveScore.toLocaleString(isEn ? "en-US" : "fr-FR")} pts
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-background/60 border border-border overflow-hidden">
                <div
                  className="h-full bg-[var(--da-acc)] transition-all duration-300 rounded-full"
                  style={{
                    width: `${maxLiveScore > 0 ? Math.min(100, Math.round(((liveSession?.score ?? 0) / maxLiveScore) * 100)) : 0}%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground/80 font-mono">
                <span>{doneObjectivesCount} / {liveObjectives.length} validés</span>
                <span>{maxLiveScore > 0 ? Math.round(((liveSession?.score ?? 0) / maxLiveScore) * 100) : 0}%</span>
              </div>
            </div>

            {/* Objectives list */}
            <div className="space-y-1.5">
              {liveObjectives.map((obj) => {
                const canCheck = Boolean(liveSession?.isLead);
                return (
                  <button
                    key={obj.id}
                    type="button"
                    disabled={!canCheck}
                    aria-pressed={obj.done}
                    onClick={() => {
                      if (canCheck) {
                        void handleToggleObjective(obj.id, obj.done);
                      }
                    }}
                    className={cn(
                      "w-full p-2.5 rounded-lg border flex items-center justify-between gap-3 transition-all text-left disabled:opacity-100",
                      obj.done
                        ? "bg-success/10 border-success/40 text-foreground"
                        : "bg-elevated/40 border-border text-foreground/70 hover:bg-elevated",
                      canCheck ? "cursor-pointer select-none" : "cursor-default"
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={cn(
                          "w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors",
                          obj.done
                            ? "bg-success border-success text-background font-bold"
                            : "bg-background/60 border-border-strong text-transparent"
                        )}
                      >
                        {obj.done ? <Check size={13} strokeWidth={3} /> : null}
                      </div>
                      <span className={cn(
                        "text-xs font-medium leading-snug",
                        obj.done && "line-through text-muted-foreground"
                      )}>
                        {obj.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {obj.points > 0 ? (
                        <span className="font-mono text-xs font-bold text-warning bg-warning/10 px-2 py-0.5 rounded border border-warning/30">
                          +{obj.points.toLocaleString(isEn ? "en-US" : "fr-FR")} pts
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted-foreground/80 px-1.5 py-0.5 rounded border border-border">
                          Jalon
                        </span>
                      )}
                      {!canCheck && (
                        <Lock size={12} className="text-muted-foreground/60" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mainView === "bestiaire" && (
          <div className="rounded-md border border-border bg-surface p-3 space-y-3">
            <div>
              <h2 className="text-[13px] font-semibold text-foreground">
                {isEn ? "Raid Bestiary" : "Bestiaire du raid"}
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {isEn
                  ? "All bosses & mobs, with their sheets. Boss names in room steps open the same sheet."
                  : "Boss et monstres avec leurs fiches. Les noms de boss des étapes ouvrent la même fiche."}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {(RAID_BESTIARY[currentRaidSlug] ?? []).map((entry) => (
                <button
                  key={entry.slug}
                  type="button"
                  onClick={() => setBestiarySlug(entry.slug)}
                  className="p-2.5 rounded-lg border border-border bg-elevated/40 hover:bg-elevated flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={`/api/assets-dofus/monsters/${entry.monsterId || 8314}`}
                      alt={entry.name}
                      className="w-10 h-10 rounded-md border border-border object-contain bg-background/60 shrink-0"
                      loading="lazy"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{entry.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {entry.role === "boss"
                          ? (isEn ? "Boss" : "Boss")
                          : entry.role === "invocation"
                          ? (isEn ? "Summon" : "Invocation")
                          : (isEn ? "Monster" : "Monstre")}
                        {" · "}
                        {entry.floors}
                        {entry.scorePts ? ` · +${entry.scorePts.toLocaleString(isEn ? "en-US" : "fr-FR")} pts` : ""}
                      </p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded border shrink-0",
                      entry.role === "boss"
                        ? "text-warning border-warning/30 bg-warning/10"
                        : entry.role === "invocation"
                        ? "text-info border-info/30 bg-info/10"
                        : "text-foreground/70 border-border bg-elevated/60"
                    )}
                  >
                    {isEn ? "Sheet" : "Fiche"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        </div>
      </main>

      {/* ── MODALE D'AGRANDISSEMENT D'IMAGE (ZOOM FULLSCREEN) ── */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 bg-background/85 flex flex-col items-center justify-center p-3 animate-in fade-in duration-150"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="max-w-[95vw] max-h-[85vh] bg-elevated border border-border-strong rounded-md overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 bg-elevated/60 border-b border-border flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-foreground truncate">
                {zoomedImage.title}
              </span>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                aria-label={isEn ? "Close" : "Fermer"}
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-2 flex items-center justify-center overflow-auto max-h-[75vh]">
              <img
                src={zoomedImage.src}
                alt={zoomedImage.title}
                className="max-w-full max-h-[70vh] object-contain rounded"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE BESTIAIRE (LOT 5) : fiche compacte + lien fiche complète ── */}
      {bestiarySlug && (
        <div
          className="fixed inset-0 z-50 bg-background/85 flex flex-col items-center justify-center p-3 animate-in fade-in duration-150"
          onClick={() => setBestiarySlug(null)}
        >
          <div
            className="w-full max-w-[95vw] max-h-[85vh] bg-elevated border border-border-strong rounded-md overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 bg-elevated/60 border-b border-border flex items-center justify-between gap-2 shrink-0">
              <span className="text-[12px] font-semibold text-foreground truncate">
                {bestiaryEntry?.name ?? bestiarySlug}
              </span>
              <button
                type="button"
                onClick={() => setBestiarySlug(null)}
                aria-label={isEn ? "Close" : "Fermer"}
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-3 overflow-y-auto space-y-3 min-h-0">
              {bestiaryLoading && !bestiaryEntry ? (
                <p className="text-[11px] text-muted-foreground text-center py-6">
                  {isEn ? "Loading sheet…" : "Chargement de la fiche…"}
                </p>
              ) : !bestiaryEntry ? (
                <p className="text-[11px] text-muted-foreground text-center py-6">
                  {isEn ? "Sheet unavailable." : "Fiche indisponible."}
                </p>
              ) : (
                <>
                  {/* Fiche d'identité & Stats officielles */}
                  <div className="p-3 rounded-lg border border-border bg-elevated/50 flex items-center gap-3.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={bestiaryEntry.imageUrl}
                      alt={bestiaryEntry.name}
                      className="w-16 h-16 object-contain rounded-md border border-border-strong bg-background/70 shrink-0"
                      loading="lazy"
                    />
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap">
                        {bestiaryEntry.lifePoints !== null && (
                          <span className="inline-flex items-center gap-1 font-mono font-bold text-danger text-xs">
                            <img src="/assets/dofus/stats/pv.png" alt="PV" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.lifePoints.toLocaleString(isEn ? "en-US" : "fr-FR")}
                          </span>
                        )}
                        {bestiaryEntry.actionPoints !== null && (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-warning text-xs">
                            <img src="/assets/dofus/stats/pa.png" alt="PA" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.actionPoints}
                          </span>
                        )}
                        {bestiaryEntry.movementPoints !== null && (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-success text-xs">
                            <img src="/assets/dofus/stats/pm.png" alt="PM" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.movementPoints}
                          </span>
                        )}
                      </div>

                      {/* Résistances officielles Dofus */}
                      <div className="flex items-center gap-2.5 flex-wrap text-xs font-mono text-foreground/80 pt-0.5">
                        {bestiaryEntry.resistances.neutral !== null && (
                          <span className="inline-flex items-center gap-0.5" title="Neutre">
                            <img src="/assets/dofus/stats/resNeutre.png" alt="Neutre" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.resistances.neutral}%
                          </span>
                        )}
                        {bestiaryEntry.resistances.earth !== null && (
                          <span className="inline-flex items-center gap-0.5" title="Terre">
                            <img src="/assets/dofus/stats/resTerre.png" alt="Terre" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.resistances.earth}%
                          </span>
                        )}
                        {bestiaryEntry.resistances.fire !== null && (
                          <span className="inline-flex items-center gap-0.5" title="Feu">
                            <img src="/assets/dofus/stats/resFeu.png" alt="Feu" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.resistances.fire}%
                          </span>
                        )}
                        {bestiaryEntry.resistances.water !== null && (
                          <span className="inline-flex items-center gap-0.5" title="Eau">
                            <img src="/assets/dofus/stats/resEau.png" alt="Eau" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.resistances.water}%
                          </span>
                        )}
                        {bestiaryEntry.resistances.air !== null && (
                          <span className="inline-flex items-center gap-0.5" title="Air">
                            <img src="/assets/dofus/stats/resAir.png" alt="Air" className="w-3.5 h-3.5 object-contain" />
                            {bestiaryEntry.resistances.air}%
                          </span>
                        )}
                      </div>

                      {/* Esquives */}
                      {(bestiaryEntry.dodgeAp !== null || bestiaryEntry.dodgeMp !== null) && (
                        <div className="flex items-center gap-3 text-xs font-mono text-muted-foreground">
                          {bestiaryEntry.dodgeAp !== null && (
                            <span className="inline-flex items-center gap-1" title="Esquive PA">
                              <img src="/assets/dofus/stats/esquivePA.png" alt="Esq PA" className="w-3.5 h-3.5 object-contain" />
                              {bestiaryEntry.dodgeAp}
                            </span>
                          )}
                          {bestiaryEntry.dodgeMp !== null && (
                            <span className="inline-flex items-center gap-1" title="Esquive PM">
                              <img src="/assets/dofus/stats/esquivePM.png" alt="Esq PM" className="w-3.5 h-3.5 object-contain" />
                              {bestiaryEntry.dodgeMp}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Liste des Sorts avec vrais assets */}
                  <div className="space-y-2">
                    {bestiaryEntry.spells.map((spell) => {
                      const lookup = (id: number): string | null => bestiarySummons[id] ?? null;
                      return (
                        <div key={spell.id} className="p-2.5 rounded-lg border border-border bg-elevated/40 text-xs">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              {spell.iconId ? (
                                <img
                                  src={`/api/assets-dofus/spells/${spell.iconId}`}
                                  alt={spell.name}
                                  className="w-7 h-7 rounded border border-border bg-background/60 object-contain shrink-0"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded border border-border bg-elevated/60 flex items-center justify-center shrink-0 text-[var(--da-acc-ink)] font-bold text-xs">
                                  ✦
                                </div>
                              )}
                              <span className="font-bold text-foreground text-xs">{spell.name}</span>
                            </div>

                            <div className="flex items-center gap-2.5 font-mono text-xs text-foreground/70">
                              <span className="inline-flex items-center gap-1" title="Coût PA">
                                <img src="/assets/dofus/stats/pa.png" alt="PA" className="w-3.5 h-3.5 object-contain" />
                                {spell.apCost}
                              </span>
                              <span className="inline-flex items-center gap-1" title="Portée">
                                <img src="/assets/dofus/stats/po.png" alt="PO" className="w-3.5 h-3.5 object-contain" />
                                {spell.minRange === spell.range ? spell.range : `${spell.minRange}-${spell.range}`}
                              </span>
                            </div>
                          </div>

                          {(bestiaryConditions[spell.id] ?? []).length > 0 && (
                            <p className="text-xs text-[var(--da-acc-ink)] mt-1 pl-9">
                              {(bestiaryConditions[spell.id] ?? []).join(" · ")}
                            </p>
                          )}
                          {spell.effects.length > 0 && (
                            <ul className="mt-1 space-y-0.5 text-foreground/70 pl-9">
                              {spell.effects.map((effect, i) => (
                                <li key={i} className="text-xs leading-relaxed">
                                  {scaleUnityDamageLine(
                                    resolveInvocationLabel(String(effect), lookup),
                                    bestiaryEntry.damageStats
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {bestiaryEntry.passiveName && (
                    <p className="text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground/70">{bestiaryEntry.passiveName}</span>
                      {" — "}
                      {isEn ? "start-of-fight passive" : "passif de début de combat"}
                    </p>
                  )}

                  <a
                    href={`/bestiaire/${bestiaryEntry.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-[11px] font-semibold text-[var(--da-acc-ink)] bg-accent/10 hover:bg-accent/20 border border-accent/30 transition-colors"
                  >
                    <FileText size={12} />
                    <span>{isEn ? "Full sheet" : "Fiche complète"}</span>
                  </a>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE TOUR GUIDE INTERACTIF (REJOUABLE VIA ?) ── */}
      {isTourOpen && (
        <div
          className="fixed inset-0 z-50 bg-background/80 flex flex-col items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={closeTour}
        >
          <div
            className="w-full max-w-sm bg-elevated border border-accent/30 rounded-xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-elevated/60 border-b border-border flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-base">{tourSteps[tourStep]?.icon}</span>
                <span className="text-xs font-bold text-foreground">
                  {isEn ? "Overlay Quick Guide" : "Mini-Guide de l'Overlay"} ({tourStep + 1}/{tourSteps.length})
                </span>
              </div>
              <button
                type="button"
                onClick={closeTour}
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <h3 className="text-sm font-bold text-[var(--da-acc-ink)]">
                {tourSteps[tourStep]?.title}
              </h3>
              <p className="text-xs text-foreground/70 leading-relaxed">
                {tourSteps[tourStep]?.desc}
              </p>

              {/* Step indicator dots */}
              <div className="flex items-center justify-center gap-1.5 pt-2">
                {tourSteps.map((_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setTourStep(i)}
                    className={cn(
                      "w-2 h-2 rounded-full transition-all cursor-pointer",
                      i === tourStep ? "bg-[var(--da-acc)] w-5" : "bg-muted-foreground/30 hover:bg-muted-foreground/50"
                    )}
                  />
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setTourStep((prev) => Math.max(0, prev - 1))}
                  disabled={tourStep === 0}
                  className="px-3 py-1.5 rounded text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:pointer-events-none transition-colors cursor-pointer"
                >
                  {isEn ? "Previous" : "Précédent"}
                </button>

                {tourStep < tourSteps.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setTourStep((prev) => Math.min(tourSteps.length - 1, prev + 1))}
                    className="px-3 py-1.5 rounded-lg bg-[var(--da-acc)] hover:bg-[var(--da-acc2)] text-[var(--da-on)] text-xs font-bold transition-colors cursor-pointer"
                  >
                    {isEn ? "Next" : "Suivant"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={closeTour}
                    className="px-3 py-1.5 rounded-lg bg-success hover:bg-success/90 text-background text-xs font-bold transition-colors cursor-pointer"
                  >
                    {isEn ? "Got it!" : "Compris !"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MINI-TOAST PiP (s'affiche dans la fenêtre overlay, pas sur le dashboard) ── */}
      {pipToast && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "fixed bottom-3 right-3 z-[60] px-3 py-1.5 rounded text-[11px] font-mono font-semibold pointer-events-none",
            "animate-in fade-in slide-in-from-bottom-2 duration-150",
            pipToast.startsWith("✕")
              ? "bg-danger text-background"
              : "bg-success text-background"
          )}
        >
          {pipToast}
        </div>
      )}
    </div>
  );
}
