"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AlertTriangle, ChevronRight, ExternalLink, X } from "lucide-react";
import {
    SYLVESTRE_CHAPTERS,
    SYLVESTRE_COUNTS,
    SYLVESTRE_STEPS,
    getSylvestreChapter,
    getSylvestreStepsForChapter,
    type SylvestreStep,
} from "@/lib/sylvestre-guide";

export function SylvestreTimeline() {
    const [activeChapterId, setActiveChapterId] = useState(SYLVESTRE_CHAPTERS[0]?.id ?? "");
    const [detailId, setDetailId] = useState<string | null>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-syl-chapter]"));
        if (!nodes.length || typeof IntersectionObserver === "undefined") return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                const current = visible[0]?.target.getAttribute("data-syl-chapter");
                if (current) setActiveChapterId(current);
            },
            { rootMargin: "-18% 0px -72% 0px", threshold: 0 },
        );
        for (const node of nodes) observer.observe(node);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        if (detailId && !dialog.open) dialog.showModal();
        if (!detailId && dialog.open) dialog.close();
    }, [detailId]);

    const detailStep = useMemo(
        () => SYLVESTRE_STEPS.find((step) => step.id === detailId) ?? null,
        [detailId],
    );
    const detailChapter = detailStep ? getSylvestreChapter(detailStep.chapterId) : undefined;

    function scrollToChapter(id: string) {
        setActiveChapterId(id);
        const target = document.getElementById(`chapitre-${id}`);
        if (!target) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    }

    function openDetail(step: SylvestreStep) {
        setDetailId(step.id);
    }

    return (
        <>
            <div className="syl-timeline">
                <aside className="syl-rail" aria-label="Sommaire du guide">
                    <div className="syl-rail-card">
                        <p className="da-landing-kicker">Sommaire du guide</p>
                        <p className="syl-rail-hint">
                            {SYLVESTRE_COUNTS.chapters} parties, {SYLVESTRE_COUNTS.steps} étapes : clique une partie
                            pour t&apos;y rendre, puis ouvre une étape pour lire son explication.
                        </p>

                        <nav className="syl-rail-nav" aria-label="Aller à une partie">
                            {SYLVESTRE_CHAPTERS.map((chapter) => {
                                const active = activeChapterId === chapter.id;
                                const count = getSylvestreStepsForChapter(chapter.id).length;
                                return (
                                    <button
                                        key={chapter.id}
                                        type="button"
                                        className="syl-rail-link"
                                        data-active={active}
                                        aria-current={active ? "true" : undefined}
                                        onClick={() => scrollToChapter(chapter.id)}
                                    >
                                        <span className="syl-rail-dot" aria-hidden="true">
                                            {String(chapter.number).padStart(2, "0")}
                                        </span>
                                        <span className="syl-rail-link-text">{chapter.title}</span>
                                        <span className="syl-rail-count" aria-hidden="true">
                                            {count}
                                        </span>
                                    </button>
                                );
                            })}
                        </nav>
                    </div>
                </aside>

                <div className="syl-roadmap">
                    {SYLVESTRE_CHAPTERS.map((chapter) => {
                        const steps = getSylvestreStepsForChapter(chapter.id);
                        return (
                            <section
                                key={chapter.id}
                                id={`chapitre-${chapter.id}`}
                                data-syl-chapter={chapter.id}
                                data-da="wakfu"
                                data-block={chapter.theme}
                                className="syl-chapter-block"
                                aria-labelledby={`syl-chapter-title-${chapter.id}`}
                            >
                                <header className="syl-chapter-head">
                                    <div className="syl-chapter-head-copy">
                                        <p className="syl-chapter-head-kicker">
                                            {chapter.kicker} · {steps.length} étapes
                                        </p>
                                        <h3 id={`syl-chapter-title-${chapter.id}`} className="syl-chapter-head-title">
                                            {chapter.title}
                                        </h3>
                                        <p className="syl-chapter-head-question">{chapter.question}</p>
                                        <p className="syl-chapter-head-summary">{chapter.summary}</p>
                                    </div>
                                    {chapter.icons.length > 0 && (
                                        <div className="syl-chapter-head-icons" aria-hidden="true">
                                            {chapter.icons.map((icon) => (
                                                <Image
                                                    key={icon.src}
                                                    src={icon.src}
                                                    alt=""
                                                    width={44}
                                                    height={44}
                                                    className="syl-chapter-icon"
                                                />
                                            ))}
                                        </div>
                                    )}
                                </header>

                                <ol className="syl-steps">
                                    {steps.map((step, index) => {
                                        const hasNext = index < steps.length - 1;
                                        return (
                                            <li
                                                key={step.id}
                                                id={`etape-${step.id}`}
                                                data-syl-step={step.id}
                                                className="syl-step"
                                            >
                                                <span className="syl-step-node" aria-hidden="true">
                                                    {String(step.number).padStart(2, "0")}
                                                </span>
                                                <article className="syl-step-card">
                                                    <header className="syl-step-head">
                                                        <div className="min-w-0">
                                                            <p className="syl-step-meta">
                                                                <span className="syl-step-status" data-status={step.status}>
                                                                    {step.statusLabel}
                                                                </span>
                                                                <span>
                                                                    Étape {String(step.number).padStart(2, "0")}
                                                                </span>
                                                            </p>
                                                            <h4 className="syl-step-title">{step.title}</h4>
                                                        </div>
                                                        {step.iconSrc ? (
                                                            <span className="syl-step-icon" aria-hidden="true">
                                                                <Image
                                                                    src={step.iconSrc}
                                                                    alt=""
                                                                    width={48}
                                                                    height={48}
                                                                />
                                                            </span>
                                                        ) : step.imageSrc ? (
                                                            <span className="syl-step-thumb" aria-hidden="true">
                                                                <Image
                                                                    src={step.imageSrc}
                                                                    alt=""
                                                                    width={64}
                                                                    height={64}
                                                                />
                                                            </span>
                                                        ) : null}
                                                    </header>

                                                    <p className="syl-step-summary">{step.summary}</p>

                                                    <div className="syl-step-why">
                                                        <span className="syl-step-why-label">Pourquoi cette étape compte</span>
                                                        <p>{step.why}</p>
                                                    </div>

                                                    <footer className="syl-step-foot">
                                                        <button
                                                            type="button"
                                                            className="syl-step-open"
                                                            onClick={() => openDetail(step)}
                                                        >
                                                            Lire l&apos;explication complète
                                                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                                                        </button>
                                                    </footer>
                                                </article>
                                                {hasNext && (
                                                    <span className="syl-step-connector" aria-hidden="true">
                                                        <span />
                                                    </span>
                                                )}
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>
                        );
                    })}
                </div>
            </div>

            <dialog
                ref={dialogRef}
                className="syl-dialog"
                data-da="wakfu"
                data-block={detailChapter?.theme ?? "emeraude"}
                aria-labelledby="syl-detail-title"
                onClose={() => setDetailId(null)}
                onClick={(event) => {
                    if (event.target === dialogRef.current) setDetailId(null);
                }}
            >
                {detailStep && (
                    <div className="syl-dialog-panel">
                        <header className="syl-dialog-head">
                            <div className="syl-dialog-heading">
                                {detailStep.iconSrc && (
                                    <span className="syl-dialog-icon" aria-hidden="true">
                                        <Image src={detailStep.iconSrc} alt="" width={56} height={56} />
                                    </span>
                                )}
                                <div className="min-w-0">
                                    <p className="syl-step-meta">
                                        <span className="syl-step-status" data-status={detailStep.status}>
                                            {detailStep.statusLabel}
                                        </span>
                                        <span>
                                            Étape {String(detailStep.number).padStart(2, "0")}
                                            {detailChapter ? ` · ${detailChapter.kicker}` : ""}
                                        </span>
                                    </p>
                                    <h2 id="syl-detail-title" className="syl-dialog-title">
                                        {detailStep.title}
                                    </h2>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="syl-dialog-close"
                                onClick={() => setDetailId(null)}
                                aria-label="Fermer l'explication de l'étape"
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </header>

                        <p className="syl-dialog-summary">{detailStep.summary}</p>

                        {detailStep.imageSrc && (
                            <figure className="syl-dialog-media">
                                <div className="syl-dialog-media-frame">
                                    <Image
                                        src={detailStep.imageSrc}
                                        alt={detailStep.imageAlt ?? ""}
                                        fill
                                        sizes="(min-width: 720px) 640px, 100vw"
                                        className="syl-dialog-media-img"
                                    />
                                </div>
                                {detailStep.imageAlt && <figcaption>{detailStep.imageAlt}</figcaption>}
                            </figure>
                        )}

                        <section className="syl-dialog-why" aria-label="Pourquoi cette étape compte">
                            <span>Pourquoi cette étape compte</span>
                            <p>{detailStep.why}</p>
                        </section>

                        <div className="syl-dialog-grid">
                            <section className="syl-dialog-block">
                                <h3>Ce que tu fais</h3>
                                <ul>
                                    {detailStep.points.map((point) => (
                                        <li key={point}>{point}</li>
                                    ))}
                                </ul>
                            </section>
                            <section className="syl-dialog-block">
                                <h3>Ce que ça débloque</h3>
                                <p className="syl-dialog-text">{detailStep.unlocks}</p>
                                <h3 className="syl-dialog-subhead">À préparer</h3>
                                <ul>
                                    {detailStep.prepare.map((item) => (
                                        <li key={item}>{item}</li>
                                    ))}
                                </ul>
                            </section>
                        </div>

                        <div className="syl-dialog-trap">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                            <div>
                                <strong>Piège à éviter</strong>
                                <p>{detailStep.trap}</p>
                            </div>
                        </div>

                        <footer className="syl-dialog-actions">
                            <Link href={detailStep.rushHref} className="da-btn" data-variant="main">
                                Voir les quêtes une par une dans l&apos;outil Rush
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </Link>
                        </footer>
                    </div>
                )}
            </dialog>
        </>
    );
}
