"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { MemberCard } from "./member-card";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { ALIGNMENTS, DOFUS_CLASSES, DOFUS_JOBS, ORDERS } from "@/lib/dofus-assets";
import { ClassIcon } from "@/components/shared/class-icon";
import { GameIcon } from "@/components/shared/game-icon";
import { EmptyState } from "@/components/ui/empty-state";
import { Search, Filter, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
    matchesDirectorySearch,
    matchesDirectoryStatus,
    sortDirectoryMembers,
    type DirectorySort,
    type DirectoryStatusFilter,
} from "@/lib/directory-filters";

/**
 * Annuaire de guilde — contrat « registre » Gouache.
 *
 * Cartes iso (quatre zones fixes), recherche accent-insensible, filtres
 * existants + statuts (en ligne, vacances, staff, essai, artisan), tri et
 * pagination douce. Aucune largeur fixe, aucun débordement.
 */
const FILTER_TRIGGER =
    "h-11 border border-border bg-surface hover:border-border-strong text-muted-foreground gap-2 px-3.5 font-semibold text-caption rounded-md transition-colors group/btn";
const FILTER_TRIGGER_ACTIVE = "border-border-strong bg-elevated text-foreground";
const FILTER_ICON = "w-4 h-4 object-contain opacity-70 group-hover/btn:opacity-100 transition-opacity";
const FILTER_ICON_ACTIVE = "opacity-100";
const FILTER_CLEAR = "ml-1 rounded-sm hover:bg-elevated p-0.5 transition-colors cursor-pointer";
const FILTER_CLEAR_ICON = "w-3.5 h-3.5 text-muted-foreground hover:text-foreground";
const PICKER_ITEM =
    "flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-md cursor-pointer transition-colors border h-auto";
const PICKER_ITEM_IDLE =
    "bg-surface border-border hover:border-border-strong text-muted-foreground hover:text-foreground aria-selected:bg-surface aria-selected:text-foreground!";
const PICKER_ITEM_ACTIVE =
    "bg-elevated border-border-strong text-foreground aria-selected:bg-elevated aria-selected:text-foreground!";
const PICKER_TILE = "relative flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-md border transition-colors";

const PAGE_SIZE = 24;

const STATUS_OPTIONS: { id: DirectoryStatusFilter; label: string; icon: string }[] = [
    { id: "all", label: "Tous", icon: "party.png" },
    { id: "online", label: "En ligne", icon: "star-filled.png" },
    { id: "vacation", label: "En vacances", icon: "pin-clock.png" },
    { id: "staff", label: "Staff", icon: "crown.png" },
    { id: "trial", label: "Essai", icon: "tick.png" },
    { id: "artisan", label: "Artisan", icon: "recipe.png" },
];

const SORT_OPTIONS: { id: DirectorySort; label: string }[] = [
    { id: "alpha", label: "Nom (A → Z)" },
    { id: "classe", label: "Classe" },
    { id: "recent", label: "Arrivée récente" },
    { id: "activity", label: "Activité récente" },
];

interface MemberDirectoryProps {
    initialMembers: any[];
    legendaryItems: any[];
    guildId: string;
    readOnly?: boolean;
}

