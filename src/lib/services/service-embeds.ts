/**
 * Assets des embeds Services : icône officielle de classe, avatar, image donjon/objet.
 * Les chemins locaux `/assets/...` deviennent des URLs absolues pour Discord.
 */
import { DOFUS_CLASSES, matchDofusClass } from "@/lib/dofus-assets";

export function absoluteServiceAssetUrl(raw: string | null | undefined, appUrl: string): string | null {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) return null;
    try {
        const parsed = new URL(value);
        return parsed.protocol === "https:" ? parsed.toString() : null;
    } catch {
        // chemin local
    }
    if (!value.startsWith("/")) return null;
    try {
        return new URL(value, appUrl).toString();
    } catch {
        return null;
    }
}

export function serviceClassIconUrl(classe: string | null | undefined, appUrl: string): string | null {
    const canonical = matchDofusClass(classe);
    if (!canonical) return null;
    const cls = DOFUS_CLASSES.find((entry) => entry.name === canonical);
    if (!cls?.icon) return null;
    return absoluteServiceAssetUrl(cls.icon, appUrl);
}

export function serviceRenderSpriteUrl(classe: string | null | undefined, appUrl: string): string | null {
    const canonical = matchDofusClass(classe);
    if (!canonical) return null;
    const cls = DOFUS_CLASSES.find((entry) => entry.name === canonical);
    if (!cls?.id) return null;
    return absoluteServiceAssetUrl(`/assets/dofus/classes/renders/${cls.id}-static.webp`, appUrl);
}
