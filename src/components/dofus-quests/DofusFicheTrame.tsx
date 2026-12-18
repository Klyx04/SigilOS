"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { toggleQuestStatus } from "@/server/actions/dofus-quest-actions";
import { dungeonFicheHref } from "@/lib/dungeon-fiche";
import {
    buildQuestTree,
    isAchievement,
    nodeProgress,
    questProgress,
    type QuestTreeEntry,
} from "@/lib/dofus-quest-tree";
import type {
    DofusFicheChain,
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

/**
 * Fiche Dofus en DA Gouache Wakfu, alignée sur le **DofusDex du client** :
 * sections Prérequis / Étapes, ponts vers les autres Dofus (VOIR), succès/blocs,
 * quêtes jouables (avec drapeaux Quête de donjon / Quête de groupe), PNJ et objectifs.
 */
export function DofusFicheTrame({
    guildId,
    character,
    chains,
    obtainedDofusSlugs = {},
}: {
    guildId: string;
    character: string;
    chains: DofusFicheChain[];
    obtainedDofusSlugs?: Record<string, boolean>;
}) {
    const [statuses, setStatuses] = useState<Map<string, DofusFicheStatus>>(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        return map;
    });
    const [, startTransition] = useTransition();
    const [blockOverrides, setBlockOverrides] = useState<Record<string, boolean>>({});

    const setAllBlocksOpen = (open: boolean) => {
        const next: Record<string, boolean> = {};
        for (const chain of chains) {
            for (const entry of chain.entries) {
                if (entry.entryKind === "ACHIEVEMENT") next[entry.id] = open;
            }
        }
        setBlockOverrides(next);
    };

    const toggleBlock = (id: string, currentlyOpen: boolean) => {
        setBlockOverrides((prev) => ({ ...prev, [id]: !currentlyOpen }));
    };

    useEffect(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        setStatuses(map);
    }, [chains]);

    const chainsWithStatus = useMemo(
        () =>
            chains.map((chain) => ({
                ...chain,
                entries: chain.entries.map((entry) => ({
                    ...entry,
                    status: statuses.get(entry.id) ?? entry.status,
                })) as TreeEntry[],
            })),
        [chains, statuses]
    );

    const handleToggle = (entry: DofusFicheEntry) => {
        if (entry.entryKind === "ACHIEVEMENT" || entry.isDofusLink || entry.isNpc) return;
        const current = statuses.get(entry.id) ?? entry.status;
        const next: DofusFicheStatus = current === "COMPLETED" ? "NOT_STARTED" : "COMPLETED";
        setStatuses((prev) => {
            const map = new Map(prev);
            map.set(entry.id, next);
            return map;
        });
        startTransition(async () => {
            const res = await toggleQuestStatus(guildId, entry.id, next, character);
            if (res.success) {
                if (next === "COMPLETED") toast.success("Quête validée");
            } else {
                toast.error(res.error || "Erreur de mise à jour");
                setStatuses((prev) => {
                    const map = new Map(prev);
                    map.set(entry.id, current);
                    return map;
                });
            }
        });
    };

    if (chainsWithStatus.length === 0) {
        return <p className="da-hub-empty">Aucune trame officielle pour ce Dofus.</p>;
    }

    const hasAchievements = chainsWithStatus.some((chain) =>
        chain.entries.some((entry) => entry.entryKind === "ACHIEVEMENT"),
    );

    return (
        <div className="flex flex-col gap-6">
            {hasAchievements && (
                <div className="da-fiche-toolbar">
                    <p className="da-fiche-toolbar-hint">
                        Les succès terminés sont repliés par défaut pour limiter le défilement.
                    </p>
                    <div className="da-fiche-toolbar-actions">
                        <button type="button" className="da-fiche-toolbar-btn" onClick={() => setAllBlocksOpen(false)}>
                            Tout replier
                        </button>
                        <button type="button" className="da-fiche-toolbar-btn" onClick={() => setAllBlocksOpen(true)}>
                            Tout déplier
                        </button>
                    </div>
                </div>
            )}
            {chainsWithStatus.map((chain) => {
                const tree = buildQuestTree(chain.entries);
                const doneSet = new Set(
                    chain.entries.filter((entry) => entry.status === "COMPLETED").map((entry) => entry.id)
                );
                const progress = questProgress(tree, doneSet);
                const copy = SECTION_COPY[chain.sectionType] ?? {
                    title: chain.sectionName,
                    hint: "Trame officielle du client.",
                };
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
                                <span>{progress.completed}/{progress.total}</span>
                            </span>
                        </header>
                        <div className="da-rail da-fiche-rail">
                            {tree.roots.map((root) => (
                                <FicheTreeRow
                                    key={root.id}
                                    entry={root}
                                    tree={tree}
                                    doneSet={doneSet}
                                    depth={0}
                                    guildId={guildId}
                                    character={character}
                                    obtainedDofusSlugs={obtainedDofusSlugs}
                                    openBlocks={blockOverrides}
                                    onToggleBlock={toggleBlock}
                                    onToggle={handleToggle}
                                />
                            ))}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}

type CombinedRow =
    | { kind: "entry"; order: number; entry: TreeEntry }
    | { kind: "objective"; order: number; objective: DofusFicheObjective };

function FicheTreeRow({
    entry,
    tree,
    doneSet,
    depth,
    guildId,
    character,
    obtainedDofusSlugs,
    openBlocks,
    onToggleBlock,
    onToggle,
}: {
    entry: TreeEntry;
    tree: FicheTree;
    doneSet: Set<string>;
    depth: number;
    guildId: string;
    character: string;
    obtainedDofusSlugs: Record<string, boolean>;
    openBlocks: Record<string, boolean>;
    onToggleBlock: (id: string, currentlyOpen: boolean) => void;
    onToggle: (entry: DofusFicheEntry) => void;
}) {
    if (entry.isDofusLink) {
        return (
            <DofusLinkRow
                entry={entry}
                guildId={guildId}
                character={character}
                obtained={Boolean(entry.dofusTargetSlug && obtainedDofusSlugs[entry.dofusTargetSlug])}
            />
        );
    }

    if (entry.isNpc) {
        return (
            <div className="da-row" data-kind="npc" data-depth={depth}>
                <span className="da-node da-fiche-info-node" aria-hidden="true">•</span>
                <div className="da-card da-fiche-card da-fiche-npc-card">
                    <div className="da-fiche-row-head">
                        <div className="da-fiche-row-title min-w-0">
                            {entry.iconUrl && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                            )}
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
        const subtree = nodeProgress(tree, entry, doneSet);
        const done = subtree.total > 0 && subtree.completed === subtree.total;
        const here = entry.status === "IN_PROGRESS";
        const state = done ? "done" : here ? "next" : "todo";
        const blockOpen = entry.id in openBlocks ? openBlocks[entry.id] : !done;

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
                        doneSet={doneSet}
                        depth={depth + 1}
                        guildId={guildId}
                        character={character}
                        obtainedDofusSlugs={obtainedDofusSlugs}
                        openBlocks={openBlocks}
                        onToggleBlock={onToggleBlock}
                        onToggle={onToggle}
                    />
                ) : (
                    <FicheObjectiveRow key={`objective-${row.objective.key}`} objective={row.objective} depth={depth + 1} />
                ),
            );

        return (
            <div className="da-fiche-ach" data-kind="achievement">
                <div className="da-row" data-state={state} data-here={here ? "true" : undefined} data-kind="achievement">
                    <span className="da-node da-fiche-ach-node" aria-hidden="true">{done ? "✓" : "★"}</span>
                    <div className="da-card da-fiche-card da-fiche-ach-card">
                        <div className="da-fiche-row-head">
                            <div className="da-fiche-row-title min-w-0">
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
                                {combined.length > 0 && (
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
                        <details className="da-fiche-more">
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
    const state = done ? "done" : here ? "next" : "todo";
    const levelLabel = entry.minLevel && entry.maxLevel && entry.minLevel !== entry.maxLevel
        ? `Niv. ${entry.minLevel}–${entry.maxLevel}`
        : entry.level || entry.minLevel
            ? `Niv. ${entry.level ?? entry.minLevel}`
            : null;

    return (
        <div
            className="da-row"
            data-state={state}
            data-here={here ? "true" : undefined}
            data-kind="quest"
            data-dungeon={entry.isDungeonQuest ? "true" : undefined}
            data-party={entry.isPartyQuest ? "true" : undefined}
            data-depth={depth}
        >
            <button
                type="button"
                className="da-node da-fiche-node"
                onClick={() => onToggle(entry)}
                aria-label={done ? `Dévalider ${entry.name}` : `Valider ${entry.name}`}
                title={done ? "Validée — cliquer pour annuler" : "Marquer comme validée"}
            >
                {done ? "✓" : ""}
            </button>
            <div className="da-card da-fiche-card da-fiche-quest-card">
                <div className="da-fiche-row-head">
                    <div className="da-fiche-row-title min-w-0">
                        {entry.iconUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                        )}
                        <h3 className="da-qtitle">{entry.name}</h3>
                    </div>
                    <div className="da-chips da-fiche-links">
                        {levelLabel ? <span className="da-coord">{levelLabel}</span> : null}
                        <DungeonFlags entry={entry} guildId={guildId} />
                        {entry.isPartyQuest ? (
                            <span className="da-fiche-flag" title="Quête de groupe">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={PARTY_QUEST_ICON} alt="" loading="lazy" />
                                Quête de groupe
                            </span>
                        ) : null}
                        {entry.isDungeon ? <span className="da-coord">Donjon</span> : null}
                        {entry.isOptional ? <span className="da-coord">Optionnel</span> : null}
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
                    </div>
                </div>
            </div>
        </div>
    );
}

function DofusLinkRow({
    entry,
    guildId,
    character,
    obtained,
}: {
    entry: TreeEntry;
    guildId: string;
    character: string;
    obtained: boolean;
}) {
    const characterQuery = character !== "PRINCIPAL" ? `?character=${encodeURIComponent(character)}` : "";
    const href = entry.dofusTargetSlug
        ? `/dashboard/${guildId}/quetes-dofus/${entry.dofusTargetSlug}${characterQuery}`
        : null;
    const levelLabel = entry.minLevel && entry.maxLevel
        ? `Niv. ${entry.minLevel}–${entry.maxLevel}`
        : entry.level
            ? `Niv. ${entry.level}`
            : null;

    return (
        <div className="da-row da-row-dofus" data-kind="dofus" data-state={obtained ? "done" : "todo"}>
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

function DungeonFlags({ entry, guildId }: { entry: TreeEntry; guildId: string }) {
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
    return (
        <>
            {entry.dungeons.slice(0, 3).map((dungeon) => {
                const href = dungeonFicheHref(guildId, {
                    id: dungeon.pageId ?? undefined,
                    slug: dungeon.slug ?? undefined,
                });
                const label = `Donjon · ${dungeon.name}`;
                const inner = (
                    <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={DUNGEON_QUEST_ICON} alt="" loading="lazy" />
                        <span>{label}</span>
                    </>
                );
                return href ? (
                    <a
                        key={dungeon.key}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="da-fiche-flag da-fiche-flag-link"
                        title={`Quête de donjon — ouvrir la fiche de ${dungeon.name}`}
                    >
                        {inner}
                    </a>
                ) : (
                    <span
                        key={dungeon.key}
                        className="da-fiche-flag"
                        title={`Quête de donjon — ${dungeon.name}`}
                    >
                        {inner}
                    </span>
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
