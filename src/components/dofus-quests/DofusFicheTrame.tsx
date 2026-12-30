"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { BookmarkCheck, ChevronRight, Flag, Lock, Search, Users, X } from "lucide-react";
import { toggleQuestStatus } from "@/server/actions/dofus-quest-actions";
import { dungeonFicheHref } from "@/lib/dungeon-fiche";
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
    type DofusPrereqRule,
} from "@/lib/dofus-prereq";
import { MilestoneCelebrationBurst } from "@/components/dofus-quests/rush/MilestoneCelebration";
import { DaThemeProvider } from "@/components/da/da-theme";
import { DofusBossModal } from "@/components/dofus-quests/DofusBossModal";
import { NpcBadge } from "@/components/dofus-quests/rush/NpcBadge";
import { DofusEntryMembersModal } from "@/components/dofus-quests/DofusEntryMembersModal";
import type {
    DofusFicheChain,
    DofusFicheDungeon,
    DofusFicheEntry,
    DofusFicheObjective,
    DofusFicheStatus,
} from "@/lib/dofus-fiche";

type TreeEntry = DofusFicheEntry & QuestTreeEntry;
type FicheTree = ReturnType<typeof buildQuestTree<TreeEntry>>;

const SECTION_COPY: Record<string, { title: string; hint: string }> = {
    DOFUSDEX_PREREQUISITE: {
        title: "Prérequis",
        hint: "À accomplir avant de commencer la trame du Dofus.",
    },
    DOFUSDEX_MAIN: {
        title: "Étapes",
        hint: "Trame officielle du DofusDex, dans l'ordre du client de jeu.",
    },
};

const DUNGEON_QUEST_ICON = "/assets/dofus-ui/pictos/combat-plusieurs.png";
const PARTY_QUEST_ICON = "/assets/dofus-ui/pictos/plusieurs-personnes.png";
const FICHE_DA_THEME = { theme: "dark", block: "emeraude" } as const;

const entryDomId = (id: string) => `dofus-entry-${id}`;

/**
 * Fiche Dofus en DA Gouache Wakfu, alignée sur le **DofusDex du client** :
 * sections Prérequis / Étapes, ponts vers les autres Dofus (VOIR), succès/blocs,
 * quêtes jouables (avec drapeaux Quête de donjon / Quête de groupe), PNJ et objectifs.
 *
 * Parcours guidé façon Rush : prérequis entre quêtes (`startCriterion`), verrous
 * tant qu'un prérequis n'est pas validé, repère « Je suis ici », recherche,
 * masquage des validées, prochaine quête actionnable et clic sur le nom → DPLN.
 */
