"use client";

import { useEffect, useState } from "react";
import { Tv, ExternalLink, Rss, CirclePlay, RefreshCw, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { getAggregatedFeed, markFeedAsRead } from "@/server/actions/feed-actions";
import { ExtractedContent } from "@/lib/feed-aggregators";
import Link from "next/link";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export function FeedBell({ guildId, className }: { guildId: string, className?: string }) {
    const [feed, setFeed] = useState<ExtractedContent[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isOpen, setIsOpen] = useState(false);
    const [isLoading, setIsLoading] = useState(true);

    const fetchFeed = async (force = false) => {
        setIsLoading(true);
        const res = await getAggregatedFeed(guildId, force);
        if (res.success && res.data) {
            setFeed(res.data as any);
            // If the popover is currently open, we consider everything seen
            if (!isOpen) {
                setUnreadCount(res.unreadCount || 0);
            } else {
                setUnreadCount(0);
            }
        }
        setIsLoading(false);
    };

    useEffect(() => {
        fetchFeed();
        // Since it's a "Lazy Pull" system, polling too often is fine, 
        // the server won't hammer external APIs unless cache expires.
        const interval = setInterval(fetchFeed, 60000 * 5); // check every 5 mins
        return () => clearInterval(interval);
    }, [guildId]);

    const handleOpenChange = async (open: boolean) => {
        setIsOpen(open);
        if (open && unreadCount > 0) {
            // Mark as read when opening the popover
            await markFeedAsRead(guildId);
            setUnreadCount(0);
        }
    };

    const getIcon = (type: string) => {
        switch (type) {
            case "YOUTUBE": return <CirclePlay className="w-4 h-4 text-danger" />;
            case "TWITCH": return <Tv className="w-4 h-4 text-info" />;
            case "NEWS": return <Rss className="w-4 h-4 text-success" />;
            default: return <Rss className="w-4 h-4 text-muted-foreground" />;
        }
    };

    return (
        <Popover open={isOpen} onOpenChange={handleOpenChange}>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className={cn("relative text-muted-foreground hover:text-foreground transition-colors", className)}>
                    <Rss className="h-4 w-4" />
                    {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 z-10 flex min-w-[1rem] h-4 items-center justify-center rounded-[4px] bg-success px-1 text-[9px] font-semibold text-success-foreground ring-2 ring-background">
                            {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                    )}
                    <span className="sr-only">Nouveautés Communauté</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                {...DA_DASHBOARD_SCOPE}
                className="da-portal flex w-[min(calc(100vw-2rem),21rem)] max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover p-0 shadow-none"
                align="end"
                sideOffset={8}
                collisionPadding={16}
                avoidCollisions
            >
                <div className="flex shrink-0 items-center justify-between border-b border-border bg-surface px-4 py-3">
                    <div className="flex items-center gap-2">
                        <Rss className="h-4 w-4 text-success" aria-hidden="true" />
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">Créateurs & Dofus</h4>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-11 gap-1.5 px-2 text-caption font-semibold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                        onClick={async (e) => { 
                            e.stopPropagation(); 
                            await fetchFeed(true); 
                            // After a manual refresh while looking at it, mark all as read again 
                            // to ensure the badge doesn't pop back up due to fresh timestamps
                            await markFeedAsRead(guildId);
                            setUnreadCount(0);
                        }}
                        disabled={isLoading}
                    >
                        <RefreshCw className={cn("h-3 w-3", isLoading && "animate-spin")} />
                        RAFRAÎCHIR
                    </Button>
                </div>

                <ScrollArea className="min-h-0 flex-1 max-h-[min(350px,65dvh)]">
                    {isLoading && feed.length === 0 ? (
                        <div className="flex flex-col items-center gap-4 p-12 text-center text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            <span>Analyse des flux...</span>
                        </div>
                    ) : feed.length === 0 ? (
                        <div className="flex h-[300px] flex-col items-center justify-center gap-4 text-muted-foreground">
                            <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border bg-surface">
                                <Rss className="h-6 w-6 text-muted-foreground opacity-40" aria-hidden="true" />
                            </div>
                            <p className="text-xs font-medium text-muted-foreground">Aucune nouveauté</p>
                        </div>
                    ) : (
                        <div className="grid divide-y divide-border">
                            {feed.map((n, i) => (
                                <a
                                    key={i}
                                    href={n.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="group flex min-h-11 items-start gap-3 p-4 transition-colors hover:bg-elevated/50"
                                >
                                    <div className="relative mt-1 flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface">
                                        {n.thumbnail ? (
                                            <img
                                                src={n.thumbnail}
                                                alt={n.creatorId}
                                                referrerPolicy="no-referrer"
                                                className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity"
                                            />
                                        ) : (
                                            getIcon(n.type)
                                        )}
                                    </div>
                                    <div className="space-y-1 overflow-hidden flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5">
                                            {getIcon(n.type)}
                                            <span className="text-caption font-semibold text-muted-foreground transition-colors group-hover:text-foreground">
                                                {n.creatorId}
                                            </span>
                                        </div>
                                        <p className="truncate text-sm font-semibold leading-tight text-foreground transition-colors group-hover:text-foreground">{n.title}</p>
                                        <p className="text-caption text-muted-foreground font-mono pt-1">
                                            {new Date(n.published).toLocaleDateString("fr-FR")} à {new Date(n.published).toLocaleTimeString("fr-FR", { hour: '2-digit', minute: '2-digit' })}
                                        </p>
                                    </div>
                                    <ExternalLink className="w-3.5 h-3.5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0 mt-1 opacity-0 group-hover:opacity-100" />
                                </a>
                            ))}
                        </div>
                    )}
                </ScrollArea>
                <div className="shrink-0 border-t border-border bg-surface p-2">
                    <Button variant="ghost" size="sm" className="min-h-11 w-full text-caption font-semibold transition-colors hover:bg-elevated hover:text-foreground" asChild>
                        <Link href={`/dashboard/${guildId}/ressources`}>
                            Ouvrir le module Ressources
                        </Link>
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
