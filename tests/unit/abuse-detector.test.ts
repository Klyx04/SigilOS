import { describe, expect, it } from "vitest";
import { buildAbuseGodPayload, createAbuseDetector } from "@/lib/abuse-detector";

describe("abuse-detector — seuils, fenêtres, déduplication", () => {
    it("n'alerte qu'au franchissement du seuil, pas à chaque requête", () => {
        let now = 1_000_000;
        const detector = createAbuseDetector({
            rules: { quota_exceeded: { count: 3, windowMs: 60_000 } },
            cooldownMs: 3_600_000,
            now: () => now,
        });

        expect(detector.record({ kind: "quota_exceeded", ip: "203.0.113.5", path: "/api/dofusdb/search" })).toBeNull();
        now += 1000;
        expect(detector.record({ kind: "quota_exceeded", ip: "203.0.113.5", path: "/api/dofusdb/search" })).toBeNull();
        now += 1000;
        const alert = detector.record({ kind: "quota_exceeded", ip: "203.0.113.5", path: "/api/dofusdb/search" });

        expect(alert).toMatchObject({ kind: "quota_exceeded", ip: "203.0.113.5", count: 3 });
        expect(alert?.samplePath).toBe("/api/dofusdb/search");
    });

    it("déduplique par (type, IP) pendant le délai de grâce", () => {
        let now = 1_000_000;
        const detector = createAbuseDetector({
            rules: { cross_site_blocked: { count: 2, windowMs: 60_000 } },
            cooldownMs: 600_000,
            now: () => now,
        });
        detector.record({ kind: "cross_site_blocked", ip: "203.0.113.5" });
        expect(detector.record({ kind: "cross_site_blocked", ip: "203.0.113.5" })).not.toBeNull();
        expect(detector.record({ kind: "cross_site_blocked", ip: "203.0.113.5" })).toBeNull();
        // Une autre IP n'est pas concernée par la déduplication de la première.
        detector.record({ kind: "cross_site_blocked", ip: "203.0.113.6" });
        expect(detector.record({ kind: "cross_site_blocked", ip: "203.0.113.6" })).not.toBeNull();
        // Après le cooldown, une nouvelle rafale peut alerter.
        now += 600_001;
        detector.record({ kind: "cross_site_blocked", ip: "203.0.113.5" });
        expect(detector.record({ kind: "cross_site_blocked", ip: "203.0.113.5" })).not.toBeNull();
    });

    it("la fenêtre remet les compteurs à zéro (pas d'accumulation éternelle)", () => {
        let now = 1_000_000;
        const detector = createAbuseDetector({
            rules: { asset_miss_limit: { count: 3, windowMs: 10_000 } },
            cooldownMs: 1_000,
            now: () => now,
        });
        detector.record({ kind: "asset_miss_limit", ip: "203.0.113.9" });
        detector.record({ kind: "asset_miss_limit", ip: "203.0.113.9" });
        now += 20_000; // fenêtre expirée
        detector.record({ kind: "asset_miss_limit", ip: "203.0.113.9" });
        expect(detector.record({ kind: "asset_miss_limit", ip: "203.0.113.9" })).toBeNull();
        expect(detector.record({ kind: "asset_miss_limit", ip: "203.0.113.9" })).not.toBeNull();
    });

    it("la dédup survit au rollover de fenêtre (pas de ré-alerte toutes les 5 min)", () => {
        let now = 1_000_000;
        const detector = createAbuseDetector({
            rules: { quota_exceeded: { count: 2, windowMs: 10_000 } },
            cooldownMs: 600_000,
            now: () => now,
        });
        detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" });
        expect(detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" })).not.toBeNull();

        now += 10_001; // fenêtre expirée, mais cooldown 10 min toujours actif
        detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" });
        expect(detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" })).toBeNull();

        now += 600_000; // cooldown écoulé : une nouvelle rafale peut alerter
        detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" });
        expect(detector.record({ kind: "quota_exceeded", ip: "203.0.113.7" })).not.toBeNull();
    });

    it("plafonne les alertes par type et par heure toutes IP confondues (anti-botnet)", () => {
        const detector = createAbuseDetector({
            rules: {
                cross_site_blocked: { count: 1, windowMs: 60_000 },
                quota_exceeded: { count: 1, windowMs: 60_000 },
            },
            cooldownMs: 60_000,
            maxAlertsPerKindPerWindow: 2,
            globalAlertWindowMs: 3_600_000,
            now: () => 1_000_000,
        });
        expect(detector.record({ kind: "cross_site_blocked", ip: "198.51.100.1" })).not.toBeNull();
        expect(detector.record({ kind: "cross_site_blocked", ip: "198.51.100.2" })).not.toBeNull();
        expect(detector.record({ kind: "cross_site_blocked", ip: "198.51.100.3" })).toBeNull();
        // Un autre type d'abus garde son propre plafond.
        expect(detector.record({ kind: "quota_exceeded", ip: "198.51.100.4" })).not.toBeNull();
    });

    it("garde la table bornée (pas de fuite mémoire sous attaque distribuée)", () => {
        const detector = createAbuseDetector({
            rules: { quota_exceeded: { count: 1, windowMs: 60_000 } },
            cooldownMs: 60_000,
            maxKeys: 3,
            now: () => 1_000_000,
        });
        for (let i = 0; i < 20; i++) {
            detector.record({ kind: "quota_exceeded", ip: `198.51.100.${i}` });
        }
        expect(detector.size).toBeLessThanOrEqual(3);
    });
});

describe("abuse-detector — payload God détaillé", () => {
    it("construit un payload borné, lisible, avec champs humains et métadonnées scalaires", () => {
        const alert = {
            kind: "quota_exceeded" as const,
            ip: "203.0.113.5",
            count: 12,
            windowMs: 300_000,
            firstAt: 1_000_000,
            lastAt: 1_060_000,
            samplePath: "/api/dofusdb/search",
            sampleDetail: "pass_manquant",
        };
        const payload = buildAbuseGodPayload({
            alert,
            method: "GET",
            pathname: "/api/dofusdb/search",
            userAgent: "curl/8.0",
            action: "429 (Retry-After 60s)",
        });

        expect(payload.type).toBe("SECURITY_ALERT");
        expect(payload.success).toBe(false);
        expect(payload.title.length).toBeLessThanOrEqual(200);
        expect(payload.message.length).toBeLessThanOrEqual(4000);
        expect(payload.message).toContain("203.0.113.5");
        expect(payload.message).toContain("/api/dofusdb/search");

        const keys = Object.keys(payload.metadata);
        expect(keys.length).toBeLessThanOrEqual(20);
        for (const value of Object.values(payload.metadata)) {
            expect(["string", "number", "boolean"]).toContain(typeof value);
        }
        expect(alert).toBeDefined();
        expect(payload.metadata.kind).toBe("quota_exceeded");
        expect(payload.metadata.count).toBe(12);

        const fieldNames = payload.fields.map((f) => f.name);
        expect(fieldNames).toEqual(expect.arrayContaining(["Route", "Type d'abus", "Origine", "Volume", "Action"]));
        for (const field of payload.fields) {
            expect(field.value.length).toBeLessThanOrEqual(1000);
        }
    });

    it("tronque un User-Agent ou un chemin démesuré", () => {
        const payload = buildAbuseGodPayload({
            alert: {
                kind: "cross_site_blocked",
                ip: "203.0.113.5",
                count: 20,
                windowMs: 300_000,
                firstAt: 1,
                lastAt: 2,
                samplePath: "/" + "a".repeat(500),
            },
            method: "GET",
            pathname: "/" + "a".repeat(500),
            userAgent: "U".repeat(2000),
            action: "403",
        });
        expect(String(payload.metadata.user_agent).length).toBeLessThanOrEqual(200);
        expect(String(payload.metadata.user_agent)).not.toBe("undefined");
        expect(String(payload.metadata.path).length).toBeLessThanOrEqual(200);
        for (const field of payload.fields) {
            expect(field.value.length).toBeLessThanOrEqual(1000);
        }
    });
});
