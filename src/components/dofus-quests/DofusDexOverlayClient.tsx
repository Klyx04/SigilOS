"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import {
    BookmarkCheck,
    ChevronDown,
    ChevronRight,
    Flag,
    Lock,
    Search,
    Users,
    X,
} from "lucide-react";
import { getDofusListWithProgress, toggleQuestStatus } from "@/server/actions/dofus-quest-actions";
import { buildDofusdexOverlayPayload } from "@/server/actions/dofus-quest-extras-actions";
import {
    buildQuestTree,
    filterTreeEntries,
    isAchievement,
    isDofusLink,
    isPlayableQuest,
    nodeProgress,
    questProgress,
    type QuestTreeEntry,
} from "@/lib/dofus-quest-tree";
import {
    cascadeBlockedDependents,
    evaluateQuestPrereqs,
    findNextActionableQuest,
    type DofusPrereqEvaluation,
    type DofusPrereqRef,
} from "@/lib/dofus-prereq";
import { useOverlayToast } from "@/components/rush/overlay-toast";
import { DaThemeProvider } from "@/components/da/da-theme";
import { getClass } from "@/lib/dofus-assets";
import { DofusBossModal } from "@/components/dofus-quests/DofusBossModal";
import { NpcBadge } from "@/components/dofus-quests/rush/NpcBadge";
import { DofusEntryMembersModal } from "@/components/dofus-quests/DofusEntryMembersModal";
import type { DofusFicheDungeon, DofusFicheEntry, DofusFicheObjective, DofusFicheStatus } from "@/lib/dofus-fiche";
import { useDofusdexOverlayStore, type DofusdexOverlayPayload } from "@/store/dofusdex-overlay-store";

type TreeEntry = DofusFicheEntry & QuestTreeEntry;
type FicheTree = ReturnType<typeof buildQuestTree<TreeEntry>>;

const DUNGEON_QUEST_ICON = "/assets/dofus-ui/pictos/combat-plusieurs.png";
const PARTY_QUEST_ICON = "/assets/dofus-ui/pictos/plusieurs-personnes.png";
const OVERLAY_DA_THEME = { theme: "dark", block: "emeraude" } as const;

const overlayEntryDomId = (id: string) => `dofus-overlay-entry-${id}`;

