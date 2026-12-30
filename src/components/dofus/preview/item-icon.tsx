import { cn } from "@/lib/utils";
import { dofusbookItemIconId, dofusbookItemIconUrl, type DofusbookItem } from "@/lib/dofusbook-utils";

/**
 * Icône d'item 100 % interne : proxy auto-siphon (aucun hotlink Dofusbook/DofusDB).
 * L'id utilisé est l'`iconId` DofusDB (`item.picture`) — jamais l'id interne Dofusbook
 * ni l'id Ankama, qui produisaient des icônes d'autres items (voir `dofusbookItemIconId`).
 */
export function ItemIcon({ item, size = 44, className }: { item: DofusbookItem; size?: number; className?: string }) {
    // Priorité à l'asset **local** porté par l'objet (variantes du catalogue) : Dofusbook n'expose
    // pas d'`iconId` pour ces objets, et l'id Ankama tombait sur l'icône d'un autre item.
    const localIcon = typeof item.iconUrl === "string" && item.iconUrl.startsWith("/") ? item.iconUrl : null;
    const iconId = dofusbookItemIconId(item);
    if (!localIcon && !iconId) return null;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={localIcon ?? dofusbookItemIconUrl(iconId as number)}
            alt={item.name}
            width={size}
            height={size}
            loading="lazy"
            className={cn("object-contain", className)}
        />
    );
}
