'use client';

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { MissionCard } from "./mission-card";
import { InterestModal } from "./interest-modal";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Mission, MissionCategory, MissionInterest, UserProfile, User, Submission } from "@prisma/client";
import { CheckCircle2, Hourglass, RefreshCcw, SearchX } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { MissionCategoryIcon } from "@/components/shared/mission-category-icon";
import { ResidencyCountdown } from "./residency-countdown";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface MissionBoardProps {
    missions: (Mission & {
        interests: (MissionInterest & {
            profile: UserProfile & {
                user: User | null
            }
        })[];
        submissions?: Submission[];
        linkedEvent?: { id: string, title: string, startDate: Date } | null;
    })[];
    currentUserId: string;
    guildId: string;
    isRestricted?: boolean;
    availableAt?: string;
    vitrineMode?: boolean;
    /** Masque le bouton PREUVE / upload pour les super-admins (God) — #204. */
    hideUpload?: boolean;
}

const STATUS_FILTERS: { label: string; value: 'ALL' | 'PENDING' | 'VALIDATED'; icon?: React.ComponentType<{ className?: string }> }[] = [
    { label: "Tout", value: "ALL" },
    { label: "En attente", value: "PENDING", icon: Hourglass },
    { label: "Validé", value: "VALIDATED", icon: CheckCircle2 },
];

const CATEGORY_FILTERS: { label: string; value: MissionCategory }[] = [
    { label: "Donjon", value: "DONJON" },
    { label: "Régulation", value: "REGULATION" },
    { label: "Anomalie", value: "ANOMALIE" },
    { label: "Songes", value: "SONGES" },
    { label: "Expédition", value: "EXPEDITION" },
];

type MissionPool = 'CLASSIQUES' | 'SPECIALES';

