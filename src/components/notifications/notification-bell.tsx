"use client";

import { useEffect, useState, useRef } from "react";
import { Bell, Check, Info, X, Loader2 } from "lucide-react";
import type { NotificationCategory } from "@prisma/client";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { markAllAsRead, markAsRead, type Notification } from "@/server/actions/notification-actions";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import {
    buildNotificationFilters,
    notificationCategoryIcon,
    type NotificationFilterId,
} from "@/lib/notification-categories";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

/**
 * Icônes de catégorie : la **source unique** vit dans `src/lib/notification-categories.ts`
 * — partagée avec le centre de notifications **et** le serveur (un palier de succès annoncé
 * dans le flux porte le même picto que sa catégorie). Ré-export conservé : des écrans
 * importent d'ici.
 */
export { NOTIFICATION_CATEGORY_ICONS as CATEGORY_ICONS } from "@/lib/notification-categories";

export function CategoryIcon({ category, size = 14 }: { category: string; size?: number }) {
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={notificationCategoryIcon(category)}
            alt=""
            aria-hidden="true"
            width={size}
            height={size}
            loading="lazy"
            className="object-contain shrink-0"
        />
    );
}

/**
 * Pastille d'une notification, du plus informatif au plus générique :
 *   ① l'**asset de l'objet** annoncé (illustration de donjon, icône de Dofus, objet du marché) ;
 *   ② l'**avatar Discord** de l'émetteur (le même que les bulles d'activité) ;
 *   ③ le **picto de la catégorie** (comportement d'avant).
 *
 * Les deux premiers sont facultatifs (`null` en base) : la pastille est donc **toujours**
 * rendue, on ne laisse jamais un trou visuel. Le chemin d'image est validé **côté serveur**
 * (`sanitizeNotificationImageUrl`) — jamais une URL distante.
 */
export function NotificationThumb({ notification, size = 36 }: { notification: Notification; size?: number }) {
    const boxClass =
        "rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden shrink-0";
    const style = { width: size, height: size };

    if (notification.imageUrl) {
        return (
            <div className={boxClass} style={style}>
                {/* eslint-disable-next-line @next/next/no-img-element -- chemin interne validé en amont */}
                <img src={notification.imageUrl} alt="" className="w-full h-full object-contain p-0.5" loading="lazy" />
            </div>
        );
    }

    if (notification.actorImage) {
        return (
            <div className={boxClass} style={style}>
                {/* eslint-disable-next-line @next/next/no-img-element -- avatar distant (Discord), déjà borné */}
                <img src={notification.actorImage} alt="" className="w-full h-full object-cover" loading="lazy" />
            </div>
        );
    }

    return (
        <div className={boxClass} style={style}>
            <CategoryIcon category={notification.category ?? "ALL"} size={Math.round(size * 0.6)} />
        </div>
    );
}

