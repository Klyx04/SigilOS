"use client";

/**
 * Socle visuel partagé des surfaces de la carte du monde (DA Gouache Wakfu).
 *
 * Avis de recherche, Archimonstres, Récolte, Stratégie, Tuile HD, Donjon, Aide
 * et overlays montent les mêmes briques : un en-tête fileté, une recherche
 * tokenée, une fermeture réelle (bouton + aria-label) et des listes en lignes
 * de registre. Les styles vivent dans `src/app/da-wakfu.css` (`.da-map-*`).
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Portée Gouache des pages, overlays et modales de la carte. */
export { DA_DASHBOARD_SCOPE as DA_MAP_SCOPE } from "@/lib/da-scope";

type CloseButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type"> & {
    onClose: () => void;
    label?: string;
};

export function MapOverlayCloseButton({
    onClose,
    label = "Fermer",
    className,
    ...rest
}: CloseButtonProps) {
    return (
        <button
            type="button"
            onClick={onClose}
            title={label}
            aria-label={label}
            className={cn("da-map-close", className)}
            {...rest}
        >
            <X size={15} aria-hidden="true" />
        </button>
    );
}

export function MapOverlayHeader({
    icon,
    iconSrc,
    title,
    subtitle,
    count,
    onClose,
    closeLabel = "Fermer",
    className,
    children,
}: {
    icon?: ReactNode;
    iconSrc?: string;
    title: ReactNode;
    subtitle?: ReactNode;
    count?: number;
    onClose?: () => void;
    closeLabel?: string;
    className?: string;
    children?: ReactNode;
}) {
    const isTextTitle = typeof title === "string" || typeof title === "number";
    return (
        <header className={cn("da-map-head", className)}>
            {iconSrc ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={iconSrc} alt="" className="da-map-head-icon" />
            ) : icon ? (
                <span className="da-map-head-emblem" aria-hidden="true">
                    {icon}
                </span>
            ) : null}
            <div className="da-map-head-copy">
                {isTextTitle ? <h2 className="da-map-title">{title}</h2> : title}
                {subtitle ? <p className="da-map-subtitle">{subtitle}</p> : null}
            </div>
            {children}
            {typeof count === "number" ? <span className="da-map-count">{count}</span> : null}
            {onClose ? <MapOverlayCloseButton onClose={onClose} label={closeLabel} /> : null}
        </header>
    );
}

export function MapOverlaySearch({
    value,
    onChange,
    placeholder,
    loading = false,
    autoFocus = false,
    ariaLabel,
    className,
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    loading?: boolean;
    autoFocus?: boolean;
    ariaLabel?: string;
    className?: string;
}) {
    return (
        <div className={cn("da-map-search", className)}>
            <Search size={13} aria-hidden="true" />
            <input
                type="text"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                placeholder={placeholder}
                aria-label={ariaLabel ?? placeholder}
                autoFocus={autoFocus}
                className="da-map-input"
            />
            {loading ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : null}
        </div>
    );
}

export function MapOverlayEmpty({
    loading = false,
    children,
    className,
}: {
    loading?: boolean;
    children: ReactNode;
    className?: string;
}) {
    return (
        <p
            className={cn("da-map-empty", className)}
            role={loading ? "status" : undefined}
            aria-live={loading ? "polite" : undefined}
        >
            {children}
        </p>
    );
}
