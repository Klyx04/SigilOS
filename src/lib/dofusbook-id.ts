/**
 * Résolution de l'identifiant **numérique** d'un build Dofusbook.
 *
 * Source unique partagée par les server actions (`getDofusbookId`), le bake et le
 * worker `stuff-refresh`. Un lien court `https://d-bk.net/fr/d/<code>` doit être
 * résolu (redirection suivie) AVANT d'appeler le relais Cloudflare : sa route
 * serveur `/{id}` n'accepte que des chiffres et répond `400 Invalid build ID`
 * sur un code court (mesuré le 29/12/2026 sur `17Zy9`).
 */
import { safeFetch, type SafeFetchInit } from "@/lib/safe-fetch";
import { extractDofusbookBuildId, hostMatches } from "@/lib/dofusbook-utils";

/** Hôtes Dofusbook autorisés — la destination finale d'un raccourci est revalidée. */
export function isDofusbookHost(hostname: string): boolean {
    return hostMatches(hostname, "d-bk.net") || hostMatches(hostname, "dofusbook.net");
}

export function isNumericDofusbookId(value: string | null | undefined): value is string {
    return !!value && /^\d+$/.test(value.trim());
}

/**
 * Extrait un identifiant numérique d'une URL complète Dofusbook ou d'un id déjà
 * numérique. Retourne `null` pour un lien court (le code alphanumérique n'est PAS
 * un id d'API) ou une URL étrangère.
 */
export function extractNumericDofusbookId(input: string | null | undefined): string | null {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (isNumericDofusbookId(trimmed)) return trimmed;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        if (!isDofusbookHost(parsed.hostname)) return null;
        const fromUrl = extractDofusbookBuildId(parsed.pathname);
        return isNumericDofusbookId(fromUrl) ? fromUrl : null;
    } catch {
        // Chemin seul toléré (même règle que `extractDofusbookBuildId`) : jamais un code court.
        const fromPath = extractDofusbookBuildId(trimmed);
        return isNumericDofusbookId(fromPath) ? fromPath : null;
    }
}

export interface ResolveDofusbookIdOptions {
    /** Injection réservée aux tests (aucun effet en production). */
    fetchImpl?: SafeFetchInit["fetchImpl"];
}

/**
 * Identifiant numérique d'un build depuis une URL complète, un lien court
 * `d-bk.net` (redirection suivie via `safeFetch`, hôte revalidé à chaque saut)
 * ou un id numérique déjà résolu.
 */
export async function resolveDofusbookBuildId(
    input: string | null | undefined,
    options: ResolveDofusbookIdOptions = {},
): Promise<string | null> {
    const direct = extractNumericDofusbookId(input);
    if (direct) return direct;

    const raw = typeof input === "string" ? input.trim() : "";
    if (!raw) return null;

    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        return null;
    }
    // Seul un lien court `d-bk.net` exige une requête réseau pour découvrir son id ;
    // un dofusbook.net non numérique (page liste, URL inconnue) ne doit pas être fetché.
    if (!hostMatches(parsed.hostname, "d-bk.net")) return null;

    try {
        const response = await safeFetch(raw, {
            method: "GET",
            maxRedirects: 5,
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
                "Accept-Language": "fr-FR,fr;q=0.9",
            },
            validateUrl: (target) => {
                if (!isDofusbookHost(target.hostname)) {
                    throw new Error("Hôte Dofusbook non autorisé");
                }
            },
            ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        });
        const finalUrl = response.url || raw;
        await response.body?.cancel().catch(() => undefined);
        try {
            if (!isDofusbookHost(new URL(finalUrl).hostname)) return null;
        } catch {
            return null;
        }
        return extractNumericDofusbookId(finalUrl);
    } catch {
        return null;
    }
}

/**
 * Identifiant numérique à interroger pour un build de la galerie : l'URL source
 * prime (elle peut être un lien court `d-bk.net`), avec repli sur l'id numérique
 * déjà stocké en base s'il existe.
 */
function isShortDofusbookUrl(input: string): boolean {
    try {
        return hostMatches(new URL(input).hostname, "d-bk.net");
    } catch {
        return false;
    }
}

export async function resolveRefreshBuildId(
    build: { url: string; dofusbookId: string | null },
    options: ResolveDofusbookIdOptions = {},
): Promise<string | null> {
    const resolvedFromUrl = await resolveDofusbookBuildId(build.url, options);
    if (resolvedFromUrl) return resolvedFromUrl;
    // Un lien court non résolu (panne réseau, URL éditée) ne doit JAMAIS retomber sur un
    // ancien id numérique stocké : cela rafraîchirait un autre build sous la nouvelle URL.
    if (isShortDofusbookUrl(build.url)) return null;
    return isNumericDofusbookId(build.dofusbookId) ? build.dofusbookId.trim() : null;
}
