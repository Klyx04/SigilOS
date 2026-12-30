import React from "react";
import { cn } from "@/lib/utils";

export type MiniGameHeaderProps = {
    icon: React.ReactNode;
    kicker?: React.ReactNode;
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    actions?: React.ReactNode;
    back?: React.ReactNode;
    headingId?: string;
    as?: "h1" | "h2";
    align?: "start" | "center";
    className?: string;
    titleClassName?: string;
    subtitleClassName?: string;
    iconClassName?: string;
    compact?: boolean;
};

/**
 * En-tête commun des mini-jeux : icône du jeu, kicker, titre, sous-titre et
 * actions (Aide/Tutoriel, retour, quitter). Même anatomie sur les 3 jeux.
 */
export function MiniGameHeader({
    icon,
    kicker,
    title,
    subtitle,
    actions,
    back,
    headingId,
    as: Heading = "h1",
    align = "start",
    className,
    titleClassName,
    subtitleClassName,
    iconClassName,
    compact = false,
}: MiniGameHeaderProps) {
    return (
        <header
            className={cn("da-mg-header", className)}
            data-align={align === "center" ? "center" : undefined}
            data-compact={compact ? "true" : undefined}
        >
            {back ? <div className="da-mg-header-back">{back}</div> : null}
            <div className="da-mg-header-main">
                <span className={cn("da-mg-header-icon", iconClassName)}>{icon}</span>
                <div className="da-mg-header-copy">
                    {kicker ? <p className="da-mg-header-kicker">{kicker}</p> : null}
                    <Heading
                        id={headingId}
                        className={cn("da-minijeux-title da-mg-header-title", titleClassName)}
                    >
                        {title}
                    </Heading>
                    {subtitle ? (
                        <p className={cn("da-mg-header-sub", subtitleClassName)}>{subtitle}</p>
                    ) : null}
                </div>
            </div>
            {actions ? <div className="da-mg-header-actions">{actions}</div> : null}
        </header>
    );
}
