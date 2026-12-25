"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X, LayoutGrid, SlidersHorizontal, RotateCcw } from "lucide-react";
import { DofusUiIcon, type DofusUiIconName } from "@/components/shared/dofus-ui-icon";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

export interface DjFiltersState {
    search: string;
    mode: string;         // "" | "DONJON" | "QUETE"
    minLevel: number;
    maxLevel: number;
    showClosed: boolean;
    onlyWithAchievement: boolean;
    onlyWithSpots: boolean;
}

export const DEFAULT_FILTERS: DjFiltersState = {
    search: "",
    mode: "",
    minLevel: 1,
    maxLevel: 1000,
    showClosed: false,
    onlyWithAchievement: false,
    onlyWithSpots: false,
};

interface DjFiltersBarProps {
    filters: DjFiltersState;
    onChange: (f: DjFiltersState) => void;
    total: number;
    filtered: number;
    /** Nombre de posts par mode (`""` = tous modes) : on ne clique plus à l'aveugle. */
    modeCounts?: Record<string, number>;
}

const LEVEL_PRESETS = [
    { label: "Tout", min: 1, max: 1000 },
    { label: "1-100", min: 1, max: 100 },
    { label: "100-140", min: 100, max: 140 },
    { label: "140-200", min: 140, max: 200 },
    { label: "200+", min: 200, max: 1000 },
];

/** Segments de mode — pictos Dofus (mêmes fichiers que Succès/Ladder) + compteur. */
const MODE_SEGMENTS: Array<{ value: string; label: string; asset: DofusUiIconName | null }> = [
    { value: "", label: "Tout", asset: null },
    { value: "DONJON", label: "Donjons", asset: "dungeon" },
    { value: "QUETE", label: "Quêtes", asset: "quest" },
    { value: "DEFI", label: "Défis", asset: "challenge" },
    { value: "TITAN", label: "Titans", asset: "titan" },
];

