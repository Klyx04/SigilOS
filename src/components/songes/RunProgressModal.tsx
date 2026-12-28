"use client";
// Songes — surfaces et actions sur les TOKENS du thème (accent unique : info) ; contrat : src/lib/songes/ui.ts

import { useState } from "react";
import Image from "next/image";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { updateCurrentFloor } from "@/server/actions/songes/dream-run-actions";
import { PALIERS } from "@/lib/songes/types";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { toast } from "sonner";
import { Loader2, CheckCircle2, ChevronRight, Moon } from "lucide-react";

const PALIER_TONE = [
    "border-success/40 bg-success/10 text-success",
    "border-info/40 bg-info/10 text-info",
    "border-warning/40 bg-warning/10 text-warning",
    "border-warning/50 bg-warning/15 text-warning",
    "border-danger/40 bg-danger/10 text-danger",
] as const;

interface RunProgressModalProps {
    isOpen: boolean;
    onClose: () => void;
    guildId: string;
    runId: string;
    currentFloor: number;
    onUpdate?: () => void;
}

export function RunProgressModal({
    isOpen,
    onClose,
    guildId,
    runId,
    currentFloor,
    onUpdate,
}: RunProgressModalProps) {
    const [isUpdating, setIsUpdating] = useState(false);

    const handleFloorClick = async (floor: number) => {
        if (floor === currentFloor) return;

        setIsUpdating(true);
        try {
            const result = await updateCurrentFloor(guildId, runId, floor);
            if (result.success) {
                toast.success(`Étage ${floor} défini`);
                onUpdate?.();
                onClose();
            } else {
                toast.error(result.error || "Erreur lors de la mise à jour");
            }
        } catch (error) {
            toast.error("Erreur de communication avec le serveur");
        } finally {
            setIsUpdating(false);
        }
    };

    return (
        <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal da-songes-modal w-[min(95vw,44rem)] max-w-2xl gap-0 overflow-hidden p-0"
            >
                <div className="da-modal-head pr-10">
                    <DialogHeader>
                        <DialogTitle className="da-modal-title flex items-center gap-2">
                            <Moon className="h-4 w-4 text-info" aria-hidden="true" />
                            Progression du Rêve
                        </DialogTitle>
                        <DialogDescription className="da-modal-sub mt-1">
                            Sélectionnez l'étage actuel de la run pour mettre à jour la progression.
                        </DialogDescription>
                    </DialogHeader>
                </div>

                <div className="da-modal-body relative space-y-5">
                    {PALIERS.map((palier, idx) => {
                        const isCurrentPalier = palier.etages.includes(currentFloor as never);
                        const lastFloor = palier.etages[palier.etages.length - 1];
                        const isCompleted = currentFloor > lastFloor;
                        const tone = PALIER_TONE[idx] ?? PALIER_TONE[0];

                        return (
                            <div key={palier.id} className="space-y-2.5">
                                <div className="flex items-center gap-2.5">
                                    <div
                                        className={cn(
                                            "relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border",
                                            isCurrentPalier ? tone : "border-border bg-surface opacity-60",
                                        )}
                                    >
                                        <Image
                                            src={`/assets/missions/${
                                                palier.id <= 3 ? `reve${palier.id}` :
                                                palier.id === 4 ? "paradoxe1" : "cauchemar1"
                                            }.png`}
                                            alt=""
                                            fill
                                            className="object-contain p-1"
                                        />
                                        <span className="relative z-10 rounded bg-background/70 px-1 text-[10px] font-bold text-foreground">
                                            {["I", "II", "III", "IV", "V"][idx]}
                                        </span>
                                    </div>
                                    <h3 className={cn("text-sm font-semibold", isCurrentPalier ? "text-foreground" : "text-muted-foreground")}>
                                        {palier.nom}
                                    </h3>
                                    {isCompleted && <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />}
                                </div>

                                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                                    {palier.etages.map((floor) => {
                                        const isActive = floor === currentFloor;
                                        const isDone = floor < currentFloor;

                                        return (
                                            <button
                                                key={floor}
                                                type="button"
                                                disabled={isUpdating}
                                                aria-pressed={isActive}
                                                onClick={() => handleFloorClick(floor)}
                                                className={cn(
                                                    "relative flex h-11 flex-col items-center justify-center rounded-lg border text-sm font-semibold transition-colors disabled:opacity-50",
                                                    isActive
                                                        ? "border-info/50 bg-info/15 text-info"
                                                        : isDone
                                                            ? "border-border bg-surface text-muted-foreground"
                                                            : "border-border bg-elevated text-foreground hover:border-border-strong hover:bg-surface",
                                                )}
                                            >
                                                <span>{floor}</span>
                                                {isDone && <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />}
                                            </button>
                                        );
                                    })}
                                </div>

                                {idx < PALIERS.length - 1 && (
                                    <div className="flex justify-center pt-1 text-muted-foreground">
                                        <ChevronRight className="h-4 w-4 rotate-90" aria-hidden="true" />
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {/* Étage spécial : combat final */}
                    <div className="border-t border-border pt-4">
                        <button
                            type="button"
                            disabled={isUpdating}
                            aria-pressed={currentFloor === 26}
                            onClick={() => handleFloorClick(26)}
                            className={cn(
                                "flex min-h-[64px] w-full items-center justify-center gap-3 rounded-lg border px-4 py-3 transition-colors disabled:opacity-50",
                                currentFloor === 26
                                    ? "border-warning bg-warning/20 text-foreground"
                                    : "border-warning/30 bg-warning/10 text-foreground hover:border-warning/50 hover:bg-warning/15",
                            )}
                        >
                            <div className="relative h-10 w-10 shrink-0">
                                <Image
                                    src="/assets/dofus/modules/bestiary.png"
                                    alt=""
                                    fill
                                    className="object-contain"
                                />
                            </div>
                            <div className="flex flex-col items-start">
                                <span className="text-sm font-semibold">Combat Final</span>
                                <span className="text-xs text-muted-foreground">Étage 26+</span>
                            </div>
                            {currentFloor === 26 && <CheckCircle2 className="h-5 w-5 text-warning" aria-hidden="true" />}
                        </button>
                    </div>
                </div>

                {isUpdating && (
                    <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/80">
                        <div className="flex flex-col items-center gap-2">
                            <Loader2 className="h-8 w-8 animate-spin text-info" aria-hidden="true" />
                            <span className="text-xs font-semibold text-info">Modification...</span>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
