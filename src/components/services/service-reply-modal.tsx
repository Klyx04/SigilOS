"use client";

import { useState, useEffect, useTransition, useRef, useCallback } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Loader2, MessageSquare, Reply } from "lucide-react";
import { toast } from "sonner";
import { getUnreadNotifications, markAsRead } from "@/server/actions/notification-actions";
import { sendServiceReplyAction } from "@/server/actions/service-actions";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import { NotificationType, NotificationCategory } from "@prisma/client";

type ServiceNotification = {
    id: string;
    title: string;
    message: string;
    type: NotificationType;
    category: NotificationCategory;
    read: boolean;
    link: string | null;
    createdAt: Date;
};

/**
 * Modale globale de dialogue service (one-shot) — visible sur tout le dashboard.
 * Un service notification avec `replyTo` + `listingId` ouvre le dialogue ; le
 * serveur vérifie que l'acteur est bien partie prenante de la demande.
 */
export function ServiceReplyModal({ guildId }: { guildId: string }) {
    const [notifs, setNotifs] = useState<ServiceNotification[]>([]);
    const [current, setCurrent] = useState<ServiceNotification | null>(null);
    const [replyText, setReplyText] = useState("");
    const [isPending, startTransition] = useTransition();
    const [isMounted, setIsMounted] = useState(false);
    const processedRef = useRef<Set<string>>(new Set());
    const shownRef = useRef<Set<string>>(new Set());

    useEffect(() => {
        setIsMounted(true);
    }, []);

    const parseLink = useCallback((link: string | null) => {
        if (!link) return null;
        try {
            const url = new URL(link, window.location.origin);
            const replyTo = url.searchParams.get("replyTo") || "";
            const listingId = url.searchParams.get("listingId") || "";
            if (!replyTo || !listingId) return null;
            return { replyTo, listingId };
        } catch {
            return null;
        }
    }, []);

    const fetchAndQueue = useCallback(async () => {
        const res = await getUnreadNotifications(guildId);
        if (!res.success || !res.data) return;
        const serviceNotifs = (res.data as ServiceNotification[])
            .filter(n =>
                (n.type === "SERVICE_REQUEST" || n.type === "SERVICE_REPLY") &&
                parseLink(n.link) !== null
            )
            .filter(n => !processedRef.current.has(n.id));
        if (serviceNotifs.length === 0) return;
        for (const n of serviceNotifs) {
            processedRef.current.add(n.id);
            if (!n.read) markAsRead(n.id, guildId).catch(() => {});
        }
        setNotifs(prev => [...prev, ...serviceNotifs]);
    }, [guildId, parseLink]);

    useEffect(() => {
        if (!isMounted) return;
        fetchAndQueue();
        const interval = setInterval(fetchAndQueue, 10000);
        return () => clearInterval(interval);
    }, [isMounted, fetchAndQueue]);

    useEffect(() => {
        if (notifs.length > 0 && !current) {
            const first = notifs[0];
            if (!shownRef.current.has(first.id)) {
                shownRef.current.add(first.id);
                setCurrent(first);
                setReplyText("");
            }
        }
    }, [notifs, current]);

    const handleClose = () => {
        if (current) {
            setNotifs(prev => prev.filter(n => n.id !== current.id));
            markAsRead(current.id, guildId).catch(() => {});
        }
        setCurrent(null);
        setReplyText("");
    };

    const handleSendReply = () => {
        if (!current || !replyText.trim()) return;
        const parsed = parseLink(current.link);
        if (!parsed) {
            toast.error("Données de notification invalides.");
            handleClose();
            return;
        }
        startTransition(async () => {
            const res = await sendServiceReplyAction(
                guildId,
                parsed.listingId,
                replyText.trim(),
                { toUserId: parsed.replyTo }
            );
            if (res.success) {
                toast.success("Réponse envoyée");
                handleClose();
            } else {
                toast.error(res.error || "Impossible d'envoyer la réponse.");
            }
        });
    };

    if (!isMounted) return null;

    return (
        <Dialog open={!!current} onOpenChange={(open) => !open && handleClose()}>
            <DialogContent
                {...DA_DASHBOARD_SCOPE}
                overlayClassName="da-modal-scrim"
                className="da-modal da-portal max-h-[calc(100dvh-2rem)] w-[min(95vw,32rem)] max-w-lg gap-0 overflow-hidden p-0"
            >
                <div className="da-modal-head pr-10">
                    <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-info">
                            <MessageSquare className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                            <DialogTitle className="da-modal-title">Dialogue service</DialogTitle>
                            <DialogDescription className="sr-only">
                                Réponds à la demande ou à la réponse de service reçue.
                            </DialogDescription>
                            <p className="da-modal-sub mt-0.5 truncate">
                                {current?.type === "SERVICE_REQUEST" ? "Nouvelle demande" : "Réponse reçue"}
                            </p>
                        </div>
                    </div>
                </div>

                <div className="da-modal-body space-y-5">
                    {current && (
                        <>
                            <div className="rounded-lg border border-border bg-surface p-4">
                                <h3 className="text-sm font-semibold text-foreground">{current.title}</h3>
                                <p className="text-sm text-foreground mt-1.5 leading-relaxed">{current.message}</p>
                            </div>
                            <div className="space-y-2">
                                <Label className="text-xs font-semibold text-muted-foreground">Votre réponse</Label>
                                <Textarea
                                    value={replyText}
                                    onChange={(e) => setReplyText(e.target.value)}
                                    placeholder="Saisissez votre message..."
                                    className="bg-surface border-border text-foreground rounded-lg placeholder:text-muted-foreground resize-none h-24 text-xs leading-relaxed"
                                    maxLength={500}
                                />
                            </div>
                        </>
                    )}
                </div>

                <div className="da-modal-foot">
                    <Button
                        type="button"
                        variant="ghost"
                        onClick={handleClose}
                        className="flex-1 border border-border bg-surface text-foreground hover:bg-surface"
                    >
                        Plus tard
                    </Button>
                    <Button
                        type="button"
                        onClick={handleSendReply}
                        disabled={isPending || !replyText.trim()}
                        className="flex-1 bg-accent text-accent-foreground hover:bg-accent/90"
                    >
                        {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Reply className="h-4 w-4 mr-1.5" aria-hidden="true" />Répondre</>}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
