import React from "react";
import { cn } from "@/lib/utils";

export type MiniGameBlock = "emeraude" | "cauchemar" | "ocre";

export type MiniGameShellProps = React.HTMLAttributes<HTMLDivElement> & {
    block?: MiniGameBlock;
    quality?: "high" | "low";
    /** Indique aux styles que les animations sont coupées par reduced-motion. */
    "data-reduced"?: "true" | "false";
    /** Masque la scène peinte décorative (écrans denses). */
    scene?: boolean;
};

/**
 * Conteneur plein écran immersif commun aux mini-jeux : portée DA Gouache,
 * bloc de quête, qualité de rendu, scène peinte unique et classes partagées.
 */
export const MiniGameShell = React.forwardRef<HTMLDivElement, MiniGameShellProps>(
    function MiniGameShell(
        { block = "emeraude", quality = "high", scene = true, className, children, ...rest },
        ref,
    ) {
        return (
            <div
                ref={ref}
                data-da="wakfu"
                data-block={block}
                data-quality={quality}
                className={cn(
                    "da-portal da-minijeux-root da-mg-shell flex h-full w-full flex-col",
                    className,
                )}
                {...rest}
            >
                {scene ? <div className="da-minijeux-scene da-mg-scene" aria-hidden="true" /> : null}
                {children}
            </div>
        );
    },
);
