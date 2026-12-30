"use client";

import { CalendarX } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

/**
 * Bouton « Annuler l'essai » avec confirmation — partagé entre l'onglet Fiche et l'onglet
 * Essai de la fiche membre (une seule source pour le libellé et la confirmation).
 */
export function CancelTrialButton({
    displayName,
    onConfirm,
    disabled,
}: {
    displayName: string;
    onConfirm: () => void;
    disabled?: boolean;
}) {
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>
                <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    disabled={disabled}
                    title="Annuler l'essai (membre en stand-by, non recruté)"
                >
                    <CalendarX className="h-3.5 w-3.5" aria-hidden="true" />
                    Annuler l&apos;essai
                </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Annuler l&apos;essai de {displayName} ?</AlertDialogTitle>
                    <AlertDialogDescription asChild>
                        <ul className="list-disc space-y-1 pl-4 text-left text-xs">
                            <li>l&apos;échéance d&apos;essai est <strong>effacée</strong> : plus d&apos;alerte J-3 ni de fin d&apos;essai ;</li>
                            <li>le <strong>rôle d&apos;essai Discord</strong> est retiré s&apos;il est configuré ;</li>
                            <li>le membre reste dans le registre — aucune date n&apos;est reprogrammée.</li>
                        </ul>
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Retour</AlertDialogCancel>
                    <AlertDialogAction onClick={onConfirm} disabled={disabled}>
                        Oui, annuler l&apos;essai
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
