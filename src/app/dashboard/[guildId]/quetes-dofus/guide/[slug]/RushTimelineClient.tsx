"use client";
import React, { useState, useEffect, useCallback, useMemo, useRef, memo, useDeferredValue } from "react";
import { createPortal } from "react-dom";
import { GameIcon } from "@/components/shared/game-icon";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import {
  CheckCircle2, Square, ChevronDown, ChevronUp, ChevronLeft,
  BookOpen, Flag, Users, RotateCcw, Eye, ExternalLink,
  BookmarkCheck, Loader2, CheckCheck,
  Sparkles, Construction, Sword, Lock, MapPin, Plus,
  Pencil, Crown, ChevronRight, ListCollapse, Info, Check, Search, X, CircleHelp, ClipboardList,
  Settings2, Maximize2, Lightbulb
} from "lucide-react";

import Link from "next/link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { updateUserProfile, updateMuleAlignment } from "@/server/actions/profile-actions";
import { useRouter } from "next/navigation";
import { DjPostCreateModal } from "@/components/dungeon-finder/DjPostCreateModal";
import { RushOnboardingWizardModal } from "@/components/dofus-quests/RushOnboardingWizardModal";
import { RushPenseBeteModal } from "@/components/dofus-quests/rush/RushPenseBeteModal";
import { RushCollapse } from "@/components/dofus-quests/rush/RushCollapse";
import { RushBlockDoneSeal } from "@/components/dofus-quests/rush/RushBlockDoneSeal";
import { RushCombatBanner } from "@/components/dofus-quests/rush/RushCombatBanner";
import { isRushCombatBlock, isRushInfoBlock, isRushNonQuestBlock, isRushSequenceBannerMarker, rushCombatSequenceType } from "@/lib/rush-block-types";
import { ResetConfirmModal } from "@/components/dofus-quests/ResetConfirmModal";
import LiveActivityTicker from "@/components/dofus-quests/LiveActivityTicker";
import OcreProgressModal, { type OcreMonsterLite } from "@/components/dofus-quests/OcreProgressModal";
import { GuildAlignmentModal } from "@/components/dofus-quests/rush/GuildAlignmentModal";
import AlignmentModal from "@/components/dofus-quests/AlignmentModal";
import type { AlignmentMember } from "@/components/dofus-quests/rush/GuildAlignmentPanel";
import { useGuidePresence } from "@/hooks/use-guide-presence";
import { useGuideProgressSync } from "@/hooks/use-guide-sync";
import { guideCharacterScope } from "@/lib/guide-sync";
import { isDocumentPipSupported, openPipWindow, openFallbackPopup } from "@/hooks/use-guide-pip";
import { useRushOverlayStore, type RushOverlayPayload } from "@/store/rush-overlay-store";
import GuideParticles from "@/components/dofus-quests/GuideParticles";
import { DofusObtainedBanner } from "@/components/dofus-quests/rush/DofusObtainedBanner";
import type { RushMilestone } from "@/types/rush-guide-types";
import type { RushMilestoneChild } from "@/types/rush-guide-types";
import type { RushQuestConstraints } from "@/types/rush-constraints";
import { buildRushOverlayCommunity } from "@/lib/guide-progress-helpers";
import "./guide-styles.css";
import { linkOcreAccount } from "@/server/actions/ocre-actions";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { getClass, getAlignment, ORDERS } from "@/lib/dofus-assets";
import { formatDofusLevel } from "@/lib/dofus-level";
import {
  toggleMilestoneProgress,
  resetMilestoneProgress,
  setRushSequenceProgress,
  setRushBookmark,
  setRushResourceChecks,
  applyRushAlignmentFromSequence,
  resetRushAlignment,
} from "@/server/actions/optimized-guide-actions";
import { GuildStatusPanel } from "./GuildStatusPanel";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { QuestGroupRenderer, useQuestGroups } from "./QuestGroup";
import { QuestFeedbackButton } from "@/components/dofus-quests/QuestFeedbackButton";
// Sidebar « Chapitres / ce qu'il faut prévoir » — composant PARTAGÉ (dashboard
// membre ↔ guide public) : même rendu, mêmes données dérivées.
import { RushChapterSidebar } from "@/components/dofus-quests/rush/RushChapterSidebar";
// Sommaire au langage du dock — le MÊME composant que le guide public (E2) :
// la parité public ↔ interne n'admet aucune variante « interne ».
import { RushChapterNav } from "@/components/dofus-quests/rush/RushChapterNav";
import { RushOverlayPrereqModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayPrereqModal";
import { DaRail } from "@/components/da/da-rail";
import { DaThemeProvider } from "@/components/da/da-theme";
import { useDaTheme } from "@/components/da/da-theme";
import { daScopeProps, type DaScopeProps } from "@/lib/da-scope";
import { resolveRushDaTheme } from "@/lib/rush-da-theme";
import { buildRushResumeChoices } from "@/lib/rush-resume";
import { RushResumeModal } from "@/components/dofus-quests/rush/RushResumeModal";
import { RushOverlayQuestDetailModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayQuestDetailModal";
// Modale « Ressources à prévoir » + agrégation : SOURCE UNIQUE partagée avec
// l'overlay et la page publique (mêmes clés de coche des deux côtés).
import { RushOverlayResourcesModal } from "@/app/overlay/guide/[guildId]/[slug]/components/RushOverlayResourcesModal";
import { aggregateRushResources, getDungeons } from "@/app/overlay/guide/[guildId]/[slug]/components/overlay-utils";
import { isSequenceBlockedByPrereqs, alignmentCountForCamp, findNextAlignmentCityQuest, getPrereqRefs, resolveRushSeqIcon, getSequenceNpc, isZaapCopyEnabled, getSequenceManualZaap, resolvePrereqTarget, RUSH_RESOURCES_PICTO, RUSH_ACTIVITY_TAG_CONFIG, getSequenceCoord, blockHeaderCoord, getAlignmentSet, collectCascadeUncheck, rushChapterNumbers, getSequenceSuccesses, type RushGuideQuestRef, type RushPrereqRef } from "@/lib/rush-guide-utils";
// Verrou de DONJONS : la MÊME règle que le serveur et le guide public (`rush-dungeons`).
import { doneDungeonKeysForSequence, missingRequiredDungeons, occurrenceState, sequenceDungeonProgress, shouldAutoValidateAfterDungeon, type RushDungeonMemberState, type RushDungeonState } from "@/lib/rush-dungeons";
import type { DungeonAchievementDungeon, DungeonAchievementPanelLoadInput, DungeonAchievementToggleInput } from "@/lib/rush-dungeon-achievements";
import { DungeonAchievementsModal } from "@/components/dofus-quests/rush/DungeonAchievementsModal";
import { RushDungeonsProgressTile } from "@/components/dofus-quests/rush/RushDungeonsProgressTile";
import { RushDungeonsOverviewModal } from "@/components/dofus-quests/rush/RushDungeonsOverviewModal";
import {
  rushStepKeysBySequenceId,
  mergeViewerProgressRows,
  buildRushQuestCharacters,
  questOwnerSummaries,
  type RushQuestCharacter,
} from "@/lib/rush-dofus-progress";
import { RushAccountCharacters } from "@/components/dofus-quests/rush/RushAccountCharacters";
import { computeDofusCoverage, dofusCoverageQuestRefsByDofus } from "@/lib/rush-dofus-coverage";
import type { DofusCoverageIndex } from "@/lib/dofusdex-index";
import {
  buildRushDungeonsOverview,
  rushDungeonsCounter,
  type RushOverviewDungeon,
  type RushOverviewMember,
} from "@/lib/rush-dungeons-overview";
import { getRushDungeonsCommunity } from "@/server/actions/rush-dungeons-overview-actions";
import { getRushDungeonAchievementPanel, toggleDungeonAchievement, toggleUserBounty } from "@/server/actions/dungeon-achievement-actions";
import { getRushAvisOverview } from "@/server/actions/rush-avis-actions";
import { useRushAvisState } from "@/hooks/use-rush-avis-state";
import { RushAvisModal } from "@/components/dofus-quests/rush/RushAvisModal";
import { applyQuestResourceChecks } from "@/lib/rush-resource-checks";
import {
  buildAlignmentSeries,
  groupByAlignmentSeries,
  type RushAlignmentSeriesMap,
} from "@/lib/rush-alignment-series";
import { normalizeAlignmentCamp } from "@/lib/rush-route";
import { normalizeOrderCode } from "@/lib/rush-order-codes";
import { RushAlignmentBadge } from "@/components/dofus-quests/rush/RushAlignmentBadge";
import { buildRushAlignmentIndex, resolveAlignmentRouteForProgress, summarizeAlignmentProgress } from "@/lib/rush-alignment-progress";
import { RushAlignmentOverviewPanel, type AlignmentOverviewCharacter } from "@/components/dofus-quests/rush/RushAlignmentOverviewPanel";
import { RushMultiControl } from "@/components/dofus-quests/rush/RushMultiControl";
import { RushOptionsModal } from "@/components/dofus-quests/rush/RushOptionsModal";
import {
  aggregateRushMultiResources,
  buildRushMultiDeclared,
  pruneRushMulti,
  type RushMultiProgressCharacter,
  type RushMultiState,
} from "@/lib/rush-multi";
import {
  clearMyRushMulti,
  saveMyRushMulti,
  switchMyRushMultiActive,
} from "@/server/actions/rush-multi-actions";
import { RushPrereqChoiceHint } from "@/components/dofus-quests/rush/RushPrereqChoiceHint";
import { RushChoiceGroupCard } from "@/components/dofus-quests/rush/RushChoiceGroupCard";
import { RushHideDoneToggle } from "@/components/dofus-quests/rush/RushHideDoneToggle";
import { RushBlockChild } from "@/components/dofus-quests/rush/RushBlockChild";
import { RUSH_CHILD_POSITION_END } from "@/lib/rush-block-children";
import { pickBlockBookmarkSequence } from "@/lib/rush-block-bookmark";
import { describeRushLiveLocation, type RushLiveLocation } from "@/lib/rush-live-location";
import { groupRushLiveAccounts, type RushLiveAccount } from "@/lib/rush-live-accounts";
import { RushLiveAccountCard } from "@/components/dofus-quests/rush/RushLiveAccountCard";
import { RushStartHerePanel } from "@/components/dofus-quests/rush/RushStartHerePanel";
import { getPrereqChoiceGroups } from "@/lib/rush-prereq-expr";
import {
  applyChoiceExclusivity,
  choiceRepresentatives,
  collapseChoiceGroups,
  stepCounts,
} from "@/lib/rush-choice-groups";
import { useRushDungeonStates } from "@/hooks/use-rush-dungeon-states";
import { RushQuestDungeonsPanel } from "@/components/dofus-quests/rush/RushQuestDungeonsPanel";
import { OCRE_TOTAL_STEPS, toOcrePanelData } from "@/lib/ocre-soul-stones";
import type { RushUIConfig } from "@/lib/rush-ui-config";
import { safeImageUrl } from "@/lib/security";
import { hasRushHints } from "@/lib/rush-constraints";
import { RUSH_DOFUS_META, getDofusMeta } from "@/lib/rush-dofus-meta";
import { resolveRushCharacterSlot } from "@/lib/rush-character-slot";
import { RushSeparatorBanner } from "@/components/dofus-quests/rush/RushSeparatorBanner";
import { RushInfoBanner } from "@/components/dofus-quests/rush/RushInfoBanner";
import { RushRichText } from "@/components/dofus-quests/rush/RushRichText";
import { RushOrderSelect } from "@/components/dofus-quests/rush/RushOrderSelect";
import { ContextualHelp as ContextualHelpBase } from "@/components/dofus-quests/rush/ContextualHelp";
import { RushTipLines } from "@/components/dofus-quests/rush/RushTipLines";
import { RushDofusDexTip } from "@/components/dofus-quests/rush/RushDofusDexTip";
import { RushInfoSequenceBanner } from "@/components/dofus-quests/rush/RushInfoSequenceBanner";
import { MilestoneCelebrationBurst } from "@/components/dofus-quests/rush/MilestoneCelebration";
import { RushCoordinateChip } from "@/components/dofus-quests/rush/RushCoordinateChip";
import { SuccessChip } from "@/components/dofus-quests/rush/SuccessChip";
import { NpcBadge } from "@/components/dofus-quests/rush/NpcBadge";
import { brandIconForUrl } from "@/lib/source-icons";

// ─── Types ────────────────────────────────────────────────────────────────────
type DungeonRef = { id: string; name: string; bossName: string; imageUrl?: string|null; isOptional?: boolean };
type ActivityTag = { type: string; name?: string; level?: number; count?: number; color?: string; url?: string };
/**
 * Durée de la surbrillance de la quête CIBLÉE (clic sur un prérequis, « Reprendre »,
 * reprise live) — 1,2 s : assez pour que l'œil accroche la ligne, assez court pour ne pas
 * rester allumé quand la quête suivante est déjà cochée (G4 du plan).
 */
const TARGET_HIGHLIGHT_MS = 1200;

/** Comparaison de titres de quêtes (espaces insécables, casse) pour le fallback DOM. */
const normalizeSeqName = (value: string | null | undefined) =>
  (value ?? "").replace(/\u00a0/g, " ").trim().toLowerCase();

/**
 * Retrouve la ligne d'une quête dans le DOM : **id** d'abord, puis **nom**.
 * Le nom est le filet de sécurité quand l'id cible n'est pas rendu (variante repliée,
 * page en cours de montage) : le joueur doit atterrir sur une ligne visible, pas sur un toast.
 */
function findFocusNode(id: string, name: string | null | undefined): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const byId = document.querySelector<HTMLElement>(`[data-seq-id="${id}"]`);
  if (byId) return byId;
  const wanted = normalizeSeqName(name);
  if (!wanted) return null;
  return (
    Array.from(document.querySelectorAll<HTMLElement>("[data-seq-name]")).find(
      (node) => normalizeSeqName(node.getAttribute("data-seq-name")) === wanted
    ) ?? null
  );
}

/**
 * Un seul rappel « Retour à la quête d'origine » à la fois, toutes lignes confondues :
 * en cliquant plusieurs prérequis d'affilée, les toasts de 10 s s'empilaient.
 * Objet module (et non `useRef` local) car chaque ligne est un composant distinct.
 */
const RETURN_TOAST_ID: { current: string | number | null } = { current: null };

type Sequence = { id: string; subGuideRef: string; subGuideName: string; stepFrom?: number|null; stepTo?: number|null; note?: string|null; isOptional: boolean; order: number; dungeon?: DungeonRef|null; dungeons?: DungeonRef[]; dofusdbUrl?: string|null; dofuspourlesnoobsUrl?: string|null; tips?: string|null; constraints?: RushQuestConstraints|null; alignReq?: string|null; alignOrderCode?: string|null; alignLevelReq?: number|null; isSuccess?: boolean; icon?: string | null; metamobMonsterId?: number|null; activityTags?: ActivityTag[]; };
type Milestone = { id:string; title:string; subtitle?:string|null; description?:string|null; type:string; accentColor?:string|null; imageUrl?:string|null; chapter:number; chapterLabel:string; order:number; isOptional:boolean; tips?:string|null; dofusId?:string|null; sequences:Sequence[]; children?:RushMilestoneChild[]; playerProgress?:{isCompleted:boolean;completedSteps?:any;currentStep?:string|null}[]; };
type GuildMemberProgress = { profileId:string; milestoneId:string; characterSlot?:string; userId?:string|null; isCompleted:boolean; completedSteps?:string[]; userName:string; userAvatar?:string; dofusClass?:string|null; currentStep?:string|null };
type RushTimelineClientProps = { guide:{id:string;name:string;slug:string;description?:string|null;isUnderConstruction?:boolean;imageUrl?:string|null;isDiscordConfigured?:boolean}; milestones:Milestone[]; guildProgress:GuildMemberProgress[]; guildId:string; selectedCharacter?:string; currentProfileId?:string; currentUserId?:string; mules?:any[]; rushUIConfig?: RushUIConfig; currentUserProfile:{alignment?:string|null;alignmentOrder?:string|null;alignmentLevel?:number;altPseudos?:any[];dofusClass?:string|null;metamobPseudo?:string|null;metiers?:any[];pseudoDofus?:string|null;rushMulti?:unknown;}; ocreStats?:{bosses?:{total:number;gathered:number};archis?:{total:number;gathered:number};progressPercent?:number;currentStep?:number;serverName?:string;parallelQuests?:number}|null; capturedOcreMonsterIds?:number[]; capturedMonsterNames?:string[]; ocreMonsters?:OcreMonsterLite[]; initialResourceChecks?:string[]; canViewSucces?:boolean; coverageMilestones:Milestone[]; dofusIndex:DofusCoverageIndex; };
// Dofus du jeu — SOURCE UNIQUE (`src/lib/rush-dofus-meta.ts`), partagée avec le
// studio God, le guide public et l'overlay (cinq copies divergentes avant le
// 08/10/2026 — cf. l'en-tête du module).
const DOFUS_DEFS = RUSH_DOFUS_META;
function TougliCallout({text,colorStyle="emerald"}:{text:string;colorStyle?:string}){
  const isPurple = colorStyle === "purple", isAmber = colorStyle === "amber";
  const borderCol = isPurple ? "border-info/30" : isAmber ? "border-warning/40" : "border-success/35";
  const bgGrad = isPurple
    ? "bg-gradient-to-r from-info/10 via-info/[0.03] to-transparent"
    : isAmber
      ? "bg-gradient-to-r from-warning/15 via-warning/[0.04] to-transparent"
      : "bg-gradient-to-r from-success/12 via-success/[0.03] to-transparent";
  const accentText = isPurple ? "text-info" : isAmber ? "text-warning" : "text-success";

  return (
    <div className={`flex items-start gap-2.5 px-3 py-2 rounded-[4px] border ${borderCol} ${bgGrad} my-1.5`}>
      <Sparkles className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${accentText} opacity-80`} />
      <div className="text-xs text-foreground/90 leading-relaxed font-sans font-medium"><RushRichText text={text} /></div>
    </div>
  );
}

const MemberAvatars = memo(function MemberAvatars({ members, max = 5 }: { members: GuildMemberProgress[]; max?: number }) {
  if (!members.length) return null;
  const uniqueMembers = Array.from(new Map(members.map(m => [m.profileId || m.userName, m])).values());
  const s = uniqueMembers.slice(0, max), e = uniqueMembers.length - max;
  return (
    <div className="flex items-center gap-1">
      <div className="flex -space-x-1">
        {s.map(m => (
          <div key={m.profileId} className="w-5 h-5 rounded-full border-2 border-background overflow-hidden bg-info/20 flex items-center justify-center flex-shrink-0 ring-1 ring-info/30" title={m.userName}>
            <MemberAvatar src={m.userAvatar} name={m.userName} fallbackClassName="text-caption font-semibold text-info" />
          </div>
        ))}
      </div>
      {e > 0 && <span className="text-caption font-semibold text-info">+{e}</span>}
    </div>
  );
});

/**
 * État par **personnage** (compte principal + mules) sur une quête : validée (« done »)
 * ou non, avec le repère « en cours » quand il existe. Alimente la pastille membres
 * des quêtes — y compris les quêtes bloquées par un prérequis.
 */
const QuestCharactersCtx = React.createContext<RushQuestCharacter[]>([]);

/** Modale « Membres sur cette quête » : une ligne par compte, personnages + mules. */
function QuestMembersDialog({
  open,
  onOpenChange,
  questName,
  seqId,
  characters,
  daScope,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  questName: string;
  seqId: string;
  characters: RushQuestCharacter[];
  daScope: DaScopeProps;
}) {
  const { owners, done, here, todo } = questOwnerSummaries(characters, seqId);
  // Regroupement par `profileId` : le pseudo du personnage peut différer entre le
  // profil actif (local) et les lignes serveur, jamais l'identité du compte.
  const groups = owners.map((owner) => ({
    owner: owner.ownerKey,
    ownerLabel: owner.ownerLabel,
    members: owner.characters.map((entry) => entry.character),
  }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal gap-0 p-0 sm:max-w-md"
      >
        <DialogHeader className="da-modal-head">
          <DialogTitle className="da-modal-title flex items-center gap-2">
            <Users className="h-4 w-4 text-info" aria-hidden="true" />
            Membres sur cette quête
          </DialogTitle>
          <p className="m-0 mt-0.5 truncate text-[11px] text-muted-foreground" title={questName}>
            {questName}
          </p>
        </DialogHeader>
        <div className="px-3 pt-2">
          <p className="m-0 text-[11px] text-muted-foreground">
            <span className="font-semibold text-success">
              {done.length} validée{done.length > 1 ? "s" : ""}
            </span>
            {" · "}
            <span className="font-semibold text-warning">{here.length} en cours</span>
            {" · "}
            <span className="font-semibold text-muted-foreground">
              {todo.length} non validée{todo.length > 1 ? "s" : ""}
            </span>
            {" · "}
            {characters.length} personnage{characters.length > 1 ? "s" : ""}
          </p>
        </div>
        <div className="max-h-[min(60dvh,24rem)] overflow-y-auto px-3 py-2">
          <RushAccountCharacters
            defaultExpanded
            collapsible={false}
            groups={groups.map((group) => ({
              ownerKey: group.owner,
              ownerLabel: group.ownerLabel,
              characters: group.members.map((character) => {
                const doneHere = character.doneSeqIds.has(seqId);
                const inProgress = !doneHere && character.currentSeqIds.has(seqId);
                return {
                  key: `${character.key}::${seqId}`,
                  name: character.name,
                  avatar: character.avatar,
                  classe: character.dofusClass ?? null,
                  isMain: !character.isMule,
                  isViewer: character.isViewer,
                  badge: doneHere
                    ? { label: "Validée", tone: "done" as const }
                    : inProgress
                      ? { label: "En cours", tone: "flag" as const }
                      : { label: "Non validée", tone: "muted" as const },
                };
              }),
            }))}
          />
        </div>
        <DialogFooter className="da-modal-foot">
          <Button
            onClick={() => onOpenChange(false)}
            variant="ghost"
            size="sm"
            className="text-xs text-muted-foreground"
          >
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── DungeonGroup sub-component for multi-dungeon display ─────────────────────
const DungeonGroup = memo(function DungeonGroup({
  dungeons,
  capturedMonsterSet,
  capturedMonsterNames,
  activityTags,
  metamobMonsterId,
  questName,
  onDungeonClick,
}: {
  dungeons: DungeonRef[];
  capturedMonsterSet: Set<number>;
  capturedMonsterNames: string[];
  activityTags?: ActivityTag[];
  metamobMonsterId?: number|null;
  questName: string;
  onDungeonClick: (dungeonId: string, questName: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const maxVisible = 2;
  const visible = showAll ? dungeons : dungeons.slice(0, maxVisible);
  const extra = dungeons.length - maxVisible;

  if (dungeons.length === 0) return null;

  const DungeonButton = ({ dj, compact = false }: { dj: DungeonRef; compact?: boolean }) => {
    const nameMatch = capturedMonsterNames.length > 0 && capturedMonsterNames.some(
      (n: any) => typeof n === 'string' && (
        (dj.name || '').toLowerCase().includes(n.toLowerCase()) ||
        (dj.bossName || '').toLowerCase().includes(n.toLowerCase())
      )
    );
    const captured = nameMatch || (capturedMonsterSet.size > 0 && !!metamobMonsterId && capturedMonsterSet.has(metamobMonsterId));
    const isOcreDungeon = Array.isArray(activityTags) && activityTags.some((t: any) => t.type === "ocre_dungeon" && t.name === dj.id);

    return (
      <button
        onClick={(e) => { e.stopPropagation(); onDungeonClick(dj.id, questName); }}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-all group   max-w-full min-w-0 ${
          captured
            ? "bg-success/10 border-success/40 hover:bg-success/15 shadow-sm"
            : "bg-danger/10 border-danger/30 hover:bg-danger/15"
        } ${compact ? "shrink-0" : ""}`}
        title={`${dj.name}${captured ? " ✓ Déjà capturé (Metamob)" : ""}`}
      >
        {dj.imageUrl ? (
          <img src={dj.imageUrl} alt={dj.bossName || dj.name} className={`w-4 h-4 rounded object-cover border flex-shrink-0 ${captured ? "border-success/50" : "border-border"}`} />
        ) : (
          <div className="w-4 h-4 rounded bg-elevated border border-border flex items-center justify-center"><Sword className="w-2.5 h-2.5 text-warning" /></div>
        )}
        <span className={`text-xs font-semibold truncate min-w-0 ${captured ? "text-success" : "text-danger"} ${compact ? "hidden sm:inline" : ""}`}>{dj.name}</span>
        {isOcreDungeon && !captured && (
          <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-warning/20 border border-warning/40 text-warning text-[10px] font-medium">
            <img src="/assets/icons/ocre.png" alt="" className="w-2.5 h-2.5 object-contain" />Ocre
          </span>
        )}
        {captured && (
          <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-success/20 border border-success/40 text-success text-[10px] font-medium">
            {isOcreDungeon && (
              <img src="/module-dofus/Dofus_Ocre.png" alt="Ocre" className="w-3 h-3 object-contain" />
            )}
            <CheckCircle2 className="w-2.5 h-2.5" />Capturé
          </span>
        )}
        <Plus className="w-2.5 h-2.5 group-hover:scale-125 transition-transform shrink-0 text-warning" />
      </button>
    );
  };

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {visible.map((dj) => (
        <DungeonButton key={dj.id} dj={dj} />
      ))}
      {extra > 0 && !showAll && (
        <button
          onClick={(e) => { e.stopPropagation(); setShowAll(true); }}
          className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground transition-all text-xs font-bold"
          title="Voir tous les donjons"
        >
          <ListCollapse className="w-3 h-3" />+{extra}
        </button>
      )}
      {showAll && dungeons.length > maxVisible && (
        <button
          onClick={(e) => { e.stopPropagation(); setShowAll(false); }}
          className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground transition-all text-xs font-bold"
        >
          <ChevronUp className="w-3 h-3" />Réduire
        </button>
      )}
    </div>
  );
});

