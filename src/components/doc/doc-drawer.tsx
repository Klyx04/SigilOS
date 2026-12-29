"use client";

import React, { useEffect, useState, useRef } from "react";
import { useDocDrawer } from "./doc-drawer-context";
import { getDocBySlug, DocPageData } from "@/server/actions/doc-actions";
import { DocContent } from "./doc-content";
import { motion, AnimatePresence } from "framer-motion";
import {
    BookOpen,
    X,
    ExternalLink,
    Maximize2,
    Loader2,
    Hash,
    ChevronRight,
    Shield,
    Sparkles,
} from "lucide-react";
import Link from "next/link";
import { getDocMeta } from "@/lib/doc-meta";
import { DA_DASHBOARD_SCOPE } from "@/lib/da-scope";

interface DocDrawerProps {
    guildId?: string;
}

export function DocDrawer({ guildId }: DocDrawerProps) {
    const { isOpen, currentSlug, customTitle, closeDoc } = useDocDrawer();
    const [doc, setDoc] = useState<DocPageData | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [headings, setHeadings] = useState<{ id: string; text: string; level: number }[]>([]);
    const [hasExtendedContent, setHasExtendedContent] = useState(false);
    const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
    const scrollContainerRef = useRef<HTMLDivElement>(null);

    // Close on Escape key
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && isOpen) {
                closeDoc();
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [isOpen, closeDoc]);

    // Fetch doc whenever currentSlug changes and drawer is open
    useEffect(() => {
        if (!isOpen || !currentSlug) return;

        let isMounted = true;
        setLoading(true);
        setError(null);

        getDocBySlug(currentSlug, guildId)
            .then((data) => {
                if (!isMounted) return;
                if (!data) {
                    setError("Cette documentation n'est pas disponible ou vous ne disposez pas des permissions requises.");
                    setDoc(null);
                } else {
                    setDoc(data);
                    // Extract Headings from drawer-only content
                    const EXTENDED_SEPARATOR = /<!--\s*(?:MORE|EXTENDED)\s*-->/i;
                    const parts = data.content.split(EXTENDED_SEPARATOR);
                    const drawerContent = parts[0];
                    setHasExtendedContent(parts.length > 1);

                    const parser = new DOMParser();
                    const docHtml = parser.parseFromString(drawerContent, "text/html");
                    const elements = Array.from(docHtml.querySelectorAll("h2, h3"));
                    const extracted = elements.map((el) => {
                        const text = el.textContent || "";
                        const id = el.id || text.toLowerCase().replace(/[^\w\s-]/g, "").replace(/\s+/g, "-");
                        return {
                            id,
                            text,
                            level: parseInt(el.tagName[1]) || 2,
                        };
                    });
                    setHeadings(extracted);
                }
            })
            .catch(() => {
                if (isMounted) {
                    setError("Une erreur est survenue lors du chargement de la documentation.");
                }
            })
            .finally(() => {
                if (isMounted) setLoading(false);
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, currentSlug, guildId]);

    const scrollToHeading = (id: string) => {
        setActiveHeadingId(id);
        if (!scrollContainerRef.current) return;
        // `getElementById` accepte les IDs commençant par un chiffre (ex. `1-crer-une-run`),
        // contrairement à `querySelector('#...')` qui lève une SyntaxError CSS.
        const target = document.getElementById(id);
        if (target) {
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    };

    return (
        <AnimatePresence>
            {isOpen && (
                <>
                    {/* Backdrop */}
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        onClick={closeDoc}
                        {...DA_DASHBOARD_SCOPE}
                        className="da-portal da-docs-drawer-backdrop fixed inset-0 z-[90] cursor-pointer"
                        aria-hidden="true"
                    />

                    {/* Sliding Drawer Panel */}
                    <motion.aside
                        {...DA_DASHBOARD_SCOPE}
                        initial={{ x: "100%", opacity: 0.5 }}
                        animate={{ x: "0%", opacity: 1 }}
                        exit={{ x: "100%", opacity: 0 }}
                        transition={{ type: "spring", damping: 30, stiffness: 300 }}
                        className="da-portal da-grain da-docs-drawer fixed top-0 right-0 h-dvh w-full sm:w-[540px] lg:w-[600px] xl:w-[680px] z-[100] flex flex-col overflow-hidden"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Documentation contextuelle"
                    >
                        {/* Drawer Header */}
                        <div className="da-docs-drawer-head flex shrink-0 items-center justify-between gap-3 p-4 sm:p-5">
                            <div className="flex min-w-0 items-center gap-3">
                                <div className="da-docs-icon-tile da-docs-icon-tile-sm" aria-hidden="true">
                                    {(() => {
                                        const DocIcon = getDocMeta(currentSlug ?? "").icon;
                                        return <DocIcon className="h-4 w-4" />;
                                    })()}
                                </div>
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="da-docs-kicker">
                                            {doc?.category || "Documentation"}
                                        </span>
                                        {doc?.accessLevel === "ADMIN" && (
                                            <span className="da-docs-badge" data-tone="staff">
                                                <Shield className="h-2.5 w-2.5" aria-hidden="true" /> Staff
                                            </span>
                                        )}
                                    </div>
                                    <h2 className="da-docs-title da-docs-title-sm mt-1 truncate">
                                        {doc?.title || customTitle || "Guide & Documentation"}
                                    </h2>
                                </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5">
                                {currentSlug && (
                                    <Link
                                        href={`/docs/${currentSlug}`}
                                        className="da-docs-iconbtn"
                                        title="Ouvrir la page complète"
                                        aria-label="Ouvrir la page complète"
                                    >
                                        <Maximize2 className="h-4 w-4" aria-hidden="true" />
                                    </Link>
                                )}
                                <button
                                    type="button"
                                    onClick={closeDoc}
                                    className="da-docs-iconbtn"
                                    data-tone="danger"
                                    title="Fermer (Échap)"
                                    aria-label="Fermer le panneau (Échap)"
                                >
                                    <X className="h-4 w-4" aria-hidden="true" />
                                </button>
                            </div>
                        </div>

                        {/* Interactive Table of Contents Bar */}
                        {headings.length > 1 && !loading && !error && (
                            <div className="da-docs-drawer-toc no-scrollbar flex shrink-0 items-center gap-2 overflow-x-auto px-4 py-2">
                                <span className="da-docs-sidebar-title mb-0 flex shrink-0 items-center gap-1">
                                    <Hash className="h-3 w-3 text-accent" aria-hidden="true" /> Sommaire :
                                </span>
                                {headings.map((h) => (
                                    <button
                                        key={h.id}
                                        type="button"
                                        onClick={() => scrollToHeading(h.id)}
                                        className="da-docs-chip shrink-0"
                                        data-active={activeHeadingId === h.id ? "true" : "false"}
                                    >
                                        {h.text}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* Content Scrollable Body */}
                        <div
                            ref={scrollContainerRef}
                            className="flex-1 space-y-6 overflow-y-auto p-5 sm:p-7 custom-scrollbar"
                        >
                            {loading && (
                                <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
                                    <Loader2 className="h-7 w-7 animate-spin text-accent" aria-hidden="true" />
                                    <p className="text-xs font-semibold text-muted-foreground">Chargement du guide contextuel...</p>
                                </div>
                            )}

                            {error && !loading && (
                                <div className="da-docs-panel my-8 space-y-3 p-6 text-center">
                                    <p className="text-sm font-bold text-destructive">{error}</p>
                                    <button type="button" onClick={closeDoc} className="da-docs-btn">
                                        Fermer le panneau
                                    </button>
                                </div>
                            )}

                            {doc && !loading && !error && (() => {
                                const EXTENDED_SEPARATOR = /<!--\s*(?:MORE|EXTENDED)\s*-->/i;
                                const drawerContent = doc.content.split(EXTENDED_SEPARATOR)[0];

                                return (
                                    <div className="space-y-6">
                                        <DocContent
                                            content={drawerContent}
                                            className="da-docs-drawer-doc"
                                        />

                                        {/* Footer Tip & Version Complète CTA */}
                                        <div className="mt-8 flex flex-col gap-3 border-t border-border/70 pt-6">
                                            {hasExtendedContent && (
                                                <div className="da-docs-drawer-cta flex flex-col items-start justify-between gap-3 p-3.5 text-xs sm:flex-row sm:items-center">
                                                    <div className="flex items-center gap-2.5">
                                                        <Sparkles className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                                                        <div>
                                                            <div className="font-bold text-foreground">Guide complet & Approfondissements</div>
                                                            <div className="text-[11px] text-muted-foreground">FAQ, détails avancés, synergies et formules disponibles.</div>
                                                        </div>
                                                    </div>
                                                    <Link
                                                        href={`/docs/${doc.slug}`}
                                                        className="da-docs-btn shrink-0"
                                                        data-variant="main"
                                                    >
                                                        Consulter
                                                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                                                    </Link>
                                                </div>
                                            )}

                                            <div className="flex flex-col items-center justify-between gap-3 pt-1 text-xs text-muted-foreground sm:flex-row">
                                                <div className="flex items-center gap-2">
                                                    <BookOpen className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                                                    <span>Guide certifié SigilOS</span>
                                                </div>
                                                <Link
                                                    href={`/docs/${doc.slug}`}
                                                    className="da-docs-link inline-flex items-center gap-1 text-xs"
                                                >
                                                    Ouvrir en plein écran
                                                    <ExternalLink className="ml-0.5 h-3.5 w-3.5" aria-hidden="true" />
                                                </Link>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    </motion.aside>
                </>
            )}
        </AnimatePresence>
    );
}
