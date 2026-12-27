"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import NextImage from "next/image";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    countActiveActorsToday,
    getActivityActorName,
    groupConsecutiveActivity,
    resolveActivityTypeLabel,
} from "@/lib/dashboard-activity";

interface GuildActivityFeedProps {
    logs?: any[];
    guildId?: string;
    canViewLogs?: boolean;
}

export function GuildActivityFeed({
    logs = [],
    guildId,
    canViewLogs = false,
}: GuildActivityFeedProps) {
    // L'heure relative et « aujourd'hui » dépendent de l'horloge/fuseau du client :
    // rendus seulement après montage (SSR déterministe, fin du mismatch #418).
    const [mounted, setMounted] = useState(false);
    useEffect(() => {
        setMounted(true);
    }, []);
    const safeLogs = Array.isArray(logs) ? logs : [];
    const uniqueActorsToday = mounted ? countActiveActorsToday(safeLogs) : 0;
    const groupedLogs = groupConsecutiveActivity(safeLogs).slice(0, 8);

    return (
        <div className="da-dash-panel rounded-xl border border-border bg-card px-4 py-3.5">
            <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="text-sm font-semibold text-foreground">Activité de la guilde</h2>
                {mounted && safeLogs.length > 0 && uniqueActorsToday > 0 && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                        {uniqueActorsToday} actif{uniqueActorsToday > 1 ? "s" : ""} aujourd'hui
                    </span>
                )}
            </div>

            <div className="space-y-3">
                {safeLogs.length > 0 ? (
                    groupedLogs.map(({ log, count }) => {
                        const actorName = getActivityActorName(log);
                        const label = resolveActivityTypeLabel(log.type);

                        return (
                            <div key={log.id} className="flex items-start gap-3">
                                {log.imageUrl ? (
                                    <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-border bg-surface flex items-center justify-center">
                                        <NextImage
                                            src={log.imageUrl}
                                            alt=""
                                            aria-hidden="true"
                                            width={36}
                                            height={36}
                                            className="h-9 w-9 object-contain p-1"
                                            unoptimized
                                        />
                                    </div>
                                ) : (
                                    <Avatar className="h-9 w-9 shrink-0 border border-border">
                                        <AvatarImage src={log.actor?.image ?? undefined} />
                                        <AvatarFallback className="text-xs font-bold bg-surface">{actorName[0]}</AvatarFallback>
                                    </Avatar>
                                )}

                                <div className="flex-1 min-w-0">
                                    <div className="flex items-baseline gap-2">
                                        <span className="text-xs font-semibold text-foreground truncate">{actorName}</span>
                                        <span className="text-xs text-muted-foreground shrink-0">{label}</span>
                                        {count > 1 && (
                                            <span
                                                className="text-[10px] font-semibold text-muted-foreground tabular-nums rounded border border-border/60 px-1 shrink-0"
                                                title={`${count} occurrences consécutives`}
                                            >
                                                ×{count}
                                            </span>
                                        )}
                                        <span className="text-xs text-muted-foreground ml-auto shrink-0 tabular-nums">
                                            {mounted ? formatDistanceToNow(new Date(log.createdAt), { addSuffix: true, locale: fr }) : null}
                                        </span>
                                    </div>
                                    <p className="text-xs text-muted-foreground leading-snug line-clamp-2">
                                        {log.summary}
                                    </p>
                                </div>
                            </div>
                        );
                    })
                ) : (
                    <p className="text-xs text-muted-foreground py-6 text-center">Aucune activité récente</p>
                )}
            </div>

            {safeLogs.length > 0 && guildId && canViewLogs && (
                <div className="mt-3 pt-3 border-t border-border">
                    <Link
                        href={`/dashboard/${guildId}/admin/logs`}
                        className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
                    >
                        Voir tout l'historique →
                    </Link>
                </div>
            )}
        </div>
    );
}
