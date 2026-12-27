"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Search } from "lucide-react";
import { getResourceCategories } from "@/server/actions/resources-actions";
import { brandIconForUrl } from "@/lib/source-icons";
import { SiteFavicon } from "@/components/dofus-quests/rush/SiteFavicon";

interface ResourceLink {
    id: string;
    title: string;
    description: string | null;
    url: string;
    emoji: string | null;
    isOfficial: boolean;
    order: number;
}

interface ResourceCategory {
    id: string;
    label: string;
    color: string;
    order: number;
    links: ResourceLink[];
}

export function UsefulLinksGrid({ guildId }: { guildId: string }) {
    const [categories, setCategories] = useState<ResourceCategory[]>([]);
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState("");

    useEffect(() => {
        let active = true;
        getResourceCategories(guildId)
            .then((data) => {
                if (active) setCategories((data as any) || []);
            })
            .catch(() => {
                if (active) setCategories([]);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [guildId]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return categories;
        return categories
            .map((category) => ({
                ...category,
                links: category.links.filter((link) =>
                    `${link.title} ${link.description ?? ""} ${link.url}`.toLowerCase().includes(needle),
                ),
            }))
            .filter((category) => category.links.length > 0 || category.label.toLowerCase().includes(needle));
    }, [categories, query]);

    const totalLinks = categories.reduce((sum, category) => sum + category.links.length, 0);

    if (loading) {
        return (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="da-ressources-panel h-48 animate-pulse" />
                ))}
            </div>
        );
    }

    return (
        <div className="da-link space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                    <span className="reg-mono text-foreground">{totalLinks}</span> outil{totalLinks > 1 ? "s" : ""} et lien{totalLinks > 1 ? "s" : ""} sur {categories.length} catégorie{categories.length > 1 ? "s" : ""}
                </p>
                <div className="relative w-full sm:w-64">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <label htmlFor="links-search" className="sr-only">
                        Rechercher un outil
                    </label>
                    <input
                        id="links-search"
                        type="search"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Rechercher un site, un outil…"
                        className="da-link-input h-10 w-full pl-9 pr-3"
                    />
                </div>
            </div>

            {filtered.length === 0 ? (
                <div className="da-ressources-panel p-8 text-center text-sm text-muted-foreground">
                    Aucun lien ne correspond à cette recherche.
                </div>
            ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {filtered.map((category) => (
                        <section key={category.id} className="da-link-category p-4" style={{ borderLeftColor: category.color }}>
                            <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
                                <h3 className="da-link-category-title">{category.label}</h3>
                                <span className="reg-mono text-caption text-muted-foreground">{category.links.length}</span>
                            </div>
                            <ul className="mt-2 max-h-[300px] space-y-1 overflow-y-auto pr-1">
                                {category.links.map((link) => {
                                    const brand = brandIconForUrl(link.url);
                                    return (
                                    <li key={link.id}>
                                        <a
                                            href={link.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="da-link-item group"
                                            title={link.title}
                                        >
                                            <span className="da-link-icon">
                                                {brand ? (
                                                    // eslint-disable-next-line @next/next/no-img-element
                                                    <img
                                                        src={brand.src}
                                                        alt=""
                                                        width={20}
                                                        height={20}
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="h-5 w-5 object-contain"
                                                    />
                                                ) : (
                                                    <SiteFavicon url={link.url} className="h-5 w-5" />
                                                )}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-center gap-2">
                                                    <span className="truncate text-sm font-semibold text-foreground">{link.title}</span>
                                                    {link.isOfficial && <span className="da-link-official">Officiel</span>}
                                                </span>
                                                {link.description && (
                                                    <span className="mt-0.5 block truncate text-caption text-muted-foreground">
                                                        {link.description}
                                                    </span>
                                                )}
                                            </span>
                                            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                        </a>
                                    </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            )}
        </div>
    );
}
