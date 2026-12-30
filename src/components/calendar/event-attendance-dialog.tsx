"use client";

import { useEffect, useState, useTransition } from "react";
import { ClipboardCheck, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    getEventAttendanceSheet,
    recordEventAttendance,
    type EventAttendanceEntry,
} from "@/server/actions/calendar-actions";
import {
    RAID_PRESENCE_LABELS,
    RAID_PRESENCE_STATUSES,
    type RaidPresenceStatus,
} from "@/lib/raid-presence";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<RaidPresenceStatus, string> = {
    PRESENT: "border-success/40 bg-success/10 text-success",
    PREVENU: "border-info/40 bg-info/10 text-info",
    EXCUSE: "border-warning/40 bg-warning/10 text-warning",
    NO_SHOW: "border-danger/40 bg-danger/10 text-danger",
};

interface EventAttendanceDialogProps {
    guildId: string;
    eventId: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function EventAttendanceDialog({
    guildId,
    eventId,
    open,
    onOpenChange,
}: EventAttendanceDialogProps) {
    const [loading, setLoading] = useState(false);
    const [title, setTitle] = useState("");
    const [entries, setEntries] = useState<EventAttendanceEntry[]>([]);
    const [isSaving, startSave] = useTransition();

    useEffect(() => {
        if (!open) return;
        let active = true;
        setLoading(true);
        getEventAttendanceSheet(guildId, eventId)
            .then((res) => {
                if (!active) return;
                if (res.success && res.data) {
                    setTitle(res.data.eventTitle);
                    setEntries(res.data.entries);
                } else {
                    toast.error(res.error || "Feuille de présence indisponible");
                    onOpenChange(false);
                }
            })
            .catch(() => {
                if (active) toast.error("Feuille de présence indisponible");
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [open, guildId, eventId, onOpenChange]);

    function setStatus(userId: string, status: RaidPresenceStatus) {
        setEntries((prev) => prev.map((e) => (e.userId === userId ? { ...e, status } : e)));
    }

    function handleSave() {
        startSave(async () => {
            const res = await recordEventAttendance(
                guildId,
                eventId,
                entries.map((e) => ({ userId: e.userId, status: e.status })),
            );
            if (!res.success) {
                toast.error(res.error || "Enregistrement impossible");
                return;
            }
            toast.success(`Présences enregistrées (${res.saved ?? 0} membre(s))`);
            onOpenChange(false);
        });
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90dvh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <ClipboardCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                        Présences — {title || "Événement"}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                        Inscrits confirmés et enregistrés. Les membres en vacances sont pré-remplis en « Excusé ».
                    </DialogDescription>
                </DialogHeader>

                {loading ? (
                    <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                        Chargement des inscrits…
                    </div>
                ) : entries.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                        Aucun inscrit confirmé ou enregistré sur cet événement.
                    </p>
                ) : (
                    <ul className="space-y-2">
                        {entries.map((entry) => (
                            <li
                                key={entry.userId}
                                className="flex flex-col gap-2 rounded-md border border-border bg-surface p-2.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <Avatar className="h-7 w-7 shrink-0 rounded-md">
                                        <AvatarImage src={entry.avatar ?? undefined} alt="" />
                                        <AvatarFallback className="rounded-md text-[10px]">
                                            {entry.displayName.slice(0, 2).toUpperCase()}
                                        </AvatarFallback>
                                    </Avatar>
                                    <span className="truncate text-xs font-medium text-foreground">
                                        {entry.displayName}
                                    </span>
                                    {entry.onVacation && (
                                        <Badge variant="outline" className="shrink-0 border-warning/40 text-[10px] text-warning">
                                            Vacances
                                        </Badge>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-1" role="group" aria-label={`Statut de ${entry.displayName}`}>
                                    {RAID_PRESENCE_STATUSES.map((status) => (
                                        <button
                                            key={status}
                                            type="button"
                                            onClick={() => setStatus(entry.userId, status)}
                                            aria-pressed={entry.status === status}
                                            className={cn(
                                                "min-h-8 rounded border px-2 text-[11px] font-medium transition-colors",
                                                entry.status === status
                                                    ? STATUS_TONE[status]
                                                    : "border-border bg-background/40 text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            {RAID_PRESENCE_LABELS[status]}
                                        </button>
                                    ))}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}

                <DialogFooter className="gap-2">
                    <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
                        Fermer
                    </Button>
                    <Button type="button" onClick={handleSave} disabled={isSaving || loading || entries.length === 0} className="gap-2">
                        {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                        Enregistrer
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
