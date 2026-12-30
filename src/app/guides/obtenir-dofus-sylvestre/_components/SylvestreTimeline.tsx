"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, ChevronRight, ExternalLink, X } from "lucide-react";
import {
    SYLVESTRE_CHAPTER_ONE_STEPS,
    SYLVESTRE_COUNTS,
    computeSylvestreProgress,
    type SylvestreStep,
} from "@/lib/sylvestre-guide";

const STORAGE_KEY = "sylvestre-guide-progress-v1";

function readStoredIds(): Set<string> {
    if (typeof window === "undefined") return new Set();
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return new Set();
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return new Set();
        const known = new Set(SYLVESTRE_CHAPTER_ONE_STEPS.map((step) => step.id));
        return new Set(parsed.filter((entry): entry is string => typeof entry === "string" && known.has(entry)));
    } catch {
        return new Set();
    }
}

function persistIds(ids: ReadonlySet<string>) {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
    } catch {
        // Stockage indisponible (navigation privée, quota) : la progression reste en mémoire.
    }
}

export function SylvestreTimeline() {
    const [doneIds, setDoneIds] = useState<Set<string>>(() => new Set());
    const [activeId, setActiveId] = useState(SYLVESTRE_CHAPTER_ONE_STEPS[0]?.id ?? "");
    const [detailId, setDetailId] = useState<string | null>(null);
    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        setDoneIds(readStoredIds());
    }, []);

    useEffect(() => {
        const nodes = Array.from(document.querySelectorAll<HTMLElement>("[data-syl-step]"));
        if (!nodes.length || typeof IntersectionObserver === "undefined") return;

        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries
                    .filter((entry) => entry.isIntersecting)
                    .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
                const current = visible[0]?.target.getAttribute("data-syl-step");
                if (current) setActiveId(current);
            },
            { rootMargin: "-28% 0px -58% 0px", threshold: 0 },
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
        () => SYLVESTRE_CHAPTER_ONE_STEPS.find((step) => step.id === detailId) ?? null,
        [detailId],
    );

    const progress = computeSylvestreProgress([...doneIds], SYLVESTRE_COUNTS.steps);
    const chapterDone = SYLVESTRE_CHAPTER_ONE_STEPS.filter((step) => doneIds.has(step.id)).length;

    function toggleDone(id: string) {
        setDoneIds((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            persistIds(next);
            return next;
        });
    }

    function scrollToStep(id: string) {
        setActiveId(id);
        const target = document.getElementById(`etape-${id}`);
        if (!target) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
    }

    function openDetail(step: SylvestreStep) {
        setDetailId(step.id);
    }

    return (
        <>
            <div className="syl-timeline">
                <aside className="syl-rail" aria-label="Progression du chapitre I">
                    <div className="syl-rail-card">
                        <p className="da-landing-kicker">Ta progression</p>
                        <div className="syl-rail-score" aria-live="polite">
                            <span className="syl-rail-count">{progress.done}</span>
                            <span className="syl-rail-total">/ {progress.total} étapes</span>
                        </div>
                        <div
                            className="syl-bar"
                            role="progressbar"
                            aria-label="Étapes cochées sur la route complète"
                            aria-valuemin={0}
                            aria-valuemax={progress.total}
                            aria-valuenow={progress.done}
                        >
                            <span style={{ width: `${progress.percent}%` }} />
                        </div>
                        <p className="syl-rail-hint">
                            {chapterDone}/6 étapes du chapitre I validées
                        </p>

                        <nav className="syl-rail-nav" aria-label="Aller à une étape">
                            {SYLVESTRE_CHAPTER_ONE_STEPS.map((step) => {
                                const done = doneIds.has(step.id);
                                const active = activeId === step.id;
                                return (
                                    <button
                                        key={step.id}
                                        type="button"
                                        className="syl-rail-link"
                                        data-active={active}
                                        data-done={done}
                                        aria-current={active ? "step" : undefined}
                                        onClick={() => scrollToStep(step.id)}
                                    >
                                        <span className="syl-rail-dot" aria-hidden="true">
                                            {done ? <Check className="h-3 w-3" /> : String(step.number).padStart(2, "0")}
                                        </span>
                                        <span className="syl-rail-link-text">{step.title}</span>
                                    </button>
                                );
                            })}
                        </nav>
                        <p className="syl-rail-note">Enregistré dans ce navigateur, sans compte.</p>
                    </div>
                </aside>

                <ol className="syl-steps">
                    {SYLVESTRE_CHAPTER_ONE_STEPS.map((step, index) => {
                        const done = doneIds.has(step.id);
                        const active = activeId === step.id;
                        const hasNext = index < SYLVESTRE_CHAPTER_ONE_STEPS.length - 1;
                        return (
                            <li
                                key={step.id}
                                id={`etape-${step.id}`}
                                data-syl-step={step.id}
                                className="syl-step"
                                data-active={active}
                                data-done={done}
                            >
                                <span className="syl-step-node" aria-hidden="true">
                                    {done ? <Check className="h-4 w-4" /> : String(step.number).padStart(2, "0")}
                                </span>
                                <article className="syl-step-card">
                                    <header className="syl-step-head">
                                        <div className="min-w-0">
                                            <p className="syl-step-meta">
                                                <span className="syl-step-status" data-status={step.status}>
                                                    {step.statusLabel}
                                                </span>
                                                <span>Étape {String(step.number).padStart(2, "0")}</span>
                                            </p>
                                            <h3 className="syl-step-title">{step.title}</h3>
                                        </div>
                                        <label className="syl-step-check">
                                            <input
                                                type="checkbox"
                                                checked={done}
                                                onChange={() => toggleDone(step.id)}
                                                aria-label={`Marquer l'étape ${step.title} comme faite`}
                                            />
                                            <span className="syl-step-seal" aria-hidden="true">
                                                {done ? <Check className="h-3.5 w-3.5" /> : null}
                                            </span>
                                            <span className="syl-step-check-label">{done ? "Fait" : "À faire"}</span>
                                        </label>
                                    </header>

                                    <p className="syl-step-summary">{step.summary}</p>
                                    <ul className="syl-step-points">
                                        {step.points.slice(0, 2).map((point) => (
                                            <li key={point}>{point}</li>
                                        ))}
                                    </ul>

                                    <footer className="syl-step-foot">
                                        <button type="button" className="syl-step-open" onClick={() => openDetail(step)}>
                                            Voir le détail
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
            </div>

            <dialog
                ref={dialogRef}
                className="syl-dialog"
                aria-labelledby="syl-detail-title"
                onClose={() => setDetailId(null)}
                onClick={(event) => {
                    if (event.target === dialogRef.current) setDetailId(null);
                }}
            >
                {detailStep && (
                    <div className="syl-dialog-panel">
                        <header className="syl-dialog-head">
                            <div className="min-w-0">
                                <p className="syl-step-meta">
                                    <span className="syl-step-status" data-status={detailStep.status}>
                                        {detailStep.statusLabel}
                                    </span>
                                    <span>Étape {String(detailStep.number).padStart(2, "0")} / 06</span>
                                </p>
                                <h2 id="syl-detail-title" className="syl-dialog-title">
                                    {detailStep.title}
                                </h2>
                            </div>
                            <button
                                type="button"
                                className="syl-dialog-close"
                                onClick={() => setDetailId(null)}
                                aria-label="Fermer le détail de l'étape"
                            >
                                <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                        </header>

                        <p className="syl-dialog-summary">{detailStep.summary}</p>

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
                                <h3>À préparer</h3>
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
                            <Link href={detailStep.rushHref} className="da-btn">
                                Ouvrir dans le Rush
                                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                            </Link>
                            <button
                                type="button"
                                className="da-btn"
                                data-variant={doneIds.has(detailStep.id) ? undefined : "main"}
                                onClick={() => toggleDone(detailStep.id)}
                            >
                                <Check className="h-4 w-4" aria-hidden="true" />
                                {doneIds.has(detailStep.id) ? "Marquer à refaire" : "Marquer comme fait"}
                            </button>
                        </footer>
                    </div>
                )}
            </dialog>
        </>
    );
}
