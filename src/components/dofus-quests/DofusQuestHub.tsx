"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import {
    ArrowRight,
    ChevronLeft,
    Construction,
    RefreshCw,
    Search,
    Users,
    X,
} from "lucide-react";
import { DofusGemCard } from "./DofusGemCard";
import { DofusIcon } from "./DofusIcon";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { GuildDofusOverview } from "./GuildDofusOverview";
import { QuestFeedbackButton } from "./QuestFeedbackButton";
import { OpenRushOverlayButton } from "./OpenRushOverlayButton";
import { getMemberRushProgress, type MemberRushSummary } from "@/server/actions/rush-member-actions";
import type {
    DofusItemWithProgress,
    GuildDofusStats,
    MemberDofusSummary,
    GuildMemberSummary,
} from "@/server/actions/dofus-quest-actions";
import type { RushHubSummary } from "@/lib/rush-hub-summary";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";

type Tab = "menu" | "dofus" | "guilde";

function normalizeTab(raw: string | null): Tab {
    return raw === "dofus" || raw === "guilde" ? raw : "menu";
}

interface DofusQuestHubProps {
    dofusList: DofusItemWithProgress[];
    guildStats: {
        stats: GuildDofusStats[];
        topMembers: MemberDofusSummary[];
        members: GuildMemberSummary[];
        totalMembers: number;
    } | null;
    rushSylvestreGuide?: { isUnderConstruction?: boolean } | null;
    rushSummary?: RushHubSummary | null;
    rushActiveMembers?: number;
    onlineMembers?: number;
    guildId: string;
    selectedCharacter?: string;
}

function dofusImageSrc(dofus: Pick<DofusItemWithProgress, "slug" | "imageUrl" | "name">): string | null {
    const resolved = resolveDofusImageUrl(dofus.slug, dofus.imageUrl, dofus.name);
    return resolved ? resolved.replace(/^\/public/, "") : null;
}

