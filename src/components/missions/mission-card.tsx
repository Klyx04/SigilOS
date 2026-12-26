'use client'

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
    Upload,
    Users,
    Search,
    ExternalLink,
    CheckCircle2,
    Hourglass,
    XCircle,
    Loader2,
    ShieldCheck,
    Trophy,
    Calendar as CalendarIcon
} from "lucide-react";
import { Mission, MissionCategory, MissionInterest, UserProfile, User, Submission } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleMissionInterest, cancelMissionSubmission, getMissionValidators } from "@/server/actions/mission-actions";
import { toast } from "sonner";
import Image from "next/image";
import Link from "next/link";
import { ProofUploadDialog } from "./proof-upload-dialog";
import { MissionArtworkImage } from "./mission-artwork-image";
import { resolveMissionArtwork } from "@/lib/mission-artwork";
import { CATEGORY_CONFIG } from "@/lib/mission-config";
import { describeMissionObjective } from "@/lib/mission-description";
import { MissionCategoryIcon } from "@/components/shared/mission-category-icon";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

// --- Props ---

interface MissionCardProps {
    mission: Mission & {
        interests: (MissionInterest & {
            profile: UserProfile & {
                user: User | null
            }
        })[];
        submissions?: Submission[];
    };
    currentUserId: string;
    guildId: string;
    onInterestClick?: (missionId: string) => void;
    isRestricted?: boolean;
    linkedEvent?: { id: string, title: string, startDate: Date } | null;
    vitrineMode?: boolean;
    /** Masque le bouton PREUVE / upload pour les super-admins (God) — #204. */
    hideUpload?: boolean;
}

// --- Component ---