export function DofusFicheTrame({
    guildId,
    character,
    chains,
    externalEntries = [],
    obtainedDofusSlugs = {},
    focusEntryId = null,
}: {
    guildId: string;
    character: string;
    chains: DofusFicheChain[];
    externalEntries?: DofusFicheEntry[];
    obtainedDofusSlugs?: Record<string, boolean>;
    /** Entrée ciblée par un lien profond (`?entry=<id>` depuis une fiche boss). */
    focusEntryId?: string | null;
}) {
    const [statuses, setStatuses] = useState<Map<string, DofusFicheStatus>>(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        for (const entry of externalEntries) map.set(entry.id, entry.status);
        return map;
    });
    const [, startTransition] = useTransition();
    const [blockOverrides, setBlockOverrides] = useState<Record<string, boolean>>({});
    const [searchQuery, setSearchQuery] = useState("");
    const [hideDone, setHideDone] = useState(false);
    const [focusedEntryId, setFocusedEntryId] = useState<string | null>(null);
    const [celebrate, setCelebrate] = useState<{ title: string } | null>(null);
    const [bossModal, setBossModal] = useState<{
        dungeons: DofusFicheDungeon[];
        initialIndex: number;
    } | null>(null);
    const [membersModal, setMembersModal] = useState<{ id: string; name: string } | null>(null);
    const returnToastId = useRef<string | number | null>(null);
    const focusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const celebrateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        for (const entry of externalEntries) map.set(entry.id, entry.status);
        setStatuses(map);
    }, [chains, externalEntries]);

    useEffect(
        () => () => {
            if (focusTimer.current) clearTimeout(focusTimer.current);
            if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
        },
        [],
    );

    const setAllBlocksOpen = (open: boolean) => {
        const next: Record<string, boolean> = {};
        for (const chain of chains) {
            for (const entry of chain.entries) {
                if (entry.entryKind === "ACHIEVEMENT") next[entry.id] = open;
            }
        }
        for (const entry of externalEntries) {
            if (entry.entryKind === "ACHIEVEMENT") next[entry.id] = open;
        }
        setBlockOverrides(next);
    };

    const toggleBlock = (id: string, currentlyOpen: boolean) => {
        setBlockOverrides((prev) => ({ ...prev, [id]: !currentlyOpen }));
    };

    const chainsWithStatus = useMemo(
        () =>
            chains.map((chain) => ({
                ...chain,
                entries: chain.entries.map((entry) => ({
                    ...entry,
                    status: statuses.get(entry.id) ?? entry.status,
                })) as TreeEntry[],
            })),
        [chains, statuses],
    );

    const externalWithStatus = useMemo(
        () =>
            externalEntries.map((entry) => ({
                ...entry,
                status: statuses.get(entry.id) ?? entry.status,
            })) as TreeEntry[],
        [externalEntries, statuses],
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
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, chain.id);
        for (const entry of externalEntries) map.set(entry.id, "external-prereqs");
        return map;
    }, [chains, externalEntries]);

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
        const map = new Map<string, DofusPrereqRule>();
        for (const entry of allEntries) map.set(entry.id, entry.questPrereqs);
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

    const orderedQuests = useMemo(
        () => baseTrees.flatMap(({ tree }) => tree.quests),
        [baseTrees],
    );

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
    const hasAchievements = allEntries.some((entry) => entry.entryKind === "ACHIEVEMENT");
    const normalizedQuery = searchQuery.trim().toLowerCase();
    const searchActive = normalizedQuery.length > 0;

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
                let changed = false;
                const next = { ...prev };
                for (const id of toOpen) {
                    if (next[id] !== true) {
                        next[id] = true;
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        },
        [entryById],
    );

    const focusEntry = useCallback((entryId: string) => {
        const el = document.getElementById(entryDomId(entryId));
        if (!el) return false;
        let ancestor: HTMLElement | null = el.parentElement;
        while (ancestor) {
            if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
            ancestor = ancestor.parentElement;
        }
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        setFocusedEntryId(entryId);
        if (focusTimer.current) clearTimeout(focusTimer.current);
        focusTimer.current = setTimeout(() => setFocusedEntryId(null), 2600);
        return true;
    }, []);

    const focusEntryWithUnfilter = useCallback(
        (entryId: string) => {
            openAncestors(entryId);
            const attempt = (retry: boolean) => {
                if (focusEntry(entryId)) return;
                if (retry) {
                    setSearchQuery("");
                    setHideDone(false);
                    window.setTimeout(() => attempt(false), 60);
                }
            };
            attempt(true);
        },
        [focusEntry, openAncestors],
    );

    // Lien profond d'une fiche boss (`?entry=<id>`) : déplie les ancêtres et met la quête en
    // évidence. 🐛 Mesure 27/12/2026 : l'ancien effet dépendait de `entryById`/`focusEntryWithUnfilter`
    // (recréés à chaque rendu) et son cleanup annulait le timer de 80 ms dès le premier re-rendu
    // (reset des statuts au montage) ⇒ l'ancre ne faisait rien. On fige les fonctions dans des
    // refs et on réessaie jusqu'à ce que le DOM de la carte ciblée existe vraiment.
    const focusEntryByIdRef = useRef(entryById);
    const openAncestorsRef = useRef(openAncestors);
    const focusEntryRef = useRef(focusEntry);
    // Synchronisation des refs APRÈS le rendu (jamais pendant) : l'effet de focus ci-dessous
    // lit toujours la dernière version des callbacks sans relancer son timer à chaque rendu.
    useEffect(() => {
        focusEntryByIdRef.current = entryById;
        openAncestorsRef.current = openAncestors;
        focusEntryRef.current = focusEntry;
    });
    const initialFocusDone = useRef(false);
    useEffect(() => {
        if (!focusEntryId || initialFocusDone.current) return;
        let cancelled = false;
        let attempts = 0;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let filtersCleared = false;
        const tryDomFocus = () => {
            if (cancelled) return;
            if (focusEntryRef.current(focusEntryId)) return;
            // Ne réinitialise recherche/filtre QU'UNE fois : si la cible tarde ou n'existe
            // jamais, on ne doit pas effacer ce que l'utilisateur commence à taper.
            if (!filtersCleared) {
                filtersCleared = true;
                setSearchQuery("");
                setHideDone(false);
            }
            if (attempts++ < 50) timer = setTimeout(tryDomFocus, 80);
        };
        const start = () => {
            if (cancelled) return;
            if (!focusEntryByIdRef.current.has(focusEntryId)) {
                if (attempts++ < 50) timer = setTimeout(start, 100);
                return;
            }
            initialFocusDone.current = true;
            attempts = 0;
            openAncestorsRef.current(focusEntryId);
            // Laisse React déplier les blocs ancêtres et peindre les cartes avant le scroll.
            timer = setTimeout(tryDomFocus, 80);
        };
        start();
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusEntryId]);

    const showReturnToast = useCallback(
        (origin: TreeEntry) => {
            if (returnToastId.current !== null) {
                toast.dismiss(returnToastId.current);
                returnToastId.current = null;
            }
            returnToastId.current = toast("Retour à la quête d'origine", {
                description: origin.name,
                action: {
                    label: "Revenir",
                    onClick: () => {
                        returnToastId.current = null;
                        openAncestors(origin.id);
                        window.setTimeout(() => focusEntry(origin.id), 30);
                    },
                },
                duration: 10000,
            });
        },
        [focusEntry, openAncestors],
    );

    const goToPrereq = useCallback(
        (ref: DofusPrereqRef, origin: TreeEntry) => {
            const targetId = ref.entryId;
            if (targetId && entryById.has(targetId)) {
                openAncestors(targetId);
                const attempt = (retry: boolean) => {
                    if (focusEntry(targetId)) {
                        showReturnToast(origin);
                        return;
                    }
                    if (retry) {
                        setSearchQuery("");
                        setHideDone(false);
                        window.setTimeout(() => attempt(false), 60);
                        return;
                    }
                    if (ref.noobsUrl) window.open(ref.noobsUrl, "_blank", "noopener,noreferrer");
                    else toast.info(`Prérequis hors trame : ${ref.name}`);
                };
                attempt(true);
                return;
            }
            if (ref.noobsUrl) {
                window.open(ref.noobsUrl, "_blank", "noopener,noreferrer");
                return;
            }
            toast.info(`Prérequis hors trame : ${ref.name}`);
        },
        [entryById, focusEntry, openAncestors, showReturnToast],
    );

    const handleToggle = (entry: TreeEntry) => {
        if (isAchievement(entry) || entry.isDofusLink || entry.isNpc) return;
        if (isDofusLink(entry)) return;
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
            if (removed.length > 0) {
                toast.info(`${removed.length} quête${removed.length > 1 ? "s" : ""} dépendante${removed.length > 1 ? "s" : ""} décochée${removed.length > 1 ? "s" : ""}`);
            }
            startTransition(async () => {
                const res = await toggleQuestStatus(guildId, entry.id, "NOT_STARTED", character);
                if (!res.success) {
                    setStatuses(prevStatuses);
                    toast.error(res.error || "Erreur de mise à jour");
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
            toast.error(`Prérequis non validés : ${labels.slice(0, 5).join(", ")}`);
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
        if (!milestoneTitle && orderedQuests.length > 0) {
            const allDone = orderedQuests.every((quest) => nextCompleted.has(quest.id));
            if (allDone) milestoneTitle = "Dofus terminé";
        }

        startTransition(async () => {
            const res = await toggleQuestStatus(guildId, entry.id, "COMPLETED", character);
            if (!res.success) {
                setStatuses(prevStatuses);
                toast.error(res.error || "Erreur de mise à jour");
                return;
            }
            if (milestoneTitle) {
                toast.success(`Jalon validé : ${milestoneTitle}`);
                setCelebrate({ title: milestoneTitle });
                if (celebrateTimer.current) clearTimeout(celebrateTimer.current);
                celebrateTimer.current = setTimeout(() => setCelebrate(null), 1700);
            }
        });
    };

    const handleBookmark = (entry: TreeEntry) => {
        if (isAchievement(entry) || entry.isDofusLink || entry.isNpc) return;
        const current = statuses.get(entry.id) ?? entry.status;
        if (current === "COMPLETED") {
            toast.info("Cette quête est déjà validée — impossible d'y poser un repère.");
            return;
        }
        const blocked = evaluationByEntryId.get(entry.id)?.blocked === true;
        if (blocked && current !== "IN_PROGRESS") {
            toast.warning("Prérequis non terminés — impossible de poser votre repère sur cette quête.");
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
            const res = await toggleQuestStatus(guildId, entry.id, nextStatus, character);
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

    if (chainsWithStatus.length === 0 && externalEntries.length === 0) {
        return <p className="da-hub-empty">Aucune trame officielle pour ce Dofus.</p>;
    }

    const visibleSearchCount = searchActive
        ? allEntries.filter((entry) => !isDofusLink(entry) && !entry.isNpc && matchesSearch(entry)).length
        : 0;

    const openBossModal = (dungeons: DofusFicheDungeon[], initialIndex: number) => {
        if (dungeons.length === 0) return;
        setBossModal({ dungeons, initialIndex });
    };
    const openMembersModal = (entry: TreeEntry) => {
        setMembersModal({ id: entry.id, name: entry.name });
    };

    return (
        <DaThemeProvider value={FICHE_DA_THEME}>
        <div className="flex flex-col gap-4">
            {celebrate && <MilestoneCelebrationBurst title={celebrate.title} tint="var(--da-acc)" />}
            <div className="da-fiche-toolbar da-fiche-toolbar-card">
                <div className="da-fiche-toolbar-row">
                    <div className="da-fiche-search">
                        <Search className="da-fiche-search-icon" aria-hidden="true" />
                        <input
                            type="search"
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            placeholder="Rechercher une quête, un donjon…"
                            aria-label="Rechercher dans la fiche Dofus"
                            className="da-fiche-search-input"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className="da-fiche-search-clear"
                                onClick={() => setSearchQuery("")}
                                aria-label="Effacer la recherche"
                                title="Effacer la recherche"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                    <div className="da-fiche-toolbar-actions">
                        <button
                            type="button"
                            className={`da-fiche-toolbar-btn${hideDone ? " is-active" : ""}`}
                            onClick={() => setHideDone((value) => !value)}
                            aria-pressed={hideDone}
                        >
                            {hideDone
                                ? `Afficher les validées (${completedPlayableCount})`
                                : `Masquer les validées (${completedPlayableCount})`}
                        </button>
                        {hasAchievements && (
                            <>
                                <button
                                    type="button"
                                    className="da-fiche-toolbar-btn"
                                    onClick={() => setAllBlocksOpen(false)}
                                >
                                    Tout replier
                                </button>
                                <button
                                    type="button"
                                    className="da-fiche-toolbar-btn"
                                    onClick={() => setAllBlocksOpen(true)}
                                >
                                    Tout déplier
                                </button>
                            </>
                        )}
                    </div>
                </div>
                <div className="da-fiche-toolbar-row da-fiche-toolbar-next">
                    <p className="da-fiche-toolbar-hint">
                        Les succès terminés sont repliés par défaut pour limiter le défilement.
                    </p>
                    <div className="da-fiche-toolbar-actions">
                        {bookmarkedQuest && (
                            <button
                                type="button"
                                className="da-fiche-toolbar-btn is-next"
                                onClick={() => focusEntryWithUnfilter(bookmarkedQuest.id)}
                                title="Revenir à la quête où tu t'es arrêté"
                            >
                                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                Reprendre : {bookmarkedQuest.name}
                            </button>
                        )}
                        {nextActionable && (
                            <button
                                type="button"
                                className="da-fiche-toolbar-btn"
                                onClick={() => focusEntryWithUnfilter(nextActionable.id)}
                                title="Aller à la prochaine quête actionnable"
                            >
                                Prochaine quête : {nextActionable.name}
                                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {searchActive && (
                <div className="da-fiche-search-summary">
                    <span>
                        {visibleSearchCount} résultat{visibleSearchCount > 1 ? "s" : ""} pour « {searchQuery.trim()} »
                    </span>
                    <button
                        type="button"
                        className="da-fiche-toolbar-btn"
                        onClick={() => setSearchQuery("")}
                    >
                        Effacer la recherche
                    </button>
                </div>
            )}

            {chainsWithStatus.map((chain) => {
                const fullTree = buildQuestTree(chain.entries);
                const matchingAchievementIds = searchActive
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
                            (entry.parentEntryId ? matchingAchievementIds.has(entry.parentEntryId) : false);
                        if (!matched) return false;
                    }
                    if (!hideDone) return true;
                    if (isPlayableQuest(entry)) return !completedIds.has(entry.id);
                    if (isAchievement(entry)) {
                        const progress = nodeProgress(fullTree, entry, completedIds);
                        return !(progress.total > 0 && progress.completed === progress.total);
                    }
                    return true;
                });
                const tree = buildQuestTree(visibleEntries);
                const doneSet = new Set(
                    chain.entries
                        .filter((entry) => statuses.get(entry.id) === "COMPLETED")
                        .map((entry) => entry.id),
                );
                const progress = questProgress(fullTree, doneSet);
                const copy = SECTION_COPY[chain.sectionType] ?? {
                    title: chain.sectionName,
                    hint: "Trame officielle du client.",
                };
                if ((searchActive || hideDone) && tree.roots.length === 0) return null;
                return (
                    <section key={chain.id} className="da-fiche-section" data-section={chain.sectionType}>
                        <header className="da-fiche-section-head">
                            <div className="min-w-0">
                                <p className="da-hub-eyebrow">DofusDex · officiel</p>
                                <h2 className="da-fiche-title">{copy.title}</h2>
                                <p className="da-fiche-section-hint">{copy.hint}</p>
                            </div>
                            <span
                                className="da-plank shrink-0"
                                data-size="mini"
                                role="img"
                                aria-label={`${progress.completed} quêtes validées sur ${progress.total}`}
                            >
                                <i />
                                <b />
                                <span>
                                    {progress.completed}/{progress.total}
                                </span>
                            </span>
                        </header>
                        <div className="da-rail da-fiche-rail">
                            {tree.roots.map((root) => (
                                <FicheTreeRow
                                    key={root.id}
                                    entry={root}
                                    tree={tree}
                                    progressTree={fullTree}
                                    completedIds={completedIds}
                                    depth={0}
                                    guildId={guildId}
                                    character={character}
                                    obtainedDofusSlugs={obtainedDofusSlugs}
                                    openBlocks={blockOverrides}
                                    forcedOpen={searchActive}
                                    searchActive={searchActive}
                                    evaluationByEntryId={evaluationByEntryId}
                                    focusedEntryId={focusedEntryId}
                                    onGoToPrereq={goToPrereq}
                                    onBookmark={handleBookmark}
                                    onOpenBoss={openBossModal}
                                    onOpenMembers={openMembersModal}
                                    onToggleBlock={toggleBlock}
                                    onToggle={handleToggle}
                                />
                            ))}
                        </div>
                    </section>
                );
            })}

            {externalEntries.length > 0 && (() => {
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
                    <section className="da-fiche-section" data-section="EXTERNAL_PREREQUISITES">
                        <header className="da-fiche-section-head">
                            <div className="min-w-0">
                                <p className="da-hub-eyebrow">DofusDex · officiel</p>
                                <h2 className="da-fiche-title">Prérequis hors trame</h2>
                                <p className="da-fiche-section-hint">
                                    Quêtes d&apos;autres Dofus nécessaires à cette trame (validées une seule fois pour tous les Dofus).
                                </p>
                            </div>
                            <span
                                className="da-plank shrink-0"
                                data-size="mini"
                                role="img"
                                aria-label={`${externalWithStatus.filter((entry) => completedIds.has(entry.id)).length} prérequis validés sur ${externalWithStatus.filter((entry) => isPlayableQuest(entry)).length}`}
                            >
                                <i />
                                <b />
                                <span>
                                    {externalWithStatus.filter((entry) => isPlayableQuest(entry) && completedIds.has(entry.id)).length}/
                                    {externalWithStatus.filter((entry) => isPlayableQuest(entry)).length}
                                </span>
                            </span>
                        </header>
                        <div className="da-rail da-fiche-rail">
                            {displayExternalTree.roots.map((root) => (
                                <FicheTreeRow
                                    key={`external-${root.id}`}
                                    entry={root}
                                    tree={displayExternalTree}
                                    progressTree={externalTree}
                                    completedIds={completedIds}
                                    depth={0}
                                    guildId={guildId}
                                    character={character}
                                    obtainedDofusSlugs={obtainedDofusSlugs}
                                    openBlocks={blockOverrides}
                                    forcedOpen={searchActive}
                                    searchActive={searchActive}
                                    evaluationByEntryId={evaluationByEntryId}
                                    focusedEntryId={focusedEntryId}
                                    onGoToPrereq={goToPrereq}
                                    onBookmark={handleBookmark}
                                    onOpenBoss={openBossModal}
                                    onOpenMembers={openMembersModal}
                                    onToggleBlock={toggleBlock}
                                    onToggle={handleToggle}
                                />
                            ))}
                        </div>
                    </section>
                );
            })()}
            {bossModal && (
                <DofusBossModal
                    open
                    dungeons={bossModal.dungeons}
                    initialIndex={bossModal.initialIndex}
                    guildId={guildId}
                    onClose={() => setBossModal(null)}
                />
            )}
            {membersModal && (
                <DofusEntryMembersModal
                    open
                    entry={membersModal}
                    guildId={guildId}
                    onClose={() => setMembersModal(null)}
                />
            )}
        </div>
        </DaThemeProvider>
    );
}

type CombinedRow =
    | { kind: "entry"; order: number; entry: TreeEntry }
    | { kind: "objective"; order: number; objective: DofusFicheObjective };

type FicheTreeRowProps = {
    entry: TreeEntry;
    tree: FicheTree;
    progressTree: FicheTree;
    completedIds: Set<string>;
    depth: number;
    guildId: string;
    character: string;
    obtainedDofusSlugs: Record<string, boolean>;
    openBlocks: Record<string, boolean>;
    forcedOpen: boolean;
    searchActive: boolean;
    evaluationByEntryId: Map<string, DofusPrereqEvaluation>;
    focusedEntryId: string | null;
    onGoToPrereq: (ref: DofusPrereqRef, origin: TreeEntry) => void;
    onBookmark: (entry: TreeEntry) => void;
    onOpenBoss: (dungeons: DofusFicheDungeon[], initialIndex: number) => void;
    onOpenMembers: (entry: TreeEntry) => void;
    onToggleBlock: (id: string, currentlyOpen: boolean) => void;
    onToggle: (entry: TreeEntry) => void;
};

function FicheTreeRow({
    entry,
    tree,
    progressTree,
    completedIds,
    depth,
    guildId,
    character,
    obtainedDofusSlugs,
    openBlocks,
    forcedOpen,
    searchActive,
    evaluationByEntryId,
    focusedEntryId,
    onGoToPrereq,
    onBookmark,
    onOpenBoss,
    onOpenMembers,
    onToggleBlock,
    onToggle,
}: FicheTreeRowProps) {
    if (isDofusLink(entry)) {
        return (
            <DofusLinkRow
                entry={entry}
                guildId={guildId}
                character={character}
                obtained={Boolean(entry.dofusTargetSlug && obtainedDofusSlugs[entry.dofusTargetSlug])}
                focused={focusedEntryId === entry.id}
            />
        );
    }

    if (entry.isNpc) {
        return (
            <div
                id={entryDomId(entry.id)}
                className="da-row"
                data-kind="npc"
                data-depth={depth}
                data-focused={focusedEntryId === entry.id ? "true" : undefined}
            >
                <span className="da-node da-fiche-info-node" aria-hidden="true">•</span>
                <div className="da-card da-fiche-card da-fiche-npc-card">
                    <div className="da-fiche-row-head">
                        <div className="da-fiche-row-title min-w-0">
                            {entry.npcId ? (
                                <NpcBadge npcId={entry.npcId} name={entry.name} size="md" bare />
                            ) : entry.iconUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                            ) : null}
                            <div className="min-w-0">
                                <span className="da-fiche-kicker">PNJ</span>
                                <h3 className="da-qtitle">{entry.name}</h3>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (isAchievement(entry)) {
        const children = tree.childrenByParent.get(entry.id) ?? [];
        const subtree = nodeProgress(progressTree, entry, completedIds);
        const done = subtree.total > 0 && subtree.completed === subtree.total;
        const here = entry.status === "IN_PROGRESS";
        const state = done ? "done" : here ? "next" : "todo";
        const blockOpen = forcedOpen ? true : entry.id in openBlocks ? openBlocks[entry.id] : !done;

        const combined: CombinedRow[] = [
            ...children.map((child) => ({ kind: "entry" as const, order: child.stepOrder ?? 0, entry: child })),
            ...entry.objectives.map((objective) => ({ kind: "objective" as const, order: objective.order, objective })),
        ].sort((a, b) => {
            if (a.order !== b.order) return a.order - b.order;
            if (a.kind === "entry" && b.kind === "entry") return a.entry.id.localeCompare(b.entry.id);
            if (a.kind === "objective" && b.kind === "objective") return a.objective.key.localeCompare(b.objective.key);
            return a.kind === "entry" ? -1 : 1;
        });

        const renderRows = () =>
            combined.map((row) =>
                row.kind === "entry" ? (
                    <FicheTreeRow
                        key={`entry-${row.entry.id}`}
                        entry={row.entry}
                        tree={tree}
                        progressTree={progressTree}
                        completedIds={completedIds}
                        depth={depth + 1}
                        guildId={guildId}
                        character={character}
                        obtainedDofusSlugs={obtainedDofusSlugs}
                        openBlocks={openBlocks}
                        forcedOpen={forcedOpen}
                        searchActive={searchActive}
                        evaluationByEntryId={evaluationByEntryId}
                        focusedEntryId={focusedEntryId}
                        onGoToPrereq={onGoToPrereq}
                        onBookmark={onBookmark}
                        onOpenBoss={onOpenBoss}
                        onOpenMembers={onOpenMembers}
                        onToggleBlock={onToggleBlock}
                        onToggle={onToggle}
                    />
                ) : (
                    <FicheObjectiveRow key={`objective-${row.objective.key}`} objective={row.objective} depth={depth + 1} />
                ),
            );

        return (
            <div
                id={entryDomId(entry.id)}
                className="da-fiche-ach"
                data-kind="achievement"
                data-focused={focusedEntryId === entry.id ? "true" : undefined}
            >
                <div className="da-row" data-state={state} data-here={here ? "true" : undefined} data-kind="achievement">
                    <span className="da-node da-fiche-ach-node" aria-hidden="true">{done ? "✓" : "★"}</span>
                    <div className="da-card da-fiche-card da-fiche-ach-card">
                        <div className="da-fiche-row-head">
                            <div
                                role="button"
                                tabIndex={0}
                                className="da-fiche-row-title da-fiche-jalon-trigger min-w-0"
                                onClick={(event) => {
                                    event.stopPropagation();
                                    onOpenMembers(entry);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        onOpenMembers(entry);
                                    }
                                }}
                                title="Voir les membres du jalon"
                                aria-label={`Voir les membres du jalon ${entry.name}`}
                            >
                                {entry.iconUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-ach-icon" />
                                )}
                                <div className="min-w-0">
                                    <span className="da-fiche-kicker">
                                        Succès{entry.hideObjectives ? " · objectifs masqués" : ""}
                                    </span>
                                    <h3 className="da-qtitle">{entry.name}</h3>
                                </div>
                            </div>
                            <div className="da-chips da-fiche-links">
                                <button
                                    type="button"
                                    className="da-fiche-icon-btn"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        onOpenMembers(entry);
                                    }}
                                    title="Voir les membres du jalon"
                                    aria-label={`Voir les membres du jalon ${entry.name}`}
                                >
                                    <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                {!forcedOpen && combined.length > 0 && (
                                    <button
                                        type="button"
                                        className="da-fiche-toggle"
                                        aria-expanded={blockOpen}
                                        onClick={() => onToggleBlock(entry.id, blockOpen)}
                                        title={blockOpen ? "Replier les objectifs du succès" : "Déplier les objectifs du succès"}
                                    >
                                        {blockOpen ? "Replier" : `Déplier (${combined.length})`}
                                    </button>
                                )}
                                <span className="da-coord da-fiche-count">{subtree.completed}/{subtree.total}</span>
                            </div>
                        </div>
                        {subtree.total > 0 && (
                            <div className="da-fiche-mini-track" aria-hidden="true">
                                <span style={{ width: `${subtree.percent}%` }} />
                            </div>
                        )}
                    </div>
                </div>
                {blockOpen && combined.length > 0 && (
                    entry.hideObjectives ? (
                        <details className="da-fiche-more" open={forcedOpen ? true : undefined}>
                            <summary>Objectifs masqués dans le DofusDex ({combined.length})</summary>
                            <div className="da-fiche-children">{renderRows()}</div>
                        </details>
                    ) : (
                        <div className="da-fiche-children">{renderRows()}</div>
                    )
                )}
            </div>
        );
    }

    const done = entry.status === "COMPLETED";
    const here = entry.status === "IN_PROGRESS";
    const evaluation = evaluationByEntryId.get(entry.id);
    const blocked = !done && evaluation?.blocked === true;
    const state = done ? "done" : blocked ? "locked" : here ? "next" : "todo";
    const levelLabel =
        entry.minLevel && entry.maxLevel && entry.minLevel !== entry.maxLevel
            ? `Niv. ${entry.minLevel}–${entry.maxLevel}`
            : entry.level || entry.minLevel
              ? `Niv. ${entry.level ?? entry.minLevel}`
              : null;
    const originHref =
        entry.originDofusSlug
            ? `/dashboard/${guildId}/quetes-dofus/${entry.originDofusSlug}${character !== "PRINCIPAL" ? `?character=${encodeURIComponent(character)}` : ""}`
            : null;

    return (
        <div
            id={entryDomId(entry.id)}
            className="da-row"
            data-state={state}
            data-here={here ? "true" : undefined}
            data-kind="quest"
            data-dungeon={entry.isDungeonQuest ? "true" : undefined}
            data-party={entry.isPartyQuest ? "true" : undefined}
            data-depth={depth}
            data-focused={focusedEntryId === entry.id ? "true" : undefined}
            data-blocked-by={blocked ? "prereq" : undefined}
        >
            {blocked ? (
                <span className="da-node da-fiche-lock-node" title="Verrouillée — prérequis manquants" aria-label="Verrouillée">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
            ) : (
                <button
                    type="button"
                    className="da-node da-fiche-node"
                    onClick={() => onToggle(entry)}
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
                                    onClick={(event) => event.stopPropagation()}
                                >
                                    {entry.name}
                                </a>
                            </h3>
                        ) : (
                            <h3 className="da-qtitle">{entry.name}</h3>
                        )}
                    </div>
                    <div className="da-chips da-fiche-links">
                        {levelLabel ? <span className="da-coord">{levelLabel}</span> : null}
                        <DungeonFlags entry={entry} guildId={guildId} onOpenBoss={onOpenBoss} />
                        {entry.isPartyQuest ? (
                            <span className="da-fiche-flag" title="Quête de groupe">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={PARTY_QUEST_ICON} alt="" loading="lazy" />
                                Quête de groupe
                            </span>
                        ) : null}
                        {entry.isDungeon ? <span className="da-coord">Donjon</span> : null}
                        {entry.isOptional ? <span className="da-coord">Optionnel</span> : null}
                        {originHref ? (
                            <Link href={originHref} className="da-fiche-link">
                                {entry.originDofusName ?? "Voir le Dofus"}
                            </Link>
                        ) : null}
                        {entry.noobsUrl && (
                            <a
                                href={entry.noobsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-fiche-link"
                                title="Fiche DofusPourLesNoobs"
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/assets/brands/dofuspourlesnoobs.png" alt="" width={14} height={14} loading="lazy" />
                                Noobs
                            </a>
                        )}
                        {entry.dofusdbUrl && (
                            <a
                                href={entry.dofusdbUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-fiche-link"
                                title="Fiche DofusDB"
                            >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/assets/brands/dofusdb.png" alt="" width={14} height={14} loading="lazy" />
                                DofusDB
                            </a>
                        )}
                        <button
                            type="button"
                            className={`da-fiche-icon-btn${here ? " is-active" : ""}`}
                            onClick={(event) => {
                                event.stopPropagation();
                                onBookmark(entry);
                            }}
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
                    <DofusPrereqHints
                        evaluation={evaluation}
                        origin={entry}
                        onGoToPrereq={onGoToPrereq}
                    />
                )}
            </div>
        </div>
    );
}

