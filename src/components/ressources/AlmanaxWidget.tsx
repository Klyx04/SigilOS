"use client";

import { useMemo, useState } from "react";
import { Search, Flame } from "lucide-react";
import type { AlmanaxItem } from "@/server/actions/resources-actions";
import { GameIcon } from "@/components/shared/game-icon";
import { cn } from "@/lib/utils";

const DAYS_FR = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
const MONTHS_FULL = [
    "Janvier", "Février", "Mars", "Avril", "Mai", "Juin",
    "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre",
];
const MONTHS_SHORT = ["Jan.", "Fév.", "Mar.", "Avr.", "Mai", "Jun.", "Jul.", "Aoû.", "Sep.", "Oct.", "Nov.", "Déc."];

function parseUTCDate(dateStr: string) {
    const date = new Date(`${dateStr}T12:00:00Z`);
    if (Number.isNaN(date.getTime())) return new Date();
    return date;
}

function formatKamas(k: number): string {
    if (k >= 1_000_000) return `${(k / 1_000_000).toFixed(1)} Mk`;
    if (k >= 1_000) return `${Math.round(k / 1_000)} kk`;
    return `${k.toLocaleString("fr-FR")} k`;
}

type BonusTone = "accent" | "ok" | "warn" | "info";

const BONUS_TONES: { match: string[]; tone: BonusTone }[] = [
    { match: ["butin", "donjon", "trésor"], tone: "warn" },
    { match: ["récolte", "cueillette", "bois", "pêche", "élevage", "expérience", "qualité"], tone: "ok" },
    { match: ["challenge", "combat", "avis de recherche", "kolizétons", "anomalie"], tone: "warn" },
    { match: ["fabrication", "fabrique", "métier", "craft", "percepteur", "économie"], tone: "info" },
];

function bonusTone(typeName: string): BonusTone {
    const lower = (typeName || "").toLowerCase();
    for (const entry of BONUS_TONES) {
        if (entry.match.some((word) => lower.includes(word))) return entry.tone;
    }
    return "accent";
}

