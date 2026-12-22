"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight, UserRound } from "lucide-react";
import { MemberAvatar } from "@/components/shared/member-avatar";
import { getClass } from "@/lib/dofus-assets";
import { cn } from "@/lib/utils";

/**
 * Liste **unique** « compte → personnages » des vues membres du Rush (interne et
 * public connecté). Un compte est un groupe (principal + mules) ; chaque personnage
 * affiche son avatar, sa **classe**, son rôle (principal/mule), son état et son détail
 * de progression. Utilisée par Progression Donjons, Alignement, la fiche Dofus, etc.
 *
 * L'avatar est toujours contenu dans une pastille de taille fixe : un avatar Discord
 * ne peut plus jamais déborder du panneau (défaut mesuré sur Progression Donjons).
 */

export type RushAccountCharacterTone = "done" | "flag" | "todo" | "accent" | "muted";

export type RushAccountCharacterBadge = {
    label: string;
    tone: RushAccountCharacterTone;
};

export type RushAccountCharacterItem = {
    key: string;
    name: string;
    avatar?: string | null;
    /** Id ou libellé de classe (`iop`, `Feca`, `Féca`…), résolu par `getClass`. */
    classe?: string | null;
    isMain: boolean;
    isViewer?: boolean;
    /** Badge d'état compact (ex. « fait », « repère », « validée »). */
    badge?: RushAccountCharacterBadge | null;
    /** Ligne de détail sous le nom (progression, quête en cours…). */
    detail?: React.ReactNode;
    /** Contenu aligné à droite (compteur, bouton d'action…). */
    trailing?: React.ReactNode;
};

export type RushAccountCharacterGroup = {
    ownerKey: string;
    ownerLabel: string;
    characters: RushAccountCharacterItem[];
};

const BADGE_TONE: Record<RushAccountCharacterTone, string> = {
    done: "border-success/40 bg-success/10 text-success",
    flag: "border-warning/40 bg-warning/10 text-warning",
    todo: "border-border bg-elevated text-muted-foreground",
    accent: "border-accent/40 bg-accent/10 text-accent",
    muted: "border-border text-muted-foreground",
};

function ClassMark({ classe }: { classe?: string | null }) {
    const klass = classe ? getClass(classe) : null;
    if (!klass) return null;
    return (
        <>
            {/* eslint-disable-next-line @next/next/no-img-element -- icône de classe locale (asset Dofus) */}
            <img
                src={klass.icon}
                alt=""
                title={klass.name}
                className="h-3.5 w-3.5 shrink-0 object-contain"
            />
            <span className="shrink-0 text-[9px] font-medium text-muted-foreground">{klass.name}</span>
        </>
    );
}

