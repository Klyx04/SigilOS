"use client";

import React, { useState, useCallback, useMemo, useEffect, useRef, useDeferredValue } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Check,
  Users,
  Search,
  X,
  Target,
  MapPin,
  CheckCircle2,
  BookmarkCheck,
  Flag,
  Info,
  Lightbulb,
  Layers,
  Copy,
  CheckCheck,
  UserRound,
  Server,
  Eraser,
  Lock,
  ClipboardList,
  RotateCcw,
  Settings2,
  Compass,
  Eye,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n/client";
import type { RushMilestone, RushSequence, RushDungeonRef } from "@/types/rush-guide-types";
import { getAlignment, getClass } from "@/lib/dofus-assets";
import { getDofusServerImage } from "@/lib/dofus-assets";
import { DOFUS_UNITY_SERVERS } from "@/lib/presentation-constants";
import {
  type GuestCharacter,
  hasGuestCharacter,
  readGuestCharacter,
  writeGuestCharacter,
  readGuestProgress,
  adoptAnonymousGuestProgress,
  guestProgressPrefix,
  guestCharacterSlot,
  guestRouteStorageKey,
  guestRouteOrderStorageKey,
} from "@/lib/guest-progress";
// F2 — sauvegarde du profil local : le fichier ne contient QUE les clés ci-dessus.
import {
  GUEST_EXPORT_MAX_BYTES,
  applyGuestExport,
  collectGuestExport,
  parseGuestExport,
} from "@/lib/guest-export";
// Coches de DONJONS du visiteur : même contrat LOCAL que le reste de sa progression
// (préfixe par personnage), clé par OCCURRENCE (`sequenceId::dungeonKey`). Aucune
// donnée de guilde, aucun serveur : le verrou est appliqué dans les écritures.
import {
  clearDungeonStates,
  clearDungeonStatesForSequence,
  readDungeonStates,
  writeDungeonState,
  type LocalDungeonStates,
} from "@/lib/rush-dungeon-storage";
import {
  dungeonOccurrenceKey,
  doneDungeonKeysForSequence,
  missingRequiredDungeons,
  occurrenceState,
  resolveSequenceDungeons,
  sequenceDungeonProgress,
  shouldAutoValidateAfterDungeon,
  type RushDungeonState,
} from "@/lib/rush-dungeons";
import {
  achievementPanelMode,
  type DungeonAchievementDungeon,
  type DungeonAchievementPanelData,
  type DungeonAchievementPanelLoadInput,
  type DungeonAchievementToggleInput,
} from "@/lib/rush-dungeon-achievements";
import { DungeonAchievementsModal } from "@/components/dofus-quests/rush/DungeonAchievementsModal";
import { RushDungeonsProgressTile } from "@/components/dofus-quests/rush/RushDungeonsProgressTile";
import { RushDungeonsOverviewModal } from "@/components/dofus-quests/rush/RushDungeonsOverviewModal";
import { RushAvisModal } from "@/components/dofus-quests/rush/RushAvisModal";
import { useRushAvisState, type RushAvisLoadResult } from "@/hooks/use-rush-avis-state";
import {
  loadMyRushAvis,
  loadPublicRushAvisCatalog,
  toggleMyRushAvis,
} from "@/app/guides/rush-sylvestre/_actions/public-avis";
import {
  readRushAvisLocalChecks,
  resolveRushAvisVisitorSlot,
  toggleRushAvisLocalId,
  writeRushAvisLocalChecks,
} from "@/lib/rush-avis";
import {
  buildRushDungeonsOverview,
  rushDungeonsCounter,
  type RushOverviewDungeon,
  type RushOverviewMember,
} from "@/lib/rush-dungeons-overview";
import { getMyRushDungeonsCommunity } from "@/app/guides/rush-sylvestre/_actions/public-rush-dungeons";
import {
  getMyRushDungeonAchievementPanel,
  getRushDungeonAchievementCatalogue,
  toggleMyRushDungeonAchievement,
} from "@/app/guides/rush-sylvestre/_actions/public-dungeon-achievements";
import { RushQuestDungeonsPanel } from "@/components/dofus-quests/rush/RushQuestDungeonsPanel";
import { resolveRushRoute } from "@/lib/rush-route";
import { PublicDofusProgressPanel } from "./PublicDofusProgressPanel";
import { PublicAlignmentSection } from "./PublicAlignmentSection";
import type { AlignmentOverviewCharacter } from "@/components/dofus-quests/rush/RushAlignmentOverviewPanel";
import { RushMultiControl } from "@/components/dofus-quests/rush/RushMultiControl";
import { RushOptionsModal } from "@/components/dofus-quests/rush/RushOptionsModal";
import {
  aggregateRushMultiResources,
  buildRushMultiDeclared,
  pruneRushMulti,
  readRushMulti,
  type RushMultiProgressCharacter,
  type RushMultiState,
} from "@/lib/rush-multi";
import {
  buildRushAlignmentIndex,
  resolveAlignmentRouteForProgress,
} from "@/lib/rush-alignment-progress";
import {
  clearMyRushMulti,
  saveMyRushMulti,
  switchMyRushMultiActive,
} from "../_actions/public-rush-multi";
import { applyQuestResourceChecks, resourceKeysForTags } from "@/lib/rush-resource-checks";
import { PUBLIC_SLOT_PRINCIPAL } from "@/lib/public-rush-progress";
import { metamobState, type PublicGuideVisitor } from "@/lib/public-guide-visitor";
import { resolveRushOnboardingStart, resolveRushStartState } from "@/lib/rush-onboarding";
import { formatDofusLevel } from "@/lib/dofus-level";
import {
  adoptMyRushProgress,
  loadMyRushProgress,
  resetMyRushProgress,
  saveMyRushProgress,
} from "@/app/guides/rush-sylvestre/_actions/rush-progress";
import { RushCoordinateChip } from "@/components/dofus-quests/rush/RushCoordinateChip";
import { NpcBadge } from "@/components/dofus-quests/rush/NpcBadge";
import { brandIconForUrl } from "@/lib/source-icons";
import { QuestItemResourceGrid } from "@/components/dofus-quests/rush/QuestItemResourceGrid";
import { RushSeparatorBanner } from "@/components/dofus-quests/rush/RushSeparatorBanner";
import { RushInfoBanner } from "@/components/dofus-quests/rush/RushInfoBanner";
import { RushCombatBanner } from "@/components/dofus-quests/rush/RushCombatBanner";
import { DofusObtainedBanner } from "@/components/dofus-quests/rush/DofusObtainedBanner";
import { RushBlockChild } from "@/components/dofus-quests/rush/RushBlockChild";
import { RUSH_CHILD_POSITION_END } from "@/lib/rush-block-children";
import { isRushCombatBlock, isRushNonQuestBlock, rushCombatSequenceType } from "@/lib/rush-block-types";
import { RushRichText } from "@/components/dofus-quests/rush/RushRichText";
import { RushQuestConstraints } from "@/components/dofus-quests/rush/RushQuestConstraints";
import { constraintsToInfos, hasRushHints, isEmptyConstraints, parseRushConstraints } from "@/lib/rush-constraints";
import { RushInfoSequenceBanner } from "@/components/dofus-quests/rush/RushInfoSequenceBanner";
// Pense-bête : MÊME modale que le guide interne, alimentée par la config GOD
// (`rushUIConfig.penseBete`) avec repli sur le contenu statique du module.
import { RushPenseBeteModal } from "@/components/dofus-quests/rush/RushPenseBeteModal";
import { resolveRushUIConfig } from "@/lib/rush-ui-config";
import {
  openPipWindow,
  openFallbackPopup,
  preparePipDocument,
  isDocumentPipSupported,
} from "@/hooks/use-guide-pip";
import GuideOverlayClient from "@/app/overlay/guide/[guildId]/[slug]/GuideOverlayClient";
import { useGuideProgressSync } from "@/hooks/use-guide-sync";
import {
  aggregateRushResources,
  getSequenceCoord,
} from "@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils";
import { isInfoSequence, isSequenceBlockedByPrereqs, getPrereqRefs, alignmentCountForCamp, findNextAlignmentCityQuest, getSequenceSuccesses, resolveRushSeqIcon, getSequenceNpc, isZaapCopyEnabled, getSequenceManualZaap, RUSH_RESOURCES_PICTO, RUSH_ACTIVITY_TAG_CONFIG, deselectSequenceFromProgress, getAlignmentSet, rushChapterNumbers, type RushPrereqRef, type RushGuideQuestRef } from "@/lib/rush-guide-utils";
// Panneau de droite — le MÊME composant que le guide interne (chapitres, progression,
// donjons & métiers à prévoir, objets requis + bascule Restantes/Toutes).
import { RushChapterSidebar } from "@/components/dofus-quests/rush/RushChapterSidebar";
import { RushBlockDoneSeal } from "@/components/dofus-quests/rush/RushBlockDoneSeal";
// Sommaire au langage du dock — composant PARTAGÉ (public en E2, interne en E4).
import { RushChapterNav } from "@/components/dofus-quests/rush/RushChapterNav";
import { resolveRushDaTheme } from "@/lib/rush-da-theme";
import { buildRushResumeChoices } from "@/lib/rush-resume";
import { RushResumeModal } from "@/components/dofus-quests/rush/RushResumeModal";
import {
  alignmentSectionFor,
  buildAlignmentSeries,
} from "@/lib/rush-alignment-series";
import { RushAlignmentBadge } from "@/components/dofus-quests/rush/RushAlignmentBadge";
import { RushPrereqChoiceHint } from "@/components/dofus-quests/rush/RushPrereqChoiceHint";
import { RushChoiceGroupCard } from "@/components/dofus-quests/rush/RushChoiceGroupCard";
import { SuccessChip } from "@/components/dofus-quests/rush/SuccessChip";
import { getPrereqChoiceGroups } from "@/lib/rush-prereq-expr";
import {
  applyChoiceExclusivity,
  choiceRepresentatives,
  choiceGroupMetaForGroup,
  collapseChoiceGroups,
  getChoiceGroup,
  stepCounts,
} from "@/lib/rush-choice-groups";
import { DaRail } from "@/components/da/da-rail";
import { DaThemeProvider } from "@/components/da/da-theme";
import { daScopeProps } from "@/lib/da-scope";
import { RushOverlayResourcesModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayResourcesModal";
import { RushOverlayQuestDetailModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestDetailModal";
import { resolveDofusLocalImage } from "@/lib/dofus-image-url";
import { buildRushGuideView } from "@/lib/rush-guide-view";
import { alignmentCrest } from "@/lib/rush-guide-view";
// Modale « Mon personnage » (pictos de classe, vignettes de serveur, pseudo validé
// par la règle partagée du profil) — le choix n'est plus un panneau replié.
import { GuestCharacterModal } from "@/components/dofus-quests/rush/GuestCharacterModal";
import { CharacterSwitchModal } from "@/components/dofus-quests/rush/CharacterSwitchModal";
import { PublicMetamobModal } from "@/components/dofus-quests/rush/PublicMetamobModal";
import { PublicOcreDungeonBridge, type PublicOcreSnapshot } from "@/components/dofus-quests/rush/PublicOcreDungeonBridge";
import {
  computeDofusCoverage,
  dofusCoverageQuestRefsByDofus,
} from "@/lib/rush-dofus-coverage";
import type { DofusCoverageIndex } from "@/lib/dofusdex-index";
import { OverlayToastProvider } from "@/components/rush/overlay-toast";
import { PublicAlignmentModal } from "./PublicAlignmentModal";
import { PublicRushLiveModal } from "./PublicRushLiveModal";
import { PublicRushLiveToast } from "./PublicRushLiveToast";
import { usePublicRushLive } from "@/hooks/use-public-rush-live";
import { RushOverlayPrereqModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayPrereqModal";
import { PublicOnboardingModal, type OnboardingAudience, type OnboardingStep } from "./PublicOnboardingModal";
import { RushHideDoneToggle } from "@/components/dofus-quests/rush/RushHideDoneToggle";
import { RushStartHerePanel } from "@/components/dofus-quests/rush/RushStartHerePanel";
import { useTour } from "@/components/tour/tour-provider";
import { TourOverlay } from "@/components/tour/tour-overlay";
// ─── Structuration en Blocs de Quêtes ─────────────────────────────────────────

interface QuestBlock {
  questName: string;
  questRef: string;
  sequences: RushSequence[];
  dofusdbUrl?: string | null;
  dofuspourlesnoobsUrl?: string | null;
  dungeons: RushDungeonRef[];
  isDone: boolean;
  doneCount: number;
  totalCount: number;
  /** Étape à variantes exclusives : N quêtes, une seule jouée, comptée pour 1. */
  choiceGroup?: string | null;
  choiceLabel?: string | null;
  choiceNote?: string | null;
}

function groupSequencesIntoQuests(
  sequences: RushSequence[],
  doneSteps: Set<string>
): QuestBlock[] {
  const blocks: QuestBlock[] = [];
  let currentBlock: QuestBlock | null = null;
  // Les séquences info sont des ENCARTS, pas des quêtes : elles gardent leur place dans le
  // flux (ordre du guide) et ne comptent JAMAIS dans la progression d'un bloc. Une info en
  // tête de bloc est collée au bloc qui la suit (même règle que les bannières du dashboard) ;
  // une info de fin reste dans le dernier bloc.
  let pendingInfo: RushSequence[] = [];
  /** Groupes de choix déjà repliés : la carte prend la place de la première variante. */
  const seenChoice = new Set<string>();

  for (const seq of sequences) {
    if (isInfoSequence(seq)) {
      if (currentBlock) currentBlock.sequences.push(seq);
      else pendingInfo.push(seq);
      continue;
    }

    // Étape à variantes exclusives : UN bloc pour N quêtes. Les variantes ne sont
    // jamais des étapes séparées (sinon la progression ne peut pas atteindre 100 %).
    const choiceGroup = getChoiceGroup(seq);
    if (choiceGroup) {
      if (seenChoice.has(choiceGroup)) continue;
      seenChoice.add(choiceGroup);
      const members = sequences.filter(
        (candidate) => !isInfoSequence(candidate) && getChoiceGroup(candidate) === choiceGroup
      );
      const meta = choiceGroupMetaForGroup(members, choiceGroup);
      const block: QuestBlock = {
        questName: "Étape à choix",
        questRef: `choice:${choiceGroup}`,
        sequences: [...pendingInfo, ...members],
        dofusdbUrl: null,
        dofuspourlesnoobsUrl: null,
        dungeons: [],
        isDone: false,
        doneCount: 0,
        totalCount: 0,
        choiceGroup,
        choiceLabel: meta.label,
        choiceNote: meta.note,
      };
      pendingInfo = [];
      blocks.push(block);
      currentBlock = block;
      for (const member of members) {
        const djs = member.dungeons && member.dungeons.length > 0 ? member.dungeons : member.dungeon ? [member.dungeon] : [];
        for (const dj of djs) {
          if (!block.dungeons.some((d) => d.id === dj.id)) block.dungeons.push(dj);
        }
      }
      continue;
    }

    const qName = seq.subGuideName || seq.subGuideRef || "Étape";
    const qRef = seq.subGuideRef || qName;

    if (!currentBlock || currentBlock.questRef !== qRef) {
      currentBlock = {
        questName: qName,
        questRef: qRef,
        sequences: [...pendingInfo, seq],
        dofusdbUrl: seq.dofusdbUrl || null,
        dofuspourlesnoobsUrl: seq.dofuspourlesnoobsUrl || null,
        dungeons: [],
        isDone: false,
        doneCount: 0,
        totalCount: 0,
      };
      pendingInfo = [];
      blocks.push(currentBlock);
    } else {
      currentBlock.sequences.push(seq);
      if (!currentBlock.dofusdbUrl && seq.dofusdbUrl) currentBlock.dofusdbUrl = seq.dofusdbUrl;
      if (!currentBlock.dofuspourlesnoobsUrl && seq.dofuspourlesnoobsUrl) {
        currentBlock.dofuspourlesnoobsUrl = seq.dofuspourlesnoobsUrl;
      }
    }

    const djs = seq.dungeons && seq.dungeons.length > 0 ? seq.dungeons : seq.dungeon ? [seq.dungeon] : [];
    for (const dj of djs) {
      if (!currentBlock.dungeons.some((d) => d.id === dj.id)) {
        currentBlock.dungeons.push(dj);
      }
    }
  }

  // Milestone fait uniquement d'encarts info : ils sont portés par un bloc sans étape
  // (aucun en-tête de quête n'est rendu pour lui — voir le rendu).
  if (pendingInfo.length) {
    blocks.push({
      questName: "",
      questRef: "",
      sequences: pendingInfo,
      dofusdbUrl: null,
      dofuspourlesnoobsUrl: null,
      dungeons: [],
      isDone: false,
      doneCount: 0,
      totalCount: 0,
    });
  }

  for (const b of blocks) {
    const steps = b.sequences.filter((s) => !isInfoSequence(s));
    // Une étape à variantes exclusives compte pour UNE (`stepCounts`), terminée dès
    // qu'une variante est validée — même règle que le serveur et le guide membre.
    const counts = stepCounts(steps, doneSteps);
    b.totalCount = counts.total;
    b.doneCount = counts.done;
    b.isDone = b.totalCount > 0 && b.doneCount === b.totalCount;
  }

  return blocks;
}
// ─── Composant Principal ──────────────────────────────────────────────────────

interface PublicRushGuideClientProps {
  guide: {
    id: string;
    name: string;
    slug: string;
    description?: string | null;
    imageUrl?: string | null;
    /** Config UI/UX poussée depuis le GOD (pense-bête éditable) — même source que l'interne. */
    rushUIConfig?: unknown;
  };
  milestones: RushMilestone[];
  /** Index DofusDex compact (ids seulement) : la carte Dofus se calcule par quêtes. */
  dofusIndex: DofusCoverageIndex;
  /**
   * V1d — session visiteur présente ? Non connecté ⇒ le guide reste **100 % local**
   * (aucun appel réseau), exactement comme avant.
   */
  isConnected?: boolean;
  /**
   * V2a — identité du visiteur connecté (5 scalaires, DTO étanche). `null` pour un anonyme :
   * aucun bandeau, aucune requête, le guide reste exactement ce qu'il était.
   */
  visitor?: PublicGuideVisitor | null;
}

// ─── Personnage invité (facultatif) ──────────────────────────────────────────

/**
 * Les trois cités du guide public (V2a-5). Le choix est **purement local** : il ne
 * conditionne que la route affichée (`resolveRushRoute`), aucune donnée de guilde.
 * Il vivait dans un bandeau de trois boutons au-dessus des tuiles — demande user du
 * 07/11/2026 : « le bandeau avec les trois alignements doit disparaître ». Il vit
 * désormais dans « Options », en sous-menu radio (clavier + `aria-checked` gérés).
 */
const ROUTE_CAMPS: Array<{ value: "bontarien" | "brakmarien" | null; label: string; icon: string }> = [
  { value: "bontarien", label: "Bontarien", icon: "/ordres/bonta.png" },
  { value: null, label: "Neutre", icon: "/ordres/neutre.png" },
  { value: "brakmarien", label: "Brâkmarien", icon: "/ordres/brakmar.png" },
];

/** Nom officiel d'un serveur à partir de son identifiant (null si inconnu). */
function guestServerLabel(serverId: number | null | undefined): string | null {
  if (!serverId) return null;
  for (const list of Object.values(DOFUS_UNITY_SERVERS)) {
    const hit = (list as readonly { name: string; id: number }[]).find((s) => s.id === serverId);
    if (hit) return hit.name;
  }
  return null;
}

/**
 * Remise à zéro de la progression locale : une action DESTRUCTIVE, donc en deux
 * temps (jamais d'aller simple). Le premier clic demande, le second efface —
 * c'est le panneau de progression qui la porte depuis que le bloc d'en-tête a été
 * supprimé (demande user).
 */
function ResetProgressButton({
  onReset,
  label,
  confirmLabel,
  yesLabel,
  cancelLabel,
}: {
  onReset: () => void;
  label: string;
  confirmLabel: string;
  yesLabel: string;
  cancelLabel: string;
}) {
  const [confirming, setConfirming] = React.useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 rounded-[3px] border border-border px-2.5 py-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-[11px] text-muted-foreground">{confirmLabel}</span>
      <button
        type="button"
        onClick={() => {
          setConfirming(false);
          onReset();
        }}
        className="rounded-[3px] border border-danger/40 px-2.5 py-2 text-[11px] font-semibold text-danger transition-colors hover:bg-danger/10 cursor-pointer"
      >
        {yesLabel}
      </button>
      <button
        type="button"
        onClick={() => setConfirming(false)}
        className="rounded-[3px] border border-border px-2.5 py-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
      >
        {cancelLabel}
      </button>
    </span>
  );
}

/** Drapeau local de l accueil de premiere arrivee (V2a-4) : une seule fois par navigateur. */
const ONBOARDING_FLAG = "sigilos:rush-public-onboarded";

export function PublicRushGuideClient({ guide, milestones: rawMilestones, dofusIndex, isConnected = false, visitor = null }: PublicRushGuideClientProps) {
  const { t, locale } = useI18n();
  // Visite guidée du guide (phase publique `rushPublic`) : fournie par le provider
  // monté dans la page. Connecté et anonyme partagent le tronc ; les étapes du
  // compte (Metamob, Rush Live) sont filtrées par la règle pure.
  const { startTour } = useTour();
  // ── Progression locale PAR PERSONNAGE ───────────────────────────────────────
  // Le visiteur peut déclarer son personnage (classe + pseudo + serveur — les trois
  // facultatifs) : chaque personnage garde SES étapes cochées et SON repère. Sans
  // personnage déclaré, les clés restent celles d'origine (`sigil_guest_<slug>_…`) :
  // aucun visiteur déjà en cours de rush ne perd sa progression.
  const [character, setCharacter] = useState<GuestCharacter | null>(null);
  /** L'hydratation localStorage est faite APRÈS le montage (SSR identique au premier rendu). */
  const [hydrated, setHydrated] = useState(false);
  const storagePrefix = guestProgressPrefix(guide.slug, character);

  // ── Route d'alignement (lot 5) ──────────────────────────────────────────────
  // Guide PUBLIC et non connecté : le choix est purement LOCAL. Aucune donnée de
  // guilde n'est lue ni affichée (pas de liste de membres, pas de progression d'autrui).
  // Le filtre s'applique AVANT la vue, les prérequis et l'agrégation des ressources.
  // F2 — les clés viennent de `guest-progress.ts` : l'export/import lit exactement les mêmes.
  const routeStorageKey = guestRouteStorageKey(guide.slug);
  /** Ordre du choix LOCAL : le camp pilote la route, l'Ordre est ce qu'affiche la modale. */
  const routeOrderKey = guestRouteOrderStorageKey(guide.slug);
  const [routeCamp, setRouteCamp] = useState<"bontarien" | "brakmarien" | null>(null);
  const [routeOrder, setRouteOrder] = useState<string | null>(null);
  // ── Rush multi-compte du visiteur connecté (2 à 8 personnages déclarés) ──
  const [publicRushMulti, setPublicRushMulti] = useState<RushMultiState | null>(() =>
    readRushMulti(visitor?.rushMulti)
  );
  useEffect(() => {
    setPublicRushMulti(readRushMulti(visitor?.rushMulti));
  }, [visitor?.rushMulti]);
  const declaredPublicMulti = useMemo(
    () =>
      buildRushMultiDeclared({
        main: { pseudo: visitor?.pseudo, classe: visitor?.classe },
        mules: visitor?.mules ?? [],
      }),
    [visitor?.pseudo, visitor?.classe, visitor?.mules]
  );
  const publicMultiState = useMemo(
    () => pruneRushMulti(publicRushMulti, declaredPublicMulti),
    [publicRushMulti, declaredPublicMulti]
  );
  const localCharacterSlot =
    character?.pseudo &&
    declaredPublicMulti.some((entry) => !entry.isMain && entry.slot === character.pseudo)
      ? character.pseudo
      : "PRINCIPAL";
  // Le personnage actif persisté côté serveur sert de repli (autre appareil / reprise).
  const publicMultiActiveSlot =
    publicMultiState?.characterSlots.includes(localCharacterSlot)
      ? localCharacterSlot
      : publicMultiState?.activeSlot ?? localCharacterSlot;
  const handleRouteChange = useCallback(
    (value: "bontarien" | "brakmarien" | null) => {
      setRouteCamp(value);
      if (typeof window === "undefined") return;
      try {
        if (value) localStorage.setItem(routeStorageKey, value);
        else localStorage.removeItem(routeStorageKey);
      } catch {
        /* stockage indisponible : le choix reste valable pour la session */
      }
    },
    [routeStorageKey]
  );
  /**
   * V2a-4 — alignement **local** du visiteur non connecté : le même geste que pour un
   * compte (cité → Ordre), sans aucune écriture serveur. La cité met à jour la route
   * (`resolveRushRoute`), l'Ordre est conservé pour la modale et l'affichage.
   */
  const handleLocalAlignment = useCallback(
    (value: { alignment: "bontarien" | "brakmarien" | "neutre"; alignmentOrder: string | null }) => {
      handleRouteChange(value.alignment === "neutre" ? null : value.alignment);
      const order = value.alignment === "neutre" ? null : value.alignmentOrder;
      setRouteOrder(order);
      if (typeof window === "undefined") return;
      try {
        if (order) localStorage.setItem(routeOrderKey, order);
        else localStorage.removeItem(routeOrderKey);
      } catch {
        /* stockage indisponible : le choix reste valable pour la session */
      }
    },
    [handleRouteChange, routeOrderKey]
  );

  /**
   * **Porte de départ** : un personnage est requis pour cocher ; la cité reste
   * optionnelle. L'accueil (tour) ne revient pas, cette carte reste.
   */
  const startState = useMemo(
    () =>
      resolveRushStartState({
        isConnected,
        visitor,
        hasGuestCharacter: hasGuestCharacter(character),
        localAlignment: routeCamp,
      }),
    [isConnected, visitor, character, routeCamp]
  );
  const [startNextDismissed, setStartNextDismissed] = useState(false);
  const [startAlignmentDismissed, setStartAlignmentDismissed] = useState(false);
  const startPanelState = {
    ...startState,
    // « Plus tard » masque la carte pour la session ; l'alignement reste accessible
    // dans la tuile Alignement / Options.
    needsAlignment: startState.needsAlignment && !startAlignmentDismissed,
  };

  // ── F2 — export / import de la progression locale (ANONYME seulement) ───────
  // Le fichier est la seule sauvegarde d'un visiteur sans compte : on l'exporte complet,
  // on refuse un fichier douteux, et l'import REMPLACE l'emplacement du personnage du
  // fichier. Aucun secret n'y entre : ni clé Metamob, ni identifiant SigilOS.
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const handleExportProgress = useCallback(() => {
    const data = collectGuestExport(guide.slug, character);
    if (!data) {
      toast.error("Impossible de préparer la sauvegarde.");
      return;
    }
    try {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const who = data.character?.pseudo
        ? `-${data.character.pseudo.replace(/[^A-Za-z0-9_-]+/g, "-")}`
        : "";
      link.href = url;
      link.download = `sigilos-rush${who}.json`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Sauvegarde exportée.");
    } catch {
      toast.error("Impossible de télécharger la sauvegarde.");
    }
  }, [character, guide.slug]);

  const handleImportFile = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Permet de réimporter le MÊME fichier après une première tentative.
      event.target.value = "";
      if (!file) return;
      if (file.size > GUEST_EXPORT_MAX_BYTES) {
        toast.error("Ce fichier est trop volumineux pour une sauvegarde.");
        return;
      }
      let raw: unknown;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        toast.error("Ce fichier n'est pas un JSON lisible.");
        return;
      }
      const data = parseGuestExport(raw);
      if (!data) {
        toast.error("Ce fichier n'est pas une sauvegarde SigilOS valide.");
        return;
      }
      if (!applyGuestExport(guide.slug, data)) {
        toast.error("Impossible d'écrire la sauvegarde dans ce navigateur.");
        return;
      }
      toast.success("Sauvegarde importée.");
      window.location.reload();
    },
    [guide.slug]
  );
  const milestones = useMemo(
    () => resolveRushRoute(rawMilestones, {
      // Étage 1 — cité : le choix local, sinon l'alignement du profil visiteur connecté.
      camp: routeCamp ?? visitor?.alignment ?? null,
      // Étage 2 — Ordre : sans lui, les **15** quêtes d'Ordre de la cité restaient visibles
      // (3 Ordres × 5) alors que l'interne n'en montre que **5**.
      order: routeOrder ?? visitor?.alignmentOrder ?? null,
      // Étage 3 — classe du personnage **sélectionné** (principal ou mule déclarée), sinon
      // celle du profil : sinon les **19** variantes de classe restaient visibles.
      playerClass: character?.classId ?? visitor?.classe ?? null,
    }),
    [
      rawMilestones,
      routeCamp,
      routeOrder,
      visitor?.alignment,
      visitor?.alignmentOrder,
      character?.classId,
      visitor?.classe,
    ]
  );
  // Numérotation des blocs : la MÊME table que le guide membre et l'overlay
  // (`rushChapterNumbers`, bandeaux exclus). L'ancien `milestones.indexOf(ms) + 1`
  // comptait les séparateurs et les encarts : les numéros sautaient, et ils ne
  // correspondaient pas à ceux du guide membre (mesuré le 12/11/2026).
  const blockNumbers = useMemo(() => rushChapterNumbers(milestones), [milestones]);
  // Séries d'alignement (« Ali 12 », « Rang 2 ») : dérivées du guide routé — le rang
  // d'une cité ne dépend pas de l'autre cité (il est calculé par camp).
  const alignmentSeries = useMemo(() => buildAlignmentSeries(milestones), [milestones]);

  // ── Coches MANUELLES de ressources (« déjà préparé ») ────────────────────────
  // Persistées LOCALEMENT (aucun compte requis), par personnage — même clé que le
  // reste de la progression visiteur. Côté guilde, la même coche vit en base.
  const [resourceChecks, setResourceChecks] = useState<Set<string>>(new Set());
  const handleToggleResourceCheck = useCallback(
    (key: string) => {
      setResourceChecks((prev) => {
        const next = new Set(prev);
        next.has(key) ? next.delete(key) : next.add(key);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(`${storagePrefix}resources`, JSON.stringify([...next]));
          } catch {}
        }
        return next;
      });
    },
    [storagePrefix]
  );

  // Applique validation/dévalidation d'une quête aux coches, puis persiste localement.
  const applyResourceChecksForQuest = useCallback(
    (tags: { type?: string; name?: string; id?: string }[] | null | undefined, checked: boolean) => {
      setResourceChecks((prev) => {
        const next = applyQuestResourceChecks(prev, tags, checked);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(`${storagePrefix}resources`, JSON.stringify([...next]));
          } catch {}
        }
        return next;
      });
    },
    [storagePrefix]
  );

  // ── Pense-bête (mêmes sections que le guide interne) ─────────────────────────
  const [penseBeteOpen, setPenseBeteOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const penseBeteSections = useMemo(
    () => resolveRushUIConfig(guide.rushUIConfig)?.penseBete,
    [guide.rushUIConfig]
  );
  // Modale « Mon personnage » : elle porte son propre brouillon jusqu'à validation.
  const [characterOpen, setCharacterOpen] = useState(false);
  /** Bascule de personnage (compte connecté) — distincte du formulaire de l'anonyme. */
  const [switchOpen, setSwitchOpen] = useState(false);
  /** Metamob — la modale s'ouvre **ici**, sans passer par l'espace visiteur. */
  const [metamobOpen, setMetamobOpen] = useState(false);
  /** V2a-4 — modale « Mon alignement » (cité + Ordre, écrits sur le profil visiteur). */
  const [alignmentOpen, setAlignmentOpen] = useState(false);
  /**
   * V2c — Rush Live : la tuile n'est plus un texte mort. Elle ouvre cette modale, qui dit qui
   * est en ligne sur le **même serveur** et porte le consentement `showPresence`.
   * `liveReloadKey` rouvre le flux quand le consentement change : le serveur décide de la
   * présence **à la connexion**, un simple état local ne suffirait pas.
   */
  const [rushLiveOpen, setRushLiveOpen] = useState(false);
  /** F6 — prérequis de la quête verrouillée : la MÊME modale que l'overlay. */
  const [prereqModal, setPrereqModal] = useState<RushPrereqRef[] | null>(null);
  const [presenceEnabled, setPresenceEnabled] = useState(visitor?.showPresence ?? false);
  const [liveReloadKey, setLiveReloadKey] = useState(0);
  const rushLive = usePublicRushLive({ enabled: !!visitor, reloadKey: liveReloadKey });
  const handlePresenceChange = useCallback((enabled: boolean) => {
    setPresenceEnabled(enabled);
    setLiveReloadKey((key) => key + 1);
  }, []);

  /* V2a-4 — accueil de première arrivée (trois étapes, une seule fois par navigateur).
     Il ENCHAÎNE les deux sélecteurs existants : aucun second formulaire à maintenir. */
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep | null>(null);
  const [onboardingFlow, setOnboardingFlow] = useState<"character" | "alignment" | null>(null);

  // Ce que le compte sait déjà décide de l'étape — et de l'absence d'accueil.
  // Un profil complet et aligné n'a rien à déclarer ; un compte connecté n'est
  // jamais traité comme un anonyme (règle pure : `src/lib/rush-onboarding.ts`).
  const onboardingStart = resolveRushOnboardingStart(visitor);
  const onboardingAudience: OnboardingAudience = !isConnected
    ? "anonymous"
    : !visitor
      ? "connectedWithoutProfile"
      : visitor.pseudo && visitor.classe
        ? "connected"
        : "connectedPartial";
  const canPickCharacterInOnboarding =
    !visitor || !visitor.pseudo || !visitor.classe || (visitor.mules?.length ?? 0) > 0;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (onboardingStart === null) return;
    try {
      if (window.localStorage.getItem(ONBOARDING_FLAG)) return;
    } catch {
      return; // stockage indisponible : pas d accueil, jamais un blocage
    }
    const timer = setTimeout(() => setOnboardingStep(onboardingStart), 600);
    return () => clearTimeout(timer);
  }, [onboardingStart]);

  const finishOnboarding = () => {
    try {
      window.localStorage.setItem(ONBOARDING_FLAG, "1");
    } catch {
      /* le drapeau est un confort : son absence ne bloque jamais la lecture */
    }
    setOnboardingStep(null);
    setOnboardingFlow(null);
  };

  /**
   * Fin de l'étape « personnage » de l'accueil : on avance à l'alignement, que la
   * modale ait été validée, annulée ou fermée. Sans ça, l'accueil restait bloqué
   * après un « Enregistrer » (l'étape suivante n'était jamais rouverte).
   */
  const advanceOnboardingAfterCharacter = () => {
    if (onboardingFlow !== "character") return;
    setOnboardingFlow(null);
    setOnboardingStep(2);
  };

  const closeCharacterModal = () => {
    setCharacterOpen(false);
    advanceOnboardingAfterCharacter();
  };

  /** Même enchaînement pour la bascule de compte (mules déclarées). */
  const closeSwitchModal = () => {
    setSwitchOpen(false);
    advanceOnboardingAfterCharacter();
  };

  const closeAlignmentModal = () => {
    setAlignmentOpen(false);
    if (onboardingFlow === "alignment") {
      setOnboardingFlow(null);
      setOnboardingStep(3);
    }
  };

  // Overlay Floating Window state
  const [pipWin, setPipWin] = useState<Window | null>(null);
  // Faux si la fenêtre est la popup de secours (navigateur sans Document PiP ou
  // `requestWindow` refusé) → bandeau "fenêtre non épinglée" dans l'overlay.
  const [pipPinned, setPipPinned] = useState(true);

  // Modale de détail d'étape (comme le bouton (i) du guide interne)
  const [detailModalSeq, setDetailModalSeq] = useState<{
    milestone: RushMilestone;
    sequence: RushSequence;
  } | null>(null);

  // État des accordéons de ressources par étape
  const [expandedResourceSteps, setExpandedResourceSteps] = useState<Set<string>>(new Set());
  // État des accordéons conseils & notes par étape (comme le guide interne)
  const [expandedHintsSteps, setExpandedHintsSteps] = useState<Set<string>>(new Set());

  // Navigation flottante haut / position / bas (comme le guide interne)
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      const maxY = document.documentElement.scrollHeight - window.innerHeight;
      setShowScrollTop(y > 300);
      setShowScrollBottom(y < maxY - 300);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = useCallback(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "smooth" });
  }, []);

  const scrollToBottom = useCallback(() => {
    window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: "smooth" });
  }, []);

  // Chapitre affiché (pagination : une vue = un chapitre). Déclaré tôt, parce que les
  // helpers de scroll doivent pouvoir OUVRIR le chapitre d'une étape ciblée avant de
  // chercher son nœud (sinon il n'est pas dans le DOM en mode paginé).
  const [pageChapterId, setPageChapterId] = useState<string | null>(null);
  // Filtres d'affichage déclarés tôt : un saut ciblé doit toujours rendre sa cible visible.
  const [searchQuery, setSearchQuery] = useState("");
  const [hideDone, setHideDone] = useState(false);
  const seqToChapterId = useMemo(() => {
    const m = new Map<string, string>();
    for (const ms of milestones) for (const s of ms.sequences || []) m.set(s.id, ms.id);
    return m;
  }, [milestones]);

  const scrollToStep = useCallback((seqId: string) => {
    const targetMsId = seqToChapterId.get(seqId);
    if (targetMsId) {
      setPageChapterId(targetMsId);
      // Le hash du sommaire ne doit pas ramener l'effet `hashchange` sur l'ancienne page :
      // sans cette mise à jour, tout saut inter-chapitres était annulé après une navigation.
      if (typeof window !== "undefined") {
        const nextHash = `#bloc-${targetMsId}`;
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, "", nextHash);
        }
      }
    }
    setSearchQuery("");
    setHideDone(false);
    const targetSeq = milestones
      .flatMap((ms) => ms.sequences ?? [])
      .find((seq) => seq.id === seqId);
    const targetName = targetSeq?.subGuideName || targetSeq?.subGuideRef || "";
    const normalize = (value: string | null | undefined) =>
      (value ?? "").replace(/\u00a0/g, " ").trim().toLowerCase();
    let attempts = 0;
    const maxAttempts = 10;
    const tryScroll = () => {
      const el =
        document.querySelector<HTMLElement>(`[data-seq-id="${seqId}"]`) ??
        (targetName
          ? Array.from(document.querySelectorAll<HTMLElement>("[data-seq-name]")).find(
              (node) => normalize(node.getAttribute("data-seq-name")) === normalize(targetName)
            ) ?? null
          : null);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        setTimeout(() => {
          el.classList.remove("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        }, 3500);
      } else if (attempts < maxAttempts) {
        attempts++;
        setTimeout(tryScroll, 200 + attempts * 100);
      }
    };
    setTimeout(tryScroll, 100);
  }, [seqToChapterId, milestones]);

  // Completed steps & milestones (Local-First localStorage, hydraté après montage)
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());

  const [completedStepsByMs, setCompletedStepsByMs] = useState<Map<string, Set<string>>>(new Map());

  const [bookmarksByMs, setBookmarksByMs] = useState<Map<string, string>>(new Map());

  // ── Donjons : coches LOCALES (sans compte, sans base) ─────────────────────────
  // La fenêtre est la MÊME coquille que l'overlay et le dashboard ; seule la
  // persistance change (ici : `localStorage`, emplacement du personnage déclaré).
  const [dungeonStates, setDungeonStates] = useState<LocalDungeonStates>({});
  // Hydratation APRÈS le montage : le SSR ne connaît pas localStorage. Toutes les
  // préférences locales (personnage, route, progression, donjons) partent des valeurs
  // neutres ci-dessus, puis sont relues ici — plus de mismatch d'hydratation (Sentry 33).
  useEffect(() => {
    const storedCharacter = readGuestCharacter(guide.slug);
    // Le personnage actif du multi persisté en base fait foi lors d'une reprise
    // (autre appareil / rechargement) si aucun personnage local ne le contredit.
    const storedMulti = visitor
      ? pruneRushMulti(
          readRushMulti(visitor.rushMulti),
          buildRushMultiDeclared({
            main: { pseudo: visitor.pseudo, classe: visitor.classe },
            mules: visitor.mules ?? [],
          })
        )
      : null;
    let effectiveCharacter = storedCharacter;
    if (storedMulti) {
      if (storedMulti.activeSlot === "PRINCIPAL") {
        effectiveCharacter = null;
      } else {
        const activeMule = (visitor?.mules ?? []).find(
          (mule) => mule.pseudo === storedMulti.activeSlot
        );
        effectiveCharacter = activeMule
          ? {
              classId: activeMule.classe ?? null,
              pseudo: activeMule.pseudo,
              serverId: visitor?.serverId ?? null,
            }
          : null;
      }
      writeGuestCharacter(guide.slug, effectiveCharacter);
    }
    setCharacter(effectiveCharacter);
    try {
      const storedCamp = localStorage.getItem(routeStorageKey);
      setRouteCamp(storedCamp === "bontarien" || storedCamp === "brakmarien" ? storedCamp : null);
      setRouteOrder(localStorage.getItem(routeOrderKey));
    } catch {
      setRouteCamp(null);
      setRouteOrder(null);
    }
    const snapshot = readGuestProgress(guide.slug, effectiveCharacter);
    setCompletedIds(snapshot.completedIds);
    setCompletedStepsByMs(snapshot.completedStepsByMs);
    setBookmarksByMs(snapshot.bookmarksByMs);
    const storedPrefix = guestProgressPrefix(guide.slug, effectiveCharacter);
    setDungeonStates(readDungeonStates(storedPrefix));
    try {
      const storedResources = localStorage.getItem(`${storedPrefix}resources`);
      setResourceChecks(storedResources ? new Set(JSON.parse(storedResources) as string[]) : new Set());
    } catch {
      setResourceChecks(new Set());
    }
    setHydrated(true);
  }, [
    guide.slug,
    routeStorageKey,
    routeOrderKey,
    visitor?.rushMulti,
    visitor?.mules,
    visitor?.pseudo,
    visitor?.classe,
    visitor?.serverId,
  ]);
  // Quelle quête a SON panneau donjon ouvert (`null` = aucun). Aucune fenêtre globale.
  const [openDungeonPanel, setOpenDungeonPanel] = useState<string | null>(null);
  // ─── Bloc I — succès de donjon (modale pleine + mini PiP) ──────────────────
  // Le catalogue est public ; les coches sont celles du profil visiteur. Sans profil
  // public (`visitor === null`), on reste en lecture seule même si un compte est connecté.
  const achievementSignedIn = !!visitor;
  const achievementMode = achievementPanelMode({
    guildId: "public",
    isGuest: true,
    feedbackSignedIn: achievementSignedIn,
  });
  const [achievementTarget, setAchievementTarget] = useState<{
    sequenceId: string;
    dungeonKey: string;
    dungeon: DungeonAchievementDungeon;
  } | null>(null);
  const openDungeonAchievements = useCallback(
    (sequenceId: string, dungeonKey: string, dungeon: { id?: string; name?: string; bossName?: string; imageUrl?: string }) => {
      if (!dungeon.id) return;
      setAchievementTarget({
        sequenceId,
        dungeonKey,
        dungeon: {
          id: dungeon.id,
          name: dungeon.name ?? "Donjon",
          bossName: dungeon.bossName ?? null,
          imageUrl: dungeon.imageUrl ?? null,
        },
      });
    },
    []
  );
  const loadAchievementPanel = useCallback(
    async (input: DungeonAchievementPanelLoadInput) => {
      if (!achievementSignedIn) {
        const result = await getRushDungeonAchievementCatalogue(input.dungeonId);
        if (!result.success || !result.data) {
          return {
            success: false,
            error: result.error ?? "Impossible de charger les succès de ce donjon.",
          };
        }
        const data: DungeonAchievementPanelData = {
          dungeon: input.dungeon,
          achievements: result.data,
          doneIds: [],
          slot: null,
          characterName: null,
          characters: [],
          canEdit: false,
        };
        return { success: true, data };
      }
      return getMyRushDungeonAchievementPanel({
        dungeonId: input.dungeonId,
        characterSlot: input.characterSlot,
        guestPseudo: input.guestPseudo ?? character?.pseudo ?? undefined,
      });
    },
    [achievementSignedIn, character]
  );
  const toggleAchievement = useCallback((input: DungeonAchievementToggleInput) => {
    return toggleMyRushDungeonAchievement({
      dungeonAchievementId: input.achievementId,
      characterSlot: input.characterSlot,
    });
  }, []);
  // V-H — progression Ocre du visiteur connecté, chargée **à la demande** (pont voisin).
  // Le guide public ne monte jamais la modale Ocre interne ; il ouvre `PublicMetamobModal`.
  const [capturedOcreNames, setCapturedOcreNames] = useState<string[]>([]);
  /** F1 — résumé Metamob (captures + étape), séparé des blocs du guide. */
  const [ocreSnapshot, setOcreSnapshot] = useState<PublicOcreSnapshot | null>(null);
  const [ocreLoadRequested, setOcreLoadRequested] = useState(false);
  const handleOcreLoaded = useCallback((snapshot: PublicOcreSnapshot) => {
    setCapturedOcreNames(snapshot.capturedNames);
    setOcreSnapshot(snapshot);
  }, []);
  useEffect(() => {
    if (openDungeonPanel || detailModalSeq) setOcreLoadRequested(true);
  }, [openDungeonPanel, detailModalSeq]);
  // L'overlay a SA propre liste : on charge la progression Ocre dès qu'il s'ouvre,
  // pour que son panneau donjon affiche le même état que la page.
  useEffect(() => {
    if (pipWin && visitor?.metamobPseudo) setOcreLoadRequested(true);
  }, [pipWin, visitor?.metamobPseudo]);
  // F1 — la progression par Dofus montre l'Ocre en DEUX mesures : les blocs du guide et
  // les captures Metamob. On charge le résumé dès l'ouverture pour un compte qui a PROUVÉ
  // sa clé (`metamobVerified`) ; un simple pseudo lié n'a pas de clé, donc aucun appel.
  useEffect(() => {
    if (visitor?.metamobVerified) setOcreLoadRequested(true);
  }, [visitor?.metamobVerified]);
  // Changement de personnage (ou adoption d'une progression anonyme) = changement
  // d'emplacement : on relit SES coches de donjons, comme ses étapes cochées.
  useEffect(() => {
    if (!hydrated) return;
    setDungeonStates(readDungeonStates(storagePrefix));
    try {
      const storedResources = localStorage.getItem(`${storagePrefix}resources`);
      setResourceChecks(storedResources ? new Set(JSON.parse(storedResources) as string[]) : new Set());
    } catch {
      setResourceChecks(new Set());
    }
  }, [hydrated, storagePrefix]);

  // ─── Progression EN BASE (V1d) — connectés seulement ────────────────────────
  // Le navigateur reste la **source** (D1) ; la base est un **miroir**, pour que la suite
  // (V2a : « qui a coché quoi ») puisse la lire. Non connecté ⇒ aucun appel réseau.
  const characterSlot = guestCharacterSlot(character) ?? PUBLIC_SLOT_PRINCIPAL;
  // ── Avis de recherche ≤ 120 : local sans compte, profil + même serveur connecté ──
  const rushAvisSlot = visitor ? resolveRushAvisVisitorSlot(visitor.mules, character?.pseudo) : "PRINCIPAL";
  const loadRushAvis = useCallback(async (): Promise<RushAvisLoadResult> => {
    if (visitor) return loadMyRushAvis(rushAvisSlot);
    const res = await loadPublicRushAvisCatalog();
    if (!res.success) {
      return { success: false, error: res.error };
    }
    if (!res.bounties) {
      return { success: false, error: "Avis de recherche indisponible pour l'instant." };
    }
    return {
      success: true,
      bounties: res.bounties,
      checkedIds: readRushAvisLocalChecks(storagePrefix),
      doneBy: {},
    };
  }, [visitor, rushAvisSlot, storagePrefix]);
  const toggleRushAvis = useCallback(
    async (bountyId: string) => {
      if (visitor) return toggleMyRushAvis({ bountyId, characterSlot: rushAvisSlot });
      const next = toggleRushAvisLocalId(readRushAvisLocalChecks(storagePrefix), bountyId);
      writeRushAvisLocalChecks(storagePrefix, next);
      return { success: true as const };
    },
    [visitor, rushAvisSlot, storagePrefix]
  );
  const rushAvis = useRushAvisState({ load: loadRushAvis, toggle: toggleRushAvis });
  // ── Bloc J — vue « Progression Donjons » (tuile + panneau) ─────────────
  const [dungeonsOverviewOpen, setDungeonsOverviewOpen] = useState(false);
  const [dungeonsCommunity, setDungeonsCommunity] = useState<RushOverviewMember[] | null>(null);
  const dungeonsCommunityLoaded = useRef(false);
  const openDungeonsOverview = useCallback(() => {
    setDungeonsOverviewOpen(true);
    if (!visitor || dungeonsCommunityLoaded.current) return;
    dungeonsCommunityLoaded.current = true;
    void getMyRushDungeonsCommunity(characterSlot)
      .then((res) => {
        if (res.success) setDungeonsCommunity(res.members);
        else dungeonsCommunityLoaded.current = false;
      })
      .catch(() => {
        dungeonsCommunityLoaded.current = false;
      });
  }, [visitor, characterSlot]);
  const dungeonsOverviewMe = useMemo(
    () => ({
      doneKeys: Object.entries(dungeonStates)
        .filter(([, state]) => state === "done")
        .map(([key]) => key),
      flags: [...bookmarksByMs.values()],
    }),
    [dungeonStates, bookmarksByMs]
  );
  const dungeonsCounter = useMemo(
    () =>
      rushDungeonsCounter(
        buildRushDungeonsOverview({ milestones, me: dungeonsOverviewMe })
      ),
    [milestones, dungeonsOverviewMe]
  );
  const openOverviewAchievements = useCallback(
    (row: RushOverviewDungeon) => {
      const occurrence = row.occurrences.find((entry) => !entry.isOptional) ?? row.occurrences[0];
      if (!occurrence || !row.dungeonId) return;
      openDungeonAchievements(occurrence.sequenceId, row.key, {
        id: row.dungeonId,
        name: row.name,
        bossName: row.bossName ?? undefined,
        imageUrl: row.imageUrl ?? undefined,
      });
    },
    [openDungeonAchievements]
  );

  const buildProgressSnapshot = useCallback(
    () => ({
      characterSlot,
      characterName: character?.pseudo ?? null,
      classe: character?.classId ?? null,
      completedMilestones: Array.from(completedIds),
      completedSteps: Object.fromEntries(
        Array.from(completedStepsByMs, ([msId, steps]) => [msId, Array.from(steps)])
      ),
      bookmarks: Object.fromEntries(Array.from(bookmarksByMs)),
      dungeonChecks: dungeonStates,
    }),
    [characterSlot, character, completedIds, completedStepsByMs, bookmarksByMs, dungeonStates]
  );

  // Adoption : une seule fois PAR emplacement. Le serveur est déjà idempotent
  // (`createMany skipDuplicates`) ; le `Set` évite simplement de rejouer l'appel.
  const adoptedSlots = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!hydrated || !isConnected || adoptedSlots.current.has(characterSlot)) return;
    adoptedSlots.current.add(characterSlot);
    void (async () => {
      const state = await loadMyRushProgress({ characterSlot });
      if (state.success && !state.exists) {
        await adoptMyRushProgress(buildProgressSnapshot());
      }
    })();
  }, [hydrated, isConnected, characterSlot, buildProgressSnapshot]);

  // Miroir débouncé : 2 s après la dernière coche, on envoie l'état complet.
  // Pas de `flush` à la fermeture d'onglet : une server action ne survit pas à un
  // `beforeunload`, et la base reste un miroir — le navigateur n'a rien perdu.
  const firstMirrorRun = useRef(true);
  useEffect(() => {
    if (!hydrated || !isConnected) return;
    if (firstMirrorRun.current) {
      firstMirrorRun.current = false;
      return;
    }
    const timer = setTimeout(() => {
      void saveMyRushProgress(buildProgressSnapshot());
    }, 2000);
    return () => clearTimeout(timer);
  }, [hydrated, isConnected, buildProgressSnapshot]);

  // Popup « Reprendre ? » : uniquement au retour sur le guide avec un repère
  // local pré-existant — jamais juste après avoir posé le repère soi-même.
  const [continueModalOpen, setContinueModalOpen] = useState(false);
  const resumeShownThisSession = useRef(false);
  const hadBookmarkAtMount = useRef<boolean | null>(null);
  const bookmarkTouchedThisSession = useRef(false);
  useEffect(() => {
    if (hadBookmarkAtMount.current === null) {
      hadBookmarkAtMount.current = bookmarksByMs.size > 0;
    }
    if (!hadBookmarkAtMount.current || resumeShownThisSession.current || bookmarkTouchedThisSession.current) return;
    const hasAny = Array.from(bookmarksByMs.keys()).length > 0;
    if (!hasAny) return;
    resumeShownThisSession.current = true;
    const t = setTimeout(() => setContinueModalOpen(true), 1200);
    return () => clearTimeout(t);
  }, [bookmarksByMs]);

  // Tous les repères encore valides : 2+ ⇒ le popup d'arrivée propose le choix
  // au lieu de pointer arbitrairement le premier repère (26/11/2026).
  const resumeBookmarkChoices = useMemo(
    () =>
      buildRushResumeChoices({
        milestones: milestones.map((ms) => ({
          id: ms.id,
          title: ms.title,
          chapter: ms.chapter,
          chapterLabel: ms.chapterLabel,
          order: ms.order,
          blockNumber: blockNumbers.get(ms.id),
          sequences: (ms.sequences ?? []).map((seq) => ({
            id: seq.id,
            name: seq.subGuideName || seq.subGuideRef || "Quête",
            isInfo: isInfoSequence(seq),
            alignmentLabel: alignmentSeries.get(seq.id)?.label ?? null,
          })),
        })),
        bookmarks: bookmarksByMs,
        isDone: (milestoneId, seqId) =>
          completedStepsByMs.get(milestoneId)?.has(seqId) ?? false,
      }),
    [milestones, bookmarksByMs, completedStepsByMs, blockNumbers, alignmentSeries]
  );

  // Cross-window sync (broadcast channel between page and floating overlay)
  useGuideProgressSync(
    // Canal par PERSONNAGE (le préfixe porte l'emplacement) : deux personnages
    // ouverts dans deux onglets ne se marchent pas dessus.
    storagePrefix,
    guide.slug,
    { completedIds, completedStepsByMs, bookmarksByMs },
    { setCompletedIds, setCompletedStepsByMs, setBookmarksByMs }
  );

  // Filters & UI State
  /**
   * La frappe reste immédiate dans le champ ; le filtrage lit une valeur différée.
   * Même correction que le dashboard et l'overlay (26/11/2026) : chaque touche
   * re-filtrait tous les blocs de quête du guide visible.
   */
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [showResources, setShowResources] = useState(false);
  const [expandedMs, setExpandedMs] = useState<Set<string>>(() => new Set(milestones.map((ms) => ms.id)));

  // Global counts
  // Les séquences info (encarts) ne sont pas des étapes : elles ne comptent PAS dans la
  // progression — avant, elles étaient comptées mais jamais affichées, donc le guide ne
  // pouvait jamais atteindre 100 %.
  // Une étape à variantes exclusives compte pour UNE, terminée dès qu'une variante
  // est cochée : `stepCounts` porte la règle (aucune copie locale).
  const progressCounts = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const ms of milestones) {
      const steps = (ms.sequences ?? []).filter((s) => !isInfoSequence(s));
      const counts = stepCounts(steps, completedStepsByMs.get(ms.id) || []);
      total += counts.total;
      done += counts.done;
    }
    return { total, done };
  }, [milestones, completedStepsByMs]);

  const totalSequences = progressCounts.total;
  const completedCount = progressCounts.done;

  const progressPercent = totalSequences > 0 ? Math.round((completedCount / totalSequences) * 100) : 0;

  // Clés d'items consommés par les étapes validées (id sinon nom) : le bloc
  // « Ressources requises » décrémente à mesure des validations.
  const completedItemKeys = useMemo(() => {
    const set = new Set<string>();
    for (const ms of milestones) {
      const done = completedStepsByMs.get(ms.id);
      if (!done) continue;
      for (const s of ms.sequences || []) {
        if (!done.has(s.id)) continue;
        for (const key of resourceKeysForTags((s as any).activityTags)) set.add(key);
      }
    }
    return set;
  }, [milestones, completedStepsByMs]);

  // Étapes validées, tous chapitres confondus : sert à recalculer les ressources
  // « restantes » de la modale. 🐞 Avant, la page publique passait DEUX fois la
  // liste complète (`aggregateRushResources(milestones)`) : la bascule
  // « Restantes / Toutes » affichait la même chose et rien ne décrémentait à
  // mesure des validations. L'overlay, lui, passait bien les étapes terminées.
  const completedSeqIds = useMemo(() => {
    const set = new Set<string>();
    completedStepsByMs.forEach((ids) => ids.forEach((id) => set.add(id)));
    return set;
  }, [completedStepsByMs]);

  // Quêtes du guide (id DofusDB → nom + état) pour la fiche d'un succès.
  // MÊME construction que le guide interne (`RushTimelineClient`) : la pastille
  // Succès du public liste exactement les quêtes que le dashboard nomme.
  const guideQuests = useMemo<RushGuideQuestRef[]>(() => {
    const out: RushGuideQuestRef[] = [];
    for (const milestone of milestones) {
      for (const sequence of milestone.sequences ?? []) {
        for (const id of sequence.questDbIds ?? []) {
          out.push({
            id,
            name: sequence.subGuideName || `Quête ${id}`,
            done: completedSeqIds.has(sequence.id),
            sequenceId: sequence.id,
          });
        }
      }
    }
    return out;
  }, [milestones, completedSeqIds]);

  const allResources = useMemo(() => aggregateRushResources(milestones), [milestones]);

  // Séquence par id + verrou de prérequis : la MÊME règle que le guide interne
  // (`isSequenceBlockedByPrereqs`, helper partagé du module). Le public n'avait
  // aucun verrou : il laissait cocher « Le Dofus Pourpre » avant « Protection
  // divine » là où l'interne refuse (défaut signalé par le user).
  const seqById = useMemo(() => {
    const m = new Map<string, RushSequence>();
    for (const ms of milestones) for (const s of ms.sequences || []) m.set(s.id, s);
    return m;
  }, [milestones]);

  const isStepLocked = useCallback(
    (seqId: string): boolean => {
      const s = seqById.get(seqId);
      if (!s || completedSeqIds.has(seqId)) return false;
      return isSequenceBlockedByPrereqs(s, completedSeqIds, milestones);
    },
    [seqById, completedSeqIds, milestones]
  );

  /**
   * Verrou UNITAIRE : un donjon requis non coché bloque la validation de la quête.
   * La validation par bloc bypass ce verrou (décision 20/11) ; la quête seule le
   * conserve (décision 24/11). Le guide public est local : la règle est ici.
   */
  const isSeqBlockedByDungeon = useCallback(
    (seqId: string, doneKeysOverride?: string[]): boolean => {
      const s = seqById.get(seqId);
      if (!s || completedSeqIds.has(seqId)) return false;
      return sequenceDungeonProgress(
        s,
        doneKeysOverride ?? doneDungeonKeysForSequence(dungeonStates, seqId)
      ).blocked;
    },
    [seqById, completedSeqIds, dungeonStates]
  );

  /** Une quête invalidée remet ses donjons à « À faire » (efface ses occurrences). */
  const clearDungeonStatesOnInvalidate = useCallback(
    (seqId: string) => {
      setDungeonStates(clearDungeonStatesForSequence(storagePrefix, seqId));
    },
    [storagePrefix, setDungeonStates]
  );

  /** Appel différé de la validation (évite la dépendance circulaire avec `handleToggleStep`). */
  const autoValidateQuestRef = useRef<(msId: string, seqId: string, doneKeys?: string[]) => void>(
    () => {}
  );

  /** Coche / décoche une OCCURRENCE (re-cliquer retire l'état). */
  const handleSetDungeonState = useCallback(
    (sequenceId: string, dungeonKey: string, state: RushDungeonState | null) => {
      const nextStates = writeDungeonState(
        storagePrefix,
        dungeonOccurrenceKey(sequenceId, dungeonKey),
        state
      );
      setDungeonStates(nextStates);
      // ── Auto-validation (26/11/2026) : le dernier donjon requis coché valide la
      // quête, avec les clés à jour (l'état local n'est pas encore re-rendu).
      if (state === "done") {
        const owner = milestones.find((m) => m.sequences.some((s) => s.id === sequenceId));
        const seq = owner?.sequences.find((s) => s.id === sequenceId);
        const already =
          !!owner &&
          (completedSeqIds.has(sequenceId) ||
            (completedStepsByMs.get(owner.id)?.has(sequenceId) ?? false));
        if (
          owner &&
          seq &&
          !already &&
          shouldAutoValidateAfterDungeon({
            sequence: seq,
            states: nextStates,
            sequenceId,
            changedDungeonKey: dungeonKey,
            changedState: state,
          })
        ) {
          const doneKeys = [
            ...new Set([...doneDungeonKeysForSequence(nextStates, sequenceId), dungeonKey]),
          ];
          autoValidateQuestRef.current(owner.id, sequenceId, doneKeys);
        }
        return;
      }
      // ── S0-7 : un donjon qui n'est plus « fait » DÉVALIDE la quête ────────────
      // Pas de serveur ici : c'est la surface qui retire la quête de ses étapes cochées.
      const next = deselectSequenceFromProgress({
        completedStepsByMs,
        completedIds,
        milestones,
        sequenceId,
      });
      if (!next.changed) return;
      setCompletedStepsByMs(next.completedStepsByMs);
      setCompletedIds(next.completedIds);
      if (typeof window !== "undefined") {
        try {
          const stepsObj: Record<string, string[]> = {};
          next.completedStepsByMs.forEach((set, k) => {
            stepsObj[k] = Array.from(set);
          });
          localStorage.setItem(`${storagePrefix}steps`, JSON.stringify(stepsObj));
          localStorage.setItem(
            `${storagePrefix}completed_ms`,
            JSON.stringify(Array.from(next.completedIds))
          );
        } catch {}
      }
      toast.info("Donjon décoché : la quête a été dévalidée.");
    },
    [storagePrefix, completedStepsByMs, completedIds, milestones, completedSeqIds]
  );

  const remainingResources = useMemo(
    () => aggregateRushResources(milestones, completedSeqIds),
    [milestones, completedSeqIds]
  );

  // ── Rush multi-compte : besoins restants réels par personnage (localStorage) ──
  const publicAlignmentIndex = useMemo(
    () => buildRushAlignmentIndex(rawMilestones as any),
    [rawMilestones]
  );
  const publicMultiResourceCharacters = useMemo<RushMultiProgressCharacter[]>(() => {
    // Lecture localStorage uniquement APRÈS hydratation (SSR identique au 1er rendu).
    if (!hydrated || !publicMultiState) return [];
    const seqIdsByMs = new Map<string, string[]>();
    for (const ms of rawMilestones) {
      seqIdsByMs.set(ms.id, (ms.sequences ?? []).map((seq) => seq.id));
    }
    return publicMultiState.characterSlots.map((slot) => {
      const declared = declaredPublicMulti.find((entry) => entry.slot === slot);
      const active = slot === publicMultiActiveSlot;
      const completed = new Set<string>();
      if (active) {
        for (const id of completedSeqIds) completed.add(id);
      } else {
        const guestChar: GuestCharacter | null =
          slot === "PRINCIPAL"
            ? null
            : {
                classId: declared?.classe ?? null,
                pseudo: slot,
                serverId: visitor?.serverId ?? null,
              };
        const snapshot = readGuestProgress(guide.slug, guestChar);
        for (const msId of snapshot.completedIds) {
          for (const seqId of seqIdsByMs.get(msId) ?? []) completed.add(seqId);
        }
        for (const steps of snapshot.completedStepsByMs.values()) {
          for (const id of steps) completed.add(id);
        }
      }
      const fallbackCamp = routeCamp ?? visitor?.alignment ?? null;
      const fallbackOrder = routeOrder ?? visitor?.alignmentOrder ?? null;
      const resolvedRoute = resolveAlignmentRouteForProgress(publicAlignmentIndex, {
        completedSequenceIds: completed,
        declaredCamp: active ? fallbackCamp : null,
        declaredOrder: active ? fallbackOrder : null,
      });
      const camp = resolvedRoute.camp ?? fallbackCamp;
      const order =
        resolvedRoute.order ?? (camp === fallbackCamp ? fallbackOrder : null);
      return {
        slot,
        name: declared?.name ?? slot,
        classe: declared?.classe ?? null,
        isMain: slot === "PRINCIPAL",
        alignment: camp,
        alignmentOrder: order,
        completedSequenceIds: completed,
      };
    });
  }, [
    hydrated,
    publicMultiState,
    declaredPublicMulti,
    publicMultiActiveSlot,
    completedSeqIds,
    rawMilestones,
    publicAlignmentIndex,
    guide.slug,
    visitor?.serverId,
    visitor?.alignment,
    visitor?.alignmentOrder,
    routeCamp,
    routeOrder,
  ]);
  const publicMultiResourcesRemaining = useMemo(() => {
    if (!publicMultiState || publicMultiResourceCharacters.length < 2) return null;
    return aggregateRushMultiResources(rawMilestones, publicMultiResourceCharacters).map(
      (line) => ({ ...line, count: line.total })
    );
  }, [publicMultiState, publicMultiResourceCharacters, rawMilestones]);
  const publicMultiResourcesAll = useMemo(() => {
    if (!publicMultiState || publicMultiResourceCharacters.length < 2) return null;
    return aggregateRushMultiResources(rawMilestones, publicMultiResourceCharacters, {
      includeCompleted: true,
    }).map((line) => ({ ...line, count: line.total }));
  }, [publicMultiState, publicMultiResourceCharacters, rawMilestones]);
  const displayedPublicResourcesRemaining =
    publicMultiResourcesRemaining ?? remainingResources;
  const displayedPublicResourcesAll = publicMultiResourcesAll ?? allResources;

  // Bookmark / Repère personnel ("Je suis ici")
  const handleToggleBookmark = useCallback(
    (msId: string, seqId: string) => {
      bookmarkTouchedThisSession.current = true;
      setBookmarksByMs((prev) => {
        const next = new Map(prev);
        if (next.get(msId) === seqId) {
          next.delete(msId);
          toast.info("Repère retiré", { duration: 1500 });
        } else {
          next.set(msId, seqId);
          toast.success("🚩 Repère placé : « Je suis ici »", { duration: 2000 });
        }
        if (typeof window !== "undefined") {
          try {
            const obj = Object.fromEntries(next);
            localStorage.setItem(`${storagePrefix}bookmarks`, JSON.stringify(obj));
          } catch {}
        }
        return next;
      });
    },
    [storagePrefix]
  );

  // Active / Next Objective — UNE SEULE VÉRITÉ : le modèle de vue partagé du
  // module (`buildRushGuideView`) applique les règles qui font foi : repère du
  // joueur prioritaire, séquences informatives ignorées, dépendances (`prereq_text`)
  // respectées. Avant, cette page avait sa propre boucle — elle divergeait du guide
  // interne sur ces trois points.
  const bookmarkedSeqId = useMemo(() => {
    for (const ms of milestones) {
      const bmSeqId = bookmarksByMs.get(ms.id);
      if (bmSeqId && !completedSeqIds.has(bmSeqId)) return bmSeqId;
    }
    return null;
  }, [milestones, bookmarksByMs, completedSeqIds]);

  const rushView = useMemo(
    () => buildRushGuideView({ milestones, completedSeqIds, bookmarkedSeqId }),
    [milestones, completedSeqIds, bookmarkedSeqId]
  );

  const activeObjective = rushView.active;

  // Toggle step
  const handleToggleStep = useCallback(
    (msId: string, seqId: string, doneKeysOverride?: string[]) => {
      let current = new Set(completedStepsByMs.get(msId) || []);
      const was = current.has(seqId);
      // Porte de départ : sans personnage, aucune NOUVELLE coche (la lecture et la
      // décoche restent libres, pour ne pas piéger une progression héritée).
      if (!was && startState.needsCharacter) {
        setCharacterOpen(true);
        toast.error("Choisis d'abord ton personnage pour cocher tes quêtes.");
        return;
      }

      // 🚫 Même refus que le guide interne : un prérequis non terminé verrouille la
      // quête. Le garde-fou est ICI (dans l'écriture), pas seulement dans le rendu :
      // un état local trafiqué ne doit pas valider plus que la guilde.
      if (!was && isStepLocked(seqId)) {
        toast.error("Prérequis non terminé — cette quête est encore verrouillée.");
        return;
      }

      // Verrou UNITAIRE de donjon : la validation par bloc bypass, pas la quête seule.
      if (!was && isSeqBlockedByDungeon(seqId, doneKeysOverride)) {
        toast.error("Donjon requis non fait — coche-le sur la pastille Donjon de cette quête.");
        return;
      }

      was ? current.delete(seqId) : current.add(seqId);
      if (!was) {
        // Étape à variantes exclusives : une seule variante cochée (écho identique
        // au serveur). Sans ceci, les trois lignes apparaîtraient validées.
        const blockSeqs = (milestones.find((m) => m.id === msId)?.sequences || []).filter(
          (s) => !isInfoSequence(s)
        );
        current = new Set(applyChoiceExclusivity(blockSeqs, Array.from(current), [seqId]));
      }
      if (was) clearDungeonStatesOnInvalidate(seqId);

      // Ressources : valider coche les ressources de la quête, invalider les décoche.
      const seqForResources = milestones.flatMap((m) => m.sequences || []).find((s) => s.id === seqId);
      applyResourceChecksForQuest((seqForResources as any)?.activityTags, !was);

      setCompletedStepsByMs((prev) => {
        const next = new Map(prev);
        next.set(msId, current);
        if (typeof window !== "undefined") {
          try {
            const stepsObj: Record<string, string[]> = {};
            next.forEach((set, k) => {
              stepsObj[k] = Array.from(set);
            });
            localStorage.setItem(`${storagePrefix}steps`, JSON.stringify(stepsObj));
          } catch {}
        }
        return next;
      });

      const ms = milestones.find((m) => m.id === msId);
      if (ms && ms.sequences) {
        // Seules les étapes cochables comptent : un encart info n'est jamais validé, donc
        // sans ce filtre un bloc contenant un encart ne serait jamais « terminé ».
        const steps = ms.sequences.filter((s) => !isInfoSequence(s));
        const counts = stepCounts(steps, current);
        const allDone = counts.total > 0 && counts.done === counts.total;
        setCompletedIds((prev) => {
          const next = new Set(prev);
          allDone ? next.add(msId) : next.delete(msId);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(`${storagePrefix}completed_ms`, JSON.stringify(Array.from(next)));
            } catch {}
          }
          return next;
        });
      }
    },
    [completedStepsByMs, milestones, storagePrefix, isStepLocked, isSeqBlockedByDungeon, clearDungeonStatesOnInvalidate, applyResourceChecksForQuest, startState.needsCharacter]
  );
  // Auto-validation : la référence porte toujours la dernière version du handler.
  useEffect(() => {
    autoValidateQuestRef.current = (msId, seqId, doneKeys) => {
      handleToggleStep(msId, seqId, doneKeys);
    };
  }, [handleToggleStep]);

  // Toggle whole chapter
  const handleToggleChapterAll = useCallback(
    (msId: string, completeAll: boolean) => {
      if (completeAll && startState.needsCharacter) {
        setCharacterOpen(true);
        toast.error("Choisis d'abord ton personnage pour valider tes quêtes.");
        return;
      }
      const ms = milestones.find((m) => m.id === msId);
      if (!ms || !ms.sequences) return;

      const current = new Set(completedStepsByMs.get(msId) || []);
      const before = new Set(current);
      // Jamais les encarts info : ils n'ont pas de case à cocher. Et jamais une quête
      // verrouillée : « Tout valider » ne contourne pas les prérequis.
      const chapterSteps = ms.sequences.filter((s) => !isInfoSequence(s));
      const candidates = chapterSteps
        .filter((s) => !current.has(s.id) && !isStepLocked(s.id))
        .map((s) => s.id);
      // Une seule variante par étape à choix (celle déjà cochée si possible).
      const toCheck = new Set(choiceRepresentatives(chapterSteps, candidates, current));
      chapterSteps.forEach((s) => {
        if (completeAll) {
          // La validation par BLOC bypass le verrou donjon (décision 20/11) :
          // on ne filtre pas sur `isSeqBlockedByDungeon` ici.
          if (toCheck.has(s.id) || current.has(s.id)) current.add(s.id);
        } else {
          current.delete(s.id);
        }
      });

      // Une quête invalidée remet ses donjons à « À faire ».
      for (const s of ms.sequences) {
        if (isInfoSequence(s)) continue;
        if (before.has(s.id) && !current.has(s.id)) clearDungeonStatesOnInvalidate(s.id);
      }

      // Ressources : seules les quêtes réellement basculées touchent leurs coches.
      for (const s of ms.sequences) {
        if (isInfoSequence(s)) continue;
        if (before.has(s.id) === current.has(s.id)) continue;
        applyResourceChecksForQuest((s as any).activityTags, current.has(s.id));
      }

      setCompletedStepsByMs((prev) => {
        const next = new Map(prev);
        next.set(msId, current);
        if (typeof window !== "undefined") {
          try {
            const stepsObj: Record<string, string[]> = {};
            next.forEach((set, k) => {
              stepsObj[k] = Array.from(set);
            });
            localStorage.setItem(`${storagePrefix}steps`, JSON.stringify(stepsObj));
          } catch {}
        }
        return next;
      });

      setCompletedIds((prev) => {
        const next = new Set(prev);
        completeAll ? next.add(msId) : next.delete(msId);
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(`${storagePrefix}completed_ms`, JSON.stringify(Array.from(next)));
          } catch {}
        }
        return next;
      });
    },
    [completedStepsByMs, milestones, storagePrefix, isStepLocked, isSeqBlockedByDungeon, clearDungeonStatesOnInvalidate, applyResourceChecksForQuest, startState.needsCharacter]
  );

  // Toggle all steps of one quest block (comme le guide interne)
  const handleToggleBlockSteps = useCallback(
    (msId: string, seqIds: string[], completeAll: boolean) => {
      if (completeAll && startState.needsCharacter) {
        setCharacterOpen(true);
        toast.error("Choisis d'abord ton personnage pour valider tes quêtes.");
        return;
      }
      // Une quête verrouillée par un prérequis n'est jamais cochée en lot (même règle
      // que le guide interne) : on filtre la cible AVANT d'écrire quoi que ce soit.
      const unlocked = completeAll
        ? seqIds.filter((id) => {
            const s = seqById.get(id);
            if (!s || completedSeqIds.has(id)) return true;
            // La validation par BLOC bypass le verrou donjon (décision 20/11).
            return !isSequenceBlockedByPrereqs(s, completedSeqIds, milestones);
          })
        : seqIds;
      // Une étape à variantes exclusives ne valide qu'UNE variante (la première, ou
      // celle déjà cochée) : `seqIds` peut les contenir toutes.
      const blockSeqs = (milestones.find((m) => m.id === msId)?.sequences || []).filter(
        (s) => !isInfoSequence(s)
      );
      const targets = completeAll
        ? choiceRepresentatives(blockSeqs, unlocked, completedSeqIds)
        : unlocked;
      // Ressources : les quêtes réellement basculées cochent/décochent leurs ressources.
      for (const id of targets) {
        const s = seqById.get(id);
        if (s) applyResourceChecksForQuest((s as any).activityTags, completeAll);
      }
      // Une quête invalidée remet ses donjons à « À faire » (le bloc valide, lui,
      // laisse le verrou donjon de côté — décision 20/11).
      for (const id of targets) if (!completeAll) clearDungeonStatesOnInvalidate(id);
      setCompletedStepsByMs((prev) => {
        const next = new Map(prev);
        const current = new Set(next.get(msId) || []);
        targets.forEach((id) => {
          if (completeAll) current.add(id);
          else current.delete(id);
        });
        next.set(msId, current);
        if (typeof window !== "undefined") {
          try {
            const stepsObj: Record<string, string[]> = {};
            next.forEach((set, k) => {
              stepsObj[k] = Array.from(set);
            });
            localStorage.setItem(`${storagePrefix}steps`, JSON.stringify(stepsObj));
          } catch {}
        }
        return next;
      });

      const ms = milestones.find((m) => m.id === msId);
      if (ms && ms.sequences) {
        const doneSet = new Set(completedStepsByMs.get(msId) || []);
        targets.forEach((id) => {
          if (completeAll) doneSet.add(id);
          else doneSet.delete(id);
        });
        const relevant = ms.sequences.filter((s) => !isInfoSequence(s));
        const counts = stepCounts(relevant, doneSet);
        const allDone = counts.total > 0 && counts.done === counts.total;
        setCompletedIds((prev) => {
          const next = new Set(prev);
          allDone ? next.add(msId) : next.delete(msId);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(`${storagePrefix}completed_ms`, JSON.stringify(Array.from(next)));
            } catch {}
          }
          return next;
        });
      }
    },
    [completedStepsByMs, milestones, storagePrefix, seqById, completedSeqIds, isSeqBlockedByDungeon, applyResourceChecksForQuest, clearDungeonStatesOnInvalidate, startState.needsCharacter]
  );

  // Personnage déclaré → libellé affiché (icône de classe + pseudo + serveur) et
  // reprise du libellé dans les messages (remise à zéro).
  const characterClass = character?.classId ? getClass(character.classId) : null;
  /** V2a — classe du visiteur **connecté** (celle du profil, pas du personnage invité). */
  const visitorClass = visitor?.classe ? getClass(visitor.classe) : null;
  const characterLabel = character
    ? [character.pseudo || characterClass?.name || "Personnage", guestServerLabel(character.serverId)]
        .filter(Boolean)
        .join(" · ")
    : null;

  // V2a-3 — ce que montre la tuile « Personnage actif » : le personnage invité prime,
  // sinon l'identité du COMPTE (`visitor`, fusionnée depuis le bandeau V2a-1). Une seule
  // tuile, deux sources, aucune valeur inventée : sans les deux, la tuile reste le rendu
  // d'avant (progression du navigateur).
  const activeClass = characterClass ?? visitorClass;
  const activeServerId =
    hasGuestCharacter(character) && character?.serverId ? character.serverId : visitor?.serverId ?? null;
  const activeName = hasGuestCharacter(character) ? characterLabel : visitor?.pseudo ?? null;
  // Panneau Alignement public — « soi » toujours visible : personnage actif ou tous les
  // personnages du multi actif (jamais conditionnés au consentement communautaire).
  const displayName = activeName ?? characterLabel ?? (locale === "en" ? "My character" : "Mon personnage");
  const publicSelfAlignmentCharacters = useMemo<AlignmentOverviewCharacter[]>(() => {
    if (publicMultiState && publicMultiResourceCharacters.length >= 2) {
      return publicMultiResourceCharacters.map((entry) => ({
        key: `self::${entry.slot}`,
        ownerKey: "__self__",
        ownerLabel: displayName,
        name: entry.name,
        characterSlot: entry.slot,
        isMule: !entry.isMain,
        isViewer: entry.slot === publicMultiActiveSlot,
        classe: entry.classe,
        alignment: entry.alignment ?? null,
        alignmentOrder: entry.alignmentOrder ?? null,
        completedSequenceIds: entry.completedSequenceIds,
      }));
    }
    return [
      {
        key: `self::${publicMultiActiveSlot}`,
        ownerKey: "__self__",
        ownerLabel: displayName,
        name: displayName,
        characterSlot: publicMultiActiveSlot,
        isMule: publicMultiActiveSlot !== "PRINCIPAL",
        isViewer: true,
        classe: character?.classId ?? visitor?.classe ?? null,
        alignment: routeCamp ?? visitor?.alignment ?? null,
        alignmentOrder: routeOrder ?? visitor?.alignmentOrder ?? null,
        completedSequenceIds: completedSeqIds,
      },
    ];
  }, [
    publicMultiState,
    publicMultiResourceCharacters,
    publicMultiActiveSlot,
    displayName,
    character?.classId,
    visitor?.classe,
    visitor?.alignment,
    visitor?.alignmentOrder,
    routeCamp,
    routeOrder,
    completedSeqIds,
  ]);
  /**
   * Demande user du 08/11/2026 — « si je n'ai que mon main sans mule à ajouter, le pseudo doit
   * pas être cliquable ; sinon il doit proposer une modale pour changer de personnage ».
   *
   * Mesure : le pseudo ouvrait **toujours** la modale « Mon personnage », c'est-à-dire un
   * formulaire de **création** (classe + serveur + nom) — la porte de l'anonyme, qui enregistre
   * dans `localStorage`. Un compte connecté sans mule n'a pourtant **rien** à changer : on lui
   * proposait de créer un personnage alors que le sien est déjà en base.
   *
   * Trois cas conservés : anonyme ⇒ cliquable (c'est sa seule porte) ; connecté **avec** mules ⇒
   * cliquable (la modale liste d'abord « Mes personnages déclarés ») ; connecté **sans** mule ⇒
   * le pseudo redevient du texte.
   */
  const canSwitchCharacter = !visitor || (visitor.mules?.length ?? 0) > 0;

  /**
   * V2a-3 — libellé Metamob : TROIS états sortis de la règle pure `metamobState`
   * (aucune clé d'API, aucun appel réseau). La tuile ne raconte donc rien d'autre que
   * ce que le profil déclare.
   */
  const metamob = metamobState(visitor);
  const metamobLabel =
    metamob === "verified"
      ? locale === "en" ? "linked · verified" : "lié · vérifié"
      : metamob === "linked"
        ? locale === "en" ? "linked · unverified" : "lié · non vérifié"
        : locale === "en" ? "not linked" : "non renseigné";

  /**
   * V2c — libellé Rush Live : quatre états **mesurés**, jamais un compteur inventé.
   * `unavailable` (Redis muet) et `connecting` ne comptent rien ; seul `live` dit un nombre.
   */
  const rushLiveLabel = (() => {
    if (rushLive.status === "live") {
      if (rushLive.members.length === 0) {
        return locale === "en" ? "nobody online" : "personne en ligne";
      }
      return locale === "en"
        ? `${rushLive.members.length} online`
        : `${rushLive.members.length} en ligne`;
    }
    if (rushLive.status === "connecting") {
      return locale === "en" ? "connecting…" : "connexion…";
    }
    return locale === "en" ? "presence unavailable" : "présence indisponible";
  })();

  /**
   * F1 — progression PERSONNELLE par Dofus, **au grain de la quête** : le pourcentage
   * doit grimper dès qu'une quête est cochée (mesure du 20/11/2026 : le compteur par
   * blocs restait à 0 tant que les 8 quêtes du bloc n'étaient pas finies). Le guide
   * complet (`rawMilestones`) et non la route filtrée : le total d'un Dofus ne doit pas
   * changer quand on change de cité. Les succès et encarts INFO ne sont pas des quêtes.
   */
  const dofusCoverage = useMemo(
    () => computeDofusCoverage(rawMilestones, completedSeqIds, dofusIndex),
    [rawMilestones, completedSeqIds, dofusIndex]
  );
  const dofusQuestsByDofus = useMemo(
    () =>
      dofusCoverageQuestRefsByDofus(rawMilestones, dofusIndex, [
        ...dofusCoverage.cards,
        ...dofusCoverage.partial,
      ]),
    [rawMilestones, dofusIndex, dofusCoverage.cards, dofusCoverage.partial]
  );

  // Remise à zéro : les CINQ clés de progression partent ensemble (étapes cochées,
  // blocs terminés, repères, coches de donjons, ressources préparées). Un reset partiel
  // laisserait un guide à moitié coché — et une fenêtre d'overlay ouverte se réaligne
  // seule (le BroadcastChannel republie l'état vide).
  const handleResetProgress = useCallback(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(`${storagePrefix}completed_ms`);
        localStorage.removeItem(`${storagePrefix}steps`);
        localStorage.removeItem(`${storagePrefix}bookmarks`);
        localStorage.removeItem(`${storagePrefix}resources`);
      } catch {}
    }
    clearDungeonStates(storagePrefix);
    // V1d : la base suit la remise à zéro — **un** emplacement, jamais tout le profil.
    if (isConnected) void resetMyRushProgress({ characterSlot });
    setCompletedIds(new Set());
    setCompletedStepsByMs(new Map());
    setBookmarksByMs(new Map());
    setDungeonStates({});
    setResourceChecks(new Set());
    // Tous les blocs sont dépliés par défaut (retour du 20/11/2026) : replier un bloc
    // reste possible, mais on ne force plus à déplier chaque bloc à la main.
    setExpandedMs(new Set(milestones.map((ms) => ms.id)));
    setHideDone(false);
    setSearchQuery("");
    setContinueModalOpen(false);
    resumeShownThisSession.current = true;
    toast.success("Progression remise à zéro", {
      description: characterLabel
        ? `Étapes cochées, blocs terminés, repères et donjons de ${characterLabel} ont été effacés.`
        : "Étapes cochées, blocs terminés, repères et donjons ont été effacés.",
    });
  }, [storagePrefix, milestones, characterLabel, isConnected, characterSlot]);

  // ─── Personnage (facultatif) ────────────────────────────────────────────────
  // Appliquer un personnage CHANGE d'emplacement de progression : on relit ses trois
  // clés. S'il est vierge et que le visiteur avait déjà coché des étapes sans
  // personnage, on les lui RECOPIE (voir `adoptAnonymousGuestProgress`) — personne
  // ne perd son rush en déclarant son personnage.
  const applyGuestCharacter = useCallback(
    (next: GuestCharacter | null) => {
      // Formulaire vide (ou pseudo en espaces) → même effet que « Retirer » : on
      // revient à la progression du navigateur plutôt que de créer un emplacement
      // « Personnage » sans nom.
      const normalized: GuestCharacter | null = hasGuestCharacter(next)
        ? { classId: next.classId || null, pseudo: next.pseudo?.trim() || null, serverId: next.serverId ?? null }
        : null;
      // Adoption UNIQUEMENT à la première déclaration (aucun personnage enregistré) :
      // déclarer un SECOND personnage doit partir vierge, jamais hériter du premier.
      const firstDeclaration = readGuestCharacter(guide.slug) === null;
      const adopted = firstDeclaration && adoptAnonymousGuestProgress(guide.slug, normalized);
      writeGuestCharacter(guide.slug, normalized);
      setCharacter(normalized);

      const snapshot = readGuestProgress(guide.slug, normalized);
      setCompletedIds(snapshot.completedIds);
      setCompletedStepsByMs(snapshot.completedStepsByMs);
      setBookmarksByMs(snapshot.bookmarksByMs);
      // Même défaut qu'au premier rendu : tous les blocs ouverts.
      setExpandedMs(new Set(milestones.map((ms) => ms.id)));
      setCharacterOpen(false);

      const who = normalized
        ? [
            normalized.pseudo || (normalized.classId ? getClass(normalized.classId)?.name : null) || "Personnage",
            guestServerLabel(normalized.serverId),
          ]
            .filter(Boolean)
            .join(" · ")
        : null;
      if (normalized && adopted) {
        toast.success(`Progression reprise pour ${who}`, {
          description: "Les étapes déjà cochées sans personnage ont été recopiées sur ce personnage.",
        });
      } else if (normalized) {
        toast.success(`Progression locale : ${who}`, {
          description: "Ce personnage garde ses propres étapes cochées, ses blocs terminés et son repère.",
        });
      } else {
        toast.info("Personnage retiré", {
          description: "Retour à la progression du navigateur (sans personnage).",
        });
      }
    },
    [guide.slug, milestones]
  );

  const selectPublicMultiSlot = useCallback(
    (slot: string) => {
      if (slot === "PRINCIPAL") {
        applyGuestCharacter(null);
        return;
      }
      const mule = (visitor?.mules ?? []).find((entry) => entry.pseudo === slot);
      if (mule) {
        applyGuestCharacter({
          classId: mule.classe ?? null,
          pseudo: mule.pseudo,
          serverId: visitor?.serverId ?? null,
        });
      }
    },
    [applyGuestCharacter, visitor?.mules, visitor?.serverId]
  );
  const handlePublicSaveMulti = useCallback(
    async (slots: string[]) => {
      const res = await saveMyRushMulti({
        characterSlots: slots,
        activeSlot: publicMultiActiveSlot,
      });
      if (res.success) {
        setPublicRushMulti(res.rushMulti ?? null);
        const nextActive = res.rushMulti?.activeSlot;
        if (nextActive && nextActive !== publicMultiActiveSlot) selectPublicMultiSlot(nextActive);
      }
      return res;
    },
    [publicMultiActiveSlot, selectPublicMultiSlot]
  );
  const handlePublicSwitchMulti = useCallback(
    async (slot: string) => {
      const res = await switchMyRushMultiActive({ slot });
      if (res.success) {
        setPublicRushMulti(res.rushMulti ?? null);
        selectPublicMultiSlot(slot);
      }
      return res;
    },
    [selectPublicMultiSlot]
  );
  const handlePublicClearMulti = useCallback(async () => {
    const res = await clearMyRushMulti();
    if (res.success) setPublicRushMulti(null);
    return res;
  }, []);

  // Ouvrir la modale : elle repart du personnage déclaré (aucun état à préparer ici).
  /**
   * Bascule ou création ? Un **compte** a déjà son personnage et ses mules en base : on lui ouvre
   * la bascule (demande du 08/11/2026 — « cette modale est destinée au visiteur non connecté »).
   * L'anonyme, lui, n'a que le formulaire local, et c'est normal.
   */
  const openCharacterForm = useCallback(() => {
    if (visitor && (visitor.mules?.length ?? 0) > 0) {
      setSwitchOpen(true);
      return;
    }
    setCharacterOpen(true);
  }, [visitor]);

  /**
   * Accueil → personnage. Un compte **complet** n'a rien à recréer : la bascule
   * s'ouvre s'il a des mules, sinon on passe à l'alignement — jamais un
   * formulaire de création pour un personnage déjà en base. Le formulaire local
   * reste la porte de l'anonyme et du profil incomplet.
   */
  const handleOnboardingPickCharacter = useCallback(() => {
    setOnboardingFlow("character");
    setOnboardingStep(null);
    if (visitor && (visitor.mules?.length ?? 0) > 0) {
      setSwitchOpen(true);
      return;
    }
    if (!visitor || !visitor.pseudo || !visitor.classe) {
      setCharacterOpen(true);
      return;
    }
    setOnboardingFlow(null);
    setOnboardingStep(2);
  }, [visitor]);

  // Toggle chapter expansion
  const toggleChapter = (msId: string) => {
    setExpandedMs((prev) => {
      const next = new Set(prev);
      next.has(msId) ? next.delete(msId) : next.add(msId);
      return next;
    });
  };

  // Launch Overlay In-Game
  const handleLaunchOverlay = async () => {
    if (pipWin && !pipWin.closed) {
      pipWin.focus?.();
      return;
    }

    try {
      let win: Window | null = null;
      let pinned = true;
      if (isDocumentPipSupported()) {
        try {
          win = await openPipWindow({ width: 420, height: 720 });
          pinned = win !== null;
        } catch {
          win = null;
          pinned = false;
        }
      } else {
        pinned = false;
        win = openFallbackPopup({ width: 420, height: 720 });
        if (win) preparePipDocument(win);
      }

      if (!win) {
        toast.error("Impossible d'ouvrir la mini-fenêtre. Vérifiez les popups autorisées.");
        return;
      }

      win.addEventListener("unload", () => {
        setPipWin(null);
      });

      setPipPinned(pinned);
      setPipWin(win);
      if (pinned) {
        toast.success("🪟 Mini-fenêtre Overlay ouverte par-dessus votre jeu !", {
          description: "Gardez-la au-dessus de votre client Dofus pour suivre chaque étape.",
          duration: 4000,
        });
      }
    } catch (e) {
      console.error("[Overlay Launch Error]:", e);
      toast.error("Erreur lors de l'ouverture de l'overlay.");
    }
  };

  // ─── Pagination par chapitre ────────────────────────────────────────────────
  // 57 chapitres / 379 étapes : même replié, tout rendre faisait un mur de scroll qui
  // ne fera qu'empirer. Une vue = UN chapitre. Le sommaire (balise <nav>) garde les
  // 57 titres dans le HTML — rien n'est perdu pour l'indexation — et chaque chapitre a
  // une ancre partageable (`#bloc-<id>`), sans paramètre d'URL (la page reste ISR).
  const chapterPages = useMemo(() => {
    const out: { ms: RushMilestone; index: number; lead: RushMilestone[]; tail: RushMilestone[] }[] = [];
    let lead: RushMilestone[] = [];
    milestones.forEach((ms, index) => {
      if (isRushNonQuestBlock(ms.type)) {
        // Bannière : elle reste collée au chapitre qui la suit (sinon à la fin du dernier).
        if (out.length) out[out.length - 1].tail.push(ms);
        else lead.push(ms);
        return;
      }
      out.push({ ms, index, lead, tail: [] });
      lead = [];
    });
    return out;
  }, [milestones]);

  const isSearching = deferredSearchQuery.trim().length > 0;

  const currentPageIndex = useMemo(() => {
    const idx = chapterPages.findIndex((p) => p.ms.id === pageChapterId);
    return idx >= 0 ? idx : 0;
  }, [chapterPages, pageChapterId]);
  const currentPage = chapterPages[currentPageIndex];

  // Les ancres du sommaire sont partageables et le bouton « retour » du navigateur
  // refait le tour des chapitres déjà visités.
  useEffect(() => {
    const applyHash = () => {
      const id = window.location.hash.replace(/^#bloc-/, "");
      if (!id || id === pageChapterId) return;
      if (chapterPages.some((p) => p.ms.id === id)) setPageChapterId(id);
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [chapterPages, pageChapterId]);

  const goToChapterPage = useCallback((idx: number) => {
    const page = chapterPages[idx];
    if (!page) return;
    setPageChapterId(page.ms.id);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", `#bloc-${page.ms.id}`);
    }
    document.getElementById("guide-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [chapterPages]);

  // Le chapitre ouvert est la page : on le déplie **à l'arrivée sur la page**
  // (navigation, ancre, sommaire) — mais il reste **repliable** ensuite.
  // ⚠️ Avant, `isExpanded` était forcé à `true` pour la page courante : la flèche de
  // repli était alors **inerte** (retour user : « la flèche pour replier un bloc marche
  // pas sur le guide public »). La recherche, elle, fouille TOUS les chapitres (sinon
  // elle cacherait ses propres résultats) : elle déplie tout, à la volée.
  const pagedChapterId = isSearching ? null : currentPage?.ms.id ?? null;
  useEffect(() => {
    if (!pagedChapterId) return;
    setExpandedMs((prev) => (prev.has(pagedChapterId) ? prev : new Set(prev).add(pagedChapterId)));
  }, [pagedChapterId]);
  const visibleMilestones = useMemo(
    () => (isSearching || !currentPage ? milestones : [...currentPage.lead, currentPage.ms, ...currentPage.tail]),
    [isSearching, currentPage, milestones]
  );

  // ─── Bloc de la DA « Gouache Wakfu » ───────────────────────────────────────
  // EXACTEMENT la règle de l'overlay (`src/lib/rush-da-theme.ts`) : bloc nommé
  // d'abord, puis héritage en remontant la liste. Une seule vérité pour les deux
  // surfaces — c'est la parité public ↔ interne, pas une copie.
  const daTheme = useMemo(
    () => resolveRushDaTheme(milestones, currentPage?.ms.id ?? null),
    [milestones, currentPage]
  );

  // Thème exposé aux surfaces sorties de l'arbre (modales Radix portées dans
  // `document.body`, navigation flottante) : même vérité que la coque, sans
  // prop-drilling. `daScopeProps` la traduit en attributs `data-*`.
  const daThemeValue = useMemo(
    () => ({ theme: "dark" as const, block: daTheme.block, accent: daTheme.accent }),
    [daTheme.block, daTheme.accent]
  );
  const daScope = daScopeProps(daThemeValue);

  return (
    <DaThemeProvider value={daThemeValue}>
    <>
      {/* ══ COQUE DU GUIDE — la portée de la DA « Gouache Wakfu » ════════════════
          Même grammaire que l'overlay : `data-da` + `data-theme` + `data-block`
          (bloc courant, règle PARTAGÉE `resolveRushDaTheme`) — et `data-quality`
          « high », puisque le guide est une surface plein écran : le grain et les
          bords tremblés y sont autorisés (ils sont coupés dans la PiP).
          Coque à 1 360 px : `reg-shell` (1 120) reste pour almanax / bestiaire. */}
      <div
        data-da="wakfu"
        data-theme="dark"
        data-block={daTheme.block}
        /* Surface « page » : le guide public est le grand écran, pas la PiP. */
        data-host="page"
        data-quality="high"
        className="rush-guide da-grain da-guide"
        style={daTheme.accent ? ({ "--da-acc": daTheme.accent } as React.CSSProperties) : undefined}
      >
      {/* ── BANDEAU DU GUIDE — UNE seule carte (demande user, 05/11/2026) ──────
          Le titre et le panneau de contrôle vivaient dans deux cartes : le titre
          centré en haut, les contrôles dans la colonne du module. Ils n'en font
          plus qu'une, comme le guide interne. Le voile de `.da-guide-hero::after`
          garde le titre lisible quelle que soit l'image du bloc. Le panneau, lui,
          est rendu par le client : c'est ici qu'il trouve son état (route, filtre,
          personnage) sans redescendre par des props.

          V2a-3 (07/11/2026) — le bandeau d'identité de V2a-1 est FUSIONNÉ dans la
          tuile « Personnage actif ». Deux blocs qui annonçaient tous les deux
          « Personnage actif » pour la même intention étaient un doublon ; l'interne
          n'a qu'une tuile. L'identité du COMPTE reste gardée par `visitor` (un
          anonyme ne la voit pas), mais elle se lit désormais DANS la tuile. */}
      <header className="da-guide-hero" data-tour="rush-public-hero">
        <div className="da-guide-hero-inner">
          <nav aria-label="Fil d'Ariane" className="da-guide-hero-crumb">
            <Link href="/guides" className="da-kicker">
              ← {t.rushGuide.breadcrumbGuides}
            </Link>
          </nav>
          {/* L'icône du Dofus partage la LIGNE du titre (V2a-5, retour user : « pk l'icône
              du dofus sylvestre n'est pas aligné et grossis à la taille du titre »).
              « AVENTURE » reste au-dessus, le mot et le Dofus sont centrés ensemble. */}
          <h1 className="da-logo" aria-label={locale === "en" ? "Sylvan Rush adventure" : "Aventure Rush Sylvestre"}>
            <span className="da-logo-a" aria-hidden="true">
              {locale === "en" ? "Adventure" : "Aventure"}
            </span>
            <span className="da-logo-line">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/module-dofus/Dofus_Sylvestre.png"
                alt=""
                aria-hidden="true"
                width={96}
                height={96}
                className="da-guide-hero-dofus"
              />
              <span className="da-logo-b" aria-hidden="true">
                {locale === "en" ? "Sylvan Rush" : "Rush Sylvestre"}
              </span>
            </span>
          </h1>
          {/* La porte de l'espace visiteur vit ICI depuis V2a-5 — demande user : « mon
              espace visiteur doit bouger ailleurs, dans le gros bandeau Rush Sylvestre
              bien visible cliquable ». Anonyme ⇒ pas de porte (aucun compte à ouvrir). */}
          {visitor ? (
            <Link href="/espace-visiteur/general" className="da-guide-hero-cta">
              {locale === "en" ? "My visitor space →" : "Mon espace visiteur →"}
            </Link>
          ) : !isConnected ? (
            /* V2a-6 — invitation DISCRÈTE au profil visiteur : un lien, jamais une modale
               forcée. La lecture du guide reste entièrement libre. */
            <Link href="/espace-visiteur/general" className="da-guide-hero-cta" data-tour="rush-public-cta">
              {locale === "en" ? "Create my visitor profile →" : "Créer mon profil visiteur →"}
            </Link>
          ) : null}
        </div>
        <div className="da-guide-controls">
      {/* ── BARRE DU HAUT — les outils de CONTENU ────────────────────────────
          V2a-5 (07/11/2026) — demande user : « le bandeau avec les trois alignements
          bonta brak neutre doit disparaître, le conseil aussi ». Les deux sont partis :
          « Ma cité » vit dans « Options » (le choix pilote toujours la route, il n'est
          plus au premier plan) et le conseil « Niv. 200 » n'est plus affiché nulle part. */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-b border-border px-4 py-2.5 sm:px-5">
          {/* Visite guidée : rejouable à tout moment, fermable (Passer / Échap).
              Elle cible les briques de CETTE page ; connecté, deux étapes de plus
              détaillent Metamob et Rush Live. */}
          <button
            type="button"
            onClick={() => startTour("rushPublic")}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
            title={
              locale === "en"
                ? "Replay the guided tour of this guide"
                : "Revoir la visite guidée de ce guide"
            }
            aria-label={locale === "en" ? "Start the guided tour" : "Lancer la visite guidée"}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === "en" ? "Guided tour" : "Visite guidée"}</span>
          </button>

          <button
            type="button"
            data-tour="rush-public-resources"
            onClick={() => setShowResources(true)}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
            title={
              locale === "en"
                ? "Resources to prepare — follows validated steps and your manual checks"
                : "Ressources à prévoir — le calcul suit les étapes validées et vos coches manuelles"
            }
            aria-label={locale === "en" ? "Open resources to prepare" : "Ouvrir les ressources à prévoir"}
          >
            {/* Picto RÉEL du jeu (source unique `RUSH_RESOURCES_PICTO`), comme le guide
                interne et l'overlay — plus de carré Lucide `Package`. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={RUSH_RESOURCES_PICTO} alt="" aria-hidden="true" loading="lazy" className="h-3.5 w-3.5 object-contain" />
            <span>{t.rushGuide.resourcesTab}</span>
          </button>

          {/* Pense-bête — contenu édité côté GOD, lecture seule (même modale que
              le guide interne). Il remplace le conseil perdu dans la FAQ. */}
          <button
            type="button"
            onClick={() => setPenseBeteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
            title={locale === "en" ? "Things to know / to prepare before the rush" : "Les choses à savoir / à préparer avant le rush"}
          >
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{locale === "en" ? "Checklist" : "Pense-bête"}</span>
          </button>

          {/* L'interrupteur de densité a quitté cette barre en V2a-3 : il vit dans
              « Options », la rangée sous les tuiles, avec les réglages — pas avec les
              outils de contenu (Ressources, Pense-bête). Même état, même effet. */}
      </div>

      {/* ── TUILLES — les CINQ de l'interne (V2a-3) : personnage actif · alignement ·
          Metamob · Rush Live · overlay. Chacune n'affiche que ce qu'elle peut prouver.
          F3 (11/11/2026) : la rangée respire (gap-4) et, pour un ANONYME, l'espace libre
          n'est plus un trou — il porte le panneau F5 (« ce que tu gagnes »). */}
      <div className="flex flex-wrap items-stretch gap-4 px-4 py-3.5 sm:px-5">
        {/* Personnage actif — UNE tuile, DEUX sources (V2a-3) : le personnage invité
            (progression locale) quand il existe, sinon l'identité du COMPTE connecté
            (fusionnée ici depuis le bandeau V2a-1). Anonyme sans personnage ⇒ rendu
            d'avant, à l'identique. */}
        <div className="flex min-w-0 items-center gap-2.5" data-tour="rush-public-character">
          {activeClass ? (
            // Icône de classe du jeu (mêmes PNG que le profil et le dashboard).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activeClass.icon}
              alt={activeClass.name}
              title={activeClass.name}
              className="h-8 w-8 shrink-0 object-contain"
            />
          ) : (
            <UserRound className="h-8 w-8 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
          {activeServerId && getDofusServerImage(activeServerId) && (
            // Vignette du serveur déclaré (assets du jeu, WebP).
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={getDofusServerImage(activeServerId)!}
              alt=""
              title={guestServerLabel(activeServerId) ?? ""}
              loading="lazy"
              decoding="async"
              draggable={false}
              className="h-8 w-8 shrink-0 rounded-[3px] border border-border object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-muted-foreground">
              {locale === "en" ? "Active character" : "Personnage actif"}
            </p>
            {/* Le nom à gauche, les deux chiffres À DROITE sur la même ligne (retour user :
                « l'affichage niveau et succès est moche en bas, prends la place à droite »).
                `flex-wrap` : sous 390 px ils passent sous le nom au lieu de déborder. */}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              {/* Le NOM est le déclencheur du changement (V2a-5 — demande user : « pk pas
                  juste rendre cliquable son pseudo pour changer de perso »). Un vrai
                  <button> : clavier et lecteur d'écran le voient, contrairement à une div. */}
              {canSwitchCharacter ? (
                <button
                  type="button"
                  onClick={openCharacterForm}
                  className="min-w-0 max-w-full truncate text-left text-xs font-semibold text-foreground underline decoration-dotted underline-offset-2 transition-colors hover:text-accent"
                  title={
                    locale === "en"
                      ? "Class + nickname + server: each character keeps their own progress"
                      : "Classe + pseudo + serveur : chaque personnage garde sa propre progression"
                  }
                >
                  {activeName ?? (locale === "en" ? "Choose my character" : "Choisir mon personnage")}
                </button>
              ) : (
                /* Connecté sans mule : rien à changer, donc rien à cliquer (demande du
                   08/11/2026). Le pseudo reste lisible, sans affordance de bouton. */
                <span
                  className="min-w-0 max-w-full truncate text-left text-xs font-semibold text-foreground"
                  title={
                    locale === "en"
                      ? "Declare a mule in your visitor space to switch character"
                      : "Déclare une mule dans ton espace visiteur pour changer de personnage"
                  }
                >
                  {activeName}
                </span>
              )}
              {/* Identité du COMPTE — `visitor` est le SEUL garde. */}
              {visitor ? (
                <span
                  className="ml-auto shrink-0 text-[11px] text-muted-foreground"
                  title={
                    locale === "en"
                      ? `Level ${formatDofusLevel(visitor.level)} · ${visitor.successPoints ?? "—"} success points`
                      : `Niveau ${formatDofusLevel(visitor.level)} · ${visitor.successPoints ?? "—"} points de succès`
                  }
                >
                  <span className="font-mono font-medium text-foreground">{formatDofusLevel(visitor.level)}</span>{" "}
                  {locale === "en" ? "lvl" : "niv."}
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono font-medium text-foreground">{visitor.successPoints ?? "—"}</span>{" "}
                  {locale === "en" ? "SP" : "pts"}
                </span>
              ) : null}
            </div>
            {!activeName && (
              <span className="block text-[11px] text-muted-foreground">
                {locale === "en"
                  ? "Progress saved for this browser"
                  : "Progression enregistrée pour ce navigateur"}
              </span>
            )}
          </div>
          {hasGuestCharacter(character) && (
            <button
              type="button"
              onClick={() => applyGuestCharacter(null)}
              aria-label={locale === "en" ? "Remove the character" : "Retirer le personnage"}
              title={
                locale === "en"
                  ? "Reset to browser progress (no character)"
                  : "Revenir à la progression du navigateur (sans personnage)"
              }
              className="shrink-0 rounded-[4px] p-1.5 text-muted-foreground transition-colors hover:text-foreground"
            >
              <Eraser className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <GuestCharacterModal
            open={characterOpen}
            onClose={closeCharacterModal}
            // Un compte partiel repart de ce qu'il a déjà déclaré : aucune double saisie.
            initial={
              hasGuestCharacter(character)
                ? character
                : visitor
                  ? { classId: visitor.classe, pseudo: visitor.pseudo, serverId: visitor.serverId }
                  : null
            }
            locale={locale}
            onSubmit={(next) => {
              applyGuestCharacter(next);
              // « Enregistrer » ne passe pas par `onClose` : sans cet appel,
              // l'accueil s'arrêtait après le personnage.
              advanceOnboardingAfterCharacter();
            }}
            mules={visitor?.mules ?? []}
            defaultServerId={visitor?.serverId ?? null}
          />
          {/* Bascule de personnage du COMPTE (demande du 08/11/2026) : la modale ci-dessus est
              le formulaire de l'anonyme (localStorage) ; un compte, lui, choisit parmi ce qui
              existe déjà en base. */}
          <CharacterSwitchModal
            open={switchOpen}
            onClose={closeSwitchModal}
            locale={locale}
            mainCharacter={
              visitor?.pseudo ? { pseudo: visitor.pseudo, classe: visitor.classe ?? null } : null
            }
            mules={visitor?.mules ?? []}
            activePseudo={hasGuestCharacter(character) ? characterLabel : visitor?.pseudo ?? null}
            onPickMain={() => {
              setSwitchOpen(false);
              applyGuestCharacter(null);
              advanceOnboardingAfterCharacter();
            }}
            onPickMule={(mule) => {
              setSwitchOpen(false);
              applyGuestCharacter({
                classId: mule.classe ?? null,
                pseudo: mule.pseudo,
                serverId: visitor?.serverId ?? null,
              });
              advanceOnboardingAfterCharacter();
            }}
          />
          <PublicOcreDungeonBridge
            enabled={ocreLoadRequested && !!visitor?.metamobPseudo}
            onLoaded={handleOcreLoaded}
          />
          <PublicMetamobModal
            open={metamobOpen}
            onClose={() => setMetamobOpen(false)}
            metamobPseudo={visitor?.metamobPseudo ?? null}
            verified={metamob === "verified"}
          />
          {/* V2c — qui est en ligne sur le même serveur, et le consentement qui décide
              d'y figurer. Le flux est déjà abonné plus haut (`usePublicRushLive`). */}
          <PublicRushLiveModal
            open={rushLiveOpen}
            onClose={() => setRushLiveOpen(false)}
            status={rushLive.status}
            members={rushLive.members}
            presenceEnabled={presenceEnabled}
            onPresenceChange={handlePresenceChange}
            selfPseudo={visitor?.pseudo ?? null}
            locale={locale}
          />
          <RushDungeonsOverviewModal
            open={dungeonsOverviewOpen}
            onClose={() => setDungeonsOverviewOpen(false)}
            milestones={milestones}
            me={dungeonsOverviewMe}
            members={visitor ? dungeonsCommunity : null}
            mode={visitor ? "visitor" : "guest"}
            locale={locale}
            daScope={daScope}
            routeLabel={rushView.alignment?.label ?? null}
            onGoToStep={(sequenceId) => {
              setDungeonsOverviewOpen(false);
              scrollToStep(sequenceId);
            }}
            onOpenAchievements={openOverviewAchievements}
          />
          <RushAvisModal
            open={rushAvis.open}
            onClose={rushAvis.closeModal}
            mode={visitor ? "visitor" : "guest"}
            bounties={rushAvis.bounties}
            checkedIds={rushAvis.checkedIds}
            doneBy={rushAvis.doneBy}
            onToggle={rushAvis.toggleBounty}
            pendingId={rushAvis.pendingId}
            loading={rushAvis.loading}
            error={rushAvis.error}
            onRetry={rushAvis.refresh}
            characterLabel={character?.pseudo ?? visitor?.pseudo ?? null}
            locale={locale}
            daScope={daScope}
          />
          {/* F6 — la liste des prérequis, dans la MÊME modale que l'overlay. */}
          {prereqModal ? (
            <RushOverlayPrereqModal
              prereqs={prereqModal}
              isDone={(id) => completedSeqIds.has(id)}
              onGoTo={(seqId) => {
                scrollToStep(seqId);
                setPrereqModal(null);
              }}
              onClose={() => setPrereqModal(null)}
            />
          ) : null}
          {/* V2a-4 — l'alignement se règle pour TOUT LE MONDE : écrit sur le profil quand
              un compte est connecté, conservé localement (et appliqué à la route) sinon. */}
          <RushOptionsModal
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
            locale={locale}
            hideDone={{
              enabled: hideDone,
              onToggle: () => setHideDone((value) => !value),
            }}
            onReplayOnboarding={() => setOnboardingStep(1)}
            onStartTour={() => startTour("rushPublic")}
            onOpenAlignment={() => setAlignmentOpen(true)}
            onExport={!visitor ? handleExportProgress : undefined}
            onImport={!visitor ? () => importInputRef.current?.click() : undefined}
          />
          <PublicAlignmentModal
            open={alignmentOpen}
            onClose={closeAlignmentModal}
            alignment={visitor?.alignment ?? routeCamp}
            alignmentOrder={visitor?.alignmentOrder ?? routeOrder}
            locale={locale}
            localOnly={!visitor}
            onLocalSave={handleLocalAlignment}
          />
          {/* V2a-4 — accueil de première arrivée : trois étapes qui enchaînent les deux
              sélecteurs ci-dessus. Jamais forcé : « Passer » ferme et l accueil ne revient
              plus (drapeau local). */}
          <PublicOnboardingModal
            open={onboardingStep !== null}
            step={onboardingStep ?? 1}
            locale={locale}
            audience={onboardingAudience}
            canPickCharacter={canPickCharacterInOnboarding}
            onPickCharacter={handleOnboardingPickCharacter}
            onPickAlignment={() => {
              setOnboardingFlow("alignment");
              setOnboardingStep(null);
              setAlignmentOpen(true);
            }}
            onNext={() => setOnboardingStep(2)}
            onFinish={finishOnboarding}
            onSkip={finishOnboarding}
            onBack={() =>
              setOnboardingStep((step) => (step && step > 1 ? ((step - 1) as OnboardingStep) : step))
            }
          />
        </div>

        {/* Alignement — V2a-4 : cliquable pour TOUT LE MONDE. Connecté, la modale écrit
            `PublicProfile.alignment` ; anonyme, le choix reste local et pilote la route
            (demande user : « le mode non connecté alignement pas cliquable chef »).
            Sans choix déclaré, la tuile montre ce que le guide a DÉJÀ donné (les quêtes). */}
        {(() => {
          const declared = visitor?.alignment
            ? getAlignment(visitor.alignment)
            : routeCamp
              ? getAlignment(routeCamp)
              : null;
          const label = declared?.name ?? rushView.alignment?.label ?? (locale === "en" ? "Neutral" : "Neutre");
          const tier = rushView.alignment?.level ?? 0;
          const crest = declared?.icon ?? rushView.alignment?.crestSrc ?? alignmentCrest(null);
          const body = (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={crest}
                alt=""
                width={32}
                height={32}
                className="h-8 w-8 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="text-[11px] text-muted-foreground">
                  {locale === "en" ? "Alignment" : "Alignement"}
                </p>
                <span className="block truncate text-xs font-semibold text-foreground">
                  {label}
                  {tier > 0 && (
                    <>
                      {" "}
                      <span className="reg-mono font-normal text-muted-foreground">
                        · {locale === "en" ? "tier" : "tranche"} {tier}
                      </span>
                    </>
                  )}
                  {!declared && !rushView.alignment && (
                    <span className="font-normal text-muted-foreground">
                      {" "}
                      · {locale === "en" ? "no alignment quest yet" : "aucune quête validée"}
                    </span>
                  )}
                </span>
              </div>
            </>
          );
          return (
            <button
              type="button"
              data-tour="rush-public-alignment"
              onClick={() => setAlignmentOpen(true)}
              title={locale === "en" ? "Set my alignment" : "Changer mon alignement"}
              className="-mx-1 flex min-w-0 items-center gap-2.5 rounded-[4px] px-1 py-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent/50"
            >
              {body}
            </button>
          );
        })()}

        {visitor ? (
          <span aria-hidden="true" className="hidden w-px self-stretch bg-border md:block" />
        ) : null}

        {/* Metamob — ce que le PROFIL déclare, rien de plus (V2a-3), CLIQUABLE depuis V2a-5.
            Demande du 08/11/2026 : le geste doit ouvrir la modale **ici**, « sans aller dans
            son profil ». Il ouvre `PublicMetamobModal` (composant voisin), qui porte le
            formulaire et appelle `updatePublicMetamob` : ce fichier-ci n'importe toujours
            AUCUN `@/server/` (verrou `rush-public-parity` intact). */}
        {visitor ? (
          <button
            type="button"
            data-tour="rush-public-metamob"
            onClick={() => setMetamobOpen(true)}
            className="-mx-1 flex min-w-0 items-center gap-2.5 rounded-[4px] px-1 py-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent/50"
            title={
              metamob === "none"
                ? locale === "en"
                  ? "Link my Metamob account"
                  : "Lier mon compte Metamob"
                : locale === "en"
                  ? "Manage my Metamob link"
                  : "Gérer ma liaison Metamob"
            }
          >
            {/* Asset Ocre du jeu, posé NU (le même que le guide interne). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/icons/ocre.png"
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">Metamob</p>
              <span
                className={cn(
                  "block truncate text-xs font-semibold",
                  metamob === "none"
                    ? "text-muted-foreground underline decoration-dotted underline-offset-2"
                    : "text-foreground"
                )}
              >
                {metamob === "none"
                  ? locale === "en"
                    ? "link my Metamob →"
                    : "lier mon Metamob →"
                  : metamobLabel}
              </span>
            </div>
          </button>
        ) : null}

        {visitor ? (
          <span aria-hidden="true" className="hidden w-px self-stretch bg-border md:block" />
        ) : null}

        {/* Rush Live — V2c : une room par serveur, un consentement (`showPresence`), un flux
            SSE. La tuile dit un état MESURÉ : « N en ligne », « personne en ligne »,
            « connexion… » ou « présence indisponible » — jamais un 0 fabriqué. Connectés
            seulement (demande user : « le mode non connecté n'aura juste pas le rush live »). */}
        {visitor ? (
          <button
            type="button"
            data-tour="rush-public-rush-live"
            onClick={() => setRushLiveOpen(true)}
            className="-mx-1 flex min-w-0 items-center gap-2.5 rounded-[4px] px-1 py-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent/50"
            title={
              locale === "en"
                ? "Visitors of your server who are online"
                : "Les visiteurs de ton serveur qui sont en ligne"
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/dofus/modules/guild.png"
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="h-8 w-8 shrink-0 object-contain"
            />
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">Rush Live</p>
              <span
                className={cn(
                  "block truncate text-xs font-semibold",
                  rushLive.status === "live" ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {rushLiveLabel}
              </span>
            </div>
          </button>
        ) : null}

        {visitor ? (
          <span aria-hidden="true" className="hidden w-px self-stretch bg-border md:block" />
        ) : null}

        {/* Bloc J — « Progression Donjons », entre « Rush Live » et « Ouvrir Overlay ». */}
        <RushDungeonsProgressTile
          done={dungeonsCounter.done}
          total={dungeonsCounter.total}
          onClick={openDungeonsOverview}
          locale={locale}
        />
        <span aria-hidden="true" className="hidden w-px self-stretch bg-border md:block" />
        <button
          type="button"
          onClick={rushAvis.openModal}
          className="-mx-1 flex min-w-0 items-center gap-2.5 rounded-[4px] px-1 py-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
          title={
            locale === "en"
              ? "Wanted bounties level 120 or less: check them and see who did them"
              : "Avis de recherche de niveau 120 ou moins — à cocher et voir qui les a faits"
          }
          aria-label={locale === "en" ? "Wanted bounties level 120 or less" : "Avis de recherche niveau 120 ou moins"}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/avis/avitons.png" alt="" aria-hidden="true" loading="lazy" className="h-8 w-8 shrink-0 object-contain" />
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">
              {locale === "en" ? "Wanted bounties" : "Avis de recherche"}
            </p>
            <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
              ≤ 120
              <ChevronRight className="w-3 h-3 text-success/60 shrink-0" />
            </span>
          </div>
        </button>
        <span aria-hidden="true" className="hidden w-px self-stretch bg-border md:block" />

        {/* Lancer l'overlay en jeu - une seule action mise en avant par écran. Plus de
            `ml-auto` : il créait un grand vide entre « Rush Live » et le bouton (retour
            user). Le bouton suit la rangée, et l'icône est le picto RÉEL du module Guide
            (`/assets/dofus/modules/guide.png`) — plus le glyphe générique `Sparkles`. */}
        <button
          type="button"
          data-tour="rush-public-overlay"
          onClick={handleLaunchOverlay}
          className="group inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-[6px] border border-success/60 bg-success px-3 py-1.5 text-left text-success-foreground shadow-sm transition-colors hover:bg-success/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success/60"
          title={
            locale === "en"
              ? "Opens the guide in a floating mini-window, always on top over Dofus (no install)"
              : "Ouvre le guide dans une mini-fenêtre flottante, toujours au-dessus de Dofus (sans rien installer)"
          }
          aria-label={locale === "en" ? "Open the overlay" : "Ouvrir l'overlay"}
        >
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-background/20">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/dofus/modules/guide.png"
              alt=""
              aria-hidden="true"
              loading="lazy"
              className="h-4 w-4 shrink-0 object-contain"
            />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold leading-tight">
              {locale === "en" ? "Open Overlay" : "Ouvrir Overlay"}
            </span>
            <span className="text-[10px] font-medium leading-tight text-success-foreground/85">
              {locale === "en" ? "In-game, above Dofus" : "En jeu, par-dessus Dofus"}
            </span>
          </span>
        </button>

        {/* F5 (chantier 4) — l'espace libre de la rangée anonyme dit ce qu'un profil
            apporte, sans second bouton : le CTA reste celui du bandeau (une seule action
            mise en avant par écran). Masqué sur mobile, où la rangée se replie déjà et où
            le CTA du bandeau suffit. Aucun contrôle mort : ce bloc ne s'ouvre pas. */}
        {!visitor && !isConnected ? (
          <div className="hidden min-w-0 flex-1 items-center border-l border-border pl-4 md:flex">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-foreground">
                {locale === "en" ? "With a visitor profile" : "Avec un profil visiteur"}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {locale === "en"
                  ? "Visitors of your server see the quests you validated, the one in progress and your dungeons · progress saved across devices · Metamob Ocre."
                  : "Les visiteurs de ton serveur voient tes quêtes validées, celle en cours et tes donjons · progression sauvegardée d'un appareil à l'autre · Metamob Ocre."}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Porte de départ persistante — l'accueil peut être passé, cette carte reste. */}
      <RushStartHerePanel
        state={startPanelState}
        characterName={character?.pseudo ?? visitor?.pseudo ?? null}
        nextStep={
          startNextDismissed || !rushView.active
            ? null
            : {
                title: rushView.active.title,
                blockTitle: rushView.active.blockTitle,
                onGo: () => scrollToStep(rushView.active!.id),
              }
        }
        onPickCharacter={() => {
          setOnboardingStep(null);
          openCharacterForm();
        }}
        onPickAlignment={() => setAlignmentOpen(true)}
        onDismissAlignment={() => setStartAlignmentDismissed(true)}
        onDismissNext={() => setStartNextDismissed(true)}
        profileHref={!isConnected ? "/espace-visiteur/general" : null}
        locale={locale}
      />

      {/* ── RECHERCHE + OPTIONS — la rangée de l'anatomie interne (V2a-3) ─────
          Elle vivait plus bas, dans la colonne du détail ; le brief du 06/11 la veut
          entre le haut du panneau (tuiles) et la progression. Même état, mêmes
          gestionnaires : seul l'emplacement change. `Options` ne porte que des
          réglages qui EXISTENT côté visiteur — aujourd'hui un seul (la densité) ;
          V2a-4 y branchera « Revoir le tour ».
          F4 (11/11/2026) : la rangée respire (gap et hauteur augmentés, champ plus
          large) — le champ et « Options » ne sont plus collés. */}
      <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:gap-4 sm:px-5" data-tour="rush-public-search">
        <div className="relative min-w-0 flex-1 sm:max-w-lg">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.rushGuide.searchPlaceholder}
            aria-label={locale === "en" ? "Search the guide" : "Rechercher dans le guide"}
            className="h-9 w-full rounded-[4px] border border-border bg-surface pl-9 pr-9 text-xs text-foreground transition-colors placeholder:text-muted-foreground focus:border-accent focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={locale === "en" ? "Clear search" : "Effacer la recherche"}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[3px] p-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Bascule visible « masquer les étapes faites » : libellé complet + compteur,
            même composant que le dashboard et l'overlay. */}
        <RushHideDoneToggle
          hidden={hideDone}
          onToggle={() => setHideDone((value) => !value)}
          count={completedCount}
          locale={locale}
        />

        <button
          type="button"
          data-tour="rush-public-options"
          onClick={() => setOptionsOpen(true)}
          aria-label={locale === "en" ? "Guide options" : "Options du guide"}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground"
        >
          <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Options</span>
        </button>

        {/* F2 — l'entrée « Importer » ouvre ce champ ; il reste hors du flux et du clavier
            (le geste est le menu, accessible). */}
        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={handleImportFile}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>

      {/* ── PROGRESSION — UNE seule barre, pleine largeur ────────────────────
          Elle vivait en 160 px dans la rangée d'actions, et un second
          `reg-progress` la répétait plus bas : mesuré le 05/11/2026, deux
          barres pour la même donnée. Il n'en reste qu'une. */}
      <div className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2.5 sm:px-5" data-tour="rush-public-progress">
        <span className="text-[11px] text-muted-foreground">
          {locale === "en" ? "Local progress" : "Progression locale"}
        </span>
        <span className="reg-mono text-sm tabular-nums text-foreground">{progressPercent} %</span>
        <span className="reg-mono text-xs tabular-nums text-muted-foreground">
          ({completedCount} / {totalSequences} {locale === "en" ? "steps" : "étapes"})
        </span>
        <div
          className="h-1.5 min-w-[8rem] flex-1 overflow-hidden rounded-[2px] bg-elevated"
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={locale === "en" ? "Guide progress" : "Progression du guide"}
        >
          <span className="block h-full bg-success transition-all duration-300" style={{ width: `${progressPercent}%` }} />
        </div>
        <ResetProgressButton
          onReset={handleResetProgress}
          label={locale === "en" ? "Reset progress" : "Réinitialiser la progression"}
          confirmLabel={locale === "en" ? "Erase everything?" : "Effacer toute la progression ?"}
          yesLabel={locale === "en" ? "Yes, erase all" : "Oui, tout effacer"}
          cancelLabel={locale === "en" ? "Cancel" : "Annuler"}
        />
      </div>
    </div>
      </header>
      {/* ── PROGRESSION PAR DOFUS — une seule carte (chantier 4) : vue « Moi » pour tout le
          monde, vue « Communauté » pour un compte connecté (chargée à la demande). Chaque
          Dofus ouvre sa fiche ; l'Ocre y montre deux mesures séparées (blocs / captures). */}
      <div className="px-4 pb-3 sm:px-5" data-tour="rush-public-multi">
        {visitor ? (
          <RushMultiControl
            declared={declaredPublicMulti}
            state={publicMultiState}
            activeSlot={publicMultiActiveSlot}
            onSave={handlePublicSaveMulti}
            onSwitch={handlePublicSwitchMulti}
            onClear={handlePublicClearMulti}
            profileHref="/espace-visiteur/mules"
            locale={locale}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2.5 rounded-[6px] border border-border bg-surface px-3 py-2.5 text-[11px] text-muted-foreground">
            <Users className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              {locale === "en"
                ? "Account required to sync your progress and play a multi-account rush (2 to 8 declared characters with a class)."
                : "Compte requis pour synchroniser ta progression et jouer en multi-compte (2 à 8 personnages déclarés avec une classe)."}
            </span>
            <Link
              href="/espace-visiteur/general"
              className="shrink-0 font-semibold text-accent underline-offset-2 hover:underline"
            >
              {locale === "en" ? "Create my visitor profile" : "Créer mon profil visiteur"}
            </Link>
          </div>
        )}
      </div>
      <div className="px-4 pb-4 sm:px-5" data-tour="rush-public-alignment-overview">
        <PublicAlignmentSection
          milestones={rawMilestones}
          completedSeqIds={completedSeqIds}
          meName={displayName}
          meClasse={character?.classId ?? visitor?.classe ?? null}
          meAlignment={routeCamp ?? visitor?.alignment ?? null}
          meAlignmentOrder={routeOrder ?? visitor?.alignmentOrder ?? null}
          canSeeCommunity={isConnected}
          selfCharacters={publicSelfAlignmentCharacters}
          onChangeAlignment={() => setAlignmentOpen(true)}
          onGoToSequence={scrollToStep}
          locale={locale}
        />
      </div>
      <div className="px-4 pb-4 sm:px-5 lg:px-6" data-tour="rush-public-dofus-progress">
        <PublicDofusProgressPanel
          milestones={rawMilestones}
          completedSeqIds={completedSeqIds}
          bookmarkedSeqId={bookmarkedSeqId}
          cards={dofusCoverage.cards}
          partial={dofusCoverage.partial}
          questsByDofus={dofusQuestsByDofus}
          ocreSnapshot={ocreSnapshot}
          canSeeCommunity={isConnected}
          metamobVerified={!!visitor?.metamobVerified}
          selfName={character?.pseudo ?? visitor?.pseudo ?? null}
          onGoToSequence={scrollToStep}
          locale={locale}
        />
      </div>
      <div className="da-guide-grid">
        {/* Sommaire : colonne de gauche, au langage du dock. Le MÊME composant
            servira au guide interne (E4) : aucune variante « public ». */}
        <RushChapterNav
          milestones={milestones}
          completedSeqIds={completedSeqIds}
          selectedMilestoneId={currentPage?.ms.id ?? null}
          onSelectMilestone={(id) => {
            const idx = chapterPages.findIndex((p) => p.ms.id === id);
            if (idx >= 0) goToChapterPage(idx);
          }}
        />
        <div className="da-guide-main">
      {/* ── COLONNE DU DÉTAIL ─────────────────────────────────────────────────
          Le champ « Rechercher une quête » et l'interrupteur de densité ont rejoint
          le panneau du haut en V2a-3 (anatomie du guide interne) : un seul état
          `searchQuery`, un seul endroit pour le saisir — pas deux champs pour la
          même recherche.
          ⚠️ Cette colonne n'est PAS collante (mesure du 22/09 : une barre collante
          de 337 px recouvrait le rail) : c'est le rail de droite qui reste affiché
          pendant la lecture du chapitre. */}

      {/* ── CHAPTERS & QUEST BLOCKS ── */}
      {/* ── LE DÉTAIL, CHAPITRE PAR CHAPITRE ──
          La vue ci-dessus dit où l'on en est ; ici, le contenu complet : chaque
          quête, chaque étape, ses tags, ses donjons. */}
      <h2 className="reg-eyebrow mb-4" id="guide-detail">Le détail, chapitre par chapitre</h2>

      {/* ── SOMMAIRE SUPPRIMÉ (retour user 22/09 : « vire aussi le sommaire inutile »).
          Il ne portait que la liste des chapitres et leur avancement : deux
          informations déjà rendues par le rail de droite (`RushChapterSidebar` :
          chapitres, avancement « n/N » par chapitre, clic = navigation) et par le
          pager haut/bas. Les ancres `#bloc-<id>` restent posées sur chaque bloc de
          chapitre : les liens partagés continuent de fonctionner. */}

      {/* ── PAGER (haut) : on enchaîne les chapitres sans remonter la page. ── */}
      {!isSearching && chapterPages.length > 1 && currentPage && (
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-border pb-3">
          <button
            type="button"
            disabled={currentPageIndex <= 0}
            onClick={() => goToChapterPage(currentPageIndex - 1)}
            className="rounded-[3px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default"
          >
            ‹ Précédent
          </button>
          <span className="min-w-0 text-center">
            <span className="reg-mono text-[11px] text-muted-foreground">
              {currentPageIndex + 1} / {chapterPages.length}
            </span>
            <span className="block truncate text-[13px] font-bold text-foreground">{currentPage.ms.title}</span>
          </span>
          <button
            type="button"
            disabled={currentPageIndex >= chapterPages.length - 1}
            onClick={() => goToChapterPage(currentPageIndex + 1)}
            className="rounded-[3px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default"
          >
            Suivant ›
          </button>
        </div>
      )}

      {/* ── CONTENU + PANNEAU DE DROITE ──
          Même grammaire que le guide interne : le contenu du chapitre à gauche, la
          sidebar PARTAGÉE à droite (chapitres, progression, donjons & métiers à
          prévoir, objets requis avec bascule Restantes/Toutes). Sur petit écran elle
          passe sous le contenu — aucune information perdue, aucun doublon de rendu. */}
      <div className="min-w-0 space-y-6" data-tour="rush-public-chapters">
        {visibleMilestones.map((ms) => {
          const blockNumber = blockNumbers.get(ms.id) ?? 0;
          const isDone = completedIds.has(ms.id);
          const isExpanded = isSearching || expandedMs.has(ms.id);
          const doneSteps = completedStepsByMs.get(ms.id) || new Set();
          const sequences = ms.sequences || [];
          // Étapes RÉELLEMENT cochables : les encarts info ne comptent pas dans la
          // progression (ni « n/N », ni pourcentage, ni « toutes les étapes »).
          const chapterSteps = sequences.filter((s) => !isInfoSequence(s));

          // Regroupement des séquences en blocs de quête (encarts info compris : ils se
          // lisent à leur place dans le flux).
          let questBlocks = groupSequencesIntoQuests(sequences, doneSteps);

          // Filtrage par recherche
          if (deferredSearchQuery.trim().length > 0) {
            const q = deferredSearchQuery.toLowerCase();
            questBlocks = questBlocks.filter(
              (b) =>
                b.questName.toLowerCase().includes(q) ||
                b.sequences.some(
                  (s) =>
                    (s.tips && s.tips.toLowerCase().includes(q)) ||
                    (s.note && s.note.toLowerCase().includes(q)) ||
                    (s.dungeons && s.dungeons.some((d) => d.name.toLowerCase().includes(q)))
                )
            );
          }

          // Filtrage « masquer ce qui est terminé » (même état que la vue partagée).
          // ⚠️ Une recherche montre AUSSI les blocs faits : masquer pendant une
          // recherche ferait croire que la quête n'existe pas (parité dashboard).
          const hiddenDoneBlocks =
            hideDone && !deferredSearchQuery.trim() ? questBlocks.filter((b) => b.isDone).length : 0;
          if (hideDone && !deferredSearchQuery.trim()) {
            questBlocks = questBlocks.filter((b) => !b.isDone);
          }

          // Sections contiguës par cité / Ordre : la MÊME règle que le dashboard et
          // l'overlay (`alignmentSectionFor`). Fail-closed : si un seul bloc n'a pas de
          // série (encart info, quête commune), on garde l'ordre du guide.
          const blockSections = questBlocks.map((block) =>
            alignmentSectionFor(block.sequences, alignmentSeries)
          );
          const canGroupBlocks =
            blockSections.length > 0 && blockSections.every((section) => section.key !== "commun");
          const questBlockGroups: Array<{
            key: string;
            label: string | null;
            blocks: typeof questBlocks;
          }> = [];
          questBlocks.forEach((block, index) => {
            const section = blockSections[index];
            const last = questBlockGroups[questBlockGroups.length - 1];
            const key = canGroupBlocks ? section.key : "ordre-du-guide";
            if (last && last.key === key) last.blocks.push(block);
            else
              questBlockGroups.push({
                key,
                label: canGroupBlocks ? section.label : null,
                blocks: [block],
              });
          });

          if (questBlocks.length === 0 && (deferredSearchQuery.trim().length > 0 || hideDone)) {
            // Une recherche sans résultat garde le message global ; « masquer les
            // étapes faites » ne doit JAMAIS laisser une grande zone noire.
            if (deferredSearchQuery.trim().length > 0) return null;
            const allChapterDone =
              chapterSteps.length > 0 && chapterSteps.every((s) => doneSteps.has(s.id));
            const doneCount = chapterSteps.filter((s) => doneSteps.has(s.id)).length;
            if (!allChapterDone) {
              // Tous les blocs de la ROUTE visible sont faits, mais le chapitre garde
              // des quêtes d'une autre route : un état compact, pas un trou.
              return (
                <div key={ms.id} id={`bloc-${ms.id}`} className="px-4 py-3 sm:px-6">
                  <div className="flex flex-col gap-2 rounded-[6px] border border-success/30 bg-success/[0.06] px-4 py-3 sm:flex-row sm:items-center">
                    <CheckCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground">
                        {locale === "en" ? "Nothing left to show here" : "Rien à afficher ici"}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {doneCount}/{chapterSteps.length}{" "}
                        {locale === "en" ? "quests completed" : "quêtes validées"} ·{" "}
                        {locale === "en"
                          ? "completed blocks are hidden"
                          : "les blocs terminés sont masqués"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setHideDone(false)}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-[4px] border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/20 hover:bg-elevated sm:self-auto"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      {locale === "en" ? "Show completed steps" : "Afficher les étapes faites"}
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <div key={ms.id} id={`bloc-${ms.id}`} className="px-4 py-6 sm:px-6">
                <div className="rush-block-done mx-auto flex max-w-xl flex-col items-center rounded-[6px] border p-6 text-center">
                  <div className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-success/40 bg-success/10 text-success">
                    <CheckCheck className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <RushBlockDoneSeal
                    className="mt-3"
                    label={locale === "en" ? "Block complete" : "Bloc validé"}
                  />
                  <h3 className="da-title mt-2 text-xl">{ms.title}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {chapterSteps.length}/{chapterSteps.length} quêtes validées
                  </p>
                  <button
                    type="button"
                    onClick={() => setHideDone(false)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-[4px] border border-border px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-foreground/20 hover:bg-elevated"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    {locale === "en" ? "Show the steps" : "Afficher les étapes"}
                  </button>
                </div>
              </div>
            );
          }

          const msDoneCount = chapterSteps.filter((s) => doneSteps.has(s.id)).length;
          const msPercent = chapterSteps.length > 0 ? Math.round((msDoneCount / chapterSteps.length) * 100) : 0;
          const chapterDofusImg = resolveDofusLocalImage(ms.title);

          // Séparateur de chapitre majeur — le MÊME bandeau que le dashboard membre
          // (composant partagé) : filet d'accent, eyebrow mono, titre fort, description,
          // et l'image du bloc à droite quand le GOD en a posé une.
          if (ms.type === "SEPARATEUR") {
            return (
              // L'ancre partageable `#bloc-<id>` (sommaire + hash d'URL) doit survivre : le
              // bandeau reste donc dans un conteneur porteur de l'identifiant.
              <div key={ms.id} id={`bloc-${ms.id}`}>
                <RushSeparatorBanner
                  title={ms.title}
                  description={ms.description}
                  imageUrl={ms.imageUrl}
                  accentColor={ms.accentColor}
                  surface="page"
                />
              </div>
            );
          }

          // Bloc CONSEIL / TIPS : le MÊME bandeau que le dashboard membre (composant partagé).
          // Avant, le guide public le rendait comme un CHAPITRE (« Chapitre 0 · 0/0 étapes
          // (0%) » avec un bouton « Tout valider » qui ne pouvait rien valider) : deux rendus
          // pour un même bloc dans un guide partagé — c'est ce qui est corrigé ici.
          if (ms.type === "INFO") {
            const infoText = ms.tips || ms.description || ms.title || "";
            const infoTitle = ms.title && !infoText.startsWith(ms.title) ? ms.title : null;
            return (
              <div key={ms.id} id={`bloc-${ms.id}`}>
                <RushInfoBanner
                  title={infoTitle}
                  imageUrl={ms.imageUrl}
                  accentColor={ms.accentColor}
                >
                  <RushRichText text={infoText} normalizeMeta />
                </RushInfoBanner>
              </div>
            );
          }

          // Bandeau « Obtention Dofus » — le MÊME composant que le dashboard et l'overlay
          // (22/11/2026) : il tombait ici dans l'encart CONSEIL générique.
          if (ms.type === "DOFUS_OBTAINED") {
            return (
              <div key={ms.id} id={`bloc-${ms.id}`}>
                <DofusObtainedBanner milestone={ms} surface="page" />
              </div>
            );
          }

          if (isRushCombatBlock(ms.type)) {
            return (
              <div key={ms.id} id={`bloc-${ms.id}`}>
                <RushCombatBanner
                  type={ms.type}
                  title={ms.title}
                  bodyText={ms.tips || ms.description || ms.title}
                  imageUrl={ms.imageUrl}
                  links={ms.links}
                  surface="page"
                />
              </div>
            );
          }

          return (
            <div
              key={ms.id}
              id={`bloc-${ms.id}`}
              data-tour="rush-public-block"
              className={cn(
                "reg-panel-strong overflow-hidden transition-colors",
                isDone ? "rush-block-done border" : "border-border"
              )}
            >
              {/* Chapter Header */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between p-4 sm:p-6 border-b border-border gap-4 bg-elevated">
                <button
                  type="button"
                  onClick={() => toggleChapter(ms.id)}
                  className="flex items-center gap-4 min-w-0 text-left flex-1"
                >
                  {/* Le Dofus est servi NU : les PNG sont transparents, donc aucune tuile et
                      aucune teinte (une couleur par item est une décoration, pas une donnée).
                      Le chapitre sans Dofus porte son RANG dans le guide en mono — même
                      table que le guide membre et l'overlay, bandeaux exclus — sans boîte. */}
                  <div
                    className={cn(
                      "w-11 h-11 flex items-center justify-center shrink-0",
                      isDone && "rush-block-done-medal"
                    )}
                  >
                    {chapterDofusImg ? (
                      <img src={chapterDofusImg} alt={ms.title} className="w-9 h-9 object-contain" />
                    ) : (
                      <span className="reg-mono text-sm text-muted-foreground">{blockNumber || ""}</span>
                    )}
                    {isDone && (
                      <span className="rush-block-done-check" aria-hidden="true">
                        <Check />
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        {ms.chapterLabel || `Chapitre ${ms.chapter}`}
                      </span>
                      {chapterDofusImg && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <img src={chapterDofusImg} alt="" className="w-3 h-3 object-contain" />
                          Dofus en jeu
                        </span>
                      )}
                      <span className="reg-mono text-xs text-muted-foreground">
                        {msDoneCount} / {chapterSteps.length} quêtes ({msPercent}%)
                      </span>
                      {isDone && (
                        <RushBlockDoneSeal
                          label={locale === "en" ? "Block complete" : "Bloc validé"}
                        />
                      )}
                    </div>
                    <h2 className="mt-0.5 truncate text-base font-bold text-foreground sm:text-lg">
                      {ms.title}
                    </h2>
                  </div>
                  {/* Image immersive du bloc — importée côté GOD (tous types), servie NUE
                      dans le flux, à droite, avec un fondu : elle ne crée ni cadre ni trou.
                      Si l'URL ne répond pas (401/404), l'image se retire au lieu de laisser
                      le cadre cassé du navigateur. */}
                  {ms.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={ms.imageUrl}
                      alt=""
                      onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                      className="hidden md:block h-12 w-32 object-cover shrink-0"
                      style={{
                        maskImage: "linear-gradient(to left, rgba(0,0,0,0.95), transparent)",
                        WebkitMaskImage: "linear-gradient(to left, rgba(0,0,0,0.95), transparent)",
                      }}
                    />
                  )}

                  <ChevronDown
                    className={cn(
                      "w-5 h-5 text-muted-foreground transition-transform duration-200 shrink-0",
                      isExpanded && "rotate-180"
                    )}
                    aria-hidden="true"
                  />
                </button>

                {/* Quick Chapter Action: Mark all done */}
                <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleChapterAll(ms.id, !isDone)}
                    className="rounded-md border border-border bg-surface px-3 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {isDone ? "Tout décocher" : "Tout valider ✓"}
                  </button>
                </div>
              </div>

              {/* Progress bar du chapitre */}
              <div
                className={cn("reg-progress rounded-none", isDone && "rush-block-done-progress")}
                role="progressbar"
                aria-valuenow={msPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progression — ${ms.title}`}
              >
                <span style={{ width: `${msPercent}%` }} />
              </div>

              {/* Chapter Sequences & Quest Blocks */}
              {isExpanded && (
                // 🔁 22/09/2026 (retour user : « je veux la même largeur pour les quêtes déroulées
                // d'un bloc que les blocs eux-mêmes »). Mesure navigateur : ce conteneur portait
                // `p-4 sm:p-6` ⇒ les blocs d'étapes étaient **insetés de 16 à 24 px** de chaque côté
                // par rapport au panneau du chapitre. On ne garde que l'espace VERTICAL : les blocs
                // d'étapes épousent désormais exactement la largeur du bloc chapitre.
                <DaRail className="py-4 sm:py-5 space-y-5">
                  {hiddenDoneBlocks > 0 && questBlocks.length > 0 ? (
                    <div className="flex flex-col gap-2 rounded-[4px] border border-success/25 bg-success/[0.05] px-3 py-2 sm:flex-row sm:items-center">
                      <CheckCheck className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                      <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {hiddenDoneBlocks} bloc{hiddenDoneBlocks > 1 ? "s" : ""} terminé
                          {hiddenDoneBlocks > 1 ? "s" : ""}
                        </span>{" "}
                        {locale === "en" ? "hidden here." : "masqué(s) ici."}
                      </p>
                      <button
                        type="button"
                        onClick={() => setHideDone(false)}
                        className="inline-flex shrink-0 items-center gap-1 self-start rounded-[4px] border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-foreground/20 hover:bg-elevated sm:self-auto"
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        {locale === "en" ? "Show" : "Afficher"}
                      </button>
                    </div>
                  ) : null}
                  {questBlocks.length === 0 ? (
                    <p className="py-4 text-xs text-muted-foreground">
                      Aucune étape correspondante.
                    </p>
                  ) : (
                    questBlockGroups.map((group) => (
                      <React.Fragment key={group.key}>
                        {questBlockGroups.length > 1 && group.label && (
                          <p className="flex items-center gap-1.5 px-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                            <span className="h-1 w-1 rounded-full bg-accent" aria-hidden="true" />
                            {group.label}
                          </p>
                        )}
                        {group.blocks.map((block, blockIdx) => {
                      const questDofusImg = resolveDofusLocalImage(block.questName) || resolveDofusLocalImage(ms.title);
                      // Les encarts info ne sont pas des étapes : ils ne comptent ni dans
                      // l'en-tête (« n/N »), ni dans « Valider tout le bloc », ni dans le
                      // repère — mais ils gardent leur place dans le flux.
                      const blockSteps = block.sequences.filter((s) => !isInfoSequence(s));
                      const hasSteps = blockSteps.length > 0;
                      // Série d'alignement du bloc (« Ali 12 », « Rang 2 ») : portée par sa
                      // première étape — un encart info n'en a pas.
                      const blockAlignmentLabel = blockSteps[0]
                        ? alignmentSeries.get(blockSteps[0].id)?.label ?? null
                        : null;
                      // Éléments réellement affichés (étapes + encarts, dans l'ordre du guide).
                      const blockItems = block.sequences.filter((s) => !hideDone || !doneSteps.has(s.id));
                      // Sous-blocs : ils se posent à la fin du bloc dont ils visent une quête
                      // (le bloc public = une quête) ; `position = 9999` sur le dernier bloc.
                      const blockChildren = (ms.children ?? []).filter((child) => {
                        if (child.position >= RUSH_CHILD_POSITION_END) {
                          return blockIdx === group.blocks.length - 1;
                        }
                        const anchor = [...ms.sequences]
                          .filter((sequence: any) => Number.isFinite(sequence.order) && sequence.order <= child.position)
                          .sort((a: any, b: any) => b.order - a.order)[0];
                        return !!anchor && blockItems.some((sequence) => sequence.id === anchor.id);
                      });
                      // Bloc mono-étape : pas d'en-tête redondant, la ligne-carte porte le nom (comme le guide interne)
                      const isSingleStep = blockSteps.length === 1;
                      return (
                      <div
                        key={`${block.questRef}-${blockIdx}`}
                        className={cn(
                          // DA : le panneau de quête n'est plus une BOÎTE (pas de boîte dans
                          // la boîte) — c'est `.da-card`, portée par chaque étape, qui dessine
                          // le cadre. Le bloc ne garde qu'un en-tête de quête et son fil.
                          // `relative z-[1]` : sans position, ce bloc passait DERRIÈRE le fil de
                          // sève (pseudo-élément positionné du rail) — le fil traversait le texte.
                          "relative z-[1] transition-colors",
                          block.isDone && "opacity-70"
                        )}
                      >
                        {/* ── EN-TÊTE DU BLOC DE QUÊTE (multi-étapes uniquement) ── */}
                        {hasSteps && !isSingleStep && (
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-border px-1 py-2.5">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {questDofusImg ? (
                              <img
                                src={questDofusImg}
                                alt="Dofus"
                                className="w-5 h-5 object-contain shrink-0"
                              />
                            ) : (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img src="/assets/icons/icone-quete.png" alt="" className="w-5 h-5 object-contain opacity-90 shrink-0" loading="lazy" />
                            )}
                            {(() => {
                              const primaryUrl = block.dofuspourlesnoobsUrl || block.dofusdbUrl || null;
                              const cls = "text-xs sm:text-sm font-semibold truncate";
                              if (primaryUrl) {
                                return (
                                  <h4 className={cls}>
                                    <RushAlignmentBadge label={blockAlignmentLabel} />{" "}
                                    <a
                                      href={primaryUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="hover:text-warning transition-colors"
                                      title={`Ouvrir sur ${block.dofuspourlesnoobsUrl ? "DofusPourLesNoobs" : "DofusDB"}`}
                                    >
                                      {block.questName}
                                    </a>
                                  </h4>
                                );
                              }
                              return (
                                <h4 className={`${cls} text-foreground`}>
                                  <RushAlignmentBadge label={blockAlignmentLabel} />{" "}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      blockSteps[0] &&
                                      setDetailModalSeq({ milestone: ms, sequence: blockSteps[0] })
                                    }
                                    className="cursor-pointer text-left transition-colors hover:text-warning"
                                    aria-label={`Voir les détails de ${block.questName}`}
                                  >
                                    {block.questName}
                                  </button>
                                </h4>
                              );
                            })()}

                            <span className="reg-mono text-xs text-muted-foreground shrink-0">
                              {block.doneCount} / {block.totalCount}
                            </span>
                          </div>
                          {(() => {
                            const bmSeqId = bookmarksByMs.get(ms.id) || null;
                            const bmInBlock = bmSeqId && blockSteps.some((s) => s.id === bmSeqId);
                            const firstUndone = blockSteps.find((s) => !doneSteps.has(s.id));
                            return (
                              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                                {!block.isDone && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleBlockSteps(ms.id, blockSteps.map((s) => s.id), true)}
                                    className="inline-flex items-center gap-1 rounded-md border border-success/40 px-2.5 py-1.5 text-xs font-semibold text-success transition-colors hover:bg-success/10"
                                    title="Valider toutes les étapes du bloc"
                                  >
                                    <Check className="w-3.5 h-3.5" aria-hidden="true" />Valider
                                  </button>
                                )}
                                {(bmInBlock || firstUndone) && (
                                  <button
                                    type="button"
                                    onClick={() => handleToggleBookmark(ms.id, bmInBlock ? (bmSeqId as string) : (firstUndone as RushSequence).id)}
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-colors ${bmInBlock ? "border-warning/40 bg-warning/10 text-warning" : "border-border bg-surface text-muted-foreground hover:border-warning/40 hover:text-warning"}`}
                                    title={bmInBlock ? "Retirer le repère « Je suis ici »" : "Poser « Je suis ici » sur la prochaine étape du bloc"}
                                  >
                                    {bmInBlock ? <BookmarkCheck className="w-3.5 h-3.5 text-warning" /> : <Flag className="w-3.5 h-3.5 text-warning" />}<span>{bmInBlock ? "Repère" : "Je suis ici"}</span>
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        )}

                        {/* ── ÉTAPES DE LA QUÊTE ──
                            Le fil de sève est porté par le chapitre entier (un seul rail) :
                            ici on ne garde que la liste, sans padding horizontal, pour que les
                            nœuds soient alignés sur le tracé. */}
                        {/* Étape à variantes exclusives : N quêtes, une seule jouée. Le
                            bloc est déjà compté pour 1 ; la carte explique pourquoi. */}
                        {block.choiceGroup && (
                          <div className="px-1 pt-2">
                            <RushChoiceGroupCard
                              group={block.choiceGroup}
                              label={block.choiceLabel ?? null}
                              note={block.choiceNote ?? null}
                              count={blockSteps.length}
                            />
                          </div>
                        )}
                        <div className={blockItems.length > 1 ? "py-2 pr-2 sm:py-3 sm:pr-3 space-y-2.5" : "py-2 pr-2 sm:py-3 sm:pr-3"}>
                          {blockItems.map((seq) => {
                            const stepDone = doneSteps.has(seq.id);
                            // Verrou de prérequis (même règle que le guide interne) : la case
                            // devient inerte, la carte passe en danger, le prérequis est nommé.
                            const prereqLocked = !stepDone && isStepLocked(seq.id);
                            const dungeonLocked = !stepDone && isSeqBlockedByDungeon(seq.id);
                            const stepLocked = prereqLocked || dungeonLocked;
                            const prereqRefs = prereqLocked ? getPrereqRefs(seq, milestones) : [];
                            // Seuls les prérequis MANQUANTS sont nommés (le vrai verrou) :
                            // un rang déjà coché ne doit jamais s'afficher « À terminer avant ».
                            const missingPrereqRefs = prereqLocked
                              ? prereqRefs.filter((p) => !completedSeqIds.has(p.seqId))
                              : [];
                            const levelReq = seq.alignLevelReq ?? 0;
                            const cityCount = levelReq > 0
                              ? alignmentCountForCamp(milestones, completedSeqIds, seq.alignReq ?? null)
                              : 0;
                            const palierLocked = prereqLocked && levelReq > 0 && cityCount < levelReq;
                            const nextAlignmentQuest = palierLocked
                              ? findNextAlignmentCityQuest(seq, milestones, completedSeqIds)
                              : null;
                            const missingDungeonNames = dungeonLocked
                              ? missingRequiredDungeons(
                                  seq,
                                  doneDungeonKeysForSequence(dungeonStates, seq.id)
                                ).map((d) => d.name)
                              : [];
                            // Groupes « au choix » (`prereq_expr`) : une seule alternative suffit.
                            const choiceGroups = prereqLocked
                              ? getPrereqChoiceGroups(seq, milestones)
                              : [];
                            // Donjons : pastille + panneau local, état par OCCURRENCE.
                            const seqDungeonReqs = resolveSequenceDungeons(
                              seq,
                              doneDungeonKeysForSequence(dungeonStates, seq.id)
                            ).requirements;
                            // Le compteur annonce des EXIGENCES : un groupe « au choix »
                            // compte pour 1, même s'il liste 3 à 5 donjons.
                            const dungeonProgress = sequenceDungeonProgress(
                              seq,
                              doneDungeonKeysForSequence(dungeonStates, seq.id)
                            );
                            const seqDungeonCount = dungeonProgress.requiredBlocks;
                            const doneDungeonsForSeq =
                              dungeonProgress.requiredBlocks - dungeonProgress.missingBlocks;
                            const parsedCoord = getSequenceCoord(seq);

                            // Encart informatif : jamais cochable, aucune progression — le
                            // MÊME bandeau que le dashboard et l'overlay (composant partagé).
                            if (isInfoSequence(seq)) {
                              // Combat tactique / semi-tactique DANS le bloc : même bandeau
                              // que le bloc autonome, marqueur `activityTags` (22/11/2026).
                              const combatSeq = rushCombatSequenceType(seq);
                              if (combatSeq) {
                                return (
                                  <RushCombatBanner
                                    key={seq.id}
                                    type={combatSeq}
                                    title={seq.subGuideName}
                                    bodyText={seq.tips}
                                    surface="page"
                                    className="my-2"
                                  />
                                );
                              }
                              return <RushInfoSequenceBanner key={seq.id} seq={seq} accentColor={ms.accentColor} viewer="visitor" />;
                            }

                            // Extraction et séparation des tags d'items pour ne PAS polluer la ligne
                            const allTags = seq.activityTags || [];
                            const itemTags = allTags.filter((t) => t.type === "item");

                            const hasManyItems = itemTags.length > 0;
                            const isResourceExpanded = expandedResourceSteps.has(seq.id);
                            const isBookmarked = bookmarksByMs.get(ms.id) === seq.id;
                            const isPrepResources = block.questName === "Ressources à prévoir" || seq.subGuideName === "Ressources à prévoir";

                            if (isPrepResources) {
                              return (
                                <div key={seq.id} className="p-4 reg-panel bg-surface space-y-3">
                                  <div className="flex items-center justify-between gap-3 pb-2 border-b border-border">
                                    <div className="flex items-center gap-3">
                                      <button
                                        type="button"
                                        onClick={() => handleToggleStep(ms.id, seq.id)}
                                        aria-label={stepDone ? "Décocher" : "Valider cette préparation"}
                                        className={cn(
                                          "w-5 h-5 rounded-[3px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer",
                                          stepDone
                                            ? "border-success/70 text-success"
                                            : "border-border hover:border-success"
                                        )}
                                      >
                                        {stepDone && <Check className="w-3.5 h-3.5 stroke-[2]" />}
                                      </button>
                                      <div>
                                        <h5 className="text-xs font-bold text-foreground">
                                          Ressources requises pour l'ensemble du parcours
                                        </h5>
                                        <p className="text-[11px] text-muted-foreground">
                                          Préparez ces ressources à l'avance pour enchaîner les étapes sans faire d'allers-retours en HDV.
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                  <QuestItemResourceGrid
                                    items={itemTags}
                                    completedIds={completedItemKeys}
                                    hideProvided={hideDone}
                                    checkedKeys={resourceChecks}
                                    onToggleCheck={handleToggleResourceCheck}
                                  />
                                </div>
                              );
                            }

                            // DA « Gouache Wakfu » : l'état de la quête est un ATTRIBUT, peint
                            // par `da-wakfu.css` (`done` / `locked` / `next` / `todo`). Le nœud
                            // sort de la carte, comme dans l'overlay — même grammaire, mêmes
                            // couleurs, même filet teinté par le bloc.
                            const daState = stepDone
                              ? "done"
                              : stepLocked
                                ? "locked"
                                : activeObjective?.id === seq.id && activeObjective?.blockId === ms.id
                                  ? "next"
                                  : "todo";
                            return (
                              <div
                                key={seq.id}
                                data-seq-id={seq.id}
                                data-seq-name={seq.subGuideName || seq.subGuideRef || ""}
                                className="da-row"
                                data-state={daState}
                                data-here={isBookmarked ? "true" : undefined}
                              >
                                {/* Le NŒUD est le bouton de coche lui-même : même handler, même
                                    `aria-label`, même garde `stepLocked`. Seul son habillage change. */}
                                <button
                                  type="button"
                                  onClick={() => handleToggleStep(ms.id, seq.id)}
                                  disabled={stepLocked}
                                  aria-label={stepDone ? "Décocher" : stepLocked ? "Quête verrouillée" : "Valider cette étape"}
                                  title={
                                    prereqLocked
                                      ? "Prérequis non terminé — valide d'abord les quêtes citées sous la ligne."
                                      : dungeonLocked
                                        ? "Donjon requis non fait — coche-le sur la pastille Donjon de cette quête."
                                        : undefined
                                  }
                                  className="da-node"
                                >
                                  {stepDone && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                                  {stepLocked && <Lock className="h-3 w-3 stroke-[2]" aria-hidden="true" />}
                                </button>

                                <div className="da-card">
                                {/* Colonne : `.da-card` est un flex HORIZONTAL (une seule ligne
                                    dans l'overlay). Le guide y empile plusieurs blocs (ligne,
                                    verrou, conseils, ressources) : sans ce wrapper ils se
                                    posaient côte à côte et se recouvraient (mesure du 05/11). */}
                                <div className="flex min-w-0 flex-1 flex-col gap-2">
                                {/* Ligne principale de l'étape */}
                                <div className="flex min-w-0 flex-1 flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                                  {/* Titre et indicateurs */}
                                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-2 flex-wrap">
                                        {!stepLocked && activeObjective?.id === seq.id && activeObjective?.blockId === ms.id && !stepDone && (
                                          <span className="reg-mono shrink-0 text-[11px] text-muted-foreground">à faire</span>
                                        )}
                                        {/* Icône de la quête : type choisi en God, repli glyphe générique */}
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                          src={resolveRushSeqIcon((seq as any).icon) ?? "/assets/icons/icone-quete.png"}
                                          alt=""
                                          className="h-4 w-4 shrink-0 self-center object-contain opacity-90"
                                          loading="lazy"
                                        />
                                        {/* Nom de quête : blocs mono-étape (pas d'en-tête) ET
                                            étapes à choix (l'en-tête dit « Étape à choix », la
                                            ligne doit nommer la variante). */}
                                        {(isSingleStep || !!block.choiceGroup) && (
                                          <>
                                            <RushAlignmentBadge label={blockAlignmentLabel} />
                                            {(() => {
                                              const rowQuestName = block.choiceGroup
                                                ? seq.subGuideName || seq.subGuideRef || block.questName
                                                : block.questName;
                                              const primaryUrl = (seq as any).dofuspourlesnoobsUrl || (seq as any).dofusdbUrl || block.dofuspourlesnoobsUrl || block.dofusdbUrl || null;
                                              // `min-w` : dans un `flex-wrap` bourré de chips `shrink-0`, le nom
                                              // est le SEUL élément compressible — il s'écrasait à un caractère par
                                              // ligne (mesure du 05/11/2026). Une base de 12 rem force les chips à
                                              // passer à la ligne suivante, jamais à manger le titre.
                                              const cls = `text-[13px] font-semibold leading-snug break-words min-w-[12rem] flex-1 ${stepLocked ? "text-muted-foreground" : "text-foreground"}`;
                                              if (primaryUrl) {
                                                return (
                                                  <a
                                                    href={primaryUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    onClick={(e) => e.stopPropagation()}
                                                    className={`${cls} hover:text-warning transition-colors`}
                                                    title={`Ouvrir sur ${(seq as any).dofuspourlesnoobsUrl || block.dofuspourlesnoobsUrl ? "DofusPourLesNoobs" : "DofusDB"}`}
                                                  >
                                                    {rowQuestName}
                                                  </a>
                                                );
                                              }
                                              return (
                                                <button
                                                  type="button"
                                                  onClick={() => setDetailModalSeq({ milestone: ms, sequence: seq })}
                                                  className={`${cls} cursor-pointer text-left transition-colors hover:text-warning`}
                                                  aria-label={`Voir les détails de ${rowQuestName}`}
                                                >
                                                  {rowQuestName}
                                                </button>
                                              );
                                            })()}
                                          </>
                                        )}
                                        {/* Pastille donjon : ouvre les DEUX coches de CETTE quête.
                                            Même geste que l'overlay et le dashboard interne. */}
                                        {/* Pastille Succès : déplacée dans le groupe des favicons,
                                            comme le guide interne (parité du 20/11/2026). */}
                                        {parsedCoord && !prereqLocked && (
                                          <RushCoordinateChip coordText={parsedCoord.raw} showIcon menuOnClick npc={getSequenceNpc(seq as any)} mapId={parsedCoord.mapId ?? null} worldId={parsedCoord.worldId ?? null} showZaap={isZaapCopyEnabled(seq as any)} manualZaap={getSequenceManualZaap(seq as any)} />
                                        )}
                                        {!prereqLocked && (() => {
                                          const npc = getSequenceNpc(seq as any);
                                          if (!npc || (!npc.name && npc.id === null)) return null;
                                          return <NpcBadge npcId={npc.id} name={npc.name} imageUrl={npc.imageUrl} size="md" />;
                                        })()}
                                        {/* Quête d'alignement (détail complet en modale) */}
                                        {!prereqLocked && (() => {
                                          const align = getAlignmentSet(seq as any);
                                          if (!align) return null;
                                          const label = align.camp === "brakmarien" ? "Brakmarien" : align.camp === "bontarien" ? "Bontarien" : align.camp;
                                          return (
                                            <span
                                              className="inline-flex items-center gap-1 shrink-0 text-[11px] text-muted-foreground"
                                              title={`Quête d'alignement → ${label}`}
                                            >
                                              {/* eslint-disable-next-line @next/next/no-img-element */}
                                              <img
                                                src={align.camp === "brakmarien" ? "/ordres/brakmar.png" : "/ordres/bonta.png"}
                                                alt=""
                                                className="h-3 w-3 shrink-0 object-contain"
                                              />
                                              Alignement {label}
                                            </span>
                                          );
                                        })()}

                                        {!prereqLocked && seq.isSuccess && (
                                          <span className="text-[11px] font-semibold text-warning">
                                            Succès
                                          </span>
                                        )}

                                        {!prereqLocked && seq.isOptional && (
                                          <span className="text-[11px] text-muted-foreground">
                                            Bonus
                                          </span>
                                        )}

                                        {/* Bouton condensé si des ressources sont requises */}
                                        {!prereqLocked && hasManyItems && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setExpandedResourceSteps((prev) => {
                                                const next = new Set(prev);
                                                next.has(seq.id) ? next.delete(seq.id) : next.add(seq.id);
                                                return next;
                                              });
                                            }}
                                            className={cn(
                                              "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                                              isResourceExpanded
                                                ? "border-warning/40 bg-warning/10 text-warning"
                                                : "border-border bg-surface text-muted-foreground hover:text-foreground"
                                            )}
                                          >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={RUSH_RESOURCES_PICTO} alt="" aria-hidden="true" loading="lazy" className="w-3 h-3 object-contain" />
                                            <span>{itemTags.length} ressource{itemTags.length > 1 ? "s" : ""}</span>
                                            {isResourceExpanded ? (
                                              <ChevronUp className="w-3 h-3" />
                                            ) : (
                                              <ChevronDown className="w-3 h-3" />
                                            )}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Barre d'Actions d'Étape (Capture 4 : Coordonnées, Boss cliquable, Favicons DofusDB/DPNL, Bookmark, Détails).
                                      Sur une quête verrouillée, le guide interne ne garde que le repère
                                      existant : on applique la même règle au public (parité 20/11/2026). */}
                                  {(!prereqLocked || isBookmarked) && (
                                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center flex-wrap">
                                    {/* Groupe d'actions 4 boutons (comme le guide interne) */}
                                    <div className="flex items-center gap-0.5 rounded-[4px] border border-border bg-surface p-0.5">
                                      {/* Donjon ×N — la MÊME pastille compacte que l'interne :
                                          elle ouvre le panneau de coche, même quand la quête
                                          est verrouillée par un donjon. Plus de gros bloc
                                          « Donjon requis à faire » sous la ligne. */}
                                      {!prereqLocked && seqDungeonCount > 0 && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setOpenDungeonPanel((cur) => (cur === seq.id ? null : seq.id));
                                          }}
                                          aria-expanded={openDungeonPanel === seq.id}
                                          aria-label={`Donjons de cette quête (${doneDungeonsForSeq}/${seqDungeonCount} faits)`}
                                          title="Donjons de cette quête — cliquer pour cocher fait / à faire"
                                          className={cn(
                                            "inline-flex shrink-0 items-center gap-1 rounded-[3px] px-1 py-0.5 text-[11px] font-semibold text-warning transition-colors hover:bg-warning/10",
                                            dungeonProgress.missingBlocks > 0 &&
                                              "border border-danger/40 da-alert",
                                          )}
                                        >
                                          {/* Picto RÉEL du jeu (même asset que le tag « Donjon requis »). */}
                                          {/* eslint-disable-next-line @next/next/no-img-element */}
                                          <img
                                            src={RUSH_ACTIVITY_TAG_CONFIG.donjon.imagePath}
                                            alt=""
                                            aria-hidden="true"
                                            loading="lazy"
                                            className="h-3 w-3 object-contain"
                                          />
                                          Donjon ×{seqDungeonCount}
                                          {doneDungeonsForSeq > 0 && (
                                            <span className="font-mono text-[10px] text-success">
                                              {doneDungeonsForSeq}/{seqDungeonCount}
                                            </span>
                                          )}
                                        </button>
                                      )}
                                      {/* Pastille Succès : le MÊME composant que le dashboard et
                                          l'overlay, dans le groupe des favicons comme l'interne. */}
                                      {!prereqLocked && (
                                        <SuccessChip
                                          successes={getSequenceSuccesses(seq)}
                                          quests={guideQuests}
                                          milestones={milestones}
                                          onGoToQuest={scrollToStep}
                                          compact
                                        />
                                      )}
                                      {/* Soluce DofusPourLesNoobs — logo servi en local, aucune requête vers google.com/s2/favicons */}
                                      {!prereqLocked && (() => {
                                        const icon = brandIconForUrl(seq.dofuspourlesnoobsUrl);
                                        if (!seq.dofuspourlesnoobsUrl || !icon) return null;
                                        return (
                                          <a
                                            href={seq.dofuspourlesnoobsUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="rounded-[3px] p-1.5 transition-colors hover:bg-elevated"
                                            title={`Soluce ${icon.label}`}
                                          >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={icon.src} alt="" className="h-3.5 w-3.5 rounded-[3px]" loading="lazy" />
                                          </a>
                                        );
                                      })()}

                                      {/* Fiche DofusDB — même logo local */}
                                      {!prereqLocked && (() => {
                                        const icon = brandIconForUrl(seq.dofusdbUrl);
                                        if (!seq.dofusdbUrl || !icon) return null;
                                        return (
                                          <a
                                            href={seq.dofusdbUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="rounded-[3px] p-1.5 transition-colors hover:bg-elevated"
                                            title={`Fiche ${icon.label}`}
                                          >
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src={icon.src} alt="" className="h-3.5 w-3.5 rounded-[3px]" loading="lazy" />
                                          </a>
                                        );
                                      })()}

                                      {/* Bouton Drapeau Repère (Je suis ici) — seul geste conservé
                                          sur une quête verrouillée, et seulement pour retirer
                                          un repère déjà posé (comme l'interne). */}
                                      {(!prereqLocked || isBookmarked) && (
                                        <button
                                          type="button"
                                          onClick={() => handleToggleBookmark(ms.id, seq.id)}
                                          className={cn(
                                            "p-1.5 rounded-[3px] transition-colors cursor-pointer",
                                            isBookmarked
                                              ? "text-warning bg-warning/15"
                                              : "text-muted-foreground hover:text-warning hover:bg-elevated"
                                          )}
                                          title={isBookmarked ? "Retirer le repère" : "Je suis ici (Repère)"}
                                        >
                                          {isBookmarked ? (
                                            <BookmarkCheck className="w-3.5 h-3.5" />
                                          ) : (
                                            <Flag className="w-3.5 h-3.5" />
                                          )}
                                        </button>
                                      )}

                                      {/* Bouton Détails (i) -> ouvre la modale dédiée.
                                          Masqué quand la quête est verrouillée : la seule
                                          action utile d'une carte bloquée est le lien vers
                                          la quête à terminer (retour user 21/10/2026). */}
                                      {!prereqLocked && (
                                        <button
                                          type="button"
                                          onClick={() => setDetailModalSeq({ milestone: ms, sequence: seq })}
                                          className="p-1.5 rounded-[3px] text-muted-foreground hover:text-foreground hover:bg-elevated transition-colors cursor-pointer"
                                          title="Voir les détails complets de l'étape"
                                        >
                                          <Info className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  )}
                                </div>

                                {/* ── VERROU : prérequis non terminés ──
                                    F6 (11/11/2026) — la MÊME forme que l'overlay : **une seule
                                    ligne** cliquable ouvre la liste des prérequis (modale
                                    partagée), au lieu d'un mur de chips. */}
                                {stepLocked && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    {palierLocked ? (
                                      <>
                                        <span className="text-[11px] text-muted-foreground">
                                          Encore {Math.max(0, levelReq - cityCount)} quête
                                          {levelReq - cityCount > 1 ? "s" : ""} de cité ({cityCount}/{levelReq})
                                        </span>
                                        {nextAlignmentQuest ? (
                                          <button
                                            type="button"
                                            onClick={() => scrollToStep(nextAlignmentQuest.seqId)}
                                            className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning/40 bg-warning/10 px-2.5 py-1 text-[11px] font-semibold text-warning transition-colors hover:bg-warning/20"
                                            title={`Aller à : ${nextAlignmentQuest.name}`}
                                          >
                                            Prochaine quête de cité →
                                          </button>
                                        ) : null}
                                      </>
                                    ) : missingPrereqRefs.length > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() => setPrereqModal(missingPrereqRefs)}
                                        aria-haspopup="dialog"
                                        title={missingPrereqRefs.map((p) => p.name).join(" · ")}
                                        className="group inline-flex max-w-full items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
                                      >
                                        <span aria-hidden="true" className="shrink-0">↳</span>
                                        <span className="shrink-0">À terminer avant :</span>
                                        <span className="min-w-0 truncate font-semibold text-warning group-hover:underline">
                                          {missingPrereqRefs.length > 1
                                            ? `${missingPrereqRefs.length} quêtes`
                                            : missingPrereqRefs[0].name}
                                        </span>
                                        <span aria-hidden="true" className="shrink-0">›</span>
                                      </button>
                                    ) : missingDungeonNames.length > 0 ? (
                                      <span className="text-[11px] text-muted-foreground">
                                        Il faut d'abord faire le donjon : {missingDungeonNames.join(", ")}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-muted-foreground">
                                        Verrouillée
                                      </span>
                                    )}
                                  </div>
                                )}
                                {choiceGroups.length > 0 && (
                                  <RushPrereqChoiceHint groups={choiceGroups} className="mt-1 space-y-0.5" />
                                )}

                                {/* ── DONJONS DE LA QUÊTE : panneau local, ouvert depuis la
                                    pastille. Aucune fenêtre globale, aucun onglet dans la barre. ── */}
                                {openDungeonPanel === seq.id && seqDungeonCount > 0 && (
                                  <RushQuestDungeonsPanel
                                    seq={seq}
                                    guildId="public"
                                    states={dungeonStates}
                                    busyKey={null}
                                    onSet={handleSetDungeonState}
                                    capturedOcreNames={capturedOcreNames}
                                    onOpenOcre={() => setMetamobOpen(true)}
                                    onOpenAchievements={(key, dungeon) => openDungeonAchievements(seq.id, key, dungeon)}
                                    onClose={() => setOpenDungeonPanel(null)}
                                  />
                                )}

                                {/* Conseils & notes dépliables (comme le guide interne).
                                    La ligne « Position de lancement » est retirée quand un tag
                                    `pos_tags` existe : elle est déjà rendue par la puce de
                                    coordonnées. Sans ce filtre, la barre du bloc Conseils
                                    apparaissait sur des quêtes qui n'ont qu'une position
                                    (mesure du 20/11/2026). */}
                                {(() => {
                                  // Un verrou de PRÉREQUIS ne garde que le lien vers la quête
                                  // à terminer ; un verrou de DONJON garde la ligne normale
                                  // (pastille Donjon ×N) — même règle que le guide interne.
                                  if (prereqLocked) return null;
                                  let tipsText = String(seq.tips || "");
                                  const hasPosTag = Array.isArray(seq.activityTags) && seq.activityTags.some((tag: any) => tag.type === "pos_tags");
                                  if (hasPosTag) tipsText = tipsText.replace(/[^\n]*position de lancement[^\n]*/gi, "").trim();
                                  if (!hasRushHints({ tips: tipsText, note: seq.note, constraints: seq.constraints })) return null;
                                  const isHintsOpen = expandedHintsSteps.has(seq.id);
                                  const toggleHints = () => {
                                    setExpandedHintsSteps((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(seq.id)) next.delete(seq.id);
                                      else next.add(seq.id);
                                      return next;
                                    });
                                  };
                                  const parts = tipsText.split(/·?\s*Succès\s*:\s*/i);
                                  const mainTip = parts[0]?.trim();
                                  const parsedTip = parseRushConstraints(mainTip);
                                  const structured =
                                    seq.constraints && !isEmptyConstraints(seq.constraints)
                                      ? constraintsToInfos(seq.constraints)
                                      : [];
                                  const chips =
                                    structured.length > 0 ? structured : parsedTip.constraints;
                                  const succesPart = parts[1]?.trim();
                                  return (
                                    <div className="border-t border-border">
                                      <button
                                        type="button"
                                        onClick={toggleHints}
                                        aria-expanded={isHintsOpen}
                                        className={cn(
                                          "flex w-full items-center gap-1.5 px-2.5 py-2 text-[11px] font-semibold transition-colors",
                                          isHintsOpen ? "text-warning" : "text-warning/90 hover:text-warning"
                                        )}
                                      >
                                        <Lightbulb className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        {isHintsOpen ? "Masquer" : "Conseils & notes"}
                                        <ChevronDown
                                          className={`ml-auto h-3 w-3 transition-transform duration-150 ${isHintsOpen ? "rotate-180" : ""}`}
                                          aria-hidden="true"
                                        />
                                      </button>
                                      {isHintsOpen && (
                                        <div className="space-y-1.5 px-2.5 pb-2.5">
                                          {chips.length > 0 && (
                                            <RushQuestConstraints constraints={chips} viewer="visitor" />
                                          )}
                                          {parsedTip.rest && (
                                            <p className={cn("text-xs leading-relaxed text-muted-foreground", stepDone && "line-through")}>
                                              <RushRichText text={parsedTip.rest} />
                                            </p>
                                          )}
                                          {succesPart && (
                                            <div className="flex items-center gap-1.5">
                                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-warning">
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src="/assets/dofus/game-icons/trophy-1.png" alt="" className="h-3 w-3 shrink-0 object-contain" />
                                                Succès : <RushRichText text={succesPart} />
                                              </span>
                                            </div>
                                          )}
                                          {seq.note && (
                                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                                              Note : {seq.note}
                                            </p>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })()}

                                {/* Panneau déroulant des ressources de l'étape (si déplié) */}
                                {hasManyItems && isResourceExpanded && (
                                  <div className="pt-2 border-t border-border">
                                    <QuestItemResourceGrid
                                      items={itemTags}
                                      completedIds={completedItemKeys}
                                      hideProvided={hideDone}
                                      showHeaderMeta={false}
                                      checkedKeys={resourceChecks}
                                      onToggleCheck={handleToggleResourceCheck}
                                    />
                                  </div>
                                )}
                                </div>{/* colonne interne */}
                                </div>{/* da-card */}
                              </div>
                            );
                          })}
                          {blockChildren.map((child) => (
                            <RushBlockChild key={child.id} child={child} surface="page" viewer="visitor" />
                          ))}
                        </div>
                      </div>
                    );
                        })}
                      </React.Fragment>
                    ))
                  )}
                </DaRail>
              )}
            </div>
          );
        })}
        </div>

      {/* ── PAGER (bas) : enchaîner les chapitres sans remonter en haut de page. ── */}
      {!isSearching && chapterPages.length > 1 && currentPage && (
        <div className="mt-6 flex items-center justify-between gap-3 border-t border-border pt-4">
          <button
            type="button"
            disabled={currentPageIndex <= 0}
            onClick={() => goToChapterPage(currentPageIndex - 1)}
            className="rounded-[3px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default"
          >
            ‹ {currentPageIndex > 0 ? chapterPages[currentPageIndex - 1].ms.title.slice(0, 28) : "Début"}
          </button>
          <span className="reg-mono shrink-0 text-[11px] tabular-nums text-muted-foreground">
            {currentPageIndex + 1} / {chapterPages.length}
          </span>
          <button
            type="button"
            disabled={currentPageIndex >= chapterPages.length - 1}
            onClick={() => goToChapterPage(currentPageIndex + 1)}
            className="rounded-[3px] border border-accent/40 px-2.5 py-1.5 text-[11px] font-semibold text-accent transition-colors hover:bg-accent/10 disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default"
          >
            {currentPageIndex < chapterPages.length - 1
              ? `${chapterPages[currentPageIndex + 1].ms.title.slice(0, 28)} ›`
              : "Fin du guide"}
          </button>
        </div>
      )}

        </div>{/* da-guide-main */}

        {/* Colonne du module — le rail PARTAGÉ, inchangé côté données : progression,
            donjons & métiers à prévoir, objets requis. `hideChapters` évite le doublon
            avec le sommaire de gauche ; le dashboard ne passe pas la prop et garde donc
            exactement son rendu (parité public ↔ interne). */}
        <div className="da-guide-aside" data-tour="rush-public-dungeons">
          <RushChapterSidebar
            guildId="public"
            milestones={milestones as any}
            completedSeqIds={completedSeqIds}
            hideProvidedResources={hideDone}
            hideChapters
            selectedChapter={currentPage?.ms.chapter ?? "ALL"}
            selectedMilestoneId={currentPage?.ms.id ?? null}
            onSelectChapter={(chapter) => {
              const idx = chapterPages.findIndex((p) => chapter === "ALL" || p.ms.chapter === chapter);
              if (idx >= 0) goToChapterPage(idx);
            }}
          />
        </div>
      </div>{/* da-guide-grid */}

      {/* ── MODALE DÉTAILS D'ÉTAPE (RushOverlayQuestDetailModal) ── */}
      {detailModalSeq && (
        <RushOverlayQuestDetailModal
          milestone={detailModalSeq.milestone}
          seq={detailModalSeq.sequence}
          isDone={
            (completedStepsByMs.get(detailModalSeq.milestone.id) || new Set()).has(
              detailModalSeq.sequence.id
            )
          }
          hideProvidedResources={hideDone}
          dungeonStates={dungeonStates}
          onSetDungeon={handleSetDungeonState}
          capturedOcreNames={capturedOcreNames}
          onOpenOcre={() => setMetamobOpen(true)}
          onOpenAchievements={(key, dungeon) => openDungeonAchievements(detailModalSeq.sequence.id, key, dungeon)}
          viewer="visitor"
          guideQuests={guideQuests}
          onClose={() => setDetailModalSeq(null)}
        />
      )}

      {/* ── MODALE SUCCÈS D'UN DONJON (Bloc I) ── */}
      {achievementTarget && (
        <DungeonAchievementsModal
          dungeon={achievementTarget.dungeon}
          dungeonKey={achievementTarget.dungeonKey}
          dungeonState={occurrenceState(
            dungeonStates,
            achievementTarget.sequenceId,
            achievementTarget.dungeonKey
          )}
          onSetDungeon={(state) =>
            handleSetDungeonState(achievementTarget.sequenceId, achievementTarget.dungeonKey, state)
          }
          mode={achievementMode}
          loadPanel={loadAchievementPanel}
          toggle={achievementSignedIn ? toggleAchievement : undefined}
          guestPseudo={character?.pseudo ?? null}
          onClose={() => setAchievementTarget(null)}
        />
      )}

      {/* ── MODALE RESSOURCES GLOBALES ── */}
      {showResources && (
        <RushOverlayResourcesModal
          resources={displayedPublicResourcesRemaining}
          allResources={displayedPublicResourcesAll}
          totalCount={displayedPublicResourcesAll.length}
          theme="site"
          checkedKeys={resourceChecks}
          onToggleCheck={handleToggleResourceCheck}
          hideProvidedResources={hideDone}
          onClose={() => setShowResources(false)}
        />
      )}

      {/* ── PENSE-BÊTE (contenu GOD, lecture seule — même modale que l'interne) ── */}
      <RushPenseBeteModal
        open={penseBeteOpen}
        onClose={() => setPenseBeteOpen(false)}
        sections={penseBeteSections}
        guildId="public"
      />

      {/* ── POPUP « REPRENDRE ? » (retour avec repère local) ── */}
      {continueModalOpen && resumeBookmarkChoices.length > 0 ? (
        <RushResumeModal
          choices={resumeBookmarkChoices}
          onResume={(choice) => {
            scrollToStep(choice.seqId);
            setContinueModalOpen(false);
          }}
          onClose={() => setContinueModalOpen(false)}
        />
      ) : null}

      {/* V2c — un toast par bloc validé / Dofus obtenu chez les visiteurs du même serveur.
          Il vit dans la page tant que la PiP est fermée ; sinon il est porté DANS la PiP. */}
      {visitor && !pipWin ? <PublicRushLiveToast events={rushLive.events} /> : null}

      </div>{/* rush-guide · coque DA */}

      {/* ── Navigation flottante haut / position / bas (comme le guide interne) ── */}
      {typeof document !== "undefined" &&
        createPortal(
          <div
            {...daScope}
            className="da-portal fixed right-4 z-[100] flex flex-col items-center gap-1 reg-panel bg-background/95 py-2 px-1.5"
            style={{ top: "50%", transform: "translateY(-50%)" }}
          >
            <button
              onClick={scrollToTop}
              disabled={!showScrollTop}
              className={`p-2 rounded-md transition-colors ${showScrollTop ? "text-muted-foreground hover:text-foreground hover:bg-surface cursor-pointer" : "text-muted-foreground cursor-not-allowed"}`}
              title="Remonter en haut"
              aria-label="Remonter en haut"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                if (activeObjective) scrollToStep(activeObjective.id);
              }}
              disabled={!activeObjective}
              className={`p-2 rounded-md transition-colors ${activeObjective ? "text-success hover:bg-success/10 cursor-pointer" : "text-muted-foreground cursor-not-allowed"}`}
              title="Revenir à la position actuelle"
              aria-label="Revenir à la position actuelle"
            >
              <MapPin className="w-4 h-4" />
            </button>
            <button
              onClick={scrollToBottom}
              disabled={!showScrollBottom}
              className={`p-2 rounded-md transition-colors ${showScrollBottom ? "text-muted-foreground hover:text-foreground hover:bg-surface cursor-pointer" : "text-muted-foreground cursor-not-allowed"}`}
              title="Aller en bas"
              aria-label="Aller en bas"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </div>,
          document.body
        )}

      {/* ── FLOATING OVERLAY PORTAL (fenêtre détachée active) ── */}
      {pipWin &&
        createPortal(
          <OverlayToastProvider>
            <GuideOverlayClient
              key={storagePrefix}
            guide={{
              id: guide.id,
              name: guide.name,
              slug: guide.slug,
              description: guide.description || undefined,
              imageUrl: guide.imageUrl || "/module-dofus/Dofus_Sylvestre.png",
            }}
            milestones={milestones}
            isGuest={true}
            loadDungeonAchievementPanel={loadAchievementPanel}
            toggleDungeonAchievement={achievementSignedIn ? toggleAchievement : undefined}
            dungeonAchievementGuestPseudo={character?.pseudo ?? null}
            // Le visiteur de CETTE page est connu (session) : le panneau de retour doit
            // proposer le formulaire complet, pas seulement le Discord. Mesure du
            // 08/11/2026 : `isGuest={true}` est codé en dur ici, il ne dit donc RIEN de
            // la session — d'où cette seconde information, explicite.
            feedbackSignedIn={!!visitor}
            // Metamob dans l'overlay (demande du 08/11/2026) : la surface publique connectée
            // reçoit l'état du profil ; l'overlay rend son bouton et sa modale lui-même, donc
            // en PiP aussi (même raison que le panneau de retour).
            metamobPseudo={visitor?.metamobPseudo ?? null}
            metamobVerified={metamob === "verified"}
            publicCapturedOcreNames={capturedOcreNames}
            pinned={pipPinned}
            // L'overlay lit EXACTEMENT les mêmes clés que la page (donc la progression
            // du personnage déclaré), et affiche son icône de classe dans son en-tête.
            guestStoragePrefix={storagePrefix}
            bountyCharacterSlot={rushAvisSlot}
            multiCharacters={
              publicMultiState
                ? publicMultiState.characterSlots.map((slot) => {
                    const declared = declaredPublicMulti.find((entry) => entry.slot === slot);
                    return {
                      slot,
                      name: declared?.name ?? slot,
                      classe: declared?.classe ?? null,
                      isMain: slot === "PRINCIPAL",
                    };
                  })
                : null
            }
            multiActiveSlot={publicMultiActiveSlot}
            onSwitchMultiCharacter={async (slot) => {
              await handlePublicSwitchMulti(slot);
            }}
            characterReady={startState.hasCharacter}
            character={{
              pseudo: character?.pseudo || characterClass?.name || "Invité",
              classe: character?.classId ?? null,
              isMain: true,
            }}
          />
          </OverlayToastProvider>,
          pipWin.document.body
        )}
      {/* V2c — les toasts du Rush Live suivent la fenêtre PiP quand elle est ouverte,
          exactement comme les toasts locaux de l'overlay (même DA, même emplacement). */}
      {pipWin
        ? createPortal(
            <PublicRushLiveToast events={rushLive.events} inPip />,
            pipWin.document.body
          )
        : null}

      {/* Visite guidée du guide : même moteur et même bulle que les tours de guilde,
          « Passer » + Échap restent disponibles. Montée sous le provider public ;
          la bulle garde les tokens du produit (elle ne dépend pas de la gouache). */}
      <TourOverlay />

    </>
    </DaThemeProvider>
  );
}

