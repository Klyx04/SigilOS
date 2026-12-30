import { beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";

const { headersMock, rateLimitMock, loggerMock, worldMapMock } = vi.hoisted(() => ({
    headersMock: vi.fn(),
    rateLimitMock: vi.fn(),
    loggerMock: {
        error: vi.fn(),
        warn: vi.fn(),
        info: vi.fn(),
        debug: vi.fn(),
    },
    worldMapMock: {
        loadData: vi.fn(),
        getRandomMaps: vi.fn(),
        getMap: vi.fn(),
        calculateScore: vi.fn(),
    },
}));

vi.mock("next/headers", () => ({ headers: headersMock }));
vi.mock("@/lib/ratelimit", () => ({ rateLimit: rateLimitMock }));
vi.mock("@/lib/logger", () => ({ logger: loggerMock }));
vi.mock("@/server/games/SigilGuesser/WorldMapService", () => ({
    WorldMapService: { getInstance: () => worldMapMock },
}));

import {
    startPublicGuesserRound,
    submitPublicGuesserGuess,
} from "@/server/actions/public-guesser-actions";
import { openRoundMapId, sealRoundMapId } from "@/lib/geoguesser-round-token";
import { isPublicApiRoute } from "@/lib/public-api-routes";
import { isPublicRoute } from "@/lib/public-routes";

process.env.AUTH_SECRET =
    process.env.AUTH_SECRET || "test-secret-public-guesser-0123456789-abcdef";

const ACTIONS = "src/server/actions/public-guesser-actions.ts";
const PAGE = "src/app/sigil-guesser/page.tsx";
const CLIENT = "src/app/sigil-guesser/_components/PublicGuesserClient.tsx";
const CSS = "src/app/da-wakfu.css";
const LANDING = "src/app/carte-du-monde/_components/WorldmapLandingPublicClient.tsx";

const MAP_ID = 241970192;
const TARGET_MAP = {
    id: MAP_ID,
    x: 31,
    y: 65,
    worldMap: 1,
    outdoor: true,
    subAreaId: 1146,
};
const OTHER_MAP = {
    id: 555,
    x: 12,
    y: -34,
    worldMap: 1,
    outdoor: true,
    subAreaId: 7,
};

const read = (path: string) => readFileSync(path, "utf8");
const codeOf = (path: string) =>
    read(path)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/[^\n]*/g, "$1");

function logsContaining(value: string): boolean {
    const all = [
        ...loggerMock.error.mock.calls,
        ...loggerMock.warn.mock.calls,
        ...loggerMock.info.mock.calls,
        ...loggerMock.debug.mock.calls,
    ];
    return JSON.stringify(all).includes(value);
}

beforeEach(() => {
    vi.clearAllMocks();
    headersMock.mockResolvedValue(new Headers({ "x-real-ip": "203.0.113.10" }));
    rateLimitMock.mockResolvedValue({
        success: true,
        remaining: 10,
        reset: Date.now() + 60_000,
    });
    worldMapMock.getRandomMaps.mockReturnValue([MAP_ID]);
    worldMapMock.getMap.mockImplementation((id: number) => {
        if (id === MAP_ID) return TARGET_MAP;
        if (id === OTHER_MAP.id) return OTHER_MAP;
        return undefined;
    });
    worldMapMock.calculateScore.mockReturnValue({ distance: 5, score: 700 });
});

