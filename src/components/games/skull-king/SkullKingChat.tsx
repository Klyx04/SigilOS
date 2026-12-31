"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Send } from "lucide-react";
import {
    SKULL_KING_CHAT_MAX_LENGTH,
    SKULL_KING_CHAT_MAX_MESSAGES,
    normalizeSkullKingChatAvatar,
    normalizeSkullKingChatName,
    normalizeSkullKingChatText,
    type SkullKingChatMessage,
} from "@/lib/games/skull-king/protocol";
import styles from "./skull-king-chat.module.css";

/** Valide un message reçu du socket (défense client, jamais faire confiance au payload). */
export function parseChatMessagePayload(payload: unknown): SkullKingChatMessage | null {
    if (!payload || typeof payload !== "object") return null;
    const raw = (payload as { message?: unknown }).message;
    if (!raw || typeof raw !== "object") return null;
    const record = raw as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim().slice(0, 64) : "";
    const text = normalizeSkullKingChatText(record.text);
    const at = typeof record.at === "number" && Number.isFinite(record.at) ? record.at : null;
    if (!id || !text || at === null) return null;
    const senderId =
        typeof record.senderId === "string" && record.senderId.length > 0
            ? record.senderId.slice(0, 64)
            : null;
    const avatar = normalizeSkullKingChatAvatar(record.avatar);
    return {
        id,
        senderId,
        name: normalizeSkullKingChatName(record.name),
        avatar,
        text,
        at,
    };
}

/** Valide l'historique reçu à l'attache ou à la synchro (liste bornée). */
export function parseChatHistoryPayload(payload: unknown): SkullKingChatMessage[] {
    if (!payload || typeof payload !== "object") return [];
    const raw = (payload as { messages?: unknown }).messages;
    if (!Array.isArray(raw)) return [];
    const result: SkullKingChatMessage[] = [];
    const seen = new Set<string>();
    for (const entry of raw.slice(-SKULL_KING_CHAT_MAX_MESSAGES)) {
        const message = parseChatMessagePayload({ message: entry });
        if (!message || seen.has(message.id)) continue;
        seen.add(message.id);
        result.push(message);
    }
    return result;
}

function isoTime(at: number): string | null {
    if (!Number.isFinite(at) || at <= 0) return null;
    try {
        return new Date(at).toISOString();
    } catch {
        return null;
    }
}

