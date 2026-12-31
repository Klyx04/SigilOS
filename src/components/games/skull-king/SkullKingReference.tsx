"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
    BookMarked,
    BookOpen,
    Calculator,
    Clock,
    Compass,
    GalleryHorizontalEnd,
    Layers3,
    Lightbulb,
    Settings,
    Sparkle,
    Sparkles,
    X,
    type LucideIcon,
} from "lucide-react";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import {
    MiniGameButton,
    MiniGameIconButton,
} from "@/components/games/shell/MiniGamePrimitives";
import {
    SKULL_KING_REFERENCE,
    type SkullKingReferenceBlock,
    type SkullKingReferenceCardGroup,
    type SkullKingReferenceSection,
    type SkullKingReferenceStat,
} from "@/lib/games/skull-king/reference-copy";
import { cardAssetUrl } from "@/lib/games/skull-king/protocol";
import { safeCardName } from "./SkullKingCard";
import styles from "./skull-king-reference.module.css";

const REFERENCE_TITLE_ID = "skull-king-reference-title";
const REFERENCE_DESC_ID = "skull-king-reference-desc";
const HERO_ILLUSTRATION = "/images/songes-bosses/230_Le Chouque.png";

const SECTION_ICONS: Record<string, LucideIcon> = {
    deroulement: Compass,
    hierarchie: Layers3,
    scores: Calculator,
    pouvoirs: Sparkles,
    cartes: GalleryHorizontalEnd,
    chronos: Clock,
    salon: Settings,
    glossaire: BookMarked,
};

function sectionDomId(sectionId: string): string {
    return `skull-king-reference-${sectionId}`;
}

function statTone(value: string): "good" | "bad" | undefined {
    if (value.startsWith("+")) return "good";
    if (value.startsWith("−") || value.startsWith("-")) return "bad";
    return undefined;
}

function ReferenceStats({ stats }: { stats: readonly SkullKingReferenceStat[] }) {
    return (
        <ul className={styles.stats}>
            {stats.map((stat) => (
                <li key={`${stat.label}-${stat.value}`} className={styles.stat}>
                    <span className={styles.statLabel}>{stat.label}</span>
                    <span
                        className={styles.statValue}
                        data-tone={statTone(stat.value)}
                    >
                        {stat.value}
                    </span>
                </li>
            ))}
        </ul>
    );
}

