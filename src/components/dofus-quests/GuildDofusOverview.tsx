"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Search, Users, X } from "lucide-react";
import type { GuildDofusStats, MemberDofusSummary, GuildMemberSummary } from "@/server/actions/dofus-quest-actions";
import { resolveDofusImageUrl } from "@/lib/dofus-image-url";
import {
    buildEntraideCards,
    countActiveDofusMembers,
    type EntraideStepGroup,
} from "@/lib/dofus-entraide";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { DjPostCreateModal } from "@/components/dungeon-finder/DjPostCreateModal";

interface GuildDofusOverviewProps {
    stats: GuildDofusStats[];
    topMembers: MemberDofusSummary[];
    members?: GuildMemberSummary[];
    totalMembers: number;
    guildId?: string;
    onMemberClick?: (profileId: string, pseudo: string, avatarUrl?: string) => void;
}

/**
 * Avancement guilde L6 — « Entraide Dofus » en DA Gouache Wakfu.
 *
 * Différence volontaire avec le guide Rush : on ne réaffiche pas la progression
 * des blocs Rush. Ici on répond à « qui est bloqué où, et qui peut l'aider ? » :
 *   · membres (Dofus obtenus) sélectionnables ;
 *   · grille des Dofus avec le nombre de membres en cours et l'étape la plus bloquante ;
 *   · tiroir par Dofus groupant les membres par quête en cours, avec création de sortie.
 */
