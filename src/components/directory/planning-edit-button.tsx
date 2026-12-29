"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { AvailabilityHeatmap } from "@/components/profile/availability-heatmap";
import { VacationMode } from "@/components/profile/vacation-mode";
import { updateAvailability, updateVacationMode } from "@/server/actions/profile-actions";
import type { GlobalAvailability, AvailabilityMap } from "@/lib/dofus-assets";
import { toast } from "sonner";
import { Loader2, Palmtree } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DofusUiIcon } from "@/components/shared/dofus-ui-icon";

type EditTab = "availability" | "absences";

interface VacationSaveData {
    start: Date | null;
    end: Date | null;
    notify: boolean;
    noEndDate: boolean;
    reason: string | null;
}

interface PlanningEditButtonProps {
    guildId: string;
    initialAvailability?: GlobalAvailability | AvailabilityMap | null;
    vacationStart?: Date | null;
    vacationEnd?: Date | null;
    vacationNotify?: boolean;
    vacationReason?: string | null;
    pseudo?: string;
    profileId?: string;
    hasAbsenceChannel?: boolean;
}

/**
 * #132 — « Éditer mon planning » directement depuis /planning.
 * Chaque membre édite sa propre disponibilité (synchro avec le profil perso,
 * même action serveur `updateAvailability` — targetUserId absent = soi-même)
 * et peut désormais déclarer une absence depuis le même dialogue (onglet
 * « Absences » → `updateVacationMode`, synchro profil et planning).
 */
export function PlanningEditButton({
    guildId,
    initialAvailability,
    vacationStart,
    vacationEnd,
    vacationNotify = false,
    vacationReason = null,
    pseudo,
    profileId,
    hasAbsenceChannel = false,
}: PlanningEditButtonProps) {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<EditTab>("availability");
    const [isSaving, setIsSaving] = useState(false);
    const [isSavingVacation, setIsSavingVacation] = useState(false);
    const router = useRouter();

    const handleSave = async (availability: GlobalAvailability) => {
        setIsSaving(true);
        try {
            const res = await updateAvailability({ guildId, availability });
            if (res.success) {
                toast.success("Disponibilités mises à jour");
                setOpen(false);
                router.refresh();
            } else {
                toast.error(res.error || "Erreur lors de la sauvegarde");
                throw new Error(res.error || "Erreur lors de la sauvegarde");
            }
        } finally {
            setIsSaving(false);
        }
    };

    const handleVacationSave = async (data: VacationSaveData) => {
        setIsSavingVacation(true);
        try {
            const res = await updateVacationMode({
                guildId,
                vacationStart: data.start?.toISOString() ?? null,
                vacationEnd: data.noEndDate ? null : (data.end?.toISOString() ?? null),
                vacationNotify: data.notify,
                vacationReason: data.reason ?? null,
            });
            if (res.success) {
                toast.success("Mode vacances mis à jour");
                router.refresh();
            } else {
                toast.error(res.error || "Erreur lors de la sauvegarde");
            }
        } catch {
            toast.error("Erreur lors de la sauvegarde");
        } finally {
            setIsSavingVacation(false);
        }
    };

    const isBusy = isSaving || isSavingVacation;

    return (
        <>
            <Button
                onClick={() => {
                    setTab("availability");
                    setOpen(true);
                }}
                disabled={isBusy}
                variant="outline"
                className="da-planning-edit-btn h-11 gap-2 px-4 text-xs font-semibold transition-colors"
            >
                {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <DofusUiIcon name="calendar" size={14} />}
                Éditer mon planning
            </Button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-w-3xl bg-background border-border text-foreground max-h-[88dvh] gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-body min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
                        <DialogHeader>
                            <DialogTitle className="text-xl font-bold tracking-tight">Mon planning</DialogTitle>
                            <DialogDescription className="text-muted-foreground">
                                {tab === "availability"
                                    ? "Vos disponibilités, semaine par semaine — synchronisées avec votre profil perso."
                                    : "Vos absences et congés — synchronisés avec votre profil perso et le planning de guilde."}
                            </DialogDescription>
                        </DialogHeader>

                        <div
                            className="da-planning-edit-tabs inline-flex w-full gap-1 p-1 sm:w-auto"
                            role="tablist"
                            aria-label="Édition du planning"
                        >
                            <button
                                type="button"
                                role="tab"
                                id="planning-tab-availability"
                                aria-selected={tab === "availability"}
                                aria-controls="planning-panel-availability"
                                onClick={() => setTab("availability")}
                                className="da-planning-edit-tab inline-flex flex-1 items-center justify-center gap-1.5 px-3 text-xs font-semibold sm:flex-none"
                            >
                                <DofusUiIcon name="calendar" size={14} />
                                Disponibilités
                            </button>
                            <button
                                type="button"
                                role="tab"
                                id="planning-tab-absences"
                                aria-selected={tab === "absences"}
                                aria-controls="planning-panel-absences"
                                onClick={() => setTab("absences")}
                                className="da-planning-edit-tab inline-flex flex-1 items-center justify-center gap-1.5 px-3 text-xs font-semibold sm:flex-none"
                            >
                                <Palmtree className="h-3.5 w-3.5" aria-hidden="true" />
                                Absences
                            </button>
                        </div>

                        {tab === "availability" ? (
                            <div
                                id="planning-panel-availability"
                                role="tabpanel"
                                aria-labelledby="planning-tab-availability"
                            >
                                <AvailabilityHeatmap
                                    availability={initialAvailability || {}}
                                    onSave={handleSave}
                                    readOnly={false}
                                    vacationStart={vacationStart}
                                    vacationEnd={vacationEnd}
                                />
                            </div>
                        ) : (
                            <div
                                id="planning-panel-absences"
                                role="tabpanel"
                                aria-labelledby="planning-tab-absences"
                            >
                                <VacationMode
                                    vacationStart={vacationStart}
                                    vacationEnd={vacationEnd}
                                    vacationNotify={vacationNotify}
                                    vacationReason={vacationReason}
                                    onSave={handleVacationSave}
                                    readOnly={false}
                                    guildId={guildId}
                                    pseudo={pseudo}
                                    profileId={profileId}
                                    hasAbsenceChannel={hasAbsenceChannel}
                                />
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
