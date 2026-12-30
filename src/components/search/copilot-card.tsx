"use client";

import { ChevronRight } from "lucide-react";
import type { CopilotCard } from "@/lib/search/contract";
import { CopilotIcon } from "@/components/search/copilot-icon";
import { normalizeFacts } from "@/components/search/copilot-format";
import styles from "@/components/search/copilot.module.css";

interface CopilotCardButtonProps {
    card: CopilotCard;
    onOpen: (href: string) => void;
}

export function CopilotCardButton({ card, onOpen }: CopilotCardButtonProps) {
    const facts = normalizeFacts(card.facts);

    return (
        <button
            type="button"
            data-copilot-action="true"
            className={styles.card}
            onClick={() => onOpen(card.href)}
        >
            <span className={`da-command-icon ${styles.cardIcon}`}>
                <CopilotIcon src={card.icon} />
            </span>
            <span className={styles.cardBody}>
                <span className={styles.cardTitle}>{card.title}</span>
                {card.subtitle && <span className={styles.cardSubtitle}>{card.subtitle}</span>}
                {facts.length > 0 && (
                    <span className={styles.facts}>
                        {facts.map((fact, index) => (
                            <span key={`${fact.label}-${index}`} className={styles.fact}>
                                <span className={styles.factLabel}>{fact.label}</span>
                                <span className={styles.factSeparator} aria-hidden="true">:</span>
                                <span className={styles.factValue}>{fact.value}</span>
                            </span>
                        ))}
                    </span>
                )}
            </span>
            <ChevronRight className={styles.cardChevron} aria-hidden="true" />
        </button>
    );
}
