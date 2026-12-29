"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface PageLink {
    title: string;
    slug: string;
}

export function DocPagination({ prev, next }: { prev?: PageLink | null, next?: PageLink | null }) {
    if (!prev && !next) return null;

    return (
        <nav
            className="da-docs-pagination"
            aria-label="Navigation dans la documentation"
        >
            {prev ? (
                <Link
                    href={`/docs/${prev.slug}`}
                    className="da-docs-page-link"
                >
                    <ChevronLeft className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                        <span className="da-docs-page-dir">Précédent</span>
                        <span className="da-docs-page-title truncate">{prev.title}</span>
                    </span>
                </Link>
            ) : (
                <div />
            )}

            {next ? (
                <Link
                    href={`/docs/${next.slug}`}
                    className="da-docs-page-link"
                    data-dir="next"
                >
                    <span className="min-w-0">
                        <span className="da-docs-page-dir">Suivant</span>
                        <span className="da-docs-page-title truncate">{next.title}</span>
                    </span>
                    <ChevronRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
            ) : (
                <div />
            )}
        </nav>
    );
}