// ─── SequenceRow ──────────────────────────────────────────────────────────────
const SequenceRow = memo(function SequenceRow({ seq, ms, isSeqCompleted, focusedSeqId, accentColor, onToggleSeq, onDungeonClick, hideSeqCompleted, isFirstVisible }: {
  seq: Sequence; ms: Milestone; isSeqCompleted: boolean; focusedSeqId?: string|null; accentColor: string; onToggleSeq?: ()=>void; onDungeonClick: (dungeonId: string, questName: string)=>void; hideSeqCompleted?: boolean; isFirstVisible?: boolean;
}) {
  const capturedMonsterSet=React.useContext(CapturedMonsterCtx);
  const capturedMonsterNames=React.useContext(CapturedMonsterNamesCtx);
  const onOpenOcre=React.useContext(OpenOcreCtx);
  const scrollToPrereq=React.useContext(ScrollToPrereqCtx);
  const activeSeqId = React.useContext(ActiveSeqIdCtx);
  const nextSeqId = React.useContext(NextSeqIdCtx);
  const bookmarksByMs = React.useContext(BookmarkedSeqCtx);
  const onBookmarkSeq = React.useContext(OnBookmarkSeqCtx);
  const allCompletedSeqIds = React.useContext(AllCompletedSeqIdsCtx) as Set<string>;
  const allMilestones = React.useContext(AllMilestonesCtx) as Milestone[];
              const questCharacters = React.useContext(QuestCharactersCtx);
              const guildId = React.useContext(GuildIdCtx);
  const canViewSucces = React.useContext(CanViewSuccesCtx);
  const achievementCharacter = React.useContext(AchievementCharacterCtx);
  const resourceChecks = React.useContext(ResourceChecksCtx);
  const onToggleResourceCheck = React.useContext(OnToggleResourceCheckCtx);
  const router = useRouter();
  // Menu « Chercher un groupe » : une grille bento, pas un dropdown vertical — au-delà
  // de 5 donjons, la liste déroulante devenait illisible (retour user 26/11/2026).
  const [dungeonSearchOpen, setDungeonSearchOpen] = useState(false);
  /**
   * Quêtes du guide (id → nom + état) pour la fiche d'un succès. Construite par ligne
   * (53 entrées) : aucune requête, aucun état partagé de plus.
   */
  const guideQuests = useMemo(() => {
    const out: RushGuideQuestRef[] = [];
    for (const milestone of allMilestones) {
      for (const sequence of milestone.sequences ?? []) {
        for (const id of (sequence as { questDbIds?: number[] }).questDbIds ?? []) {
          out.push({
            id,
            name: sequence.subGuideName || `Quête ${id}`,
            done: allCompletedSeqIds.has(sequence.id),
            sequenceId: sequence.id,
          });
        }
      }
    }
    return out;
  }, [allMilestones, allCompletedSeqIds]);
  const isActive = seq.id === activeSeqId && !isSeqCompleted;
  const isNext = seq.id === nextSeqId && !isSeqCompleted && !isActive;
  const isThisBookmarked = seq.id === (bookmarksByMs.get(ms.id) ?? null);
  /** Comptes de la guilde ayant validé (ou non) CETTE quête — mules regroupées. */
  const questMembers = useMemo(
    () => questOwnerSummaries(questCharacters, seq.id),
    [questCharacters, seq.id]
  );
  const [membersModalOpen, setMembersModalOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  /** Portée de la DA pour les nœuds portailés (Radix et `createPortal` sortent de la coque). */
  const daScope = daScopeProps(useDaTheme());
  const questName=seq.subGuideName||seq.subGuideRef||"Quête sans nom";
  const alignmentSeries = React.useContext(AlignmentSeriesCtx);
  const alignmentLabel = alignmentSeries.get(seq.id)?.label ?? null;
  // Donjons : la MÊME source que les trois surfaces (`getDungeons` applique les groupes
  // « au choix » et complète les noms non résolus en base). Le compteur de la pastille
  // annonce des EXIGENCES (un groupe = 1), jamais le nombre brut de donjons.
  const allDungeons = getDungeons(seq as any);
  // Donjons : coche par OCCURRENCE (quête × donjon), ouverte depuis la pastille.
  const dungeonActions = React.useContext(RushDungeonActionsCtx);
  const [dungeonsOpen, setDungeonsOpen] = useState(false);
  // « Donjon requis non fait » : le panneau des donjons de CETTE quete s ouvre tout seul.
  React.useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<{ seqId?: string }>).detail?.seqId;
      if (id && id === seq.id) setDungeonsOpen(true);
    };
    window.addEventListener("rush:open-dungeons", onOpen);
    return () => window.removeEventListener("rush:open-dungeons", onOpen);
  }, [seq.id]);
  // Bloc I — succès du donjon : cible locale à la ligne, panneau plein.
  const [achievementTarget, setAchievementTarget] = useState<{ dungeonKey: string; dungeon: DungeonAchievementDungeon } | null>(null);
  const openDungeonAchievements = useCallback((dungeonKey: string, dungeon: { id?: string; name?: string; bossName?: string; imageUrl?: string }) => {
    if (!dungeon.id) return;
    setAchievementTarget({
      dungeonKey,
      dungeon: {
        id: dungeon.id,
        name: dungeon.name ?? "Donjon",
        bossName: dungeon.bossName ?? null,
        imageUrl: dungeon.imageUrl ?? null,
      },
    });
  }, []);
  const loadAchievementPanel = useCallback((input: DungeonAchievementPanelLoadInput) => {
    if (!achievementTarget) return Promise.resolve({ success: false as const, error: "Donjon introuvable" });
    return getRushDungeonAchievementPanel({
      guildId,
      sequenceId: seq.id,
      dungeonId: input.dungeonId,
      characterSlot: input.characterSlot ?? achievementCharacter,
    });
  }, [achievementTarget, guildId, seq.id, achievementCharacter]);
  const toggleAchievement = useCallback((input: DungeonAchievementToggleInput) => {
    if (!achievementTarget) return Promise.resolve({ success: false as const, error: "Donjon introuvable" });
    return toggleDungeonAchievement({
      guildId,
      dungeonId: input.dungeonId,
      achievementId: input.achievementId,
      characterSlot: input.characterSlot ?? achievementCharacter,
    });
  }, [achievementTarget, guildId, achievementCharacter]);
  const dungeonProgress = sequenceDungeonProgress(
    seq as any,
    doneDungeonKeysForSequence(dungeonActions.states, seq.id)
  );
  const dungeonBlocks = dungeonProgress.requiredBlocks;
  const doneDungeonBlocks = dungeonProgress.requiredBlocks - dungeonProgress.missingBlocks;
  const dbUrl=seq.dofusdbUrl, noobsUrl=seq.dofuspourlesnoobsUrl;
  // Camp requis (quête d'alignement) : seul un camp CONNU est annoncé.
  //
  // Le seuil `alignOrderReq` a été retiré le 27/10/2026 (S5-1) : il valait `1` sur les
  // 66 séquences qui le portaient, donc « lv.1 » ne disait rien, et son test de
  // satisfaction (`isReqMet`) n'était lu nulle part. Le verrou de palier réel est
  // `alignLevelReq` + `alignmentCountForCamp` (`rush-guide-utils.ts`). Et un `alignReq`
  // illisible (rang numérique écrit par un ancien seed) n'affiche RIEN : il ne doit
  // jamais devenir une étiquette « 50 » sur la ligne de quête.
  const campLabel = seq.alignReq && seq.alignReq !== "neutre" ? (getAlignment(seq.alignReq)?.name ?? null) : null;

  // Une seule bulle par compte (`profileId`) : les mules restent dans le détail.
  const memberStack = questMembers.owners.filter(
    (owner) => owner.state === "done" || owner.state === "here"
  );
  const doneOwners = questMembers.owners.filter((owner) => owner.state === "done").length;
  const totalOwners = questMembers.owners.length;
  const membersButton =
    questCharacters.length > 0 ? (
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setMembersModalOpen(true);
        }}
        className={`flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[3px] px-1 py-0.5 transition-colors ${
          doneOwners > 0 ? "hover:bg-success/10" : "hover:bg-elevated"
        }`}
        title={`Membres sur cette quête : ${doneOwners} compte${
          doneOwners > 1 ? "s" : ""
        } validé${doneOwners > 1 ? "s" : ""} sur ${totalOwners} · ${questCharacters.length} personnage${
          questCharacters.length > 1 ? "s" : ""
        } (mules incluses dans le détail)`}
        aria-label={`Membres sur cette quête : ${doneOwners} compte${
          doneOwners > 1 ? "s" : ""
        } validé${doneOwners > 1 ? "s" : ""} sur ${totalOwners}`}
      >
        {memberStack.length > 0 ? (
          <span className="flex items-center -space-x-1">
            {memberStack.slice(0, 6).map((owner, index) => {
              const isDone = owner.state === "done";
              return (
                <span
                  key={owner.ownerKey}
                  className={`${index >= 5 ? "hidden sm:flex" : "flex"} h-4 w-4 shrink-0 overflow-hidden rounded-full border border-background bg-surface ring-1 ${
                    isDone ? "ring-success/50" : "ring-warning/50"
                  }`}
                  title={`${owner.ownerLabel} — ${isDone ? "validée" : "en cours"}`}
                >
                  <MemberAvatar
                    src={owner.avatar}
                    name={owner.ownerLabel}
                    fallbackClassName={`text-[7px] font-semibold ${
                      isDone ? "text-success" : "text-warning"
                    }`}
                  />
                </span>
              );
            })}
            {memberStack.length > 6 ? (
              <span className="hidden pl-1 text-[9px] font-semibold tabular-nums text-muted-foreground sm:inline">
                +{memberStack.length - 6}
              </span>
            ) : null}
          </span>
        ) : (
          <Users
            className={`h-3.5 w-3.5 ${
              doneOwners > 0 ? "text-success" : "text-muted-foreground"
            }`}
            aria-hidden="true"
          />
        )}
        <span
          className={`font-mono text-[10px] font-bold tabular-nums ${
            doneOwners > 0 ? "text-success/80" : "text-muted-foreground"
          }`}
        >
          {doneOwners}/{totalOwners}
        </span>
      </button>
    ) : null;

  /** F6 — prérequis multiples : la modale de l'overlay, pas une liste de chips. */
  const [prereqModal, setPrereqModal] = useState<RushPrereqRef[] | null>(null);
  const prereqBlocked = !isSeqCompleted && isSequenceBlockedByPrereqs(seq as any, allCompletedSeqIds, allMilestones as any);

  if (prereqBlocked) {
    // Source UNIQUE des prérequis (tags `prereq_text` + chaîne des rangs, L2) : la carte
    // bloquée nomme donc aussi le rang précédent d'un Ordre, qui n'a aucun tag.
    const prereqRefs = getPrereqRefs(seq as any, allMilestones as any);
    /**
     * **Seuls les prérequis encore manquants** sont affichés. Mesure du 25/11/2026 :
     * le rang 4 d'un Ordre affichait « À terminer avant : [rang 3] » alors que le rang 3
     * était coché — le vrai verrou était le **palier de cité**. La carte nomme donc le
     * verrou réel, jamais un prérequis déjà satisfait.
     */
    const missingPrereqs = prereqRefs.filter((p) => !allCompletedSeqIds.has(p.seqId));
    /** Groupes « au choix » (`prereq_expr`) : une seule alternative suffit. */
    const choiceGroups = getPrereqChoiceGroups(seq as any, allMilestones as any);
    const totalPrereqs = missingPrereqs.length;
    const singleName = totalPrereqs === 1 ? missingPrereqs[0]?.name : null;
    // Verrou de PALIER : une quête d'Ordre exige 20/40/60/80/100 quêtes de cité. Sans ce
    // libellé, la carte affichait « 0 prérequis à terminer » (aucun tag à lister).
    const levelReq = seq.alignLevelReq ?? 0;
    const cityCount = levelReq > 0
      ? alignmentCountForCamp(allMilestones as any, allCompletedSeqIds, seq.alignReq ?? null)
      : 0;
    const palierLocked = levelReq > 0 && cityCount < levelReq;
    // Un donjon requis peut être le seul verrou restant ; sans ce libellé, la carte
    // restait muette (« Verrouillée ») ou montrait un prérequis déjà fait.
    const missingDungeonNames = dungeonProgress.blocked
      ? missingRequiredDungeons(seq as any, doneDungeonKeysForSequence(dungeonActions.states, seq.id)).map((d) => d.name)
      : [];
    // Bouton intelligent : la première quête de CITÉ de la même cité qui reste à faire.
    const nextAlignmentQuest = palierLocked
      ? findNextAlignmentCityQuest(seq as any, allMilestones as any, allCompletedSeqIds)
      : null;
    // Même anatomie que la carte normale : un NŒUD inerte (le cadenas) et une carte
    // peinte par `da-row[data-state="locked"]` — filet pointillé, carte à 78 %, comme
    // dans l'overlay et le guide public. Le rouge de la carte disparaît : il ne disait
    // pas le verrou, il le criait.
    return (
      <>
      <div data-seq-id={seq.id} data-seq-name={seq.subGuideName || seq.subGuideRef || ""} data-state="locked" data-here={isThisBookmarked ? "true" : undefined} className="da-row scroll-mt-24">
        <span className="da-node" aria-hidden="true"><Lock className="h-3.5 w-3.5" /></span>
        <div className={`da-card transition-colors ${focusedSeqId===seq.id?"ring-2 ring-success ring-offset-2 ring-offset-background":""}`}>
        <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 px-3 pt-3 pb-0">
          {/* MÊME icône de quête que la carte normale : une carte bloquée reste une quête,
              elle doit se reconnaître d'un coup d'œil dans la liste. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={seq.icon ? safeImageUrl(resolveRushSeqIcon(seq.icon) as string) : "/assets/icons/icone-quete.png"} alt="" className="w-4 h-4 shrink-0 object-contain opacity-90" loading="lazy" />
          <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-muted-foreground">
            <RushAlignmentBadge label={alignmentLabel} /> {questName}
          </p>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {membersButton}
            {/* 18/11/2026 — une quête verrouillée n'est pas jouable : on n'y pose plus de repère.
                S'il en existait un avant le verrou, il reste retirable (sinon il serait collé). */}
            {isThisBookmarked && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); onBookmarkSeq(seq.id, ms); }}
                className="flex shrink-0 items-center justify-center rounded-[3px] p-1.5 transition-colors cursor-pointer bg-warning/15 text-warning"
                title="Retirer le repère (Je suis ici)"
                aria-label="Retirer le repère"
              >
                <BookmarkCheck className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        {totalPrereqs > 0 ? (
          <>
            {/* 19/11/2026 — une seule ligne compacte, sans badge ni sous-boîte :
                le cadenas du nœud suffit à dire le verrou, la ligne dit quoi faire.
                Le clic mène à la quête (un seul prérequis) ou ouvre la liste (plusieurs). */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (totalPrereqs === 1 && singleName) {
                  scrollToPrereq(singleName, missingPrereqs[0]?.seqId ?? null);
                } else {
                  setPrereqModal(missingPrereqs);
                }
              }}
              aria-haspopup={totalPrereqs > 1 ? "dialog" : undefined}
              aria-label={
                totalPrereqs === 1 && singleName
                  ? `Voir la quête requise : ${singleName}`
                  : `Voir les ${totalPrereqs} quêtes à terminer avant`
              }
              data-tour={isFirstVisible ? "quest-prerequisite" : undefined}
              className="group mt-1 inline-flex max-w-full items-center gap-1 self-start px-3 pb-3 text-left text-[11px] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-warning/50"
            >
              <span aria-hidden="true" className="shrink-0">↳</span>
              <span className="shrink-0">À terminer avant :</span>
              <span className="min-w-0 truncate font-semibold text-warning group-hover:underline">
                {singleName ?? `${totalPrereqs} quêtes`}
              </span>
              <span aria-hidden="true" className="shrink-0">›</span>
            </button>
            {prereqModal ? (
              <RushOverlayPrereqModal
                prereqs={prereqModal}
                isDone={(id) => allCompletedSeqIds.has(id)}
                onGoTo={(seqId) => {
                  const ref = missingPrereqs.find((p) => p.seqId === seqId);
                  scrollToPrereq(ref?.name ?? "", seqId);
                  setPrereqModal(null);
                  // Retour : le joueur a quitte sa quete d origine (souvent un autre bloc).
                  // Un seul rappel à la fois : le précédent est fermé avant d'afficher le nouveau.
                  if (RETURN_TOAST_ID.current !== null) {
                    toast.dismiss(RETURN_TOAST_ID.current);
                    RETURN_TOAST_ID.current = null;
                  }
                  RETURN_TOAST_ID.current = toast("Retour a la quete d origine", {
                    description: questName,
                    action: {
                      label: "Revenir",
                      onClick: () => {
                        RETURN_TOAST_ID.current = null;
                        scrollToPrereq(questName, seq.id);
                      },
                    },
                    duration: 10000,
                  });
                }}
                onClose={() => setPrereqModal(null)}
              />
            ) : null}
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3 pt-1">
            <p className="text-[11px] text-muted-foreground">
              {palierLocked
                ? `Encore ${Math.max(0, levelReq - cityCount)} quête${levelReq - cityCount > 1 ? "s" : ""} de cité (${cityCount}/${levelReq})`
                : missingDungeonNames.length > 0
                  ? `Il faut d'abord faire le donjon : ${missingDungeonNames.join(", ")}`
                  : "Verrouillée"}
            </p>
            {nextAlignmentQuest ? (
              <button
                type="button"
                onClick={() => scrollToPrereq(nextAlignmentQuest.name, nextAlignmentQuest.seqId)}
                className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-warning/40 bg-warning/10 px-2.5 py-1 text-[11px] font-semibold text-warning transition-colors hover:bg-warning/20"
                title={`Aller à : ${nextAlignmentQuest.name}`}
              >
                Prochaine quête de cité
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        )}
        {choiceGroups.length > 0 && (
          <div className="px-3 pb-3">
            <RushPrereqChoiceHint groups={choiceGroups} />
          </div>
        )}
        </div>
        </div>
      </div>
      <QuestMembersDialog
        open={membersModalOpen}
        onOpenChange={(next) => setMembersModalOpen(next)}
        questName={questName}
        seqId={seq.id}
        characters={questCharacters}
        daScope={daScope}
      />
      </>
    );
  }

  // État de la ligne à la grammaire de la DA — MÊME vocabulaire que l'overlay et
  // le guide public : `done` · `next` (à faire maintenant) · `todo` · `locked`.
  const daState = isSeqCompleted ? "done" : isActive || isNext ? "next" : "todo";

  return (
    <>
      {/* Anatomie de l'overlay (E3) : `da-row[data-state]` + NŒUD hors carte.
          Le nœud EST le bouton de coche : même handler, même `aria-label`, même
          garde — seul son habillage change. Les briques de guilde (membres ici,
          donjons, repère, conseils) restent DANS la carte, à la même place. */}
      <div
        data-seq-id={seq.id}
        data-seq-name={seq.subGuideName || seq.subGuideRef || ""}
        data-state={daState}
        data-here={isThisBookmarked ? "true" : undefined}
        className="da-row scroll-mt-24"
      >
        {onToggleSeq && (
          <button
            type="button"
            data-tour={isFirstVisible ? "quest-completion" : undefined}
            onClick={e => { e.stopPropagation(); onToggleSeq(); }}
            className="da-node cursor-pointer"
            title={isSeqCompleted ? "Décocher" : "Valider"}
            aria-label={isSeqCompleted ? "Décocher cette quête" : "Valider cette quête"}
          >
            {/* Coche fine 2 px : le vert reste l'ÉTAT, jamais un aplat (fixe 25). */}
            {isSeqCompleted && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
          </button>
        )}
        <div
          tabIndex={0}
          className={`da-card group transition-colors ${focusedSeqId === seq.id ? "ring-2 ring-success ring-offset-2 ring-offset-background" : ""}`}
        >
        <div className="flex min-w-0 flex-1 flex-col gap-2">
        {/* ── Ligne principale ── */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Nom + position + tags */}
          <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {resolveRushSeqIcon(seq.icon) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={safeImageUrl(resolveRushSeqIcon(seq.icon) as string)} alt="" className="w-4 h-4 object-contain shrink-0" loading="lazy" />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src="/assets/icons/icone-quete.png" alt="" className="w-4 h-4 object-contain opacity-90 shrink-0 self-center" loading="lazy" />
            )}
            {campLabel && (
              <span
                className="font-[family-name:var(--da-font-title)] text-[10px] font-bold shrink-0"
                style={{ color: seq.alignReq === "bontarien" ? "var(--info)" : "var(--danger)" }}
              >
                {campLabel} :
              </span>
            )}
            {/* Nom de quête en TEXTE SIMPLE : les deux pastilles de marque juste à droite
                (DofusPourLesNoobs / DofusDB) portent déjà les liens vers ces fiches — un
                titre cliquable vers la même URL faisait doublon (retour user 08/10/2026). */}
            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="min-w-0 flex-1 cursor-pointer break-words text-left text-[13px] font-semibold leading-snug text-foreground transition-colors hover:text-warning"
              aria-label={`Voir les détails de ${questName}`}
              title="Voir les détails complets de la quête"
            >
              <RushAlignmentBadge label={alignmentLabel} />{" "}
              {questName}
            </button>
            {(() => {
              const npc = getSequenceNpc(seq);
              if (!npc || (!npc.name && npc.id === null)) return null;
              return <NpcBadge npcId={npc.id} name={npc.name} imageUrl={npc.imageUrl} size="md" className="shrink-0" />;
            })()}
            {isNext && !isSeqCompleted && (
              <span className="font-mono shrink-0 text-[11px] text-muted-foreground">à faire</span>
            )}
            {/* Quête d'alignement : donne un camp + niveau au perso quand cochée (détail complet en modale) */}
            {(() => {
              const align = getAlignmentSet(seq);
              if (!align) return null;
              const label = align.camp === "brakmarien" ? "Brakmarien" : align.camp === "bontarien" ? "Bontarien" : align.camp;
              return (
                <span
                  className="inline-flex items-center gap-1 shrink-0 text-[11px] text-muted-foreground"
                  title={`Quête d'alignement → ${label}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={align.camp === "brakmarien" ? "/ordres/brakmar.png" : "/ordres/bonta.png"} alt="" className="h-3 w-3 shrink-0 object-contain" />
                  Alignement {label}
                </span>
              );
            })()}
            {seq.isSuccess && (
              <span className="shrink-0 text-[11px] font-semibold text-warning">Succès</span>
            )}
            {seq.isOptional && (
              <span className="shrink-0 text-[11px] text-muted-foreground">Bonus</span>
            )}
          </div>
          {/* Actions groupées : position · liens externes · repère · détails.
              Même anatomie que le guide public (mesure du 20/11/2026) : la position est
              à DROITE, juste avant le bloc des favicons ; logos de marque servis EN LOCAL
              (brandIconForUrl) : plus aucune requête google.com/s2/favicons. */}
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {(() => {
              const coord = getSequenceCoord(seq);
              if (!coord) return null;
              const zaapEnabled = isZaapCopyEnabled(seq);
              const manualZaap = getSequenceManualZaap(seq);
              return (
                <RushCoordinateChip coordText={coord.raw} showIcon menuOnClick npc={getSequenceNpc(seq)} mapId={coord.mapId} worldId={coord.worldId ?? null} showZaap={zaapEnabled} manualZaap={manualZaap} className="shrink-0" />
              );
            })()}
            <div className="flex items-center gap-0.5 rounded-[4px] border border-border bg-surface p-0.5">
            {dungeonBlocks > 0 && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); setDungeonsOpen(v => !v); }}
                aria-expanded={dungeonsOpen}
                aria-label={`Donjons de cette quête (${doneDungeonBlocks}/${dungeonBlocks} exigences faites)`}
                title="Donjons de cette quête — cliquer pour cocher fait / à faire"
                className={`inline-flex shrink-0 items-center gap-1 rounded-[3px] px-1 py-0.5 text-[11px] font-semibold text-warning transition-colors hover:bg-warning/10 ${doneDungeonBlocks < dungeonBlocks ? "ring-2 ring-danger/60 animate-pulse motion-reduce:animate-none" : ""}`}
              >
                {/* Picto RÉEL du jeu (même asset que le tag « Donjon requis »). */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={RUSH_ACTIVITY_TAG_CONFIG.donjon.imagePath} alt="" aria-hidden="true" loading="lazy" className="h-3 w-3 object-contain" />
                Donjon ×{dungeonBlocks}
                {doneDungeonBlocks > 0 && (
                  <span className="text-[10px] font-mono text-success">{doneDungeonBlocks}/{dungeonBlocks}</span>
                )}
              </button>
            )}
            <SuccessChip
              successes={getSequenceSuccesses(seq)}
              quests={guideQuests}
              milestones={allMilestones as Milestone[]}
              validation={{
                guildId,
                altPseudo: achievementCharacter,
                onValidated: () => {
                  router.refresh();
                  dungeonActions.refresh?.();
                },
              }}
              onGoToQuest={(sequenceId) => scrollToPrereq(seq.subGuideName, sequenceId)}
              compact
            />
            {membersButton}
            {(() => {
              const icon = brandIconForUrl(noobsUrl);
              if (!noobsUrl || !icon) return null;
              return (
                <a
                  href={noobsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  title={`Soluce ${icon.label}`}
                  className="rounded-[3px] p-1.5 transition-colors hover:bg-elevated"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={icon.src} alt="" className="h-3.5 w-3.5 rounded-[3px]" loading="lazy" />
                </a>
              );
            })()}
            {(() => {
              const icon = brandIconForUrl(dbUrl);
              if (!dbUrl || !icon) return null;
              return (
                <a
                  href={dbUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={e => e.stopPropagation()}
                  title={`Fiche ${icon.label}`}
                  className="rounded-[3px] p-1.5 transition-colors hover:bg-elevated"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={icon.src} alt="" className="h-3.5 w-3.5 rounded-[3px]" loading="lazy" />
                </a>
              );
            })()}
            {onToggleSeq && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onBookmarkSeq(seq.id, ms); }}
                className={`flex items-center justify-center p-1.5 rounded-[3px] transition-colors shrink-0 cursor-pointer ${
                  isThisBookmarked
                    ? "text-warning bg-warning/15"
                    : "text-muted-foreground hover:text-warning hover:bg-elevated"
                }`}
                title={isThisBookmarked ? "Retirer le repère (Je suis ici)" : "Je suis ici"}
                aria-label={isThisBookmarked ? "Retirer le repère" : "Je suis ici"}
              >
                {isThisBookmarked ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Flag className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setDetailOpen(true); }}
              className="flex items-center justify-center p-1.5 rounded-[3px] transition-colors shrink-0 cursor-pointer text-muted-foreground hover:text-foreground hover:bg-elevated"
              title="Voir les détails (donjons, ressources, conseils, liens)"
              aria-label="Détails"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
            </div>
          </div>
        </div>

        {/* ── Tougli callout ── */}
        {(() => {
          const t = seq.activityTags?.find((x: any) => x.type === "tougli_box");
          if (!t?.name) return null;
          return <div><TougliCallout text={t.name} colorStyle={t.color || "emerald"} /></div>;
        })()}
        {/* ── Donjon(s) : coche par OCCURRENCE, panneau ouvert depuis la pastille ── */}
        {dungeonsOpen && allDungeons.length > 0 && (
          <RushQuestDungeonsPanel
            seq={seq as any}
            guildId={guildId}
            states={dungeonActions.states}
            busyKey={dungeonActions.busyKey}
            others={dungeonActions.others}
            onSet={dungeonActions.onSet}
            onClose={() => setDungeonsOpen(false)}
            capturedOcreNames={capturedMonsterNames}
            onOpenOcre={onOpenOcre}
            onOpenAchievements={canViewSucces ? openDungeonAchievements : undefined}
            footer={
              (() => {
                // Un donjon du tag peut ne pas être résolu en base (alternative « au
                // choix » sans id). Plusieurs donjons résolus ⇒ menu explicite : l'ancien
                // bouton visait toujours le PREMIER de la liste (retour 26/11/2026).
                const searchable = [
                  ...new Map(
                    allDungeons
                      .filter((d) => !!d.id)
                      .map((d) => [d.id as string, d] as const)
                  ).values(),
                ];
                if (searchable.length === 0) return undefined;
                if (searchable.length === 1) {
                  const only = searchable[0];
                  return (
                    <button
                      type="button"
                      onClick={() => onDungeonClick(only.id as string, questName)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <GameIcon src="crossed-swords.png" className="h-3 w-3" />
                      Chercher un groupe
                    </button>
                  );
                }
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setDungeonSearchOpen(true)}
                      aria-label="Chercher un groupe pour un donjon de cette quête"
                      aria-haspopup="dialog"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <GameIcon src="crossed-swords.png" className="h-3 w-3" />
                      Chercher un groupe
                      <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
                    </button>
                    <Dialog open={dungeonSearchOpen} onOpenChange={setDungeonSearchOpen}>
                      <DialogContent
                        {...daScope}
                        overlayClassName="da-modal-scrim"
                        className="da-modal da-portal gap-0 p-0 sm:max-w-lg"
                      >
                        <DialogHeader className="da-modal-head">
                          <DialogTitle className="da-modal-title flex items-center gap-2">
                            <GameIcon src="crossed-swords.png" className="h-4 w-4" />
                            Chercher un groupe
                          </DialogTitle>
                        </DialogHeader>
                        <div className="px-4 pb-4">
                          <p className="mb-2 text-[11px] text-muted-foreground">
                            {questName} · {searchable.length} donjon{searchable.length > 1 ? "s" : ""}
                          </p>
                          {/* Bento : une carte par donjon, deux colonnes dès que la place
                              le permet. La grille scrolle au lieu d'allonger la modale. */}
                          <div className="grid max-h-[min(60vh,26rem)] grid-cols-1 gap-1.5 overflow-y-auto overscroll-contain sm:grid-cols-2">
                            {searchable.map((dungeon) => (
                              <button
                                key={dungeon.id}
                                type="button"
                                onClick={() => {
                                  setDungeonSearchOpen(false);
                                  onDungeonClick(dungeon.id as string, questName);
                                }}
                                className="group flex min-h-11 min-w-0 items-center gap-2 rounded-[5px] border border-border bg-surface p-2 text-left transition-colors hover:border-border-strong hover:bg-elevated"
                              >
                                {dungeon.imageUrl ? (
                                  // Vraie vignette du donjon : même asset que la pastille
                                  // et la fiche, jamais un glyphe d'interface.
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={dungeon.imageUrl}
                                    alt=""
                                    className="h-10 w-10 shrink-0 rounded-[4px] border border-border object-contain"
                                    loading="lazy"
                                  />
                                ) : (
                                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[4px] border border-border bg-background">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src="/assets/dofus-ui/pictos/donjon.png"
                                      alt=""
                                      className="h-5 w-5 object-contain"
                                      loading="lazy"
                                    />
                                  </span>
                                )}
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-xs font-semibold text-foreground">
                                    {dungeon.name || dungeon.bossName || "Donjon"}
                                  </span>
                                  {dungeon.bossName && dungeon.name ? (
                                    <span className="block truncate text-[10px] text-muted-foreground">
                                      {dungeon.bossName}
                                    </span>
                                  ) : null}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </>
                );
              })()
            }
          />
        )}

        {/* ── Tips & Note — dépliables ── */}
        {(() => {
          let tipsText = String(seq.tips || "");
          const hasPosTag = Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => t.type === "pos_tags");
          if (hasPosTag) tipsText = tipsText.replace(/[^\n]*position de lancement[^\n]*/gi, "").trim();
          if (!hasRushHints({ tips: tipsText, note: seq.note, constraints: seq.constraints })) return null;
          return <CollapsibleHints tipsText={tipsText} note={seq.note || null} constraints={seq.constraints ?? null} />;
        })()}
        </div>
        </div>
      </div>
      <QuestMembersDialog
        open={membersModalOpen}
        onOpenChange={(next) => setMembersModalOpen(next)}
        questName={questName}
        seqId={seq.id}
        characters={questCharacters}
        daScope={daScope}
      />
      {/* Modal détails — réutilise celle de l'overlay (portaled) */}
      {detailOpen && createPortal(
        <RushOverlayQuestDetailModal
          milestone={ms as any}
          seq={seq as any}
          isDone={isSeqCompleted}
          guildId={guildId}
          hideProvidedResources={!!hideSeqCompleted}
          checkedKeys={resourceChecks}
          onToggleResourceCheck={onToggleResourceCheck}
          capturedOcreNames={capturedMonsterNames}
          onOpenOcre={onOpenOcre}
          dungeonStates={dungeonActions.states}
          dungeonBusyKey={dungeonActions.busyKey}
          dungeonOthers={dungeonActions.others}
          onSetDungeon={dungeonActions.onSet}
          onOpenAchievements={canViewSucces ? openDungeonAchievements : undefined}
          viewer="member"
          guideQuests={guideQuests}
          onClose={() => setDetailOpen(false)}
        />,
        document.body
      )}
      {achievementTarget && (
        <DungeonAchievementsModal
          dungeon={achievementTarget.dungeon}
          dungeonKey={achievementTarget.dungeonKey}
          dungeonState={occurrenceState(dungeonActions.states, seq.id, achievementTarget.dungeonKey)}
          onSetDungeon={(state) => dungeonActions.onSet(seq.id, achievementTarget.dungeonKey, state)}
          mode="member"
          loadPanel={loadAchievementPanel}
          toggle={toggleAchievement}
          characterSlot={achievementCharacter}
          onClose={() => setAchievementTarget(null)}
        />
      )}
    </>
  );
});

// ─── Rush Live — comptes, repères et lignes de la modale ────────────────────
type RushLiveMemberRowMember = {
  profileId?: string;
  userName?: string | null;
  userAvatar?: string | null;
  characterSlot?: string | null;
  surfaces?: string[];
  dofusClass?: string | null;
  alignment?: string | null;
  alignmentLevel?: number | null;
  location: RushLiveLocation;
  isViewer?: boolean;
};

function RushLiveAlignmentBadge({
  member,
}: {
  member: Pick<RushLiveMemberRowMember, "alignment" | "alignmentLevel">;
}) {
  const level = Number(member.alignmentLevel ?? 0);
  const alignLabel =
    member.alignment === "brakmarien"
      ? "Brakmarien"
      : member.alignment === "bontarien"
        ? "Bontarien"
        : member.alignment;
  const showAlign = !!member.alignment && member.alignment !== "neutre" && level > 0;
  if (!showAlign) return null;
  return (
    <span
      className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-info/40 bg-info/10 px-1.5 py-0.5 text-[10px] font-bold text-info"
      title={`Alignement : ${alignLabel} ${level}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={member.alignment === "brakmarien" ? "/ordres/brakmar.png" : "/ordres/bonta.png"}
        alt=""
        className="h-3 w-3 object-contain"
      />
      {alignLabel} {level}
    </span>
  );
}

/** Repères cliquables d'un personnage (source unique : ligne live, carte compte, hors ligne). */
function RushLiveBookmarks({
  location,
  onGoToSequence,
}: {
  location: RushLiveLocation;
  onGoToSequence?: (sequenceId: string) => void;
}) {
  const renderBookmark = (bookmark: RushLiveLocation["bookmarks"][number], index: number) => {
    const questIcon = bookmark.sequenceIcon
      ? safeImageUrl(resolveRushSeqIcon(bookmark.sequenceIcon) ?? "") || "/assets/icons/icone-quete.png"
      : "/assets/icons/icone-quete.png";
    const dofusIcon = bookmark.dofusId ? getDofusMeta(bookmark.dofusId)?.imageUrl ?? null : null;
    const clickable = !!onGoToSequence && !!bookmark.sequenceId;
    const content = (
      <>
        <span className="flex shrink-0 items-center gap-1" aria-hidden="true">
          {dofusIcon ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={dofusIcon} alt="" className="h-5 w-5 object-contain" loading="lazy" />
          ) : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={questIcon} alt="" className="h-4 w-4 object-contain" loading="lazy" />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={`block break-words text-[11px] leading-snug ${
              clickable
                ? "text-foreground underline decoration-foreground/25 underline-offset-2 group-hover:text-success group-hover:decoration-success/50"
                : "text-foreground/90"
            }`}
          >
            {bookmark.primary}
          </span>
          {bookmark.secondary && (
            <span className="block break-words text-[10px] leading-snug text-muted-foreground">
              {bookmark.secondary}
            </span>
          )}
        </span>
      </>
    );
    const key = `${bookmark.milestoneId ?? "ms"}-${bookmark.sequenceId ?? index}`;
    if (clickable) {
      return (
        <button
          key={key}
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onGoToSequence!(bookmark.sequenceId!);
          }}
          title="Aller à cette quête dans le guide"
          className="group mt-1 flex w-full items-start gap-1.5 rounded-[4px] p-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
        >
          {content}
        </button>
      );
    }
    return (
      <span key={key} className="mt-1 flex items-start gap-1.5">
        {content}
      </span>
    );
  };

  return (
    <>
      {location.bookmarks.slice(0, 4).map((bookmark, index) => renderBookmark(bookmark, index))}
      {location.bookmarks.length > 4 && (
        <span className="block text-[10px] leading-snug text-muted-foreground">
          + {location.bookmarks.length - 4} autres repères
        </span>
      )}
      {location.bookmarks.length === 0 && (
        <>
          <span className="mt-0.5 block break-words text-[11px] leading-snug text-foreground/90">
            {location.primary}
          </span>
          {location.secondary && (
            <span className="block break-words text-[10px] leading-snug text-muted-foreground">
              {location.secondary}
            </span>
          )}
        </>
      )}
    </>
  );
}

/**
 * Compte en ligne : une seule carte (un seul avatar) même quand le joueur a plusieurs
 * mules connectées ; les personnages restent détaillés avec leur classe et leurs repères.
 */
function RushLiveAccountRow({
  account,
  onGoToSequence,
}: {
  account: RushLiveAccount<RushLiveMemberRowMember>;
  onGoToSequence?: (sequenceId: string) => void;
}) {
  const representative =
    account.characters.find((entry) => entry.isMain)?.member ?? account.characters[0]?.member;
  if (!representative) return null;
  return (
    <RushLiveAccountCard
      account={{
        profileId: account.profileId,
        ownerLabel: account.ownerLabel,
        avatar: account.avatar,
        isViewer: account.isViewer,
        trailing: <RushLiveAlignmentBadge member={representative} />,
        characters: account.characters.map((entry) => ({
          key: entry.key,
          name: entry.name,
          classe: entry.member.dofusClass,
          isMain: entry.isMain,
          isViewer: entry.isViewer,
          onOverlay: entry.surfaces.includes("overlay"),
          detail: (
            <RushLiveBookmarks
              location={entry.member.location}
              onGoToSequence={onGoToSequence}
            />
          ),
        })),
      }}
    />
  );
}

/**
 * Ligne de la modale « Rush Live » hors ligne : dernière position connue d'un compte.
 * Les deux cas (en ligne / hors ligne) ne disent pas la même chose, donc ils ne se
 * peignent pas pareil — c'est tout l'objet du correctif du 08/10/2026.
 */
function RushLiveMemberRow({
  member,
  online,
  onGoToSequence,
}: {
  member: RushLiveMemberRowMember;
  online: boolean;
  onGoToSequence?: (sequenceId: string) => void;
}) {
  const cls = member.dofusClass ? getClass(member.dofusClass) : null;
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-surface/40 p-2.5 transition-colors hover:bg-elevated">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-success/20">
        <MemberAvatar
          src={member.userAvatar}
          name={member.userName}
          fallbackClassName="text-caption font-semibold text-success"
        />
        {online && (
          <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-success" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          {cls ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={cls.icon}
              alt=""
              title={cls.name}
              className="h-3.5 w-3.5 shrink-0 object-contain"
            />
          ) : null}
          <span className="truncate text-xs font-bold text-foreground">{member.userName}</span>
          {member.surfaces?.includes("overlay") ? (
            <span
              title="Overlay ouvert sur le guide"
              className="shrink-0 rounded-[3px] border border-info/30 bg-info/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-info"
            >
              Overlay
            </span>
          ) : null}
          {member.isViewer && (
            <span className="shrink-0 rounded-[3px] border border-success/30 bg-success/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-success">
              Moi
            </span>
          )}
        </span>
        <RushLiveBookmarks location={member.location} onGoToSequence={onGoToSequence} />
      </span>
      <RushLiveAlignmentBadge member={member} />
    </div>
  );
}

// ─── CollapsibleHints — Tips & Notes dépliables ────────────────────────────────
function CollapsibleHints({ tipsText, note, constraints }: { tipsText: string; note: string | null; constraints: RushQuestConstraints | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-border">
      <button
        type="button"
        onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
        aria-expanded={open}
        className={`flex w-full items-center gap-1.5 pt-2 text-[11px] font-semibold transition-colors ${open ? "text-warning" : "text-warning/90 hover:text-warning"}`}
      >
        <Lightbulb className="h-3 w-3 shrink-0" aria-hidden="true" />
        {open ? "Masquer" : "Conseils & notes"}
        <ChevronDown className={`ml-auto h-3 w-3 transition-transform duration-150 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="space-y-1.5 pt-2">
          {tipsText && (
            <RushDofusDexTip text={tipsText} constraints={constraints} className="text-xs leading-relaxed text-muted-foreground" viewer="member" />
          )}
          {!tipsText && constraints && hasRushHints({ constraints }) && (
            <RushTipLines text="" constraints={constraints} className="text-xs leading-relaxed text-muted-foreground" viewer="member" />
          )}
          {note && (
            <p className="text-[11px] leading-relaxed text-muted-foreground">Note : {note}</p>
          )}
        </div>
      )}
    </div>
  );
}


// Bandeau « Obtention Dofus » : composant PARTAGÉ des trois surfaces (import en tête
// de fichier). La copie locale affichait un titre codé en dur (« LE DOFUS  ! » sans
// `dofusId`) et reléguait le titre du studio en petit texte — mesuré le 22/11/2026.


// ─── InfoBanner (for INFO type milestones — tips/conseil bandeau) ────────────
function InfoBanner({ milestone }: { milestone: Milestone }) {
  const content = milestone.tips || milestone.description || milestone.title || "";
  const hasTitle = !!milestone.title && !content.startsWith(milestone.title);

  // Le bandeau lui-même vit dans `RushInfoBanner` (composant PARTAGÉ avec le guide public
  // et l'overlay) et le texte enrichi dans `RushRichText` (liens nommés + positions
  // copiables en `/w x,y`) : ici on ne choisit que le contenu.
  return (
    <RushInfoBanner
      title={hasTitle ? milestone.title : null}
      imageUrl={milestone.imageUrl}
      accentColor={milestone.accentColor}
      viewer="member"
    >
      <RushTipLines text={content} viewer="member" />
    </RushInfoBanner>
  );
}

// ─── InfoSequenceBanner — remplacé par le composant PARTAGÉ ──────────────────
// Le rendu du bandeau d'une séquence « info_sequence » vit maintenant dans
// `@/components/dofus-quests/rush/RushInfoSequenceBanner` (une seule grammaire pour le
// dashboard, le guide public et l'overlay).
/** Nom d Ordre normalise (« Ordre du Cœur Saignant » -> « coeur saignant »). */
function normalizeOrderLabel(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^ordre\s+(?:du\s+|de\s+la\s+|des\s+|de\s+|d[\u2019\u0027])?/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const MilestoneRow = memo(function MilestoneRow({ ms, isCompleted, completedStepsSet, isBookmarked, membersHere, hideDone, isLoading, accentColor, focusedSeqId, onFocusSequence, onToggle, onToggleSequence, onReset, onDungeonClick, isSearching, blockNumber }: any) {
  const [expanded,setExpanded]=useState(true);
  const bookmarksByMs = React.useContext(BookmarkedSeqCtx);
  const onBookmarkSeq = React.useContext(OnBookmarkSeqCtx);
  const allCompletedSeqIds = React.useContext(AllCompletedSeqIdsCtx) as Set<string>;
  const allMilestones = React.useContext(AllMilestonesCtx) as Milestone[];
  const alignmentSeries = React.useContext(AlignmentSeriesCtx);
  const profileAlign = React.useContext(ProfileAlignmentCtx);
  const blockBookmarkSeqId = bookmarksByMs.get(ms.id) || null;
  if(ms.type==="SEPARATEUR")return null;
  if(ms.type==="INFO")return <InfoBanner milestone={ms}/>;
  if(isRushCombatBlock(ms.type))return <RushCombatBanner type={ms.type} title={ms.title} bodyText={ms.tips} imageUrl={ms.imageUrl} links={ms.links} surface="page"/>;
  useEffect(()=>{if(isBookmarked)setExpanded(true);},[isBookmarked]);
  useEffect(()=>{if(focusedSeqId&&ms.sequences.some((s:any)=>s.id===focusedSeqId))setExpanded(true);},[focusedSeqId,ms.sequences]);
  if(hideDone&&isCompleted&&!isSearching)return null;
  const nonInfoSeqs = ms.sequences.filter((s:any)=>!isInfoSequence(s));
  // Le bloc est terminé quand TOUTES ses **étapes** le sont. Une étape à variantes
  // exclusives compte pour une seule (`stepCounts`), et `isCompleted` (serveur) couvre
  // toutes les branches : on le projette sur les ids réels pour compter comme l'UI.
  const completedForCount: Set<string> = isCompleted
    ? new Set(nonInfoSeqs.map((s:any)=>s.id))
    : completedStepsSet;
  const counts = stepCounts(nonInfoSeqs as any[], completedForCount);
  // Le VOCABULAIRE du Rush reste « quêtes » : une étape à variantes exclusives est
  // une quête à choix, pas un objet d'un autre nom.
  const filteredDone = counts.done;
  const filteredTotal = counts.total;
  // Bloc à UNE seule quête : sa position s'affiche dès l'en-tête replié, comme côté
  // public où chaque quête porte la sienne. Bloc à plusieurs quêtes : aucune (on
  // n'invente pas « une » position de bloc). Règle pure : `blockHeaderCoord`.
  const soloQuest = nonInfoSeqs.length === 1 ? nonInfoSeqs[0] : null;
  const headerCoord = blockHeaderCoord(nonInfoSeqs as any[]);
  const guildId = React.useContext(GuildIdCtx);
  const all = isCompleted || (counts.total > 0 && counts.done === counts.total);
  const pct = counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
  const c=accentColor||"#10b981";
  // « Masquer les étapes faites » ne sépare JAMAIS une étape à choix : ses variantes
  // restent ensemble, ou disparaissent ensemble dès qu'une est validée.
  const doneChoiceIds = new Set<string>();
  for (const item of collapseChoiceGroups(ms.sequences as any[])) {
    if (item.kind !== "choice") continue;
    if (item.sequences.some((s:any)=>completedForCount.has(s.id))) {
      for (const s of item.sequences) doneChoiceIds.add(s.id);
    }
  }
  const visibleSeqs = hideDone
    ? ms.sequences.filter((s:any)=>!completedForCount.has(s.id) && !doneChoiceIds.has(s.id))
    : ms.sequences;
  const firstVisibleSeqId = visibleSeqs.find((s:any)=>!isInfoSequence(s))?.id;
  // La page serveur a déjà projeté la **route** (camp / Ordre / classe) :
  // `ms.sequences` ne contient que les quêtes de la route. Plus de filtre d'Ordre
  // local dans le bloc ; il ne reste que « masquer les quêtes terminées ».
  const filteredNonInfo = visibleSeqs.filter((s:any)=>!isInfoSequence(s));
  const filteredCounts = stepCounts(filteredNonInfo as any[], completedForCount);
  const allFiltered = isCompleted || (filteredCounts.total > 0 && filteredCounts.done === filteredCounts.total);
  // Le bloc contient-il des quêtes d'Ordre ? Sans Ordre choisi, la route montre
  // encore toutes les branches : on ne propose pas « Valider » sur ce mélange.
  const hasOrderQuests = nonInfoSeqs.some((s:any)=>!!s.alignOrderCode);
  // Sections contiguës quand le bloc mélange les deux cités ou plusieurs Ordres
  // (règle pure `groupByAlignmentSeries`). **Fail-closed** : si une seule ligne du bloc
  // n'a pas de série (encart info, quête commune), on ne réordonne RIEN.
  const alignmentGroups = visibleSeqs.every((s:any)=>alignmentSeries.has(s.id))
    ? groupByAlignmentSeries(visibleSeqs, alignmentSeries)
    : [{ key:"ordre-du-guide", camp:null, label:null, sequences:visibleSeqs }];

  /** Une ligne de séquence, dans sa forme actuelle (info, combat ou quête). */
  const renderSequence = (s:any) => (
    isInfoSequence(s) ? (
      // Combat tactique / semi-tactique POSÉ DANS LE BLOC (22/11/2026) :
      // même rangée qu'une quête, même bandeau que le bloc autonome —
      // marqueur `activityTags`, non cochable et hors progression.
      rushCombatSequenceType(s) ? (
        <RushCombatBanner type={rushCombatSequenceType(s)!} title={s.subGuideName} bodyText={s.tips} surface="page" className="my-2" />
      ) : (
        <RushInfoSequenceBanner seq={s} accentColor={c} viewer="member" />
      )
    ) : (
      <SequenceRow seq={s} ms={ms} isSeqCompleted={completedStepsSet.has(s.id)} focusedSeqId={focusedSeqId} accentColor={c} onToggleSeq={()=>onToggleSequence(ms,s.id)} onDungeonClick={onDungeonClick} isFirstVisible={s.id===firstVisibleSeqId} hideSeqCompleted={hideDone}/>
    )
  );

  /**
   * Sous-blocs : ils se posent **après la quête** dont l'ordre précède leur `position`
   * (ou au début / à la fin). Le rendu vit dans le composant partagé `RushBlockChild`.
   */
  const childBlocks = ms.children ?? [];
  const childrenAfterSequenceId = new Map<string, RushMilestoneChild[]>();
  const leadingChildren: RushMilestoneChild[] = [];
  const trailingChildren: RushMilestoneChild[] = [];
  for (const child of childBlocks) {
    if (child.position >= RUSH_CHILD_POSITION_END) {
      trailingChildren.push(child);
      continue;
    }
    const anchor = [...visibleSeqs]
      .filter((s:any) => Number.isFinite(s.order) && s.order <= child.position)
      .sort((a:any,b:any) => b.order - a.order)[0];
    if (!anchor) {
      leadingChildren.push(child);
      continue;
    }
    const list = childrenAfterSequenceId.get(anchor.id) ?? [];
    list.push(child);
    childrenAfterSequenceId.set(anchor.id, list);
  }
  const renderChild = (child: RushMilestoneChild) => (
    <RushBlockChild key={child.id} child={child} surface="page" viewer="member" />
  );
  const renderSequenceWithChild = (s:any) => (
    <>
      {renderSequence(s)}
      {(childrenAfterSequenceId.get(s.id) ?? []).map(renderChild)}
    </>
  );

  return (
    <div>
      <div className={`relative rounded-[6px] border overflow-hidden ${
        all
          ? "rush-block-done"
          : "border-border bg-surface"
      }`}>
        {/* En-tête — MÊME structure que le panneau public : bandeau bg-elevated,
            filet bas, ancre Dofus NUE (ou numéro nu en mono), métadonnées mono,
            titre fort, image immersive dans le flux, puis barre de progression. */}
        <div className="flex items-stretch sm:items-center justify-between gap-3 p-4 border-b border-border bg-elevated">
          <button
            type="button"
            onClick={()=>setExpanded((v:boolean)=>!v)}
            aria-expanded={expanded}
            className="flex items-center gap-3 min-w-0 text-left flex-1 cursor-pointer select-none"
          >
          {/* Ancre Dofus : asset NU (plus de tuile teintée sous le picto). Bloc sans
              Dofus : son RANG dans le guide en mono (table partagée `rushChapterNumbers`,
              bandeaux exclus — même règle que l'overlay et que le guide public), sans
              boîte non plus. */}
          <div className={`w-11 h-11 flex items-center justify-center shrink-0${all ? " rush-block-done-medal" : ""}`}>
            {(()=>{const d=ms.dofusId?DOFUS_DEFS.find(x=>x.id===ms.dofusId):null;if(!d)return <span className="font-mono text-sm tabular-nums text-muted-foreground">{blockNumber||""}</span>;return(
              <img src={d.imageUrl} alt="" title={d.label} className="w-9 h-9 object-contain"/>
            );})()}
            {all && (
              <span className="rush-block-done-check" aria-hidden="true">
                <Check />
              </span>
            )}
          </div>
          {/* Titre + métadonnées mono — même hiérarchie que le panneau public */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{filteredDone} / {filteredTotal} quêtes ({pct}%)</span>
              {all&&<RushBlockDoneSeal/>}
              {ms.isOptional&&<span className="text-[11px] text-muted-foreground">Bonus</span>}
              {isLoading&&<Loader2 className="w-3.5 h-3.5 animate-spin text-success"/>}
            </div>
            <h3 className="mt-0.5 text-base font-bold leading-tight text-foreground break-words min-w-0">{ms.title}</h3>
          </div>
          {/* Image du bloc — importée côté GOD sur N'IMPORTE quel type de bloc. Elle est
              DANS LE FLUX (jamais en fond absolu : c'est ce qui créait des trous), à
              droite, avec un fondu qui la fait entrer dans la ligne. Si l'URL ne charge
              pas (fichier absent, 401…), l'image se retire au lieu de laisser un cadre. */}
          {ms.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={ms.imageUrl}
              alt=""
              onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
              className="hidden md:block h-12 w-32 object-cover shrink-0"
              style={{
                maskImage:"linear-gradient(to left, rgba(0,0,0,0.95), transparent)",
                WebkitMaskImage:"linear-gradient(to left, rgba(0,0,0,0.95), transparent)",
              }}
            />
          )}
          <div className="text-muted-foreground shrink-0">{expanded?<ChevronUp className="w-5 h-5"/>:<ChevronDown className="w-5 h-5"/>}</div>
          </button>
          {/* Position de la quête quand le bloc n'en porte qu'une : visible SANS déplier,
              comme dans le guide public. Hors du bouton d'accordéon — `RushCoordinateChip`
              est un bouton, et un bouton ne peut pas en contenir un autre. */}
          {headerCoord && (
            <RushCoordinateChip
              coordText={headerCoord.raw}
              showIcon
              menuOnClick
              npc={soloQuest ? getSequenceNpc(soloQuest) : null}
              mapId={headerCoord.mapId ?? null}
              worldId={headerCoord.worldId ?? null}
              showZaap={!!soloQuest && isZaapCopyEnabled(soloQuest)}
              manualZaap={soloQuest ? getSequenceManualZaap(soloQuest) : null}
              className="shrink-0"
            />
          )}
          {/* Actions du bloc — hors de la zone de bascule, comme côté public */}
          <div className="flex flex-wrap items-center justify-end gap-1.5 self-end sm:self-center">
            {!allFiltered&&(!hasOrderQuests||!!profileAlign.orderId)&&<button onClick={e=>{e.stopPropagation();onToggle();}} className="flex items-center gap-1 px-2.5 py-1.5 rounded-[4px] border border-border text-[11px] font-semibold text-muted-foreground transition-colors hover:text-success hover:border-success/50" title="Valider tout le bloc"><Check className="w-3.5 h-3.5"/>Valider</button>}
            {(blockBookmarkSeqId||!all)&&<button onClick={e=>{e.stopPropagation();if(blockBookmarkSeqId){const bseq=nonInfoSeqs.find((s:any)=>s.id===blockBookmarkSeqId);if(bseq)onBookmarkSeq(bseq.id,ms);}else{const target=pickBlockBookmarkSequence(nonInfoSeqs as any[],(s:any)=>completedStepsSet.has(s.id),(s:any)=>isSequenceBlockedByPrereqs(s,allCompletedSeqIds,allMilestones));if(target)onBookmarkSeq(target.id,ms);}}} className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] border transition-colors text-[11px] font-semibold ${blockBookmarkSeqId?"border-warning/50 text-warning":"border-border text-muted-foreground hover:text-warning hover:border-warning/40"}`} title={blockBookmarkSeqId?"Quête repérée dans ce bloc (cliquer pour retirer).":"Poser « Je suis ici » sur la prochaine quête de ce bloc."}>{blockBookmarkSeqId?<BookmarkCheck className="w-3.5 h-3.5"/>:<Flag className="w-3.5 h-3.5"/>}<span className="hidden sm:inline">{blockBookmarkSeqId?"Repère":"Je suis ici"}</span></button>}
            <button onClick={e=>{e.stopPropagation();onReset();}} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] border border-border text-[11px] font-semibold text-muted-foreground transition-colors hover:text-danger hover:border-danger/40" title="Réinitialiser ce bloc"><RotateCcw className="w-3.5 h-3.5"/><span className="hidden lg:inline">Réinitialiser</span></button>
            <ContextualHelp label="Aide bloc">« Valider » coche toutes les quêtes du bloc ; « Je suis ici » pose un repère ; « Réinitialiser » décoche le bloc.</ContextualHelp>
          </div>
        </div>
        {/* Barre de progression du bloc (la donnée, pas une décoration) */}
        <div className="h-1.5 bg-elevated" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progression — ${ms.title}`}>
          <div className="h-full bg-success transition-all duration-300" style={{width:`${pct}%`}}/>
        </div>
        {/* Expanded content */}
        <RushCollapse open={expanded}>
          <div className="p-4 space-y-2">
                  {ms.sequences.length===0 ? (
                    <div className="py-6 text-center text-muted-foreground text-caption font-medium">Aucune quête</div>
                  ) : (<>
                    {/* Un FIL PAR LISTE (règle de `DaRail`) : les panneaux de bloc sont
                        opaques, un fil unique posé au-dessus passerait DERRIÈRE eux. */}
                    {/* Le choix de la cité / de l'Ordre vit dans le panneau de route
                        en haut de page : plus de dropdown répété dans chaque bloc. */}

                    <DaRail>
                    {leadingChildren.map(renderChild)}
                    {alignmentGroups.map((group)=>(
                      <React.Fragment key={group.key}>
                        {alignmentGroups.length>1&&group.label&&(
                          <p className="flex items-center gap-1.5 px-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                            <span className="h-1 w-1 rounded-full bg-accent" aria-hidden="true" />
                            {group.label}
                          </p>
                        )}
                        {collapseChoiceGroups(group.sequences as any[]).map((item:any)=>
                      item.kind === "choice" ? (
                        <RushChoiceGroupCard
                          key={`choice:${item.group}`}
                          group={item.group}
                          label={item.label}
                          note={item.note}
                          count={item.sequences.length}
                        >
                          {item.sequences.map((s:any)=><React.Fragment key={s.id}>{renderSequenceWithChild(s)}</React.Fragment>)}
                        </RushChoiceGroupCard>
                      ) : (
                        <React.Fragment key={item.seq.id}>{renderSequenceWithChild(item.seq)}</React.Fragment>
                      )
                        )}
                      </React.Fragment>
                    ))}
                    {trailingChildren.map(renderChild)}
                    </DaRail>
                  </>)}
          </div>
        </RushCollapse>
      </div>
    </div>
  );
});

// ─── ChapterBlock ─────────────────────────────────────────────────────────────
const ChapterBlock = memo(function ChapterBlock({ chapterNum,label,showHeader=true,milestones,completedIds,completedStepsByMs,bookmarksByMs,guildProgressByMs,hideDone,onShowDone,loadingIds,dofusFilter,focusedSeqId,onFocusSequence,onToggle,onToggleSequence,onReset,onDungeonClick,searchFilter,blockNumbers,forceOpen }:any) {
  const filteredMilestones = useMemo(() => {
    if (!searchFilter) return milestones;
    return milestones.filter((ms:any) => {
      if (ms.type === "INFO") return true;
      return ms.sequences.some((s:any) => searchFilter.has(s.id));
    });
  }, [milestones, searchFilter]);
  // Une étape à variantes exclusives compte pour UNE : le compteur du chapitre passe
  // par la même règle que le bloc et le serveur (`stepCounts`).
  const chapterCounts = filteredMilestones
    .filter((m:any)=>m.type!=="INFO")
    .reduce((acc:{total:number;done:number},m:any)=>{
      const steps=m.sequences.filter((s:any)=>!isInfoSequence(s));
      const doneSet:Set<string>=completedIds.has(m.id)?new Set(steps.map((s:any)=>s.id)):(completedStepsByMs.get(m.id)||new Set());
      const c=stepCounts(steps,doneSet);
      return {total:acc.total+c.total,done:acc.done+c.done};
    },{total:0,done:0});
  const totalQuests = chapterCounts.total;
  const ci = chapterCounts.done;
  const ti = totalQuests;
  const all = ti > 0 && ci === ti;
  // Chapitre à UN seul bloc dont le titre est identique au label : inutile de dire
  // deux fois la même chose (c'est le panneau du bloc qui porte le nom).
  const labelRedundant = milestones.length === 1 && String(milestones[0]?.title ?? "").trim() === String(label ?? "").trim();
  const ac=milestones[0]?.accentColor||"#10b981";const hb=milestones.some((m:any)=>bookmarksByMs.has(m.id));const[open,setOpen]=useState(hb||chapterNum===1||!!searchFilter);
  useEffect(()=>{if(hb)setOpen(true);},[hb]);useEffect(()=>{if(searchFilter&&filteredMilestones.length>0)setOpen(true);},[searchFilter,filteredMilestones.length]);useEffect(()=>{if(focusedSeqId&&milestones.some((ms:any)=>ms.sequences.some((s:any)=>s.id===focusedSeqId)))setOpen(true);},[focusedSeqId,milestones]);
  // Mode paginé : le chapitre affiché EST la page — il est ouvert d'office, sinon
  // l'écran ne montrerait qu'un titre et un chevron.
  useEffect(()=>{if(forceOpen)setOpen(true);},[forceOpen]);
  const effHideDone=hideDone&&!searchFilter;
  const vc=effHideDone?filteredMilestones.filter((m:any)=>!completedIds.has(m.id)).length:filteredMilestones.length;
  // Un chapitre dont tous les blocs sont faits ne laisse ni zone noire ni en-tête vide :
  // une ligne compacte dit ce qui est masqué et permet de rouvrir. Même règle que le
  // guide public (état « rien à afficher ici »).
  const hiddenCompletedBlocks = effHideDone
    ? filteredMilestones.filter((m:any)=>m.type!=="INFO" && completedIds.has(m.id))
    : [];
  if(effHideDone&&vc===0){
    if(hiddenCompletedBlocks.length===0)return null;
    return (
      <div className="rounded-[6px] border border-success/25 bg-success/[0.05] px-4 py-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <CheckCheck className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">
              {hiddenCompletedBlocks.length} bloc{hiddenCompletedBlocks.length>1?"s":""} terminé{hiddenCompletedBlocks.length>1?"s":""}
            </span>{" "}
            masqué{hiddenCompletedBlocks.length>1?"s":""} dans ce chapitre.
          </p>
          <button type="button" onClick={onShowDone} className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-[4px] border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-foreground/20 hover:bg-elevated sm:self-auto">
            <Eye className="h-3 w-3" aria-hidden="true" /> Afficher
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="relative">
      {showHeader && (
        <>
        <button
          type="button"
          onClick={()=>setOpen((v:boolean)=>!v)}
          aria-expanded={open}
          className="flex w-full flex-col items-stretch gap-3 border-t border-border pt-4 text-left sm:flex-row sm:items-end"
        >
          {/* Pas d'image ni de Dofus ici : le chapitre est un REGROUPEMENT. L'ancre
              Dofus et l'image immersive appartiennent au BLOC (jalon) — les répéter
              ici créait un doublon visuel et une troisième barre de progression. */}
          <div className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 font-mono text-[11px] font-semibold uppercase tracking-[0.055em] text-muted-foreground">
              Chapitre {chapterNum}
              <span className="text-xs normal-case tracking-normal tabular-nums">{ci} / {ti} quêtes ({ti > 0 ? Math.round((ci / ti) * 100) : 0}%)</span>
            </span>
            {/* Label identique au titre du bloc unique : on ne le dit qu'une fois,
                c'est le panneau du bloc qui porte le nom. */}
            {!labelRedundant && (
              <h2 className="mt-1 text-base font-bold text-foreground break-words sm:text-lg">{label}</h2>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
            {all && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-success">
                <Check className="w-3.5 h-3.5 stroke-[2]" />terminé
              </span>
            )}
            {open ? <ChevronUp className="w-5 h-5 text-muted-foreground"/> : <ChevronDown className="w-5 h-5 text-muted-foreground"/>}
          </div>
        </button>
        </>
      )}
      <AnimatePresence>
        {(open||!showHeader) && (
          <motion.div initial={{height:0,opacity:0}} animate={{height:"auto",opacity:1}} exit={{height:0,opacity:0}} className="overflow-hidden">
            <div className="space-y-3 pt-3">
              {hiddenCompletedBlocks.length > 0 && vc > 0 ? (
                <div className="flex flex-col gap-2 rounded-[4px] border border-success/25 bg-success/[0.05] px-3 py-2 sm:flex-row sm:items-center">
                  <CheckCheck className="h-3.5 w-3.5 shrink-0 text-success" aria-hidden="true" />
                  <p className="min-w-0 flex-1 text-[11px] text-muted-foreground">
                    <span className="font-semibold text-foreground">
                      {hiddenCompletedBlocks.length} bloc{hiddenCompletedBlocks.length > 1 ? "s" : ""} terminé{hiddenCompletedBlocks.length > 1 ? "s" : ""}
                    </span>{" "}
                    masqué{hiddenCompletedBlocks.length > 1 ? "s" : ""} ici.
                  </p>
                  <button type="button" onClick={onShowDone} className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-[4px] border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:border-foreground/20 hover:bg-elevated sm:self-auto">
                    <Eye className="h-3 w-3" aria-hidden="true" /> Afficher
                  </button>
                </div>
              ) : null}
              {filteredMilestones.filter((ms:any)=>!dofusFilter||ms.dofusId===dofusFilter).map((ms:any)=>{
                if(ms.type==="INFO")return <div key={ms.id} className="my-1"><InfoBanner milestone={ms}/></div>;
                const filteredSeqs = searchFilter ? ms.sequences.filter((s:any)=>searchFilter.has(s.id)) : ms.sequences;
                // ⚠️ `blockNumber` vient de la table du GUIDE (pas de la position dans
                // cette liste : elle ne porte que les blocs d'un chapitre, et le filtre
                // de recherche la raccourcit encore).
                return <div key={ms.id} data-ms-id={ms.id}><MilestoneRow ms={{...ms,sequences:filteredSeqs}} blockNumber={blockNumbers?.get(ms.id) ?? 0} isCompleted={completedIds.has(ms.id)} completedStepsSet={completedStepsByMs.get(ms.id)||new Set()} isBookmarked={bookmarksByMs.has(ms.id)} membersHere={guildProgressByMs.get(ms.id)||[]} hideDone={effHideDone} isLoading={loadingIds.has(ms.id)} onToggle={()=>onToggle(ms)} onToggleSequence={onToggleSequence} onReset={()=>onReset(ms)} accentColor={ms.accentColor||ac} focusedSeqId={focusedSeqId} onFocusSequence={onFocusSequence} onDungeonClick={onDungeonClick} isSearching={!!searchFilter}/></div>;
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});

// ─── CharacterSelectorDropdown ─────────────────────────────────────────────
function CharacterSelectorDropdown({selectedCharacter,mainPseudo,mainClass,mules,guildId,onRequestReset}:{selectedCharacter:string;mainPseudo:string;mainClass:string|null;mules:any[];guildId:string;onRequestReset?:()=>void}){
  const router=useRouter();
  const currentLabel=selectedCharacter==="PRINCIPAL"?mainPseudo:selectedCharacter;
  const selClass=selectedCharacter==="PRINCIPAL"?mainClass:mules.find((m:any)=>m.pseudo===selectedCharacter)?.classe||null;
  const selIcon=selClass?(()=>{const d=getClass(selClass);return d?<img src={d.icon} alt={d.name} className="w-4 h-4 object-contain"/>:null;})():selectedCharacter==="PRINCIPAL"?<Crown className="size-3.5 text-warning"/>:<Users className="size-3.5 text-info"/>;
  const handleSelect=(char:string)=>{
    const label=char==="PRINCIPAL"?mainPseudo:char;
    const params=new URLSearchParams(window.location.search);if(char==="PRINCIPAL")params.delete("character");else params.set("character",char);
    router.push(`${window.location.pathname}?${params.toString()}`);
    // Message au changement de personnage (18/11/2026) : la progression est SÉPARÉE
    // par slot — sans retour visuel, un écran inchangé faisait croire à un bug.
    toast.success(`Personnage actif : ${label}`, {
      description: "Le guide affiche la progression de ce personnage.",
      duration: 2600,
    });
  };
  return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" role="combobox" aria-expanded={false} aria-label="Choisir le personnage actif" className="justify-between gap-1.5 min-w-0 max-w-full px-1.5 text-xs font-medium cursor-pointer hover:bg-elevated"><span className="flex items-center gap-2 truncate min-w-0">{selIcon}<span className="truncate">{currentLabel}</span></span><ChevronDown className="size-3 opacity-40 shrink-0"/></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="bg-background/95 border-border text-foreground min-w-[200px] rounded-[4px] p-1.5 z-[100]"><DropdownMenuRadioGroup value={selectedCharacter} onValueChange={handleSelect}><DropdownMenuRadioItem value="PRINCIPAL" className="gap-2.5 py-2 cursor-pointer">{mainClass?(()=>{const d=getClass(mainClass);return d?<img src={d.icon} alt="" className="w-4 h-4 object-contain"/>:null;})():<Crown className="size-3.5 text-warning"/>}<span className="flex flex-col text-left"><span className="text-xs font-medium">{mainPseudo}</span><span className="text-caption text-muted-foreground">{mainClass||"Principal"}</span></span></DropdownMenuRadioItem>{mules.length>0&&<DropdownMenuSeparator className="my-1 h-px bg-border"/>}{mules.map((mule:any)=><DropdownMenuRadioItem key={mule.pseudo} value={mule.pseudo} className="gap-2.5 py-2 cursor-pointer">{mule.classe?(()=>{const d=getClass(mule.classe);return d?<img src={d.icon} alt="" className="w-4 h-4 object-contain"/>:null;})():<Users className="size-3.5 text-info"/>}<span className="flex flex-col text-left"><span className="text-xs font-medium">{mule.pseudo}</span><span className="text-caption text-muted-foreground">{formatDofusLevel(mule.level)}{mule.classe?` • ${mule.classe}`:""}</span></span></DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>{onRequestReset&&<><DropdownMenuSeparator className="my-1 h-px bg-border"/><DropdownMenuItem onClick={onRequestReset} className="gap-2.5 px-2.5 py-2 cursor-pointer text-danger focus:text-danger"><RotateCcw className="size-3.5"/><span className="text-xs font-medium">Réinitialiser « {currentLabel} »</span></DropdownMenuItem></>}</DropdownMenuContent></DropdownMenu>;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function isInfoSequence(seq: Sequence): boolean {
  // Règle PARTAGÉE (22/11/2026) : `info_sequence` ET le marqueur `sequence_banner`
  // (bandeau Combat posé entre deux quêtes). La copie locale testait uniquement
  // `info_sequence` — le bandeau était donc rendu comme une quête cochable.
  return Array.isArray(seq.activityTags) && seq.activityTags.some((t: any) => isRushSequenceBannerMarker(t));
}

// ─── Contexts ────────────────────────────────────────────────────────────────
const CapturedMonsterCtx=React.createContext<Set<number>>(new Set);
const CapturedMonsterNamesCtx=React.createContext<string[]>([]);
// V-H — ouverture de la fenêtre Ocre depuis un donjon ocre du guide (dashboard).
// Un contexte évite de traverser `ChapterBlock` / `MilestoneRow` / `SequenceRow`.
const OpenOcreCtx=React.createContext<(() => void) | undefined>(undefined);
const ScrollToPrereqCtx=React.createContext<(name:string, targetSeqId?:string|null)=>void>(()=>{});
const ProfileAlignmentCtx=React.createContext<{camp:"bontarien"|"brakmarien"|null;orderId:string|null}>({camp:null,orderId:null});
const AllMilestonesCtx=React.createContext<Milestone[]>([]);
/**
 * Séries d'alignement (« Ali 12 », « Rang 2 ») dérivées du guide ENTIER. Un seul
 * calcul par page (`buildAlignmentSeries`) : les lignes ne font que lire la table.
 */
const AlignmentSeriesCtx=React.createContext<RushAlignmentSeriesMap>(new Map());
const AllCompletedSeqIdsCtx=React.createContext<Set<string>>(new Set);
/**
 * Coche des donjons **par occurrence**, disponible dans toute la timeline (une seule
 * source : le hook du haut de page). `SequenceRow` n'a donc rien à faire remonter.
 */
type RushDungeonActions = {
  states: Record<string, RushDungeonState>;
  busyKey: string | null;
  others: RushDungeonMemberState[];
  onSet: (sequenceId: string, dungeonKey: string, state: RushDungeonState | null) => void;
  /** Relit les états serveur après une validation de succès (cascade + donjons). */
  refresh?: () => void;
};
const RushDungeonActionsCtx=React.createContext<RushDungeonActions>({states:{},busyKey:null,others:[],onSet:()=>{}});
const ContextualHelpCtx=React.createContext<boolean>(true);
const ActiveSeqIdCtx=React.createContext<string|null>(null);
const NextSeqIdCtx=React.createContext<string|null>(null);
const BookmarkedSeqCtx=React.createContext<Map<string,string>>(new Map);
const OnBookmarkSeqCtx=React.createContext<(seqId:string,ms:Milestone)=>void>(()=>{});
const GuildIdCtx=React.createContext<string>("");
const ResourceChecksCtx=React.createContext<Set<string>>(new Set);
const OnToggleResourceCheckCtx=React.createContext<(key:string)=>void>(()=>{});
/** Bloc I — le membre peut-il ouvrir le module Succès ? (aucun `+` sinon). */
const CanViewSuccesCtx=React.createContext<boolean>(false);
/** Bloc I — personnage sélectionné (`?character=`), `undefined` pour le principal. */
const AchievementCharacterCtx=React.createContext<string|undefined>(undefined);

// ─── Panneau de route d'alignement ───────────────────────────────────────────
/**
 * **Un seul endroit** pour choisir la cité / l'Ordre et lire le palier. Les blocs ne
 * portent plus de dropdown : la page serveur projette déjà la route (`resolveRushRoute`)
 * et le bouton « Valider » valide le périmètre visible.
 *
 * Le choix d'Ordre est un geste de **profil** (il décoche les 5 quêtes de l'ancien
 * Ordre) : il reste ici, avec confirmation, et il disparaît quand l'Ordre est terminé.
 */
function RushAlignmentPanel({ onChooseAlignment }: { onChooseAlignment: () => void }) {
  const profileAlign = React.useContext(ProfileAlignmentCtx);
  const allCompletedSeqIds = React.useContext(AllCompletedSeqIdsCtx);
  const allMilestones = React.useContext(AllMilestonesCtx);
  const alignmentSeries = React.useContext(AlignmentSeriesCtx);
  const guildId = React.useContext(GuildIdCtx);
  const mulePseudo = React.useContext(AchievementCharacterCtx);
  const router = useRouter();
  const [orderKey, setOrderKey] = React.useState<string | null>(profileAlign.orderId ?? null);
  const [orderConfirm, setOrderConfirm] = React.useState<{
    next: string | null;
    label: string;
    wouldUncheck: number;
  } | null>(null);

  React.useEffect(() => {
    setOrderKey(profileAlign.orderId ?? null);
  }, [profileAlign.camp, profileAlign.orderId]);

  const orderOptions = profileAlign.camp
    ? ((ORDERS as unknown as Record<string, Array<{ id: string; name: string; icon?: string }>>)[
        profileAlign.camp
      ] ?? [])
    : [];
  const effectiveOrderKey =
    orderKey && orderOptions.some((option) => option.id === orderKey) ? orderKey : null;
  const selectedOrder = effectiveOrderKey
    ? orderOptions.find((option) => option.id === effectiveOrderKey) ?? null
    : null;

  const applyOrder = (next: string | null) => {
    const previous = effectiveOrderKey;
    setOrderKey(next);
    if (!profileAlign.camp) return;
    const payload = { alignment: profileAlign.camp, alignmentOrder: next };
    const run = mulePseudo
      ? updateMuleAlignment({ guildId, pseudo: mulePseudo, ...payload })
      : updateUserProfile({ guildId, ...payload });
    void run
      .then((res) => {
        if (!res?.success) {
          setOrderKey(previous);
          toast.error("Ordre non enregistré");
          return;
        }
        const cleared = res.data?.cleared ?? 0;
        toast.success(
          cleared > 0
            ? `Ordre mis à jour — ${cleared} quête${cleared > 1 ? "s" : ""} décochée${cleared > 1 ? "s" : ""}`
            : "Ordre mis à jour"
        );
        router.refresh();
      })
      .catch(() => {
        setOrderKey(previous);
        toast.error("Ordre non enregistré");
      });
  };

  const handleOrderChange = (next: string | null) => {
    if (next === effectiveOrderKey) return;
    const previousOption = selectedOrder;
    const prevName = previousOption ? normalizeOrderLabel(previousOption.name) : "";
    const prevCode = previousOption ? normalizeOrderCode(previousOption.id) : "";
    const wouldUncheck = previousOption
      ? allMilestones.reduce(
          (acc, milestone) =>
            acc +
            (milestone.sequences ?? []).filter((sequence: any) => {
              if (!allCompletedSeqIds.has(sequence.id)) return false;
              const entry = alignmentSeries.get(sequence.id);
              if (!entry || entry.kind !== "ordre") return false;
              return (
                normalizeOrderLabel(entry.orderName) === prevName ||
                (!!sequence.alignOrderCode &&
                  normalizeOrderCode(sequence.alignOrderCode) === prevCode)
              );
            }).length,
          0
        )
      : 0;
    if (wouldUncheck > 0) {
      setOrderConfirm({
        next,
        label: next
          ? orderOptions.find((option) => option.id === next)?.name ?? "cet Ordre"
          : "Tous les Ordres",
        wouldUncheck,
      });
      return;
    }
    applyOrder(next);
  };

  const cityCount = alignmentCountForCamp(allMilestones, allCompletedSeqIds, profileAlign.camp);
  const orderQuests = selectedOrder
    ? allMilestones.flatMap((milestone) =>
        (milestone.sequences ?? []).filter((sequence: any) => {
          const entry = alignmentSeries.get(sequence.id);
          if (!entry || entry.kind !== "ordre") return false;
          return (
            normalizeOrderLabel(entry.orderName) === normalizeOrderLabel(selectedOrder.name) ||
            (!!sequence.alignOrderCode &&
              normalizeOrderCode(sequence.alignOrderCode) === normalizeOrderCode(selectedOrder.id))
          );
        })
      )
    : [];
  const orderDone =
    !!selectedOrder &&
    orderQuests.length > 0 &&
    orderQuests.every((sequence) => allCompletedSeqIds.has(sequence.id));
  const cityDone = cityCount >= 100;

  // Alignement terminé (cité 100 + les 5 rangs de l'Ordre) : plus de choix à montrer.
  if (profileAlign.camp && orderDone && cityDone) return null;

  const campLabel =
    profileAlign.camp === "bontarien"
      ? "Bontarien"
      : profileAlign.camp === "brakmarien"
        ? "Brâkmarien"
        : null;
  const campIcon = profileAlign.camp ? getAlignment(profileAlign.camp)?.icon ?? null : null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[5px] border border-border bg-background/40 px-3 py-2">
      {!profileAlign.camp ? (
        <>
          <span className="text-xs text-foreground">Choisis ta cité pour filtrer la route.</span>
          <button
            type="button"
            onClick={onChooseAlignment}
            className="rounded-[4px] border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-elevated"
          >
            Choisir ma cité
          </button>
        </>
      ) : (
        <>
          <span className="inline-flex shrink-0 items-center gap-1.5">
            {campIcon ? (
              // eslint-disable-next-line @next/next/no-img-element -- blason local de la DA
              <img src={campIcon} alt="" className="h-4 w-4 shrink-0 object-contain" />
            ) : null}
            <span className="text-xs font-semibold text-foreground">{campLabel}</span>
          </span>
          {orderDone ? (
            <span className="rounded-[4px] border border-success/30 bg-success/10 px-2 py-1 text-[11px] font-semibold text-success">
              {selectedOrder?.name} — terminé
            </span>
          ) : (
            <RushOrderSelect
              options={orderOptions}
              value={selectedOrder?.id ?? null}
              onChange={handleOrderChange}
              allowAll={false}
            />
          )}
          <span className="text-[11px] text-muted-foreground">{cityCount} / 100 quêtes de cité</span>
          {selectedOrder && !orderDone ? (
            <span className="text-[11px] text-muted-foreground">
              Rang {Math.min(5, Math.floor(cityCount / 20))} / 5
            </span>
          ) : null}
        </>
      )}

      {orderConfirm ? (
        <Dialog open onOpenChange={(open) => { if (!open) setOrderConfirm(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Changer pour {orderConfirm.label} ?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Cette action va décocher{" "}
              <strong className="text-foreground">
                {orderConfirm.wouldUncheck} quête{orderConfirm.wouldUncheck > 1 ? "s" : ""}
              </strong>{" "}
              validée{orderConfirm.wouldUncheck > 1 ? "s" : ""} de ton Ordre actuel. Elle est
              définitive.
            </p>
            <DialogFooter>
              <button
                type="button"
                onClick={() => setOrderConfirm(null)}
                className="rounded-[4px] border border-border px-3 py-1.5 text-xs font-semibold text-muted-foreground"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = orderConfirm.next;
                  setOrderConfirm(null);
                  applyOrder(next);
                }}
                className="rounded-[4px] border border-danger/50 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/10"
              >
                Décocher et changer
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

// ─── ContextualHelp ──────────────────────────────────────────────────────────
/**
 * Enveloppe locale : la base portée dans le `body` est partagée, le contexte
 * `ContextualHelpCtx` reste la source de l'activation par le guide.
 */
function ContextualHelp({ label, children, className }: { label: string; children?: React.ReactNode; className?: string }) {
  const enabled = React.useContext(ContextualHelpCtx);
  return (
    <ContextualHelpBase enabled={enabled} label={label} className={className}>
      {children}
    </ContextualHelpBase>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

export default function RushTimelineClient({ guide, milestones, coverageMilestones, dofusIndex, guildProgress, guildId, selectedCharacter="PRINCIPAL", currentProfileId, currentUserId, mules=[], currentUserProfile, rushUIConfig, ocreStats, capturedOcreMonsterIds, capturedMonsterNames, ocreMonsters=[], initialResourceChecks, canViewSucces=false }: RushTimelineClientProps) {
const reduceMotion=useReducedMotion();
const capturedMonsterSet=useMemo(()=>new Set(capturedOcreMonsterIds||[]),[capturedOcreMonsterIds]);
  const capturedMonsterNamesMemo=useMemo(()=>capturedMonsterNames||[], [capturedMonsterNames]);
  const router=useRouter();const altPseudo=selectedCharacter!=="PRINCIPAL"?selectedCharacter:undefined;
  // Overlay PiP : rendu géré par `RushOverlayHost` (monté dans le LAYOUT `[guildId]`,
  // persistant). Ici on ouvre/ferme la fenêtre, et on lui **resynchronise** ses données.
  const openOverlay = useRushOverlayStore((s) => s.open);
  const closeOverlay = useRushOverlayStore((s) => s.close);
  // Mule sélectionnée : une seule lecture typée, réutilisée par le payload.
  const selectedMuleSlot =
    (mules as Array<{
      pseudo?: string;
      classe?: string | null;
      alignment?: string | null;
      alignmentOrder?: string | null;
    }>).find((m) => m.pseudo === selectedCharacter) ?? null;
  // Local copy of profile for optimistic alignment updates (sync profile<->rush)
  const [localProfile, setLocalProfile] = useState(currentUserProfile);
  useEffect(() => { setLocalProfile(currentUserProfile); }, [currentUserProfile]);
  /** Slot canonique (`PRINCIPAL` ou mule déclarée) : jamais le pseudo brut du principal. */
  const effectiveAltPseudo=useMemo(()=>resolveRushCharacterSlot({altPseudo,mainPseudo:localProfile?.pseudoDofus,mules}),[altPseudo,localProfile?.pseudoDofus,mules]);
  /**
   * Données de l'overlay, construites UNE fois : à l'ouverture (`open`) puis à chaque
   * rafraîchissement de la page (`sync`). L'instantané du PiP doit suivre les props —
   * sinon un alignement enregistré ou un changement de personnage restait invisible
   * à l'écran (cause mesurée le 18/11/2026 : payload figé à l'ouverture).
   */
  const overlayData = useMemo<Omit<RushOverlayPayload, "pinned">>(() => {
    const overlayDeclaredMulti = buildRushMultiDeclared({
      main: { pseudo: currentUserProfile?.pseudoDofus, classe: currentUserProfile?.dofusClass },
      mules: (mules as Array<{ pseudo?: string | null; classe?: string | null }>) ?? [],
    });
    const overlayMultiState = pruneRushMulti(currentUserProfile?.rushMulti, overlayDeclaredMulti);
    const overlaySlot = effectiveAltPseudo ?? "PRINCIPAL";
    const overlayMulti = overlayMultiState
      ? {
          characters: overlayMultiState.characterSlots.map((slot) => {
            const declared = overlayDeclaredMulti.find((entry) => entry.slot === slot);
            return {
              slot,
              name: declared?.name ?? slot,
              classe: declared?.classe ?? null,
              isMain: slot === "PRINCIPAL",
            };
          }),
          activeSlot: overlayMultiState.characterSlots.includes(overlaySlot)
            ? overlaySlot
            : overlayMultiState.activeSlot,
        }
      : null;
    const overlaySeqIds = new Set<string>();
    for (const ms of milestones as RushMilestone[]) {
      for (const seq of ms.sequences ?? []) overlaySeqIds.add(seq.id);
    }
    const overlayMilestoneIds = new Set((milestones as RushMilestone[]).map((ms) => ms.id));
    return {
    guildId,
    profileId: currentProfileId ?? null,
    canViewSucces,
    guide: {
      id: guide.id,
      name: guide.name,
      slug: guide.slug,
      description: guide.description ?? undefined,
      imageUrl: guide.imageUrl ?? undefined,
    },
    milestones: milestones as RushMilestone[],
    community: buildRushOverlayCommunity(guildProgress, {
      validSeqIds: overlaySeqIds,
      validMilestoneIds: overlayMilestoneIds,
      milestones: milestones as RushMilestone[],
    }),
    altPseudo: effectiveAltPseudo ?? null,
    // Cité / Ordre du personnage actif : la modale d'alignement du PiP les pré-remplit,
    // et la resynchronisation les met à jour après un enregistrement.
    selfAlignment: effectiveAltPseudo
      ? selectedMuleSlot?.alignment ?? null
      : currentUserProfile?.alignment ?? null,
    selfOrder: effectiveAltPseudo
      ? selectedMuleSlot?.alignmentOrder ?? null
      : currentUserProfile?.alignmentOrder ?? null,
    character: effectiveAltPseudo
      ? { pseudo: effectiveAltPseudo, classe: selectedMuleSlot?.classe || null, isMain: false }
      : { pseudo: currentUserProfile?.pseudoDofus || "Principal", classe: currentUserProfile?.dofusClass || null, isMain: true },
    multi: overlayMulti,
    // Quête Ocre : figée avec le reste du payload (aucun fetch dans la fenêtre PiP).
    ocre: toOcrePanelData(
      ocreStats
        ? {
            monsters: ocreMonsters || [],
            questInfo: {
              currentStep: ocreStats.currentStep ?? 0,
              // Même constante que `getMyOcreProgress` (questInfo.totalSteps) et la carte
              // visiteur : la quête de l'Éternelle Moisson compte 34 étapes.
              totalSteps: OCRE_TOTAL_STEPS,
              serverName: ocreStats.serverName,
              parallelQuests: ocreStats.parallelQuests,
            },
            pseudo: currentUserProfile?.metamobPseudo ?? null,
          }
        : null
    ),
    };
  }, [guildId, currentProfileId, canViewSucces, guide, milestones, guildProgress, effectiveAltPseudo, mules, currentUserProfile, ocreStats, ocreMonsters]);

  const handleOverlayClick = useCallback(async () => {
    // Déjà ouvert → on le referme.
    if (useRushOverlayStore.getState().win) {
      closeOverlay();
      return;
    }
    // Document Picture-in-Picture (Chrome/Edge/Opera 102+/Firefox 151+), sinon popup
    // vierge (navigateur sans API ou `requestWindow` refusé).
    let win: Window | null = null;
    let pinned = false;
    if (isDocumentPipSupported()) {
      try {
        win = await openPipWindow({ width: 470, height: 640 });
        pinned = win !== null;
      } catch {
        win = null;
      }
    }
    if (!win) win = openFallbackPopup({ width: 470, height: 640 });
    if (!win) {
      toast.error("Impossible d'ouvrir l'overlay. Autorise les popups pour ce site.");
      return;
    }
    // Fermeture native de la fenêtre (bouton PiP / croix) → on nettoie l'état.
    win.addEventListener("pagehide", () => useRushOverlayStore.getState().onWindowGone());
    openOverlay(win, { ...overlayData, pinned });
  }, [overlayData, openOverlay, closeOverlay]);

  // Page rafraîchie (alignement enregistré, personnage changé) → l'overlay OUVERT suit.
  // ⚠️ Un overlay resté sur un AUTRE personnage (choisi dans le multi de la PiP) ne doit
  // pas être réécrit par un simple rafraîchissement du dashboard : on ne pousse alors que
  // la communauté (guilde). En revanche, quand le DASHBOARD change lui-même de personnage
  // (URL `?character=`, composant remonté ou scope changé), l'overlay suit.
  const lastDashboardScopeRef = useRef<string | null>(null);
  useEffect(() => {
    const current = useRushOverlayStore.getState().payload;
    const dashboardScope = guideCharacterScope(currentProfileId, effectiveAltPseudo ?? "PRINCIPAL");
    if (!current) {
      lastDashboardScopeRef.current = dashboardScope;
      return;
    }
    const overlayScope = guideCharacterScope(current.profileId, current.altPseudo ?? "PRINCIPAL");
    const dashboardCharacterChanged =
      lastDashboardScopeRef.current === null ||
      lastDashboardScopeRef.current !== dashboardScope;
    lastDashboardScopeRef.current = dashboardScope;
    if (dashboardCharacterChanged || overlayScope === dashboardScope) {
      useRushOverlayStore.getState().sync(overlayData);
      return;
    }
    useRushOverlayStore.getState().sync({ community: overlayData.community });
  }, [overlayData, currentProfileId, effectiveAltPseudo]);
  // Complétude d'un bloc **pour la route visible** : les séquences affichées (camp /
  // Ordre) et les étapes cochées. Le drapeau serveur `isCompleted` reste celui du bloc
  // entier (toutes branches) ; il ne doit pas cocher un bloc d'Ordre à la place du joueur.
  const routeContentIds = (ms: any) =>
    (ms.sequences || []).filter((s: any) => !isInfoSequence(s)).map((s: any) => s.id);
  const isRouteBlockComplete = (ms: any, steps: Iterable<string>) => {
    const ids = routeContentIds(ms);
    const set = new Set(steps);
    return ids.length > 0 && ids.every((id: string) => set.has(id));
  };
  const [completedIds,setCompletedIds]=useState<Set<string>>(()=>new Set(milestones.filter(ms=>{
    const r=ms.playerProgress?.[0]?.completedSteps;
    const steps=Array.isArray(r)?r:typeof r==="string"?JSON.parse(r):[];
    return isRouteBlockComplete(ms,steps);
  }).map(ms=>ms.id)));
  const [completedStepsByMs,setCompletedStepsByMs]=useState<Map<string,Set<string>>>(()=>{const m=new Map;milestones.forEach(ms=>{const r=ms.playerProgress?.[0]?.completedSteps;const a=Array.isArray(r)?r:typeof r==="string"?JSON.parse(r):[];m.set(ms.id,new Set(a));});return m;});
  useEffect(()=>{const nc=new Set<string>,ns=new Map<string,Set<string>>;milestones.forEach(ms=>{const r=ms.playerProgress?.[0]?.completedSteps;const a=Array.isArray(r)?r:typeof r==="string"?JSON.parse(r):[];if(isRouteBlockComplete(ms,a))nc.add(ms.id);ns.set(ms.id,new Set(a));});setCompletedIds(nc);setCompletedStepsByMs(ns);},[milestones]);
  /** Étapes réellement faites (variantes exclusives comptées pour une) — badge du bouton. */
  const doneStepCount = useMemo(() => {
    let done = 0;
    for (const ms of milestones) {
      const steps = (ms.sequences || []).filter((s: any) => !isInfoSequence(s));
      const completedForCount: Set<string> = completedIds.has(ms.id)
        ? new Set(steps.map((s: any) => s.id))
        : completedStepsByMs.get(ms.id) || new Set();
      done += stepCounts(steps, completedForCount).done;
    }
    return done;
  }, [milestones, completedIds, completedStepsByMs]);
  /** Cartes de démarrage : « Plus tard » reste possible, l'alignement n'est jamais forcé. */
  const [startAlignmentDismissed, setStartAlignmentDismissed] = useState(false);
  const [startNextDismissed, setStartNextDismissed] = useState(false);
  // ─── Bookmark PAR BLOC (jalon) : 1 « Je suis ici » max par bloc ────────────
  const [bookmarksByMs, setBookmarksByMs] = useState<Map<string, string>>(() => {
    const m = new Map<string, string>();
    for (const ms of milestones) {
      const step = ms.playerProgress?.[0]?.currentStep;
      if (!step) continue;
      // `setRushBookmark` stocke un seq.id BRUT (ex. "abc"); certaines vues legacy
      // utilisent "seq:<id>". On normalise les deux et on valide contre les
      // séquences du bloc (même logique que la projection serveur resolveSeqId).
      const id = step.startsWith("seq:") ? step.slice(4) : step;
      if ((ms.sequences || []).some((s: any) => s.id === id)) m.set(ms.id, id);
    }
    return m;
  });
  // ─── Synchro dashboard ↔ overlay (BroadcastChannel, même navigateur) ─────
  // Aligne « ce qui est coché » entre la fenêtre du module et l'overlay Rush.
  useGuideProgressSync(
    guildId,
    guide.slug,
    { completedIds, completedStepsByMs, bookmarksByMs },
    { setCompletedIds, setCompletedStepsByMs, setBookmarksByMs },
    guideCharacterScope(currentProfileId, effectiveAltPseudo ?? "PRINCIPAL")
  );

  useEffect(() => {
    const next = new Map<string, string>();
    milestones.forEach(ms => {
      const step = ms.playerProgress?.[0]?.currentStep;
      if (!step) return;
      // Normalise brut / "seq:<id>" et valide contre les séquences du bloc pour
      // ne pas croire un step-key Ganymède legacy (sinon le repère posé depuis
      // l'overlay en seq.id brut était ignoré → republié vide → repère perdu).
      const id = step.startsWith("seq:") ? step.slice(4) : step;
      if ((ms.sequences || []).some((s: any) => s.id === id)) next.set(ms.id, id);
    });
    setBookmarksByMs(next);
  }, [milestones]);
  const [hideDone,setHideDone]=useState(false);
  const [celebrate,setCelebrate]=useState<{msId:string;title:string;tint?:string}|null>(null);
  useEffect(()=>{ if(!celebrate)return; const t=setTimeout(()=>setCelebrate(null),1600); return ()=>clearTimeout(t); },[celebrate]);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  // Portail flottant : rendu seulement après montage (server ≠ client sinon mismatch
  // d'hydratation — même correctif que le guide Rush public).
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => { setPortalReady(true); }, []);
  useEffect(() => {
    const scrollEl = document.querySelector<HTMLElement>('[data-scroll-container]');
    const target: HTMLElement | Window = scrollEl || window;
    const getY = () => (scrollEl ? scrollEl.scrollTop : window.scrollY);
    const getMaxY = () => scrollEl
      ? (scrollEl.scrollHeight - scrollEl.clientHeight)
      : (document.documentElement.scrollHeight - window.innerHeight);
    const handleScroll = () => {
      const y = getY();
      const maxY = getMaxY();
      setShowScrollTop(y > 300);
      setShowScrollBottom(y < maxY - 300);
    };
    target.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => target.removeEventListener('scroll', handleScroll);
  }, []);
  const [loadingIds,setLoadingIds]=useState<Set<string>>(new Set);
  const [dofusFilter,setDofusFilter]=useState<string|null>(null);
  const [dofusFilterMilestoneIds,setDofusFilterMilestoneIds]=useState<Set<string>|null>(null);
  const handleDofusFilterChange=useCallback((id:string|null,milestoneIds?:string[])=>{
    setDofusFilter(id);
    setDofusFilterMilestoneIds(id&&milestoneIds&&milestoneIds.length>0?new Set(milestoneIds):null);
  },[]);
  const [focusedSeqId,setFocusedSeqId]=useState<string|null>(null);
  /** Nom de la cible (fallback DOM quand l'id n'est pas rendu — variante, page, etc.). */
  const focusedSeqNameRef = useRef<string | null>(null);
  /** Un seul toast « cible introuvable » à la fois. */
  const focusedToastIdRef = useRef<string | number | null>(null);
  const [djModal,setDjModal]=useState<{open:boolean;dungeonId?:string;questName?:string}>({open:false});
  const [wizardOpen,setWizardOpen]=useState(false);
  const [resetModalOpen,setResetModalOpen]=useState(false);
  const [resetLoading,setResetLoading]=useState(false);
  const [ocreModalOpen,setOcreModalOpen]=useState(false);
  // V-H — callback stable : la valeur du contexte ne doit pas re-rendre toutes les lignes.
  const openOcre=useCallback(()=>setOcreModalOpen(true),[]);
  const [rushLiveModalOpen,setRushLiveModalOpen]=useState(false);
  const [penseBeteOpen,setPenseBeteOpen]=useState(false);
  const [optionsOpen,setOptionsOpen]=useState(false);
  // ── Ressources à prévoir (bouton du module) + coches MANUELLES « déjà préparé » ──
  // Les coches sont par MEMBRE et par PERSONNAGE (principale/mule) : elles viennent du
  // serveur (`initialResourceChecks`) et y repartent à chaque geste.
  const [resourcesModalOpen,setResourcesModalOpen]=useState(false);
  const [resourceChecks,setResourceChecks]=useState<Set<string>>(()=>new Set(initialResourceChecks??[]));
  // Particules d'ambiance teintées au Dofus actif — désactivable (Options, défaut activé).
  const [rushParticlesEnabled,setRushParticlesEnabled]=useState<boolean>(true);
  const [rushParticlesHydrated,setRushParticlesHydrated]=useState(false);
  // Hydratation APRÈS le montage : le SSR rend le défaut, puis on applique le réglage.
  useEffect(()=>{
    try { setRushParticlesEnabled(localStorage.getItem(`rush-particles-${guide.slug}`) !== "false"); } catch {}
    setRushParticlesHydrated(true);
  },[guide.slug]);
  const toggleRushParticles = useCallback(() => {
    setRushParticlesEnabled((prev) => {
      const next = !prev;
      try { localStorage.setItem(`rush-particles-${guide.slug}`, next ? "true" : "false"); } catch {}
      return next;
    });
  }, [guide.slug]);
  // Bloc actif partagé : sélectionnable depuis le sommaire ET depuis le feed.
  // `null` = auto (repère « Je suis ici », sinon premier bloc non terminé).
  const [selectedMsId,setSelectedMsId]=useState<string|null>(null);
  // Page courante du paginateur : une page = UN bloc (comme l'overlay). L'index est
  // nécessaire car deux blocs peuvent porter le même titre.
  const [pageIdx,setPageIdx]=useState<number|null>(null);
  useEffect(()=>{setPageIdx(null);},[selectedMsId]);
  // Ambiance du hero : teinte du Dofus actif (filtre > chapitre courant > émeraude).
  // 100 % CSS statique : un seul repaint au changement, aucun coût continu,
  // `prefers-reduced-motion` respecté par construction (aucune animation).
  const ambientDofusColor = useMemo(() => {
    const fromFilter = dofusFilter ? DOFUS_DEFS.find((d) => d.id === dofusFilter)?.color : null;
    if (fromFilter) return fromFilter;
    const selectedMs = selectedMsId ? milestones.find((m) => m.id === selectedMsId) : null;
    const chMs = selectedMs
      ? milestones.filter((m) => m.chapter === selectedMs.chapter && m.dofusId)
      : milestones.filter((m) => m.dofusId);
    const first = chMs.find((m) => DOFUS_DEFS.some((d) => d.id === (m as any).dofusId));
    return (first ? DOFUS_DEFS.find((d) => d.id === (first as any).dofusId)?.color : null) || "#4fd1a5";
  }, [dofusFilter, selectedMsId, milestones]);
  // Palette des braises (mémoïsée : nouvelle identité = respawn du canvas).
  const particlePalette = useMemo(() => [ambientDofusColor, "#f6e9cb"], [ambientDofusColor]);

  const [metamobLinkOpen,setMetamobLinkOpen]=useState(false);
  // Lot 1 — la modale d'alignement de la guilde remplace le renvoi au profil perso.
  const [guildAlignmentOpen,setGuildAlignmentOpen]=useState(false);
  // Lot 2 — le choix cité / Ordre / tranche se fait DANS le rush (plus de renvoi profil).
  const [alignmentEditOpen,setAlignmentEditOpen]=useState(false);
  const [metamobStep,setMetamobStep]=useState(1);
  const [metamobPseudoInput,setMetamobPseudoInput]=useState("");
  const [metamobApiKeyInput,setMetamobApiKeyInput]=useState("");
  const [metamobLinkError,setMetamobLinkError]=useState<string|null>(null);
  const [metamobLinking,setMetamobLinking]=useState(false);
  const [continueModalOpen,setContinueModalOpen]=useState(false);
  const continueShownThisSession=useRef(false);
  // Le popup « Reprendre ? » ne s'affiche qu'au retour sur la page (repère
  // pré-existant) — jamais juste après avoir posé le repère soi-même.
  const bookmarkTouchedThisSession=useRef(false);
  // Alignement & Ordre : LECTURE SEULE dans le rush (demande user du 08/10/2026 —
  // « on ne doit plus pouvoir éditer son ordre dans le rush sylvestre »). La source
  // unique est le profil du personnage (`currentUserProfile` / `localProfile`), édité
  // sur la page Profil ; une quête d'alignement cochée met le profil à jour via
  // `applyRushAlignmentFromSequence` (jamais un écran d'édition ici).
  // ── Donjons : états par OCCURRENCE, chargés au montage (pastilles + panneaux) ──
  // Chargés ici (et pas à l'ouverture de la fenêtre) parce qu'une coche de quête doit
  // être bloquée AVANT l'aller-retour serveur. Le serveur reste l'autorité : ce n'est
  // qu'une anticipation du refus (`setRushSequenceProgress` / `toggleMilestoneProgress`).
  const dungeonsState=useRushDungeonStates({guildId,slug:guide.slug,altPseudo:effectiveAltPseudo});
  // ── Avis de recherche ≤ 120 : mêmes coches que le module Succès ───────────
  const rushAvisSlot = effectiveAltPseudo ?? "PRINCIPAL";
  const loadRushAvis = useCallback(
    () => getRushAvisOverview(guildId, rushAvisSlot),
    [guildId, rushAvisSlot]
  );
  const toggleRushAvis = useCallback(
    (bountyId: string) => toggleUserBounty({ guildId, bountyId, characterSlot: rushAvisSlot }),
    [guildId, rushAvisSlot]
  );
  const rushAvis = useRushAvisState({ load: loadRushAvis, toggle: toggleRushAvis });
  /** Appel différé de la validation de quête (évite la dépendance circulaire avec `handleSetDungeon`). */
  const autoValidateQuestRef=useRef<(ms:Milestone,seqId:string,doneKeys?:string[])=>void>(()=>{});
  // ── Bloc J — vue « Progression Donjons » (tuile + panneau) ─────────────
  const [dungeonsOverviewOpen, setDungeonsOverviewOpen] = useState(false);
  const [dungeonsCommunity, setDungeonsCommunity] = useState<RushOverviewMember[] | null>(null);
  const [overviewAchievement, setOverviewAchievement] = useState<{
    sequenceId: string;
    dungeonKey: string;
    dungeon: DungeonAchievementDungeon;
  } | null>(null);
  const openDungeonsOverview = useCallback(() => {
    setDungeonsOverviewOpen(true);
    // Toujours relire : une coche/décoche de quête, un bloc ou un reset change la liste
    // « qui a fait quoi ». L'ancien cache (`dungeonsCommunityLoaded`) la figeait.
    void getRushDungeonsCommunity(guildId, guide.slug, effectiveAltPseudo)
      .then((res) => {
        if (res.success) setDungeonsCommunity(res.members);
      })
      .catch(() => {});
  }, [guildId, guide.slug, effectiveAltPseudo]);
  const dungeonsOverviewMe = useMemo(
    () => ({
      doneKeys: Object.entries(dungeonsState.states)
        .filter(([, state]) => state === "done")
        .map(([key]) => key),
      flags: [...bookmarksByMs.values()],
    }),
    [dungeonsState.states, bookmarksByMs]
  );
  const dungeonsCounter = useMemo(
    () =>
      rushDungeonsCounter(
        buildRushDungeonsOverview({ milestones, me: dungeonsOverviewMe })
      ),
    [milestones, dungeonsOverviewMe]
  );
  const openOverviewAchievements = useCallback((row: RushOverviewDungeon) => {
    const occurrence = row.occurrences.find((entry) => !entry.isOptional) ?? row.occurrences[0];
    if (!occurrence || !row.dungeonId) return;
    setOverviewAchievement({
      sequenceId: occurrence.sequenceId,
      dungeonKey: row.key,
      dungeon: {
        id: row.dungeonId,
        name: row.name,
        bossName: row.bossName,
        imageUrl: row.imageUrl,
        level: row.level,
      },
    });
  }, []);
  // Clic sur un donjon : la modale EXISTANTE de post donjon / quête (Dungeon Finder).
  // S0-7 : une décoche de donjon peut DÉVALIDER la quête côté serveur. On la décoche ici
  // aussi — l'état optimiste du guide ne doit pas afficher « validée » si la base ne l'a plus.
  const handleSetDungeon=useCallback(async(sequenceId:string,dungeonKey:string,state:RushDungeonState|null)=>{
    const res=await dungeonsState.setState(sequenceId,dungeonKey,state);
    const invalidated=res?.invalidatedSequenceId;
    if(invalidated){
      const owner=milestones.find(m=>m.sequences.some(s=>s.id===invalidated));
      if(!owner)return;
      setCompletedStepsByMs(prev=>{const n=new Map(prev);const set=new Set(n.get(owner.id)||[]);set.delete(invalidated);n.set(owner.id,set);return n;});
      setCompletedIds(prev=>{const n=new Set(prev);n.delete(owner.id);return n;});
      toast.info("Donjon décoché : la quête a été dévalidée.");
      return;
    }
    // Auto-validation (26/11/2026) : le dernier donjon REQUIS coché valide la quête.
    // On ne valide que si l'écriture a réussi et que la quête n'est pas déjà cochée.
    if(state!=="done"||!res)return;
    const owner=milestones.find(m=>m.sequences.some(s=>s.id===sequenceId));
    if(!owner)return;
    const seq=owner.sequences.find(s=>s.id===sequenceId);
    const already=completedIds.has(owner.id)||(completedStepsByMs.get(owner.id)?.has(sequenceId)??false);
    if(already||!seq)return;
    if(shouldAutoValidateAfterDungeon({sequence:seq,states:dungeonsState.states,sequenceId,changedDungeonKey:dungeonKey,changedState:state})){
      const doneKeys=[...new Set([...doneDungeonKeysForSequence(dungeonsState.states,sequenceId),dungeonKey])];
      autoValidateQuestRef.current(owner,sequenceId,doneKeys);
    }
  },[dungeonsState.setState,dungeonsState.states,milestones,completedIds,completedStepsByMs]);
  // Une seule valeur pour toute la timeline : pastilles ET panneaux de quête lisent ici.
  const dungeonActionsValue=useMemo(()=>({states:dungeonsState.states,busyKey:dungeonsState.busyKey,others:dungeonsState.others,onSet:handleSetDungeon,refresh:dungeonsState.refresh}),[dungeonsState.states,dungeonsState.busyKey,dungeonsState.others,handleSetDungeon,dungeonsState.refresh]);
  const resolvedCharacterInfo=useMemo(()=>{if(!effectiveAltPseudo)return{alignment:localProfile?.alignment,alignmentOrder:localProfile?.alignmentOrder,alignmentLevel:localProfile?.alignmentLevel??0};const m=localProfile?.altPseudos?.find((m:any)=>m.pseudo===effectiveAltPseudo);return{alignment:m?.alignment,alignmentOrder:m?.alignmentOrder,alignmentLevel:m?.alignmentLevel??0};},[effectiveAltPseudo,localProfile]);
  // Défaut 7 (L3) : le personnage SÉLECTIONNÉ a-t-il une classe ? Sans elle, la route masque
  // les 19 quêtes de classe (fail-closed) : la modale d'accueil doit le dire, sinon le joueur
  // voit un guide amputé sans explication. Mule incluse (sa classe vit dans `altPseudos`).
  const selectedClassDeclared=useMemo(()=>{if(!effectiveAltPseudo)return Boolean(localProfile?.dofusClass);const m=localProfile?.altPseudos?.find((m:any)=>m.pseudo===effectiveAltPseudo);return Boolean(m?.classe);},[effectiveAltPseudo,localProfile]);
  // ── Rush multi-compte (2 à 8 personnages déclarés avec classe) ─────────────
  const declaredMulti = useMemo(
    () =>
      buildRushMultiDeclared({
        main: { pseudo: localProfile?.pseudoDofus, classe: localProfile?.dofusClass },
        mules: (mules as Array<{ pseudo?: string | null; classe?: string | null }>) ?? [],
      }),
    [localProfile?.pseudoDofus, localProfile?.dofusClass, mules]
  );
  const multiState = useMemo<RushMultiState | null>(
    () => pruneRushMulti(localProfile?.rushMulti, declaredMulti),
    [localProfile?.rushMulti, declaredMulti]
  );
  const goToCharacterSlot = useCallback(
    (slot: string) => {
      const query = slot === "PRINCIPAL" ? "" : `?character=${encodeURIComponent(slot)}`;
      router.push(`/dashboard/${guildId}/quetes-dofus/guide/${guide.slug}${query}`);
    },
    [guildId, guide.slug, router]
  );
  const handleSaveMulti = useCallback(
    async (slots: string[]) => {
      const res = await saveMyRushMulti({
        guildId,
        characterSlots: slots,
        activeSlot: effectiveAltPseudo ?? "PRINCIPAL",
      });
      if (res.success) {
        setLocalProfile((prev) => ({ ...prev, rushMulti: res.rushMulti }));
        const nextActive = res.rushMulti?.activeSlot ?? "PRINCIPAL";
        if (nextActive === (effectiveAltPseudo ?? "PRINCIPAL")) router.refresh();
        else goToCharacterSlot(nextActive);
      }
      return res;
    },
    [guildId, effectiveAltPseudo, router, goToCharacterSlot]
  );
  const handleSwitchMulti = useCallback(
    async (slot: string) => {
      const res = await switchMyRushMultiActive({ guildId, slot });
      if (!res.success) {
        toast.error(res.error ?? "Changement de personnage impossible");
        return res;
      }
      setLocalProfile((prev) => ({ ...prev, rushMulti: res.rushMulti }));
      if (slot === (effectiveAltPseudo ?? "PRINCIPAL")) router.refresh();
      else goToCharacterSlot(slot);
      return res;
    },
    [guildId, effectiveAltPseudo, router, goToCharacterSlot]
  );
  const handleClearMulti = useCallback(async () => {
    const res = await clearMyRushMulti({ guildId });
    if (res.success) {
      setLocalProfile((prev) => ({ ...prev, rushMulti: null }));
      router.refresh();
    }
    return res;
  }, [guildId, router]);
  const handleFocusSequence=useCallback((seqId:string)=>setFocusedSeqId(seqId),[]);
  const handleDungeonClick=useCallback((dungeonId:string,questName:string)=>setDjModal({open:true,dungeonId,questName}),[]);
  // Bloc J — même modale que la pastille de quête, préremplie avec le donjon ET la quête
  // de la première occurrence (« post dj quête aussi ») ; on ferme la vue d'ensemble.
  const openDungeonPost = useCallback(
    (row: RushOverviewDungeon) => {
      if (!row.dungeonId) return;
      const occurrence = row.occurrences.find((entry) => !entry.isOptional) ?? row.occurrences[0];
      setDungeonsOverviewOpen(false);
      handleDungeonClick(row.dungeonId, occurrence?.sequenceName ?? "");
    },
    [handleDungeonClick]
  );
  // ─── Modale d'accueil : elle DOIT survivre au changement de personnage ────────
  // Choisir un personnage navigue (`?character=…`) et le guide est REMONTÉ
  // (`key={character}` dans `page.tsx`) : sans mémoire, la modale se fermait au
  // milieu du parcours (« impossible de cliquer Suivant », mesuré le 02/11/2026).
  // On mémorise donc l'étape dans `sessionStorage` le temps de la navigation, et on
  // la reprend au montage suivant. La clé est consommée une seule fois.
  const wizardResumeKey=`rush-onboarding-resume-${guide.id}`;
  const wizardDismissKey=`rush-onboarding-dismissed-${guide.id}`;
  const [wizardStep,setWizardStep]=useState<1|2|3>(1);
  useEffect(()=>{const k=`rush-onboarding-${guide.id}`;let resumed=false;try{const raw=sessionStorage.getItem(wizardResumeKey);if(raw){sessionStorage.removeItem(wizardResumeKey);const n=Number(raw);if(n===2||n===3){setWizardStep(n as 2|3);setWizardOpen(true);resumed=true;}}}catch{}if(resumed)return;try{if(sessionStorage.getItem(wizardDismissKey))return;}catch{}if(!localStorage.getItem(k)){const t=setTimeout(()=>setWizardOpen(true),800);return()=>clearTimeout(t);}},[guide.id,wizardResumeKey,wizardDismissKey]);
  const handleWizardStep=useCallback((s:1|2|3)=>{setWizardStep(s);try{sessionStorage.setItem(wizardResumeKey,String(s));}catch{}},[wizardResumeKey]);
  const handleWizardClose=useCallback(()=>{localStorage.setItem(`rush-onboarding-${guide.id}`,"done");try{sessionStorage.removeItem(wizardResumeKey);sessionStorage.removeItem(wizardDismissKey);}catch{}setWizardOpen(false);},[guide.id,wizardResumeKey,wizardDismissKey]);
  // Fermer sans marquer « vu » : la modale ne revient pas dans cette session (pas de boucle
  // des 800 ms), mais reste proposée à la prochaine visite.
  const handleWizardDismiss=useCallback(()=>{try{sessionStorage.setItem(wizardDismissKey,"1");sessionStorage.removeItem(wizardResumeKey);}catch{}setWizardOpen(false);},[wizardDismissKey,wizardResumeKey]);
  // Changer de personnage depuis l'étape 1 : on note qu'il faudra reprendre à l'étape 2.
  const handleWizardSelectCharacter=useCallback((c:string)=>{if(c===selectedCharacter)return;try{sessionStorage.setItem(wizardResumeKey,"2");}catch{}router.push(`?character=${encodeURIComponent(c)}`);},[selectedCharacter,router,wizardResumeKey]);
  // (effets « Reprendre ? » déplacés après la dérivation du repère principal — voir plus bas)
  // Temps réel WS (Phase 1) : plus de polling router.refresh() toutes les 2 min.
  // La présence est portée par useGuidePresence (voir plus bas).
// Numérotation des blocs : UNE table pour tout le guide (bandeaux exclus), passée aux
// lignes. `ChapterBlock` ne reçoit que les blocs d'un chapitre : s'il numérotait lui-même,
// chaque page repartirait à 1 (défaut mesuré le 12/11/2026).
const blockNumbers = useMemo(() => rushChapterNumbers(milestones), [milestones]);
const contentMilestones=useMemo(()=>milestones.filter(ms=>!isRushNonQuestBlock(ms.type)),[milestones]);
// Table `sequenceId → clés d'étape` : la base stocke des ids de séquence, les règles
// de statut Dofus attendent des clés (`<subGuideRef>-<n>`). Une seule projection.
const stepKeysBySequenceId=useMemo(()=>rushStepKeysBySequenceId(milestones),[milestones]);
/**
 * État **local** du personnage actif, destiné au panneau « Ma progression par Dofus ».
 *
 * Mesure du 26/11/2026 : le panneau et sa fiche ne lisaient que la prop serveur ; une
 * rafale de coches ne déclenchait qu'un refresh (leading) et les cartes restaient sur un
 * état partiel alors que les blocs, eux, étaient à jour. On remplace donc les lignes du
 * personnage actif par exactement l'état des blocs ; les autres personnages et les autres
 * membres restent alimentés par le serveur.
 */
const viewerProgressRows=useMemo(()=>{
  if(!currentProfileId) return null;
  const slot=effectiveAltPseudo??"PRINCIPAL";
  const existing=guildProgress.find(
    (row)=>row.profileId===currentProfileId&&(row.characterSlot||"PRINCIPAL")===slot
  );
  const userName=currentUserProfile?.pseudoDofus||existing?.userName||"Mon personnage";
  return milestones.map((ms)=>({
    profileId:currentProfileId,
    milestoneId:ms.id,
    characterSlot:slot,
    userId:currentUserId??null,
    isCompleted:completedIds.has(ms.id),
    completedSteps:[...(completedStepsByMs.get(ms.id)??[])],
    currentStep:bookmarksByMs.get(ms.id)??null,
    userName,
    userAvatar:existing?.userAvatar,
  }));
},[currentProfileId,currentUserId,effectiveAltPseudo,milestones,completedIds,completedStepsByMs,bookmarksByMs,currentUserProfile?.pseudoDofus,guildProgress]);
const guildProgressForDofusPanel=useMemo(
  ()=>currentProfileId&&viewerProgressRows
    ?mergeViewerProgressRows(
        guildProgress,
        viewerProgressRows,
        {profileId:currentProfileId,characterSlot:effectiveAltPseudo??"PRINCIPAL"},
        new Set(milestones.map((milestone)=>milestone.id))
      )
    :guildProgress,
  [guildProgress,viewerProgressRows,currentProfileId,effectiveAltPseudo,milestones]
);
/**
 * Personnages de la guilde (principal + mules) avec leurs quêtes validées et leurs
 * repères courants. Alimente la pastille membres de CHAQUE quête, y compris bloquée.
 */
const questCharacters=useMemo<RushQuestCharacter[]>(
  ()=>buildRushQuestCharacters({
    rows:guildProgressForDofusPanel,
    milestones,
    viewerProfileId:currentProfileId??null,
    viewerUserId:currentUserId??null,
    activeCharacterSlot:effectiveAltPseudo??"PRINCIPAL",
  }),
  [guildProgressForDofusPanel,milestones,currentProfileId,currentUserId,effectiveAltPseudo]
);
/**
 * Quêtes ordonnées par Dofus, pour la modale « Progression Guilde par Dofus ».
 * Le serveur ne transmet que des **clés d'étapes** (`<subGuideRef>-<n>` / `-all`) :
 * il faut donc la table inverse (clé → libellé + catégorie) côté client pour dire
 * « il en est à telle quête, dans telle catégorie » sans requête supplémentaire.
 */
const coveragePresence=useMemo(
  ()=>computeDofusCoverage(coverageMilestones,[],dofusIndex),
  [coverageMilestones,dofusIndex]
);
const dofusQuestsByDofus=useMemo(
  ()=>dofusCoverageQuestRefsByDofus(coverageMilestones,dofusIndex,[
    ...coveragePresence.cards,
    ...coveragePresence.partial,
  ]),
  [coverageMilestones,dofusIndex,coveragePresence.cards,coveragePresence.partial]
);
// Dernier bloc (milestone) de chaque chapitre — pour la célébration « Chapitre terminé ».
const lastMsOfChapterIds = useMemo(() => {
  const byChapter = new Map<number, Milestone[]>();
  for (const ms of contentMilestones) {
    if (!byChapter.has(ms.chapter)) byChapter.set(ms.chapter, []);
    byChapter.get(ms.chapter)!.push(ms);
  }
  const out = new Set<string>();
  for (const arr of byChapter.values()) {
    if (!arr.length) continue;
    const last = arr.reduce((a, b) => (b.order >= a.order ? b : a), arr[0]);
    out.add(last.id);
  }
  return out;
}, [contentMilestones]);
const timelineItems=useMemo(()=>{
  const s=[...milestones].sort((a,b)=>a.order-b.order);
  // `key` : une bannière coupe un chapitre en plusieurs blocs de MÊME numéro — la clé
  // React ne peut donc pas être `ch-<numero>` (collision ⇒ blocs fusionnés/perdus).
  type TI={key:string;kind:"separator";ms:Milestone}|{key:string;kind:"info";ms:Milestone}|{key:string;kind:"chapter";chapterNum:number;label:string;showHeader:boolean;milestoneList:Milestone[]};
  const r:TI[]=[];let b:Milestone[]=[];let bc:number|null=null;let bl="";let bsh=true;let lch:number|null=null;
  const f=()=>{if(b.length){r.push({key:`ch-${bc}-${r.length}`,kind:"chapter",chapterNum:bc!,label:bl,showHeader:bsh,milestoneList:b});b=[];bc=null;bl="";bsh=true;}};
  for(const ms of s){
    if(ms.type==="SEPARATEUR"){f();r.push({key:`ms-${ms.id}`,kind:"separator",ms});continue;}
    if(isRushInfoBlock(ms.type)||ms.type==="DOFUS_OBTAINED"){f();r.push({key:`ms-${ms.id}`,kind:"info",ms});continue;}
    if(dofusFilter&&(dofusFilterMilestoneIds?!dofusFilterMilestoneIds.has(ms.id):ms.dofusId!==dofusFilter))continue;
    const nh=ms.chapter!==lch;
    if(bc===null||bc!==ms.chapter){f();bc=ms.chapter;bl=ms.chapterLabel;bsh=nh;if(nh)lch=ms.chapter;}
    b.push(ms);
  }
  f();return r;},[milestones,dofusFilter,dofusFilterMilestoneIds]);
  // ─── Pagination par BLOC ────────────────────────────────────────────────────
  // Mesure du 12/11/2026 : une page = UN chapitre montait jusqu'à **89 quêtes** d'un
  // coup, et « Tout » rendait les **54 blocs** de la route d'affilée. Une page = UN bloc
  // cochable — exactement ce que fait l'overlay — est plus léger par page, et le bouton
  // « Tout » n'a plus d'objet. Les bannières restent collées au bloc qui les suit.
  const blockPages = useMemo(() => {
    type TI = (typeof timelineItems)[number];
    type BlockPage = { msId: string; title: string; chapter: number; chapterLabel: string; items: TI[] };
    const out: BlockPage[] = [];
    let lead: TI[] = [];
    for (const it of timelineItems) {
      if (it.kind !== "chapter") { lead.push(it); continue; }
      for (const ms of it.milestoneList) {
        out.push({
          msId: ms.id,
          title: ms.title,
          chapter: it.chapterNum,
          chapterLabel: it.label,
          items: [
            ...lead,
            // `showHeader: false` : le bloc porte déjà son rang et son nom, inutile de
            // répéter un en-tête de chapitre sur une page qui ne contient qu'un bloc.
            { key: `ch-${ms.id}`, kind: "chapter", chapterNum: it.chapterNum, label: it.label, showHeader: false, milestoneList: [ms] },
          ],
        });
        lead = [];
      }
    }
    // Bannières de fin sans bloc après : elles terminent la dernière page.
    if (lead.length) {
      if (out.length) out[out.length - 1].items.push(...lead);
      else out.push({ msId: "", title: "", chapter: 0, chapterLabel: "", items: lead });
    }
    return out;
  }, [timelineItems]);
  // seq/bloc → bloc : pour SAUTER à la bonne page avant de scroller (repère, reprise,
  // prérequis, « Je suis ici »). Un chapitre ne pilote plus rien : on vise le bloc.
  const seqToMs = useMemo(() => {
    const m = new Map<string, string>();
    for (const ms of milestones) for (const s of ms.sequences) m.set(s.id, ms.id);
    return m;
  }, [milestones]);
  // Amène la page du bloc visé avant un scroll ciblé. En recherche / filtre Dofus on ne
  // force rien : tout est déjà affiché.
  const ensureMsFor = useCallback((msId: string | null | undefined) => {
    if (msId) setSelectedMsId(msId);
  }, []);


  const guildProgressByMs=useMemo(()=>{const m=new Map<string,GuildMemberProgress[]>;guildProgress.forEach(p=>{if(!p.isCompleted){if(!m.has(p.milestoneId))m.set(p.milestoneId,[]);m.get(p.milestoneId)!.push(p);}});return m;},[guildProgress]);
  // ─── Guild progress by sequence (membres ayant posé leur repère sur une quête) ──
  // `setRushBookmark` stocke l'id de séquence BRUT (`"abc"`) ; les vues legacy
  // utilisaient `"seq:abc"`. On normalise les DEUX formes — sinon aucun repère réel
  // n'était indexé (la map ne gardait que le préfixe) et les bulles de membres
  // n'apparaissaient jamais sous une quête, alors que l'overlay, lui, les affichait.
  // On ne garde que les ids qui EXISTENT dans le guide : un step-key Ganymède
  // legacy (`GPx-N`) ne doit pas créer de bulles fantômes.
  const tMs=contentMilestones.length;const completedCount=contentMilestones.filter(ms=>completedIds.has(ms.id)).length;
  const overallPercent=tMs>0?Math.round((completedCount/tMs)*100):0;

  // Métiers requis et déclaration : retirés de la modale d'accueil (demande du 02/11 :
  // « métiers requis inutile à lister ») — plus aucune donnée agrégée pour ce panneau.
  const handleResetAlignment = useCallback(async () => {
    try {
      const res = await resetRushAlignment(guildId, effectiveAltPseudo);
      if ((res as any).success) { toast.success("Alignement réinitialisé à 0"); router.refresh(); }
      else { toast.error((res as any).error || "Erreur"); }
    } catch { toast.error("Erreur réseau"); }
  }, [guildId, effectiveAltPseudo, router]);
  const [resettingCharId, setResettingCharId] = useState<string | null>(null);
  const handleResetCharacter = useCallback(async (id: string) => {
    setResettingCharId(id);
    try {
      const { resetGuideProgress } = await import("@/server/actions/optimized-guide-actions");
      const res = await resetGuideProgress(guildId, guide.id, id === "PRINCIPAL" ? undefined : id);
      if (!res.success) {
        toast.error("error" in res ? res.error : "Erreur reset");
        return;
      }
      // Le reset est immédiat côté serveur, mais l'état local du guide (blocs, panneau
      // Dofus, ressources) doit l'être aussi : sans ça, les cartes restent à 100 %
      // jusqu'au prochain rendu serveur.
      if (id === selectedCharacter) {
        setCompletedIds(new Set());
        setCompletedStepsByMs(new Map());
        setBookmarksByMs(new Map());
        setResourceChecks(new Set());
        void dungeonsState.refresh();
      }
      toast.success(id === "PRINCIPAL" ? "Progression du personnage principal réinitialisée" : `Progression de ${id} réinitialisée`);
      router.refresh();
    } catch { toast.error("Erreur réseau"); }
    finally { setResettingCharId(null); }
  }, [guildId, guide.id, router, selectedCharacter, dungeonsState.refresh]);
  
  const activeMembersCount=useMemo(()=>new Set(guildProgress.map(p=>p.profileId)).size,[guildProgress]);
  const setLoading=useCallback((msId:string,val:boolean)=>setLoadingIds(prev=>{const n=new Set(prev);val?n.add(msId):n.delete(msId);return n;}),[]);
  // Ensemble de toutes les séquences complétées (à travers tous les blocs).
  // Un bloc entièrement validé compte toutes ses quêtes (sinon les ressources
  // « restantes » ne sont pas décomptées pour un chapitre validé d'un coup).
  const allCompletedSeqIds = useMemo(() => {
    const all = new Set<string>();
    for (const ms of milestones) {
      if (completedIds.has(ms.id)) {
        for (const s of ms.sequences) all.add(s.id);
        continue;
      }
      const steps = completedStepsByMs.get(ms.id);
      if (steps) for (const id of steps) all.add(id);
    }
    return all;
  }, [milestones, completedIds, completedStepsByMs]);
  // ── Alignement (index complet + personnages, un rang par personnage) ────────
  const rushAlignmentIndex = useMemo(
    () => buildRushAlignmentIndex(coverageMilestones as any),
    [coverageMilestones]
  );
  const alignmentSeqIdsByMs = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const ms of coverageMilestones as any[]) {
      map.set(ms.id, (ms.sequences ?? []).map((sequence: any) => sequence.id));
    }
    return map;
  }, [coverageMilestones]);
  // Table inverse sur le guide COMPLET (toutes routes) : le multi agrège des personnages
  // de cités/classes différentes, dont les étapes ne sont pas dans la route affichée.
  const allStepKeysBySequenceId = useMemo(
    () => rushStepKeysBySequenceId(coverageMilestones as any),
    [coverageMilestones]
  );
  const stepKeyToSeqId = useMemo(() => {
    const map = new Map<string, string>();
    for (const [sequenceId, keys] of allStepKeysBySequenceId) {
      for (const key of keys) if (!map.has(key)) map.set(key, sequenceId);
    }
    return map;
  }, [allStepKeysBySequenceId]);
  const alignmentCharacters = useMemo<AlignmentOverviewCharacter[]>(() => {
    type Acc = {
      key: string;
      profileId: string;
      slot: string;
      userName: string;
      ownerLabel: string;
      isMule: boolean;
      avatar?: string;
      dofusClass?: string | null;
      alignment: string | null;
      alignmentOrder: string | null;
      completed: Set<string>;
    };
    const byKey = new Map<string, Acc>();
    for (const raw of (guildProgressForDofusPanel as any[]) ?? []) {
      if (!raw?.profileId || !raw?.milestoneId) continue;
      const slot = raw.characterSlot || "PRINCIPAL";
      const key = `${raw.profileId}::${slot}`;
      const ownerLabel = raw.userName || "Voyageur";
      let acc = byKey.get(key);
      if (!acc) {
        acc = {
          key,
          profileId: raw.profileId,
          slot,
          userName: slot === "PRINCIPAL" ? ownerLabel : slot,
          ownerLabel,
          isMule: slot !== "PRINCIPAL",
          avatar: raw.userAvatar,
          dofusClass: raw.dofusClass ?? null,
          alignment: raw.alignment ?? null,
          alignmentOrder: raw.alignmentOrder ?? null,
          completed: new Set<string>(),
        };
        byKey.set(key, acc);
      }
      if (!acc.alignment && raw.alignment) acc.alignment = raw.alignment;
      if (!acc.alignmentOrder && raw.alignmentOrder) acc.alignmentOrder = raw.alignmentOrder;
      if (Array.isArray(raw.completedSteps)) {
        for (const step of raw.completedSteps as unknown[]) {
          if (typeof step !== "string") continue;
          acc.completed.add(stepKeyToSeqId.get(step) ?? step);
        }
      }
      if (raw.isCompleted) {
        for (const seqId of alignmentSeqIdsByMs.get(raw.milestoneId) ?? []) {
          acc.completed.add(seqId);
        }
      }
    }
    return [...byKey.values()].map((acc) => ({
      key: acc.key,
      ownerKey: acc.profileId,
      ownerLabel: acc.ownerLabel,
      name: acc.userName,
      avatar: acc.avatar ?? null,
      characterSlot: acc.slot,
      isMule: acc.isMule,
      isViewer:
        !!currentProfileId &&
        acc.profileId === currentProfileId &&
        acc.slot === (effectiveAltPseudo ?? "PRINCIPAL"),
      classe: acc.dofusClass ?? null,
      alignment: acc.alignment,
      alignmentOrder: acc.alignmentOrder,
      completedSequenceIds: acc.completed,
    }));
  }, [
    guildProgressForDofusPanel,
    alignmentSeqIdsByMs,
    stepKeyToSeqId,
    currentProfileId,
    effectiveAltPseudo,
  ]);
  // Alignement de la guilde (modale) : une ligne par personnage, avec le résumé déduit
  // des quêtes validées (plus de déduplication par profileId qui masquait les mules).
  const alignmentMembers = useMemo<AlignmentMember[]>(() => {
    const rowsById = new Map(
      ((guildProgressForDofusPanel as any[]) ?? []).map((row: any) => [
        `${row.profileId}::${row.characterSlot || "PRINCIPAL"}`,
        row,
      ])
    );
    return alignmentCharacters.map((character) => {
      const row = rowsById.get(character.key) as any;
      const summary = summarizeAlignmentProgress(rushAlignmentIndex, {
        completedSequenceIds: character.completedSequenceIds,
        declaredCamp: character.alignment,
        declaredOrder: character.alignmentOrder,
      });
      return {
        profileId: character.key.split("::")[0] ?? character.key,
        userName: character.name,
        userAvatar: row?.userAvatar,
        classe: character.classe ?? null,
        alignment: character.alignment,
        alignmentOrder: character.alignmentOrder,
        alignmentLevel: summary.lastDoneRank ?? 0,
        characterSlot: character.characterSlot,
        ownerName: character.isMule ? character.ownerLabel : null,
        isMule: character.isMule,
        alignmentSummary: {
          campLabel: summary.campLabel,
          lastDoneRank: summary.lastDoneRank,
          current: summary.current
            ? {
                rank: summary.current.rank,
                name: summary.current.name,
                label: summary.current.label,
              }
            : null,
          gaps: summary.gaps,
          cityDone: summary.cityDone,
        },
        isSelf: character.isViewer,
      } satisfies AlignmentMember;
    });
  }, [alignmentCharacters, guildProgressForDofusPanel, rushAlignmentIndex]);
  // ── Multi-compte : besoins restants réels par personnage sélectionné ─────────
  const multiResourceCharacters = useMemo<RushMultiProgressCharacter[]>(() => {
    if (!multiState) return [];
    return multiState.characterSlots.map((slot) => {
      const declared = declaredMulti.find((entry) => entry.slot === slot);
      const isActive = slot === (effectiveAltPseudo ?? "PRINCIPAL");
      const info = isActive
        ? resolvedCharacterInfo
        : (() => {
            const mule = (localProfile?.altPseudos as any[] | undefined)?.find(
              (entry: any) => entry?.pseudo === slot
            );
            return {
              alignment: mule?.alignment ?? null,
              alignmentOrder: mule?.alignmentOrder ?? null,
            };
          })();
      const row = alignmentCharacters.find(
        (entry) =>
          entry.characterSlot === slot &&
          (!currentProfileId || entry.ownerKey === currentProfileId)
      );
      const completed = row?.completedSequenceIds ?? new Set<string>();
      const resolvedRoute = resolveAlignmentRouteForProgress(rushAlignmentIndex, {
        completedSequenceIds: completed,
        declaredCamp: info.alignment ?? null,
        declaredOrder: info.alignmentOrder ?? null,
      });
      const fallbackCamp = isActive ? info.alignment ?? null : null;
      const fallbackOrder = isActive ? info.alignmentOrder ?? null : null;
      const camp = resolvedRoute.camp ?? fallbackCamp;
      return {
        slot,
        name: declared?.name ?? slot,
        classe: declared?.classe ?? null,
        isMain: slot === "PRINCIPAL",
        alignment: camp,
        alignmentOrder:
          resolvedRoute.order ?? (camp === fallbackCamp ? fallbackOrder : null),
        completedSequenceIds: completed,
      };
    });
  }, [
    multiState,
    declaredMulti,
    effectiveAltPseudo,
    resolvedCharacterInfo,
    localProfile?.altPseudos,
    alignmentCharacters,
    currentProfileId,
    rushAlignmentIndex,
  ]);
  const multiResourcesRemaining = useMemo(() => {
    if (!multiState || multiResourceCharacters.length < 2) return null;
    return aggregateRushMultiResources(coverageMilestones as any, multiResourceCharacters).map(
      (line) => ({
        ...line,
        count: line.total,
      })
    );
  }, [multiState, multiResourceCharacters, coverageMilestones]);
  const multiResourcesAll = useMemo(() => {
    if (!multiState || multiResourceCharacters.length < 2) return null;
    return aggregateRushMultiResources(coverageMilestones as any, multiResourceCharacters, {
      includeCompleted: true,
    }).map((line) => ({
      ...line,
      count: line.total,
    }));
  }, [multiState, multiResourceCharacters, coverageMilestones]);
  // ── Ressources à prévoir (bouton du module) ──────────────────────────────────
  // `remaining` = recalculé à chaque coche de quête (temps réel), `all` = total statique
  // du guide. Même agrégation que l'overlay et la page publique.
  const rushResourcesAll = useMemo(() => aggregateRushResources(milestones as any), [milestones]);
  const rushResourcesRemaining = useMemo(
    () => aggregateRushResources(milestones as any, allCompletedSeqIds),
    [milestones, allCompletedSeqIds]
  );
  const displayedResourcesRemaining = multiResourcesRemaining ?? rushResourcesRemaining;
  const displayedResourcesAll = multiResourcesAll ?? rushResourcesAll;
  // Coche/décoche une ressource « déjà préparée » : optimiste, puis persistée côté
  // serveur (par membre ET par personnage). Rollback si l'écriture échoue.
  const handleToggleResourceCheck = useCallback(async (key: string) => {
    const previous = resourceChecks;
    const next = new Set(previous);
    next.has(key) ? next.delete(key) : next.add(key);
    setResourceChecks(next);
    try {
      await setRushResourceChecks(guildId, guide.slug, [...next], effectiveAltPseudo);
    } catch {
      setResourceChecks(previous);
      toast.error("Impossible d'enregistrer la préparation");
    }
  }, [resourceChecks, guildId, guide.slug, effectiveAltPseudo]);

  // Séquences bloquées → impossible de cocher / poser un repère.
  // ⚠️ Une SEULE règle (`isSequenceBlockedByPrereqs`) : elle couvre les tags
  // `prereq_text`, le **palier de cité** et la **chaîne des rangs** (L2). Deux copies
  // locales (nom seul) laissaient passer une quête d'Ordre verrouillée côté client.
  const blockedSeqIds = useMemo(() => {
    const out = new Set<string>();
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      for (const seq of ms.sequences) {
        if (isSequenceBlockedByPrereqs(seq as any, allCompletedSeqIds, milestones as any)) {
          out.add(seq.id);
        }
      }
    }
    return out;
  }, [milestones, allCompletedSeqIds]);

  // ─── Temps réel de la progression (fiche Dofus + bandeau) ───────────────────
  // `guildProgress` est une **prop serveur** : un event WS (autre membre) ou une
  // validation locale déclenche UN rendu serveur débouncé — pas de polling, pas de
  // rechargement de page, et la logique de progression n'est pas dupliquée.
  const liveRefreshTimer = React.useRef<number | null>(null);
  const scheduleLiveRefresh = React.useCallback(() => {
    if (typeof window === "undefined") return;
    // **Trailing**, pas leading : une rafale de coches (ou un bloc validé enchaîné avec
    // des ressources) doit produire UN refresh APRÈS la dernière écriture. L'ancien
    // early-return gardait le premier timer et rafraîchissait au milieu de la rafale :
    // les blocs étaient à jour en local, mais le panneau Dofus restait sur un état partiel.
    if (liveRefreshTimer.current != null) window.clearTimeout(liveRefreshTimer.current);
    liveRefreshTimer.current = window.setTimeout(() => {
      liveRefreshTimer.current = null;
      router.refresh();
    }, 900);
  }, [router]);
  React.useEffect(() => () => {
    if (liveRefreshTimer.current != null) {
      window.clearTimeout(liveRefreshTimer.current);
      liveRefreshTimer.current = null;
    }
  }, []);
  const handleToggleSequence=useCallback(async(ms:Milestone,seqId:string,doneKeysOverride?:string[])=>{
    const prevSet=new Set(completedStepsByMs.get(ms.id)||[]);
    let cur=new Set(prevSet);
    const was=cur.has(seqId);
    if(!was&&blockedSeqIds.has(seqId)){toast.warning("Terminez d'abord les prérequis de cette quête.");return;}
    // Verrou de DONJONS (validation UNITAIRE) : seuls les donjons REQUIS de CETTE quête
    // comptent — un optionnel ne bloque jamais. La validation par BLOC bypass ce verrou.
    if(!was){
      const seqObj=ms.sequences.find((s:any)=>s.id===seqId);
      if(seqObj){
        const doneKeys=doneKeysOverride??doneDungeonKeysForSequence(dungeonsState.states,seqId);
        if(sequenceDungeonProgress(seqObj as any,doneKeys).blocked){
          const names=missingRequiredDungeons(seqObj as any,doneKeys).map((d:any)=>d.name);
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("rush:open-dungeons", { detail: { seqId } }));
          }
          toast.error(names.length>0?`Donjon requis non fait : ${names.join(", ")}`:"Donjon requis non fait", {
            description: "Le panneau des donjons s ouvre : coche-le(s) ici.",
            duration: 4000,
          });
          return;
        }
      }
    }
    was?cur.delete(seqId):cur.add(seqId);
    const regularSeqs=ms.sequences.filter((s:any)=>!isInfoSequence(s));
    // Étape à variantes exclusives : cocher une variante retire ses sœurs de l'écho
    // optimiste (le serveur applique la même règle). Une étape compte pour une.
    if(!was) cur=new Set(applyChoiceExclusivity(regularSeqs,Array.from(cur),[seqId]));
    const arr=Array.from(cur);
    const stepCount=stepCounts(regularSeqs,cur);
    const allChecked=stepCount.total>0&&stepCount.done===stepCount.total;
    const wasMilestoneCompleted=completedIds.has(ms.id);
    // Cascade décoche : décocher la cible décoche aussi les quêtes qui en dépendent.
    const cascadeMsIds=new Map<string,Set<string>>();
    const cascadeSeqIds=new Set<string>();
    if(was){
      const cascade=collectCascadeUncheck(seqId,milestones as any,allCompletedSeqIds);
      for(const cid of cascade){
        if(cid===seqId)continue;
        const owner=milestones.find((m:any)=>!isRushNonQuestBlock(m.type)&&m.sequences.some((s:any)=>s.id===cid));
        if(!owner)continue;
        cascadeSeqIds.add(cid);
        if(!cascadeMsIds.has(owner.id))cascadeMsIds.set(owner.id,new Set<string>());
        cascadeMsIds.get(owner.id)!.add(cid);
      }
    }
    // Ressources : valider coche les ressources de la quête ; invalider les décoche
    // (cascade comprise). Même règle que le serveur — ici, l'écho optimiste.
    const resourceBefore=resourceChecks;
    const seqResource=ms.sequences.find((s:any)=>s.id===seqId);
    let nextResourceChecks=applyQuestResourceChecks(resourceChecks,(seqResource as any)?.activityTags,!was);
    for(const cid of cascadeSeqIds){
      const cs=milestones.flatMap((m:any)=>m.sequences).find((s:any)=>s.id===cid);
      if(cs)nextResourceChecks=applyQuestResourceChecks(nextResourceChecks,(cs as any).activityTags,false);
    }
    setResourceChecks(nextResourceChecks);
    setCompletedStepsByMs(prev=>{
      const n=new Map(prev);
      n.set(ms.id,cur);
      for(const [mid,set] of cascadeMsIds){
        const s=new Set(n.get(mid)||[]);
        for(const cid of set)s.delete(cid);
        n.set(mid,s);
      }
      return n;
    });
    setCompletedIds(prev=>{
      const n=new Set(prev);
      allChecked?n.add(ms.id):n.delete(ms.id);
      for(const [mid,set] of cascadeMsIds){
        const m=milestones.find((mm:any)=>mm.id===mid);
        if(!m)continue;
        const reg=(m.sequences||[]).filter((s:any)=>!isInfoSequence(s));
        const steps=new Set(completedStepsByMs.get(mid)||[]);
        for(const cid of set)steps.delete(cid);
        const stepCount=stepCounts(reg,steps);
        const done=stepCount.total>0&&stepCount.done===stepCount.total;
        done?n.add(mid):n.delete(mid);
      }
      return n;
    });
    setLoading(ms.id,true);
    try{
      const res=await setRushSequenceProgress(guildId,ms.id,arr,effectiveAltPseudo);
      // Verrou de donjons : le serveur refuse (donjon requis non fait) → on l'explique.
      if(!res.success){ setResourceChecks(resourceBefore); toast.error(res.error || "Quête verrouillée par un donjon"); return; }
      if(res.success){
        scheduleLiveRefresh();
        void dungeonsState.refresh();
        // Validation → le repère de cette quête est retiré (soit validée, soit repère).
        if(!was && bookmarksByMs.get(ms.id)===seqId){
          setBookmarksByMs(prev=>{const n=new Map(prev);n.delete(ms.id);return n;});
          await setRushBookmark(guildId,ms.id,null,effectiveAltPseudo).catch(()=>{});
        }
        for(const [mid,set] of cascadeMsIds){
          const steps=new Set(completedStepsByMs.get(mid)||[]);
          for(const cid of set)steps.delete(cid);
          await setRushSequenceProgress(guildId,mid,Array.from(steps),effectiveAltPseudo).catch(()=>{});
        }
        for(const sid of [seqId,...cascadeSeqIds]){
          const owner=milestones.find((m:any)=>m.sequences.some((s:any)=>s.id===sid));
          const alignTag=owner?.sequences.find((s:any)=>s.id===sid)?.activityTags?.some((t:any)=>t.type==="alignment_set");
          if(!alignTag)continue;
          const ares=await applyRushAlignmentFromSequence(guildId,sid,!was,effectiveAltPseudo);
          if((ares as any)?.success){
            toast.success(was?`↩️ Alignement restauré`:`↦ Alignement ${(ares as any).camp} ${(ares as any).level}`,{duration:2000});
            router.refresh();
          }
        }
        if(res.isCompleted&&!wasMilestoneCompleted){const _ce=lastMsOfChapterIds.has(ms.id);toast.success("✅ Bloc validé !",{duration:1500});if(_ce)setCelebrate({msId:ms.id,title:`Chapitre ${ms.chapter} terminé ✓`,tint:"#56d4ad"});}
        else{toast.success(was?"Décocher":"✅ Validée !",{duration:1500});}
      }else{
        setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,prevSet);return n;});
        // Retour arrière sur l'état AVANT le geste : `allChecked` est calculé APRÈS la
        // mutation, il ne peut donc pas servir de référence (un refus serveur — donjon
        // requis manquant — marquait sinon le bloc comme terminé).
        setCompletedIds(prev=>{const n=new Set(prev);wasMilestoneCompleted?n.add(ms.id):n.delete(ms.id);return n;});
        toast.error((res as any)?.error||"Erreur");
      }
    }catch{
      setResourceChecks(resourceBefore);
      setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,prevSet);return n;});
      setCompletedIds(prev=>{const n=new Set(prev);wasMilestoneCompleted?n.add(ms.id):n.delete(ms.id);return n;});
      toast.error("Erreur réseau");
    }finally{setLoading(ms.id,false);}
  },[completedStepsByMs,completedIds,bookmarksByMs,guildId,effectiveAltPseudo,setLoading,blockedSeqIds,allCompletedSeqIds,milestones,dungeonsState.states,dungeonsState.refresh,resourceChecks,scheduleLiveRefresh]);
  // Auto-validation : la référence porte toujours la dernière version du handler.
  useEffect(()=>{
    autoValidateQuestRef.current=(ms,seqId,doneKeys)=>{void handleToggleSequence(ms,seqId,doneKeys);};
  },[handleToggleSequence]);
  const handleToggle=useCallback(async(ms:Milestone)=>{
    const was=completedIds.has(ms.id);
    const contentSeqs=(ms.sequences||[]).filter((s:any)=>!isInfoSequence(s));
    const scope=contentSeqs.map((s:any)=>s.id);
    // Une étape à choix ne coche qu'UNE variante (déjà cochée si possible) : le
    // serveur applique la même réduction, l'écho optimiste ne doit pas montrer les
    // trois lignes validées.
    const checked=was?[]:choiceRepresentatives(contentSeqs,scope,new Set());
    const checkedSet=new Set(checked);
    const resourceBefore=resourceChecks;
    const resourceSeqs=was?contentSeqs:contentSeqs.filter((s:any)=>checkedSet.has(s.id));
    setResourceChecks(resourceSeqs.reduce((acc:Set<string>,s:any)=>applyQuestResourceChecks(acc,s.activityTags,!was),resourceChecks));
    setCompletedIds(prev=>{const n=new Set(prev);was?n.delete(ms.id):n.add(ms.id);return n;});
    setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,new Set(checked));return n;});
    const prevSteps=new Set(completedStepsByMs.get(ms.id)||[]);
    setLoading(ms.id,true);
    try{
      const res=await toggleMilestoneProgress(guildId,ms.id,!was,effectiveAltPseudo,scope);
      if(!(res as any).success){
        setResourceChecks(resourceBefore);
        setCompletedIds(prev=>{const n=new Set(prev);was?n.add(ms.id):n.delete(ms.id);return n;});
        setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,prevSteps);return n;});
        toast.error((res as any)?.error || "Erreur");
      }else{
        if(!was){
          const isChapterEnd=lastMsOfChapterIds.has(ms.id);
          if(isChapterEnd)setCelebrate({msId:ms.id,title:`Chapitre ${ms.chapter} terminé ✓`,tint:"#56d4ad"});
          if(bookmarksByMs.get(ms.id)){
            setBookmarksByMs(prev=>{const n=new Map(prev);n.delete(ms.id);return n;});
            setRushBookmark(guildId,ms.id,null,effectiveAltPseudo).catch(()=>{});
          }
        }
        toast.success(was?"Décochée":"✅ Bloc validé !",{duration:1500});
        scheduleLiveRefresh();
        void dungeonsState.refresh();
      }
    }catch{
      setResourceChecks(resourceBefore);
      setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,prevSteps);return n;});
      setCompletedIds(prev=>{const n=new Set(prev);was?n.add(ms.id):n.delete(ms.id);return n;});
      toast.error("Erreur réseau");
    }finally{setLoading(ms.id,false);}
  },[completedIds,bookmarksByMs,guildId,effectiveAltPseudo,setLoading,resourceChecks,scheduleLiveRefresh,dungeonsState.refresh,completedStepsByMs]);
  const handleReset=useCallback(async(ms:Milestone)=>{setCompletedIds(prev=>{const n=new Set(prev);n.delete(ms.id);return n;});setCompletedStepsByMs(prev=>{const n=new Map(prev);n.set(ms.id,new Set);return n;});setLoading(ms.id,true);try{const res=await resetMilestoneProgress(guildId,ms.id,effectiveAltPseudo);if(!res.success){setCompletedIds(prev=>new Set([...prev,ms.id]));toast.error("error" in res?res.error:"Erreur reset");return;}toast.success("Réinitialisée");scheduleLiveRefresh();void dungeonsState.refresh();}catch{setCompletedIds(prev=>new Set([...prev,ms.id]));toast.error("Erreur reset");}finally{setLoading(ms.id,false);}},[guildId,effectiveAltPseudo,setLoading,scheduleLiveRefresh,dungeonsState.refresh]);

  // ─── Bookmark par séquence ─────────────────────────────────────────────
  // 1 max par bloc : bookmarker une quête remplace le repère du même bloc
  const handleBookmarkSequence = useCallback(async (seqId: string, ms: Milestone) => {
    const wasBookmarked = bookmarksByMs.get(ms.id) === seqId;
    // 🚫 Refuser de poser un repère sur une quête bloquée par un prérequis non terminé
    if (!wasBookmarked && blockedSeqIds.has(seqId)) {
      toast.warning("Prérequis non terminé — impossible de poser votre repère sur cette quête.");
      return;
    }
    // 🚫 Soit validée, soit repère : refuser un repère sur une quête déjà validée.
    if (!wasBookmarked && completedStepsByMs.get(ms.id)?.has(seqId)) {
      toast.info("Cette quête est déjà validée — impossible d'y poser un repère.");
      return;
    }
    setBookmarksByMs(prev => {
      const next = new Map(prev);
      if (wasBookmarked) next.delete(ms.id);
      else next.set(ms.id, seqId);
      return next;
    });
    bookmarkTouchedThisSession.current = true;
    try { await setRushBookmark(guildId, ms.id, wasBookmarked ? null : seqId, effectiveAltPseudo); } catch {}
  }, [bookmarksByMs, guildId, blockedSeqIds, completedStepsByMs, effectiveAltPseudo]);
  if(guide.isUnderConstruction)return<div className="flex flex-col items-center justify-center min-h-[400px] gap-6 p-8"><motion.div animate={reduceMotion ? undefined : {rotate:[0,-5,5,-5,0]}} transition={reduceMotion ? undefined : {repeat:Infinity,duration:3}} className="p-5 rounded-[6px] bg-warning/10 border border-warning/20"><Construction className="w-12 h-12 text-warning"/></motion.div><div><h2 className="text-2xl font-semibold text-foreground mb-2">En construction 🚧</h2><p className="text-muted-foreground text-sm">Le staff prépare ce guide. Reviens bientôt !</p></div></div>;
  const handleScrollToPrereq = useCallback((seqName: string, targetSeqId?: string | null) => {
    // Résolution par la SOURCE UNIQUE (`resolvePrereqTarget`) : **id** d'abord (la puce
    // le connaît déjà : `getPrereqRefs` le renvoie), puis libellé — nom EXACT, nom partiel.
    // Un id fourni mais introuvable renvoie `null` (fail-closed, on ne devine pas).
    if (focusedToastIdRef.current !== null) {
      toast.dismiss(focusedToastIdRef.current);
      focusedToastIdRef.current = null;
    }
    const foundId = targetSeqId || resolvePrereqTarget(seqName, milestones as any)?.seqId || null;
    if (!foundId) {
      focusedToastIdRef.current = toast.error("Quête cible introuvable dans ce guide");
      return;
    }
    const targetSeq = milestones
      .flatMap((m) => m.sequences ?? [])
      .find((s) => s.id === foundId);
    const targetName = targetSeq?.subGuideName || targetSeq?.subGuideRef || seqName;
    focusedSeqNameRef.current = targetName;
    setFocusedSeqId(foundId);
    // Le prérequis peut vivre dans un AUTRE bloc : on ouvre sa page d'abord,
    // sinon le scroll chercherait un nœud qui n'est pas dans le DOM (mode paginé).
    ensureMsFor(seqToMs.get(foundId));
    let attempts = 0;
    const maxAttempts = 10;
    const tryScroll = () => {
      const el = findFocusNode(foundId, targetName);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        setTimeout(() => {
          el.classList.remove("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        }, TARGET_HIGHLIGHT_MS);
        // La même cible recliquée doit pouvoir rejouer le saut.
        setTimeout(() => {
          setFocusedSeqId((current) => (current === foundId ? null : current));
        }, TARGET_HIGHLIGHT_MS + 300);
      } else if (attempts < maxAttempts) {
        attempts++;
        setTimeout(tryScroll, 200 + attempts * 100);
      }
    };
    setTimeout(tryScroll, 300);
  }, [milestones, ensureMsFor, seqToMs, toast]);
  // Le saut vers un prerequis doit ATTERRIR : on scrolle des que la ligne existe, y
  // compris apres le changement de page (le bloc cible peut se monter tardivement).
  // Fallback par NOM puis par BLOC : un id non rendu (variante repliée, page en cours
  // de montage) ne doit pas produire un toast alors que la quête est visible.
  React.useEffect(() => {
    if (!focusedSeqId) return;
    let alive = true;
    let attempts = 0;
    const tryScroll = () => {
      if (!alive) return;
      const el = findFocusNode(focusedSeqId, focusedSeqNameRef.current);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (attempts < 20) {
        attempts++;
        setTimeout(tryScroll, 150);
        return;
      }
      const msId = seqToMs.get(focusedSeqId);
      const block = msId ? document.querySelector<HTMLElement>(`[data-ms-id="${msId}"]`) : null;
      if (block) {
        block.scrollIntoView({ behavior: "smooth", block: "center" });
        setFocusedSeqId((current) => (current === focusedSeqId ? null : current));
        return;
      }
      if (focusedToastIdRef.current !== null) toast.dismiss(focusedToastIdRef.current);
      focusedToastIdRef.current = toast.error("Quête cible introuvable dans ce guide");
      setFocusedSeqId((current) => (current === focusedSeqId ? null : current));
    };
    tryScroll();
    return () => { alive = false; };
  }, [focusedSeqId, seqToMs, toast]);
  const helpStorageKey = `rush-contextual-help:${guide.id}`;
  const [contextualHelpEnabled, setContextualHelpEnabled] = useState(false);
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stored = localStorage.getItem(helpStorageKey);
      if (stored === null) {
        setContextualHelpEnabled(true);
        localStorage.setItem(helpStorageKey, 'true');
      } else {
        setContextualHelpEnabled(stored === 'true');
      }
    }
  }, [helpStorageKey]);
  const toggleContextualHelp = useCallback(() => {
    setContextualHelpEnabled(prev => {
      const next = !prev;
      localStorage.setItem(helpStorageKey, next ? 'true' : 'false');
      return next;
    });
  }, [helpStorageKey]);

  // ─── Verrou d'une séquence : une seule règle, partagée avec la carte et le serveur ──
  const isActuallyBlocked = useCallback(
    (seq: Sequence): boolean =>
      isSequenceBlockedByPrereqs(seq as any, allCompletedSeqIds, milestones as any),
    [milestones, allCompletedSeqIds]
  );

  // ─── Computed active/next sequences ─────────────────────────────────────
  const findNextActionableSequence = useCallback(() => {
    // First non-completed, non-blocked sequence (le repère par bloc ne force plus l'« active »)
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      for (const seq of ms.sequences) {
        if (isInfoSequence(seq)) continue;
        if (!allCompletedSeqIds.has(seq.id) && !isActuallyBlocked(seq)) {
          return { milestone: ms, sequence: seq };
        }
      }
    }
    return null;
  }, [milestones, allCompletedSeqIds, isActuallyBlocked]);

  const findNextSequenceAfter = useCallback((currentMsId: string, currentSeqId: string) => {
    let foundCurrent = false;
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      for (const seq of ms.sequences) {
        if (isInfoSequence(seq)) continue;
        if (!foundCurrent) {
          if (ms.id === currentMsId && seq.id === currentSeqId) {
            foundCurrent = true;
          }
          continue;
        }
        if (!allCompletedSeqIds.has(seq.id) && !isActuallyBlocked(seq)) {
          return { milestone: ms, sequence: seq };
        }
      }
    }
    return null;
  }, [milestones, allCompletedSeqIds, isActuallyBlocked]);

  const actionableSeq = useMemo(() => findNextActionableSequence(), [findNextActionableSequence]);
  const activeSeqId = actionableSeq?.sequence.id || null;
  const activeMsId = actionableSeq?.milestone.id || null;
  const nextSeq = useMemo(() => {
    if (!activeSeqId || !activeMsId) return null;
    return findNextSequenceAfter(activeMsId, activeSeqId);
  }, [activeMsId, activeSeqId, findNextSequenceAfter]);
  const nextSeqId = nextSeq?.sequence.id || null;

  // ─── Repère « principal » : repère du bloc ACTIF, sinon 1er repère du guide ─
  const primaryBookmark = useMemo(() => {
    if (activeMsId && bookmarksByMs.has(activeMsId)) {
      return { msId: activeMsId, seqId: bookmarksByMs.get(activeMsId)! };
    }
    for (const ms of milestones) {
      const seqId = bookmarksByMs.get(ms.id);
      if (seqId) return { msId: ms.id, seqId };
    }
    return null;
  }, [bookmarksByMs, activeMsId, milestones]);
  const effectiveBookmarkSeqId = primaryBookmark?.seqId || null;
  const bookmarkedMsId = primaryBookmark?.msId || null;
  // Séries d'alignement (« Ali 12 », « Rang 2 ») : un seul calcul pour toute la page.
  const alignmentSeries = React.useMemo(() => buildAlignmentSeries(milestones), [milestones]);
  // Tous les repères encore valides : avec 2+, « Reprendre » ouvre le sélecteur
  // au lieu de choisir arbitrairement le repère du bloc actif / le premier.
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

  // ─── Temps réel (Phase 1) : useGuidePresence (même hook que Ganymède) ───────
  const allBookmarks = useMemo(
    () => Array.from(bookmarksByMs, ([milestoneId, sequenceId]) => ({ milestoneId, sequenceId })),
    [bookmarksByMs]
  );
  const guideLive = useGuidePresence({
    guildId,
    guideSlug: guide.slug,
    // Mesure du 25/11 : un membre sans repère n'émettait aucun heartbeat → « 0 en ligne »
    // alors qu'il était sur le guide. Le heartbeat suit le repère s'il existe, sinon le
    // premier bloc de contenu : la présence dit « sur le guide », pas « sur un bloc ».
    milestoneId:
      bookmarkedMsId ??
      milestones.find((ms) => !isRushNonQuestBlock(ms.type))?.id ??
      milestones[0]?.id ??
      null,
    bookmarkMilestoneId: bookmarkedMsId ?? null,
    bookmarkSequenceId: effectiveBookmarkSeqId ?? null,
    bookmarks: allBookmarks,
    userName: effectiveAltPseudo || currentUserProfile?.pseudoDofus || selectedCharacter,
    characterSlot: effectiveAltPseudo ?? "PRINCIPAL",
    surface: "dashboard",
    dofusClass: selectedMuleSlot?.classe || currentUserProfile?.dofusClass || null,
  });

  // Un event de progression (autre membre) rafraîchit la fiche Dofus et le bandeau :
  // même chemin que la validation locale, un seul rendu serveur débouncé.
  React.useEffect(() => {
    const last = guideLive.events[guideLive.events.length - 1];
    if (!last) return;
    if (
      last.type === "step:validated" ||
      last.type === "step:validated:batch" ||
      last.type === "milestone:completed"
    ) {
      scheduleLiveRefresh();
    }
  }, [guideLive.events, scheduleLiveRefresh]);

  // ─── Présence HONNÊTE ────────────────────────────────────────────────────────
  // « En ligne » = connecté au WebSocket à l'instant T. Un membre de la base qui a touché
  // le guide hier n'est PAS en ligne : il est « hors ligne », avec sa dernière position
  // connue. Avant, dès que le WS était inactif, le repli affichait ces membres comme
  // « N en ligne » — l'écran mentait (retour user 08/10/2026).
  // `guildProgress` est typé `GuildMemberProgress[]`, qui ne porte NI l'alignement NI la
  // progression lue (le serveur les ajoute) : ces deux mémoïsations lisent donc leurs lignes
  // en `any`, comme le bloc d'origine — deux cast locaux au lieu de cinq annotations.
  const alignmentByProfile = useMemo(() => {
    const rows: any[] = guildProgress || [];
    const map = new Map<string, { alignment: string | null; alignmentLevel: number | null; alignmentOrder: string | null }>();
    const best = new Map<string, number>();
    rows.forEach((p) => {
      const score = (p.currentStep ? 2 : 0) + Math.min((p.completedSteps || []).length, 5);
      if ((best.get(p.profileId) ?? -1) >= score) return;
      best.set(p.profileId, score);
      map.set(p.profileId, {
        alignment: p.alignment ?? null,
        alignmentLevel: p.alignmentLevel ?? null,
        alignmentOrder: p.alignmentOrder ?? null,
      });
    });
    return map;
  }, [guildProgress]);

  /** Progression par profil et par bloc : `3/8 quêtes` affiché à côté de la position. */
  const blockProgressByProfile = useMemo(() => {
    const rows: any[] = guildProgress || [];
    const nonInfoByMs = new Map<string, Sequence[]>();
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      const nonInfo = (ms.sequences || []).filter((s: any) => !isInfoSequence(s));
      if (nonInfo.length > 0) nonInfoByMs.set(ms.id, nonInfo);
    }
    const map = new Map<string, Map<string, { done: number; total: number }>>();
    for (const p of rows) {
      const nonInfo = nonInfoByMs.get(p.milestoneId);
      if (!nonInfo) continue;
      const completed = new Set<string>(
        (Array.isArray(p.completedSteps) ? p.completedSteps : []).map((raw: any) => {
          const value = String(raw);
          return value.startsWith("seq:") ? value.slice(4) : value;
        })
      );
      const counts = stepCounts(nonInfo, completed);
      if (counts.total <= 0) continue;
      let byMs = map.get(p.profileId);
      if (!byMs) {
        byMs = new Map();
        map.set(p.profileId, byMs);
      }
      byMs.set(p.milestoneId, counts);
    }
    return map;
  }, [guildProgress, milestones]);

  /** Connectés À L'INSTANT (WebSocket) — vide tant que la connexion n'est pas établie. */
  const liveMembers = useMemo(() => {
    if (guideLive.connectionStatus !== "connected") return [];
    const viewerSlot = effectiveAltPseudo ?? "PRINCIPAL";
    return guideLive.presence.map((m) => {
      const a = alignmentByProfile.get(m.profileId);
      const bookmarkMilestoneId = m.bookmarkMilestoneId ?? null;
      const bookmarkSequenceId = m.bookmarkSequenceId ?? null;
      const presenceBookmarks =
        Array.isArray(m.bookmarks) && m.bookmarks.length > 0
          ? m.bookmarks.map((bookmark) => {
              const progress = blockProgressByProfile
                .get(m.profileId)
                ?.get(bookmark.milestoneId);
              return {
                milestoneId: bookmark.milestoneId,
                sequenceId: bookmark.sequenceId,
                doneSteps: progress?.done,
                totalSteps: progress?.total,
              };
            })
          : null;
      const sequenceMilestone = bookmarkSequenceId
        ? milestones.find((ms) => (ms.sequences || []).some((s: any) => s.id === bookmarkSequenceId)) ?? null
        : null;
      const progressBlockId = sequenceMilestone?.id ?? bookmarkMilestoneId ?? null;
      const progress = progressBlockId
        ? blockProgressByProfile.get(m.profileId)?.get(progressBlockId) ?? null
        : null;
      const location = describeRushLiveLocation({
        milestones,
        bookmarkMilestoneId,
        bookmarkSequenceId,
        bookmarks: presenceBookmarks,
        milestoneId: m.milestoneId,
        context: "live",
        doneSteps: progress?.done,
        totalSteps: progress?.total,
      });
      return {
        profileId: m.profileId,
        userName: m.userName,
        userAvatar: m.userAvatar,
        milestoneId: m.milestoneId,
        characterSlot: m.characterSlot ?? "PRINCIPAL",
        surfaces: m.surfaces ?? [],
        dofusClass: m.dofusClass ?? null,
        location,
        isViewer:
          !!currentProfileId &&
          m.profileId === currentProfileId &&
          (m.characterSlot ?? "PRINCIPAL") === viewerSlot,
        alignment: a?.alignment ?? null,
        alignmentLevel: a?.alignmentLevel ?? null,
        alignmentOrder: a?.alignmentOrder ?? null,
      };
    });
  }, [guideLive.connectionStatus, guideLive.presence, alignmentByProfile, milestones, currentProfileId, effectiveAltPseudo, blockProgressByProfile]);

  /** Libellé de compte (pseudo principal) pour regrouper plusieurs mules sous un seul joueur. */
  const ownerNameByProfile = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of (guildProgress || []) as any[]) {
      const profileId = String(row?.profileId || "");
      const ownerName = String(row?.userName || "").trim();
      if (profileId && ownerName && !map.has(profileId)) map.set(profileId, ownerName);
    }
    return map;
  }, [guildProgress]);

  /** Rush Live : une entrée par COMPTE (les mules restent dans le détail). */
  const liveAccounts = useMemo(
    () => groupRushLiveAccounts(liveMembers, { ownerLabelByProfile: ownerNameByProfile }),
    [liveMembers, ownerNameByProfile]
  );

  /** Dernière position CONNUE (progression en base) — des membres hors ligne, dits comme tels. */
  const offlineMembers = useMemo(() => {
    const rows: any[] = guildProgress || [];
    // Hors ligne : **une ligne par compte**, pas une par mule. Les personnages en
    // ligne sont listés individuellement dans le groupe du dessus ; les mules hors
    // ligne ne doivent pas tripler la liste (retour user du 26/11/2026).
    const liveIds = new Set(liveMembers.map((m) => m.profileId));
    const scoreOf = (p: any) =>
      (p.currentStep ? 10 : 0) +
      (p.isCompleted ? 3 : 0) +
      Math.min(Array.isArray(p.completedSteps) ? p.completedSteps.length : 0, 5);
    const rowsByProfile = new Map<string, any[]>();
    for (const p of rows) {
      if (liveIds.has(p.profileId)) continue;
      const list = rowsByProfile.get(p.profileId) ?? [];
      list.push(p);
      rowsByProfile.set(p.profileId, list);
    }
    return Array.from(rowsByProfile.entries()).map(([profileId, profileRows]) => {
      const p = profileRows.reduce(
        (best, row) => (scoreOf(row) > scoreOf(best) ? row : best),
        profileRows[0]
      );
      // Un compte peut avoir posé plusieurs repères (un par bloc, voire via ses mules) :
      // on les rassemble au lieu d'en garder un seul choisi au hasard.
      const bookmarkInputs: Array<{
        milestoneId: string;
        sequenceId: string;
        doneSteps?: number;
        totalSteps?: number;
      }> = [];
      const seenBookmarks = new Set<string>();
      for (const row of profileRows) {
        const rawStep = row.currentStep ? String(row.currentStep) : null;
        if (!rawStep) continue;
        const sequenceId = rawStep.startsWith("seq:") ? rawStep.slice(4) : rawStep;
        const sequenceMilestone = milestones.find((ms) =>
          (ms.sequences || []).some((s: any) => s.id === sequenceId)
        ) ?? null;
        const milestoneId = sequenceMilestone?.id ?? row.milestoneId ?? null;
        if (!milestoneId) continue;
        const key = `${milestoneId}::${sequenceId}`;
        if (seenBookmarks.has(key)) continue;
        seenBookmarks.add(key);
        const progress = blockProgressByProfile.get(profileId)?.get(milestoneId);
        bookmarkInputs.push({
          milestoneId,
          sequenceId,
          doneSteps: progress?.done,
          totalSteps: progress?.total,
        });
      }
      const firstBookmark = bookmarkInputs[0] ?? null;
      const location = describeRushLiveLocation({
        milestones,
        bookmarkMilestoneId: firstBookmark?.milestoneId ?? null,
        bookmarkSequenceId: firstBookmark?.sequenceId ?? null,
        bookmarks: bookmarkInputs.length > 0 ? bookmarkInputs : null,
        milestoneId: p.milestoneId ?? null,
        context: "offline",
        doneSteps: firstBookmark?.doneSteps,
        totalSteps: firstBookmark?.totalSteps,
      });
      const a = alignmentByProfile.get(profileId);
      return {
        profileId,
        userName: p.userName,
        userAvatar: p.userAvatar,
        dofusClass: p.dofusClass ?? null,
        milestoneId: p.milestoneId,
        location,
        isViewer: !!currentProfileId && profileId === currentProfileId,
        alignment: a?.alignment ?? null,
        alignmentLevel: a?.alignmentLevel ?? null,
        alignmentOrder: a?.alignmentOrder ?? null,
      };
    });
  }, [guildProgress, liveMembers, alignmentByProfile, milestones, currentProfileId, blockProgressByProfile]);

  // « Reprendre ? » : 1 popup par session et par jalon repéré — uniquement si le
  // repère existait déjà à l'arrivée sur la page (retour), jamais après l'avoir posé.
  useEffect(()=>{if(!bookmarkedMsId||continueShownThisSession.current||bookmarkTouchedThisSession.current){setContinueModalOpen(false);return;}const k=`rush-continue-${guide.id}-${bookmarkedMsId}`;if(!localStorage.getItem(k)){continueShownThisSession.current=true;const t=setTimeout(()=>setContinueModalOpen(true),1200);return()=>clearTimeout(t);}},[guide.id,bookmarkedMsId]);
  useEffect(()=>{if(!bookmarkedMsId)setContinueModalOpen(false);},[bookmarkedMsId]);

  // ─── Scroll / resume helpers ────────────────────────────────────────────
  const scrollToSequence = useCallback((seqId: string) => {
    handleFocusSequence(seqId);
    // Même logique que les prérequis : on ouvre la page du bloc de la cible si elle
    // n'est pas sur la page courante (repère d'un autre bloc, « Reprendre », reprise live).
    ensureMsFor(seqToMs.get(seqId));
    let attempts = 0;
    const maxAttempts = 10;
    const tryScroll = () => {
      const el = document.querySelector(`[data-seq-id="${seqId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        setTimeout(() => {
          el.classList.remove("ring-2", "ring-success", "ring-offset-2", "ring-offset-background");
        }, TARGET_HIGHLIGHT_MS);
      } else if (attempts < maxAttempts) {
        attempts++;
        setTimeout(tryScroll, 200 + attempts * 100);
      }
    };
    setTimeout(tryScroll, 300);
  }, [handleFocusSequence, ensureMsFor, seqToMs]);

  const handleLiveGoToSequence = useCallback((sequenceId: string) => {
    setRushLiveModalOpen(false);
    scrollToSequence(sequenceId);
  }, [scrollToSequence]);

  const scrollToActive = useCallback(() => {
    if (activeSeqId) scrollToSequence(activeSeqId);
  }, [activeSeqId, scrollToSequence]);

  const scrollToTop = useCallback(() => {
    const scrollEl = document.querySelector<HTMLElement>('[data-scroll-container]');
    if (scrollEl) scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
    else window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
  }, []);

  // Le pager ne remonte QUE le guide : « Suiv. » doit laisser le sommaire et le pager à
  // l'écran, pas revenir au titre « Rush Sylvestre » (retour user du 12/11/2026).
  const scrollToGuideTop = useCallback(() => {
    const el = document.getElementById("guide-blocs");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    else scrollToTop();
  }, [scrollToTop]);

  const scrollToBottom = useCallback(() => {
    const scrollEl = document.querySelector<HTMLElement>('[data-scroll-container]');
    if (scrollEl) scrollEl.scrollTo({ top: scrollEl.scrollHeight, behavior: 'smooth' });
    else window.scrollTo({ top: document.documentElement.scrollHeight, left: 0, behavior: 'smooth' });
  }, []);

  // ─── Search state ───────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  /**
   * La frappe reste immédiate dans le champ ; le filtrage lit une valeur différée.
   * Mesure du 26/11/2026 : chaque touche normalisait et rescannait tous les champs
   * de toutes les quêtes (nom, tips, note, donjons, tags), ce qui rendait la
   * recherche pâteuse sur un guide de 400+ quêtes.
   */
  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Un saut ciblé (fiche Dofus, Progression Donjons) doit toujours atterrir : on lève
  // les filtres qui pourraient masquer la quête avant de changer de page et scroller.
  const revealSequence = useCallback((seqId: string) => {
    setSearchQuery("");
    setHideDone(false);
    setDofusFilter(null);
    setDofusFilterMilestoneIds(null);
    scrollToSequence(seqId);
  }, [scrollToSequence]);

  // resumeRush priorité : plusieurs repères ⇒ sélecteur ; sinon 1) repère 2) activeSeqId 3) toast
  const resumeRush = useCallback(() => {
    if (searchQuery) setSearchQuery("");
    if (resumeBookmarkChoices.length > 1) {
      setContinueModalOpen(true);
      return;
    }
    if (effectiveBookmarkSeqId) {
      scrollToSequence(effectiveBookmarkSeqId);
    } else if (activeSeqId) {
      scrollToSequence(activeSeqId);
    } else {
      toast("Aucune étape à reprendre", { duration: 2000 });
    }
  }, [resumeBookmarkChoices.length, effectiveBookmarkSeqId, activeSeqId, scrollToSequence, searchQuery]);
  const normalizeSearch = useCallback((s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim(), []);

  // Index construit UNE fois par guide : la frappe ne relit plus ni ne normalise
  // chaque champ à chaque touche (même correction que l'overlay).
  const searchIndex = useMemo(() => {
    const out: { seqId: string; haystack: string }[] = [];
    for (const ms of milestones) {
      if (isRushNonQuestBlock(ms.type)) continue;
      for (const seq of ms.sequences) {
        const fields = [
          seq.subGuideName, seq.subGuideRef, seq.tips, seq.note,
          seq.dungeon?.name, seq.dungeon?.bossName,
          ...(seq.dungeons || []).flatMap(d => [d.name, d.bossName]),
          ...(seq.activityTags || []).flatMap(t => [t.name, t.type])
        ];
        out.push({
          seqId: seq.id,
          haystack: fields.filter((f): f is string => !!f).map(normalizeSearch).join("\n"),
        });
      }
    }
    return out;
  }, [milestones, normalizeSearch]);

  const searchResults = useMemo(() => {
    if (!deferredSearchQuery.trim()) return null;
    const q = normalizeSearch(deferredSearchQuery);
    const matchingSeqIds = new Set<string>();
    for (const entry of searchIndex) {
      if (entry.haystack.includes(q)) matchingSeqIds.add(entry.seqId);
    }
    return matchingSeqIds;
  }, [deferredSearchQuery, searchIndex, normalizeSearch]);

  // ─── Page courante (pagination par bloc) ────────────────────────────────────
  // Défaut : le bloc du repère « Je suis ici », sinon le premier bloc non terminé — on
  // ouvre le guide là où le joueur en est, pas au bloc 1. Recherche et filtre Dofus
  // montrent TOUT le guide (sinon on cacherait des résultats) ; le pager s'efface alors.
  const defaultMsId =
    (bookmarkedMsId && blockNumbers.has(bookmarkedMsId) ? bookmarkedMsId : null) ??
    milestones.find((m) => blockNumbers.has(m.id) && !completedIds.has(m.id))?.id ??
    null;
  const currentMsId = selectedMsId ?? defaultMsId ?? blockPages[0]?.msId ?? null;
  const pageIndex =
    pageIdx != null && blockPages[pageIdx]
      ? pageIdx
      : Math.max(0, blockPages.findIndex((p) => p.msId === currentMsId));
  const currentPage = blockPages[pageIndex] ?? blockPages[0] ?? null;
  const showEveryBlock = !!searchResults || !!dofusFilter;

  // ─── Bloc de la DA « Gouache Wakfu » (E3) ───────────────────────────────────
  // EXACTEMENT la règle de l'overlay et du guide public (`resolveRushDaTheme`) :
  // bloc nommé d'abord, puis héritage en remontant la liste. Une seule vérité pour
  // les trois surfaces — c'est la parité, pas une copie.
  const daTheme = useMemo(
    () =>
      resolveRushDaTheme(
        milestones as any,
        showEveryBlock ? null : currentPage?.msId ?? null
      ),
    [milestones, showEveryBlock, currentPage]
  );

  // Thème exposé aux modales : Radix les porte dans `document.body`, hors de la
  // coque `data-da`. Le fournisseur leur rend la MÊME vérité (thème, bloc, accent
  // libre) sans prop-drilling — `daScopeProps` la transforme en attributs.
  const daThemeValue = useMemo(
    () => ({ theme: "dark" as const, block: daTheme.block, accent: daTheme.accent }),
    [daTheme.block, daTheme.accent]
  );
  const daScope = daScopeProps(daThemeValue);
  const visibleItems = showEveryBlock ? timelineItems : (currentPage?.items ?? timelineItems);
  const goToPage = (idx: number) => {
    const page = blockPages[idx];
    if (!page) return;
    setPageIdx(idx);
    if (page.msId) setSelectedMsId(page.msId);
    scrollToGuideTop();
  };
  const goToMs = (id: string) => {
    const idx = blockPages.findIndex((p) => p.msId === id);
    if (idx >= 0) goToPage(idx);
  };


  const profileAlignment = React.useMemo(
    () => ({ camp: normalizeAlignmentCamp(resolvedCharacterInfo.alignment), orderId: resolvedCharacterInfo.alignmentOrder ?? null }),
    [resolvedCharacterInfo.alignment, resolvedCharacterInfo.alignmentOrder]
  );

  return(<><OpenOcreCtx.Provider value={openOcre}><ResourceChecksCtx.Provider value={resourceChecks}><OnToggleResourceCheckCtx.Provider value={handleToggleResourceCheck}><GuildIdCtx.Provider value={guildId}><RushDungeonActionsCtx.Provider value={dungeonActionsValue}><ContextualHelpCtx.Provider value={contextualHelpEnabled}><ActiveSeqIdCtx.Provider value={activeSeqId}><NextSeqIdCtx.Provider value={nextSeqId}><BookmarkedSeqCtx.Provider value={bookmarksByMs}><OnBookmarkSeqCtx.Provider value={handleBookmarkSequence}><QuestCharactersCtx.Provider value={questCharacters}><CapturedMonsterNamesCtx.Provider value={capturedMonsterNamesMemo}><CapturedMonsterCtx.Provider value={capturedMonsterSet}><AllMilestonesCtx.Provider value={milestones}><AlignmentSeriesCtx.Provider value={alignmentSeries}><ProfileAlignmentCtx.Provider value={profileAlignment}><AllCompletedSeqIdsCtx.Provider value={allCompletedSeqIds}><ScrollToPrereqCtx.Provider value={handleScrollToPrereq}><style>{`footer,.site-footer,.app-footer,nav[class*="footer"]{display:none!important}`}</style>
  {/* ══ COQUE DU GUIDE — les mêmes attributs que le guide public (E2) ══
      `data-da` + `data-theme` + `data-block` (bloc courant, règle PARTAGÉE
      `resolveRushDaTheme`) et `data-quality="high"` : le guide plein écran
      autorise le grain et les bords tremblés (coupés dans la PiP).
      ⚠️ On ne pose PAS `.da-guide` : elle porte son propre `padding-inline` et
      son fond plein cadre, or le guide interne vit DANS la coque du dashboard,
      qui a déjà ses gouttières (mesure : 48 + 24 px par côté à 1 440). Les
      jetons `--da-*` passent quand même (`[data-da].rush-guide` dans
      `globals.css`), c'est tout ce dont les composants ont besoin. */}
  <DaThemeProvider value={daThemeValue}>
  <div
    data-da="wakfu"
    data-theme="dark"
    data-block={daTheme.block}
    data-quality="high"
    className="rush-guide da-grain flex flex-col gap-5"
    style={daTheme.accent ? ({ "--da-acc": daTheme.accent } as React.CSSProperties) : undefined}
  >
    {/* Braises d'ambiance teintées au Dofus actif (désactivable via Options) */}
    <GuideParticles active={rushParticlesHydrated && rushParticlesEnabled} colors={particlePalette} haloColor={ambientDofusColor} />
    <div className="relative overflow-hidden rounded-[6px] p-5 sm:p-6 border border-border bg-surface">
      <div className="relative flex flex-col gap-5">
        {/* Top Header Navigation & Meta Actions */}
        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-border pb-4">
          <Link
            href={`/dashboard/${guildId}/quetes-dofus`}
            className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-[4px] border border-border hover:border-foreground/20 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors group"
          >
            <ChevronLeft className="w-4 h-4 text-success group-hover:-translate-x-0.5 transition-transform" />
            <span>Quêtes Dofus</span>
          </Link>

          <div className="flex items-center gap-2 flex-wrap">
            <ContextualHelp label="Aide Rush Sylvestre">
              <p className="font-bold text-success mb-1">📖 Guide Rush Sylvestre</p>
              <p>Ce module interactif vous permet de suivre votre timeline pas à pas. Cliquez sur le bouton <strong className="text-warning">JE SUIS ICI</strong> pour poser votre repère de reprise visible par vos coéquipiers de guilde.</p>
            </ContextualHelp>

            <QuestFeedbackButton
              guildId={guildId}
              sourcePage={`guide:${guide.slug}`}
              targetSlug={guide.slug}
              context={actionableSeq ? `Chapitre ${actionableSeq.milestone.chapter} · ${actionableSeq.sequence.subGuideName || actionableSeq.sequence.subGuideRef || actionableSeq.milestone.title}` : undefined}
              compact
              iconOnly
              className="px-2.5 py-1.5 rounded-[4px] border border-border bg-surface hover:bg-elevated hover:border-success/40 text-muted-foreground hover:text-foreground transition-all shadow-sm"
            />

            <button
              type="button"
              onClick={() => setResourcesModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-border text-xs font-medium text-muted-foreground transition-colors hover:text-foreground hover:border-foreground/20"
              title="Ressources à prévoir — le calcul suit les quêtes validées et vos coches manuelles"
              aria-label="Ouvrir les ressources à prévoir"
            >
              {/* Picto RÉEL du jeu, source unique partagée avec l'overlay et le guide
                  public (`RUSH_RESOURCES_PICTO`) — le carré Lucide `Package` était un
                  placeholder qui faisait diverger les trois surfaces. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={RUSH_RESOURCES_PICTO} alt="" loading="lazy" className="w-3.5 h-3.5 object-contain" />
              Ressources à prévoir
              <span className="font-mono tabular-nums text-[11px] text-muted-foreground">
                {displayedResourcesRemaining.filter((r) => !resourceChecks.has(r.key)).length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPenseBeteOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] border border-border text-xs font-medium text-muted-foreground transition-colors hover:text-foreground hover:border-foreground/20"
              title="Pense-bête : choses à savoir / à préparer en amont pour ce rush"
              aria-label="Ouvrir le pense-bête"
            >
              <ClipboardList className="w-3.5 h-3.5 text-muted-foreground" />
              Pense-bête
            </button>

          </div>
        </div>

        <div className="flex items-start justify-between gap-6">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2">
              <span className="h-px w-6 bg-border"/>
              <span className="text-[11px] font-mono text-muted-foreground">Guide Rush — Timeline</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-serif font-semibold tracking-tight text-foreground leading-tight">{guide.name}</h1>
            {guide.description&&<p className="text-sm text-muted-foreground mt-2 max-w-2xl leading-relaxed">{guide.description}</p>}

          </div>
          {/* Asset du jeu posé NU : la couleur vient de l'image, jamais d'un fond ou d'un halo. */}
          <img src="/module-dofus/Dofus_Sylvestre.png" alt="" className="w-16 h-16 sm:w-20 sm:h-20 object-contain flex-shrink-0"/>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[4px] border border-border/70 bg-surface/60 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 flex items-center justify-center shrink-0 overflow-hidden">{(()=>{const d=localProfile?.dofusClass?getClass(localProfile.dofusClass):null;return d?<img src={d.icon} alt={d.name} className="w-full h-full object-contain"/>:<span className="text-caption font-semibold text-muted-foreground">?</span>;})()}</div>
            <div className="text-left min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] text-muted-foreground">Personnage actif</p>
                <ContextualHelp label="Aide Personnage">
                  <p className="font-bold text-foreground mb-1">🎭 Personnages & Mules</p>
                  <p>Basculez facilement entre votre personnage principal et vos mules. La validation des étapes et la position de reprise sont sauvegardées séparément par personnage.</p>
                </ContextualHelp>
              </div>
              <div className="flex flex-nowrap items-center gap-1.5 min-w-0 mt-0.5">
                <div className="min-w-0 shrink">
                  {localProfile?.pseudoDofus ? (
                    <CharacterSelectorDropdown selectedCharacter={selectedCharacter} mainPseudo={localProfile.pseudoDofus} mainClass={localProfile?.dofusClass||null} mules={mules||[]} guildId={guildId} onRequestReset={() => setResetModalOpen(true)} />
                  ) : (
                    <Button variant="outline" size="sm" asChild className="text-xs font-medium text-warning hover:border-warning/40 hover:bg-warning/10 hover:text-warning">
                      <Link href={`/dashboard/${guildId}/profile`} title="Le pseudo Dofus se renseigne sur la page Profil">
                        <Pencil />
                        Lier mon pseudo
                        <ExternalLink />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
          <div className="min-w-0">
            <RushMultiControl
              declared={declaredMulti}
              state={multiState}
              activeSlot={effectiveAltPseudo ?? "PRINCIPAL"}
              onSave={handleSaveMulti}
              onSwitch={handleSwitchMulti}
              onClear={handleClearMulti}
              profileHref={`/dashboard/${guildId}/profile`}
            />
          </div>
          <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
          <button type="button" onClick={()=>setGuildAlignmentOpen(true)} aria-label="Voir les alignements de la guilde" title="Voir qui est bontarien ou brâkmarien, par Ordre et par tranche" className="-mx-1.5 flex items-center gap-2.5 min-w-0 rounded-[4px] px-1.5 py-1 text-left cursor-pointer transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50">{(()=>{const{alignment,alignmentOrder}=resolvedCharacterInfo;if(!alignment||alignment==="neutre"){return<><img src="/ordres/neutre.png" alt="" className="w-7 h-7 object-contain shrink-0 opacity-50"/><div className="text-left min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">Alignement</p><p className="text-xs font-bold text-muted-foreground mt-0.5">{!alignment?"Non défini":"Neutre"}</p></div></>;}const ad=getAlignment(alignment);const ords=(ORDERS as unknown as Record<string,any[]>)[alignment.toLowerCase()]||[];const od=alignmentOrder?ords.find((o:any)=>o.id===alignmentOrder):null;const ib=alignment==="bontarien";return<><img src={ad?.icon||"/ordres/neutre.png"} alt="" className="w-7 h-7 object-contain shrink-0"/><div className="text-left min-w-0 flex-1"><p className="text-[11px] text-muted-foreground">{od?"Alignement · Ordre":"Alignement"}</p><div className="flex items-center gap-1.5 mt-0.5 min-w-0"><span className="text-xs font-bold text-foreground truncate">{ad?.name||alignment}</span>{od?<><img src={od.icon} alt="" className="w-3.5 h-3.5 object-contain shrink-0"/><span className={`text-xs font-semibold truncate ${ib?"text-info":"text-danger"}`}>{od.name}</span></>:null}</div></div></>;})()}</button>
          <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Asset Ocre posé NU (plus de tuile teintée sous le picto). */}
            <img src="/assets/icons/ocre.png" alt="Ocre" className="w-7 h-7 object-contain shrink-0" />
            <div className="text-left min-w-0 flex-1">
              <p className="text-[11px] text-muted-foreground">Metamob</p>
              <div className="flex items-center gap-2 mt-0.5">
                {currentUserProfile?.metamobPseudo ? (
                  <button type="button" onClick={() => setOcreModalOpen(true)} className="flex items-center gap-1.5 rounded-[4px] border border-warning/25 bg-warning/[0.06] px-2 py-1 text-xs font-semibold text-warning transition-colors cursor-pointer hover:border-warning/45 hover:bg-warning/15 hover:text-foreground focus-visible:outline-2 focus-visible:outline-warning/50" title="Voir ma collection Ocre (Gardiens & Archis)">
                    {ocreStats
                      ? <><span>Gardiens <span className="font-mono text-foreground">{ocreStats.bosses?.gathered??0}<span className="text-muted-foreground">/{ocreStats.bosses?.total??51}</span></span></span><span className="text-muted-foreground">·</span><span>Archis <span className="font-mono text-foreground">{ocreStats.archis?.gathered??0}<span className="text-muted-foreground">/{ocreStats.archis?.total??286}</span></span></span><ChevronRight className="w-3 h-3 text-warning/60 shrink-0"/></>
                      : <span className="text-caption font-bold text-warning/80">Voir ma collection →</span>
                    }
                  </button>
                ) : (
                  <Button variant="outline" size="sm" onClick={()=>setMetamobLinkOpen(true)} className="text-xs font-medium text-warning hover:border-warning/40 hover:bg-warning/10 hover:text-warning">
                    <img src="/assets/icons/ocre.png" alt="" className="w-4 h-4 object-contain" />
                    Lier Metamob
                  </Button>
                )}
              </div>
            </div>
          </div>
          <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
          <div className="flex items-center gap-2.5 min-w-0 md:ml-auto">
            {/* Asset du jeu posé NU, comme l'Ocre et l'Ordre : plus de tuile teintée. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/assets/dofus/modules/guild.png" alt="" className="w-7 h-7 object-contain shrink-0" />
            <div className="text-left min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] text-muted-foreground">Rush Live</p>
                {guideLive.connectionStatus === "connected" && (
                  <span className="flex items-center gap-1 text-caption font-medium text-success/80">
                    <span className="w-1.5 h-1.5 rounded-full bg-success" /> LIVE
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setRushLiveModalOpen(true)}
                className="-mx-1.5 flex items-center gap-1.5 mt-0.5 min-w-0 rounded-[4px] px-1.5 py-1 cursor-pointer transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
                title="Voir les membres connectés sur le guide"
              >
                {/* Le compte ne s'affiche QUE quand la présence est réellement connue :
                    un « N en ligne » calculé sur la base serait un mensonge. */}
                <span className={`text-xs font-semibold ${guideLive.connectionStatus === "connected" ? "text-success" : "text-muted-foreground"}`}>
                  {guideLive.connectionStatus === "connected"
                    ? `${liveAccounts.accounts.length} en ligne`
                    : "présence indisponible"}
                </span>
                {liveAccounts.accounts.length > 0 && (
                  <span className="flex -space-x-1.5 ml-1">
                    {liveAccounts.accounts.slice(0, 4).map((account) => (
                      <span
                        key={account.profileId}
                        className="w-5 h-5 rounded-full overflow-hidden bg-success/20 flex items-center justify-center border border-background flex-shrink-0"
                        title={`${account.ownerLabel}${account.characters.length > 1 ? ` · ${account.characters.length} personnages` : ""}`}
                      >
                        <MemberAvatar src={account.avatar} name={account.ownerLabel} fallbackClassName="text-caption font-semibold text-success" />
                      </span>
                    ))}
                  </span>
                )}
                <ChevronRight className="w-3 h-3 text-success/60 shrink-0" />
              </button>
            </div>
          </div>
          <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
          {/* Bloc J — « Progression Donjons », entre « Rush Live » et « Ouvrir Overlay ». */}
          <RushDungeonsProgressTile
            done={dungeonsCounter.done}
            total={dungeonsCounter.total}
            onClick={openDungeonsOverview}
          />
          {canViewSucces && (
            <>
              <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
              {/* Avis de recherche ≤ 120 : mêmes coches que le module Succès. */}
              <button
                type="button"
                onClick={rushAvis.openModal}
                className="-mx-1 flex min-w-0 items-center gap-2.5 rounded-[4px] px-1 py-1 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
                title="Avis de recherche de niveau 120 ou moins — à cocher et voir qui les a faits"
                aria-label="Avis de recherche niveau 120 ou moins"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/assets/avis/avitons.png" alt="" aria-hidden="true" loading="lazy" className="h-8 w-8 shrink-0 object-contain" />
                <div className="min-w-0">
                  <p className="text-[11px] text-muted-foreground">Avis de recherche</p>
                  <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
                    ≤ 120
                    <ChevronRight className="w-3 h-3 text-success/60 shrink-0" />
                  </span>
                </div>
              </button>
            </>
          )}
          <span aria-hidden="true" className="hidden md:block w-px self-stretch bg-border" />
          {/* Overlay : même rangée que « Rush Live » — c'est le geste de la session
              (« je regarde qui est là, puis j'ouvre l'overlay par-dessus le jeu »),
              pas un réglage noyé dans la barre du haut. */}
          <button
            type="button"
            onClick={() => void handleOverlayClick()}
            className="group inline-flex min-h-11 items-center gap-2.5 px-3 py-1.5 rounded-[6px] border border-success/60 bg-success text-success-foreground shadow-sm transition-colors hover:bg-success/90 shrink-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-success/60"
            title="Ouvre le guide dans une mini-fenêtre flottante, toujours au-dessus de Dofus (sans rien installer)"
            aria-label="Ouvrir Overlay"
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[4px] bg-background/20">
              <Maximize2 className="w-4 h-4" />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-xs font-semibold leading-tight">Ouvrir Overlay</span>
              <span className="text-[10px] font-medium leading-tight text-success-foreground/85">
                En jeu, par-dessus Dofus
              </span>
            </span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-1 pt-1">
          <span className="text-[11px] text-muted-foreground flex items-center gap-1">Progression<ContextualHelp label="Aide progression">La progression se synchronise en temps réel avec les autres membres connectés. Chaque quête cochée met à jour le pourcentage global.</ContextualHelp></span>
          <span className="text-sm font-mono tabular-nums text-foreground">{overallPercent} %</span>
          <span className="text-xs text-muted-foreground font-mono tabular-nums">({completedCount} / {tMs} blocs)</span>
          <div className="h-1.5 bg-elevated rounded-[2px] flex-1 max-w-[320px] ml-auto overflow-hidden">
            <div className="h-full rounded-[2px] bg-success transition-all duration-300" style={{width:`${overallPercent}%`}}/>
          </div>
        </div>
    </div></div>
    {/* ── Ticker temps réel (Phase 1) — mêmes events que Ganymède ────────── */}
    <LiveActivityTicker events={guideLive.events} />
    {/* ── Modale Rush Live : membres connectés sur le guide ─────────────── */}
    <Dialog open={rushLiveModalOpen} onOpenChange={(open) => { if (!open) setRushLiveModalOpen(false); }}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal flex flex-col overflow-hidden gap-0 p-0 h-[100dvh] max-h-[100dvh] w-full max-w-none rounded-none sm:h-auto sm:max-h-[min(88svh,calc(100dvh-2rem))] sm:w-[min(760px,calc(100vw-2rem))]"
      >
        <DialogHeader className="da-modal-head shrink-0 pr-10">
          <DialogTitle className="da-modal-title flex flex-wrap items-center gap-2">
            <Users className="w-4 h-4 text-success" />
            Rush Live
            <span className="ml-auto text-[11px] font-semibold tabular-nums text-muted-foreground">
              {liveAccounts.accounts.length} en ligne
              {liveAccounts.characterCount > liveAccounts.accounts.length
                ? ` · ${liveAccounts.characterCount} personnages`
                : ""}
              {liveAccounts.overlayAccountCount > 0
                ? ` · ${liveAccounts.overlayAccountCount} sur l'overlay`
                : ""}
            </span>
          </DialogTitle>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Position exacte de chaque joueur (repère et bloc) et badge « Overlay » pour ceux qui ont l&apos;overlay ouvert.
          </p>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 space-y-1">
          {guideLive.connectionStatus !== "connected" && (
            <p className="px-1 pb-1 text-[11px] text-warning">
              Connexion temps réel indisponible — seules les dernières positions connues s&apos;affichent.
            </p>
          )}
          {liveAccounts.accounts.length === 0 && offlineMembers.length === 0 ? (
            <p className="text-xs text-muted-foreground px-1">Aucun membre sur le guide pour l&apos;instant</p>
          ) : (
            <>
              {/* Groupe 1 : connectés à cette seconde (WebSocket), une carte par compte. */}
              <p className="px-1 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                En ligne maintenant ({liveAccounts.accounts.length})
              </p>
              {liveAccounts.accounts.length === 0 ? (
                <p className="px-1 text-[11px] text-muted-foreground">Personne n&apos;est connecté à cette seconde.</p>
              ) : (
                liveAccounts.accounts.map((account) => (
                  <RushLiveAccountRow
                    key={account.profileId}
                    account={account}
                    onGoToSequence={handleLiveGoToSequence}
                  />
                ))
              )}
              {/* Groupe 2 : dernière position connue en base — hors ligne, dit comme tel. */}
              {offlineMembers.length > 0 && (
                <p className="px-1 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Hors ligne — dernière position connue ({offlineMembers.length})
                </p>
              )}
              {offlineMembers.map((m) => (
                <RushLiveMemberRow key={m.profileId} member={m} online={false} onGoToSequence={handleLiveGoToSequence} />
              ))}
            </>
          )}
        </div>
        <DialogFooter className="da-modal-foot shrink-0">
          <Button onClick={() => setRushLiveModalOpen(false)} variant="ghost" size="sm" className="text-muted-foreground text-xs">
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {/* ── Barre d'actions ──────────────────────────────────────────────────
        ⚠️ NON collante (mesure du 05/11/2026, retour user « pk la barre de
        recherche descend avec le scrol c moche ») : elle était `sticky top-20`,
        soit le MÊME offset que le sommaire (`.da-guide-nav`, 5 rem) — les deux
        se recouvraient au défilement. La barre défile donc avec la page ; seul
        le sommaire reste affiché (c'est lui qui porte le repère de lecture). */}
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-wrap">
      <div className="relative flex-1 min-w-0 max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          type="text"
          data-tour="quest-search"
          aria-label="Rechercher dans le guide"
          placeholder="Rechercher une quête, un donjon ou une zone…"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="w-full bg-surface border border-border rounded-[4px] pl-9 pr-8 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-success/50 transition-colors"
        />
        {searchQuery && (
          <button onClick={() => setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
        <div className="absolute right-10 top-1/2 -translate-y-1/2">
          <ContextualHelp label="Aide recherche">Recherche par nom de quête, donjon ou zone. Les résultats s'affichent en temps réel et incluent les quêtes terminées.</ContextualHelp>
        </div>
      </div>
      {/* Masquer / afficher : à côté de la recherche, là où l'on agit sur la liste.
          Libellé complet + compteur — jamais un « Masquer » isolé dans la barre du haut. */}
      <RushHideDoneToggle
        hidden={hideDone}
        onToggle={() => setHideDone(v => !v)}
        count={doneStepCount}
      />
      {/* Filtre Dofus actif : toujours visible et retirable d'un clic (retour du 25/11). */}
      {dofusFilter ? (() => {
        const activeDofus = DOFUS_DEFS.find((d) => d.id === dofusFilter);
        const label = activeDofus?.label ?? dofusFilter;
        return (
          <button
            type="button"
            onClick={() => handleDofusFilterChange(null)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[4px] border border-success/40 bg-success/10 px-2.5 py-2.5 text-xs font-semibold text-success transition-colors hover:bg-success/15"
            aria-label={`Retirer le filtre ${label}`}
            title="Retirer le filtre Dofus"
          >
            {activeDofus ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={activeDofus.imageUrl} alt="" className="h-4 w-4 object-contain" />
            ) : null}
            <span className="max-w-[10rem] truncate">{label}</span>
            <X className="h-3.5 w-3.5" />
          </button>
        );
      })() : null}
      <button
        type="button"
        onClick={() => setOptionsOpen(true)}
        className="flex items-center gap-1.5 px-3 py-2.5 rounded-[4px] border border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors text-xs font-medium shrink-0"
        aria-label="Options du guide"
      >
        <Settings2 className="w-3.5 h-3.5" />
        <span className="hidden md:inline">Options</span>
      </button>
    </div>
    {/* ── Résultats de recherche ─────────────────────────────────────────── */}
    {searchResults !== null && (
      <div className="flex items-center justify-between px-1">
        <p className="text-caption text-muted-foreground font-mono">
          {searchResults.size} quête(s) trouvée(s) pour « {deferredSearchQuery} »
        </p>
        <button onClick={() => setSearchQuery("")}
          className="text-caption text-muted-foreground hover:text-foreground transition-colors underline underline-offset-2"
        >
          Effacer la recherche
        </button>
      </div>
    )}
    {searchResults !== null && searchResults.size > 0 && (
      <p className="text-caption text-muted-foreground px-1">Les résultats incluent les quêtes terminées.</p>
    )}
    {searchResults !== null && searchResults.size === 0 && (
      <div className="py-16 text-center">
        <Search className="w-8 h-8 text-muted-foreground mx-auto mb-3" />
        <p className="text-muted-foreground font-semibold uppercase text-xs tracking-widest mb-1">Aucune quête trouvée</p>
        <p className="text-caption text-muted-foreground mb-4">Essaie un autre nom de quête, donjon ou zone.</p>
        <button onClick={() => setSearchQuery("")}
          className="px-4 py-2 bg-elevated hover:bg-muted rounded-[4px] text-xs transition-colors"
        >
          Effacer la recherche
        </button>
      </div>
    )}
    <AnimatePresence>
      {celebrate && <MilestoneCelebrationBurst title={celebrate.title} tint={celebrate.tint ?? undefined} />}
    </AnimatePresence>
    <RushAlignmentOverviewPanel
      index={rushAlignmentIndex}
      routeBar={<RushAlignmentPanel onChooseAlignment={() => setAlignmentEditOpen(true)} />}
      me={{
        name: effectiveAltPseudo ?? currentUserProfile?.pseudoDofus ?? "Mon personnage",
        classe:
          selectedCharacter !== "PRINCIPAL"
            ? selectedMuleSlot?.classe ?? null
            : localProfile?.dofusClass ?? null,
        alignment: resolvedCharacterInfo.alignment,
        alignmentOrder: resolvedCharacterInfo.alignmentOrder,
        completedSequenceIds: allCompletedSeqIds,
      }}
      members={alignmentCharacters}
      onGoToSequence={scrollToSequence}
      onChangeAlignment={() => setAlignmentEditOpen(true)}
    />
    <GuildStatusPanel coverageMilestones={coverageMilestones} dofusIndex={dofusIndex} coverageCards={coveragePresence.cards} coveragePartial={coveragePresence.partial} questsByDofus={dofusQuestsByDofus} guildProgress={guildProgressForDofusPanel} stepKeysBySequenceId={stepKeysBySequenceId} activeFilter={dofusFilter} onFilterChange={handleDofusFilterChange} viewerProfileId={currentProfileId} viewerUserId={currentUserId} activeCharacterSlot={effectiveAltPseudo ?? "PRINCIPAL"} onOpenQuest={revealSequence}/>
    {/* Prendre par la main SANS reproposer le tour : personnage → cité (optionnelle) → première quête. */}
    <RushStartHerePanel
      state={{
        needsCharacter: !localProfile?.pseudoDofus,
        hasCharacter: !!localProfile?.pseudoDofus,
        needsAlignment:
          !!localProfile?.pseudoDofus &&
          !resolvedCharacterInfo.alignment &&
          doneStepCount === 0 &&
          !startAlignmentDismissed,
      }}
      characterName={effectiveAltPseudo ?? localProfile?.pseudoDofus ?? null}
      nextStep={
        actionableSeq && doneStepCount === 0 && !startNextDismissed
          ? {
              title:
                actionableSeq.sequence.subGuideName ||
                actionableSeq.sequence.subGuideRef ||
                actionableSeq.milestone.title,
              blockTitle: actionableSeq.milestone.title,
              onGo: () => scrollToSequence(actionableSeq.sequence.id),
            }
          : null
      }
      onPickCharacter={() => router.push(`/dashboard/${guildId}/profile`)}
      onPickAlignment={() => setAlignmentEditOpen(true)}
      onDismissAlignment={() => setStartAlignmentDismissed(true)}
      onDismissNext={() => setStartNextDismissed(true)}
    />
    {/* ── Grille de la DA (E3) : 260 | contenu | 300 dès 1 440 px ──────────────
        C'est la MÊME feuille que le guide public (`.da-guide-grid`, trois paliers
        1 440 / 1 280 / 900) : la grille locale et son `<style>` sont SUPPRIMÉS,
        pas dupliqués. La colonne du module est collante par `.da-guide-aside`.
        Sous 900 px elle descend en fin de page, comme sur le guide public. */}
    <div className="da-guide-grid">
      {/* Sommaire de gauche — composant PARTAGÉ avec le guide public (E2).
          Il ne lit que `milestones` et les étapes validées : aucune requête neuve. */}
      <RushChapterNav
        milestones={milestones as any}
        completedSeqIds={allCompletedSeqIds}
        selectedMilestoneId={currentPage?.msId ?? null}
        onSelectMilestone={goToMs}
      />
      <div className="da-guide-main" id="guide-blocs">
        {/* ── Pagination par BLOC ──────────────────────────────────────────────
            Une page = UN bloc cochable, comme l'overlay. Le bouton « Tout » est
            supprimé : il rendait les 54 blocs de la route d'un coup (mesure du
            12/11/2026) — le mode paginé est le seul, et c'est le plus léger. */}
        {blockPages.length > 1 && !searchResults && !dofusFilter && (
          <div className="mb-3 flex items-center gap-2">
            <button type="button" disabled={pageIndex <= 0} onClick={() => goToPage(pageIndex - 1)}
              className="rounded-[4px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default"
              title="Bloc précédent">‹ Préc.</button>
            <div className="min-w-0 flex-1 text-center">
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {pageIndex + 1} / {blockPages.length}
              </span>
              <p className="truncate text-[13px] font-semibold text-foreground">
                {currentPage?.title || "Bloc"}
              </p>
            </div>
            <button type="button" disabled={pageIndex >= blockPages.length - 1} onClick={() => goToPage(pageIndex + 1)}
              className="rounded-[4px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default"
              title="Bloc suivant">Suiv. ›</button>
          </div>
        )}
        {(searchResults || dofusFilter) && blockPages.length > 1 && (
          <p className="mb-3 border-b border-border pb-2 font-mono text-[11px] text-muted-foreground">
            {searchResults ? "résultats" : "filtre Dofus"} — les {blockPages.length} blocs sont affichés
          </p>
        )}
        {milestones.length===0?<div className="py-16 text-center"><BookOpen className="w-10 h-10 text-muted-foreground mx-auto mb-3"/><p className="text-muted-foreground font-semibold uppercase text-xs tracking-widest">Aucun objectif</p></div>:<div className="space-y-2">{visibleItems.map((item:any)=>item.kind==="separator"?<RushSeparatorBanner key={item.key} title={item.ms.title} description={item.ms.description} imageUrl={item.ms.imageUrl} accentColor={item.ms.accentColor} surface="page"/>:item.kind==="info"?<div key={item.key}>{item.ms.type==="DOFUS_OBTAINED"?<DofusObtainedBanner milestone={item.ms}/>:isRushCombatBlock(item.ms.type)?<RushCombatBanner type={item.ms.type} title={item.ms.title} bodyText={item.ms.tips} imageUrl={item.ms.imageUrl} links={item.ms.links} surface="page"/>:<InfoBanner milestone={item.ms}/>}</div>:<CanViewSuccesCtx.Provider key={item.key} value={canViewSucces}><AchievementCharacterCtx.Provider value={selectedCharacter === "PRINCIPAL" ? undefined : selectedCharacter}><ChapterBlock key={item.key} chapterNum={item.chapterNum} label={item.label} showHeader={item.showHeader} milestones={item.milestoneList} completedIds={completedIds} completedStepsByMs={completedStepsByMs} bookmarksByMs={bookmarksByMs} guildProgressByMs={guildProgressByMs} hideDone={hideDone} onShowDone={()=>setHideDone(false)} loadingIds={loadingIds} dofusFilter={null} focusedSeqId={focusedSeqId} onFocusSequence={handleFocusSequence} onToggle={handleToggle} onToggleSequence={handleToggleSequence} onReset={handleReset} onDungeonClick={handleDungeonClick} searchFilter={searchResults} blockNumbers={blockNumbers} forceOpen={!showEveryBlock}/></AchievementCharacterCtx.Provider></CanViewSuccesCtx.Provider>)}</div>}
        {/* Pager de bas de page : on enchaîne les blocs sans remonter. */}
        {blockPages.length > 1 && !searchResults && !dofusFilter && (
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
            <button type="button" disabled={pageIndex <= 0} onClick={() => goToPage(pageIndex - 1)}
              className="rounded-[4px] border border-border px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 cursor-pointer disabled:cursor-default">
              ‹ {pageIndex > 0 ? blockPages[pageIndex - 1]?.title.slice(0, 28) : "Début"}
            </button>
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{pageIndex + 1} / {blockPages.length}</span>
            <button type="button" disabled={pageIndex >= blockPages.length - 1} onClick={() => goToPage(pageIndex + 1)}
              className="rounded-[4px] border border-success/40 px-2.5 py-1.5 text-[11px] font-semibold text-success transition-colors hover:bg-success/10 disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default">
              {pageIndex < blockPages.length - 1 ? `${blockPages[pageIndex + 1]?.title.slice(0, 28)}` : "Fin"} ›
            </button>
          </div>
        )}
      </div>
      {/* Rail borné au SCROLLPORT de `<main>` et défilant en interne.
          ⚠️ Mesure Playwright du 08/10/2026 : le TopNav fait `h-14` = 3,5 rem et il est
          HORS du conteneur de défilement (le footer, lui, est dedans) ⇒ le scrollport
          vaut `100dvh − 3,5 rem`. L'ancien `top-20` + `max-h-[calc(100vh-6rem)]` faisait
          déborder le rail de **40 px** sous la ligne (fin « Objets requis » inatteignable :
          il était épinglé et son bas coupé). Ici : `top-4` (1 rem sous le topnav) et
          `100dvh − 5,5 rem` (3,5 topnav + 1 rem de haut + 1 rem d'air) ⇒ bas du rail à
          884 px pour un scrollport de 900 ✓. Le rail est masqué sous 900 px par
          `.rush-content-grid`, d'où le `custom-scrollbar` desktop. */}
      {/* Colonne du module — collante par la règle PARTAGÉE `.da-guide-aside`
          (E3). Plus de `sticky` local : c'est exactement la mécanique du guide
          public, et deux `sticky` imbriqués se contredisaient (5 rem vs 1 rem). */}
      <div className="da-guide-aside pr-1">
          <RushChapterSidebar
            guildId={guildId}
            milestones={contentMilestones as any}
            completedSeqIds={allCompletedSeqIds}
            activeMilestoneId={(() => { for (const [msId] of bookmarksByMs) { return msId; } return null; })()}
            selectedChapter={currentPage?.chapter ?? undefined}
            selectedMilestoneId={currentPage?.msId ?? null}
            onSelectChapter={(chapter) => {
              const idx = blockPages.findIndex((p) => p.chapter === chapter);
              if (idx >= 0) goToPage(idx);
            }}
            hideProvidedResources={hideDone}
            /* Le sommaire vit désormais à GAUCHE (`RushChapterNav`) : sans cette
               garde, les chapitres s'afficheraient deux fois à l'écran — le même
               piège a été payé côté public en E2. */
            hideChapters
          />
      </div>
    </div>
    {/* ── Navigation flottante ───────────────────────────────────────────── */}
    {portalReady && createPortal(
      <div {...daScope} className="da-portal fixed right-4 z-[var(--z-floating-nav)] flex flex-col items-center gap-1 bg-background/90 border border-success/20 rounded-[6px] py-2 px-1.5 "
        style={{ top: '50%', transform: 'translateY(-50%)' }}
      >
        <button onClick={scrollToTop} disabled={!showScrollTop}
          className={`p-2 rounded-[4px] transition-all ${showScrollTop ? 'text-muted-foreground hover:text-foreground hover:bg-elevated cursor-pointer' : 'text-muted-foreground cursor-not-allowed'}`}
          title="Remonter en haut" aria-label="Remonter en haut"
        >
          <ChevronUp className="w-4 h-4" />
        </button>
        <button onClick={resumeRush}
          className="p-2 rounded-[4px] text-success hover:bg-success/10 transition-all cursor-pointer"
          title="Reviens à la quête où tu t'es arrêté." aria-label="Reviens à la quête où tu t'es arrêté."
        >
          <MapPin className="w-4 h-4" />
        </button>
        <button onClick={scrollToBottom} disabled={!showScrollBottom}
          className={`p-2 rounded-[4px] transition-all ${showScrollBottom ? 'text-muted-foreground hover:text-foreground hover:bg-elevated cursor-pointer' : 'text-muted-foreground cursor-not-allowed'}`}
          title="Aller en bas" aria-label="Aller en bas"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>,
      document.body
    )}
    {djModal.open&&<DjPostCreateModal isOpen={true} onClose={()=>setDjModal({open:false})} onCreated={()=>{}} guildId={guildId} initialDungeonId={djModal.dungeonId} initialQuestName={djModal.questName}/>}
    {wizardOpen&&<RushOnboardingWizardModal isOpen={true} guildId={guildId} onClose={handleWizardClose} onDismiss={handleWizardDismiss} initialStep={wizardStep} onStepChange={handleWizardStep} hasNoClassDeclared={!selectedClassDeclared} characters={(()=>{const mainChar={id:"PRINCIPAL",name:currentUserProfile?.pseudoDofus||"Principal",isMule:false,dofusClass:currentUserProfile?.dofusClass,level:200};const mappedMules=(mules||[]).map((m:any)=>({id:m.pseudo||m.id,name:m.pseudo||m.id,isMule:true,dofusClass:m.classe||null,level:m.level||200}));return[mainChar,...mappedMules];})()} selectedCharacter={selectedCharacter} onSelectCharacter={handleWizardSelectCharacter} metamobPseudo={currentUserProfile?.metamobPseudo} onOpenMetamobLink={() => setMetamobLinkOpen(true)} currentAlignment={resolvedCharacterInfo.alignment} currentAlignmentOrder={resolvedCharacterInfo.alignmentOrder} onResetAlignment={handleResetAlignment} launchConfig={rushUIConfig?.launch} onResetCharacter={handleResetCharacter} resettingId={resettingCharId}/>}
    {continueModalOpen && resumeBookmarkChoices.length > 0 ? (
      <RushResumeModal
        choices={resumeBookmarkChoices}
        onResume={(choice) => {
          scrollToSequence(choice.seqId);
          setContinueModalOpen(false);
        }}
        onClose={() => setContinueModalOpen(false)}
      />
    ) : null}
    {resetModalOpen&&<ResetConfirmModal
      isOpen={resetModalOpen}
      onClose={()=>setResetModalOpen(false)}
      onConfirm={async()=>{setResetLoading(true);try{const{resetGuideProgress}=await import("@/server/actions/optimized-guide-actions");const res=await resetGuideProgress(guildId,guide.id,effectiveAltPseudo);if(!res.success){toast.error("error" in res?res.error:"Erreur");return;}setCompletedIds(new Set);setCompletedStepsByMs(new Map());setBookmarksByMs(new Map());setResourceChecks(new Set());setResetModalOpen(false);setWizardOpen(true);toast.success("Réinitialisée !");void dungeonsState.refresh();router.refresh();}catch{toast.error("Erreur");}finally{setResetLoading(false);}}}
      characterName={selectedCharacter}
      isLoading={resetLoading}
    />}
    <Dialog open={metamobLinkOpen} onOpenChange={(open) => {
      setMetamobLinkOpen(open);
      if (!open) { setMetamobLinkError(null); setMetamobPseudoInput(""); setMetamobApiKeyInput(""); setMetamobStep(1); }
    }}>
      <DialogContent
        {...daScope}
        overlayClassName="da-modal-scrim"
        className="da-modal da-portal sm:max-w-2xl max-h-[85vh] gap-0 p-0"
      >
        <DialogHeader className="da-modal-head">
          <DialogTitle className="da-modal-title flex items-center gap-3">
            <img src="/assets/icons/ocre.png" alt="" className="w-6 h-6 object-contain" />
            Lier votre compte Metamob
          </DialogTitle>
        </DialogHeader>
        <div className="da-modal-body space-y-6">
          <div className="flex items-center gap-4">
            <div className={`px-4 py-2 rounded-[4px] text-xs font-semibold uppercase ${metamobStep === 1 ? "bg-warning/20 text-warning" : "bg-success/20 text-success"}`}>1. Pseudo</div>
            <div className="flex-1 h-0.5 bg-elevated" />
            <div className={`px-4 py-2 rounded-[4px] text-xs font-semibold uppercase ${metamobStep === 2 ? "bg-warning/20 text-warning" : "bg-surface text-muted-foreground"}`}>2. Clé API</div>
          </div>
          {metamobStep === 1 ? (
            <div className="space-y-4">
              <label className="text-sm font-bold text-foreground">Pseudo Metamob</label>
              <Input placeholder="Ex: MonPseudo" value={metamobPseudoInput} onChange={(e) => setMetamobPseudoInput(e.target.value)} className="h-12 bg-surface/50 border-border" />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="text-sm font-bold text-foreground">Clé API V2</label>
                <a href="https://www.metamob.fr/settings#api" target="_blank" rel="noopener noreferrer" className="text-xs text-warning hover:text-warning font-semibold flex items-center gap-1 transition-colors">
                  Où trouver ma clé API ? <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <Input type="password" placeholder="64 caractères..." value={metamobApiKeyInput} onChange={(e) => setMetamobApiKeyInput(e.target.value)} className="h-12 bg-surface/50 border-border" />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Votre clé API est requise pour synchroniser automatiquement vos archimonstres et vos quêtes.
              </p>
            </div>
          )}
          {metamobLinkError && <div className="p-4 rounded-[4px] bg-danger/10 text-danger border border-danger/20 text-sm font-bold">{metamobLinkError}</div>}
        </div>
        <DialogFooter className="da-modal-foot flex gap-3">
          {metamobStep === 1 ? (
            <Button onClick={() => setMetamobStep(2)} disabled={!metamobPseudoInput.trim()} className="w-full bg-warning font-bold">Suivant</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setMetamobStep(1)} className="text-muted-foreground">Retour</Button>
              <Button onClick={async () => {
                if (!metamobPseudoInput.trim()) { toast.error("Veuillez entrer un pseudo"); return; }
                setMetamobLinking(true); setMetamobLinkError(null);
                try {
                  const res = await linkOcreAccount({ guildId, pseudo: metamobPseudoInput.trim(), apiKey: metamobApiKeyInput.trim() || undefined, force: false });
                  if (res.success) { toast.success("Compte Metamob lié !"); setMetamobLinkOpen(false); setMetamobPseudoInput(""); setMetamobApiKeyInput(""); window.location.reload(); }
                  else { setMetamobLinkError(res.error || "Erreur de liaison"); }
                } catch { setMetamobLinkError("Erreur réseau"); }
                finally { setMetamobLinking(false); }
              }} disabled={metamobLinking} className="bg-success font-bold">
                {metamobLinking ? <Loader2 className="w-4 h-4 animate-spin" /> : "Lier le compte"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
    {/* ── Ressources à prévoir : calcul TEMPS RÉEL (quêtes validées) + coches
        manuelles « déjà préparé », par membre et par personnage. ── */}
    {resourcesModalOpen && (
      <RushOverlayResourcesModal
        resources={displayedResourcesRemaining}
        allResources={displayedResourcesAll}
        totalCount={displayedResourcesAll.length}
        theme="site"
        checkedKeys={resourceChecks}
        onToggleCheck={handleToggleResourceCheck}
        hideProvidedResources={hideDone}
        onClose={() => setResourcesModalOpen(false)}
      />
    )}
    <GuildAlignmentModal
      open={guildAlignmentOpen}
      onOpenChange={setGuildAlignmentOpen}
      members={alignmentMembers}
      guildId={guildId}
      mulePseudo={selectedCharacter !== "PRINCIPAL" ? selectedCharacter : undefined}
      selfAlignment={resolvedCharacterInfo.alignment}
      selfOrder={resolvedCharacterInfo.alignmentOrder}
      activeCharacterName={effectiveAltPseudo ?? currentUserProfile?.pseudoDofus ?? "Mon personnage"}
    />

    <AlignmentModal
      open={alignmentEditOpen}
      onOpenChange={setAlignmentEditOpen}
      guildId={guildId}
      mulePseudo={selectedCharacter!=="PRINCIPAL"?selectedCharacter:undefined}
      alignment={resolvedCharacterInfo.alignment}
      alignmentOrder={resolvedCharacterInfo.alignmentOrder}
      alignmentLevel={resolvedCharacterInfo.alignmentLevel}
    />

    <OcreProgressModal
      open={ocreModalOpen}
      onOpenChange={setOcreModalOpen}
      monsters={ocreMonsters as OcreMonsterLite[]}
      bossCount={ocreStats?.bosses}
      archiCount={ocreStats?.archis}
      metamobPseudo={currentUserProfile?.metamobPseudo}
      guildId={guildId}
      requiredCopies={ocreStats?.parallelQuests ?? 1}
    />

    <RushDungeonsOverviewModal
      open={dungeonsOverviewOpen}
      onClose={() => setDungeonsOverviewOpen(false)}
      milestones={milestones}
      me={dungeonsOverviewMe}
      members={dungeonsCommunity}
      mode="member"
      daScope={daScope}
      onGoToStep={(sequenceId) => {
        setDungeonsOverviewOpen(false);
        revealSequence(sequenceId);
      }}
      onOpenAchievements={canViewSucces ? openOverviewAchievements : undefined}
      onOpenPost={openDungeonPost}
    />

    <RushAvisModal
      open={rushAvis.open}
      onClose={rushAvis.closeModal}
      mode="member"
      bounties={rushAvis.bounties}
      checkedIds={rushAvis.checkedIds}
      doneBy={rushAvis.doneBy}
      onToggle={rushAvis.toggleBounty}
      pendingId={rushAvis.pendingId}
      loading={rushAvis.loading}
      error={rushAvis.error}
      onRetry={rushAvis.refresh}
      characterLabel={
        selectedCharacter === "PRINCIPAL"
          ? currentUserProfile?.pseudoDofus ?? "Principal"
          : selectedCharacter
      }
      daScope={daScope}
    />

    {overviewAchievement && (
      <DungeonAchievementsModal
        dungeon={overviewAchievement.dungeon}
        dungeonKey={overviewAchievement.dungeonKey}
        dungeonState={occurrenceState(
          dungeonsState.states,
          overviewAchievement.sequenceId,
          overviewAchievement.dungeonKey
        )}
        onSetDungeon={(state) =>
          dungeonsState.setState(overviewAchievement.sequenceId, overviewAchievement.dungeonKey, state)
        }
        mode="member"
        loadPanel={(input) =>
          getRushDungeonAchievementPanel({
            guildId,
            sequenceId: overviewAchievement.sequenceId,
            dungeonId: input.dungeonId,
            characterSlot: input.characterSlot ?? (selectedCharacter === "PRINCIPAL" ? undefined : selectedCharacter),
          })
        }
        toggle={(input) =>
          toggleDungeonAchievement({
            guildId,
            dungeonId: input.dungeonId,
            achievementId: input.achievementId,
            characterSlot: input.characterSlot ?? (selectedCharacter === "PRINCIPAL" ? undefined : selectedCharacter),
          })
        }
        characterSlot={selectedCharacter === "PRINCIPAL" ? undefined : selectedCharacter}
        onClose={() => setOverviewAchievement(null)}
      />
    )}

    <RushOptionsModal
      open={optionsOpen}
      onOpenChange={setOptionsOpen}
      particles={{ enabled: rushParticlesEnabled, onToggle: toggleRushParticles }}
      contextualHelp={{
        enabled: contextualHelpEnabled,
        onToggle: () => {
          toggleContextualHelp();
          if (contextualHelpEnabled) toast("Aide désactivée", { duration: 1500 });
          else toast("💡 Aide activée : des bulles d'aide apparaissent sur les éléments clés", { duration: 3000, icon: "❓" });
        },
      }}
      onReplayOnboarding={() => {
        setWizardStep(1);
        setWizardOpen(true);
      }}
      onOpenAlignment={() => setAlignmentEditOpen(true)}
    />
    <RushPenseBeteModal
      open={penseBeteOpen}
      onClose={() => setPenseBeteOpen(false)}
      sections={rushUIConfig?.penseBete}
      storageKey={`rush-sylvestre-pense-bete-${guide.id}`}
      guildId={guildId}
    />
   </div></DaThemeProvider></ScrollToPrereqCtx.Provider></AllCompletedSeqIdsCtx.Provider></ProfileAlignmentCtx.Provider></AlignmentSeriesCtx.Provider></AllMilestonesCtx.Provider></CapturedMonsterCtx.Provider></CapturedMonsterNamesCtx.Provider></QuestCharactersCtx.Provider></OnBookmarkSeqCtx.Provider></BookmarkedSeqCtx.Provider></NextSeqIdCtx.Provider></ActiveSeqIdCtx.Provider></ContextualHelpCtx.Provider></RushDungeonActionsCtx.Provider></GuildIdCtx.Provider></OnToggleResourceCheckCtx.Provider></ResourceChecksCtx.Provider></OpenOcreCtx.Provider>


</>);}