describe("startPublicGuesserRound — jeton scellé, aucune fuite", () => {
    it("ne renvoie que token + expiresAt + worldId et scelle le mapId (jamais en clair)", async () => {
        const response = await startPublicGuesserRound();

        expect(response).toEqual({
            token: expect.any(String),
            expiresAt: expect.any(Number),
            worldId: 1,
        });
        const serialized = JSON.stringify(response);
        expect(serialized).not.toContain(String(MAP_ID));
        expect(Object.keys(response).sort()).toEqual(["expiresAt", "token", "worldId"]);
        expect(response).not.toHaveProperty("mapId");
        expect(response).not.toHaveProperty("x");
        expect(response).not.toHaveProperty("y");
        expect(response).not.toHaveProperty("subAreaName");

        if ("token" in response) {
            expect(response.token).not.toContain(String(MAP_ID));
            expect(openRoundMapId(response.token)).toBe(MAP_ID);
            expect(response.expiresAt).toBeGreaterThan(Date.now());
        }
        expect(worldMapMock.loadData).toHaveBeenCalled();
        expect(worldMapMock.getRandomMaps).toHaveBeenCalledWith(1, "NORMAL");
    });

    it("accepte le mode Spécial (tirage multi-mondes) et valide le mode par Zod", async () => {
        const issuedAt = Date.now();
        const response = await startPublicGuesserRound("SPECIAL");
        expect(response).toEqual({
            token: expect.any(String),
            expiresAt: expect.any(Number),
            worldId: 1,
        });
        expect(worldMapMock.getRandomMaps).toHaveBeenCalledWith(1, "SPECIAL");
        if ("token" in response && "expiresAt" in response) {
            expect(openRoundMapId(response.token)).toBe(MAP_ID);
            // Jeton aligné sur la durée du round Spécial (10 s) + 60 s de marge.
            expect(response.expiresAt - issuedAt).toBeLessThanOrEqual(71_000);
            expect(response.expiresAt - issuedAt).toBeGreaterThanOrEqual(60_000);
            expect(openRoundMapId(response.token, issuedAt + 60_000)).toBe(MAP_ID);
            expect(openRoundMapId(response.token, issuedAt + 71_000)).toBeNull();
        }

        worldMapMock.getRandomMaps.mockClear();
        const invalid = await startPublicGuesserRound(
            "TRICHE" as unknown as Parameters<typeof startPublicGuesserRound>[0],
        );
        expect(invalid).toEqual({ error: expect.any(String) });
        expect(worldMapMock.getRandomMaps).not.toHaveBeenCalled();
    });

    it("renvoie le monde réel de la carte cible en Spécial sans fuiter le mapId", async () => {
        worldMapMock.getMap.mockImplementation((id: number) =>
            id === MAP_ID ? { ...TARGET_MAP, worldMap: 43 } : undefined,
        );
        const response = await startPublicGuesserRound("SPECIAL");
        expect(response).toEqual({
            token: expect.any(String),
            expiresAt: expect.any(Number),
            worldId: 43,
        });
        expect(JSON.stringify(response)).not.toContain(String(MAP_ID));
        expect(response).not.toHaveProperty("mapId");
        expect(response).not.toHaveProperty("x");
        expect(response).not.toHaveProperty("y");
        expect(response).not.toHaveProperty("subAreaName");
    });

    it("échoue fermé si le monde de la carte cible est introuvable", async () => {
        worldMapMock.getMap.mockReturnValueOnce(undefined);
        const response = await startPublicGuesserRound("SPECIAL");
        expect(response).toEqual({ error: "Carte introuvable." });
        expect(response).not.toHaveProperty("token");
        expect(response).not.toHaveProperty("worldId");
    });

    it("limite par IP (x-real-ip) sans jamais journaliser l'IP", async () => {
        await startPublicGuesserRound();
        expect(rateLimitMock).toHaveBeenCalledWith(
            expect.stringContaining("203.0.113.10"),
            expect.any(Number),
            expect.any(Number),
        );
        expect(logsContaining("203.0.113.10")).toBe(false);
    });

    it("repli sûr quand les en-têtes sont indisponibles (bucket partagé)", async () => {
        headersMock.mockRejectedValueOnce(new Error("no request context"));
        await startPublicGuesserRound();
        expect(rateLimitMock).toHaveBeenCalledWith(
            expect.stringContaining("untrusted"),
            expect.any(Number),
            expect.any(Number),
        );
    });

    it("refuse quand le limiteur IP est dépassé sans tirer de carte", async () => {
        rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() });
        const response = await startPublicGuesserRound();
        expect(response).toEqual({ error: expect.any(String) });
        expect(worldMapMock.getRandomMaps).not.toHaveBeenCalled();
    });
});

