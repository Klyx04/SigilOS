import { describe, expect, it } from "vitest";
import {
    PUBLIC_API_DAILY_POINT_CAP,
    PUBLIC_API_NO_PASS_LIMIT_PER_MINUTE,
    isForeignBrowserRequest,
    isKnownBotUserAgent,
    planPublicApiRequest,
} from "@/lib/public-api-guard";

function h(values: Record<string, string>) {
    return new Headers(values);
}

const CHROME_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36";

describe("public-api-guard — anti-hotlink navigateur tiers", () => {
    it("bloque Sec-Fetch-Site: cross-site (site tiers qui affiche nos images/appelle notre API)", () => {
        expect(
            isForeignBrowserRequest(
                h({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
        expect(
            isForeignBrowserRequest(
                h({ "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
    });

    it("laisse passer une navigation top-level (lien cliqué depuis Discord/Google vers une image/page)", () => {
        expect(
            isForeignBrowserRequest(
                h({
                    "sec-fetch-site": "cross-site",
                    "sec-fetch-mode": "navigate",
                    "sec-fetch-dest": "document",
                    "user-agent": CHROME_UA,
                }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
        // ... mais une iframe/object (mode navigate, dest ≠ document) reste bloquée.
        expect(
            isForeignBrowserRequest(
                h({
                    "sec-fetch-site": "cross-site",
                    "sec-fetch-mode": "navigate",
                    "sec-fetch-dest": "iframe",
                    "user-agent": CHROME_UA,
                }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
    });

    it("laisse passer notre propre site, le même-site et les requêtes sans en-tête (curl, Discord, serveurs)", () => {
        expect(
            isForeignBrowserRequest(
                h({ "sec-fetch-site": "same-origin", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
        expect(
            isForeignBrowserRequest(
                h({ "sec-fetch-site": "same-site", origin: "https://sigilos.fr", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
        expect(isForeignBrowserRequest(h({ "user-agent": "curl/8.0" }), "beta.sigilos.fr")).toBe(false);
        expect(isForeignBrowserRequest(h({ "user-agent": "Discordbot/2.0" }), "beta.sigilos.fr")).toBe(false);
    });

    it("bloque un Origin ou Referer étranger quand Sec-Fetch-Site est absent (vieux navigateurs)", () => {
        expect(
            isForeignBrowserRequest(
                h({ origin: "https://evil.example", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
        expect(
            isForeignBrowserRequest(
                h({ referer: "https://evil.example/page", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
        expect(
            isForeignBrowserRequest(
                h({ referer: "https://beta.sigilos.fr/boss", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
        expect(isForeignBrowserRequest(h({ origin: "null", "user-agent": CHROME_UA }), "beta.sigilos.fr")).toBe(true);
    });

    it("n'entrave pas les robots connus (Googlebot, Discordbot) même avec un Referer étranger", () => {
        expect(isKnownBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
        expect(
            isForeignBrowserRequest(
                h({
                    "sec-fetch-site": "cross-site",
                    "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)",
                    referer: "https://www.google.com/",
                }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
        expect(
            isForeignBrowserRequest(
                h({ "sec-fetch-site": "cross-site", "user-agent": "Discordbot/2.0", referer: "https://discord.com/" }),
                "beta.sigilos.fr",
            ),
        ).toBe(false);
    });

    it("tolère localhost / IPv4 locale en développement, jamais vers le domaine public", () => {
        expect(
            isForeignBrowserRequest(
                h({ origin: "http://localhost:3000", "user-agent": CHROME_UA }),
                "localhost:3000",
            ),
        ).toBe(false);
        expect(
            isForeignBrowserRequest(
                h({ referer: "http://127.0.0.1:3000/x", "user-agent": CHROME_UA }),
                "127.0.0.1:3000",
            ),
        ).toBe(false);
        expect(
            isForeignBrowserRequest(
                h({ origin: "http://localhost:3000", "user-agent": CHROME_UA }),
                "beta.sigilos.fr",
            ),
        ).toBe(true);
    });
});

describe("public-api-guard — quotas distribués coûtés + ticket de passage", () => {
    it("recherche encyclopédie : coût 5, plafond normal 120/min avec ticket, 20/min sans", () => {
        const withPass = planPublicApiRequest("GET", "/api/dofusdb/search", {
            hasSession: false,
            hasValidPass: true,
        });
        expect(withPass).toMatchObject({
            bucket: "dofusdb",
            cost: 5,
            limitPerMinute: 120,
            passRequired: true,
            passSatisfied: true,
            dailyCap: PUBLIC_API_DAILY_POINT_CAP,
        });

        const withoutPass = planPublicApiRequest("GET", "/api/dofusdb/search", {
            hasSession: false,
            hasValidPass: false,
        });
        expect(withoutPass).toMatchObject({
            cost: 5,
            limitPerMinute: PUBLIC_API_NO_PASS_LIMIT_PER_MINUTE,
            passSatisfied: false,
        });
        expect(withoutPass!.limitPerMinute).toBe(20);
    });

    it("une session connectée vaut ticket (pas de quota bas)", () => {
        const plan = planPublicApiRequest("GET", "/api/dofusdb/items/123", {
            hasSession: true,
            hasValidPass: false,
        });
        expect(plan).toMatchObject({ cost: 2, limitPerMinute: 120, passSatisfied: true });
    });

    it("les routes d'images Discord (OG, minimap) n'exigent pas de ticket mais restent coûteuses", () => {
        const og = planPublicApiRequest("GET", "/api/og/build/abc", { hasSession: false, hasValidPass: false });
        expect(og).toMatchObject({ cost: 10, limitPerMinute: 180, passRequired: false, passSatisfied: true });
        const minimap = planPublicApiRequest("GET", "/api/dj/minimap", { hasSession: false, hasValidPass: false });
        expect(minimap).toMatchObject({ cost: 10, limitPerMinute: 180, passRequired: false });
    });

    it("tuile de round Sigil-Guesser : coût 1, 60/min, sans ticket de passage", () => {
        const plan = planPublicApiRequest("GET", "/api/games/geoguesser/round/v1.abc.def.ghi", {
            hasSession: false,
            hasValidPass: false,
        });
        expect(plan).toMatchObject({
            bucket: "games",
            cost: 1,
            limitPerMinute: 60,
            passRequired: false,
            passSatisfied: true,
        });
    });

    it("les assets et le stockage ne passent pas par le quota Redis (haute fréquence, filet mémoire + Caddy)", () => {
        expect(planPublicApiRequest("GET", "/api/assets-dofus/items/1", { hasSession: false, hasValidPass: true })).toBeNull();
        expect(planPublicApiRequest("GET", "/api/storage/guilds/1/x.webp", { hasSession: false, hasValidPass: true })).toBeNull();
        expect(planPublicApiRequest("POST", "/api/discord/interactions", { hasSession: false, hasValidPass: false })).toBeNull();
    });

    it("proxy-image : coût 2 → 30 images/min/IP, sans ticket (embeds Discord de la galerie)", () => {
        const withPass = planPublicApiRequest("GET", "/api/proxy-image", { hasSession: false, hasValidPass: true });
        expect(withPass).toMatchObject({ cost: 2, limitPerMinute: 60, passRequired: false, passSatisfied: true });
        const withoutPass = planPublicApiRequest("GET", "/api/proxy-image", { hasSession: false, hasValidPass: false });
        expect(withoutPass).toMatchObject({ cost: 2, limitPerMinute: 60, passSatisfied: true });
    });
});
