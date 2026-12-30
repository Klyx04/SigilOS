"use client";

import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Eye, Loader2, Pencil, RefreshCw, Star, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DiscordIcon } from "@/components/shared/icons";
import { SourceLinkIcon } from "@/components/ui/source-link-icon";
import { DOFUS_CLASSES, resolveDofusClassId } from "@/lib/dofus-assets";
import { brandIconForUrl } from "@/lib/source-icons";
import { getNumericClassId } from "@/components/gallery/gallery-filters";
import type { GallerySkin } from "@/server/actions/gallery-actions";

interface GallerySkinCardProps {
    skin: GallerySkin;
    isOwner: boolean;
    shareConfigured: boolean;
    voting?: boolean;
    sharing: boolean;
    onOpen: () => void;
    onVote?: () => void;
    onShare: () => void;
    onEdit?: () => void;
    onDelete?: () => void;
    onRefresh?: () => void;
    refreshing?: boolean;
}

function proxyImage(url?: string | null): string | null {
    if (!url) return null;
    if (url.startsWith("/")) return url;
    if (!/^https?:\/\//i.test(url)) return null;
    return `/api/proxy-image?url=${encodeURIComponent(url)}`;
}

export function GallerySkinCard({ skin, isOwner, shareConfigured, voting, sharing, onOpen, onVote, onShare, onEdit, onDelete, onRefresh, refreshing }: GallerySkinCardProps) {
    const [thumbFailed, setThumbFailed] = useState(false);
    const rawClass = skin.metadata?.class ? String(skin.metadata.class) : null;
    const resolvedId = rawClass ? resolveDofusClassId(rawClass) : null;
    const cls = rawClass
        ? DOFUS_CLASSES.find((c) => c.id === resolvedId || getNumericClassId(c) === Number(rawClass))
        : undefined;
    const female = /^f|femme|\u2640/i.test(typeof skin.metadata?.gender === "string" ? skin.metadata.gender : "");
    const thumbnail = thumbFailed ? null : proxyImage(skin.thumbnailUrl);
    const spriteSrc = cls ? `/assets/dofus/classes/renders/${cls.id}${female ? "-f" : ""}.webp` : null;
    const branding = brandIconForUrl(skin.url);

    return (
        <article className="da-galerie-card da-galerie-skin-card relative flex flex-col">
            <button
                type="button"
                onClick={onOpen}
                tabIndex={-1}
                aria-hidden="true"
                className="absolute inset-0 z-0 rounded-[inherit]"
            />
            <div className="pointer-events-none relative z-10 flex flex-col gap-2 p-3">
                <div className="da-galerie-skin-frame relative aspect-[4/3] overflow-hidden">
                    {thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={thumbnail}
                            alt={skin.name}
                            className="h-full w-full object-contain object-[50%_20%] p-1"
                            loading="lazy"
                            decoding="async"
                            onError={() => setThumbFailed(true)}
                        />
                    ) : spriteSrc && !thumbFailed ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={spriteSrc}
                            alt=""
                            className="h-full w-full object-contain p-2"
                            loading="lazy"
                            decoding="async"
                            onError={() => setThumbFailed(true)}
                        />
                    ) : spriteSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={spriteSrc} alt="" className="h-full w-full object-contain p-2" loading="lazy" decoding="async" />
                    ) : (
                        <span className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">Aperçu indisponible</span>
                    )}
                    {cls && (
                        <span className="da-galerie-skin-class" title={cls.name}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={cls.icon} alt="" width={16} height={16} className="h-4 w-4 object-contain" loading="lazy" />
                            <span>{cls.name}</span>
                        </span>
                    )}
                </div>
                <h3 className="truncate text-sm font-semibold text-foreground" title={skin.name}>{skin.name}</h3>
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex min-w-0 items-center gap-2">
                        <Avatar className="h-5 w-5 border border-border">
                            <AvatarImage src={skin.author.image || undefined} />
                            <AvatarFallback className="bg-surface text-[10px] font-bold text-muted-foreground">
                                {skin.author.name.substring(0, 2).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <span className="truncate">{skin.author.name}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                        {branding && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={branding.src} alt="" className="h-3.5 w-3.5 object-contain" loading="lazy" />
                        )}
                        <span>{branding?.label ?? skin.provider}</span>
                    </span>
                </div>
            </div>

            <div className="relative z-20 flex flex-wrap items-center gap-1.5 border-t border-border/60 px-3 py-2">
                <button
                    type="button"
                    onClick={onOpen}
                    className="da-galerie-detail-btn"
                    aria-label={`Voir le détail du look ${skin.name}`}
                >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    Voir le détail
                </button>
                {onVote && (
                    <button
                        type="button"
                        onClick={onVote}
                        disabled={voting}
                        className={cn("da-galerie-iconbtn gap-1", skin.hasVoted && "da-galerie-iconbtn-active")}
                        aria-label={skin.hasVoted ? "Retirer mon vote pour ce look" : "Voter pour ce look"}
                        aria-pressed={skin.hasVoted}
                    >
                        <Star className={cn("h-4 w-4", skin.hasVoted && "fill-current")} aria-hidden="true" />
                        {skin.votesCount > 0 && <span className="text-[11px] font-bold tabular-nums">{skin.votesCount}</span>}
                    </button>
                )}
                <span className="ml-auto flex items-center gap-1">
                    {onRefresh && (
                        <button
                            type="button"
                            onClick={onRefresh}
                            disabled={refreshing}
                            className="da-galerie-iconbtn"
                            title="Synchroniser les détails du skin"
                            aria-label="Synchroniser les détails du skin"
                        >
                            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} aria-hidden="true" />
                        </button>
                    )}
                    {onEdit && (
                        <button
                            type="button"
                            onClick={onEdit}
                            className="da-galerie-iconbtn"
                            title="Renommer le skin"
                            aria-label="Renommer le skin"
                        >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                    {onDelete && (
                        <button
                            type="button"
                            onClick={onDelete}
                            className="da-galerie-iconbtn"
                            title="Supprimer le skin"
                            aria-label="Supprimer le skin"
                        >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                    )}
                    {isOwner && (
                        <button
                            type="button"
                            onClick={onShare}
                            disabled={sharing || !shareConfigured}
                            className="da-galerie-iconbtn"
                            title={shareConfigured ? "Partager sur Discord" : "Salon de partage non configuré"}
                            aria-label="Partager ce look sur Discord"
                        >
                            {sharing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <DiscordIcon className="h-4 w-4" />}
                        </button>
                    )}
                    <a
                        href={skin.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="da-galerie-iconbtn"
                        title="Voir la source"
                        aria-label="Voir la source du look"
                    >
                        <SourceLinkIcon url={skin.url} className="h-4 w-4 object-contain" fallbackClassName="h-4 w-4" />
                    </a>
                </span>
            </div>
        </article>
    );
}
