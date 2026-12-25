import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockNotifyGod = vi.fn();
vi.mock("@/server/god-notifications", () => ({
    notifyGod: (...args: unknown[]) => mockNotifyGod(...args),
}));
vi.mock("@/lib/logger", () => ({
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { POST } from "@/app/api/god/notify/route";

const SECRET = "0123456789abcdef0123456789abcdef";

function request(body: unknown) {
    return new Request("http://localhost/api/god/notify", {
        method: "POST",
        headers: {
            authorization: `Bearer ${SECRET}`,
            "content-type": "application/json",
        },
        body: JSON.stringify(body),
    });
}

describe("POST /api/god/notify — champs de détail lisibles (anti-abus)", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.CRON_SECRET = SECRET;
        mockNotifyGod.mockResolvedValue({ success: true });
    });
    afterEach(() => {
        delete process.env.CRON_SECRET;
    });

    it("transmet `fields` bornés à notifyGod (détail humain dans la console God)", async () => {
        const fields = [
            { name: "Route", value: "GET /api/dofusdb/search" },
            { name: "Origine", value: "203.0.113.5" },
            { name: "Volume", value: "12 événements en 5 min", inline: true },
        ];
        const res = await POST(
            request({
                title: "[Anti-abus] Quota API publique dépassé",
                message: "Quota dépassé depuis 203.0.113.5",
                type: "SECURITY_ALERT",
                success: false,
                metadata: { kind: "quota_exceeded", count: 12 },
                fields,
            }),
        );

        expect(res.status).toBe(200);
        expect(mockNotifyGod).toHaveBeenCalledTimes(1);
        expect(mockNotifyGod.mock.calls[0][0]).toMatchObject({
            type: "SECURITY_ALERT",
            success: false,
            ping: true,
            fields,
            metadata: { kind: "quota_exceeded", count: 12 },
        });
    });

    it("refuse des champs hors bornes (anti-abus de charge)", async () => {
        const res = await POST(
            request({
                title: "t",
                message: "m",
                type: "SYSTEM",
                fields: Array.from({ length: 26 }, (_, i) => ({ name: `N${i}`, value: "v" })),
            }),
        );
        expect(res.status).toBe(400);
        expect(mockNotifyGod).not.toHaveBeenCalled();
    });

    it("reste rétro-compatible sans `fields`", async () => {
        const res = await POST(
            request({ title: "t", message: "m", type: "SYSTEM", metadata: { a: 1 } }),
        );
        expect(res.status).toBe(200);
        expect(mockNotifyGod.mock.calls[0][0].fields).toBeUndefined();
    });
});
