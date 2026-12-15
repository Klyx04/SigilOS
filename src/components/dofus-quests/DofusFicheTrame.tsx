"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { toggleQuestStatus } from "@/server/actions/dofus-quest-actions";
import {
    buildQuestTree,
    isAchievement,
    nodeProgress,
    questProgress,
    type QuestTreeEntry,
} from "@/lib/dofus-quest-tree";
import type { DofusFicheChain, DofusFicheEntry, DofusFicheStatus } from "@/lib/dofus-fiche";

type TreeEntry = DofusFicheEntry & QuestTreeEntry;

/**
 * Fiche Dofus en DA Gouache Wakfu (style guide Rush) : la trame officielle
 * DofusDex, avec validation quête par quête et les liens DofusDB / DofusNoobs.
 * Aucun bandeau Metamob / Ordre / Progression, aucune synergie, aucun bloat.
 */
export function DofusFicheTrame({
    guildId,
    character,
    chains,
}: {
    guildId: string;
    character: string;
    chains: DofusFicheChain[];
}) {
    const [statuses, setStatuses] = useState<Map<string, DofusFicheStatus>>(() => {
        const map = new Map<string, DofusFicheStatus>();
        for (const chain of chains) for (const entry of chain.entries) map.set(entry.id, entry.status);
        return map;
    });
    const [, startTransition] = useTransition();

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
        if (entry.entryKind === "ACHIEVEMENT") return;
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

    return (
        <div className="flex flex-col gap-6">
            {chainsWithStatus.map((chain) => {
                const tree = buildQuestTree(chain.entries);
                const doneSet = new Set(
                    chain.entries.filter((entry) => entry.status === "COMPLETED").map((entry) => entry.id)
                );
                const progress = questProgress(tree, doneSet);
                return (
                    <section key={chain.id} className="da-fiche-section">
                        <header className="da-fiche-section-head">
                            <div className="min-w-0">
                                <p className="da-hub-eyebrow">
                                    {chain.sectionType === "DOFUSDEX_PREREQUISITE"
                                        ? "Prérequis officiels DofusDex"
                                        : "Trame officielle DofusDex"}
                                </p>
                                <h2 className="da-fiche-title">{chain.sectionName}</h2>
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

type FicheTree = ReturnType<typeof buildQuestTree<TreeEntry>>;

function FicheTreeRow({
    entry,
    tree,
    doneSet,
    depth,
    onToggle,
}: {
    entry: TreeEntry;
    tree: FicheTree;
    doneSet: Set<string>;
    depth: number;
    onToggle: (entry: DofusFicheEntry) => void;
}) {
    const children = tree.childrenByParent.get(entry.id) ?? [];
    const isContainer = isAchievement(entry);
    const subtree = isContainer ? nodeProgress(tree, entry, doneSet) : null;
    const done = isContainer ? subtree!.total > 0 && subtree!.completed === subtree!.total : entry.status === "COMPLETED";
    const here = entry.status === "IN_PROGRESS";
    const state = done ? "done" : here ? "next" : "todo";

    if (isContainer) {
        return (
            <div className="da-fiche-ach">
                <div className="da-row" data-state={state} data-here={here ? "true" : undefined}>
                    <span className="da-node" aria-hidden="true">{done ? "✓" : "★"}</span>
                    <div className="da-card da-fiche-card">
                        <div className="da-fiche-row-head">
                            <div className="da-fiche-row-title min-w-0">
                                {entry.iconUrl && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                                )}
                                <div className="min-w-0">
                                    <span className="da-fiche-kicker">Succès</span>
                                    <h3 className="da-qtitle">{entry.name}</h3>
                                </div>
                            </div>
                            {subtree && (
                                <span className="da-coord shrink-0">{subtree.completed}/{subtree.total}</span>
                            )}
                        </div>
                    </div>
                </div>
                {children.length > 0 && (
                    <div className="da-fiche-children">
                        {children.map((child) => (
                            <FicheTreeRow
                                key={child.id}
                                entry={child}
                                tree={tree}
                                doneSet={doneSet}
                                depth={depth + 1}
                                onToggle={onToggle}
                            />
                        ))}
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="da-row" data-state={state} data-here={here ? "true" : undefined}>
            <button
                type="button"
                className="da-node da-fiche-node"
                onClick={() => onToggle(entry)}
                aria-label={done ? `Dévalider ${entry.name}` : `Valider ${entry.name}`}
                title={done ? "Validée — cliquer pour annuler" : "Marquer comme validée"}
            >
                {done ? "✓" : ""}
            </button>
            <div className="da-card da-fiche-card">
                <div className="da-fiche-row-head">
                    <div className="da-fiche-row-title min-w-0">
                        {entry.iconUrl && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={entry.iconUrl} alt="" loading="lazy" className="da-fiche-quest-icon" />
                        )}
                        <h3 className="da-qtitle">{entry.name}</h3>
                    </div>
                    <div className="da-chips da-fiche-links">
                        {entry.level ? <span className="da-coord">Niv. {entry.level}</span> : null}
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