describe("submitPublicGuesserGuess — validation, score serveur, révélation", () => {
    it("recalcule distance et score côté serveur et ne révèle la cible qu'après réponse", async () => {
        const token = sealRoundMapId(OTHER_MAP.id, 60_000);
        const response = await submitPublicGuesserGuess({
            token,
            x: 10,
            y: -30,
            worldId: 1,
        });

        expect(response).toEqual({
            distance: 5,
            score: 700,
            target: { x: 12, y: -34, worldId: 1, mapId: OTHER_MAP.id },
        });
        expect(worldMapMock.calculateScore).toHaveBeenCalledWith(OTHER_MAP.id, 10, -30, 1);
        expect(worldMapMock.loadData).toHaveBeenCalled();
        expect(logsContaining("203.0.113.10")).toBe(false);
    });

    it("refuse un jeton invalide, falsifié ou expiré (fail-closed) sans calculer de score", async () => {
        const expired = sealRoundMapId(OTHER_MAP.id, 1_000, Date.now() - 5_000);
        const forged = sealRoundMapId(OTHER_MAP.id, 60_000).split(".");
        forged[3] = `${forged[3].slice(0, -1)}${forged[3].endsWith("A") ? "B" : "A"}`;
        for (const token of ["v1.a.b.c", "jeton-inconnu", forged.join("."), expired]) {
            const response = await submitPublicGuesserGuess({
                token,
                x: 10,
                y: -30,
                worldId: 1,
            });
            expect(response).toEqual({ error: expect.any(String) });
            expect(JSON.stringify(response)).not.toContain(token);
        }
        expect(worldMapMock.calculateScore).not.toHaveBeenCalled();
    });

    it("borne les entrées par Zod (token, coordonnées, monde)", async () => {
        const token = sealRoundMapId(OTHER_MAP.id, 60_000);
        const invalidInputs = [
            { token: "", x: 1, y: 1, worldId: 1 },
            { token: "x".repeat(513), x: 1, y: 1, worldId: 1 },
            { token, x: 10_001, y: 1, worldId: 1 },
            { token, x: 1, y: -10_001, worldId: 1 },
            { token, x: Number.NaN, y: 1, worldId: 1 },
            { token, x: 1, y: Number.POSITIVE_INFINITY, worldId: 1 },
            { token, x: 1, y: 1, worldId: 0 },
            { token, x: 1, y: 1, worldId: 1.5 },
            { token, x: 1, y: 1, worldId: 10_001 },
        ];
        for (const input of invalidInputs) {
            const response = await submitPublicGuesserGuess(
                input as unknown as Parameters<typeof submitPublicGuesserGuess>[0],
            );
            expect(response).toEqual({ error: expect.any(String) });
        }
        expect(worldMapMock.calculateScore).not.toHaveBeenCalled();
    });

    it("renvoie une erreur propre si la carte cible est introuvable", async () => {
        const token = sealRoundMapId(999_999, 60_000);
        worldMapMock.getMap.mockReturnValueOnce(undefined);
        const response = await submitPublicGuesserGuess({ token, x: 1, y: 1, worldId: 1 });
        expect(response).toEqual({ error: "Carte introuvable." });
        expect(worldMapMock.calculateScore).not.toHaveBeenCalled();
    });

    it("refuse quand le limiteur IP est dépassé", async () => {
        const token = sealRoundMapId(OTHER_MAP.id, 60_000);
        rateLimitMock.mockResolvedValueOnce({ success: false, remaining: 0, reset: Date.now() });
        const response = await submitPublicGuesserGuess({ token, x: 1, y: 1, worldId: 1 });
        expect(response).toEqual({ error: expect.any(String) });
        expect(worldMapMock.calculateScore).not.toHaveBeenCalled();
    });
});

