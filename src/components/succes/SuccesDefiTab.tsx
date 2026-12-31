"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    Ban,
    BookOpen,
    Calendar,
    CheckCircle2,
    Circle,
    Crown,
    ExternalLink,
    Loader2,
    MapPin,
    Package,
    Pencil,
    Plus,
    Search,
    Shield,
    Swords,
    Target,
    Timer,
    Trash2,
    Trophy,
    Users,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { AchievementIcon } from "@/components/ui/achievement-icon";
import { MonsterImage } from "@/components/succes/BountyFicheView";
import { BRAND_ICONS } from "@/lib/source-icons";
import { formatParisDate } from "@/lib/date-format";
import { getDungeonsWithAchievements } from "@/server/actions/game-data-actions";
import {
    DEFI_GROUP_SIZE_TONE_LABELS,
    DEFI_TURNS_SCOPE_LABELS,
    defiGroupSizeLabel,
    defiGroupSizeTone,
    describeDefiCriteria,
    normalizeDefiText,
    safeParseDefiCriteria,
} from "@/lib/defi-criteria";
import { GROUP_SIZE_TONE_CLASS, badgeToneClass } from "@/components/succes/defi-tone";
import {
    deleteGuildDefi,
    getUserDefisData,
    toggleDefiCompleted,
    type SerializedGuildDefi,
} from "@/server/actions/defi-actions";
import { DefiEditorModal } from "./DefiEditorModal";
import { SuccesClassIcon } from "./succes-character-select";

interface DefiProgressEntry {
    defiId: string;
    profileId: string;
    pseudo?: string;
    image?: string | null;
    dofusClass?: string | null;
    completedAt: string | null;
}

interface GuildMemberRef {
    id: string;
    pseudo: string;
    image: string | null;
    dofusClass: string | null;
}

function formatPeriod(defi: SerializedGuildDefi): string {
    if (defi.isPermanent ?? true) return "Disponible en permanence";
    const start = defi.startDate ? formatParisDate(defi.startDate, { day: "2-digit", month: "2-digit", year: "numeric" }) : "?";
    const end = defi.endDate ? formatParisDate(defi.endDate, { day: "2-digit", month: "2-digit", year: "numeric" }) : "?";
    return `${start} → ${end}`;
}

type DefiCatalogAchievement = { id: string; name: string; iconUrl?: string | null; slug?: string | null };
type DefiCatalogDungeon = {
    id: string;
    name: string;
    bossName: string;
    level: number;
    imageUrl?: string | null;
    achievements: DefiCatalogAchievement[];
};

/** Succès ciblés d'un donjon : plafonnés à 8 chips, le reste se déplie (fin du mur de badges). */
function AchievementChips({
    achievements,
}: {
    achievements: { id: string; name: string; iconUrl?: string | null; slug?: string | null }[];
}) {
    const [expanded, setExpanded] = useState(false);
    if (achievements.length === 0) return null;
    const limit = 8;
    const visible = expanded ? achievements : achievements.slice(0, limit);
    return (
        <div className="mt-1 flex flex-wrap gap-1">
            {visible.map((achievement) => (
                <span
                    key={achievement.id}
                    className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-md border border-success/30 bg-success/5 px-1.5 py-0.5 text-left text-[11px] font-medium text-foreground"
                >
                    <AchievementIcon
                        iconUrl={achievement.iconUrl ?? null}
                        slug={achievement.slug ?? null}
                        size={16}
                    />
                    <span className="min-w-0 break-words">{achievement.name}</span>
                </span>
            ))}
            {achievements.length > limit && (
                <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                    className="rounded-md border border-border bg-background px-1.5 py-0.5 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
                >
                    {expanded ? "Réduire" : `+${achievements.length - limit} autres`}
                </button>
            )}
        </div>
    );
}

