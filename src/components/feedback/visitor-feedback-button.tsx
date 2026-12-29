"use client";

import { useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { Bug, ExternalLink, MapPin, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { FEEDBACK_LABELS, FEEDBACK_TYPES, type FeedbackType } from "@/lib/feedback-types";
import { submitVisitorFeedbackAction } from "@/server/actions/feedback-actions";
import { useFeedbackScreenshotChannel } from "@/hooks/use-feedback-screenshot-channel";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { feedbackTriggerClass } from "@/lib/feedback-ui";
import { FeedbackTypeIcon } from "@/components/feedback/feedback-type-icon";

interface VisitorFeedbackButtonProps {
    /** Contexte de la page ; par défaut, le chemin courant. */
    sourcePage?: string;
    targetSlug?: string;
    context?: string;
    compact?: boolean;
    iconOnly?: boolean;
    className?: string;
}

/**
 * Bouton « Signaler un problème » des surfaces **publiques connectées**
 * (en-tête public, profil visiteur, élevage, guides). Il ne demande aucune
 * appartenance à une guilde : l'action serveur rattache le retour à la guilde
 * d'accueil du compte si elle existe, sinon à la plateforme.
 */
export function VisitorFeedbackButton({
    sourcePage,
    targetSlug,
    context,
    compact = false,
    iconOnly = false,
    className,
}: VisitorFeedbackButtonProps) {
    const pathname = usePathname();
    const page = (sourcePage ?? `public:${pathname || "inconnu"}`).slice(0, 100);
    const { url: screenshotUrl, loading: screenshotLoading } = useFeedbackScreenshotChannel();
    const [open, setOpen] = useState(false);
    const [selectedType, setSelectedType] = useState<FeedbackType | null>(null);
    const [description, setDescription] = useState("");
    const [isPending, startTransition] = useTransition();

    const close = () => {
        setOpen(false);
        setSelectedType(null);
        setDescription("");
    };

    const submit = () => {
        if (!selectedType) return toast.error("Choisis une catégorie.");
        if (!description.trim()) return toast.error("Décris brièvement ton retour.");

        startTransition(async () => {
            const response = await submitVisitorFeedbackAction({
                feedbackType: selectedType,
                description: description.trim(),
                sourcePage: page,
                targetSlug: targetSlug || null,
                userAgent: typeof navigator !== "undefined" ? navigator.userAgent : null,
                context: context || null,
            });

            if (response.success) {
                toast.success("Merci ! Ton retour a bien été envoyé à l'équipe.");
                close();
            } else {
                toast.error(response.error || "Erreur d'envoi.");
            }
        });
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="Signaler un problème"
                title="Signaler un problème"
                className={feedbackTriggerClass({ compact, iconOnly, className })}
            >
                <Bug className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!iconOnly && <span>Signaler</span>}
            </button>

            <Dialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    className="da-modal da-portal grid max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),35rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0"
                >
                    <DialogHeader className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title flex items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                                <Bug className="h-4 w-4" aria-hidden="true" />
                            </span>
                            Signaler un problème
                        </DialogTitle>
                    </DialogHeader>

                    <div className="da-modal-body min-h-0 space-y-4 overflow-y-auto">
                        <p className="text-sm text-muted-foreground">
                            Décris le problème ou l&apos;idée. Ton retour part directement à l&apos;équipe SigilOS.
                        </p>

                        {context && (
                            <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface px-3 py-2">
                                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <div className="min-w-0">
                                    <p className="text-caption font-semibold text-muted-foreground">Position</p>
                                    <p className="break-words text-xs font-medium text-foreground">{context}</p>
                                </div>
                            </div>
                        )}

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
                                        className={`flex min-h-11 items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                                            active
                                                ? "border-border-strong bg-elevated text-foreground"
                                                : "border-border bg-surface text-foreground hover:border-border-strong hover:bg-elevated"
                                        }`}
                                    >
                                        <FeedbackTypeIcon type={type} className="h-4 w-4 shrink-0 text-muted-foreground" />
                                        <span className="text-xs font-medium leading-tight">{meta.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="space-y-1.5">
                            <label htmlFor="visitor-feedback-description" className="text-xs font-medium text-foreground">
                                Description
                            </label>
                            <Textarea
                                id="visitor-feedback-description"
                                value={description}
                                maxLength={2000}
                                onChange={(event) => setDescription(event.target.value)}
                                placeholder="Explique brièvement ce qui ne va pas ou ce que tu proposes…"
                                className="min-h-[120px]"
                            />
                            <p className="text-right text-caption text-muted-foreground">{description.length}/2000</p>
                        </div>

                        {!screenshotLoading && screenshotUrl && (
                            <div className="rounded-lg border border-border bg-surface px-3 py-2">
                                <p className="text-caption font-medium text-foreground">Captures d&apos;écran</p>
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
                        <Button variant="ghost" onClick={close} disabled={isPending} className="min-h-11">
                            Annuler
                        </Button>
                        <Button
                            onClick={submit}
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
