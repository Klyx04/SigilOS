import Image from "next/image";
import type { ReactNode } from "react";

/**
 * Bandeau d'en-tête **Gouache Wakfu** des pages publiques Encyclopédie
 * (`/boss`, `/bestiaire`) : scène peinte originale + voile de lisibilité aux jetons
 * du thème. La scène est déjà versionnée au dépôt (aucun artwork Ankama).
 */
export function PublicEncyclopedieHero({
    eyebrow,
    title,
    description,
    sceneSrc,
    sceneAlt = "",
    children,
}: {
    eyebrow: string;
    title: string;
    description: string;
    sceneSrc: string;
    sceneAlt?: string;
    children?: ReactNode;
}) {
    return (
        <header className="da-public-hero mb-6">
            <div className="da-public-hero-scene" aria-hidden={sceneAlt ? undefined : true}>
                <Image
                    src={sceneSrc}
                    alt={sceneAlt}
                    fill
                    priority
                    sizes="(min-width: 1024px) 1140px, 100vw"
                    className="object-cover"
                />
            </div>
            <div className="da-public-hero-content">
                <p className="da-landing-kicker">{eyebrow}</p>
                <h1 className="da-public-hero-title">{title}</h1>
                <p className="da-public-hero-desc">{description}</p>
                {children ? <div className="mt-3 text-xs font-semibold">{children}</div> : null}
            </div>
        </header>
    );
}
