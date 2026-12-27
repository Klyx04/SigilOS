"use client";

import { useEffect, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { Sparkles, MessageCircle, ArrowRight } from "lucide-react";
import Link from "next/link";
import { buildProfileHref } from "@/lib/profile-slug";

const PAGE_SIZE = 10;

interface WelcomePost {
    id: string;
    profile: {
        id: string;
        user: {
            name: string;
            image: string | null;
        };
        pseudoDofus: string | null;
        introduction: string | null;
    };
    content: string;
    reactions: Record<string, string[]> | null;
    createdAt: Date;
}

interface WelcomeFeedClientProps {
    initialPosts: WelcomePost[];
    reactorNames: Record<string, string>;
    currentProfileId: string;
    guildId: string;
}

export function WelcomeFeedClient({ initialPosts, reactorNames, currentProfileId, guildId }: WelcomeFeedClientProps) {
    const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);

    const visiblePosts = initialPosts.slice(0, visibleCount);
    const hasMore = visibleCount < initialPosts.length;

    return (
        <div className="space-y-4">
            {visiblePosts.map((post) => {
                const reactions = Object.entries(post.reactions ?? {}).filter(([, ids]) => Array.isArray(ids) && ids.length > 0);
                return (
                    <article key={post.id} className="da-guilde-post p-4 sm:p-5">
                        <div className="flex flex-col gap-4 sm:flex-row">
                            <div className="shrink-0">
                                <Link
                                    href={buildProfileHref(guildId, post.profile)}
                                    className="inline-flex"
                                    aria-label={`Profil de ${post.profile.pseudoDofus || post.profile.user.name}`}
                                >
                                    <span className="relative inline-flex">
                                        <Avatar className="h-11 w-11 rounded-lg border border-border-strong">
                                            <AvatarImage
                                                src={post.profile.user.image || ""}
                                                alt=""
                                                className="object-cover"
                                            />
                                            <AvatarFallback className="rounded-lg bg-surface text-sm font-semibold text-muted-foreground">
                                                {post.profile.user.name?.slice(0, 2).toUpperCase()}
                                            </AvatarFallback>
                                        </Avatar>
                                        <span className="da-guilde-post-seal" aria-hidden="true">
                                            <Sparkles className="h-2.5 w-2.5" />
                                        </span>
                                    </span>
                                </Link>
                            </div>

                            <div className="min-w-0 flex-1 space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex min-w-0 items-center gap-2">
                                        <Link
                                            href={buildProfileHref(guildId, post.profile)}
                                            className="da-guilde-link truncate text-sm font-semibold"
                                        >
                                            {post.profile.id === currentProfileId
                                                ? "Toi"
                                                : (post.profile.pseudoDofus || post.profile.user.name)}
                                        </Link>
                                        <span className="da-guilde-chip">Nouveauté</span>
                                    </div>
                                    <span className="reg-mono shrink-0 text-caption text-muted-foreground">
                                        {mounted
                                            ? formatDistanceToNow(new Date(post.createdAt), { addSuffix: true, locale: fr })
                                            : new Date(post.createdAt).toLocaleDateString("fr-FR", {
                                                  timeZone: "Europe/Paris",
                                              })}
                                    </span>
                                </div>

                                <p className="text-sm leading-relaxed text-foreground">
                                    {post.content
                                        .replace(/<p>(.*?)<\/p>/gi, "$1")
                                        .replace(/<strong>(.*?)<\/strong>/gi, "**$1**")
                                        .replace(/<br\s*\/?>/gi, "")
                                        .replace(/<\/?[^>]+(>|$)/g, "")
                                        .split(/\*\*(.*?)\*\*/g)
                                        .map((part, i) =>
                                            i % 2 === 1 ? <strong key={i}>{part}</strong> : part,
                                        )}
                                </p>

                                {post.profile.introduction && (
                                    <div className="da-guilde-quote p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <p className="reg-eyebrow flex items-center gap-1.5">
                                                <MessageCircle className="h-3 w-3" aria-hidden="true" />
                                                Quelques mots
                                            </p>
                                            <Link
                                                href={buildProfileHref(guildId, post.profile)}
                                                className="da-guilde-link inline-flex items-center gap-1 text-caption"
                                            >
                                                Profil complet
                                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                            </Link>
                                        </div>
                                        <p className="mt-1.5 line-clamp-2 text-sm italic text-muted-foreground">
                                            « {post.profile.introduction} »
                                        </p>
                                    </div>
                                )}

                                {reactions.length > 0 && (
                                    <ul className="flex flex-wrap gap-1.5" aria-label="Réactions">
                                        {reactions.map(([emoji, ids]) => {
                                            const names = ids
                                                .map((id) => reactorNames[id])
                                                .filter(Boolean)
                                                .join(", ");
                                            return (
                                                <li
                                                    key={emoji}
                                                    className="da-guilde-chip"
                                                    title={names || undefined}
                                                >
                                                    {emoji} {ids.length}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                )}
                            </div>
                        </div>
                    </article>
                );
            })}

            {hasMore && (
                <div className="flex justify-center pt-2">
                    <button
                        type="button"
                        className="da-guilde-btn"
                        onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    >
                        Voir plus ({initialPosts.length - visibleCount} restants)
                    </button>
                </div>
            )}
        </div>
    );
}
