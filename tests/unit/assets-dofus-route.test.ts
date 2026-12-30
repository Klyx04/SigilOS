/**
 * Phase 1.1 — Proxy `/api/assets-dofus/[type]/[id]` : jamais de 404.
 * local → siphon à la volée → placeholder PNG 200. Hôtes distants allowlistés.
 *
 * Correctif 10/10/2026 — le placeholder est un **PNG** (1×1 transparent), jamais
 * du SVG : Discord ne sait pas rendre le SVG dans un embed (symptôme mesuré :
 * l'image de l'embed « tente de se générer puis rien », ex. Muldo sans jet).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks ───────────────────────────────────────────────────────────────
const mockExistsSync = vi.fn();
const mockReadFileSync = vi.fn();
const mockWriteFile = vi.fn();
vi.mock("fs", () => ({
    default: {
        existsSync: (...args: any[]) => mockExistsSync(...args),
        readFileSync: (...args: any[]) => mockReadFileSync(...args),
        writeFile: (...args: any[]) => mockWriteFile(...args),
    },
    existsSync: (...args: any[]) => mockExistsSync(...args),
    readFileSync: (...args: any[]) => mockReadFileSync(...args),
    writeFile: (...args: any[]) => mockWriteFile(...args),
}));

const mockSharpToBuffer = vi.fn();
vi.mock("sharp", () => ({
    default: vi.fn(() => ({ webp: () => ({ toBuffer: mockSharpToBuffer }) })),
}));

vi.mock("@/lib/dofus-asset-siphon", () => ({
    ASSET_DIRS: {
        monsters: "/tmp/sigilos-m",
        items: "/tmp/sigilos-i",
        spells: "/tmp/sigilos-s",
        challenges: "/tmp/sigilos-ch",
        achievements: "/tmp/sigilos-a",
        npcs: "/tmp/sigilos-n",
    },
    ensureAssetDirsExist: vi.fn(),
}));

const mockSafeFetch = vi.fn();
vi.mock("@/lib/safe-fetch", () => ({
    safeFetch: (...args: unknown[]) => mockSafeFetch(...args),
}));

const mockRateLimit = vi.fn();
vi.mock("@/lib/ratelimit", () => ({
    rateLimit: (...args: unknown[]) => mockRateLimit(...args),
}));

const mockGetUnityMonster = vi.hoisted(() => vi.fn());
vi.mock("@/lib/unity-bestiary", () => ({
    getUnityMonster: mockGetUnityMonster,
}));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/assets-dofus/[type]/[id]/route";

function req(url: string) {
    return new NextRequest(url);
}
function ctx(type: string, id: string) {
    return { params: Promise.resolve({ type, id }) };
}
function imageResponse(body: object = {}) {
    return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "image/png", "content-length": "100" }),
        arrayBuffer: async () => new Uint8Array(100).buffer,
        ...body,
    } as any;
}

function jsonResponse(body: unknown) {
    return {
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => body,
    } as any;
}

beforeEach(() => {
    vi.clearAllMocks();
    mockGetUnityMonster.mockReset();
    mockGetUnityMonster.mockReturnValue(null);
    mockRateLimit.mockResolvedValue({ success: true, remaining: 119, reset: Date.now() + 60_000 });
    // Les téléchargements d'URL externe passent par `safeFetch` : on délègue au `fetch`
    // stubé par chaque cas, pour que les assertions existantes restent valables.
    mockSafeFetch.mockImplementation((input: unknown, init?: unknown) =>
        (globalThis.fetch as unknown as (i: unknown, n?: unknown) => unknown)(input, init),
    );
    mockSharpToBuffer.mockResolvedValue(Buffer.from("webp-bytes"));
    vi.unstubAllGlobals();
});

describe("GET /api/assets-dofus/[type]/[id] — garde-fous", () => {
    it("type invalide → 400", async () => {
        const res = await GET(req("http://localhost/api/assets-dofus/boss/123"), ctx("boss", "123"));
        expect(res.status).toBe(400);
    });

    it("id vide après sanitize → 400", async () => {
        const res = await GET(req("http://localhost/api/assets-dofus/monsters/..."), ctx("monsters", "..."));
        expect(res.status).toBe(400);
    });

    it("id trop long (anti-abus cache/Sharp) → 400", async () => {
        const res = await GET(req("http://localhost/api/assets-dofus/monsters/" + "9".repeat(81)), ctx("monsters", "9".repeat(81)));
        expect(res.status).toBe(400);
    });

    it("id sanitizé trop long (> 64) → 400", async () => {
        const id = "a".repeat(65);
        const res = await GET(req("http://localhost/api/assets-dofus/monsters/" + id), ctx("monsters", id));
        expect(res.status).toBe(400);
    });

    it("id numérique > 12 chiffres → 400 (anti-précision/abus)", async () => {
        const id = "9".repeat(13);
        const res = await GET(req("http://localhost/api/assets-dofus/monsters/" + id), ctx("monsters", id));
        expect(res.status).toBe(400);
    });

    it("webp local présent → 200 image/webp sans fetch distant ni rate limit", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(true);
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/123"), ctx("monsters", "123"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(mockRateLimit).not.toHaveBeenCalled();
    });

    it("cache-miss : rate limit consulté (120/min) et refus → placeholder sans fetch", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);
        mockRateLimit.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() + 60_000 });

        const res = await GET(
            req("http://localhost/api/assets-dofus/items/456?url=" + encodeURIComponent("https://api.dofusdb.fr/img/items/456.png")),
            ctx("items", "456"),
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("image/png");
        expect(res.headers.get("x-sigilos-placeholder")).toBe("1");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(mockRateLimit).toHaveBeenCalledWith(expect.stringContaining("asset-fetch:"), 120, 60000);
    });

    it("?url= hors allowlist + id non numérique → placeholder PNG 200 (jamais 404)", async () => {
        vi.stubGlobal("fetch", vi.fn());
        mockExistsSync.mockReturnValue(false);

        const res = await GET(
            req("http://localhost/api/assets-dofus/monsters/abc?url=" + encodeURIComponent("https://evil.example.com/x.png")),
            ctx("monsters", "abc")
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("image/png");
    });

    it("id numérique (ITEM) : l'iconId est résolu par l'API (garde d'identité) → 200 webp + persistance", async () => {
        const calls: string[] = [];
        const fetchMock = vi.fn((url: any) => {
            const u = String(url);
            calls.push(u);
            // 1) fiche DofusDB : l'id DOIT correspondre (garde d'identité).
            if (u.includes("/items/456")) return Promise.resolve(jsonResponse({ id: 456, iconId: 4242 }));
            // 2) image de l'APPARENCE (iconId), jamais « /img/items/456.png ».
            if (u.includes("/img/items/4242.png")) return Promise.resolve(imageResponse());
            return Promise.resolve({ ok: false, status: 404, headers: new Headers(), json: async () => null } as any);
        });
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/items/456"), ctx("items", "456"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(mockWriteFile).toHaveBeenCalled();
        expect(calls).toContain("https://api.dofusdb.fr/img/items/4242.png");
        expect(calls).not.toContain("https://api.dofusdb.fr/img/items/456.png");
    });

    it("ITEM dont l'id ne correspond pas à la fiche DofusDB → placeholder (jamais l'icône d'un autre objet)", async () => {
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ id: 999, iconId: 4242 })));
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/items/456"), ctx("items", "456"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("image/png");
    });

    it("Dofusbook (?icon=1) : iconId qui EST aussi un id d'objet → on lit l'ICÔNE, pas l'objet", async () => {
        const calls: string[] = [];
        const fetchMock = vi.fn((url: any) => {
            const u = String(url);
            calls.push(u);
            // Cas réel (09/10/2026) : « Bracelet du Piloztère » = objet 15190, iconId 9289 ;
            // l'id 9289 est AUSSI un objet (un parchemin, iconId 24026).
            if (u.includes("/img/items/9289.png")) return Promise.resolve(imageResponse());
            if (u.includes("/items/9289")) return Promise.resolve(jsonResponse({ id: 9289, iconId: 24026 }));
            return Promise.resolve({ ok: false, status: 404, headers: new Headers(), json: async () => null } as any);
        });
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/items/9289?icon=1&v=2"), ctx("items", "9289"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(calls).toContain("https://api.dofusdb.fr/img/items/9289.png");
        // Jamais l'API des objets : elle renverrait l'icône du PARCHEMIN.
        expect(calls).not.toContain("https://api.dofusdb.fr/items/9289");
    });

    it("tout échoue → placeholder PNG 200 (pas 404, pas 500)", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/789"), ctx("monsters", "789"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toContain("image/png");
    });
});

/**
 * 🐛 Mesure du 27/09/2026 (signalement user : « des images ne correspondent pas aux avis ») :
 * l'apparence d'un monstre est indexée par son **gfxId**, jamais par son id — 100 % des
 * 300 monstres DofusDB testés ont `gfxId ≠ id` (Predagob 4834 → `img/monsters/1583.png` ;
 * `img/monsters/4834.png` → **404**) et le dump local `monsters_2x/` est indexé par gfx lui
 * aussi (281/300 collisions avec un id de monstre). L'ancien ordre servait donc l'apparence
 * d'un AUTRE monstre — et la figeait 1 an dans le cache (`{id}.webp`).
 */
