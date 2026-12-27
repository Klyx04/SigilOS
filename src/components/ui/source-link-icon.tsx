import { ExternalLink } from "lucide-react";
import { brandIconForUrl } from "@/lib/source-icons";

/**
 * Favicon locale d'une source tierce (DPLN, DofusDB, Dofensive, Metamob) quand l'URL
 * appartient à une source référencée ; sinon repli sur l'icône générique de lien externe.
 * Aucune requête vers un tiers : les fichiers vivent dans `public/assets/brands/`.
 */
export function SourceLinkIcon({
    url,
    className = "h-3.5 w-3.5 object-contain",
    fallbackClassName = "h-3.5 w-3.5",
}: {
    url?: string | null;
    className?: string;
    fallbackClassName?: string;
}) {
    const brand = brandIconForUrl(url);
    if (brand) {
        // eslint-disable-next-line @next/next/no-img-element
        return <img src={brand.src} alt="" className={className} loading="lazy" />;
    }
    return <ExternalLink className={fallbackClassName} aria-hidden="true" />;
}
