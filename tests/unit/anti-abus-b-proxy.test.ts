import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Lot B — câblage proxy anti-abus (source)", () => {
    const proxy = read("src/proxy.ts");

    it("refuse les requêtes navigateur d'un autre site avant le rewrite uploads et la garde API", () => {
        const hotlink = proxy.indexOf("isForeignBrowserRequest(req.headers");
        const uploads = proxy.indexOf('if (nextUrl.pathname.startsWith("/uploads/")');
        const gate = proxy.indexOf("isPublicApiRoute(req.method, nextUrl.pathname)");
        expect(hotlink).toBeGreaterThan(-1);
        expect(uploads).toBeGreaterThan(hotlink);
        expect(gate).toBeGreaterThan(hotlink);
        expect(proxy).toContain('{ error: "Forbidden" }');
        expect(proxy).toContain("status: 403");
    });

    it("émet et vérifie le ticket de passage (cookie HttpOnly SameSite=Lax, 30 min)", () => {
        expect(proxy).toContain("mintPublicPass(");
        expect(proxy).toContain("getPublicPassRemainingSeconds(");
        expect(proxy).toContain("PUBLIC_PASS_COOKIE");
        expect(proxy).toContain("httpOnly: true");
        expect(proxy).toContain("sameSite: \"lax\"");
        expect(proxy).toContain("secure: isProduction");
        expect(proxy).toContain("includes(\"text/html\")");
    });

    it("applique le quota Redis coûté (minute + jour) et les alertes God dédupliquées", () => {
        expect(proxy).toContain("planPublicApiRequest(req.method, nextUrl.pathname");
        expect(proxy).toContain("public-api:${plan.bucket}:${ip}");
        expect(proxy).toContain("public-api-day:${ip}");
        expect(proxy).toContain("plan.cost");
        expect(proxy).toContain("abuseDetector.record(");
        expect(proxy).toContain("sendAbuseAlertToGod(");
        expect(proxy).toContain("internalGodNotifyUrl()");
        expect(proxy).toContain("127.0.0.1");
        expect(proxy).toContain("buildAbuseGodPayload(");
        expect(proxy).toContain("kind: \"cross_site_blocked\"");
        expect(proxy).toContain("kind: \"quota_exceeded\"");
        expect(proxy).toContain("quota-fallback:");
        expect(proxy).toContain("X-Robots-Tag");
    });

    it("les routes assets signalent aussi les abus (cache-miss et plafond disque)", () => {
        const route = read("src/app/api/assets-dofus/[type]/[id]/route.ts");
        expect(route).toContain('from \'@/server/abuse-notify\'');
        expect(route).toContain('reportApiAbuse("asset_miss_limit"');
        expect(route).toContain('reportApiAbuse("asset_disk_cap"');
    });

    it("le détecteur d'abus est branché sur /api/god/notify (payload borné, CRON_SECRET)", () => {
        expect(proxy).toContain("process.env.CRON_SECRET");
        expect(proxy).toContain("AbortSignal.timeout(1500)");
        const route = read("src/app/api/god/notify/route.ts");
        expect(route).toContain("fields:");
        expect(route).toContain("fields,");
    });
});
