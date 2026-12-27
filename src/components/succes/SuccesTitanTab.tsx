"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
    CheckCircle2,
    Circle,
    Loader2,
    MapPin,
    Search,
    Swords,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { getUserTitansData, setTitanCompleted } from "@/server/actions/titan-actions";
import { isTitanToggleApplied } from "@/lib/titan-toggle";
import { BRAND_ICONS } from "@/lib/source-icons";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import { getMonsterStats, getDungeonMonsters, getBestiaireCatalog } from "@/server/actions/game-data-actions";
import { useEncyclopedieEmbed } from "./encyclopedie-embed";
import { getLinkedQuests } from "@/server/actions/dofus-quest-actions";
import { SuccesBossQuests, type BossLinkedQuestsData } from "./SuccesBossQuests";
import {
    getBossDofensiveSpells,
    getDofensiveDungeonForBoss,
    type DofensiveDungeonInfo,
} from "@/server/actions/dofensive-actions";
import { mergeDofensiveSpells } from "@/lib/dofensive-spells";
import { cleanDofusText, isRenderableDofusEffectLine, normalizeSpellEffectDetails } from "@/lib/dofus-spells";
import { formatDofusEffectLine, SpellDamageSummaryChips } from "@/lib/dofus-effects-formatter";
import { isSafeDofusImageSrc, resolveMonsterDisplayImageUrl, resolveSpellIconUrl } from "@/lib/dofus-image-url";
import { SpellRangeGrid } from "@/components/succes/SpellRangeGrid";
import { MonsterStatsSummary } from "@/components/succes/MonsterStatsSummary";
import { SuccesBossEncyclo, type EncycloGradeView, type EncycloView } from "@/components/succes/SuccesBossEncyclo";
import { SuccesClassIcon } from "@/components/succes/succes-character-select";
import { buildBossFicheTabs, type BossFicheTabId } from "@/lib/boss-fiche-tabs";

interface Titan {
    id: string;
    name: string;
    slug: string;
    description?: string | null;
    zone?: string | null;
    level?: number | null;
    imageUrl?: string | null;
    dofensiveUrl?: string | null;
    dpnlUrl?: string | null;
    dofuspourlesnoobsUrl?: string | null;
    mapName?: string | null;
    dofusdbId?: number | null;
    questName?: string | null;
    questUrl?: string | null;
    seasons: string[];
    currentSeason?: string | null;
}

interface TitanProgressEntry {
    titanId: string;
    profileId: string;
    pseudo?: string;
    image?: string | null;
    dofusClass?: string | null;
    completedAt: string | null;
}

function titanImage(t: Titan, stats?: any): string | null {
    const src = stats?.imageUrl || t.imageUrl;
    return resolveMonsterDisplayImageUrl(src, t.dofusdbId);
}

function TitanImage({
    src,
    alt = "",
    className = "",
}: {
    src?: string | null;
    alt?: string;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [src]);
    if (!src || failed) {
        return (
            <span className={cn("inline-flex items-center justify-center text-muted-foreground/40", className)}>
                <Swords className="h-1/2 w-1/2 max-h-6 max-w-6" aria-hidden="true" />
            </span>
        );
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={alt}
            className={className}
            loading="lazy"
            onError={() => setFailed(true)}
            onLoad={(event) => {
                if (event.currentTarget.naturalWidth <= 1 && !failed) setFailed(true);
            }}
        />
    );
}