export function MemberDirectory({ initialMembers, legendaryItems, guildId, readOnly = false }: MemberDirectoryProps) {
    const [members] = useState(initialMembers);
    // Horloge partagée avec les cartes : 0 au SSR (déterministe), puis rafraîchie chaque minute
    // pour que filtres et statuts des cartes ne divergent pas dans le temps.
    const [nowMs, setNowMs] = useState(0);
    useEffect(() => {
        const tick = () => setNowMs(Date.now());
        tick();
        const timer = window.setInterval(tick, 60_000);
        return () => window.clearInterval(timer);
    }, []);

    const [search, setSearch] = useState("");
    const [selectedClass, setSelectedClass] = useState<string | null>(null);
    const [selectedJob, setSelectedJob] = useState<string | null>(null);
    const [selectedAlignment, setSelectedAlignment] = useState<string | null>(null);
    const [selectedOrder, setSelectedOrder] = useState<string | null>(null);
    const [selectedLegendary, setSelectedLegendary] = useState<string | null>(null);
    const [filterLegendaryPet, setFilterLegendaryPet] = useState(false);
    const [statusFilter, setStatusFilter] = useState<DirectoryStatusFilter>("all");
    const [sort, setSort] = useState<DirectorySort>("alpha");
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

    const [isOpenClass, setIsOpenClass] = useState(false);
    const [isOpenJob, setIsOpenJob] = useState(false);
    const [isOpenAlignment, setIsOpenAlignment] = useState(false);
    const [isOpenOrder, setIsOpenOrder] = useState(false);
    const [isOpenLegendary, setIsOpenLegendary] = useState(false);

    const filteredMembers = useMemo(() => {
        const list = members.filter((m) => {
            if (!matchesDirectorySearch(m, search)) return false;
            if (!matchesDirectoryStatus(m, statusFilter, nowMs)) return false;

            if (selectedClass) {
                const targetClass = DOFUS_CLASSES.find((c) => c.id === selectedClass);
                if (!targetClass) return false;
                const memberClass = typeof m.classe === "string" ? m.classe.toLowerCase() : null;
                if (memberClass !== targetClass.name.toLowerCase() && memberClass !== targetClass.id) return false;
            }

            if (selectedJob) {
                const jobs = Array.isArray(m.metiers) ? m.metiers : [];
                const hasJob = jobs.some((j: any) => typeof j === "string" && j.toLowerCase() === selectedJob.toLowerCase());
                if (!hasJob) return false;
            }

            if (selectedAlignment) {
                const mainMatch = m.alignment === selectedAlignment;
                const muleMatch = Array.isArray(m.altPseudos)
                    ? m.altPseudos.some((alt: any) => alt && typeof alt === "object" && alt.alignment === selectedAlignment)
                    : false;
                if (!mainMatch && !muleMatch) return false;
            }

            if (selectedOrder) {
                const mainMatch = m.alignmentOrder === selectedOrder;
                const muleMatch = Array.isArray(m.altPseudos)
                    ? m.altPseudos.some((alt: any) => alt && typeof alt === "object" && alt.alignmentOrder === selectedOrder)
                    : false;
                if (!mainMatch && !muleMatch) return false;
            }

            if (selectedLegendary) {
                const hasLegendary =
                    Array.isArray(m.legendaryCrafts) && m.legendaryCrafts.some((lc: any) => lc.id === selectedLegendary);
                if (!hasLegendary) return false;
            }

            if (filterLegendaryPet && !m.hasLegendaryPet) return false;
            return true;
        });
        return sortDirectoryMembers(list, sort);
    }, [
        members,
        search,
        selectedClass,
        selectedJob,
        selectedAlignment,
        selectedOrder,
        selectedLegendary,
        filterLegendaryPet,
        statusFilter,
        sort,
        nowMs,
    ]);

    useEffect(() => {
        setVisibleCount(PAGE_SIZE);
    }, [search, selectedClass, selectedJob, selectedAlignment, selectedOrder, selectedLegendary, filterLegendaryPet, statusFilter, sort]);

    const visibleMembers = filteredMembers.slice(0, visibleCount);
    const hasMore = visibleCount < filteredMembers.length;

    const resetFilters = () => {
        setSearch("");
        setSelectedClass(null);
        setSelectedJob(null);
        setSelectedAlignment(null);
        setSelectedOrder(null);
        setSelectedLegendary(null);
        setFilterLegendaryPet(false);
        setStatusFilter("all");
        setSort("alpha");
        setVisibleCount(PAGE_SIZE);
    };

    const activeFiltersCount =
        (search.trim() ? 1 : 0) +
        (selectedClass ? 1 : 0) +
        (selectedJob ? 1 : 0) +
        (selectedAlignment ? 1 : 0) +
        (selectedOrder ? 1 : 0) +
        (selectedLegendary ? 1 : 0) +
        (filterLegendaryPet ? 1 : 0) +
        (statusFilter !== "all" ? 1 : 0);

    const getSelectedClassName = () => DOFUS_CLASSES.find((c) => c.id === selectedClass)?.name;
    const getSelectedJobName = () => {
        for (const cat of Object.values(DOFUS_JOBS)) {
            const found = cat.find((j) => j.id === selectedJob);
            if (found) return found.name;
        }
        return selectedJob;
    };
    const getSelectedLegendaryName = () => legendaryItems.find((i) => i.id === selectedLegendary)?.name;
    const getSelectedAlignmentName = () => (ALIGNMENTS as any).find((a: any) => a.id === selectedAlignment)?.name || selectedAlignment;
    const getSelectedOrderName = () =>
        selectedAlignment ? (ORDERS as any)[selectedAlignment]?.find((o: any) => o.id === selectedOrder)?.name || "Ordre" : "Ordre";

    return (
        <div className="da-annuaire w-full">
            <div className="mb-5 border-b border-border pb-4" data-tour="annuaire-grid">
                <p className="reg-eyebrow flex items-center gap-2">
                    <GameIcon src="party.png" className="w-3.5 h-3.5" />
                    Effectif
                </p>
                <h2 className="da-annuaire-title mt-1.5">Effectif de guilde</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                    <span className="reg-mono text-foreground">{members.length}</span> membre{members.length > 1 ? "s" : ""} — recherchez par pseudo, classe, métier ou alignement.
                </p>
            </div>

            {/* Filtres */}
            <div className="da-annuaire-toolbar mb-4 space-y-3 p-3" data-tour="annuaire-filters">
                <div className="flex flex-col gap-2.5 md:flex-row">
                    <div className="relative min-w-0 flex-1" data-tour="annuaire-search">
                        <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <input
                            type="search"
                            placeholder="Rechercher par pseudo, mule, classe, discord…"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            aria-label="Rechercher un membre"
                            className="h-11 w-full rounded-md border border-border bg-surface pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-strong [&::-webkit-search-cancel-button]:appearance-none"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
                                aria-label="Effacer la recherche"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {/* Classe */}
                        <Popover open={isOpenClass} onOpenChange={setIsOpenClass}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn(FILTER_TRIGGER, selectedClass && FILTER_TRIGGER_ACTIVE)}>
                                    <GameIcon src="crossed-swords.png" className={cn(FILTER_ICON, selectedClass && FILTER_ICON_ACTIVE)} />
                                    {selectedClass ? <span className="max-w-[130px] truncate">{getSelectedClassName()}</span> : "Classe"}
                                    {selectedClass && (
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            className={FILTER_CLEAR}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                setSelectedClass(null);
                                            }}
                                            onKeyDown={(e) => e.key === "Enter" && setSelectedClass(null)}
                                            aria-label="Supprimer le filtre classe"
                                        >
                                            <X className={FILTER_CLEAR_ICON} />
                                        </span>
                                    )}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[340px] max-w-[calc(100vw-2rem)] p-0 bg-surface border-border" align="end">
                                <Command className="bg-transparent">
                                    <CommandInput placeholder="Chercher une classe..." className="h-11 border-none bg-transparent" />
                                    <CommandList className="max-h-[380px]">
                                        <CommandEmpty>Aucune classe trouvée.</CommandEmpty>
                                        <CommandGroup heading="Classes" className="text-muted-foreground text-caption p-2">
                                            <div className="grid grid-cols-4 gap-2">
                                                {DOFUS_CLASSES.map((c) => (
                                                    <CommandItem
                                                        key={c.id}
                                                        value={c.name}
                                                        onSelect={() => {
                                                            setSelectedClass(selectedClass === c.id ? null : c.id);
                                                            setIsOpenClass(false);
                                                        }}
                                                        className={cn(PICKER_ITEM, selectedClass === c.id ? PICKER_ITEM_ACTIVE : PICKER_ITEM_IDLE)}
                                                    >
                                                        <ClassIcon classId={c.id} size={34} className="filter" />
                                                        <span className="w-full truncate text-center text-caption font-semibold">{c.name}</span>
                                                    </CommandItem>
                                                ))}
                                            </div>
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>

                        {/* Métier */}
                        <Popover open={isOpenJob} onOpenChange={setIsOpenJob}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn(FILTER_TRIGGER, selectedJob && FILTER_TRIGGER_ACTIVE)}>
                                    <GameIcon src="hammer.png" className={cn(FILTER_ICON, selectedJob && FILTER_ICON_ACTIVE)} />
                                    {selectedJob ? <span className="max-w-[130px] truncate">{getSelectedJobName()}</span> : "Métier (200)"}
                                    {selectedJob && (
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            className={FILTER_CLEAR}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                setSelectedJob(null);
                                            }}
                                            onKeyDown={(e) => e.key === "Enter" && setSelectedJob(null)}
                                            aria-label="Supprimer le filtre métier"
                                        >
                                            <X className={FILTER_CLEAR_ICON} />
                                        </span>
                                    )}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[340px] max-w-[calc(100vw-2rem)] p-0 bg-surface border-border" align="end">
                                <Command className="bg-transparent">
                                    <CommandInput placeholder="Chercher un métier..." className="h-11 border-none bg-transparent" />
                                    <CommandList className="max-h-[380px]">
                                        <CommandEmpty>Aucun métier trouvé.</CommandEmpty>
                                        <CommandGroup className="p-0">
                                            {Object.entries(DOFUS_JOBS).map(([category, jobs]) => (
                                                <div key={category} className="mb-2">
                                                    <div className="sticky top-0 z-10 border-y border-border bg-surface px-3 py-1.5 text-caption font-semibold text-muted-foreground">
                                                        {category}
                                                    </div>
                                                    <div className="grid grid-cols-4 gap-2 p-2.5">
                                                        {jobs.map((job) => (
                                                            <CommandItem
                                                                key={job.id}
                                                                value={job.name}
                                                                onSelect={() => {
                                                                    setSelectedJob(selectedJob === job.id ? null : job.id);
                                                                    setIsOpenJob(false);
                                                                }}
                                                                className={cn(PICKER_ITEM, selectedJob === job.id ? PICKER_ITEM_ACTIVE : PICKER_ITEM_IDLE)}
                                                            >
                                                                <div className="relative flex h-8 w-8 items-center justify-center">
                                                                    {job.icon.startsWith("/") ? (
                                                                        <Image src={job.icon} alt={job.name} fill className="object-contain" sizes="32px" unoptimized />
                                                                    ) : (
                                                                        <span className="text-xl" aria-hidden="true">{job.icon}</span>
                                                                    )}
                                                                </div>
                                                                <span className="w-full truncate text-center text-caption font-semibold">{job.name}</span>
                                                            </CommandItem>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>

                        {/* Alignement */}
                        <Popover open={isOpenAlignment} onOpenChange={setIsOpenAlignment}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn(FILTER_TRIGGER, selectedAlignment && FILTER_TRIGGER_ACTIVE)}>
                                    <GameIcon src="shield.png" className={cn(FILTER_ICON, selectedAlignment && FILTER_ICON_ACTIVE)} />
                                    <span className="max-w-[130px] truncate">{selectedAlignment ? getSelectedAlignmentName() : "Alignement"}</span>
                                    {selectedAlignment && (
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            className={FILTER_CLEAR}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                setSelectedAlignment(null);
                                                setSelectedOrder(null);
                                            }}
                                            onKeyDown={(e) => e.key === "Enter" && (setSelectedAlignment(null), setSelectedOrder(null))}
                                            aria-label="Supprimer le filtre alignement"
                                        >
                                            <X className={FILTER_CLEAR_ICON} />
                                        </span>
                                    )}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[320px] max-w-[calc(100vw-2rem)] p-4 bg-surface border-border" align="end">
                                <div className="space-y-3">
                                    <h4 className="flex items-center gap-2 text-caption font-semibold text-muted-foreground">
                                        <GameIcon src="shield.png" className="h-3 w-3" /> Factions
                                    </h4>
                                    <div className="grid grid-cols-3 gap-2">
                                        {ALIGNMENTS.map((a) => {
                                            const isSelected = selectedAlignment === a.id;
                                            return (
                                                <button
                                                    key={a.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedAlignment(isSelected ? null : a.id);
                                                        setSelectedOrder(null);
                                                        setIsOpenAlignment(false);
                                                    }}
                                                    className={cn(
                                                        PICKER_TILE,
                                                        isSelected ? "border-accent/60 bg-elevated" : "border-border bg-surface hover:border-border-strong",
                                                    )}
                                                >
                                                    <div className="relative h-9 w-9 overflow-hidden rounded-full border border-border">
                                                        <Image src={a.icon} alt={a.name} fill className="scale-[1.3] object-cover" />
                                                    </div>
                                                    <span className={cn("w-full truncate text-center text-caption font-semibold", isSelected ? "text-accent" : "text-muted-foreground")}>
                                                        {a.name}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </PopoverContent>
                        </Popover>

                        {/* Ordre */}
                        {selectedAlignment && selectedAlignment !== "neutre" && (
                            <Popover open={isOpenOrder} onOpenChange={setIsOpenOrder}>
                                <PopoverTrigger asChild>
                                    <Button variant="outline" className={cn(FILTER_TRIGGER, selectedOrder && FILTER_TRIGGER_ACTIVE)}>
                                        <GameIcon src="crown.png" className={cn(FILTER_ICON, selectedOrder && FILTER_ICON_ACTIVE)} />
                                        <span className="max-w-[130px] truncate">{selectedOrder ? getSelectedOrderName() : "Ordre"}</span>
                                        {selectedOrder && (
                                            <span
                                                role="button"
                                                tabIndex={0}
                                                className={FILTER_CLEAR}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    e.preventDefault();
                                                    setSelectedOrder(null);
                                                }}
                                                onKeyDown={(e) => e.key === "Enter" && setSelectedOrder(null)}
                                                aria-label="Supprimer le filtre ordre"
                                            >
                                                <X className={FILTER_CLEAR_ICON} />
                                            </span>
                                        )}
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-[360px] max-w-[calc(100vw-2rem)] p-4 bg-surface border-border" align="end">
                                    <div className="space-y-3">
                                        <h4 className="flex items-center gap-2 text-caption font-semibold text-muted-foreground">
                                            <GameIcon src="crown.png" className="h-3 w-3" /> Ordres
                                        </h4>
                                        <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
                                            {(ORDERS as any)[selectedAlignment].map((o: any) => {
                                                const isSelected = selectedOrder === o.id;
                                                return (
                                                    <button
                                                        key={o.id}
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedOrder(isSelected ? null : o.id);
                                                            setIsOpenOrder(false);
                                                        }}
                                                        className={cn(
                                                            PICKER_TILE,
                                                            "h-22 text-center",
                                                            isSelected ? "border-accent/60 bg-elevated" : "border-border bg-surface hover:border-border-strong",
                                                        )}
                                                    >
                                                        <div className="relative h-8 w-8 shrink-0 overflow-hidden">
                                                            <Image src={o.icon} alt={o.name} fill className="object-contain" />
                                                        </div>
                                                        <span className={cn("line-clamp-2 w-full break-words px-1 text-center text-caption font-semibold", isSelected ? "text-accent" : "text-muted-foreground")}>
                                                            {o.name}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </PopoverContent>
                            </Popover>
                        )}

                        {/* Légendaire */}
                        <Popover open={isOpenLegendary} onOpenChange={setIsOpenLegendary}>
                            <PopoverTrigger asChild>
                                <Button variant="outline" className={cn(FILTER_TRIGGER, selectedLegendary && FILTER_TRIGGER_ACTIVE)}>
                                    <GameIcon src="chest.png" className={cn(FILTER_ICON, selectedLegendary && FILTER_ICON_ACTIVE)} />
                                    {selectedLegendary ? <span className="max-w-[130px] truncate">{getSelectedLegendaryName()}</span> : "Légendaire"}
                                    {selectedLegendary && (
                                        <span
                                            role="button"
                                            tabIndex={0}
                                            className={FILTER_CLEAR}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                e.preventDefault();
                                                setSelectedLegendary(null);
                                            }}
                                            onKeyDown={(e) => e.key === "Enter" && setSelectedLegendary(null)}
                                            aria-label="Supprimer le filtre légendaire"
                                        >
                                            <X className={FILTER_CLEAR_ICON} />
                                        </span>
                                    )}
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-[300px] max-w-[calc(100vw-2rem)] p-0 bg-surface border-border" align="end">
                                <Command className="bg-transparent">
                                    <CommandInput placeholder="Chercher un objet..." className="h-11 border-none bg-transparent" />
                                    <CommandList className="max-h-[300px]">
                                        <CommandEmpty>Aucun objet trouvé.</CommandEmpty>
                                        <CommandGroup heading="Objets légendaires" className="text-muted-foreground text-caption p-2">
                                            <div className="grid grid-cols-2 gap-2 p-2">
                                                {legendaryItems.map((item) => (
                                                    <CommandItem
                                                        key={item.id}
                                                        value={item.name}
                                                        onSelect={() => {
                                                            setSelectedLegendary(selectedLegendary === item.id ? null : item.id);
                                                            setIsOpenLegendary(false);
                                                        }}
                                                        className={cn(
                                                            PICKER_ITEM,
                                                            "relative h-24 text-center",
                                                            selectedLegendary === item.id ? PICKER_ITEM_ACTIVE : PICKER_ITEM_IDLE,
                                                        )}
                                                    >
                                                        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-elevated">
                                                            {item.imageUrl ? (
                                                                // eslint-disable-next-line @next/next/no-img-element
                                                                <img
                                                                    src={item.imageUrl.startsWith("/") ? item.imageUrl : `/api/proxy-image?url=${encodeURIComponent(item.imageUrl)}`}
                                                                    alt={item.name}
                                                                    width={30}
                                                                    height={30}
                                                                    className="object-contain"
                                                                />
                                                            ) : (
                                                                <GameIcon src="chest.png" className="h-5 w-5 opacity-60" />
                                                            )}
                                                        </div>
                                                        <div className="flex flex-col items-center px-1">
                                                            <span className="line-clamp-2 text-center text-caption font-semibold">{item.name}</span>
                                                            <span className="mt-0.5 text-caption text-muted-foreground">{item.jobRequired}</span>
                                                        </div>
                                                    </CommandItem>
                                                ))}
                                            </div>
                                        </CommandGroup>
                                    </CommandList>
                                </Command>
                            </PopoverContent>
                        </Popover>

                        {/* Familier légendaire */}
                        <Button
                            variant="outline"
                            onClick={() => setFilterLegendaryPet(!filterLegendaryPet)}
                            aria-pressed={filterLegendaryPet}
                            className={cn(FILTER_TRIGGER, "shrink-0", filterLegendaryPet && FILTER_TRIGGER_ACTIVE)}
                        >
                            <GameIcon src="star-filled.png" className={cn(FILTER_ICON, filterLegendaryPet && FILTER_ICON_ACTIVE)} />
                            Service familier
                            {filterLegendaryPet && (
                                <span
                                    role="button"
                                    tabIndex={0}
                                    className={FILTER_CLEAR}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setFilterLegendaryPet(false);
                                    }}
                                    onKeyDown={(e) => e.key === "Enter" && setFilterLegendaryPet(false)}
                                    aria-label="Supprimer le filtre familier"
                                >
                                    <X className={FILTER_CLEAR_ICON} />
                                </span>
                            )}
                        </Button>

                        {activeFiltersCount > 0 && (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={resetFilters}
                                className="h-11 w-11 rounded-md text-muted-foreground hover:bg-elevated hover:text-foreground"
                                title="Réinitialiser les filtres"
                                aria-label="Réinitialiser les filtres"
                            >
                                <X className="h-4 w-4" />
                            </Button>
                        )}
                    </div>
                </div>

                {/* Statuts + tri */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par statut">
                        {STATUS_OPTIONS.map((option) => {
                            const active = statusFilter === option.id;
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    onClick={() => setStatusFilter(option.id)}
                                    aria-pressed={active}
                                    className={cn(
                                        "inline-flex h-11 items-center gap-1.5 rounded-md border px-2.5 text-caption font-semibold transition-colors",
                                        active
                                            ? "border-border-strong bg-elevated text-foreground"
                                            : "border-border bg-surface text-muted-foreground hover:border-border-strong hover:text-foreground",
                                    )}
                                >
                                    <GameIcon src={option.icon} className="h-3.5 w-3.5 opacity-75" />
                                    {option.label}
                                </button>
                            );
                        })}
                    </div>
                    <label className="inline-flex items-center gap-2 text-caption text-muted-foreground">
                        <span className="hidden sm:inline">Trier :</span>
                        <select
                            value={sort}
                            onChange={(e) => setSort(e.target.value as DirectorySort)}
                            aria-label="Trier les membres"
                            className="h-11 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground focus-visible:border-border-strong focus-visible:outline-none"
                        >
                            {SORT_OPTIONS.map((option) => (
                                <option key={option.id} value={option.id}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
            </div>

            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-sm text-muted-foreground">
                    <span className="reg-mono text-foreground">{filteredMembers.length}</span> membre{filteredMembers.length > 1 ? "s" : ""} trouvé{filteredMembers.length > 1 ? "s" : ""}
                    {visibleMembers.length < filteredMembers.length && (
                        <span className="text-caption"> · {visibleMembers.length} affiché{visibleMembers.length > 1 ? "s" : ""}</span>
                    )}
                </p>
                {activeFiltersCount > 0 && (
                    <button type="button" onClick={resetFilters} className="da-annuaire-link text-caption">
                        Tout effacer ({activeFiltersCount})
                    </button>
                )}
            </div>

            {filteredMembers.length > 0 ? (
                <>
                    <div className="da-member-grid">
                        {visibleMembers.map((member) => (
                            <MemberCard
                                key={member.id}
                                profile={member}
                                guildId={guildId}
                                readOnly={readOnly}
                                nowMs={nowMs}
                            />
                        ))}
                    </div>
                    {hasMore && (
                        <div className="mt-5 flex justify-center">
                            <button
                                type="button"
                                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                                className="da-annuaire-btn"
                            >
                                Voir plus ({filteredMembers.length - visibleMembers.length} restants)
                            </button>
                        </div>
                    )}
                </>
            ) : (
                <div className="py-12">
                    <EmptyState
                        icon={Filter}
                        title="Aucun membre trouvé"
                        description="Essayez de modifier vos filtres ou votre recherche pour trouver un compagnon de guilde."
                        variant="minimal"
                        className="rounded-lg"
                        action={{
                            label: "Réinitialiser les filtres",
                            onClick: resetFilters,
                        }}
                    />
                </div>
            )}
        </div>
    );
}
