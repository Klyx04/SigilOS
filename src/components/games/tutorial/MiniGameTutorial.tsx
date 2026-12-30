"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/use-reduced-motion";
import { nextFocusIndex } from "@/lib/focus-trap";
import { getTutorialDeck, type TutorialDeck, type TutorialGameId } from "@/lib/games/tutorials";
import { markTutorialSeen, type TutorialOutcome } from "@/lib/games/tutorials/progress";
import { MODAL_FOCUSABLE_SELECTOR } from "../shell/useModalFocus";
import { TutorialDemo, TutorialScene } from "./TutorialScene";

export type MiniGameTutorialProps = {
    gameId: TutorialGameId;
    open: boolean;
    onClose: () => void;
    /** Identifiant local du joueur (userId, « guest » ou « local »). */
    viewerKey?: string | null;
    deck?: TutorialDeck;
    block?: "emeraude" | "cauchemar" | "ocre";
    /** Persiste la version vue à la fermeture (défaut : oui). */
    persist?: boolean;
    className?: string;
};

/**
 * Tutoriel immersif réutilisable des mini-jeux :
 * étapes séquentielles narrées, micro-démo interactive, clavier complet
 * (←/→, Entrée, Échap, Tab piégé), aria-live, reduced-motion et mémorisation locale.
 */
