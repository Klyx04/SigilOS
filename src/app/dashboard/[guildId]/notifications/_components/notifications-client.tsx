"use client";

import { useState, useEffect } from "react";
import { getAllNotifications, markAllAsRead, deleteNotification } from "@/server/actions/notification-actions";
import { sendServiceReplyAction } from "@/server/actions/service-actions";
import { NotificationType, NotificationCategory } from "@prisma/client";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Bell, CheckCircle2, X, Check, MessageSquare, Loader2, Filter, ArrowUpRight } from "lucide-react";
import { CategoryIcon, NotificationThumb } from "@/components/notifications/notification-bell";
import {
    buildNotificationFilters,
    notificationCategoryLabel,
} from "@/lib/notification-categories";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import Link from "next/link";
import { toast } from "sonner";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

// Type definition tailored for UI
type Notification = {
    id: string;
    title: string;
    message: string;
    type: NotificationType;
    category: NotificationCategory;
    read: boolean;
    link: string | null;
    createdAt: Date;
    /** Avatar Discord de l'émetteur — `null` ⇒ repli sur le picto de catégorie (`NotificationThumb`). */
    actorImage: string | null;
    /** Asset de l'objet annoncé (illustration de donjon, icône de Dofus…) — `null` ⇒ picto de catégorie. */
    imageUrl: string | null;
    /** Ce que l'asset représente (`NotificationImageKind`). */
    imageKind: string | null;
};