function DofusPrereqHints({
    evaluation,
    origin,
    onGoToPrereq,
}: {
    evaluation: DofusPrereqEvaluation;
    origin: TreeEntry;
    onGoToPrereq: (ref: DofusPrereqRef, origin: TreeEntry) => void;
}) {
    if (!evaluation.blocked) return null;
    const renderRef = (ref: DofusPrereqRef, suffix = "") => (
        <button
            key={`${ref.questId}-${suffix}`}
            type="button"
            className="da-fiche-prereq-link"
            onClick={(event) => {
                event.stopPropagation();
                onGoToPrereq(ref, origin);
            }}
            title={`Aller à la quête prérequise : ${ref.name}`}
        >
            {ref.name}
        </button>
    );
    return (
        <div className="da-fiche-prereq-hints" data-prereq-hints="true">
            {evaluation.missingAnd.length > 0 && (
                <p className="da-fiche-prereq-line">
                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="da-fiche-prereq-label">À terminer avant :</span>
                    {evaluation.missingAnd.map((ref) => renderRef(ref, "and"))}
                </p>
            )}
            {evaluation.missingOr.map((group, index) => (
                <p className="da-fiche-prereq-line" key={`or-${index}`}>
                    <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="da-fiche-prereq-label">{"L'une de :"}</span>
                    {group.map((ref) => renderRef(ref, `or-${index}`))}
                </p>
            ))}
        </div>
    );
}

