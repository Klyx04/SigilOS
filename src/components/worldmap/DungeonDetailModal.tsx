"use client";
// dark-locked — module volontairement sombre (worldmap V2) : ne PAS utiliser les tokens thème-aware ici.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    X, Sword, Users, Trophy, ChevronDown, CheckCircle2, Circle, Info, Loader2,
    MapPin, Crown, ChevronRight, Compass, ArrowUpRight, Copy, Check, Swords, Target, ScrollText,
} from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { getDungeonDirectory } from "@/server/actions/dungeon-finder-actions";
import { getPublicDungeonAchievements } from "@/server/actions/public-boss-tabs-actions";
import { getWorldmapDungeonFiche, type WorldmapDungeonFichePayload } from "@/server/actions/worldmap-dungeon-actions";
import { getClass } from "@/lib/dofus-assets";
import { getDungeonAchievementIconUrl } from "@/lib/achievement-icon";
import { monsterFicheHref } from "@/lib/monster-fiche";
import { slugifyBossName } from "@/lib/boss-slug";
import { groupDungeonVariants, type DungeonMode, type WorldmapDungeonEntry } from "@/lib/worldmap-dungeons";
import { MonsterImage } from "@/components/succes/BountyFicheView";
import { SuccesBossEncyclo } from "@/components/succes/SuccesBossEncyclo";
import { resolveSpellIconUrl } from "@/lib/dofus-image-url";
import { cleanDofusText, isRenderableDofusEffectLine } from "@/lib/dofus-spells";
import { formatDofusEffectLine } from "@/lib/dofus-effects-formatter";
import dynamic from "next/dynamic";

const RushMonsterFicheModal = dynamic(
    () => import("@/components/dofus-quests/rush/RushMonsterFicheModal").then((mod) => mod.RushMonsterFicheModal),
    { ssr: false },
);

interface Dungeon {
    id: string | number;
    name: any;
    bossName?: string;
    level?: number;
    optimalPlayerLevel?: number;
    entranceMapId?: number;
    imageUrl?: string | null;
    [key: string]: any;
}

interface AchievementDirectory {
    achievementId: string;
    achievementName: string;
    /** 🐛 Mécanique réelle du succès (DofusDB) — même contenu que la fiche publique. */
    description?: string | null;
    iconUrl: string | null;
    points: number;
    hasCompleted: { id: string; name: string; imageUrl: string | null; classe: string | null }[];
    missing: { id: string; name: string; imageUrl: string | null; classe: string | null }[];
}

interface DungeonDetailModalProps {
    isOpen: boolean;
    onClose: () => void;
    dungeons: Dungeon[];
    guildId?: string;
    isPublic?: boolean;
}

type FicheTab = "fiche" | "monsters" | "loot" | "achievements";

function rawDungeonName(value: any): string {
    if (typeof value === "string") return value;
    if (value && typeof value === "object" && typeof value.fr === "string") return value.fr;
    return "";
}

function cleanRichText(value: unknown): string {
    return cleanDofusText(String(value ?? ""))
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;/gi, " ")
        .replace(/[ \t]+/g, " ")
        .trim();
}

function asWorldmapEntry(d: Dungeon): WorldmapDungeonEntry {
    return {
        id: Math.floor(Number(d.id) || 0),
        name: d.name,
        optimalPlayerLevel: Math.floor(Number(d.optimalPlayerLevel ?? d.level) || 0) || null,
        entranceMapId: d.entranceMapId != null ? Math.floor(Number(d.entranceMapId)) : null,
        mapId: d.mapId != null ? Math.floor(Number(d.mapId)) : null,
    };
}

function SpellIcon({ spell }: { spell: any }) {
    const src = resolveSpellIconUrl(spell?.unityIconId ?? spell?.iconId);
    if (!src) {
        return (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <Swords className="h-4 w-4 text-muted-foreground/50" aria-hidden="true" />
            </div>
        );
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-border bg-background object-contain p-0.5" loading="lazy" />
    );
}