describe("GET /api/assets-dofus/monsters/[id] — l'apparence suit le gfxId (autorité DofusDB)", () => {
    const MONSTER_ID = 4834;
    const GFX_ID = 1583;
    const API_URL = `https://api.dofusdb.fr/monsters/${MONSTER_ID}`;
    const IMG_URL = `https://api.dofusdb.fr/img/monsters/${GFX_ID}.png`;

    function mockApi(monster: unknown, opts: { fail?: boolean } = {}) {
        const fetchMock = vi.fn(async (url: string) => {
            const target = String(url);
            // Fiche DofusDB du monstre (…/monsters/<id>) — jamais l'URL d'image (`…/img/monsters/x.png`).
            if (/\/monsters\/\d+$/.test(target)) {
                if (opts.fail) throw new Error("api down");
                return jsonResponse(monster);
            }
            return imageResponse();
        });
        vi.stubGlobal("fetch", fetchMock);
        return fetchMock;
    }

    const fetched = (fetchMock: any): string[] => fetchMock.mock.calls.map((c: any[]) => String(c[0]));

    it("résout par l'API puis `img` (gfx) — `img/monsters/{id}.png` n'est PLUS jamais demandé", async () => {
        const fetchMock = mockApi({ id: MONSTER_ID, gfxId: GFX_ID, img: IMG_URL });
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req(`http://localhost/api/assets-dofus/monsters/${MONSTER_ID}`), ctx("monsters", String(MONSTER_ID)));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        const urls = fetched(fetchMock);
        expect(urls[0]).toBe(API_URL);
        expect(urls).toContain(IMG_URL);
        expect(urls.some((u) => u.includes(`img/monsters/${MONSTER_ID}.png`))).toBe(false);
        // Le cache reste indexé par l'id du MONSTRE (notre clé d'affichage) : jamais de doublon.
        expect(mockWriteFile).toHaveBeenCalled();
    });

    it("un `?url=` périmé (apparence d'un AUTRE monstre) ne passe jamais devant l'autorité", async () => {
        const fetchMock = mockApi({ id: MONSTER_ID, gfxId: GFX_ID, img: IMG_URL });
        mockExistsSync.mockReturnValue(false);

        await GET(
            req(`http://localhost/api/assets-dofus/monsters/${MONSTER_ID}?url=${encodeURIComponent("https://api.dofusdb.fr/img/monsters/9999.png")}`),
            ctx("monsters", String(MONSTER_ID))
        );

        const urls = fetched(fetchMock);
        expect(urls.some((u) => u.includes("9999"))).toBe(false);
        expect(urls).toContain(IMG_URL);
    });

    it("garde d'identité : une fiche de repli DofusDB (autre id) ⇒ placeholder, jamais son apparence", async () => {
        const fetchMock = mockApi({ id: 666, gfxId: 1, img: "https://api.dofusdb.fr/img/monsters/1.png" });
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req(`http://localhost/api/assets-dofus/monsters/999999`), ctx("monsters", "999999"));

        expect(res.headers.get("content-type")).toContain("image/png");
        expect(fetched(fetchMock).some((u) => u.includes("img/monsters/1.png"))).toBe(false);
    });

    it("API indisponible + `?url=` allowlisté ⇒ repli déclaré (fail-soft, jamais de 404)", async () => {
        mockApi(null, { fail: true });
        mockExistsSync.mockReturnValue(false);

        const res = await GET(
            req(`http://localhost/api/assets-dofus/monsters/${MONSTER_ID}?url=${encodeURIComponent(IMG_URL)}`),
            ctx("monsters", String(MONSTER_ID))
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
    });

    it("le dump local est interrogé avec le gfxId, jamais avec l'id du monstre", async () => {
        const fetchMock = mockApi({ id: MONSTER_ID, gfxId: GFX_ID, img: IMG_URL });
        // Seul le fichier du gfx existe : ni le cache `{id}.webp`, ni `monsters_2x/{id}.png`.
        mockExistsSync.mockImplementation((p: any) => typeof p === "string" && p.includes("monsters_2x") && p.includes(String(GFX_ID)));
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req(`http://localhost/api/assets-dofus/monsters/${MONSTER_ID}`), ctx("monsters", String(MONSTER_ID)));

        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(mockReadFileSync).toHaveBeenCalledWith(expect.stringContaining(String(GFX_ID)));
        expect(fetched(fetchMock).some((u) => u.includes("img/monsters"))).toBe(false);
    });
});

