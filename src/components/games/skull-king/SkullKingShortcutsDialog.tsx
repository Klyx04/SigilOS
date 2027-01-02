"use client";

import React from "react";
import { Keyboard, X } from "lucide-react";
import { MiniGameDialog } from "@/components/games/shell/MiniGameDialog";
import { MiniGameButton, MiniGameIconButton } from "@/components/games/shell/MiniGamePrimitives";

const SHORTCUTS: ReadonlyArray<{ keys: readonly string[]; label: string }> = [
    { keys: ["T"], label: "Ouvrir ou fermer le tutoriel." },
    { keys: ["?"], label: "Ouvrir l'aide (tutoriel)." },
    { keys: ["S"], label: "Afficher ou masquer le tableau des scores." },
    { keys: ["←", "→"], label: "Parcourir les cartes jouables de la main." },
    { keys: ["1", "…", "9"], label: "Sélectionner une carte de la main par sa position." },
    { keys: ["Entrée", "Espace"], label: "Jouer la carte sélectionnée ou valider la mise." },
    { keys: ["Échap"], label: "Fermer une modale, annuler une sélection ou un menu." },
];

/**
 * Aide-mémoire des raccourcis clavier du Chouque, ouvert depuis le menu Aide.
 * Reprend la modale commune (Échap, piège de focus, portail DA/fullscreen).
 */
export function SkullKingShortcutsDialog({
    open,
    onClose,
}: {
    open: boolean;
    onClose: () => void;
}) {
    return (
        <MiniGameDialog
            open={open}
            onClose={onClose}
            titleId="da-sk-shortcuts-title"
            descriptionId="da-sk-shortcuts-desc"
            className="da-sk-shortcuts-dialog"
        >
            <div className="da-minijeux-dialog-head">
                <div>
                    <p className="da-sk-kicker">Aide</p>
                    <h2 id="da-sk-shortcuts-title" className="da-minijeux-dialog-title">
                        Raccourcis clavier
                    </h2>
                </div>
                <MiniGameIconButton
                    type="button"
                    aria-label="Fermer les raccourcis"
                    title="Fermer"
                    onClick={onClose}
                >
                    <X size={18} aria-hidden="true" />
                </MiniGameIconButton>
            </div>
            <div className="da-minijeux-dialog-body">
                <p id="da-sk-shortcuts-desc" className="da-sk-muted">
                    <Keyboard size={15} aria-hidden="true" /> Les raccourcis restent inactifs
                    pendant la saisie dans un champ ou une modale bloquante.
                </p>
                <dl className="da-sk-shortcuts-list">
                    {SHORTCUTS.map((shortcut) => (
                        <div key={shortcut.label} className="da-sk-shortcut-row">
                            <dt>
                                {shortcut.keys.map((key) => (
                                    <kbd key={key} className="da-sk-kbd">
                                        {key}
                                    </kbd>
                                ))}
                            </dt>
                            <dd>{shortcut.label}</dd>
                        </div>
                    ))}
                </dl>
            </div>
            <div className="da-minijeux-dialog-foot">
                <MiniGameButton variant="ghost" onClick={onClose}>
                    Fermer
                </MiniGameButton>
            </div>
        </MiniGameDialog>
    );
}