export function NotificationBell({ userId, guildId, mode = "popover", className }: { userId: string, guildId: string, mode?: "popover" | "simple", className?: string }) {
    const {
        notifications,
        isLoading,
        error,
        refresh,
        removeNotification,
        clearNotifications,
    } = useUnreadNotifications(guildId);
    const [activeCategory, setActiveCategory] = useState<NotificationFilterId>("ALL");
    const [isOpen, setIsOpen] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const router = useRouter();
    const seenIdsRef = useRef<Set<string> | null>(null);

    // Un changement de guilde repart d'un état neuf (filtre + suivi des bulles).
    useEffect(() => {
        setActiveCategory("ALL");
        setActionError(null);
        seenIdsRef.current = null;
    }, [guildId]);

    // Toast des nouvelles notifications : le polling est porté par le hook partagé, on ne
    // réagit ici qu'aux arrivées après le premier chargement (jamais au remontage).
    useEffect(() => {
        if (isLoading) return;

        const currentIds = new Set(notifications.map((n) => n.id));
        if (seenIdsRef.current === null) {
            seenIdsRef.current = currentIds;
            return;
        }

        const fresh = notifications.filter((n) => !seenIdsRef.current!.has(n.id));
        for (const n of fresh) {
            seenIdsRef.current.add(n.id);
            // Freshness check: Only toast if created within last 60 seconds
            // Prevents spamming old unread notifications on remount/ref reset
            const diff = new Date().getTime() - new Date(n.createdAt).getTime();
            if (diff < 60000) {
                const icon = n.type === 'MISSION_VALIDATED' ? <Check className="w-4 h-4 text-success" /> :
                    n.type === 'MISSION_REJECTED' ? <X className="w-4 h-4 text-danger" /> :
                        <Info className="w-4 h-4 text-info" />;
                toast(n.title, {
                    description: n.message,
                    icon,
                    duration: 5000,
                });
            }
        }
    }, [notifications, isLoading]);

    const unreadCount = notifications.length;

    // Comptage par catégorie : la rangée de filtres en découle (`buildNotificationFilters`),
    // donc « ce qui est vide ne s'affiche pas » est une règle, pas une décision d'écran.
    const categoryCounts = notifications.reduce<Partial<Record<NotificationCategory, number>>>((acc, n) => {
        acc[n.category] = (acc[n.category] ?? 0) + 1;
        return acc;
    }, {});
    const filters = buildNotificationFilters(categoryCounts, activeCategory);

    if (mode === "simple") {
        return (
            <div className={cn("relative flex items-center justify-center w-full h-full", className)}>
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex min-w-[1.125rem] h-4.5 items-center justify-center rounded-[4px] bg-danger px-1 text-[10px] font-semibold text-danger-foreground ring-2 ring-background">
                        {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                )}
                <span className="sr-only">Notifications</span>
            </div>
        );
    }

    const handleMarkAllRead = async () => {
        setActionError(null);
        const res = await markAllAsRead(guildId);
        if (!res.success) {
            // On ne vide PAS la pastille si l'action échoue.
            const message = res.error ?? "Impossible de marquer les notifications comme lues.";
            setActionError(message);
            toast.error(message);
            return;
        }
        clearNotifications();
        toast.success("Toutes les notifications marquées comme lues");
    };

    const handleNotificationClick = async (n: Notification) => {
        setActionError(null);
        if (!n.read) {
            const res = await markAsRead(n.id, guildId);
            if (res.success) {
                removeNotification(n.id);
            } else {
                const message = res.error ?? "Mise à jour impossible.";
                setActionError(message);
                toast.error(message);
            }
        }
        if (n.link) {
            router.push(n.link);
            setIsOpen(false);
        }
    };

    return (
        <Popover open={isOpen} onOpenChange={setIsOpen}>
            <PopoverTrigger asChild>
                <Button variant="ghost" size="icon" className={cn("relative text-muted-foreground hover:text-foreground transition-colors", className)}>
                    <Bell className="h-4 w-4" />
                    {unreadCount > 0 && (
                        <span className="absolute -top-1 -right-1 z-10 flex min-w-[1rem] h-4 items-center justify-center rounded-[4px] bg-danger px-1 text-[9px] font-semibold text-danger-foreground ring-2 ring-background">
                            {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                    )}
                    <span className="sr-only">Notifications</span>
                </Button>
            </PopoverTrigger>
            <PopoverContent
                {...DA_DASHBOARD_SCOPE}
                className="da-portal w-[min(calc(100vw-2rem),24rem)] max-h-[calc(100dvh-2rem)] p-0 overflow-hidden rounded-xl border border-border bg-popover shadow-none"
                align="end"
                side="bottom"
                sideOffset={8}
                collisionPadding={16}
                avoidCollisions
            >
                <div className="flex items-center justify-between border-b border-border bg-surface px-4 py-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-foreground">Notifications</h4>
                    {unreadCount > 0 && (
                        <Button variant="ghost" size="sm" className="min-h-11 px-2 text-caption font-semibold text-muted-foreground transition-colors hover:text-foreground" onClick={handleMarkAllRead}>
                            Tout lu
                            <Check className="ml-1 h-3 w-3" aria-hidden="true" />
                        </Button>
                    )}
                </div>

                {(actionError || error) && (
                    <div
                        role="alert"
                        className="flex items-center justify-between gap-2 border-b border-danger/30 bg-danger/10 px-3 py-2 text-caption text-danger"
                    >
                        <span className="min-w-0 truncate">{actionError ?? error}</span>
                        <button
                            type="button"
                            onClick={() => {
                                setActionError(null);
                                void refresh();
                            }}
                            className="shrink-0 underline underline-offset-2 hover:text-danger/80"
                        >
                            Réessayer
                        </button>
                    </div>
                )}

                {/* Filtres : **une seule rangée régulière** (grille de 3) et **uniquement les
                    catégories qui contiennent quelque chose** — « Toutes » + les non vides + la
                    catégorie active (`buildNotificationFilters`, source unique). Afficher huit
                    filtres à (0) dans trois rangées bancales ne renseignait personne. */}
                <div className="grid grid-cols-3 gap-1.5 border-b border-border bg-surface p-2">
                    {filters.map((cat) => {
                        const count = cat.id === "ALL"
                            ? notifications.length
                            : notifications.filter(n => n.category === cat.id).length;

                        return (
                            <button
                                key={cat.id}
                                type="button"
                                aria-pressed={activeCategory === cat.id}
                                onClick={() => setActiveCategory(cat.id)}
                                className={cn(
                                    "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-caption font-semibold transition-colors",
                                    activeCategory === cat.id
                                        ? "border-border-strong bg-elevated text-foreground"
                                        : "border-border bg-surface text-muted-foreground hover:bg-elevated hover:text-foreground"
                                )}
                            >
                                <CategoryIcon category={cat.id} />
                                <span className="truncate">{cat.label}</span>
                                <span className="text-caption tabular-nums opacity-70">({count})</span>
                            </button>
                        );
                    })}
                </div>

                <ScrollArea className="max-h-[min(350px,65dvh)]">
                    {isLoading ? (
                        <div className="p-12 text-center text-xs text-muted-foreground flex flex-col items-center gap-4">
                            <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
                            Chargement...
                        </div>
                    ) : notifications.filter(n => activeCategory === "ALL" || n.category === activeCategory).length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-[300px] text-muted-foreground gap-3 px-6 text-center">
                            <div className="w-16 h-16 rounded-[4px] bg-elevated border border-border flex items-center justify-center overflow-hidden">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src="/assets/dofus/game-icons/bell-off.png" alt="" aria-hidden="true" width={40} height={40} loading="lazy" className="object-contain opacity-80" />
                            </div>
                            <p className="text-xs font-semibold text-muted-foreground">
                                {activeCategory === "ALL" ? "Aucune notification" : "Aucune notification dans ce filtre"}
                            </p>
                            <p className="text-caption text-muted-foreground/70">
                                Les nouveautés (missions, songes, donjons, marché…) arrivent ici.
                            </p>
                        </div>
                    ) : (
                        <div className="grid divide-y divide-border">
                            {notifications
                                .filter(n => activeCategory === "ALL" || n.category === activeCategory)
                                .map((n) => (
                                <button
                                    key={n.id}
                                    type="button"
                                    className="flex min-h-11 w-full cursor-pointer items-start gap-3 p-3 text-left transition-colors hover:bg-elevated/50"
                                    onClick={() => handleNotificationClick(n)}
                                >
                                    <NotificationThumb notification={n} size={36} />
                                    <span className="space-y-1 overflow-hidden flex-1 min-w-0">
                                        <span className="block truncate text-sm font-semibold leading-tight text-foreground">{n.title}</span>
                                        <span className="block text-xs text-muted-foreground line-clamp-2 leading-relaxed">{n.message}</span>
                                        <span className="block text-caption text-muted-foreground font-mono pt-1">
                                            {new Date(n.createdAt).toLocaleDateString("fr-FR")} à {new Date(n.createdAt).toLocaleTimeString("fr-FR", { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </ScrollArea>
                <div className="border-t border-border bg-surface p-2">
                    <Button variant="ghost" size="sm" className="min-h-11 w-full text-caption font-semibold transition-colors hover:bg-elevated hover:text-foreground" asChild>
                        <Link href={`/dashboard/${guildId}/notifications`}>
                            Voir toutes les notifications
                        </Link>
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
