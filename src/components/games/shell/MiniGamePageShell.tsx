import React from "react";
import { cn } from "@/lib/utils";
import type { MiniGameBlock } from "./MiniGameShell";

/**
 * Cadre de page partagé des mini-jeux internes (hub, Bomb, Atelier) :
 * même hauteur dvh/svh responsive, mêmes bordures et rayon DA, sans largeur fixe.
 */
export function MiniGamePageShell({
    id,
    block = "emeraude",
    className,
    children,
}: {
    id: string;
    block?: MiniGameBlock;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div
            id={id}
            data-da="wakfu"
            data-block={block}
            className={cn(
                "da-mg-page flex h-[calc(100dvh-6rem)] min-h-0 w-full flex-col overflow-hidden animate-in fade-in duration-300 sm:h-[calc(100dvh-7rem)] lg:h-[calc(100dvh-8rem)]",
                className,
            )}
        >
            {children}
        </div>
    );
}
