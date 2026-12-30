"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { GameIcon } from "@/components/shared/game-icon";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";
import {
    notificationCategoryIcon,
    notificationCategoryLabel,
} from "@/lib/notification-categories";
import {
    clearAccountNotifications,
    deleteAccountNotification,
    loadMoreAccountNotifications,
    markAccountNotificationRead,
    markAllAccountNotificationsRead,
} from "@/server/actions/account-notification-actions";
import type { AccountNotificationView } from "@/server/account-notifications";
import { cn } from "@/lib/utils";

/**
 * Liste de la boîte **compte** (rang 65, lot N3).
 *
 * Aucun filtre par guilde, aucune action de guilde : les mutations sont
 * celles de `account-notification-actions.ts` (session + `guildId: null`).
 * La date est formatée dans un fuseau fixe pour éviter un décalage d'hydratation.
 */
const DATE_FORMAT = new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Paris",
});

function formatDate(value: Date | string): string {
    return DATE_FORMAT.format(new Date(value));
}

export function AccountNotificationsClient({
    items: initialItems,
    unread: initialUnread,
    total: initialTotal,
    focusId = null,
}: {
    items: AccountNotificationView[];
    unread: number;
    total: number;
    focusId?: string | null;
}) {
    const pathname = usePathname();
    const [isPending, startTransition] = useTransition();
    const [items, setItems] = useState<AccountNotificationView[]>(initialItems);
    const [unread, setUnread] = useState(initialUnread);
    const [total, setTotal] = useState(initialTotal);
    const [filter, setFilter] = useState<"ALL" | "UNREAD">("ALL");
    const [clearOpen, setClearOpen] = useState(false);

    const markRead = (id: string) => {
        startTransition(async () => {
            const result = await markAccountNotificationRead(id);
            if (result.success) {
                setItems((prev) =>
                    prev.map((n) => (n.id === id ? { ...n, read: true } : n))
                );
                setUnread((prev) => Math.max(0, prev - 1));
            } else {
                toast.error(result.error ?? "Mise à jour impossible.");
            }
        });
    };

    const removeOne = (id: string) => {
        startTransition(async () => {
            const target = items.find((n) => n.id === id);
            const result = await deleteAccountNotification(id);
            if (result.success) {
                setItems((prev) => prev.filter((n) => n.id !== id));
                setTotal((prev) => Math.max(0, prev - 1));
                if (target && !target.read) setUnread((prev) => Math.max(0, prev - 1));
                toast.success("Notification supprimée.");
            } else {
                toast.error(result.error ?? "Suppression impossible.");
            }
        });
    };

    const markAll = () => {
        startTransition(async () => {
            const result = await markAllAccountNotificationsRead();
            if (result.success) {
                setItems((prev) => prev.map((n) => ({ ...n, read: true })));
                setUnread(0);
                toast.success("Tout est marqué comme lu.");
            } else {
                toast.error(result.error ?? "Mise à jour impossible.");
            }
        });
    };

    const confirmClearAll = () => {
        setClearOpen(false);
        startTransition(async () => {
            const result = await clearAccountNotifications();
            if (result.success) {
                setItems([]);
                setTotal(0);
                setUnread(0);
                toast.success("Notifications effacées.");
            } else {
                toast.error(result.error ?? "Suppression impossible.");
            }
        });
    };

    const loadMore = () => {
        startTransition(async () => {
            const result = await loadMoreAccountNotifications(items.length);
            if (result.success && result.items) {
                setItems((prev) => {
                    const seen = new Set(prev.map((n) => n.id));
                    return [...prev, ...result.items!.filter((n) => !seen.has(n.id))];
                });
                if (typeof result.total === "number") setTotal(result.total);
                if (typeof result.unread === "number") setUnread(result.unread);
            } else {
                toast.error(result.error ?? "Chargement impossible.");
            }
        });
    };

    if (items.length === 0) {
        return (
            <div {...DA_DASHBOARD_SCOPE} className="da-portal da-notif-empty rounded-lg border border-border bg-surface p-6 text-center">
                <GameIcon
                    src="/assets/dofus/game-icons/bell-off.png"
                    className="mx-auto h-10 w-10 opacity-80"
                />
                <p className="mt-3 text-sm font-medium text-foreground">
                    Aucune notification pour le moment.
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                    Les réponses à tes signalements et les nouveautés du site apparaîtront ici.
                </p>
            </div>
        );
    }

    const visibleItems = filter === "UNREAD" ? items.filter((n) => !n.read) : items;

    return (
        <div {...DA_DASHBOARD_SCOPE} className="da-portal da-notif-account space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                    {total} notification{total > 1 ? "s" : ""}
                    {unread > 0
                        ? ` · ${unread} non lue${unread > 1 ? "s" : ""}`
                        : " · tout est lu"}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 rounded-lg border border-border bg-surface p-1">
                        <button
                            type="button"
                            onClick={() => setFilter("ALL")}
                            aria-pressed={filter === "ALL"}
                            className={cn(
                                "min-h-11 rounded-md px-3 text-xs font-semibold transition-colors",
                                filter === "ALL"
                                    ? "bg-elevated text-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            Toutes
                        </button>
                        <button
                            type="button"
                            onClick={() => setFilter("UNREAD")}
                            aria-pressed={filter === "UNREAD"}
                            className={cn(
                                "min-h-11 rounded-md px-3 text-xs font-semibold transition-colors",
                                filter === "UNREAD"
                                    ? "bg-elevated text-foreground"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            Non lues
                        </button>
                    </div>
                    {unread > 0 && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={markAll}
                            disabled={isPending}
                            className="min-h-11"
                        >
                            Tout marquer comme lu
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setClearOpen(true)}
                        disabled={isPending}
                        className="min-h-11"
                    >
                        Tout effacer
                    </Button>
                </div>
            </div>

            {visibleItems.length === 0 ? (
                <div className="da-notif-empty rounded-lg border border-border bg-surface p-6 text-center">
                    <p className="text-sm text-muted-foreground">
                        Aucune notification non lue.
                    </p>
                </div>
            ) : (
                <ul className="space-y-2">
                    {visibleItems.map((notification) => {
                        const selfLink = notification.link === pathname;
                        const isFocused = focusId !== null && notification.id === focusId;

                        return (
                            <li
                                key={notification.id}
                                id={`notification-${notification.id}`}
                                className={cn(
                                    "da-notif-item rounded-lg p-4",
                                    notification.read ? "border-border" : "border-primary/40",
                                    isFocused && "ring-2 ring-primary ring-offset-2 ring-offset-background"
                                )}
                            >
                                <div className="flex items-start gap-3">
                                    <GameIcon
                                        src={notificationCategoryIcon(notification.category)}
                                        className="mt-0.5 h-6 w-6 shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-sm font-semibold text-foreground">
                                                {notification.title}
                                            </p>
                                            {!notification.read && (
                                                <span className="rounded-[4px] border border-primary/30 px-2 py-0.5 text-[11px] font-medium text-primary">
                                                    Nouveau
                                                </span>
                                            )}
                                        </div>
                                        <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
                                            {notification.message}
                                        </p>
                                        <p className="mt-2 text-xs text-muted-foreground">
                                            {formatDate(notification.createdAt)} ·{" "}
                                            {notificationCategoryLabel(notification.category)}
                                        </p>
                                        <div className="mt-2 flex flex-wrap items-center gap-3">
                                            {notification.link && !selfLink && (
                                                <Link
                                                    href={notification.link}
                                                    className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-2 hover:underline"
                                                >
                                                    Ouvrir
                                                </Link>
                                            )}
                                            {!notification.read && (
                                                <button
                                                    type="button"
                                                    onClick={() => markRead(notification.id)}
                                                    disabled={isPending}
                                                    className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground disabled:opacity-50"
                                                >
                                                    Marquer comme lue
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                onClick={() => removeOne(notification.id)}
                                                disabled={isPending}
                                                className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline underline-offset-2 hover:text-danger disabled:opacity-50"
                                            >
                                                Supprimer
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}

            {items.length < total && (
                <div className="flex justify-center">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={loadMore}
                        disabled={isPending}
                        className="min-h-11"
                    >
                        Charger plus
                    </Button>
                </div>
            )}

            <Dialog open={clearOpen} onOpenChange={setClearOpen}>
                <DialogContent
                    {...DA_DASHBOARD_SCOPE}
                    className="da-modal da-portal w-[min(calc(100vw-2rem),26rem)] p-0"
                >
                    <DialogHeader className="da-modal-head pr-10">
                        <DialogTitle className="da-modal-title">Tout effacer ?</DialogTitle>
                    </DialogHeader>
                    <div className="da-modal-body space-y-2 text-sm text-muted-foreground">
                        <p>Toutes tes notifications seront retirées de ta boîte compte.</p>
                        <p className="text-foreground">Cette action est définitive.</p>
                    </div>
                    <DialogFooter className="da-modal-foot flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setClearOpen(false)}
                            disabled={isPending}
                            className="min-h-11"
                        >
                            Annuler
                        </Button>
                        <Button
                            type="button"
                            onClick={confirmClearAll}
                            disabled={isPending}
                            className="min-h-11"
                        >
                            Effacer tout
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
