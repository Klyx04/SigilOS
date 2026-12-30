/**
 * Résolution de l'id Dofusbook — lien long ET lien court `d-bk.net`.
 *
 * Mesure 29/12/2026 : le worker `stuff-refresh` envoyait le code alphanumérique
 * `17Zy9` au relais Cloudflare, qui répondait `400 Invalid build ID` sur tous les
 * builds à lien court. Le worker doit résoudre la redirection AVANT l'appel.
 */
import { describe, expect, it, vi } from "vitest";
import {
    extractNumericDofusbookId,
    isDofusbookHost,
    resolveDofusbookBuildId,
    resolveRefreshBuildId,
} from "@/lib/dofusbook-id";

const LONG_URL = "https://www.dofusbook.net/desktop/fr/equipement/16107948-hupper-do-crit-pvm-200-low-cost/objets";
const PRIVATE_URL = "https://www.dofusbook.net/desktop/fr/equipement/private/22617527-air-sylvestre/objets";
const SHORT_URL = "https://d-bk.net/fr/d/17Zy9";

function fakeRedirect(target: string, status = 301) {
    return vi.fn(async () => ({
        status: 200,
        ok: true,
        url: target,
        headers: new Headers({ "content-type": "text/html" }),
        body: { cancel: async () => undefined },
    })) as any;
}

describe("dofusbook-id — extraction et résolution", () => {
    it("extrait l'id numérique d'un lien long (desktop/privé) et d'un id déjà numérique", () => {
        expect(extractNumericDofusbookId(LONG_URL)).toBe("16107948");
        expect(extractNumericDofusbookId(PRIVATE_URL)).toBe("22617527");
        expect(extractNumericDofusbookId("16582901")).toBe("16582901");
    });

    it("ne prend JAMAIS le code court d-bk.net pour un id d'API numérique", () => {
        expect(extractNumericDofusbookId(SHORT_URL)).toBeNull();
        expect(extractNumericDofusbookId("https://example.com/equipement/123")).toBeNull();
        expect(isDofusbookHost("d-bk.net")).toBe(true);
        expect(isDofusbookHost("www.dofusbook.net")).toBe(true);
        expect(isDofusbookHost("evil.example")).toBe(false);
    });

    it("résout un lien court par sa redirection 301 vers l'id numérique", async () => {
        const fetchImpl = fakeRedirect("https://www.dofusbook.net/desktop/fr/equipement/16582901-db/objets");
        const id = await resolveDofusbookBuildId(SHORT_URL, { fetchImpl });
        expect(id).toBe("16582901");
        expect(fetchImpl).toHaveBeenCalledTimes(1);
    });

    it("un lien long n'appelle pas le réseau", async () => {
        const fetchImpl = vi.fn();
        const id = await resolveDofusbookBuildId(LONG_URL, { fetchImpl } as any);
        expect(id).toBe("16107948");
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("refuse un chemin dofusbook.net non numérique sans requête", async () => {
        const fetchImpl = vi.fn();
        expect(await resolveDofusbookBuildId("https://www.dofusbook.net/fr/liste", { fetchImpl } as any)).toBeNull();
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it("refuse une redirection vers un hôte non Dofusbook (SSRF)", async () => {
        const fetchImpl = fakeRedirect("https://evil.example/equipement/42");
        const id = await resolveDofusbookBuildId(SHORT_URL, { fetchImpl });
        expect(id).toBeNull();
    });

    it("resolveRefreshBuildId : URL prioritaire, repli sur un id numérique stocké", async () => {
        const fetchImpl = fakeRedirect("https://www.dofusbook.net/fr/equipement/22594189-db/objets");
        expect(await resolveRefreshBuildId({ url: "https://d-bk.net/fr/d/1WnmP", dofusbookId: null }, { fetchImpl }))
            .toBe("22594189");
        expect(await resolveRefreshBuildId({ url: LONG_URL, dofusbookId: null }, { fetchImpl: vi.fn() as any }))
            .toBe("16107948");
        // Lien court non résolu (panne réseau) : ni le code alphanumérique ni un ancien id
        // numérique stocké (URL éditée) ne doivent ressortir.
        const failed = vi.fn(async () => { throw new Error("offline"); }) as any;
        expect(await resolveRefreshBuildId({ url: SHORT_URL, dofusbookId: "17Zy9" }, { fetchImpl: failed }))
            .toBeNull();
        expect(await resolveRefreshBuildId({ url: SHORT_URL, dofusbookId: "16107948" }, { fetchImpl: failed }))
            .toBeNull();
    });

    it("ne fetch jamais un dofusbook.net non numérique (URL de liste / inconnue)", async () => {
        const fetchImpl = vi.fn();
        const id = await resolveDofusbookBuildId("https://www.dofusbook.net/fr/equipements", { fetchImpl } as any);
        expect(id).toBeNull();
        expect(fetchImpl).not.toHaveBeenCalled();
    });
});
