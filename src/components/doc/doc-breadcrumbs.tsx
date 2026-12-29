"use client";

import Link from "next/link";
import { ChevronRight, Home } from "lucide-react";

interface BreadcrumbItem {
    label: string;
    href: string;
}

export function DocBreadcrumbs({ items }: { items: BreadcrumbItem[] }) {
    return (
        <nav className="da-docs-breadcrumbs" aria-label="Fil d'Ariane">
            <Link href="/docs" className="flex items-center gap-1">
                <Home className="h-3 w-3" aria-hidden="true" />
                Docs
            </Link>

            {items.map((item, index) => (
                <span key={item.href} className="flex items-center gap-2">
                    <ChevronRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <Link
                        href={item.href}
                        className={index === items.length - 1 ? "pointer-events-none" : undefined}
                        aria-current={index === items.length - 1 ? "page" : undefined}
                    >
                        {item.label}
                    </Link>
                </span>
            ))}
        </nav>
    );
}
