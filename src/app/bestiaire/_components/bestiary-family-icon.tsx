"use client";

import { useState } from "react";
import { PawPrint } from "lucide-react";

/**
 * Vignette officielle d'une famille (sprite d'un monstre représentatif servi par le proxy
 * d'assets du dépôt). En cas d'échec de chargement, repli sur un picto Lucide neutre —
 * jamais d'image cassée ni d'emoji-icône.
 */
export function BestiaryFamilyIcon({
    src,
    className,
}: {
    src: string | null;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);

    if (!src || failed) {
        return (
            <span
                data-fallback="true"
                className={`da-public-index-family-fallback inline-flex items-center justify-center ${className ?? ""}`}
            >
                <PawPrint className="h-4 w-4" />
            </span>
        );
    }

    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt=""
            width={28}
            height={28}
            loading="lazy"
            decoding="async"
            className={className}
            onError={() => setFailed(true)}
        />
    );
}