function MemberPill({ member, isMissing }: { member: any; isMissing?: boolean }) {
    const classInfo = member.classe ? getClass(member.classe) : null;
    return (
        <div className={`flex min-w-0 items-center gap-2 rounded-lg border px-2 py-1.5 ${isMissing ? "bg-background/60 border-border" : "bg-emerald-500/5 border-emerald-500/10 opacity-80"}`}>
            <div className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-black/40">
                {member.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={member.imageUrl} alt="" className="h-full w-full object-cover" />
                ) : (
                    <Users size={12} className="text-foreground/30" />
                )}
            </div>
            <span className="min-w-0 flex-1 truncate text-[11px] font-semibold uppercase tracking-tight text-foreground/80">
                {member.name}
            </span>
            {classInfo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={classInfo.icon} alt={member.classe ?? ""} className="h-4 w-4 shrink-0 object-contain opacity-60" />
            )}
        </div>
    );
}

export function DungeonDetailModal({ isOpen, onClose, dungeons, guildId, isPublic = false }: DungeonDetailModalProps) {
    const canShowGuildMembers = !isPublic && !!guildId;

    const groups = useMemo(
        () => groupDungeonVariants((dungeons ?? []).map(asWorldmapEntry).filter((d) => d.id > 0)),
        [dungeons],
    );
    const inputIds = useMemo(
        () => new Set((dungeons ?? []).map((d) => Math.floor(Number(d.id) || 0)).filter((id) => id > 0)),
        [dungeons],
    );

    const [selectedGroupKey, setSelectedGroupKey] = useState<string>("");
    const [selectedMode, setSelectedMode] = useState<DungeonMode>("normal");
    const [targetDungeonId, setTargetDungeonId] = useState<number | null>(null);
    const [payload, setPayload] = useState<WorldmapDungeonFichePayload | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [reloadTick, setReloadTick] = useState(0);
    const [activeTab, setActiveTab] = useState<FicheTab>("fiche");
    const [activeGradeIndex, setActiveGradeIndex] = useState<number | null>(null);
    const [directoryData, setDirectoryData] = useState<AchievementDirectory[]>([]);
    const [loadingDirectory, setLoadingDirectory] = useState(false);
    const [expandedAchv, setExpandedAchv] = useState<string | null>(null);
    const [copiedTravel, setCopiedTravel] = useState(false);
    const [monsterFiche, setMonsterFiche] = useState<{ slug: string; name: string } | null>(null);

    const selectedGroup = useMemo(
        () => groups.find((g) => g.key === selectedGroupKey) ?? groups[0] ?? null,
        [groups, selectedGroupKey],
    );

    // Réinitialise le groupe / mode à chaque ouverture ou changement de cible.
    useEffect(() => {
        if (!isOpen || groups.length === 0) return;
        const groupWithInput = groups.find((g) =>
            g.variants.some((v) => v.dungeons.some((d) => inputIds.has(Math.floor(Number(d.id))))),
        ) ?? groups[0];
        const variantWithInput = groupWithInput.variants.find((v) =>
            v.dungeons.some((d) => inputIds.has(Math.floor(Number(d.id)))),
        );
        setSelectedGroupKey(groupWithInput.key);
        setSelectedMode(variantWithInput?.mode ?? (groupWithInput.variants.some((v) => v.mode === "normal") ? "normal" : "adventure"));
        setTargetDungeonId(null);
        setActiveTab("fiche");
        setActiveGradeIndex(null);
        setDirectoryData([]);
        setExpandedAchv(null);
        setMonsterFiche(null);
        setCopiedTravel(false);
    }, [isOpen, groups, inputIds]);

    const selectedVariant = selectedGroup
        ? (selectedGroup.variants.find((v) => v.mode === selectedMode) ?? selectedGroup.variants[0])
        : null;
    const requestDungeonId = targetDungeonId ?? selectedVariant?.primaryId ?? null;

    // Charge la fiche résolue exactement par l'id worldmap / la variante.
    useEffect(() => {
        if (!isOpen || !requestDungeonId) {
            setPayload(null);
            return;
        }
        let cancelled = false;
        setLoading(true);
        setError(null);
        setPayload(null);
        setActiveGradeIndex(null);
        getWorldmapDungeonFiche({
            dungeonId: requestDungeonId,
            guildId: canShowGuildMembers ? guildId : undefined,
            isPublic,
        })
            .then((res) => {
                if (cancelled) return;
                if (res.success && res.data) setPayload(res.data);
                else setError(res.error || "Fiche indisponible pour le moment.");
            })
            .catch(() => {
                if (!cancelled) setError("Fiche indisponible pour le moment.");
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => {
            cancelled = true;
        };
    }, [isOpen, requestDungeonId, guildId, canShowGuildMembers, isPublic, reloadTick]);

    // Succès du donjon résolu : annuaire de guilde en interne, lecture publique sinon.
    useEffect(() => {
        const dbId = payload?.dbDungeon?.id;
        if (!isOpen || !dbId) {
            setDirectoryData([]);
            setLoadingDirectory(false);
            return;
        }
        let cancelled = false;
        setLoadingDirectory(true);
        setDirectoryData([]);
        setExpandedAchv(null);
        if (canShowGuildMembers && guildId) {
            getDungeonDirectory(guildId, dbId)
                .then((res) => {
                    if (cancelled) return;
                    if (res.success && Array.isArray(res.data)) {
                        setDirectoryData(res.data);
                        if (res.data.length > 0) setExpandedAchv(res.data[0].achievementId);
                    }
                })
                .catch(() => {})
                .finally(() => {
                    if (!cancelled) setLoadingDirectory(false);
                });
        } else {
            getPublicDungeonAchievements(dbId)
                .then((res) => {
                    if (cancelled) return;
                    if (res.success && Array.isArray(res.data)) {
                        setDirectoryData(res.data.map((a: any) => ({
                            achievementId: a.id,
                            achievementName: a.name || "Succès",
                            description: a.description ?? a.challenge?.description ?? null,
                            iconUrl: getDungeonAchievementIconUrl(a),
                            points: a.points || 10,
                            hasCompleted: [],
                            missing: [],
                        })));
                    }
                })
                .catch(() => {})
                .finally(() => {
                    if (!cancelled) setLoadingDirectory(false);
                });
        }
        return () => {
            cancelled = true;
        };
    }, [isOpen, payload?.dbDungeon?.id, canShowGuildMembers, guildId]);

    if (!isOpen || groups.length === 0) return null;

    const stats = payload?.stats ?? null;
    const grades: any[] = Array.isArray(stats?.grades) ? stats.grades : [];
    const spells: any[] = Array.isArray(stats?.spells) ? stats.spells : [];
    const drops: any[] = Array.isArray(stats?.drops) ? stats.drops : [];
    const activeGrade = activeGradeIndex != null && grades[activeGradeIndex] ? grades[activeGradeIndex] : grades[grades.length - 1] ?? null;
    const title = payload?.boss?.displayName || payload?.titan?.name || payload?.boss?.name || rawDungeonName(selectedVariant?.name) || "Donjon";
    const kindLabel = payload?.kind === "titan"
        ? "Titan"
        : payload?.isAdventure
            ? "Donjon · Aventure"
            : "Boss de donjon";
    const travelCmd = payload?.location?.x != null && payload?.location?.y != null
        ? `/travel ${payload.location.x} ${payload.location.y}`
        : null;
    const ficheHref = isPublic ? payload?.publicHref : payload?.internalHref;
    const publicHref = payload?.publicHref ?? null;
    // Les modes viennent de la fiche résolue par id (source de vérité) : même lorsqu'on
    // ouvre la modale depuis un seul donjon (clic dans ZoneDetailModal), la bascule
    // Normal / Aventure reste disponible et cible le bon id worldmap.
    const modeOptions = payload?.modes?.length
        ? payload.modes.map((m) => ({ mode: m.mode, level: m.level, primaryId: m.primaryId }))
        : (selectedGroup?.variants ?? []).map((v) => ({ mode: v.mode, level: v.level, primaryId: v.primaryId }));
    const hasMonsters = (payload?.roomMonsters?.length ?? 0) > 0;
    const hasAchievements = directoryData.length > 0;
    const hasLoot = drops.length > 0;

    const tabs: { id: FicheTab; label: string; icon: string; count?: number }[] = [
        { id: "fiche", label: "Fiche", icon: "/assets/dofus/game-icons/crossed-swords.png" },
        ...(hasMonsters ? [{ id: "monsters" as const, label: "Monstres de la salle", icon: "/assets/dofus/icons/archimonster.png", count: payload?.roomMonsters?.length ?? 0 }] : []),
        ...(hasLoot ? [{ id: "loot" as const, label: "Butin", icon: "/assets/dofus/icons/boss.png", count: drops.length }] : []),
        { id: "achievements", label: "Succès", icon: "/assets/dofus/icons/success.png", count: directoryData.length || undefined },
    ];

    return (
        <>
            <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !monsterFiche) onClose(); }}>
                <DialogContent
                    showCloseButton={false}
                    className="flex h-[min(820px,calc(100dvh-1.5rem))] w-[min(70rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 overflow-hidden rounded-xl border border-border bg-background p-0 text-foreground shadow-xl"
                >
                    <DialogTitle className="sr-only">
                        {title} — {payload?.name ?? rawDungeonName(selectedVariant?.name)}
                    </DialogTitle>

                    {/* En-tête */}
                    <header className="relative shrink-0 border-b border-border bg-surface/60 px-4 py-4 sm:px-6">
                        <div className="flex flex-wrap items-start gap-4 pr-10">
                            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-background p-1.5 sm:h-24 sm:w-24">
                                {payload?.boss ? (
                                    <MonsterImage
                                        src={payload.boss.imageUrl ?? undefined}
                                        alt={title}
                                        monsterId={payload.boss.id > 0 ? payload.boss.id : undefined}
                                        className="max-h-full max-w-full object-contain"
                                    />
                                ) : (
                                    <Sword className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="mb-1 flex flex-wrap items-center gap-2">
                                    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${payload?.kind === "titan" ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-border bg-background text-muted-foreground"}`}>
                                        {payload?.kind === "titan" ? <Crown size={11} aria-hidden="true" /> : null}
                                        {kindLabel}
                                    </span>
                                    <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                                        Niv. {payload?.level || "?"}
                                    </span>
                                    {payload?.isAdventure && (
                                        <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sky-300">
                                            Mode aventure
                                        </span>
                                    )}
                                    {payload?.boss?.raceName && (
                                        <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground">
                                            {payload.boss.raceName}
                                        </span>
                                    )}
                                </div>
                                <h2 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                                    {title}
                                </h2>
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                                    <Compass size={13} className="shrink-0 opacity-70" aria-hidden="true" />
                                    <span className="font-medium text-foreground/85">{payload?.name ?? rawDungeonName(selectedVariant?.name)}</span>
                                </p>
                                {payload?.location && (
                                    <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                        {payload.location.zoneLabel && (
                                            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1">
                                                <MapPin size={11} className="opacity-70" aria-hidden="true" />
                                                {payload.location.zoneLabel}
                                            </span>
                                        )}
                                        {travelCmd && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    navigator.clipboard.writeText(travelCmd).then(() => {
                                                        setCopiedTravel(true);
                                                        toast.success(`Commande ${travelCmd} copiée`);
                                                        window.setTimeout(() => setCopiedTravel(false), 2000);
                                                    }).catch(() => {});
                                                }}
                                                className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 font-mono text-foreground transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                title="Copier la commande /travel"
                                            >
                                                [{payload.location.x}, {payload.location.y}]
                                                {copiedTravel ? <Check size={11} className="text-emerald-400" aria-hidden="true" /> : <Copy size={11} className="opacity-60" aria-hidden="true" />}
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Sélecteur de donjon si plusieurs donjons distincts partagent le marqueur */}
                        {groups.length > 1 && (
                            <div className="mt-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Donjons du marqueur">
                                {groups.map((group) => {
                                    const firstVariant = group.variants.find((v) => v.mode === "normal") ?? group.variants[0];
                                    const active = selectedGroup?.key === group.key;
                                    return (
                                        <button
                                            key={group.key}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => {
                                                setSelectedGroupKey(group.key);
                                                setSelectedMode(firstVariant?.mode ?? "normal");
                                                setTargetDungeonId(null);
                                            }}
                                            className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-border-strong bg-elevated text-foreground" : "border-border bg-background text-muted-foreground hover:text-foreground"}`}
                                        >
                                            {group.baseName}
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        {/* Sélecteur Normal / Aventure (données, jamais liste en dur) */}
                        {selectedGroup && modeOptions.length > 1 && (
                            <div className="mt-3 flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Mode</span>
                                <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                                    {modeOptions.map((option) => {
                                        const active = selectedMode === option.mode;
                                        return (
                                            <button
                                                key={option.mode}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMode(option.mode);
                                                    setTargetDungeonId(option.primaryId);
                                                }}
                                                aria-pressed={active}
                                                className={`min-h-8 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"}`}
                                            >
                                                {option.mode === "adventure" ? "Aventure" : "Normal"}
                                                {option.level > 0 ? ` · Niv. ${option.level}` : ""}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Fermer"
                            className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            <X size={18} aria-hidden="true" />
                        </button>
                    </header>

                    {/* Corps */}
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
                        {loading ? (
                            <div className="flex flex-col items-center justify-center gap-3 py-16 text-muted-foreground">
                                <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
                                <p className="text-xs">Chargement de la fiche…</p>
                            </div>
                        ) : error ? (
                            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface/40 px-4 py-12 text-center">
                                <Info size={22} className="text-muted-foreground/60" aria-hidden="true" />
                                <p className="text-sm font-medium text-foreground">{error}</p>
                                <button
                                    type="button"
                                    onClick={() => setReloadTick((n) => n + 1)}
                                    className="min-h-9 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-elevated"
                                >
                                    Réessayer
                                </button>
                            </div>
                        ) : payload ? (
                            <div className="space-y-4">
                                {/* Barre d'actions */}
                                <div className="flex flex-wrap items-center gap-2">
                                    {ficheHref && (
                                        <Link
                                            href={ficheHref}
                                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            {isPublic ? "Fiche publique" : payload.kind === "titan" ? "Fiche du titan" : "Fiche du boss"}
                                            <ArrowUpRight size={13} aria-hidden="true" />
                                        </Link>
                                    )}
                                    {isPublic && publicHref && ficheHref !== publicHref && (
                                        <Link
                                            href={publicHref}
                                            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-elevated"
                                        >
                                            Fiche publique <ArrowUpRight size={13} aria-hidden="true" />
                                        </Link>
                                    )}
                                    {canShowGuildMembers && payload.createGroupHref && (
                                        <Link
                                            href={payload.createGroupHref}
                                            className="ml-auto inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        >
                                            Créer un groupe <ChevronRight size={14} aria-hidden="true" />
                                        </Link>
                                    )}
                                </div>

                                {/* Onglets */}
                                <div className="flex items-center gap-1 overflow-x-auto border-b border-border no-scrollbar" role="tablist" aria-label="Sections de la fiche">
                                    {tabs.map((tab) => {
                                        const active = activeTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                type="button"
                                                role="tab"
                                                aria-selected={active}
                                                onClick={() => setActiveTab(tab.id)}
                                                className={`mb-[-1px] flex min-h-10 shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-foreground/70 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                                            >
                                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                                <img src={tab.icon} alt="" className={`h-4 w-4 object-contain ${active ? "" : "opacity-60"}`} />
                                                <span>{tab.label}</span>
                                                {tab.count != null && <span className="font-mono text-[10px] text-muted-foreground">({tab.count})</span>}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Onglet Fiche */}
                                {activeTab === "fiche" && (
                                    <div className="space-y-4">
                                        {grades.length > 0 ? (
                                            <SuccesBossEncyclo
                                                level={activeGrade?.level ?? payload.level ?? 0}
                                                grades={grades}
                                                encyclo={stats?.encyclo ?? null}
                                                activeGradeIndex={activeGradeIndex ?? (grades.length > 0 ? grades.length - 1 : null)}
                                                onGradeChange={(idx) => setActiveGradeIndex(idx)}
                                            />
                                        ) : (
                                            <p className="rounded-xl border border-dashed border-border bg-surface/40 px-4 py-8 text-center text-xs text-muted-foreground">
                                                Caractéristiques non renseignées pour ce monstre.
                                            </p>
                                        )}

                                        {stats?.passive?.description && (
                                            <section className="rounded-xl border border-border bg-surface/40 p-4">
                                                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                                                    <ScrollText size={13} aria-hidden="true" /> Passif de combat
                                                </h3>
                                                <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
                                                    {cleanRichText(stats.passive.description)}
                                                </p>
                                            </section>
                                        )}

                                        {spells.length > 0 && (
                                            <section className="space-y-2">
                                                <div className="flex items-center justify-between gap-2">
                                                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                                                        <Target size={13} aria-hidden="true" /> Sorts ({spells.length})
                                                    </h3>
                                                </div>
                                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                    {spells.map((spell: any, index: number) => {
                                                        const rawEffects = Array.isArray(spell.effects) && spell.effects.length > 0
                                                            ? spell.effects
                                                            : (Array.isArray(spell.unityEffects) ? spell.unityEffects : []);
                                                        const effects = rawEffects
                                                            .map((effect: any) => cleanDofusText(String(effect ?? "")))
                                                            .filter((effect: string) => isRenderableDofusEffectLine(effect));
                                                        const rangeText = spell.range != null
                                                            ? (spell.minRange === spell.range ? `${spell.range} PO` : `${spell.minRange ?? 0}-${spell.range} PO`)
                                                            : null;
                                                        return (
                                                            <article key={`${spell.id ?? index}-${index}`} className="flex items-start gap-2.5 rounded-xl border border-border bg-surface/40 p-3">
                                                                <SpellIcon spell={spell} />
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                                        <h4 className="truncate text-xs font-semibold text-foreground">{spell.name || `Sort ${index + 1}`}</h4>
                                                                        {spell.apCost != null && <span className="font-mono text-[10px] text-muted-foreground">{spell.apCost} PA</span>}
                                                                        {rangeText && <span className="font-mono text-[10px] text-muted-foreground">{rangeText}</span>}
                                                                    </div>
                                                                    {effects.length > 0 ? (
                                                                        <ul className="mt-1 space-y-0.5">
                                                                            {effects.slice(0, 6).map((effect: string, i: number) => (
                                                                                <li key={i} className="text-[11px] leading-relaxed text-muted-foreground">
                                                                                    {formatDofusEffectLine(effect)}
                                                                                </li>
                                                                            ))}
                                                                        </ul>
                                                                    ) : spell.description ? (
                                                                        <p className="mt-1 text-[11px] italic leading-relaxed text-muted-foreground">{cleanRichText(spell.description)}</p>
                                                                    ) : null}
                                                                </div>
                                                            </article>
                                                        );
                                                    })}
                                                </div>
                                            </section>
                                        )}
                                    </div>
                                )}

                                {/* Onglet Monstres de la salle */}
                                {activeTab === "monsters" && (
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        {payload.roomMonsters.map((monster) => {
                                            const img = (
                                                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background p-1">
                                                    <MonsterImage
                                                        src={monster.imageUrl ?? undefined}
                                                        alt={monster.name}
                                                        monsterId={monster.id}
                                                        className="max-h-full max-w-full object-contain"
                                                    />
                                                </div>
                                            );
                                            const body = (
                                                <>
                                                    {img}
                                                    <div className="min-w-0 flex-1">
                                                        <p className="flex items-center gap-1.5 truncate text-xs font-semibold text-foreground">
                                                            {monster.isBoss && <Crown size={12} className="shrink-0 text-amber-400" aria-hidden="true" />}
                                                            {monster.name}
                                                        </p>
                                                        <p className="truncate text-[11px] text-muted-foreground">
                                                            {monster.isTitan ? "Titan" : monster.isBoss ? "Boss" : "Monstre de salle"}
                                                            {monster.raceName ? ` · ${monster.raceName}` : ""}
                                                            {monster.level ? ` · Niv. ${monster.level}` : ""}
                                                        </p>
                                                    </div>
                                                </>
                                            );
                                            const rowClass = "flex min-h-14 w-full items-center gap-2.5 rounded-xl border border-border bg-surface/40 p-2.5 text-left transition-colors hover:border-border-strong hover:bg-elevated/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
                                            if (isPublic) {
                                                const href = monsterFicheHref(monster.name);
                                                return href ? (
                                                    <Link key={monster.id} href={href} className={rowClass} title={`Ouvrir la fiche publique de ${monster.name}`}>
                                                        {body}
                                                        <ArrowUpRight size={13} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                                                    </Link>
                                                ) : (
                                                    <div key={monster.id} className={rowClass}>{body}</div>
                                                );
                                            }
                                            return (
                                                <button
                                                    key={monster.id}
                                                    type="button"
                                                    onClick={() => setMonsterFiche({ slug: slugifyBossName(monster.name), name: monster.name })}
                                                    className={rowClass}
                                                    title={`Ouvrir la fiche interne de ${monster.name}`}
                                                >
                                                    {body}
                                                    <ChevronRight size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Onglet Butin */}
                                {activeTab === "loot" && (
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                        {drops.map((drop: any) => (
                                            <div key={`${drop.objectId ?? drop.id}-${drop.name ?? ""}`} className="flex items-center gap-2.5 rounded-xl border border-border bg-surface/40 p-2.5">
                                                {drop.objectId ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={`/api/assets-dofus/items/${drop.objectId}`}
                                                        alt=""
                                                        className="h-9 w-9 shrink-0 object-contain"
                                                        loading="lazy"
                                                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
                                                    />
                                                ) : null}
                                                <span className="min-w-0 flex-1">
                                                    <span className="block truncate text-xs text-foreground">{drop.name ?? `Objet #${drop.objectId}`}</span>
                                                    <span className="block font-mono text-[10px] text-muted-foreground">
                                                        {Number(drop.percent ?? 0).toFixed(2)} %
                                                    </span>
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                {/* Onglet Succès */}
                                {activeTab === "achievements" && (
                                    <div className="space-y-3">
                                        {loadingDirectory ? (
                                            <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                                                <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Chargement des succès…
                                            </div>
                                        ) : directoryData.length === 0 ? (
                                            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-surface/40 px-4 py-12 text-center">
                                                <Trophy size={22} className="text-muted-foreground/50" aria-hidden="true" />
                                                <p className="text-xs font-medium italic text-muted-foreground">Aucun succès répertorié pour ce donjon.</p>
                                            </div>
                                        ) : (
                                            directoryData.map((achv) => {
                                                const isExpanded = expandedAchv === achv.achievementId;
                                                const total = achv.hasCompleted.length + achv.missing.length;
                                                const completionRate = total > 0 ? Math.round((achv.hasCompleted.length / total) * 100) : 0;
                                                return (
                                                    <div key={achv.achievementId} className="overflow-hidden rounded-xl border border-border bg-surface/40">
                                                        <button
                                                            type="button"
                                                            onClick={() => setExpandedAchv(isExpanded ? null : achv.achievementId)}
                                                            className="flex min-h-14 w-full items-center justify-between gap-3 px-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                        >
                                                            <div className="flex min-w-0 flex-1 items-center gap-3">
                                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
                                                                    {achv.iconUrl ? (
                                                                        // eslint-disable-next-line @next/next/no-img-element
                                                                        <img src={achv.iconUrl} alt="" className="h-7 w-7 object-contain" loading="lazy" />
                                                                    ) : (
                                                                        <Trophy size={16} className="text-muted-foreground/50" aria-hidden="true" />
                                                                    )}
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <h4 className="truncate text-xs font-semibold text-foreground">{achv.achievementName}</h4>
                                                                    {achv.description && (
                                                                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                                                                            {achv.description}
                                                                        </p>
                                                                    )}
                                                                    <div className="mt-1 flex flex-wrap items-center gap-2">
                                                                        <span className="rounded-md border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                                                            {achv.points} PTS
                                                                        </span>
                                                                        {canShowGuildMembers && total > 0 && (
                                                                            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                                                                                Complétion : {completionRate}%
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            {canShowGuildMembers && (
                                                                <ChevronDown size={15} className={`shrink-0 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`} aria-hidden="true" />
                                                            )}
                                                        </button>
                                                        {canShowGuildMembers && isExpanded && (
                                                            <div className="grid grid-cols-1 gap-4 border-t border-border px-3 py-3 md:grid-cols-2">
                                                                <div className="min-w-0 space-y-2">
                                                                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-rose-400">
                                                                        <span className="flex items-center gap-1"><Circle size={7} fill="currentColor" aria-hidden="true" /> Cherchent encore</span>
                                                                        <span>{achv.missing.length}</span>
                                                                    </div>
                                                                    <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
                                                                        {achv.missing.length > 0 ? achv.missing.map((member) => (
                                                                            <MemberPill key={member.id} member={member} isMissing />
                                                                        )) : (
                                                                            <p className="py-2 text-[11px] italic text-muted-foreground">Tout le monde a validé.</p>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                <div className="min-w-0 space-y-2">
                                                                    <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
                                                                        <span className="flex items-center gap-1"><CheckCircle2 size={7} fill="currentColor" aria-hidden="true" /> Déjà validé</span>
                                                                        <span>{achv.hasCompleted.length}</span>
                                                                    </div>
                                                                    <div className="grid max-h-48 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
                                                                        {achv.hasCompleted.length > 0 ? achv.hasCompleted.map((member) => (
                                                                            <MemberPill key={member.id} member={member} />
                                                                        )) : (
                                                                            <p className="py-2 text-[11px] italic text-muted-foreground">Aucun succès validé.</p>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : null}
                    </div>

                    {/* Pied */}
                    <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-surface/60 px-4 py-3 sm:px-6">
                        <p className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                            <Users size={13} className="shrink-0 opacity-70" aria-hidden="true" />
                            {canShowGuildMembers
                                ? "Consultez les membres de guilde pour organiser vos groupes."
                                : "Carte interactive Dofus Unity — données officielles."}
                        </p>
                        {payload?.dbDungeon && !isPublic && canShowGuildMembers && payload.createGroupHref && (
                            <Link
                                href={payload.createGroupHref}
                                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                Créer un groupe <ChevronRight size={14} aria-hidden="true" />
                            </Link>
                        )}
                    </footer>
                </DialogContent>
            </Dialog>

            {monsterFiche && (
                <RushMonsterFicheModal
                    slug={monsterFiche.slug}
                    name={monsterFiche.name}
                    onClose={() => setMonsterFiche(null)}
                />
            )}
        </>
    );
}
