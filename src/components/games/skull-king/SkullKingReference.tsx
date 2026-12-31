"use client";

import React from "react";
import { X } from "lucide-react";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import {
    MiniGameButton,
    MiniGameIconButton,
} from "@/components/games/shell/MiniGamePrimitives";
import {
    SKULL_KING_REFERENCE,
    type SkullKingReferenceBlock,
    type SkullKingReferenceSection,
} from "@/lib/games/skull-king/reference-copy";

const REFERENCE_TITLE_ID = "skull-king-reference-title";
const REFERENCE_DESC_ID = "skull-king-reference-desc";

function sectionDomId(sectionId: string): string {
    return `skull-king-reference-${sectionId}`;
}

function ReferenceBlock({ block }: { block: SkullKingReferenceBlock }) {
    if (block.kind === "paragraph") {
        return <p className="da-sk-muted">{block.text}</p>;
    }
    if (block.kind === "note") {
        return <p className="da-sk-note">{block.text}</p>;
    }
    if (block.kind === "list") {
        return (
            <ul className="da-sk-config">
                {block.items.map((item, index) => (
                    <li key={index} className="da-sk-config-group">
                        <span className="da-sk-muted">
                            <span aria-hidden="true">• </span>
                            {item}
                        </span>
                    </li>
                ))}
            </ul>
        );
    }
    return (
        <dl className="da-sk-config">
            {block.rows.map((item, index) => (
                <div key={index} className="da-sk-config-group">
                    <dt className="da-sk-config-label">{item.label}</dt>
                    <dd className="da-sk-config-help">{item.text}</dd>
                </div>
            ))}
        </dl>
    );
}

function ReferenceSection({ section }: { section: SkullKingReferenceSection }) {
    const headingId = `${sectionDomId(section.id)}-title`;
    return (
        <section
            id={sectionDomId(section.id)}
            className="da-minijeux-panel da-sk-panel-pad"
            aria-labelledby={headingId}
        >
            <div className="da-sk-section-head">
                <h3 id={headingId} className="da-sk-section-title">
                    {section.title}
                </h3>
            </div>
            <p className="da-sk-muted">{section.lead}</p>
            <div className="da-minijeux-dialog-body">
                {section.blocks.map((block, index) => (
                    <ReferenceBlock key={index} block={block} />
                ))}
            </div>
        </section>
    );
}

/**
 * Aide et référence consultable du Roi des Crânes : règles complètes,
 * hiérarchie, barèmes, pouvoirs, cartes, chronos, options de salon et
 * glossaire. Réutilise la modale commune (role=dialog, aria-modal, Échap,
 * piège de focus et retour du focus) et reste lisible sur mobile.
 */
export function SkullKingReference({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const doc = SKULL_KING_REFERENCE;
    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId={REFERENCE_TITLE_ID}
            descriptionId={REFERENCE_DESC_ID}
            size="wide"
        >
            <header className="da-minijeux-dialog-head">
                <div>
                    <p className="da-sk-kicker">{doc.kicker}</p>
                    <h2 id={REFERENCE_TITLE_ID} className="da-minijeux-dialog-title">
                        {doc.title}
                    </h2>
                </div>
                <MiniGameIconButton
                    aria-label="Fermer l'aide et la référence"
                    onClick={onClose}
                >
                    <X size={18} aria-hidden="true" />
                </MiniGameIconButton>
            </header>

            <p id={REFERENCE_DESC_ID} className="da-sk-muted">
                {doc.lead}
            </p>

            <nav aria-label="Sommaire de l'aide et de la référence">
                <div className="da-sk-ability-options">
                    {doc.sections.map((section) => (
                        <a
                            key={section.id}
                            href={`#${sectionDomId(section.id)}`}
                            className="da-minijeux-btn"
                            data-variant="ghost"
                        >
                            {section.title}
                        </a>
                    ))}
                </div>
            </nav>

            <div className="da-minijeux-dialog-body">
                {doc.sections.map((section) => (
                    <ReferenceSection key={section.id} section={section} />
                ))}
            </div>

            <footer className="da-minijeux-dialog-foot">
                <MiniGameButton variant="ghost" onClick={onClose}>
                    Fermer
                </MiniGameButton>
            </footer>
        </MiniGameDialog>
    );
}