export function NotificationsClient({ guildId }: { guildId: string }) {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [activeTab, setActiveTab] = useState<NotificationCategory | "ALL">("ALL");
    const [statusFilter, setStatusFilter] = useState<"ALL" | "UNREAD" | "READ">("UNREAD");
    const [loading, setLoading] = useState(true);

    const [replyNotif, setReplyNotif] = useState<Notification | null>(null);
    const [replyText, setReplyText] = useState("");
    const [replyPending, setReplyPending] = useState(false);

    const handleSendReply = async () => {
        if (!replyNotif || !replyText.trim()) return;
        setReplyPending(true);
        try {
            const url = new URL(replyNotif.link || "", window.location.origin);
            const replyTo = url.searchParams.get("replyTo") || "";
            const listingId = url.searchParams.get("listingId") || "";

            if (!replyTo || !listingId) {
                toast.error("Données de notification invalides.");
                setReplyPending(false);
                return;
            }

            const res = await sendServiceReplyAction(
                guildId,
                listingId,
                replyText.trim(),
                { toUserId: replyTo }
            );

            if (res.success) {
                toast.success("Votre réponse a été envoyée !");
                setReplyNotif(null);
                setReplyText("");
                handleDismiss(replyNotif.id);
            } else {
                toast.error(res.error || "Impossible d'envoyer la réponse.");
            }
        } catch {
            toast.error("Erreur serveur.");
        } finally {
            setReplyPending(false);
        }
    };

    async function loadNotifications() {
        setLoading(true);
        // Load all notifications (read and unread)
        const result = await getAllNotifications(guildId);
        if (result.success && result.data) {
            setNotifications(result.data as any);
        }
        setLoading(false);
    }

    useEffect(() => {
        loadNotifications();
    }, [guildId]);

    /** ✕ d'une carte : suppression définitive (retire la ligne dans toutes les vues). */
    const handleDismiss = async (id: string) => {
        const previous = notifications;
        setNotifications((prev) => prev.filter((n) => n.id !== id));
        try {
            const res = await deleteNotification(id, guildId);
            if (!res.success) {
                setNotifications(previous);
                toast.error(res.error || "Suppression impossible");
            }
        } catch {
            setNotifications(previous);
            toast.error("Erreur lors de la suppression");
        }
    };

    const handleDismissAll = async () => {
        if (filteredNotifications.length === 0) return;

        const idsToRemove = new Set(filteredNotifications.map(n => n.id));
        setNotifications((prev) => prev.map((n) => idsToRemove.has(n.id) ? { ...n, read: true } : n));

        try {
            await markAllAsRead(guildId);
            toast.success("Notifications marquées comme lues");
        } catch {
            toast.error("Erreur lors de la mise à jour");
        }
    };

    const unreadCount = notifications.filter(n => !n.read).length;

    // First filter by Status (UNREAD / READ / ALL)
    const statusFiltered = notifications.filter(n => {
        if (statusFilter === "UNREAD") return !n.read;
        if (statusFilter === "READ") return n.read;
        return true;
    });

    // Then filter by Category
    const filteredNotifications = statusFiltered.filter(n =>
        activeTab === "ALL" || n.category === activeTab
    );

    // Filtres : **toute** la liste vient de `src/lib/notification-categories.ts` (ordre canonique
    // + libellés FR + « une catégorie vide ne s'affiche pas »).
    const categories = buildNotificationFilters(
        statusFiltered.reduce<Partial<Record<NotificationCategory, number>>>((acc, n) => {
            acc[n.category] = (acc[n.category] ?? 0) + 1;
            return acc;
        }, {}),
        activeTab,
    );

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-notif-page container mx-auto max-w-4xl px-4 py-8">
            <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div className="flex min-w-0 flex-col gap-1">
                    <h1 className="da-title text-2xl sm:text-3xl">
                        Centre de Notifications
                    </h1>
                    <p className="break-words text-sm text-muted-foreground">
                        {unreadCount > 0
                            ? `Vous avez ${unreadCount} notification${unreadCount > 1 ? "s" : ""} non lue${unreadCount > 1 ? "s" : ""}.`
                            : "Aucune nouvelle notification non lue."}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    {unreadCount > 0 && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="min-h-11 gap-2 text-muted-foreground hover:text-foreground"
                            onClick={handleDismissAll}
                        >
                            <Check className="h-4 w-4 text-success" aria-hidden="true" />
                            Tout marquer comme lu
                        </Button>
                    )}
                </div>
            </div>

            {/* Status Filter (Unread / Read / All) */}
            <div className="da-notif-panel mb-4 flex flex-wrap items-center gap-2 p-1.5">
                {[
                    { id: "UNREAD", label: "Non lues", count: unreadCount, icon: Bell },
                    { id: "READ", label: "Historique (Lues)", count: notifications.filter(n => n.read).length, icon: CheckCircle2 },
                    { id: "ALL", label: "Toutes", count: notifications.length, icon: Filter },
                ].map((st) => (
                    <button
                        key={st.id}
                        type="button"
                        aria-pressed={statusFilter === st.id}
                        onClick={() => setStatusFilter(st.id as any)}
                        className={cn(
                            "da-notif-chip flex min-h-11 min-w-[120px] flex-1 items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors",
                            statusFilter === st.id
                                ? "bg-elevated text-foreground"
                                : "text-muted-foreground hover:bg-elevated/60 hover:text-foreground"
                        )}
                    >
                        <st.icon className={cn("h-3.5 w-3.5 shrink-0", statusFilter === st.id ? "text-foreground" : "text-muted-foreground")} aria-hidden="true" />
                        <span className="whitespace-nowrap">{st.label}</span>
                        <span
                            className={cn(
                                "min-w-[24px] rounded-[4px] px-1.5 py-0.5 text-center text-caption font-semibold tabular-nums",
                                statusFilter === st.id ? "border border-border-strong bg-surface text-foreground" : "bg-surface text-muted-foreground"
                            )}
                        >
                            {st.count}
                        </span>
                    </button>
                ))}
            </div>

            {/* Filtres catégories */}
            <div className="da-notif-panel mb-6 grid grid-cols-2 gap-1.5 p-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {categories.map((cat) => {
                    const count = cat.id === "ALL"
                        ? statusFiltered.length
                        : statusFiltered.filter(n => n.category === cat.id).length;

                    return (
                        <button
                            key={cat.id}
                            type="button"
                            aria-pressed={activeTab === cat.id}
                            onClick={() => setActiveTab(cat.id)}
                            className={cn(
                                "da-notif-chip inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors",
                                activeTab === cat.id
                                    ? "bg-elevated text-foreground"
                                    : "text-muted-foreground hover:bg-elevated hover:text-foreground"
                            )}
                        >
                            <CategoryIcon category={cat.id} size={14} />
                            <span className="truncate">{cat.label}</span>
                            <span
                                className={cn(
                                    "min-w-[20px] rounded-[4px] px-1.5 py-0.5 text-center text-caption font-semibold tabular-nums",
                                    activeTab === cat.id ? "bg-surface text-foreground" : "bg-surface text-muted-foreground"
                                )}
                            >
                                {count}
                            </span>
                        </button>
                    );
                })}
            </div>

            <div className="min-h-[55dvh]">
                {loading ? (
                    <div className="space-y-3">
                        {[1, 2, 3].map((i) => (
                            <div key={i} className="da-notif-item h-24 animate-pulse" />
                        ))}
                    </div>
                ) : filteredNotifications.length === 0 ? (
                    <Card className="da-notif-empty flex flex-col items-center justify-center border-dashed py-20">
                        <div className="mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/assets/dofus/game-icons/bell-off.png" alt="" aria-hidden="true" width={40} height={40} loading="lazy" className="object-contain opacity-80" />
                        </div>
                        <p className="font-medium text-muted-foreground">
                            {activeTab === "ALL"
                                ? "Vous êtes à jour !"
                                : `Aucune notification dans la catégorie ${notificationCategoryLabel(activeTab)}.`}
                        </p>
                        {activeTab !== "ALL" && (
                            <Button
                                type="button"
                                variant="link"
                                className="mt-2 min-h-11 text-primary"
                                onClick={() => setActiveTab("ALL")}
                            >
                                Voir toutes les notifications
                            </Button>
                        )}
                    </Card>
                ) : (
                    <div className="grid gap-3">
                        {filteredNotifications.map((notif) => (
                            <div
                                key={notif.id}
                                className="da-notif-item group relative flex items-start gap-4 border border-border p-4 transition-colors hover:border-border-strong"
                            >
                                {/* Pastille : asset de l'objet annoncé → avatar de l'émetteur → picto de catégorie */}
                                <NotificationThumb notification={notif} size={40} />

                                {/* Content */}
                                <div className="min-w-0 flex-1 pt-0.5 pr-10 md:pr-8">
                                    <div className="mb-1 flex flex-wrap items-center gap-2">
                                        <span className="text-caption font-semibold text-muted-foreground">
                                            {notificationCategoryLabel(notif.category)}
                                        </span>
                                        <span className="text-caption text-muted-foreground">
                                            • {format(new Date(notif.createdAt), "d MMMM 'à' HH:mm", { locale: fr })}
                                        </span>
                                    </div>
                                    <h3 className="text-sm font-semibold text-foreground transition-colors group-hover:text-foreground">
                                        {notif.title}
                                    </h3>
                                    <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground group-hover:text-foreground">
                                        {notif.message}
                                    </p>

                                    {notif.link && (() => {
                                        const isServiceReply = notif.link.includes("replyTo=") && notif.link.includes("listingId=");
                                        return (
                                            <div className="mt-3 flex flex-wrap items-center gap-3">
                                                <Link
                                                    href={notif.link}
                                                    className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-primary transition-colors hover:underline"
                                                >
                                                    Accéder
                                                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                                </Link>
                                                {isServiceReply && (
                                                    <Button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setReplyNotif(notif);
                                                        }}
                                                        className="min-h-11 gap-1.5 rounded-lg px-3 text-xs"
                                                    >
                                                        <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                                        Répondre
                                                    </Button>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>

                                {/* Supprimer */}
                                <div className="absolute right-2 top-2 opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100">
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-11 w-11 rounded-lg text-muted-foreground hover:bg-danger/10 hover:text-danger"
                                        onClick={() => handleDismiss(notif.id)}
                                        title="Supprimer cette notification"
                                        aria-label="Supprimer cette notification"
                                    >
                                        <X className="h-4 w-4" aria-hidden="true" />
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            <Dialog open={!!replyNotif} onOpenChange={(open) => !open && setReplyNotif(null)}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    className="da-modal da-portal max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),28rem)] overflow-y-auto p-0"
                >
                    <DialogHeader className="da-modal-head flex-row items-center gap-3 pr-10">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface">
                            <MessageSquare className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <DialogTitle className="da-modal-title">
                            Répondre à la demande
                        </DialogTitle>
                    </DialogHeader>

                    <div className="da-modal-body min-h-0 space-y-4 overflow-y-auto">
                        {replyNotif && (
                            <div className="rounded-lg border border-border bg-surface p-3 text-xs text-muted-foreground">
                                &quot;{replyNotif.message}&quot;
                            </div>
                        )}

                        <div className="space-y-2">
                            <Label htmlFor="service-reply-text" className="text-xs font-semibold text-muted-foreground">Votre réponse</Label>
                            <Textarea
                                id="service-reply-text"
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder="Saisissez votre message pour le client..."
                                className="h-28 resize-none text-xs leading-relaxed"
                                maxLength={500}
                            />
                        </div>
                    </div>

                    <div className="da-modal-foot flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setReplyNotif(null)}
                            className="min-h-11 flex-1 border border-border bg-surface text-foreground hover:bg-elevated hover:text-foreground"
                        >
                            Annuler
                        </Button>
                        <Button
                            type="button"
                            onClick={handleSendReply}
                            disabled={replyPending || !replyText.trim()}
                            className="min-h-11 flex-1 gap-2"
                        >
                            {replyPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Envoyer"}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </div>
    );
}
