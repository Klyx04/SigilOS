"use client";

import { useState, useTransition } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { Bell, Send, Users, AlertTriangle } from "lucide-react";
import { sendDjCustomReminder } from "@/server/actions/dungeon-finder-actions";
import type { DjPostWithDetails } from "@/server/actions/dungeon-finder-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface DjReminderModalProps {
    isOpen: boolean;
    onClose: () => void;
    post: DjPostWithDetails;
    guildId: string;
}

export function DjReminderModal({ isOpen, onClose, post, guildId }: DjReminderModalProps) {
    const [message, setMessage] = useState("");
    const [isPending, startTransition] = useTransition();

    const acceptedParticipants = post.participants.filter(p => p.status === "ACCEPTED");
    const MAX_CHARS = 500;
    const remaining = MAX_CHARS - message.length;

    // Check if 24h cooldown is still active
    const canSend = !post.lastReminderAt ||
        (Date.now() - new Date(post.lastReminderAt).getTime()) >= 24 * 60 * 60 * 1000;

    const cooldownHoursLeft = post.lastReminderAt
        ? Math.ceil((24 * 60 * 60 * 1000 - (Date.now() - new Date(post.lastReminderAt).getTime())) / 3600000)
        : 0;

    function handleSend() {
        if (!message.trim()) {
            toast.error("Le message ne peut pas être vide.");
            return;
        }
        startTransition(async () => {
            const res = await sendDjCustomReminder(guildId, post.id, message);
            if (res.success) {
                const pinged = (res as { pinged?: number }).pinged;
                const skipped = (res as { skipped?: number }).skipped;
                toast.success(
                    typeof pinged === "number" || typeof skipped === "number"
                        ? `📣 Relance envoyée (${pinged ?? 0} pingé(s), ${skipped ?? 0} déjà en vocal) !`
                        : "📣 Relance envoyée sur Discord !"
                );
                setMessage("");
                onClose();
            } else {
                toast.error(res.error || "Erreur lors de l'envoi de la relance.");
            }
        });
    }

    function handleClose() {
        if (!isPending) {
            setMessage("");
            onClose();
        }
    }

    return (
        <Dialog open={isOpen} onOpenChange={handleClose}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal w-[min(95vw,32rem)] max-w-lg max-h-[90dvh] gap-0 p-0"
            >
                {/* Header */}
                <DialogHeader className="da-modal-head pr-10">
                    <div className="flex items-center gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-warning/25 bg-warning/10">
                            <Bell className="w-5 h-5 text-warning" />
                        </div>
                        <div>
                            <DialogTitle className="da-modal-title">
                                Envoyer une relance
                            </DialogTitle>
                            <DialogDescription className="da-modal-sub mt-0.5 normal-case">
                                Pinge les participants acceptés absents du vocal
                            </DialogDescription>
                        </div>
                    </div>
                </DialogHeader>

                <div className="da-modal-body space-y-5">
                    {/* Participants to ping */}
                    <div className="flex items-center gap-3 rounded-lg border border-border bg-surface/50 p-3.5">
                        <div className="w-8 h-8 rounded-lg bg-info/10 border border-info/20 flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4 text-info" />
                        </div>
                        <div>
                            <p className="text-caption text-muted-foreground font-bold">
                                Participants à pinger
                            </p>
                            <p className="text-sm font-bold text-foreground mt-0.5">
                                {acceptedParticipants.length > 0
                                    ? `${acceptedParticipants.length} participant${acceptedParticipants.length > 1 ? "s" : ""} accepté${acceptedParticipants.length > 1 ? "s" : ""}`
                                    : "Aucun participant accepté"
                                }
                            </p>
                        </div>
                    </div>

                    {/* Cooldown warning */}
                    {!canSend && (
                        <div className="bg-danger/20 border border-danger/40 rounded-lg p-3.5 flex items-center gap-3">
                            <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
                            <p className="text-sm text-danger">
                                Anti-spam : prochaine relance possible dans <strong>{cooldownHoursLeft}h</strong>.
                            </p>
                        </div>
                    )}

                    {/* Message input */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <label className="text-caption text-muted-foreground font-bold">
                                Message libre
                            </label>
                            <span className={`text-caption font-bold tabular-nums ${remaining < 50 ? "text-danger" : "text-muted-foreground"}`}>
                                {remaining}/{MAX_CHARS}
                            </span>
                        </div>
                        <textarea
                            value={message}
                            onChange={(e) => setMessage(e.target.value.slice(0, MAX_CHARS))}
                            placeholder="Ex: On se retrouve à 20h sur le serveur, préparez votre stuff farm !"
                            rows={4}
                            className="w-full bg-surface/60 border border-border rounded-lg px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-warning/40 resize-none transition-all"
                            disabled={isPending || !canSend}
                        />
                        <p className="text-caption text-muted-foreground">
                            Ce message sera envoyé en embed Discord avec vos infos de leader.
                        </p>
                    </div>

                    {/* Actions */}
                    <div className="flex gap-3 border-t border-border pt-4">
                        <Button
                            variant="outline"
                            className="h-11 flex-1 border-border bg-surface font-bold text-muted-foreground hover:bg-surface hover:text-foreground"
                            onClick={handleClose}
                            disabled={isPending}
                        >
                            Annuler
                        </Button>
                        <Button
                            className="h-11 flex-1 bg-accent font-bold text-accent-foreground transition-colors hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={handleSend}
                            disabled={isPending || !canSend || !message.trim() || acceptedParticipants.length === 0}
                        >
                            <Send className="w-4 h-4 mr-2" />
                            {isPending ? "Envoi..." : "Envoyer la relance"}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
