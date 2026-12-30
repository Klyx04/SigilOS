/**
 * Appel serveur du relais Cloudflare Dofusbook (`GET /{id}` protégé par `X-SigilOS-Key`).
 *
 * Source unique partagée par le worker `stuff-refresh` et les server actions de
 * nettoyage : un `404` est la preuve que le build a été supprimé à la source, un
 * `403`/`429`/`5xx` (challenge Cloudflare) est un blocage temporaire à ne JAMAIS
 * confondre avec une suppression.
 */
import { isDofusbookBlockResponse } from "@/lib/dofusbook-utils";

export type DofusbookRelayResult =
    | { ok: true; raw: unknown }
    | { ok: false; blocked?: boolean; notFound?: boolean; error: string };

export async function fetchDofusbookRawFromRelay(buildId: string): Promise<DofusbookRelayResult> {
    const baseUrl = process.env.DOFUSBOOK_CF_WORKER_URL;
    const secret = process.env.DOFUSBOOK_WORKER_SECRET;
    if (!baseUrl || !secret) {
        return { ok: false, error: "config" };
    }
    let response: Response;
    try {
        response = await fetch(`${baseUrl.replace(/\/$/, "")}/${encodeURIComponent(buildId)}`, {
            headers: {
                Accept: "application/json",
                "X-SigilOS-Key": secret,
            },
            signal: AbortSignal.timeout(15_000),
        });
    } catch (error) {
        return { ok: false, error: `network:${error instanceof Error ? error.message : "unknown"}` };
    }

    const text = await response.text().catch(() => "");
    if (!response.ok) {
        const blocked = isDofusbookBlockResponse(response.status, response.headers.get("content-type"), text);
        if (blocked) return { ok: false, blocked: true, error: `http:${response.status}` };
        if (response.status === 404 || response.status === 410) return { ok: false, notFound: true, error: "notFound" };
        return { ok: false, error: `http:${response.status}` };
    }
    try {
        return { ok: true, raw: JSON.parse(text) };
    } catch {
        return { ok: false, error: "parse" };
    }
}
