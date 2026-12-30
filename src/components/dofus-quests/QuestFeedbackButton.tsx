"use client";

import { useState, useTransition } from "react";
import { Bug, ExternalLink, MapPin, Send } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { submitQuestFeedbackAction } from "@/server/actions/feedback-actions";
import { FEEDBACK_TYPES, FEEDBACK_LABELS, type FeedbackType } from "@/lib/feedback-types";
import { useFeedbackScreenshotChannel } from "@/hooks/use-feedback-screenshot-channel";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { feedbackTriggerClass } from "@/lib/feedback-ui";
import { FeedbackTypeIcon } from "@/components/feedback/feedback-type-icon";

interface QuestFeedbackButtonProps {
    guildId: string;
    /** Contexte de la page : "hub-dofus" | "dofus:ocre" | "guide:rush-sylvestre" */
    sourcePage: string;
    /** Slug de la cible (Dofus ou guide) si pertinent */
    targetSlug?: string;
    /** Variante visuelle compacte (coin) */
    compact?: boolean;
    /** Classes custom pour uniformiser le rendu (ex: bandeau du guide) */
    className?: string;
    /** Étape/position calculée (ex: "Chapitre 3 · Quête X") ajoutée au retour envoyé */
    context?: string;
    /** Icône seule (masque le libellé « Signaler ») — pour les header à espace réduit */
    iconOnly?: boolean;
}

/**
 * Bouton « Signaler / Feedback » visible sur les pages du module
 * « Les Dofus Dofus ». Ouvre une modale avec les 8 catégories demandées.
 */
export function QuestFeedbackButton({ guildId, sourcePage, targetSlug, compact = false, className, context, iconOnly = false }: QuestFeedbackButtonProps) {
    const [open, setOpen] = useState(false);
    const { url: screenshotUrl, loading: screenshotLoading } = useFeedbackScreenshotChannel();
    const [selectedType, setSelectedType] = useState<FeedbackType | null>(null);
    const [description, setDescription] = useState("");
    const [isPending, startTransition] = useTransition();

    const reset = () => {
        setSelectedType(null);
        setDescription("");
    };

    const close = () => {
        setOpen(false);
        reset();
    };

    const handleSubmit = () => {
        if (!selectedType) return toast.error("Choisis une catégorie.");
        if (!description.trim()) return toast.error("Décris brièvement ton retour.");

        startTransition(async () => {
            const res = await submitQuestFeedbackAction({
                feedbackType: selectedType,
                description: description.trim(),
                sourcePage,
                targetSlug: targetSlug || null,
                guildId,
                userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
                context: context || null,
            });

            if (res.success) {
                toast.success("Merci ! Ton retour a bien été envoyé à l'équipe.");
                close();
            } else {
                toast.error(res.error || "Erreur d'envoi.");
            }
        });
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={feedbackTriggerClass({ compact, iconOnly, className })}
                title="Signaler un bug, proposer une amélioration ou un ajout"
                aria-label={iconOnly ? "Signaler un bug, proposer une amélioration ou un ajout" : undefined}
            >
                <Bug className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!iconOnly && <span className="whitespace-nowrap">Signaler</span>}
            </button>

            <Dialog open={open} onOpenChange={(v) => { if (!v) close(); else setOpen(true); }}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    className="da-modal da-portal grid max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),35rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0"
                >
                    <DialogHeader className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                                <Bug className="h-4 w-4" aria-hidden="true" />
                            </span>
                            Faire un retour
                        </DialogTitle>
                    </DialogHeader>

                    <div className="da-modal-body min-h-0 space-y-4 overflow-y-auto">
                        <p className="text-xs font-medium text-muted-foreground">
                            Ton retour est transmis directement à l&apos;équipe (tracker interne + Discord). Choisis une catégorie :
                        </p>

                        {/* Étape calculée (overlay) */}
                        {context && (
                            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface px-3 py-2">
                                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <div className="min-w-0">
                                    <p className="text-caption font-semibold text-muted-foreground">Position</p>
                                    <p className="break-words text-xs font-medium text-foreground">{context}</p>
                                </div>
                            </div>
                        )}

                        {/* Choix de catégorie */}
                        <div className="grid gap-2">
                            {FEEDBACK_TYPES.map((type) => {
                                const meta = FEEDBACK_LABELS[type];
                                const active = selectedType === type;
                                return (
                                    <button
                                        key={type}
                                        type="button"
                                        onClick={() => setSelectedType(type)}
                                        aria-pressed={active}
                                        className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors ${
                                            active
                                                ? "border-border-strong bg-elevated text-foreground"
                                                : "border-border bg-surface text-foreground hover:border-border-strong hover:bg-elevated"
                                        }`}
                                    >
                                        <FeedbackTypeIcon type={type} className="h-4 w-4 shrink-0 text-muted-foreground" />
                                        <span className="text-xs font-semibold">{meta.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        {/* Description */}
                        <div className="space-y-2">
                            <label htmlFor="quest-feedback-description" className="text-caption font-semibold text-muted-foreground">
                                Description
                            </label>
                            <Textarea
                                id="quest-feedback-description"
                                value={description}
                                maxLength={2000}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="Explique brièvement ton problème ou ton idée…"
                                className="min-h-[110px] resize-none"
                            />
                            <p className="text-right text-caption text-muted-foreground">{description.length}/2000</p>
                        </div>

                        {!screenshotLoading && screenshotUrl && (
                            <div className="rounded-lg border border-border bg-surface px-3 py-2">
                                <p className="text-caption font-semibold text-foreground">Captures d&apos;écran</p>
                                <p className="text-caption text-muted-foreground">
                                    Ce formulaire part sans pièce jointe. Pour joindre une capture, poste-la dans le salon des captures.
                                </p>
                                <a
                                    href={screenshotUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-caption font-semibold text-primary underline underline-offset-2"
                                >
                                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    Ouvrir le salon des captures
                                </a>
                            </div>
                        )}
                    </div>

                    <DialogFooter className="da-modal-foot flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button type="button" variant="ghost" onClick={close} disabled={isPending} className="min-h-11">
                            Annuler
                        </Button>
                        <Button
                            type="button"
                            onClick={handleSubmit}
                            disabled={isPending || !selectedType || !description.trim()}
                            className="min-h-11 gap-2 px-6"
                        >
                            <Send className="h-3.5 w-3.5" aria-hidden="true" />
                            {isPending ? "Envoi…" : "Envoyer"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
