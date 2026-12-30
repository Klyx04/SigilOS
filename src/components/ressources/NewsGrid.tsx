"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, ChevronDown, ExternalLink, Hash, RefreshCw } from "lucide-react";
import { DiscordIcon } from "@/components/shared/icons";
import { toast } from "sonner";
import { useParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { KralamoureWidget } from "@/components/ressources/KralamoureWidget";
import { getUserContext, type UserContext } from "@/server/actions/user-actions";
import { sendNewsToDiscord } from "@/server/actions/news-discord-actions";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

interface NewsItem {
    title: string;
    link: string;
    pubDate: string;
    description: string;
    imageUrl?: string;
    category?: string;
}

const FEEDS = [
    { key: "news", label: "Actualités", icon: Bell },
    { key: "changelog", label: "Changelog", icon: RefreshCw },
    { key: "devblog", label: "Devblog", icon: Bell },
    { key: "dpln", label: "Guides & Quêtes (DPLN)", icon: Bell },
] as const;

type FeedKey = (typeof FEEDS)[number]["key"];
const MONTHS_FR = ["jan.", "fév.", "mar.", "avr.", "mai", "jun.", "jul.", "aoû.", "sep.", "oct.", "nov.", "déc."];

function formatPubDate(raw: string): string {
    if (!raw) return "";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getDate()} ${MONTHS_FR[date.getMonth()]} ${date.getFullYear()}`;
}

function NewsImage({ src, alt }: { src?: string; alt: string }) {
    const [failed, setFailed] = useState(false);
    if (!src || failed) {
        return (
            <span className="da-news-image-fallback">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/assets/ui/logo-v2.png" alt="" className="h-8 w-8 object-contain opacity-50" />
            </span>
        );
    }
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt={alt}
            referrerPolicy="no-referrer"
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setFailed(true)}
        />
    );
}

export function NewsGrid({
    defaultFeed = "news",
    hideSelector = false,
    title,
    maxItems = 8,
    showKralamoure = false,
    layout = "grid",
}: {
    defaultFeed?: FeedKey;
    hideSelector?: boolean;
    title?: string;
    maxItems?: number;
    showKralamoure?: boolean;
    layout?: "grid" | "list";
}) {
    const [activeFeed, setActiveFeed] = useState<FeedKey>(defaultFeed);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [items, setItems] = useState<NewsItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [query, setQuery] = useState("");
    const [userCtx, setUserCtx] = useState<UserContext | null>(null);
    const [sending, setSending] = useState<string | null>(null);
    const [previewItem, setPreviewItem] = useState<{ item: NewsItem; feedLabel: string } | null>(null);
    const [targetChannelName, setTargetChannelName] = useState("annonces");

    const params = useParams();
    const discordGuildId = params.guildId as string;
    const currentFeed = FEEDS.find((feed) => feed.key === activeFeed) ?? FEEDS[0];

    useEffect(() => {
        if (!discordGuildId) return;
        getUserContext(discordGuildId).then(setUserCtx).catch(() => {});
        import("@/server/actions/news-discord-actions")
            .then(({ getNewsTargetChannelName }) => getNewsTargetChannelName(discordGuildId))
            .then((res) => {
                if (res.success && res.channelName) setTargetChannelName(res.channelName);
            })
            .catch(() => {});
    }, [discordGuildId]);

    const fetchNews = useCallback(async (feedKey: FeedKey) => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/resources/news?feed=${feedKey}`, { cache: "no-store" });
            const data = (await res.json()) as { items: NewsItem[]; error?: string };
            if (data.error && !data.items?.length) setError("Flux temporairement indisponible.");
            else setItems(data.items ?? []);
        } catch {
            setError("Impossible de charger le flux RSS.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchNews(activeFeed);
    }, [activeFeed, fetchNews]);

    async function sendItem(item: NewsItem, feedLabel: string) {
        if (!discordGuildId) return;
        setSending(item.link);
        setPreviewItem(null);
        try {
            const res = await sendNewsToDiscord(discordGuildId, {
                title: item.title,
                url: item.link,
                imageUrl: item.imageUrl,
                description: item.description,
                pubDate: item.pubDate,
                category: feedLabel,
            });
            if (res.success) toast.success("Envoyé sur Discord !");
            else toast.error(`Échec de l'envoi : ${res.error || "erreur inconnue"}`);
        } catch {
            toast.error("Impossible de contacter l'API Discord.");
        } finally {
            setSending(null);
        }
    }

    const canShare =
        Boolean(userCtx?.isAdmin && (userCtx.newsBroadcastEnabled || userCtx.isSuperAdmin)) &&
        activeFeed !== "changelog";
    const needle = query.trim().toLowerCase();
    const filtered = needle
        ? items.filter((item) => `${item.title} ${item.description}`.toLowerCase().includes(needle))
        : items;
    const shown = filtered.slice(0, maxItems);
    const [featured, ...rest] = shown;

    return (
        <div className="da-news space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
                {title ? (
                    <h3 className="da-news-title">{title}</h3>
                ) : !hideSelector ? (
                    <div className="relative">
                        <button
                            type="button"
                            onClick={() => setDropdownOpen((open) => !open)}
                            className="da-news-select-btn"
                            aria-expanded={dropdownOpen}
                        >
                            {currentFeed.label}
                            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", dropdownOpen && "rotate-180")} />
                        </button>
                        {dropdownOpen && (
                            <ul className="da-news-dropdown">
                                {FEEDS.map((feed) => (
                                    <li key={feed.key}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setActiveFeed(feed.key);
                                                setDropdownOpen(false);
                                            }}
                                            className={cn("da-news-dropdown-item", activeFeed === feed.key && "font-semibold text-foreground")}
                                        >
                                            {feed.label}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                ) : (
                    <span />
                )}
                <div className="flex items-center gap-2">
                    {items.length > 0 && (
                        <input
                            type="search"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="Filtrer…"
                            aria-label={`Filtrer ${title || currentFeed.label}`}
                            className="da-news-search h-9 w-36 px-2.5 text-xs"
                        />
                    )}
                    <button
                        type="button"
                        onClick={() => void fetchNews(activeFeed)}
                        disabled={loading}
                        className="da-news-refresh h-9"
                    >
                        <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden="true" />
                        Rafraîchir
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="da-news-skeleton h-48" />
                    <div className="da-news-skeleton h-48" />
                </div>
            ) : error || shown.length === 0 ? (
                <div className="da-ressources-panel p-6 text-center">
                    <p className="text-sm font-semibold text-foreground">{error ?? "Aucun article trouvé"}</p>
                    <p className="mt-1 text-xs text-muted-foreground">Essaie un autre flux ou rafraîchis.</p>
                    <button type="button" onClick={() => void fetchNews(activeFeed)} className="da-news-refresh mt-3 h-9">
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Réessayer
                    </button>
                </div>
            ) : layout === "list" ? (
                <div className="space-y-2">
                    {shown.map((item, index) => (
                        <a
                            key={`${item.link}-${index}`}
                            href={item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="da-news-list-item group"
                        >
                            <span className="h-12 w-12 shrink-0 overflow-hidden rounded-md border border-border">
                                <NewsImage src={item.imageUrl} alt="" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold text-foreground">{item.title}</span>
                                <span className="mt-0.5 block text-caption text-muted-foreground">
                                    {formatPubDate(item.pubDate)}
                                    {item.category ? ` · ${item.category}` : ""}
                                </span>
                            </span>
                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </a>
                    ))}
                </div>
            ) : (
                <div className="space-y-3">
                    {featured && (
                        <article className="da-news-featured">
                            <a href={featured.link} target="_blank" rel="noopener noreferrer" className="block">
                                <div className="relative h-44 overflow-hidden border-b border-border">
                                    <NewsImage src={featured.imageUrl} alt={featured.title} />
                                    {canShare && (
                                        <button
                                            type="button"
                                            onClick={(event) => {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                setPreviewItem({ item: featured, feedLabel: currentFeed.label });
                                            }}
                                            disabled={sending === featured.link}
                                            className="da-news-share absolute right-2 top-2"
                                            title="Partager sur Discord"
                                            aria-label="Partager sur Discord"
                                        >
                                            <DiscordIcon className="h-3.5 w-3.5" />
                                        </button>
                                    )}
                                </div>
                                <div className="p-3.5">
                                    <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                                        {featured.category && <span className="da-news-chip">{featured.category}</span>}
                                        <span>{formatPubDate(featured.pubDate)}</span>
                                    </div>
                                    <h4 className="mt-1.5 line-clamp-2 text-base font-semibold leading-tight text-foreground">
                                        {featured.title}
                                    </h4>
                                    {featured.description && (
                                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                            {featured.description}
                                        </p>
                                    )}
                                </div>
                            </a>
                        </article>
                    )}
                    {showKralamoure && <KralamoureWidget />}
                    <div className="grid gap-2">
                        {rest.map((item, index) => (
                            <a
                                key={`${item.link}-${index}`}
                                href={item.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="da-news-side group"
                            >
                                <span className="h-11 w-11 shrink-0 overflow-hidden rounded-md border border-border">
                                    <NewsImage src={item.imageUrl} alt="" />
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-caption text-muted-foreground">{formatPubDate(item.pubDate)}</span>
                                    <span className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
                                        {item.title}
                                    </span>
                                </span>
                                {canShare && (
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.preventDefault();
                                            event.stopPropagation();
                                            setPreviewItem({ item, feedLabel: currentFeed.label });
                                        }}
                                        disabled={sending === item.link}
                                        className="da-news-share"
                                        title="Partager sur Discord"
                                        aria-label="Partager sur Discord"
                                    >
                                        <DiscordIcon className="h-3 w-3" />
                                    </button>
                                )}
                            </a>
                        ))}
                    </div>
                </div>
            )}

            <Dialog open={!!previewItem} onOpenChange={(open) => !open && setPreviewItem(null)}>
                <DialogContent className="da-news-dialog max-w-lg gap-0 p-0">
                    <DialogHeader className="border-b border-border p-4">
                        <DialogTitle className="text-base font-semibold text-foreground">Notification de guilde</DialogTitle>
                        <DialogDescription className="text-xs text-muted-foreground">
                            Vérifie le rendu avant l&apos;envoi dans le salon de notifications.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 p-4">
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Hash className="h-3.5 w-3.5" aria-hidden="true" />
                            Posté dans <span className="font-semibold text-info">#{targetChannelName}</span>
                        </p>
                        {previewItem && (
                            <div className="da-news-preview p-3">
                                <span className="da-news-chip">{previewItem.feedLabel}</span>
                                <p className="mt-1.5 text-sm font-semibold text-foreground">{previewItem.item.title}</p>
                                <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{previewItem.item.description}</p>
                            </div>
                        )}
                    </div>
                    <DialogFooter className="border-t border-border p-4">
                        <button type="button" onClick={() => setPreviewItem(null)} className="da-news-refresh h-10">
                            Annuler
                        </button>
                        <button
                            type="button"
                            onClick={() => previewItem && void sendItem(previewItem.item, previewItem.feedLabel)}
                            disabled={!previewItem || sending !== null}
                            className="da-news-send h-10"
                        >
                            Envoyer sur Discord
                        </button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