describe("GET /api/assets-dofus/monsters/[id] — apparence locale sans réseau (gfxId connu)", () => {
    it("id d'entité sans `{id}.webp` : sert le sprite `.sprite.webp` du gfxId local, sans fetch", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockGetUnityMonster.mockReturnValue({ id: 8421, name: "Fardeau de l'Historienne", gfxId: 2664 });
        mockExistsSync.mockImplementation((p: any) => typeof p === "string" && p.endsWith("2664.sprite.webp"));
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/8421"), ctx("monsters", "8421"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
        expect(mockGetUnityMonster).toHaveBeenCalledWith("8421");
    });

    it("sert l'asset 2x du dépôt (`/assets/dofus/monsters/{gfx}.webp`) quand le sprite cache manque", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockGetUnityMonster.mockReturnValue({ id: 8427, name: "Zuhul", gfxId: 2694 });
        mockExistsSync.mockImplementation(
            (p: any) => typeof p === "string" && p.includes("assets") && p.includes("dofus") && p.endsWith("2694.webp"),
        );
        mockReadFileSync.mockReturnValue(Buffer.alloc(64, 1));

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/8427"), ctx("monsters", "8427"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("GET /api/assets-dofus/monsters/{gfx}?sprite=1 — visuel client 2x au dépôt", () => {
    it("sprite absent du cache mais asset réel du dépôt ⇒ 200 webp sans réseau ni Redis", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockImplementation(
            (p: any) => typeof p === "string" && p.includes("assets") && p.endsWith("2647.webp"),
        );
        mockReadFileSync.mockReturnValue(Buffer.alloc(64, 1));

        const res = await GET(
            req("http://localhost/api/assets-dofus/monsters/2647?url=" + encodeURIComponent("https://api.dofusdb.fr/img/monsters/2647.png") + "&sprite=1"),
            ctx("monsters", "2647"),
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("asset du dépôt en .png seulement (ex. 2669) ⇒ 200 image/png, toujours sans réseau", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockImplementation(
            (p: any) => typeof p === "string" && p.includes("assets") && p.endsWith("2669.png"),
        );
        mockReadFileSync.mockReturnValue(Buffer.alloc(64, 2));

        const res = await GET(
            req("http://localhost/api/assets-dofus/monsters/2669?url=" + encodeURIComponent("https://api.dofusdb.fr/img/monsters/2669.png") + "&sprite=1"),
            ctx("monsters", "2669"),
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/png");
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("GET /api/assets-dofus/monsters/{gfx}?sprite=1 — espace d'APPARENCE (gfxId ≠ id de monstre)", () => {
    /**
     * 🐛 Mesure du 12/10/2026 (constat user « certains archi leur image ne correspond pas », carte du
     * monde → panneau « Archimonstres » de la zone « Village des Dopeuls ») : `img/monsters/90.png`
     * est le **gfxId** 90 (petit dragon violet), alors que le monstre **90** est une « Gelée royale »
     * ⇒ `/api/assets-dofus/monsters/90` servait une AUTRE créature, et la figeait 1 an
     * (`immutable`). Vérifié des deux côtés : `api.dofusdb.fr/img/monsters/90.png` = dragon violet,
     * `beta.sigilos.fr/api/assets-dofus/monsters/90` = gelée couronnée.
     * L'espace d'apparence sert le fichier amont **tel quel** et le cache sous `{n}.sprite.webp`
     * (clé disjointe de `{n}.webp`, où l'espace d'entité écrit).
     */
    const SPRITE_URL = "https://api.dofusdb.fr/img/monsters/90.png";

    it("sert le fichier amont TEL QUEL (l'API monstre n'est jamais interrogée) + cache `.sprite.webp`", async () => {
        // ⚠️ Depuis le lot S2 (mode hybride), le réseau est **coupé par défaut** pour un sprite :
        // ce cas teste la position « rallumée » (`ASSETS_REMOTE_FETCH=true`), celle qu'on prend
        // le temps d'une mise à jour de contenu.
        vi.stubEnv("ASSETS_REMOTE_FETCH", "true");
        const calls: string[] = [];
        const fetchMock = vi.fn((url: any) => {
            calls.push(String(url));
            return Promise.resolve(imageResponse());
        });
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(
            req(`http://localhost/api/assets-dofus/monsters/90?url=${encodeURIComponent(SPRITE_URL)}&sprite=1`),
            ctx("monsters", "90")
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        // Le piège mesuré : `/monsters/90` (API entité) ne doit JAMAIS être appelé ici.
        expect(calls).toEqual([SPRITE_URL]);
        expect(String(mockWriteFile.mock.calls[0][0])).toMatch(/[\\/]90\.sprite\.webp$/);
        vi.unstubAllEnvs();
    });

    it("réseau coupé par défaut : sprite absent du cache ⇒ placeholder, AUCUN appel réseau", async () => {
        // C'est la souveraineté : le proxy ne sort plus, même avec un `?url=` valide.
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(
            req(`http://localhost/api/assets-dofus/monsters/90?url=${encodeURIComponent(SPRITE_URL)}&sprite=1`),
            ctx("monsters", "90")
        );

        expect(res.status).toBe(200);
        expect(res.headers.get("x-sigilos-placeholder")).toBe("1");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("sans `?url=` exploitable : placeholder — on ne devine jamais un monstre par ce nombre", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/90?sprite=1"), ctx("monsters", "90"));

        expect(res.status).toBe(200);
        expect(res.headers.get("x-sigilos-placeholder")).toBe("1");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("apparence déjà siphonnée → 200 depuis le disque, aucun appel réseau", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockImplementation((p: any) => String(p).endsWith("90.sprite.webp"));
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/90?sprite=1"), ctx("monsters", "90"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("GET /api/assets-dofus/spells/sort_<iconId> — espace d'ICÔNE (le nom fait l'identité)", () => {
    /**
     * 🐛 Mesure beta du 11/10/2026 (fiche publique `/boss/sam-sagaz`, avis de recherche) : 3 des
     * 4 sorts rendaient le chemin **disque** `/uploads/assets-dofus/spells/sort_N.webp` → 404 en
     * 0,0 ko, **sans aucune requête de repli** (`/api/assets-dofus/spells/*` absent du journal) :
     * le 404 arrive **avant** l'hydratation, donc l'`onError` React n'est jamais attaché ⇒ icône KO.
     * Mesures complémentaires : `/uploads/…/sort_15561.webp` → **404**, `/api/assets-dofus/spells/6267`
     * → **200** (2 154 o de WebP), et `img/spells/sort_<iconId>.png` est la SEULE forme servie par
     * DofusDB (`img/spells/15561.png` → 404).
     */
    it("sert `sort_<iconId>` depuis `img/spells/sort_<iconId>.png` et l'écrit sous CE nom", async () => {
        const calls: string[] = [];
        const fetchMock = vi.fn((url: any) => {
            const u = String(url);
            calls.push(u);
            return Promise.resolve(u.includes("/img/spells/sort_15561.png") ? imageResponse() : { ok: false, status: 404, headers: new Headers(), arrayBuffer: async () => new ArrayBuffer(0) } as any);
        });
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const res = await GET(req("http://localhost/api/assets-dofus/spells/sort_15561"), ctx("spells", "sort_15561"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        // ⚠️ `15561` est un **iconId** : la fiche du SORT 15561 ne doit JAMAIS être interrogée
        // (elle existe et servirait l'icône d'un autre sort — c'est le piège mesuré).
        expect(calls).toEqual(["https://api.dofusdb.fr/img/spells/sort_15561.png"]);
        // Le fichier siphonné porte le nom attendu par les 5 surfaces ⇒ auto-réparation.
        expect(String(mockWriteFile.mock.calls[0][0])).toMatch(/[\\/]sort_15561\.webp$/);
    });

    it("webp `sort_<iconId>` déjà siphonné → 200 sur disque, aucun appel réseau", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(true);
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req("http://localhost/api/assets-dofus/spells/sort_15561"), ctx("spells", "sort_15561"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe("GET /api/assets-dofus — images en veille (source client, bêta)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("image absente du cache disque : placeholder neutre, AUCUN appel DofusDB", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        const monster = await GET(req("http://localhost/api/assets-dofus/monsters/123"), ctx("monsters", "123"));
        const item = await GET(req("http://localhost/api/assets-dofus/items/456"), ctx("items", "456"));
        const challenge = await GET(req("http://localhost/api/assets-dofus/challenges/977"), ctx("challenges", "977"));
        const sprite = await GET(
            req(
                "http://localhost/api/assets-dofus/monsters/90?url=" +
                    encodeURIComponent("https://api.dofusdb.fr/img/monsters/90.png") +
                    "&sprite=1",
            ),
            ctx("monsters", "90"),
        );

        for (const res of [monster, item, challenge, sprite]) {
            expect(res.status).toBe(200);
            expect(res.headers.get("X-SigilOS-Placeholder")).toBe("1");
        }
        expect(fetchMock).not.toHaveBeenCalled();
        // Réseau coupé : aucun compteur Redis ni portillon anti-abus consommé sur un cache-miss.
        expect(mockRateLimit).not.toHaveBeenCalled();
    });

    it("image déjà en cache disque : servie normalement même en mode client", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(true);
        mockReadFileSync.mockReturnValue(Buffer.alloc(100));

        const res = await GET(req("http://localhost/api/assets-dofus/monsters/123"), ctx("monsters", "123"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("la bascule secours réactive le siphon à la volée (contrôle)", async () => {
        vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://beta.sigilos.fr");
        vi.stubEnv("GAME_DATA_SOURCE_IMAGES", "secours");
        const fetchMock = vi.fn().mockResolvedValue(
            jsonResponse({
                id: 123,
                gfxId: 456,
                img: "https://api.dofusdb.fr/img/monsters/456.png",
            }),
        );
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);

        await GET(req("http://localhost/api/assets-dofus/monsters/123"), ctx("monsters", "123"));

        expect(fetchMock).toHaveBeenCalled();
    });
});

describe("GET /api/assets-dofus/npcs/[id] — portraits locaux uniquement", () => {
    it("portrait présent dans le volume → 200 image/webp sans réseau", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(true);
        mockReadFileSync.mockReturnValue(Buffer.alloc(120, 1));

        const res = await GET(req("http://localhost/api/assets-dofus/npcs/2205"), ctx("npcs", "2205"));

        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("image/webp");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("portrait absent → 404 (repli nom de NpcBadge), jamais de placeholder ni de fetch", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);
        mockReadFileSync.mockReset();

        const res = await GET(req("http://localhost/api/assets-dofus/npcs/2205"), ctx("npcs", "2205"));

        expect(res.status).toBe(404);
        expect(res.headers.get("X-SigilOS-Placeholder")).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("portrait absent avec ?url= allowlisté → 404 sans fetch (jamais de repli distant)", async () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        mockExistsSync.mockReturnValue(false);
        mockReadFileSync.mockReset();

        const res = await GET(
            req(
                "http://localhost/api/assets-dofus/npcs/2205?url=" +
                    encodeURIComponent("https://api.dofusdb.fr/img/monsters/1.png"),
            ),
            ctx("npcs", "2205"),
        );

        expect(res.status).toBe(404);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("id non numérique → 400", async () => {
        const res = await GET(req("http://localhost/api/assets-dofus/npcs/abc"), ctx("npcs", "abc"));

        expect(res.status).toBe(400);
    });
});