export function DjFiltersBar({ filters, onChange, total, filtered, modeCounts = {} }: DjFiltersBarProps) {
    const searchRef = useRef<HTMLInputElement>(null);
    const [showAdvanced, setShowAdvanced] = useState(false);

    // Raccourci « / » : focus la recherche sans voler la frappe d'un champ déjà actif.
    useEffect(() => {
        function onKeyDown(e: KeyboardEvent) {
            if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
            const el = document.activeElement as HTMLElement | null;
            if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
            e.preventDefault();
            searchRef.current?.focus();
        }
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const hasActiveAdvancedFilters =
        filters.minLevel !== 1 ||
        filters.maxLevel !== 1000 ||
        filters.showClosed ||
        filters.onlyWithAchievement ||
        filters.onlyWithSpots;

    const activeAdvancedCount = [
        filters.minLevel !== 1 || filters.maxLevel !== 1000,
        filters.showClosed,
        filters.onlyWithAchievement,
        filters.onlyWithSpots,
    ].filter(Boolean).length;

    const hasActiveFilters = filters.search !== "" || filters.mode !== "" || hasActiveAdvancedFilters;

    const activePreset = LEVEL_PRESETS.find(
        (p) => p.min === filters.minLevel && p.max === filters.maxLevel
    );

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-dj-filters space-y-3" data-tour="donjons-filters">
            {/* Barre principale : recherche, modes, filtres, réinitialisation */}
            <div className="space-y-2.5">
                <div className="group relative">
                    <Search className={cn(
                        "pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 transition-colors",
                        filters.search ? "text-foreground" : "text-muted-foreground group-focus-within:text-foreground"
                    )} />
                    <input
                        ref={searchRef}
                        type="text"
                        value={filters.search}
                        onChange={(e) => onChange({ ...filters, search: e.target.value })}
                        placeholder="Rechercher un donjon, boss, quête…"
                        aria-label="Rechercher un donjon, un boss ou une quête"
                        className="da-dj-search h-11 w-full rounded-lg border border-border bg-background/60 pl-10 pr-10 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 hover:border-border-strong focus:border-accent focus:ring-2 focus:ring-accent/20"
                    />
                    {filters.search ? (
                        <button
                            type="button"
                            onClick={() => onChange({ ...filters, search: "" })}
                            title="Effacer la recherche"
                            aria-label="Effacer la recherche"
                            className="da-dj-clear absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    ) : (
                        <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-muted-foreground md:block">
                            /
                        </kbd>
                    )}
                </div>

                <div className="flex items-center gap-2">
                    {/* Segments de mode — défilement horizontal discret sur mobile */}
                    <div
                        className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
                        role="group"
                        aria-label="Type de post"
                    >
                        {MODE_SEGMENTS.map(({ value, label, asset }) => {
                            const isActive = filters.mode === value;
                            const count = modeCounts[value] ?? 0;
                            return (
                                <button
                                    key={value || "all"}
                                    type="button"
                                    onClick={() => onChange({ ...filters, mode: value })}
                                    aria-pressed={isActive}
                                    className={cn(
                                        "da-dj-seg flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-caption font-bold transition-colors",
                                        isActive
                                            ? "bg-elevated border-border-strong text-foreground shadow-sm"
                                            : "border-transparent text-muted-foreground hover:bg-surface hover:text-foreground"
                                    )}
                                >
                                    {asset
                                        ? <DofusUiIcon name={asset} size={13} />
                                        : <LayoutGrid className="h-3.5 w-3.5 shrink-0" />}
                                    <span>{label}</span>
                                    {count > 0 && (
                                        <span className={cn(
                                            "rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                                            isActive ? "bg-background/70 text-foreground" : "bg-surface/70 text-muted-foreground"
                                        )}>
                                            {count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>

                    <button
                        type="button"
                        onClick={() => setShowAdvanced(!showAdvanced)}
                        aria-expanded={showAdvanced}
                        aria-controls="dj-advanced-filters"
                        className={cn(
                            "da-dj-seg da-dj-filterbtn flex h-11 shrink-0 items-center justify-center gap-2 rounded-lg border px-3.5 text-caption font-bold transition-colors",
                            showAdvanced || hasActiveAdvancedFilters
                                ? "border-accent/50 bg-elevated text-foreground"
                                : "border-border bg-surface/40 text-muted-foreground hover:bg-surface hover:text-foreground"
                        )}
                    >
                        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                        Filtres
                        {activeAdvancedCount > 0 && (
                            <span className="rounded-full bg-accent px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent-foreground">
                                {activeAdvancedCount}
                            </span>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => onChange({ ...DEFAULT_FILTERS })}
                        disabled={!hasActiveFilters}
                        className="da-dj-seg da-dj-reset flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border bg-surface/40 px-3 text-caption font-bold text-muted-foreground transition-colors enabled:hover:border-danger/40 enabled:hover:bg-danger/10 enabled:hover:text-danger disabled:cursor-default disabled:opacity-35"
                        title="Effacer les filtres"
                        aria-label="Effacer les filtres"
                    >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span className="hidden sm:inline">Réinitialiser</span>
                    </button>
                </div>
            </div>

            {/* Filtres avancés — hauteur animée (la page ne saute plus) */}
            <div
                id="dj-advanced-filters"
                className={cn(
                    "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                    showAdvanced ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                )}
            >
                <div className="overflow-hidden">
                    <div className="da-dj-advanced flex flex-col gap-3 rounded-lg border border-border/70 bg-background/40 p-3 sm:flex-row sm:flex-wrap sm:items-center">
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="mr-1 text-caption text-[10px] font-bold text-muted-foreground">Niveau</span>
                            {LEVEL_PRESETS.map((preset) => {
                                const isActive = activePreset?.label === preset.label;
                                return (
                                    <button
                                        key={preset.label}
                                        type="button"
                                        onClick={() => onChange({ ...filters, minLevel: preset.min, maxLevel: preset.max })}
                                        aria-pressed={isActive}
                                        className={cn(
                                            "da-dj-preset rounded-lg border px-2.5 py-1 text-caption font-bold transition-colors",
                                            isActive
                                                ? "bg-elevated border-border-strong text-foreground shadow-sm"
                                                : "border-transparent text-muted-foreground hover:bg-surface hover:text-foreground"
                                        )}
                                    >
                                        {preset.label}
                                    </button>
                                );
                            })}
                        </div>

                        <div className="hidden h-4 w-px bg-border/70 sm:block" />

                        <div className="flex flex-wrap items-center gap-1.5">
                            <ToggleChip
                                asset="player"
                                label="Places dispo"
                                active={filters.onlyWithSpots}
                                onToggle={() => onChange({ ...filters, onlyWithSpots: !filters.onlyWithSpots })}
                            />
                            <ToggleChip
                                asset="success"
                                label="Avec succès"
                                active={filters.onlyWithAchievement}
                                onToggle={() => onChange({ ...filters, onlyWithAchievement: !filters.onlyWithAchievement })}
                            />
                            <ToggleChip
                                asset="closed"
                                label="Posts fermés"
                                active={filters.showClosed}
                                onToggle={() => onChange({ ...filters, showClosed: !filters.showClosed })}
                            />
                        </div>

                        {hasActiveFilters && (
                            <span className="font-mono text-caption tabular-nums text-muted-foreground sm:ml-auto">
                                {filtered}/{total} résultats
                            </span>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

function ToggleChip({
    asset, label, active, onToggle,
}: {
    asset: DofusUiIconName;
    label: string;
    active: boolean;
    onToggle: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-pressed={active}
            className={cn(
                "da-dj-toggle flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-caption font-bold transition-colors",
                active
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-transparent bg-surface/60 text-muted-foreground hover:bg-surface hover:text-foreground"
            )}
        >
            <DofusUiIcon name={asset} size={13} className={active ? undefined : "opacity-60"} />
            {label}
        </button>
    );
}
