"use client";

import { useState } from "react";
import Link from "next/link";
import {
    BarChart3,
    Filter,
    X,
    ArrowUpDown,
    TrendingUp,
    Clock,
    CheckCircle,
    LayoutGrid,
    ListFilter,
    ChevronRight,
    History,
} from "lucide-react";
import { PollCard } from "./poll-card";
import { POLL_CATEGORY_OPTIONS } from "./poll-category-tiles";
import { cn } from "@/lib/utils";

interface PollListProps {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    polls: any[];
    guildId: string;
    initialStatus?: StatusFilter;
}

type SortKey = "newest" | "oldest" | "most_votes" | "most_active";
type CategoryFilter = "ALL" | "SUGGESTION" | "AMELIORATION" | "EVENT" | "MISSION" | "AUTRE";
type StatusFilter = "ALL" | "ACTIVE" | "CLOSED" | "CANCELLED";

const SORT_OPTIONS: { value: SortKey; label: string; icon: React.ElementType }[] = [
    { value: "most_active", label: "En cours d'abord", icon: CheckCircle },
    { value: "newest", label: "Plus récents", icon: Clock },
    { value: "oldest", label: "Plus anciens", icon: Clock },
    { value: "most_votes", label: "Plus votés", icon: TrendingUp },
];

/**
 * Filtres de catégorie — les **valeurs** viennent de la source partagée des tuiles
 * (`PollCategoryTiles` : une catégorie n'existe qu'à un endroit), seuls les
 * libellés au pluriel sont propres à ce filtre. Plus de glyphe picto dans un
 * libellé structurant (doctrine UI du module).
 */
const CATEGORY_FILTER_LABELS: Record<string, string> = {
    SUGGESTION: "Suggestions",
    AMELIORATION: "Améliorations",
    EVENT: "Événements",
    MISSION: "Missions",
    AUTRE: "Autres",
};