export function MissionBoard({
    missions,
    currentUserId,
    guildId,
    isRestricted,
    availableAt,
    vitrineMode = false,
    hideUpload = false
}: MissionBoardProps) {
    const router = useRouter();
    const [selectedCategory, setSelectedCategory] = useState<MissionCategory | 'ALL' | 'PENDING' | 'VALIDATED'>('ALL');
    const [missionPool, setMissionPool] = useState<MissionPool>('CLASSIQUES');
    const [isPending, startTransition] = useTransition();

    // Interest Modal State
    const [selectedMissionId, setSelectedMissionId] = useState<string | null>(null);

    // Split missions between classic and event pools
    const classicMissions = missions.filter(m => m.category !== 'EVENT');
    const specialMissions = missions.filter(m => m.category === 'EVENT');
    const activeMissions = missionPool === 'CLASSIQUES' ? classicMissions : specialMissions;

    // Filter Logic within active pool
    const filteredMissions = activeMissions.filter(m => {
        if (selectedCategory === 'ALL') return true;
        if (selectedCategory === 'PENDING') return m.submissions?.[0]?.status === 'PENDING';
        if (selectedCategory === 'VALIDATED') return m.submissions?.[0]?.status === 'VALIDATED';
        return m.category === selectedCategory;
    });

    // Find selected mission for modal
    const selectedMission = selectedMissionId
        ? missions.find(m => m.id === selectedMissionId)
        : null;

    const handleInterestClick = (missionId: string) => {
        setSelectedMissionId(missionId);
    };

    const handleCloseModal = () => {
        setSelectedMissionId(null);
    };

    const handlePoolChange = (pool: MissionPool) => {
        setMissionPool(pool);
        setSelectedCategory('ALL');
    };

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal space-y-6">
            {isRestricted && availableAt && (
                <ResidencyCountdown availableAt={availableAt} className="mb-6" />
            )}

            {/* Toolbar — grammaire Dofus : onglets de catégories à pictos réels + bascules compactes */}
            <div className="rounded-lg border border-border bg-surface p-3 space-y-3" data-tour="missions-toolbar">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    {/* Left: Pool & Status Selectors */}
                    <div className="flex flex-wrap items-center gap-2">
                        {/* Pool Toggle */}
                        <div className="flex items-center gap-1 rounded-lg border border-border bg-background/60 p-1" data-tour="missions-pool">
                            {(['CLASSIQUES', 'SPECIALES'] as MissionPool[]).map(pool => {
                                const isActive = missionPool === pool;
                                return (
                                    <button
                                        key={pool}
                                        type="button"
                                        onClick={() => handlePoolChange(pool)}
                                        aria-pressed={isActive}
                                        className={cn(
                                            "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
                                            isActive
                                                ? pool === 'CLASSIQUES'
                                                    ? "bg-info text-info-foreground"
                                                    : "bg-warning text-warning-foreground"
                                                : "text-muted-foreground hover:text-foreground"
                                        )}
                                    >
                                        <MissionCategoryIcon category={pool === 'CLASSIQUES' ? 'DONJON' : 'EVENT'} className="h-3.5 w-3.5" />
                                        <span>{pool}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {!vitrineMode && (
                            <div className="flex items-center gap-1 rounded-lg border border-border bg-background/60 p-1">
                                {STATUS_FILTERS.map(f => {
                                    const isActive = selectedCategory === f.value;
                                    return (
                                        <button
                                            key={f.value}
                                            type="button"
                                            onClick={() => setSelectedCategory(f.value)}
                                            aria-pressed={isActive}
                                            className={cn(
                                                "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors",
                                                isActive
                                                    ? "border border-border bg-elevated text-foreground"
                                                    : "text-muted-foreground hover:text-foreground"
                                            )}
                                        >
                                            {f.icon ? <f.icon className="h-3.5 w-3.5" /> : null}
                                            {f.label}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Right: Tools */}
                    <div className="ml-auto flex items-center gap-2">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-9 w-9 rounded-lg text-muted-foreground hover:bg-elevated hover:text-foreground"
                            onClick={() => startTransition(() => router.refresh())}
                            disabled={isPending}
                            title="Actualiser les missions"
                        >
                            <RefreshCcw className={cn("h-3.5 w-3.5", isPending && "animate-spin")} />
                        </Button>
                    </div>
                </div>

                {/* Catégories toujours visibles (pictos Dofus réels) */}
                {missionPool === 'CLASSIQUES' && (
                    <div
                        role="group"
                        aria-label="Filtrer par catégorie"
                        className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3"
                    >
                        <button
                            type="button"
                            onClick={() => setSelectedCategory('ALL')}
                            aria-pressed={selectedCategory === 'ALL'}
                            className={cn(
                                "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                                selectedCategory === 'ALL'
                                    ? "border-border-strong bg-elevated text-foreground"
                                    : "border-border bg-background/40 text-muted-foreground hover:bg-elevated/60 hover:text-foreground"
                            )}
                        >
                            <MissionCategoryIcon category="ALL" className="h-4 w-4" />
                            <span>Toutes</span>
                        </button>
                        {CATEGORY_FILTERS.map(f => {
                            const isActive = selectedCategory === f.value;

                            return (
                                <button
                                    key={f.value}
                                    type="button"
                                    onClick={() => setSelectedCategory(isActive ? 'ALL' : f.value)}
                                    aria-pressed={isActive}
                                    className={cn(
                                        "flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
                                        isActive
                                            ? "border-border-strong bg-elevated text-foreground"
                                            : "border-border bg-background/40 text-muted-foreground hover:bg-elevated/60 hover:text-foreground"
                                    )}
                                >
                                    <MissionCategoryIcon category={f.value} className="h-4 w-4" />
                                    <span>{f.label}</span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Grid */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-5" data-tour="missions-grid">
                {filteredMissions.map((mission) => (
                    <div key={mission.id} className="h-full">
                        <MissionCard
                            mission={mission}
                            currentUserId={currentUserId}
                            guildId={guildId}
                            onInterestClick={handleInterestClick}
                            isRestricted={isRestricted}
                            linkedEvent={(mission as any).linkedEvent}
                            vitrineMode={vitrineMode}
                            hideUpload={hideUpload}
                        />
                    </div>
                ))}

                {filteredMissions.length === 0 ? (
                    <div className="col-span-full py-12">
                        <EmptyState
                            icon={SearchX}
                            title="Aucune mission trouvée"
                            description="Ajustez vos filtres ou revenez plus tard pour voir les nouveaux défis."
                            variant="minimal"
                        />
                    </div>
                ) : null}
            </div>

            {/* Interest Modal */}
            {selectedMission && (
                <InterestModal
                    isOpen={!!selectedMissionId}
                    onClose={handleCloseModal}
                    missionTitle={selectedMission.title || "Mission"}
                    missionId={selectedMission.id}
                    interests={selectedMission.interests}
                    currentUserId={currentUserId}
                />
            )}
        </div>
    );
}
