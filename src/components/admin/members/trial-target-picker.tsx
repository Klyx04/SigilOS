"use client";

import { useId, useMemo, useState } from "react";
import { Check, ChevronsUpDown, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DofusUiIcon } from "@/components/shared/dofus-ui-icon";
import { cn } from "@/lib/utils";

export type TrialTargetOption = {
    id: string;
    name: string;
    subLabel: string;
    imageUrl: string | null;
    level: number;
};

const LEVEL_FILTERS = [
    { value: "all", label: "Tous les niveaux", min: 0, max: 9999 },
    { value: "1-50", label: "Niv. 1 – 50", min: 1, max: 50 },
    { value: "51-100", label: "Niv. 51 – 100", min: 51, max: 100 },
    { value: "101-150", label: "Niv. 101 – 150", min: 101, max: 150 },
    { value: "151-200", label: "Niv. 151 – 200", min: 151, max: 200 },
    { value: "201-250", label: "Niv. 201 – 250", min: 201, max: 250 },
] as const;

function normalize(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

/**
 * Sélecteur de cible des modèles d'essai (donjon / titan) : recherche par nom ou boss,
 * filtre de niveau et vignette officielle — remplace le `<select>` natif interminable.
 */
export function TrialTargetPicker({
    kind,
    options,
    value,
    selectedLabel,
    selectedImageUrl,
    onSelect,
    placeholder,
    ariaLabel,
    emptyText,
}: {
    kind: "DUNGEON" | "BOSS";
    options: readonly TrialTargetOption[];
    value: string | null;
    selectedLabel?: string | null;
    selectedImageUrl?: string | null;
    onSelect: (option: TrialTargetOption | null) => void;
    placeholder: string;
    ariaLabel: string;
    emptyText: string;
}) {
    const listId = useId();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [levelFilter, setLevelFilter] = useState<string>("all");

    const selected = value ? options.find((option) => option.id === value) ?? null : null;
    const triggerLabel = selected?.name ?? selectedLabel ?? null;
    const triggerImage = selected?.imageUrl ?? selectedImageUrl ?? null;

    const bounds = LEVEL_FILTERS.find((entry) => entry.value === levelFilter) ?? LEVEL_FILTERS[0];
    const filtered = useMemo(() => {
        const needle = normalize(query);
        return options.filter((option) => {
            if (option.level < bounds.min || option.level > bounds.max) return false;
            if (!needle) return true;
            return normalize(`${option.name} ${option.subLabel}`).includes(needle);
        });
    }, [options, query, bounds]);

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) setQuery("");
            }}
        >
            <PopoverTrigger asChild>
                <button
                    type="button"
                    role="combobox"
                    aria-expanded={open}
                    aria-controls={listId}
                    aria-label={ariaLabel}
                    className={cn(
                        "flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border bg-surface px-2.5 text-left text-sm text-foreground transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                        !triggerLabel && "text-muted-foreground",
                    )}
                >
                    <span className="flex min-w-0 items-center gap-2">
                        {triggerImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                                src={triggerImage}
                                alt=""
                                loading="lazy"
                                className="h-6 w-6 shrink-0 rounded border border-border bg-background object-contain p-0.5"
                                onError={(event) => {
                                    (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
                                }}
                            />
                        ) : (
                            <DofusUiIcon name={kind === "DUNGEON" ? "dungeon" : "titan"} size={18} />
                        )}
                        <span className="min-w-0 truncate">{triggerLabel ?? placeholder}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                        {value && (
                            <span
                                role="button"
                                tabIndex={0}
                                aria-label={`Retirer ${kind === "DUNGEON" ? "le donjon" : "le titan"}`}
                                className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    event.preventDefault();
                                    onSelect(null);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onSelect(null);
                                    }
                                }}
                            >
                                <X className="h-3.5 w-3.5" />
                            </span>
                        )}
                        <ChevronsUpDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </span>
                </button>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                sideOffset={6}
                className="w-[min(92vw,30rem)] overflow-hidden rounded-lg border border-border bg-elevated p-0 text-foreground shadow-lg backdrop-blur-none"
            >
                <div className="space-y-2 border-b border-border p-2">
                    <div className="relative min-w-0">
                        <Search
                            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Input
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={kind === "DUNGEON" ? "Rechercher un donjon ou un boss…" : "Rechercher un titan…"}
                            aria-label={kind === "DUNGEON" ? "Rechercher un donjon" : "Rechercher un titan"}
                            className="h-9 pl-8 text-xs"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par niveau">
                        {LEVEL_FILTERS.map((entry) => (
                            <button
                                key={entry.value}
                                type="button"
                                aria-pressed={levelFilter === entry.value}
                                onClick={() => setLevelFilter(entry.value)}
                                className={cn(
                                    "rounded-md border px-2 py-1 text-caption font-medium transition-colors",
                                    levelFilter === entry.value
                                        ? "border-border-strong bg-surface text-foreground"
                                        : "border-border bg-background/40 text-muted-foreground hover:border-border-strong hover:text-foreground",
                                )}
                            >
                                {entry.label}
                            </button>
                        ))}
                    </div>
                </div>
                <div id={listId} role="listbox" aria-label={ariaLabel} className="max-h-72 overflow-y-auto p-1 premium-scrollbar">
                    {filtered.length === 0 ? (
                        <p className="px-3 py-5 text-center text-xs text-muted-foreground">{emptyText}</p>
                    ) : (
                        filtered.map((option) => {
                            const active = option.id === value;
                            return (
                                <button
                                    key={option.id}
                                    type="button"
                                    role="option"
                                    aria-selected={active}
                                    onClick={() => {
                                        onSelect(option);
                                        setOpen(false);
                                        setQuery("");
                                    }}
                                    className={cn(
                                        "flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-xs transition-colors",
                                        active
                                            ? "bg-surface text-foreground"
                                            : "text-muted-foreground hover:bg-surface hover:text-foreground",
                                    )}
                                >
                                    {option.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={option.imageUrl}
                                            alt=""
                                            loading="lazy"
                                            className="h-8 w-8 shrink-0 rounded border border-border bg-background object-contain p-0.5"
                                            onError={(event) => {
                                                (event.currentTarget as HTMLImageElement).style.visibility = "hidden";
                                            }}
                                        />
                                    ) : (
                                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-border bg-background">
                                            <DofusUiIcon name={kind === "DUNGEON" ? "dungeon" : "titan"} size={18} />
                                        </span>
                                    )}
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate font-semibold text-foreground">{option.name}</span>
                                        <span className="block truncate text-caption text-muted-foreground">{option.subLabel}</span>
                                    </span>
                                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />}
                                </button>
                            );
                        })
                    )}
                </div>
                <p className="border-t border-border px-3 py-1.5 text-caption text-muted-foreground">
                    {filtered.length} résultat{filtered.length > 1 ? "s" : ""}
                </p>
            </PopoverContent>
        </Popover>
    );
}