const CATEGORY_FILTERS: { value: CategoryFilter; label: string }[] = [
    { value: "ALL", label: "Tout" },
    ...POLL_CATEGORY_OPTIONS.map((option) => ({
        value: option.value as CategoryFilter,
        label: CATEGORY_FILTER_LABELS[option.value] ?? option.label,
    })),
];

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
    { value: "ALL", label: "Tous" },
    { value: "ACTIVE", label: "En cours" },
    { value: "CLOSED", label: "Terminés" },
    { value: "CANCELLED", label: "Annulés" },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sortPolls(polls: any[], sort: SortKey) {
    return [...polls].sort((a, b) => {
        switch (sort) {
            case "newest":
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            case "oldest":
                return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
            case "most_votes":
                return (b.totalVotes ?? 0) - (a.totalVotes ?? 0);
            case "most_active":
                if (a.status === "ACTIVE" && b.status !== "ACTIVE") return -1;
                if (b.status === "ACTIVE" && a.status !== "ACTIVE") return 1;
                return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
    });
}

export function PollList({ polls, guildId, initialStatus = "ACTIVE" }: PollListProps) {
    const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>(initialStatus);
    const [showFilters, setShowFilters] = useState(false);
    const [sortKey, setSortKey] = useState<SortKey>("most_active");
    const [showSort, setShowSort] = useState(false);
    const filtered = polls.filter((p: any) => {
        if (categoryFilter !== "ALL" && p.category !== categoryFilter) return false;
        if (statusFilter !== "ALL" && p.status !== statusFilter) return false;
        return true;
    });

    const sorted = sortPolls(filtered, sortKey);

    const activeCount = polls.filter((p: any) => p.status === "ACTIVE").length;
    const closedCount = polls.filter((p: any) => p.status === "CLOSED").length;
    const totalVotes = polls.reduce((sum: number, p: any) => sum + (p.totalVotes ?? 0), 0);

    if (polls.length === 0) {
        return (
            <div className="da-sondages-empty">
                <span className="da-sondages-icon h-12 w-12">
                    <BarChart3 className="w-5 h-5" />
                </span>
                <h3 className="da-title text-xl text-foreground">Aucun sondage</h3>
                <p className="text-sm text-muted-foreground max-w-md">
                    Aucun sondage n&apos;a encore été créé. Soyez le premier à donner la voix !
                </p>
            </div>
        );
    }

    const currentSort = SORT_OPTIONS.find(s => s.value === sortKey)!;

    return (
        <div className="space-y-8">
            {/* Stats + controls */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3" data-tour="sondages-status">
                <div className="flex items-center gap-3 flex-wrap">
                    <button
                        onClick={() => setStatusFilter("ACTIVE")}
                        aria-pressed={statusFilter === "ACTIVE"}
                        className={cn(
                            "group flex items-center gap-2.5 px-4 min-h-11 rounded-lg transition-colors border",
                            statusFilter === "ACTIVE"
                                ? "bg-success/20 border-success/40"
                                : "bg-success/5 border-success/10 hover:border-success/30"
                        )}
                    >
                        <div className="w-2 h-2 rounded-full bg-success" />
                        <span className="text-success text-xs font-semibold uppercase tracking-wide">{activeCount} en cours</span>
                    </button>
                    <button
                        onClick={() => setStatusFilter("CLOSED")}
                        aria-pressed={statusFilter === "CLOSED"}
                        className={cn(
                            "flex items-center gap-2.5 px-4 min-h-11 rounded-lg transition-colors border",
                            statusFilter === "CLOSED"
                                ? "bg-warning/20 border-warning/40 text-warning"
                                : "bg-surface border-border text-muted-foreground hover:bg-surface hover:text-foreground"
                        )}
                    >
                        <span className="text-xs font-semibold uppercase tracking-wide">{closedCount} terminé{closedCount !== 1 ? "s" : ""}</span>
                    </button>
                    <div className="flex items-center gap-2.5 px-4 min-h-11 rounded-lg bg-surface border border-border">
                        <TrendingUp className="w-3.5 h-3.5 text-muted-foreground" />
                        <span className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">{totalVotes} vote{totalVotes !== 1 ? "s" : ""}</span>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    {/* Sort dropdown */}
                    <div className="relative">
                        <button
                            onClick={() => { setShowSort(!showSort); setShowFilters(false); }}
                            aria-expanded={showSort}
                            aria-haspopup="menu"
                            className={cn(
                                "flex items-center gap-2 px-3 min-h-11 rounded-lg border text-xs font-medium transition-colors",
                                showSort
                                    ? "bg-info/10 border-info/40 text-info"
                                    : "bg-surface border-border text-muted-foreground hover:text-foreground hover:border-border"
                            )}
                        >
                            <ArrowUpDown className="w-3 h-3" />
                            {currentSort.label}
                        </button>
                        {showSort && (
                            <div className="absolute right-0 top-full mt-1 z-20 bg-background border border-border rounded-lg overflow-hidden min-w-[175px]">
                                    {SORT_OPTIONS.map(opt => (
                                        <button
                                            key={opt.value}
                                            onClick={() => { setSortKey(opt.value); setShowSort(false); }}
                                            aria-pressed={sortKey === opt.value}
                                            className={cn(
                                                "flex items-center gap-2 w-full px-3 py-2.5 text-xs font-medium text-left transition-colors",
                                                sortKey === opt.value
                                                    ? "bg-info/10 text-info"
                                                    : "text-muted-foreground hover:bg-surface hover:text-foreground"
                                            )}
                                        >
                                            <opt.icon className="w-3 h-3" />
                                            {opt.label}
                                        </button>
                                    ))}
                            </div>
                        )}
                    </div>

                    {/* Filter toggle */}
                    <button
                        onClick={() => { setShowFilters(!showFilters); setShowSort(false); }}
                        aria-expanded={showFilters}
                        className={cn(
                            "flex items-center gap-2 px-3 min-h-11 rounded-lg border text-xs font-medium transition-colors",
                            showFilters
                                ? "bg-info/10 border-info/20 text-info"
                                : "bg-surface border-border text-muted-foreground hover:text-foreground hover:border-border"
                        )}
                    >
                        {showFilters ? <X className="w-3 h-3" /> : <Filter className="w-3 h-3" />}
                        Filtres
                    </button>
                </div>
            </div >

            {/* Filter panel */}
            {showFilters && (
                <div className="da-sondages-panel p-6 rounded-lg bg-surface border border-border space-y-8">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                    <div>
                                        <div className="flex items-center gap-2 mb-4">
                                            <ListFilter className="w-3.5 h-3.5 text-muted-foreground" />
                                            <p className="text-caption font-semibold uppercase tracking-wide text-muted-foreground leading-none">Filtrer par Catégorie</p>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {CATEGORY_FILTERS.map(f => (
                                                <button
                                                    key={f.value}
                                                    onClick={() => setCategoryFilter(f.value)}
                                                    aria-pressed={categoryFilter === f.value}
                                                    className={cn(
                                                        "flex items-center gap-2 px-4 min-h-11 rounded-lg text-caption font-semibold uppercase tracking-wide border transition-colors",
                                                        categoryFilter === f.value
                                                            ? "bg-info/10 border-info/40 text-info"
                                                            : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-surface hover:border-border"
                                                    )}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 mb-4">
                                            <LayoutGrid className="w-3.5 h-3.5 text-muted-foreground" />
                                            <p className="text-caption font-semibold uppercase tracking-wide text-muted-foreground leading-none">Filtrer par Statut</p>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            {STATUS_FILTERS.map(f => (
                                                <button
                                                    key={f.value}
                                                    onClick={() => setStatusFilter(f.value)}
                                                    aria-pressed={statusFilter === f.value}
                                                    className={cn(
                                                        "px-4 min-h-11 rounded-lg text-caption font-semibold uppercase tracking-wide border transition-colors",
                                                        statusFilter === f.value
                                                            ? "bg-info/10 border-info/40 text-info"
                                                            : "bg-surface border-border text-muted-foreground hover:text-foreground hover:bg-surface hover:border-border"
                                                    )}
                                                >
                                                    {f.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>

                                {(categoryFilter !== "ALL" || statusFilter !== "ALL") && (
                                    <div className="pt-4 border-t border-border flex justify-center">
                                        <button
                                            onClick={() => { setCategoryFilter("ALL"); setStatusFilter("ALL"); }}
                                            className="group flex items-center gap-2 min-h-11 text-caption font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground transition-colors"
                                        >
                                            <X className="w-3 h-3 transition-transform group-hover:rotate-90" />
                                            Réinitialiser les filtres
                                        </button>
                                    </div>
                                )}
                            </div>
            )}

            {/* Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {sorted.map((poll, i) => (
                    <PollCard key={poll.id} poll={poll} guildId={guildId} index={i} />
                ))}
            </div>

            {sorted.length === 0 && polls.length > 0 && (
                <div className="text-center py-12 text-muted-foreground text-sm">
                    Aucun sondage ne correspond aux filtres sélectionnés.
                </div>
            )}

            {/* View Switching Footer */}
            {polls.length > 0 && (
                <div className="flex justify-center pt-8 border-t border-border">
                    {statusFilter === "ACTIVE" ? (
                        <Link
                            href={`/dashboard/${guildId}/sondages/archives`}
                            className="group flex items-center gap-3 px-6 min-h-11 rounded-lg bg-surface border border-border hover:bg-surface hover:border-border transition-colors text-muted-foreground hover:text-foreground"
                        >
                            <History className="w-4 h-4" />
                            <span className="text-xs font-semibold uppercase tracking-wide">Voir les archives du Sigil</span>
                            <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                        </Link>
                    ) : (
                        <Link
                            href={`/dashboard/${guildId}/sondages`}
                            className="group flex items-center gap-3 px-6 min-h-11 rounded-lg bg-info/10 border border-info/20 hover:bg-info/20 transition-colors text-info"
                        >
                            <span className="text-caption font-semibold uppercase tracking-wide">Retour aux sondages en cours</span>
                        </Link>
                    )}
                </div>
            )}
        </div>
    );
}
