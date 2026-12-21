"use client";

import { useState, useTransition } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Star, MessageSquareHeart, Send, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { submitServiceFeedback } from "@/server/actions/service-feedback-actions";
import { ServiceCategory } from "@prisma/client";
import { cn } from "@/lib/utils";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface FeedbackModalProps {
    isOpen: boolean;
    onClose: () => void;
    guildId: string;
    providerProfileId: string;
    providerName: string;
    serviceTitle: string;
    serviceCategory: ServiceCategory;
    serviceListingId?: string;
    serviceRequestId?: string;
    onSuccess?: () => void;
}

export function FeedbackModal({
    isOpen,
    onClose,
    guildId,
    providerProfileId,
    providerName,
    serviceTitle,
    serviceCategory,
    serviceListingId,
    serviceRequestId,
    onSuccess,
}: FeedbackModalProps) {
    const [rating, setRating] = useState<number>(5);
    const [hoverRating, setHoverRating] = useState<number>(0);
    const [comment, setComment] = useState<string>("");
    const [isPending, startTransition] = useTransition();

    const handleSubmit = () => {
        if (rating < 1 || rating > 5) {
            toast.error("Veuillez attribuer une note entre 1 et 5 étoiles.");
            return;
        }

        startTransition(async () => {
            const res = await submitServiceFeedback(guildId, {
                providerProfileId,
                serviceListingId,
                serviceRequestId,
                serviceTitle,
                category: serviceCategory,
                rating,
                comment: comment.trim() || undefined,
            });

            if (res.success) {
                toast.success("⭐ Merci pour votre avis !", {
                    description: `Votre retour sur la prestation de ${providerName} a bien été enregistré.`,
                });
                setComment("");
                setRating(5);
                onSuccess?.();
                onClose();
            } else {
                toast.error(res.error || "Erreur lors de l'enregistrement de l'avis");
            }
        });
    };

    return (
        <Dialog open={isOpen} onOpenChange={onClose}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(95vw,28rem)] max-w-md gap-0 p-0"
            >
                <div className="da-modal-head pr-10">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-warning/30 bg-warning/15 text-warning">
                            <MessageSquareHeart className="w-5 h-5" />
                        </div>
                        <div>
                            <DialogTitle className="da-modal-title">
                                Laisser un avis sur le service
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-0.5">
                                Évaluez la prestation de <strong className="text-foreground">{providerName}</strong> ({serviceTitle})
                            </DialogDescription>
                        </div>
                    </div>
                </div>

                <div className="da-modal-body space-y-5">
                    {/* Étoiles de notation */}
                    <div className="bg-surface/50 border border-border rounded-lg p-4 flex flex-col items-center gap-2">
                        <span className="text-caption font-bold text-muted-foreground">
                            Note de satisfaction
                        </span>
                        <div className="flex items-center gap-2">
                            {[1, 2, 3, 4, 5].map((star) => {
                                const active = (hoverRating || rating) >= star;
                                return (
                                    <button
                                        key={star}
                                        type="button"
                                        onMouseEnter={() => setHoverRating(star)}
                                        onMouseLeave={() => setHoverRating(0)}
                                        onClick={() => setRating(star)}
                                        className="p-1.5 transition-transform focus:outline-none"
                                    >
                                        <Star
                                            className={cn(
                                                "w-8 h-8 transition-colors",
                                                active
                                                    ? "text-warning fill-warning"
                                                    : "text-muted-foreground/30"
                                            )}
                                        />
                                    </button>
                                );
                            })}
                        </div>
                        <span className="text-sm font-bold text-foreground">
                            {rating === 5 && "⭐ Parfait, rien à redire !"}
                            {rating === 4 && "👍 Très bien, prestation rapide"}
                            {rating === 3 && "👌 Correct"}
                            {rating === 2 && "⚠️ Mitigé"}
                            {rating === 1 && "👎 Décevant"}
                        </span>
                    </div>

                    {/* Message court */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-caption font-bold text-muted-foreground">
                                Message d'appréciation (optionnel)
                            </label>
                            <span className="text-caption text-muted-foreground tabular-nums">
                                {comment.length}/280
                            </span>
                        </div>
                        <Textarea
                            value={comment}
                            onChange={(e) => setComment(e.target.value.slice(0, 280))}
                            placeholder="Ex : Super rapide et sympa, donjon passé du premier coup ! Merci beaucoup 🙏"
                            rows={3}
                            className="bg-surface/60 border-border resize-none text-sm focus:ring-1 focus:ring-warning"
                        />
                    </div>

                </div>

                {/* Actions */}
                <div className="da-modal-foot">
                    <Button
                        variant="outline"
                        onClick={onClose}
                        disabled={isPending}
                        className="flex-1 border-border bg-surface text-muted-foreground hover:text-foreground"
                    >
                        Annuler
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        disabled={isPending}
                        className="flex-1 bg-accent font-bold text-accent-foreground hover:bg-accent/90"
                    >
                        {isPending ? (
                            <>
                                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                Envoi...
                            </>
                        ) : (
                            <>
                                <Send className="w-4 h-4 mr-2" />
                                Envoyer mon avis
                            </>
                        )}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
