"use client";

import { cn } from "@/lib/utils";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import { QuestThumbnail } from "./quest-thumbnail";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { toast } from "sonner";
import {
    Users, CheckCircle2, Swords, Map, Zap, LogIn, LogOut, Trash2, Pencil, Bell, Layers, AlarmClock, ChevronDown,
    Pause, Play, Crown,
} from "lucide-react";
import {
    acceptDjParticipant,
    addDjParticipantByCreator,
    getDjGuildMembersForClose,
    rejectDjParticipant,
    joinDjPost,
    leaveDjPost,
    republishDjMultiLayout,
    setDjPostStandBy,
    transferDjLead,
} from "@/server/actions/dungeon-finder-actions";
import { QuickAddMember } from "@/components/shared/quick-add-member";
import { isStandByActive, standByAuthorName } from "@/lib/group-standby";
import { DjEditModal } from "./DjEditModal";
import { DjCloseModal } from "./DjCloseModal";
import { DjReminderModal } from "./DjReminderModal";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { DOFUS_CLASSES, getClass } from "@/lib/dofus-assets";
import { DofusUiIcon } from "@/components/shared/dofus-ui-icon";
import { PseudoChip } from "@/components/shared/pseudo-chip";
import { getMultiDungeons, getDjPostTitle, getDjPostSubtitle, formatDjDateLabel, getDjDungeonStats, summarizeDjDungeons, getMultiMessageIds, isDjDungeonClosed, questLaunchMapUrl } from "@/lib/dungeon-finder-utils";
import {
    extractDjPostAchievementTargets,
    findOwnedWantedAchievements,
    summarizeTargetFit,
    type DjPostAchievementTarget,
} from "@/lib/dj-post-achievement-fit";
import {
    getDjPostAchievementFit,
    type DjPostAchievementFitPayload,
} from "@/server/actions/dj-post-achievement-actions";
import { dungeonFicheHref } from "@/lib/dungeon-fiche";
import { DjMultiBossAvatars } from "./DjMultiBossAvatars";
import { PostDatePollSection } from "@/components/sondages/post-date-poll-section";

const MODE_LABELS: Record<string, string> = {
    FARM: "Farm", SUCCES: "Succès", MIXED: "Mixte", QUETE: "Quête", DONJON: "Donjon",
};

// Helper: Discord server nick > Dofus pseudo (set on registration) > Dofus in-game pseudo
function displayName(profile: { discordNickname?: string | null; pseudoDofus?: string | null; dofusPseudo?: string | null }) {
    return profile.discordNickname || profile.pseudoDofus || profile.dofusPseudo || "Membre";
}

interface DjPostDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    post: DjPostWithDetails;
    guildId: string;
    currentProfileId?: string;
    isAdmin?: boolean;
    /** Modération des activités (`GAME_MODERATE`) : peut fermer le post d'un autre membre. */
    canCloseOthers?: boolean;
    onRefresh: () => void;
}

