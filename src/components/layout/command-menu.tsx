"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, Loader2, LogOut, Send } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { DiscordIcon } from "@/components/shared/icons";
import { DISCORD_INVITE_URL } from "@/lib/discord-invite";
import type { UserContext } from "@/server/actions/user-actions";
import { COPILOT_LIMITS } from "@/lib/search/contract";
import { requestCopilot } from "@/lib/search/copilot-client";
import { copilotErrorMessage, isInternalHref } from "@/components/search/copilot-format";
import { buildLocalSuggestions, filterLocalSuggestions } from "@/components/search/copilot-local-suggestions";
import { CopilotLocalList } from "@/components/search/copilot-local-list";
import { searchStaticIndex, type StaticIndexEntry } from "@/lib/search/static-index";
import { loadStaticIndex, staticFlagsFromContext } from "@/lib/search/static-index-client";
import { CopilotThread, type CopilotExchange } from "@/components/search/copilot-thread";
import styles from "@/components/search/copilot.module.css";

interface CommandMenuProps {
    guildId: string;
    user: UserContext;
}

const TYPING_HINT_ID = "copilot-typing-hint";

export function CommandMenu({ guildId, user }: CommandMenuProps) {
    const [open, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const [messages, setMessages] = React.useState<CopilotExchange[]>([]);
    const [pending, setPending] = React.useState(false);
    const [staticEntries, setStaticEntries] = React.useState<StaticIndexEntry[]>([]);
    const abortRef = React.useRef<AbortController | null>(null);
    const requestIdRef = React.useRef(0);
    const exchangeCounterRef = React.useRef(0);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const contentRef = React.useRef<HTMLDivElement | null>(null);
    const router = useRouter();

    React.useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((value) => !value);
            }
        };
        const openMenu = () => setOpen(true);
        document.addEventListener("keydown", down);
        document.addEventListener("open-command-menu", openMenu);
        return () => {
            document.removeEventListener("keydown", down);
            document.removeEventListener("open-command-menu", openMenu);
        };
    }, []);

    // Fermeture, démontage ou réouverture : le fil vit uniquement en mémoire React.
    React.useEffect(() => {
        if (open) return;
        abortRef.current?.abort();
        abortRef.current = null;
        requestIdRef.current += 1;
        setQuery("");
        setMessages([]);
        setPending(false);
    }, [open]);

    React.useEffect(() => {
        return () => {
            abortRef.current?.abort();
            requestIdRef.current += 1;
        };
    }, []);

    // Index statique (vague 3) : chargé une fois à l'ouverture, sans appel serveur privé.
    React.useEffect(() => {
        if (!open || staticEntries.length > 0) return;
        let cancelled = false;
        void loadStaticIndex().then((data) => {
            if (!cancelled && data) setStaticEntries(data.entries);
        });
        return () => {
            cancelled = true;
        };
    }, [open, staticEntries.length]);

    const localSuggestions = React.useMemo(
        () => buildLocalSuggestions(guildId, user),
        [guildId, user],
    );
    const staticFlags = React.useMemo(() => staticFlagsFromContext(user), [user]);

    const trimmedQuery = query.trim();
    const hasConversation = messages.length > 0;
    const lastMessage = messages[messages.length - 1];
    const degraded =
        lastMessage?.status === "error" ||
        (lastMessage?.status === "answered" && lastMessage.response?.degraded === true);

    const filteredLocalSuggestions = React.useMemo(
        () => filterLocalSuggestions(localSuggestions, query),
        [localSuggestions, query],
    );
    const staticSuggestions = React.useMemo(
        () =>
            trimmedQuery.length >= 2 && staticEntries.length > 0
                ? searchStaticIndex(staticEntries, query, { guildId, flags: staticFlags, limit: 8 })
                : [],
        [staticEntries, query, trimmedQuery, guildId, staticFlags],
    );

    React.useEffect(() => {
        if (!open) return;
        const node = contentRef.current;
        if (node) node.scrollTop = node.scrollHeight;
    }, [messages, pending, open]);

    const askCopilot = React.useCallback(
        async (rawQuestion: string) => {
            const question = rawQuestion.trim();
            if (!question) return;

            setQuery("");
            abortRef.current?.abort();
            const controller = new AbortController();
            abortRef.current = controller;
            const requestId = ++requestIdRef.current;
            const exchangeId = `exchange-${++exchangeCounterRef.current}`;

            setMessages((previous) => [
                ...previous.map((message) =>
                    message.status === "pending"
                        ? { ...message, status: "cancelled" as const }
                        : message,
                ),
                { id: exchangeId, question, status: "pending" },
            ]);
            setPending(true);
            inputRef.current?.focus();

            const result = await requestCopilot({ query: question, guildId, signal: controller.signal });
            if (requestId !== requestIdRef.current || controller.signal.aborted) return;

            abortRef.current = null;
            setPending(false);

            if (result.ok) {
                setMessages((previous) =>
                    previous.map((message) =>
                        message.id === exchangeId
                            ? { ...message, status: "answered", response: result.response }
                            : message,
                    ),
                );
                return;
            }

            if (result.reason === "aborted") {
                setMessages((previous) =>
                    previous.map((message) =>
                        message.id === exchangeId ? { ...message, status: "cancelled" } : message,
                    ),
                );
                return;
            }

            const errorMessage = copilotErrorMessage(result.reason) ?? "Recherche indisponible, réessaie";
            setMessages((previous) =>
                previous.map((message) =>
                    message.id === exchangeId
                        ? { ...message, status: "error", errorMessage }
                        : message,
                ),
            );
        },
        [guildId],
    );

    const runLocalCommand = React.useCallback(
        (href: string) => {
            if (!isInternalHref(href)) return;
            setOpen(false);
            setQuery("");
            router.push(href);
        },
        [router],
    );

    const openCard = React.useCallback(
        (href: string) => {
            if (!isInternalHref(href)) return;
            setOpen(false);
            setQuery("");
            router.push(href);
        },
        [router],
    );

    const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        void askCopilot(query);
    };

    const handleInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown") {
            const container = contentRef.current;
            const first = container?.querySelector<HTMLElement>('[data-copilot-action="true"]:not([disabled])');
            if (first) {
                event.preventDefault();
                first.focus();
            }
        }
    };

    const handleContentKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const actions = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>('[data-copilot-action="true"]:not([disabled])'),
        );
        if (actions.length === 0) return;

        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const index = active ? actions.indexOf(active) : -1;

        if (index === -1) {
            if (event.key === "ArrowDown" || event.key === "Home") {
                event.preventDefault();
                actions[0].focus();
            }
            return;
        }

        if (event.key === "ArrowDown") {
            event.preventDefault();
            if (index < actions.length - 1) actions[index + 1].focus();
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            if (index === 0) inputRef.current?.focus();
            else actions[index - 1].focus();
        } else if (event.key === "Home") {
            event.preventDefault();
            actions[0].focus();
        } else if (event.key === "End") {
            event.preventDefault();
            actions[actions.length - 1].focus();
        }
    };

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                showCloseButton={false}
                className={`da-modal da-portal da-command-modal ${styles.modal} w-[min(calc(100vw-2rem),42rem)] max-w-[42rem] gap-0 overflow-hidden p-0`}
            >
                <DialogTitle className="sr-only">Copilote de recherche</DialogTitle>
                <DialogDescription className="sr-only">
                    Pose une question sur les pages, les membres, la documentation et les données de jeu, ou
                    navigue vers une page du tableau de bord.
                </DialogDescription>

                <form className={`da-command-input ${styles.inputBar}`} onSubmit={handleSubmit} role="search">
                    <Search className={styles.searchIcon} aria-hidden="true" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        onKeyDown={handleInputKeyDown}
                        placeholder={hasConversation ? "Pose une autre question…" : "Cherche une page ou pose une question…"}
                        aria-label="Recherche ou question au copilote"
                        aria-describedby={trimmedQuery ? TYPING_HINT_ID : undefined}
                        maxLength={COPILOT_LIMITS.maxQueryLength}
                        autoComplete="off"
                        enterKeyHint="send"
                        className={styles.input}
                        autoFocus
                    />
                    {pending && <Loader2 className={styles.spinner} aria-hidden="true" />}
                    <button
                        type="submit"
                        className={styles.sendButton}
                        disabled={trimmedQuery.length === 0}
                        aria-label="Demander au copilote"
                        title="Entrée pour demander au copilote"
                    >
                        <Send className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <kbd className="da-command-kbd hidden sm:inline-flex">Échap</kbd>
                </form>

                {trimmedQuery.length > 0 && (
                    <div id={TYPING_HINT_ID} className={styles.typingHint}>
                        <kbd className="da-command-kbd">↵</kbd>
                        Entrée pour demander au copilote
                    </div>
                )}

                <div ref={contentRef} className={styles.scroll} onKeyDown={handleContentKeyDown}>
                    {hasConversation ? (
                        <>
                            <CopilotThread
                                messages={messages}
                                pending={pending}
                                onOpenCard={openCard}
                                onAskSuggestion={(suggestion) => {
                                    void askCopilot(suggestion);
                                }}
                            />
                            {degraded && (
                                <div className={styles.fallback}>
                                    <CopilotLocalList
                                        id="copilot-fallback-heading"
                                        title="Ou navigue vers une page"
                                        items={filteredLocalSuggestions}
                                        onSelect={runLocalCommand}
                                    />
                                    <CopilotLocalList
                                        id="copilot-fallback-static-heading"
                                        title="Résultats instantanés"
                                        items={staticSuggestions}
                                        onSelect={runLocalCommand}
                                    />
                                </div>
                            )}
                        </>
                    ) : (
                        <>
                            {filteredLocalSuggestions.length > 0 && (
                                <CopilotLocalList
                                    id="copilot-suggestions-heading"
                                    title={trimmedQuery.length > 0 ? "Pages correspondantes" : "Suggestions"}
                                    items={filteredLocalSuggestions}
                                    onSelect={runLocalCommand}
                                />
                            )}
                            {staticSuggestions.length > 0 && (
                                <CopilotLocalList
                                    id="copilot-static-heading"
                                    title="Résultats instantanés"
                                    items={staticSuggestions}
                                    onSelect={runLocalCommand}
                                />
                            )}
                            {filteredLocalSuggestions.length === 0 && staticSuggestions.length === 0 && (
                                <div className={styles.empty}>
                                    Aucune page pour « {trimmedQuery} ». Appuie sur Entrée pour demander au copilote.
                                </div>
                            )}

                            {trimmedQuery.length === 0 && (
                                <>
                                    <div className={styles.separator} role="separator" />
                                    <div className={styles.list}>
                                        <button
                                            type="button"
                                            data-copilot-action="true"
                                            className={`da-command-item ${styles.itemButton} ${styles.logout}`}
                                            onClick={() => runLocalCommand("/api/auth/signout")}
                                        >
                                            <span className="da-command-icon">
                                                <LogOut className="h-4 w-4" aria-hidden="true" />
                                            </span>
                                            <span className={styles.itemTitle}>Déconnexion</span>
                                        </button>
                                    </div>
                                </>
                            )}
                        </>
                    )}
                </div>

                <div className={`da-command-foot ${styles.foot}`}>
                    <span>Copilote de recherche</span>
                    <span className={styles.footKeys}>
                        <span>
                            <kbd className="da-command-kbd">↑↓</kbd> naviguer
                        </span>
                        <span>
                            <kbd className="da-command-kbd">↵</kbd> demander
                        </span>
                        <a
                            href={DISCORD_INVITE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={styles.helpLink}
                        >
                            <DiscordIcon className="h-3.5 w-3.5" />
                            Besoin d&apos;aide ?
                        </a>
                    </span>
                </div>
            </DialogContent>
        </Dialog>
    );
}