export function DofusQuestHub({
    dofusList,
    guildStats,
    rushSylvestreGuide = null,
    rushSummary = null,
    rushActiveMembers = 0,
    onlineMembers = 0,
    guildId,
    selectedCharacter = "PRINCIPAL",
}: DofusQuestHubProps) {
    const searchParams = useSearchParams();
    const router = useRouter();
    const pathname = usePathname();

    const [activeTab, setActiveTab] = useState<Tab>(() => normalizeTab(searchParams.get("tab")));
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState<"Tous" | "Obtenus" | "En cours" | "À faire">("Tous");
    const [selectedMember, setSelectedMember] = useState<{ profileId: string; pseudo: string; avatarUrl?: string; characterName?: string } | null>(null);
    const [memberRush, setMemberRush] = useState<MemberRushSummary | null>(null);
    const [isMemberLoading, setIsMemberLoading] = useState(false);

    const handleTabChange = useCallback((tab: Tab) => {
        setActiveTab(tab);
        const params = new URLSearchParams(searchParams.toString());
        if (tab === "menu") params.delete("tab");
        else params.set("tab", tab);
        const query = params.toString();
        router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    }, [pathname, router, searchParams]);

    const loadMemberRush = useCallback(async (profileId: string, characterName: string) => {
        setMemberRush(null);
        setIsMemberLoading(true);
        try {
            const res = await getMemberRushProgress(profileId, guildId, characterName);
            if (res.success && res.data) setMemberRush(res.data);
        } catch {
            setMemberRush(null);
        } finally {
            setIsMemberLoading(false);
        }
    }, [guildId]);

    const handleMemberClick = useCallback(async (profileId: string, pseudo: string, avatarUrl?: string, characterName?: string) => {
        const char = characterName || "PRINCIPAL";
        setSelectedMember({ profileId, pseudo, avatarUrl, characterName: char });
        await loadMemberRush(profileId, char);
    }, [loadMemberRush]);

    const handleMemberCharacterChange = useCallback(async (characterName: string) => {
        if (!selectedMember) return;
        setSelectedMember({ ...selectedMember, characterName });
        await loadMemberRush(selectedMember.profileId, characterName);
    }, [loadMemberRush, selectedMember]);

    useEffect(() => {
        const next = normalizeTab(searchParams.get("tab"));
        setActiveTab((current) => (current === next ? current : next));
    }, [searchParams]);

    useEffect(() => {
        if (!selectedMember) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setSelectedMember(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedMember]);

    const normalDofusList = useMemo(() => dofusList.filter((d) => !d.isMeta), [dofusList]);
    const totalNormalDofus = normalDofusList.length;
    const obtainedNormalDofus = normalDofusList.filter((d) => d.isObtained).length;
    const previewDofus = useMemo(
        () => normalDofusList.filter((d) => dofusImageSrc(d)).slice(0, 5),
        [normalDofusList]
    );

    const filtered = useMemo(() => dofusList
        .filter((d) => {
            if (!search) return true;
            const query = search.toLowerCase();
            return d.name.toLowerCase().includes(query) || d.nameShort.toLowerCase().includes(query);
        })
        .filter((d) => {
            switch (statusFilter) {
                case "Obtenus": return d.isObtained;
                case "En cours": return !d.isObtained && d.progressPercent > 0;
                case "À faire": return !d.isObtained && d.progressPercent === 0;
                default: return true;
            }
        }), [dofusList, search, statusFilter]);

    const memberCharacters = useMemo(() => {
        if (!selectedMember) return [] as { name: string; label: string; isMule: boolean }[];
        const profileEntry =
            guildStats?.members?.find((m) => m.profileId === selectedMember.profileId) ??
            guildStats?.topMembers?.find((m) => m.profileId === selectedMember.profileId);
        const declared = profileEntry?.characters ?? [];
        const fromStats = new Map<string, { name: string; label: string; isMule: boolean }>();
        for (const c of declared) fromStats.set(c.name, c);
        for (const stat of guildStats?.stats ?? []) {
            for (const row of stat.membersProgress) {
                if (row.profileId !== selectedMember.profileId) continue;
                const name = row.characterName || "PRINCIPAL";
                if (!fromStats.has(name)) {
                    fromStats.set(name, {
                        name,
                        label: name === "PRINCIPAL" ? selectedMember.pseudo : name,
                        isMule: name !== "PRINCIPAL",
                    });
                }
            }
        }
        if (!fromStats.has("PRINCIPAL")) {
            fromStats.set("PRINCIPAL", { name: "PRINCIPAL", label: selectedMember.pseudo, isMule: false });
        }
        return [...fromStats.values()];
    }, [guildStats, selectedMember]);

    const activeMemberCharacter = selectedMember?.characterName || "PRINCIPAL";

    const ficheDofusList = useMemo(() => {
        return normalDofusList
            .map((dofus) => {
                const dofusStat = guildStats?.stats.find((s) => s.slug === dofus.slug);
                const mp = dofusStat?.membersProgress.find(
                    (m) =>
                        m.profileId === selectedMember?.profileId &&
                        (m.characterName || "PRINCIPAL") === activeMemberCharacter
                );
                return {
                    dofus,
                    isObtained: mp?.isObtained ?? false,
                    percent: mp?.percent ?? 0,
                    progressLabel: mp?.progressLabel ?? null,
                };
            })
            .sort((a, b) => {
                const aOb = a.isObtained ? 1 : 0;
                const bOb = b.isObtained ? 1 : 0;
                if (aOb !== bOb) return bOb - aOb;
                if (a.percent !== b.percent) return b.percent - a.percent;
                return a.dofus.nameShort.localeCompare(b.dofus.nameShort);
            });
    }, [normalDofusList, guildStats, selectedMember, activeMemberCharacter]);

    const characterSuffix = selectedCharacter !== "PRINCIPAL" ? `?character=${encodeURIComponent(selectedCharacter)}` : "";
    const rushHref = `/dashboard/${guildId}/quetes-dofus/guide/rush-sylvestre${characterSuffix}`;

    const summary = rushSummary;
    const activeBlock = summary?.activeBlock ?? null;
    const percent = summary?.percent ?? 0;
    const isUnderConstruction = !!rushSylvestreGuide?.isUnderConstruction;
    const totalMembers = guildStats?.totalMembers ?? 0;
    const topMembers = guildStats?.topMembers ?? [];

    return (
        <div
            data-da="wakfu"
            data-theme="dark"
            data-block="emeraude"
            data-quality="high"
            className="da-hub da-grain flex flex-col gap-5"
        >
            {activeTab !== "menu" && (
                <div className="da-hub-back-row">
                    <button type="button" className="da-btn" onClick={() => handleTabChange("menu")}>
                        <ChevronLeft className="w-4 h-4" />
                        Retour au menu Quêtes
                    </button>
                    <QuestFeedbackButton guildId={guildId} sourcePage="hub-dofus" className="da-btn" />
                </div>
            )}

            {activeTab === "menu" && (
                <div data-tour="quetes-menu" className="flex flex-col gap-5">
                    <section className="da-hub-rush" aria-label="Rush Sylvestre">
                        <div className="min-w-0">
                            <p className="da-hub-eyebrow">Parcours principal · Synchronisé avec tes Dofus</p>
                            <h2 className="da-hub-title">
                                Rush Sylvestre
                                {isUnderConstruction && (
                                    <span className="da-hub-badge">
                                        <Construction className="w-3 h-3" /> En construction
                                    </span>
                                )}
                            </h2>
                            <p className="da-hub-desc">
                                {activeBlock ? (
                                    <>
                                        {summary?.started ? "Dernier bloc actif" : "Premier bloc"} :{" "}
                                        <strong>
                                            Bloc {activeBlock.chapter ?? "?"} · {activeBlock.title}
                                        </strong>{" "}
                                        ({summary?.completedSteps ?? 0} / {summary?.totalSteps ?? 0} étapes).
                                        Valider une quête ici coche automatiquement le suivi par Dofus.
                                    </>
                                ) : (
                                    <>Le guide Rush Sylvestre n&apos;est pas disponible pour le moment.</>
                                )}
                            </p>
                            <div className="da-hub-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Progression du Rush Sylvestre">
                                <div className="da-hub-fill" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
                            </div>
                            <div className="da-hub-actions">
                                <Link href={rushHref} className="da-btn" data-variant="main">
                                    Reprendre le Rush <ArrowRight className="w-4 h-4" />
                                </Link>
                                <OpenRushOverlayButton guildId={guildId} character={selectedCharacter} className="da-btn">
                                    Ouvrir l&apos;Overlay PiP
                                </OpenRushOverlayButton>
                            </div>
                        </div>
                        <div className="da-hub-rush-side">
                            <span className="da-plank" role="img" aria-label={`${percent} % du Rush validé`}>
                                <i />
                                <b />
                                <span>{percent} %</span>
                            </span>
                            <p className="da-hub-members">
                                {rushActiveMembers} membre{rushActiveMembers > 1 ? "s" : ""} en cours
                            </p>
                        </div>
                    </section>

                    <div className="da-hub-grid">
                        <article className="da-hub-card" data-tour="quetes-suivi-dofus">
                            <div>
                                <div className="da-hub-card-top">
                                    <div className="da-hub-eggs">
                                        {previewDofus.map((dofus) => {
                                            const src = dofusImageSrc(dofus)!;
                                            return (
                                                // eslint-disable-next-line @next/next/no-img-element
                                                <img
                                                    key={dofus.id}
                                                    src={src}
                                                    alt=""
                                                    loading="lazy"
                                                    className="da-hub-egg"
                                                />
                                            );
                                        })}
                                    </div>
                                    <span className="da-plank" data-size="mini" role="img" aria-label={`${obtainedNormalDofus} Dofus obtenus sur ${totalNormalDofus}`}>
                                        <i />
                                        <b />
                                        <span>{obtainedNormalDofus} / {totalNormalDofus}</span>
                                    </span>
                                </div>
                                <h3>Suivi des Dofus</h3>
                                <p>
                                    Chaque Dofus avec double vue : Trame officielle DofusDex et Ordre Rush Sylvestre + entraide membres.
                                </p>
                            </div>
                            <button type="button" className="da-btn" onClick={() => handleTabChange("dofus")}>
                                Ouvrir le suivi des Dofus <ArrowRight className="w-4 h-4" />
                            </button>
                        </article>

                        <article className="da-hub-card" data-tour="quetes-avancement-guilde">
                            <div>
                                <div className="da-hub-card-top">
                                    <span className="da-hub-online">
                                        {onlineMembers} membre{onlineMembers > 1 ? "s" : ""} en ligne
                                    </span>
                                    <span className="da-plank" data-size="mini" role="img" aria-label={`${totalMembers} membres`}>
                                        <i />
                                        <b />
                                        <span>{totalMembers}</span>
                                    </span>
                                </div>
                                <div className="da-hub-avatars flex items-center mb-2.5" aria-hidden="true">
                                    {topMembers.length > 0 ? (
                                        <>
                                            {topMembers.slice(0, 6).map((m, i) => (
                                                <span
                                                    key={m.profileId || i}
                                                    className="da-hub-avatar"
                                                    title={m.pseudo}
                                                >
                                                    <MemberAvatar
                                                        src={m.image}
                                                        name={m.pseudo}
                                                        alt={m.pseudo}
                                                        fallbackClassName="text-caption font-semibold"
                                                    />
                                                </span>
                                            ))}
                                            {totalMembers > 6 && (
                                                <span className="da-hub-avatar">+{totalMembers - 6}</span>
                                            )}
                                        </>
                                    ) : (
                                        <span className="da-hub-avatar"><Users className="w-3.5 h-3.5" /></span>
                                    )}
                                </div>
                                <h3>Avancement de la guilde</h3>
                                <p>
                                    Croise le bloc Rush Sylvestre et les Dofus de chaque membre pour lancer des sorties entraide Discord.
                                </p>
                            </div>
                            <button type="button" className="da-btn" onClick={() => handleTabChange("guilde")}>
                                Voir l&apos;avancement guilde <ArrowRight className="w-4 h-4" />
                            </button>
                        </article>
                    </div>

                    <div className="da-hub-feedback">
                        <QuestFeedbackButton guildId={guildId} sourcePage="hub-dofus" className="da-btn" />
                    </div>
                </div>
            )}

            {activeTab === "dofus" && (
                <div className="flex flex-col gap-5">
                    <div className="da-hub-filter-bar">
                        <div className="da-hub-search">
                            <Search className="da-hub-search-icon" />
                            <input
                                type="text"
                                placeholder="Filtrer les Dofus..."
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="da-hub-input"
                                aria-label="Filtrer les Dofus"
                            />
                        </div>
                        <div className="da-hub-filters" role="group" aria-label="Filtrer par statut">
                            {(["Tous", "Obtenus", "En cours", "À faire"] as const).map((f) => (
                                <button
                                    key={f}
                                    type="button"
                                    aria-pressed={statusFilter === f}
                                    onClick={() => setStatusFilter(f)}
                                    className="da-hub-chip"
                                >
                                    {f}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="da-hub-grid-dofus">
                        {filtered.length === 0 ? (
                            <div className="da-hub-empty">Aucun Dofus ne correspond</div>
                        ) : (
                            filtered.map((dofus) => (
                                <DofusGemCard
                                    key={dofus.id}
                                    dofus={dofus}
                                    guildId={guildId}
                                    selectedCharacter={selectedCharacter}
                                />
                            ))
                        )}
                    </div>
                </div>
            )}

            {activeTab === "guilde" && (
                <GuildDofusOverview
                    stats={guildStats?.stats || []}
                    topMembers={guildStats?.topMembers || []}
                    members={guildStats?.members || []}
                    totalMembers={totalMembers}
                    guildId={guildId}
                    onMemberClick={(profileId, pseudo, avatarUrl, characterName) => handleMemberClick(profileId, pseudo, avatarUrl, characterName)}
                />
            )}

            {selectedMember && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Fiche du membre — ${selectedMember.pseudo}`}
                    className="da-modal-scrim fixed inset-0 z-50 flex items-center justify-center p-4"
                    onClick={() => setSelectedMember(null)}
                >
                    <div
                        className="da-modal w-full max-w-2xl max-h-[85svh]"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="da-modal-head">
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                    <span className="da-hub-dofus-icon">
                                        <MemberAvatar
                                            src={selectedMember.avatarUrl}
                                            name={selectedMember.pseudo}
                                            alt={selectedMember.pseudo}
                                            fallbackClassName="text-base font-semibold"
                                        />
                                    </span>
                                    <div className="min-w-0">
                                        <span className="da-modal-sub">Fiche du membre</span>
                                        <h3 className="da-modal-title truncate">{selectedMember.pseudo}</h3>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setSelectedMember(null)}
                                    className="da-btn"
                                    aria-label="Fermer la fiche du membre"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <div className="da-modal-body flex flex-col gap-5">
                            <div>
                                <p className="da-hub-section-title">Dofus du membre</p>
                                <div className="flex flex-wrap items-center gap-2 mb-3">
                                    <span className="da-modal-sub">
                                        {selectedMember.pseudo} — obtenus d&apos;abord, puis par avancement.
                                    </span>
                                    {memberCharacters.length > 1 && (
                                        <div className="da-hub-filters" role="group" aria-label="Choisir le personnage du membre">
                                            {memberCharacters.map((char) => (
                                                <button
                                                    key={char.name}
                                                    type="button"
                                                    className="da-hub-chip"
                                                    aria-pressed={activeMemberCharacter === char.name}
                                                    onClick={() => handleMemberCharacterChange(char.name)}
                                                    title={char.isMule ? `Mule de ${selectedMember.pseudo}` : "Personnage principal"}
                                                >
                                                    {char.isMule ? char.name : `${char.label} (principal)`}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div className="da-hub-member-grid">
                                    {ficheDofusList.map(({ dofus, isObtained, percent: memberPercent, progressLabel }) => {
                                        const src = dofusImageSrc(dofus);
                                        const statusText = isObtained
                                            ? "Obtenu"
                                            : progressLabel
                                                ? progressLabel
                                                : memberPercent > 0
                                                    ? `${memberPercent}%`
                                                    : "À faire";
                                        return (
                                            <div
                                                key={dofus.slug}
                                                className="da-hub-member-dofus"
                                                data-obtained={isObtained ? "true" : undefined}
                                                data-idle={!isObtained && memberPercent === 0 && !progressLabel ? "true" : undefined}
                                                title={`${dofus.nameShort} — ${statusText}`}
                                            >
                                                {src ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={src} alt="" loading="lazy" />
                                                ) : (
                                                    <DofusIcon name={dofus.nameShort} size={28} isObtained={isObtained} />
                                                )}
                                                <span>{dofus.nameShort}</span>
                                                <span>{statusText}</span>
                                                {!isObtained && memberPercent > 0 && (
                                                    <div className="da-hub-progress w-full">
                                                        <span style={{ width: `${memberPercent}%` }} />
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <p className="da-hub-section-title">Rush Sylvestre</p>
                                {isMemberLoading ? (
                                    <div className="flex items-center justify-center py-6">
                                        <RefreshCw className="w-5 h-5 animate-spin" />
                                    </div>
                                ) : !memberRush || !memberRush.started ? (
                                    <p className="da-modal-sub py-4 text-center">Aucune progression Rush commencée</p>
                                ) : (
                                    <div className="da-hub-guide-row">
                                        <span className="da-hub-dofus-icon">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src="/module-dofus/Dofus_Sylvestre.png" alt="" loading="lazy" />
                                        </span>
                                        <div className="da-hub-guide-meta">
                                            {memberRush.activeBlock ? (
                                                <span className="da-hub-guide-name">
                                                    Bloc {memberRush.activeBlock.chapter ?? "?"} · {memberRush.activeBlock.title}
                                                    {activeMemberCharacter !== "PRINCIPAL" ? ` — ${activeMemberCharacter}` : ""}
                                                </span>
                                            ) : (
                                                <span className="da-hub-guide-name">
                                                    Rush Sylvestre{activeMemberCharacter !== "PRINCIPAL" ? ` — ${activeMemberCharacter}` : ""}
                                                </span>
                                            )}
                                            <span className="da-hub-guide-sub">
                                                {memberRush.completedSteps} / {memberRush.totalSteps} étapes
                                            </span>
                                            <div className="da-hub-progress">
                                                <span style={{ width: `${Math.min(100, Math.max(0, memberRush.percent))}%` }} />
                                            </div>
                                        </div>
                                        <span className="da-hub-guide-count">
                                            {memberRush.percent}%
                                        </span>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
