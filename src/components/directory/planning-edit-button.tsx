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
import { updateAvailability } from "@/server/actions/profile-actions";
import type { GlobalAvailability, AvailabilityMap } from "@/lib/dofus-assets";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface PlanningEditButtonProps {
    guildId: string;
    initialAvailability?: GlobalAvailability | AvailabilityMap | null;
    vacationStart?: Date | null;
    vacationEnd?: Date | null;
}

/**
 * #132 — « Éditer mon planning » directement depuis /planning.
 * Chaque membre édite sa propre disponibilité (synchro avec le profil perso,
 * même action serveur `updateAvailability` — targetUserId absent = soi-même).
 */
export function PlanningEditButton({ guildId, initialAvailability, vacationStart, vacationEnd }: PlanningEditButtonProps) {
    const [open, setOpen] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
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

    return (
        <>
            <Button
                onClick={() => setOpen(true)}
                disabled={isSaving}
                variant="outline"
                className="h-9 rounded-xl border-border bg-surface hover:bg-surface text-xs font-semibold text-muted-foreground hover:text-foreground gap-2 px-3 transition-colors"
            >
                {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CalendarClock className="w-3.5 h-3.5 text-success" />}
                Éditer mon planning
            </Button>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-w-3xl bg-background border-border text-foreground max-h-[88dvh] gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-body min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
                        <DialogHeader>
                            <DialogTitle className="text-xl font-bold tracking-tight">Mon planning</DialogTitle>
                            <DialogDescription className="text-muted-foreground">
                                Vos disponibilités, semaine par semaine — synchronisées avec votre profil perso.
                            </DialogDescription>
                        </DialogHeader>

                        <AvailabilityHeatmap
                            availability={initialAvailability || {}}
                            onSave={handleSave}
                            readOnly={false}
                            vacationStart={vacationStart}
                            vacationEnd={vacationEnd}
                        />
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
