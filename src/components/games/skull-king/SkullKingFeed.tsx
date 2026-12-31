"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
    ChevronDown,
    ChevronUp,
    Coins,
    Crown,
    Flag,
    Info,
    ScrollText,
    Shield,
    Sparkles,
    Swords,
    Target,
    Trophy,
    Users,
    X,
    type LucideIcon,
} from "lucide-react";
import { MiniGameButton, MiniGamePanel } from "@/components/games/shell/MiniGamePrimitives";
import type { SkullKingFeedEntry, SkullKingFeedKind } from "@/lib/games/skull-king/feed";

const FEED_ICONS: Readonly<Record<SkullKingFeedKind, LucideIcon>> = {
    system: Info,
    lobby: Users,
    round: Flag,
    bid: Target,
    stance: Shield,
    card: Swords,
    power: Sparkles,
    trick: Crown,
    score: Coins,
    end: Trophy,
};

export interface SkullKingFeedProps {
    id?: string;
    entries: readonly SkullKingFeedEntry[];
    /** `sidebar` : colonne latérale desktop ; `sheet` : tiroir mobile dans la zone de jeu. */
    variant?: "sidebar" | "sheet";
    onClose?: () => void;
    className?: string;
}

/**
 * Fil de la partie : journal d'actions (pas un chat libre).
 * Desktop : panneau repliable à droite de la table. Mobile : feuille `da-sk-sheet`.
 */
export function SkullKingFeed({
    id,
    entries,
    variant = "sidebar",
    onClose,
    className,
}: SkullKingFeedProps) {
    const [collapsed, setCollapsed] = useState(false);
    const listRef = useRef<HTMLOListElement | null>(null);
    const stickToBottomRef = useRef(true);
    const listId = useId();
    const sheet = variant === "sheet";

    useEffect(() => {
        if (collapsed) return;
        const list = listRef.current;
        if (!list || !stickToBottomRef.current) return;
        list.scrollTop = list.scrollHeight;
    }, [entries, collapsed]);

    const handleScroll = () => {
        const list = listRef.current;
        if (!list) return;
        stickToBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 24;
    };

    const rootClass = [
        "da-sk-feed",
        sheet ? "da-sk-sheet da-sk-feed-sheet" : "da-sk-feed-side",
        className,
    ]
        .filter(Boolean)
        .join(" ");

    return (
        <MiniGamePanel
            id={id}
            className={rootClass}
            data-sheet={sheet ? "feed" : undefined}
            data-collapsed={collapsed ? "true" : undefined}
            role="region"
            aria-label="Fil de la partie"
        >
            <div className="da-sk-feed-head">
                <div className="da-sk-feed-title">
                    <ScrollText size={15} aria-hidden="true" />
                    <span>Fil de la partie</span>
                    <span className="da-sk-feed-count" aria-label={`${entries.length} entrées`}>
                        {entries.length}
                    </span>
                </div>
                {sheet ? (
                    <MiniGameButton
                        variant="ghost"
                        size="sm"
                        onClick={onClose}
                        aria-label="Fermer le fil de la partie"
                    >
                        <X size={15} aria-hidden="true" />
                        Fermer
                    </MiniGameButton>
                ) : (
                    <MiniGameButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setCollapsed((value) => !value)}
                        aria-expanded={!collapsed}
                        aria-controls={listId}
                    >
                        {collapsed ? (
                            <ChevronDown size={15} aria-hidden="true" />
                        ) : (
                            <ChevronUp size={15} aria-hidden="true" />
                        )}
                        {collapsed ? "Déplier" : "Replier"}
                    </MiniGameButton>
                )}
            </div>

            {entries.length === 0 ? (
                collapsed && !sheet ? null : (
                    <p className="da-sk-feed-empty">
                        Les actions de la partie s&apos;afficheront ici.
                    </p>
                )
            ) : (
                <ol
                    id={listId}
                    ref={listRef}
                    className="da-sk-feed-list"
                    role="log"
                    aria-live="polite"
                    aria-relevant="additions"
                    aria-label="Actions de la partie"
                    hidden={collapsed && !sheet}
                    onScroll={handleScroll}
                >
                    {entries.map((entry) => {
                        const Icon = FEED_ICONS[entry.kind] ?? Info;
                        return (
                            <li
                                key={entry.id}
                                className="da-sk-feed-entry"
                                data-kind={entry.kind}
                                data-tone={entry.tone}
                            >
                                <span
                                    className="da-sk-feed-icon"
                                    data-tone={entry.tone}
                                    aria-hidden="true"
                                >
                                    <Icon size={14} aria-hidden="true" />
                                </span>
                                <span className="da-sk-feed-text">{entry.text}</span>
                            </li>
                        );
                    })}
                </ol>
            )}
        </MiniGamePanel>
    );
}

export default SkullKingFeed;