export function GuildDofusOverview({
    stats,
    topMembers,
    members = [],
    totalMembers,
    guildId,
    onMemberClick,
}: GuildDofusOverviewProps) {
    const [memberQuery, setMemberQuery] = useState("");
    const [search, setSearch] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("Tous");
    const [selectedDofusId, setSelectedDofusId] = useState<string | null>(null);
    const [drawerSearch, setDrawerSearch] = useState("");
    const [djModal, setDjModal] = useState<{ open: boolean; questName?: string }>({ open: false });

    const cards = useMemo(() => buildEntraideCards(stats as any), [stats]);
    const activeMembersCount = useMemo(() => countActiveDofusMembers(cards), [cards]);

    const categories = useMemo(() => {
        const set = new Set<string>(["Tous"]);
        for (const stat of cards) if (stat.filterCategory) set.add(stat.filterCategory);
        return [...set];
    }, [cards]);

    const filteredCards = useMemo(() => {
        const query = search.trim().toLowerCase();
        return cards.filter((card) => {
            if (categoryFilter !== "Tous" && card.filterCategory !== categoryFilter) return false;
            if (!query) return true;
            return (
                card.name.toLowerCase().includes(query) ||
                card.nameShort.toLowerCase().includes(query) ||
                card.slug.toLowerCase().includes(query)
            );
        });
    }, [cards, search, categoryFilter]);

    const allMembers = useMemo(() => {
        const source = members.length > 0
            ? members
            : topMembers.map((m) => ({
                  profileId: m.profileId,
                  pseudo: m.pseudo,
                  image: m.image,
                  dofusObtained: m.dofusObtained,
                  dofusTotal: m.dofusTotal,
              }));
        return [...source].sort(
            (a, b) => b.dofusObtained - a.dofusObtained || a.pseudo.localeCompare(b.pseudo, "fr")
        );
    }, [members, topMembers]);

    const filteredMembers = useMemo(() => {
        const query = memberQuery.trim().toLowerCase();
        if (!query) return allMembers.slice(0, 40);
        return allMembers.filter((m) => m.pseudo.toLowerCase().includes(query)).slice(0, 40);
    }, [allMembers, memberQuery]);

    const selectedCard = cards.find((card) => card.dofusId === selectedDofusId) ?? null;

    useEffect(() => {
        if (!selectedCard) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setSelectedDofusId(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [selectedCard]);

    const drawerMatchesQuery = (name: string) => {
        const query = drawerSearch.trim().toLowerCase();
        return !query || name.toLowerCase().includes(query);
    };

    const drawerGroups: EntraideStepGroup[] = selectedCard
        ? selectedCard.stepGroups
              .map((group) => ({
                  ...group,
                  members: group.members.filter((m) => drawerMatchesQuery(m.pseudo) || drawerMatchesQuery(group.step)),
              }))
              .filter((group) => group.members.length > 0 || drawerMatchesQuery(group.step))
        : [];
    const obtainedInDrawer = selectedCard
        ? selectedCard.obtainedMembers.filter((m) => drawerMatchesQuery(m.pseudo))
        : [];

    const openSortie = (step?: string) => {
        setDjModal({ open: true, questName: step && step !== "Étape non précisée" ? step : undefined });
    };

    const openMember = (profileId: string, pseudo: string, avatar?: string) => {
        setSelectedDofusId(null);
        onMemberClick?.(profileId, pseudo, avatar);
    };

    return (
        <div className="flex flex-col gap-5">
            <div className="da-guild-summary">
                <div className="da-guild-kpi">
                    <span className="da-guild-kpi-value">{cards.length}</span>
                    <span className="da-guild-kpi-label">Dofus suivis</span>
                </div>
                <div className="da-guild-kpi">
                    <span className="da-guild-kpi-value">{totalMembers}</span>
                    <span className="da-guild-kpi-label">Membres actifs</span>
                </div>
                <div className="da-guild-kpi">
                    <span className="da-guild-kpi-value">{activeMembersCount}</span>
                    <span className="da-guild-kpi-label">Membres engagés</span>
                </div>
                <div className="da-guild-kpi">
                    <span className="da-guild-kpi-value">
                        {cards.reduce((sum, card) => sum + card.inProgressCount, 0)}
                    </span>
                    <span className="da-guild-kpi-label">Dofus en cours</span>
                </div>
            </div>

            <div className="da-guild-layout">
                <aside className="da-guild-panel">
                    <h2 className="da-hub-section-title">Membres · Dofus obtenus</h2>
                    <div className="da-hub-search da-guild-search">
                        <Search className="da-hub-search-icon" />
                        <input
                            type="text"
                            value={memberQuery}
                            onChange={(e) => setMemberQuery(e.target.value)}
                            placeholder="Chercher un membre..."
                            aria-label="Chercher un membre"
                            className="da-hub-input"
                        />
                    </div>
                    <div className="da-guild-member-list">
                        {filteredMembers.length === 0 ? (
                            <p className="da-guild-empty">Aucun membre trouvé.</p>
                        ) : (
                            filteredMembers.map((member, index) => (
                                <button
                                    key={member.profileId}
                                    type="button"
                                    className="da-guild-member"
                                    onClick={() => openMember(member.profileId, member.pseudo, member.image ?? undefined)}
                                    title={`${member.pseudo} — ${member.dofusObtained}/${member.dofusTotal} Dofus obtenus`}
                                >
                                    <span className="da-guild-rank">{index + 1}</span>
                                    <span className="da-hub-avatar da-guild-avatar">
                                        <MemberAvatar
                                            src={member.image}
                                            name={member.pseudo}
                                            alt={member.pseudo}
                                            fallbackClassName="text-caption font-semibold"
                                        />
                                    </span>
                                    <span className="da-guild-member-meta">
                                        <span className="da-guild-member-name">{member.pseudo}</span>
                                        <span className="da-guild-member-sub">
                                            {member.dofusObtained} / {member.dofusTotal} Dofus
                                        </span>
                                    </span>
                                    <span className="da-coord">{member.dofusObtained}</span>
                                </button>
                            ))
                        )}
                    </div>
                </aside>

                <section className="da-guild-panel">
                    <div className="da-guild-head">
                        <div>
                            <h2 className="da-hub-section-title">Entraide par Dofus</h2>
                            <p className="da-guild-hint">
                                Clique un Dofus pour voir les membres bloqués par étape et créer une sortie.
                            </p>
                        </div>
                        <div className="da-hub-filter-bar da-guild-filters">
                            <div className="da-hub-search">
                                <Search className="da-hub-search-icon" />
                                <input
                                    type="text"
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder="Filtrer un Dofus..."
                                    aria-label="Filtrer les Dofus"
                                    className="da-hub-input"
                                />
                            </div>
                            {categories.length > 2 && (
                                <div className="da-hub-filters" role="group" aria-label="Filtrer par catégorie">
                                    {categories.map((cat) => (
                                        <button
                                            key={cat}
                                            type="button"
                                            className="da-hub-chip"
                                            aria-pressed={categoryFilter === cat}
                                            onClick={() => setCategoryFilter(cat)}
                                        >
                                            {cat}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="da-guild-cards">
                        {filteredCards.length === 0 ? (
                            <p className="da-hub-empty">Aucun Dofus ne correspond.</p>
                        ) : (
                            filteredCards.map((card) => {
                                const img = resolveDofusImageUrl(card.slug, card.imageUrl, card.name);
                                return (
                                    <button
                                        key={card.dofusId}
                                        type="button"
                                        className="da-guild-card"
                                        onClick={() => {
                                            setSelectedDofusId(card.dofusId);
                                            setDrawerSearch("");
                                        }}
                                    >
                                        <div className="da-guild-card-top">
                                            <span className="da-hub-dofus-icon">
                                                {img ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img src={img.replace(/^\/public/, "")} alt="" loading="lazy" />
                                                ) : (
                                                    <CheckCircle2 className="w-4 h-4" />
                                                )}
                                            </span>
                                            <span className="da-guild-card-name">{card.nameShort}</span>
                                            <span
                                                className="da-plank shrink-0"
                                                data-size="mini"
                                                role="img"
                                                aria-label={`${card.obtainedCount} membres sur ${card.totalMembers} possèdent ${card.nameShort}`}
                                            >
                                                <i />
                                                <b />
                                                <span>{card.obtainedCount}/{card.totalMembers}</span>
                                            </span>
                                        </div>
                                        <div className="da-hub-progress">
                                            <span style={{ width: `${Math.min(100, Math.max(0, card.obtainedPercent))}%` }} />
                                        </div>
                                        <div className="da-guild-card-foot">
                                            <span>{card.obtainedPercent}% guilde</span>
                                            {card.inProgressCount > 0 ? (
                                                <span className="da-guild-card-progress">
                                                    {card.inProgressCount} en cours
                                                    {card.topStep && card.topStep.step !== "Étape non précisée"
                                                        ? ` · ${card.topStep.step} (${card.topStep.members.length})`
                                                        : ""}
                                                </span>
                                            ) : (
                                                <span>—</span>
                                            )}
                                        </div>
                                    </button>
                                );
                            })
                        )}
                    </div>
                </section>
            </div>

            {selectedCard && (
                <div
                    className="da-guild-drawer-bg"
                    onClick={() => setSelectedDofusId(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label={`Entraide ${selectedCard.name}`}
                        className="da-guild-drawer"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="da-guild-drawer-head">
                            <div className="min-w-0">
                                <p className="da-hub-eyebrow">Entraide Guilde · Par étape</p>
                                <h2 className="da-fiche-title">{selectedCard.name}</h2>
                                <p className="da-guild-hint">
                                    {selectedCard.obtainedCount}/{selectedCard.totalMembers} possèdent ·{" "}
                                    {selectedCard.inProgressCount} en cours
                                </p>
                            </div>
                            <button
                                type="button"
                                className="da-btn"
                                onClick={() => setSelectedDofusId(null)}
                                aria-label="Fermer le tiroir"
                            >
                                <X className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="da-hub-search">
                            <Search className="da-hub-search-icon" />
                            <input
                                type="text"
                                value={drawerSearch}
                                onChange={(e) => setDrawerSearch(e.target.value)}
                                placeholder="Filtrer par membre ou étape..."
                                aria-label="Filtrer le tiroir"
                                className="da-hub-input"
                            />
                        </div>

                        <div className="da-guild-drawer-body">
                            <p className="da-hub-section-title">En cours d&apos;obtention</p>
                            {drawerGroups.length === 0 ? (
                                <p className="da-guild-empty">Aucun membre en cours sur ce Dofus.</p>
                            ) : (
                                drawerGroups.map((group) => (
                                    <div key={group.step} className="da-guild-step">
                                        <div className="da-guild-step-head">
                                            <span className="da-guild-step-title">{group.step}</span>
                                            <span className="da-coord">{group.members.length}</span>
                                        </div>
                                        {group.members.map((member) => (
                                            <button
                                                key={member.profileId}
                                                type="button"
                                                className="da-guild-step-member"
                                                onClick={() => openMember(member.profileId, member.pseudo, member.image ?? undefined)}
                                            >
                                                <span className="da-hub-avatar da-guild-avatar">
                                                    <MemberAvatar
                                                        src={member.image}
                                                        name={member.pseudo}
                                                        alt={member.pseudo}
                                                        fallbackClassName="text-caption font-semibold"
                                                    />
                                                </span>
                                                <span className="da-guild-member-name">{member.pseudo}</span>
                                                <span className="da-guild-guide-count">{member.percent}%</span>
                                            </button>
                                        ))}
                                        <button
                                            type="button"
                                            className="da-btn da-guild-step-cta"
                                            onClick={() => openSortie(group.step)}
                                        >
                                            Proposer une sortie
                                        </button>
                                    </div>
                                ))
                            )}

                            <p className="da-hub-section-title">Possèdent le Dofus</p>
                            {obtainedInDrawer.length === 0 ? (
                                <p className="da-guild-empty">Personne ne l&apos;a encore obtenu.</p>
                            ) : (
                                <div className="da-guild-obtained">
                                    {obtainedInDrawer.map((member) => (
                                        <button
                                            key={member.profileId}
                                            type="button"
                                            className="da-guild-obtained-chip"
                                            onClick={() => openMember(member.profileId, member.pseudo, member.image ?? undefined)}
                                        >
                                            <CheckCircle2 className="w-3 h-3" />
                                            {member.pseudo}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            className="da-btn"
                            data-variant="main"
                            onClick={() => openSortie(selectedCard.topStep?.step)}
                        >
                            <Users className="w-4 h-4" />
                            Créer une sortie entraide Discord
                        </button>
                    </div>
                </div>
            )}

            {guildId && (
                <DjPostCreateModal
                    guildId={guildId}
                    isOpen={djModal.open}
                    initialQuestName={djModal.questName}
                    onClose={() => setDjModal({ open: false })}
                    onCreated={() => setDjModal({ open: false })}
                />
            )}
        </div>
    );
}