function ReferenceCardGroups({
    groups,
}: {
    groups: readonly SkullKingReferenceCardGroup[];
}) {
    return (
        <div className={styles.cardGroups}>
            {groups.map((group) => (
                <div
                    key={group.title}
                    className={styles.cardGroup}
                    role="group"
                    aria-label={group.title}
                >
                    <p className={styles.groupTitle}>{group.title}</p>
                    <ul className={styles.cardGrid}>
                        {group.cards.map((card) => {
                            const name = card.caption ?? safeCardName(card.id);
                            return (
                                <li key={card.id} className={styles.cardItem}>
                                    <figure className={styles.cardFigure}>
                                        <img
                                            className={styles.cardImg}
                                            src={cardAssetUrl(card.id, 280)}
                                            alt={`Carte ${name}`}
                                            width={280}
                                            height={435}
                                            loading="lazy"
                                            decoding="async"
                                            draggable={false}
                                        />
                                        <figcaption className={styles.cardCaption}>
                                            {name}
                                        </figcaption>
                                    </figure>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </div>
    );
}

function ReferenceBlock({ block }: { block: SkullKingReferenceBlock }) {
    if (block.kind === "paragraph") {
        return (
            <div className={styles.block}>
                {block.heading ? (
                    <h4 className={styles.blockHeading}>{block.heading}</h4>
                ) : null}
                <p className={styles.paragraph}>{block.text}</p>
            </div>
        );
    }
    if (block.kind === "note") {
        return (
            <aside className={styles.callout}>
                <Lightbulb
                    className={styles.calloutIcon}
                    size={16}
                    aria-hidden="true"
                />
                <div className={styles.calloutBody}>
                    <p className={styles.calloutTitle}>À retenir</p>
                    <p className={styles.calloutText}>{block.text}</p>
                </div>
            </aside>
        );
    }
    if (block.kind === "list") {
        return (
            <div className={styles.block}>
                {block.heading ? (
                    <h4 className={styles.blockHeading}>{block.heading}</h4>
                ) : null}
                <ul className={styles.pointList}>
                    {block.items.map((item, index) => (
                        <li key={index} className={styles.pointCard}>
                            <Sparkle
                                className={styles.pointIcon}
                                size={14}
                                aria-hidden="true"
                            />
                            <span className={styles.pointText}>{item}</span>
                        </li>
                    ))}
                </ul>
            </div>
        );
    }
    return (
        <div className={styles.block}>
            {block.heading ? (
                <h4 className={styles.blockHeading}>{block.heading}</h4>
            ) : null}
            <dl className={styles.rowGrid}>
                {block.rows.map((row, index) => (
                    <div
                        key={index}
                        className={styles.rowCard}
                        data-card={row.cardId ? "true" : undefined}
                    >
                        <dt className={styles.rowTerm}>
                            {row.cardId ? (
                                <img
                                    className={styles.rowThumb}
                                    src={cardAssetUrl(row.cardId, 280)}
                                    alt={`Carte ${safeCardName(row.cardId)}`}
                                    width={280}
                                    height={435}
                                    loading="lazy"
                                    decoding="async"
                                    draggable={false}
                                />
                            ) : null}
                            <span className={styles.rowLabel}>{row.label}</span>
                        </dt>
                        <dd className={styles.rowText}>{row.text}</dd>
                    </div>
                ))}
            </dl>
        </div>
    );
}

function ReferenceSection({
    section,
    index,
    total,
}: {
    section: SkullKingReferenceSection;
    index: number;
    total: number;
}) {
    const Icon = SECTION_ICONS[section.id] ?? BookOpen;
    const headingId = `${sectionDomId(section.id)}-title`;
    return (
        <section
            id={sectionDomId(section.id)}
            className={styles.section}
            aria-labelledby={headingId}
        >
            <header className={styles.sectionHead}>
                <span className={styles.sectionIcon} aria-hidden="true">
                    <Icon size={18} />
                </span>
                <div className={styles.sectionHeadText}>
                    <span className={styles.sectionIndex}>
                        Section {String(index + 1).padStart(2, "0")} /{" "}
                        {String(total).padStart(2, "0")}
                    </span>
                    <h3 id={headingId} className={styles.sectionTitle}>
                        {section.title}
                    </h3>
                </div>
            </header>
            <p className={styles.sectionLead}>{section.lead}</p>
            {section.stats && section.stats.length > 0 ? (
                <ReferenceStats stats={section.stats} />
            ) : null}
            {section.cardGroups && section.cardGroups.length > 0 ? (
                <ReferenceCardGroups groups={section.cardGroups} />
            ) : null}
            {section.blocks.map((block, blockIndex) => (
                <ReferenceBlock key={blockIndex} block={block} />
            ))}
        </section>
    );
}

/**
 * Aide et référence consultable du Chouque : fiche illustrée (portrait du
 * Chouque, vignettes de cartes, repères chiffrés), sommaire ancré par section,
 * règles complètes, hiérarchie, barèmes, pouvoirs, cartes, chronos, options
 * de salon et glossaire. Réutilise la modale commune (role=dialog, aria-modal,
 * Échap, piège de focus et retour du focus) et reste lisible sur mobile.
 */
export function SkullKingReference({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    const doc = SKULL_KING_REFERENCE;
    const [activeSection, setActiveSection] = useState(doc.sections[0]?.id ?? "");

    useEffect(() => {
        if (open) setActiveSection(doc.sections[0]?.id ?? "");
    }, [open, doc.sections]);

    const jumpToSection = useCallback(
        (event: React.MouseEvent<HTMLAnchorElement>, sectionId: string) => {
            event.preventDefault();
            setActiveSection(sectionId);
            const target = document.getElementById(sectionDomId(sectionId));
            if (!target || typeof target.scrollIntoView !== "function") return;
            const reduceMotion =
                typeof window !== "undefined" &&
                typeof window.matchMedia === "function" &&
                window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            target.scrollIntoView({
                behavior: reduceMotion ? "auto" : "smooth",
                block: "start",
            });
        },
        [],
    );

    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId={REFERENCE_TITLE_ID}
            descriptionId={REFERENCE_DESC_ID}
            size="wide"
            className={styles.dialog}
        >
            <header className={styles.hero}>
                <div className={styles.heroMain}>
                    <div className={styles.heroCopy}>
                        <p className={styles.kicker}>{doc.kicker}</p>
                        <h2 id={REFERENCE_TITLE_ID} className={styles.title}>
                            {doc.title}
                        </h2>
                        <p id={REFERENCE_DESC_ID} className={styles.lead}>
                            {doc.lead}
                        </p>
                    </div>
                    <div className={styles.heroSide}>
                        <div className={styles.art} aria-hidden="true">
                            <img
                                className={styles.portrait}
                                src={HERO_ILLUSTRATION}
                                alt=""
                                width={104}
                                height={104}
                                decoding="async"
                                draggable={false}
                            />
                            <img
                                className={styles.heroCard}
                                src={cardAssetUrl("X_SKULL_KING", 280)}
                                alt=""
                                width={280}
                                height={435}
                                decoding="async"
                                draggable={false}
                            />
                        </div>
                        <MiniGameIconButton
                            className={styles.close}
                            aria-label="Fermer l'aide et la référence"
                            onClick={onClose}
                        >
                            <X size={18} aria-hidden="true" />
                        </MiniGameIconButton>
                    </div>
                </div>
                {doc.stats && doc.stats.length > 0 ? (
                    <ReferenceStats stats={doc.stats} />
                ) : null}
            </header>

            <nav
                className={styles.nav}
                aria-label="Sommaire de l'aide et de la référence"
            >
                <div className={styles.navScroll}>
                    {doc.sections.map((section) => {
                        const Icon = SECTION_ICONS[section.id] ?? BookOpen;
                        const active = activeSection === section.id;
                        return (
                            <a
                                key={section.id}
                                href={`#${sectionDomId(section.id)}`}
                                className={styles.navLink}
                                data-active={active ? "true" : undefined}
                                aria-current={active ? "true" : undefined}
                                onClick={(event) => jumpToSection(event, section.id)}
                            >
                                <Icon size={14} aria-hidden="true" />
                                <span>{section.title}</span>
                            </a>
                        );
                    })}
                </div>
            </nav>

            <div className={styles.scroll}>
                {doc.sections.map((section, index) => (
                    <ReferenceSection
                        key={section.id}
                        section={section}
                        index={index}
                        total={doc.sections.length}
                    />
                ))}
            </div>

            <footer className={`da-minijeux-dialog-foot ${styles.foot}`}>
                <p className={styles.footNote}>
                    Règles officielles du Chouque · 70 à 93 cartes
                </p>
                <MiniGameButton variant="ghost" onClick={onClose}>
                    Fermer
                </MiniGameButton>
            </footer>
        </MiniGameDialog>
    );
}
