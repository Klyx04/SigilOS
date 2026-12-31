"use client";

import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogTitle,
} from "@/components/ui/dialog";
import { History, ShieldCheck } from "lucide-react";
import { getActivityLogs } from "@/server/actions/activity-log-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { formatParisDate } from "@/lib/date-format";

type LogEntry = Awaited<ReturnType<typeof getActivityLogs>>[number];

const ACTION_STYLES: Record<string, { color: string; label: string }> = {
    CREATED: { color: "text-success", label: "Créé" },
    UPDATED: { color: "text-info", label: "Modifié" },
    DELETED: { color: "text-danger", label: "Supprimé" },
    STATUS_CHANGE: { color: "text-warning", label: "Statut" },
    RETURNED: { color: "text-success", label: "Rendu" },
    PARTIAL_RETURN: { color: "text-warning", label: "Partiel" },
    CANCELLED: { color: "text-muted-foreground", label: "Annulé" },
};

function getName(a: LogEntry["actor"]) {
    return a.pseudoDofus || a.discordNickname || a.user?.name || "Membre";
}

interface ActivityTimelineProps {
    entityId: string;
    guildId: string;
    trigger?: React.ReactNode;
}

export function ActivityTimeline({ entityId, guildId, trigger }: ActivityTimelineProps) {
    const [open, setOpen] = useState(false);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (!open) return;
        setLoading(true);
        getActivityLogs(guildId, entityId)
            .then(setLogs)
            .finally(() => setLoading(false));
    }, [open, guildId, entityId]);

    return (
        <>
            {trigger ? (
                <button type="button" onClick={() => setOpen(true)} className="cursor-pointer text-left" aria-label="Ouvrir le journal d'activité">{trigger}</button>
            ) : (
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setOpen(true)}
                    className="h-7 text-xs text-muted-foreground hover:text-info gap-1"
                >
                    <History className="h-3 w-3" />
                    Historique
                </Button>
            )}

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    overlayClassName="da-modal-scrim"
                    className="da-modal da-portal max-h-[calc(100dvh-2rem)] w-[min(95vw,28rem)] max-w-md gap-0 overflow-hidden p-0"
                >
                    <div className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-info" />
                            Journal d&apos;activité
                        </DialogTitle>
                        <p className="da-modal-sub mt-1">
                            Enregistrement immuable — ne peut être ni modifié ni supprimé.
                        </p>
                    </div>

                    <div className="da-modal-body space-y-0">
                        {loading ? (
                            <div className="text-center py-8 text-muted-foreground text-xs">Chargement...</div>
                        ) : logs.length === 0 ? (
                            <div className="text-center py-8 text-muted-foreground text-xs">Aucun historique.</div>
                        ) : (
                            logs.map((log, i) => {
                                const style = ACTION_STYLES[log.action] || ACTION_STYLES.CREATED;
                                const name = getName(log.actor);
                                const isLast = i === logs.length - 1;

                                return (
                                    <div key={log.id} className="flex gap-3 relative">
                                        {/* Timeline line */}
                                        {!isLast && (
                                            <div className="absolute left-[11px] top-8 bottom-0 w-px bg-surface" />
                                        )}

                                        {/* Dot */}
                                        <div className="shrink-0 mt-1.5">
                                            <div className={`w-[22px] h-[22px] rounded-full border ${style.color.replace("text-", "border-")}/30 bg-surface flex items-center justify-center`}>
                                                <span className={`h-1.5 w-1.5 rounded-full bg-current ${style.color}`} aria-hidden="true" />
                                            </div>
                                        </div>

                                        {/* Content */}
                                        <div className="flex-1 pb-4">
                                            <div className="flex items-center gap-2">
                                                <span className={`text-xs font-bold ${style.color}`}>{style.label}</span>
                                                <span className="text-caption text-muted-foreground">
                                                    {formatParisDate(log.createdAt, {
                                                        day: "numeric",
                                                        month: "short",
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                    })}
                                                </span>
                                            </div>
                                            <p className="text-caption text-foreground mt-0.5">{log.summary}</p>
                                            <div className="flex items-center gap-1.5 mt-1">
                                                <Avatar className="h-4 w-4 rounded">
                                                    <AvatarImage src={log.actor.user?.image || undefined} />
                                                    <AvatarFallback className="text-caption bg-elevated">
                                                        {name.slice(0, 2).toUpperCase()}
                                                    </AvatarFallback>
                                                </Avatar>
                                                <span className="text-caption text-muted-foreground">{name}</span>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
