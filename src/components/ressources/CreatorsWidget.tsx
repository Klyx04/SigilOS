"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Tv, Youtube, MonitorPlay } from "lucide-react";
import { getContentCreators } from "@/server/actions/resources-actions";
import { getAggregatedFeed } from "@/server/actions/feed-actions";
import { cn } from "@/lib/utils";

interface Creator {
    id?: string;
    name: string;
    role: string;
    youtube?: string | null;
    twitch?: string | null;
    handle?: string | null;
    color: string;
    order: number;
}

export function CreatorsWidget({ guildId }: { guildId: string }) {
    const [creators, setCreators] = useState<Creator[]>([]);
    const [liveData, setLiveData] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [platform, setPlatform] = useState<"all" | "youtube" | "twitch">("all");

    const load = useCallback(async () => {
        try {
            const [data, res] = await Promise.all([getContentCreators(guildId), getAggregatedFeed(guildId)]);
            setCreators(data || []);
            if (res.success && res.data) setLiveData(res.data);
        } catch {
            // Vitrine en lecture seule : un flux indisponible laisse les cartes sans statut.
        } finally {
            setLoading(false);
        }
    }, [guildId]);

    useEffect(() => {
        void load();
    }, [load]);

    function getCreatorActivity(handle?: string | null) {
        if (!handle || !liveData.length) return { status: "offline" as const };
        const h = handle.toLowerCase().replace("@", "").trim();
        const creatorItems = liveData.filter((item) => item.creatorId?.toLowerCase().includes(h));
        if (creatorItems.length === 0) return { status: "offline" as const };
        const liveStream = creatorItems.find((item) => item.type === "TWITCH");
        if (liveStream) return { status: "live" as const, link: liveStream.url, item: liveStream };
        const sorted = [...creatorItems].sort(
            (a, b) => new Date(b.published).getTime() - new Date(a.published).getTime(),
        );
        const youngest = sorted[0];
        if (youngest) {
            const ageHours = (Date.now() - new Date(youngest.published).getTime()) / 3_600_000;
            if (ageHours < 48) return { status: "video" as const, link: youngest.url, item: youngest };
            return { status: "offline" as const, link: youngest.url, item: youngest };
        }
        return { status: "offline" as const };
    }

    if (loading) {
        return (
            <div className="da-ressources-panel flex h-40 flex-col items-center justify-center gap-3">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
                <span className="text-xs text-muted-foreground">Chargement des créateurs…</span>
            </div>
        );
    }

    const filtered = creators.filter((creator) => {
        if (platform === "youtube") return Boolean(creator.youtube);
        if (platform === "twitch") return Boolean(creator.twitch);
        return true;
    });

    return (
        <div className="da-creator space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                    <span className="reg-mono text-foreground">{creators.length}</span> créateur{creators.length > 1 ? "s" : ""} suivi{creators.length > 1 ? "s" : ""}
                </p>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par plateforme">
                    {(["all", "youtube", "twitch"] as const).map((id) => (
                        <button
                            key={id}
                            type="button"
                            onClick={() => setPlatform(id)}
                            aria-pressed={platform === id}
                            className={cn("da-creator-chip", platform === id && "da-creator-chip-active")}
                        >
                            {id === "all" ? "Toutes" : id === "youtube" ? "YouTube" : "Twitch"}
                        </button>
                    ))}
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="da-ressources-panel p-8 text-center text-sm text-muted-foreground">
                    Aucun créateur configuré pour le moment.
                </div>
            ) : (
                <div className="da-creator-grid">
                    {filtered.map((creator) => {
                        const activity = getCreatorActivity(creator.handle ?? undefined);
                        const status = activity.status;
                        let avatarUrl: string | null = null;
                        if (creator.youtube) {
                            const match = creator.youtube.match(/@([a-zA-Z0-9_-]+)/);
                            if (match) avatarUrl = `https://unavatar.io/youtube/${match[1]}?fallback=false`;
                        }
                        if (!avatarUrl && creator.twitch) {
                            const name = creator.twitch.split("/").pop();
                            if (name) avatarUrl = `https://unavatar.io/twitch/${name}?fallback=false`;
                        }
                        return (
                            <article key={creator.id || creator.name} className="da-creator-card">
                                <div className="flex items-start gap-3">
                                    <span className="da-creator-avatar" style={{ borderColor: creator.color }}>
                                        {avatarUrl ? (
                                            // eslint-disable-next-line @next/next/no-img-element
                                            <img
                                                src={avatarUrl}
                                                alt=""
                                                loading="lazy"
                                                className="h-full w-full object-cover"
                                                onError={(event) => {
                                                    const img = event.currentTarget;
                                                    img.style.display = "none";
                                                    img.nextElementSibling?.classList.remove("hidden");
                                                }}
                                            />
                                        ) : null}
                                        <span className={cn("font-semibold text-foreground", avatarUrl && "hidden")}>
                                            {creator.name.substring(0, 2).toUpperCase()}
                                        </span>
                                        {status === "live" && <span className="da-creator-live-dot" aria-label="En direct" />}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <h3 className="truncate text-sm font-semibold text-foreground">{creator.name}</h3>
                                        <p className="truncate text-caption text-muted-foreground">{creator.role}</p>
                                    </div>
                                    <span className="da-creator-status" data-status={status}>
                                        {status === "live" ? "En direct" : status === "video" ? "Nouveau" : "Hors ligne"}
                                    </span>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {creator.youtube && (
                                        <a href={creator.youtube} target="_blank" rel="noopener noreferrer" className="da-creator-link">
                                            <Youtube className="h-3.5 w-3.5" aria-hidden="true" />
                                            YouTube
                                        </a>
                                    )}
                                    {creator.twitch && (
                                        <a href={creator.twitch} target="_blank" rel="noopener noreferrer" className="da-creator-link">
                                            <MonitorPlay className="h-3.5 w-3.5" aria-hidden="true" />
                                            Twitch
                                        </a>
                                    )}
                                    {!creator.youtube && !creator.twitch && (
                                        <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
                                            <Tv className="h-3.5 w-3.5" aria-hidden="true" />
                                            Aucun lien
                                        </span>
                                    )}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