function DofusLinkRow({
    entry,
    guildId,
    character,
    obtained,
    focused,
}: {
    entry: TreeEntry;
    guildId: string;
    character: string;
    obtained: boolean;
    focused?: boolean;
}) {
    const characterQuery = character !== "PRINCIPAL" ? `?character=${encodeURIComponent(character)}` : "";
    const href = entry.dofusTargetSlug
        ? `/dashboard/${guildId}/quetes-dofus/${entry.dofusTargetSlug}${characterQuery}`
        : null;
    const levelLabel =
        entry.minLevel && entry.maxLevel
            ? `Niv. ${entry.minLevel}–${entry.maxLevel}`
            : entry.level
              ? `Niv. ${entry.level}`
              : null;

    return (
        <div
            id={entryDomId(entry.id)}
            className="da-row da-row-dofus"
            data-kind="dofus"
            data-state={obtained ? "done" : "todo"}
            data-focused={focused ? "true" : undefined}
        >
            <span className="da-node da-fiche-info-node" aria-hidden="true">{obtained ? "✓" : "•"}</span>
            <div className="da-card da-fiche-card da-fiche-dofus-card">
                <div className="da-fiche-row-head">
                    <div className="da-fiche-row-title min-w-0">
                        {entry.iconUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-dofus-icon" />
                        )}
                        <div className="min-w-0">
                            <span className="da-fiche-kicker">Dofus requis</span>
                            <h3 className="da-qtitle">Réaliser les étapes d&apos;obtention du {entry.name}</h3>
                        </div>
                    </div>
                    <div className="da-chips da-fiche-links">
                        {levelLabel ? <span className="da-coord">{levelLabel}</span> : null}
                        {obtained ? <span className="da-coord da-fiche-obtained">Obtenu</span> : null}
                        {href ? (
                            <Link href={href} className="da-fiche-link da-fiche-voir">
                                VOIR
                            </Link>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}

function BossFlagImage({ src, alt = "" }: { src?: string | null; alt?: string }) {
    const [failed, setFailed] = useState(false);
    const safeSrc = src && !failed ? src : DUNGEON_QUEST_ICON;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={safeSrc}
            alt={alt}
            loading="lazy"
            className="da-fiche-boss-icon"
            onError={() => setFailed(true)}
        />
    );
}

function DungeonFlags({
    entry,
    guildId,
    onOpenBoss,
}: {
    entry: TreeEntry;
    guildId: string;
    onOpenBoss: (dungeons: DofusFicheDungeon[], initialIndex: number) => void;
}) {
    if (entry.dungeons.length === 0) {
        if (!entry.isDungeonQuest) return null;
        return (
            <span className="da-fiche-flag" title="Quête de donjon">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                Quête de donjon
            </span>
        );
    }
    const multiple = entry.dungeons.length > 1;
    if (multiple) {
        return (
            <span className="da-fiche-dungeon-group">
                <span className="da-fiche-dungeon-count">Donjons ×{entry.dungeons.length}</span>
                {entry.dungeons.map((dungeon, index) => {
                    const bossLabel = dungeon.bossName || dungeon.name;
                    return (
                        <button
                            key={dungeon.key}
                            type="button"
                            className="da-fiche-flag da-fiche-flag-link da-fiche-dungeon-icon-btn"
                            onClick={(event) => {
                                event.stopPropagation();
                                onOpenBoss(entry.dungeons, index);
                            }}
                            aria-haspopup="dialog"
                            aria-label={`Ouvrir la fiche de ${bossLabel} (${dungeon.name})`}
                            title={`Donjon · ${dungeon.name} — ${bossLabel}`}
                        >
                            <BossFlagImage src={dungeon.imageUrl} alt={bossLabel} />
                        </button>
                    );
                })}
            </span>
        );
    }
    return (
        <>
            {entry.dungeons.map((dungeon, index) => {
                const href = dungeonFicheHref(guildId, {
                    id: dungeon.pageId ?? undefined,
                    slug: dungeon.slug ?? undefined,
                });
                const bossLabel = dungeon.bossName || dungeon.name;
                return (
                    <button
                        key={dungeon.key}
                        type="button"
                        className="da-fiche-flag da-fiche-flag-link"
                        onClick={(event) => {
                            event.stopPropagation();
                            onOpenBoss(entry.dungeons, index);
                        }}
                        aria-haspopup="dialog"
                        title={
                            href
                                ? `Quête de donjon — ouvrir la fiche de ${bossLabel}`
                                : `Quête de donjon — ${bossLabel}`
                        }
                    >
                        <BossFlagImage src={dungeon.imageUrl} alt={bossLabel} />
                        <span>Donjon · {dungeon.name}</span>
                    </button>
                );
            })}
        </>
    );
}

function FicheObjectiveRow({
    objective,
    depth,
}: {
    objective: DofusFicheObjective;
    depth: number;
}) {
    return (
        <div className="da-row" data-kind="objective" data-depth={depth}>
            <span className="da-node da-fiche-info-node" aria-hidden="true">•</span>
            <div className="da-card da-fiche-card da-fiche-objective-card">
                <div className="da-fiche-row-head">
                    <div className="da-fiche-row-title min-w-0">
                        <div className="min-w-0">
                            <span className="da-fiche-kicker">Objectif</span>
                            <h3 className="da-qtitle">{objective.name}</h3>
                        </div>
                    </div>
                    <div className="da-chips da-fiche-links">
                        {objective.level ? <span className="da-coord">Niv. {objective.level}</span> : null}
                        {objective.isDungeonQuest ? (
                            <span className="da-fiche-flag" title="Quête de donjon">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                                Quête de donjon
                            </span>
                        ) : null}
                        {objective.isPartyQuest ? (
                            <span className="da-fiche-flag" title="Quête de groupe">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={PARTY_QUEST_ICON} alt="" loading="lazy" />
                                Quête de groupe
                            </span>
                        ) : null}
                    </div>
                </div>
            </div>
        </div>
    );
}
