"use client";

import type { LocalSuggestion } from "@/components/search/copilot-local-suggestions";
import { CopilotIcon } from "@/components/search/copilot-icon";
import styles from "@/components/search/copilot.module.css";

interface CopilotLocalListProps {
    id: string;
    title: string;
    items: LocalSuggestion[];
    onSelect: (href: string) => void;
}

export function CopilotLocalList({ id, title, items, onSelect }: CopilotLocalListProps) {
    if (items.length === 0) return null;

    return (
        <section aria-labelledby={id}>
            <h2 id={id} className="da-command-group-heading">
                {title}
            </h2>
            <div className={styles.list}>
                {items.map((item) => (
                    <button
                        key={item.href + item.title}
                        type="button"
                        data-copilot-action="true"
                        className={`da-command-item ${styles.itemButton}`}
                        onClick={() => onSelect(item.href)}
                    >
                        <span className="da-command-icon">
                            <CopilotIcon src={item.iconSrc} />
                        </span>
                        <span className={styles.itemText}>
                            <span className={styles.itemTitle}>{item.title}</span>
                            <span className={styles.itemSubtitle}>{item.category}</span>
                        </span>
                    </button>
                ))}
            </div>
        </section>
    );
}
