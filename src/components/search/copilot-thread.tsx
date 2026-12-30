"use client";

import { Loader2 } from "lucide-react";
import type { CopilotResponse } from "@/lib/search/contract";
import { CopilotCardButton } from "@/components/search/copilot-card";
import {
    formatSourcesLine,
    normalizeCards,
    normalizeSuggestions,
} from "@/components/search/copilot-format";
import styles from "@/components/search/copilot.module.css";

export type CopilotExchangeStatus = "pending" | "answered" | "error" | "cancelled";

export type CopilotExchange = {
    id: string;
    question: string;
    status: CopilotExchangeStatus;
    response?: CopilotResponse;
    errorMessage?: string;
};

interface CopilotThreadProps {
    messages: CopilotExchange[];
    pending: boolean;
    onOpenCard: (href: string) => void;
    onAskSuggestion: (question: string) => void;
}

interface CopilotAnswerProps {
    response: CopilotResponse;
    onOpenCard: (href: string) => void;
    onAskSuggestion: (question: string) => void;
}

function CopilotAnswer({ response, onOpenCard, onAskSuggestion }: CopilotAnswerProps) {
    const cards = normalizeCards(response.cards);
    const suggestions = normalizeSuggestions(response.suggestions);
    const sourcesLine = formatSourcesLine(response.sources);
    const answer = typeof response.answer === "string" ? response.answer.trim() : "";

    return (
        <>
            {answer ? (
                <p className={styles.answerText}>{answer}</p>
            ) : cards.length === 0 ? (
                <p className={styles.answerText}>Aucun résultat pour cette question.</p>
            ) : null}

            {cards.length > 0 && (
                <div className={styles.cards}>
                    {cards.map((card) => (
                        <CopilotCardButton key={card.id} card={card} onOpen={onOpenCard} />
                    ))}
                </div>
            )}

            {sourcesLine && <p className={styles.sources}>{sourcesLine}</p>}

            {suggestions.length > 0 && (
                <div className={styles.suggestionChips} aria-label="Suggestions de suivi">
                    {suggestions.map((suggestion) => (
                        <button
                            key={suggestion}
                            type="button"
                            data-copilot-action="true"
                            className={styles.chip}
                            onClick={() => onAskSuggestion(suggestion)}
                        >
                            {suggestion}
                        </button>
                    ))}
                </div>
            )}
        </>
    );
}

export function CopilotThread({ messages, pending, onOpenCard, onAskSuggestion }: CopilotThreadProps) {
    return (
        <div
            role="log"
            aria-live="polite"
            aria-busy={pending}
            aria-label="Fil de conversation du copilote"
            className={styles.thread}
        >
            {messages.map((message) => (
                <article key={message.id} className={styles.exchange}>
                    <p className={styles.question}>
                        <span className={styles.role}>Vous</span>
                        <span className={styles.questionText}>{message.question}</span>
                    </p>
                    {message.status !== "cancelled" && (
                        <div className={styles.assistant}>
                            <span className={styles.role}>Copilote</span>
                            {message.status === "pending" && (
                                <p className={styles.pending}>
                                    <Loader2 className={styles.spinner} aria-hidden="true" />
                                    Recherche en cours…
                                </p>
                            )}
                            {message.status === "error" && (
                                <p className={styles.error}>{message.errorMessage ?? "Recherche indisponible, réessaie"}</p>
                            )}
                            {message.status === "answered" && message.response && (
                                <CopilotAnswer
                                    response={message.response}
                                    onOpenCard={onOpenCard}
                                    onAskSuggestion={onAskSuggestion}
                                />
                            )}
                        </div>
                    )}
                </article>
            ))}
        </div>
    );
}