describe("actions publiques — gardes de source", () => {
    it("sont des server actions sans Prisma, sans écriture DB et sans sortant réseau", () => {
        const raw = read(ACTIONS);
        const code = codeOf(ACTIONS);
        expect(raw.trimStart().startsWith('"use server"')).toBe(true);
        expect(code).not.toMatch(/@\/lib\/prisma/);
        expect(code).not.toMatch(/\bprisma\b/);
        expect(code).not.toMatch(/\bdb\./);
        expect(code).not.toMatch(/\bfetch\s*\(/);
        expect(code).not.toMatch(/\baxios\b/);
        expect(code).not.toContain("console.log");
        expect(code).toContain("sealRoundMapId");
        expect(code).toContain("openRoundMapId");
        expect(code).toContain("loadData()");
        expect(code).toContain("rateLimit");
        expect(code).toContain("normalizeClientIp");
        expect(code).toMatch(/ROUND_TOKEN_TTL_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000/);
    });
});

describe("page publique /sigil-guesser — SEO, JSON-LD, routes", () => {
    it("déclare métadonnées complètes, canonical, OG/Twitter et JSON-LD avec nonce", () => {
        const page = read(PAGE);
        expect(page).toContain("export const metadata: Metadata");
        expect(page).toContain("absolute:");
        expect(page).toContain("description:");
        expect(page).toContain("alternates:");
        expect(page).toContain("canonical: BASE_URL");
        expect(page).toContain("openGraph:");
        expect(page).toContain("twitter:");
        expect(page).toContain("/assets/worldmap/astrub-apercu.webp");
        expect(page).toContain("JsonLd");
        expect(page).toContain("headers()");
        expect(page).toContain('headersList.get("x-nonce")');
        expect(page).toContain("BreadcrumbList");
        expect(page).toContain("WebApplication");
        expect(page).toContain("Game");
        expect(page).toContain("PublicHeader");
        expect(page).toContain("GalacticFooter");
        expect(page).toContain("DaWakfuFilters");
        expect(page).toContain("PublicGuesserClient");
        expect(page).toContain("min-h-dvh");
        expect(page).not.toMatch(/\bmin-h-screen\b/);
    });

    it("est une route publique et figure dans le sitemap", () => {
        expect(isPublicRoute("/sigil-guesser")).toBe(true);
        expect(isPublicRoute("/sigil-guesser/")).toBe(true);
        expect(isPublicRoute("/sigil-guesserx")).toBe(false);
        expect(read("src/app/sitemap.ts")).toContain("${baseUrl}/sigil-guesser");
    });

    it("la tuile du round public est autorisée sans session par la liste blanche API", () => {
        expect(isPublicApiRoute("GET", "/api/games/geoguesser/round/v1.abc.def.ghi")).toBe(true);
        expect(isPublicApiRoute("POST", "/api/games/geoguesser/round/v1.abc.def.ghi")).toBe(false);
        expect(isPublicApiRoute("GET", "/api/games/geoguesser/round/")).toBe(false);
    });

    it("la carte publique propose un CTA vers /sigil-guesser", () => {
        const landing = read(LANDING);
        expect(landing).toContain('href="/sigil-guesser"');
        expect(landing).toContain("Sigil-Guesser");
    });

    it("est découvrable depuis le header, le footer et le hub d'outils de la landing", () => {
        expect(read("src/components/layout/public-header.tsx")).toContain('href: "/sigil-guesser"');
        expect(read("src/components/layout/galactic-footer.tsx")).toContain('href: "/sigil-guesser"');
        expect(read("src/components/landing/wakfu/tools.tsx")).toContain('href: "/sigil-guesser"');
        const page = read(PAGE);
        expect(page).toContain('activePage="sigil-guesser"');
        expect(page).toContain("robots:");
        expect(page).toContain("siteName");
    });
});

describe("client public — anti-triche, accessibilité, style", () => {
    it("charge la carte, joue la tuile via la route opaque et le composant Leaflet sans SSR", () => {
        expect(existsSync(CLIENT)).toBe(true);
        const code = codeOf(CLIENT);
        expect(code).toContain("/game-data/worldmap.json");
        expect(code).toContain("/game-data/worlds.json");
        expect(code).toContain("/api/games/geoguesser/round/");
        expect(code).toContain("startPublicGuesserRound");
        expect(code).toContain("submitPublicGuesserGuess");
        expect(code).toContain("LeafletMapCore");
        expect(code).toContain("ssr: false");
        expect(code).toContain("useReducedMotion");
        expect(code).toContain("aria-live");
        expect(code).toContain('role="timer"');
        expect(code).toContain("aria-valuenow");
        expect(code).not.toContain("currentMapId");
        expect(code).not.toContain("targetMapId");
        expect(code).not.toContain("localStorage");
    });

    it("propose les modes Normal et Spécial et gère ouvertement l'échec de la tuile HD", () => {
        const code = codeOf(CLIENT);
        expect(code).toContain('id: "NORMAL"');
        expect(code).toContain('id: "SPECIAL"');
        expect(code).toContain("startPublicGuesserRound(mode)");
        expect(code).toContain("onError");
        expect(code).toContain("da-guesser-tile-fallback");
        expect(code).toContain("Réessayer la tuile");
        expect(code).toContain("Nouvelle carte");
        // En Spécial, le monde est fourni automatiquement (lecture seule) : plus de dropdown.
        expect(code).toContain("da-guesser-world-readonly");
        expect(code).toContain("Monde de la carte");
        expect(code).toContain("Monde fourni automatiquement");
        expect(code).not.toContain("<select");
        expect(code).not.toContain("hd_maps/");
    });

    it("propose Quitter la partie pendant loading/playing/result et ignore les réponses tardives", () => {
        const code = codeOf(CLIENT);
        expect(code).toContain("handleQuitGame");
        expect(code).toContain("Quitter la partie");
        expect(code).toContain("LogOut");
        expect(code).toContain('phase === "loading" || phase === "playing" || phase === "result"');
        expect(code).toContain("onClick={handleQuitGame}");
        expect(code).toContain("roundGenerationRef");
        expect(code).toContain("Partie abandonnée");

        // Le handler d'abandon efface tout l'état de partie et invalide la génération.
        const start = code.indexOf("const handleQuitGame");
        expect(start).toBeGreaterThan(-1);
        const handler = code.slice(start, code.indexOf("const mapGuessResult", start));
        expect(handler).toContain("roundGenerationRef.current += 1");
        expect(handler).toContain('phaseRef.current = "ready"');
        expect(handler).toContain('setPhase("ready")');
        expect(handler).toContain("setToken(null)");
        expect(handler).toContain("tokenRef.current = null");
        expect(handler).toContain("setGuess(null)");
        expect(handler).toContain("guessRef.current = null");
        expect(handler).toContain("setDeadline(null)");
        expect(handler).toContain("setResult(null)");
        expect(handler).toContain("setHistory([])");
        expect(handler).toContain("setError(null)");
        expect(handler).toContain("submittingRef.current = false");
        expect(handler).toContain("timeoutFiredRef.current = false");

        // Les réponses async de startRound / submitGuess vérifient la génération après await.
        expect(code).toMatch(
            /const response = await startPublicGuesserRound\(mode\);[\s\S]{0,180}if \(generation !== roundGenerationRef\.current\) return;/,
        );
        expect(code).toMatch(
            /const response = await submitPublicGuesserGuess\(\{[\s\S]{0,500}if \(generation !== roundGenerationRef\.current\) return;/,
        );
        // Le minuteur dépend de `phase`/`deadline` : revenir à ready l'arrête (cleanup).
        expect(code).toContain('if (phase !== "playing" || deadline === null) return;');
        expect(code).toContain("window.clearInterval(intervalId)");
    });

    it("en Spécial, sélectionne automatiquement le monde renvoyé par le serveur", () => {
        const code = codeOf(CLIENT);
        const start = code.indexOf("const startRound");
        expect(start).toBeGreaterThan(-1);
        const roundFn = code.slice(start, code.indexOf("const startGame", start));
        expect(roundFn).toContain("setSelectedWorldId(nextWorldId)");
        expect(roundFn).toContain("Number(response.worldId)");
        // Plus de reset vers le premier monde Spécial avant la réponse serveur.
        expect(roundFn).not.toContain("specialWorlds[0]");
        expect(roundFn).not.toContain("defaultWorldId");
    });

    it("respecte la DA Gouache et les motifs interdits sur la page + le client", () => {
        const PALETTE =
            /\b(?:slate|gray|zinc|emerald|amber|sky|rose|teal|indigo|red|yellow|cyan|purple|orange|green|lime|blue|violet|pink|fuchsia|neutral|stone)-\d{2,3}\b/;
        const HEX = /#[0-9a-fA-F]{3,8}\b/;
        const BLUR = /(?:backdrop-blur|(?<![\w-])blur-)/;
        const ROUNDED = /rounded-(?:2xl|3xl)|rounded-\[[^\]]*rem[^\]]*\]/;
        const SHADOW = /\bshadow-(?:sm|md|lg|xl|2xl)\b/;
        const ITALIC = /(?<![\w-])italic(?![\w-])/;
        const EMOJI = /\p{Extended_Pictographic}/u;
        for (const path of [PAGE, CLIENT]) {
            const code = codeOf(path);
            expect(code, `${path} palette`).not.toMatch(PALETTE);
            expect(code, `${path} hex`).not.toMatch(HEX);
            expect(code, `${path} flou`).not.toMatch(BLUR);
            expect(code, `${path} rayon`).not.toMatch(ROUNDED);
            expect(code, `${path} ombre`).not.toMatch(SHADOW);
            expect(code, `${path} font-black`).not.toMatch(/\bfont-black\b/);
            expect(code, `${path} tracking-widest`).not.toMatch(/\btracking-widest\b/);
            expect(code, `${path} italique`).not.toMatch(ITALIC);
            expect(code, `${path} emoji`).not.toMatch(EMOJI);
            expect(code, `${path} 100vh`).not.toContain("100vh");
            expect(code, `${path} h-screen`).not.toContain("h-screen");
        }
    });

    it("la feuille DA porte les classes du jeu, les jetons --da-* et reduced-motion", () => {
        const css = read(CSS);
        const start = css.indexOf("Sigil-Guesser public");
        expect(start).toBeGreaterThan(-1);
        const section = css.slice(start);
        for (const selector of [
            ".da-guesser-board",
            ".da-guesser-panel",
            ".da-guesser-tile-frame",
            ".da-guesser-map",
            ".da-guesser-timerfill",
            ".da-guesser-result-card",
            ".da-guesser-history-row",
            ".da-guesser-mode",
            ".da-guesser-tile-fallback",
            ".da-guesser-world-select",
        ]) {
            expect(section, selector).toContain(selector);
        }
        expect(section).toContain("var(--da-");
        expect(section).toContain("prefers-reduced-motion");
        expect(section).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(section).not.toMatch(/backdrop-filter:\s*(?!none)/);
        expect(section).not.toMatch(/border-radius:\s*[^.0-9]*1[3-9]px/);
    });
});
