"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type EncyclopediaSelectOption = {
    value: string;
    label: string;
    /** Texte secondaire (compteur, niveau…). */
    hint?: string;
    /** Icône unique optionnelle (caractéristique, type…). */
    icon?: string | null;
    /** Plusieurs icônes affichées côte à côte en petit (pièces d'une panoplie). */
    icons?: readonly string[] | null;
};

function OptionIcons({ option }: { option: EncyclopediaSelectOption | undefined }) {
    const icons = option?.icons && option.icons.length > 0
        ? option.icons
        : option?.icon
            ? [option.icon]
            : [];
    if (icons.length === 0) return null;
    const visible = icons.slice(0, 6);
    const extra = icons.length - visible.length;
    return (
        <span className="da-encyclo-select-icons" aria-hidden="true">
            {visible.map((src, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                    key={`${src}-${index}`}
                    src={src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="da-encyclo-select-icon"
                    onError={(event) => {
                        event.currentTarget.style.display = "none";
                    }}
                />
            ))}
            {extra > 0 && <span className="da-encyclo-select-icon-more">+{extra}</span>}
        </span>
    );
}

function normalize(value: string): string {
    return value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim();
}

/**
 * Sélecteur Gouache du catalogue Encyclopédie (remplace les `<select>` natifs).
 * Panneau peint, recherche accent-insensible quand la liste est longue, navigation
 * clavier (Échap, Entrée, flèches) et fermeture au clic extérieur.
 */
export function EncyclopediaSelect({
    id,
    value,
    onChange,
    options,
    placeholder,
    ariaLabel,
    searchable = false,
    searchPlaceholder = "Rechercher…",
    className,
}: {
    id?: string;
    value: string;
    onChange: (value: string) => void;
    options: readonly EncyclopediaSelectOption[];
    placeholder: string;
    ariaLabel: string;
    searchable?: boolean;
    searchPlaceholder?: string;
    className?: string;
}) {
    const [open, setOpen] = useState(false);
    const [alignRight, setAlignRight] = useState(false);
    const [query, setQuery] = useState("");
    const [activeIndex, setActiveIndex] = useState(0);
    const rootRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const listboxId = useId();

    const current = options.find((option) => option.value === value);
    const filtered = useMemo(() => {
        const needle = normalize(query);
        if (!needle) return options;
        return options.filter(
            (option) =>
                normalize(option.label).includes(needle) ||
                (option.hint ? normalize(option.hint).includes(needle) : false),
        );
    }, [options, query]);

    useEffect(() => {
        if (!open) return;
        const doc = rootRef.current?.ownerDocument ?? document;
        const onDown = (event: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
        };
        doc.addEventListener("mousedown", onDown);
        return () => doc.removeEventListener("mousedown", onDown);
    }, [open]);

    useEffect(() => {
        if (!open) {
            setQuery("");
            setActiveIndex(0);
            return;
        }
        const rect = rootRef.current?.getBoundingClientRect();
        if (rect) setAlignRight(rect.left + 352 > window.innerWidth - 16);
        const timer = setTimeout(() => searchRef.current?.focus(), 0);
        return () => clearTimeout(timer);
    }, [open]);

    function select(next: string) {
        onChange(next);
        setOpen(false);
    }

    function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        if (event.key === "Escape") {
            setOpen(false);
            return;
        }
        if (!open && (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            setOpen(true);
            return;
        }
        if (!open) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((index) => Math.min(filtered.length - 1, index + 1));
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
        } else if (event.key === "Enter") {
            event.preventDefault();
            const option = filtered[activeIndex];
            if (option) select(option.value);
        }
    }

    return (
        <div ref={rootRef} className={cn("da-encyclo-select", className)} onKeyDown={handleKeyDown}>
            <button
                id={id}
                type="button"
                className="da-encyclo-select-trigger"
                aria-haspopup="listbox"
                aria-expanded={open}
                aria-controls={open ? listboxId : undefined}
                aria-label={ariaLabel}
                onClick={() => setOpen((state) => !state)}
            >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                    <OptionIcons option={current} />
                    <span className={cn("min-w-0 truncate", !current && "da-encyclo-select-placeholder")}>
                        {current ? current.label : placeholder}
                    </span>
                </span>
                {current?.hint && <span className="da-encyclo-select-hint shrink-0">{current.hint}</span>}
                <ChevronDown
                    className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")}
                    aria-hidden="true"
                />
            </button>

            {open && (
                <div className={cn("da-encyclo-select-menu", alignRight && "da-encyclo-select-menu-right")}>
                    {searchable && (
                        <div className="da-encyclo-select-search-wrap">
                            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <input
                                ref={searchRef}
                                type="search"
                                value={query}
                                onChange={(event) => {
                                    setQuery(event.target.value);
                                    setActiveIndex(0);
                                }}
                                placeholder={searchPlaceholder}
                                aria-label={searchPlaceholder}
                                className="da-encyclo-select-search"
                            />
                        </div>
                    )}
                    <ul id={listboxId} role="listbox" aria-label={ariaLabel} className="da-encyclo-select-list">
                        {filtered.length === 0 ? (
                            <li className="da-encyclo-select-empty">Aucun résultat</li>
                        ) : (
                            filtered.map((option, index) => {
                                const selected = option.value === value;
                                return (
                                    <li key={option.value} role="presentation">
                                        <button
                                            type="button"
                                            role="option"
                                            aria-selected={selected}
                                            data-active={index === activeIndex ? "true" : undefined}
                                            onMouseEnter={() => setActiveIndex(index)}
                                            onClick={() => select(option.value)}
                                            className={cn(
                                                "da-encyclo-select-option",
                                                selected && "da-encyclo-select-option-selected",
                                            )}
                                        >
                                            <OptionIcons option={option} />
                                            <span className="min-w-0 flex-1 truncate">{option.label}</span>
                                            {option.hint && (
                                                <span className="da-encyclo-select-hint shrink-0">{option.hint}</span>
                                            )}
                                            {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                                        </button>
                                    </li>
                                );
                            })
                        )}
                    </ul>
                </div>
            )}
        </div>
    );
}
