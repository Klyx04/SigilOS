"use client";

/**
 * Accès au soutien (Ko-fi) — version DA Gouache.
 *
 * Le soutien vit d'abord dans le pied de la sidebar connectée (à côté de
 * Docs/Discord) et dans le pied de page public. Cet accès flottant secondaire
 * n'existe que dans les espaces connectés : il porte `.da-btn`, respecte la
 * safe-area et s'efface dès qu'un toast ou la proposition d'installation PWA
 * occupe le coin bas-droit. La classe `support-orb` est conservée pour les
 * règles plein écran (`body.guide-fullscreen .support-orb`).
 */

import { ArrowUpRight, Coffee } from "lucide-react";
import { usePathname } from "next/navigation";
import { isPublicRoute } from "@/lib/public-routes";
import { SUPPORT_URL } from "@/lib/support";

export function SupportOrb() {
    const pathname = usePathname();
    // Masqué sur les routes overlay et worldmap/mini-jeux pour ne pas couvrir les contrôles de jeu
    if (pathname?.startsWith("/overlay") || pathname?.includes("/worldmap") || pathname?.includes("/mini-jeux")) return null;
    // Masqué sur les pages publiques : le soutien y est dans le pied de page.
    if (isPublicRoute(pathname)) return null;

    return (
        <div
            data-da="wakfu"
            data-block="emeraude"
            className="da-portal support-orb fixed bottom-4 right-4 z-40"
        >
            <a
                href={SUPPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Soutenir SigilOS — ouvre Ko-fi dans un nouvel onglet"
                className="da-btn min-h-11 text-xs"
            >
                <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Soutenir SigilOS</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </a>
        </div>
    );
}
