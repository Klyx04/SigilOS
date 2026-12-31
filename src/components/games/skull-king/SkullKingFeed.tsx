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
import type { SkullKingChatMessage } from "@/lib/games/skull-king/protocol";
import { SkullKingChat } from "./SkullKingChat";
import chatStyles from "./skull-king-chat.module.css";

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

export interface SkullKingFeedChatProps {
    messages: readonly SkullKingChatMessage[];
    onSend: (text: string) => boolean | void;
    disabled?: boolean;
    busy?: boolean;
    isSpectator?: boolean;
    viewerId?: string | null;
}

export interface SkullKingFeedProps {
    id?: string;
    entries: readonly SkullKingFeedEntry[];
    /** `sidebar` : colonne latérale desktop ; `sheet` : tiroir mobile dans la zone de jeu. */
    variant?: "sidebar" | "sheet";
    onClose?: () => void;
    className?: string;
    /** Chat libre de la table (onglet « Chat » à côté du fil d'actions). */
    chat?: SkullKingFeedChatProps;
}

/**
 * Fil de la partie : journal d'actions + chat libre des joueurs et spectateurs.
 * Desktop : panneau repliable à droite de la table. Mobile : feuille `da-sk-sheet`.
 */
export function SkullKingFeed({
    id,
    entries,
    variant = "sidebar",
    onClose,
    className,
    chat,
}: SkullKingFeedProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [tab, setTab] = useState<"actions" | "chat">("actions");
    const listRef = useRef<HTMLOListElement | null>(null);
    const stickToBottomRef = useRef(true);
    const listId = useId();
    const panelId = useId();
    const sheet = variant === "sheet";

    useEffect(() => {
        if (collapsed || tab !== "actions") return;
        const list = listRef.current;
        if (!list || !stickToBottomRef.current) return;
        list.scrollTop = list.scrollHeight;
    }, [entries, collapsed, tab]);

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
                        aria-controls={tab === "actions" ? listId : undefined}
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

            {chat ? (
                <div
                    className={chatStyles.tabs}
                    role="tablist"
                    aria-label="Actions et chat de la partie"
                    hidden={collapsed && !sheet}
                >
                    <button
                        type="button"
                        role="tab"
                        id={`${panelId}-tab-actions`}
                        className={chatStyles.tab}
                        aria-selected={tab === "actions"}
                        aria-controls={`${panelId}-panel-actions`}
                        data-active={tab === "actions" ? "true" : undefined}
                        data-sk-feed-tab="actions"
                        onClick={() => setTab("actions")}
                    >
                        Actions ({entries.length})
                    </button>
                    <button
                        type="button"
                        role="tab"
                        id={`${panelId}-tab-chat`}
                        className={chatStyles.tab}
                        aria-selected={tab === "chat"}
                        aria-controls={`${panelId}-panel-chat`}
                        data-active={tab === "chat" ? "true" : undefined}
                        data-sk-feed-tab="chat"
                        onClick={() => setTab("chat")}
                    >
                        Chat ({chat.messages.length})
                    </button>
                </div>
            ) : null}

            {chat && tab === "chat" ? (
                collapsed && !sheet ? null : (
                    <div
                        className={chatStyles.panel}
                        role="tabpanel"
                        id={`${panelId}-panel-chat`}
                        aria-labelledby={`${panelId}-tab-chat`}
                    >
                        <SkullKingChat
                            messages={chat.messages}
                            onSend={chat.onSend}
                            disabled={chat.disabled}
                            busy={chat.busy}
                            isSpectator={chat.isSpectator}
                            viewerId={chat.viewerId}
                        />
                    </div>
                )
            ) : entries.length === 0 ? (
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
                    aria-labelledby={chat ? `${panelId}-tab-actions` : undefined}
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
