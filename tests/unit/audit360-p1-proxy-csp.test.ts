import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getClientIp, normalizeClientIp } from "@/lib/client-ip";
import { buildCsp } from "@/lib/csp";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("audit360-p1 — IP client IPv4 + IPv6 (CYB-04)", () => {
    it("accepte et normalise les IPv4 et IPv6", () => {
        expect(normalizeClientIp("203.0.113.9")).toBe("203.0.113.9");
        expect(normalizeClientIp("2001:DB8::1")).toBe("2001:db8::1");
        expect(normalizeClientIp("[2606:4700:4700::1111]")).toBe("2606:4700:4700::1111");
        expect(normalizeClientIp("fe80::1%eth0")).toBe("fe80::1");
    });

    it("rejette les valeurs absentes ou invalides dans le bucket partagé", () => {
        expect(normalizeClientIp(null)).toBe("untrusted");
        expect(normalizeClientIp("")).toBe("untrusted");
        expect(normalizeClientIp("pas-une-ip")).toBe("untrusted");
        expect(normalizeClientIp("1.2.3.4, 5.6.7.8")).toBe("untrusted");
        expect(normalizeClientIp("1.2.3.4:1234")).toBe("untrusted");
    });

    it("lit uniquement x-real-ip (x-forwarded-for spoofé ignoré)", () => {
        const spoofedOnly = new Headers({ "x-forwarded-for": "198.51.100.7" });
        expect(getClientIp({ headers: spoofedOnly })).toBe("untrusted");

        const trusted = new Headers({
            "x-real-ip": "2606:4700:4700::1111",
            "x-forwarded-for": "198.51.100.7",
        });
        expect(getClientIp({ headers: trusted })).toBe("2606:4700:4700::1111");
    });

    it("deux IPv6 distinctes = deux buckets distincts", () => {
        const a = getClientIp({ headers: new Headers({ "x-real-ip": "2001:db8::1" }) });
        const b = getClientIp({ headers: new Headers({ "x-real-ip": "2001:db8::2" }) });
        expect(a).not.toBe(b);
    });

    it("le proxy et les deux routes ne gardent plus le regex IPv4 seul", () => {
        for (const file of [
            "src/proxy.ts",
            "src/app/api/csp-report/route.ts",
            "src/app/api/health/maintenance/route.ts",
        ]) {
            const src = read(file);
            expect(src, file).toContain("@/lib/client-ip");
            expect(src, file).not.toContain("/^\\d{1,3}");
        }
    });
});

describe("audit360-p1 — CSP production durcie (CYB-05)", () => {
    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it("production : pas de wss://localhost:*, pas de report-to orphelin, report-uri conservé", () => {
        vi.stubEnv("NODE_ENV", "production");
        const { headerValue } = buildCsp({ nonce: "abc", enforce: true });
        expect(headerValue).not.toContain("wss://localhost:*");
        expect(headerValue).not.toContain("report-to csp-endpoint");
        expect(headerValue).toContain("report-uri /api/csp-report");
    });

    it("développement : wss://localhost:* reste autorisé", () => {
        vi.stubEnv("NODE_ENV", "development");
        const { headerValue } = buildCsp({ nonce: "abc", enforce: false });
        expect(headerValue).toContain("wss://localhost:*");
    });
});

describe("audit360-p1 — route God secrète protégée comme /god (CYB-02)", () => {
    const proxy = read("src/proxy.ts");

    it("la validation du secret ne retourne plus le rewrite avant CSP et rate-limit", () => {
        const start = proxy.indexOf("if (isGodSecretPath(nextUrl.pathname))");
        const end = proxy.indexOf("// ─── R3 ANTI-SCOUT: /god direct");
        expect(start).toBeGreaterThan(-1);
        expect(end).toBeGreaterThan(start);
        const secretBlock = proxy.slice(start, end);
        expect(secretBlock).not.toContain("NextResponse.rewrite");
        expect(secretBlock).toContain("godSecretPath");
    });

    it("le rewrite final transporte les en-têtes de requête (nonce/CSP) et pose CSP + noindex en réponse", () => {
        expect(proxy).toMatch(
            /NextResponse\.rewrite\(url,\s*\{\s*request:\s*\{\s*headers:\s*requestHeaders\s*\},?\s*\}\)/,
        );
        expect(proxy).toContain('response.headers.set(csp.headerName, csp.headerValue)');
        expect(proxy).toContain('response.headers.set("X-Robots-Tag", "noindex, nofollow")');
    });

    it("le rate-limit God et l'allowlist IP s'appliquent aussi au chemin secret", () => {
        expect(proxy).toContain("isGodRoute(nextUrl.pathname)");
        expect(proxy).toContain("${ip}:god");
        expect(proxy).toContain("GOD_IP_ALLOWLIST");
    });
});