export function MiniGameTutorial({
    gameId,
    open,
    onClose,
    viewerKey,
    deck: deckProp,
    block = "emeraude",
    persist = true,
    className,
}: MiniGameTutorialProps) {
    const deck = deckProp ?? getTutorialDeck(gameId);
    const steps = deck.steps;
    const total = steps.length;
    const [stepIndex, setStepIndex] = useState(0);
    const [mounted, setMounted] = useState(false);
    const reduceMotion = useReducedMotion();
    const dialogRef = useRef<HTMLDivElement>(null);
    const titleRef = useRef<HTMLHeadingElement>(null);
    const closeRef = useRef(onClose);
    const finishRef = useRef<(outcome: TutorialOutcome) => void>(() => {});
    const advanceRef = useRef<() => void>(() => {});
    const retreatRef = useRef<() => void>(() => {});
    const uid = useId();
    const titleId = `mg-tutorial-title-${gameId}-${uid}`;
    const descId = `mg-tutorial-desc-${gameId}-${uid}`;

    useEffect(() => {
        setMounted(true);
    }, []);

    useEffect(() => {
        closeRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        if (open) setStepIndex(0);
    }, [open, gameId, deck.version]);

    const finish = useCallback(
        (outcome: TutorialOutcome) => {
            if (persist && total > 0) {
                markTutorialSeen(gameId, viewerKey, deck.version, outcome);
            }
            closeRef.current();
        },
        [deck.version, gameId, persist, total, viewerKey],
    );

    useEffect(() => {
        finishRef.current = finish;
    }, [finish]);

    useEffect(() => {
        advanceRef.current = () => {
            if (stepIndex < total - 1) setStepIndex(stepIndex + 1);
            else finish("completed");
        };
        retreatRef.current = () => {
            if (stepIndex > 0) setStepIndex(stepIndex - 1);
        };
    }, [finish, stepIndex, total]);

    const visible = open && mounted && total > 0 && typeof document !== "undefined";

    useEffect(() => {
        if (!visible) return;
        const previousFocus =
            typeof document !== "undefined"
                ? (document.activeElement as HTMLElement | null)
                : null;
        const node = dialogRef.current;
        if (!node) return;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        (titleRef.current ?? node).focus();

        const getFocusable = () =>
            Array.from(node.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR));

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                finishRef.current("skipped");
                return;
            }
            if (event.key === "Tab") {
                const focusable = getFocusable();
                if (focusable.length === 0) {
                    event.preventDefault();
                    node.focus();
                    return;
                }
                const current = focusable.indexOf(document.activeElement as HTMLElement);
                const next = nextFocusIndex(current, focusable.length, event.shiftKey);
                event.preventDefault();
                focusable[next]?.focus();
                return;
            }
            if (event.key === "ArrowRight") {
                event.preventDefault();
                advanceRef.current();
                return;
            }
            if (event.key === "ArrowLeft") {
                event.preventDefault();
                retreatRef.current();
                return;
            }
            if (event.key === "Enter") {
                const target = event.target as HTMLElement | null;
                if (
                    target &&
                    typeof target.closest === "function" &&
                    target.closest("button, a, input, select, textarea")
                ) {
                    return;
                }
                event.preventDefault();
                advanceRef.current();
            }
        };

        document.addEventListener("keydown", handleKeyDown, true);
        return () => {
            document.removeEventListener("keydown", handleKeyDown, true);
            document.body.style.overflow = previousOverflow;
            previousFocus?.focus?.();
        };
    }, [visible]);

    if (!visible) return null;

    const safeIndex = Math.min(Math.max(stepIndex, 0), total - 1);
    const step = steps[safeIndex];
    const isFirst = safeIndex === 0;
    const isLast = safeIndex === total - 1;
    const kindLabel =
        step.kind === "interactive" ? "Essaie toi-même" : step.kind === "tip" ? "Astuce" : "Histoire";

    return createPortal(
        <div
            data-da="wakfu"
            data-block={block}
            data-quality={reduceMotion ? "low" : "high"}
            data-reduced={reduceMotion ? "true" : "false"}
            className={cn("da-portal da-mg-tutorial-backdrop", className)}
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) finish("skipped");
            }}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={descId}
                tabIndex={-1}
                className="da-mg-tutorial-dialog"
                data-step={safeIndex}
            >
                <header className="da-mg-tutorial-head">
                    <div className="da-mg-tutorial-heading">
                        <p className="da-mg-tutorial-kicker">
                            {deck.kicker} · Tutoriel interactif
                        </p>
                        <h2
                            id={titleId}
                            ref={titleRef}
                            tabIndex={-1}
                            className="da-mg-tutorial-title"
                        >
                            {deck.title}
                        </h2>
                        <p id={descId} className="da-mg-tutorial-sub">
                            {deck.subtitle} · Environ {deck.estimatedSeconds} s
                        </p>
                    </div>
                    <button
                        type="button"
                        className="da-minijeux-iconbtn"
                        aria-label="Fermer le tutoriel"
                        onClick={() => finish("skipped")}
                    >
                        <X size={18} aria-hidden="true" />
                    </button>
                </header>

                <div className="da-mg-tutorial-progress">
                    <span className="da-mg-tutorial-stepcount">
                        Étape {safeIndex + 1}/{total}
                    </span>
                    <div className="da-mg-tutorial-dots" aria-hidden="true">
                        {steps.map((item, index) => (
                            <span
                                key={item.id}
                                className="da-mg-tutorial-dot"
                                data-active={index === safeIndex ? "true" : undefined}
                                data-done={index < safeIndex ? "true" : undefined}
                            />
                        ))}
                    </div>
                </div>

                <p className="sr-only" role="status" aria-live="polite">
                    Étape {safeIndex + 1} sur {total} : {step.title}. {step.body}
                </p>

                <div className="da-mg-tutorial-body">
                    <div className="da-mg-tutorial-visual">
                        <TutorialScene scene={step.scene} />
                        {step.demo ? <TutorialDemo key={step.id} demo={step.demo} /> : null}
                    </div>
                    <div className="da-mg-tutorial-copy">
                        <span className="da-minijeux-chip" data-tone="acc">
                            {kindLabel}
                        </span>
                        <h3 className="da-mg-tutorial-step-title">{step.title}</h3>
                        <p className="da-mg-tutorial-text">{step.body}</p>
                        {step.tip ? <p className="da-mg-tutorial-tip">{step.tip}</p> : null}
                    </div>
                </div>

                <footer className="da-mg-tutorial-foot">
                    <button
                        type="button"
                        className="da-minijeux-btn"
                        data-variant="ghost"
                        onClick={() => finish("skipped")}
                    >
                        Passer
                    </button>
                    <div className="da-mg-tutorial-foot-nav">
                        <button
                            type="button"
                            className="da-minijeux-btn"
                            data-variant="ghost"
                            disabled={isFirst}
                            onClick={() => setStepIndex((index) => Math.max(0, index - 1))}
                        >
                            <ArrowLeft size={15} aria-hidden="true" />
                            Précédent
                        </button>
                        {isLast ? (
                            <button
                                type="button"
                                className="da-minijeux-btn"
                                data-variant="main"
                                onClick={() => finish("completed")}
                            >
                                <Check size={15} aria-hidden="true" />
                                C&apos;est parti
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="da-minijeux-btn"
                                data-variant="main"
                                onClick={() =>
                                    setStepIndex((index) => Math.min(total - 1, index + 1))
                                }
                            >
                                Suivant
                                <ArrowRight size={15} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </footer>
            </div>
        </div>,
        document.body,
    );
}