export function SuccesTitanTab({
    guildId,
    canEdit,
    initialTitan = null,
}: {
    guildId: string;
    canEdit: boolean;
    /** Cible initiale (overlay PiP / deep-link) : slug, id ou nom du Titan. */
    initialTitan?: string | null;
}) {
    const embed = useEncyclopedieEmbed();
    const [titans, setTitans] = useState<Titan[]>([]);
    const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
    const [pendingTitanId, setPendingTitanId] = useState<string | null>(null);
    const [progress, setProgress] = useState<TitanProgressEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [filter, setFilter] = useState<"all" | "done" | "todo">("all");
    const [stats, setStats] = useState<any>(null);
    const [loadingStats, setLoadingStats] = useState(false);
    const [activeGradeIndex, setActiveGradeIndex] = useState<number | null>(null);
    const searchParams = useSearchParams();
    const titanParam = initialTitan ?? (embed.embedded ? null : searchParams.get("titan"));
    const [detailTab, setDetailTab] = useState<BossFicheTabId>("sorts");
    const [selectedDrop, setSelectedDrop] = useState<{
        objectId: number;
        name: string;
        imageUrl: string;
        percent: number;
        percentByGrade?: number[];
    } | null>(null);
    const [linkedQuests, setLinkedQuests] = useState<BossLinkedQuestsData | null>(null);
    const [activeSpellId, setActiveSpellId] = useState<number | undefined>(undefined);
    const [dungeonMaps, setDungeonMaps] = useState<DofensiveDungeonInfo | null | undefined>(undefined);
    const [family, setFamily] = useState<{
        familyId: number | null;
        monsters: { id: number; name: string; imageUrl: string | null; isBoss: boolean }[];
        source?: "local" | "network" | "empty";
    } | null>(null);

    useEffect(() => {
        let cancelled = false;
        const loadFromCatalog = async () => {
            // Overlay public (sans guilde) : les Titans viennent du catalogue public, comme
            // l'onglet Boss/Avis — jamais un écran vide ni un toast « Accès refusé ».
            try {
                const res = await getBestiaireCatalog();
                if (cancelled || !res.success || !Array.isArray(res.data)) return;
                const titansFromCatalog: Titan[] = res.data
                    .filter((entry) => entry.type === "titan")
                    .map((entry) => ({
                        id: entry.id,
                        name: entry.bossName || entry.name,
                        slug: entry.slug ?? entry.id,
                        zone: entry.name,
                        level: entry.level ?? null,
                        imageUrl: entry.imageUrl ?? null,
                        dofusdbId: entry.dofusdbId ?? null,
                        seasons: [],
                    }));
                setTitans(titansFromCatalog);
                setCompletedIds(new Set());
                setProgress([]);
            } catch {
                // fail-soft : la liste reste vide, aucun bruit
            }
        };
        const run = async () => {
            if (embed.publicMode) {
                await loadFromCatalog();
                return;
            }
            try {
                const res = await getUserTitansData(guildId);
                if (cancelled) return;
                if (res.success && res.data) {
                    setTitans(res.data.titans);
                    setCompletedIds(new Set(res.data.completedTitanIds));
                    setProgress(res.data.progress);
                } else if (embed.embedded) {
                    await loadFromCatalog();
                } else {
                    toast.error(res.error || "Erreur");
                }
            } catch {
                if (!cancelled && !embed.embedded) toast.error("Impossible de charger les titans");
            }
        };
        run().finally(() => {
            if (!cancelled) setLoading(false);
        });
        return () => {
            cancelled = true;
        };
    }, [guildId, embed.publicMode, embed.embedded]);

    const filtered = useMemo(() => {
        let list = titans;
        if (search.trim()) {
            const q = search.toLowerCase();
            list = list.filter(
                (titan) => titan.name.toLowerCase().includes(q) || (titan.zone || "").toLowerCase().includes(q)
            );
        }
        if (filter === "done") list = list.filter((titan) => completedIds.has(titan.id));
        else if (filter === "todo") list = list.filter((titan) => !completedIds.has(titan.id));
        return list;
    }, [titans, search, filter, completedIds]);

    const selected = titans.find((titan) => titan.id === selectedId) ?? null;

    // Deep-link `?titan=<slug|id|dofusdbId>`.
    useEffect(() => {
        if (!titanParam || titans.length === 0) return;
        const key = titanParam.trim().toLowerCase();
        const match = titans.find(
            (titan) =>
                titan.id === titanParam ||
                titan.slug?.toLowerCase() === key ||
                (titan.dofusdbId != null && String(titan.dofusdbId) === key) ||
                titan.name.toLowerCase() === key
        );
        if (match) setSelectedId(match.id);
    }, [titanParam, titans]);

    // Statistiques et sorts du titan : lecture locale par ID quand il est connu.
    useEffect(() => {
        if (!selected) {
            setStats(null);
            return;
        }
        let cancelled = false;
        setLoadingStats(true);
        setStats(null);
        setActiveGradeIndex(null);
        getMonsterStats(selected.name, undefined, false, selected.dofusdbId ?? undefined)
            .then(async (res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    let data = res.data;
                    const dRes = await getBossDofensiveSpells(
                        selected.name,
                        undefined,
                        undefined,
                        false,
                        { dofensiveMonsterName: selected.name }
                    );
                    if (dRes.success && dRes.data) {
                        data = { ...data, spells: mergeDofensiveSpells(data.spells ?? [], dRes.data) };
                    }
                    if (!cancelled) setStats(data);
                }
            })
            .catch(() => {})
            .finally(() => {
                if (!cancelled) setLoadingStats(false);
            });
        return () => {
            cancelled = true;
        };
    }, [selected]);

    // Quêtes liées (même source que les fiches boss).
    useEffect(() => {
        if (!selected || embed.publicMode) {
            setLinkedQuests(null);
            return;
        }
        let cancelled = false;
        getLinkedQuests(guildId, selected.name, selected.name, selected.dofusdbId ?? null)
            .then((res) => {
                if (!cancelled && res.success && res.data) {
                    setLinkedQuests(res.data as BossLinkedQuestsData);
                }
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [selected, guildId, embed.publicMode]);

    // Cartes et monstres de salle.
    useEffect(() => {
        if (!selected) {
            setDungeonMaps(undefined);
            setFamily(null);
            return;
        }
        let cancelled = false;
        const name = selected.name;
        const map = selected.mapName ?? undefined;
        getDungeonMonsters(name, map, selected.dofusdbId ?? undefined)
            .then((res) => {
                if (!cancelled && res.success && res.data) setFamily(res.data);
            })
            .catch(() => {});
        getDofensiveDungeonForBoss(name, map)
            .then((res) => {
                if (!cancelled) setDungeonMaps(res.success && res.data ? res.data : null);
            })
            .catch(() => {
                if (!cancelled) setDungeonMaps(null);
            });
        setDetailTab("sorts");
        return () => {
            cancelled = true;
        };
    }, [selected]);

    async function handleToggle(id: string) {
        if (!canEdit || pendingTitanId) return;
        const desired = !completedIds.has(id);
        const previous = new Set(completedIds);
        const next = new Set(completedIds);
        if (desired) next.add(id);
        else next.delete(id);
        setCompletedIds(next);
        setPendingTitanId(id);
        try {
            const res = await setTitanCompleted(guildId, id, desired);
            if (!isTitanToggleApplied(res, desired)) {
                setCompletedIds(previous);
                toast.error(res.error || "Erreur lors de la mise à jour");
                return;
            }
            toast.success(desired ? "Titan validé" : "Titan décoché");
        } catch {
            setCompletedIds(previous);
            toast.error("Erreur lors de la mise à jour");
        } finally {
            setPendingTitanId(null);
        }
    }

    if (loading) {
        return (
            <div className="flex items-center justify-center py-24">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" />
            </div>
        );
    }

    if (selected) {
        const grades: any[] = Array.isArray(stats?.grades) ? stats.grades : [];
        const spells: any[] = Array.isArray(stats?.spells) ? stats.spells : [];
        const gradeIndex = activeGradeIndex ?? (grades.length > 0 ? grades.length - 1 : null);
        const roomMonsters = family?.monsters ?? [];
        const questCount = linkedQuests?.quests.length ?? 0;
        // Onglets partagés (source unique `boss-fiche-tabs`) : mêmes règles de masquage que les
        // fiches donjon/avis/monstre, et l'onglet Butin n'est plus oublié côté Titans.
        const visibleTabs = buildBossFicheTabs({
            entity: "titan",
            counts: {
                grades: grades.length,
                roomMonsters: roomMonsters.length,
                quests: questCount || (selected.questName ? 1 : 0),
                achievements: 0,
            },
            hasMechanics: false,
        });
        const loot: {
            objectId: number;
            name: string;
            imageUrl: string;
            percent: number;
            percentByGrade?: number[];
        }[] = Array.isArray(stats?.drops) ? stats.drops : [];
        const doneMembers = progress.filter((entry) => entry.titanId === selected.id);

        return (
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                    >
                        Retour aux titans
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                        {canEdit && (
                            <button
                                type="button"
                                onClick={() => handleToggle(selected.id)}
                                disabled={pendingTitanId === selected.id}
                                className={cn(
                                    "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                    completedIds.has(selected.id)
                                        ? "border-border-strong bg-elevated text-foreground"
                                        : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground",
                                    pendingTitanId === selected.id && "cursor-wait opacity-60"
                                )}
                            >
                                {pendingTitanId === selected.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                ) : completedIds.has(selected.id) ? (
                                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                ) : (
                                    <Circle className="h-4 w-4" aria-hidden="true" />
                                )}
                                {completedIds.has(selected.id) ? "Titan vaincu" : "Marquer vaincu"}
                            </button>
                        )}
                        {selected.dofuspourlesnoobsUrl && (
                            <a
                                href={selected.dofuspourlesnoobsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={BRAND_ICONS.dofuspourlesnoobs.src} alt="" className="h-3.5 w-3.5 object-contain" />
                                DofusPourLesNoobs
                            </a>
                        )}
                    </div>
                </div>

                <div className="da-succes-panel space-y-4 p-4 sm:p-5">
                    <header className="flex flex-wrap items-start gap-4 border-b border-border pb-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-background p-1.5">
                            <TitanImage
                                src={titanImage(selected, stats)}
                                alt={selected.name}
                                className="h-full w-full object-contain"
                            />
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h2 className="truncate text-xl font-bold text-foreground">{selected.name}</h2>
                                <span className="rounded-md border border-border bg-background/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                                    Titan
                                </span>
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                {selected.zone && (
                                    <span className="inline-flex items-center gap-1">
                                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                        {selected.zone}
                                    </span>
                                )}
                                <span className="inline-flex items-center gap-1">
                                    <Swords className="h-3.5 w-3.5" aria-hidden="true" />
                                    Niveau {selected.level ?? "—"}
                                </span>
                            </p>
                            {selected.description && (
                                <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                                    {cleanDofusText(selected.description)}
                                </p>
                            )}
                        </div>
                    </header>

                    {doneMembers.length > 0 && (
                        <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>Déjà vaincu par :</span>
                            {doneMembers.slice(0, 12).map((member, index) => (
                                <span
                                    key={`${member.profileId}-${index}`}
                                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background/60 px-1.5 py-0.5 text-[11px] font-semibold text-foreground"
                                >
                                    {member.pseudo}
                                    <SuccesClassIcon classe={member.dofusClass} className="h-3.5 w-3.5" />
                                </span>
                            ))}
                            {doneMembers.length > 12 && <span>+{doneMembers.length - 12}</span>}
                        </p>
                    )}

                    {loadingStats ? (
                        <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Chargement des caractéristiques…
                        </div>
                    ) : (
                        <MonsterStatsSummary
                            grades={grades}
                            activeGradeIndex={gradeIndex}
                            onGradeChange={(index) => setActiveGradeIndex(index)}
                        />
                    )}

                    <div className="flex flex-wrap items-center gap-1 border-b border-border">
                        {visibleTabs.map((tab) => {
                            const active = detailTab === tab.id;
                            return (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => setDetailTab(tab.id)}
                                    aria-pressed={active}
                                    className={cn(
                                        "inline-flex min-h-11 items-center gap-2 border-b-2 -mb-px px-3 text-xs font-semibold transition-colors",
                                        active
                                            ? "border-foreground/60 text-foreground"
                                            : "border-transparent text-muted-foreground hover:text-foreground"
                                    )}
                                >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                        src={tab.icon}
                                        alt=""
                                        aria-hidden="true"
                                        className={cn("h-4 w-4 object-contain", !active && "opacity-60")}
                                    />
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                    {detailTab === "sorts" && (
                        <div className="space-y-2">
                            {spells.length === 0 ? (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    Aucun sort référencé pour ce titan.
                                </p>
                            ) : (
                                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                                    {spells.map((spell: any, index: number) => {
                                        const details = normalizeSpellEffectDetails(spell);
                                        const criticals = (Array.isArray(spell.unityCriticalEffects) && spell.unityCriticalEffects.length > 0
                                            ? spell.unityCriticalEffects
                                            : Array.isArray(spell.criticalEffects)
                                              ? spell.criticalEffects
                                              : []
                                        )
                                            .map((line: unknown) => cleanDofusText(String(line ?? "")))
                                            .filter((line: string) => isRenderableDofusEffectLine(line));
                                        const iconSrc =
                                            resolveSpellIconUrl(spell.unityIconId) ||
                                            (typeof spell.imageUrl === "string" &&
                                            isSafeDofusImageSrc(spell.imageUrl)
                                                ? spell.imageUrl
                                                : null);
                                        return (
                                            <div
                                                key={spell.id ?? index}
                                                className="flex flex-col gap-2 rounded-xl border border-border bg-background/40 p-3"
                                            >
                                                <div className="flex items-start gap-2.5">
                                                    <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface p-0.5">
                                                        {iconSrc ? (
                                                            // eslint-disable-next-line @next/next/no-img-element
                                                            <img
                                                                src={iconSrc}
                                                                alt=""
                                                                className="h-full w-full object-contain"
                                                                loading="lazy"
                                                                onError={(event) => {
                                                                    event.currentTarget.style.display = "none";
                                                                }}
                                                            />
                                                        ) : (
                                                            <Swords className="h-4 w-4 text-muted-foreground/50" aria-hidden="true" />
                                                        )}
                                                    </div>
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="text-sm font-bold text-foreground">
                                                                {spell.name}
                                                            </span>
                                                            {spell.grade !== undefined && spell.grade !== null && (
                                                                <span className="rounded border border-border bg-background px-1 py-px font-mono text-[10px] text-muted-foreground">
                                                                    Niv. {spell.grade}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
                                                            <span className="inline-flex items-center gap-0.5">
                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                <img src="/assets/dofus/stats/pa.png" alt="PA" className="h-3 w-3 object-contain" />
                                                                {spell.apCost ?? 0}
                                                            </span>
                                                            <span className="inline-flex items-center gap-0.5">
                                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                <img src="/assets/dofus/stats/po.png" alt="PO" className="h-3 w-3 object-contain" />
                                                                {spell.minRange === spell.range
                                                                    ? `${spell.range ?? 0}`
                                                                    : `${spell.minRange ?? 0}-${spell.range ?? 0}`}
                                                            </span>
                                                            {spell.castTestLos === false && <span>sans LdV</span>}
                                                            <SpellDamageSummaryChips effectDetails={details} />
                                                        </div>
                                                    </div>
                                                </div>
                                                {(spell.unityDescription || spell.description) && (
                                                    <p className="whitespace-pre-line text-[11px] leading-relaxed text-muted-foreground">
                                                        {cleanDofusText(spell.unityDescription || spell.description)}
                                                    </p>
                                                )}
                                                {details.length > 0 && (
                                                    <ul className="space-y-0.5">
                                                        {details.map((detail: any, detailIndex: number) => (
                                                            <li
                                                                key={detailIndex}
                                                                className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground"
                                                            >
                                                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-border" />
                                                                <span>
                                                                    {formatDofusEffectLine(detail.label)}
                                                                    {detail.duration ? (
                                                                        <span className="ml-1 font-mono text-[10px] opacity-70">
                                                                            ({detail.duration})
                                                                        </span>
                                                                    ) : null}
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                )}
                                                {criticals.length > 0 && (
                                                    <div className="border-t border-border/60 pt-1.5">
                                                        <span className="block text-[10px] font-semibold uppercase tracking-wide text-warning">
                                                            Effets critiques
                                                        </span>
                                                        <ul className="mt-0.5 space-y-0.5">
                                                            {criticals.slice(0, 4).map((line: string, criticalIndex: number) => (
                                                                <li key={criticalIndex} className="text-[11px] text-muted-foreground">
                                                                    {formatDofusEffectLine(line)}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {detailTab === "grades" && (
                        <SuccesBossEncyclo
                            level={selected.level ?? 200}
                            grades={grades as EncycloGradeView[]}
                            encyclo={(stats?.encyclo ?? null) as EncycloView | null}
                            activeGradeIndex={gradeIndex}
                            onGradeChange={(index) => setActiveGradeIndex(index)}
                        />
                    )}

                    {detailTab === "sim" && (
                        <div className="space-y-3">
                            {spells.length > 0 ? (
                                <SpellRangeGrid
                                    spells={spells}
                                    activeSpellId={activeSpellId}
                                    onSelectSpell={(spell) => setActiveSpellId(spell.id)}
                                    bossName={selected.name}
                                    bossImageUrl={stats?.imageUrl ?? selected.imageUrl ?? undefined}
                                    bossId={stats?.id ?? selected.dofusdbId ?? undefined}
                                    dungeonMaps={dungeonMaps?.maps ?? undefined}
                                    dungeonName={dungeonMaps?.dungeonName}
                                    grades={grades.map((grade: any) => ({ level: grade.level }))}
                                    activeGradeIndex={gradeIndex ?? undefined}
                                    onGradeChange={(index) => setActiveGradeIndex(index)}
                                    monsters={roomMonsters.map((monster) => ({
                                        id: monster.id,
                                        name: monster.name,
                                        isBoss: monster.isBoss,
                                        imageUrl: monster.imageUrl,
                                    }))}
                                    entityScale={4}
                                    allowFreeCasterMove
                                    embedded
                                />
                            ) : (
                                <p className="py-6 text-center text-xs text-muted-foreground">
                                    Aucun sort disponible pour la simulation.
                                </p>
                            )}
                        </div>
                    )}

                    {detailTab === "loot" && (
                        <div className="space-y-3">
                            <h4 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                                Butins notables &amp; taux de drop
                            </h4>
                            {loot.length === 0 ? (
                                <p className="py-8 text-center text-xs text-muted-foreground">
                                    Aucun butin renseigné pour ce titan.
                                </p>
                            ) : (
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                                    {loot.map((drop, index) => (
                                        <button
                                            key={`${drop.objectId}-${index}`}
                                            type="button"
                                            onClick={() => setSelectedDrop(drop)}
                                            title={`${drop.name} — ${drop.percent}%`}
                                            className="flex items-center gap-2.5 rounded-xl border border-border bg-surface p-2 text-left transition-colors hover:border-border-strong hover:bg-elevated"
                                        >
                                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-1">
                                                <TitanImage
                                                    src={drop.imageUrl}
                                                    alt={drop.name}
                                                    className="h-full w-full object-contain"
                                                />
                                            </div>
                                            <div className="min-w-0">
                                                <p className="truncate text-xs font-semibold text-foreground">
                                                    {drop.name}
                                                </p>
                                                <span className="text-[11px] font-bold text-info">
                                                    {drop.percent > 0 && drop.percent < 0.01
                                                        ? parseFloat(drop.percent.toFixed(3))
                                                        : parseFloat(Number(drop.percent || 0).toFixed(2))}
                                                    %
                                                </span>
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {detailTab === "family" && (
                        <div className="space-y-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-bold text-foreground">Monstres de la salle</h4>
                                {family?.source === "network" && (
                                    <span className="rounded-md border border-warning/40 px-2 py-0.5 text-[10px] font-semibold uppercase text-warning">
                                        Composition : repli réseau
                                    </span>
                                )}
                            </div>
                            {roomMonsters.length > 0 ? (
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {roomMonsters.map((monster) => (
                                        <div
                                            key={monster.id}
                                            className="flex items-center gap-2.5 rounded-xl border border-border bg-background/40 p-2.5"
                                        >
                                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-elevated">
                                                <TitanImage
                                                    src={
                                                        monster.id
                                                            ? `/api/assets-dofus/monsters/${monster.id}`
                                                            : monster.imageUrl
                                                    }
                                                    alt={monster.name}
                                                    className="h-full w-full object-contain"
                                                />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="truncate text-sm font-bold text-foreground">
                                                    {monster.name}
                                                </p>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {monster.isBoss ? "Titan" : "Monstre de salle"}
                                                </p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="py-4 text-center text-xs text-muted-foreground">
                                    Aucun monstre de salle renseigné pour ce titan.
                                </p>
                            )}
                        </div>
                    )}

                    {detailTab === "quests" && (
                        <div className="space-y-3">
                            {linkedQuests && linkedQuests.quests.length > 0 ? (
                                <SuccesBossQuests guildId={guildId} bossName={selected.name} data={linkedQuests} />
                            ) : selected.questName ? (
                                <div className="rounded-xl border border-border bg-background/40 p-3">
                                    <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-foreground">
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img src="/assets/dofus/icons/quest.png" alt="" className="h-4 w-4 object-contain" />
                                        {selected.questName}
                                    </p>
                                    {selected.questUrl ? (
                                        <a
                                            href={selected.questUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                                        >
                                            <SourceLinkIcon url={selected.questUrl} />
                                            Guide de la quête
                                        </a>
                                    ) : null}
                                    {selected.dofuspourlesnoobsUrl &&
                                    selected.dofuspourlesnoobsUrl !== selected.questUrl ? (
                                        <a
                                            href={selected.dofuspourlesnoobsUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="mt-2 ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                                        >
                                            <SourceLinkIcon url={selected.dofuspourlesnoobsUrl} />
                                            Guide DofusPourLesNoobs
                                        </a>
                                    ) : null}
                                </div>
                            ) : (
                                <p className="py-4 text-center text-xs text-muted-foreground">
                                    Aucune quête de Dofus liée à {selected.name} pour le moment.
                                </p>
                            )}
                        </div>
                    )}
                </div>

                {selectedDrop && (
                    <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                        <div
                            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
                            onClick={() => setSelectedDrop(null)}
                        />
                        <div className="relative w-full max-w-xs rounded-2xl border border-border bg-surface p-6 text-center">
                            <div className="mx-auto mb-3 h-16 w-16 rounded-2xl border border-border bg-background p-2">
                                <TitanImage
                                    src={selectedDrop.imageUrl}
                                    alt={selectedDrop.name}
                                    className="h-full w-full object-contain"
                                />
                            </div>
                            <h3 className="text-sm font-bold text-foreground">{selectedDrop.name}</h3>
                            <p className="mt-1 text-xs font-bold text-info">
                                Taux de drop :{' '}
                                {selectedDrop.percentByGrade?.length
                                    ? `${Math.min(...selectedDrop.percentByGrade)} % – ${Math.max(...selectedDrop.percentByGrade)} % (grade 1-5)`
                                    : `${selectedDrop.percent} %`}
                            </p>
                            <button
                                type="button"
                                onClick={() => setSelectedDrop(null)}
                                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-background px-4 text-xs font-semibold text-foreground hover:bg-elevated"
                            >
                                Fermer
                            </button>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        placeholder="Rechercher un titan…"
                        aria-label="Rechercher un titan"
                        className="h-11 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </div>
                <div className="flex gap-1.5 rounded-lg border border-border bg-background/60 p-1">
                    {(["all", "done", "todo"] as const).map((item) => (
                        <button
                            key={item}
                            type="button"
                            aria-pressed={filter === item}
                            onClick={() => setFilter(item)}
                            className={cn(
                                "min-h-11 rounded-md px-3 text-xs font-semibold transition-colors",
                                filter === item
                                    ? "bg-elevated text-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {item === "all" ? "Tous" : item === "done" ? "Validés" : "À faire"}
                        </button>
                    ))}
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border bg-background/40 py-16 text-center text-sm text-muted-foreground">
                    Aucun titan ne correspond à cette recherche.
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {filtered.map((titan) => (
                        <button
                            key={titan.id}
                            type="button"
                            onClick={() => setSelectedId(titan.id)}
                            className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/70 text-left transition-colors hover:border-border-strong hover:bg-elevated/80"
                        >
                            <div className="relative flex h-28 items-center justify-center overflow-hidden bg-background p-2">
                                <TitanImage
                                    src={titanImage(titan)}
                                    alt={titan.name}
                                    className="max-h-full max-w-full object-contain"
                                />
                                <span className="absolute left-1.5 top-1.5 rounded-md border border-border bg-background/85 px-1.5 py-0.5 text-[11px] font-bold text-foreground">
                                    Niv. {titan.level ?? "—"}
                                </span>
                            </div>
                            <div className="flex items-center gap-2 border-t border-border p-3">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-bold text-foreground">{titan.name}</p>
                                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                        {titan.zone || "Zone inconnue"}
                                    </p>
                                </div>
                                {completedIds.has(titan.id) ? (
                                    <CheckCircle2 className="h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                                ) : (
                                    <Circle className="h-5 w-5 shrink-0 text-muted-foreground/40" aria-hidden="true" />
                                )}
                            </div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
