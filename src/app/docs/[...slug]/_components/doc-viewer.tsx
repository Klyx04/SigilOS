"use client";

import { DocContent } from "@/components/doc/doc-content";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import Link from "next/link";
import { ExternalLink, Shield, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import * as React from "react";
import { DocBreadcrumbs } from "@/components/doc/doc-breadcrumbs";
import { DocPagination } from "@/components/doc/doc-pagination";
import { getModuleRoute } from "@/lib/docs-modules";
import { getDocMeta } from "@/lib/doc-meta";

export function DocViewer({
    content,
    title,
    lastUpdate,
    prev,
    next,
    breadcrumbs,
    guildId,
    slug,
    accessLevel
}: {
    content: string,
    title: string,
    lastUpdate?: string | null,
    prev?: { title: string, slug: string } | null,
    next?: { title: string, slug: string } | null,
    breadcrumbs?: { label: string, href: string }[],
    guildId?: string | null,
    slug?: string,
    accessLevel?: string | null
}) {
    const [headings, setHeadings] = React.useState<{ id: string; text: string; level: number }[]>([]);
    const [activeId, setActiveId] = React.useState<string | null>(null);
    const [scrollProgress, setScrollProgress] = React.useState(0);
    const lastUpdateDate = lastUpdate ? new Date(lastUpdate) : null;
    const hasLastUpdate = Boolean(lastUpdateDate && !Number.isNaN(lastUpdateDate.getTime()));

    // Module route link
    const moduleRoute = slug ? getModuleRoute(slug) : null;
    const moduleHref = moduleRoute && guildId
        ? `/dashboard/${guildId}${moduleRoute.href}`
        : null;

    React.useEffect(() => {
        // Listen on the docs main scroll container, not window
        const scrollEl = document.getElementById("docs-main-scroll");
        if (!scrollEl) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        setActiveId(entry.target.id);
                    }
                });
            },
            { root: scrollEl, rootMargin: "-80px 0% -80% 0%" }
        );

        const headingElements = document.querySelectorAll("article h2, article h3");
        headingElements.forEach((el) => observer.observe(el));
        return () => observer.disconnect();
    }, [content]);

    React.useEffect(() => {
        const scrollEl = document.getElementById("docs-main-scroll");
        if (!scrollEl) return;
        const handleScroll = () => {
            const scrolled = (scrollEl.scrollTop / (scrollEl.scrollHeight - scrollEl.clientHeight)) * 100;
            setScrollProgress(scrolled);
        };
        scrollEl.addEventListener("scroll", handleScroll, { passive: true });
        return () => scrollEl.removeEventListener("scroll", handleScroll);
    }, []);

    React.useEffect(() => {
        const parser = new DOMParser();
        const docContent = parser.parseFromString(content, 'text/html');
        const headingElements = docContent.querySelectorAll('h2, h3');
        const extracted = Array.from(headingElements).map((el) => {
            const text = el.textContent || "";
            const id = el.id || text.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-');
            return { id, text, level: parseInt(el.tagName[1]) };
        });
        setHeadings(extracted);
    }, [content]);

    return (
        <div className="da-docs-viewer relative flex w-full flex-col items-start gap-6 xl:flex-row xl:gap-8">
            {/* Progression de lecture : une barre, à l'accent du thème (pas de dégradé). */}
            <div className="da-docs-progress fixed top-0 left-0 z-[60] h-0.5 w-full pointer-events-none" aria-hidden="true">
                <div
                    className="h-full bg-accent transition-[width] duration-150"
                    style={{ width: `${scrollProgress}%` }}
                />
            </div>

            {/* Article — min-w-0 empêche le débordement sous la TOC droite */}
            <article className="da-docs-panel da-docs-article w-full min-w-0 flex-1 overflow-hidden">
                <header className="da-docs-article-head">
                    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                        <div className="flex items-center gap-4">
                            {breadcrumbs && <DocBreadcrumbs items={breadcrumbs} />}
                        </div>
                    </div>

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                        <div className="da-docs-icon-tile" aria-hidden="true">
                            {(() => {
                                const DocIcon = getDocMeta(slug ?? "").icon;
                                return <DocIcon className="h-5 w-5" />;
                            })()}
                        </div>
                        <div className="min-w-0 flex-1">
                            <p className="da-docs-kicker">{breadcrumbs?.[0]?.label ?? "Documentation"}</p>
                            <h1 className="da-docs-title da-docs-title-sm mt-1.5">
                                {title}
                            </h1>
                        </div>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                        {hasLastUpdate && (
                            <span className="font-mono tabular-nums">Mis à jour le {format(lastUpdateDate!, "d MMMM yyyy", { locale: fr })}</span>
                        )}
                        {accessLevel === "ADMIN" && (
                            <span className="da-docs-badge" data-tone="staff">
                                <Shield className="h-3 w-3" aria-hidden="true" />
                                Staff
                            </span>
                        )}
                        {accessLevel === "MEMBER" && (
                            <span className="da-docs-badge">
                                <Users className="h-3 w-3" aria-hidden="true" />
                                Membres
                            </span>
                        )}
                    </div>
                </header>

                {/* Sommaire chips — visible sous xl (la TOC latérale prend le relais au-delà) */}
                {headings.length > 1 && (
                    <nav aria-label="Sommaire" className="da-docs-toc-chips mt-6 xl:hidden">
                        {headings.map((heading, i) => (
                            <a
                                key={i}
                                href={`#${heading.id}`}
                                className="da-docs-chip"
                                data-active={activeId === heading.id ? "true" : "false"}
                            >
                                {heading.text}
                            </a>
                        ))}
                    </nav>
                )}

                <div className="mt-6">
                    {(() => {
                        const EXTENDED_SEPARATOR = /<!--\s*(?:MORE|EXTENDED)\s*-->/i;
                        const renderedContent = content.match(EXTENDED_SEPARATOR)
                            ? content.replace(
                                EXTENDED_SEPARATOR,
                                `<div class="da-docs-extended">
                                    <p>Approfondissements &amp; données avancées</p>
                                </div>`
                            )
                            : content;

                        return <DocContent content={renderedContent} />;
                    })()}
                </div>

                <DocPagination prev={prev} next={next} />
            </article>

            {/* Table of Contents - Right Sticky */}
            {
                headings.length > 0 && (
                    <aside className="da-docs-toc hidden w-64 shrink-0 sticky top-24 max-h-[calc(100dvh-8rem)] overflow-y-auto pr-4 scrollbar-thin xl:block">
                        <div className="space-y-4">
                            <h4 className="da-docs-toc-title">Sur cette page</h4>
                            <nav className="flex flex-col gap-0.5">
                                {headings.map((heading, i) => (
                                    <a
                                        key={i}
                                        href={`#${heading.id}`}
                                        className={cn("da-docs-toc-link", heading.level === 3 && "ml-3")}
                                        data-active={activeId === heading.id ? "true" : "false"}
                                    >
                                        {heading.text}
                                    </a>
                                ))}
                            </nav>

                            {/* Lien vers le module associé */}
                            {moduleHref && (
                                <div className="mt-6 border-t border-border pt-4">
                                    <p className="da-docs-toc-title">Accéder au module</p>
                                    <Link
                                        href={moduleHref}
                                        className="da-docs-aside-link"
                                    >
                                        <ExternalLink className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                                        <span className="min-w-0">
                                            <span className="da-docs-aside-label truncate">{moduleRoute?.label}</span>
                                            <span className="da-docs-aside-sub">Ouvrir dans le tableau de bord</span>
                                        </span>
                                    </Link>
                                </div>
                            )}

                            <div className="mt-6 border-t border-border pt-4">
                                <p className="da-docs-toc-title">Besoin d&apos;aide ?</p>
                                <a
                                    href="https://discord.gg/BMVvXpYHEt"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="da-docs-aside-link"
                                >
                                    <span className="min-w-0">
                                        <span className="da-docs-aside-label">Rejoindre le Discord</span>
                                        <span className="da-docs-aside-sub">Posez vos questions à la communauté.</span>
                                    </span>
                                </a>
                            </div>
                        </div>
                    </aside>
                )
            }
        </div >
    );
}