export function DofusDexOverlayClient({
    payload: initialPayload,
    portalContainer,
    onClose,
}: {
    payload: DofusdexOverlayPayload;
    portalContainer?: HTMLElement | null;
    onClose?: () => void;
}) {
    const toast = useOverlayToast();
    const [, startTransition] = useTransition();
    const [payload, setPayload] = useState<DofusdexOverlayPayload>(initialPayload);
    const [statuses, setStatuses] = useState<Map<string, DofusFicheStatus>>(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of initialPayload.chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        for (const entry of initialPayload.externalEntries) map.set(entry.id, entry.status);
        return map;
    });
    const [searchQuery, setSearchQuery] = useState("");
    const [hideDone, setHideDone] = useState(false);
    const [blockOverrides, setBlockOverrides] = useState<Record<string, boolean>>({});
    const [bossModal, setBossModal] = useState<{ dungeons: DofusFicheDungeon[]; initialIndex: number } | null>(null);
    const [membersModal, setMembersModal] = useState<{ id: string; name: string } | null>(null);
    const [focusedEntryId, setFocusedEntryId] = useState<string | null>(null);
    const [dofusOptions, setDofusOptions] = useState<
        Array<{ slug: string; name: string; imageUrl: string | null; isObtained: boolean }>
    >([
        {
            slug: initialPayload.dofus.slug,
            name: initialPayload.dofus.name,
            imageUrl: initialPayload.dofus.imageUrl,
            isObtained: false,
        },
    ]);
    const [switchingDofus, setSwitchingDofus] = useState(false);
    const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        setPayload(initialPayload);
    }, [initialPayload]);

    useEffect(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of payload.chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        for (const entry of payload.externalEntries) map.set(entry.id, entry.status);
        setStatuses(map);
    }, [payload]);

    useEffect(() => {
        let cancelled = false;
        void getDofusListWithProgress(initialPayload.guildId, initialPayload.character)
            .then((res) => {
                if (cancelled || !res.success || !res.data) return;
                setDofusOptions(
                    res.data.map((item) => ({
                        slug: item.slug,
                        name: item.name,
                        imageUrl: item.imageUrl,
                        isObtained: item.isObtained,
                    })),
                );
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [initialPayload.guildId, initialPayload.character]);

    const handleDofusChange = (slug: string) => {
        if (!slug || slug === payload.dofus.slug || switchingDofus) return;
        setSwitchingDofus(true);
        void buildDofusdexOverlayPayload({
            guildId: payload.guildId,
            dofusSlug: slug,
            character: payload.character,
        })
            .then((res) => {
                if (!res.success || !res.data) {
                    toast.error(res.error || "Dofus indisponible");
                    return;
                }
                const nextPayload = { ...(res.data as DofusdexOverlayPayload), pinned: payload.pinned };
                setPayload(nextPayload);
                setSearchQuery("");
                setHideDone(false);
                setBlockOverrides({});
                setBossModal(null);
                setMembersModal(null);
                setFocusedEntryId(null);
                useDofusdexOverlayStore.getState().sync(nextPayload);
            })
            .catch(() => toast.error("Dofus indisponible"))
            .finally(() => setSwitchingDofus(false));
    };

    useEffect(
        () => () => {
            if (focusTimer.current) clearTimeout(focusTimer.current);
        },
        [],
    );

    const chainsWithStatus = useMemo(
        () =>
            payload.chains.map((chain) => ({
                ...chain,
                entries: chain.entries.map((entry) => ({
                    ...entry,
                    status: statuses.get(entry.id) ?? entry.status,
                })) as TreeEntry[],
            })),
        [payload.chains, statuses],
    );

    const externalWithStatus = useMemo(
        () =>
            payload.externalEntries.map((entry) => ({
                ...entry,
                status: statuses.get(entry.id) ?? entry.status,
            })) as TreeEntry[],
        [payload.externalEntries, statuses],
    );

    const allEntries = useMemo(() => {
        const list: TreeEntry[] = [];
        for (const chain of chainsWithStatus) list.push(...chain.entries);
        list.push(...externalWithStatus);
        return list;
    }, [chainsWithStatus, externalWithStatus]);

    const entryById = useMemo(() => new Map(allEntries.map((entry) => [entry.id, entry] as const)), [allEntries]);
    const chainIdByEntryId = useMemo(() => {
        const map = new Map<string, string>();
        for (const chain of payload.chains) for (const entry of chain.entries) map.set(entry.id, chain.id);
        for (const entry of payload.externalEntries) map.set(entry.id, "external-prereqs");
        return map;
    }, [payload.chains, payload.externalEntries]);

    const questIdByEntryId = useMemo(() => {
        const map = new Map<string, number>();
        for (const entry of allEntries) {
            if (typeof entry.questDbId === "number") map.set(entry.id, entry.questDbId);
        }
        return map;
    }, [allEntries]);

    const completedIds = useMemo(() => {
        const set = new Set<string>();
        for (const [id, status] of statuses.entries()) if (status === "COMPLETED") set.add(id);
        return set;
    }, [statuses]);

    const inProgressIds = useMemo(() => {
        const set = new Set<string>();
        for (const [id, status] of statuses.entries()) if (status === "IN_PROGRESS") set.add(id);
        return set;
    }, [statuses]);

    const completedQuestIds = useMemo(() => {
        const set = new Set<number>();
        for (const entry of allEntries) {
            if (completedIds.has(entry.id) && typeof entry.questDbId === "number") set.add(entry.questDbId);
        }
        return set;
    }, [allEntries, completedIds]);

    const ruleByEntryId = useMemo(() => {
        const map = new Map(allEntries.map((entry) => [entry.id, entry.questPrereqs] as const));
        return map;
    }, [allEntries]);

    const evaluationByEntryId = useMemo(() => {
        const map = new Map<string, DofusPrereqEvaluation>();
        for (const entry of allEntries) {
            if (isAchievement(entry) || entry.isNpc || entry.isDofusLink) continue;
            map.set(entry.id, evaluateQuestPrereqs(entry.questPrereqs, completedIds, entry.id, completedQuestIds));
        }
        return map;
    }, [allEntries, completedIds, completedQuestIds]);

    const baseTrees = useMemo(
        () => chainsWithStatus.map((chain) => ({ chain, tree: buildQuestTree(chain.entries) })),
        [chainsWithStatus],
    );
    const orderedQuests = useMemo(() => baseTrees.flatMap(({ tree }) => tree.quests), [baseTrees]);
    const externalTree = useMemo(() => buildQuestTree(externalWithStatus), [externalWithStatus]);
    const actionableQuests = useMemo(
        () => [...orderedQuests, ...externalTree.quests],
        [orderedQuests, externalTree],
    );
    const nextActionable = useMemo(
        () => findNextActionableQuest(actionableQuests, completedIds, ruleByEntryId, completedQuestIds),
        [actionableQuests, completedIds, ruleByEntryId, completedQuestIds],
    );
    const bookmarkedQuest = useMemo(
        () => actionableQuests.find((quest) => statuses.get(quest.id) === "IN_PROGRESS") ?? null,
        [actionableQuests, statuses],
    );
    const completedPlayableCount = useMemo(
        () => orderedQuests.filter((quest) => completedIds.has(quest.id)).length,
        [orderedQuests, completedIds],
    );
    const totalPlayableCount = orderedQuests.length;
    const progressPercent = totalPlayableCount > 0 ? Math.round((completedPlayableCount / totalPlayableCount) * 100) : 0;
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const searchActive = normalizedQuery.length > 0;

    const focusEntry = useCallback(
        (entryId: string) => {
            const ownerDoc = portalContainer?.ownerDocument ?? document;
            const el = ownerDoc.getElementById(overlayEntryDomId(entryId));
            if (!el) return false;
            let ancestor: HTMLElement | null = el.parentElement;
            while (ancestor) {
                if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
                ancestor = ancestor.parentElement;
            }
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            setFocusedEntryId(entryId);
            if (focusTimer.current) clearTimeout(focusTimer.current);
            focusTimer.current = setTimeout(() => setFocusedEntryId(null), 2400);
            return true;
        },
        [portalContainer],
    );

    const openAncestors = useCallback(
        (entryId: string) => {
            const toOpen: string[] = [];
            let current = entryById.get(entryId)?.parentEntryId ?? null;
            let guard = 0;
            while (current && guard < 32) {
                const parent = entryById.get(current);
                if (parent && isAchievement(parent)) toOpen.push(parent.id);
                current = parent?.parentEntryId ?? null;
                guard++;
            }
            if (toOpen.length === 0) return;
            setBlockOverrides((prev) => {
                const next = { ...prev };
                for (const id of toOpen) next[id] = true;
                return next;
            });
        },
        [entryById],
    );

    const goToPrereq = useCallback(
        (ref: DofusPrereqRef) => {
            const targetId = ref.entryId;
            if (!targetId || !entryById.has(targetId)) {
                if (ref.noobsUrl) window.open(ref.noobsUrl, "_blank", "noopener,noreferrer");
                return;
            }
            openAncestors(targetId);
            const attempt = (retry: boolean) => {
                if (focusEntry(targetId)) return;
                if (retry) {
                    setSearchQuery("");
                    setHideDone(false);
                    window.setTimeout(() => attempt(false), 60);
                }
            };
            attempt(true);
        },
        [entryById, focusEntry, openAncestors],
    );

    const handleToggle = (entry: TreeEntry) => {
        if (isAchievement(entry) || entry.isDofusLink || entry.isNpc) return;
        const current = statuses.get(entry.id) ?? entry.status;
        const prevStatuses = statuses;

        if (current === "COMPLETED") {
            const nextStatuses = new Map(statuses);
            nextStatuses.set(entry.id, "NOT_STARTED");
            const removed = cascadeBlockedDependents(
                allEntries
                    .filter((candidate) => isPlayableQuest(candidate))
                    .map((candidate) => ({ entryId: candidate.id, prereqs: candidate.questPrereqs })),
                completedIds,
                entry.id,
                inProgressIds,
                questIdByEntryId,
            ).filter((id) => id !== entry.id);
            for (const id of removed) nextStatuses.set(id, "NOT_STARTED");
            setStatuses(nextStatuses);
            startTransition(async () => {
                const res = await toggleQuestStatus(payload.guildId, entry.id, "NOT_STARTED", payload.character);
                if (!res.success) {
                    setStatuses(prevStatuses);
                    toast.error(res.error || "Erreur de mise à jour");
                } else if (removed.length > 0) {
                    toast.info(`${removed.length} quête(s) dépendante(s) décochée(s)`);
                }
            });
            return;
        }

        const evaluation = evaluationByEntryId.get(entry.id);
        if (evaluation?.blocked) {
            const labels = [
                ...evaluation.missingAnd.map((ref) => ref.name),
                ...evaluation.missingOr.map((group) => group.map((ref) => ref.name).join(" ou ")),
            ];
            toast.error(`Prérequis non validés : ${labels.slice(0, 4).join(", ")}`);
            return;
        }

        const nextStatuses = new Map(statuses);
        nextStatuses.set(entry.id, "COMPLETED");
        setStatuses(nextStatuses);

        const nextCompleted = new Set(completedIds);
        nextCompleted.add(entry.id);
        let milestoneTitle: string | null = null;
        for (const { tree } of baseTrees) {
            const walk = (candidate: TreeEntry) => {
                if (isAchievement(candidate)) {
                    const before = nodeProgress(tree, candidate, completedIds);
                    const after = nodeProgress(tree, candidate, nextCompleted);
                    if (after.total > 0 && after.completed === after.total && before.completed < before.total) {
                        milestoneTitle = candidate.name;
                    }
                    for (const child of tree.childrenByParent.get(candidate.id) ?? []) walk(child);
                }
            };
            for (const root of tree.roots) walk(root);
        }
        if (!milestoneTitle && orderedQuests.length > 0 && orderedQuests.every((quest) => nextCompleted.has(quest.id))) {
            milestoneTitle = "Dofus terminé";
        }

        startTransition(async () => {
            const res = await toggleQuestStatus(payload.guildId, entry.id, "COMPLETED", payload.character);
            if (!res.success) {
                setStatuses(prevStatuses);
                toast.error(res.error || "Erreur de mise à jour");
            } else if (milestoneTitle) {
                toast.success(`Jalon validé : ${milestoneTitle}`);
            }
        });
    };

    const handleBookmark = (entry: TreeEntry) => {
        if (isAchievement(entry) || entry.isDofusLink || entry.isNpc) return;
        const current = statuses.get(entry.id) ?? entry.status;
        if (current === "COMPLETED") {
            toast.info("Cette quête est déjà validée.");
            return;
        }
        if (evaluationByEntryId.get(entry.id)?.blocked && current !== "IN_PROGRESS") {
            toast.warning("Prérequis non terminés — impossible de poser un repère.");
            return;
        }
        const nextStatus: DofusFicheStatus = current === "IN_PROGRESS" ? "NOT_STARTED" : "IN_PROGRESS";
        const prevStatuses = statuses;
        const nextStatuses = new Map(statuses);
        if (nextStatus === "IN_PROGRESS") {
            const chainId = chainIdByEntryId.get(entry.id);
            if (chainId) {
                for (const [id, status] of nextStatuses) {
                    if (status === "IN_PROGRESS" && id !== entry.id && chainIdByEntryId.get(id) === chainId) {
                        nextStatuses.set(id, "NOT_STARTED");
                    }
                }
            }
        }
        nextStatuses.set(entry.id, nextStatus);
        setStatuses(nextStatuses);
        startTransition(async () => {
            const res = await toggleQuestStatus(payload.guildId, entry.id, nextStatus, payload.character);
            if (!res.success) {
                setStatuses(prevStatuses);
                toast.error(res.error || "Erreur de mise à jour");
            }
        });
    };

    const matchesSearch = useCallback(
        (entry: TreeEntry) => {
            if (!searchActive) return true;
            const haystack = [
                entry.name,
                ...entry.dungeons.map((dungeon) => dungeon.name),
                ...entry.questPrereqs.and.map((ref) => ref.name),
                ...entry.questPrereqs.or.flat().map((ref) => ref.name),
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(normalizedQuery);
        },
        [normalizedQuery, searchActive],
    );

    const openMembers = (entry: { id: string; name: string }) => {
        setMembersModal(entry);
    };

    const renderObjective = (objective: DofusFicheObjective) => (
        <li key={objective.key} className="da-overlay-objective">
            <span className="da-fiche-kicker">Objectif</span>
            <span>{objective.name}</span>
            {objective.isDungeonQuest && (
                <span className="da-fiche-flag" title="Quête de donjon">
                    <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                </span>
            )}
            {objective.isPartyQuest && (
                <span className="da-fiche-flag" title="Quête de groupe">
                    <img src={PARTY_QUEST_ICON} alt="" loading="lazy" />
                </span>
            )}
        </li>
    );

    const renderCommunityBubbles = (entry: TreeEntry) => {
        const members = payload.community[entry.id];
        if (!members || members.length === 0) return null;
        const shown = members.slice(0, 3);
        return (
            <button
                type="button"
                className="da-overlay-members"
                onClick={(event) => {
                    event.stopPropagation();
                    openMembers({ id: entry.id, name: entry.name });
                }}
                title={`${members.length} membre${members.length > 1 ? "s" : ""} sur cette quête`}
                aria-label={`Voir les ${members.length} membre${members.length > 1 ? "s" : ""} sur ${entry.name}`}
            >
                {shown.map((member) => {
                    const dofusClass = getClass(member.classe ?? "");
                    return (
                        <span
                            key={member.profileId}
                            className="da-overlay-member-dot"
                            title={`${member.pseudo}${dofusClass ? ` · ${dofusClass.name}` : ""}`}
                        >
                            {dofusClass ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={dofusClass.icon} alt="" loading="lazy" />
                            ) : member.avatarUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={member.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                            ) : (
                                <span aria-hidden="true">{member.pseudo.slice(0, 1).toUpperCase()}</span>
                            )}
                        </span>
                    );
                })}
                {members.length > 3 && <span className="da-overlay-member-more">+{members.length - 3}</span>}
            </button>
        );
    };

    const renderRow = (
        entry: TreeEntry,
        tree: FicheTree,
        progressTree: FicheTree,
        depth: number,
    ): ReactNode => {
        if (isDofusLink(entry)) {
            const href = entry.dofusTargetSlug
                ? `/dashboard/${payload.guildId}/quetes-dofus/${entry.dofusTargetSlug}${payload.character !== "PRINCIPAL" ? `?character=${encodeURIComponent(payload.character)}` : ""}`
                : null;
            return (
                <div key={entry.id} id={overlayEntryDomId(entry.id)} className="da-overlay-link-row">
                    <span className="da-fiche-kicker">Dofus requis</span>
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    {href && (
                        <Link href={href} className="da-fiche-link da-fiche-voir">
                            VOIR
                        </Link>
                    )}
                </div>
            );
        }
        if (entry.isNpc) {
            return (
                <div key={entry.id} id={overlayEntryDomId(entry.id)} className="da-overlay-link-row">
                    <span className="da-fiche-kicker">PNJ</span>
                    {entry.npcId ? <NpcBadge npcId={entry.npcId} name={entry.name} size="sm" bare /> : null}
                    <span className="truncate">{entry.name}</span>
                </div>
            );
        }
        if (isAchievement(entry)) {
            const children = tree.childrenByParent.get(entry.id) ?? [];
            const progress = nodeProgress(progressTree, entry, completedIds);
            const done = progress.total > 0 && progress.completed === progress.total;
            const forcedOpen = searchActive;
            const blockOpen = forcedOpen ? true : entry.id in blockOverrides ? blockOverrides[entry.id] : !done;
            return (
                <div
                    key={entry.id}
                    id={overlayEntryDomId(entry.id)}
                    className="da-overlay-block"
                    data-focused={focusedEntryId === entry.id ? "true" : undefined}
                >
                    <div className="da-overlay-block-head" data-done={done ? "true" : undefined}>
                        <button
                            type="button"
                            className="da-overlay-block-toggle"
                            onClick={() => setBlockOverrides((prev) => ({ ...prev, [entry.id]: !blockOpen }))}
                            aria-expanded={blockOpen}
                            aria-label={blockOpen ? `Replier ${entry.name}` : `Déplier ${entry.name}`}
                        >
                            {blockOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span className="da-overlay-star" aria-hidden="true">{done ? "✓" : "★"}</span>
                            {entry.iconUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-ach-icon" />
                            )}
                            <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                        </button>
                        <span className="da-coord da-fiche-count">
                            {progress.completed}/{progress.total}
                        </span>
                        <button
                            type="button"
                            className="da-fiche-icon-btn"
                            onClick={() => openMembers({ id: entry.id, name: entry.name })}
                            title="Voir les membres du jalon"
                            aria-label={`Voir les membres du jalon ${entry.name}`}
                        >
                            <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                    </div>
                    {progress.total > 0 && (
                        <div className="da-fiche-mini-track" aria-hidden="true">
                            <span style={{ width: `${progress.percent}%` }} />
                        </div>
                    )}
                    {blockOpen && (
                        <div className="da-overlay-block-body">
                            {entry.hideObjectives && entry.objectives.length > 0 ? (
                                <details className="da-fiche-more">
                                    <summary>Objectifs masqués dans le DofusDex ({entry.objectives.length})</summary>
                                    <ul className="da-overlay-objectives">{entry.objectives.map(renderObjective)}</ul>
                                </details>
                            ) : null}
                            {children.map((child) => renderRow(child, tree, progressTree, depth + 1))}
                            {!entry.hideObjectives &&
                                entry.objectives.map((objective) => renderObjective(objective))}
                        </div>
                    )}
                </div>
            );
        }

        const done = entry.status === "COMPLETED";
        const here = entry.status === "IN_PROGRESS";
        const evaluation = evaluationByEntryId.get(entry.id);
        const blocked = !done && evaluation?.blocked === true;
        const state = done ? "done" : blocked ? "locked" : here ? "next" : "todo";
        return (
            <div
                key={entry.id}
                id={overlayEntryDomId(entry.id)}
                className="da-row"
                data-state={state}
                data-here={here ? "true" : undefined}
                data-kind="quest"
                data-focused={focusedEntryId === entry.id ? "true" : undefined}
                data-depth={depth}
            >
                {blocked ? (
                    <span className="da-node da-fiche-lock-node" title="Verrouillée — prérequis manquants" aria-label="Verrouillée">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                ) : (
                    <button
                        type="button"
                        className="da-node da-fiche-node"
                        onClick={() => handleToggle(entry)}
                        aria-label={done ? `Dévalider ${entry.name}` : `Valider ${entry.name}`}
                        title={done ? "Validée — cliquer pour annuler" : "Marquer comme validée"}
                    >
                        {done ? "✓" : ""}
                    </button>
                )}
                <div className="da-card da-fiche-card da-fiche-quest-card">
                    <div className="da-fiche-row-head">
                        <div className="da-fiche-row-title min-w-0">
                            {entry.iconUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                            )}
                            {entry.dplnUrl ? (
                                <h3 className="da-qtitle">
                                    <a
                                        href={entry.dplnUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="da-qtitle-link"
                                        title="Ouvrir la quête sur DofusPourLesNoobs"
                                    >
                                        {entry.name}
                                    </a>
                                </h3>
                            ) : (
                                <h3 className="da-qtitle">{entry.name}</h3>
                            )}
                        </div>
                        <div className="da-chips da-fiche-links">
                            {entry.dungeons.map((dungeon, index) => (
                                <button
                                    key={dungeon.key}
                                    type="button"
                                    className="da-fiche-flag da-fiche-flag-link"
                                    onClick={() => setBossModal({ dungeons: entry.dungeons, initialIndex: index })}
                                    title={`Quête de donjon — ouvrir la fiche de ${dungeon.bossName || dungeon.name}`}
                                    aria-label={`Ouvrir la fiche de ${dungeon.bossName || dungeon.name}`}
                                >
                                    {dungeon.imageUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={dungeon.imageUrl} alt="" loading="lazy" className="da-fiche-boss-icon" />
                                    ) : (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                                    )}
                                </button>
                            ))}
                            {entry.isDungeonQuest && entry.dungeons.length === 0 && (
                                <span className="da-fiche-flag" title="Quête de donjon">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                                </span>
                            )}
                            {entry.isPartyQuest && (
                                <span className="da-fiche-flag" title="Quête de groupe">
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={PARTY_QUEST_ICON} alt="" loading="lazy" />
                                </span>
                            )}
                            {renderCommunityBubbles(entry)}
                            <button
                                type="button"
                                className={`da-fiche-icon-btn${here ? " is-active" : ""}`}
                                onClick={() => handleBookmark(entry)}
                                disabled={done}
                                aria-label={here ? "Retirer le repère" : "Je suis ici"}
                                title={here ? "Retirer le repère (Je suis ici)" : "Je suis ici"}
                            >
                                {here ? (
                                    <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                            </button>
                        </div>
                    </div>
                    {blocked && evaluation && (
                        <div className="da-fiche-prereq-hints" data-prereq-hints="true">
                            {evaluation.missingAnd.length > 0 && (
                                <p className="da-fiche-prereq-line">
                                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="da-fiche-prereq-label">À terminer avant :</span>
                                    {evaluation.missingAnd.map((ref) => (
                                        <button
                                            key={`and-${ref.questId}`}
                                            type="button"
                                            className="da-fiche-prereq-link"
                                            onClick={() => goToPrereq(ref)}
                                        >
                                            {ref.name}
                                        </button>
                                    ))}
                                </p>
                            )}
                            {evaluation.missingOr.map((group, index) => (
                                <p className="da-fiche-prereq-line" key={`or-${index}`}>
                                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="da-fiche-prereq-label">{"L'une de :"}</span>
                                    {group.map((ref) => (
                                        <button
                                            key={`or-${index}-${ref.questId}`}
                                            type="button"
                                            className="da-fiche-prereq-link"
                                            onClick={() => goToPrereq(ref)}
                                        >
                                            {ref.name}
                                        </button>
                                    ))}
                                </p>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        );
    };

    const resumeTarget = bookmarkedQuest ?? nextActionable;

    return (
        <DaThemeProvider value={OVERLAY_DA_THEME}>
        <div
            data-da="wakfu"
            data-theme="dark"
            data-block="emeraude"
            data-quality="low"
            className="da-grain da-dofus-overlay"
        >
            <header className="da-dofus-overlay-head">
                {payload.dofus.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={payload.dofus.imageUrl} alt="" className="da-dofus-overlay-icon" />
                ) : null}
                <div className="min-w-0 flex-1">
                    <p className="da-hub-eyebrow mb-0">DofusDex · overlay</p>
                    <select
                        className="da-dofus-overlay-select"
                        value={payload.dofus.slug}
                        onChange={(event) => handleDofusChange(event.target.value)}
                        disabled={switchingDofus}
                        aria-label="Changer de Dofus"
                        title="Changer de Dofus"
                    >
                        {dofusOptions.map((option) => (
                            <option key={option.slug} value={option.slug}>
                                {option.name}
                                {option.isObtained ? " ✓" : ""}
                            </option>
                        ))}
                    </select>
                    <p className="da-dofus-overlay-sub truncate">
                        {payload.character === "PRINCIPAL" ? "Personnage principal" : payload.character}
                        {switchingDofus ? " · chargement…" : ""}
                    </p>
                </div>
                {onClose && (
                    <button
                        type="button"
                        className="da-fiche-icon-btn"
                        onClick={onClose}
                        title="Fermer l'overlay"
                        aria-label="Fermer l'overlay"
                    >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                )}
            </header>

            <div className="da-dofus-overlay-progress">
                <span className="da-coord da-fiche-count">
                    {completedPlayableCount}/{totalPlayableCount}
                </span>
                <div className="da-fiche-mini-track" aria-hidden="true">
                    <span style={{ width: `${progressPercent}%` }} />
                </div>
                <span className="da-dofus-overlay-pct">{progressPercent}%</span>
            </div>

            <div className="da-dofus-overlay-tools">
                <div className="da-fiche-search">
                    <Search className="da-fiche-search-icon" aria-hidden="true" />
                    <input
                        type="search"
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                        placeholder="Rechercher…"
                        aria-label="Rechercher dans l'overlay DofusDex"
                        className="da-fiche-search-input"
                    />
                </div>
                <button
                    type="button"
                    className={`da-fiche-toolbar-btn${hideDone ? " is-active" : ""}`}
                    onClick={() => setHideDone((value) => !value)}
                    aria-pressed={hideDone}
                >
                    {hideDone ? "Afficher" : "Masquer validées"}
                </button>
                {resumeTarget && (
                    <button
                        type="button"
                        className="da-fiche-toolbar-btn is-next"
                        onClick={() => {
                            openAncestors(resumeTarget.id);
                            window.setTimeout(() => focusEntry(resumeTarget.id), 30);
                        }}
                        title={bookmarkedQuest ? "Reprendre la quête où tu t'es arrêté" : "Aller à la prochaine quête"}
                    >
                        {bookmarkedQuest ? "Reprendre" : "Prochaine"}
                    </button>
                )}
            </div>

            <div className="da-dofus-overlay-body custom-scrollbar">
                {chainsWithStatus.map((chain) => {
                    const fullTree = buildQuestTree(chain.entries);
                    const matchingAchievements = searchActive
                        ? new Set(
                              chain.entries
                                  .filter((entry) => isAchievement(entry) && matchesSearch(entry))
                                  .map((entry) => entry.id),
                          )
                        : new Set<string>();
                    const visibleEntries = filterTreeEntries(chain.entries, (entry) => {
                        if (searchActive) {
                            const matched =
                                matchesSearch(entry) ||
                                (entry.parentEntryId ? matchingAchievements.has(entry.parentEntryId) : false);
                            if (!matched) return false;
                        }
                        if (!hideDone) return true;
                        if (isPlayableQuest(entry)) return !completedIds.has(entry.id);
                        if (isAchievement(entry)) {
                            const p = nodeProgress(fullTree, entry, completedIds);
                            return !(p.total > 0 && p.completed === p.total);
                        }
                        return true;
                    });
                    const tree = buildQuestTree(visibleEntries);
                    if ((searchActive || hideDone) && tree.roots.length === 0) return null;
                    const doneSet = new Set(
                        chain.entries.filter((entry) => statuses.get(entry.id) === "COMPLETED").map((entry) => entry.id),
                    );
                    const progress = questProgress(fullTree, doneSet);
                    const title = chain.sectionType === "DOFUSDEX_PREREQUISITE" ? "Prérequis" : "Étapes";
                    return (
                        <section key={chain.id} className="da-dofus-overlay-section" data-section={chain.sectionType}>
                            <div className="da-dofus-overlay-section-head">
                                <span className="da-hub-eyebrow mb-0">{title}</span>
                                <span className="da-coord">
                                    {progress.completed}/{progress.total}
                                </span>
                            </div>
                            {tree.roots.map((root) => renderRow(root, tree, fullTree, 0))}
                        </section>
                    );
                })}
                {externalWithStatus.length > 0 && (() => {
                    const matchingExternalAchievements = searchActive
                        ? new Set(
                              externalWithStatus
                                  .filter((entry) => isAchievement(entry) && matchesSearch(entry))
                                  .map((entry) => entry.id),
                          )
                        : new Set<string>();
                    const visibleExternal = filterTreeEntries(externalWithStatus, (entry) => {
                        if (searchActive) {
                            const matched =
                                matchesSearch(entry) ||
                                (entry.parentEntryId ? matchingExternalAchievements.has(entry.parentEntryId) : false);
                            if (!matched) return false;
                        }
                        if (!hideDone) return true;
                        if (isPlayableQuest(entry)) return !completedIds.has(entry.id);
                        if (isAchievement(entry)) {
                            const p = nodeProgress(externalTree, entry, completedIds);
                            return !(p.total > 0 && p.completed === p.total);
                        }
                        return true;
                    });
                    const displayExternalTree = buildQuestTree(visibleExternal);
                    if ((searchActive || hideDone) && displayExternalTree.roots.length === 0) return null;
                    return (
                        <section className="da-dofus-overlay-section" data-section="EXTERNAL_PREREQUISITES">
                            <div className="da-dofus-overlay-section-head">
                                <span className="da-hub-eyebrow mb-0">Prérequis hors trame</span>
                            </div>
                            {displayExternalTree.roots.map((root) =>
                                renderRow(root, displayExternalTree, externalTree, 0),
                            )}
                        </section>
                    );
                })()}
            </div>

            {bossModal && (
                <DofusBossModal
                    open
                    dungeons={bossModal.dungeons}
                    initialIndex={bossModal.initialIndex}
                    guildId={payload.guildId}
                    portalContainer={portalContainer}
                    onClose={() => setBossModal(null)}
                />
            )}
            {membersModal && (
                <DofusEntryMembersModal
                    open
                    entry={membersModal}
                    guildId={payload.guildId}
                    portalContainer={portalContainer}
                    onClose={() => setMembersModal(null)}
                />
            )}
            <div className="da-dofus-overlay-foot">
                <Link
                    href={`/dashboard/${payload.guildId}/quetes-dofus/${payload.dofus.slug}${payload.character !== "PRINCIPAL" ? `?character=${encodeURIComponent(payload.character)}` : ""}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="da-fiche-link"
                >
                    Ouvrir la fiche
                </Link>
            </div>
        </div>
        </DaThemeProvider>
    );
}
