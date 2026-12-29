"use client";

import { cn } from "@/lib/utils";
import { formatPollEnd } from "@/lib/poll-format";
import { SCHEDULED_POLL_TAG } from "@/lib/polls/scheduling";
import { POLL_SCHEDULED_TAG } from "@/lib/polls/ui";
import { BarChart3, Clock, Users, Lock, CheckCircle2, XCircle, ChevronRight, Crown, CalendarClock } from "lucide-react";
import Link from "next/link";
const POLL_CATEGORIES = ["SUGGESTION", "AMELIORATION", "EVENT", "MISSION", "AUTRE"] as const;
type PollCategory = (typeof POLL_CATEGORIES)[number];

const POLL_STATUSES = ["DRAFT", "ACTIVE", "CLOSED", "CANCELLED"] as const;
type PollStatus = (typeof POLL_STATUSES)[number];
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { getPollCategoryIcon, getPollCategoryTone } from "./poll-category-icons";

const CATEGORY_LABELS: Record<PollCategory, string> = {
    SUGGESTION: "Suggestion",
    AMELIORATION: "Amélioration",
    EVENT: "Événement",
    MISSION: "Mission",
    AUTRE: "Autre",
};

const STATUS_CONFIG: Record<PollStatus, { label: string; color: string; icon: React.ElementType }> = {
    DRAFT: { label: "Brouillon", color: "text-muted-foreground", icon: Clock },
    ACTIVE: { label: "En cours", color: "text-success", icon: BarChart3 },
    CLOSED: { label: "Terminé", color: "text-warning", icon: CheckCircle2 },
    CANCELLED: { label: "Annulé", color: "text-danger", icon: XCircle },
};

interface PollOption {
    id: string;
    label: string;
    emoji: string | null;
    order: number;
    _count: { votes: number };
}

interface PollCardProps {
    poll: {
        id: string;
        title: string;
        description: string | null;
        category: PollCategory;
        status: PollStatus;
        creatorName: string;
        allowMultipleVotes: boolean;
        isAnonymous: boolean;
        expiresAt: string | null;
        closedAt: string | null;
        createdAt: string;
        outcome: string | null;
        options: PollOption[];
        _count: { options: number };
        /** Publié automatiquement par le module staff « Sondages programmés ». */
        isScheduled?: boolean;
    };
    guildId: string;
    index?: number;
}

