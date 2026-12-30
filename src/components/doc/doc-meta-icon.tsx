import type { ComponentType } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";
import type { DocMetaInfo } from "@/lib/doc-meta";

/** Picto d'un guide ou d'une catégorie : asset Dofus réel, repli Lucide si inconnu. */
export function DocMetaIcon({
    meta,
    className,
    fallback,
}: {
    meta: DocMetaInfo;
    className?: string;
    fallback?: ComponentType<{ className?: string }>;
}) {
    if (meta.iconSrc) {
        return (
            <Image
                src={meta.iconSrc}
                alt=""
                aria-hidden="true"
                width={24}
                height={24}
                className={cn("object-contain", className)}
            />
        );
    }
    const Icon = meta.icon ?? fallback;
    return Icon ? <Icon className={className} aria-hidden="true" /> : null;
}