function avatarInitials(name: string): string {
    const words = name
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (words.length === 0) return "?";
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

function avatarTone(name: string): string {
    let total = 0;
    for (let index = 0; index < name.length; index += 1) {
        total = (total + name.charCodeAt(index) * (index + 1)) % 6;
    }
    return String(total);
}

function ChatAvatar({ name, avatar }: { name: string; avatar?: string | null }) {
    const [failed, setFailed] = useState(false);
    const safeAvatar = normalizeSkullKingChatAvatar(avatar);
    if (safeAvatar && !failed) {
        return (
            <span className={styles.avatar} data-sk-chat-avatar="image" aria-hidden="true">
                <img
                    src={safeAvatar}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    onError={() => setFailed(true)}
                />
            </span>
        );
    }
    return (
        <span
            className={styles.avatar}
            data-sk-chat-avatar="initials"
            data-tone={avatarTone(name)}
            aria-hidden="true"
        >
            {avatarInitials(name)}
        </span>
    );
}

export interface SkullKingChatProps {
    id?: string;
    messages: readonly SkullKingChatMessage[];
    /** Retourne `false` si l'envoi n'a pas pu être émis (le brouillon est conservé). */
    onSend: (text: string) => boolean | void;
    disabled?: boolean;
    busy?: boolean;
    isSpectator?: boolean;
    viewerId?: string | null;
    className?: string;
}

/**
 * Chat libre de la table (joueurs et spectateurs), complément du fil d'actions.
 * Texte échappé par React, entrée bornée à 180 caractères, liste en `role="log"`.
 */
export function SkullKingChat({
    id,
    messages,
    onSend,
    disabled = false,
    busy = false,
    isSpectator = false,
    viewerId = null,
    className,
}: SkullKingChatProps) {
    const [draft, setDraft] = useState("");
    const listRef = useRef<HTMLOListElement | null>(null);
    const stickToBottomRef = useRef(true);
    const listId = useId();
    const lastMessageId = messages.length > 0 ? messages[messages.length - 1].id : null;
    const isBusy = busy;
    const trimmed = draft.trim();
    const canSend = !disabled && !isBusy && trimmed.length > 0;

    useEffect(() => {
        const list = listRef.current;
        if (!list || !stickToBottomRef.current) return;
        list.scrollTop = list.scrollHeight;
    }, [messages.length, lastMessageId]);

    const handleScroll = () => {
        const list = listRef.current;
        if (!list) return;
        stickToBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 24;
    };

    const submitDraft = useCallback(() => {
        if (disabled || isBusy) return;
        const text = draft.trim();
        if (!text || text.length > SKULL_KING_CHAT_MAX_LENGTH) return;
        const accepted = onSend(text);
        if (accepted !== false) setDraft("");
    }, [disabled, draft, isBusy, onSend]);

    const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Escape") {
            event.currentTarget.blur();
            return;
        }
        if (event.key !== "Enter" || event.shiftKey) return;
        if (event.nativeEvent.isComposing) return;
        event.preventDefault();
        submitDraft();
    };

    const rootClass = [styles.root, className].filter(Boolean).join(" ");

    return (
        <div id={id} className={rootClass} data-sk-chat="true">
            {isSpectator ? (
                <p className={styles.note}>
                    Tu regardes la partie en spectateur : le chat reste ouvert à tous.
                </p>
            ) : null}
            {messages.length === 0 ? (
                <p className={styles.empty} role="status">
                    Aucun message pour le moment. Écris le premier.
                </p>
            ) : (
                <ol
                    id={listId}
                    ref={listRef}
                    className={styles.list}
                    role="log"
                    aria-live="polite"
                    aria-relevant="additions"
                    aria-label="Messages du chat"
                    onScroll={handleScroll}
                >
                    {messages.map((message) => {
                        const own = viewerId !== null && message.senderId === viewerId;
                        const iso = isoTime(message.at);
                        const localTime = iso
                            ? new Date(message.at).toLocaleTimeString("fr-FR", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                              })
                            : null;
                        return (
                            <li
                                key={message.id}
                                className={styles.message}
                                data-own={own ? "true" : undefined}
                                data-sk-chat-message={message.id}
                            >
                                <ChatAvatar name={message.name} avatar={message.avatar} />
                                <span className={styles.body}>
                                    <span className={styles.meta}>
                                        <span className={styles.name}>{message.name}</span>
                                        {iso ? (
                                            <time
                                                className={styles.time}
                                                dateTime={iso}
                                                suppressHydrationWarning
                                            >
                                                {localTime}
                                            </time>
                                        ) : null}
                                    </span>
                                    <span className={styles.text}>{message.text}</span>
                                </span>
                            </li>
                        );
                    })}
                </ol>
            )}
            <form
                className={styles.form}
                onSubmit={(event) => {
                    event.preventDefault();
                    submitDraft();
                }}
            >
                <div className={styles.field}>
                    <textarea
                        className={styles.input}
                        value={draft}
                        rows={1}
                        maxLength={SKULL_KING_CHAT_MAX_LENGTH}
                        aria-label="Message"
                        placeholder="Écrire un message…"
                        disabled={disabled || isBusy}
                        aria-describedby={`${listId}-counter`}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={handleKeyDown}
                    />
                    <span
                        id={`${listId}-counter`}
                        className={styles.counter}
                        data-limit={draft.length >= SKULL_KING_CHAT_MAX_LENGTH ? "true" : undefined}
                    >
                        {draft.length}/{SKULL_KING_CHAT_MAX_LENGTH}
                    </span>
                </div>
                <button
                    type="submit"
                    className={styles.send}
                    disabled={!canSend}
                    aria-busy={isBusy ? "true" : undefined}
                >
                    <Send size={14} aria-hidden="true" />
                    Envoyer
                </button>
            </form>
        </div>
    );
}

export default SkullKingChat;