export function PollCard({ poll, guildId }: PollCardProps) {
    const catLabel = CATEGORY_LABELS[poll.category] ?? "Autre";
    const CatIcon = getPollCategoryIcon(poll.category);
    const catTone = getPollCategoryTone(poll.category);
    const status = STATUS_CONFIG[poll.status];
    const StatusIcon = status.icon;

    const totalVotes = poll.options.reduce((sum, o) => sum + o._count.votes, 0);
    const maxVotes = Math.max(...poll.options.map(o => o._count.votes), 1);

    const isActive = poll.status === "ACTIVE";
    // Règle unique de fin de vote (date + écart) — plus de compteur maison, et l'échéance
    // reste lisible une fois le sondage clôturé.
    const pollEnd = formatPollEnd(poll.expiresAt);

    // PERF : pas d'animation d'entrée JS (framer-motion) — le stagger
    // index * délai rejouait du JS main-thread sur chaque carte au scroll.
    return (
        <div>
            <Link href={`/dashboard/${guildId}/sondages/${poll.id}`}>
                <div
                    className="da-sondages-card group relative overflow-hidden"
                    data-active={isActive ? "true" : undefined}
                >

                    {/* Header bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-border relative z-10">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <CatIcon className={cn("w-4 h-4 shrink-0", catTone.text)} aria-hidden="true" />
                            <span className={cn("text-caption font-semibold uppercase tracking-wide", catTone.text)}>{catLabel}</span>
                            {poll.isScheduled && (
                                <span className={POLL_SCHEDULED_TAG}>
                                    <CalendarClock className="w-3 h-3" />
                                    {SCHEDULED_POLL_TAG}
                                </span>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center gap-4">
                            {poll.allowMultipleVotes && (
                                <span className="inline-flex items-center gap-1.5 text-caption font-semibold uppercase tracking-wide text-info">
                                    <Users className="w-3.5 h-3.5" />
                                    Choix multiple
                                </span>
                            )}
                            {poll.isAnonymous && (
                                <TooltipProvider>
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <Lock className="w-4 h-4 text-muted-foreground hover:text-muted-foreground transition-colors" />
                                        </TooltipTrigger>
                                        <TooltipContent
                                            {...DA_DASHBOARD_SCOPE}
                                            side="bottom"
                                            className="da-portal bg-surface border-border text-caption font-semibold uppercase"
                                        >
                                            Votes anonymes
                                        </TooltipContent>
                                    </Tooltip>
                                </TooltipProvider>
                            )}
                            <div className={cn("flex items-center gap-2 text-caption font-semibold uppercase tracking-wide", status.color)}>
                                <StatusIcon className="w-3.5 h-3.5" />
                                {status.label}
                            </div>
                        </div>
                    </div>

                    {/* Body */}
                    <div className="px-5 py-6 space-y-6 relative z-10">

                        {poll.outcome && (
                            <div className="flex items-center gap-2 px-3 py-1.5 w-fit rounded-md bg-success/10 border border-success/20">
                                <Crown className="w-3.5 h-3.5 text-success" />
                                <span className="text-caption font-semibold uppercase tracking-wide text-success">Décision validée</span>
                            </div>
                        )}

                        <div>
                            <h3 className="da-title text-2xl sm:text-3xl line-clamp-2 leading-[1.05] break-words whitespace-normal">
                                {poll.title}
                            </h3>
                            {poll.description && (
                                <p className="text-muted-foreground text-sm mt-3 line-clamp-2 leading-relaxed font-medium max-w-[90%] break-words whitespace-normal">
                                    {poll.description}
                                </p>
                            )}
                        </div>

                        {/* Mini result bars */}
                        <div className="space-y-4">
                            {poll.options.slice(0, 3).map((option) => {
                                const percent = totalVotes > 0 ? (option._count.votes / totalVotes) * 100 : 0;
                                const isWinning = option._count.votes === maxVotes && totalVotes > 0;
                                return (
                                    <div key={option.id} className="relative group/option">
                                        <div className="flex items-center justify-between text-caption uppercase tracking-wide font-semibold mb-2 px-0.5 gap-3">
                                            <span className={cn(
                                                "break-words whitespace-normal min-w-0 flex-1",
                                                isWinning ? "text-foreground" : "text-muted-foreground group-hover/option:text-muted-foreground"
                                            )}>
                                                {option.emoji && <span className="mr-2 text-sm opacity-80">{option.emoji}</span>}
                                                {option.label}
                                            </span>
                                            <span className={cn("tabular-nums font-semibold shrink-0", isWinning ? catTone.text : "text-muted-foreground")}>
                                                {Math.round(percent)}%
                                            </span>
                                        </div>
                                        <div
                                            role="progressbar"
                                            aria-label={`Résultat pour ${option.label}`}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={Math.round(percent)}
                                            className="h-1.5 rounded-full bg-surface border border-border overflow-hidden"
                                        >
                                            <div
                                                className={cn("h-full rounded-full", isWinning ? catTone.bar : "bg-muted-foreground/50")}
                                                style={{
                                                    width: `${percent}%`,
                                                    transition: "width 0.3s ease",
                                                }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                            {poll.options.length > 3 && (
                                <p className="text-muted-foreground text-caption font-semibold uppercase tracking-wide text-center pt-2 opacity-70">
                                    + {poll.options.length - 3} options supplémentaires
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Footer */}
                    <div className="da-sondages-card-foot flex items-center justify-between gap-3 px-5 py-3.5 border-t border-border relative z-10">
                        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-caption font-semibold uppercase tracking-wide text-muted-foreground min-w-0">
                            <span className="flex items-center gap-2">
                                <span className="opacity-60">Par</span>
                                <span className="text-muted-foreground break-words">{poll.creatorName}</span>
                            </span>
                            <div className="flex flex-wrap items-center gap-4">
                                <span className="flex items-center gap-2 text-muted-foreground border-l border-border pl-4 first:border-0 first:pl-0">
                                    <Users className="w-3.5 h-3.5 opacity-60" />
                                    {totalVotes} <span className="opacity-60">votes</span>
                                </span>
                                {pollEnd && (
                                    <span className="flex items-center gap-2 text-muted-foreground border-l border-border pl-4">
                                        <Clock className="w-3.5 h-3.5 opacity-60" />
                                        {pollEnd.relative}
                                    </span>
                                )}
                            </div>
                        </div>
                        <ChevronRight className="w-5 h-5 shrink-0 text-foreground group-hover:text-muted-foreground transition-colors" />
                    </div>
                </div>
            </Link>
        </div>
    );
}
