"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import {
    MiniGameButton,
    MiniGameIconButton,
} from "@/components/games/shell/MiniGamePrimitives";
import {
    SKULL_KING_ONBOARDING_CONCEPTS,
    listSkullKingAdvancedConcepts,
    readSkullKingOnboardingSeen,
    shouldShowSkullKingAdvancedReminder,
    writeSkullKingOnboardingSeen,
    type SkullKingOnboardingStorage,
} from "@/lib/games/skull-king/onboarding";
import type { SkullKingConfig } from "@/lib/games/skull-king";

const ONBOARDING_TITLE_ID = "skull-king-onboarding-title";
const ONBOARDING_DESC_ID = "skull-king-onboarding-desc";

function browserStorage(): SkullKingOnboardingStorage | null {
    try {
        if (typeof window === "undefined") return null;
        return window.localStorage;
    } catch {
        return null;
    }
}

export interface SkullKingOnboardingController {
    seen: boolean;
    open: boolean;
    openOnboarding: () => void;
    closeOnboarding: () => void;
    markSeen: () => void;
}

/**
 * État de la découverte pour un joueur : lecture/écriture dans localStorage
 * (clé versionnée, isolée par joueur) sans jamais casser si le stockage est
 * indisponible. La validation est locale et non bloquante.
 */
export function useSkullKingOnboarding(
    playerKey?: string | null,
): SkullKingOnboardingController {
    const [seen, setSeen] = useState(false);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        setSeen(readSkullKingOnboardingSeen(browserStorage(), playerKey));
    }, [playerKey]);

    const markSeen = useCallback(() => {
        writeSkullKingOnboardingSeen(browserStorage(), playerKey);
        setSeen(true);
    }, [playerKey]);

    const openOnboarding = useCallback(() => setOpen(true), []);
    const closeOnboarding = useCallback(() => setOpen(false), []);

    return { seen, open, openOnboarding, closeOnboarding, markSeen };
}

/**
 * Fiche « Découvrir les bases » : 5 micro-fiches courtes pour comprendre le
 * pli, la mise, les cartes spéciales puis les modes avancés en 30 secondes.
 * Réutilise la modale commune (role=dialog, Échap, piège de focus, retour du
 * focus) et reste lisible à 390 px.
 */
export function SkullKingOnboardingDialog({
    open,
    onClose,
    onComplete,
}: {
    open: boolean;
    onClose: () => void;
    onComplete?: () => void;
}) {
    const [step, setStep] = useState(0);
    const concepts = SKULL_KING_ONBOARDING_CONCEPTS;
    const total = concepts.length;
    const safeStep = Math.min(Math.max(step, 0), total - 1);
    const concept = concepts[safeStep];
    const isLast = safeStep === total - 1;

    useEffect(() => {
        if (open) setStep(0);
    }, [open]);

    const goPrevious = () => setStep((value) => Math.max(0, value - 1));
    const goNext = () => setStep((value) => Math.min(total - 1, value + 1));
    const finish = () => {
        onComplete?.();
        onClose();
    };

    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId={ONBOARDING_TITLE_ID}
            descriptionId={ONBOARDING_DESC_ID}
            size="default"
        >
            <header className="da-minijeux-dialog-head">
                <div>
                    <p className="da-sk-kicker">Le Roi des Crânes · 5 concepts en 30 s</p>
                    <h2 id={ONBOARDING_TITLE_ID} className="da-minijeux-dialog-title">
                        Découvrir les bases
                    </h2>
                </div>
                <MiniGameIconButton
                    aria-label="Fermer la découverte"
                    onClick={onClose}
                >
                    <X size={18} aria-hidden="true" />
                </MiniGameIconButton>
            </header>

            <p id={ONBOARDING_DESC_ID} className="da-sk-muted">
                Cinq micro-fiches pour comprendre le pli, la mise, les cartes spéciales et les
                modes avancés avant de lancer une partie.
            </p>

            <div
                className="da-minijeux-dialog-body"
                data-sk-onboarding-step={concept.id}
            >
                <div className="da-sk-config-group">
                    <p className="da-sk-kicker">{concept.kicker}</p>
                    <h3 className="da-sk-section-title">{concept.title}</h3>
                    <p className="da-sk-muted">{concept.summary}</p>
                    <p className="da-sk-note">{concept.example}</p>
                    <ul className="da-sk-config">
                        {concept.keyPoints.map((point, index) => (
                            <li key={index} className="da-sk-config-group">
                                <span className="da-sk-config-help">{point}</span>
                            </li>
                        ))}
                    </ul>
                    {concept.details.length > 0 ? (
                        <details className="da-sk-config">
                            <summary className="da-sk-config-label">Règle complète</summary>
                            {concept.details.map((detail, index) => (
                                <p key={index} className="da-sk-config-help">
                                    {detail}
                                </p>
                            ))}
                        </details>
                    ) : null}
                </div>
            </div>

            <footer className="da-minijeux-dialog-foot">
                <MiniGameButton
                    variant="ghost"
                    size="sm"
                    disabled={safeStep === 0}
                    onClick={goPrevious}
                >
                    <ChevronLeft size={15} aria-hidden="true" />
                    Précédent
                </MiniGameButton>
                <span
                    className="da-sk-config-label"
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                >
                    Étape {safeStep + 1} sur {total}
                </span>
                {isLast ? (
                    <MiniGameButton variant="main" size="sm" onClick={finish}>
                        Terminer
                    </MiniGameButton>
                ) : (
                    <MiniGameButton variant="main" size="sm" onClick={goNext}>
                        Suivant
                        <ChevronRight size={15} aria-hidden="true" />
                    </MiniGameButton>
                )}
            </footer>
        </MiniGameDialog>
    );
}

/**
 * Rappel synthétique non bloquant affiché avant un mode avancé tant que la
 * découverte n'a pas été validée. Ne masque jamais les actions de création
 * ou de lancement, et n'est jamais montré aux invités par SkullKingLobbyRoom.
 */
export function SkullKingAdvancedReminder({
    config,
    seen,
    onOpen,
    onAcknowledge,
}: {
    config: SkullKingConfig;
    seen: boolean;
    onOpen: () => void;
    onAcknowledge: () => void;
}) {
    const concepts = useMemo(() => listSkullKingAdvancedConcepts(config), [config]);
    if (!shouldShowSkullKingAdvancedReminder(config, seen) || concepts.length === 0) {
        return null;
    }
    return (
        <aside
            className="da-sk-note"
            aria-label="Rappel avant mode avancé"
            data-sk-onboarding-reminder="true"
        >
            <span className="da-sk-config-label">
                Mode avancé : ces concepts seront en jeu
            </span>
            <ul className="da-sk-config">
                {concepts.map((concept) => (
                    <li key={concept.id} className="da-sk-config-group">
                        <span className="da-sk-config-help" title={concept.help}>
                            {concept.label}
                        </span>
                    </li>
                ))}
            </ul>
            <div className="da-sk-config-actions">
                <MiniGameButton variant="main" size="sm" onClick={onOpen}>
                    Voir en 30 s
                </MiniGameButton>
                <MiniGameButton variant="ghost" size="sm" onClick={onAcknowledge}>
                    {"J'ai compris, continuer"}
                </MiniGameButton>
            </div>
        </aside>
    );
}
