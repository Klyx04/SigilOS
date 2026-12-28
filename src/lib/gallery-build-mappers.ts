/**
 * Règles pures de la **Galerie Stuff** (sans Prisma ni I/O) :
 * identifiant de build, parsing Dofusbook, classe canonique, tags et garde d'entrée.
 *
 * Partagées entre la table `GalleryBuild` (backfill / double écriture) et la lecture
 * paginée — une seule règle pour ne jamais diverger entre JSON et table.
 */
import { canonicalClassId } from "@/lib/dofusbook-utils";

export interface GalleryLinkInput {
    id?: string | null;
    url?: string | null;
    name?: string | null;
    tags?: unknown;
    classId?: string | number | null;
    class?: string | number | null;
    previewData?: Record<string, unknown> | null;
    variants?: unknown;
    discordMessageId?: string | null;
    source?: string;
    createdAt?: string | Date | null;
    updatedAt?: string | Date | null;
}

/** Extrait l'identifiant Dofusbook d'une URL (`/equipement/.../123`, `d-bk.net/d/abc`). */
export function parseDofusbookIdFromUrl(url: unknown): string | null {
    if (typeof url !== "string") return null;
    const match = url.match(/(?:equipement\/(?:[a-z]+\/)?([\d]+)|d-bk\.net\/(?:fr\/)?d\/([a-zA-Z0-9]+))/i);
    return match ? (match[1] || match[2]) : null;
}

/** Identifiant stable d'un build dans une guilde (aligné sur `BuildVote.buildId`). */
export function galleryBuildExternalId(profileId: string, index: number, link: GalleryLinkInput | null | undefined): string {
    if (link && typeof link.id === "string" && link.id.length > 0) return link.id;
    return `${profileId}-${index}`;
}

/** Un lien est publiable en galerie seulement s'il a une URL et un nom (hors DofusRoom). */
export function isGalleryLink(link: GalleryLinkInput | null | undefined): link is GalleryLinkInput & { url: string; name: string } {
    if (!link || typeof link.url !== "string" || typeof link.name !== "string") return false;
    if (!link.url.trim() || !link.name.trim()) return false;
    if (/dofusroom\.com/.test(link.url)) return false;
    return true;
}

/** Tags bornés (chaînes non vides, max 30, longueur 40). */
export function normalizeGalleryTags(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    for (const value of raw) {
        if (typeof value !== "string") continue;
        const tag = value.trim().slice(0, 40);
        if (!tag) continue;
        seen.add(tag);
        if (seen.size >= 30) break;
    }
    return [...seen];
}

/**
 * Classe canonique (numérotation Dofusbook) d'un build, avec repli brut si inconnue.
 * `previewData.classId` prime (donnée réellement affichée par la fiche).
 */
export function resolveGalleryClassId(
    link: GalleryLinkInput | null | undefined,
    profileClass?: string | null,
): string | null {
    if (!link) return null;
    const previewClass = (link.previewData?.classId ?? null) as string | number | null;
    const canonical = canonicalClassId(
        link.classId ?? previewClass ?? link.class ?? profileClass ?? null,
    );
    if (canonical) return String(canonical);
    const raw = link.classId ?? link.class ?? null;
    if (raw !== null && raw !== undefined && String(raw).trim()) return String(raw).trim();
    return null;
}

/** TTL de rafraîchissement automatique selon l'activité du build (7 / 14 / 30 jours). */
export function nextRefreshDelayDays(votesCount: number): number {
    const votes = Number.isFinite(votesCount) ? Math.max(0, Math.floor(votesCount)) : 0;
    if (votes >= 10) return 7;
    if (votes >= 3) return 14;
    return 30;
}

/** Prochaine date de rafraîchissement (depuis `from` + TTL d'activité). */
export function computeNextRefreshAt(from: Date, votesCount: number): Date {
    const next = new Date(from);
    next.setDate(next.getDate() + nextRefreshDelayDays(votesCount));
    return next;
}

/** Vignette de repli Dofusbook (render) quand le preview n'en porte pas. */
export function galleryBuildThumbnail(url: string | null | undefined, previewData?: Record<string, unknown> | null): string | null {
    const existing = previewData?.thumbnail;
    if (typeof existing === "string" && existing.trim()) return existing;
    const parsed = parseDofusbookIdFromUrl(url);
    const numeric = parsed?.match(/^(\d+)/);
    return numeric ? `https://static.dofusbook.net/equipement/render/${numeric[1]}.png` : null;
}