function normalize(value: string): string {
    return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function OfferingIcon({ item }: { item: AlmanaxItem["tribute"]["item"] }) {
    return (
        <img
            src={item.image_urls?.sd || item.image_urls?.icon || "/assets/dofus/game-icons/almanax.png"}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-contain"
            onError={(event) => {
                event.currentTarget.src = "/assets/dofus/game-icons/almanax.png";
            }}
        />
    );
}

export function AlmanaxWidget({ items }: { items: AlmanaxItem[] }) {
    const [selectedIdx, setSelectedIdx] = useState(0);
    const [activeFilter, setActiveFilter] = useState("Tous");
    const [query, setQuery] = useState("");

    const safeItems = Array.isArray(items) ? items : [];

    const filterTypes = useMemo(() => {
        const map = new Map<string, number>();
        safeItems.slice(0, 30).forEach((item) => {
            const name = item.bonus.type?.name ?? "";
            if (name) map.set(name, (map.get(name) ?? 0) + 1);
        });
        return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    }, [safeItems]);

    const visibleIndexes = useMemo(() => {
        const needle = normalize(query);
        return safeItems
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => {
                if (activeFilter !== "Tous" && (item.bonus.type?.name ?? "") !== activeFilter) return false;
                if (!needle) return true;
                return (
                    normalize(item.tribute.item.name).includes(needle) ||
                    normalize(item.bonus.description).includes(needle) ||
                    normalize(item.bonus.type?.name ?? "").includes(needle)
                );
            });
    }, [safeItems, activeFilter, query]);

    if (safeItems.length === 0) {
        return (
            <div className="da-alm-panel flex min-h-[240px] flex-col items-center justify-center p-8 text-center">
                <Flame className="mb-3 h-8 w-8 text-warning/70" aria-hidden="true" />
                <h3 className="text-base font-semibold text-foreground">Almanax momentanément indisponible</h3>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                    L&apos;oracle n&apos;a pas répondu. Les données publiques restent consultables sur la page Almanax.
                </p>
            </div>
        );
    }

    // Le jour mis en avant suit toujours le filtre/recherche courant.
    const selectedVisibleIndex = visibleIndexes.some((entry) => entry.index === selectedIdx)
        ? selectedIdx
        : (visibleIndexes[0]?.index ?? 0);
    const selected = safeItems[selectedVisibleIndex] ?? safeItems[0];
    const selectedDate = parseUTCDate(selected.date);
    const tone = bonusTone(selected.bonus.type?.name ?? "");
    const iconSmall = selected.tribute.item.image_urls?.icon ?? selected.tribute.item.image_urls?.sd;

    function selectFilter(type: string) {
        setActiveFilter(type);
        setSelectedIdx(0);
        setQuery("");
    }

    function selectDay(index: number) {
        setSelectedIdx(index);
    }

    return (
        <div className="da-alm space-y-4">
            <div className="da-alm-panel flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par type de bonus">
                    <button
                        type="button"
                        onClick={() => selectFilter("Tous")}
                        aria-pressed={activeFilter === "Tous"}
                        className={cn("da-alm-chip", activeFilter === "Tous" && "da-alm-chip-active")}
                    >
                        Tous
                    </button>
                    {filterTypes.map(([type, count]) => (
                        <button
                            key={type}
                            type="button"
                            onClick={() => selectFilter(type)}
                            aria-pressed={activeFilter === type}
                            className={cn("da-alm-chip", activeFilter === type && "da-alm-chip-active")}
                        >
                            {type}
                            <span className="reg-mono text-caption opacity-60">{count}</span>
                        </button>
                    ))}
                </div>
                <div className="relative min-w-0 sm:w-64">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <label htmlFor="almanax-search" className="sr-only">
                        Rechercher une offrande
                    </label>
                    <input
                        id="almanax-search"
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Rechercher une offrande…"
                        className="da-alm-input h-10 w-full pl-9 pr-3"
                    />
                </div>
            </div>

            {visibleIndexes.length === 0 ? (
                <div className="da-alm-panel p-8 text-center text-sm text-muted-foreground">
                    Aucune offrande ne correspond à cette recherche sur les 30 prochains jours.
                </div>
            ) : (
                <>
                    <div className="da-alm-panel da-alm-hero p-4 sm:p-5" data-tone={tone}>
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                            <div className="flex shrink-0 items-start gap-4 sm:flex-col sm:gap-1">
                                <div>
                                    <p className="da-alm-kicker">
                                        {selectedVisibleIndex === 0
                                            ? "Aujourd'hui"
                                            : selectedVisibleIndex === 1
                                              ? "Demain"
                                              : `J+${selectedVisibleIndex}`}
                                    </p>
                                    <div className="da-alm-day">{selectedDate.getUTCDate()}</div>
                                    <p className="text-xs text-muted-foreground">
                                        {DAYS_FR[selectedDate.getUTCDay()]} {MONTHS_FULL[selectedDate.getUTCMonth()]}
                                    </p>
                                </div>
                                <span className="da-alm-hero-icon ml-auto sm:ml-0">
                                    {iconSmall ? <OfferingIcon item={selected.tribute.item} /> : <GameIcon src="almanax.png" className="h-8 w-8" />}
                                </span>
                            </div>

                            <div className="min-w-0 flex-1 space-y-3">
                                {selected.bonus.type?.name && (
                                    <span className="da-alm-badge">
                                        <GameIcon src="almanax.png" className="h-3.5 w-3.5" />
                                        {selected.bonus.type.name}
                                    </span>
                                )}
                                <p className="rounded-md border border-border bg-background/40 p-3 text-sm leading-relaxed text-foreground">
                                    {selected.bonus.description}
                                </p>
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className="da-alm-offering-icon">
                                            {iconSmall ? <OfferingIcon item={selected.tribute.item} /> : <GameIcon src="almanax.png" className="h-5 w-5" />}
                                        </span>
                                        <div>
                                            <p className="text-caption text-muted-foreground">Offrande</p>
                                            <p className="text-sm font-semibold text-foreground">
                                                <span className="da-alm-amount">{selected.tribute.quantity}×</span> {selected.tribute.item.name}
                                            </p>
                                        </div>
                                    </div>
                                    {selected.reward_kamas ? (
                                        <div className="text-right">
                                            <p className="text-caption text-muted-foreground">Récompense</p>
                                            <p className="da-alm-amount font-mono text-base font-semibold">{formatKamas(selected.reward_kamas)}</p>
                                        </div>
                                    ) : null}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="da-alm-strip" role="listbox" aria-label="Almanax des 30 prochains jours">
                        {safeItems.slice(0, 30).map((item, index) => {
                            const d = parseUTCDate(item.date);
                            const matched = visibleIndexes.some((entry) => entry.index === index);
                            const isSelected = index === selectedVisibleIndex;
                            return (
                                <button
                                    key={item.date}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => selectDay(index)}
                                    className={cn(
                                        "da-alm-day-card",
                                        isSelected && "da-alm-day-card-selected",
                                        !matched && !isSelected && "opacity-40",
                                    )}
                                    title={`${item.tribute.quantity}× ${item.tribute.item.name} — ${item.bonus.type?.name ?? ""}`}
                                >
                                    <span className="text-caption font-semibold text-muted-foreground">{DAYS_FR[d.getUTCDay()]}</span>
                                    <span className="font-mono text-lg font-semibold leading-none text-foreground">{d.getUTCDate()}</span>
                                    <span className="text-caption text-muted-foreground">{MONTHS_SHORT[d.getUTCMonth()]}</span>
                                    <span className="flex h-8 w-8 items-center justify-center">
                                        {item.tribute.item.image_urls?.icon ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={item.tribute.item.image_urls.icon}
                                                alt=""
                                                loading="lazy"
                                                className="h-7 w-7 object-contain"
                                                onError={(event) => {
                                                    event.currentTarget.src = "/assets/dofus/game-icons/almanax.png";
                                                }}
                                            />
                                        ) : (
                                            <GameIcon src="almanax.png" className="h-5 w-5 opacity-70" />
                                        )}
                                    </span>
                                    <span className="line-clamp-2 h-7 w-full text-center text-[10px] leading-tight text-muted-foreground">
                                        {item.tribute.item.name}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}