export function DjPostDetailModal({
    isOpen, onClose, post, guildId, currentProfileId, isAdmin, canCloseOthers, onRefresh
}: DjPostDetailModalProps) {
    const [classe, setClasse] = useState("");
    const [message, setMessage] = useState("");
    /**
     * #26 — donjons **visés** par la candidature (cases à cocher). Vide par défaut : on ne
     * devine jamais la sélection à la place du joueur (l'ancien formulaire inscrivait
     * « global », donc dans **tous** les donjons — constat du 16/10/2026).
     */
    const [targets, setTargets] = useState<number[]>([]);
    /** Succès visés déjà validés par le candidat : demande de confirmation avant candidature. */
    const [joinWarning, setJoinWarning] = useState<string[] | null>(null);
    const [achievementFit, setAchievementFit] = useState<DjPostAchievementFitPayload | null>(null);
    const [isEditModalOpen, setIsEditModalOpen] = useState(false);
    const [isReminderModalOpen, setIsReminderModalOpen] = useState(false);
    // Clôture (bilan des succès/points + fermeture Discord) : action principale du
    // créateur. La suppression du groupe a été retirée (elle détruisait le bilan).
    const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
    /** Reprise de lead (lot B) : profil choisi dans la liste des inscrits acceptés. */
    const [transferTarget, setTransferTarget] = useState("");
    /**
     * Clôture **unitaire** : index du donjon visé, ou `null` pour la clôture du groupe entier.
     * `null` est le défaut du bouton « Terminer le post » (comportement historique).
     */
    const [closeDungeonIndex, setCloseDungeonIndex] = useState<number | null>(null);
    /**
     * #26 — accordéon « un bloc par donjon » : le premier est déplié d'office (on voit
     * tout de suite où on en est), les autres s'ouvrent à la demande. Responsive par
     * construction : un seul niveau de pliage, aucune colonne fixe.
     */
    const [openDungeons, setOpenDungeons] = useState<number[]>([0]);
    const toggleDungeonOpen = (index: number) =>
        setOpenDungeons((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index]));
    const [isPending, startTransition] = useTransition();
    /** Donjons visés quand le créateur inscrit un membre d'office sur un post multi. */
    const [addDungeonIndexes, setAddDungeonIndexes] = useState<number[]>([]);
    const toggleAddDungeonIndex = (index: number) =>
        setAddDungeonIndexes((prev) =>
            prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((a, b) => a - b)
        );

    const isOwner = post.profileId === currentProfileId;

    // Multi-donjons
    const multiDungeons = getMultiDungeons(post.dungeonsJson);
    const isMulti = multiDungeons.length > 0;
    const postTitle = getDjPostTitle(post);
    const postSubtitle = getDjPostSubtitle(post);

    /**
     * **Une seule** règle de comptage des places (#203) : par donjon en multi, globale sur
     * un post simple. Avant, cet écran affichait un ratio global sur un post de 5 donjons
     * alors que Discord comptait donjon par donjon.
     */
    const stats = getDjDungeonStats(post);
    const summary = summarizeDjDungeons(stats);
    /**
     * Le post est-il **déjà** au format « un message par donjon » (un id par donjon) ?
     * Sert à n'afficher le bouton de republication que lorsqu'il a quelque chose à faire
     * (post hérité, ou message de donjon manquant) — jamais comme un réglage permanent.
     */
    const hasPerDungeonLayout = isMulti
        && getMultiMessageIds(post.dungeonsJson).length === multiDungeons.length;
    /** Mes inscriptions — **plusieurs** possibles sur un post multi (une par donjon). */
    const myParticipations = currentProfileId
        ? post.participants.filter((p) => p.profile.id === currentProfileId)
        : [];
    const myIndexes = myParticipations.map((p) => p.dungeonIndex ?? -1);
    /** Inscriptions « sans donjon » (créées avant la reprise) : elles ne visent aucun donjon. */
    const myLegacy = myParticipations.filter((p) => p.dungeonIndex == null);
    const isJoinablePost = post.status === "OPEN" || post.status === "FULL";
    /** Donjons que je peux encore rejoindre (jamais deux fois le même). */
    const joinable = stats.filter((s) => !myIndexes.includes(s.index));
    const canJoin = isJoinablePost && !isOwner && (isMulti ? joinable.length > 0 : myParticipations.length === 0);
    const coverImage = !isMulti
        ? (post.mode === "DONJON"
            ? (post.dungeon?.imageUrl || "/assets/dofus/modules/dofus.png")
            : post.mode === "QUETE"
            ? "/assets/dofus/modules/quest.png"
            : post.mode === "DEFI"
            ? (post.defi?.imageUrl || "/assets/dofus/icons/challenges.png")
            : post.mode === "TITAN"
            ? (post.titan?.imageUrl || "/assets/dofus/icons/crown.png")
            : null)
        : null;

    /** Carte HD de lancement : image interne de la base, sinon carte résolue à la position. */
    const questHdMapUrl = questLaunchMapUrl({ imageUrl: post.questImageUrl, mapId: post.questMinimap?.mapId });

    const acceptedParticipants = post.participants.filter((p) => p.status === "ACCEPTED");
    const pendingParticipants = post.participants.filter((p) => p.status === "PENDING");

    const achievementTargets = useMemo(() => extractDjPostAchievementTargets(post), [post]);
    const singleTarget = achievementTargets.find((target) => target.key === "single");
    const targetForDungeon = (index: number) =>
        achievementTargets.find((target) => target.dungeonIndex === index);
    const completedByProfile = useMemo(() => {
        const map = new globalThis.Map<string, Set<string>>();
        for (const [profileId, ids] of Object.entries(achievementFit?.completedByProfile ?? {})) {
            map.set(profileId, new Set(ids));
        }
        return map;
    }, [achievementFit]);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setAchievementFit(null);
        getDjPostAchievementFit(guildId, post.id)
            .then((res) => {
                if (!cancelled && res.success && res.data) setAchievementFit(res.data);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isOpen, guildId, post.id]);

    useEffect(() => {
        setJoinWarning(null);
    }, [targets, isOpen, post.id]);

    /**
     * Succès déjà validés par un membre sur ce post.
     * · variant « full » (liste des participants) : détail lisible, un chip par succès ;
     * · variant « compact » (roster multi) : compteur avec le détail en infobulle.
     */
    function FitPill({
        profileId,
        target,
        variant = "full",
    }: {
        profileId: string;
        target: DjPostAchievementTarget | undefined;
        variant?: "full" | "compact";
    }) {
        if (!target) return null;
        const completed = completedByProfile.get(profileId) ?? new Set<string>();
        const fit = summarizeTargetFit(target, completed);
        if (!fit.someDone) return null;
        const summary = `Succès déjà validés : ${fit.completedNames.join(", ")}`;

        const firstIcon = fit.completedIds[0] ? target.icons[fit.completedIds[0]] : undefined;

        if (variant === "compact") {
            return (
                <span
                    title={summary}
                    className={cn(
                        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                        fit.allDone
                            ? "border-success/40 bg-success/10 text-success"
                            : "border-border-strong bg-elevated text-foreground"
                    )}
                >
                    <AchievementIcon
                        iconUrl={firstIcon?.iconUrl ?? null}
                        slug={firstIcon?.slug ?? null}
                        size={14}
                    />
                    {fit.allDone ? "Tout fait" : `${fit.completedIds.length}/${fit.total}`}
                </span>
            );
        }

        return (
            <div
                className="mt-1.5 flex flex-wrap items-center gap-1.5"
                title={summary}
                aria-label={summary}
            >
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/assets/dofus/icons/success.png"
                        alt=""
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 object-contain"
                    />
                    Déjà validés
                </span>
                {fit.completedIds.map((id, index) => {
                    const icon = target.icons[id];
                    return (
                        <span
                            key={`${profileId}-${id}-${index}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-success/35 bg-success/10 py-0.5 pl-0.5 pr-1.5 text-[11px] font-semibold leading-none text-success"
                        >
                            <AchievementIcon
                                iconUrl={icon?.iconUrl ?? null}
                                slug={icon?.slug ?? null}
                                size={16}
                            />
                            {target.names[id] ?? fit.completedNames[index] ?? "Succès"}
                        </span>
                    );
                })}
                {fit.allDone ? (
                    <span className="text-[11px] font-semibold text-success">Tout validé</span>
                ) : (
                    <span className="text-[11px] text-muted-foreground">
                        +{fit.missingIds.length} à découvrir
                    </span>
                )}
            </div>
        );
    }

    /** Places restantes du groupe d'un inscrit (par donjon en multi, #203). */
    const spotsLeftFor = (dungeonIndex?: number | null): number =>
        (stats.find((s) => s.index === (dungeonIndex ?? -1)) ?? stats[0])?.spotsLeft ?? 0;

    /** Coche / décoche un donjon dans la candidature (jamais une inscription immédiate). */
    const toggleTarget = (index: number) =>
        setTargets((prev) => (prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index].sort((a, b) => a - b)));

    /** Les groupes visés sont-ils **tous** complets (⇒ file d'attente) ? */
    const targetsAllFull = isMulti
        ? targets.length > 0 && targets.every((i) => stats.find((s) => s.index === i)?.isFull)
        : (stats[0]?.spotsLeft ?? 0) <= 0;

    // #179 — la copie des pseudos est UNITAIRE (voir `PseudoChip`) : plus de bouton
    // global qui collait toute la liste `\n/w Pseudo`.

    function submitJoin() {
        startTransition(async () => {
            const res = await joinDjPost(guildId, post.id, {
                classe: classe || null,
                message: message || null,
                // Post multi : les donjons cochés. Post simple : aucun index (un seul groupe).
                dungeonIndexes: isMulti ? targets : null,
            });
            if (res.success) {
                const data = (res as { data?: { joined?: number; waitlistedCount?: number } }).data;
                const joinedCount = data?.joined ?? 0;
                const waiting = data?.waitlistedCount ?? 0;
                toast.success(joinedCount > 0
                    ? `Candidature envoyée${joinedCount > 1 ? ` — ${joinedCount} donjons` : ""} !`
                    : `Place en file d'attente${waiting > 1 ? ` (${waiting} donjons)` : ""} !`
                );
                onRefresh();
                onClose();
            } else {
                toast.error(res.error);
            }
        });
    }

    function handleJoin() {
        if (isPending) return;
        const completed = completedByProfile.get(currentProfileId ?? "") ?? new Set<string>();
        const owned = findOwnedWantedAchievements(
            achievementTargets,
            completed,
            isMulti ? targets : null
        );
        if (owned.names.length > 0) {
            setJoinWarning(owned.names);
            return;
        }
        submitJoin();
    }

    /** Quitter **un** groupe précis — jamais « la première participation » du post. */
    function handleLeave(dungeonIndex: number | null) {
        startTransition(async () => {
            const res = await leaveDjPost(guildId, post.id, dungeonIndex);
            if (res.success) { toast.success("Inscription retirée."); onRefresh(); }
            else toast.error(res.error);
        });
    }

    /**
     * Stand-by (30/10/2026) : suspend le rappel H-1, les relances d'inactivité et la
     * clôture J+21. Les inscriptions restent ouvertes (contrat `@/lib/group-standby`).
     */
    function handleToggleStandBy() {
        const paused = !isStandByActive(post.standBy);
        startTransition(async () => {
            const res = await setDjPostStandBy(guildId, post.id, paused);
            if (res.success) {
                toast.success(paused
                    ? "Groupe mis en stand-by — rappels et relances suspendus."
                    : "Stand-by levé — rappels et relances reprennent.");
                onRefresh();
            } else {
                toast.error(res.error || "Changement impossible.");
            }
        });
    }

    /**
     * Reprise de lead (lot B, 30/10/2026) : quand le créateur s'en va, un inscrit accepté
     * reprend le groupe. Le serveur arbitre (créateur ou admin) et libère la place occupée
     * par la cible (le créateur compte déjà `+1`).
     */
    function handleTransferLead() {
        if (!transferTarget) return;
        startTransition(async () => {
            const res = await transferDjLead(guildId, post.id, transferTarget);
            if (res.success) {
                toast.success("Lead transféré.");
                setTransferTarget("");
                onRefresh();
            } else {
                toast.error(res.error || "Transfert impossible.");
            }
        });
    }

    /** Republier le post **déjà en ligne** au format « un message par donjon » (#26). */
    function handleRepublishLayout() {
        startTransition(async () => {
            const res = await republishDjMultiLayout(guildId, post.id);
            if (res.success) {
                toast.success("Post Discord republié — un message par donjon.");
                onRefresh();
            } else {
                toast.error(res.error);
            }
        });
    }

    function handleAccept(participantId: string) {
        startTransition(async () => {
            const res = await acceptDjParticipant(guildId, post.id, participantId);
            if (res.success) { toast.success("Participant accepté !"); onRefresh(); }
            else toast.error(res.error);
        });
    }

    function handleReject(participantId: string) {
        startTransition(async () => {
            const res = await rejectDjParticipant(guildId, post.id, participantId);
            if (res.success) { toast.success("Participant retiré."); onRefresh(); }
            else toast.error(res.error);
        });
    }

    // Handled by DjReminderModal

    return (
        <>
            <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal w-[min(64rem,calc(100vw-2rem))] max-w-5xl max-h-[90dvh] gap-0 p-0"
                >
                    {/* En-tête : `pr-12` réserve la place de la croix de la modale — le badge
                        de statut ne doit jamais passer dessous. */}
                    <div className="da-modal-head shrink-0 pr-12">
                        <div className="flex items-center gap-4">
                            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-1.5">
                                {isMulti ? (
                                    <DjMultiBossAvatars dungeons={multiDungeons} size="lg" />
                                ) : coverImage ? (
                                    <img loading="lazy" decoding="async" src={coverImage} alt="" className="h-full w-full object-contain" />
                                ) : post.mode === "DEFI" ? (
                                    <Zap className="w-6 h-6 text-warning" />
                                ) : post.mode === "DONJON" ? (
                                    <Swords className="w-6 h-6 text-muted-foreground" />
                                ) : (
                                    <Map className="w-6 h-6 text-success" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <DialogTitle className="da-modal-title flex items-center gap-2">
                                    <span className="truncate">{postTitle}</span>
                                </DialogTitle>
                                <DialogDescription className="da-modal-sub mt-0.5 truncate normal-case">
                                    {postSubtitle}
                                </DialogDescription>
                            </div>
                            {post.status === "OPEN" ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-caption font-semibold bg-success/10 border border-success/30 text-success shrink-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-success" />
                                    Ouvert
                                </span>
                            ) : post.status === "FULL" ? (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-caption font-semibold bg-warning/10 border border-warning/30 text-warning shrink-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                                    Complet
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-caption font-mono font-medium bg-muted/40 border border-border text-muted-foreground shrink-0">
                                    <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60" />
                                    Fermé
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="da-modal-body space-y-6">
                        {/* Info grid */}
                        <div className="grid grid-cols-2 gap-3 text-sm">
                            <div className="bg-surface/50 rounded-lg p-3.5 border border-border/70">
                                <p className="text-muted-foreground text-caption font-bold mb-1 flex items-center gap-1.5"><DofusUiIcon name="dungeon" size={13} /> Mode</p>
                                <p className="font-bold text-foreground text-sm">{MODE_LABELS[post.mode] ?? post.mode}</p>
                            </div>
                            <div className="bg-surface/50 rounded-lg p-3.5 border border-border/70">
                                <p className="text-muted-foreground text-caption font-bold mb-1 flex items-center gap-1.5"><DofusUiIcon name="player" size={13} /> {isMulti ? "Places (par donjon)" : "Places"}</p>
                                <p className="font-bold text-foreground text-sm">
                                    {isMulti ? (
                                        summary.allFull
                                            ? <span className="text-warning font-mono">Complet partout</span>
                                            : <span className="text-success font-mono font-medium">{summary.label}</span>
                                    ) : (
                                        <>
                                            {summary.label} — {stats[0].spotsLeft > 0 ? <span className="text-success font-mono font-medium">{`${stats[0].spotsLeft} dispo${stats[0].spotsLeft > 1 ? "s" : ""}`}</span> : <span className="text-warning font-mono">Complet</span>}
                                        </>
                                    )}
                                </p>
                            </div>
                            {post.targetDate && (
                                <div className="bg-surface/50 rounded-lg p-3.5 border border-border/70 col-span-2">
                                    <p className="text-muted-foreground text-caption font-bold mb-1 flex items-center gap-1.5"><DofusUiIcon name="date" size={13} /> Date prévue</p>
                                    <p className="font-bold text-foreground text-sm">
                                        {formatDjDateLabel(post.targetDate)}
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* Quest & Dungeon Guide Links (DPLN & Dofensive) */}
                        <div className="bg-surface/50 border border-border/70 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="flex flex-1 items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-surface/80 border border-border/70 flex items-center justify-center shrink-0">
                                    <DofusUiIcon name={post.mode === "QUETE" ? "quest" : "dungeon"} size={16} />
                                </div>
                                <div>
                                    <p className="text-[10px] text-muted-foreground font-bold mb-0.5">Guides & Base de données</p>
                                    <span className="text-sm text-foreground font-bold">
                                        {postTitle}
                                    </span>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {post.dungeon?.dofuspourlesnoobsUrl && (
                                    <a href={post.dungeon.dofuspourlesnoobsUrl} target="_blank" rel="noopener noreferrer"
                                        className="text-caption font-semibold text-muted-foreground hover:text-foreground border border-border/70 hover:bg-surface/80 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5">
                                        <img loading="lazy" decoding="async" src="https://www.google.com/s2/favicons?domain=dofuspourlesnoobs.com&sz=32" alt="DPLN" className="w-3.5 h-3.5 rounded-sm" /> DofusPourLesNoobs
                                    </a>
                                )}
                                {(() => {
                                    const ficheHref = dungeonFicheHref(guildId, post.dungeon);
                                    if (!ficheHref) return null;
                                    return (
                                        <a href={ficheHref} target="_blank" rel="noopener noreferrer"
                                            className="text-caption font-semibold text-success hover:text-success border border-success/30 hover:bg-success/10 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5">
                                            <img loading="lazy" decoding="async" src="/assets/ui/logo-v2.png" alt="SigilOS" className="w-3.5 h-3.5 rounded-sm object-contain" /> Fiche SigilOS
                                        </a>
                                    );
                                })()}
                                {post.questUrl && post.questUrl.includes("dofuspourlesnoobs") && !post.dungeon?.dofuspourlesnoobsUrl && (
                                    <a href={post.questUrl} target="_blank" rel="noopener noreferrer"
                                        className="text-caption font-semibold text-muted-foreground hover:text-foreground border border-border/70 hover:bg-surface/80 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5">
                                        <img loading="lazy" decoding="async" src="https://www.google.com/s2/favicons?domain=dofuspourlesnoobs.com&sz=32" alt="DPLN" className="w-3.5 h-3.5 rounded-sm" /> DofusPourLesNoobs
                                    </a>
                                )}
                                {post.questId && post.questId !== -1 && (
                                    <a href={`https://dofusdb.fr/fr/database/quest/${post.questId}`} target="_blank" rel="noopener noreferrer"
                                        className="text-caption font-semibold text-muted-foreground hover:text-success border border-border/70 hover:bg-surface/80 rounded-lg px-2.5 py-1.5 transition-colors flex items-center gap-1.5">
                                        <img loading="lazy" decoding="async" src="https://www.google.com/s2/favicons?domain=dofusdb.fr&sz=32" alt="DofusDB" className="w-3.5 h-3.5 rounded-sm" /> DofusDB
                                    </a>
                                )}
                            </div>
                        </div>

                        {/* 🗺️ Quête liée : une vignette **compacte** de sa carte HD de lancement
                            (`/game-data/hd_maps/{mapId}.webp` — image de la base si présente, sinon
                            la map résolue à la position de lancement, même source que le Rush).
                            Plus de grille de tuiles en pleine largeur : le détail reste lisible et
                            la carte interactive s'ouvre au clic. */}
                        {post.questName && (
                            <div className="overflow-hidden rounded-lg border border-border/70 bg-surface/40">
                                <div className="flex items-center gap-3 p-2.5">
                                    {post.questMinimap ? (
                                        <a
                                            key={questHdMapUrl ?? "none"}
                                            href={post.questMinimap.grid.mapHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="block h-16 w-32 shrink-0 overflow-hidden rounded-lg border border-border bg-background"
                                            title="Ouvrir la carte interactive"
                                        >
                                            <QuestThumbnail quest={{ imageUrl: questHdMapUrl }} />
                                        </a>
                                    ) : (
                                        <span key={questHdMapUrl ?? "none"} className="block h-16 w-32 shrink-0 overflow-hidden rounded-lg border border-border bg-background">
                                            <QuestThumbnail quest={{ imageUrl: questHdMapUrl }} />
                                        </span>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <p className="text-caption font-bold text-muted-foreground flex items-center gap-1.5">
                                            <Map className="w-3.5 h-3.5" /> Quête liée
                                        </p>
                                        <p className="text-sm font-semibold text-foreground truncate">{post.questName}</p>
                                        <p className="text-caption text-muted-foreground truncate">
                                            {post.questMinimap
                                                ? `Départ en [${post.questMinimap.x}, ${post.questMinimap.y}]${post.questMinimap.subAreaName ? ` · ${post.questMinimap.subAreaName}` : post.questMinimap.worldName ? ` · ${post.questMinimap.worldName}` : ""}`
                                                : post.questImageUrl
                                                    ? "Carte de lancement (asset du jeu)"
                                                    : "Carte de lancement non disponible"}
                                        </p>
                                        {post.questNpc && (
                                            <p className="text-caption text-muted-foreground truncate">
                                                Aller voir{" "}
                                                <span className="font-semibold text-foreground/90">{post.questNpc.name}</span>
                                            </p>
                                        )}
                                    </div>
                                    {post.questMinimap && (
                                        <a
                                            href={post.questMinimap.grid.mapHref}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="shrink-0 text-caption font-semibold text-success transition-colors hover:text-success"
                                        >
                                            Carte →
                                        </a>
                                    )}
                                </div>
                            </div>
                        )}

                        {/* Multi-donjons : liste de la session (#26) */}
                        {isMulti && (
                            <div className="space-y-2">
                                <p className="text-caption text-muted-foreground font-bold flex items-center gap-1.5"><Layers className="w-3.5 h-3.5" /> Donjons de la session</p>
                                {stats.map((s) => {
                                    const d = multiDungeons[s.index];
                                    const myRow = myParticipations.find((p) => (p.dungeonIndex ?? -1) === s.index);
                                    const ticked = targets.includes(s.index);
                                    const classesForDungeon: string[] = (d?.requiredClasses?.length ? d.requiredClasses : (post.requiredClasses ?? []));
                                    const open = openDungeons.includes(s.index);
                                    return (
                                    <div key={d?.dungeonId ?? s.index} className="rounded-lg bg-surface/50 border border-border/70 overflow-hidden">
                                        {/* En-tête toujours visible (nom, places) : cliquer replie/déplie. */}
                                        <button type="button" onClick={() => toggleDungeonOpen(s.index)}
                                            className="w-full flex items-center gap-2.5 p-2.5 text-left hover:bg-surface/70 transition-colors">
                                            {d?.imageUrl ? (
                                                <img loading="lazy" decoding="async" src={d.imageUrl} alt="" className="w-9 h-9 rounded-lg object-contain bg-background border border-border/70 shrink-0 p-0.5" />
                                            ) : (
                                                <span className="w-9 h-9 rounded-lg bg-background border border-border/70 shrink-0 flex items-center justify-center text-muted-foreground">
                                                    <Swords className="w-4 h-4" />
                                                </span>
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-bold text-foreground truncate">{d?.name}</p>
                                                <p className="text-caption text-muted-foreground font-mono">
                                                    Lvl {d?.level}
                                                    {(d?.wantedAchievementIds?.length ?? 0) > 0 && ` · ${d!.wantedAchievementIds!.length} succès`}
                                                    {classesForDungeon.length > 0 && ` · ${classesForDungeon.length} classe${classesForDungeon.length > 1 ? "s" : ""}`}
                                                    {d?.targetDate ? ` · ${formatDjDateLabel(d.targetDate, { shortMonth: true }) ?? ""}` : ""}
                                                </p>
                                            </div>
                                            <span className={cn(
                                                "text-caption font-mono font-bold shrink-0 px-2 py-1 rounded-lg border",
                                                s.isFull
                                                    ? "text-warning border-warning/30 bg-warning/10"
                                                    : "text-success border-success/30 bg-success/10"
                                            )}>
                                                {s.acceptedCount}/{s.maxMembers}
                                            </span>
                                            {isDjDungeonClosed(d) && (
                                                <span className="text-caption font-bold text-success shrink-0">Clôturé</span>
                                            )}
                                            <span className="text-caption font-mono font-bold text-muted-foreground shrink-0">#{s.index + 1}</span>
                                            <ChevronDown className={cn("w-4 h-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
                                        </button>
                                        {open && (
                                        <div className="px-2.5 pb-2.5 space-y-2.5">
                                            {/* Clôture UNITAIRE de ce donjon : modale de validation des
                                                succès de CE donjon, puis suppression de son message
                                                Discord (les autres donjons restent ouverts). */}
                                            {isDjDungeonClosed(d) ? (
                                                <p className="flex items-center gap-1.5 text-caption font-bold text-success">
                                                    <CheckCircle2 className="w-3.5 h-3.5" /> Donjon clôturé
                                                </p>
                                            ) : isOwner && (post.status === "OPEN" || post.status === "FULL") ? (
                                                <Button
                                                    size="sm"
                                                    variant="outline"
                                                    className="w-full h-8 text-caption font-bold gap-1.5 border-border/70"
                                                    onClick={() => { setCloseDungeonIndex(s.index); setIsCloseModalOpen(true); }}
                                                    disabled={isPending}
                                                    title="Clôturer ce donjon : bilan des succès de ce donjon, puis suppression de son message Discord"
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    Clôturer ce donjon
                                                </Button>
                                            ) : null}
                                            {/* Classes recherchées de CE donjon (#26) */}
                                            {classesForDungeon.length > 0 && (
                                                <div className="space-y-1">
                                                    <p className="text-caption font-bold text-muted-foreground">Classes recherchées</p>
                                                    <div className="flex gap-1.5 flex-wrap">
                                                        {classesForDungeon.map((c) => {
                                                            const classData = getClass(c);
                                                            return (
                                                                <span key={c} className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-lg bg-surface/70 border border-border/70 text-caption font-semibold text-foreground">
                                                                    {classData?.icon && (
                                                                        <img loading="lazy" decoding="async" src={classData.icon} alt="" className="w-4 h-4 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                                                                    )}
                                                                    {classData?.name || c}
                                                                </span>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Note de CE donjon (dungeonsJson[].message) */}
                                            {d?.message && (
                                                <p className="text-caption text-foreground italic bg-surface/60 border border-border/60 rounded-lg px-2.5 py-2 break-words [overflow-wrap:anywhere]">
                                                    &ldquo;{d.message}&rdquo;
                                                </p>
                                            )}

                                            {/* Succès visés de CE donjon (snapshot du post) */}
                                            {(d?.wantedAchievementIds?.length ?? 0) > 0 && (
                                                <div className="space-y-1">
                                                    <p className="text-caption font-bold text-muted-foreground">Succès visés</p>
                                                    <div className="flex gap-1.5 flex-wrap">
                                                        {(d!.achievements ?? [])
                                                            .filter((a) => d!.wantedAchievementIds!.includes(a.id))
                                                            .map((a) => (
                                                                <span key={a.id} className="inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-lg bg-surface/70 border border-border/70 text-caption font-semibold text-foreground">
                                                                    <AchievementIcon iconUrl={a.iconUrl} slug={a.slug ?? null} size={16} />
                                                                    {a.name}
                                                                </span>
                                                            ))}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Roster de CE donjon : créateur + inscrits, puis la file (actions par personne) */}
                                            <div className="space-y-1.5">
                                                <p className="text-caption font-bold text-muted-foreground">
                                                    Inscrits ({s.acceptedCount}/{s.maxMembers})
                                                </p>
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <span className="text-caption font-semibold text-foreground">{displayName(post.profile)}</span>
                                                    <span className="text-caption text-muted-foreground">créateur</span>
                                                    <FitPill profileId={post.profileId} target={targetForDungeon(s.index)} variant="compact" />
                                                    {s.accepted.map((p) => (
                                                        <span key={p.id} className="inline-flex flex-wrap items-center gap-1.5">
                                                            <PseudoChip pseudo={displayName(p.profile)} classe={p.classe} className="text-caption font-semibold text-foreground" />
                                                            <FitPill profileId={p.profile.id} target={targetForDungeon(s.index)} variant="compact" />
                                                        </span>
                                                    ))}
                                                    {s.accepted.length === 0 && (
                                                        <span className="text-caption text-muted-foreground italic">personne d&apos;autre pour l&apos;instant</span>
                                                    )}
                                                </div>
                                                {s.pending.length > 0 && (
                                                    <div className="space-y-1">
                                                        <p className="text-caption font-mono text-warning flex items-center gap-1">
                                                            <AlarmClock className="w-3 h-3" /> En attente ({s.pending.length})
                                                        </p>
                                                        {s.pending.map((p) => (
                                                            <div key={p.id} className="flex items-center justify-between gap-2 bg-surface/40 rounded-lg px-2 py-1.5 border border-border/60">
                                                                <PseudoChip pseudo={displayName(p.profile)} classe={p.classe} className="text-caption font-semibold text-foreground min-w-0 truncate" />
                                                                {(isOwner || isAdmin) && post.status === "OPEN" && (
                                                                    <div className="flex gap-1 shrink-0">
                                                                        {s.spotsLeft > 0 && (
                                                                            <Button size="icon" variant="ghost"
                                                                                className="w-7 h-7 text-success hover:bg-success/20 hover:text-success rounded-md"
                                                                                onClick={() => handleAccept(p.id)} disabled={isPending}
                                                                                title="Accepter dans ce donjon">
                                                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                                            </Button>
                                                                        )}
                                                                        <Button size="icon" variant="ghost"
                                                                            className="w-7 h-7 text-danger hover:bg-danger/20 hover:text-danger rounded-md"
                                                                            onClick={() => handleReject(p.id)} disabled={isPending}
                                                                            title="Refuser">
                                                                            <Trash2 className="w-3.5 h-3.5" />
                                                                        </Button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        {!isOwner && isJoinablePost && (
                                            myRow ? (
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className={cn(
                                                        "px-2 py-0.5 rounded-full text-caption font-mono font-semibold border",
                                                        myRow.status === "ACCEPTED"
                                                            ? "bg-success/10 border-success/20 text-success"
                                                            : "bg-warning/10 border-warning/20 text-warning"
                                                    )}>
                                                        {myRow.status === "ACCEPTED" ? "Inscrit" : "En file d'attente"}
                                                    </span>
                                                    <Button size="sm" variant="outline"
                                                        className="h-8 px-2.5 text-xs font-bold rounded-lg border-danger/40 bg-danger/10 text-danger hover:bg-danger/20 hover:text-danger"
                                                        onClick={() => handleLeave(s.index)} disabled={isPending}>
                                                        <LogOut className="w-3.5 h-3.5 mr-1" /> Se désinscrire
                                                    </Button>
                                                </div>
                                            ) : (
                                                <Button size="sm" variant="outline"
                                                    className={cn(
                                                        "h-8 px-2.5 text-xs font-bold rounded-lg",
                                                        ticked
                                                            ? "border-success/50 bg-success/15 text-success hover:bg-success/25"
                                                            : "border-border/70 bg-surface/80 text-foreground hover:bg-surface"
                                                    )}
                                                    onClick={() => toggleTarget(s.index)} disabled={isPending}>
                                                    {ticked ? <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> : <LogIn className="w-3.5 h-3.5 mr-1" />}
                                                    {ticked ? "Donjon visé" : "Rejoindre ce donjon"}
                                                </Button>
                                            )
                                        )}
                                        </div>
                                        )}
                                    </div>
                                    );
                                })}

                                {/* Inscriptions « sans donjon » (antérieures à la reprise #26) :
                                    visibles et résiliables, jamais silencieuses. */}
                                {myLegacy.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-warning/30 bg-warning/10">
                                        <span className="text-caption text-warning font-semibold">
                                            {`Ton inscription « sans donjon » (${myLegacy.length}) n'est rattachée à aucun donjon précis.`}
                                        </span>
                                        <Button size="sm" variant="outline"
                                            className="h-8 px-2.5 text-xs font-bold rounded-lg border-danger/40 bg-danger/10 text-danger hover:bg-danger/20 hover:text-danger"
                                            onClick={() => handleLeave(null)} disabled={isPending}>
                                            <LogOut className="w-3.5 h-3.5 mr-1" /> Se désinscrire
                                        </Button>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Message — post simple (en multi, la note vit **dans** son donjon) */}
                        {!isMulti && post.message && (
                            <div className="bg-surface/40 rounded-lg p-3.5 border border-border/70 border-l-2 border-l-success/60 min-w-0">
                                <p className="text-sm text-foreground leading-relaxed italic opacity-90 break-words [overflow-wrap:anywhere] break-all">
                                    &ldquo;{post.message.length > 200 ? `${post.message.slice(0, 200)}…` : post.message}&rdquo;
                                </p>
                            </div>
                        )}

                        {/* Wanted achievements */}
                        {post.wantedAchievementIds.length > 0 && post.dungeon && (
                            <div className="space-y-2">
                                <p className="text-caption text-muted-foreground font-bold flex items-center gap-1.5"><DofusUiIcon name="trophy" size={14} /> Succès visés</p>
                                <div className="flex gap-2 flex-wrap">
                                    {post.dungeon.achievements
                                        .filter((a) => post.wantedAchievementIds.includes(a.id))
                                        .map((a) => (
                                             <div key={a.id} className="flex items-center gap-2 bg-surface/50 border border-border/70 rounded-lg px-2.5 py-1.5 hover:border-success/30 transition-colors">
                                                <AchievementIcon iconUrl={a.challenge.iconUrl} slug={a.challenge.slug ?? null} size={16} />
                                                <span className="text-xs text-foreground font-semibold">{a.challenge.name}</span>
                                            </div>
                                        ))}
                                </div>
                            </div>
                        )}

                        {/* Required classes */}
                        {/* Classes demandées — post simple (en multi, elles sont **par donjon**) */}
                        {!isMulti && post.requiredClasses && post.requiredClasses.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-caption text-muted-foreground font-bold flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Classes demandées</p>
                                <div className="flex gap-1.5 flex-wrap">
                                    {post.requiredClasses.map((c) => {
                                        const classData = getClass(c);
                                        return (
                                            <div key={c} className="flex items-center bg-surface/50 border border-border/70 rounded-lg py-1 px-2.5 gap-1.5">
                                                <div className="w-4 h-4 rounded overflow-hidden">
                                                    <img loading="lazy" decoding="async" src={classData?.icon} alt={classData?.name || c} className="w-full h-full object-contain" onError={(e) => e.currentTarget.style.display = 'none'} />
                                                </div>
                                                <span className="text-caption text-foreground font-medium">{classData?.name || c}</span>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Inscriptions par le créateur — même règle serveur que l'inscription
                            directe (capacité par donjon, file d'attente, notification, miroirs). */}
                        {isJoinablePost && (isOwner || isAdmin) && (
                            <QuickAddMember
                                key={post.id}
                                title="Inscrire un membre"
                                hint={isMulti
                                    ? "Le membre sera inscrit aux donjons cochés (file d'attente si le donjon est complet)."
                                    : "Inscription d'office — file d'attente si le groupe est complet."}
                                loadMembers={async () => {
                                    const res = await getDjGuildMembersForClose(guildId);
                                    if (!res.success || !res.data) {
                                        return { success: false, error: res.error || "Impossible de charger les membres." };
                                    }
                                    const already = new Set(post.participants.map((p) => p.profile.id));
                                    return {
                                        success: true,
                                        data: res.data
                                            .filter((m) => m.id !== post.profileId && (isMulti || !already.has(m.id)))
                                            .map((m) => ({ id: m.id, name: m.name, image: m.image, classes: m.classes })),
                                    };
                                }}
                                onAdd={async (member, classe) => {
                                    const res = await addDjParticipantByCreator(guildId, post.id, member.id, {
                                        dungeonIndexes: isMulti ? addDungeonIndexes : null,
                                        classe,
                                    });
                                    if (!res.success) {
                                        return { success: false, error: res.error || "Inscription impossible." };
                                    }
                                    const data = (res as { data?: { waitlisted?: boolean; joined?: number } }).data;
                                    const waitlisted = Boolean(data?.waitlisted);
                                    const joined = data?.joined ?? 1;
                                    return {
                                        success: true,
                                        message: waitlisted
                                            ? "Membre placé en file d'attente."
                                            : `Membre inscrit${joined > 1 ? ` (${joined} donjons)` : ""}.`,
                                    };
                                }}
                                extra={isMulti ? () => (
                                    <fieldset className="space-y-2">
                                        <legend className="text-caption font-semibold text-muted-foreground">
                                            Donjons visés
                                        </legend>
                                        <div className="flex flex-wrap gap-2">
                                            {stats.map((s) => {
                                                const checked = addDungeonIndexes.includes(s.index);
                                                return (
                                                    <label
                                                        key={s.index}
                                                        className={cn(
                                                            "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                                                            checked
                                                                ? "border-success/50 bg-success/15 text-success"
                                                                : "border-border/70 bg-surface/70 text-muted-foreground hover:text-foreground"
                                                        )}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={checked}
                                                            onChange={() => toggleAddDungeonIndex(s.index)}
                                                            className="accent-current"
                                                        />
                                                        <span className="min-w-0 truncate">
                                                            #{s.index + 1} {s.dungeon?.name}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </fieldset>
                                ) : undefined}
                                submitDisabled={isMulti && addDungeonIndexes.length === 0}
                                onDone={() => {
                                    setAddDungeonIndexes([]);
                                    onRefresh();
                                }}
                            />
                        )}

                        <PostDatePollSection
                            guildId={guildId}
                            sourceType="DJ_POST"
                            sourceId={post.id}
                        />

                        {/* Participants list — posts **simples** uniquement : en multi, chaque
                            donjon a son roster (inscrits, file, actions) dans l’accordéon ci-dessus. */}
                        {!isMulti && (
                        <div>
                            <div className="flex items-center justify-between gap-3 mb-2.5">
                                <p className="text-caption text-muted-foreground font-bold flex items-center gap-2">
                                    <Users className="w-3.5 h-3.5" /> Participants {isMulti ? "· par donjon" : `(${summary.label})`}
                                </p>
                            </div>
                            <div className="space-y-2">
                                {/* Creator row */}
                                <div className="flex items-center gap-3.5 bg-surface/60 rounded-lg p-3 border border-border/80">
                                    <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 ring-1 ring-border/80">
                                        {post.profile.user.image && <img loading="lazy" decoding="async" src={post.profile.user.image} alt="" className="w-full h-full object-cover" />}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <PseudoChip
                                                pseudo={displayName(post.profile)}
                                                classe={post.profile.classe}
                                                className="text-sm font-bold text-foreground"
                                            />
                                        </div>
                                        <span className="text-caption text-muted-foreground font-semibold flex items-center mt-0.5">
                                            <DofusUiIcon name="leader" size={12} className="mr-1" /> Créateur du groupe
                                        </span>
                                        <FitPill profileId={post.profileId} target={singleTarget} />
                                    </div>
                                </div>

                                {/* Participants ACCEPTED */}
                                {acceptedParticipants.map((p) => (
                                    <div key={p.id} className="flex flex-col sm:flex-row sm:items-center gap-3 bg-surface/40 rounded-lg p-3 border border-border/60 hover:bg-surface/60 hover:border-success/30 transition-all group">
                                        <div className="flex items-center gap-3.5 flex-1 min-w-0">
                                            <div className="w-10 h-10 rounded-full overflow-hidden bg-elevated shrink-0 ring-1 ring-border/70">
                                                {p.profile.user.image && <img loading="lazy" decoding="async" src={p.profile.user.image} alt="" className="w-full h-full object-cover" />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <PseudoChip
                                                        pseudo={displayName(p.profile)}
                                                        classe={p.classe}
                                                        className="text-sm font-bold text-foreground"
                                                    />
                                                    {isMulti && (p.dungeonIndex != null && multiDungeons[p.dungeonIndex]?.name ? (
                                                        <Badge variant="outline" className="text-caption h-4 border-border/60 text-muted-foreground px-1.5 max-w-[120px] truncate">
                                                            {multiDungeons[p.dungeonIndex].name}
                                                        </Badge>
                                                    ) : (
                                                        <Badge variant="outline" className="text-caption h-4 border-warning/40 text-warning px-1.5">
                                                            Sans donjon
                                                        </Badge>
                                                    ))}
                                                </div>
                                                <p className="text-caption text-muted-foreground mt-0.5">
                                                    Inscrit {format(new Date(p.createdAt), "d MMM à HH:mm", { locale: fr })}
                                                </p>
                                                {p.message && <p className="text-caption text-muted-foreground italic truncate mt-0.5 leading-tight">&ldquo;{p.message}&rdquo;</p>}
                                                {!isMulti && <FitPill profileId={p.profile.id} target={singleTarget} />}
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-success/10 border border-success/20 text-success">
                                                Inscrit
                                            </span>
                                            {/* Self leave button — visible only for the current participant */}
                                            {p.profile.id === currentProfileId && post.status === "OPEN" && (
                                                <Button size="sm" variant="outline"
                                                    className="border-danger/40 bg-danger/10 text-danger hover:bg-danger/20 hover:text-danger h-8 px-2.5 text-xs font-bold rounded-lg"
                                                    onClick={() => handleLeave(p.dungeonIndex ?? null)} disabled={isPending}
                                                    title="Se désinscrire">
                                                    <LogOut className="w-3.5 h-3.5 mr-1" />
                                                    Quitter
                                                </Button>
                                            )}
                                            {/* Owner / admin actions */}
                                            {(isOwner || isAdmin) && p.profile.id !== currentProfileId && post.status === "OPEN" && (
                                                <div className="flex gap-1 shrink-0 bg-surface/80 rounded-lg border border-border/70 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity p-0.5">
                                                    <Button size="icon" variant="ghost"
                                                        className="w-8 h-8 text-danger hover:bg-danger/20 hover:text-danger rounded-md"
                                                        onClick={() => handleReject(p.id)} disabled={isPending}
                                                        title="Retirer du groupe">
                                                        <Trash2 className="w-4 h-4" />
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}

                                {acceptedParticipants.length === 0 && (
                                    <p className="text-center text-sm text-muted-foreground py-4">Aucun participant inscrit pour l'instant</p>
                                )}
                            </div>

                            {/* File d'attente (PENDING) */}
                            {pendingParticipants.length > 0 && (
                                <div className="mt-4">
                                    <p className="text-caption text-muted-foreground font-bold mb-2 flex items-center gap-2">
                                        <AlarmClock className="w-3.5 h-3.5 text-warning" /> File d'attente ({pendingParticipants.length})
                                    </p>
                                    <div className="space-y-1.5">
                                        {pendingParticipants.map((p, idx) => (
                                            <div key={p.id} className="flex flex-col sm:flex-row sm:items-center gap-3 bg-surface/40 rounded-lg p-3 border border-border/60 hover:bg-surface/60 transition-colors group">
                                                <div className="flex items-center gap-3.5 flex-1 min-w-0">
                                                    <div className="relative">
                                                        <div className="w-10 h-10 rounded-full overflow-hidden bg-elevated shrink-0 ring-1 ring-border/70">
                                                            {p.profile.user.image && <img loading="lazy" decoding="async" src={p.profile.user.image} alt="" className="w-full h-full object-cover" />}
                                                        </div>
                                                        <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full border border-border/70 bg-elevated text-foreground text-caption font-bold flex items-center justify-center">{idx + 1}</span>
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center gap-2 flex-wrap">
                                                            <PseudoChip
                                                                pseudo={displayName(p.profile)}
                                                                classe={p.classe}
                                                                className="text-sm font-bold text-foreground"
                                                            />
                                                        </div>
                                                        <p className="text-caption text-muted-foreground mt-0.5">
                                                            En attente depuis {format(new Date(p.createdAt), "d MMM à HH:mm", { locale: fr })}
                                                        </p>
                                                        {p.message && <p className="text-caption text-muted-foreground italic truncate mt-0.5 leading-tight">&ldquo;{p.message}&rdquo;</p>}
                                                        {!isMulti && <FitPill profileId={p.profile.id} target={singleTarget} />}
                                                    </div>
                                                </div>
                                                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                                                    {/* Owner actions */}
                                                    {(isOwner || isAdmin) && post.status === "OPEN" && (
                                                        <div className="flex gap-1 shrink-0 bg-surface/80 rounded-lg border border-border/70 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity p-0.5">
                                                            {spotsLeftFor(p.dungeonIndex) > 0 && (
                                                                <Button size="icon" variant="ghost"
                                                                    className="w-8 h-8 text-success hover:bg-success/20 hover:text-success rounded-md"
                                                                    onClick={() => handleAccept(p.id)} disabled={isPending}
                                                                    title="Accepter dans le groupe">
                                                                    <CheckCircle2 className="w-4 h-4" />
                                                                </Button>
                                                            )}
                                                            <Button size="icon" variant="ghost"
                                                                className="w-8 h-8 text-danger hover:bg-danger/20 hover:text-danger rounded-md"
                                                                onClick={() => handleReject(p.id)} disabled={isPending}
                                                                title="Refuser">
                                                                <Trash2 className="w-4 h-4" />
                                                            </Button>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                        )}

                        {/* Candidature — post multi : on **coche les donjons visés** (jamais un
                            « global » invisible) ; post simple : un seul groupe, comme avant. */}
                        {canJoin && (
                            <div className="border-t border-border/70 pt-6 space-y-4">
                                <p className="text-caption text-muted-foreground font-bold">
                                    {isMulti
                                        ? `Candidature${targets.length > 0 ? ` — ${targets.length} donjon${targets.length > 1 ? "s" : ""} visé${targets.length > 1 ? "s" : ""}` : ""}`
                                        : stats[0].spotsLeft > 0 ? "Candidature" : "Rejoindre la file d'attente"}
                                </p>
                                {isMulti && (
                                    <div className="bg-surface/50 rounded-lg p-3.5 border border-border/70 space-y-2">
                                        <label className="text-caption text-muted-foreground font-bold block">Donjons visés</label>
                                        <div className="flex flex-wrap gap-2">
                                            {joinable.map((s) => {
                                                const isTicked = targets.includes(s.index);
                                                return (
                                                    <button key={s.index} type="button" onClick={() => toggleTarget(s.index)}
                                                        className={cn(
                                                            "flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-all",
                                                            isTicked
                                                                ? "border-success bg-success/15 text-success"
                                                                : "border-border/60 bg-surface/70 text-muted-foreground hover:border-border hover:text-foreground"
                                                        )}>
                                                        {isTicked ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span className="w-3.5 h-3.5 rounded border border-border/70" />}
                                                        <span className="max-w-[150px] truncate">#{s.index + 1} {s.dungeon?.name}</span>
                                                        <span className={cn("font-mono", s.isFull ? "text-warning" : "text-success")}>
                                                            {s.isFull ? "file" : `${s.spotsLeft} dispo${s.spotsLeft > 1 ? "s" : ""}`}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                        {joinable.some((s) => s.isFull) && (
                                            <p className="text-caption text-warning">
                                                Un donjon complet t&apos;inscrit en file d&apos;attente de ce donjon précis.
                                            </p>
                                        )}
                                    </div>
                                )}
                                {targetsAllFull && (
                                    <div className="flex items-start gap-2.5 bg-warning/10 border border-warning/20 rounded-lg px-3.5 py-3">
                                        <AlarmClock className="w-4 h-4 text-warning mt-0.5 shrink-0" />
                                        <p className="text-xs text-foreground leading-relaxed">
                                            {isMulti
                                                ? <>Les donjons visés sont <strong>complets</strong>. Tu rejoindras leur file d&apos;attente — si une place se libère, le créateur pourra t&apos;accepter.</>
                                                : <>Le groupe est <strong>complet</strong>. Tu peux rejoindre la file d&apos;attente — si une place se libère, le créateur pourra t&apos;accepter.</>}
                                        </p>
                                    </div>
                                )}
                                {joinWarning && joinWarning.length > 0 && (
                                    <div
                                        role="alert"
                                        className="rounded-lg border border-warning/30 bg-warning/10 p-3.5 space-y-2.5"
                                    >
                                        <p className="text-xs text-foreground leading-relaxed">
                                            Tu as déjà validé{" "}
                                            <strong>{joinWarning.join(", ")}</strong> sur ce groupe.
                                            Tu veux quand même postuler ? Tu viendras peut-être juste pour aider.
                                        </p>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <Button
                                                type="button"
                                                size="sm"
                                                onClick={() => {
                                                    setJoinWarning(null);
                                                    submitJoin();
                                                }}
                                                disabled={isPending}
                                                className="min-h-11"
                                            >
                                                Confirmer ma candidature
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                onClick={() => setJoinWarning(null)}
                                                disabled={isPending}
                                                className="min-h-11"
                                            >
                                                Annuler
                                            </Button>
                                        </div>
                                    </div>
                                )}
                                <div className="bg-surface/50 rounded-lg p-4 border border-border/70 grid grid-cols-1 gap-4">
                                    <div>
                                        <label className="text-caption text-muted-foreground font-bold block mb-2">Ta classe</label>
                                        <div className="grid grid-cols-7 sm:grid-cols-10 gap-2 p-2 rounded-lg bg-surface/70 border border-border/60">
                                            {DOFUS_CLASSES.map((c) => {
                                                const isSelected = classe === c.name;
                                                return (
                                                    <button
                                                        key={c.id}
                                                        type="button"
                                                        title={c.name}
                                                        onClick={() => setClasse(isSelected ? "" : c.name)}
                                                        className={cn(
                                                            "aspect-square rounded-lg flex items-center justify-center transition-all border group/class",
                                                            isSelected
                                                                ? "border-success bg-success/20 z-10 ring-1 ring-success/40"
                                                                : "border-border/40 opacity-40 hover:opacity-100 hover:bg-surface hover:border-border"
                                                        )}
                                                    >
                                                        <img loading="lazy" decoding="async"
                                                            src={c.icon}
                                                            alt={c.name}
                                                            className="w-7 h-7 object-contain transition-colors"
                                                            onError={(e) => e.currentTarget.style.display = 'none'}
                                                        />
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-caption text-muted-foreground font-bold block">Message (opt.)</label>
                                            <span className="text-[11px] font-mono text-muted-foreground">{message.length}/200</span>
                                        </div>
                                        <input
                                            type="text"
                                            value={message}
                                            maxLength={200}
                                            onChange={(e) => setMessage(e.target.value.slice(0, 200))}
                                            placeholder="Ex: Dispo toute la soirée, j'ai le stuff..."
                                            className="w-full bg-surface/60 border border-border/70 rounded-lg px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-success/40 focus:ring-1 focus:ring-success/20"
                                        />
                                    </div>
                                </div>
                                <Button
                                    className={cn(
                                        "w-full font-bold h-11 rounded-lg transition-all cursor-pointer",
                                        isMulti && targets.length === 0
                                            ? "bg-surface/60 text-muted-foreground border border-border/70"
                                            : targetsAllFull
                                                ? "bg-warning/15 text-warning border border-warning/30 hover:bg-warning/20 hover:text-warning"
                                                : "bg-success hover:bg-success/90 text-success-foreground  border border-success/40"
                                    )}
                                    onClick={handleJoin}
                                    disabled={isPending || (isMulti && targets.length === 0)}
                                >
                                    <LogIn className="w-4 h-4 mr-2" />
                                    {isMulti
                                        ? targets.length > 0
                                            ? `Envoyer ma candidature — ${targets.length} donjon${targets.length > 1 ? "s" : ""}`
                                            : "Choisis au moins un donjon"
                                        : targetsAllFull ? "Rejoindre la file d'attente" : "Envoyer ma candidature"}
                                </Button>
                            </div>
                        )}

                        {/* Mes inscriptions — **une par donjon** en multi (#26). Avant, un seul
                            état global : impossible de voir (ni de retirer) un donjon précis. */}
                        {!isOwner && myParticipations.length > 0 && (
                            <div className="border-t border-border/70 pt-5 space-y-2">
                                <p className="text-caption text-muted-foreground font-bold">Mes inscriptions</p>
                                {myParticipations.map((p) => {
                                    const dungeonName = p.dungeonIndex != null ? multiDungeons[p.dungeonIndex]?.name : null;
                                    return (
                                        <div key={p.id} className="flex items-center justify-between gap-3">
                                            <div className="flex items-center gap-2 min-w-0">
                                                <span className={cn("text-sm font-semibold flex items-center gap-2 shrink-0", p.status === "ACCEPTED" ? "text-success" : "text-warning")}>
                                                    {p.status === "ACCEPTED" ? <CheckCircle2 className="w-4 h-4" /> : <AlarmClock className="w-4 h-4" />}
                                                    {p.status === "ACCEPTED" ? "Inscrit" : "En file d'attente"}
                                                </span>
                                                <span className={cn("text-xs truncate", dungeonName ? "text-muted-foreground" : "text-warning")}>
                                                    {dungeonName ? `· ${dungeonName}` : isMulti ? "· sans donjon" : ""}
                                                </span>
                                            </div>
                                            <Button size="sm" variant="outline" onClick={() => handleLeave(p.dungeonIndex ?? null)} disabled={isPending}
                                                className="shrink-0 border-danger/40 bg-danger/10 text-danger hover:bg-danger/20 hover:text-danger rounded-lg">
                                                <LogOut className="w-4 h-4 mr-1.5" /> Se désinscrire
                                            </Button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {/* Stand-by (30/10/2026) : l'état est visible par tous (le groupe est
                            gelé), l'action reste réservée au créateur ou à un admin. */}
                        {isStandByActive(post.standBy) && (
                            <div className="rounded-lg border border-border/70 bg-surface/60 px-3 py-2 text-sm text-muted-foreground">
                                ⏸️ <span className="text-foreground font-semibold">En stand-by</span>
                                {standByAuthorName(post.standBy) ? ` par ${standByAuthorName(post.standBy)}` : ""}
                                {" — "}rappels et relances suspendus, inscriptions ouvertes.
                            </div>
                        )}

                        {/* Actions du créateur, d'un admin ou du staff Donjons & Quêtes : TERMINER. */}
                        {(isOwner || isAdmin || canCloseOthers) && (post.status === "OPEN" || post.status === "FULL") && (
                            <div className="border-t border-border/70 pt-5 flex flex-wrap gap-3">
                                {isOwner && (
                                    <>
                                        {post.isDiscordPublished && post.discordMessageId && acceptedParticipants.length > 0 && (
                                            <Button
                                                variant="outline"
                                                className="h-11 rounded-lg border-warning/30 bg-warning/10 px-4 font-semibold text-warning hover:bg-warning/15 hover:text-warning"
                                                onClick={() => setIsReminderModalOpen(true)}
                                                disabled={isPending}
                                                title="Envoyer une relance personnalisée aux participants"
                                            >
                                                <Bell className="w-4 h-4 mr-2" />
                                                Relancer
                                            </Button>
                                        )}
                                        <Button
                                            variant="outline"
                                            className="h-11 min-w-[180px] flex-1 rounded-lg border-border bg-surface/60 font-semibold text-foreground hover:bg-surface hover:text-foreground"
                                            onClick={() => setIsEditModalOpen(true)}
                                            disabled={isPending}
                                        >
                                            <Pencil className="w-4 h-4 mr-2" />
                                            Modifier le groupe
                                        </Button>
                                    </>
                                )}
                                {/* Posts dont le message d'ouverture porte **encore tout** (ancien
                                    format : N embeds + N rangées) ou dont un message de donjon
                                    manque : on republie en « un message par donjon ». Visible
                                    créateur **et** admin — c'est un outil de reprise, jamais un
                                    réglage (disparaît dès que le format est bon). */}
                                {(isOwner || isAdmin) && isMulti && post.isDiscordPublished && post.discordMessageId && !hasPerDungeonLayout && (
                                    <Button
                                        variant="outline"
                                        className="h-11 rounded-lg border-border bg-surface/60 px-4 font-semibold text-foreground hover:bg-surface hover:text-foreground"
                                        onClick={handleRepublishLayout}
                                        disabled={isPending}
                                        title="Réparer le post Discord : un message par donjon (le message d'ouverture devient le chapeau, les anciens messages de donjon sont remplacés)"
                                    >
                                        <Layers className="w-4 h-4 mr-2" />
                                        Republier en 1 msg/donjon
                                    </Button>
                                )}
                                {/* Reprise de lead (lot B) : un inscrit accepté reprend le groupe
                                    quand le créateur s'en va. Liste = les autres inscrits only. */}
                                {(isOwner || isAdmin) && acceptedParticipants.length > 0 && (
                                    <div className="w-full flex flex-col sm:flex-row gap-2">
                                        <Select
                                            value={transferTarget || undefined}
                                            onValueChange={setTransferTarget}
                                            disabled={isPending}
                                        >
                                            <SelectTrigger
                                                aria-label="Nouveau lead du groupe"
                                                className="h-11 w-full flex-1 min-w-0 rounded-lg border-border bg-surface/60 px-3 text-sm text-foreground"
                                            >
                                                <SelectValue placeholder="Transférer le lead à…" />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {acceptedParticipants.map((p) => (
                                                    <SelectItem key={p.profile.id} value={p.profile.id}>
                                                        {displayName(p.profile)}
                                                    </SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                        <Button
                                            variant="outline"
                                            className="h-11 rounded-lg border-border bg-surface/60 px-4 font-semibold"
                                            onClick={handleTransferLead}
                                            disabled={!transferTarget || isPending}
                                        >
                                            <Crown className="w-4 h-4 mr-2" /> Transférer
                                        </Button>
                                    </div>
                                )}
                                {(isOwner || isAdmin) && (
                                    <Button
                                        variant="outline"
                                        className="h-11 min-w-[160px] flex-1 rounded-lg border-border bg-surface/60 font-semibold text-foreground hover:bg-surface hover:text-foreground"
                                        onClick={handleToggleStandBy}
                                        disabled={isPending}
                                        title="Suspendre les rappels et les relances sans fermer le groupe"
                                    >
                                        {isStandByActive(post.standBy)
                                            ? <><Play className="w-4 h-4 mr-2" /> Reprendre</>
                                            : <><Pause className="w-4 h-4 mr-2" /> Stand-by</>}
                                    </Button>
                                )}
                                <Button
                                    className="h-11 min-w-[180px] flex-1 rounded-lg border border-success/30 bg-success font-semibold text-success-foreground hover:bg-success/90"
                                    onClick={() => { setCloseDungeonIndex(null); setIsCloseModalOpen(true); }}
                                    disabled={isPending}
                                    title={isOwner ? "Terminer le post (bilan + clôture Discord)" : isAdmin ? "Fermer le post (admin)" : "Fermer le post (staff)"}
                                >
                                    <CheckCircle2 className="w-4 h-4 mr-2" />
                                    {isOwner ? "Terminer le post" : "Fermer le post"}
                                </Button>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {isOwner && (
                <DjEditModal
                    isOpen={isEditModalOpen}
                    post={post}
                    guildId={guildId}
                    onClose={() => setIsEditModalOpen(false)}
                    onSaved={() => { onRefresh(); }}
                />
            )}
            {isOwner && (
                <DjReminderModal
                    isOpen={isReminderModalOpen}
                    post={post}
                    guildId={guildId}
                    onClose={() => setIsReminderModalOpen(false)}
                />
            )}
            {/* Clôture : ouverte depuis la fiche comme depuis la carte (même modale,
                même bilan) — un seul chemin de code pour terminer un post. */}
            {(isOwner || isAdmin || canCloseOthers) && (
                <DjCloseModal
                    isOpen={isCloseModalOpen}
                    post={post}
                    guildId={guildId}
                    dungeonIndex={closeDungeonIndex}
                    adminMode={!isOwner && Boolean(isAdmin || canCloseOthers)}
                    onClose={() => setIsCloseModalOpen(false)}
                    onClosed={() => {
                        setIsCloseModalOpen(false);
                        onRefresh();
                        // Clôture d'UN donjon : la fiche reste ouverte (on peut enchaîner sur un
                        // autre donjon). Clôture du groupe entier : on ferme la fiche, comme avant.
                        if (closeDungeonIndex === null) onClose();
                        setCloseDungeonIndex(null);
                    }}
                />
            )}
        </>
    );
}
