"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, X, ExternalLink, PenLine } from "lucide-react";
import { searchDofusQuests, type DofusQuest } from "@/lib/dofusdude-client";

export interface QuestSelection {
    questId?: number;       // ID numérique DofusDB
    questName: string;
    dofusdbUrl?: string;    // Lien DofusDB
    isManual?: boolean;
    questType?: "COMBAT" | "TACTIQUE" | null; // Sous-catégorie
}

interface QuestPickerProps {
    onSelect: (selection: QuestSelection | null) => void;
    value?: QuestSelection | null;
    disabled?: boolean;
    showSubCategory?: boolean;
}

export function QuestPicker({ onSelect, value, disabled = false, showSubCategory = true }: QuestPickerProps) {
    const [query, setQuery] = useState(value?.questName ?? "");
    const [results, setResults] = useState<DofusQuest[]>([]);
    const [loading, setLoading] = useState(false);
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState<QuestSelection | null>(value ?? null);
    const [questType, setQuestType] = useState<"COMBAT" | "TACTIQUE" | null>(value?.questType ?? null);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const containerRef = useRef<HTMLDivElement>(null);

    // Close on outside click
    useEffect(() => {
        function handleClick(e: MouseEvent) {
            if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
                setOpen(false);
            }
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, []);

    const doSearch = useCallback(async (q: string) => {
        setLoading(true);
        try {
            const data = await searchDofusQuests(q || "");
            setResults(data);
            setOpen(true);
        } catch {
            // fail silently
        } finally {
            setLoading(false);
        }
    }, []);

    function handleQueryChange(val: string) {
        setQuery(val);
        if (selected) {
            setSelected(null);
            onSelect(null);
        }
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => doSearch(val), 350);
    }

    function handleFocus() {
        if (!selected) doSearch(query);
        else setOpen(true);
    }

    function handleSelectFromAPI(quest: DofusQuest) {
        const sel: QuestSelection = {
            questId: quest.id,
            questName: quest.name,
            dofusdbUrl: quest.dofusdbUrl,
            isManual: false,
            questType,
        };
        setSelected(sel);
        setQuery(quest.name);
        setOpen(false);
        onSelect(sel);
    }

    function handleSelectManual() {
        if (!query.trim()) return;
        const sel: QuestSelection = { questName: query.trim(), isManual: true, questType };
        setSelected(sel);
        setOpen(false);
        onSelect(sel);
    }

    function handleQuestType(t: "COMBAT" | "TACTIQUE" | null) {
        const next = questType === t ? null : t;
        setQuestType(next);
        if (selected) {
            const updated = { ...selected, questType: next };
            setSelected(updated);
            onSelect(updated);
        }
    }

    function handleClear() {
        setSelected(null);
        setQuery("");
        setResults([]);
        setOpen(false);
        setQuestType(null);
        onSelect(null);
    }

    return (
        <div ref={containerRef} className="relative space-y-3">
            {/* Search */}
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                    value={query}
                    onChange={(e) => handleQueryChange(e.target.value)}
                    onFocus={handleFocus}
                    placeholder="Quête Ocre, Ligue de la Magie..."
                    disabled={disabled}
                    className="bg-surface border-border pl-9 pr-8"
                />
                {loading && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-muted-foreground" />}
                {selected && !loading && (
                    <button onClick={handleClear} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                        <X className="h-3.5 w-3.5" />
                    </button>
                )}
            </div>

            {/* Selected state */}
            {selected && (
                <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={selected.isManual ? "border-warning/30 text-warning text-caption" : "border-info/30 text-info text-caption"}>
                        {selected.isManual ? "Saisie libre" : "Quête reconnue"}
                    </Badge>
                    {selected.dofusdbUrl && (
                        <a
                            href={selected.dofusdbUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs text-info transition-colors hover:text-info/80"
                        >
                            <ExternalLink className="h-3 w-3" />
                            Voir la fiche
                        </a>
                    )}
                </div>
            )}

            {/* Sous-catégorie combat */}
            {showSubCategory && (
                <div className="space-y-1.5">
                    <p className="text-caption font-bold text-muted-foreground">Type de combat (optionnel)</p>
                    <div className="flex gap-2">
                        {([["COMBAT", "Combat de quête"], ["TACTIQUE", "Combat tactique"]] as const).map(([val, label]) => (
                            <button
                                key={val}
                                type="button"
                                onClick={() => handleQuestType(val)}
                                className={`rounded-lg border px-3 py-1 text-xs font-medium transition-all ${questType === val
                                        ? "border-info/60 bg-info/15 text-info"
                                        : "border-border bg-surface text-muted-foreground hover:border-border-strong"
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Dropdown */}
            {open && (
                <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-elevated">
                    <ul className="max-h-56 overflow-auto py-1">
                        {results.map((quest) => (
                            <li key={quest.id}>
                                <button
                                    onClick={() => handleSelectFromAPI(quest)}
                                    className="flex w-full items-center gap-3 px-3 py-2.5 text-sm hover:bg-surface transition-colors text-left border-b border-border last:border-0"
                                >
                                    <div className="flex-1 min-w-0">
                                        <p className="font-medium text-foreground truncate">{quest.name}</p>
                                        {quest.isDungeonQuest && (
                                            <p className="text-caption text-info">Quête de donjon</p>
                                        )}
                                    </div>
                                    {quest.levelMin && (
                                        <span className="text-xs text-muted-foreground flex-shrink-0">Niv. {quest.levelMin}{quest.levelMax && quest.levelMax !== quest.levelMin ? `–${quest.levelMax}` : ""}</span>
                                    )}
                                </button>
                            </li>
                        ))}

                        {query.trim().length >= 2 && (
                            <li>
                                <button
                                    onClick={handleSelectManual}
                                    className="flex w-full items-center gap-3 px-3 py-2.5 text-sm hover:bg-warning/5 transition-colors text-left border-t border-border"
                                >
                                    <PenLine className="h-4 w-4 text-warning flex-shrink-0" />
                                    <span className="text-warning">Utiliser &quot;{query.trim()}&quot; (saisie libre)</span>
                                </button>
                            </li>
                        )}

                        {results.length === 0 && !loading && (
                            <li className="px-3 py-4 text-center text-sm text-muted-foreground">
                                {query.length >= 2 ? "Aucune quête trouvée" : "Tapez pour rechercher..."}
                            </li>
                        )}
                    </ul>
                </div>
            )}
        </div>
    );
}
