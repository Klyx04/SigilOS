import Link from "next/link";
import { cn } from "@/lib/utils";

/** Sous-navigation « Profil / Parcours d'essai » sur la fiche d'un membre. */
export function ProfileEssaiNav({
    baseHref,
    active,
}: {
    baseHref: string;
    active: "profil" | "essai";
}) {
    const entries = [
        { id: "profil" as const, label: "Profil", href: baseHref },
        { id: "essai" as const, label: "Parcours d'essai", href: `${baseHref}?vue=essai` },
    ];
    return (
        <nav aria-label="Sections de la fiche membre" className="da-profil-subnav flex w-fit max-w-full flex-wrap gap-1.5 p-1.5">
            {entries.map((entry) => (
                <Link
                    key={entry.id}
                    href={entry.href}
                    aria-current={active === entry.id ? "page" : undefined}
                    className={cn(
                        "inline-flex min-h-9 items-center rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors",
                        active === entry.id
                            ? "border-border-strong bg-elevated text-foreground"
                            : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                    )}
                >
                    {entry.label}
                </Link>
            ))}
        </nav>
    );
}
