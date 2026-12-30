import type { ReactNode } from "react";

/**
 * Une **seule** surface par sujet (pas de boîte dans la boîte), rayon 6 px du
 * scope `.registre` (`rounded-lg`), tokens uniquement — la DA de la landing.
 */
export function VisitorSection({
    title,
    description,
    children,
}: {
    title: string;
    description?: string;
    children: ReactNode;
}) {
    return (
        <section className="rounded-lg border border-border bg-surface p-5 sm:p-6">
            <header className="mb-5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
                {description ? (
                    <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
                        {description}
                    </p>
                ) : null}
            </header>
            {children}
        </section>
    );
}