export function RushAccountCharacters({
    groups,
    locale = "fr",
    defaultExpanded = false,
    collapsible = true,
    className,
    emptyLabel,
}: {
    groups: readonly RushAccountCharacterGroup[];
    locale?: "fr" | "en";
    /** Déplier d'emblée les comptes à plusieurs personnages. */
    defaultExpanded?: boolean;
    /** `false` : liste dépliée sans accordéon (modales de détail). */
    collapsible?: boolean;
    className?: string;
    emptyLabel?: string;
}) {
    const en = locale === "en";
    const idPrefix = useId();
    const [expanded, setExpanded] = useState<Set<string>>(
        () => new Set(defaultExpanded ? groups.filter((g) => g.characters.length > 1).map((g) => g.ownerKey) : [])
    );
    const autoExpanded = useRef<Set<string>>(
        new Set(defaultExpanded ? groups.filter((g) => g.characters.length > 1).map((g) => g.ownerKey) : [])
    );
    useEffect(() => {
        if (!defaultExpanded) return;
        const fresh = groups.filter(
            (group) => group.characters.length > 1 && !autoExpanded.current.has(group.ownerKey)
        );
        if (fresh.length === 0) return;
        for (const group of fresh) autoExpanded.current.add(group.ownerKey);
        setExpanded((prev) => new Set([...prev, ...fresh.map((group) => group.ownerKey)]));
    }, [groups, defaultExpanded]);

    if (groups.length === 0) {
        return emptyLabel ? (
            <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <UserRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {emptyLabel}
            </p>
        ) : null;
    }

    const toggle = (ownerKey: string) => {
        setExpanded((prev) => {
            const next = new Set(prev);
            if (next.has(ownerKey)) next.delete(ownerKey);
            else next.add(ownerKey);
            return next;
        });
    };

    return (
        <div className={cn("space-y-1", className)}>
            {groups.map((group, groupIndex) => {
                const count = group.characters.length;
                const multi = count > 1;
                const hasOnlyMules = !group.characters.some((character) => character.isMain);
                const showHeader = multi || hasOnlyMules;
                const open = !collapsible || !multi || expanded.has(group.ownerKey);
                const listId = `${idPrefix}-${groupIndex}`;
                return (
                    <div
                        key={group.ownerKey}
                        className="overflow-hidden rounded-[5px] border border-border bg-background/40"
                    >
                        {showHeader ? (
                            multi ? (
                                collapsible ? (
                                    <button
                                        type="button"
                                        onClick={() => toggle(group.ownerKey)}
                                        aria-expanded={open}
                                        aria-controls={listId}
                                        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-success/50"
                                    >
                                        {open ? (
                                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        ) : (
                                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        )}
                                        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground">
                                            {group.ownerLabel}
                                        </span>
                                        <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">
                                            {count} {en ? (count > 1 ? "characters" : "character") : `personnage${count > 1 ? "s" : ""}`}
                                        </span>
                                    </button>
                                ) : (
                                    <div className="flex w-full items-center gap-1.5 px-2 py-1.5">
                                        <UserRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground">
                                            {group.ownerLabel}
                                        </span>
                                        <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">
                                            {count} {en ? (count > 1 ? "characters" : "character") : `personnage${count > 1 ? "s" : ""}`}
                                        </span>
                                    </div>
                                )
                            ) : (
                                <div className="flex items-center gap-1.5 px-2 py-1.5">
                                    <UserRound className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground">
                                        {group.ownerLabel}
                                    </span>
                                    <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 py-0.5 text-[9px] font-semibold text-muted-foreground">
                                        {en ? "1 character" : "1 personnage"}
                                    </span>
                                </div>
                            )
                        ) : null}
                        <ul
                            id={listId}
                            className={cn(
                                "space-y-0.5 p-0.5",
                                showHeader && "border-t border-border/70",
                                !open && "hidden"
                            )}
                        >
                            {group.characters.map((character) => {
                                const badge = character.badge ?? null;
                                return (
                                    <li
                                        key={character.key}
                                        className="flex min-w-0 items-center gap-2 rounded-[4px] px-1.5 py-1"
                                    >
                                        <span className="grid h-6 w-6 shrink-0 place-items-center overflow-hidden rounded-full border border-border bg-elevated">
                                            <MemberAvatar
                                                src={character.avatar}
                                                name={character.name}
                                                className="h-full w-full"
                                                fallbackClassName="text-[9px] font-semibold text-muted-foreground"
                                            />
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                                <ClassMark classe={character.classe} />
                                                <span className="min-w-0 truncate text-[11px] font-semibold text-foreground">
                                                    {character.name}
                                                </span>
                                                {character.isMain ? (
                                                    multi ? (
                                                        <span className="shrink-0 rounded-[3px] border border-border bg-elevated px-1 text-[9px] text-muted-foreground">
                                                            {en ? "main" : "principal"}
                                                        </span>
                                                    ) : null
                                                ) : (
                                                    <span className="shrink-0 rounded-[3px] border border-info/30 bg-info/10 px-1 text-[9px] font-semibold text-info">
                                                        {en ? "mule" : "mule"}
                                                    </span>
                                                )}
                                                {character.isViewer ? (
                                                    <span className="shrink-0 rounded-[3px] border border-accent/40 bg-accent/10 px-1 text-[9px] font-semibold text-accent">
                                                        {en ? "you" : "toi"}
                                                    </span>
                                                ) : null}
                                            </p>
                                            {character.detail ? (
                                                <div className="break-words text-[10px] leading-snug text-muted-foreground">
                                                    {character.detail}
                                                </div>
                                            ) : null}
                                        </div>
                                        {badge ? (
                                            <span
                                                className={cn(
                                                    "shrink-0 rounded-[3px] border px-1 py-0.5 text-[9px] font-semibold",
                                                    BADGE_TONE[badge.tone]
                                                )}
                                            >
                                                {badge.label}
                                            </span>
                                        ) : null}
                                        {character.trailing ? <span className="shrink-0">{character.trailing}</span> : null}
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                );
            })}
        </div>
    );
}