export function SuccesDefiTab({
    guildId,
    canEdit,
    canManage = false,
}: {
    guildId: string;
    canEdit: boolean;
    canManage?: boolean;
}) {
    const [defis, setDefis] = useState<SerializedGuildDefi[]>([]);
    const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());
    const [progress, setProgress] = useState<DefiProgressEntry[]>([]);
    const [defiBadges, setDefiBadges] = useState<{ profileId: string; name: string; imageUrl: string }[]>([]);
    const [members, setMembers] = useState<GuildMemberRef[]>([]);
    const [dungeonCatalog, setDungeonCatalog] = useState<Record<string, DefiCatalogDungeon>>({});
    const [loading, setLoading] = useState(true);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const [editingDefi, setEditingDefi] = useState<SerializedGuildDefi | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [originFilter, setOriginFilter] = useState<"all" | "official" | "custom">("all");
    const [showPalmares, setShowPalmares] = useState(false);
    const [showMembers, setShowMembers] = useState(false);
    const [memberSearch, setMemberSearch] = useState("");
    const [memberPage, setMemberPage] = useState(1);

    const load = useCallback(async () => {
        const res = await getUserDefisData(guildId);
        if (res.success && res.data) {
            const data = res.data;
            setDefis(data.defis);
            setCompletedIds(new Set(data.completedDefiIds));
            setProgress(data.progress);
            setDefiBadges(data.defiBadges || []);
            setMembers(data.members || []);
            setSelectedId((current) => {
                if (current && data.defis.some((d) => d.id === current)) return current;
                return data.defis[0]?.id ?? null;
            });
        } else {
            toast.error(res.error || "Erreur");
        }
    }, [guildId]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        getUserDefisData(guildId)
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) {
                    const data = res.data;
                    setDefis(data.defis);
                    setCompletedIds(new Set(data.completedDefiIds));
                    setProgress(data.progress);
                    setDefiBadges(data.defiBadges || []);
                    setMembers(data.members || []);
                    setSelectedId((current) => {
                        if (current && data.defis.some((d) => d.id === current)) return current;
                        return data.defis[0]?.id ?? null;
                    });
                } else {
                    toast.error(res.error || "Erreur");
                }
            })
            .catch(() => {
                if (!cancelled) toast.error("Impossible de charger les défis");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [guildId]);

    // Catalogue des donjons (images des boss + icônes des succès pour les cibles des défis).
    useEffect(() => {
        let cancelled = false;
        getDungeonsWithAchievements()
            .then((res) => {
                if (cancelled || !res.success || !Array.isArray(res.data)) return;
                const map: Record<string, DefiCatalogDungeon> = {};
                for (const dungeon of res.data as any[]) {
                    if (!dungeon?.id) continue;
                    map[dungeon.id] = {
                        id: dungeon.id,
                        name: dungeon.name ?? "",
                        bossName: dungeon.bossName ?? "",
                        level: Number(dungeon.level) || 0,
                        imageUrl: dungeon.imageUrl ?? null,
                        achievements: (Array.isArray(dungeon.achievements) ? dungeon.achievements : []).map(
                            (achievement: any) => ({
                                id: achievement.id,
                                name: achievement?.challenge?.name || achievement?.name || "Succès",
                                iconUrl: achievement?.challenge?.iconUrl ?? achievement?.imageUrl ?? null,
                                slug: achievement?.challenge?.slug ?? null,
                            })
                        ),
                    };
                }
                setDungeonCatalog(map);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, []);

    const selected = defis.find((d) => d.id === selectedId) ?? null;
    const selectedCriteria = useMemo(
        () => safeParseDefiCriteria(selected?.criteria),
        [selected?.criteria],
    );
    const catalogByBossName = useMemo(() => {
        const map = new Map<string, DefiCatalogDungeon>();
        for (const dungeon of Object.values(dungeonCatalog)) {
            const key = normalizeDefiText(dungeon.bossName);
            if (key && !map.has(key)) map.set(key, dungeon);
        }
        return map;
    }, [dungeonCatalog]);

    async function handleToggle(id: string) {
        if (!canEdit) return;
        const prev = new Set(completedIds);
        const next = new Set(completedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setCompletedIds(next);
        const res = await toggleDefiCompleted(guildId, id);
        if (!res.success) {
            setCompletedIds(prev);
            toast.error(res.error || "Erreur");
        }
    }

    function openCreate() {
        setEditingDefi(null);
        setEditorOpen(true);
    }

    function openEdit(defi: SerializedGuildDefi) {
        setEditingDefi(defi);
        setEditorOpen(true);
    }

    async function handleDelete(defi: SerializedGuildDefi) {
        if (!window.confirm(`Supprimer le défi « ${defi.name} » ? Cette action est définitive.`)) return;
        setDeletingId(defi.id);
        try {
            const res = await deleteGuildDefi(guildId, defi.id);
            if (!res.success) {
                toast.error(res.error || "Erreur lors de la suppression");
                return;
            }
            toast.success("Défi supprimé");
            await load();
        } finally {
            setDeletingId(null);
        }
    }

    const memberIds = new Set(members.map((member) => member.id));
    const completedMembers = selected
        ? progress.filter((p) => p.defiId === selected.id && memberIds.has(p.profileId))
        : [];
    const completedProfileIds = new Set(completedMembers.map((p) => p.profileId));
    const pendingMembers = members.filter((m) => !completedProfileIds.has(m.id));
    const completedPct = members.length > 0
        ? Math.min(100, Math.max(0, Math.round((completedMembers.length / members.length) * 100)))
        : 0;

    useEffect(() => {
        setMemberPage(1);
        setMemberSearch("");
        setShowMembers(false);
    }, [selected?.id]);

    const filteredMembers = useMemo(() => {
        const q = memberSearch.trim().toLowerCase();
        if (!q) return members;
        return members.filter((member) => {
            const pseudo = (member.pseudo || "").toLowerCase();
            const classe = (member.dofusClass || "").toLowerCase();
            return pseudo.includes(q) || classe.includes(q);
        });
    }, [members, memberSearch]);
    const memberPageCount = Math.max(1, Math.ceil(filteredMembers.length / 24));
    const safeMemberPage = Math.min(memberPage, memberPageCount);
    const visibleMembers = filteredMembers.slice((safeMemberPage - 1) * 24, safeMemberPage * 24);

    const officialCount = defis.filter((d) => d.isOfficial).length;
    const customCount = defis.length - officialCount;
    const visibleDefis = defis.filter((defi) => {
        if (originFilter === "official") return defi.isOfficial;
        if (originFilter === "custom") return !defi.isOfficial;
        return true;
    });
    const palmares = members
        .map((member) => {
            const rows = progress.filter((p) => p.profileId === member.id);
            return {
                ...member,
                count: new Set(rows.map((row) => row.defiId)).size,
                lastAt: rows
                    .map((row) => row.completedAt)
                    .filter((value): value is string => Boolean(value))
                    .sort()
                    .at(-1) ?? null,
            };
        })
        .filter((entry) => entry.count > 0)
        .sort((a, b) => b.count - a.count || a.pseudo.localeCompare(b.pseudo, "fr"));
    const ficheDungeon = selectedCriteria.dungeons[0]?.dungeonId ?? null;

    return (
        <div className="space-y-5" data-tour="succes-defi">
            <div className="da-defis-toolbar flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex min-w-0 items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        src="/assets/dofus/icons/challenges.png"
                        alt=""
                        className="h-7 w-7 shrink-0 object-contain"
                    />
                    <div className="min-w-0">
                        <h2 className="text-lg font-bold text-foreground">Défis de Guilde PvM</h2>
                        <p className="text-xs text-muted-foreground">
                            {defis.length} défi{defis.length > 1 ? "s" : ""} · {officialCount} officiel
                            {officialCount > 1 ? "s" : ""} / perpétuel{officialCount > 1 ? "s" : ""} ·{" "}
                            {customCount} personnalisé{customCount > 1 ? "s" : ""}
                        </p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowPalmares((value) => !value)}
                        aria-pressed={showPalmares}
                        className={cn(
                            "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors",
                            showPalmares
                                ? "border-warning/60 bg-warning/10 text-foreground"
                                : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                        )}
                    >
                        <Trophy className="h-4 w-4" aria-hidden="true" />
                        Palmarès
                    </button>
                    {canManage && (
                        <Button type="button" size="sm" onClick={openCreate} className="min-h-11">
                            <Plus className="mr-1.5 h-4 w-4" />
                            Nouveau défi
                        </Button>
                    )}
                </div>
            </div>

            {showPalmares && (
                <section className="da-defis-palmares rounded-lg border border-border bg-background/60 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                        <p className="text-sm font-bold text-foreground">Palmarès des défis</p>
                        <span className="text-xs text-muted-foreground">
                            {palmares.length} membre{palmares.length > 1 ? "s" : ""} classé{palmares.length > 1 ? "s" : ""}
                        </span>
                    </div>
                    {palmares.length === 0 ? (
                        <p className="py-4 text-center text-xs text-muted-foreground">
                            Aucun défi validé pour l&apos;instant — sois le premier à ouvrir le tableau !
                        </p>
                    ) : (
                        <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {palmares.slice(0, 24).map((entry, index) => (
                                <li
                                    key={entry.id}
                                    className="flex min-w-0 items-center gap-2.5 rounded-lg border border-border bg-surface/60 px-3 py-2"
                                >
                                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-background font-mono text-xs font-bold text-foreground">
                                        {index + 1}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                                        {entry.pseudo}
                                    </span>
                                    {defiBadges
                                        .filter((badge) => badge.profileId === entry.id)
                                        .slice(0, 2)
                                        .map((badge) => (
                                            <img
                                                key={`${entry.id}-${badge.name}`}
                                                src={badge.imageUrl}
                                                alt={badge.name}
                                                title={badge.name}
                                                className="h-5 w-5 shrink-0 object-contain"
                                                loading="lazy"
                                                onError={(event) => {
                                                    event.currentTarget.style.display = "none";
                                                }}
                                            />
                                        ))}
                                    <span className="shrink-0 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-foreground">
                                        {entry.count} défi{entry.count > 1 ? "s" : ""}
                                    </span>
                                </li>
                            ))}
                        </ol>
                    )}
                </section>
            )}

            {loading ? (
                <p className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Chargement des défis…
                </p>
            ) : defis.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-background/40 px-4 py-16 text-center">
                    <img
                        src="/assets/dofus/icons/challenges.png"
                        alt=""
                        className="h-12 w-12 object-contain opacity-70"
                    />
                    <p className="text-sm font-medium text-foreground">Aucun défi PvM configuré pour la guilde.</p>
                    <p className="max-w-md text-xs text-muted-foreground">
                        {canManage
                            ? "Crée le premier défi : donjon et succès visés, taille de groupe, classes, tours, stuff et consignes."
                            : "Le staff de la guilde n'a pas encore publié de défi."}
                    </p>
                    {canManage && (
                        <Button type="button" size="sm" onClick={openCreate} className="mt-1">
                            <Plus className="mr-1.5 h-4 w-4" />
                            Créer le premier défi
                        </Button>
                    )}
                </div>
            ) : (
                <>
                    <div className="da-defis-filters flex flex-wrap items-center gap-1.5">
                        {(
                            [
                                { id: "all", label: `Tous (${defis.length})`, icon: Target },
                                { id: "official", label: `Officiels & perpétuels (${officialCount})`, icon: Crown },
                                { id: "custom", label: `Défis de la guilde (${customCount})`, icon: Users },
                            ] as const
                        ).map((filter) => (
                            <button
                                key={filter.id}
                                type="button"
                                aria-pressed={originFilter === filter.id}
                                onClick={() => setOriginFilter(filter.id)}
                                className={cn(
                                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                    originFilter === filter.id
                                        ? "border-warning/60 bg-warning/10 text-foreground"
                                        : "border-border bg-background/60 text-muted-foreground hover:bg-elevated hover:text-foreground"
                                )}
                            >
                                <filter.icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                {filter.label}
                            </button>
                        ))}
                    </div>

                    {/* Liste directe : tous les défis visibles sans recherche ni filtre préalable. */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {visibleDefis.map((defi) => {
                            const done = completedIds.has(defi.id);
                            const badges = describeDefiCriteria(defi.criteria);
                            const criteria = safeParseDefiCriteria(defi.criteria);
                            const groupTone = defiGroupSizeTone(criteria.groupSizeMin, criteria.groupSizeMax);
                            const active = defi.id === selectedId;
                            return (
                                <div
                                    key={defi.id}
                                    className={cn(
                                        "relative flex items-start gap-3 rounded-xl border p-3 transition-colors",
                                        active
                                            ? "border-warning/40 bg-warning/5"
                                            : "border-border bg-surface/50 hover:bg-elevated",
                                    )}
                                >
                                    <button
                                        type="button"
                                        onClick={() => setSelectedId(defi.id)}
                                        aria-pressed={active}
                                        className="flex min-w-0 flex-1 items-start gap-3 text-left"
                                    >
                                        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
                                            {defi.iconUrl || defi.imageUrl ? (
                                                <img
                                                    src={(defi.iconUrl || defi.imageUrl) as string}
                                                    alt=""
                                                    className="h-full w-full object-contain p-1"
                                                    onError={(e) => {
                                                        e.currentTarget.style.display = "none";
                                                    }}
                                                />
                                            ) : (
                                                <img
                                                    src="/assets/dofus/icons/challenges.png"
                                                    alt=""
                                                    className="h-7 w-7 object-contain"
                                                />
                                            )}
                                        </div>
                                        <div className="min-w-0 flex-1 space-y-1">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                <p className="truncate text-sm font-semibold text-foreground">
                                                    {defi.name}
                                                </p>
                                                <span
                                                    className={cn(
                                                        "inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold",
                                                        defi.isOfficial
                                                            ? "border-warning/50 bg-warning/10 text-foreground"
                                                            : "border-border bg-background text-muted-foreground"
                                                    )}
                                                >
                                                    {defi.isOfficial ? (
                                                        <Crown className="h-3 w-3 text-warning" aria-hidden="true" />
                                                    ) : (
                                                        <Users className="h-3 w-3" aria-hidden="true" />
                                                    )}
                                                    {defi.isOfficial ? "Officiel" : "Guilde"}
                                                </span>
                                            </div>
                                            <p className="truncate text-xs text-muted-foreground">
                                                {defi.zone || "Zone libre"}
                                                {defi.level ? ` · Niv. ${defi.level}` : ""}
                                                {defi.isPermanent ? " · Permanent" : " · Événement"}
                                            </p>
                                            {badges.length > 0 && (
                                                <div className="flex flex-wrap gap-1">
                                                    {badges.slice(0, 3).map((badge) => (
                                                        <span
                                                            key={badge}
                                                            className={cn(
                                                                "max-w-full truncate rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                                                                badgeToneClass(badge, groupTone)
                                                            )}
                                                        >
                                                            {badge}
                                                        </span>
                                                    ))}
                                                    {badges.length > 3 && (
                                                        <span className="rounded-md px-1 py-0.5 text-[10px] text-muted-foreground">
                                                            +{badges.length - 3}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </button>
                                    {canEdit && (
                                        <button
                                            type="button"
                                            onClick={() => handleToggle(defi.id)}
                                            aria-label={
                                                done
                                                    ? `Défi ${defi.name} validé — décocher`
                                                    : `Cocher le défi ${defi.name} comme fait`
                                            }
                                            title={done ? "Fait — décocher" : "Cocher comme fait"}
                                            className="shrink-0 rounded-md p-0.5"
                                        >
                                            {done ? (
                                                <CheckCircle2 className="h-5 w-5 text-success" />
                                            ) : (
                                                <Circle className="h-5 w-5 text-muted-foreground/60 hover:text-warning" />
                                            )}
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Détail du défi sélectionné */}
                    {selected && (
                        <div className="da-defis-detail space-y-5 rounded-lg border border-border bg-surface/90 p-4 sm:p-6">
                            {selected.imageUrl && (
                                <div className="da-defis-visual flex max-h-44 w-full max-w-sm items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-2">
                                    <MonsterImage
                                        src={selected.imageUrl}
                                        alt={selected.name}
                                        className="max-h-40 w-full object-contain"
                                    />
                                </div>
                            )}

                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <h3 className="flex flex-wrap items-center gap-2 text-xl font-bold text-foreground">
                                        {selected.name}
                                        <span
                                            className={cn(
                                                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold",
                                                selected.isOfficial
                                                    ? "border-warning/50 bg-warning/10 text-foreground"
                                                    : "border-border bg-background text-muted-foreground"
                                            )}
                                        >
                                            {selected.isOfficial ? (
                                                <Crown className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                                            ) : (
                                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                            )}
                                            {selected.isOfficial ? "Officiel" : "Défi de la guilde"}
                                        </span>
                                        <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                                            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                                            {selected.isPermanent ? "Permanent" : "Événement"}
                                        </span>
                                        {completedIds.has(selected.id) && (
                                            <CheckCircle2 className="h-5 w-5 text-success" />
                                        )}
                                    </h3>
                                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                                        <span className="flex items-center gap-1.5">
                                            <MapPin className="h-3.5 w-3.5 text-warning" />
                                            {selected.zone || "Zone libre"}
                                            {selected.level ? ` · Niv. ${selected.level}` : ""}
                                        </span>
                                        <span className="flex items-center gap-1.5">
                                            <Calendar className="h-3.5 w-3.5 text-warning/70" />
                                            {formatPeriod(selected)}
                                        </span>
                                    </div>
                                </div>
                                {canManage && (
                                    <div className="flex shrink-0 items-center gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => openEdit(selected)}
                                        >
                                            <Pencil className="mr-1.5 h-3.5 w-3.5" />
                                            Modifier
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => handleDelete(selected)}
                                            disabled={deletingId === selected.id}
                                        >
                                            {deletingId === selected.id ? (
                                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                            ) : (
                                                <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                                            )}
                                            Supprimer
                                        </Button>
                                    </div>
                                )}
                            </div>

                            {/* Barre d'action compacte (remplace le bouton pleine largeur) */}
                            <div className="da-defis-actionbar flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background/60 p-2">
                                {canEdit && (
                                    <button
                                        type="button"
                                        onClick={() => handleToggle(selected.id)}
                                        aria-pressed={completedIds.has(selected.id)}
                                        className={cn(
                                            "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors",
                                            completedIds.has(selected.id)
                                                ? "border-[var(--da-ok)] bg-[color-mix(in_srgb,var(--da-ok)_14%,transparent)] text-foreground"
                                                : "border-border-strong bg-elevated text-foreground hover:bg-surface"
                                        )}
                                    >
                                        {completedIds.has(selected.id) ? (
                                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                        ) : (
                                            <Circle className="h-4 w-4" aria-hidden="true" />
                                        )}
                                        {completedIds.has(selected.id)
                                            ? "Défi validé — décocher"
                                            : "Je l'ai fait"}
                                    </button>
                                )}
                                {canEdit && (
                                    <Link
                                        href={`/dashboard/${guildId}/donjons-et-quetes?defiId=${encodeURIComponent(selected.id)}`}
                                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border-strong bg-elevated px-3 text-xs font-semibold text-foreground transition-colors hover:bg-surface"
                                    >
                                        <Swords className="h-4 w-4" aria-hidden="true" />
                                        Organiser une sortie
                                    </Link>
                                )}
                                {ficheDungeon && (
                                    <Link
                                        href={`/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(ficheDungeon)}`}
                                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                                    >
                                        <BookOpen className="h-4 w-4" aria-hidden="true" />
                                        Encyclopédie — fiche boss
                                    </Link>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setShowPalmares(true)}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background/60 px-3 text-xs font-semibold text-foreground hover:bg-elevated"
                                >
                                    <Trophy className="h-4 w-4" aria-hidden="true" />
                                    Palmarès
                                </button>
                            </div>

                            {selected.description && (
                                <p className="text-sm leading-relaxed text-muted-foreground">
                                    {selected.description}
                                </p>
                            )}

                            {/* Critères structurés */}
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                                {(selectedCriteria.dungeons.length > 0 ||
                                    selectedCriteria.monsters.length > 0) && (
                                    <section className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
                                        <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                            <Target className="h-4 w-4 text-warning" aria-hidden="true" /> Cibles
                                        </p>
                                        {selectedCriteria.dungeons.length > 0 && (
                                            <ul className="space-y-3">
                                                {selectedCriteria.dungeons.map((dungeon) => {
                                                    const option = dungeon.dungeonId
                                                        ? dungeonCatalog[dungeon.dungeonId]
                                                        : undefined;
                                                    const catalogAchievements = new Map(
                                                        (option?.achievements ?? []).map((entry) => [entry.id, entry])
                                                    );
                                                    const achievementsWithIcons = dungeon.achievements.map((achievement) => {
                                                        const catalogAchievement = catalogAchievements.get(achievement.id);
                                                        return {
                                                            ...achievement,
                                                            iconUrl: catalogAchievement?.iconUrl ?? null,
                                                            slug: catalogAchievement?.slug ?? null,
                                                        };
                                                    });
                                                    const encyclopediaHref = dungeon.dungeonId
                                                        ? `/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(dungeon.dungeonId)}`
                                                        : null;
                                                    return (
                                                        <li
                                                            key={dungeon.dungeonId ?? dungeon.dungeonName}
                                                            className="flex items-start gap-3 rounded-lg border border-border/70 bg-surface/40 p-2.5"
                                                        >
                                                            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background/70 p-1">
                                                                <MonsterImage
                                                                    src={option?.imageUrl}
                                                                    alt={option?.bossName ?? dungeon.dungeonName}
                                                                    className="h-full w-full object-contain"
                                                                />
                                                            </div>
                                                            <div className="min-w-0 flex-1">
                                                                <div className="flex flex-wrap items-start justify-between gap-2">
                                                                    <div className="min-w-0">
                                                                        <p className="text-sm font-medium text-foreground">
                                                                            {dungeon.dungeonName}
                                                                        </p>
                                                                        {option && (
                                                                            <p className="text-[11px] text-muted-foreground">
                                                                                {option.bossName} · Niv. {option.level}
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                    {encyclopediaHref && (
                                                                        <Link
                                                                            href={encyclopediaHref}
                                                                            className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-background/60 px-2 py-1 text-[11px] font-semibold text-muted-foreground transition-colors hover:bg-elevated hover:text-foreground"
                                                                        >
                                                                            <BookOpen className="h-3 w-3" aria-hidden="true" />
                                                                            Encyclopédie
                                                                        </Link>
                                                                    )}
                                                                </div>
                                                                <AchievementChips achievements={achievementsWithIcons} />
                                                            </div>
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        )}
                                        {selectedCriteria.monsters.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5">
                                                {selectedCriteria.monsters.map((monster) => (
                                                    <span
                                                        key={monster.name}
                                                        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-0.5 text-xs text-foreground"
                                                    >
                                                        <MonsterImage
                                                            src={monster.imageUrl}
                                                            alt=""
                                                            className="h-5 w-5 object-contain"
                                                        />
                                                        {monster.name}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </section>
                                )}

                                <section className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
                                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                        <Shield className="h-4 w-4 text-warning" aria-hidden="true" /> Contraintes
                                    </p>
                                    <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                                        <div>
                                            <dt className="text-muted-foreground">Taille du groupe (butin)</dt>
                                            <dd className="font-medium text-foreground">
                                                {(() => {
                                                    const tone = defiGroupSizeTone(
                                                        selectedCriteria.groupSizeMin,
                                                        selectedCriteria.groupSizeMax
                                                    );
                                                    return (
                                                        <span className="inline-flex flex-wrap items-center gap-1.5">
                                                            <span
                                                                className={cn(
                                                                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold",
                                                                    GROUP_SIZE_TONE_CLASS[tone]
                                                                )}
                                                            >
                                                                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                                                {defiGroupSizeLabel(
                                                                    selectedCriteria.groupSizeMin,
                                                                    selectedCriteria.groupSizeMax
                                                                )}
                                                            </span>
                                                            <span className="text-[11px] text-muted-foreground">
                                                                {DEFI_GROUP_SIZE_TONE_LABELS[tone]}
                                                            </span>
                                                        </span>
                                                    );
                                                })()}
                                            </dd>
                                        </div>
                                        {selectedCriteria.maxLevel !== null && (
                                            <div>
                                                <dt className="text-muted-foreground">Cap de niveau</dt>
                                                <dd className="font-medium text-foreground">
                                                    Niv. max {selectedCriteria.maxLevel}
                                                </dd>
                                            </div>
                                        )}
                                        {selectedCriteria.maxTurns !== null && (
                                            <div>
                                                <dt className="text-muted-foreground">Tours maximum</dt>
                                                <dd className="inline-flex items-center gap-1.5 font-medium text-warning">
                                                    <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                                                    {selectedCriteria.maxTurns} tour
                                                    {selectedCriteria.maxTurns > 1 ? "s" : ""} ·{" "}
                                                    {DEFI_TURNS_SCOPE_LABELS[selectedCriteria.turnsScope]}
                                                </dd>
                                            </div>
                                        )}
                                        {selectedCriteria.monoClass && (
                                            <div>
                                                <dt className="text-muted-foreground">Classe</dt>
                                                <dd className="inline-flex items-center gap-1.5 font-medium text-info">
                                                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                                    Mono-classe
                                                </dd>
                                            </div>
                                        )}
                                        {selectedCriteria.requiredClasses.length > 0 && (
                                            <div>
                                                <dt className="text-muted-foreground">Classes requises</dt>
                                                <dd className="font-medium text-success">
                                                    {selectedCriteria.requiredClasses.join(", ")}
                                                </dd>
                                            </div>
                                        )}
                                        {selectedCriteria.forbiddenClasses.length > 0 && (
                                            <div>
                                                <dt className="text-muted-foreground">Classes interdites</dt>
                                                <dd className="inline-flex items-center gap-1 font-medium text-danger">
                                                    <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                                                    {selectedCriteria.forbiddenClasses.join(", ")}
                                                </dd>
                                            </div>
                                        )}
                                        {selectedCriteria.classComposition.length > 0 && (
                                            <div>
                                                <dt className="text-muted-foreground">Composition</dt>
                                                <dd className="font-medium text-foreground">
                                                    {selectedCriteria.classComposition
                                                        .map((entry) => `${entry.count} ${entry.classe}`)
                                                        .join(", ")}
                                                </dd>
                                            </div>
                                        )}
                                    </dl>
                                </section>

                                {selectedCriteria.items.length > 0 && (
                                    <section className="space-y-2 rounded-xl border border-border bg-background/60 p-4">
                                        <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                            <Package className="h-4 w-4 text-warning" aria-hidden="true" />
                                            Items / panoplies
                                        </p>
                                        <div className="flex flex-wrap gap-1.5">
                                            {selectedCriteria.items.map((item) => (
                                                <span
                                                    key={`${item.panoplyId ?? "item"}-${item.id ?? item.name}`}
                                                    className="rounded-md border border-border bg-surface px-2 py-0.5 text-xs text-foreground"
                                                >
                                                    {item.panoplyId ? "Panoplie : " : ""}
                                                    {item.name}
                                                    {item.quantity > 1 ? ` ×${item.quantity}` : ""}
                                                </span>
                                            ))}
                                        </div>
                                    </section>
                                )}

                                {(selectedCriteria.strategy ||
                                    selectedCriteria.conditionsText ||
                                    selectedCriteria.recommendedStuff ||
                                    selectedCriteria.notes ||
                                    selectedCriteria.recommendedClasses.length > 0) && (
                                    <section className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
                                        <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                            <BookOpen className="h-4 w-4 text-warning" aria-hidden="true" />
                                            Consignes & conseils
                                        </p>
                                        {selectedCriteria.conditionsText && (
                                            <div>
                                                <p className="text-[11px] font-semibold text-muted-foreground">
                                                    Conditions / objectif
                                                </p>
                                                <p className="whitespace-pre-line text-sm text-foreground">
                                                    {selectedCriteria.conditionsText}
                                                </p>
                                            </div>
                                        )}
                                        {selectedCriteria.strategy && (
                                            <div>
                                                <p className="text-[11px] font-semibold text-muted-foreground">
                                                    Stratégie conseillée
                                                </p>
                                                <p className="whitespace-pre-line text-sm text-foreground">
                                                    {selectedCriteria.strategy}
                                                </p>
                                            </div>
                                        )}
                                        {selectedCriteria.recommendedStuff && (
                                            <div>
                                                <p className="text-[11px] font-semibold text-muted-foreground">
                                                    Stuff recommandé
                                                </p>
                                                <p className="whitespace-pre-line text-sm text-foreground">
                                                    {selectedCriteria.recommendedStuff}
                                                </p>
                                            </div>
                                        )}
                                        {selectedCriteria.recommendedClasses.length > 0 && (
                                            <div>
                                                <p className="text-[11px] font-semibold text-muted-foreground">
                                                    Classes recommandées
                                                </p>
                                                <p className="text-sm text-foreground">
                                                    {selectedCriteria.recommendedClasses.join(", ")}
                                                </p>
                                            </div>
                                        )}
                                        {selectedCriteria.notes && (
                                            <div>
                                                <p className="text-[11px] font-semibold text-muted-foreground">
                                                    Notes
                                                </p>
                                                <p className="whitespace-pre-line text-sm text-muted-foreground">
                                                    {selectedCriteria.notes}
                                                </p>
                                            </div>
                                        )}
                                    </section>
                                )}
                            </div>

                            {Array.isArray(selected.bossNames) && (selected.bossNames as any[]).length > 0 && (
                                <div className="space-y-2">
                                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                        <Crown className="h-4 w-4 text-warning" aria-hidden="true" /> Boss du défi
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                        {(
                                            selected.bossNames as {
                                                name: string;
                                                imageUrl?: string | null;
                                                dungeonId?: string | null;
                                            }[]
                                        ).map((boss, i) => {
                                            const catalogDungeon =
                                                (boss.dungeonId ? dungeonCatalog[boss.dungeonId] : undefined) ??
                                                catalogByBossName.get(normalizeDefiText(boss.name));
                                            const encyclopediaDungeonId = boss.dungeonId ?? catalogDungeon?.id ?? null;
                                            const bossImage = boss.imageUrl ?? catalogDungeon?.imageUrl ?? null;
                                            return (
                                                <span
                                                    key={`${boss.name}-${i}`}
                                                    className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm font-medium text-foreground"
                                                >
                                                    <MonsterImage
                                                        src={bossImage}
                                                        alt=""
                                                        className="h-6 w-6 shrink-0 object-contain"
                                                    />
                                                    <span className="min-w-0 break-words">{boss.name}</span>
                                                    {encyclopediaDungeonId && (
                                                        <Link
                                                            href={`/dashboard/${guildId}/encyclopedie?onglet=boss&dungeon=${encodeURIComponent(encyclopediaDungeonId)}`}
                                                            title="Voir la fiche du boss dans l'Encyclopédie"
                                                            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-background/60 px-2 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-warning"
                                                        >
                                                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                                            Encyclopédie
                                                        </Link>
                                                    )}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {selected.dofuspourlesnoobsUrl && (
                                <div className="flex flex-wrap items-center gap-2">
                                    <a
                                        href={selected.dofuspourlesnoobsUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-elevated"
                                    >
                                        {/* eslint-disable-next-line @next/next/no-img-element */}
                                        <img
                                            src={BRAND_ICONS.dofuspourlesnoobs.src}
                                            alt=""
                                            className="h-3.5 w-3.5 object-contain"
                                        />
                                        DofusPourLesNoobs
                                        <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                                    </a>
                                </div>
                            )}

                            {/* Entraide de guilde : synthèse + annuaire repliable */}
                            <section className="space-y-3 rounded-xl border border-border bg-background/60 p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                                        <Users className="h-4 w-4" aria-hidden="true" /> Entraide de guilde
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setShowMembers((value) => !value)}
                                        aria-expanded={showMembers}
                                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground transition-colors hover:bg-elevated"
                                    >
                                        <Users className="h-4 w-4" aria-hidden="true" />
                                        {showMembers ? "Masquer les membres" : "Voir les membres"}
                                        <span className="font-normal text-muted-foreground">
                                            {completedMembers.length} validé{completedMembers.length > 1 ? "s" : ""} ·{" "}
                                            {pendingMembers.length} à faire
                                        </span>
                                    </button>
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="h-2 flex-1 overflow-hidden rounded-lg border border-border bg-background">
                                        <div
                                            className="h-full bg-warning transition-all"
                                            style={{ width: `${completedPct}%` }}
                                        />
                                    </div>
                                    <span className="shrink-0 text-xs font-bold tabular-nums text-foreground">
                                        {completedPct}%
                                    </span>
                                </div>
                                {showMembers && (
                                    <div className="space-y-3 border-t border-border pt-3">
                                        <div className="relative">
                                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                                            <input
                                                value={memberSearch}
                                                onChange={(event) => {
                                                    setMemberSearch(event.target.value);
                                                    setMemberPage(1);
                                                }}
                                                placeholder="Rechercher un membre…"
                                                aria-label="Rechercher un membre"
                                                className="h-11 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            />
                                        </div>
                                        {visibleMembers.length === 0 ? (
                                            <p className="py-4 text-center text-xs text-muted-foreground">
                                                Aucun membre ne correspond à cette recherche.
                                            </p>
                                        ) : (
                                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                                {visibleMembers.map((member) => {
                                                    const done = completedProfileIds.has(member.id);
                                                    return (
                                                        <div
                                                            key={member.id}
                                                            className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface/60 px-2.5 py-2"
                                                        >
                                                            <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-background">
                                                                {member.image ? (
                                                                    // eslint-disable-next-line @next/next/no-img-element
                                                                    <img
                                                                        src={member.image}
                                                                        alt=""
                                                                        className="h-full w-full object-cover"
                                                                        loading="lazy"
                                                                    />
                                                                ) : (
                                                                    <Users className="h-3.5 w-3.5 text-muted-foreground/60" aria-hidden="true" />
                                                                )}
                                                            </span>
                                                            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
                                                                {member.pseudo}
                                                            </span>
                                                            <span
                                                                title={done ? "Défi validé" : "À faire"}
                                                                className={cn(
                                                                    "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold",
                                                                    done
                                                                        ? "border-success/40 bg-success/10 text-success"
                                                                        : "border-border bg-background text-muted-foreground"
                                                                )}
                                                            >
                                                                {done ? "Validé" : "À faire"}
                                                            </span>
                                                            <SuccesClassIcon classe={member.dofusClass} className="h-4 w-4" />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        {memberPageCount > 1 && (
                                            <div className="flex items-center justify-between gap-2">
                                                <button
                                                    type="button"
                                                    disabled={safeMemberPage <= 1}
                                                    onClick={() => setMemberPage((page) => Math.max(1, page - 1))}
                                                    className="min-h-11 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground disabled:opacity-40"
                                                >
                                                    Précédent
                                                </button>
                                                <span className="text-xs tabular-nums text-muted-foreground">
                                                    {safeMemberPage}/{memberPageCount} · {filteredMembers.length} membre
                                                    {filteredMembers.length > 1 ? "s" : ""}
                                                </span>
                                                <button
                                                    type="button"
                                                    disabled={safeMemberPage >= memberPageCount}
                                                    onClick={() => setMemberPage((page) => Math.min(memberPageCount, page + 1))}
                                                    className="min-h-11 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground hover:bg-elevated hover:text-foreground disabled:opacity-40"
                                                >
                                                    Suivant
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </section>
                        </div>
                    )}
                </>
            )}

            {canManage && (
                <DefiEditorModal
                    guildId={guildId}
                    open={editorOpen}
                    onOpenChange={setEditorOpen}
                    defi={editingDefi}
                    onSaved={load}
                />
            )}
        </div>
    );
}