export function MissionCard({
    mission,
    currentUserId,
    guildId,
    onInterestClick,
    isRestricted,
    linkedEvent,
    vitrineMode = false,
    hideUpload = false
}: MissionCardProps) {
    const [isPending, startTransition] = useTransition();
    const [showUploadDialog, setShowUploadDialog] = useState(false);
    const [showValidators, setShowValidators] = useState(false);
    const [isLoadingValidators, setIsLoadingValidators] = useState(false);
    const [validatorsList, setValidatorsList] = useState<any[]>([]);
    const router = useRouter();

    const isInterested = mission.interests.some(i => i.profile.userId === currentUserId);
    const interestCount = mission.interests.length;

    const config = CATEGORY_CONFIG[mission.category];
    const payload = mission.payload as any;

    // Illustration — résolveur unique (Songes, Anomalies, familles, proxy donjon).
    // Plus de mapping local : `mission-card` ne construit aucun chemin lui-même.
    const artwork = resolveMissionArtwork({
        category: mission.category,
        title: mission.title,
        monsterId: payload?.monsterId ?? null,
        payload,
    });

    // OBJECTIF MANUEL (#152)
    const isManualObjective = mission.category === 'EVENT' && payload.eventType === 'OBJECTIF';

    // Submission status
    const userSubmission = mission.submissions?.[0];
    const isValidated = userSubmission?.status === "VALIDATED";
    const isPendingValidation = userSubmission?.status === "PENDING";
    const isRejected = userSubmission?.status === "REJECTED";

    // Display level
    const displayLevel = payload.level || getDefaultLevel((mission as any).rank || 1);

    // ------------------------------------------------------------------
    // EMPTY STATE
    // ------------------------------------------------------------------
    const isEventMonsterFilled = mission.category === 'EVENT' && payload.eventType === 'MONSTRE_SPECIAL' && payload.monsterName;
    const isEmpty = !mission.title && !isEventMonsterFilled && (
        (mission.category === 'DONJON' && !payload.dungeonName) ||
        (mission.category === 'REGULATION' && !payload.monsterName && !payload.familyName) ||
        (mission.category === 'ANOMALIE' && !payload.levelRange && !payload.type) ||
        (mission.category === 'SONGES' && !payload.difficulty && !payload.epreuve) ||
        (mission.category === 'EXPEDITION' && !payload.dungeonName) ||
        (mission.category === 'EVENT' && !payload.description && payload.eventType !== 'FRAGMENTS_ANOMALIE')
    );

    if (isEmpty) {
        return (
            <Card className="flex flex-col h-[180px] bg-surface/50 border border-border border-dashed items-center justify-center p-6 text-center space-y-3 rounded-lg">
                <div className="w-10 h-10 rounded-lg bg-elevated border border-border flex items-center justify-center">
                    <MissionCategoryIcon category={mission.category} className="w-5 h-5" />
                </div>
                <div className="space-y-0.5">
                    <h3 className="font-bold text-muted-foreground text-sm">Mission Mystère</h3>
                    <p className="text-xs text-muted-foreground/80">Dévoilée prochainement</p>
                </div>
            </Card>
        );
    }

    const handleCancel = async () => {
        if (!confirm("Voulez-vous vraiment annuler cette soumission ?")) return;

        startTransition(async () => {
            const result = await cancelMissionSubmission(mission.id);
            if (result.success) {
                toast.success("Soumission annulée.");
                router.refresh();
            } else {
                toast.error(result.error || "Erreur lors de l'annulation");
            }
        });
    };

    const handleToggleInterest = () => {
        startTransition(async () => {
            const result = await toggleMissionInterest(mission.id);
            if (result.success) {
                toast.success(isInterested ? "Intérêt retiré" : "Intérêt ajouté !");
                router.refresh();
            } else {
                toast.error(result.error || "Erreur");
            }
        });
    };

    const handleInterestBadgeClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (onInterestClick) {
            onInterestClick(mission.id);
        }
    };

    const handleShowValidators = async () => {
        setShowValidators(true);
        setIsLoadingValidators(true);
        try {
            const res = await getMissionValidators(guildId, mission.id);
            if (res.success && res.data) {
                setValidatorsList(res.data);
            }
        } catch {
            toast.error("Erreur chargement validateurs");
        } finally {
            setIsLoadingValidators(false);
        }
    };

    return (
        <Card className={cn(
            "group flex flex-col relative overflow-hidden transition-colors duration-200 rounded-lg border border-border bg-surface",
            "hover:border-border-strong",
            !vitrineMode && isValidated && "border-success/40 bg-success/[0.02]",
            !vitrineMode && isPendingValidation && "border-warning/40 bg-warning/[0.02]",
            !vitrineMode && isRejected && "border-danger/40 bg-danger/[0.02]"
        )}>
            {/* ----------------- HEADER : ruban de catégorie + titre (grammaire Dofus) ----------------- */}
            <div className="relative z-20 flex items-start gap-3 px-3.5 pt-3.5 sm:px-4 sm:pt-4">
                <div
                    className={cn(
                        "flex h-11 w-11 shrink-0 items-center justify-center rounded-tl-lg rounded-br-lg border border-l-2 border-t-2 bg-elevated/70 sm:h-12 sm:w-12",
                        config.borderColor
                    )}
                >
                    <MissionCategoryIcon category={mission.category} className="h-7 w-7 sm:h-8 sm:w-8" />
                </div>

                <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                        <h3
                            className="min-w-0 break-words text-[15px] font-bold leading-snug text-foreground sm:text-base"
                            title={mission.title || getAutoTitle(mission.category, payload)}
                        >
                            {mission.title || getAutoTitle(mission.category, payload)}
                        </h3>

                        {/* Status Badges */}
                        <div className="ml-auto flex shrink-0 items-center gap-1.5">
                            {!vitrineMode && isValidated && (
                                <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-success/15 text-success font-bold text-caption border border-success/30">
                                    <CheckCircle2 className="w-3 h-3" /> <span className="hidden sm:inline">VALIDÉ</span>
                                </div>
                            )}
                            {!vitrineMode && isPendingValidation && (
                                <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-warning/15 text-warning font-bold text-caption border border-warning/30">
                                    <Hourglass className="w-3 h-3" /> <span className="hidden sm:inline">ATTENTE</span>
                                </div>
                            )}
                            {!vitrineMode && isRejected && (
                                <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-danger/15 text-danger font-bold text-caption border border-danger/30">
                                    <XCircle className="w-3 h-3" /> <span className="hidden sm:inline">REFUSÉ</span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Meta: Rang & Niveau */}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex items-center gap-1 rounded border border-border bg-elevated/70 px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                            Rang <span className="font-mono text-xs text-foreground">{(mission as any).rank || 1}</span>
                        </span>
                        <span className="text-[11px] font-medium text-muted-foreground">
                            Niv. <span className="font-mono text-foreground/90">{displayLevel}</span>
                        </span>
                        {config.label && (
                            <span className={cn("text-[10px] font-bold", config.color)}>
                                {config.label}
                            </span>
                        )}
                    </div>
                </div>
            </div>

            {/* ----------------- CONTENT BODY ----------------- */}
            <div className="relative z-10 flex min-h-[120px] flex-1 gap-3 px-3.5 pb-3 pt-3 sm:min-h-[132px] sm:px-4 sm:pb-4">

                {/* Left Column: Real Colorful Illustration */}
                <div className="relative flex w-24 shrink-0 items-center justify-center sm:w-32">
                    {artwork.imageUrl || artwork.fallbackUrl ? (
                        <div className="relative flex aspect-square w-full max-h-[108px] items-center justify-center">
                            <MissionArtworkImage
                                src={artwork.imageUrl}
                                fallbackSrc={artwork.fallbackUrl}
                                alt={mission.title || "Illustration mission"}
                                className="w-full h-full object-contain"
                            >
                                <div className="w-10 h-10 rounded-lg bg-surface border border-border flex items-center justify-center text-muted-foreground">
                                    <Search className="w-4 h-4" />
                                </div>
                            </MissionArtworkImage>

                            {/* OBJECTIF MANUEL (#152) */}
                            {isManualObjective && (
                                <div className="absolute inset-0 z-20 flex items-center justify-center">
                                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-warning/95 border-2 border-border-strong flex items-center justify-center overflow-hidden">
                                        <Image
                                            src="/assets/icons/exclamation.png"
                                            alt="Objectif manuel"
                                            width={60}
                                            height={60}
                                            className="object-contain w-full h-full p-1"
                                            unoptimized={true}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : isManualObjective ? (
                        <div className="w-full h-full flex items-center justify-center p-2">
                            <Image
                                src="/assets/icons/exclamation.png"
                                alt="Objectif manuel"
                                width={60}
                                height={60}
                                className="object-contain w-12 h-12 sm:w-14 sm:h-14"
                                unoptimized={true}
                            />
                        </div>
                    ) : (
                        <div className="w-10 h-10 rounded-lg bg-surface border border-border flex items-center justify-center text-muted-foreground">
                            <Search className="w-4 h-4" />
                        </div>
                    )}

                    {/* Location Pin — masque du picto Dofus réel, teinté par le thème */}
                    {payload.zoneName && (
                        <div
                            className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded border border-border bg-elevated"
                            title={payload.zoneName}
                        >
                            <span
                                aria-hidden="true"
                                className="h-3.5 w-3.5 bg-foreground"
                                style={{
                                    WebkitMaskImage: "url('/assets/dofus/game-icons/pin.png')",
                                    maskImage: "url('/assets/dofus/game-icons/pin.png')",
                                    WebkitMaskSize: "contain",
                                    maskSize: "contain",
                                    WebkitMaskRepeat: "no-repeat",
                                    maskRepeat: "no-repeat",
                                    WebkitMaskPosition: "center",
                                    maskPosition: "center",
                                }}
                            />
                        </div>
                    )}
                </div>

                {/* Right Column: Objectif + récompenses */}
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                        <p className="text-xs sm:text-[13px] font-medium leading-snug text-muted-foreground line-clamp-3">
                            {renderObjectiveText(describeMissionObjective(mission.category, payload))}
                        </p>

                        {/* Notes */}
                        {payload?.notes && (
                            <div className="text-[11px] italic text-info/80 leading-snug border-l-2 border-info/40 pl-2 line-clamp-2">
                                {payload.notes}
                            </div>
                        )}
                    </div>

                    {/* Rewards Row */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                            {mission.xpReward ? (
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2 py-1 min-w-[60px] justify-center">
                                    <span className="text-foreground font-mono text-xs font-bold">{mission.xpReward}</span>
                                    <Image src="/assets/icons/pa.png" alt="XP" width={14} height={14} className="object-contain" loading="lazy" />
                                </div>
                            ) : null}
                            {mission.guildatonsReward ? (
                                <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/70 px-2 py-1 min-w-[60px] justify-center">
                                    <span className="text-foreground font-mono text-xs font-bold">{mission.guildatonsReward}</span>
                                    <Image src="/assets/icons/guildatons.png" alt="Guildatons" width={14} height={14} className="object-contain" loading="lazy" />
                                </div>
                            ) : null}
                        </div>

                        {/* Linked Event Badge */}
                        {linkedEvent && (
                            <TooltipProvider delayDuration={0}>
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Link
                                            href={`/dashboard/${guildId}/calendar?event=${linkedEvent.id}`}
                                            className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-warning/10 border border-warning/30 hover:bg-warning/20 transition-colors"
                                        >
                                            <CalendarIcon className="w-3 h-3 text-warning" />
                                            <span className="text-[11px] font-bold text-warning">
                                                Session
                                            </span>
                                            <ExternalLink className="w-2.5 h-2.5 text-warning/70" />
                                        </Link>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="bg-surface border-border text-warning font-bold text-caption px-2.5 py-1">
                                        Voir l'événement sur le calendrier
                                    </TooltipContent>
                                </Tooltip>
                            </TooltipProvider>
                        )}
                    </div>
                </div>
            </div>

            {/* ----------------- ACTION BAR ----------------- */}
            <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-4 py-2.5 bg-background/40 border-t border-border">
                <div className="flex items-center gap-2 flex-wrap">
                    <Button
                        size="sm"
                        className={cn(
                            "h-8 sm:h-8.5 px-3 sm:px-4 text-xs font-semibold rounded-lg transition-colors",
                            isInterested
                                ? "bg-success/15 text-success border border-success/30 hover:bg-success/25"
                                : "bg-surface hover:bg-elevated text-foreground border border-border"
                        )}
                        onClick={handleToggleInterest}
                        disabled={isPending || isRestricted}
                    >
                        {isInterested ? (
                            <>
                                <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                <span>Inscrit</span>
                            </>
                        ) : isRestricted ? (
                            <span>Verrouillé</span>
                        ) : (
                            <span>S'inscrire</span>
                        )}
                    </Button>

                    {!vitrineMode && (
                        <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 sm:h-8.5 px-2.5 sm:px-3 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-surface border border-border rounded-lg"
                            onClick={handleShowValidators}
                            title="Voir les membres ayant validé"
                        >
                            <ShieldCheck className="w-3.5 h-3.5 mr-1 text-success" />
                            Validés
                        </Button>
                    )}
                </div>

                <div className="flex items-center gap-2 sm:gap-3 ml-auto">
                    {/* Participant Avatars */}
                    {interestCount > 0 && (
                        <div
                            className="flex items-center gap-1.5 cursor-pointer hover:opacity-80 transition-opacity"
                            onClick={handleInterestBadgeClick}
                            title="Voir les inscrits"
                        >
                            <div className="flex -space-x-1.5">
                                {mission.interests.slice(0, 3).map((interest) => (
                                    <div key={interest.id} className="w-6 h-6 rounded-full border border-border bg-surface flex items-center justify-center overflow-hidden">
                                        {interest.profile.user?.image ? (
                                            <Image src={interest.profile.user.image} alt="User" width={24} height={24} className="object-cover" loading="lazy" />
                                        ) : (
                                            <Users className="w-3 h-3 text-muted-foreground" />
                                        )}
                                    </div>
                                ))}
                                {interestCount > 3 && (
                                    <div className="w-6 h-6 rounded-full border border-border bg-surface flex items-center justify-center text-[10px] font-mono font-bold text-muted-foreground">
                                        +{interestCount - 3}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {!vitrineMode && !hideUpload && !isValidated && (
                        isPendingValidation ? (
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-8 sm:h-8.5 px-3 text-xs font-bold text-danger border-danger/30 hover:bg-danger/10 rounded-lg"
                                onClick={handleCancel}
                            >
                                Annuler
                            </Button>
                        ) : (
                            <Button
                                size="sm"
                                className={cn(
                                    "h-8 sm:h-8.5 px-3 sm:px-4 text-xs font-semibold rounded-lg border",
                                    isRejected
                                        ? "bg-danger/20 text-danger border-danger/40 hover:bg-danger/30"
                                        : "bg-primary text-primary-foreground hover:bg-primary/90 border-transparent"
                                )}
                                onClick={() => setShowUploadDialog(true)}
                                disabled={isRestricted}
                            >
                                <Upload className="w-3.5 h-3.5 mr-1.5" />
                                {isRejected ? "Réessayer" : "Preuve"}
                            </Button>
                        )
                    )}
                </div>
            </div>

            {/* Dialogs */}
            <ProofUploadDialog
                open={showUploadDialog}
                onOpenChange={setShowUploadDialog}
                missionId={mission.id}
                missionTitle={mission.title || getAutoTitle(mission.category, payload)}
                guildId={guildId}
                category={mission.category}
                payload={payload}
            />

            {/* Validators Dialog */}
            <Dialog open={showValidators} onOpenChange={setShowValidators}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal w-[min(95vw,28rem)] max-w-md gap-0 overflow-hidden p-0 sm:max-w-md"
                >
                    <div className="da-modal-head border-b border-border">
                        <DialogHeader>
                            <DialogTitle className="da-modal-title flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-lg bg-success/10 border border-success/20 flex items-center justify-center">
                                    <ShieldCheck className="w-4 h-4 text-success" />
                                </div>
                                <span className="text-xs">Validations Réussies</span>
                            </DialogTitle>
                        </DialogHeader>
                    </div>

                    <div className="da-modal-body">
                    <ScrollArea className="max-h-[300px] w-full p-2">
                        {isLoadingValidators ? (
                            <div className="flex flex-col items-center justify-center p-8 text-muted-foreground">
                                <Loader2 className="w-5 h-5 animate-spin mb-2 text-primary" />
                                <span className="text-xs font-semibold">Chargement des validations...</span>
                            </div>
                        ) : validatorsList.length === 0 ? (
                            <div className="flex flex-col items-center justify-center p-8 text-muted-foreground">
                                <Trophy className="w-6 h-6 mb-2 opacity-30" />
                                <p className="text-xs font-medium">Aucune validation pour l'instant</p>
                            </div>
                        ) : (
                            <div className="space-y-1">
                                {validatorsList.map((val) => (
                                    <div key={val.id} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-elevated/50 transition-colors border border-transparent hover:border-border">
                                        <Avatar className="w-7 h-7 border border-border">
                                            <AvatarImage src={val.image} />
                                            <AvatarFallback className="bg-elevated text-caption font-bold">{val.pseudo.substring(0, 2).toUpperCase()}</AvatarFallback>
                                        </Avatar>
                                        <div className="flex flex-col flex-1 min-w-0">
                                            <span className="text-xs font-bold text-foreground truncate">{val.pseudo}</span>
                                            <span className="text-[10px] text-muted-foreground">
                                                Validé le {new Date(val.date).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })}
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </ScrollArea>
                    </div>
                </DialogContent>
            </Dialog>
        </Card>
    );
}

// --- Helpers ---

function getDefaultLevel(tier: number): number {
    switch (tier) {
        case 1: return 50;
        case 2: return 100;
        case 3: return 150;
        case 4: return 190;
        case 5: return 200;
        default: return 200;
    }
}

function getAutoTitle(category: MissionCategory, payload: any): string {
    switch (category) {
        case "DONJON": return payload.dungeonName || "Donjon Mystérieux";
        case "REGULATION": return (payload.monsterName || payload.familyName) ? `Régulation des ${payload.monsterName || payload.familyName}` : "Régulation";
        case "ANOMALIE":
            if (payload.type === 'DONJON') return "Stabilisation de donjon";
            if (payload.type === 'BOSS') return `Gardien d'anomalie ${payload.levelRange || '200'}`;
            if (payload.type === 'FRAGMENTS' || payload.type === 'COLLECTE') return "Collecte Fragments";
            if (payload.type === 'STABILISATION' || payload.type === 'GARDIENS') return "Stabilisation Gardiens";
            return "Au cœur de l'anomalie";
        case "SONGES": return payload.epreuve ? `Réaliser l'épreuve de Songe ${payload.epreuve}` : (payload.difficulty && payload.level ? `Plongée en ${payload.difficulty} ${payload.level}` : "Songes Infinis");
        case "EXPEDITION": return payload.dungeonName ? `Expédition de ${payload.dungeonName}` : "Expédition";
        case "EVENT":
            if (payload.eventType === 'FRAGMENTS_ANOMALIE') return payload.title || "Fragments d'anomalie";
            return payload.title || "Événement Spécial";
        default: return "Mission";
    }
}

/** Met en avant les chiffres et les modificateurs clés de l'objectif (grammaire Dofus). */
function renderObjectiveText(text: string): React.ReactNode {
    const parts = text.split(/(\d+(?:[.,]\d+)?|Élixir uchronique(?: majeur| mineur| amélioré)?|Audace|Bravoure)/g);
    return parts.map((part, index) => {
        const isHighlight = /^(?:\d+(?:[.,]\d+)?|Élixir uchronique|Audace|Bravoure)/.test(part);
        return isHighlight ? (
            <span key={index} className="font-semibold text-foreground">{part}</span>
        ) : (
            <span key={index}>{part}</span>
        );
    });
}
